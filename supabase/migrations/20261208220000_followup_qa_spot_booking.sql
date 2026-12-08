-- Dream World City spot-booking offer: did a Level 1 pre-sales caller pitch the spot-booking offer on
-- the call? Judged by crm-snapshot-qa (spotBookingCheck) as a separate step after the main QA, stored
-- here beside the Ananta launch-offer point. Level 1 = every pre-sales caller except the Level 2
-- callers (caller6/8/9) and mgr.presales - the same split the Transcription page uses.
alter table acc.followup_qa
  add column if not exists spot_booking_check jsonb,
  add column if not exists spot_booking_status text;

comment on column acc.followup_qa.spot_booking_status is
  'Every Dream World City call: Pass / Partial / Fail / Not Applicable on whether a Level 1 pre-sales caller pitched the spot-booking offer; Not Applicable for Level 2 / other callers. Null for other projects.';

create index if not exists followup_qa_spot_booking_status_idx
  on acc.followup_qa (call_date) where spot_booking_status is not null;

-- The lead page's call rows also carry the spot-booking verdict. Every other key is exactly as before.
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
