-- JainE-Meetings recordings (2 Dec 2026): sessions as they really happened.
--
-- Until now a recording was split into sessions afterwards, by laying the agenda timer's log (clock times)
-- against the transcript's line times - and the line times Gemini writes drift over a long meeting, and the
-- 28 Nov meetings had no log at all (it was rebuilt by estimate). Now the recording itself marks the moment
-- the agenda moves on: the page closes the sound file it is writing and starts a new one, so every session
-- is a file of its own, and keeps on the recording where each one begins:
--   segs = [{k: agenda step ('__pre' before the timer started, '__end' after it finished), part: the first
--            part number of that session's file, s: seconds into the recording}]
-- meeting-transcribe then writes each session on its own (one session per run - a run has a few minutes),
-- keeping what is done in seg_tx, and puts the sessions together, with the times counted from the start of
-- the recording, when the last one is written. A line is in its session because it came from its file.
--
-- ops_rec_set_segs: the person recording (status 'recording'), as ops_rec_finish.
-- ops_meeting_run: the agenda timer's state of one meeting - the recording device asks every few seconds,
--   so a step moved on another device is marked too (a few seconds late).
-- ops_rec_seg_save (service_role): one session written; the recording goes back in the queue for the next.
-- ops_rec_claim / ops_rec_get now return segs (and seg_tx to the transcriber); ops_rec_done clears seg_tx.

alter table ops.meeting_recordings
  add column if not exists segs jsonb,
  add column if not exists seg_tx jsonb;

create or replace function public.ops_rec_set_segs(p_id bigint, p_segs jsonb)
returns void
language plpgsql security definer set search_path to 'public'
as $function$
begin
  if jsonb_typeof(p_segs) <> 'array' or jsonb_array_length(p_segs) > 300 then raise exception 'Not a list of sessions'; end if;
  update ops.meeting_recordings r set segs = p_segs
   where r.id = p_id and r.status = 'recording' and lower(r.created_by) = lower(app.current_user_email());
end;
$function$;
revoke all on function public.ops_rec_set_segs(bigint, jsonb) from public, anon;
grant execute on function public.ops_rec_set_segs(bigint, jsonb) to authenticated;

create or replace function public.ops_meeting_run(p_meeting bigint)
returns jsonb
language sql stable security definer set search_path to 'public'
as $function$
  select m.agenda_run from ops.meetings m where m.id = p_meeting and coalesce(app.ws_can_see(m.id), false);
$function$;
revoke all on function public.ops_meeting_run(bigint) from public, anon;
grant execute on function public.ops_meeting_run(bigint) to authenticated;

create or replace function public.ops_rec_seg_save(p_id bigint, p_tx jsonb)
returns void
language sql security definer set search_path to 'public'
as $function$
  update ops.meeting_recordings x
     set seg_tx = coalesce(x.seg_tx, '[]'::jsonb) || jsonb_build_array(p_tx),
         status = 'saved', attempts = 0, claimed_at = null, error_text = null
   where x.id = p_id and x.status = 'transcribing';
$function$;
revoke all on function public.ops_rec_seg_save(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.ops_rec_seg_save(bigint, jsonb) to service_role;

create or replace function public.ops_rec_done(p_id bigint, p_transcript text, p_transcript_en text, p_summary text, p_suggestions jsonb, p_model text, p_error text)
returns void
language plpgsql security definer set search_path to 'public'
as $function$
begin
  if p_error is null then
    update ops.meeting_recordings x set status = 'ready', transcript = p_transcript, transcript_en = p_transcript_en,
           summary = p_summary, suggestions = p_suggestions, model = p_model, error_text = null, done_at = now(), seg_tx = null
     where x.id = p_id;
  else
    update ops.meeting_recordings x
       set status = case when x.attempts >= 3 then 'failed' else 'saved' end,
           error_text = left(p_error, 500), model = p_model
     where x.id = p_id;
  end if;
end;
$function$;

create or replace function public.ops_rec_claim()
returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare r ops.meeting_recordings; v jsonb;
begin
  update ops.meeting_recordings x set status = 'failed',
         error_text = coalesce(x.error_text, 'Transcribing was cut off three times - the recording may be too long')
   where x.status = 'transcribing' and x.claimed_at < now() - interval '15 minutes' and x.attempts >= 3;

  select * into r from ops.meeting_recordings x
   where (x.status = 'saved' or (x.status = 'transcribing' and x.claimed_at < now() - interval '15 minutes'))
     and x.attempts < 3 and x.parts > 0
   order by x.ended_at nulls last, x.id
   limit 1 for update skip locked;
  if r.id is null then return null; end if;

  update ops.meeting_recordings x set status = 'transcribing', attempts = x.attempts + 1, claimed_at = now(), error_text = null
   where x.id = r.id;

  select jsonb_build_object(
    'id', r.id, 'meeting_id', r.meeting_id, 'source', r.source, 'mime', r.mime, 'file_name', r.file_name,
    's3_prefix', r.s3_prefix, 'parts', r.parts, 'bytes', r.bytes, 'duration_seconds', r.duration_seconds,
    'attempt', r.attempts + 1, 'segs', r.segs, 'seg_tx', r.seg_tx,
    'kind', m.kind, 'meeting_date', m.meeting_date, 'start_time', m.start_time,
    'attendees', coalesce((select jsonb_agg(a.person order by a.id) from ops.attendees a where a.meeting_id = m.id), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('name', u.full_name,
                         'dept', coalesce(array_to_string(u.department, ', '), ''), 'title', coalesce(u.job_title, ''))
                         order by u.full_name)
                         from adm.users u where u.active and nullif(btrim(u.full_name), '') is not null), '[]'::jsonb))
    into v
    from ops.meetings m where m.id = r.meeting_id;
  return v;
end;
$function$;

drop function if exists public.ops_rec_get(bigint);
create function public.ops_rec_get(p_id bigint)
returns table(id bigint, meeting_id bigint, status text, transcript text, transcript_en text, summary text, suggestions jsonb,
              duration_seconds integer, started_at timestamptz, done_at timestamptz, source text, en_state text,
              s3_prefix text, parts integer, mime text, file_name text, segs jsonb)
language sql stable security definer set search_path to 'public'
as $function$
  select r.id, r.meeting_id, r.status, r.transcript, r.transcript_en, r.summary, r.suggestions,
         r.duration_seconds, r.started_at, r.done_at, r.source, r.en_state,
         r.s3_prefix, r.parts, r.mime, r.file_name, r.segs
    from ops.meeting_recordings r
   where r.id = p_id and coalesce(app.ws_can_see(r.meeting_id), false);
$function$;
revoke all on function public.ops_rec_get(bigint) from public, anon;
grant execute on function public.ops_rec_get(bigint) to authenticated;
