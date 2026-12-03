-- 2 Dec 2026 (Ayush): the booking's own page (replaces the popup), its Booking Form + Cost Sheet, and the LIVE Invoice
-- Processing step of the CP bill, the Executive 50% bill and the Executive Full bill.
-- Applied by one-time cron cpm_billpage_once 20:10 IST 2 Dec (no DDL in office hours).

-- every bill a payout points at (its Doc ID = JainE id of the "New Bill Recording" case): where it is in Invoice Processing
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
           'at', c.updated_at)), '{}'::jsonb)
    from acc.flow_cases c
   where cpm.can() and c.title ilike '%bill record%'
     and c.jaine_id::text in (select po.doc_id from cpm.payouts po where po.doc_id is not null)
$f$;
revoke all on function cpm.bill_steps() from public, anon;
grant execute on function cpm.bill_steps() to authenticated;

-- the booking's Booking Form flow case: its own (form_case), else the form for the same project + flat + customer.
-- Gives the files (booking form, cost sheet), and what the form says against what the Booking Log has now.
create or replace function cpm.booking_form(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare bk cpm.bookings; r record;
begin
  if not cpm.can() then raise exception 'not allowed'; end if;
  select * into bk from cpm.bookings where id = p_id;
  if bk.id is null then return null; end if;
  select c.id, c.case_no, c.created_at, c.trigger_details, a.result into r
    from acc.flow_cases c join acc.booking_audits a on a.case_id = c.id
   where c.title ilike '%booking form%'
     and ((bk.form_case is not null and c.case_no = bk.form_case)
       or (bk.form_case is null and bk.flat is not null
           and cpm.project_of(a.result->'fields'->'project_name'->>'value') = bk.project
           and upper(regexp_replace(bk.flat, '^.*-', '')) = upper(trim(coalesce(a.result->'fields'->'flat'->>'value', '')))
           and extensions.similarity(lower(coalesce(a.result->'fields'->'customer_name'->>'value', '')), lower(split_part(bk.client_name, '|', 1))) >= 0.3))
   order by c.created_at desc limit 1;
  if r.id is null then return jsonb_build_object('found', false); end if;
  return jsonb_build_object(
    'found', true,
    'case_no', r.case_no,
    'case_id', r.id,
    'submitted', (r.created_at at time zone 'Asia/Kolkata')::date,
    'files', (select coalesce(jsonb_agg(e->>'value'), '[]'::jsonb) from jsonb_array_elements(case when jsonb_typeof(r.trigger_details) = 'array' then r.trigger_details else '[]'::jsonb end) e
               where e->>'value' like 's3:%'),
    'docs', coalesce(r.result->'read'->'documents_seen', '[]'::jsonb),   -- each part of the upload and its pages, in order (to open only the form + cost sheet)
    'customer', r.result->'fields'->'customer_name'->>'value',
    'booking_date', r.result->'fields'->'booking_date'->>'value',
    'agent', r.result->'fields'->'booking_agent'->>'value',
    'flat', concat_ws(' ', r.result->'fields'->'block'->>'value', r.result->'fields'->'flat'->>'value'),
    'area', r.result->'fields'->'area_sqft'->>'value',
    'parking', r.result->>'parking_value',
    'consideration', (select (li->>'amount')::numeric from jsonb_array_elements(coalesce(r.result->'cost_sheets', '[]'::jsonb)) cs, jsonb_array_elements(coalesce(cs->'line_items', '[]'::jsonb)) li
                       where li->>'kind' = 'SUBTOTAL' and li->>'label' ~* 'total flat value' limit 1));
end $f$;
revoke all on function cpm.booking_form(uuid) from public, anon;
grant execute on function cpm.booking_form(uuid) to authenticated;
