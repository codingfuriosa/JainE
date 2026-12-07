-- WHEN A NEW FEATURE REACHES THE PEOPLE WHO ARE NOT SYSTEMS -------------------------------------
--
-- "Given access to the users" is not a thing anybody presses, so it cannot be read from a settings
-- table. What CAN be read is the first moment somebody outside Systems actually used it. Until
-- then the feature exists but is still ours; from that moment it is in the business's hands, and
-- Systems should be told and should start watching whether it is really used.
--
-- WHY NOT erp_usage_events.department. That column holds department[1] only - the FIRST of a
-- person's departments. Abhay Mati is ['HR','Systems'] and Sriyans Ruia's events are recorded as
-- 'HR' too, so both of them look like outsiders in that column and would each have raised a false
-- alarm on their own first click. Membership is tested against the whole array instead.
create table if not exists public.erp_feature_release (
  feature_key   text primary key,
  module_id     text,
  module_label  text,
  tab           text,
  feature       text,
  first_seen_at timestamptz,            -- first use by anyone at all, usually Systems trying it
  released_at   timestamptz not null,   -- first use by somebody outside Systems
  first_user    text,
  first_dept    text,
  notified_at   timestamptz,
  notify_error  text,
  created_at    timestamptz not null default now()
);
create index if not exists erp_feature_release_unnotified_idx
  on public.erp_feature_release (released_at) where notified_at is null;
create index if not exists erp_feature_release_released_idx
  on public.erp_feature_release (released_at desc);
create index if not exists erp_usage_events_feature_key_idx on public.erp_usage_events (feature_key);

comment on table public.erp_feature_release is
  'One row per feature the first time a non-Systems person used it. Drives the alert to Systems and the New Features tab.';

create or replace function public.erp_is_systems_person(p_email text)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from adm.users u
                  where lower(u.email) = lower(p_email) and 'Systems' = any(coalesce(u.department,'{}')))
      or exists (select 1 from acc.user_profile p
                  where lower(p.email) = lower(p_email) and 'Systems' = any(coalesce(p.department,'{}')));
$$;

-- Find features that have reached the business since the last look, and record them.
--
-- THE FIRST VERSION OF THIS TIMED OUT. It called erp_is_systems_person() once per usage event -
-- two sub-queries each, 34,000 times. The membership list is seven people and changes about never,
-- so it is gathered ONCE; and the events are narrowed to feature keys not already recorded, which
-- after the backfill is a handful rather than everything. 0.5s instead of a timeout.
--
-- Labels normally come from erp_feature_catalog, because erp_log_usage adds the catalogue entry in
-- the same call that records the first event. "Usually" is not "always" - a backfilled event, or a
-- key whose module is not in erp_modules, leaves no catalogue row and the announcement would read
-- "— › — ›" and name nothing. So erp_log_usage's own derivation is repeated here as a fallback.
create or replace function public.erp_feature_release_scan()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare v_n integer;
begin
  with sys as (
    select lower(u.email) as e from adm.users u
     where 'Systems' = any(coalesce(u.department,'{}'))
    union
    select lower(p.email) from acc.user_profile p
     where 'Systems' = any(coalesce(p.department,'{}'))
  ), new_keys as (
    select distinct e.feature_key
      from public.erp_usage_events e
     where e.feature_key is not null
       and not exists (select 1 from public.erp_feature_release r where r.feature_key = e.feature_key)
  ), outside as (
    select e.feature_key, min(e.occurred_at) as released_at
      from public.erp_usage_events e
      join new_keys k on k.feature_key = e.feature_key
     where e.user_email is not null and position('@' in e.user_email) > 0
       and lower(e.user_email) not in (select s.e from sys s)
     group by e.feature_key
  ), firsts as (
    select o.feature_key, o.released_at,
           (select min(e2.occurred_at) from public.erp_usage_events e2
             where e2.feature_key = o.feature_key) as first_seen_at,
           (select e3.user_email from public.erp_usage_events e3
             where e3.feature_key = o.feature_key and e3.occurred_at = o.released_at
               and lower(e3.user_email) not in (select s.e from sys s) limit 1) as first_user
      from outside o
  )
  insert into public.erp_feature_release
    (feature_key, module_id, module_label, tab, feature, first_seen_at, released_at, first_user, first_dept)
  select f.feature_key,
         coalesce(c.module_id, split_part(f.feature_key,'.',1)),
         coalesce(c.module_label, m.label, initcap(replace(split_part(f.feature_key,'.',1),'_',' '))),
         coalesce(nullif(c.tab,''),     nullif(initcap(replace(split_part(f.feature_key,'.',2),'_',' ')),'')),
         coalesce(nullif(c.feature,''), nullif(initcap(replace(split_part(f.feature_key,'.',3),'_',' ')),''), f.feature_key),
         f.first_seen_at, f.released_at, f.first_user,
         (select case when cardinality(u.department) > 0 then array_to_string(u.department, ', ') end
            from adm.users u where lower(u.email) = lower(f.first_user))
    from firsts f
    left join public.erp_feature_catalog c on c.feature_key = f.feature_key
    left join public.erp_modules m on m.module_id = split_part(f.feature_key,'.',1)
  on conflict (feature_key) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- The table is read through erp_new_features_report(), which has its own Systems-only door.
-- Nothing should reach these rows directly from a browser, so RLS is on with no policy at all:
-- the service role still writes, the report still reads, a direct PostgREST call gets nothing.
alter table public.erp_feature_release enable row level security;
revoke all on public.erp_feature_release from authenticated, anon;
revoke all on function public.erp_feature_release_scan() from public, authenticated, anon;
grant execute on function public.erp_feature_release_scan() to service_role;
grant execute on function public.erp_is_systems_person(text) to service_role, authenticated;
grant select, update on public.erp_feature_release to service_role;

-- ONE-OFF, 5 Dec 2026. Everything already in the business's hands is history, not news: the first
-- scan found 216 features and they were marked told in the same breath, so this never announced
-- the backlog it inherited. From here only genuinely new features raise an alert.
--   select public.erp_feature_release_scan();
--   update public.erp_feature_release set notified_at = now(),
--          notify_error = 'backfill 2026-12-05 - already live before the alert existed'
--    where notified_at is null;