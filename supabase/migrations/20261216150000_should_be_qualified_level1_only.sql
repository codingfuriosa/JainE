-- "In Follow Up that should have been Qualified" is a Level 1 check only (16 Dec 2026): qualifying a lead is
-- the Level 1 caller's job. On any other call it is neither a match nor a mismatch, so it drops out of the
-- mismatch totals. crm-snapshot-qa/index.ts does the same for new QA. Level 1 = the pre-sales roster except
-- the Level 2 callers and mgr.presales (callerLevel in index.ts, trcNotConnectedLevel on the page).
-- What each row said before is kept in status_assessment -> level1_only_was, so this can be undone.
begin;

create temp table _not_l1 on commit drop as
  select q.follow_up_id, q.call_date
  from acc.followup_qa q
  left join acc.crm_followups f on f.follow_up_id = q.follow_up_id
  where q.mismatch_type = 'in_followup_should_have_been_qualified'
    and (lower(trim(coalesce(f.personnel_email, ''))) in (
           'jaingroupcaller9@thejaingroup.com', 'jaingroupcaller6@thejaingroup.com',
           'jaingroupcaller8@thejaingroup.com', 'mgr.presales@thejaingroup.com')
         or not exists (select 1 from acc.crm_presales_personnel p
                        where lower(p.email) = lower(trim(coalesce(f.personnel_email, '')))));

update acc.followup_qa q
   set status_match = null, mismatch_type = null,
       status_assessment = coalesce(q.status_assessment, '{}'::jsonb)
         || jsonb_build_object('level1_only_was',
              jsonb_build_object('status_match', q.status_match, 'mismatch_type', q.mismatch_type))
  from _not_l1 n
 where q.follow_up_id = n.follow_up_id;

select acc.crm_recompute_daily_qa_summary(array(select distinct call_date from _not_l1 where call_date is not null));

commit;
