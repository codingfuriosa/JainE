-- CP Monitoring, 30 Nov 2026 (Ayush: "Fix that gap tonight"). A booking whose Channel Partner is set by anything other than the
-- page (the booking form's agent in cpm.form_fill, the CRM steps, a hand-run fix) now gets that CP's saved email too, the same as
-- picking the CP in the Booking Log row does. Only a blank CP Email is filled; a booking's own email is never replaced.
-- Applied by one-time cron 20:05 IST 30 Nov (no DDL in office hours).
create or replace function cpm.bookings_cp_email_trg() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.partner_id is not null and nullif(trim(coalesce(new.cp_email,'')), '') is null then
    select nullif(lower(trim(p.primary_email)), '') into new.cp_email from cpm.partners p where p.id = new.partner_id;
  end if;
  return new;
end $$;
revoke all on function cpm.bookings_cp_email_trg() from public, anon, authenticated;
drop trigger if exists bookings_cp_email on cpm.bookings;
create trigger bookings_cp_email before insert or update of partner_id, cp_email on cpm.bookings
  for each row execute function cpm.bookings_cp_email_trg();

-- the bookings that already have a CP with a saved email but a blank CP Email
update cpm.bookings b set cp_email = lower(trim(p.primary_email)), updated_at = now()
  from cpm.partners p
 where p.id = b.partner_id and nullif(trim(coalesce(b.cp_email,'')), '') is null and nullif(trim(coalesce(p.primary_email,'')), '') is not null;
