-- CP BOOKING MONITORING - link Booking Log rows that Farvision did not have yet (26 Nov 2026). Two tracker bookings
-- (Dipsikha Singha Roy, Ananta D-5F, 22 Nov; Tapas Kumar Nandi, Gurukul A2-4B, 20 Nov) are not in Farvision yet. Without
-- this, the CRM feed would add them a second time once Farvision has them. cpm.link_pending() gives such a row its
-- Farvision booking (same project, client name fits, booking date +-7 days, exactly one candidate not used elsewhere) and
-- clears the "not found" note. Runs first in cpm.rb_match and before the 13:00 IST Farvision sync.
create or replace function cpm.link_pending() returns int language plpgsql security definer set search_path = '' as $$
declare r record; cand text[]; n int := 0;
begin
  for r in select * from cpm.bookings where fv_booking_no is null loop
    select array_agg(x.bk) into cand from (
      select distinct b->>'bookingNo' bk
        from (select raw_rows from cust.import_batches where import_type = 'booking_register' and status = 'completed' order by imported_at desc limit 1) z,
             jsonb_array_elements(z.raw_rows) b
       where cpm.project_of(b->>'businessUnit') = r.project
         and (b->>'bookingDate')::date between r.booking_date - 7 and r.booking_date + 7
         and cpm.name_fits(b->>'customerName', r.client_name)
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

-- the CRM labels some Dream Gurukul bookings as Ananta (same site, Madhyamgram): either counts as a fit for the other
create or replace function cpm.same_site(a text, b text) returns boolean language sql immutable as $$
  select a = b or (a in ('Dream Gurukul','Dream Ananta') and b in ('Dream Gurukul','Dream Ananta'))
$$;
do $$ begin
  execute replace(replace(pg_get_functiondef('cpm.rb_match(date,date)'::regprocedure),
    'perform set_config(''cpm.internal'', ''on'', true);', 'perform set_config(''cpm.internal'', ''on'', true); perform cpm.link_pending();'),
    'cpm.project_of(b->>''businessUnit'') = cpm.project_of(r.project)', 'cpm.same_site(cpm.project_of(b->>''businessUnit''), cpm.project_of(r.project))');
end $$;

select cron.alter_job((select jobid from cron.job where jobname = 'cpm_farvision_daily'), command := $c$ select cpm.link_pending(); select cpm.sync_farvision(); $c$);
select cpm.link_pending();
notify pgrst, 'reload schema';
