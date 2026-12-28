-- Number Health (28 Dec 2026): the page can ask for yesterday's numbers itself, and knows whether spam notices are switched on
-- (cron job number-health-notify; paused on 24 Dec 2026).
create or replace function public.number_health_day() returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare d date := (now() at time zone 'Asia/Kolkata')::date - 1;
begin
  if not coalesce(acc.number_health_can(), false) then raise exception 'You do not have access to Number Health'; end if;
  return jsonb_build_object('day', d,
    'sending', exists (select 1 from cron.job where jobname = 'number-health-notify' and active),
    'fetched_at', (select max(fetched_at) from acc.number_health_calls where day = d),
    'notify', (select coalesce(jsonb_agg(p.email order by p.email), '[]') from acc.number_health_people p where p.gets_notice),
    'numbers', (select coalesce(jsonb_agg(jsonb_build_object('number', c.number, 'total', c.total_calls, 'incoming', c.incoming,
        'outgoing', c.outgoing, 'projects', c.projects, 'result', k.result, 'by', k.checked_by, 'at', k.checked_at, 'emailed_at', k.emailed_at,
        'prev', (select jsonb_build_object('result', x.result, 'day', x.day) from acc.number_health_checks x
                 where x.number = c.number and x.day < d and x.result is not null order by x.day desc limit 1))
        order by c.outgoing desc, c.total_calls desc), '[]')
      from acc.number_health_calls c left join acc.number_health_checks k using (day, number) where c.day = d));
end $$;

create or replace function public.number_health_fetch() returns void language plpgsql security definer set search_path to '' as $$
begin
  if not coalesce(acc.number_health_can(), false) then raise exception 'You do not have access to Number Health'; end if;
  if not exists (select 1 from acc.number_health_calls where day = (now() at time zone 'Asia/Kolkata')::date - 1) then
    perform acc.number_health_kick('fetch_quiet');
  end if;
end $$;
revoke all on function public.number_health_fetch() from public, anon;
grant execute on function public.number_health_fetch() to authenticated;
