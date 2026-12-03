-- 3 Dec 2026 (Ayush: "check everything the date as well"): the Bill Recording matcher checks dates before it gives a Doc ID.
--  * a bill dated before the booking is never matched to it
--  * an executive payment only gets a bill entered from 3 days before to 30 days after its form date, and never one entered
--    after the payment was made (Doc 831, entered 23 Nov, had gone onto a 50% paid on 8 Jul)
--  * a bill that repeats one already used (same vendor, amount and bill date - Doc 728 repeated Doc 229) is not matched
-- Applied by one-time cron cpm_bill_dates_once 20:15 IST 3 Dec (no schema changes 09:00-20:00 IST).

create or replace function cpm.bill_is_repeat(p_jaine int) returns boolean language sql stable security definer set search_path = '' as $f$
  with d as (
    select c.jaine_id,
      lower(regexp_replace(max(case when e->>'label' = 'Vendor' then e->>'value' end), '[^A-Za-z]', '', 'g')) v,
      nullif(regexp_replace(max(case when e->>'label' = 'Amount' then e->>'value' end), '[^0-9.]', '', 'g'), '')::numeric a,
      max(case when e->>'label' = 'Bill Date' then e->>'value' end) bd
    from acc.flow_cases c, jsonb_array_elements(case when jsonb_typeof(c.trigger_details) = 'array' then c.trigger_details else '[]'::jsonb end) e
    where c.title ilike '%bill record%' group by c.jaine_id)
  select exists (select 1 from d me join d o on o.jaine_id <> me.jaine_id and o.v = me.v and o.a = me.a and o.bd = me.bd
                  where me.jaine_id = p_jaine and exists (select 1 from cpm.payouts po where po.doc_id = o.jaine_id::text));
$f$;

do $$ declare f text := pg_get_functiondef('cpm.bill_match()'::regprocedure); n int := 0; begin
  -- brokerage: the bill's own date may not be before the booking
  f := replace(f, '    select b.id, b.client_name, s1.amount into bk from cpm.bookings b',
                  '    select b.id, b.client_name, s1.amount, b.booking_date into bk from cpm.bookings b'); n := n + (position('s1.amount, b.booking_date into bk' in f) > 0)::int;
  f := replace(f, '    if bk.id is null then continue; end if;',
                  '    if bk.id is null then continue; end if;' || chr(10) ||
                  '    if coalesce(case when f.bdate ~ ''^\d{4}-\d{2}-\d{2}$'' then f.bdate::date end, f.cdate) < bk.booking_date or cpm.bill_is_repeat(f.jaine_id) then continue; end if;   -- 3 Dec 2026: dates + repeats'); n := n + (position('3 Dec 2026: dates + repeats' in f) > 0)::int;
  -- executive: bill entered within 3 days before .. 30 days after the form date, never after the payment
  f := replace(f, '    select po.booking_id, po.kind, po.bill_date, b.cp_executive, b.client_name from cpm.payouts po',
                  '    select po.booking_id, po.kind, po.bill_date, po.paid_date, b.booking_date, b.cp_executive, b.client_name from cpm.payouts po'); n := n + (position('po.paid_date, b.booking_date, b.cp_executive' in f) > 0)::int;
  f := replace(f, '     where c.title ilike ''%bill record%'' and c.created_at::date >= x.bill_date - 3',
                  '     where c.title ilike ''%bill record%'' and c.created_at::date >= x.bill_date - 3' || chr(10) ||
                  '       and (c.created_at at time zone ''Asia/Kolkata'')::date <= x.bill_date + 30 and (x.paid_date is null or (c.created_at at time zone ''Asia/Kolkata'')::date <= x.paid_date)   -- 3 Dec 2026' || chr(10) ||
                  '       and not cpm.bill_is_repeat(c.jaine_id)'); n := n + (position('x.bill_date + 30' in f) > 0)::int;
  if n <> 4 then raise exception 'bill_match text not as expected (% of 4)', n; end if;
  execute f;
end $$;

do $$ declare f text := pg_get_functiondef('cpm.exec_bill_dates()'::regprocedure); n int := 0; begin
  f := replace(f, 'select c.jaine_id, c.created_at, (c.created_at at time zone ''Asia/Kolkata'')::date cdate, max(case when e->>''label'' = ''Vendor'' then e->>''value'' end) vendor',
                  'select c.jaine_id, c.created_at, (c.created_at at time zone ''Asia/Kolkata'')::date cdate, max(case when e->>''label'' = ''Vendor'' then e->>''value'' end) vendor,' || chr(10) ||
                  '           max(case when e->>''label'' = ''Bill Date'' then e->>''value'' end) bdate'); n := n + (position(' bdate' in f) > 0)::int;
  f := replace(f, '    if f.vendor is null or position('' '' in trim(f.vendor)) = 0 then continue; end if;',
                  '    if f.vendor is null or position('' '' in trim(f.vendor)) = 0 then continue; end if;' || chr(10) ||
                  '    if cpm.bill_is_repeat(f.jaine_id) then continue; end if;   -- 3 Dec 2026: a repeat of a bill already used'); n := n + (position('a repeat of a bill already used' in f) > 0)::int;
  f := replace(f, '       and bk.booking_date <= f.cdate',
                  '       and bk.booking_date <= coalesce(case when f.bdate ~ ''^\d{4}-\d{2}-\d{2}$'' then f.bdate::date end, f.cdate)   -- 3 Dec 2026: never a bill dated before the booking'); n := n + (position('never a bill dated before the booking' in f) > 0)::int;
  if n <> 3 then raise exception 'exec_bill_dates text not as expected (% of 3)', n; end if;
  execute f;
end $$;
