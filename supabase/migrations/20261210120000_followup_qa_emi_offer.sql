-- Ananta EMI offer: on the first connected call of a lead that came in on an Ananta EMI ad ("EMI Video",
-- "EMI Image"), did the agent pitch the EMI offer correctly? Judged by crm-snapshot-qa (emiOfferCheck) as
-- a separate step after the main QA, stored beside the launch-offer and spot-booking points. Only EMI-ad
-- leads ever carry a value; every other call stays null.
alter table acc.followup_qa
  add column if not exists emi_offer_check jsonb,
  add column if not exists emi_offer_status text;

comment on column acc.followup_qa.emi_offer_status is
  'Ananta EMI-ad leads only: Pass / Partial / Fail on the first connected call (did the agent pitch the EMI offer correctly); Not Applicable on later calls. Null for every other lead.';

create index if not exists followup_qa_emi_offer_status_idx
  on acc.followup_qa (call_date) where emi_offer_status is not null;

-- The lead page's call rows also carry the EMI-offer verdict. Every other key is exactly as before.
CREATE OR REPLACE FUNCTION acc.crm_lead_detail(p_lead_ids bigint[])
 RETURNS TABLE(lead_id bigint, lead jsonb, followups jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'acc', 'public'
AS $function$
DECLARE
  v_id bigint;
BEGIN
  IF p_lead_ids IS NULL THEN
    RETURN;
  END IF;

  FOR v_id IN
    SELECT DISTINCT u FROM unnest(p_lead_ids) AS u WHERE u IS NOT NULL ORDER BY 1
  LOOP
    lead_id := v_id;

    SELECT to_jsonb(l) INTO lead
      FROM acc.crm_leads l
     WHERE l.lead_id = v_id;

    SELECT COALESCE(
             jsonb_agg(to_jsonb(t)
                       || jsonb_build_object('launch_offer_status', q.launch_offer_status,
                                             'launch_offer_check',  q.launch_offer_check,
                                             'spot_booking_status', q.spot_booking_status,
                                             'spot_booking_check',  q.spot_booking_check,
                                             'emi_offer_status',    q.emi_offer_status,
                                             'emi_offer_check',     q.emi_offer_check,
                                             'lead_source_id',      l.raw->>'source_id',
                                             'lead_source_name',    l.raw->>'source_name')
                       ORDER BY t.communication_time NULLS FIRST, t.follow_up_id),
             '[]'::jsonb)
      INTO followups
      FROM acc.followup_timeline_v t
      LEFT JOIN acc.followup_qa q ON q.follow_up_id = t.follow_up_id
      LEFT JOIN acc.crm_leads   l ON l.lead_id = t.lead_id
     WHERE t.lead_id = v_id;

    RETURN NEXT;
  END LOOP;
END;
$function$;
