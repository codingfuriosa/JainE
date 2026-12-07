-- WhatsApp Monitoring: a message can quote (reply to) another message in the same chat. Applied after 20:00 IST (no DDL in office hours).
alter table wam.messages add column if not exists reply_to bigint references wam.messages(id) on delete set null;
create index if not exists messages_reply_to_idx on wam.messages(reply_to) where reply_to is not null;
notify pgrst, 'reload schema';
