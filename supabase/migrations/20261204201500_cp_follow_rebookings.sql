-- 4 Dec 2026 (Ayush: "In CP for Customer Arup Bhawal the Flat changed and from cancelled to Active check" ... "fix all 4 and
-- make sure this does not happen again"). When a customer changes flat (or a booking is re-entered), Farvision cancels the old
-- booking number and opens a NEW one. The Booking Log only followed the old number, so the row showed Cancelled for ever.
-- Found 4: Arup Bhawal (D-8G -> D-8H), Arpan Banerjee, Sanjib Ghosh, Surajit Samanta.
--
-- Now, every sync: if Farvision says the row's booking is cancelled and the same customer has a newer ACTIVE booking in the same
-- business unit (booked on/after the old one, within 90 days of the cancellation, not already in the Booking Log), the row moves
-- to the new booking: Active again, new flat / consideration / unit type from Farvision, original booking date kept (the CP's
-- sale and its brokerage quarter do not move), no cancellation email (a queued one is withdrawn), history kept in
-- cpm.cancellations and the note.

-- the customer's newer active booking, if any
-- p_b = cpm.fv_booking() of the row's booking, already read by sync_one (reading it again per row is too slow)
create or replace function cpm.rebooking_of(p_id uuid, p_b jsonb) returns text
language sql stable security definer set search_path = '' as $$
  with bk as (select * from cpm.bookings where id = p_id),
       o as (select p_b b, bk.* from bk where bk.fv_booking_no is not null),
       reg as (select r from cust.import_batches ib, jsonb_array_elements(ib.raw_rows) r
                where ib.id = (select max(id) from cust.import_batches where import_type = 'booking_register' and status = 'completed'))
  select reg.r->>'bookingNo'
    from o, reg
   where (o.b->>'status') ~* 'cancel'
     and reg.r->>'bookingNo' <> o.fv_booking_no
     and coalesce(reg.r->>'status','') ~* 'active'
     and reg.r->>'businessUnit' = o.b->>'business_unit'
     and (cpm.name_fits(reg.r->>'customerName', o.b->>'customer') or cpm.name_fits(reg.r->>'customerName', split_part(o.client_name, '|', 1)))
     and (reg.r->>'bookingDate')::date >= coalesce(nullif(o.b->>'booking_date','')::date, o.booking_date)
     and (reg.r->>'bookingDate')::date <= coalesce(nullif(o.b->>'cancel_date','')::date, o.cancellation_date, (reg.r->>'bookingDate')::date) + 90
     and not exists (select 1 from cpm.bookings x where x.fv_booking_no = reg.r->>'bookingNo')
   order by (reg.r->>'bookingDate')::date, reg.r->>'bookingNo'
   limit 1
$$;

-- move a row to the customer's new booking
create or replace function cpm.follow_rebooking(p_id uuid, p_new text) returns void
language plpgsql security definer set search_path = '' as $$
declare bk cpm.bookings; nw cpm.bookings;
begin
  select * into bk from cpm.bookings where id = p_id; if bk.id is null or p_new is null then return; end if;
  update cpm.bookings set unit_status = 'Active', cancellation_date = null, cancellation_reason = null,
         review = nullif(regexp_replace(coalesce(review,''), '[^;]*cancel[^;]*;?\s*', '', 'gi'), ''), updated_at = now()
   where id = p_id;
  update cpm.emails set status = 'cancelled', why = 'Not sent: the customer rebooked in Farvision as ' || p_new
   where booking_id = p_id and kind = 'cancellation' and status in ('queued','approved');
  if bk.unit_status = 'Cancelled' then
    insert into cpm.cancellations (booking_id, prev_status, new_status, source_event, notify_status)
    values (p_id, 'Cancelled', 'Active', 'farvision:rebooked ' || bk.fv_booking_no || ' -> ' || p_new, 'rebooked - no email');
  end if;
  perform cpm.fill_from_fv(p_id, p_new);           -- new flat, unit type, consideration (unless billed), brokerage, milestones
  select * into nw from cpm.bookings where id = p_id;
  -- keep the original booking date: the CP's sale and its brokerage quarter stay where they were
  -- same unit re-entered (e.g. Dream World City '2/1-9C' -> Farvision 'Block-2' '9C'): keep the Booking Log's own flat label
  if bk.flat is not null and upper(regexp_replace(bk.flat, '^.*-', '')) = upper(regexp_replace(coalesce(nw.flat,''), '^.*-', '')) then
    update cpm.bookings set flat = bk.flat where id = p_id; nw.flat := bk.flat;
  end if;
  update cpm.bookings set booking_date = bk.booking_date, fy = bk.fy, quarter = bk.quarter, month = bk.month,
         note = concat_ws(' · ', nullif(note,''), 'Rebooked in Farvision: ' || bk.fv_booking_no || ' (' || coalesce(bk.flat,'-') || ') cancelled, now '
                || p_new || ' (' || coalesce(nw.flat,'-') || ') booked ' || to_char(nw.booking_date,'DD Mon YYYY') || '; original booking date kept'),
         updated_at = now()
   where id = p_id;
  if nw.quarter is distinct from bk.quarter then perform cpm.recalc_brokerage(bk.partner_id, nw.quarter, bk.project); end if;
  perform cpm.recalc_brokerage(bk.partner_id, bk.quarter, bk.project);
  perform cpm.sync_one(p_id, false);
end $$;

-- sync_one: right after reading Farvision, follow a rebooking (before the cancellation step, so no email is queued for a flat change)
do $$ declare f text := pg_get_functiondef('cpm.sync_one(uuid,boolean)'::regprocedure); begin
  if position('cpm.rebooking_of' in f) > 0 then return; end if;
  f := replace(f, 'who cpm.partners;', 'who cpm.partners; nb text;');
  f := replace(f, '  b := cpm.fv_booking(bk.fv_booking_no);',
    '  b := cpm.fv_booking(bk.fv_booking_no);' || chr(10) ||
    '  -- 4 Dec 2026: cancelled in Farvision but the customer rebooked (flat change) -> follow the new booking' || chr(10) ||
    '  if (b->>''status'') ~* ''cancel'' then nb := cpm.rebooking_of(p_id, b); if nb is not null then perform cpm.follow_rebooking(p_id, nb); return; end if; end if;');
  if position('cpm.rebooking_of' in f) = 0 or position('nb text;' in f) = 0 then raise exception 'sync_one patch did not apply'; end if;
  execute f;
end $$;

revoke all on function cpm.rebooking_of(uuid, jsonb), cpm.follow_rebooking(uuid, text) from public, anon, authenticated;
