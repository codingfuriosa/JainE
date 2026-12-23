-- WHATSAPP OUTSTANDING REMINDERS THROUGH THE GROK BOT WEBHOOK (23 Dec 2026, Ayush: "Grok webhook as planned").
-- Post Sales > Outstanding Reminders can send the reminder on WhatsApp as well as email: JAIN-E's server builds each
-- customer's Reminder Letter, keeps it in S3 with a 2-hour link, and posts one JSON request per WhatsApp account
-- (Post Sales 1-4) to the Grok bot (GROK_WEBHOOK_URL / GROK_WEBHOOK_SECRET, edge function secrets). The bot reports
-- back per customer (sent / not_on_whatsapp / failed) to customer-invite action wa_reminder_result.
-- Applied by one-time pg_cron job at 20:05 IST 23 Dec 2026 (no DDL in office hours).

-- 1. the log: which channel, what happened, which number and account, which webhook call
alter table postsales.reminder_send_log
  add column if not exists channel text not null default 'email',
  add column if not exists status text,
  add column if not exists recipient_phone text,
  add column if not exists wa_profile text,
  add column if not exists batch_id text;
create index if not exists reminder_send_log_batch_idx on postsales.reminder_send_log (batch_id) where batch_id is not null;
create index if not exists reminder_send_log_day_idx on postsales.reminder_send_log (booking_no, channel, sent_at);

-- 2. schedules choose the channel: email (as before), whatsapp, or both
alter table postsales.reminder_schedules
  add column if not exists channel text not null default 'email';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'reminder_schedules_channel_chk') then
    alter table postsales.reminder_schedules add constraint reminder_schedules_channel_chk check (channel in ('email','whatsapp','both'));
  end if;
end $$;

-- 3. test recipients can be a WhatsApp number (email no longer required)
alter table postsales.reminder_test_recipients add column if not exists phone text;
alter table postsales.reminder_test_recipients alter column email drop not null;

-- 4. the WhatsApp wording (kept with the email wording; {Amount} = Net Outstanding, Indian commas)
alter table postsales.reminder_settings add column if not exists wa_body text;
update postsales.reminder_settings set wa_body =
'Dear Sir/Madam,

This is a friendly reminder that the total amount of Rs. {Amount} is currently outstanding for your property. We kindly request you to clear this balance at your earliest convenience to avoid any applicable delay charges as per the agreed terms.

If you have any questions regarding your account or require any further information, our team is here to assist you.

This is a computer-generated message, and payments made in the last 48 hours may not be reflected in the amount above. Please send an email to pallabita@thejaingroup.com in case of any clarifications.

Regards,

Accounts & Post Sales Department
Jain Group'
 where id = 1 and wa_body is null;

-- 5. which WhatsApp account sends for which project (Post Sales > Setup > WhatsApp). project = Farvision's project name
--    as in the Outstanding file (the reminder list's project).
create table if not exists postsales.wa_profiles (
  project text primary key,
  profile text not null check (profile in ('Post Sales 1','Post Sales 2','Post Sales 3','Post Sales 4')),
  updated_by text,
  updated_at timestamptz not null default now());
alter table postsales.wa_profiles enable row level security;
drop policy if exists wa_profiles_read on postsales.wa_profiles;
create policy wa_profiles_read on postsales.wa_profiles for select to authenticated using (not (select app.is_customer()));
drop policy if exists wa_profiles_write on postsales.wa_profiles;
create policy wa_profiles_write on postsales.wa_profiles for all to authenticated
  using ((select app.has_module('postsales'))) with check ((select app.has_module('postsales')));
grant select, insert, update, delete on postsales.wa_profiles to authenticated;
grant all on postsales.wa_profiles to service_role;

-- 6. WhatsApp sending switch: off | test_only | live. Starts test_only - real customers only once switched to live.
insert into acc.job_secrets (name, value) values ('wa_reminder_mode', 'test_only') on conflict (name) do nothing;

-- 7. the reminder list gives each customer's mobile too: Farvision's Outstanding file, else Farvision's contacts
drop function if exists postsales.outstanding_reminder_list();
create function postsales.outstanding_reminder_list()
 returns table(booking_no text, customer_name text, project text, tower text, unit_code text, net_outstanding numeric, prev_net numeric,
               change text, email text, held boolean, hold_reason text, file_date timestamptz, prev_file_date timestamptz, phone text)
 language plpgsql stable security definer
 set search_path to 'postsales', 'cust', 'public'
as $function$
declare v_cur bigint; v_prev bigint; v_cur_at timestamptz; v_prev_at timestamptz; v_proj text[];
begin
  if (select app.is_customer()) then return; end if;
  select projects into v_proj from postsales.reminder_settings where id = 1;
  select id, imported_at into v_cur, v_cur_at from cust.import_batches
   where import_type = 'outstanding' and status = 'completed' order by id desc limit 1;
  select id, imported_at into v_prev, v_prev_at from cust.import_batches
   where import_type = 'outstanding' and status = 'completed' and id < v_cur order by id desc limit 1;
  return query
  with cur as (
    select r->>'bookingNo' bk, r->>'customerName' nm, r->>'businessUnit' bu, r->>'tower' tw, r->>'unitCode' uc,
           (r->>'netOutstanding')::numeric net, nullif(btrim(r->>'mobile'), '') mob
      from cust.import_batches b, jsonb_array_elements(b.raw_rows) r
     where b.id = v_cur and r->>'businessUnit' = any(v_proj)),
  prv as (
    select r->>'bookingNo' bk, r->>'customerName' nm, r->>'businessUnit' bu, r->>'tower' tw, r->>'unitCode' uc,
           (r->>'netOutstanding')::numeric net, nullif(btrim(r->>'mobile'), '') mob
      from cust.import_batches b, jsonb_array_elements(b.raw_rows) r
     where b.id = v_prev and r->>'businessUnit' = any(v_proj)),
  rows as (
    select c.bk, c.nm, c.bu, c.tw, c.uc, c.net, p.net pnet,
           case when p.bk is null or coalesce(p.net, 0) <= 0 then 'new'
                when round(p.net) <> round(c.net) then 'changed' else 'same' end ch, c.mob
      from cur c left join prv p on p.bk = c.bk
     where c.net > 0
    union all
    select p.bk, p.nm, p.bu, p.tw, p.uc, coalesce(c.net, 0), p.net, 'removed', p.mob
      from prv p left join cur c on c.bk = p.bk
     where p.net > 0 and coalesce(c.net, 0) <= 0)
  select x.bk, x.nm, x.bu, x.tw, x.uc, x.net, x.pnet, x.ch,
         (select lower(btrim(fc.contact_email)) from cust.farvision_contacts fc
           where fc.booking_no = x.bk and fc.deleted_at is null and coalesce(fc.contact_email, '') <> ''
           order by fc.is_current desc nulls last, fc.created_at desc limit 1),
         (h.booking_no is not null), h.reason, v_cur_at, v_prev_at,
         coalesce(x.mob, (select nullif(btrim(fc.contact_phone), '') from cust.farvision_contacts fc
           where fc.booking_no = x.bk and fc.deleted_at is null and coalesce(fc.contact_phone, '') <> ''
           order by fc.is_current desc nulls last, fc.created_at desc limit 1))
    from rows x left join postsales.reminder_holds h on h.booking_no = x.bk
   order by (x.ch = 'removed'), x.bu, x.net desc;
end $function$;
revoke all on function postsales.outstanding_reminder_list() from public, anon;
grant execute on function postsales.outstanding_reminder_list() to authenticated;
