-- 21 Dec 2026: JainE-Meetings Tasks > Completed can send finished tasks to System Feedbacks (Systems only - the
-- insert policy is unchanged). source_tasks holds the Accountability task ids (acc.ptasks.id) a feedback was made
-- from, so the Completed tab can show which tasks are already in System Feedbacks. Empty for feedbacks typed in.
alter table feedback.system_items add column if not exists source_tasks bigint[];
create index if not exists system_items_source_tasks_idx on feedback.system_items using gin (source_tasks);
