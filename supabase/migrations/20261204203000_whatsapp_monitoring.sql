-- WHATSAPP MONITORING (4 Dec 2026, Ayush: "CP Monitoring -> WhatsApp Monitoring ... Templates, Campaign Management,
-- Inbox / Chatbox, Analytics and Reports, Settings" - "Don't make the AI part, just make the interface right now").
-- Schema wam. The interface reads and writes these tables. Nothing here talks to Meta: sending, the webhook and the
-- scheduler are edge functions still to come, after Meta access is set up. CPs are NOT copied - wam.contacts points at
-- cpm.partners (one WhatsApp number per row, several numbers per CP allowed).
-- Access: module 'cp_whatsapp' (app.has_module) or super admin. Applied by the one-time cron wam_schema_once (20:30 IST).
create schema if not exists wam;
grant usage on schema wam to authenticated, service_role;

create or replace function wam.can() returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_superadmin() or app.has_module('cp_whatsapp')
$$;
grant execute on function wam.can() to authenticated;

-- the one official number and the house rules (one row, id = 1). Ids only - the Meta token stays a server secret.
create table if not exists wam.settings (
  id               integer primary key default 1 check (id = 1),
  waba_id          text,
  phone_number_id  text,
  display_number   text,
  display_name     text,
  send_per_minute  integer not null default 60,
  optout_words     text[]  not null default array['STOP','UNSUBSCRIBE'],
  office_start     time    not null default '10:00',
  office_end       time    not null default '21:00',
  updated_by       text,
  updated_at       timestamptz not null default now()
);
insert into wam.settings (id) values (1) on conflict (id) do nothing;

-- WhatsApp numbers of Channel Partners (linked to the existing CP record; never a second CP list)
create table if not exists wam.contacts (
  id              bigserial primary key,
  partner_id      bigint references cpm.partners(id) on delete set null,
  person          text,
  role            text,                                  -- Owner, Executive, ...
  wa_number       text not null unique check (wa_number ~ '^[0-9]{10,15}$'),   -- digits with country code, e.g. 919830012345
  consent         boolean not null default false,
  consent_source  text,                                  -- form, portal, onboarding, verbal (recorded), ...
  consent_at      timestamptz,
  opted_out_at    timestamptz,
  notes           text,
  created_by      text default app.current_user_email(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists contacts_partner on wam.contacts (partner_id);

create table if not exists wam.groups (
  id          bigserial primary key,
  name        text not null unique,
  description text,
  created_by  text default app.current_user_email(),
  created_at  timestamptz not null default now()
);
create table if not exists wam.group_members (
  group_id    bigint not null references wam.groups(id) on delete cascade,
  contact_id  bigint not null references wam.contacts(id) on delete cascade,
  primary key (group_id, contact_id)
);

-- message templates: built here, submitted to Meta (later), status kept here
create table if not exists wam.templates (
  id               bigserial primary key,
  name             text not null unique check (name ~ '^[a-z0-9_]+$' and length(name) <= 512),   -- Meta's rule: lower case, digits, underscores
  language         text not null default 'en',
  category         text not null default 'MARKETING' check (category in ('MARKETING','UTILITY')),
  header_type      text not null default 'none' check (header_type in ('none','text','image','video','document')),
  header_text      text,
  header_media     text,          -- storage path in bucket wam-media
  header_media_name text,
  body             text not null default '',
  footer           text,
  buttons          jsonb not null default '[]'::jsonb,   -- [{type:'url'|'phone'|'quick_reply', text, url?, phone?}]
  variables        jsonb not null default '[]'::jsonb,   -- [{n:1, field:'cp_name'|'cp_firm'|'project'|'custom', sample:'...'}]
  status           text not null default 'draft' check (status in ('draft','submitted','approved','rejected','paused','disabled')),
  meta_id          text,
  rejected_reason  text,
  submitted_at     timestamptz,
  created_by       text default app.current_user_email(),
  created_at       timestamptz not null default now(),
  updated_by       text,
  updated_at       timestamptz not null default now()
);

-- campaigns: send now / scheduled / recurring
create table if not exists wam.campaigns (
  id            bigserial primary key,
  name          text not null,
  template_id   bigint references wam.templates(id),
  kind          text not null check (kind in ('adhoc','scheduled','recurring')),
  audience      jsonb not null default '{"mode":"all"}'::jsonb,   -- {mode:'all'|'contacts'|'groups'|'project', ids:[], project:''}
  var_values    jsonb not null default '{}'::jsonb,               -- fixed values for 'custom' variables {"2":"..."}
  send_at       timestamptz,                                      -- adhoc / scheduled
  frequency     text check (frequency in ('daily','weekly','fortnightly','monthly','quarterly')),
  start_date    date,
  send_time     time,
  end_date      date,
  next_run_at   timestamptz,
  skip_next     boolean not null default false,
  status        text not null default 'draft' check (status in ('draft','active','paused','cancelled','completed')),
  created_by    text default app.current_user_email(),
  created_at    timestamptz not null default now(),
  updated_by    text,
  updated_at    timestamptz not null default now()
);
create table if not exists wam.campaign_runs (
  id           bigserial primary key,
  campaign_id  bigint not null references wam.campaigns(id) on delete cascade,
  run_at       timestamptz not null default now(),
  status       text not null default 'queued' check (status in ('queued','sending','done','failed','skipped')),
  total        integer not null default 0,
  note         text
);

-- one conversation per contact, and every message in or out
create table if not exists wam.conversations (
  id            bigserial primary key,
  contact_id    bigint not null unique references wam.contacts(id) on delete cascade,
  status        text not null default 'human_assigned' check (status in ('ai_enabled','human_assigned','human_active','ai_paused','escalation_pending')),
  assigned_to   text,
  last_in_at    timestamptz,      -- the CP's last message (24-hour window)
  last_at       timestamptz,
  last_text     text,
  unread        integer not null default 0,
  created_at    timestamptz not null default now()
);
create table if not exists wam.messages (
  id               bigserial primary key,
  conversation_id  bigint references wam.conversations(id) on delete cascade,
  contact_id       bigint references wam.contacts(id) on delete set null,
  direction        text not null check (direction in ('in','out')),
  sender_kind      text not null default 'human' check (sender_kind in ('cp','campaign','human','ai','system')),
  sent_by          text,          -- employee email for human replies
  campaign_id      bigint references wam.campaigns(id) on delete set null,
  run_id           bigint references wam.campaign_runs(id) on delete set null,
  template_id      bigint references wam.templates(id) on delete set null,
  kind             text not null default 'text',   -- text, image, video, document, audio, template, button, ...
  body             text,
  media_path       text,
  media_name       text,
  meta_id          text unique,
  status           text not null default 'queued' check (status in ('queued','sent','delivered','read','failed','received')),
  error            text,
  created_at       timestamptz not null default now(),
  sent_at          timestamptz,
  delivered_at     timestamptz,
  read_at          timestamptz,
  failed_at        timestamptz,
  clicked_at       timestamptz,
  replied_at       timestamptz
);
create index if not exists messages_conv on wam.messages (conversation_id, created_at);
create index if not exists messages_campaign on wam.messages (campaign_id);
create table if not exists wam.notes (
  id               bigserial primary key,
  conversation_id  bigint not null references wam.conversations(id) on delete cascade,
  body             text not null,
  by               text default app.current_user_email(),
  at               timestamptz not null default now()
);

-- tracked website buttons
create table if not exists wam.links (
  code         text primary key,
  message_id   bigint references wam.messages(id) on delete cascade,
  contact_id   bigint references wam.contacts(id) on delete set null,
  campaign_id  bigint references wam.campaigns(id) on delete set null,
  template_id  bigint references wam.templates(id) on delete set null,
  button       integer,
  url          text not null,
  created_at   timestamptz not null default now()
);
create table if not exists wam.clicks (
  id     bigserial primary key,
  code   text not null references wam.links(code) on delete cascade,
  at     timestamptz not null default now(),
  agent  text
);

-- audit: same row log as CP Monitoring
create table if not exists wam.audit (
  id      bigserial primary key,
  tbl     text not null,
  row_id  text,
  action  text not null,
  before  jsonb,
  after   jsonb,
  by      text default app.current_user_email(),
  at      timestamptz not null default now()
);
create or replace function wam.audit_row() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into wam.audit (tbl, row_id, action, before, after)
  values (tg_table_name, (case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id',
          lower(tg_op), case when tg_op<>'INSERT' then to_jsonb(old) end, case when tg_op<>'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
do $$ declare t text; begin
  foreach t in array array['settings','contacts','groups','templates','campaigns','conversations'] loop
    execute format('drop trigger if exists %I_audit on wam.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on wam.%I for each row execute function wam.audit_row()', t, t);
  end loop;
end $$;

-- RLS: the module's people read and write; nobody else
do $$ declare t text; begin
  foreach t in array array['settings','contacts','groups','group_members','templates','campaigns','campaign_runs','conversations','messages','notes','links','clicks','audit'] loop
    execute format('alter table wam.%I enable row level security', t);
    execute format('drop policy if exists %I_rw on wam.%I', t, t);
    execute format('create policy %I_rw on wam.%I for all to authenticated using (wam.can()) with check (wam.can())', t, t);
    execute format('grant select, insert, update, delete on wam.%I to authenticated', t);
    execute format('grant all on wam.%I to service_role', t);
  end loop;
end $$;
grant usage, select on all sequences in schema wam to authenticated, service_role;

-- CP names and projects for WhatsApp Monitoring people who do not hold CP Monitoring (cpm.partners is closed to them).
-- Read only: id, name, firm, active and the projects the CP has booked in.
create or replace function wam.partner_list() returns table (id bigint, name text, firm text, active boolean, projects text[])
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.firm, p.active,
         coalesce((select array_agg(distinct b.project order by b.project) from cpm.bookings b where b.partner_id = p.id and b.project is not null), '{}')
    from cpm.partners p where wam.can() order by p.name
$$;
grant execute on function wam.partner_list() to authenticated;

-- live inbox
do $$ begin
  begin alter publication supabase_realtime add table wam.messages; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table wam.conversations; exception when duplicate_object then null; end;
end $$;

-- media (template headers, files sent in chats): private bucket, same access rule
-- (in its own block: if the storage schema refuses, the rest of this file still applies and the result is noted in wam.audit)
do $$ begin
  insert into storage.buckets (id, name, public, file_size_limit) values ('wam-media', 'wam-media', false, 104857600) on conflict (id) do nothing;
  drop policy if exists wam_media_rw on storage.objects;
  create policy wam_media_rw on storage.objects for all to authenticated
    using (bucket_id = 'wam-media' and wam.can()) with check (bucket_id = 'wam-media' and wam.can());
  insert into wam.audit (tbl, action, after, by) values ('storage', 'setup', '{"bucket":"wam-media","ok":true}', 'migration');
exception when others then
  insert into wam.audit (tbl, action, after, by) values ('storage', 'setup', jsonb_build_object('ok', false, 'error', sqlerrm), 'migration');
end $$;

-- expose wam to the API (sb.schema('wam')) - appended to whatever list is live, so other schemas are kept
do $$ declare cur text; begin
  select split_part(c, '=', 2) into cur from pg_db_role_setting s join pg_roles r on r.oid = s.setrole, unnest(s.setconfig) c
   where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%';
  if cur is not null and position(',wam' in cur) = 0 then
    execute format('alter role authenticator set pgrst.db_schemas = %L', cur || ',wam');
  end if;
end $$;
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
