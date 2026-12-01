-- CP BOOKING MONITORING - the CRM's broker intimations (26 Nov 2026, Ayush: "The API will be run every day at 01:00 to pull
-- daily data and find if any new booking has happened yesterday and if yes then fill data"; applied in office hours on
-- his "Do it now").
--   cpm.rb_intimations   every record of RealtyBucket's broker_intimations API (edge function cp-broker-sync), kept raw
--   cpm.rb_match(from,to) intimations booked in the window -> the Farvision booking of the same project, client name and
--                         date (+-4 days), only when exactly one fits. Channel Partner = the CRM's broker company (matched to
--                         the CP list by name, added when new), CP Executive = the CRM's broker, CP email = the broker's.
--                         Then cpm.add_booking works out brokerage and incentive and locks them, as for a hand-added one.
--   cron cpm_broker_daily 01:00 IST: yesterday (and any day since the last good run).
alter table cpm.partners add column if not exists rb_company_id bigint;

create table if not exists cpm.rb_intimations (
  id               bigint primary key,                 -- the CRM's intimation id
  booked_on        timestamptz,
  booked_date      date,
  site_visited_on  timestamptz,
  intimated_at     timestamptz,
  rb_updated_at    timestamptz,
  first_claim      boolean,
  customer         text,
  customer_email   text,
  project_id       bigint,
  project          text,
  broker_id        bigint,
  broker           text,
  broker_mobile    text,
  broker_email     text,
  company_id       bigint,
  company          text,
  lead_id          bigint,
  sales_executive  text,
  remarks          text,
  raw              jsonb not null,
  fv_booking_no    text,
  booking_id       uuid references cpm.bookings(id) on delete set null,
  match_note       text,
  fetched_at       timestamptz not null default now()
);
create index if not exists rb_intimations_booked on cpm.rb_intimations (booked_date);
alter table cpm.rb_intimations enable row level security;
drop policy if exists rb_read on cpm.rb_intimations;
create policy rb_read on cpm.rb_intimations for select to authenticated using (cpm.can());
grant select on cpm.rb_intimations to authenticated;
grant all on cpm.rb_intimations to service_role;

create table if not exists cpm.rb_runs (
  id bigserial primary key, ran_at timestamptz not null default now(), ok boolean, fetched int, window_from date, window_to date,
  result jsonb, error text);
alter table cpm.rb_runs enable row level security;
drop policy if exists rb_runs_read on cpm.rb_runs;
create policy rb_runs_read on cpm.rb_runs for select to authenticated using (cpm.can());
grant select on cpm.rb_runs to authenticated;
grant all on cpm.rb_runs to service_role;
grant usage on schema cpm to service_role;
grant usage, select on all sequences in schema cpm to service_role;

-- add_booking may also be called by the CRM matcher (flag set only inside cpm.rb_match)
do $$ begin
  execute replace(pg_get_functiondef('cpm.add_booking(text,bigint,text,text,numeric,text)'::regprocedure),
    'if not cpm.can() then raise exception', 'if not (cpm.can() or current_setting(''cpm.internal'', true) = ''on'') then raise exception');
end $$;

create or replace function cpm.norm(s text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(lower(coalesce(s,'')), '\m(mr|mrs|ms|dr|miss|pvt|private|ltd|limited|llp|the)\M\.?', '', 'g'), '[^a-z0-9]', '', 'g')
$$;
-- a client name fits when the CRM's name and Farvision's share the first name and one more word, or are equal
create or replace function cpm.name_fits(a text, b text) returns boolean language sql immutable as $$
  with x as (select array(select w from unnest(regexp_split_to_array(lower(regexp_replace(coalesce(a,''), '^\s*(mr|mrs|ms|dr|miss)\.?\s+', '', 'i')), '[^a-z]+')) w where length(w) > 1) aw,
                    array(select w from unnest(regexp_split_to_array(lower(regexp_replace(coalesce(b,''), '^\s*(mr|mrs|ms|dr|miss)\.?\s+', '', 'i')), '[^a-z]+')) w where length(w) > 1) bw)
  select cardinality(aw) > 0 and cardinality(bw) > 0 and (
           array_to_string(aw,' ') = array_to_string(bw,' ')
        or (aw[1] = bw[1] and (cardinality(aw) = 1 or cardinality(bw) = 1 or (select count(*) from unnest(aw) w where w = any(bw)) >= 2)))
  from x
$$;

create or replace function cpm.rb_match(p_from date, p_to date) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; f record; cand text[]; pid bigint; bid uuid; out jsonb := '[]'::jsonb; note text;
begin
  perform set_config('cpm.internal', 'on', true);
  for r in select * from cpm.rb_intimations where booked_date between p_from and p_to and booking_id is null order by booked_on loop
    -- already in the Booking Log under the same Farvision booking?
    select array_agg(x.bk) into cand from (
      select distinct b->>'bookingNo' bk
        from (select raw_rows from cust.import_batches where import_type = 'booking_register' and status = 'completed' order by imported_at desc limit 1) z,
             jsonb_array_elements(z.raw_rows) b
       where cpm.project_of(b->>'businessUnit') = cpm.project_of(r.project)
         and (b->>'bookingDate')::date between r.booked_date - 4 and r.booked_date + 4
         and cpm.name_fits(b->>'customerName', r.customer)) x;
    if coalesce(cardinality(cand), 0) = 0 then note := 'No Farvision booking yet for this client and project within 4 days';
    elsif cardinality(cand) > 1 then note := 'More than one Farvision booking fits: ' || array_to_string(cand, ', ');
    else
      select id into bid from cpm.bookings where fv_booking_no = cand[1];
      if bid is not null then
        update cpm.bookings set rb_id = coalesce(rb_id, r.id::text) where id = bid;
        update cpm.rb_intimations set fv_booking_no = cand[1], booking_id = bid, match_note = 'Already in the Booking Log' where id = r.id;
        out := out || jsonb_build_object('id', r.id, 'client', r.customer, 'result', 'already in log', 'fv', cand[1]);
        continue;
      end if;
      -- the Channel Partner: by the CRM company id, then by name; new ones are added
      select id into pid from cpm.partners where rb_company_id = r.company_id limit 1;
      if pid is null then select id into pid from cpm.partners where cpm.norm(name) = cpm.norm(coalesce(r.company, r.broker)) order by id limit 1; end if;
      if pid is null then insert into cpm.partners (name, phone, created_by) values (trim(regexp_replace(coalesce(r.company, r.broker), '\s+', ' ', 'g')), null, 'CRM broker feed') returning id into pid; end if;
      update cpm.partners set rb_company_id = coalesce(rb_company_id, r.company_id) where id = pid;
      bid := cpm.add_booking(cand[1], pid, r.broker, r.broker_email, null, 'From the CRM broker feed (intimation ' || r.id || ', lead ' || coalesce(r.lead_id::text,'-') || ', sales: ' || coalesce(r.sales_executive,'-') || ')');
      update cpm.bookings set rb_id = r.id::text, created_by = 'CRM broker feed' where id = bid;
      update cpm.rb_intimations set fv_booking_no = cand[1], booking_id = bid, match_note = 'Added to the Booking Log' where id = r.id;
      out := out || jsonb_build_object('id', r.id, 'client', r.customer, 'result', 'added', 'fv', cand[1], 'cp', r.company);
      continue;
    end if;
    update cpm.rb_intimations set match_note = note where id = r.id;
    out := out || jsonb_build_object('id', r.id, 'client', r.customer, 'project', r.project, 'booked', r.booked_date, 'result', note);
  end loop;
  perform set_config('cpm.internal', 'off', true);
  return out;
end $$;
revoke all on function cpm.rb_match(date, date) from public, anon, authenticated;
grant execute on function cpm.rb_match(date, date) to service_role;

-- 01:00 IST daily (19:30 UTC)
select cron.unschedule('cpm_broker_daily') where exists (select 1 from cron.job where jobname = 'cpm_broker_daily');
select cron.schedule('cpm_broker_daily', '30 19 * * *', $c$
  select net.http_post(url := 'https://rkxsgtauigjrpcjkmccu.supabase.co/functions/v1/cp-broker-sync',
    headers := jsonb_build_object('Content-Type','application/json','x-ads-secret',(select value from acc.job_secrets where name = 'ads_daily')),
    body := '{}'::jsonb, timeout_milliseconds := 120000);
$c$);
notify pgrst, 'reload schema';
