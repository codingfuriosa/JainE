-- JainE-Meetings recordings (1 Dec 2026): a long recording's English copy is written in a run of its own.
--
-- One run of meeting-transcribe has a few minutes. A 74-minute meeting with a time on every line (20261201,
-- sessions) plus a full English copy did not fit: it was cut off twice. Now a recording over 25 minutes is
-- transcribed without the English copy - the transcript, summary and suggestions are saved and usable at
-- once - and the English copy is queued (en_state 'pending') for the next run, which writes it from the
-- transcript text alone (no sound). en_state: null (not needed, or written with the transcript), 'pending',
-- 'working', 'done', 'failed' (three tries; the transcript as spoken still shows).
--
-- Also: ops_rec_get now returns source (recorded / uploaded) and en_state. The page splits a transcript into
-- sessions only for a recording made in the meeting, and asked r.source - which ops_rec_get did not return,
-- so no recording showed sessions.

alter table ops.meeting_recordings
  add column if not exists en_state text,
  add column if not exists en_tries int not null default 0,
  add column if not exists en_claimed_at timestamptz;

-- The English copy is queued (p_need) or not needed; a new transcription always resets it.
create or replace function public.ops_rec_en_queue(p_id bigint, p_need boolean)
returns void
language sql security definer set search_path to 'public'
as $function$
  update ops.meeting_recordings set en_state = case when p_need then 'pending' end, en_tries = 0, en_claimed_at = null
   where id = p_id;
$function$;

-- The next recording waiting for its English copy (or one whose run was cut off 15 minutes ago).
create or replace function public.ops_rec_claim_en()
returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare r ops.meeting_recordings; v jsonb;
begin
  update ops.meeting_recordings x set en_state = 'failed'
   where x.en_state = 'working' and x.en_claimed_at < now() - interval '15 minutes' and x.en_tries >= 3;
  select * into r from ops.meeting_recordings x
   where x.status = 'ready' and nullif(btrim(coalesce(x.transcript, '')), '') is not null
     and (x.en_state = 'pending' or (x.en_state = 'working' and x.en_claimed_at < now() - interval '15 minutes'))
     and x.en_tries < 3
   order by x.done_at nulls last, x.id
   limit 1 for update skip locked;
  if r.id is null then return null; end if;
  update ops.meeting_recordings x set en_state = 'working', en_tries = x.en_tries + 1, en_claimed_at = now() where x.id = r.id;
  select jsonb_build_object(
    'id', r.id, 'meeting_id', r.meeting_id, 'transcript', r.transcript, 'attempt', r.en_tries + 1,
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

-- The English copy written (p_en), or this try failed (null): tried again later, 'failed' after three.
create or replace function public.ops_rec_set_en(p_id bigint, p_en text)
returns void
language sql security definer set search_path to 'public'
as $function$
  update ops.meeting_recordings x
     set transcript_en = case when nullif(btrim(coalesce(p_en, '')), '') is not null then p_en else x.transcript_en end,
         en_state = case when nullif(btrim(coalesce(p_en, '')), '') is not null then 'done'
                         when x.en_tries >= 3 then 'failed' else 'pending' end
   where x.id = p_id and x.en_state = 'working';
$function$;

revoke all on function public.ops_rec_en_queue(bigint, boolean) from public, anon, authenticated;
revoke all on function public.ops_rec_claim_en() from public, anon, authenticated;
revoke all on function public.ops_rec_set_en(bigint, text) from public, anon, authenticated;
grant execute on function public.ops_rec_en_queue(bigint, boolean) to service_role;
grant execute on function public.ops_rec_claim_en() to service_role;
grant execute on function public.ops_rec_set_en(bigint, text) to service_role;

drop function if exists public.ops_rec_get(bigint);
create function public.ops_rec_get(p_id bigint)
returns table(id bigint, meeting_id bigint, status text, transcript text, transcript_en text, summary text, suggestions jsonb,
              duration_seconds integer, started_at timestamptz, done_at timestamptz, source text, en_state text)
language sql stable security definer set search_path to 'public'
as $function$
  select r.id, r.meeting_id, r.status, r.transcript, r.transcript_en, r.summary, r.suggestions,
         r.duration_seconds, r.started_at, r.done_at, r.source, r.en_state
    from ops.meeting_recordings r
   where r.id = p_id and coalesce(app.ws_can_see(r.meeting_id), false);
$function$;
revoke all on function public.ops_rec_get(bigint) from public, anon;
grant execute on function public.ops_rec_get(bigint) to authenticated;
