-- JainE-Meetings recordings (3 Dec 2026): Hindi in Hindi letters.
-- Gemini wrote Hindi in Bengali letters in the 28 Nov meetings. meeting-transcribe { rescript: id } rewrites a kept
-- transcript's letters only (every line, time and speaker label unchanged) and saves it here; the text it replaces
-- is kept in ops.rec_tx_backup, so it can be put back.
create table if not exists ops.rec_tx_backup (
  id bigserial primary key,
  recording_id bigint not null,
  transcript text,
  why text,
  saved_at timestamptz not null default now()
);
alter table ops.rec_tx_backup enable row level security;
revoke all on ops.rec_tx_backup from public, anon, authenticated;

create or replace function public.ops_rec_set_script(p_id bigint, p_old text, p_new text)
returns boolean
language plpgsql security definer set search_path to 'public'
as $function$
begin
  -- only when the transcript is still the one that was rewritten (nothing changed it meanwhile)
  if p_new is null or btrim(p_new) = '' then return false; end if;
  insert into ops.rec_tx_backup(recording_id, transcript, why) values (p_id, p_old, 'before Hindi was put in Hindi letters');
  update ops.meeting_recordings set transcript = p_new where id = p_id and transcript = p_old;
  return found;
end;
$function$;
revoke all on function public.ops_rec_set_script(bigint, text, text) from public, anon, authenticated;
grant execute on function public.ops_rec_set_script(bigint, text, text) to service_role;
