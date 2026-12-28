-- Number Health (24 Dec 2026): every morning yesterday's Knowlarity numbers come from the CRM (edge function number-health),
-- a person looks each one up in Truecaller (it has no official lookup API) and marks it Spam or Not spam on the page.
-- Numbers marked Spam go to everyone with gets_notice, by JainE bell and email.
-- The CRM key is acc.job_secrets 'crm_key_knowlarity_numbers'; it is never written here.

create table if not exists acc.number_health_calls (
  day date not null, number text not null check (number ~ '^\+?\d{8,15}$'),
  total_calls int not null default 0, incoming int not null default 0, outgoing int not null default 0,
  projects jsonb not null default '[]', fetched_at timestamptz not null default now(),
  primary key (day, number));
create table if not exists acc.number_health_checks (
  day date not null, number text not null, result text check (result in ('spam','clean')),
  checked_by text not null, checked_at timestamptz not null default now(),
  bell_at timestamptz, emailed_at timestamptz,
  primary key (day, number), foreign key (day, number) references acc.number_health_calls(day, number) on delete cascade);
create table if not exists acc.number_health_people (
  email text primary key check (email = lower(email)), can_view boolean not null default false, gets_notice boolean not null default false);

alter table acc.number_health_calls enable row level security;
alter table acc.number_health_checks enable row level security;
alter table acc.number_health_people enable row level security;
revoke all on acc.number_health_calls, acc.number_health_checks, acc.number_health_people from anon, authenticated;
grant select, insert, update, delete on acc.number_health_calls, acc.number_health_checks, acc.number_health_people to service_role;

insert into acc.number_health_people(email, can_view, gets_notice) values
  ('system6thejaingroup@gmail.com', true, true),
  ('system1@thejaingroup.com', false, true),
  ('dibasshyamal@gmail.com', false, true)
on conflict (email) do update set can_view = excluded.can_view, gets_notice = excluded.gets_notice;

create or replace function acc.number_health_can() returns boolean language sql stable security definer set search_path to '' as $$
  select app.is_superadmin() or exists (select 1 from acc.number_health_people p where p.email = lower(app.current_user_email()) and p.can_view) $$;
revoke all on function acc.number_health_can() from public, anon, authenticated;

-- Yesterday (India time) only. prev = the latest earlier answer for the same number.
create or replace function public.number_health_day() returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare d date := (now() at time zone 'Asia/Kolkata')::date - 1;
begin
  if not coalesce(acc.number_health_can(), false) then raise exception 'You do not have access to Number Health'; end if;
  return jsonb_build_object('day', d,
    'fetched_at', (select max(fetched_at) from acc.number_health_calls where day = d),
    'notify', (select coalesce(jsonb_agg(p.email order by p.email), '[]') from acc.number_health_people p where p.gets_notice),
    'numbers', (select coalesce(jsonb_agg(jsonb_build_object('number', c.number, 'total', c.total_calls, 'incoming', c.incoming,
        'outgoing', c.outgoing, 'projects', c.projects, 'result', k.result, 'by', k.checked_by, 'at', k.checked_at, 'emailed_at', k.emailed_at,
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
  on conflict (day, number) do update set result = excluded.result, checked_by = excluded.checked_by, checked_at = now();
end $$;
revoke all on function public.number_health_day(), public.number_health_mark(date, text, text) from public, anon;
grant execute on function public.number_health_day(), public.number_health_mark(date, text, text) to authenticated;

create or replace function acc.number_health_kick(p_action text) returns bigint language sql security definer set search_path to '' as $$
  select net.http_post(url := 'https://rkxsgtauigjrpcjkmccu.supabase.co/functions/v1/number-health',
    headers := jsonb_build_object('Content-Type','application/json','x-ads-secret',(select value from acc.job_secrets where name = 'ads_daily')),
    body := jsonb_build_object('action', p_action), timeout_milliseconds := 120000) $$;
revoke all on function acc.number_health_kick(text) from public, anon, authenticated;

-- 7:00 India time, tried again at 8:00, 9:00 and 10:00 only when yesterday has not arrived.
select cron.schedule('number-health-fetch', '30 1-4 * * *', $c$ select acc.number_health_kick('fetch')
  where not exists (select 1 from acc.number_health_calls where day = (now() at time zone 'Asia/Kolkata')::date - 1) $c$);
-- Newly marked Spam: sent together, 3 minutes after the mark so a wrong click can be undone.
select cron.schedule('number-health-notify', '*/5 * * * *', $c$ select acc.number_health_kick('notify')
  where exists (select 1 from acc.number_health_checks where result = 'spam' and (bell_at is null or emailed_at is null)
    and checked_at < now() - interval '3 minutes' and day >= (now() at time zone 'Asia/Kolkata')::date - 2) $c$);

-- The function may not write acc.notifications itself; this is the only way in, and only for these two kinds.
create or replace function acc.number_health_bell(p_kind text, p_title text, p_body text) returns int language plpgsql security definer set search_path to '' as $$
declare k int;
begin
  if p_kind not in ('number_check','number_spam') then raise exception 'Unknown kind'; end if;
  insert into acc.notifications(recipient, kind, title, body, urgent)
    select p.email, p_kind, p_title, p_body, p_kind = 'number_spam' from acc.number_health_people p
    where case when p_kind = 'number_spam' then p.gets_notice else p.can_view end;
  get diagnostics k = row_count; return k;
end $$;
revoke all on function acc.number_health_bell(text, text, text) from public, anon, authenticated;
grant execute on function acc.number_health_bell(text, text, text) to service_role;
