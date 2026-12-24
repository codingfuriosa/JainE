-- ZOHO EMAILS INTO CUSTOMER 360 (24 Dec 2026). "Emails are added in Zoho, take tickets from there."
-- When the scheduled Zoho import last read a ticket's conversation; empty = never read.
-- Applied by the one-time pg_cron job zoho_conv_ddl_2412 at 20:05 IST 24 Dec 2026 (no DDL in office hours).
alter table cust.support_tickets add column if not exists conversation_synced_at timestamptz;
notify pgrst, 'reload schema';
