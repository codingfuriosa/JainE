-- 8 Dec 2026 (Ayush): WhatsApp Templates > Master Edit. Every edit of a project template at Meta, logged by the edge function
-- wat-edit BEFORE it is sent (who, when, the template before, what was sent, Meta's answer). Readable by WhatsApp Templates
-- users; written only by the edge function (service role). Applied by one-time cron wat_edits_once, 20:15 IST 8 Dec.
create table if not exists camp.wa_template_edits (
  id bigserial primary key,
  template_id text not null,
  waba_id text,
  name text,
  edited_by text not null,
  edited_at timestamptz not null default now(),
  before jsonb,
  after jsonb,
  result text,          -- sending / refused / pending / approved / rejected ...
  error text);
create index if not exists wa_template_edits_tpl on camp.wa_template_edits (template_id, edited_at desc);
alter table camp.wa_template_edits enable row level security;
drop policy if exists wa_template_edits_read on camp.wa_template_edits;
create policy wa_template_edits_read on camp.wa_template_edits for select to authenticated
  using ((select app.has_module('wat_edit')) or (select app.has_module('wa_templates')));
revoke all on camp.wa_template_edits from anon;
grant select on camp.wa_template_edits to authenticated;
