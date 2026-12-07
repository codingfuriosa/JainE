-- 7 Dec 2026 (Ayush: "the Discounts should be fixed"). Applied live 7 Dec 2026 (14:xx IST) on his word.
-- cpm.price_refresh used to work out the usual rate (middle rate of the project's other active bookings within 45 days) EVERY day, so a booking's
-- discount moved with other people's bookings (Sankar Kanti Saha: 10,440 -> 21,750 -> 10,440 -> 0 while his own rate stayed 5,400).
-- Now: once a booking has its usual rate (std_rate) and discount they stay as first worked out; only sba and rate follow Farvision.
-- Bookings whose figures had moved were put back to the first-worked-out values (6 of 53: Abhinav Sharma | Maitrayee Saha, Arup Bhawal,
-- Riya Bose | Rabi Sankar Bose, Sankar Kanti Saha, Surajit Samanta, Runa Basak). Surajit Samanta's rate (3,085.52) still looks wrong in Farvision.
-- (The CRM-without-Farvision path in 20261128201000 takes the project's list price, a fixed figure, and is left as it is.)
create or replace function cpm.price_refresh(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare bk cpm.bookings; r jsonb; area numeric; unitc numeric; std numeric;
begin
  select * into bk from cpm.bookings where id = p_id; if bk.fv_booking_no is null then return; end if;
  select x into r from cust.import_batches ib, jsonb_array_elements(ib.raw_rows) x
   where ib.import_type = 'sales_details' and ib.status = 'completed' and x->>'bookingNo' = bk.fv_booking_no order by ib.imported_at desc limit 1;
  if r is null then return; end if;
  area := nullif((r->>'superBuiltUp')::numeric, 0);
  select sum((i->>'basicAmount')::numeric) into unitc from jsonb_array_elements(r->'costItems') i where i->>'component' ~* '^unit cost';
  if bk.std_rate is not null then
    update cpm.bookings set sba = area, rate = case when area > 0 and unitc > 0 then round(unitc / area, 2) end where id = p_id;
    return;
  end if;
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
