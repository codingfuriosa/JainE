-- Qualification parameters pitched (16 Dec 2026): on a Level 1 call where the customer was willing to listen
-- through the conversation, did the agent take up all four qualification parameters - location, budget,
-- size / configuration, possession? Judged by crm-snapshot-qa (qualPitchCheck) after the main QA.
alter table acc.followup_qa
  add column if not exists qual_pitch_check jsonb,
  add column if not exists qual_pitch_status text;

comment on column acc.followup_qa.qual_pitch_status is
  'Level 1 calls: Pass (all four qualification parameters covered) / Partial (two or three) / Fail (none or one). A parameter settled on an earlier call counts as covered. Not Applicable when the customer was not willing to listen, the caller is not Level 1, or all four were settled earlier. Null = not checked yet.';

create index if not exists followup_qa_qual_pitch_status_idx
  on acc.followup_qa (call_date) where qual_pitch_status is not null;

-- The lead page's call rows also carry this verdict. Every other key is exactly as before.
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
                                             'qual_pitch_status',   q.qual_pitch_status,
                                             'qual_pitch_check',    q.qual_pitch_check,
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
