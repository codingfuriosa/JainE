-- 4 Dec 2026: JainE-Meetings live transcript.
-- While a meeting is being recorded, the recording device sends a short clip about every 20 seconds to the
-- meeting-live edge function; Gemini writes its lines (as spoken, and in English) and they are kept here.
-- Everyone who can see the meeting reads them with ops_rec_live while it goes on. The full transcript
-- (speakers, sessions, suggestions) is still written from the whole recording after Stop, as before.

create table if not exists ops.meeting_live_lines (
  id           bigserial primary key,
  recording_id bigint not null references ops.meeting_recordings(id) on delete cascade,
  meeting_id   bigint not null,
  chunk        int    not null,             -- the clip's number, 1, 2, ...
  s            numeric not null default 0,  -- seconds into the recording where the line starts
  speaker      text,
  txt          text not null,               -- as spoken (Hindi in Devanagari)
  en           text,                        -- in English
  created_at   timestamptz not null default now()
);
create index if not exists meeting_live_lines_meeting on ops.meeting_live_lines(meeting_id, id);
create index if not exists meeting_live_lines_rec on ops.meeting_live_lines(recording_id, chunk);
alter table ops.meeting_live_lines enable row level security;   -- read and written only through the functions below

-- Lines of one clip, from the edge function acting as the person recording (their own login).
create or replace function public.ops_rec_live_add(p_id bigint, p_chunk int, p_lines jsonb)
returns int
language plpgsql security definer set search_path to 'public'
as $$
declare r record; n int;
begin
  select x.id, x.meeting_id into r from ops.meeting_recordings x
   where x.id = p_id and x.status = 'recording' and lower(x.created_by) = lower(app.current_user_email());
  if not found then raise exception 'This recording is not open'; end if;
  delete from ops.meeting_live_lines where recording_id = p_id and chunk = p_chunk;   -- a clip sent again
  insert into ops.meeting_live_lines(recording_id, meeting_id, chunk, s, speaker, txt, en)
  select p_id, r.meeting_id, p_chunk, coalesce((e->>'s')::numeric, 0), nullif(trim(e->>'speaker'), ''),
         trim(e->>'text'), nullif(trim(e->>'en'), '')
    from jsonb_array_elements(case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end) e
   where coalesce(trim(e->>'text'), '') <> '';
  get diagnostics n = row_count;
  return n;
end;
$$;

-- The live lines of a meeting's recordings not yet fully transcribed (status not 'ready'), after line p_after.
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
   order by l.recording_id, l.chunk, l.s, l.id;
$$;

revoke all on function public.ops_rec_live_add(bigint, int, jsonb) from public, anon;
revoke all on function public.ops_rec_live(bigint, bigint) from public, anon;
grant execute on function public.ops_rec_live_add(bigint, int, jsonb) to authenticated;
grant execute on function public.ops_rec_live(bigint, bigint) to authenticated;
