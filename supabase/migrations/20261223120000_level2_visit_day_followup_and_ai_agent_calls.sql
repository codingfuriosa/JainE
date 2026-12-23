-- 1. LEVEL 2 callers: site visit agreed for the day after the call -> a next follow-up ON the visit day is
--    right (23 Dec 2026). crm-snapshot-qa (settleFollowupDate) does this for new calls; this corrects the
--    calls already judged. The old verdict is kept in followup_date_accuracy -> level2_was.
-- 2. Calls an AI agent answered (the customer's phone assistant, by the caller's own remark) are not judged:
--    they become "no conversation" and leave every count. The transcript is kept, and the old QA rows are
--    kept in acc.followup_qa_ai_agent_removed, so this can be undone.
begin;

create table if not exists acc.followup_qa_ai_agent_removed (
  follow_up_id bigint primary key,
  removed_at timestamptz not null default now(),
  qa_row jsonb not null
);
alter table acc.followup_qa_ai_agent_removed enable row level security;
revoke all on acc.followup_qa_ai_agent_removed from anon, authenticated;

create temp table _l2 on commit drop as
  select q.follow_up_id, q.call_date
  from acc.followup_qa q join acc.crm_followups f on f.follow_up_id = q.follow_up_id
  where q.followup_date_status = 'Inaccurate'
    and lower(trim(f.personnel_email)) in ('jaingroupcaller9@thejaingroup.com',
          'jaingroupcaller6@thejaingroup.com', 'jaingroupcaller8@thejaingroup.com')
    and q.followup_date_accuracy->>'site_visit_date' = (q.call_date + 1)::text
    and left(q.crm_next_follow_up, 10) = (q.call_date + 1)::text;

update acc.followup_qa q
   set followup_date_status = 'Accurate',
       followup_date_accuracy = q.followup_date_accuracy || jsonb_build_object(
         'status', 'Accurate', 'score', 100,
         'reason', 'Site visit agreed for ' || to_char(q.call_date + 1, 'FMDD Mon YYYY')
                   || ', the day after this call; for a Level 2 caller a follow-up on the visit day is right.',
         'level2_was', jsonb_build_object('status', q.followup_date_accuracy->'status',
                         'score', q.followup_date_accuracy->'score', 'reason', q.followup_date_accuracy->'reason')),
       updated_at = now()
  from _l2 where _l2.follow_up_id = q.follow_up_id;

create temp table _ai on commit drop as
  select q.follow_up_id, q.lead_id, q.call_date, q.transcript_id, trim(f.remarks) as remarks
  from acc.followup_qa q join acc.crm_followups f on f.follow_up_id = q.follow_up_id
  where length(trim(f.remarks)) <= 40
    and f.remarks ~* '^\W*((always|some)\s+)?((ai|a\.i\.?)\s*(voice\w*|call|ivr|forward\w*|msg|message|record\w*|assistant|agent|bot)|voice\s+ai)\M';

insert into acc.followup_qa_ai_agent_removed (follow_up_id, qa_row)
  select q.follow_up_id, to_jsonb(q) from acc.followup_qa q join _ai using (follow_up_id)
  on conflict (follow_up_id) do nothing;

delete from acc.followup_qa q using _ai where q.follow_up_id = _ai.follow_up_id;

update acc.call_transcripts t
   set status = 'non_transcribable', updated_at = now(),
       non_transcribable_reason = 'AI agent answered, not the customer (caller''s remark: "' || _ai.remarks || '")'
  from _ai where t.id = _ai.transcript_id;

select acc.crm_recompute_latest_assessed(array(select distinct lead_id from _ai));
select acc.crm_recompute_daily_qa_summary(array(
  select distinct d from (
    select call_date d from _l2 union select call_date from _ai
    union select q.call_date from acc.followup_qa q join _ai on _ai.lead_id = q.lead_id) x
  where d is not null));

commit;
