-- 2 Dec 2026 (Ayush) - CP Booking Monitoring:
--  1. UPDATES TAB: what each person of the CP Team has SEEN of the value changes on bookings (the changes themselves are the
--     existing change log cpm.audit; Farvision's own checking/confirming is left out by the page). One row per person per booking
--     (the eye button) and one per person with booking_id = all-zeros (Seen all). A person sees and marks only their own rows.
--  2. 3-DAY INVOICE REMINDER: kind 'invoice_reminder' in cpm.emails - one row per bill (CP brokerage / Executive 50% / Executive
--     full) when it is 3 days since its invoice was raised and it is not paid; event_key keeps it to once per bill. Sent by the
--     edge function cp-invoice-reminder (daily 10:00 IST) to Sanhita Mukherjee and Sandip Das.
create table if not exists cpm.updates_seen (
  email      text not null,
  booking_id uuid not null,
  seen_at    timestamptz not null default now(),
  primary key (email, booking_id)
);
alter table cpm.updates_seen enable row level security;
drop policy if exists updates_seen_own on cpm.updates_seen;
create policy updates_seen_own on cpm.updates_seen for all to authenticated
  using (cpm.can() and email = lower(auth.jwt() ->> 'email'))
  with check (cpm.can() and email = lower(auth.jwt() ->> 'email'));
grant select, insert, update, delete on cpm.updates_seen to authenticated;

alter table cpm.emails drop constraint if exists emails_kind_check;
alter table cpm.emails add constraint emails_kind_check
  check (kind = any (array['invoice_request','cancellation','team_reminder','invoice_reminder']));
create unique index if not exists emails_event_key_uq on cpm.emails (event_key) where kind = 'invoice_reminder';

notify pgrst, 'reload schema';
