-- Ananta EMI offer is now judged like the Dream World City spot-booking offer (10 Dec 2026): on a call by a
-- Level 1 pre-sales caller where the CRM status of that follow-up is Qualified, the agent must pitch the
-- EMI offer. Only the column's description changes; crm-snapshot-qa emiOfferCheck carries the rule.
comment on column acc.followup_qa.emi_offer_status is
  'Ananta EMI-ad leads only: Pass / Partial / Fail on a Level 1 pre-sales call where the lead is Qualified (did the agent pitch the EMI offer correctly); Not Applicable on every other call of an EMI lead. Null for every other lead.';
