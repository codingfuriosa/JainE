-- JainE-Meetings (1 Dec 2026): the agenda timer's log of when each step began is kept when the meeting ends.
--
-- The page now keeps agenda_run.log = [{"k": step key, "at": clock ms}, ...] ('__end' when the agenda is
-- finished); a recording of the meeting is split by it into sessions, one per agenda step. Ending the meeting
-- used to rebuild agenda_run as {k, done}, which threw that log (and the time spent per step) away. Now the
-- run is kept as it is, marked done, and an '__end' entry is added if the log has one open.

create or replace function public.ops_meeting_end(p_meeting bigint, p_minutes integer default null::integer)
returns void
language plpgsql security definer set search_path to 'public'
as $function$
declare v_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if not coalesce(app.ws_can_edit(p_meeting), false) then raise exception 'Only the person who started this meeting can change it'; end if;
  update ops.meetings
     set ended_at = now(), ran_minutes = nullif(greatest(coalesce(p_minutes,0),0),0),
         agenda_run = case
           when agenda_run is null or coalesce((agenda_run->>'done')::boolean, false) then agenda_run
           else agenda_run || jsonb_build_object('done', true)
                || case when jsonb_typeof(agenda_run->'log') = 'array' and jsonb_array_length(agenda_run->'log') > 0
                             and (agenda_run->'log'->-1->>'k') is distinct from '__end'
                        then jsonb_build_object('log', (agenda_run->'log') || jsonb_build_array(jsonb_build_object('k', '__end', 'at', v_ms)))
                        else '{}'::jsonb end
         end
   where id = p_meeting;
  if not found then raise exception 'That meeting no longer exists'; end if;
end;
$function$;
