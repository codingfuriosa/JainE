-- SYSTEM FEEDBACKS: HOW OFTEN THE FEATURE IS USED, AND THE PROOF (14 Dec 2026, Prerna: "in the systems feedback give a
-- separate option for the systems department to enter the frequency of the feature used and an attachment for the
-- same for each and every feedback").
--
-- Entirely separate from the ratings: Sales and Pre Sales rate a feedback (feedback.system_responses); the Systems
-- department records, on the same feedback, how often the feature is actually used - "40 times a week, as on 14 Dec" -
-- with files that show it (a telemetry export, a screenshot, a sheet). A feedback can carry several entries, because
-- the answer changes: the page shows them newest first.
--
-- WHO: only the Systems department (feedback.is_systems()) can read, add or open any of it - raters see nothing of it.
-- An entry (and its files) can be changed or removed only by the person who entered it.
-- FILES live in S3 like every other attachment; this only holds the path (s3:...) and the name.

create table if not exists feedback.system_usage (
  id          bigserial primary key,
  item_id     bigint not null references feedback.system_items(id) on delete cascade,
  times       integer not null check (times between 0 and 100000000),
  per         text    not null check (per in ('day', 'week', 'month', 'year')),
  as_on       date    not null default current_date,
  note        text    check (note is null or length(note) <= 1500),
  entered_by  text    not null default lower(app.current_user_email()),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists system_usage_item on feedback.system_usage (item_id, as_on desc, id desc);

create table if not exists feedback.system_usage_files (
  id            bigserial primary key,
  usage_id      bigint not null references feedback.system_usage(id) on delete cascade,
  storage_path  text   not null check (storage_path like 's3:%'),
  file_name     text   not null,
  size_bytes    bigint,
  uploaded_by   text   not null default lower(app.current_user_email()),
  created_at    timestamptz not null default now()
);
create index if not exists system_usage_files_usage on feedback.system_usage_files (usage_id);

alter table feedback.system_usage       enable row level security;
alter table feedback.system_usage_files enable row level security;
revoke all on feedback.system_usage, feedback.system_usage_files from public, anon;
grant select, insert, update, delete on feedback.system_usage, feedback.system_usage_files to authenticated;
grant usage, select on sequence feedback.system_usage_id_seq, feedback.system_usage_files_id_seq to authenticated;
grant all on feedback.system_usage, feedback.system_usage_files to service_role;

-- the same customer lock-out every other table in this schema carries
create policy no_customer_access on feedback.system_usage as restrictive for all to authenticated
  using ((select not app.is_customer())) with check ((select not app.is_customer()));
create policy no_customer_access on feedback.system_usage_files as restrictive for all to authenticated
  using ((select not app.is_customer())) with check ((select not app.is_customer()));

create policy system_usage_read on feedback.system_usage for select to authenticated using (feedback.is_systems());
create policy system_usage_insert on feedback.system_usage for insert to authenticated
  with check (feedback.is_systems() and entered_by = lower(app.current_user_email()));
create policy system_usage_update on feedback.system_usage for update to authenticated
  using (feedback.is_systems() and entered_by = lower(app.current_user_email()))
  with check (feedback.is_systems() and entered_by = lower(app.current_user_email()));
create policy system_usage_delete on feedback.system_usage for delete to authenticated
  using (feedback.is_systems() and entered_by = lower(app.current_user_email()));

create policy system_usage_files_read on feedback.system_usage_files for select to authenticated using (feedback.is_systems());
create policy system_usage_files_insert on feedback.system_usage_files for insert to authenticated
  with check (feedback.is_systems() and uploaded_by = lower(app.current_user_email())
              and exists (select 1 from feedback.system_usage u where u.id = usage_id and u.entered_by = lower(app.current_user_email())));
create policy system_usage_files_delete on feedback.system_usage_files for delete to authenticated
  using (feedback.is_systems()
         and exists (select 1 from feedback.system_usage u where u.id = usage_id and u.entered_by = lower(app.current_user_email())));

notify pgrst, 'reload schema';
