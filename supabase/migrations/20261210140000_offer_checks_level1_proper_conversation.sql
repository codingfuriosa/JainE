-- Offer pitch checks, rule of 10 Dec 2026 (crm-snapshot-qa offerPitchCheck): on every call by a Level 1
-- pre-sales caller where a proper conversation happened - whatever the CRM status - the offer must be
-- pitched; a proper conversation without it is Fail, a call that was not a proper conversation is
-- Not Applicable. Ananta launch offer and EMI offer are source-wise; Dream World City spot booking is not.
comment on column acc.followup_qa.launch_offer_status is
  'Ananta calls: Pass / Partial / Fail on Level 1 calls of Launch Offer-source leads where a proper conversation happened (any CRM status); Not Applicable otherwise (other sources, not Level 1, no proper conversation). Null for other projects.';
comment on column acc.followup_qa.emi_offer_status is
  'Ananta EMI-ad leads only: Pass / Partial / Fail on Level 1 calls where a proper conversation happened (any CRM status); Not Applicable otherwise. Null for every other lead.';
comment on column acc.followup_qa.spot_booking_status is
  'Every Dream World City call (all sources): Pass / Partial / Fail on Level 1 calls where a proper conversation happened (any CRM status); Not Applicable otherwise (not Level 1, no proper conversation, 1BHK-only customer). Null for other projects.';
