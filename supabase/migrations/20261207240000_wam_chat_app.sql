-- WhatsApp Monitoring chat app (7 Dec 2026): reactions, hidden (deleted) messages, pinned messages, per-person pinned chats.
-- Applied by one-time cron job after 20:00 IST (no DDL in office hours).
alter table wam.messages add column if not exists reactions jsonb not null default '[]'::jsonb;   -- [{by:'cp'|'team', who, emoji, at}] one per side
alter table wam.messages add column if not exists deleted_at timestamptz;                         -- hidden in JainE (WhatsApp cannot take a sent message back from the CP)
alter table wam.messages add column if not exists deleted_by text;
alter table wam.messages add column if not exists pinned_at timestamptz;                          -- pinned inside the chat, seen by everybody
alter table wam.messages add column if not exists pinned_by text;
create index if not exists messages_pinned_idx on wam.messages(conversation_id) where pinned_at is not null;
create table if not exists wam.chat_pins(
  email text not null,
  contact_id bigint not null references wam.contacts(id) on delete cascade,
  pinned_at timestamptz not null default now(),
  primary key (email, contact_id));
alter table wam.chat_pins enable row level security;
drop policy if exists chat_pins_rw on wam.chat_pins;
create policy chat_pins_rw on wam.chat_pins for all to authenticated using (wam.can()) with check (wam.can());
grant select, insert, update, delete on wam.chat_pins to authenticated;
grant all on wam.chat_pins to service_role;
notify pgrst, 'reload schema';
