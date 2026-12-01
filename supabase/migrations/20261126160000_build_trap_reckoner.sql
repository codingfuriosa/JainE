-- APPLIED 26 Nov 2026 in the afternoon at Ayush's word ("Do the db work now its light work. do for Reckoner only for now").
-- Reckoner only: acc.bt_log accepts reckoner events only. Reminders + Impact (acc.bt_reminder_impact) are on hold in
-- 20261126201500_build_trap_ON_HOLD.sql (its one-time cron build_trap_once was cancelled).

-- BUILD TRAP (26 Nov 2026, Ayush): an Administrator-only module that checks whether what was built is used (EFFORT)
-- and whether it changes the result it was built for (IMPACT) - after Melissa Perri's "Escaping the Build Trap".
--   Effort  - every click / search on the Reckoner page and the Outstanding Reminders tab, Clarity-style: which element,
--             who, when. Recorded by the page into acc.bt_events through acc.bt_log; read through acc.bt_effort.
--   Impact  - reminders vs collections: for each reminder, did the customer pay within 7 / 15 / 30 days, how much,
--             against the 30 days before, and against customers who had dues that day but were not reminded.
--             acc.bt_reminder_impact returns the figures; the page draws them and does the statistics.
-- Only the Administrator (ayushruia1@gmail.com) can read any of it; anyone signed in can write their own clicks.

create table if not exists acc.bt_events (
  id          bigserial primary key,
  feature     text not null check (feature in ('reckoner','reminders')),
  element     text not null,              -- the function the element calls, or a fixed name (e.g. 'search')
  label       text,                       -- what the element said on screen
  kind        text not null default 'click' check (kind in ('click','search','open')),
  user_email  text not null,
  occurred_at timestamptz not null default now(),
  meta        jsonb
);
create index if not exists bt_events_feat_time on acc.bt_events (feature, occurred_at desc);
alter table acc.bt_events enable row level security;
revoke all on acc.bt_events from public, anon, authenticated;
grant all on acc.bt_events to service_role;

create or replace function acc.bt_is_admin() returns boolean
language sql stable security definer set search_path to '' as $$
  select lower(coalesce(app.current_user_email(),'')) = 'ayushruia1@gmail.com'
$$;
revoke all on function acc.bt_is_admin() from public, anon;
grant execute on function acc.bt_is_admin() to authenticated;

-- The page sends its clicks in small batches. Who clicked is taken from the sign-in, never from the batch.
create or replace function acc.bt_log(p_events jsonb) returns integer
language plpgsql security definer set search_path to '' as $$
declare v_me text := lower(coalesce(app.current_user_email(),'')); n integer;
begin
  if v_me = '' then return 0; end if;
  insert into acc.bt_events (feature, element, label, kind, user_email, occurred_at, meta)
  select e->>'feature', left(e->>'element',120), left(e->>'label',160), coalesce(e->>'kind','click'), v_me,
         least(now(), greatest(now() - interval '1 day', coalesce((e->>'at')::timestamptz, now()))),
         case when jsonb_typeof(e->'meta') = 'object' then e->'meta' end
    from jsonb_array_elements(coalesce(p_events,'[]'::jsonb)) with ordinality t(e, i)
   where i <= 100 and e->>'feature' = 'reckoner' and coalesce(e->>'element','') <> ''
     and coalesce(e->>'kind','click') in ('click','search','open');
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function acc.bt_log(jsonb) from public, anon;
grant execute on function acc.bt_log(jsonb) to authenticated;

-- EFFORT: every element used in the period, with uses, people, last use and who.
create or replace function acc.bt_effort(p_feature text, p_from date, p_to date)
returns table(element text, label text, kind text, uses bigint, people bigint, last_used timestamptz, users jsonb)
language plpgsql stable security definer set search_path to '' as $$
begin
  if not acc.bt_is_admin() then raise exception 'Build Trap is for the Administrator only'; end if;
  return query
  with e as (
    select * from acc.bt_events ev
     where ev.feature = p_feature
       and ev.occurred_at >= (p_from::timestamp at time zone 'Asia/Kolkata')
       and ev.occurred_at <  ((p_to + 1)::timestamp at time zone 'Asia/Kolkata'))
  select e.element, max(e.label), max(e.kind), count(*), count(distinct e.user_email), max(e.occurred_at),
         (select jsonb_agg(jsonb_build_object('email', u.user_email, 'uses', u.n, 'last', u.l) order by u.n desc)
            from (select e2.user_email, count(*) n, max(e2.occurred_at) l from e e2 where e2.element = e.element group by 1) u)
    from e group by e.element;
end $$;
revoke all on function acc.bt_effort(text, date, date) from public, anon;
grant execute on function acc.bt_effort(text, date, date) to authenticated;

notify pgrst, 'reload schema';
