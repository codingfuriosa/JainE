-- JainE-Meetings recordings (3 Dec 2026): both AIs hear the meeting and both write the analysis.
--
-- The owner's ask: "nothing shall be missed or dropped". Compared on the 28 Nov meetings, ChatGPT found many
-- more tasks (7 -> 21 in a 74-minute meeting) but Gemini kept sharper details (whose PC, which drive, which
-- invoices). So now, after Gemini's transcript is saved (status 'ready', as before):
--   1. ChatGPT hears the same sound itself (OpenAI speech-to-text) - a second transcript, transcript_gpt, with
--      times, kept to catch words the first one missed;
--   2. Gemini and ChatGPT each write the summary and suggestions from BOTH transcripts, side by side;
--   3. ChatGPT puts the two together - the same piece of work once, with every detail of both - and the
--      transcriber checks that every item of either is in the result, adding back any that is not.
-- Each step is a run of its own (a run has a few minutes): an_state 'hear' -> 'hearing' -> 'analyse' ->
-- 'analysing' -> 'done' ('failed' after three tries of a step, keeping what was there). While it is not
-- 'done' the page says the suggestions are being written, so nothing is reviewed against a list that is
-- about to change. an_note says what could not be done (e.g. a file too big for ChatGPT to hear).
--
-- ops_rec_an_queue (service_role): a recording's analysis (re)started - from the hearing, or straight to the
--   analysis when ChatGPT's hearing is already there.
-- ops_rec_claim_an / ops_rec_set_hear2 / ops_rec_set_an (service_role): the steps.
-- ops_rec_set_an keeps the speakers' names and anything already reviewed from a transcript line ('lt' keys);
--   it does not replace suggestions some of which were already added or skipped (it says so in an_note).
-- ops_rec_get / ops_rec_list: also an_state (and ops_rec_get transcript_gpt, an_note).

alter table ops.meeting_recordings
  add column if not exists transcript_gpt text,
  add column if not exists an_state text,
  add column if not exists an_tries int not null default 0,
  add column if not exists an_claimed_at timestamptz,
  add column if not exists an_note text;

create or replace function public.ops_rec_an_queue(p_id bigint, p_hear boolean default true)
returns void
language sql security definer set search_path to 'public'
as $function$
  update ops.meeting_recordings
     set an_state = case when p_hear then 'hear' else 'analyse' end, an_tries = 0, an_claimed_at = null, an_note = null,
         transcript_gpt = case when p_hear then null else transcript_gpt end
   where id = p_id and status = 'ready';
$function$;

create or replace function public.ops_rec_claim_an()
returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare r ops.meeting_recordings; v jsonb; nxt text;
begin
  -- a step cut off three times: the hearing is given up (the analysis goes on without it), the analysis fails
  update ops.meeting_recordings x set an_state = 'analyse', an_tries = 0, an_claimed_at = null,
         an_note = coalesce(x.an_note, 'ChatGPT could not hear the recording')
   where x.an_state = 'hearing' and x.an_claimed_at < now() - interval '15 minutes' and x.an_tries >= 3;
  update ops.meeting_recordings x set an_state = 'failed', an_note = coalesce(x.an_note, 'the analysis was cut off three times')
   where x.an_state = 'analysing' and x.an_claimed_at < now() - interval '15 minutes' and x.an_tries >= 3;

  select * into r from ops.meeting_recordings x
   where x.status = 'ready' and nullif(btrim(coalesce(x.transcript, '')), '') is not null
     and (x.an_state in ('hear', 'analyse')
          or (x.an_state in ('hearing', 'analysing') and x.an_claimed_at < now() - interval '15 minutes'))
     and x.an_tries < 3
   order by x.done_at nulls last, x.id
   limit 1 for update skip locked;
  if r.id is null then return null; end if;

  nxt := case when r.an_state in ('hear', 'hearing') then 'hearing' else 'analysing' end;
  update ops.meeting_recordings x set an_state = nxt, an_tries = x.an_tries + 1, an_claimed_at = now() where x.id = r.id;

  select jsonb_build_object(
    'id', r.id, 'meeting_id', r.meeting_id, 'step', nxt, 'attempt', r.an_tries + 1,
    'source', r.source, 'mime', r.mime, 'file_name', r.file_name, 's3_prefix', r.s3_prefix, 'parts', r.parts,
    'bytes', r.bytes, 'duration_seconds', r.duration_seconds, 'segs', r.segs,
    'transcript', r.transcript, 'transcript_gpt', r.transcript_gpt, 'languages', r.suggestions->>'languages',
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

-- ChatGPT's hearing written (p_text), or not possible (null, p_note says why): the analysis comes next either way.
create or replace function public.ops_rec_set_hear2(p_id bigint, p_text text, p_note text)
returns void
language sql security definer set search_path to 'public'
as $function$
  update ops.meeting_recordings x
     set transcript_gpt = nullif(btrim(coalesce(p_text, '')), ''),
         an_note = coalesce(p_note, x.an_note),
         an_state = 'analyse', an_tries = 0, an_claimed_at = null
   where x.id = p_id and x.an_state = 'hearing';
$function$;

-- The combined analysis (p_error null), or this try failed: tried again, 'failed' after three (keeping what was there).
create or replace function public.ops_rec_set_an(p_id bigint, p_summary text, p_suggestions jsonb, p_model text, p_note text, p_error text)
returns void
language plpgsql security definer set search_path to 'public'
as $function$
declare r ops.meeting_recordings; rv jsonb;
begin
  select * into r from ops.meeting_recordings x where x.id = p_id and x.an_state = 'analysing' for update;
  if r.id is null then return; end if;
  if p_error is not null then
    update ops.meeting_recordings x
       set an_state = case when x.an_tries >= 3 then 'failed' else 'analyse' end, an_claimed_at = null,
           an_note = left(p_error, 500)
     where x.id = p_id;
    return;
  end if;
  rv := coalesce(r.suggestions->'review', '{}'::jsonb);
  if exists (select 1 from jsonb_object_keys(rv) k where k ~ '^[tdn][0-9]+$') then
    update ops.meeting_recordings x set an_state = 'done',
           an_note = 'Not replaced: some suggestions were already added or skipped' where x.id = p_id;
    return;
  end if;
  update ops.meeting_recordings x
     set summary = p_summary,
         suggestions = p_suggestions
                       || jsonb_build_object('review', rv)
                       || case when r.suggestions ? 'speakers' then jsonb_build_object('speakers', r.suggestions->'speakers') else '{}'::jsonb end
                       || case when coalesce(r.suggestions->>'languages', '') <> '' then jsonb_build_object('languages', r.suggestions->>'languages') else '{}'::jsonb end,
         model = coalesce(p_model, x.model), an_state = 'done', an_note = p_note
   where x.id = p_id;
end;
$function$;

revoke all on function public.ops_rec_an_queue(bigint, boolean), public.ops_rec_claim_an(),
  public.ops_rec_set_hear2(bigint, text, text), public.ops_rec_set_an(bigint, text, jsonb, text, text, text) from public, anon, authenticated;
grant execute on function public.ops_rec_an_queue(bigint, boolean), public.ops_rec_claim_an(),
  public.ops_rec_set_hear2(bigint, text, text), public.ops_rec_set_an(bigint, text, jsonb, text, text, text) to service_role;

-- While the analysis is being written no suggestion is added or skipped (the page hides the list; this stops a
-- page opened before). A transcript line ('lt' keys) can still be made a task.
create or replace function public.ops_rec_mark(p_id bigint, p_key text, p_state text, p_ref bigint DEFAULT NULL::bigint, p_kind text DEFAULT NULL::text)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare v_meeting bigint; v jsonb; v_busy boolean;
begin
  select r.meeting_id, coalesce(r.an_state in ('hear', 'hearing', 'analyse', 'analysing'), false) into v_meeting, v_busy
    from ops.meeting_recordings r where r.id = p_id and r.status = 'ready';
  if v_meeting is null then raise exception 'That recording has no suggestions to review'; end if;
  if not coalesce(app.ws_can_edit(v_meeting), false) then
    raise exception 'Only the person who started this meeting (or its editor) can add these'; end if;
  if p_key !~ '^([tdn][0-9]{1,3}|lt[0-9]{1,4})$' then raise exception 'Unknown suggestion'; end if;
  if v_busy and p_key ~ '^[tdn]' then raise exception 'The suggestions are being written again - open the recording in a few minutes'; end if;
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

drop function if exists public.ops_rec_get(bigint);
create function public.ops_rec_get(p_id bigint)
returns table(id bigint, meeting_id bigint, status text, transcript text, transcript_en text, summary text, suggestions jsonb,
              duration_seconds integer, started_at timestamptz, done_at timestamptz, source text, en_state text,
              s3_prefix text, parts integer, mime text, file_name text, segs jsonb,
              transcript_gpt text, an_state text, an_note text, model text)
language sql stable security definer set search_path to 'public'
as $function$
  select r.id, r.meeting_id, r.status, r.transcript, r.transcript_en, r.summary, r.suggestions,
         r.duration_seconds, r.started_at, r.done_at, r.source, r.en_state,
         r.s3_prefix, r.parts, r.mime, r.file_name, r.segs,
         r.transcript_gpt, r.an_state, r.an_note, r.model
    from ops.meeting_recordings r
   where r.id = p_id and coalesce(app.ws_can_see(r.meeting_id), false);
$function$;
revoke all on function public.ops_rec_get(bigint) from public, anon;
grant execute on function public.ops_rec_get(bigint) to authenticated;

drop function if exists public.ops_rec_list(bigint);
create function public.ops_rec_list(p_meeting bigint)
returns table(id bigint, source text, status text, file_name text, parts integer, bytes bigint, started_at timestamptz,
              ended_at timestamptz, duration_seconds integer, created_by text, error_text text, n_tasks integer,
              attempts integer, n_left integer, an_state text)
language sql stable security definer set search_path to 'public'
as $function$
  select r.id, r.source, r.status, r.file_name, r.parts, r.bytes, r.started_at, r.ended_at,
         r.duration_seconds, r.created_by, r.error_text,
         coalesce(jsonb_array_length(case when jsonb_typeof(r.suggestions->'tasks') = 'array' then r.suggestions->'tasks' end), 0),
         r.attempts,
         (select count(*)::int from (
             select 't' || (o - 1) k from jsonb_array_elements(case when jsonb_typeof(r.suggestions->'tasks') = 'array' then r.suggestions->'tasks' else '[]'::jsonb end) with ordinality x(e, o)
             union all
             select 'd' || (o - 1) from jsonb_array_elements(case when jsonb_typeof(r.suggestions->'todos') = 'array' then r.suggestions->'todos' else '[]'::jsonb end) with ordinality x(e, o)
             union all
             select 'n' || (o - 1) from jsonb_array_elements(case when jsonb_typeof(r.suggestions->'notes') = 'array' then r.suggestions->'notes' else '[]'::jsonb end) with ordinality x(e, o)
           ) s where not coalesce(r.suggestions->'review', '{}'::jsonb) ? s.k),
         r.an_state
    from ops.meeting_recordings r
   where r.meeting_id = p_meeting and coalesce(app.ws_can_see(p_meeting), false)
   order by r.started_at desc;
$function$;
revoke all on function public.ops_rec_list(bigint) from public, anon;
grant execute on function public.ops_rec_list(bigint) to authenticated;
