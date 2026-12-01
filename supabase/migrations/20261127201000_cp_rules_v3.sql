-- CP BOOKING MONITORING - Ayush's rules, 27 Nov 2026:
--  1. CP name and CP email are typed by the team. The CRM gives neither ("haven't I told that in the prompt"): the CRM feed
--     now adds a booking with NO channel partner and NO email; CP Executive = the CRM broker's full name.
--  2. Qtr Bookings = how many bookings that CP has in the Booking Log in that quarter, same project (Gurukul and Ananta
--     together) - the tracker's own count (51 of 51 rows agree). Brokerage % is the slab for that count; a new quarter
--     starts again from 1. Worked out again whenever a booking, its CP or its consideration changes, for quarters that have
--     a slab sheet (Oct-Dec 2026 on); older quarters keep the tracker's figures.
--  3. 10% / 20% Payment = has 10% / 20% of the booking's Consideration Value been collected (receipts, bounced ones left out).
--  4. CP brokerage Doc ID: a Bill Recording bill from the CP (vendor = the CP's name, or a name that CP's bills came under
--     before) -> that CP's latest booking still without a bill; filled when the amount is the brokerage, or brokerage + GST,
--     give or take 3%.
--  5. Executive Invoice Date comes ONLY from the executive's form. Executive Doc ID = the latest bill in that executive's
--     name recorded on or after the form date.
--  6. Cancellation Date = Farvision's own "Booking Cancel date" (Booking Register), read by the importer from 27 Nov.
-- Replaces the one-time job cpm_cancel_date_once (first-day-seen dates), which is unscheduled below.
select cron.unschedule('cpm_cancel_date_once') where exists (select 1 from cron.job where jobname = 'cpm_cancel_date_once');

-- 6. Farvision's cancellation date in the booking record
create or replace function cpm.fv_booking(bk text) returns jsonb language sql stable security definer set search_path = '' as $$
  with br as (select r from cust.import_batches b, jsonb_array_elements(b.raw_rows) r
               where b.import_type = 'booking_register' and b.status = 'completed' and r->>'bookingNo' = bk order by b.imported_at desc limit 1),
       sd as (select r from cust.import_batches b, jsonb_array_elements(b.raw_rows) r
               where b.import_type = 'sales_details' and b.status = 'completed' and r->>'bookingNo' = bk order by b.imported_at desc limit 1)
  select jsonb_build_object(
    'booking_no', bk,
    'booking_date', coalesce((select r->>'bookingDate' from br), (select r->>'bookingDate' from sd)),
    'business_unit', coalesce((select r->>'businessUnit' from br), (select r->>'businessUnit' from sd)),
    'customer', coalesce((select r->>'customerName' from br), (select r->>'customerName' from sd)),
    'unit', coalesce((select r->>'unitCode' from br), (select r->>'unitCode' from sd)),
    'tower', coalesce((select r->>'tower' from br), (select r->>'tower' from sd)),
    'status', coalesce((select r->>'status' from br), (select r->>'status' from sd)),
    'cancel_date', (select r->>'cancelDate' from br),
    'typology', (select r->>'typology' from sd),
    'agreement_date', (select r->>'agreementDate' from sd))
$$;

-- 2. LOCKED brokerage (Master Prompt v2, 27 Nov: "When a new booking pushes a CP into a higher slab, do not retroactively
--    change the brokerage percentage of previous bookings"). A booking gets its brokerage ONCE - the slab for its own place
--    in the quarter (that CP's bookings in the quarter + project up to and including this one) - and it never changes after.
--    Only bookings with no brokerage yet (e.g. a CRM booking whose CP has just been typed) are worked out here. The quarter's
--    live total is shown in the Booking Log; the Excess Brokerage report shows the upgrade, it is never paid twice.
create or replace function cpm.recalc_brokerage(p_partner bigint, p_quarter text, p_project text) returns int language plpgsql security definer set search_path = '' as $$
declare b record; n int; s cpm.slab_config; amt numeric; k int := 0;
begin
  if p_partner is null or p_quarter is null then return 0; end if;
  for b in select x.* from cpm.bookings x where x.partner_id = p_partner and x.quarter = p_quarter and cpm.same_site(x.project, p_project)
             and not exists (select 1 from cpm.calc_snapshots c where c.booking_id = x.id and c.kind = 'brokerage' and c.is_current)
           order by x.booking_date, x.created_at loop
    select count(*) into n from cpm.bookings y where y.partner_id = p_partner and y.quarter = p_quarter and cpm.same_site(y.project, p_project)
       and (y.booking_date < b.booking_date or (y.booking_date = b.booking_date and y.created_at <= b.created_at));
    s := cpm.slab_for(b.project, b.booking_date, greatest(n, 1));
    if s.id is null or b.consideration is null then continue; end if;
    amt := round(b.consideration * s.pct, 2);
    insert into cpm.calc_snapshots (booking_id, kind, pct, slab, qtr_count, base_value, amount, config_version, source, created_by)
    values (b.id, 'brokerage', s.pct, s.min_count || coalesce('-' || s.max_count, '+'), n, b.consideration, amt, s.version, 'locked at entry', 'JainE');
    k := k + 1;
  end loop;
  return k;
end $$;
revoke all on function cpm.recalc_brokerage(bigint, text, text) from public, anon, authenticated;

create or replace function cpm.bookings_recalc_trg() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE','DELETE') then perform cpm.recalc_brokerage(old.partner_id, old.quarter, old.project); end if;
  if tg_op = 'UPDATE' then perform cpm.recalc_brokerage(new.partner_id, new.quarter, new.project); end if;
  return null;
end $$;
drop trigger if exists bookings_recalc on cpm.bookings;
create trigger bookings_recalc after update of partner_id, quarter, project, consideration, booking_date or delete on cpm.bookings
  for each row execute function cpm.bookings_recalc_trg();

-- add_booking: no CP -> no brokerage yet (it is worked out when the CP is typed); the count is the quarter's group count
do $$ declare f text := pg_get_functiondef('cpm.add_booking(text,bigint,text,text,numeric,text)'::regprocedure); begin
  f := replace(f, 'select count(*) into n from cpm.bookings x where x.partner_id = p_partner and x.project = proj and x.quarter = t.quarter and x.unit_status = ''Active'' and x.booking_date <= d;',
                  'select count(*) into n from cpm.bookings x where x.partner_id = p_partner and x.quarter = t.quarter and cpm.same_site(x.project, proj);');
  f := replace(f, 's := cpm.slab_for(proj, d, greatest(n,1));', 'if p_partner is not null then s := cpm.slab_for(proj, d, greatest(n,1)); end if;');
  f := replace(f, 'elsif s.id is null then rev := rev', 'elsif s.id is null and p_partner is not null then rev := rev');
  f := replace(f, 'perform cpm.sync_one(v_id, false);', 'perform cpm.recalc_brokerage(p_partner, t.quarter, proj); perform cpm.sync_one(v_id, false);');
  if position('recalc_brokerage' in f) = 0 or position('same_site(x.project, proj)' in f) = 0 then raise exception 'add_booking text not as expected'; end if;
  execute f;
end $$;

-- 3 + 6. sync_one: thresholds on the Consideration Value; Farvision's cancellation date
do $$ declare f text := pg_get_functiondef('cpm.sync_one(uuid,boolean)'::regprocedure); begin
  f := replace(f, 'where u.booking_no = bk.fv_booking_no and u.deleted_at is null order by u.id desc limit 1;',
                  'where u.booking_no = bk.fv_booking_no and u.deleted_at is null order by u.id desc limit 1;
  if coalesce(bk.consideration, 0) > 0 then total := bk.consideration; end if;   -- 27 Nov: 10% / 20% of the Consideration Value');
  f := replace(f, 'update cpm.bookings set unit_status = ''Cancelled'', review = concat_ws(''; '', nullif(review,''''), ''Cancelled in Farvision - cancellation date not given by Farvision; please enter it''), updated_at = now() where id = p_id;',
                  'update cpm.bookings set unit_status = ''Cancelled'', cancellation_date = coalesce(cancellation_date, nullif(b->>''cancel_date'','''')::date),
              review = case when coalesce(cancellation_date, nullif(b->>''cancel_date'','''')::date) is null then concat_ws(''; '', nullif(review,''''), ''Cancelled in Farvision - no cancellation date in the file yet'') else review end,
              updated_at = now() where id = p_id;
    select * into bk from cpm.bookings where id = p_id;');
  f := replace(f, 'E''\n- Cancellation Date: {{Cancellation Date}}\n\n''', 'E''\n- Cancellation Date: '' || coalesce(to_char(bk.cancellation_date,''DD Mon YYYY''), ''{{Cancellation Date}}'') || E''\n\n''');
  -- a booking already cancelled whose date arrives later in Farvision's file
  f := replace(f, '  -- cancellation / reactivation from Farvision''s status',
                  '  if bk.unit_status = ''Cancelled'' and bk.cancellation_date is null and nullif(b->>''cancel_date'','''') is not null then
    update cpm.bookings set cancellation_date = (b->>''cancel_date'')::date, review = nullif(regexp_replace(coalesce(review,''''), ''[^;]*cancellation date[^;]*;?\s*'', '''', ''gi''), ''''), updated_at = now() where id = p_id;
  end if;
  -- cancellation / reactivation from Farvision''s status');
  if position('total := bk.consideration' in f) = 0 or position('cancel_date' in f) = 0 then raise exception 'sync_one text not as expected'; end if;
  execute f;
end $$;

-- 1. the CRM feed: no CP, no email; CP Executive = the broker's full name
create or replace function cpm.rb_match(p_from date, p_to date) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; cand text[]; bid uuid; out jsonb := '[]'::jsonb; note text;
begin
  perform set_config('cpm.internal', 'on', true);
  perform cpm.link_pending();
  for r in select * from cpm.rb_intimations where booked_date between p_from and p_to and booking_id is null order by booked_on loop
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
      bid := cpm.add_booking(cand[1], null, trim(regexp_replace(r.broker, '\s+', ' ', 'g')), null, null,
                             'From the CRM (lead ' || coalesce(r.lead_id::text,'-') || ', sales: ' || coalesce(r.sales_executive,'-') || ')');
      update cpm.bookings set rb_id = r.id::text, created_by = 'CRM broker feed' where id = bid;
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

-- 4 + 5. bills from JainE's Bill Recording
create or replace function cpm.bill_match() returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; p record; pid bigint; n int; bk record; out jsonb := '[]'::jsonb; x record;
begin
  -- 4. CP brokerage bills
  for f in
    select c.jaine_id, c.created_at::date cdate,
           max(case when e->>'label' = 'Vendor' then e->>'value' end) vendor,
           max(case when e->>'label' = 'Bill Date' then e->>'value' end) bdate,
           nullif(regexp_replace(max(case when e->>'label' = 'Amount' then e->>'value' end), '[^0-9.]', '', 'g'), '')::numeric amt
      from acc.flow_cases c, jsonb_array_elements(case when jsonb_typeof(c.trigger_details) = 'array' then c.trigger_details else '[]'::jsonb end) e
     where c.title ilike '%bill record%' and c.created_at > now() - interval '120 days'
       and not exists (select 1 from cpm.payouts po where po.doc_id = c.jaine_id::text)
     group by c.jaine_id, c.created_at order by c.jaine_id
  loop
    if f.amt is null or f.amt <= 0 or f.vendor is null then continue; end if;
    -- which CP: the vendor is the CP's name, or a name that CP's brokerage bills came under before
    select count(distinct id), min(id) into n, pid from (
      select pt.id from cpm.partners pt where extensions.similarity(cpm.norm(pt.name), cpm.norm(f.vendor)) >= 0.45
      union
      select b.partner_id from cpm.payouts po join cpm.bookings b on b.id = po.booking_id
        join lateral (select max(case when e->>'label' = 'Vendor' then e->>'value' end) v from acc.flow_cases c2, jsonb_array_elements(case when jsonb_typeof(c2.trigger_details) = 'array' then c2.trigger_details else '[]'::jsonb end) e where c2.jaine_id::text = po.doc_id) vv on true
       where po.kind = 'brokerage' and po.doc_id is not null and cpm.norm(vv.v) = cpm.norm(f.vendor) and b.partner_id is not null) s;
    if n <> 1 then continue; end if;
    -- that CP's latest booking still without a brokerage bill
    select b.id, b.client_name, s1.amount into bk from cpm.bookings b
      join cpm.calc_snapshots s1 on s1.booking_id = b.id and s1.kind = 'brokerage' and s1.is_current and s1.amount > 0
      left join cpm.payouts po on po.booking_id = b.id and po.kind = 'brokerage'
     where b.partner_id = pid and b.unit_status = 'Active' and po.doc_id is null
     order by b.booking_date desc, b.created_at desc limit 1;
    if bk.id is null then continue; end if;
    if abs(f.amt - bk.amount) <= bk.amount * 0.03 or abs(f.amt - bk.amount * 1.18) <= bk.amount * 1.18 * 0.03 then
      insert into cpm.payouts (booking_id, kind, bill_date, doc_id, amount, updated_by, updated_at)
      values (bk.id, 'brokerage', coalesce(nullif(f.bdate,'')::date, f.cdate), f.jaine_id::text, bk.amount, 'JainE Bill Recording', now())
      on conflict (booking_id, kind) do update set doc_id = excluded.doc_id, bill_date = coalesce(cpm.payouts.bill_date, excluded.bill_date), updated_by = excluded.updated_by, updated_at = now();
      out := out || jsonb_build_object('jaine_id', f.jaine_id, 'vendor', f.vendor, 'amount', f.amt, 'kind', 'brokerage', 'client', bk.client_name, 'result', 'filled');
    end if;
  end loop;
  -- 5. executive bills: each executive payout with a form date and no Doc ID gets the latest bill in that executive's name
  for x in
    select po.booking_id, po.kind, po.bill_date, b.cp_executive, b.client_name from cpm.payouts po join cpm.bookings b on b.id = po.booking_id
     where po.kind in ('exec50','execfull') and po.doc_id is null and po.bill_date is not null and b.cp_executive is not null
     order by po.bill_date
  loop
    select c.jaine_id, max(case when e->>'label' = 'Vendor' then e->>'value' end) vendor into f
      from acc.flow_cases c, jsonb_array_elements(case when jsonb_typeof(c.trigger_details) = 'array' then c.trigger_details else '[]'::jsonb end) e
     where c.title ilike '%bill record%' and c.created_at::date >= x.bill_date - 3
       and not exists (select 1 from cpm.payouts po where po.doc_id = c.jaine_id::text)
     group by c.jaine_id
    having extensions.similarity(lower(split_part(trim(x.cp_executive), ' ', 1)), lower(split_part(trim(max(case when e->>'label' = 'Vendor' then e->>'value' end)), ' ', 1))) >= 0.45
       and (position(' ' in trim(x.cp_executive)) = 0
            or extensions.similarity(lower(regexp_replace(trim(x.cp_executive), '^.*\s', '')), lower(regexp_replace(trim(max(case when e->>'label' = 'Vendor' then e->>'value' end)), '^.*\s', ''))) >= 0.4)
     order by c.jaine_id desc limit 1;
    if not found then continue; end if;
    update cpm.payouts set doc_id = f.jaine_id::text, updated_by = 'JainE Bill Recording', updated_at = now() where booking_id = x.booking_id and kind = x.kind and doc_id is null;
    out := out || jsonb_build_object('jaine_id', f.jaine_id, 'vendor', f.vendor, 'kind', x.kind, 'client', x.client_name, 'result', 'filled');
  end loop;
  insert into cpm.settings (key, value, updated_at) values ('last_bill_match', now()::text || ' ' || out::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return out;
end $$;
revoke all on function cpm.bill_match() from public, anon, authenticated;

-- run the new rules once over what is there
select cpm.recalc_brokerage(g.partner_id, g.quarter, g.project) from (select distinct on (partner_id, quarter, case when project in ('Dream Gurukul','Dream Ananta') then 'GA' else project end) partner_id, quarter, project from cpm.bookings where partner_id is not null) g;
select cpm.sync_one(id, false) from cpm.bookings where fv_booking_no is not null;
notify pgrst, 'reload schema';
