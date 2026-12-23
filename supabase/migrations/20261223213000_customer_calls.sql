-- CUSTOMER 360 SHOWS CUSTOMER CALLS ONLY (23 Dec 2026). "Remove all internal calls." Who was on a call is worked out
-- already (agent_calls.party / is_internal) but those two columns are not readable from the page: they belong to Call
-- Intelligence. This gives the people who may hear recordings (postsales.can_see_calls) the calls that are confirmed as
-- a customer's, and nothing about the rest. A call not yet worked out is left out until it is.
-- Applied by the one-time pg_cron job c360_calls_ddl_2312 at 20:06 IST 23 Dec 2026 (no DDL in office hours).

create or replace function postsales.customer_calls(p_since timestamptz)
returns table(call_id text, start_time timestamptz, answered boolean, inbound boolean, duration_sec integer, number text, phone_e164 text,
              phonebook_name text, agent_name text, storage_path text, customer_id bigint, has_transcript boolean, transcript_summary text)
language sql stable security definer set search_path to '' as $f$
  select c.call_id, c.start_time, c.answered, c.inbound, c.duration_sec, c.number, c.phone_e164, c.phonebook_name, c.agent_name,
         c.storage_path, c.customer_id, c.has_transcript, c.transcript_summary
    from postsales.agent_calls c
   where postsales.can_see_calls() and c.start_time >= p_since and c.party = 'customer' and c.is_internal is not true
   order by c.start_time desc, c.call_id
$f$;
revoke all on function postsales.customer_calls(timestamptz) from public, anon;
grant execute on function postsales.customer_calls(timestamptz) to authenticated, service_role;
notify pgrst, 'reload schema';
