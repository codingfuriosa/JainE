-- 4 Dec 2026: JainE-Meetings live transcript, streamed. The recording device streams the microphone straight
-- to Gemini Live (translate), with a short-lived pass from the edge function meeting-live-token, and gets the
-- English about a second after the words. Each finished line is saved here (ops_rec_live_line) and everyone
-- in the meeting reads it with ops_rec_live, as the 20-second clips' lines (which remain the fallback).

-- May this person stream for this recording? (it is open, and they are the one recording it)
create or replace function public.ops_rec_live_ok(p_id bigint)
returns boolean
language sql stable security definer set search_path to 'public'
as $$
  select exists(select 1 from ops.meeting_recordings x
                 where x.id = p_id and x.status = 'recording'
                   and lower(x.created_by) = lower(app.current_user_email()));
$$;

-- One finished line from the stream: s = seconds into the recording, txt = as spoken, en = English.
create or replace function public.ops_rec_live_line(p_id bigint, p_s numeric, p_txt text, p_en text)
returns bigint
language plpgsql security definer set search_path to 'public'
as $$
declare r record; nid bigint;
begin
  select x.id, x.meeting_id into r from ops.meeting_recordings x
   where x.id = p_id and x.status = 'recording' and lower(x.created_by) = lower(app.current_user_email());
  if not found then raise exception 'This recording is not open'; end if;
  if coalesce(trim(p_en), '') = '' and coalesce(trim(p_txt), '') = '' then return null; end if;
  insert into ops.meeting_live_lines(recording_id, meeting_id, chunk, s, speaker, txt, en)
  values (p_id, r.meeting_id, 0, greatest(coalesce(p_s, 0), 0), 'stream',
          coalesce(nullif(trim(p_txt), ''), trim(p_en)), nullif(trim(p_en), ''))
  returning id into nid;
  return nid;
end;
$$;

-- Lines in the order they were said (streamed lines and clip lines alike).
create or replace function public.ops_rec_live(p_meeting bigint, p_after bigint default 0)
returns table(id bigint, recording_id bigint, chunk int, s numeric, speaker text, txt text, en text, rec_status text, rec_started timestamptz)
language sql stable security definer set search_path to 'public'
as $$
  select l.id, l.recording_id, l.chunk, l.s, l.speaker, l.txt, l.en, r.status, r.started_at
    from ops.meeting_live_lines l
    join ops.meeting_recordings r on r.id = l.recording_id
   where l.meeting_id = p_meeting and l.id > coalesce(p_after, 0)
     and r.status <> 'ready'   -- until the full transcript is ready
     and coalesce(app.ws_can_see(p_meeting), false)
   order by l.recording_id, l.s, l.id;
$$;

revoke all on function public.ops_rec_live_ok(bigint) from public, anon;
revoke all on function public.ops_rec_live_line(bigint, numeric, text, text) from public, anon;
grant execute on function public.ops_rec_live_ok(bigint) to authenticated;
grant execute on function public.ops_rec_live_line(bigint, numeric, text, text) to authenticated;
