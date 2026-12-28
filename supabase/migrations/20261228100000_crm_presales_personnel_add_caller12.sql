-- Adds jaingroupcaller12 to the pre-sales roster (Level 1: not in TRC_LEVEL2_EMAILS).
-- acc.crm_presales_emails() reads this table, so crm_build_queue() queues this caller's
-- recordings for transcription + QA from the next snapshot onward. The name is the one the
-- CRM API returns for this address (acc.crm_followups.personnel_name).
insert into acc.crm_presales_personnel (email, full_name, sort_order) values
  ('jaingroupcaller12@thejaingroup.com', 'Rishabh Shrivastava', 11)
on conflict (email) do nothing;
