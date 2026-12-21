-- 19 Dec 2026: "Delete task" in a meeting's Edit task box. Anyone who may change the meeting (its starter or an
-- editor - app.ws_can_edit, as for every other ops_item_* change) deletes a task given in it: the meeting's line
-- and the Accountability task behind it (its people, comments, files and history go with it - ON DELETE CASCADE).
-- A to-do, obstacle or opportunity that was made into this task is marked solved, so it does not come back as
-- a to-do for no one once its task is gone.
create or replace function public.ops_item_delete(p_id bigint)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_meeting bigint; v_ptask bigint;
begin
  select meeting_id, ptask_id into v_meeting, v_ptask from ops.items where id = p_id;
  if not found then raise exception 'That task is not there any more'; end if;
  if not coalesce(app.ws_can_edit(v_meeting), false) then raise exception 'Only the person who started this meeting, or an editor of it, can delete its tasks'; end if;
  delete from ops.items where id = p_id;
  if v_ptask is not null then
    update ops.meeting_notes set solved = true where ptask_id = v_ptask;
    -- the same task may also sit on a line of another meeting (carried over): those lines go too
    delete from ops.items where ptask_id = v_ptask;
    delete from acc.ptasks where id = v_ptask;
  end if;
end $$;
revoke all on function public.ops_item_delete(bigint) from public, anon;
grant execute on function public.ops_item_delete(bigint) to authenticated;
