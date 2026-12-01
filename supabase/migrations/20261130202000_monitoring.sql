-- MONITORING (30 Nov 2026, Ayush) - the Administrator's own effort + impact intelligence layer.
-- Requirement: "Claude outputs/Monitoring/Monitoring - requirement for Ayush.md" (agreed 30 Nov: Build Trap folded in,
-- Legal = Legal 2, page hot-spot heatmap later).
-- Built ON the existing recorder (public.erp_usage_events + erp_log_usage + erp_modules + erp_feature_catalog) - no
-- second recorder. Applied by one-time cron monitoring_once 20:20 IST 30 Nov (no DDL in office hours).


-- only Ayush (not the other super admins)
create or replace function acc.mon_is_admin() returns boolean
language sql stable security definer set search_path to '' as $$
  select lower(coalesce(app.current_user_email(),'')) = 'ayushruia1@gmail.com'
$$;
revoke all on function acc.mon_is_admin() from public, anon;
grant execute on function acc.mon_is_admin() to authenticated;

-- 1. modules whose events were being DROPPED (erp_log_usage only keeps events of registered modules)
insert into public.erp_modules (module_id, label, nav_group, sort, always_granted, is_tracked) values
  ('lead_map','Lead Map','Sales',62,false,true),
  ('reckoner','Reckoner','Sales',63,false,true),
  ('wa_templates','WhatsApp Templates','Growth & Strategy',205,false,true)
on conflict (module_id) do nothing;

-- 2. events carry the sub-tab (WhatsApp project, Reminders view ...), the record acted on and the result
alter table public.erp_usage_events add column if not exists subtab text;
alter table public.erp_usage_events add column if not exists entity_id text;
alter table public.erp_usage_events add column if not exists outcome text;

create or replace function public.erp_log_usage(p_events jsonb)
returns integer language plpgsql security definer set search_path to 'public' as $function$
declare
  v_email text;
  v_dept  text;
  v_n     integer := 0;
begin
  v_email := nullif(auth.jwt() ->> 'email', '');
  if v_email is null then return 0; end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' then return 0; end if;

  select coalesce(
           (select case when cardinality(u.department) > 0 then u.department[1] end
              from adm.users u where lower(u.email) = lower(v_email)),
           (select case when cardinality(up.department) > 0 then up.department[1] end
              from acc.user_profile up where lower(up.email) = lower(v_email)))
    into v_dept;

  insert into public.erp_feature_catalog
    (feature_key, module_id, module_label, tab, feature, sort, active, auto_added)
  select k.fk, m.module_id, m.label,
         initcap(replace(split_part(k.fk, '.', 2), '_', ' ')),
         initcap(replace(split_part(k.fk, '.', 3), '_', ' ')),
         (select coalesce(max(c2.sort), 0) from public.erp_feature_catalog c2) + row_number() over (order by k.fk),
         true, true
    from (select distinct nullif(e.j ->> 'feature_key', '') as fk from jsonb_array_elements(p_events) as e(j)) k
    join public.erp_modules m on m.module_id = split_part(k.fk, '.', 1)
   where k.fk is not null and split_part(k.fk, '.', 3) <> ''
     and not exists (select 1 from public.erp_feature_catalog c where c.feature_key = k.fk)
  on conflict (feature_key) do nothing;

  insert into public.erp_usage_events
    (module_id, feature_key, action, user_email, department, project, duration_ms, occurred_at, meta,
     client_event_id, subtab, entity_id, outcome)
  select m.module_id,
         left(coalesce(nullif(e.j ->> 'feature_key', ''), m.module_id), 128),
         case lower(coalesce(e.j ->> 'action', 'view'))
           when 'view' then 'view' when 'route' then 'route' when 'heartbeat' then 'heartbeat'
           when 'create' then 'create' when 'update' then 'update' when 'delete' then 'delete'
           when 'export' then 'export' when 'search' then 'search' when 'error' then 'error'
           else 'view' end,
         v_email, v_dept,
         nullif(left(e.j ->> 'project', 64), ''),
         case when (e.j ->> 'duration_ms') ~ '^[0-9]{1,9}$' then (e.j ->> 'duration_ms')::integer end,
         greatest(least(case when (e.j ->> 'occurred_at') ~ '^\d{4}-\d{2}-\d{2}T' then (e.j ->> 'occurred_at')::timestamptz
                             else now() end, now()), now() - interval '1 day'),
         case when jsonb_typeof(e.j -> 'meta') = 'object' then e.j -> 'meta' end,
         nullif(left(e.j ->> 'eid', 64), ''),
         nullif(left(e.j ->> 'subtab', 80), ''),
         nullif(left(e.j ->> 'entity_id', 80), ''),
         nullif(left(e.j ->> 'outcome', 40), '')
    from (select t.j from jsonb_array_elements(p_events) as t(j) limit 60) e
    join public.erp_modules m on m.module_id = e.j ->> 'module_id'
  on conflict do nothing;

  get diagnostics v_n = row_count;
  return v_n;
exception when others then
  raise warning 'erp_log_usage dropped a batch: % (%)', sqlerrm, sqlstate;
  return 0;
end
$function$;

-- 3. usage events were readable AND writable by every signed-in user (policy auth_all: ALL true). Nothing in the page
--    reads the table directly (every Usability / Daily Checks reader is a SECURITY DEFINER function, writes go through
--    erp_log_usage), so reads are now the Administrator's only, and direct writes are closed.
drop policy if exists auth_all on public.erp_usage_events;
revoke insert, update, delete on public.erp_usage_events from anon, authenticated;
create policy erp_usage_events_admin_read on public.erp_usage_events for select to authenticated using (acc.mon_is_admin());
create index if not exists erp_usage_events_sub_idx on public.erp_usage_events (module_id, subtab, occurred_at desc) where subtab is not null;

-- 4. Monitoring's own module list: the seven it focuses on (Outstanding Reminders is a Post Sales tab, so it is matched by
--    feature-key prefix). Every other module in erp_modules is listed by the page automatically.
create table if not exists acc.mon_modules (
  key          text primary key,
  label        text not null,
  base_module  text not null,             -- erp_modules.module_id the events carry
  match_prefix text not null,             -- events whose feature_key = prefix or starts with prefix || '.'
  parent_label text,
  sort         integer not null default 100,
  impact_on    boolean not null default false,
  created_at   timestamptz not null default now()
);
insert into acc.mon_modules (key, label, base_module, match_prefix, parent_label, sort, impact_on) values
  ('campaigns','Campaign Analytics','campaigns','campaigns',null,10,false),
  ('lead_map','Lead Map','lead_map','lead_map',null,20,false),
  ('wa_templates','WhatsApp Templates','wa_templates','wa_templates',null,30,false),
  ('organic','Posts & Reels','organic','organic',null,40,false),
  ('legal','Legal','legal','legal',null,50,false),
  ('reckoner','Reckoner','reckoner','reckoner',null,60,false),
  ('postsales_reminders','Outstanding Reminders','postsales','postsales.reminders','Post Sales',70,true)
on conflict (key) do nothing;

-- 5. summaries, so the page never scans raw events: per hour x person x feature x sub-tab x action, and sessions
create table if not exists acc.mon_usage_hourly (
  hr          timestamptz not null,
  user_email  text not null,
  department  text,
  module_id   text not null,
  feature_key text not null,
  subtab      text not null default '',
  action      text not null,
  n           integer not null,
  active_ms   bigint not null default 0,
  primary key (hr, user_email, feature_key, subtab, action)
);
create index if not exists usage_hourly_feat on acc.mon_usage_hourly (feature_key, hr);
create index if not exists usage_hourly_mod on acc.mon_usage_hourly (module_id, hr);

-- a session = one person's run of activity with no gap over 30 minutes (works for history too, which has no session id)
create table if not exists acc.mon_sessions (
  session_id  text primary key,
  user_email  text not null,
  department  text,
  started_at  timestamptz not null,
  ended_at    timestamptz not null,
  events      integer not null,
  active_ms   bigint not null default 0,
  modules     text[] not null default '{}',
  tabs        text[] not null default '{}',   -- module.tab
  entry_key   text,
  exit_key    text
);
create index if not exists sessions_start on acc.mon_sessions (started_at);

create or replace function acc.mon_refresh(p_since timestamptz default now() - interval '3 hours') returns integer
language plpgsql security definer set search_path to '' as $$
declare v_h timestamptz := date_trunc('hour', p_since); v_s timestamptz := date_trunc('day', p_since - interval '1 day'); n integer;
begin
  delete from acc.mon_usage_hourly where hr >= v_h;
  insert into acc.mon_usage_hourly (hr, user_email, department, module_id, feature_key, subtab, action, n, active_ms)
  select date_trunc('hour', e.occurred_at), lower(e.user_email), max(e.department), max(e.module_id), e.feature_key,
         coalesce(e.subtab,''), e.action, count(*), coalesce(sum(least(e.duration_ms, 1800000)),0)
    from public.erp_usage_events e
   where e.occurred_at >= v_h and e.action <> 'heartbeat' and e.user_email is not null
   group by 1, 2, e.feature_key, coalesce(e.subtab,''), e.action;
  get diagnostics n = row_count;

  delete from acc.mon_sessions where started_at >= v_s;
  insert into acc.mon_sessions (session_id, user_email, department, started_at, ended_at, events, active_ms, modules, tabs, entry_key, exit_key)
  with e as (
    select lower(user_email) u, department d, occurred_at t, module_id m, feature_key k, duration_ms ms,
           case when occurred_at - lag(occurred_at) over (partition by lower(user_email) order by occurred_at, id) <= interval '30 minutes'
                then 0 else 1 end brk
      from public.erp_usage_events where occurred_at >= v_s and action <> 'heartbeat' and user_email is not null),
  g as (select *, sum(brk) over (partition by u order by t rows unbounded preceding) sn from e)
  select u || ':' || extract(epoch from min(t))::bigint, u, max(d), min(t), max(t), count(*),
         coalesce(sum(least(ms, 1800000)),0),
         array_agg(distinct m), array_agg(distinct split_part(k,'.',1) || '.' || split_part(k,'.',2)),
         (array_agg(k order by t))[1], (array_agg(k order by t desc))[1]
    from g group by u, sn
  on conflict (session_id) do nothing;
  return n;
end $$;
revoke all on function acc.mon_refresh(timestamptz) from public, anon, authenticated;

-- 6. Impact goals
create table if not exists acc.mon_goals (
  id          bigserial primary key,
  name        text not null,
  module_key  text not null,
  node_key    text,                                   -- optional tab / feature key
  description text,
  metric      text not null,                          -- what is measured, in words
  source      text not null check (source in ('auto','manual')),
  source_key  text,                                   -- for auto: see acc.mon_metric_value
  direction   text not null default 'up' check (direction in ('up','down')),
  baseline    numeric,
  target      numeric not null,
  period      text not null default 'month' check (period in ('week','month','quarter','total')),
  start_date  date not null default current_date,
  due_date    date,
  status      text not null default 'active' check (status in ('active','paused','done','archived')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create table if not exists acc.mon_goal_values (
  id         bigserial primary key,
  goal_id    bigint not null references acc.mon_goals(id) on delete cascade,
  as_of      date not null,
  value      numeric not null,
  source     text not null default 'manual' check (source in ('auto','manual')),
  note       text,
  created_at timestamptz not null default now(),
  unique (goal_id, as_of, source)
);

-- the outcome figures JainE can measure on its own. Period figures are summed over [p_from, p_to]; the outstanding ones
-- are a position on p_to (latest dues snapshot on or before it).
create or replace function acc.mon_metric_value(p_key text, p_from date, p_to date) returns numeric
language plpgsql stable security definer set search_path to '' as $$
declare v numeric;
begin
  if not acc.mon_is_admin() and coalesce(current_setting('request.jwt.claims', true),'') <> '' then raise exception 'Monitoring is for the Administrator only'; end if;
  if p_key = 'outstanding_units' then
    select count(*) into v from cust.outstanding_snapshot s where s.deleted_at is null and s.net_outstanding > 0
       and s.as_on_date = (select max(as_on_date) from cust.outstanding_snapshot where deleted_at is null and as_on_date <= p_to);
  elsif p_key = 'outstanding_amount' then
    select coalesce(sum(s.net_outstanding),0) into v from cust.outstanding_snapshot s where s.deleted_at is null and s.net_outstanding > 0
       and s.as_on_date = (select max(as_on_date) from cust.outstanding_snapshot where deleted_at is null and as_on_date <= p_to);
  elsif p_key = 'collections_amount' then
    select coalesce(sum(total_amount),0) into v from cust.money_receipts
     where is_current and deleted_at is null and not coalesce(is_reversed,false) and receipt_date between p_from and p_to;
  elsif p_key = 'reminders_sent' then
    select count(*) into v from postsales.reminder_send_log where ok and not coalesce(test,false)
       and (sent_at at time zone 'Asia/Kolkata')::date between p_from and p_to;
  elsif p_key = 'reminder_paid_30d_pct' then
    with u as (select booking_no, max(id) unit_id from cust.units where booking_no is not null group by 1),
    r as (select distinct on (l.booking_no) l.booking_no, (l.sent_at at time zone 'Asia/Kolkata')::date d, u.unit_id
            from postsales.reminder_send_log l join u on u.booking_no = l.booking_no
           where l.ok and not coalesce(l.test,false) and (l.sent_at at time zone 'Asia/Kolkata')::date between p_from and p_to
           order by l.booking_no, l.sent_at)
    select case when count(*) = 0 then null else round(100.0 * count(*) filter (where exists (
             select 1 from cust.money_receipts p where p.unit_id = r.unit_id and p.is_current and p.deleted_at is null
                and not coalesce(p.is_reversed,false) and p.receipt_date > r.d and p.receipt_date <= r.d + 30)) / count(*), 1) end
      into v from r where r.d + 30 <= (now() at time zone 'Asia/Kolkata')::date;
  elsif p_key in ('wa_sent','wa_delivered','wa_read','wa_replied','wa_clicked') then
    select coalesce(sum(case p_key when 'wa_sent' then sent when 'wa_delivered' then delivered when 'wa_read' then read
                                   when 'wa_replied' then coalesce(replied,0) else clicked end),0)
      into v from camp.wa_template_daily where day between p_from and p_to;
  elsif p_key in ('crm_leads','crm_ql','crm_sv','crm_bk') then
    select coalesce(sum(case p_key when 'crm_leads' then tot_leads when 'crm_ql' then tot_q when 'crm_sv' then tot_sv else tot_bk end),0)
      into v from camp.crm_source_daily where level = 0 and day between p_from and p_to;
  elsif p_key like 'usage:%' then   -- effort, not impact: events of a module / tab / feature prefix
    select coalesce(sum(n),0) into v from acc.mon_usage_hourly
     where (feature_key = substr(p_key,7) or feature_key like substr(p_key,7) || '.%')
       and hr >= (p_from::timestamp at time zone 'Asia/Kolkata') and hr < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata');
  else
    raise exception 'Unknown measure %', p_key;
  end if;
  return v;
end $$;
revoke all on function acc.mon_metric_value(text, date, date) from public, anon;
grant execute on function acc.mon_metric_value(text, date, date) to authenticated;

-- nightly: today's value for every active automatic goal (period to date), kept as its history
create or replace function acc.mon_goal_snapshot() returns integer
language plpgsql security definer set search_path to '' as $$
declare g record; d date := (now() at time zone 'Asia/Kolkata')::date; f date; n integer := 0;
begin
  for g in select * from acc.mon_goals where status = 'active' and source = 'auto' and source_key is not null loop
    f := case g.period when 'week' then date_trunc('week', d)::date when 'month' then date_trunc('month', d)::date
                       when 'quarter' then date_trunc('quarter', d)::date else g.start_date end;
    begin
      insert into acc.mon_goal_values (goal_id, as_of, value, source)
      values (g.id, d, coalesce(acc.mon_metric_value(g.source_key, f, d), 0), 'auto')
      on conflict (goal_id, as_of, source) do update set value = excluded.value, created_at = now();
      n := n + 1;
    exception when others then null;
    end;
  end loop;
  return n;
end $$;
revoke all on function acc.mon_goal_snapshot() from public, anon, authenticated;

-- 7. saved analyses and funnels
create table if not exists acc.mon_saved_views (
  id         bigserial primary key,
  kind       text not null default 'studio' check (kind in ('studio','funnel')),
  name       text not null,
  spec       jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- access: the Administrator only, on every Monitoring table
do $$ declare t text; begin
  foreach t in array array['mon_modules','mon_usage_hourly','mon_sessions','mon_goals','mon_goal_values','mon_saved_views'] loop
    execute format('alter table acc.%I enable row level security', t);
    execute format('revoke all on acc.%I from public, anon', t);
    execute format('grant select, insert, update, delete on acc.%I to authenticated', t);
    execute format('drop policy if exists %I on acc.%I', t || '_admin', t);
    execute format('create policy %I on acc.%I for all to authenticated using (acc.mon_is_admin()) with check (acc.mon_is_admin())', t || '_admin', t);
  end loop;
end $$;
grant usage, select on sequence acc.mon_goals_id_seq, acc.mon_goal_values_id_seq, acc.mon_saved_views_id_seq to authenticated;

-- 8. Build Trap folded in: its Reckoner clicks (since 26 Nov) join the one recorder, then it stops
insert into public.erp_usage_events (module_id, feature_key, action, user_email, department, occurred_at, meta, client_event_id)
select 'reckoner',
       'reckoner.sheet.' || case b.element
           when 'open' then 'view_reckoner_sheet' when 'rkPick' then 'select_project' when 'rkPick:budget' then 'select_project'
           when 'search:budget' then 'search_by_customer_budget' when 'search:text' then 'search_text' when 'map' then 'open_location_in_google_maps'
           when 'print' then 'print_reckoner_sheet' when 'rkPdf' then 'download_reckoner_pdf' else regexp_replace(lower(b.element), '[^a-z0-9]+', '_', 'g') end,
       case b.kind when 'search' then 'search' else 'view' end,
       b.user_email,
       (select case when cardinality(u.department) > 0 then u.department[1] end from adm.users u where lower(u.email) = lower(b.user_email)),
       b.occurred_at, jsonb_build_object('from','build_trap') || coalesce(b.meta,'{}'::jsonb), 'bt-' || b.id
  from acc.bt_events b
 where b.feature = 'reckoner'
on conflict do nothing;
revoke execute on function acc.bt_log(jsonb) from authenticated;

-- first full build, then every hour (light: only the last 3 hours of events) and goals nightly 23:50 IST
select acc.mon_refresh('2026-01-01');
select cron.schedule('mon_refresh', '7 * * * *', $c$ select acc.mon_refresh(now() - interval '3 hours'); $c$);
select cron.schedule('mon_goal_snapshot', '20 18 * * *', $c$ select acc.mon_goal_snapshot(); $c$);
notify pgrst, 'reload schema';
