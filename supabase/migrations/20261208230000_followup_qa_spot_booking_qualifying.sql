-- The DWC spot-booking point is judged only on the call where a Level 1 caller moved the lead from
-- In Follow Up to Qualified (crm-snapshot-qa spotBookingCheck); every other DWC call is Not Applicable.
comment on column acc.followup_qa.spot_booking_status is
  'Every Dream World City call: Pass / Partial / Fail on the call where a Level 1 pre-sales caller moved the lead from In Follow Up to Qualified (the spot-booking offer must be pitched there); Not Applicable for every other call. Null for other projects.';
