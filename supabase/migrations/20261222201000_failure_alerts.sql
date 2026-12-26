-- EMERGENCY EMAIL WHEN SOMETHING IN JAINE FAILS (asked for 22 Dec 2026, after the call sync failed quietly for a day).
--
-- Every 10 minutes the failure-alert function asks acc.failure_alert_due() what is broken and emails it. It looks at:
--   * the run logs the syncs and imports already keep - a failure counts while no good run has followed it;
--   * pg_cron's own log - jobs whose SQL failed;
--   * pg_net's answers - any function a job called that answered with an error;
--   * the call sync not having had a good run for 7 hours, whatever the reason.
-- A failure is emailed when it is first seen, once a day while it lasts, and again if it comes back after being fixed.
-- pg_net giving up WAITING (timed_out) is not a failure: the function it called carries on. The Meta ads sync and the
-- public-website reader stumble and recover by themselves, so they need several bad runs in a row.
-- Farvision files that never arrive are not repeated here: the import already emails about those.

create table if not exists acc.failure_alerts (
  key text primary key,
  title text not null,
  detail text,
  times integer not null default 1,
  first_at timestamptz,
  last_at timestamptz,
  emailed_at timestamptz,
  resolved_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table acc.failure_alerts enable row level security;
revoke all on acc.failure_alerts from public, anon, authenticated;
create policy no_customer_access on acc.failure_alerts as restrictive for all to authenticated
  using ((select not app.is_customer())) with check ((select not app.is_customer()));

create or replace function acc.failure_scan()
returns table(key text, title text, detail text, times integer, first_at timestamptz, last_at timestamptz)
language sql stable security definer set search_path to '' as $fn$
-- SCAN
with runs as (
  select 'Post Sales call recordings sync'::text as src, ''::text as part, 1 as min_bad, started_at as at,
         case when ok then true when finished_at is not null or started_at < now() - interval '15 minutes' then false end as ok,
         coalesce(error, 'The run started but never finished') as msg
    from postsales.call_sync_runs where started_at > now() - interval '3 days'
  union all select 'Post Sales update from Farvision', '', 1, started_at, error is null, error
    from postsales.sync_runs where started_at > now() - interval '3 days'
  union all select 'Farvision import', '', 1, updated_at, last_error is null, last_error
    from cust.import_runs where updated_at > now() - interval '3 days'
  union all select 'Farvision import email', coalesce(kind, ''), 1, created_at, error is null, error
    from cust.import_notices where created_at > now() - interval '3 days'
  union all select 'Ads sync', platform, 4, started_at,
         case when ok then true when ok is false and message !~ '^\s*left for the next run' then false end, message
    from camp.ads_sync_log where started_at > now() - interval '3 days'
  union all select 'Digital metrics sync', coalesce(part, ''), 1, started_at, ok, message
    from camp.dm_sync_log where started_at > now() - interval '3 days'
  union all select 'Public website reader', source, 2, started_at, ok, error
    from camp.pi_runs where started_at > now() - interval '3 days'
  union all select 'Market Watch', 'developer ' || developer_id, 2, run_at, error is null, error
    from camp.mw_runs where run_at > now() - interval '3 days'
  union all select 'Market trends', kind || ' ' || coalesce(region, ''), 1, run_at, error is null, error
    from camp.mw_trend_runs where run_at > now() - interval '8 days'
  union all select 'Channel Partner broker sync', '', 1, ran_at, ok, error
    from cpm.rb_runs where ran_at > now() - interval '3 days'
  union all select 'CRM daily updates', coalesce(mode, ''), 1, run_at, ok, error
    from acc.crm_daily_updates_runs where run_at > now() - interval '3 days'
  union all select 'Lost call recordings sync', '', 1, created_at, error_text is null, error_text
    from acc.lost_call_sync_runs where created_at > now() - interval '3 days'
  union all select 'WhatsApp CRM sync', '', 1, at, ok, error
    from wam.crm_runs where at > now() - interval '3 days'
  union all select 'WhatsApp campaign', 'campaign ' || campaign_id, 1, run_at, status !~* 'fail|error', note
    from wam.campaign_runs where run_at > now() - interval '3 days'
), last_ok as (
  select src, part, max(at) filter (where ok) as ok_at from runs group by 1, 2
), bad as (
  select r.src, r.part, count(*)::int as n, min(r.at) as first_at, max(r.at) as last_at,
         (array_agg(r.msg order by r.at desc))[1] as msg
    from runs r join last_ok l on l.src = r.src and l.part = r.part
   where r.ok is false and (l.ok_at is null or r.at > l.ok_at)
   group by 1, 2 having count(*) >= max(r.min_bad)
), jobs as (
  select j.jobname, d.status, d.start_time, d.return_message,
         max(d.start_time) filter (where d.status = 'succeeded') over (partition by d.jobid) as ok_at
    from cron.job_run_details d join cron.job j on j.jobid = d.jobid and j.active
   where d.start_time > now() - interval '3 days'
), answers as (
  select status_code, created, content::text as body, error_msg,
         md5(coalesce(status_code::text, '') || regexp_replace(left(coalesce(content::text, error_msg, ''), 300), '[0-9]+', '#', 'g')) as k
    from net._http_response
   where created > now() - interval '2 hours' and not coalesce(timed_out, false)
     and (status_code is null or status_code >= 400
          or content::text ~* '"ok"\s*:\s*false|"error"\s*:\s*"[^"]')
), answered as (
  select k, max(status_code) as code, count(*)::int as n, min(created) as first_at, max(created) as last_at,
         (array_agg(coalesce(nullif(body, ''), error_msg, 'No message') order by created desc))[1] as msg,
         array_agg(created) as times
    from answers group by k
)
select 'run:' || src || ':' || part, src || case when part <> '' then ' (' || part || ')' else '' end,
       left(coalesce(nullif(msg, ''), 'No message was recorded'), 400), n, first_at, last_at
  from bad
union all
select 'job:' || jobname, 'Scheduled job "' || jobname || '"', left((array_agg(return_message order by start_time desc))[1], 400),
       count(*)::int, min(start_time), max(start_time)
  from jobs where status = 'failed' and (ok_at is null or start_time > ok_at) group by jobname
union all
-- pg_net does not keep which address answered. The job is worked out: it ran just before every one of these answers,
-- and of those it is the one that runs least often.
select 'http:' || a.k, 'Scheduled job' || coalesce(' "' || w.jobname || '" (most likely)', ' (which one is not known)'),
       'Answer ' || coalesce(a.code::text, 'none') || ': ' || left(regexp_replace(a.msg, '\s+', ' ', 'g'), 400), a.n, a.first_at, a.last_at
  from answered a
  left join lateral (
    select j.jobname from cron.job j join cron.job_run_details d on d.jobid = j.jobid
     where j.active and d.start_time > now() - interval '3 hours'
     group by j.jobname
    having (select bool_and(exists (select 1 from unnest(array_agg(d.start_time)) s where s between t - interval '150 seconds' and t))
              from unnest(a.times) t)
     order by count(*) limit 1) w on true
union all
select 'stale:calls', 'Post Sales call recordings sync', 'No good run for more than 7 hours', 1, max(started_at), max(started_at)
  from postsales.call_sync_runs where ok having max(started_at) < now() - interval '7 hours'
-- END SCAN
$fn$;

-- Remembers what is broken and answers with only what has to be emailed now.
create or replace function acc.failure_alert_due()
returns table(key text, title text, detail text, times integer, first_at timestamptz, last_at timestamptz, reminder boolean)
language plpgsql security definer set search_path to '' as $fn$
begin
  create temp table _scan on commit drop as select * from acc.failure_scan();

  insert into acc.failure_alerts as f (key, title, detail, times, first_at, last_at)
    select s.key, s.title, s.detail, s.times, s.first_at, s.last_at from pg_temp._scan s
  on conflict on constraint failure_alerts_pkey do update
    set title = excluded.title, detail = excluded.detail, times = excluded.times, last_at = excluded.last_at, updated_at = now(),
        first_at = case when f.resolved_at is null then least(f.first_at, excluded.first_at) else excluded.first_at end,
        -- back after being fixed: a new failure, so it is emailed again (not within 2 hours of the last email about it)
        emailed_at = case when f.resolved_at is not null and f.emailed_at < now() - interval '2 hours' then null else f.emailed_at end,
        resolved_at = null;

  update acc.failure_alerts f set resolved_at = now(), updated_at = now()
   where f.resolved_at is null and not exists (select 1 from pg_temp._scan s where s.key = f.key);

  return query
    select f.key, f.title, f.detail, f.times, f.first_at, f.last_at, f.emailed_at is not null
      from acc.failure_alerts f
     where f.resolved_at is null and (f.emailed_at is null or f.emailed_at < now() - interval '24 hours')
     order by f.emailed_at is not null, f.last_at desc;
end $fn$;

create or replace function acc.failure_alert_sent(p_keys text[])
returns void language sql security definer set search_path to '' as $fn$
  update acc.failure_alerts set emailed_at = now(), updated_at = now() where key = any(p_keys);
$fn$;

revoke all on function acc.failure_scan(), acc.failure_alert_due(), acc.failure_alert_sent(text[]) from public, anon, authenticated;
grant execute on function acc.failure_alert_due(), acc.failure_alert_sent(text[]) to service_role;

insert into acc.job_secrets (name, value) values ('failure_alert', encode(extensions.gen_random_bytes(24), 'hex'))
  on conflict (name) do nothing;

-- Who is told is here, not in the function: changing it is one line.
select cron.schedule('failure-alert', '4-59/10 * * * *', $job$
  select net.http_post(
    url := 'https://rkxsgtauigjrpcjkmccu.supabase.co/functions/v1/failure-alert',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-job-token', (select value from acc.job_secrets where name = 'failure_alert')),
    body := jsonb_build_object('to', 'businessanalyst@thejaingroup.com'),
    timeout_milliseconds := 60000);
$job$);
