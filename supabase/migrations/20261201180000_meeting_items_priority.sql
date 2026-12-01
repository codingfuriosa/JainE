-- JainE-Meetings (1 Dec 2026): tasks in the To-dos cards can be put in order of priority by dragging.
--
-- ops.items.todo_prio: the task's place in its list (smaller = higher; null = not ordered yet, after the
-- ordered ones). The page sends the whole new order of the list a task was dropped in (ops_item_set_prio,
-- ids in order); the same rule as moving it between Target / Trying / Future (ops_item_set_section): only
-- the starter of the meeting the task was given in, or its editor. ops_weekly_items returns todo_prio.
-- (Handing a task to another person is the task's own people - acc.ptask_assignees - written by the page as
-- the task edit window does, which Accountability allows only to whoever gave the task.)

alter table ops.items add column if not exists todo_prio int;

create or replace function public.ops_item_set_prio(p_ids bigint[])
returns void
language plpgsql security definer set search_path to 'public'
as $function$
begin
  if coalesce(array_length(p_ids, 1), 0) = 0 then return; end if;
  if array_length(p_ids, 1) > 500 then raise exception 'Too many tasks at once'; end if;
  if exists (select 1 from ops.items i where i.id = any(p_ids) and not coalesce(app.ws_can_edit(i.meeting_id), false)) then
    raise exception 'Only the person who started this meeting (or its editor) can change it';
  end if;
  update ops.items i set todo_prio = x.o * 10
    from unnest(p_ids) with ordinality x(id, o)
   where i.id = x.id;
end;
$function$;
revoke all on function public.ops_item_set_prio(bigint[]) from public, anon;
grant execute on function public.ops_item_set_prio(bigint[]) to authenticated;

drop function if exists public.ops_weekly_items();
create function public.ops_weekly_items()
returns table(id bigint, meeting_id bigint, meeting_date date, kind text, project text, project_raw text, item text, owner text,
              owner_raw text, due_date date, due_raw text, comments text, status text, done_at timestamptz, done_by text,
              updated_by text, created_at timestamptz, ptask_id bigint, is_draft boolean, task_status text, task_approval text,
              task_due date, task_recur jsonb, task_delegator text, task_completed_at timestamptz, task_approved_at timestamptz,
              task_assignees text[], todo_section text, todo_prio int)
language sql stable security definer set search_path to 'public'
as $function$
  select i.id, i.meeting_id, m.meeting_date, m.kind,
         coalesce(nullif(btrim(i.project),''), 'General'),
         nullif(btrim(coalesce(i.project_raw,'')),''),
         i.item, i.owner, i.owner_raw, i.due_date, i.due_raw, i.comments, i.status,
         i.done_at, i.done_by, i.updated_by, i.created_at,
         i.ptask_id, i.is_draft,
         t.status, t.approval_state, t.due_date, t.recur, t.delegator, t.completed_at, t.approved_at,
         coalesce((select array_agg(a.email order by a.email) from acc.ptask_assignees a where a.task_id = t.id), '{}'),
         i.todo_section, i.todo_prio
    from ops.items i
    join ops.meetings m on m.id = i.meeting_id
    left join acc.ptasks t on t.id = i.ptask_id
   where app.ws_can_see(m.id)
   order by m.meeting_date desc, i.source_row, i.id
$function$;
grant execute on function public.ops_weekly_items() to authenticated;
