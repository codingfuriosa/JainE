-- CALL INTELLIGENCE IS FOR TWO PEOPLE (7 Dec 2026, sir: "this will be a separate tab visible to only Prerna and
-- the Administrator account"). Who each caller is, which numbers are the organisation's own, and the changes a
-- person makes to either, are now readable and writable only by them - in the database, not just on the page.
--
--  * postsales.can_see_call_intel() - the two addresses. Keep it the same as CALL_INTEL_PEOPLE in
--    src/core/29c-post-sales-call-intel.js.
--  * The columns the identification added to postsales.agent_calls (is_internal, party, unit_id, contact_name,
--    identity_*, ...) are NOT granted to ordinary signed-in users any more. Everyone who could read calls before
--    still reads exactly what they read before - every column Call Recordings uses is granted by name - and the
--    new ones come only through call_intel_rows(), which answers the two people and nobody else.
--  * The five things a person can do in Call Intelligence (mark a number ours / not ours, link a call to a
--    customer, set the kind of caller, search buyers) now ask can_see_call_intel(), not can_see_calls().
--  NO TICKETS are created anywhere in this change.

create or replace function postsales.can_see_call_intel() returns boolean
language sql stable security definer set search_path to '' as $$
  select lower(coalesce(app.current_user_email(), '')) = any (array[
    'businessanalyst@thejaingroup.com',
    'ayushruia1@gmail.com'])
$$;
revoke all on function postsales.can_see_call_intel() from public, anon;
grant execute on function postsales.can_see_call_intel() to authenticated;

-- the old columns stay readable by name; the identification columns are left out on purpose
revoke select on postsales.agent_calls from authenticated;
grant select (call_id, start_time, answered, inbound, duration_sec, ring_duration_sec, number, phone_e164,
              phonebook_name, agent_user_id, agent_name, agent_phone, agent_email, rec_url, storage_path, rec_bytes,
              mirrored_at, mirror_error, mirror_tries, transcript, transcript_turns, transcript_lang, transcribed_at,
              transcript_error, transcript_tries, customer_id, fq_created_at, first_seen_at, updated_at,
              transcript_summary, has_transcript)
  on postsales.agent_calls to authenticated;

create or replace function postsales.call_intel_rows(p_since timestamptz)
returns table (call_id text, start_time timestamptz, answered boolean, inbound boolean, duration_sec integer,
               number text, phone_e164 text, phonebook_name text, agent_name text, agent_email text,
               storage_path text, rec_bytes bigint, mirror_error text, customer_id bigint, has_transcript boolean,
               transcript_summary text, transcript_lang text, is_internal boolean, internal_label text, party text,
               party_reason text, unit_id bigint, contact_name text, identity_method text, identity_confidence text,
               identity_reason text, identity_candidates jsonb)
language sql stable security definer set search_path to '' as $$
  select c.call_id, c.start_time, c.answered, c.inbound, c.duration_sec, c.number, c.phone_e164, c.phonebook_name,
         c.agent_name, c.agent_email, c.storage_path, c.rec_bytes, c.mirror_error, c.customer_id, c.has_transcript,
         c.transcript_summary, c.transcript_lang, c.is_internal, c.internal_label, c.party, c.party_reason, c.unit_id,
         c.contact_name, c.identity_method, c.identity_confidence, c.identity_reason, c.identity_candidates
    from postsales.agent_calls c
   where postsales.can_see_call_intel() and c.start_time >= p_since
   order by c.start_time desc, c.call_id
$$;
revoke all on function postsales.call_intel_rows(timestamptz) from public, anon;
grant execute on function postsales.call_intel_rows(timestamptz) to authenticated;

-- the two lists of numbers
drop policy if exists internal_numbers_read on postsales.internal_numbers;
create policy internal_numbers_read on postsales.internal_numbers for select to authenticated using (postsales.can_see_call_intel());
drop policy if exists not_internal_read on postsales.not_internal_numbers;
create policy not_internal_read on postsales.not_internal_numbers for select to authenticated using (postsales.can_see_call_intel());

-- what a person can do: same bodies as before, the check is the only change
create or replace function postsales.mark_internal(p_number text, p_label text)
returns integer language plpgsql security definer set search_path to '' as $$
declare l10 text := postsales.last10(p_number); n integer;
begin
  if not postsales.can_see_call_intel() then raise exception 'not allowed'; end if;
  if length(l10) <> 10 then raise exception 'that is not a 10-digit number'; end if;
  delete from postsales.not_internal_numbers where last10 = l10;
  insert into postsales.internal_numbers (last10, label, kind, source, added_by)
    values (l10, coalesce(nullif(btrim(p_label), ''), 'Marked internal'), 'staff', 'marked in Call Intelligence', lower(app.current_user_email()))
    on conflict (last10) do update set label = excluded.label;
  update postsales.agent_calls set is_internal = false where postsales.last10(coalesce(phone_e164, number)) = l10;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function postsales.unmark_internal(p_number text)
returns integer language plpgsql security definer set search_path to '' as $$
declare l10 text := postsales.last10(p_number); n integer;
begin
  if not postsales.can_see_call_intel() then raise exception 'not allowed'; end if;
  insert into postsales.not_internal_numbers (last10, decided_by) values (l10, lower(app.current_user_email()))
    on conflict (last10) do update set decided_by = excluded.decided_by, decided_at = now();
  delete from postsales.internal_numbers where last10 = l10;
  update postsales.agent_calls set party = null, identity_method = null
   where postsales.last10(coalesce(phone_e164, number)) = l10 and coalesce(identity_method, '') <> 'manual' and is_internal;
  update postsales.agent_calls set is_internal = false where postsales.last10(coalesce(phone_e164, number)) = l10;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function postsales.link_call_buyer(p_call_id text, p_unit_id bigint, p_customer_id bigint, p_name text)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not postsales.can_see_call_intel() then raise exception 'not allowed'; end if;
  update postsales.agent_calls set
    party = 'customer', unit_id = p_unit_id, customer_id = coalesce(p_customer_id, customer_id),
    contact_name = nullif(btrim(p_name), ''), identity_method = 'manual', identity_confidence = 'high',
    identity_reason = 'Confirmed by ' || coalesce(lower(app.current_user_email()), 'staff'), identified_at = now()
   where call_id = p_call_id;
end $$;

create or replace function postsales.set_call_party(p_call_id text, p_party text)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not postsales.can_see_call_intel() then raise exception 'not allowed'; end if;
  if p_party is not null and p_party not in ('customer','staff','vendor','prospect','other') then raise exception 'unknown party'; end if;
  update postsales.agent_calls set party = p_party, party_reason = 'Set by ' || coalesce(lower(app.current_user_email()), 'staff'),
         identity_method = case when p_party is null then null else 'manual' end,
         identity_confidence = case when p_party is null then null else 'high' end
   where call_id = p_call_id;
end $$;

create or replace function postsales.search_buyers(p_q text)
returns table (unit_id bigint, customer_id bigint, contact_name text, project text, tower text, unit_code text, phone_tail text)
language sql stable security definer set search_path to '' as $$
  select u.id, u.customer_id, fc.contact_name, p.name, u.tower, u.unit_code, right(postsales.last10(fc.contact_phone), 4)
    from cust.farvision_contacts fc
    join cust.units u on u.id = fc.unit_id and u.deleted_at is null
    left join cust.projects p on p.id = u.project_id
   where postsales.can_see_call_intel()
     and fc.deleted_at is null and coalesce(fc.is_current, false)
     and length(btrim(coalesce(p_q, ''))) >= 3
     and ( fc.contact_name ilike '%' || replace(replace(btrim(p_q), '%', ''), '_', '') || '%'
        or fc.co_applicant_name ilike '%' || replace(replace(btrim(p_q), '%', ''), '_', '') || '%'
        or (length(regexp_replace(p_q, '[^0-9]', '', 'g')) >= 4
            and postsales.last10(fc.contact_phone) like '%' || regexp_replace(p_q, '[^0-9]', '', 'g') || '%')
        or lower(u.unit_code) = lower(btrim(p_q)) )
   order by fc.contact_name, u.unit_code
   limit 20
$$;
