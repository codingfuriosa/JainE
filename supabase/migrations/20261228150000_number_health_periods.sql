-- Number Health (28 Dec 2026): the page shows Today (yesterday's calls, checked today), Last 7 days or Last month (30 days).
-- One row per number and date, newest date first, with that day's own result; the page groups them by date.
drop function if exists public.number_health_day();
create or replace function public.number_health_day(p_days int default 1) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare d date := (now() at time zone 'Asia/Kolkata')::date - 1; f date := d - (greatest(1, least(coalesce(p_days, 1), 30)) - 1);
begin
  if not coalesce(acc.number_health_can(), false) then raise exception 'You do not have access to Number Health'; end if;
  return jsonb_build_object('day', d, 'from', f, 'days', d - f + 1,
    'fetched_at', (select max(fetched_at) from acc.number_health_calls where day between f and d),
    'numbers', (select coalesce(jsonb_agg(jsonb_build_object('day', c.day, 'number', c.number, 'outgoing', c.outgoing, 'projects', c.projects,
        'result', k.result, 'detail', k.detail) order by c.day desc, c.outgoing desc, c.total_calls desc), '[]')
      from acc.number_health_calls c left join acc.number_health_checks k using (day, number) where c.day between f and d));
end $$;
revoke all on function public.number_health_day(int) from public, anon;
grant execute on function public.number_health_day(int) to authenticated;

-- 2nd of every month, 2:00 AM India time (20:30 UTC on the 1st): deletes every day before this month. Results go with their day (cascade).
-- Created PAUSED: it cannot be undone, so the user turns it on.
create or replace function acc.number_health_tidy() returns int language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  delete from acc.number_health_calls where day < date_trunc('month', now() at time zone 'Asia/Kolkata')::date;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function acc.number_health_tidy() from public, anon, authenticated;
select cron.schedule('number-health-tidy', '30 20 1 * *', 'select acc.number_health_tidy()');
select cron.alter_job(jobid, active := false) from cron.job where jobname = 'number-health-tidy';
