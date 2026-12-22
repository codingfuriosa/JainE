-- JainE-Meetings: a "Work Done" tab on each meeting page.
--
-- A finished task (an Accountability task given in a meeting, marked done and approved) can be MOVED into
-- the Work Done tab of a meeting of the same type, so the team reviews what got finished. Only what is
-- moved appears there - nothing is moved automatically.
--
--   ops.work_done          one row per task: which meeting's Work Done tab it sits in, who moved it, when
--   ops_work_done_list()   what the signed-in person may see (the meeting must be visible to them)
--   ops_work_done_set()    move a finished task in or take it out; the person who started the meeting or
--                          an editor of it only - the same rule as every other write on a meeting
--
-- The table has row level security on and no policy: the page reads and writes it only through the two
-- functions, which check the rules above.

create table if not exists ops.work_done (
  ptask_id   bigint primary key,
  meeting_id bigint not null references ops.meetings(id) on delete cascade,
  moved_by   text,
  moved_at   timestamptz not null default now()
);
create index if not exists work_done_meeting_idx on ops.work_done(meeting_id);
alter table ops.work_done enable row level security;

create or replace function public.ops_work_done_list()
 returns table(ptask_id bigint, meeting_id bigint, moved_by text, moved_at timestamptz)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select w.ptask_id, w.meeting_id, w.moved_by, w.moved_at
    from ops.work_done w
   where coalesce(app.ws_can_see(w.meeting_id), false)
$function$;

create or replace function public.ops_work_done_set(p_ptask bigint, p_meeting bigint, p_on boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_me text := lower(app.current_user_email()); v_kind text; v_done boolean;
begin
  if v_me is null then raise exception 'not signed in'; end if;
  if not coalesce(app.ws_can_edit(p_meeting), false) then
    raise exception 'Only the person who started this meeting, or an editor of it, can change its Work Done';
  end if;
  if not coalesce(p_on, true) then
    delete from ops.work_done where ptask_id = p_ptask and meeting_id = p_meeting;
    return;
  end if;
  select status = 'Completed' into v_done from acc.ptasks where id = p_ptask;
  if v_done is distinct from true then raise exception 'Only a finished task can be moved to Work Done'; end if;
  select kind into v_kind from ops.meetings where id = p_meeting;
  if not exists (select 1 from ops.items i join ops.meetings m on m.id = i.meeting_id
                  where i.ptask_id = p_ptask and m.kind is not distinct from v_kind) then
    raise exception 'That task was not given in a meeting of this type';
  end if;
  insert into ops.work_done(ptask_id, meeting_id, moved_by) values (p_ptask, p_meeting, v_me)
  on conflict (ptask_id) do update set meeting_id = excluded.meeting_id, moved_by = excluded.moved_by, moved_at = now();
end $function$;
