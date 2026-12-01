-- CP Monitoring, 1 Dec 2026. Ayush picked five CPs in a row on John Ravi Gomes: the brokerage was worked out once, for the first CP
-- (360 Realtors), and never again. "Locked" means a booking keeps its place in the quarter - not that it keeps the wrong CP's slab.
-- Now: when a booking's Channel Partner changes (or is removed), its brokerage is worked out afresh for the new CP, unless its brokerage
-- bill is already raised (then it stays as billed). With no CP there is no brokerage.
-- Applied by one-time cron 20:05 IST 1 Dec (no DDL in office hours).
create or replace function cpm.bookings_recalc_trg() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.partner_id is distinct from new.partner_id
     and not exists (select 1 from cpm.payouts p where p.booking_id = new.id and p.kind = 'brokerage' and p.bill_date is not null) then
    update cpm.calc_snapshots set is_current = false where booking_id = new.id and kind = 'brokerage' and is_current;
  end if;
  if tg_op in ('UPDATE','DELETE') then perform cpm.recalc_brokerage(old.partner_id, old.quarter, old.project); end if;
  if tg_op = 'UPDATE' then perform cpm.recalc_brokerage(new.partner_id, new.quarter, new.project); end if;
  return null;
end $$;
