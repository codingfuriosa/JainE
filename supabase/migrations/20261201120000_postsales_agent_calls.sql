-- POST SALES CALL RECORDINGS (FasterQ) -------------------------------------------------------
--
-- WHY A TABLE AT ALL, WHEN FASTERQ ALREADY HAS THE CALLS. Because it will not keep them. We pay
-- for the tracking, not the storage, so each month's recordings are dropped when the next month
-- begins. Everything FasterQ knows is therefore copied here within a day of the call, and the
-- audio itself is copied into our own S3 bucket. After that the FasterQ copy may go whenever it
-- likes.
--
-- THE API IT IS FED FROM IS NARROW, which is why the sync runs daily rather than monthly:
--   * a query may not span more than 7 days;
--   * at most 500 rows come back, OLDEST FIRST, and nothing in the response says it was truncated
--     - a week that holds 505 calls answers "count: 500" with a straight face;
--   * there is no paging at all (`page` and `offset` are accepted and ignored);
--   * 30 requests a minute.
-- A day at a time sits inside every one of those. The busiest day seen so far is 174 calls.
--
-- call_id IS FASTERQ'S OWN ID and the primary key, so a re-run of any day updates rather than
-- duplicates. Re-runs are expected: after an outage, a gap, a day somebody wants fetched again.
--
-- WHAT IS NOT HERE: no write policy. Rows arrive only through the service role (the sync function),
-- never from a browser. Reading is for the Post Sales team and the administrators - the same people
-- who already hold the custportal_admin module - minus the photo-only roles, who are site and
-- vendor staff with no business hearing a customer call.

create schema if not exists postsales;

-- ---------------------------------------------------------------- who the agents are
-- FasterQ identifies an agent by its own userId and the SIM in their hand. Neither is an address we
-- can join on, so the mapping to a JAIN-E login lives here rather than being guessed at read time.
create table if not exists postsales.call_agents (
  agent_user_id text primary key,
  agent_phone   text,
  agent_name    text,
  email         text,
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

comment on table postsales.call_agents is
  'FasterQ agent (userId / SIM) -> JAIN-E login. Seeded with the four Post Sales callers.';

-- The four Post Sales callers, confirmed 1 Dec 2026. The ids and SIMs are FasterQ's own, read from
-- a week of live calls; the names are how FasterQ spells them, the emails are ours.
insert into postsales.call_agents (agent_user_id, agent_phone, agent_name, email) values
  ('6b07d685e97d8839e8cd5b83','7044111333','Jiya',      'customercare3@thejaingroup.com'),
  ('6b07d623e97d8839e8cd539a','8420541541','Pallabita', 'customercare1@thejaingroup.com'),
  ('6b07d657e97d8839e8cd5732','9007576657','Riya',      'customercare2@thejaingroup.com'),
  ('6b0416b4d2b0c38c31f6f8d0','9230992788','Rima',      'wecare@thejaingroup.com')
on conflict (agent_user_id) do update
  set agent_phone = excluded.agent_phone,
      agent_name  = excluded.agent_name,
      email       = excluded.email;

-- ---------------------------------------------------------------- the calls
create table if not exists postsales.agent_calls (
  call_id            text primary key,
  start_time         timestamptz not null,
  answered           boolean     not null default false,
  inbound            boolean     not null default false,
  duration_sec       integer     not null default 0,
  ring_duration_sec  integer,

  -- the other party
  number             text,
  phone_e164         text,
  phonebook_name     text,

  -- the agent
  agent_user_id      text,
  agent_name         text,
  agent_phone        text,
  agent_email        text,

  -- the recording: rec_url is FasterQ's (public, and temporary); storage_path is ours (private,
  -- read through s3-sign like every other file in the app) and is the one the page plays.
  rec_url            text,
  storage_path       text,
  rec_bytes          bigint,
  mirrored_at        timestamptz,
  mirror_error       text,
  mirror_tries       integer     not null default 0,

  -- transcription (filled by the second phase; the columns exist now so that phase needs no
  -- migration of its own)
  transcript         text,
  transcript_turns   jsonb,
  transcript_lang    text,
  transcribed_at     timestamptz,
  transcript_error   text,
  transcript_tries   integer     not null default 0,

  -- who was called, when we can tell. Only about one number in five is a customer we hold; the
  -- rest are prospects, vendors and wrong numbers, so this is a convenience, never a filter.
  customer_id        bigint,

  fq_created_at      timestamptz,
  first_seen_at      timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists agent_calls_start_idx    on postsales.agent_calls (start_time desc);
create index if not exists agent_calls_agent_idx    on postsales.agent_calls (agent_email, start_time desc);
create index if not exists agent_calls_phone_idx    on postsales.agent_calls (phone_e164);
create index if not exists agent_calls_customer_idx on postsales.agent_calls (customer_id) where customer_id is not null;
-- the mirror queue: answered calls that have audio at FasterQ but not yet here
create index if not exists agent_calls_to_mirror_idx on postsales.agent_calls (start_time)
  where rec_url is not null and storage_path is null;

comment on table postsales.agent_calls is
  'One row per FasterQ call. call_id is theirs, so re-running a day updates instead of duplicating.';

-- ---------------------------------------------------------------- how a sync run went
-- Without this, a sync that quietly stopped looks exactly like a quiet day. The page shows the last
-- run so a gap is visible to the people who would notice it.
create table if not exists postsales.call_sync_runs (
  id            bigserial primary key,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  day_from      date,
  day_to        date,
  calls_seen    integer not null default 0,
  calls_new     integer not null default 0,
  recs_mirrored integer not null default 0,
  truncated     boolean not null default false,  -- 500 came back: the day needs splitting
  ok            boolean,
  error         text
);
create index if not exists call_sync_runs_started_idx on postsales.call_sync_runs (started_at desc);

-- ---------------------------------------------------------------- who may read it
-- The page's own rule, in the database. cpaPhotosOnly() in src/core/06-nav.js draws the same line
-- on the client; this is what actually enforces it.
create or replace function postsales.can_see_calls()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1 from adm.users u
     where u.email = app.current_user_email()
       and u.active
       and 'custportal_admin' = any(coalesce(u.modules,'{}'))
       -- photo-only roles (site engineers, the photo backup) are not part of this
       and not ('custportal_photos' = any(coalesce(u.modules,'{}')))
  ) or app.is_superadmin()
$$;

comment on function postsales.can_see_calls() is
  'Post Sales call recordings: the custportal_admin holders, minus the photo-only roles.';

alter table postsales.agent_calls  enable row level security;
alter table postsales.call_agents  enable row level security;
alter table postsales.call_sync_runs enable row level security;

drop policy if exists agent_calls_read    on postsales.agent_calls;
drop policy if exists call_agents_read    on postsales.call_agents;
drop policy if exists call_sync_runs_read on postsales.call_sync_runs;

-- Read only, and nothing else: every write arrives through the service role.
create policy agent_calls_read    on postsales.agent_calls    for select to authenticated using (postsales.can_see_calls());
create policy call_agents_read    on postsales.call_agents    for select to authenticated using (postsales.can_see_calls());
create policy call_sync_runs_read on postsales.call_sync_runs for select to authenticated using (postsales.can_see_calls());

grant usage on schema postsales to authenticated;
grant select on postsales.agent_calls, postsales.call_agents, postsales.call_sync_runs to authenticated;
