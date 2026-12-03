-- JainE-Meetings recordings (3 Dec 2026): is a suggestion the same work as something already in the meeting?
--
-- ops_rec_existing(p_id) gives meeting-transcribe what the recording's meeting already has, so the AI can say,
-- for each suggestion, whether it is the same piece of work as one of them (and why):
--   - its tasks and unassigned lines, and the still-open ones of earlier meetings of the same kind;
--   - its to-dos, obstacles and opportunities, and the unsolved ones of earlier meetings of the same kind.
-- At most 200 of each, newest first. Changes nothing.

create or replace function public.ops_rec_existing(p_id bigint)
returns jsonb
language sql stable security definer set search_path to 'public'
as $function$
  with m as (
    select mt.id, mt.kind, mt.meeting_date
      from ops.meeting_recordings r join ops.meetings mt on mt.id = r.meeting_id
     where r.id = p_id
  ), its as (
    select i.id, i.item, i.owner, i.due_date, i.meeting_id, mt.meeting_date,
           coalesce((select string_agg(a.email, ', ') from acc.ptask_assignees a where a.task_id = i.ptask_id), '') as given_to,
           coalesce(t.status, i.status) as status
      from ops.items i
      join ops.meetings mt on mt.id = i.meeting_id
      join m on true
      left join acc.ptasks t on t.id = i.ptask_id
     where i.meeting_id = m.id
        or (mt.kind = m.kind and mt.meeting_date < m.meeting_date and i.ptask_id is not null
            and coalesce(t.status, '') <> 'Completed')
     order by mt.meeting_date desc, i.id desc
     limit 200
  ), nts as (
    select n.id, n.section, n.body, n.meeting_id, mt.meeting_date
      from ops.meeting_notes n
      join ops.meetings mt on mt.id = n.meeting_id
      join m on true
     where n.meeting_id = m.id
        or (mt.kind = m.kind and mt.meeting_date < m.meeting_date and not n.solved)
     order by mt.meeting_date desc, n.id desc
     limit 200
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'text', item, 'owner', owner, 'given_to', given_to,
               'due', due_date, 'status', status, 'from', meeting_date, 'this_meeting', meeting_id = (select id from m))) from its), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'section', section, 'text', body,
               'from', meeting_date, 'this_meeting', meeting_id = (select id from m))) from nts), '[]'::jsonb));
$function$;
revoke all on function public.ops_rec_existing(bigint) from public, anon, authenticated;
grant execute on function public.ops_rec_existing(bigint) to service_role;
