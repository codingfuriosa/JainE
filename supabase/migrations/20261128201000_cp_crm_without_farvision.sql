-- CP Monitoring, 28 Nov 2026 (Ayush: "If FarVision has not been done then does that mean nothing will be added - the data which
-- can be put should be put and everything flexible").
-- 1. A CRM broker booking with no Farvision booking yet goes into the Booking Log at once (source 'manual', created_by 'CRM broker feed'),
--    with what the CRM gives: date, project, client, CP executive. Flat, unit type and consideration are not typed by hand: the booking form fills them and Farvision rechecks (Ayush 28 Nov).
--    Only for CRM bookings of the last 30 days; older ones with no Farvision booking and no booking form are left out (Review & add removed 28 Nov).
-- 2. When Farvision has the booking (same site, date -3..+10 days, client name close), cpm.crm_attach() fills the row from Farvision:
--    booking number, date, flat, unit type, consideration, parking, status, milestones; the brokerage is worked out again from the real
--    consideration (its place in the quarter is unchanged) unless its bill is already raised.
-- 3. A CRM entry that is a Booking Log row under another spelling (same CP executive + site, within 10 days, row not linked yet) is linked.
-- 4. cpm.link_fv(): link a row to a Farvision booking by hand (Booking Log drawer).
-- Applied by one-time cron 20:10 IST 28 Nov (no DDL in office hours).

-- Farvision "BLOCK D" + "4H" -> "D-4H", the way the Booking Log writes flats; flat_key compares flats however they are written
create or replace function cpm.flat_of(p_tower text, p_unit text) returns text language sql immutable set search_path = '' as $$
  select nullif(concat_ws('-', nullif(trim(regexp_replace(coalesce(p_tower,''), '^\s*(block|tower|blk|bldg)\.?\s*', '', 'i')), ''), nullif(trim(coalesce(p_unit,'')), '')), '')
$$;
create or replace function cpm.flat_key(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(upper(regexp_replace(regexp_replace(coalesce(p,''), '(block|tower|blk|bldg)', '', 'gi'), '[^A-Za-z0-9]', '', 'g')), '')
$$;

-- fill one Booking Log row from a Farvision booking
create or replace function cpm.fill_from_fv(p_id uuid, p_fv text) returns void language plpgsql security definer set search_path = '' as $$
declare b jsonb := cpm.fv_booking(p_fv); c record; bk cpm.bookings; d date; t record; ut text; fl text; i cpm.incentive_config; billed boolean;
begin
  if b->>'booking_date' is null then raise exception 'Booking % is not in Farvision''s imports', p_fv; end if;
  if exists (select 1 from cpm.bookings where fv_booking_no = p_fv and id <> p_id) then raise exception 'Booking % is already in the Booking Log', p_fv; end if;
  select * into bk from cpm.bookings where id = p_id; if bk.id is null then raise exception 'Booking not found'; end if;
  d := (b->>'booking_date')::date; select * into t from cpm.fy_quarter(d);
  fl := cpm.flat_of(b->>'tower', b->>'unit');
  -- unit type: Farvision's typology, else an earlier Booking Log row of the same flat, else what was typed
  ut := coalesce(cpm.unit_type_of(b->>'typology'),
                 (select x.unit_type from cpm.bookings x where x.id <> p_id and x.unit_type is not null and cpm.same_site(x.project, bk.project) and cpm.flat_key(x.flat) = cpm.flat_key(fl) order by x.booking_date desc limit 1));
  select * into c from cpm.fv_consideration(p_fv);
  billed := exists (select 1 from cpm.payouts p where p.booking_id = p_id and p.kind = 'brokerage' and p.bill_date is not null);
  -- the brokerage follows the real consideration (unless already billed); recalc_brokerage keeps its place in the quarter
  if not billed and c.amount is not null and c.amount is distinct from bk.consideration then
    update cpm.calc_snapshots set is_current = false where booking_id = p_id and kind = 'brokerage' and is_current;
  end if;
  update cpm.bookings set fv_booking_no = p_fv, booking_date = d, fy = t.fy, quarter = t.quarter, month = t.month,
         flat = coalesce(fl, flat), unit_type = coalesce(ut, unit_type),
         consideration = case when billed then consideration else coalesce(c.amount, consideration) end, car_parking = coalesce(c.parking, car_parking),
         unit_status = case when b->>'status' ~* 'cancel' then 'Cancelled' else unit_status end,
         review = case when c.amount is null then 'Consideration not found in Farvision''s Sales Details yet' end,
         note = coalesce(note || ' · ', '') || case when bk.consideration is not null and c.amount is not null and abs(bk.consideration - c.amount) >= 1 then 'Farvision consideration ' || c.amount::bigint || ' (was ' || bk.consideration::bigint || ' from the booking form / typed) · ' else '' end || 'Farvision ' || p_fv || ' linked ' || to_char(now() at time zone 'Asia/Kolkata', 'DD Mon YYYY'),
         updated_at = now()
   where id = p_id;
  perform cpm.recalc_brokerage(bk.partner_id, t.quarter, bk.project);
  i := cpm.incentive_for(bk.project, coalesce(ut, bk.unit_type), d);
  if i.id is not null and not exists (select 1 from cpm.calc_snapshots where booking_id = p_id and kind = 'incentive' and is_current) then
    insert into cpm.calc_snapshots (booking_id, kind, amount, config_version, created_by) values (p_id, 'incentive', i.amount, i.version, 'JainE');
  end if;
  insert into cpm.milestones (booking_id, source) values (p_id, 'farvision') on conflict do nothing;
  update cpm.rb_intimations set fv_booking_no = p_fv where booking_id = p_id;
  perform cpm.sync_one(p_id, false);
end $$;
revoke all on function cpm.fill_from_fv(uuid, text) from public, anon, authenticated;

-- by hand, from the Booking Log drawer (module people only)
create or replace function cpm.link_fv(p_id uuid, p_fv text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not cpm.can() then raise exception 'Not allowed'; end if;
  perform cpm.fill_from_fv(p_id, p_fv);
end $$;
revoke all on function cpm.link_fv(uuid, text) from public, anon;
grant execute on function cpm.link_fv(uuid, text) to authenticated;

-- every Booking Log row still without a Farvision booking: find it in the latest Booking Register
create or replace function cpm.crm_attach() returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; cand text[]; out jsonb := '[]'::jsonb;
begin
  perform set_config('cpm.internal', 'on', true);
  for r in select * from cpm.bookings where fv_booking_no is null and source <> 'excel' loop
    -- 1. the client's name (Farvision may book it weeks after the CRM: up to 180 days later)
    -- 2. if the name does not match: the flat typed in the Booking Log (Ayush 28 Nov: "if the name doesn't match, something else")
    select array_agg(x.bk) into cand from (
      select distinct b->>'bookingNo' bk
        from (select raw_rows from cust.import_batches where import_type = 'booking_register' and status = 'completed' order by imported_at desc limit 1) z,
             jsonb_array_elements(z.raw_rows) b
       where cpm.same_site(cpm.project_of(b->>'businessUnit'), r.project)
         and (b->>'bookingDate')::date between r.booking_date - 3 and r.booking_date + 180
         and cpm.name_close(b->>'customerName', r.client_name)
         and not exists (select 1 from cpm.bookings y where y.fv_booking_no = b->>'bookingNo')) x;
    if coalesce(cardinality(cand), 0) = 0 and cpm.flat_key(r.flat) is not null then
      select array_agg(x.bk) into cand from (
        select distinct b->>'bookingNo' bk
          from (select raw_rows from cust.import_batches where import_type = 'booking_register' and status = 'completed' order by imported_at desc limit 1) z,
               jsonb_array_elements(z.raw_rows) b
         where cpm.same_site(cpm.project_of(b->>'businessUnit'), r.project)
           and (b->>'bookingDate')::date >= r.booking_date - 3
           and cpm.flat_key(cpm.flat_of(b->>'tower', b->>'unitCode')) = cpm.flat_key(r.flat)
           and not (b->>'status' ~* 'cancel')
           and not exists (select 1 from cpm.bookings y where y.fv_booking_no = b->>'bookingNo')) x;
    end if;
    if coalesce(cardinality(cand), 0) = 1 then
      perform cpm.fill_from_fv(r.id, cand[1]);
      out := out || jsonb_build_object('client', r.client_name, 'fv', cand[1]);
    elsif coalesce(cardinality(cand), 0) > 1 then
      update cpm.bookings set review = 'More than one Farvision booking fits: ' || array_to_string(cand, ', ') || ' - link the right one in the drawer' where id = r.id;
    end if;
  end loop;
  perform cpm.form_fill_all();
  perform set_config('cpm.internal', 'off', true);
  return out;
end $$;
revoke all on function cpm.crm_attach() from public, anon, authenticated;

-- a CRM booking straight into the Booking Log, before Farvision
create or replace function cpm.crm_add(p_rb text) returns uuid language plpgsql security definer set search_path = '' as $$
declare r cpm.rb_intimations; t record; v_id uuid;
begin
  select * into r from cpm.rb_intimations where id::text = p_rb; if r.id is null or r.booked_date is null then return null; end if;
  if exists (select 1 from cpm.bookings where rb_id = r.id::text) then return null; end if;
  select * into t from cpm.fy_quarter(r.booked_date);
  insert into cpm.bookings (source, rb_id, booking_date, fy, quarter, month, cp_executive, project, client_name, unit_status, note, review, created_by)
  values ('manual', r.id::text, r.booked_date, t.fy, t.quarter, t.month, nullif(trim(regexp_replace(coalesce(r.broker,''), '\s+', ' ', 'g')), ''), cpm.project_of(r.project),
          initcap(trim(regexp_replace(r.customer, '\s+', ' ', 'g'))), 'Active',
          'From the CRM (lead ' || coalesce(r.lead_id::text,'-') || ', sales: ' || coalesce(r.sales_executive,'-') || ', CRM company: ' || coalesce(r.company,'-') || ')',
          'Not in Farvision yet - flat, consideration and milestones fill in from the booking form, then Farvision rechecks them', 'CRM broker feed')
  returning id into v_id;
  insert into cpm.milestones (booking_id, source) values (v_id, 'farvision') on conflict do nothing;
  update cpm.rb_intimations set booking_id = v_id, match_note = 'Added from the CRM - waiting for Farvision' where id = r.id;
  perform cpm.form_fill(v_id);   -- the booking form's transcription, until Farvision has it
  return v_id;
end $$;
revoke all on function cpm.crm_add(text) from public, anon, authenticated;

-- the nightly CRM match, now adding what it can
create or replace function cpm.rb_match(p_from date, p_to date) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; cand text[]; bid uuid; out jsonb := '[]'::jsonb; note text; n int;
begin
  perform set_config('cpm.internal', 'on', true);
  perform cpm.link_pending();
  -- rows added by hand carry the CRM id
  update cpm.rb_intimations x set booking_id = b.id, match_note = coalesce(x.match_note, 'Added from the CRM')
    from cpm.bookings b where x.booking_id is null and b.rb_id = x.id::text;
  out := out || jsonb_build_object('attached', cpm.crm_attach());
  for r in select * from cpm.rb_intimations where booked_date between p_from and p_to and booking_id is null order by booked_on loop
    bid := null;
    select id into bid from cpm.bookings b where cpm.name_close(r.customer, b.client_name) and b.booking_date between r.booked_date - 10 and r.booked_date + 10
       and cpm.same_site(b.project, cpm.project_of(r.project)) order by abs(b.booking_date - r.booked_date) limit 1;
    -- the same deal under another spelling: same CP executive and site within 10 days, and that row has no CRM link yet
    if bid is null then
      select count(*), (array_agg(b.id order by abs(b.booking_date - r.booked_date)))[1] into n, bid from cpm.bookings b
       where b.rb_id is null and cpm.same_site(b.project, cpm.project_of(r.project)) and b.booking_date between r.booked_date - 10 and r.booked_date + 10
         and (cpm.name_close(r.broker, b.cp_executive) or extensions.similarity(cpm.norm(r.broker), cpm.norm(b.cp_executive)) >= 0.35);
      if n <> 1 then bid := null; end if;
    end if;
    -- the booking form of the same CRM lead names the client as booked (e.g. CRM "Amit agarwal" = form "Amit Ghosh")
    if bid is null and r.lead_id is not null then
      select b.id into bid from acc.booking_audits au join cpm.bookings b
          on cpm.name_close(au.result->'fields'->'customer_name'->>'value', split_part(b.client_name, '|', 1))
         and cpm.same_site(b.project, cpm.project_of(r.project)) and b.booking_date between r.booked_date - 10 and r.booked_date + 10
       where au.result->'crm_lead'->>'lead_id' = r.lead_id::text order by abs(b.booking_date - r.booked_date) limit 1;
    end if;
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
         and (b->>'bookingDate')::date between r.booked_date - 3 and r.booked_date + 180
         and cpm.name_close(b->>'customerName', r.customer)) x;
    if coalesce(cardinality(cand), 0) = 1 and exists (select 1 from cpm.bookings where fv_booking_no = cand[1]) then
      select id into bid from cpm.bookings where fv_booking_no = cand[1];
      update cpm.bookings set rb_id = coalesce(rb_id, r.id::text) where id = bid;
      update cpm.rb_intimations set fv_booking_no = cand[1], booking_id = bid, match_note = 'Already in the Booking Log' where id = r.id;
      continue;
    elsif coalesce(cardinality(cand), 0) = 1 then
      -- (not add_booking: it checks the signed-in user, and this runs from cron)
      bid := cpm.crm_add(r.id::text);
      perform cpm.fill_from_fv(bid, cand[1]);
      update cpm.bookings set source = 'farvision' where id = bid;
      update cpm.rb_intimations set fv_booking_no = cand[1], booking_id = bid, match_note = 'Added to the Booking Log' where id = r.id;
      out := out || jsonb_build_object('id', r.id, 'client', r.customer, 'result', 'added', 'fv', cand[1]);
      continue;
    end if;
    -- not in Farvision (yet), or more than one fits: a recent one goes in now with the CRM's data; Farvision fills it in later
    if r.booked_date >= current_date - 30 or exists (select 1 from acc.booking_audits au where au.result->'crm_lead'->>'lead_id' = r.lead_id::text) then
      bid := cpm.crm_add(r.id::text);
      if cardinality(cand) > 1 then
        update cpm.bookings set review = 'More than one Farvision booking fits: ' || array_to_string(cand, ', ') || ' - link the right one in the drawer' where id = bid;
      end if;
      out := out || jsonb_build_object('id', r.id, 'client', r.customer, 'result', 'added from the CRM, waiting for Farvision');
      continue;
    end if;
    note := case when coalesce(cardinality(cand), 0) = 0 then 'No Farvision booking or booking form for this client'
                 else 'More than one Farvision booking fits: ' || array_to_string(cand, ', ') end;
    update cpm.rb_intimations set match_note = note where id = r.id;
    out := out || jsonb_build_object('id', r.id, 'client', r.customer, 'booked', r.booked_date, 'result', note);
  end loop;
  perform set_config('cpm.internal', 'off', true);
  return out;
end $$;
revoke all on function cpm.rb_match(date, date) from public, anon, authenticated;
grant execute on function cpm.rb_match(date, date) to service_role;

-- 5. Until Farvision has it: take the booking from the Booking Form flow's transcription (acc.booking_audits.result, the AI read of
--    the "Receiving Booking Form" case) - Ayush 28 Nov: "take data from Booking Form Flow Transcription temporarily and then just check
--    with FarVision". Found by the CRM lead id (crm_lead.lead_id), else client name + site + date. Fills client (co-applicants too),
--    flat, unit type, sq ft, rate, list rate / discount, consideration (unit price + PLC + floor rise + parking), and the CP when the
--    form's booking agent names a known Channel Partner and none is chosen. fill_from_fv() later overwrites with Farvision and notes
--    any difference.
create or replace function cpm.num(p text) returns numeric language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(coalesce(p,''), '[^0-9.]', '', 'g'), '')::numeric
$$;
create or replace function cpm.form_fill(p_id uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare bk cpm.bookings; lead bigint; a record; f jsonb; blk text; fl text; v_amt numeric; v_lst numeric; v_rate numeric; v_sba numeric; ic cpm.incentive_config; pid bigint; nm text; co text;
begin
  select * into bk from cpm.bookings where id = p_id; if bk.id is null or bk.fv_booking_no is not null then return false; end if;
  select x.lead_id into lead from cpm.rb_intimations x where x.id::text = bk.rb_id;
  select c.id case_id, c.case_no, c.created_at, au.result into a from acc.booking_audits au join acc.flow_cases c on c.id = au.case_id
   where au.result is not null and c.title = 'Receiving Booking Form'
     and ((lead is not null and au.result->'crm_lead'->>'lead_id' = lead::text)
       or (cpm.name_close(au.result->'fields'->'customer_name'->>'value', split_part(bk.client_name, '|', 1))
           and cpm.same_site(cpm.project_of(au.result->'fields'->'project_name'->>'value'), bk.project)
           and c.created_at::date between bk.booking_date - 3 and bk.booking_date + 10))
   order by (au.result->'crm_lead'->>'lead_id' = lead::text) desc nulls last, c.created_at desc limit 1;
  if a.case_id is null then return false; end if;
  f := a.result->'fields';
  blk := substring(upper(coalesce(f->'block'->>'value','')) from '^\s*(?:BLOCK|TOWER|BLK)?\s*([0-9A-Z]+(?:[/-][0-9A-Z]+)*)');
  fl := cpm.flat_of(blk, nullif(f->'flat'->>'value','NIL'));
  v_sba := cpm.num(f->'area_sqft'->>'value'); v_rate := cpm.num(f->'base_rate'->>'value');
  v_amt := coalesce(cpm.num(a.result->>'unit_price'), v_sba * v_rate);
  if v_amt is not null then v_amt := v_amt + coalesce(cpm.num(nullif(f->'plc'->>'value','NIL')),0) + coalesce(cpm.num(nullif(f->'flc'->>'value','NIL')),0) + coalesce(cpm.num(nullif(a.result->>'parking_value','NIL')),0); end if;
  -- list rate from the cost-sheet check, e.g. "4,370 - 4,050 = 320/-"
  select cpm.num(substring(p->>'why' from '^\s*([0-9,]+)\s*-')) into v_lst from jsonb_array_elements(coalesce(a.result->'cost_sheet_verdict'->'parts','[]'::jsonb)) p where p->>'what' = 'the base rate' limit 1;
  select string_agg(initcap(x->>'person'), ' | ') into co from jsonb_array_elements(coalesce(a.result->'kyc'->'people','[]'::jsonb)) x where coalesce((x->>'is_applicant')::boolean,false) = false and x->>'person' is not null;
  nm := initcap(f->'customer_name'->>'value');
  if bk.partner_id is null and f->'booking_agent'->>'value' is not null then
    select pt.id into pid from cpm.partners pt where cpm.norm(f->'booking_agent'->>'value') like '%' || cpm.norm(pt.name) || '%' order by length(pt.name) desc limit 1;
  end if;
  update cpm.bookings set
     client_name = case when nm is not null then nm || coalesce(' | ' || co, '') else client_name end,
     flat = coalesce(fl, flat), unit_type = coalesce(cpm.unit_type_of(nullif(f->'bhk'->>'value','NIL') || ' BHK'), unit_type),
     sba = coalesce(v_sba, bk.sba), rate = coalesce(v_rate, bk.rate), std_rate = coalesce(v_lst, bk.std_rate),
     discount = case when v_lst > v_rate and v_sba is not null then v_sba * (v_lst - v_rate) else bk.discount end,
     consideration = coalesce(v_amt, consideration), car_parking = coalesce(car_parking, nullif(a.result->>'parking_value','NIL') is not null),
     partner_id = coalesce(partner_id, pid),
     note = coalesce(note || ' · ', '') || 'Booking form (flow case ' || a.case_no || '): agent ' || coalesce(f->'booking_agent'->>'value','-'),
     review = 'From the booking form - Farvision will confirm flat, consideration and milestones', updated_at = now()
   where id = p_id;
  select * into bk from cpm.bookings where id = p_id;
  ic := cpm.incentive_for(bk.project, bk.unit_type, bk.booking_date);
  if ic.id is not null and not exists (select 1 from cpm.calc_snapshots where booking_id = p_id and kind = 'incentive' and is_current) then
    insert into cpm.calc_snapshots (booking_id, kind, amount, config_version, created_by) values (p_id, 'incentive', ic.amount, ic.version, 'JainE');
  end if;
  return true;
end $$;
revoke all on function cpm.form_fill(uuid) from public, anon, authenticated;

-- crm_attach: rows still not in Farvision are filled from the booking form (once: only while they have no consideration)
create or replace function cpm.form_fill_all() returns int language plpgsql security definer set search_path = '' as $$
declare r record; k int := 0;
begin
  for r in select id from cpm.bookings where fv_booking_no is null and source <> 'excel' and consideration is null loop
    if cpm.form_fill(r.id) then k := k + 1; end if;
  end loop;
  return k;
end $$;
revoke all on function cpm.form_fill_all() from public, anon, authenticated;

-- the daytime Farvision sync (13:00 IST, after the import) also fills in rows that were waiting for Farvision
select cron.unschedule(jobid) from cron.job where jobname = 'cpm_farvision_daily';
select cron.schedule('cpm_farvision_daily', '30 7 * * *', $c$ select cpm.crm_attach(); select cpm.sync_farvision(); $c$);

-- run once now
select cpm.crm_attach();
notify pgrst, 'reload schema';
