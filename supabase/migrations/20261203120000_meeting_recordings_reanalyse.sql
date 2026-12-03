-- JainE-Meetings recordings (3 Dec 2026): ChatGPT's analysis run again on a recording already written.
--
-- meeting-transcribe { reanalyse: id } (job secret only) asks ChatGPT for the summary and suggestions of a
-- transcript that is already kept, and returns them WITHOUT saving - to compare with the ones kept (the
-- 28 Nov meetings were analysed by Gemini, before ChatGPT took that over). ops_rec_context gives it what
-- ops_rec_claim gives a recording being transcribed (the meeting, the people), plus the transcript, and
-- changes nothing.

create or replace function public.ops_rec_context(p_id bigint)
returns jsonb
language sql stable security definer set search_path to 'public'
as $function$
  select jsonb_build_object(
    'id', r.id, 'meeting_id', r.meeting_id, 'source', r.source, 'duration_seconds', r.duration_seconds,
    'transcript', r.transcript,
    'kind', m.kind, 'meeting_date', m.meeting_date, 'start_time', m.start_time,
    'attendees', coalesce((select jsonb_agg(a.person order by a.id) from ops.attendees a where a.meeting_id = m.id), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('name', u.full_name,
                         'dept', coalesce(array_to_string(u.department, ', '), ''), 'title', coalesce(u.job_title, ''))
                         order by u.full_name)
                         from adm.users u where u.active and nullif(btrim(u.full_name), '') is not null), '[]'::jsonb))
    from ops.meeting_recordings r join ops.meetings m on m.id = r.meeting_id
   where r.id = p_id;
$function$;
revoke all on function public.ops_rec_context(bigint) from public, anon, authenticated;
grant execute on function public.ops_rec_context(bigint) to service_role;
