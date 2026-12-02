-- JainE-Meetings recordings (2 Dec 2026): hear the recording, session by session.
--
-- The transcript window plays the recording - the selected session only (from the moment its agenda step
-- began to the moment the next one did), or the whole meeting. The page fetches the recording's parts from
-- S3 (s3_prefix + part-0000N.<ext>, joined in order, as meeting-transcribe does), so ops_rec_get now also
-- returns where they are: s3_prefix, parts, mime and file_name (the extension of an uploaded file).

drop function if exists public.ops_rec_get(bigint);
create function public.ops_rec_get(p_id bigint)
returns table(id bigint, meeting_id bigint, status text, transcript text, transcript_en text, summary text, suggestions jsonb,
              duration_seconds integer, started_at timestamptz, done_at timestamptz, source text, en_state text,
              s3_prefix text, parts integer, mime text, file_name text)
language sql stable security definer set search_path to 'public'
as $function$
  select r.id, r.meeting_id, r.status, r.transcript, r.transcript_en, r.summary, r.suggestions,
         r.duration_seconds, r.started_at, r.done_at, r.source, r.en_state,
         r.s3_prefix, r.parts, r.mime, r.file_name
    from ops.meeting_recordings r
   where r.id = p_id and coalesce(app.ws_can_see(r.meeting_id), false);
$function$;
revoke all on function public.ops_rec_get(bigint) from public, anon;
grant execute on function public.ops_rec_get(bigint) to authenticated;
