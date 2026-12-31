/* GROK CONNECTOR: THE REST OF THE BUSINESS DATA (31 Dec 2026). The user asked for read access to everything.

   Still an allow-list: every column is named here, so a new column or table stays hidden until it is added. Never shared, whatever is asked:
   passwords, API keys, login codes and tokens, PAN, Aadhaar, passport, birth date, income, bank, UPI and cheque details, links to files and recordings.
   Left out because they are sample rows and would be taken for real ones: public.ast_*, bud_*, con_*, fin_*, inv_*, sup_*, cmp_*, rec.applicants, comp.renewals.
   Left out because they would double the Farvision figures: postsales.invoices, postsales.receipts. */

-- unchanged except the last rule: UPI ids (name@bank). An email has a dot after the @ and stays.
create or replace function grok.mask(t text) returns text language sql immutable parallel safe as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace($1,
    '\m([0-9]{2})?[A-Z]{5}[0-9]{4}[A-Z]([0-9A-Z]{3})?\M', '[hidden]', 'gi'),
    '(?<![0-9])[2-9][0-9]{3}[ -][0-9]{4}[ -][0-9]{4}(?![0-9])', '[hidden]', 'g'),
    '(?<![0-9])(?!(0|91)?[6-9][0-9]{9}(?![0-9]))[0-9]{9,18}(?![0-9])', '[hidden]', 'g'),
    '(?<![0-9])([0-9][ ,.-]{1,2}){8,17}[0-9](?![0-9])', '[hidden]', 'g'),
    '\m(otp|password|passcode)\M(\s+is\s+|[^0-9A-Za-z]{1,5})\S+', '\1 [hidden]', 'gi'),
    '\m[A-Z]{5}[ .-]{0,2}[0-9]{4}[ .-]{0,2}[A-Z]\M', '[hidden]', 'g'),
    '(\mp\.? ?a\.? ?n\M\.?([[:space:].:,;()-]|no\M|number\M|card\M|is\M){0,12})[a-z0-9]{5}[ .-]{0,2}[0-9oils]{4}[ .-]{0,2}[a-z0-9]\M', '\1[hidden]', 'gi'),
    '(\m(a/c|account|acct)\M\.?[[:space:]]*(no|number|num)\M[^0-9A-Za-z]{0,6})[0-9][0-9 -]{6,22}[0-9]', '\1[hidden]', 'gi'),
    '\m[a-z0-9][a-z0-9._-]+@(?![a-z0-9-]*\.[a-z])[a-z]{2,}\M', '[hidden]', 'gi')
$$;

create or replace view grok.caller_daily as
  select z.call_date as day, z.personnel_name as caller, z.personnel_role as caller_role, z.business_unit_name as project, count(*) as followups, count(distinct z.lead_id) as leads_contacted,
         count(*) filter (where z.st='Qualified' and z.rn=1) as newly_qualified, count(*) filter (where z.st='Lost' and z.rn=1) as newly_lost,
         count(*) filter (where z.st='Interested in Site Visit' and z.rn=1) as newly_interested_in_visit, count(*) filter (where z.st='Site Visited' and z.rn=1) as newly_site_visited, count(*) filter (where z.st='Booked' and z.rn=1) as newly_booked
  from (select f.*, y.st, row_number() over (partition by f.lead_id, y.st order by f.communication_time, f.follow_up_id) as rn
        from acc.crm_followups f, lateral (select case when f.status like 'Repeat Site Visited%' then 'Repeat visit' else f.status end as st) y) z
  group by 1,2,3,4;
comment on view grok.caller_daily is 'CRM leads and callers|Best list for questions about a caller: per day, caller and project the follow-ups made and leads newly qualified, lost, visited or booked. A lead counts once, on the first day it got that status, for the caller who gave it. Lower than the CRM report total, so use it to compare callers. leads_contacted must not be added over days. Data until yesterday.';

create or replace view grok.staff_calls as
  select a.call_id, a.start_time, a.inbound, a.answered, a.duration_sec, a.agent_name, a.phone_e164 as phone, coalesce(a.contact_name,a.phonebook_name) as contact_name, a.party, a.has_transcript, grok.mask(a.transcript_summary) as summary, grok.mask(a.transcript) as transcript
  from postsales.agent_calls a where coalesce(a.is_internal,false) or a.party='staff';
comment on view grok.staff_calls is 'Tickets, calls and WhatsApp|Office calls between staff, with summary and words. Customer calls are in calls.';

create or replace view grok.workflow_form_values as
  select c.id as case_id, c.case_no, w.name as workflow, e.value->>'label' as label, grok.mask(e.value->>'value') as value
  from acc.flow_cases c join acc.flows w on w.id=c.flow_id cross join lateral jsonb_array_elements(case when jsonb_typeof(c.trigger_details)='array' then c.trigger_details else '[]'::jsonb end) e
  where coalesce(e.value->>'label','') !~* '(upi|qr code|attachment|account|ifsc|\mpan\M|aadh|passport|password|salary)';
comment on view grok.workflow_form_values is 'Tasks and workflows|Values filled in workflow forms, one row per box: amount, vendor, bill no. and date, company, expense. case_id joins to workflow_cases.';

create or replace view grok.crm_leads as
  select t.lead_id, grok.mask(t.lead_name) as lead_name, t.status, grok.mask(t.business_unit_name) as business_unit_name, grok.mask(t.lost_reason) as lost_reason, t.followup_count, t.first_seen_date, t.last_seen_date, t.last_snapshot_id, t.created_at, t.updated_at
  from acc.crm_leads t;
comment on view grok.crm_leads is 'CRM leads and callers|CRM leads with their present status and project, updated every night. lead_id joins to crm_followups.';

create or replace view grok.crm_followups as
  select t.follow_up_id, t.lead_id, grok.mask(t.lead_name) as lead_name, grok.mask(t.business_unit_name) as business_unit_name, t.communication_time, t.call_date, grok.mask(t.call_start_text) as call_start_text, grok.mask(t.next_follow_up_text) as next_follow_up_text, t.status, grok.mask(t.status_detail) as status_detail, grok.mask(t.callid) as callid, t.has_recording, t.call_duration, grok.mask(t.remarks) as remarks, grok.mask(t.lost_reason) as lost_reason, t.first_seen_date, t.last_seen_date, t.first_snapshot_id, t.last_snapshot_id, t.created_at, t.updated_at, t.personnel_id, grok.mask(t.personnel_name) as caller, t.personnel_email as caller_email, t.personnel_role as caller_role, t.recording_eligible
  from acc.crm_followups t;
comment on view grok.crm_followups is 'CRM leads and callers|Every follow-up of every CRM lead: caller, status given, remarks, next date, updated every night. A lead has many rows, so use caller_daily for counts per caller.';

create or replace view grok.crm_call_checks as
  select t.id, t.follow_up_id, t.lead_id, grok.mask(t.lead_name) as lead_name, grok.mask(t.business_unit_name) as business_unit_name, t.call_date, t.snapshot_date, t.transcript_id, t.reused_transcription, t.crm_status, grok.mask(t.crm_remarks) as crm_remarks, grok.mask(t.crm_next_follow_up) as crm_next_follow_up, grok.mask(t.crm_lost_reason) as crm_lost_reason, grok.mask(t.call_start_text) as call_start_text, t.call_duration, t.pitch_score, t.pitch_status, t.followup_date_status, t.lost_reason_status, t.remarks_status, t.ai_assessed_status, t.status_match, t.mismatch_type, t.qa_score, grok.mask(t.summary_verdict) as summary_verdict, t.created_at, t.updated_at, t.visit_pending, t.is_latest_assessed, t.retention_status, t.etiquette_status, t.query_handling_status, t.personal_mobile_status, t.launch_offer_status, t.spot_booking_status, t.emi_offer_status, t.qual_pitch_status
  from acc.followup_qa t;
comment on view grok.crm_call_checks is 'CRM leads and callers|Quality check by computer of pre-sales calls: scores and whether the CRM status matched what was said. follow_up_id joins to crm_followups, transcript_id to crm_call_transcripts.';

create or replace view grok.crm_call_transcripts as
  select t.id, t.status, grok.mask(t.transcript_text) as transcript, t.turn_count, grok.mask(array_to_string(t.languages,', ')) as languages, t.duration_seconds, t.crm_duration, grok.mask(t.heard_customer_name) as heard_customer_name, grok.mask(t.non_transcribable_reason) as non_transcribable_reason, t.first_follow_up_id, t.first_seen_date, t.created_at, t.completed_at, t.updated_at
  from acc.call_transcripts t;
comment on view grok.crm_call_transcripts is 'CRM leads and callers|Words of pre-sales calls with CRM leads. first_follow_up_id joins to crm_followups. Filter by id: searching the words of all calls is slow.';

create or replace view grok.crm_call_quality_daily as
  select t.date, t.total_followups, t.recordings_available, t.transcribed, t.already_transcribed, t.non_transcribable, t.transcription_failed, t.pending, t.not_in_scope, t.qa_assessed, t.pitch_score_sum, t.pitch_score_n, t.pitch_accurate, t.pitch_partially_accurate, t.pitch_inaccurate, t.followup_date_accurate, t.followup_date_inaccurate, t.followup_date_not_verifiable, t.lost_reason_accurate, t.lost_reason_inaccurate, t.lost_reason_not_verifiable, t.remarks_accurate, t.remarks_partially_accurate, t.remarks_inaccurate, t.remarks_not_verifiable, t.status_match, t.status_mismatch, t.lost_should_not_have_been_lost, t.qualified_should_not_have_been_qualified, t.in_followup_should_have_been_lost, t.in_followup_should_have_been_qualified, t.agent_qa_score_sum, t.agent_qa_score_n, t.reused_transcription, t.updated_at, t.status_match_leads, t.status_mismatch_leads, t.lost_should_not_have_been_lost_leads, t.qualified_should_not_have_been_qualified_leads, t.in_followup_should_have_been_lost_leads, t.in_followup_should_have_been_qualified_leads, t.total_leads, t.ai_status_unclear, t.ai_status_unclear_leads, t.historical_status_mismatch, t.historical_lost_should_not_have_been_lost, t.historical_qualified_should_not_have_been_qualified, t.historical_in_followup_should_have_been_lost, t.historical_in_followup_should_have_been_qualified, t.historical_ai_status_unclear
  from acc.daily_qa_summary t;
comment on view grok.crm_call_quality_daily is 'CRM leads and callers|Pre-sales calls per day: recorded, transcribed, checked, and how many statuses were right or wrong.';

create or replace view grok.crm_project_daily as
  select t.id, t.report_date, grok.mask(t.property_key) as property_key, grok.mask(t.property_label) as property_label, t.is_total, t.month_qualified, t.yesterday_qualified, t.month_visits, t.yesterday_visits, t.agent_month_visits, t.agent_yesterday_visits, t.run_at, t.created_at, t.updated_at, t.month_leads, t.yesterday_leads
  from acc.crm_daily_updates t;
comment on view grok.crm_project_daily is 'CRM leads and callers|CRM daily report per project: leads, qualified and visits of yesterday and of the month. Rows with is_total are totals, leave them out when adding.';

create or replace view grok.crm_month_report as
  select t.month, t.bu_id, grok.mask(t.business_unit) as business_unit, grok.mask(t.grp) as grp, grok.mask(t.channel) as channel, grok.mask(t.sub) as sub, t.leads, t.auto_spend, t.ql, t.sv, t.bk, t.refreshed_at
  from acc.crm_perf_report t;
comment on view grok.crm_month_report is 'CRM leads and callers|CRM report per month, project and channel: leads, ql = qualified, sv = site visits, bk = bookings, spend.';

create or replace view grok.crm_qualified_report as
  select t.kind, t.period_start, t.period_end, t.bu_id, t.q, grok.mask(t.origin) as origin, t.updated_at
  from acc.crm_qualified_report t;
comment on view grok.crm_qualified_report is 'CRM leads and callers|Qualified leads (q) per project for each day, week or month (kind).';

create or replace view grok.crm_booked_leads as
  select t.lead_id, grok.mask(t.lead_name) as lead_name, t.mobile, t.email, t.booked_on, t.booked_day, t.source, t.bu_id, grok.mask(t.business_unit) as business_unit, t.in_crm, t.first_seen
  from camp.crm_booked_leads t;
comment on view grok.crm_booked_leads is 'CRM leads and callers|CRM leads that booked, with the source.';

create or replace view grok.partner_bookings as
  select t.id, t.source, t.fv_booking_no, t.rb_id, t.booking_date, t.fy, t.quarter, t.month, t.partner_id, grok.mask(t.cp_executive) as cp_executive, t.cp_email, grok.mask(t.project) as project, grok.mask(t.client_name) as client_name, t.unit_type, grok.mask(t.flat) as flat, t.consideration, t.total_cost, t.car_parking, t.unit_status, t.cancellation_date, grok.mask(t.cancellation_reason) as cancellation_reason, grok.mask(t.review) as review, grok.mask(t.note) as note, grok.mask(t.created_by) as created_by, t.created_at, t.updated_at, t.sba, t.rate, t.std_rate, t.discount, t.form_case
  from cpm.bookings t;
comment on view grok.partner_bookings is 'Channel partners|Bookings brought by channel partners.';

create or replace view grok.partner_booking_milestones as
  select t.booking_id, t.p10, t.p10_date, t.p20, t.p20_date, t.agreement, t.agreement_date, t.paid_pct, t.source, t.brokerage_payable
  from cpm.milestones t;
comment on view grok.partner_booking_milestones is 'Channel partners|Payment and agreement steps of partner bookings (booking_id joins to partner_bookings).';

create or replace view grok.partner_payouts as
  select t.id, t.booking_id, t.kind, t.bill_date, t.doc_id, t.paid_date, t.amount, t.email_sent_on, grok.mask(t.updated_by) as updated_by, t.updated_at
  from cpm.payouts t;
comment on view grok.partner_payouts is 'Channel partners|Brokerage bills and payments of partner bookings.';

create or replace view grok.partner_cancellations as
  select t.id, t.booking_id, t.prev_status, t.new_status, t.cancel_date, grok.mask(t.source_event) as source_event, t.notify_status, t.created_at
  from cpm.cancellations t;
comment on view grok.partner_cancellations is 'Channel partners|Cancelled partner bookings.';

create or replace view grok.partner_visit_claims as
  select t.id, t.booked_on, t.booked_date, t.site_visited_on, t.intimated_at, t.rb_updated_at, t.first_claim, grok.mask(t.customer) as customer, t.customer_email, t.project_id, grok.mask(t.project) as project, t.broker_id, grok.mask(t.broker) as broker, t.broker_mobile, t.broker_email, t.company_id, grok.mask(t.company) as company, t.lead_id, grok.mask(t.sales_executive) as sales_executive, grok.mask(t.remarks) as remarks, t.fv_booking_no, t.booking_id, grok.mask(t.match_note) as match_note
  from cpm.rb_intimations t;
comment on view grok.partner_visit_claims is 'Channel partners|Customers that channel partners registered before a visit.';

create or replace view grok.partner_projects as
  select t.id, grok.mask(t.project) as project, t.status, t.published_at, grok.mask(t.published_by) as published_by, t.updated_at, grok.mask(t.updated_by) as updated_by
  from cpm.cp_projects t;
comment on view grok.partner_projects is 'Channel partners|Projects shown on the partner portal.';

create or replace view grok.partner_executive_claims as
  select t.id, grok.mask(t.ref) as ref, grok.mask(t.exec_name) as exec_name, grok.mask(t.company) as company, grok.mask(t.address) as address, t.phone, t.email, t.declared, t.total_amount, t.status, grok.mask(t.note) as note, t.submitted_at
  from cpm.exec_claims t;
comment on view grok.partner_executive_claims is 'Channel partners|Claims of partner executives (identity and bank details not included).';

create or replace view grok.partner_contacts as
  select t.id, t.partner_id, grok.mask(t.person) as person, t.role, t.wa_number, t.consent, t.consent_source, t.consent_at, t.opted_out_at, grok.mask(t.notes) as notes, grok.mask(t.created_by) as created_by, t.created_at, t.updated_at, t.crm_id, grok.mask(t.company) as company, t.crm_category, t.crm_seen_at
  from wam.contacts t where not coalesce(t.is_sample,false);
comment on view grok.partner_contacts is 'Channel partners|Channel partner contacts for WhatsApp.';

create or replace view grok.partner_conversations as
  select t.id, t.contact_id, t.status, grok.mask(t.assigned_to) as assigned_to, t.last_in_at, t.last_at, grok.mask(t.last_text) as last_text, t.unread, t.created_at
  from wam.conversations t where not coalesce(t.is_sample,false);
comment on view grok.partner_conversations is 'Channel partners|WhatsApp conversations with channel partners.';

create or replace view grok.partner_messages as
  select t.id, t.conversation_id, t.contact_id, grok.mask(t.direction) as direction, t.sender_kind, grok.mask(t.sent_by) as sent_by, t.campaign_id, t.run_id, t.template_id, t.kind, grok.mask(t.body) as body, t.status, grok.mask(t.error) as error, t.created_at, t.sent_at, t.delivered_at, t.read_at, t.failed_at, t.clicked_at, t.replied_at, t.reply_to, t.pinned_at, grok.mask(t.pinned_by) as pinned_by
  from wam.messages t where t.deleted_at is null and not coalesce(t.is_sample,false);
comment on view grok.partner_messages is 'Channel partners|WhatsApp messages with channel partners.';

create or replace view grok.legal_cases as
  select t.id, grok.mask(t.section_label) as section_label, t.case_type, grok.mask(t.cause_title) as cause_title, t.case_no, grok.mask(t.previous_date) as previous_date, grok.mask(t.next_date) as next_date, grok.mask(t.priority) as priority, grok.mask(t.case_incharge) as case_incharge, grok.mask(t.advocate_incharge) as advocate_incharge, grok.mask(t.court) as court, grok.mask(t.fact_of_case) as fact_of_case, t.status, grok.mask(t.remarks) as remarks, t.document_link, grok.mask(t.project_land_name) as project_land_name, grok.mask(t.date_of_filing) as date_of_filing, grok.mask(t.pc_in_charge) as pc_in_charge, grok.mask(t.urgent_requirement) as urgent_requirement, grok.mask(t.date_comment) as date_comment, grok.mask(t.notes) as notes, t.file_no, t.cnr_no, grok.mask(t.created_by) as created_by, t.created_at, t.updated_at, t.next_date_iso, t.next_date_recorded_at, grok.mask(t.action_needed) as action_needed, grok.mask(t.claim_amount) as claim_amount, grok.mask(t.action_date) as action_date, t.action_date_iso, grok.mask(t.action_executed_date) as action_executed_date, t.action_executed_date_iso, t.action_recorded_at, t.completed_at, grok.mask(t.case_next_date) as case_next_date, t.case_next_date_iso, t.causelist_reviewed_at, t.causelist_action_needed, grok.mask(t.causelist_reviewed_by) as causelist_reviewed_by, grok.mask(t.causelist_pending_by) as causelist_pending_by, grok.mask(t.case_brief) as case_brief, grok.mask(t.location) as location
  from public.mis_cases t;
comment on view grok.legal_cases is 'Legal|Court cases: parties, court, next date, advocate, status and brief.';

create or replace view grok.legal_hearings as
  select t.id, t.case_id, t.hearing_date, grok.mask(t.stage) as stage, grok.mask(t.person) as person, grok.mask(t.remarks) as remarks, grok.mask(t.created_by) as created_by, t.created_at, t.updated_at
  from public.mis_hearings t;
comment on view grok.legal_hearings is 'Legal|Hearings of each case (case_id joins to legal_cases).';

create or replace view grok.legal_actions as
  select t.id, t.case_id, grok.mask(t.action_needed) as action_needed, grok.mask(t.action_date) as action_date, t.action_date_iso, grok.mask(t.executed_date) as executed_date, t.executed_date_iso, grok.mask(t.remarks) as remarks, grok.mask(t.created_by) as created_by, t.created_at, t.updated_at
  from public.mis_actions t;
comment on view grok.legal_actions is 'Legal|Actions needed on cases.';

create or replace view grok.legal_case_actions as
  select t.id, t.case_id, grok.mask(t.action) as action, t.action_date, grok.mask(t.person) as person, grok.mask(t.remarks) as remarks, t.task_id, grok.mask(t.created_by) as created_by, t.created_at
  from public.mis_case_actions t;
comment on view grok.legal_case_actions is 'Legal|Actions taken on cases.';

create or replace view grok.legal_advocates as
  select t.id, t.case_type, grok.mask(t.court) as court, grok.mask(t.state_dist) as state_dist, grok.mask(t.advocate_name) as advocate_name, t.phone, grok.mask(t.chamber) as chamber, grok.mask(t.extra_contact) as extra_contact, grok.mask(t.notes) as notes, t.active, t.created_at, t.updated_at
  from public.legal_advocates t;
comment on view grok.legal_advocates is 'Legal|Advocates with court and phone.';

create or replace view grok.legal_reminders as
  select t.id, t.case_id, t.hearing_on, t.days_before, t.sent_at, grok.mask(t.recipients) as recipients
  from public.legal_reminder_log t;
comment on view grok.legal_reminders is 'Legal|Hearing reminders that were sent.';

create or replace view grok.legal_notices as
  select t.id, t.document_id, t.notice_type, grok.mask(t.header) as header, grok.mask(array_to_string(t.parties,', ')) as parties, grok.mask(t.subject) as subject, t.task_id, t.uploaded_at, t.due_date, t.completed_at, grok.mask(t.completed_by) as completed_by, grok.mask(t.extract_error) as extract_error, t.created_at
  from acc.legal_notices t;
comment on view grok.legal_notices is 'Legal|Legal notices received, with due date.';

create or replace view grok.hr_openings as
  select t.id, t.submitted_at, grok.mask(t.job_title) as job_title, grok.mask(t.date_of_request) as date_of_request, t.department, grok.mask(t.no_of_vacancy) as no_of_vacancy, grok.mask(t.reporting_person) as reporting_person, grok.mask(t.qualification) as qualification, grok.mask(t.experience) as experience, grok.mask(t.gender) as gender, grok.mask(t.location) as location, grok.mask(t.job_description) as job_description, grok.mask(t.priority) as priority, grok.mask(t.notes) as notes, t.created_at, t.status, t.closed_at, grok.mask(t.raised_by) as raised_by, t.approval_status, grok.mask(t.approved_by) as approved_by, t.approved_at, grok.mask(t.rejection_reason) as rejection_reason, t.approval_task_id
  from hr.manpower_requests t;
comment on view grok.hr_openings is 'HR|Open positions asked for by departments.';

create or replace view grok.hr_candidates as
  select t.id, t.tracker_row_id, t.manpower_request_id, grok.mask(t.name) as name, t.email, t.phone, grok.mask(t.position) as position, t.source, grok.mask(t.entity) as entity, grok.mask(t.stage) as stage, grok.mask(t.outcome) as outcome, t.resume_id, t.tracker_id, t.applied_at, grok.mask(t.created_by) as created_by, t.created_at, t.updated_at, t.max_stage_seq, t.approval_status, grok.mask(t.approved_by) as approved_by, t.approved_at
  from hr.candidates t;
comment on view grok.hr_candidates is 'HR|Candidates and their stage.';

create or replace view grok.hr_applications as
  select t.id, t.manpower_request_id, grok.mask(t.position) as position, grok.mask(t.first_name) as first_name, grok.mask(t.last_name) as last_name, grok.mask(t.full_name) as full_name, t.email, t.phone, t.source, grok.mask(t.resume_name) as resume_name, grok.mask(t.entity) as entity, t.submitted_at, t.candidate_id, t.resume_id
  from hr.applications t;
comment on view grok.hr_applications is 'HR|Job applications received.';

create or replace view grok.hr_resumes as
  select t.id, grok.mask(t.file_name) as file_name, t.file_size, t.file_type, grok.mask(t.uploaded_by) as uploaded_by, t.created_at, grok.mask(t.candidate_name) as candidate_name, t.email, t.phone, grok.mask(t.location) as location, grok.mask(t.role_title) as role_title, grok.mask(t.company) as company, t.experience_years, grok.mask(t.education) as education, grok.mask(t.summary) as summary, grok.mask(array_to_string(t.skills,', ')) as skills, grok.mask(array_to_string(t.certifications,', ')) as certifications, grok.mask(t.content_text) as content, t.manpower_request_id, grok.mask(t.position) as position
  from hr.resumes t;
comment on view grok.hr_resumes is 'HR|Resumes: summary, skills and experience.';

create or replace view grok.hr_interviews as
  select t.id, t.candidate_id, t.scheduled_at, grok.mask(array_to_string(t.holders,', ')) as holders, grok.mask(t.created_by) as created_by, t.created_at, grok.mask(t.decision) as decision, grok.mask(t.decided_by) as decided_by, t.decided_at, t.overdue_mailed_at
  from hr.interviews t;
comment on view grok.hr_interviews is 'HR|Interviews and decisions.';

create or replace view grok.hr_interview_tracker as
  select t.id, grok.mask(t.candidate_name) as candidate_name, grok.mask(t.position) as position, t.source, grok.mask(t.scheduled_date) as scheduled_date, t.number, t.email, grok.mask(t.feedback) as feedback, t.created_at, grok.mask(t.entity) as entity, grok.mask(t.notes) as notes, t.status, t.candidate_id
  from hr.interview_tracker t;
comment on view grok.hr_interview_tracker is 'HR|Interview tracker sheet.';

create or replace view grok.hr_job_descriptions as
  select t.id, grok.mask(t.name) as name, grok.mask(t.file_name) as file_name, t.file_size, grok.mask(t.uploaded_by) as uploaded_by, t.created_at, grok.mask(t.content_text) as content, t.source, t.manpower_request_id, t.approval_status, grok.mask(t.approved_by) as approved_by, t.approved_at, grok.mask(t.rejection_reason) as rejection_reason, t.reminder_sent_at, t.in_library, grok.mask(t.added_by) as added_by, t.added_at
  from recruit.job_descriptions t;
comment on view grok.hr_job_descriptions is 'HR|Job descriptions.';

create or replace view grok.hr_tests as
  select t.id, t.sl, grok.mask(t.name) as name, t.link, t.response_sheet_url, t.created_at, t.duration_seconds, grok.mask(t.engine) as engine
  from recruit.tests t;
comment on view grok.hr_tests is 'HR|Recruitment tests.';

create or replace view grok.hr_test_results as
  select t.id, t.test_id, t.candidate_id, t.candidate_email, t.duration_seconds, t.status, t.started_at, t.submitted_at, t.mcq_score, t.mcq_max, t.ai_score, t.ai_max, t.ai_status, t.final_pct, t.pass_fail, t.created_at, grok.mask(t.created_by) as created_by, t.is_preview, t.opened_by_email, t.opened_at
  from recruit.test_attempts t where not coalesce(t.is_preview,false);
comment on view grok.hr_test_results is 'HR|Marks of candidates in recruitment tests.';

create or replace view grok.hr_test_answers as
  select t.id, t.attempt_id, t.question_id, grok.mask(t.answer_text) as answer_text, t.is_correct, t.marks_earned, grok.mask(t.ai_feedback) as ai_feedback, t.created_at
  from recruit.test_answers t;
comment on view grok.hr_test_answers is 'HR|Answers of candidates in recruitment tests.';

create or replace view grok.meetings as
  select t.id, t.meeting_date, t.kind, grok.mask(t.note) as note, t.created_at, grok.mask(t.created_by) as created_by, t.start_time, t.acc_meeting_id, t.has_kpi, grok.mask(t.kpi_notes) as kpi_notes, t.has_oo, grok.mask(t.obstacles) as obstacles, grok.mask(t.opportunities) as opportunities, grok.mask(t.agenda::text) as agenda, grok.mask(t.agenda_notes::text) as agenda_notes, grok.mask(t.kpi_vals::text) as kpi_vals, t.series_id, t.ended_at, t.ran_minutes, grok.mask(array_to_string(t.editors,', ')) as editors
  from ops.meetings t;
comment on view grok.meetings is 'Meetings and goals|Review meetings.';

create or replace view grok.meeting_items as
  select t.id, t.meeting_id, grok.mask(t.project) as project, grok.mask(t.item) as item, grok.mask(t.owner) as owner, t.due_date, grok.mask(t.comments) as comments, grok.mask(t.extra) as extra, t.status, t.done_at, grok.mask(t.done_by) as done_by, t.created_at, t.updated_at, grok.mask(t.updated_by) as updated_by, t.ptask_id, t.is_draft, grok.mask(t.todo_section) as todo_section, t.todo_prio
  from ops.items t;
comment on view grok.meeting_items is 'Meetings and goals|Action points of review meetings with owner and due date.';

create or replace view grok.meeting_attendees as
  select t.id, t.meeting_id, grok.mask(t.person) as person
  from ops.attendees t;
comment on view grok.meeting_attendees is 'Meetings and goals|Who attended a review meeting.';

create or replace view grok.meeting_recordings as
  select t.id, t.meeting_id, t.source, t.status, grok.mask(t.file_name) as file_name, t.started_at, t.ended_at, t.duration_seconds, grok.mask(t.created_by) as created_by, t.created_at, grok.mask(t.transcript) as transcript, grok.mask(t.transcript_en) as transcript_en, grok.mask(t.summary) as summary, grok.mask(t.error_text) as error_text, t.done_at
  from ops.meeting_recordings t;
comment on view grok.meeting_recordings is 'Meetings and goals|Summary and words of recorded review meetings.';

create or replace view grok.meeting_live_words as
  select t.id, t.recording_id, t.meeting_id, t.chunk, t.s, grok.mask(t.speaker) as speaker, grok.mask(t.txt) as txt, grok.mask(t.en) as en, t.created_at
  from ops.meeting_live_lines t;
comment on view grok.meeting_live_words is 'Meetings and goals|Words of a meeting line by line.';

create or replace view grok.online_meetings as
  select t.id, t.meeting_id, t.occurrence_date, grok.mask(t.title) as title, t.mode, t.recur_type, t.scheduled_start, t.scheduled_end, t.actual_start, t.actual_end, grok.mask(array_to_string(t.attendee_emails,', ')) as attendee_emails, grok.mask(t.transcript) as transcript, t.transcript_status, t.created_at, t.organizer_email, t.attendance_status, grok.mask(array_to_string(t.present_emails,', ')) as present_emails, grok.mask(t.summary) as summary, grok.mask(t.transcript_en) as transcript_en, grok.mask(t.transcript_bn) as transcript_bn, grok.mask(array_to_string(t.languages,', ')) as languages
  from acc.meeting_logs t;
comment on view grok.online_meetings is 'Meetings and goals|Online meetings with attendance, summary and words.';

create or replace view grok.goals as
  select t.id, grok.mask(t.name) as name, grok.mask(t.scope) as scope, grok.mask(t.owner) as owner, grok.mask(t.description) as description, t.start_date, t.end_date, t.progress, grok.mask(t.created_by) as created_by, t.created_at, grok.mask(t.priority) as priority, t.status
  from acc.goals t;
comment on view grok.goals is 'Meetings and goals|Goals with owner and progress.';

create or replace view grok.goal_members as
  select t.goal_id, t.email
  from acc.goal_members t;
comment on view grok.goal_members is 'Meetings and goals|People on each goal.';

create or replace view grok.delegations as
  select t.id, grok.mask(t.title) as title, grok.mask(t.details) as details, t.department, grok.mask(t.created_by) as created_by, grok.mask(t.assigned_to) as assigned_to, grok.mask(t.priority) as priority, t.due_date, t.status, t.recurring, grok.mask(t.frequency) as frequency, t.created_at, t.updated_at
  from acc.delegations t;
comment on view grok.delegations is 'Meetings and goals|Delegated work.';

create or replace view grok.helpdesk_tickets as
  select t.id, grok.mask(t.subject) as subject, t.category, grok.mask(t.message) as message, t.status, grok.mask(t.raised_by) as raised_by, grok.mask(t.assigned_dept) as assigned_dept, t.created_at, t.updated_at
  from acc.helpdesk_tickets t;
comment on view grok.helpdesk_tickets is 'Meetings and goals|Internal helpdesk tickets.';

create or replace view grok.booking_forms_online as
  select t.id, t.ref_no, grok.mask(t.project) as project, t.status, t.applicants, grok.mask(t.first_name) as first_name, t.mobile, t.email, grok.mask(t.terms_version) as terms_version, t.submitted_at, grok.mask(t.seen_by) as seen_by, t.seen_at, grok.mask(t.note) as note, t.link_id, t.flow_case_id
  from acc.digital_booking_forms t;
comment on view grok.booking_forms_online is 'Customers and payments|Booking forms filled online (identity papers not included).';

create or replace view grok.booking_applicants as
  select t.id, t.booking_id, t.seq, grok.mask(t.title) as title, grok.mask(t.full_name) as full_name, t.relation_type, grok.mask(t.relation_name) as relation_name, grok.mask(t.nationality) as nationality, t.resident_status, grok.mask(t.spouse_name) as spouse_name, grok.mask(t.occupation) as occupation, grok.mask(t.company) as company, t.designation, t.mobile, grok.mask(t.phone_res) as phone_res, grok.mask(t.phone_off) as phone_off, t.email, grok.mask(t.res_address) as res_address, grok.mask(t.off_address) as off_address, grok.mask(t.mailing_address) as mailing_address, t.created_at
  from postsales.booking_applicants t;
comment on view grok.booking_applicants is 'Customers and payments|All applicants of a booking with contact and occupation (birth date, income and identity numbers not included).';

create or replace view grok.booking_checks as
  select t.case_id, t.status, grok.mask(t.error) as error, t.queued_at, t.started_at, t.finished_at, t.automation_notified_at, grok.mask(t.market_valuation) as market_valuation, t.grok_notified_at
  from acc.booking_audits t;
comment on view grok.booking_checks is 'Customers and payments|Computer check of booking files.';

create or replace view grok.booking_document_status as
  select t.case_id, t.kind, t.rejected, t.rejected_at, grok.mask(t.rejected_by) as rejected_by, t.auto_emailed_at, t.auto_skip, t.last_emailed_at, grok.mask(t.last_emailed_by) as last_emailed_by, grok.mask(array_to_string(t.last_email_to,', ')) as last_email_to, t.last_email_test, t.last_email_modified, t.email_count, t.reminder_sent_at, t.auto_held_at, grok.mask(t.auto_held_reason) as auto_held_reason
  from acc.booking_doc_status t;
comment on view grok.booking_document_status is 'Customers and payments|Papers rejected or pending in booking files.';

create or replace view grok.booking_payouts as
  select t.id, p.name as project, t.project_id, t.booking_id, t.payout_no, t.kind, t.payout_date, t.amount, t.mode, t.to_booking_id, grok.mask(t.remarks) as remarks, t.created_at, grok.mask(t.created_by) as created_by, t.farvision_ptc_id
  from postsales.payouts t left join cust.projects p on p.id=t.project_id;
comment on view grok.booking_payouts is 'Customers and payments|Refunds and transfers paid on bookings.';

create or replace view grok.booking_whatsapp_posts as
  select t.id, t.msg_at, grok.mask(t.sender) as sender, grok.mask(t.client) as client, grok.mask(t.co_applicant) as co_applicant, t.phone, grok.mask(t.project) as project, grok.mask(t.flat) as flat, t.agreement_value, t.booking_amount, grok.mask(t.site_exec) as site_exec, t.source, t.booked_day, t.lead_id, grok.mask(t.match_note) as match_note, t.created_at
  from acc.wa_group_bookings t;
comment on view grok.booking_whatsapp_posts is 'Customers and payments|Bookings announced in the WhatsApp group.';

create or replace view grok.unit_records as
  select t.id, t.unit_id, t.customer_id, t.booking_id, t.booking_case_id, t.project_id, grok.mask(t.project_name) as project_name, grok.mask(t.block_name) as block_name, t.flat_code, t.booking_no, grok.mask(t.customer_name) as customer_name, grok.mask(t.co_applicant_name) as co_applicant_name, t.customer_phone, t.customer_email, t.booking_date, t.booking_status, t.agreement_date, t.record_status, t.source, t.created_at, t.updated_at
  from crm.unit_records t;
comment on view grok.unit_records is 'Customers and payments|One record per booked flat with customer and agreement date.';

create or replace view grok.farvision_contacts as
  select t.id, t.unit_id, t.unit_code, grok.mask(t.contact_name) as contact_name, t.contact_phone, t.contact_email, grok.mask(t.contact_address) as contact_address, t.booking_date, t.agreement_date, t.is_current, t.created_at, t.booking_no, grok.mask(t.co_applicant_name) as co_applicant_name
  from cust.farvision_contacts t where t.deleted_at is null;
comment on view grok.farvision_contacts is 'Customers and payments|Contacts from Farvision. Filter is_current = true.';

create or replace view grok.ptc_transfers as
  select t.id, t.document_no, t.document_date, t.amount, grok.mask(t.narration) as narration, t.source_booking_no, t.source_unit_id, t.transferee_booking_no, t.transferee_unit_id, t.is_reversed, t.is_current, t.created_at
  from cust.ptc_transfers t where t.deleted_at is null;
comment on view grok.ptc_transfers is 'Customers and payments|Money moved from one booking to another in Farvision. Filter is_current = true.';

create or replace view grok.payment_plans as
  select t.id, p.name as project, t.project_id, grok.mask(t.name) as name, grok.mask(t.description) as description, t.active, t.created_at, grok.mask(t.created_by) as created_by, t.updated_at
  from postsales.payment_plans t left join cust.projects p on p.id=t.project_id where t.deleted_at is null;
comment on view grok.payment_plans is 'Customers and payments|Payment plans.';

create or replace view grok.payment_plan_steps as
  select t.id, t.plan_id, t.seq, grok.mask(t.name) as name, t.trigger_type, t.due_days, t.stage_id, t.fixed_amount, t.less_fixed, t.unit_pct, t.edc_pct, t.parking_pct
  from postsales.plan_milestones t;
comment on view grok.payment_plan_steps is 'Customers and payments|Steps of each payment plan (plan_id joins to payment_plans).';

create or replace view grok.payment_reminders as
  select t.id, t.sent_at, grok.mask(t.sent_by) as sent_by, t.from_email, t.recipient_email, grok.mask(t.customer_name) as customer_name, t.booking_no, grok.mask(t.subject) as subject, t.ok, grok.mask(t.error) as error, t.amount, grok.mask(t.project) as project, grok.mask(t.unit) as unit, t.source, grok.mask(t.attachment) as attachment, grok.mask(t.channel) as channel, t.status, t.recipient_phone, grok.mask(t.wa_profile) as wa_profile, t.opened_at, t.last_opened_at, t.open_count, t.seen_status, t.seen_at, t.seen_checked_at
  from postsales.reminder_send_log t;
comment on view grok.payment_reminders is 'Customers and payments|Payment reminders sent to customers by mail and WhatsApp.';

create or replace view grok.referrals as
  select t.id, t.unit_id, grok.mask(t.prospect_name) as prospect_name, t.prospect_phone, t.prospect_email, t.status, grok.mask(t.notes) as notes, t.created_at, grok.mask(t.created_by) as created_by, t.updated_at, grok.mask(t.updated_by) as updated_by, t.referral_project_id, t.privacy_accepted, t.crm_status, t.crm_request_id, t.crm_lead_id, grok.mask(t.crm_error) as crm_error, t.crm_sent_at, t.crm_queued_at, t.referral_project_ids
  from cust.referrals t where t.deleted_at is null;
comment on view grok.referrals is 'Customers and payments|Referrals given by customers.';

create or replace view grok.referral_projects as
  select t.id, grok.mask(t.name) as name, grok.mask(t.location) as location, t.business_unit_id, t.active, t.updated_at, t.price_from
  from cust.referral_projects t;
comment on view grok.referral_projects is 'Customers and payments|Projects open for referrals.';

create or replace view grok.flat_types as
  select t.id, t.tower_id, t.code, grok.mask(t.bhk) as bhk, t.sba_sqft, t.built_up_sqft, t.carpet_sqft, t.created_at
  from postsales.tower_positions t;
comment on view grok.flat_types is 'Customers and payments|Flat positions with areas.';

create or replace view grok.dwc_carpet_areas as
  select t.id, grok.mask(t.project) as project, grok.mask(t.precinct) as precinct, grok.mask(t.tower) as tower, t.block_no, t.floor, grok.mask(t.flat_sanction) as flat_sanction, grok.mask(t.flat_brochure) as flat_brochure, grok.mask(t.bedrooms) as bedrooms, t.carpet_sqft, t.created_at, t.builtup_sqft
  from acc.dwc_carpet_areas t;
comment on view grok.dwc_carpet_areas is 'Customers and payments|Carpet areas of Dream World City flats.';

create or replace view grok.farvision_imports as
  select t.id, t.run_date, t.status, t.mode, t.alerted_missing, t.gave_up, t.created_at, t.updated_at, t.applied_at, t.dispatched_at, t.dispatch_count
  from cust.import_runs t;
comment on view grok.farvision_imports is 'Customers and payments|Farvision import runs: check here if the money data is up to date.';

create or replace view grok.farvision_import_notices as
  select t.id, t.run_id, t.kind, grok.mask(t.subject) as subject, grok.mask(t.body) as body, grok.mask(array_to_string(t.recipients,', ')) as recipients, t.status, grok.mask(t.error) as error, t.created_at
  from cust.import_notices t;
comment on view grok.farvision_import_notices is 'Customers and payments|Problems found in Farvision imports.';

create or replace view grok.welcome_letters as
  select t.id, t.case_id, grok.mask(t.unit_key) as unit_key, grok.mask(t.customer_name) as customer_name, grok.mask(t.project_name) as project_name, grok.mask(t.block) as block, grok.mask(t.flat) as flat, t.mobile, t.email, t.status, t.email_status, t.wa_status, t.hotel_notified_at, t.voucher_code, grok.mask(t.claimed_by) as claimed_by, grok.mask(t.notes) as notes, t.created_at, t.updated_at
  from welcome.welcome_log t;
comment on view grok.welcome_letters is 'Customers and payments|Welcome mails and vouchers sent to new customers.';

create or replace view grok.welcome_vouchers as
  select t.code, t.welcome_id, t.kind, grok.mask(t.customer_name) as customer_name, grok.mask(t.project_name) as project_name, grok.mask(t.unit_label) as unit_label, t.mobile, t.email, t.issued_at, t.valid_from, t.valid_until, t.status, t.reserved_for, t.redeemed_at, grok.mask(t.redeemed_by) as redeemed_by, grok.mask(t.redemption_note) as redemption_note
  from welcome.vouchers t;
comment on view grok.welcome_vouchers is 'Customers and payments|Hotel vouchers given to customers.';

create or replace view grok.query_notes as
  select t.zoho_ticket_id, grok.mask(t.channel) as channel, t.source_id, t.noted_at
  from postsales.query_notes t;
comment on view grok.query_notes is 'Tickets, calls and WhatsApp|Which calls and chats were noted on which Zoho ticket.';

create or replace view grok.query_intake as
  select grok.mask(t.channel) as channel, t.source_id, t.at, grok.mask(t.person_key) as person_key, grok.mask(t.verdict) as verdict, grok.mask(t.reason) as reason, t.tries, grok.mask(t.error) as error, t.updated_at
  from postsales.query_intake t;
comment on view grok.query_intake is 'Tickets, calls and WhatsApp|How each call, chat and mail was sorted (query or not) and why.';

create or replace view grok.portal_ticket_comments as
  select t.id, t.ticket_id, t.zoho_comment_id, grok.mask(t.commenter_name) as commenter_name, grok.mask(t.content) as content, t.posted_by_customer, t.zoho_commented_time, t.created_at
  from cust.support_ticket_comments t;
comment on view grok.portal_ticket_comments is 'Tickets, calls and WhatsApp|Comments on portal tickets.';

create or replace view grok.number_health as
  select t.day, t.number, grok.mask(t.result) as result, grok.mask(t.checked_by) as checked_by, t.checked_at, t.bell_at, t.emailed_at, grok.mask(t.detail) as detail
  from acc.number_health_checks t;
comment on view grok.number_health is 'Tickets, calls and WhatsApp|Truecaller spam check of our calling numbers.';

create or replace view grok.number_health_calls as
  select t.day, t.number, t.total_calls, t.incoming, t.outgoing
  from acc.number_health_calls t;
comment on view grok.number_health_calls is 'Tickets, calls and WhatsApp|Calls per day of each calling number.';

create or replace view grok.workflow_notes as
  select t.id, t.case_id, grok.mask(t.author) as author, grok.mask(t.body) as body, t.created_at, t.system
  from acc.flow_updates t;
comment on view grok.workflow_notes is 'Tasks and workflows|Notes written on workflow entries (case_id joins to workflow_cases).';

create or replace view grok.wheredoc_filings as
  select t.case_id, t.jaine_id, t.docid, t.wheredoc_origin_id, t.folder_serial, t.doctype, grok.mask(t.site_name) as site_name, grok.mask(t.party_name) as party_name, t.files, grok.mask(t.filed_by) as filed_by, t.filed_at
  from acc.wheredoc_filings t;
comment on view grok.wheredoc_filings is 'Tasks and workflows|Where the paper file of a workflow entry is kept.';

create or replace view grok.app_usage as
  select t.hr, t.user_email, t.department, t.module_id, grok.mask(t.feature_key) as feature_key, grok.mask(t.subtab) as subtab, grok.mask(t.action) as action, t.n, t.active_ms
  from acc.mon_usage_hourly t;
comment on view grok.app_usage is 'Tasks and workflows|Use of JAIN-E per hour, person and page.';

create or replace view grok.app_alerts as
  select grok.mask(t.key) as key, grok.mask(t.title) as title, grok.mask(t.detail) as detail, t.times, t.first_at, t.last_at, t.emailed_at, t.resolved_at, t.updated_at
  from acc.failure_alerts t;
comment on view grok.app_alerts is 'Tasks and workflows|JAIN-E jobs that failed and when they were solved.';

create or replace view grok.project_status as
  select t.id, grok.mask(t.title) as title, t.category, t.status, grok.mask(t.notes) as notes, t.updated_at, grok.mask(t.updated_by) as updated_by
  from public.project_status t;
comment on view grok.project_status is 'Tasks and workflows|Status board of internal work.';

create or replace view grok.staff_feedback_items as
  select t.id, t.kind, grok.mask(t.title) as title, grok.mask(t.description) as description, grok.mask(array_to_string(t.executed_by,', ')) as executed_by, t.is_active, grok.mask(t.created_by) as created_by, t.created_at, t.updated_at, t.module_id, grok.mask(array_to_string(t.audience,', ')) as audience, t.source_tasks
  from feedback.system_items t;
comment on view grok.staff_feedback_items is 'Tasks and workflows|Systems and processes that staff rate.';

create or replace view grok.staff_feedback as
  select t.id, t.item_id, t.rater_email, t.rating, grok.mask(t.remarks) as remarks, t.submitted_at, t.updated_at
  from feedback.system_responses t;
comment on view grok.staff_feedback is 'Tasks and workflows|Ratings and remarks of staff on systems.';

create or replace view grok.feedback_forms as
  select t.id, grok.mask(t.title) as title, grok.mask(t.description) as description, t.is_active, grok.mask(t.thank_you_message) as thank_you_message, grok.mask(t.created_by) as created_by, t.created_at
  from feedback.forms t;
comment on view grok.feedback_forms is 'Tasks and workflows|Feedback forms.';

create or replace view grok.feedback_questions as
  select t.id, t.form_id, t.seq, t.type, grok.mask(t.prompt) as prompt, t.rating_max, t.required
  from feedback.form_questions t;
comment on view grok.feedback_questions is 'Tasks and workflows|Questions of the feedback forms.';

create or replace view grok.feedback_responses as
  select t.id, t.form_id, grok.mask(t.respondent_name) as respondent_name, t.respondent_phone, t.respondent_email, t.submitted_at
  from feedback.responses t;
comment on view grok.feedback_responses is 'Tasks and workflows|Who answered a feedback form.';

create or replace view grok.feedback_answers as
  select t.id, t.response_id, t.question_id, grok.mask(t.answer_text) as answer_text
  from feedback.response_answers t;
comment on view grok.feedback_answers is 'Tasks and workflows|Answers to the feedback forms.';

create or replace view grok.account_vouchers as
  select t.id, t.company_id, t.business_unit_id, t.voucher_type, t.doc_no, t.voucher_date, grok.mask(t.narration) as narration, t.mode, grok.mask(t.payee) as payee, t.amount, t.status, t.source_type, t.source_id, t.cancelled_at, grok.mask(t.cancelled_by) as cancelled_by, grok.mask(t.cancel_reason) as cancel_reason, t.created_at, grok.mask(t.created_by) as created_by
  from accounts.vouchers t;
comment on view grok.account_vouchers is 'Accounts module|Vouchers of the new Accounts module (only just started, not the full books).';

create or replace view grok.account_voucher_lines as
  select t.id, t.voucher_id, t.line_no, t.ledger_id, t.sub_ledger_id, t.cost_ledger_id, t.cost_sub_ledger_id, t.dr, t.cr, grok.mask(t.narration) as narration, t.cleared_on, grok.mask(t.cleared_by) as cleared_by
  from accounts.voucher_lines t;
comment on view grok.account_voucher_lines is 'Accounts module|Lines of those vouchers.';

create or replace view grok.account_ledgers as
  select t.id, t.company_id, t.group_id, t.code, grok.mask(t.name) as name, t.ledger_type, t.sub_ledger_type, t.is_cash, grok.mask(t.system_key) as system_key, t.active, t.created_at, grok.mask(t.created_by) as created_by, t.updated_at, grok.mask(t.updated_by) as updated_by
  from accounts.ledgers t;
comment on view grok.account_ledgers is 'Accounts module|Ledgers of the new Accounts module.';

create or replace view grok.account_payables as
  select t.id, t.company_id, t.business_unit_id, t.vendor_id, t.sub_ledger_id, t.kind, t.ref_no, t.ref_date, t.due_date, t.amount, t.voucher_id, t.source_type, t.source_id, t.status, t.created_at
  from accounts.payables t;
comment on view grok.account_payables is 'Accounts module|Payables in the new Accounts module.';

create or replace view grok.facebook_campaigns as
  select t.id, t.ad_account_id, grok.mask(t.name) as name, t.status, grok.mask(t.objective) as objective, t.updated_at, t.daily_budget, t.lifetime_budget
  from camp.campaigns t;
comment on view grok.facebook_campaigns is 'Ads and marketing|Facebook and Instagram campaigns with budget and status.';

create or replace view grok.facebook_ads as
  select t.id, t.campaign_id, t.ad_account_id, t.adset_id, grok.mask(t.name) as name, t.status, t.effective_status, t.updated_at
  from camp.ads t;
comment on view grok.facebook_ads is 'Ads and marketing|Facebook and Instagram ads with status.';

create or replace view grok.google_campaigns as
  select t.id, t.customer_id, grok.mask(t.name) as name, t.status, t.channel_type, t.updated_at, t.budget_amount, t.budget_type
  from camp.g_campaigns t;
comment on view grok.google_campaigns is 'Ads and marketing|Google campaigns with budget and status.';

create or replace view grok.ads_by_pincode as
  select t.account_id, t.campaign_id, t.month, t.geo_id, t.postal_code, t.spend, t.impressions, t.clicks, t.conversions
  from camp.ads_geo_monthly t;
comment on view grok.ads_by_pincode is 'Ads and marketing|Google ads result per month and pincode.';

create or replace view grok.ads_by_hour as
  select grok.mask(t.platform) as platform, t.account_id, t.campaign_id, t.hour, t.period_end, t.days, t.spend, t.impressions, t.clicks, t.leads
  from camp.ads_hourly t;
comment on view grok.ads_by_hour is 'Ads and marketing|Ads result by hour of the day.';

create or replace view grok.ads_check_facebook as
  select t.id, t.run_id, t.kind, grok.mask(t.section) as section, grok.mask(t.point) as point, t.level, grok.mask(t.project) as project, t.campaign_id, t.adset_id, t.ad_id, grok.mask(t.name) as name, grok.mask(t.campaign_name) as campaign_name, grok.mask(t.adset_name) as adset_name, grok.mask(t.value) as value, grok.mask(t.lim) as lim, grok.mask(t.sev) as sev
  from camp.fb_check_flags t;
comment on view grok.ads_check_facebook is 'Ads and marketing|Problems found in Facebook ads checks.';

create or replace view grok.ads_check_google as
  select t.id, t.run_id, t.kind, grok.mask(t.section) as section, grok.mask(t.point) as point, t.level, grok.mask(t.project) as project, t.campaign_id, t.adset_id, t.ad_id, grok.mask(t.name) as name, grok.mask(t.campaign_name) as campaign_name, grok.mask(t.adset_name) as adset_name, grok.mask(t.value) as value, grok.mask(t.lim) as lim, grok.mask(t.sev) as sev
  from camp.gads_check_flags t;
comment on view grok.ads_check_google is 'Ads and marketing|Problems found in Google ads checks.';

create or replace view grok.social_page_daily as
  select t.page_id, t.day, t.viewers, t.views, t.followers, t.new_follows, t.unfollows, t.engagements, t.page_visits, t.video_views
  from camp.social_page_daily t;
comment on view grok.social_page_daily is 'Ads and marketing|Facebook and Instagram page numbers per day.';

create or replace view grok.whatsapp_campaign_replies as
  select t.id, t.waba_id, t.phone_number_id, t.business_number, t.from_phone, grok.mask(t.from_name) as from_name, t.ts, t.kind, grok.mask(t.body) as body, grok.mask(t.reply_to) as reply_to, t.received_at
  from camp.wa_inbound t;
comment on view grok.whatsapp_campaign_replies is 'Ads and marketing|Replies to WhatsApp campaigns.';

create or replace view grok.lead_pincodes as
  select t.id, grok.mask(t.project) as project, t.kind, t.pincode, t.event_date, t.source, grok.mask(t.crm_ref) as crm_ref, grok.mask(t.added_by) as added_by, t.created_at
  from camp.lm_pins t;
comment on view grok.lead_pincodes is 'Ads and marketing|Pincodes of leads and bookings.';

create or replace view grok.competitor_ads as
  select t.id, t.watchlist_id, t.page_id, grok.mask(t.page_name) as page_name, grok.mask(t.display_format) as display_format, grok.mask(array_to_string(t.ad_creative_bodies,', ')) as ad_creative_bodies, grok.mask(array_to_string(t.ad_creative_link_titles,', ')) as ad_creative_link_titles, grok.mask(t.headline) as headline, grok.mask(t.description) as description, grok.mask(t.country) as country, t.ad_snapshot_url, t.ad_delivery_start_time, t.ad_delivery_stop_time, grok.mask(array_to_string(t.publisher_platforms,', ')) as publisher_platforms, grok.mask(t.cta_text) as cta_text, t.redirect_url, t.last_seen_at, t.created_at, grok.mask(t.impressions_text) as impressions_text, t.low_impression, grok.mask(t.total_active_time) as total_active_time
  from camp.competitor_ads t;
comment on view grok.competitor_ads is 'Market and competitors|Ads of other developers.';

create or replace view grok.competitor_developers as
  select t.id, grok.mask(t.name) as name, t.website, grok.mask(array_to_string(t.projects_urls,', ')) as projects_urls, grok.mask(t.sitemap) as sitemap, grok.mask(t.news_query) as news_query, t.active, t.baseline_at, t.last_checked_at, grok.mask(t.link_filter) as link_filter
  from camp.mw_developers t;
comment on view grok.competitor_developers is 'Market and competitors|Developers that are watched.';

create or replace view grok.market_trends as
  select t.id, t.period_from, t.period_to, t.region, t.type, grok.mask(t.title) as title, grok.mask(t.what) as what, t.happened_on, t.media_url, t.media_type, t.video_id, t.score, t.created_at
  from camp.mw_trends t;
comment on view grok.market_trends is 'Market and competitors|Market trends found on the web.';

create or replace view grok.rera_projects as
  select t.procode, t.project_id, grok.mask(t.name) as name, t.reg_no, t.reg_date, t.completion_date, t.list_status, t.list_seen_at, grok.mask(t.address) as address, grok.mask(t.district) as district, grok.mask(t.block) as block, grok.mask(t.police_station) as police_station, t.pincode, t.project_status, grok.mask(t.extension_date) as extension_date, t.project_type, t.land_area_sqm, t.built_area_sqm, t.carpet_area_sqm, t.apartments, grok.mask(t.open_parking) as open_parking, grok.mask(t.covered_parking) as covered_parking, t.website, grok.mask(t.promoter_name) as promoter_name, t.promoter_type, grok.mask(t.promoter_cin) as promoter_cin, grok.mask(t.promoter_address) as promoter_address, t.promoter_website, grok.mask(t.litigations) as litigations, t.source_url
  from camp.pi_rera_projects t;
comment on view grok.rera_projects is 'Market and competitors|Projects registered in RERA with promoter and size.';

create or replace view grok.sales_notes as
  select t.id, p.name as project, t.project_id, t.kind, grok.mask(t.title) as title, grok.mask(t.body) as body, t.internal, t.vstatus, grok.mask(t.entered_by) as entered_by, t.entered_at, grok.mask(t.updated_by) as updated_by, t.updated_at, grok.mask(t.verified_by) as verified_by, t.verified_at, t.effective_from, t.valid_until, t.source, grok.mask(t.remarks) as remarks, t.archived
  from rk.sales_notes t left join rk.projects p on p.id=t.project_id;
comment on view grok.sales_notes is 'Projects|Sales notes of each project, internal ones included.';

-- all tasks, the HR ones included
create or replace view grok.tasks as
  select t.id as task_id, j.name as task_group, grok.mask(t.title) as title, grok.mask(t.description) as description, t.delegator, a.assignees, t.due_date, t.progress, t.status,
         (t.status<>'Completed' and t.due_date < (now() at time zone 'Asia/Kolkata')::date) as overdue, t.parent_task_id, t.source, t.created_by, t.created_at, t.updated_at, t.completed_at, t.approved_by, t.approved_at
  from acc.ptasks t left join acc.projects j on j.id=t.project_id
  left join (select task_id, string_agg(email, ', ' order by email) assignees from acc.ptask_assignees group by 1) a on a.task_id=t.id;

comment on view grok.workflow_cases is 'Tasks and workflows|Workflow entries (invoice processing, reimbursement, challan, booking form) and the step they are on. The values filled in the forms are in workflow_form_values.';
comment on view grok.calls is 'Tickets, calls and WhatsApp|Customer-care calls with summary and words. Calls between staff are in staff_calls. Ask for transcript only for a few calls.';
comment on view grok.dues is 'Customers and payments|Latest outstanding of each unit from Farvision, one row per unit. net_outstanding = bill_outstanding less on_account. Filter unit_status = booked for live customers.';

revoke all on all tables in schema grok from public, anon, authenticated;
grant select on all tables in schema grok to grok_reader;
notify pgrst, 'reload schema';
