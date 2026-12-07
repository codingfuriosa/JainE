-- 7 Dec 2026 (Ayush): Booking Monitoring - a bill's Doc ID links to its Invoice Processing page and a document button opens the bill itself.
-- cpm.bill_steps() now also returns the bill's attachment ('file', the s3 path kept on the Bill Recording case as its "Attachment").
-- Applied by one-time cron cpm_billfile_once 20:10 IST 7 Dec (no DDL in office hours).
create or replace function cpm.bill_steps()
returns jsonb language sql stable security definer set search_path to '' as $f$
  select coalesce(jsonb_object_agg(c.jaine_id::text, jsonb_build_object(
           'case_id', c.id,
           'entered', (c.created_at at time zone 'Asia/Kolkata')::date,
           'status', c.status,
           'seq', c.current_step,
           'no', coalesce(array_position(c.route_seqs, c.current_step), c.current_step),
           'of', coalesce(array_length(c.route_seqs, 1), (select count(*) from acc.flow_steps s where s.flow_id = c.flow_id)),
           'title', (select s.title from acc.flow_steps s where s.flow_id = c.flow_id and s.seq = c.current_step),
           'at', c.updated_at,
           'file', (select d->>'value' from jsonb_array_elements(case when jsonb_typeof(c.trigger_details) = 'array' then c.trigger_details else '[]'::jsonb end) d
                     where d->>'label' = 'Attachment' and coalesce(d->>'value', '') <> '' limit 1))), '{}'::jsonb)
    from acc.flow_cases c
   where cpm.can() and c.title ilike '%bill record%'
     and c.jaine_id::text in (select po.doc_id from cpm.payouts po where po.doc_id is not null)
$f$;
revoke all on function cpm.bill_steps() from public, anon;
grant execute on function cpm.bill_steps() to authenticated;
