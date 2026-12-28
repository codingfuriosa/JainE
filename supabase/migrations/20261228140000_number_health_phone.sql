-- Number Health (28 Dec 2026): results read from the Truecaller app on the office phone (tools/number-health-phone.mjs, Start button on the local page).
-- The computer holds a random key in data/number-health/config.json (git-ignored); acc.job_secrets 'number_health_phone' holds only its SHA-256.
-- The key can do two things: list yesterday's numbers that have a project and no result yet, and save a result for one of them.
create or replace function acc.number_health_phone_day(p_key text) returns date language plpgsql stable security definer set search_path to '' as $$
begin
  if p_key is null or length(p_key) < 40 or not exists (select 1 from acc.job_secrets
      where name = 'number_health_phone' and value = encode(sha256(convert_to(p_key, 'UTF8')), 'hex')) then raise exception 'This computer is not allowed to save results'; end if;
  return (now() at time zone 'Asia/Kolkata')::date - 1;
end $$;
revoke all on function acc.number_health_phone_day(text) from public, anon, authenticated;

-- Start asks the CRM first, every time; fetched_at in the list then tells when the new numbers are in.
create or replace function public.number_health_phone_fetch(p_key text) returns void language plpgsql security definer set search_path to '' as $$
begin
  perform acc.number_health_phone_day(p_key);
  perform acc.number_health_kick('fetch_quiet');
end $$;

create or replace function public.number_health_phone_list(p_key text) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare d date := acc.number_health_phone_day(p_key);
begin
  return (select jsonb_build_object('day', d, 'arrived', count(*) > 0, 'fetched_at', max(x.fetched_at),
      'with_project', count(*) filter (where x.has), 'no_project', count(*) filter (where not x.has),
      'todo', coalesce(jsonb_agg(x.number order by x.outgoing desc, x.total_calls desc) filter (where x.has and x.result is null), '[]'))
    from (select c.number, c.outgoing, c.total_calls, c.fetched_at, k.result,
        exists (select 1 from jsonb_array_elements(c.projects) p where coalesce(p->>'name', '') <> '') as has
      from acc.number_health_calls c left join acc.number_health_checks k using (day, number) where c.day = d) x);
end $$;

create or replace function public.number_health_phone_save(p_key text, p_day date, p_number text, p_result text, p_detail text) returns boolean
language plpgsql security definer set search_path to '' as $$
begin
  if p_day is distinct from acc.number_health_phone_day(p_key) then raise exception 'That day is over'; end if;
  if p_result is null or p_result not in ('spam', 'clean') then raise exception 'Unknown result'; end if;
  insert into acc.number_health_checks(day, number, result, detail, checked_by) values (p_day, p_number, p_result, left(p_detail, 80), 'Truecaller phone')
  on conflict (day, number) do nothing;
  return found;
end $$;
revoke all on function public.number_health_phone_fetch(text), public.number_health_phone_list(text), public.number_health_phone_save(text, date, text, text, text) from public, authenticated;
grant execute on function public.number_health_phone_fetch(text), public.number_health_phone_list(text), public.number_health_phone_save(text, date, text, text, text) to anon;
