-- CP BOOKING MONITORING - the logic (26 Nov 2026). See 20261126200500_cp_booking_monitoring.sql for the tables.
--   cpm.project_of(bu)          Farvision business unit -> project name used here
--   cpm.fv_booking(bk)          a Farvision booking (latest Booking Register + Sales Details import)
--   cpm.fv_consideration(bk)    Consideration Value = Unit Cost + PLC + Floor rise (FLC/FRC) + Parking + Higher Specification
--                               (basic amounts; EDC, GST, maintenance, legal, club, electricity... left out). Checked 26 Nov
--                               against the Channel Sales tracker: same figure for 37 of 43 bookings, the rest differ by
--                               later discounts / parking changes.
--   cpm.slab_for / incentive_for  the effective-dated configuration; null when none is set (never invented)
--   cpm.add_booking(...)        a CP booking from a Farvision booking: brokerage and incentive worked out once and LOCKED
--   cpm.sync_farvision()        daily: milestones (10% / 20% paid, agreement), cancellations; queues (never sends) the
--                               invoice-request email when brokerage becomes payable and the cancellation email
-- Applied by the one-time cron cpm_schema_once (20:05 IST 26 Nov).
create or replace function cpm.project_of(bu text) returns text language sql immutable as $$
  select case when bu ~* 'gurukul' then 'Dream Gurukul' when bu ~* 'ananta' then 'Dream Ananta' when bu ~* 'pailan' then 'Dream World City'
    when bu ~* 'dream one' then 'Dream One' when bu ~* 'exotica' then 'Dream Exotica' when bu ~* 'valley' then 'Dream Valley'
    when bu ~* 'ecocity|eco city' then 'Dream Eco City' when bu ~* 'manor' then 'Dream Residency Manor' when bu ~* 'diamond' then 'Dream Diamond'
    when bu ~* 'palazzo' then 'Dream Palazzo' when bu ~* 'excellency' then 'Dream Excellency' else initcap(bu) end
$$;
create or replace function cpm.unit_type_of(t text) returns text language sql immutable as $$
  select case when t ~* 'pent' then 'Penthouse' when t ~* 'bungalow|duplex|row' then 'Bungalow'
    when t ~ '\d' and t ~* 'bhk' then (round(substring(t from '(\d+(\.\d+)?)')::numeric))::int || ' BHK'
    when t ~* 'rk|studio' then '1 RK' else nullif(trim(t),'') end
$$;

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
    'typology', (select r->>'typology' from sd),
    'agreement_date', (select r->>'agreementDate' from sd))
$$;

create or replace function cpm.fv_consideration(bk text, out amount numeric, out parking boolean) language sql stable security definer set search_path = '' as $$
  with sd as (select r from cust.import_batches b, jsonb_array_elements(b.raw_rows) r
               where b.import_type = 'sales_details' and b.status = 'completed' and r->>'bookingNo' = bk order by b.imported_at desc limit 1),
       it as (select i->>'component' c, coalesce((i->>'basicAmount')::numeric, 0) v from sd, jsonb_array_elements(sd.r->'costItems') i)
  select nullif(sum(v) filter (where c ~* '^(unit cost|plc|flc|frc|floor|vehicle parking|car parking|parking|higher spec)'), 0),
         coalesce(bool_or(c ~* 'parking' and v > 0), false)
  from it
$$;

create or replace function cpm.fy_quarter(d date, out fy text, out quarter text, out month text) language sql immutable as $$
  select 'FY' || y || '-' || right((y + 1)::text, 2),
         'FY' || y || '-' || right((y + 1)::text, 2) || ' Q' || case when extract(month from d) between 4 and 6 then 1 when extract(month from d) between 7 and 9 then 2 when extract(month from d) between 10 and 12 then 3 else 4 end,
         to_char(d, 'YYYY-MM')
  from (select case when extract(month from d) >= 4 then extract(year from d)::int else extract(year from d)::int - 1 end y) s
$$;

create or replace function cpm.slab_for(p_project text, p_date date, p_count int) returns cpm.slab_config language sql stable set search_path = '' as $$
  select * from cpm.slab_config where project = p_project and p_date >= effective_from and (effective_to is null or p_date <= effective_to)
     and p_count >= min_count and (max_count is null or p_count <= max_count) and not needs_confirm
   order by effective_from desc, id desc limit 1
$$;
create or replace function cpm.incentive_for(p_project text, p_unit text, p_date date) returns cpm.incentive_config language sql stable set search_path = '' as $$
  select * from cpm.incentive_config where project = p_project and p_date >= effective_from and (effective_to is null or p_date <= effective_to)
     and (lower(unit_type) = lower(coalesce(p_unit,'')) or unit_type = 'Any') and not needs_confirm
   order by (lower(unit_type) = lower(coalesce(p_unit,''))) desc, effective_from desc, id desc limit 1
$$;

-- remember a CP's email: a new one becomes the primary, the old one is kept among the extra addresses
create or replace function cpm.remember_email(p_partner bigint, p_email text) returns void language plpgsql security invoker set search_path = '' as $$
declare e text := lower(trim(coalesce(p_email,''))); cur cpm.partners;
begin
  if p_partner is null or e = '' then return; end if;
  select * into cur from cpm.partners where id = p_partner;
  if lower(coalesce(cur.primary_email,'')) = e then return; end if;
  update cpm.partners set primary_email = e,
         extra_emails = (select array_agg(distinct x) from unnest(cur.extra_emails || coalesce(nullif(lower(cur.primary_email),''), null)) x where x is not null and x <> e),
         updated_at = now()
   where id = p_partner;
end $$;

-- a CP booking from a Farvision booking. Brokerage % from the slab for this CP's count in the project + quarter, worked
-- out ONCE and locked; incentive from project + unit type. Missing configuration -> no amount, the booking is flagged.
create or replace function cpm.add_booking(p_fv text, p_partner bigint, p_exec text, p_email text, p_total_cost numeric default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare b jsonb := cpm.fv_booking(p_fv); c record; d date; t record; proj text; ut text; n int; s cpm.slab_config; i cpm.incentive_config; v_id uuid; rev text[] := '{}';
begin
  if not cpm.can() then raise exception 'Not allowed'; end if;
  if b->>'booking_date' is null then raise exception 'Booking % is not in Farvision''s imports', p_fv; end if;
  if exists (select 1 from cpm.bookings where fv_booking_no = p_fv) then raise exception 'Booking % is already in the Booking Log', p_fv; end if;
  d := (b->>'booking_date')::date; select * into t from cpm.fy_quarter(d); proj := cpm.project_of(b->>'business_unit'); ut := cpm.unit_type_of(b->>'typology');
  select * into c from cpm.fv_consideration(p_fv);
  if c.amount is null then rev := rev || 'Consideration not found in Farvision''s Sales Details yet'; end if;
  insert into cpm.bookings (source, fv_booking_no, booking_date, fy, quarter, month, partner_id, cp_executive, cp_email, project, client_name, unit_type, flat,
                            consideration, total_cost, car_parking, unit_status, note, created_by)
  values ('farvision', p_fv, d, t.fy, t.quarter, t.month, p_partner, nullif(trim(p_exec),''), nullif(lower(trim(p_email)),''), proj, initcap(regexp_replace(b->>'customer', '^(Mr|Mrs|Ms|Dr)\.?\s*', '', 'i')),
          ut, trim(coalesce(b->>'tower','') || ' ' || coalesce(b->>'unit','')), c.amount, p_total_cost, c.parking,
          case when b->>'status' ~* 'cancel' then 'Cancelled' else 'Active' end, p_note, app.current_user_email())
  returning bookings.id into v_id;
  perform cpm.remember_email(p_partner, p_email);
  -- this CP's qualifying (not cancelled) bookings in the project and quarter, this one included
  select count(*) into n from cpm.bookings x where x.partner_id = p_partner and x.project = proj and x.quarter = t.quarter and x.unit_status = 'Active' and x.booking_date <= d;
  s := cpm.slab_for(proj, d, greatest(n,1));
  if s.id is not null and c.amount is not null then
    insert into cpm.calc_snapshots (booking_id, kind, pct, slab, qtr_count, base_value, amount, config_version, created_by)
    values (v_id, 'brokerage', s.pct, s.min_count || coalesce('-' || s.max_count, '+'), greatest(n,1), c.amount, round(c.amount * s.pct, 2), s.version, app.current_user_email());
  elsif s.id is null then rev := rev || ('No brokerage slab set for ' || proj || ' on ' || to_char(d,'DD Mon YYYY') || ' - set it in Settings'); end if;
  i := cpm.incentive_for(proj, ut, d);
  if i.id is not null then
    insert into cpm.calc_snapshots (booking_id, kind, amount, config_version, created_by) values (v_id, 'incentive', i.amount, i.version, app.current_user_email());
  else rev := rev || ('No executive incentive set for ' || proj || coalesce(' ' || ut, '') || ' - set it in Settings'); end if;
  insert into cpm.milestones (booking_id, source) values (v_id, 'farvision') on conflict do nothing;
  if cardinality(rev) > 0 then update cpm.bookings set review = array_to_string(rev, '; ') where bookings.id = v_id; end if;
  perform cpm.sync_one(v_id, false);
  return v_id;
end $$;

-- one booking against Farvision: milestones (never go back from Done), cancellation / reactivation. p_notify = queue emails
create or replace function cpm.sync_one(p_id uuid, p_notify boolean default true) returns void language plpgsql security definer set search_path = '' as $$
declare bk cpm.bookings; b jsonb; total numeric; d10 date; d20 date; agr date; paid numeric; old cpm.milestones; nowp boolean; ncan int; who cpm.partners;
begin
  select * into bk from cpm.bookings where id = p_id; if bk.fv_booking_no is null then return; end if;
  b := cpm.fv_booking(bk.fv_booking_no);
  -- payments: receipts on the flat (not reversed), in date order, against the total consideration
  select s.total_consideration into total from cust.units u join cust.outstanding_snapshot s on s.unit_id = u.id and s.is_current and s.deleted_at is null
   where u.booking_no = bk.fv_booking_no and u.deleted_at is null order by u.id desc limit 1;
  if total > 0 then
    with r as (select m.receipt_date, sum(m.total_amount) over (order by m.receipt_date, m.id) cum
                 from cust.money_receipts m join cust.units u on u.id = m.unit_id
                where u.booking_no = bk.fv_booking_no and m.is_current and m.deleted_at is null and not coalesce(m.is_reversed,false))
    select min(receipt_date) filter (where cum >= total * 0.10), min(receipt_date) filter (where cum >= total * 0.20), max(cum) / total into d10, d20, paid from r;
  end if;
  select coalesce((select fc.agreement_date from cust.farvision_contacts fc where fc.booking_no = bk.fv_booking_no and fc.is_current and fc.deleted_at is null and fc.agreement_date is not null limit 1),
                  nullif(b->>'agreement_date','')::date) into agr;
  select * into old from cpm.milestones where booking_id = p_id;
  insert into cpm.milestones (booking_id, p10, p10_date, p20, p20_date, agreement, agreement_date, paid_pct, source, synced_at)
  values (p_id, d10 is not null, d10, d20 is not null, d20, agr is not null, agr, paid, 'farvision', now())
  on conflict (booking_id) do update set
    p10 = cpm.milestones.p10 or excluded.p10, p10_date = coalesce(cpm.milestones.p10_date, excluded.p10_date),
    p20 = cpm.milestones.p20 or excluded.p20, p20_date = coalesce(cpm.milestones.p20_date, excluded.p20_date),
    agreement = cpm.milestones.agreement or excluded.agreement, agreement_date = coalesce(cpm.milestones.agreement_date, excluded.agreement_date),
    paid_pct = excluded.paid_pct, synced_at = now();
  select brokerage_payable into nowp from cpm.milestones where booking_id = p_id;
  select * into who from cpm.partners where id = bk.partner_id;
  -- brokerage just became payable -> the invoice-request email waits for approval (CP email monitoring is off, so nobody can
  -- be sure the CP has not already sent an invoice or replied; Ayush 26 Nov: never sent without that check)
  if p_notify and nowp and not coalesce(old.brokerage_payable, false) and bk.unit_status = 'Active'
     and not exists (select 1 from cpm.payouts p where p.booking_id = p_id and p.kind = 'brokerage' and (p.email_sent_on is not null or p.bill_date is not null)) then
    insert into cpm.emails (booking_id, partner_id, kind, recipient, subject, body, status, why, event_key)
    values (p_id, bk.partner_id, 'invoice_request', coalesce(bk.cp_email, who.primary_email),
      'Brokerage Invoice Request – ' || bk.project || ' | ' || bk.client_name || ' | ' || coalesce(bk.flat,''),
      'Dear ' || coalesce(who.name,'Partner') || E',\n\nWe are pleased to inform you that the booking of ' || bk.client_name || ' at ' || bk.project || ', Unit ' || coalesce(bk.flat,'') ||
      E', has successfully reached the required payment and documentation milestones.\n\nYou may now proceed with raising your brokerage invoice for this booking.\n\n' ||
      E'We request you to kindly share the duly prepared brokerage invoice with our CP Team so that the necessary verification and further processing can be initiated.\n\n' ||
      E'Please ensure that the invoice contains the relevant booking and billing details to facilitate smooth processing.\n\n' ||
      E'Should you require any clarification or assistance, please feel free to reach out to us.\n\nWarm regards,\nThe Jain Group',
      'queued', case when coalesce(bk.cp_email, who.primary_email) is null then 'No CP email - add it, then approve' else 'Check that the CP has not already sent an invoice or replied, then approve' end,
      'invoice:' || p_id) on conflict (event_key) do nothing;
  end if;
  -- cancellation / reactivation from Farvision's status
  if (b->>'status') ~* 'cancel' and bk.unit_status = 'Active' then
    update cpm.bookings set unit_status = 'Cancelled', review = concat_ws('; ', nullif(review,''), 'Cancelled in Farvision - cancellation date not given by Farvision; please enter it'), updated_at = now() where id = p_id;
    insert into cpm.cancellations (booking_id, prev_status, new_status, source_event, notify_status) values (p_id, 'Active', 'Cancelled', 'farvision:' || bk.fv_booking_no, case when p_notify then 'queued' else 'history - no email' end);
    select count(*) into ncan from cpm.cancellations where booking_id = p_id and new_status = 'Cancelled';
    if p_notify then
      insert into cpm.emails (booking_id, partner_id, kind, recipient, subject, body, status, why, event_key)
      values (p_id, bk.partner_id, 'cancellation', coalesce(bk.cp_email, who.primary_email),
        'Booking Status Update – ' || bk.project || ' | ' || bk.client_name || ' | ' || coalesce(bk.flat,''),
        'Dear ' || coalesce(who.name,'Partner') || E',\n\nThis is to inform you that the booking associated with the following unit has been marked as cancelled in our records.\n\nBooking Details:\n' ||
        '- Client Name: ' || bk.client_name || E'\n- Project: ' || bk.project || E'\n- Unit Type: ' || coalesce(bk.unit_type,'') || E'\n- Flat Details: ' || coalesce(bk.flat,'') ||
        E'\n- Original Booking Date: ' || to_char(bk.booking_date,'DD Mon YYYY') || E'\n- Cancellation Date: {{Cancellation Date}}\n\n' ||
        E'We are sharing this update solely for your information and to ensure that your records remain up to date.\n\n' ||
        E'Please note that this communication relates exclusively to the cancellation of the flat booking. It should not be interpreted as any decision or communication regarding the settlement of brokerage or executive incentives.\n\n' ||
        E'For any clarification, please feel free to contact our CP Team.\n\nWarm regards,\nThe Jain Group',
        'queued', 'Enter the cancellation date on the booking, then approve', 'cancel:' || p_id || ':' || ncan) on conflict (event_key) do nothing;
    end if;
  elsif coalesce(b->>'status','') ~* 'active' and bk.unit_status = 'Cancelled' and exists (select 1 from cpm.cancellations x where x.booking_id = p_id and x.source_event like 'farvision:%') then
    update cpm.bookings set unit_status = 'Active', cancellation_date = null, updated_at = now() where id = p_id;
    insert into cpm.cancellations (booking_id, prev_status, new_status, source_event, notify_status) values (p_id, 'Cancelled', 'Active', 'farvision:' || bk.fv_booking_no, 'reactivated');
  end if;
end $$;

create or replace function cpm.sync_farvision() returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select id from cpm.bookings where fv_booking_no is not null loop perform cpm.sync_one(r.id, true); n := n + 1; end loop;
  insert into cpm.settings (key, value) values ('last_farvision_sync', now()::text) on conflict (key) do update set value = excluded.value, updated_at = now();
  return n;
end $$;
-- the page's "Sync now" button (module people only)
create or replace function cpm.sync_now() returns integer language plpgsql security definer set search_path = '' as $$
begin if not cpm.can() then raise exception 'Not allowed'; end if; return cpm.sync_farvision(); end $$;
revoke all on function cpm.sync_farvision() from public, anon, authenticated;
revoke all on function cpm.sync_one(uuid, boolean) from public, anon, authenticated;
grant execute on function cpm.sync_now(), cpm.add_booking(text, bigint, text, text, numeric, text), cpm.fv_booking(text), cpm.fv_consideration(text), cpm.remember_email(bigint, text) to authenticated;
revoke all on function cpm.fv_booking(text), cpm.fv_consideration(text) from anon;

-- Farvision's 2026-27 bookings not in the Booking Log yet, for "Add booking" (module people only)
create or replace function cpm.fv_candidates(p_from date default '2026-04-01') returns table (booking_no text, booking_date date, project text, customer text, flat text, status text)
language sql stable security definer set search_path = '' as $$
  select r->>'bookingNo', (r->>'bookingDate')::date, cpm.project_of(r->>'businessUnit'), r->>'customerName', trim(coalesce(r->>'tower','') || ' ' || coalesce(r->>'unitCode','')), r->>'status'
    from (select raw_rows from cust.import_batches where import_type = 'booking_register' and status = 'completed' order by imported_at desc limit 1) b, jsonb_array_elements(b.raw_rows) r
   where cpm.can() and (r->>'bookingDate')::date >= p_from and not exists (select 1 from cpm.bookings x where x.fv_booking_no = r->>'bookingNo')
   order by 2 desc
$$;
grant execute on function cpm.fv_candidates(date) to authenticated;

-- every morning 13:00 IST, after the Farvision import (11:40-11:50 IST)
select cron.unschedule(jobid) from cron.job where jobname = 'cpm_farvision_daily';
select cron.schedule('cpm_farvision_daily', '30 7 * * *', $c$ select cpm.sync_farvision(); $c$);
notify pgrst, 'reload schema';
