-- CP BOOKING MONITORING - real area, rate and discount from Farvision (27 Nov 2026, Ayush: "from now from FarVision take
-- the real sq ft and price but still check for Discount if there").
-- Farvision prices every booking on the buyer's OWN price list (Pricelist Name = the buyer), so a discount is never a
-- separate line: it is already inside the rate. So:
--   Sq Ft          = Farvision Sales Details "Super Built-Up"
--   Rate / sq ft   = Unit Cost (basic) / Super Built-Up  (= Farvision's Rate1)
--   Usual rate     = the middle (median) rate of the SAME project's other active bookings within 45 days of this one, from
--                    the same Farvision files. Not the Reckoner's rate: that is today's price, and World City's went from
--                    3,950 in May to 4,370 now, so every older booking would look discounted.
--   Discount       = (Usual rate - Rate) x Sq Ft when the rate is below the usual rate - an estimate: a higher floor or a
--                    better view also moves the rate. Tarit Bhattacharya (Ananta E-6F, 19 Aug): 5,150 vs usual 5,223.
-- Consideration Value stays Unit Cost + PLC + Floor rise + Parking + Higher Specification, all from Farvision.
alter table cpm.bookings add column if not exists sba numeric, add column if not exists rate numeric,
  add column if not exists std_rate numeric, add column if not exists discount numeric;

create or replace function cpm.price_refresh(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare bk cpm.bookings; r jsonb; area numeric; unitc numeric; std numeric;
begin
  select * into bk from cpm.bookings where id = p_id; if bk.fv_booking_no is null then return; end if;
  select x into r from cust.import_batches ib, jsonb_array_elements(ib.raw_rows) x
   where ib.import_type = 'sales_details' and ib.status = 'completed' and x->>'bookingNo' = bk.fv_booking_no order by ib.imported_at desc limit 1;
  if r is null then return; end if;
  area := nullif((r->>'superBuiltUp')::numeric, 0);
  select sum((i->>'basicAmount')::numeric) into unitc from jsonb_array_elements(r->'costItems') i where i->>'component' ~* '^unit cost';
  -- the usual rate: same business unit, active, booked within 45 days, from the last 3 days' Sales Details files
  with sd as (select distinct on (x->>'bookingNo') x->>'bookingNo' bkn, (x->>'bookingDate')::date d, x->>'status' st, nullif((x->>'superBuiltUp')::numeric, 0) a,
                     (select sum((i->>'basicAmount')::numeric) from jsonb_array_elements(x->'costItems') i where i->>'component' ~* '^unit cost') u
                from cust.import_batches ib, jsonb_array_elements(ib.raw_rows) x
               where ib.import_type = 'sales_details' and ib.status = 'completed' and ib.imported_at > now() - interval '3 days'
                 and x->>'businessUnit' = r->>'businessUnit'
               order by x->>'bookingNo', ib.imported_at desc)
  select percentile_cont(0.5) within group (order by u / a) into std from sd
   where st = 'Active' and a > 0 and u > 0 and bkn <> bk.fv_booking_no and d between (r->>'bookingDate')::date - 45 and (r->>'bookingDate')::date + 45;
  std := round(std, 2);
  update cpm.bookings set sba = area,
         rate = case when area > 0 and unitc > 0 then round(unitc / area, 2) end,
         std_rate = std,
         discount = case when area > 0 and unitc > 0 and std is not null and unitc / area < std - 1 then round((std - unitc / area) * area) else 0 end
   where id = p_id;
end $$;
revoke all on function cpm.price_refresh(uuid) from public, anon, authenticated;

-- every Farvision sync refreshes it
do $$ declare f text := pg_get_functiondef('cpm.sync_one(uuid,boolean)'::regprocedure); begin
  if position('price_refresh' in f) = 0 then
    f := replace(f, 'select * into bk from cpm.bookings where id = p_id; if bk.fv_booking_no is null then return; end if;',
                    'select * into bk from cpm.bookings where id = p_id; if bk.fv_booking_no is null then return; end if;
  perform cpm.price_refresh(p_id);');
    if position('price_refresh' in f) = 0 then raise exception 'sync_one text not as expected'; end if;
    execute f;
  end if;
end $$;
select cpm.price_refresh(id) from cpm.bookings where fv_booking_no is not null;
notify pgrst, 'reload schema';
