-- CP BOOKING MONITORING - safer CRM matching (26 Nov 2026, Ayush: "which data which is automatically coming you are sure
-- mostly it will come and not show false data"). Checked against the tracker's 51 bookings and the CRM's 47 since April:
--   * the CRM spells names differently (Debajyoti Srkar / Sarkar, Utkarash / Utkarsh, Samim / Shamim, MR.SAROJ PALAI) ->
--     cpm.name_close: first name AND surname alike (trigram), on any applicant of either side; 33 of 47 matched, none wrong.
--   * the CRM's "booked on" can be up to a week BEFORE Farvision's booking date (Tapodeep Datta 27 Sep / 2 Oct) -> the
--     window is CRM date -3 .. +10 days.
--   * the CRM's broker company is often the broker person ("Satadal Gayen" = Property Beach, "Amit Prasad" = UV Realtors)
--     -> cpm.cp_alias learns which CRM broker / company is which Channel Partner from the bookings already matched; a CRM
--     name never seen before becomes a new partner and the row gets an (i) note to check it.
--   * a booking is added only when exactly ONE Farvision booking fits; otherwise nothing is added (a miss, never a wrong row).
create table if not exists cpm.cp_alias (
  kind       text not null check (kind in ('broker','company')),
  rb_id      bigint not null,
  rb_name    text,
  partner_id bigint not null references cpm.partners(id),
  created_at timestamptz not null default now(),
  primary key (kind, rb_id));
alter table cpm.cp_alias enable row level security;
drop policy if exists cp_alias_rw on cpm.cp_alias;
create policy cp_alias_rw on cpm.cp_alias for all to authenticated using (cpm.can()) with check (cpm.can());
grant select, insert, update, delete on cpm.cp_alias to authenticated;
grant all on cpm.cp_alias to service_role;

-- applicants' [first, last] words, titles dropped ("MR.SAROJ" too), co-applicants split on | & / ,
create or replace function cpm.applicants(n text) returns text[] language sql immutable as $$
  select coalesce(array_agg(w[1] || ' ' || w[cardinality(w)]), '{}') from (
    select array(select x from unnest(regexp_split_to_array(lower(regexp_replace(trim(p), '^\s*(mr|mrs|ms|md|dr|miss)[\.\s]+', '', 'i')), '[^a-z]+')) x where length(x) > 1) w
      from unnest(regexp_split_to_array(coalesce(n,''), '\s*(\|+|&|/|,|\mand\M)\s*')) p) s
   where cardinality(w) > 0
$$;
create or replace function cpm.name_close(a text, b text) returns boolean language sql immutable set search_path = '' as $$
  select exists (select 1 from unnest(cpm.applicants(a)) x, unnest(cpm.applicants(b)) y
    where extensions.similarity(split_part(x,' ',1), split_part(y,' ',1)) >= 0.5
      and (split_part(x,' ',1) = split_part(x,' ',2) or split_part(y,' ',1) = split_part(y,' ',2)
           or extensions.similarity(split_part(x,' ',2), split_part(y,' ',2)) >= 0.4))
$$;

-- tracker rows <-> CRM intimations already known: link them, and learn the CP behind each CRM broker / company
with m as (
  select distinct on (r.id) r.id rid, r.broker_id, r.broker, r.company_id, r.company, b.id bid, b.partner_id
    from cpm.rb_intimations r join cpm.bookings b
      on cpm.name_close(r.customer, b.client_name) and b.booking_date between r.booked_date - 10 and r.booked_date + 10
     and cpm.same_site(b.project, cpm.project_of(r.project))
   order by r.id, abs(b.booking_date - r.booked_date)),
l as (update cpm.rb_intimations r set booking_id = m.bid, match_note = 'Tracker booking' from m where r.id = m.rid and r.booking_id is null returning 1),
l2 as (update cpm.bookings b set rb_id = coalesce(b.rb_id, m.rid::text) from m where b.id = m.bid returning 1)
insert into cpm.cp_alias (kind, rb_id, rb_name, partner_id)
select kind, rb_id, max(rb_name), min(partner_id) from (
  select 'broker' kind, broker_id rb_id, broker rb_name, partner_id from m where broker_id is not null and partner_id is not null
  union all select 'company', company_id, company, partner_id from m where company_id is not null and partner_id is not null) s
group by kind, rb_id having count(distinct partner_id) = 1
on conflict do nothing;

-- Booking Log rows still without their Farvision booking (tracker rows ahead of Farvision)
create or replace function cpm.link_pending() returns int language plpgsql security definer set search_path = '' as $$
declare r record; cand text[]; n int := 0;
begin
  for r in select * from cpm.bookings where fv_booking_no is null loop
    select array_agg(x.bk) into cand from (
      select distinct b->>'bookingNo' bk
        from (select raw_rows from cust.import_batches where import_type = 'booking_register' and status = 'completed' order by imported_at desc limit 1) z,
             jsonb_array_elements(z.raw_rows) b
       where cpm.same_site(cpm.project_of(b->>'businessUnit'), r.project)
         and (b->>'bookingDate')::date between r.booking_date - 7 and r.booking_date + 10
         and cpm.name_close(b->>'customerName', r.client_name)
         and not exists (select 1 from cpm.bookings y where y.fv_booking_no = b->>'bookingNo')) x;
    if cardinality(cand) = 1 then
      update cpm.bookings set fv_booking_no = cand[1],
             review = nullif(array_to_string(array(select t from unnest(string_to_array(coalesce(review,''), '; ')) t where t <> '' and t !~* 'not found in farvision'), '; '), ''),
             updated_at = now()
       where id = r.id;
      perform cpm.sync_one(r.id, false);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function cpm.link_pending() from public, anon, authenticated;

create or replace function cpm.rb_match(p_from date, p_to date) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; cand text[]; pid bigint; bid uuid; out jsonb := '[]'::jsonb; note text; newcp boolean;
begin
  perform set_config('cpm.internal', 'on', true);
  perform cpm.link_pending();
  for r in select * from cpm.rb_intimations where booked_date between p_from and p_to and booking_id is null order by booked_on loop
    -- already in the Booking Log (a tracker row, or added earlier)?
    select id into bid from cpm.bookings b where cpm.name_close(r.customer, b.client_name) and b.booking_date between r.booked_date - 10 and r.booked_date + 10
       and cpm.same_site(b.project, cpm.project_of(r.project)) order by abs(b.booking_date - r.booked_date) limit 1;
    if bid is not null then
      update cpm.bookings set rb_id = coalesce(rb_id, r.id::text) where id = bid;
      update cpm.rb_intimations set booking_id = bid, match_note = 'Already in the Booking Log' where id = r.id;
      out := out || jsonb_build_object('id', r.id, 'client', r.customer, 'result', 'already in log');
      continue;
    end if;
    select array_agg(x.bk) into cand from (
      select distinct b->>'bookingNo' bk
        from (select raw_rows from cust.import_batches where import_type = 'booking_register' and status = 'completed' order by imported_at desc limit 1) z,
             jsonb_array_elements(z.raw_rows) b
       where cpm.same_site(cpm.project_of(b->>'businessUnit'), cpm.project_of(r.project))
         and (b->>'bookingDate')::date between r.booked_date - 3 and r.booked_date + 10
         and cpm.name_close(b->>'customerName', r.customer)) x;
    if coalesce(cardinality(cand), 0) = 0 then note := 'No Farvision booking yet for this client';
    elsif cardinality(cand) > 1 then note := 'More than one Farvision booking fits: ' || array_to_string(cand, ', ');
    elsif exists (select 1 from cpm.bookings where fv_booking_no = cand[1]) then
      select id into bid from cpm.bookings where fv_booking_no = cand[1];
      update cpm.bookings set rb_id = coalesce(rb_id, r.id::text) where id = bid;
      update cpm.rb_intimations set fv_booking_no = cand[1], booking_id = bid, match_note = 'Already in the Booking Log' where id = r.id;
      continue;
    else
      -- the Channel Partner: what this CRM broker / company was before, then the CP list by name, else a new one (noted)
      newcp := false;
      select partner_id into pid from cpm.cp_alias where kind = 'broker' and rb_id = r.broker_id;
      if pid is null then select partner_id into pid from cpm.cp_alias where kind = 'company' and rb_id = r.company_id; end if;
      if pid is null then select id into pid from cpm.partners where cpm.norm(name) = cpm.norm(r.company) order by id limit 1; end if;
      if pid is null then
        insert into cpm.partners (name, created_by) values (trim(regexp_replace(coalesce(r.company, r.broker), '\s+', ' ', 'g')), 'CRM broker feed') returning id into pid;
        newcp := true;
      end if;
      insert into cpm.cp_alias (kind, rb_id, rb_name, partner_id) values ('broker', r.broker_id, r.broker, pid) on conflict do nothing;
      bid := cpm.add_booking(cand[1], pid, r.broker, r.broker_email, null, 'From the CRM (lead ' || coalesce(r.lead_id::text,'-') || ', sales: ' || coalesce(r.sales_executive,'-') || ')');
      update cpm.bookings set rb_id = r.id::text, created_by = 'CRM broker feed',
             review = case when newcp then concat_ws('; ', review, 'Channel partner "' || coalesce(r.company, r.broker) || '" is new from the CRM - check it') else review end
       where id = bid;
      update cpm.rb_intimations set fv_booking_no = cand[1], booking_id = bid, match_note = 'Added to the Booking Log' where id = r.id;
      out := out || jsonb_build_object('id', r.id, 'client', r.customer, 'result', 'added', 'fv', cand[1]);
      continue;
    end if;
    update cpm.rb_intimations set match_note = note where id = r.id;
    out := out || jsonb_build_object('id', r.id, 'client', r.customer, 'booked', r.booked_date, 'result', note);
  end loop;
  perform set_config('cpm.internal', 'off', true);
  return out;
end $$;
revoke all on function cpm.rb_match(date, date) from public, anon, authenticated;
grant execute on function cpm.rb_match(date, date) to service_role;
notify pgrst, 'reload schema';
