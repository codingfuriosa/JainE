-- CP BOOKING MONITORING (26 Nov 2026, Ayush's "Master Implementation Prompt - JAINe CP Booking Monitoring Module").
-- Replaces the Channel Sales team's Excel "Channel_Partner_Booking Masterfile with tracker". Schema cpm.
--   partners          the CP master (one row per CP; emails remembered against the CP, never by a similar name)
--   slab_config       brokerage slabs per project, effective-dated and versioned (Oct-Dec 2026 PDF loaded)
--   incentive_config  executive incentive per project + unit type, effective-dated and versioned
--   bookings          the Booking Log - one row per CP booking (Excel history, Farvision, or entered by hand)
--   calc_snapshots    the brokerage % / amount and the incentive given to a booking - locked, never recalculated
--   milestones        10% paid / 20% paid / agreement signed (Farvision); brokerage_payable = all three
--   payouts           CP brokerage bill + payout, executive 50% and full incentive invoice + cheque (three separate kinds)
--   emails            invoice-request and cancellation emails: queued for approval, never sent without it
--   cancellations     every cancellation event of a booking
--   settings          module switches (CP email monitoring: disabled; payment target 7 days ...)
--   audit             every change made through the page
-- Access: module 'cp_monitor' (app.has_module) or super admin. Applied by the one-time cron cpm_schema_once (20:05 IST).
create schema if not exists cpm;
grant usage on schema cpm to authenticated, service_role;

create or replace function cpm.can() returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_superadmin() or app.has_module('cp_monitor')
$$;
grant execute on function cpm.can() to authenticated;

create table if not exists cpm.partners (
  id            bigserial primary key,
  name          text not null,
  firm          text,
  phone         text,
  primary_email text,
  extra_emails  text[] not null default '{}',
  rera_no       text,
  onboarded_on  date,
  active        boolean not null default true,
  created_by    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists partners_name_uq on cpm.partners (lower(regexp_replace(name, '\s+', ' ', 'g')));

create table if not exists cpm.slab_config (
  id             bigserial primary key,
  project        text not null,
  effective_from date not null,
  effective_to   date,
  min_count      integer not null,
  max_count      integer,                -- null = and above
  pct            numeric not null check (pct >= 0 and pct < 1),
  version        text not null,
  needs_confirm  boolean not null default false,
  note           text,
  created_by     text,
  created_at     timestamptz not null default now()
);
create table if not exists cpm.incentive_config (
  id             bigserial primary key,
  project        text not null,
  unit_type      text not null,          -- '2 BHK', '3 BHK', ... or 'Any'
  amount         numeric not null check (amount >= 0),
  effective_from date not null,
  effective_to   date,
  version        text not null,
  needs_confirm  boolean not null default false,
  created_by     text,
  created_at     timestamptz not null default now()
);

create table if not exists cpm.bookings (
  id                  uuid primary key default gen_random_uuid(),
  source              text not null check (source in ('excel','farvision','manual')),
  excel_row           integer unique,                 -- the Entry tab's row (makes the Excel import repeatable)
  fv_booking_no       text unique,                    -- Farvision's booking number, when matched
  rb_id               text unique,                    -- RealtyBucket broker intimation id
  booking_date        date not null,
  fy                  text not null,                  -- 'FY2026-27'
  quarter             text not null,                  -- 'FY2026-27 Q3'
  month               text not null,                  -- '2026-10'
  partner_id          bigint references cpm.partners(id),
  cp_executive        text,
  cp_email            text,
  project             text not null,
  client_name         text not null,
  unit_type           text,
  flat                text,
  consideration       numeric,
  total_cost          numeric,                        -- typed by hand only, never carried over
  car_parking         boolean,
  unit_status         text not null default 'Active' check (unit_status in ('Active','Cancelled')),
  cancellation_date   date,
  cancellation_reason text,
  review              text,                           -- why a person must look at it (null = fine)
  note                text,
  created_by          text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists bookings_partner on cpm.bookings (partner_id, project, quarter);
create index if not exists bookings_date on cpm.bookings (booking_date);

-- the % and amount given to a booking: written once and kept (Ayush: "Booking A must remain at 3.5%")
create table if not exists cpm.calc_snapshots (
  id             bigserial primary key,
  booking_id     uuid not null references cpm.bookings(id) on delete cascade,
  kind           text not null check (kind in ('brokerage','incentive')),
  pct            numeric,
  slab           text,
  qtr_count      integer,
  base_value     numeric,
  amount         numeric,
  config_version text,
  source         text not null default 'system',  -- 'excel' (history), 'system', 'approved_recalc'
  is_current     boolean not null default true,
  reason         text,
  created_by     text,
  created_at     timestamptz not null default now()
);
create unique index if not exists calc_one_current on cpm.calc_snapshots (booking_id, kind) where is_current;

create table if not exists cpm.milestones (
  booking_id      uuid primary key references cpm.bookings(id) on delete cascade,
  p10             boolean not null default false,
  p10_date        date,
  p20             boolean not null default false,
  p20_date        date,
  agreement       boolean not null default false,
  agreement_date  date,
  paid_pct        numeric,
  source          text,                         -- 'excel' or 'farvision'
  synced_at       timestamptz not null default now(),
  brokerage_payable boolean generated always as (p10 and p20 and agreement) stored
);

create table if not exists cpm.payouts (
  id            bigserial primary key,
  booking_id    uuid not null references cpm.bookings(id) on delete cascade,
  kind          text not null check (kind in ('brokerage','exec50','execfull')),
  bill_date     date,          -- brokerage: Bill Raised Date; exec: invoice date
  doc_id        text,          -- the JainE Id from Invoice Processing (flow_cases.jaine_id)
  paid_date     date,          -- brokerage: payout date; exec: cheque date
  amount        numeric,
  email_sent_on date,          -- brokerage: Brokerage Email Sent (history)
  updated_by    text,
  updated_at    timestamptz not null default now(),
  unique (booking_id, kind)
);

create table if not exists cpm.emails (
  id          bigserial primary key,
  booking_id  uuid references cpm.bookings(id) on delete cascade,
  partner_id  bigint references cpm.partners(id),
  kind        text not null check (kind in ('invoice_request','cancellation')),
  recipient   text,
  subject     text,
  body        text,
  status      text not null default 'queued' check (status in ('queued','approved','sent','failed','suppressed','cancelled')),
  why         text,
  message_id  text,
  thread_id   text,
  approved_by text,
  sent_at     timestamptz,
  error       text,
  tries       integer not null default 0,
  event_key   text unique,          -- one email per booking + kind (+ cancellation event)
  created_at  timestamptz not null default now()
);

create table if not exists cpm.cancellations (
  id            bigserial primary key,
  booking_id    uuid not null references cpm.bookings(id) on delete cascade,
  prev_status   text,
  new_status    text,
  cancel_date   date,
  source_event  text,
  notify_status text,
  created_at    timestamptz not null default now()
);

create table if not exists cpm.settings (
  key        text primary key,
  value      text,
  updated_by text,
  updated_at timestamptz not null default now()
);
insert into cpm.settings (key, value) values
  ('cp_email_monitoring','disabled'), ('pay_target_days','7'), ('auto_send','off'),
  ('sender_name','The Jain Group')
on conflict (key) do nothing;

create table if not exists cpm.audit (
  id      bigserial primary key,
  tbl     text not null,
  row_id  text,
  action  text not null,
  before  jsonb,
  after   jsonb,
  by      text default app.current_user_email(),
  at      timestamptz not null default now()
);
create or replace function cpm.audit_row() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into cpm.audit (tbl, row_id, action, before, after)
  values (tg_table_name, coalesce((case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id', (case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'booking_id'),
          lower(tg_op), case when tg_op<>'INSERT' then to_jsonb(old) end, case when tg_op<>'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
do $$ declare t text; begin
  foreach t in array array['partners','slab_config','incentive_config','bookings','calc_snapshots','milestones','payouts','emails','settings'] loop
    execute format('drop trigger if exists %I_audit on cpm.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on cpm.%I for each row execute function cpm.audit_row()', t, t);
  end loop;
end $$;

-- a locked snapshot can be replaced only by an approved recalculation (source 'approved_recalc' with a reason)
create or replace function cpm.lock_snapshot() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Brokerage / incentive history cannot be deleted'; end if;
  if (old.pct is distinct from new.pct or old.amount is distinct from new.amount or old.base_value is distinct from new.base_value)
    then raise exception 'A booking''s brokerage / incentive is locked - add an approved recalculation instead'; end if;
  return new;
end $$;
drop trigger if exists calc_lock on cpm.calc_snapshots;
create trigger calc_lock before update or delete on cpm.calc_snapshots for each row execute function cpm.lock_snapshot();

-- RLS: the module's people read and write; nobody else
do $$ declare t text; begin
  foreach t in array array['partners','slab_config','incentive_config','bookings','calc_snapshots','milestones','payouts','emails','cancellations','settings','audit'] loop
    execute format('alter table cpm.%I enable row level security', t);
    execute format('drop policy if exists %I_rw on cpm.%I', t, t);
    execute format('create policy %I_rw on cpm.%I for all to authenticated using (cpm.can()) with check (cpm.can())', t, t);
    execute format('grant select, insert, update, delete on cpm.%I to authenticated', t);
    execute format('grant all on cpm.%I to service_role', t);
  end loop;
end $$;
grant usage, select on all sequences in schema cpm to authenticated, service_role;

-- SLABS: "Channel Partner Slab Oct-Dec 2026" (1 Oct - 31 Dec 2026). Dream Diamond: none in the PDF - left for an administrator.
insert into cpm.slab_config (project, effective_from, effective_to, min_count, max_count, pct, version, note)
select * from (values
  ('Dream World City',        date '2026-10-01', date '2026-12-31', 1, 3,    0.025, 'Oct-Dec 2026', null),
  ('Dream World City',        date '2026-10-01', date '2026-12-31', 4, 6,    0.035, 'Oct-Dec 2026', null),
  ('Dream World City',        date '2026-10-01', date '2026-12-31', 7, null, 0.040, 'Oct-Dec 2026', null),
  ('Dream Exotica',           date '2026-10-01', date '2026-12-31', 1, null, 0.030, 'Oct-Dec 2026', 'Any unit'),
  ('Dream One',               date '2026-10-01', date '2026-12-31', 1, null, 0.035, 'Oct-Dec 2026', 'Any unit'),
  ('Dream Eco City',          date '2026-10-01', date '2026-12-31', 1, 3,    0.030, 'Oct-Dec 2026', 'Bungalows & Apartments (Durgapur)'),
  ('Dream Eco City',          date '2026-10-01', date '2026-12-31', 4, 7,    0.035, 'Oct-Dec 2026', 'Bungalows & Apartments (Durgapur)'),
  ('Dream Eco City',          date '2026-10-01', date '2026-12-31', 8, null, 0.040, 'Oct-Dec 2026', 'Bungalows & Apartments (Durgapur)'),
  ('Dream Valley',            date '2026-10-01', date '2026-12-31', 1, 3,    0.030, 'Oct-Dec 2026', 'Siliguri'),
  ('Dream Valley',            date '2026-10-01', date '2026-12-31', 4, 7,    0.035, 'Oct-Dec 2026', 'Siliguri'),
  ('Dream Valley',            date '2026-10-01', date '2026-12-31', 8, null, 0.040, 'Oct-Dec 2026', 'Siliguri'),
  ('Dream Gurukul',           date '2026-10-01', date '2026-12-31', 1, 2,    0.030, 'Oct-Dec 2026', null),
  ('Dream Gurukul',           date '2026-10-01', date '2026-12-31', 3, 4,    0.035, 'Oct-Dec 2026', null),
  ('Dream Gurukul',           date '2026-10-01', date '2026-12-31', 5, null, 0.040, 'Oct-Dec 2026', null),
  ('Dream Ananta',            date '2026-10-01', date '2026-12-31', 1, 2,    0.030, 'Oct-Dec 2026', null),
  ('Dream Ananta',            date '2026-10-01', date '2026-12-31', 3, 4,    0.035, 'Oct-Dec 2026', null),
  ('Dream Ananta',            date '2026-10-01', date '2026-12-31', 5, null, 0.040, 'Oct-Dec 2026', null)
) v where not exists (select 1 from cpm.slab_config where version = 'Oct-Dec 2026');

insert into cpm.incentive_config (project, unit_type, amount, effective_from, effective_to, version)
select * from (values
  ('Dream World City','2 BHK',10000, date '2026-10-01', date '2026-12-31','Oct-Dec 2026'),
  ('Dream World City','3 BHK',10000, date '2026-10-01', date '2026-12-31','Oct-Dec 2026'),
  ('Dream Exotica','Any',10000,      date '2026-10-01', date '2026-12-31','Oct-Dec 2026'),
  ('Dream One','2 BHK',30000,        date '2026-10-01', date '2026-12-31','Oct-Dec 2026'),
  ('Dream One','3 BHK',50000,        date '2026-10-01', date '2026-12-31','Oct-Dec 2026'),
  ('Dream One','4 BHK',50000,        date '2026-10-01', date '2026-12-31','Oct-Dec 2026'),
  ('Dream One','Penthouse',50000,    date '2026-10-01', date '2026-12-31','Oct-Dec 2026'),
  ('Dream Eco City','Any',10000,     date '2026-10-01', date '2026-12-31','Oct-Dec 2026'),
  ('Dream Valley','Any',10000,       date '2026-10-01', date '2026-12-31','Oct-Dec 2026'),
  ('Dream Gurukul','2 BHK',20000,    date '2026-10-01', date '2026-12-31','Oct-Dec 2026'),
  ('Dream Gurukul','3 BHK',25000,    date '2026-10-01', date '2026-12-31','Oct-Dec 2026'),
  ('Dream Gurukul','4 BHK',35000,    date '2026-10-01', date '2026-12-31','Oct-Dec 2026'),
  ('Dream Ananta','2 BHK',20000,     date '2026-10-01', date '2026-12-31','Oct-Dec 2026'),
  ('Dream Ananta','3 BHK',25000,     date '2026-10-01', date '2026-12-31','Oct-Dec 2026'),
  ('Dream Ananta','4 BHK',35000,     date '2026-10-01', date '2026-12-31','Oct-Dec 2026')
) v where not exists (select 1 from cpm.incentive_config where version = 'Oct-Dec 2026');

-- expose cpm to the API (sb.schema('cpm'))
alter role authenticator set pgrst.db_schemas = 'public,graphql_public,acc,adm,doc,hr,crm,proj,comp,kraya,rec,fin,inv,ast,con,cmp,sup,bud,recruit,camp,postsales,cust,app,feedback,purchase,eng,accounts,rk,cpm';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
