-- Number Health (28 Dec 2026): what Truecaller showed ("83 Spam signals"), kept with the result. A result set by hand clears it.
alter table acc.number_health_checks add column if not exists detail text;
create or replace function public.number_health_day() returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare d date := (now() at time zone 'Asia/Kolkata')::date - 1;
begin
  if not coalesce(acc.number_health_can(), false) then raise exception 'You do not have access to Number Health'; end if;
  return jsonb_build_object('day', d,
    'sending', exists (select 1 from cron.job where jobname = 'number-health-notify' and active),
    'fetched_at', (select max(fetched_at) from acc.number_health_calls where day = d),
    'notify', (select coalesce(jsonb_agg(p.email order by p.email), '[]') from acc.number_health_people p where p.gets_notice),
    'numbers', (select coalesce(jsonb_agg(jsonb_build_object('number', c.number, 'total', c.total_calls, 'incoming', c.incoming,
        'outgoing', c.outgoing, 'projects', c.projects, 'result', k.result, 'detail', k.detail, 'by', k.checked_by, 'at', k.checked_at, 'emailed_at', k.emailed_at,
        'prev', (select jsonb_build_object('result', x.result, 'day', x.day) from acc.number_health_checks x
                 where x.number = c.number and x.day < d and x.result is not null order by x.day desc limit 1))
        order by c.outgoing desc, c.total_calls desc), '[]')
      from acc.number_health_calls c left join acc.number_health_checks k using (day, number) where c.day = d));
end $$;

create or replace function public.number_health_mark(p_day date, p_number text, p_result text) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if not coalesce(acc.number_health_can(), false) then raise exception 'You do not have access to Number Health'; end if;
  if p_result is not null and p_result not in ('spam','clean') then raise exception 'Unknown result'; end if;
  if p_day <> (now() at time zone 'Asia/Kolkata')::date - 1 then raise exception 'That day is over. Reload the page to see the new list.'; end if;
  insert into acc.number_health_checks(day, number, result, checked_by) values (p_day, p_number, p_result, lower(app.current_user_email()))
  on conflict (day, number) do update set result = excluded.result, checked_by = excluded.checked_by, checked_at = now(), detail = null;
end $$;
