-- JainE-Meetings recordings (28 Nov 2026): any line of a transcript can be made a task, an obstacle or an opportunity.
--
-- The starter or an editor picks a line in the transcript window and adds it through the meeting's own paths
-- (a real Accountability task + ops_item_add, an unassigned line, or ops_note_add). Which line became what is
-- kept on the recording next to the suggestions' review, keyed lt<n> (line n - the same line in the transcript as
-- spoken and the English one), with the kind ('task', 'obstacle', 'opportunity'), so everyone sees it
-- on the line and it is not offered twice. These keys do not count as suggestions waiting for Add or Skip.
-- ops_rec_mark gains p_kind; the old 4-argument form is replaced (a call without p_kind still works).

drop function if exists public.ops_rec_mark(bigint, text, text, bigint);
create or replace function public.ops_rec_mark(p_id bigint, p_key text, p_state text, p_ref bigint default null, p_kind text default null)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare v_meeting bigint; v jsonb;
begin
  select r.meeting_id into v_meeting from ops.meeting_recordings r where r.id = p_id and r.status = 'ready';
  if v_meeting is null then raise exception 'That recording has no suggestions to review'; end if;
  if not coalesce(app.ws_can_edit(v_meeting), false) then
    raise exception 'Only the person who started this meeting (or its editor) can add these'; end if;
  if p_key !~ '^([tdn][0-9]{1,3}|lt[0-9]{1,4})$' then raise exception 'Unknown suggestion'; end if;
  if coalesce(p_state, '') not in ('added', 'skipped', '') then raise exception 'Unknown choice'; end if;
  if p_kind is not null and p_kind not in ('task', 'obstacle', 'opportunity') then raise exception 'Unknown kind'; end if;
  update ops.meeting_recordings r
     set suggestions = jsonb_set(coalesce(r.suggestions, '{}'::jsonb), '{review}',
           case when coalesce(p_state, '') = '' then coalesce(r.suggestions->'review', '{}'::jsonb) - p_key
                else coalesce(r.suggestions->'review', '{}'::jsonb)
                     || jsonb_build_object(p_key, jsonb_strip_nulls(jsonb_build_object('s', p_state, 'by', app.current_user_email(),
                          'at', now(), 'ref', p_ref, 'kind', p_kind))) end)
   where r.id = p_id
  returning r.suggestions->'review' into v;
  return coalesce(v, '{}'::jsonb);
end;
$function$;
revoke all on function public.ops_rec_mark(bigint,text,text,bigint,text) from public, anon;
grant execute on function public.ops_rec_mark(bigint,text,text,bigint,text) to authenticated;
