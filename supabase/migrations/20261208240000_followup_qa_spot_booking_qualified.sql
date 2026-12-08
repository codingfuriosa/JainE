-- The DWC spot-booking point no longer needs an In Follow Up -> Qualified move: it is judged on every
-- Level 1 caller's call whose CRM status is Qualified (crm-snapshot-qa spotBookingCheck).
comment on column acc.followup_qa.spot_booking_status is
  'Every Dream World City call: Pass / Partial / Fail on a Level 1 pre-sales caller''s call whose CRM status is Qualified (the spot-booking offer must be pitched there); Not Applicable for every other call. Null for other projects.';
