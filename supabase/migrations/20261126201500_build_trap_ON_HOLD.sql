-- ON HOLD (26 Nov 2026): NOT applied. Ayush: "Reckoner only for now". The Reckoner part was applied as
-- 20261126160000_build_trap_reckoner.sql. Apply the Reminders recording (bt_log accepting 'reminders') and the Impact
-- function from this file when Reminders monitoring is switched on - after 20:00 IST.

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
   where i <= 100 and e->>'feature' in ('reckoner','reminders') and coalesce(e->>'element','') <> ''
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

-- IMPACT: reminders vs collections. One "episode" = a booking's first real reminder in a calendar month (several
-- reminders to the same customer in a month count once). Payments = Farvision money receipts, not reversed.
create or replace function acc.bt_reminder_impact(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date; out jsonb;
begin
  if not acc.bt_is_admin() then raise exception 'Build Trap is for the Administrator only'; end if;
  with pay as (
    select unit_id, receipt_date d, total_amount amt from cust.money_receipts
     where is_current and deleted_at is null and not coalesce(is_reversed,false)),
  u as (select booking_no, max(id) unit_id from cust.units where booking_no is not null group by 1),
  r as (   -- every real reminder in the period
    select l.booking_no, (l.sent_at at time zone 'Asia/Kolkata') ts, (l.sent_at at time zone 'Asia/Kolkata')::date d,
           l.source, l.amount, u.unit_id
      from postsales.reminder_send_log l join u on u.booking_no = l.booking_no
     where l.ok and not coalesce(l.test,false)
       and (l.sent_at at time zone 'Asia/Kolkata')::date between p_from and p_to),
  ep as (  -- first reminder per booking per month
    select distinct on (booking_no, date_trunc('month', d)) * from r order by booking_no, date_trunc('month', d), ts),
  epx as (
    select ep.*, extract(isodow from ep.d)::int dow,
      (ep.d + 7 <= today) m7, (ep.d + 15 <= today) m15, (ep.d + 30 <= today) matured,
      exists(select 1 from pay p where p.unit_id = ep.unit_id and p.d > ep.d and p.d <= ep.d + 7)  paid7,
      exists(select 1 from pay p where p.unit_id = ep.unit_id and p.d > ep.d and p.d <= ep.d + 15) paid15,
      exists(select 1 from pay p where p.unit_id = ep.unit_id and p.d > ep.d and p.d <= ep.d + 30) paid30,
      coalesce((select sum(amt) from pay p where p.unit_id = ep.unit_id and p.d > ep.d and p.d <= ep.d + 30),0) amt_after,
      coalesce((select sum(amt) from pay p where p.unit_id = ep.unit_id and p.d > ep.d - 30 and p.d <= ep.d),0) amt_before,
      (select min(p.d - ep.d) from pay p where p.unit_id = ep.unit_id and p.d > ep.d and p.d <= ep.d + 60) days_to_pay,
      (select s.net_outstanding from cust.outstanding_snapshot s where s.unit_id = ep.unit_id and s.deleted_at is null
          and s.as_on_date <= ep.d order by s.as_on_date desc limit 1) dues
      from ep),
  -- Comparison group: for each month with reminders, the customers who had dues on the day the month's reminders
  -- typically went out (the median send date - their latest dues snapshot on or before it) and got no reminder that
  -- month. Their 7 / 15 / 30 days are counted from that same day, so both groups are measured over the same dates.
  -- Only possible from the first dues snapshot (18 Sep 2026) on.
  mon as (select date_trunc('month', d)::date m, (percentile_disc(0.5) within group (order by d))::date md from epx group by 1),
  snap as (
    select mon.m, mon.md,
           (select max(as_on_date) from cust.outstanding_snapshot where deleted_at is null and as_on_date <= mon.md
              and as_on_date >= mon.md - 7) snapd
      from mon),
  ctl as (
    select snap.m, s.unit_id,
           exists(select 1 from pay p where p.unit_id = s.unit_id and p.d > snap.md and p.d <= snap.md + 7)  paid7,
           exists(select 1 from pay p where p.unit_id = s.unit_id and p.d > snap.md and p.d <= snap.md + 15) paid15,
           exists(select 1 from pay p where p.unit_id = s.unit_id and p.d > snap.md and p.d <= snap.md + 30) paid30,
           (snap.md + 7 <= today) m7, (snap.md + 15 <= today) m15, (snap.md + 30 <= today) matured
      from snap join cust.outstanding_snapshot s on s.as_on_date = snap.snapd and s.deleted_at is null and s.net_outstanding > 0
     where snap.snapd is not null
       and not exists (select 1 from r where r.unit_id = s.unit_id and date_trunc('month', r.d) = snap.m)),
  coll as (
    select date_trunc('month', d)::date m, count(*) n, sum(amt) amt from pay
     where d between p_from and least(p_to, today) group by 1),
  rem_m as (select date_trunc('month', d)::date m, count(*) n, count(distinct booking_no) b from r group by 1)
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'today', today,
    'first_snapshot', (select min(as_on_date) from cust.outstanding_snapshot where deleted_at is null),
    'reminders', (select count(*) from r), 'episodes', (select count(*) from epx),
    'matured', (select count(*) from epx where matured),
    'treated', (select jsonb_build_object('n7', count(*) filter (where m7), 'paid7', count(*) filter (where m7 and paid7),
                 'n15', count(*) filter (where m15), 'paid15', count(*) filter (where m15 and paid15),
                 'n', count(*) filter (where matured), 'paid30', count(*) filter (where matured and paid30),
                 'amt_after', sum(amt_after) filter (where matured), 'amt_before', sum(amt_before) filter (where matured),
                 'median_days', percentile_cont(0.5) within group (order by days_to_pay) filter (where matured))
                  from epx),
    -- the same windows, for reminders in months that have a comparison group, and for that group
    'treated_ctl_months', (select jsonb_build_object('n7', count(*) filter (where m7), 'paid7', count(*) filter (where m7 and paid7),
                  'n15', count(*) filter (where m15), 'paid15', count(*) filter (where m15 and paid15),
                  'n30', count(*) filter (where matured), 'paid30', count(*) filter (where matured and paid30))
                  from epx where date_trunc('month', d)::date in (select m from ctl)),
    'control', (select jsonb_build_object('n7', count(*) filter (where m7), 'paid7', count(*) filter (where m7 and paid7),
                  'n15', count(*) filter (where m15), 'paid15', count(*) filter (where m15 and paid15),
                  'n30', count(*) filter (where matured), 'paid30', count(*) filter (where matured and paid30)) from ctl),
    'monthly', (select jsonb_agg(jsonb_build_object('m', mm.m, 'reminders', coalesce(rm.n,0), 'bookings', coalesce(rm.b,0),
                  'coll_n', coalesce(c.n,0), 'coll_amt', coalesce(c.amt,0),
                  'after_amt', (select coalesce(sum(amt_after),0) from epx where date_trunc('month', d)::date = mm.m)) order by mm.m)
                  from (select m from coll union select m from rem_m) mm left join coll c on c.m = mm.m left join rem_m rm on rm.m = mm.m),
    'by_dow', (select jsonb_agg(jsonb_build_object('dow', dow, 'n15', n15, 'paid15', p15, 'n', n, 'paid30', p) order by dow)
                 from (select dow, count(*) filter (where m15) n15, count(*) filter (where m15 and paid15) p15,
                              count(*) filter (where matured) n, count(*) filter (where matured and paid30) p from epx group by dow) x),
    'by_source', (select jsonb_agg(jsonb_build_object('source', source, 'n15', n15, 'paid15', p15, 'n', n, 'paid30', p, 'amt', a))
                 from (select coalesce(source,'—') source, count(*) filter (where m15) n15, count(*) filter (where m15 and paid15) p15,
                              count(*) filter (where matured) n, count(*) filter (where matured and paid30) p,
                              sum(amt_after) filter (where matured) a from epx group by 1) x),
    'control_months', (select jsonb_agg(jsonb_build_object('m', m, 'from', md, 'dues_snapshot', snapd)) from snap where snapd is not null),
    'by_band', (select jsonb_agg(jsonb_build_object('band', band, 'n', n, 'paid30', p, 'amt', a) order by o)
                 from (select case when coalesce(amount, dues) is null then 'Unknown' when coalesce(amount, dues) < 100000 then 'Under ₹1 L'
                                   when coalesce(amount, dues) < 500000 then '₹1–5 L' when coalesce(amount, dues) < 1000000 then '₹5–10 L' else '₹10 L+' end band,
                              min(case when coalesce(amount, dues) is null then 9 when coalesce(amount, dues) < 100000 then 1 when coalesce(amount, dues) < 500000 then 2
                                       when coalesce(amount, dues) < 1000000 then 3 else 4 end) o,
                              count(*) n, count(*) filter (where paid30) p, sum(amt_after) a
                         from epx where matured group by 1) x),
    'days_hist', (select jsonb_build_object('d0_7', count(*) filter (where days_to_pay between 1 and 7), 'd8_15', count(*) filter (where days_to_pay between 8 and 15),
                   'd16_30', count(*) filter (where days_to_pay between 16 and 30), 'd31_60', count(*) filter (where days_to_pay between 31 and 60),
                   'none', count(*) filter (where days_to_pay is null)) from epx where matured)
  ) into out;
  return out;
end $$;
revoke all on function acc.bt_reminder_impact(date, date) from public, anon;
grant execute on function acc.bt_reminder_impact(date, date) to authenticated;
notify pgrst, 'reload schema';
