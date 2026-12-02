-- Transcription, phase 2. The text columns (transcript, transcript_turns, transcript_lang,
-- transcribed_at, transcript_error, transcript_tries) were already created with the table; these
-- are what the LIST needs, so that showing 1,500 calls does not mean dragging 1,500 transcripts
-- across the wire to draw a table.
alter table postsales.agent_calls
  add column if not exists transcript_summary text;

-- A flag the list can select instead of the transcript itself. Generated, so it cannot drift out
-- of step with the column it describes.
alter table postsales.agent_calls
  add column if not exists has_transcript boolean
  generated always as (transcript is not null) stored;

-- The queue: answered, long enough to hold a conversation, audio safely ours, not yet done, not
-- yet given up on. Partial, so it stays small however many calls accumulate.
create index if not exists agent_calls_to_transcribe_idx
  on postsales.agent_calls (start_time desc)
  where transcript is null and storage_path is not null and answered and transcript_tries < 3;

comment on column postsales.agent_calls.transcript_summary is
  'One or two lines from Gemini - what the call was about. Shown under the number in the list.';
