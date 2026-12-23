-- WHATSAPP CHATS FROM THE GROK BOT (23 Dec 2026). Customer Portal Admin > Customer 360 shows WhatsApp, FasterQ calls and
-- Zoho tickets together. The chats themselves were nowhere in JAIN-E: the bot posts them to the edge function
-- grok-whatsapp-intake, which writes them here. Read by the same people who may hear the call recordings
-- (postsales.can_see_calls); written only by the server.
-- Applied by the one-time pg_cron job wa_chat_ddl_2312 at 20:05 IST 23 Dec 2026 (no DDL in office hours).

create table if not exists postsales.wa_chat_messages (
  id           bigint generated always as identity primary key,
  message_id   text not null unique,          -- the bot's id for the message, so a resend is not stored twice
  wa_profile   text,                          -- Post Sales 1-4
  chat_phone   text,                          -- the other person's number, +91XXXXXXXXXX where it can be read
  chat_name    text,
  direction    text not null check (direction in ('in','out')),
  sender_name  text,
  body         text,
  kind         text not null default 'text',
  media_name   text,
  sent_at      timestamptz not null,
  customer_id  bigint,
  unit_id      bigint,
  received_at  timestamptz not null default now());
create index if not exists wa_chat_messages_sent_idx on postsales.wa_chat_messages (sent_at desc);
create index if not exists wa_chat_messages_customer_idx on postsales.wa_chat_messages (customer_id, sent_at desc);

alter table postsales.wa_chat_messages enable row level security;
drop policy if exists wa_chat_read on postsales.wa_chat_messages;
create policy wa_chat_read on postsales.wa_chat_messages for select to authenticated using ((select postsales.can_see_calls()));
revoke all on postsales.wa_chat_messages from anon, authenticated;
grant select on postsales.wa_chat_messages to authenticated;
grant all on postsales.wa_chat_messages to service_role;

-- Whose chat it is, by the number, with the same rule the calls use. Left empty when the number belongs to more than
-- one person or to nobody.
create or replace function postsales.wa_chat_match() returns trigger
language plpgsql security definer set search_path to '' as $f$
declare m record; l10 text;
begin
  l10 := right(regexp_replace(coalesce(new.chat_phone,''), '\D', '', 'g'), 10);
  if new.customer_id is null and length(l10) = 10 then
    select * into m from postsales.identify_by_phone(l10) limit 1;
    if m.outcome = 'single' then
      new.customer_id := m.customer_id;
      new.unit_id := m.unit_id;
    end if;
  end if;
  return new;
exception when others then
  return new;   -- a message is never lost because it could not be matched
end $f$;
drop trigger if exists trg_wa_chat_match on postsales.wa_chat_messages;
create trigger trg_wa_chat_match before insert on postsales.wa_chat_messages
  for each row execute function postsales.wa_chat_match();
