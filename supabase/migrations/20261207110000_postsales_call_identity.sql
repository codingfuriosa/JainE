-- POST SALES CALLS: WHO IS ON THE LINE (7 Dec 2026).
-- Sir: filter out the organisation's own numbers so the Call Recordings tab holds real customer calls,
-- and identify the customer behind each call, with the logic explained.
--
-- THE LOGIC, in the order it is applied. Each step only runs if the one before did not settle it, and
-- every call records HOW it was settled (identity_method), HOW SURE we are (identity_confidence) and a
-- sentence saying why (identity_reason), so nobody has to trust the result blindly.
--   1. The organisation's own numbers (postsales.internal_numbers, from the directory sir supplied):
--      is_internal = true, party = 'staff'. Matched on the last ten digits.
--   2. Phone number against every record we hold of a buyer: Farvision contacts (the master list - 979
--      distinct numbers, one current contact per flat), portal customers (353, a small subset of the
--      buyers), and booking applicants. One person behind the number -> identified, high confidence
--      ('medium' if only an older Farvision record has it). Several different people (a shared family
--      number, a broker listed on many flats) -> NOT guessed; the candidates are stored for step 3.
--   3. What was said (done by the transcribe function, not here): the AI reads the transcript, says
--      whether the caller is a customer / colleague / vendor-or-banker / prospect / other, and pulls out
--      the name, project and flat the caller gave. postsales.match_buyer() scores those against the
--      buyers (name similarity + flat + project). Only a strong, unambiguous score links the call; the
--      rest become suggestions for a person to confirm.
--   4. A person can always decide (identity_method = 'manual'); nothing overwrites that.
-- A call is hidden from the default list ONLY when we are positive it is not a customer call (step 1, or
-- step 3 saying staff / vendor / prospect / other). Anything unknown stays visible.

alter table postsales.agent_calls
  add column if not exists is_internal boolean not null default false,
  add column if not exists internal_label text,
  add column if not exists party text check (party in ('customer','staff','vendor','prospect','other')),
  add column if not exists party_reason text,
  add column if not exists unit_id bigint,
  add column if not exists contact_name text,
  add column if not exists identity_method text check (identity_method in ('phone','conversation','manual')),
  add column if not exists identity_confidence text check (identity_confidence in ('high','medium','low')),
  add column if not exists identity_reason text,
  add column if not exists identity_candidates jsonb,
  add column if not exists identified_at timestamptz,
  add column if not exists identity_error text,
  add column if not exists identity_tries integer not null default 0;
create index if not exists agent_calls_internal on postsales.agent_calls (is_internal);

-- ---------------------------------------------------------------- small helpers
create or replace function postsales.last10(p text) returns text
language sql immutable as $$ select right(regexp_replace(coalesce(p,''),'[^0-9]','','g'),10) $$;

-- a name with the titles and punctuation taken off, so "MR. SANTOSH KUMAR MISRA" and "Santosh Misra" compare
create or replace function postsales.norm_name(p text) returns text
language sql immutable as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(lower(coalesce(p,'')),
    '\m(mr|mrs|ms|miss|dr|smt|shri|sri|shrimati|late|m/s|md|mohd|mohammad|mohammed)\M', ' ', 'g'),
    '[^a-z ]', ' ', 'g'), '\s+', ' ', 'g'))
$$;

-- every word of the shorter name (at least two words) appears in the longer one
create or replace function postsales.tokens_in(a text, b text) returns boolean
language sql immutable as $$
  with ta as (select array(select t from unnest(string_to_array(postsales.norm_name(a),' ')) t where length(t) >= 3) as x),
       tb as (select array(select t from unnest(string_to_array(postsales.norm_name(b),' ')) t where length(t) >= 3) as x)
  select case when cardinality(ta.x) = 0 or cardinality(tb.x) = 0 then false
              when cardinality(ta.x) <= cardinality(tb.x) then cardinality(ta.x) >= 2 and ta.x <@ tb.x
              else cardinality(tb.x) >= 2 and tb.x <@ ta.x end
    from ta, tb
$$;

-- 0..1: how likely two spellings are the same person
create or replace function postsales.name_score(a text, b text) returns numeric
language sql immutable as $$
  select case when postsales.norm_name(a) = '' or postsales.norm_name(b) = '' then 0::numeric
              else greatest(extensions.similarity(postsales.norm_name(a), postsales.norm_name(b))::numeric,
                            case when postsales.tokens_in(a, b) then 0.85 else 0 end) end
$$;

-- ---------------------------------------------------------------- step 2: the phone number
create or replace function postsales.buyer_candidates(p_l10 text)
returns table (unit_id bigint, customer_id bigint, contact_name text, project text, tower text, unit_code text, source text, is_current boolean)
language sql stable security definer set search_path to '' as $$
  select fc.unit_id, u.customer_id, fc.contact_name, p.name, u.tower, u.unit_code, 'Farvision contact'::text, coalesce(fc.is_current, false)
    from cust.farvision_contacts fc
    join cust.units u on u.id = fc.unit_id and u.deleted_at is null
    left join cust.projects p on p.id = u.project_id
   where fc.deleted_at is null and postsales.last10(fc.contact_phone) = p_l10
  union all
  select u.id, c.id, c.full_name, p.name, u.tower, u.unit_code, 'portal customer'::text, true
    from cust.customers c
    left join cust.units u on u.customer_id = c.id and u.deleted_at is null
    left join cust.projects p on p.id = u.project_id
   where c.deleted_at is null and postsales.last10(c.phone) = p_l10
  union all
  select u.id, u.customer_id, ba.full_name, p.name, u.tower, u.unit_code, 'booking applicant'::text, true
    from postsales.booking_applicants ba
    join postsales.bookings b on b.id = ba.booking_id
    left join cust.units u on u.booking_no = b.booking_no and u.deleted_at is null
    left join cust.projects p on p.id = u.project_id
   where postsales.last10(ba.mobile) = p_l10
$$;
revoke all on function postsales.buyer_candidates(text) from public, anon, authenticated;
grant execute on function postsales.buyer_candidates(text) to service_role;

create or replace function postsales.identify_by_phone(p_l10 text)
returns table (outcome text, unit_id bigint, customer_id bigint, contact_name text, confidence text, reason text, candidates jsonb)
language plpgsql stable security definer set search_path to '' as $$
declare
  v_cur boolean; v_anchor text; v_other int; v_units bigint[]; v_custs bigint[]; v_srcs text; v_cands jsonb;
  v_where text; v_names text;
begin
  if length(coalesce(p_l10,'')) <> 10 then
    return query select 'none'::text, null::bigint, null::bigint, null::text, null::text, null::text, null::jsonb; return;
  end if;
  select bool_or(b.is_current) into v_cur from postsales.buyer_candidates(p_l10) b;
  if v_cur is null then
    return query select 'none'::text, null::bigint, null::bigint, null::text, null::text, null::text, null::jsonb; return;
  end if;
  -- the records in play: today's contacts if the number has any, otherwise the older ones
  select b.contact_name into v_anchor
    from postsales.buyer_candidates(p_l10) b where (not v_cur) or b.is_current
   group by b.contact_name order by count(*) desc, b.contact_name limit 1;
  select count(*) filter (where postsales.name_score(b.contact_name, v_anchor) < 0.6),
         array_agg(distinct b.unit_id) filter (where b.unit_id is not null),
         array_agg(distinct b.customer_id) filter (where b.customer_id is not null),
         string_agg(distinct b.source, ' + ')
    into v_other, v_units, v_custs, v_srcs
    from postsales.buyer_candidates(p_l10) b where (not v_cur) or b.is_current;
  select jsonb_agg(jsonb_build_object('unit_id', d.unit_id, 'customer_id', d.customer_id, 'name', d.contact_name,
                                      'project', d.project, 'tower', d.tower, 'unit', d.unit_code, 'source', d.source))
    into v_cands
    from (select distinct on (b.unit_id, b.contact_name) b.* from postsales.buyer_candidates(p_l10) b
           where (not v_cur) or b.is_current) d;
  if v_other = 0 then
    if cardinality(v_units) = 1 then
      select d.project || ' · ' || coalesce(d.tower,'') || ' ' || coalesce(d.unit_code,'') into v_where
        from postsales.buyer_candidates(p_l10) d where d.unit_id = v_units[1] limit 1;
    end if;
    return query select 'single'::text,
      case when cardinality(v_units) = 1 then v_units[1] end,
      case when cardinality(v_custs) = 1 then v_custs[1] end,
      v_anchor,
      case when v_cur then 'high' else 'medium' end,
      'Number is on record (' || v_srcs || ') for ' || v_anchor
        || case when v_where is not null then ' - ' || btrim(v_where)
                when cardinality(v_units) > 1 then ' - ' || cardinality(v_units) || ' flats'
                else '' end
        || case when v_cur then '' else '. Only an older Farvision record has it.' end,
      v_cands;
  else
    select string_agg(distinct d.contact_name, ' / ') into v_names
      from postsales.buyer_candidates(p_l10) d where (not v_cur) or d.is_current;
    return query select 'multiple'::text, null::bigint, null::bigint, null::text, null::text,
      'Number is on record for more than one person (' || v_names || ') - settled by what was said on the call.', v_cands;
  end if;
end $$;
revoke all on function postsales.identify_by_phone(text) from public, anon, authenticated;
grant execute on function postsales.identify_by_phone(text) to service_role;

-- ---------------------------------------------------------------- step 3's search: name + project + flat -> buyers
-- ns is the name score on its own (0..1): an exact full name is 1.00, and the decision in identify.ts uses it.
drop function if exists postsales.match_buyer(text, text, text);
create or replace function postsales.match_buyer(p_name text, p_project text, p_unit text)
returns table (unit_id bigint, customer_id bigint, contact_name text, project text, tower text, unit_code text, score numeric, why text, ns numeric)
language sql stable security definer set search_path to '' as $$
  with c as (
    select fc.unit_id, u.customer_id, fc.contact_name, fc.co_applicant_name, p.name as project, u.tower, u.unit_code
      from cust.farvision_contacts fc
      join cust.units u on u.id = fc.unit_id and u.deleted_at is null
      left join cust.projects p on p.id = u.project_id
     where fc.deleted_at is null and coalesce(fc.is_current, false)),
  s as (
    select c.*,
           greatest(postsales.name_score(p_name, c.contact_name), postsales.name_score(p_name, c.co_applicant_name)) as ns,
           (btrim(coalesce(p_project,'')) <> '' and extensions.similarity(lower(c.project), lower(p_project)) >= 0.35) as pm,
           (btrim(coalesce(p_unit,'')) <> ''
              and regexp_replace(lower(c.unit_code),'[^a-z0-9]','','g') = regexp_replace(lower(p_unit),'[^a-z0-9]','','g')) as um
      from c)
  select s.unit_id, s.customer_id, s.contact_name, s.project, s.tower, s.unit_code,
         round((s.ns * 0.6 + case when s.um then 0.25 else 0 end + case when s.pm then 0.15 else 0 end)::numeric, 3),
         'name ' || round(s.ns, 2) || case when s.um then ', flat ' || s.unit_code || ' matches' else '' end
                  || case when s.pm then ', project matches' else '' end,
         s.ns
    from s
   where s.ns >= 0.45
   order by 7 desc, s.unit_id
   limit 8
$$;
revoke all on function postsales.match_buyer(text, text, text) from public, anon, authenticated;
grant execute on function postsales.match_buyer(text, text, text) to service_role;

-- a person searching for the customer behind a call (the "Who is this?" window)
create or replace function postsales.search_buyers(p_q text)
returns table (unit_id bigint, customer_id bigint, contact_name text, project text, tower text, unit_code text, phone_tail text)
language sql stable security definer set search_path to '' as $$
  select u.id, u.customer_id, fc.contact_name, p.name, u.tower, u.unit_code, right(postsales.last10(fc.contact_phone), 4)
    from cust.farvision_contacts fc
    join cust.units u on u.id = fc.unit_id and u.deleted_at is null
    left join cust.projects p on p.id = u.project_id
   where postsales.can_see_calls()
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
revoke all on function postsales.search_buyers(text) from public, anon;
grant execute on function postsales.search_buyers(text) to authenticated;

-- ---------------------------------------------------------------- the trigger: steps 1 and 2 on every insert/update
create or replace function postsales.fill_call_links() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  l10 text; lab text; v record;
begin
  -- the agent: by FasterQ's own id first, by the SIM they were holding second
  if new.agent_email is null then
    select a.email into new.agent_email from postsales.call_agents a where a.agent_user_id = new.agent_user_id limit 1;
  end if;
  if new.agent_email is null and new.agent_phone is not null then
    select a.email into new.agent_email from postsales.call_agents a
     where postsales.last10(a.agent_phone) = postsales.last10(new.agent_phone) limit 1;
  end if;

  l10 := postsales.last10(coalesce(new.phone_e164, new.number));

  -- 1. the organisation's own numbers
  new.is_internal := false; new.internal_label := null;
  if length(l10) = 10 then
    select i.label into lab from postsales.internal_numbers i where i.last10 = l10;
    if found then new.is_internal := true; new.internal_label := lab; end if;
  end if;

  if new.is_internal then
    if coalesce(new.identity_method,'') <> 'manual' then new.party := 'staff'; end if;
  elsif new.identity_method is null and new.party is null and length(l10) = 10 then
    -- 2. the number against every record of a buyer
    select * into v from postsales.identify_by_phone(l10);
    if v.outcome = 'single' then
      new.party := 'customer';
      new.unit_id := coalesce(v.unit_id, new.unit_id);
      new.customer_id := coalesce(new.customer_id, v.customer_id);
      new.contact_name := v.contact_name;
      new.identity_method := 'phone';
      new.identity_confidence := v.confidence;
      new.identity_reason := v.reason;
      new.identity_candidates := null;
      new.identified_at := now();
    elsif v.outcome = 'multiple' then
      -- a shared number is never guessed: the earlier "first customer with this number" link is dropped
      -- here, and the call waits for what was said (or a person) to settle it
      new.customer_id := null; new.unit_id := null; new.contact_name := null;
      new.identity_candidates := v.candidates;
      new.identity_reason := v.reason;
    end if;
  end if;

  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------- what a person can do
create or replace function postsales.mark_internal(p_number text, p_label text)
returns integer language plpgsql security definer set search_path to '' as $$
declare l10 text := postsales.last10(p_number); n integer;
begin
  if not postsales.can_see_calls() then raise exception 'not allowed'; end if;
  if length(l10) <> 10 then raise exception 'that is not a 10-digit number'; end if;
  insert into postsales.internal_numbers (last10, label, kind, source, added_by)
    values (l10, coalesce(nullif(btrim(p_label),''), 'Marked internal'), 'staff', 'marked in Call Recordings', lower(app.current_user_email()))
    on conflict (last10) do update set label = excluded.label;
  update postsales.agent_calls set is_internal = false where postsales.last10(coalesce(phone_e164, number)) = l10;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function postsales.unmark_internal(p_number text)
returns integer language plpgsql security definer set search_path to '' as $$
declare l10 text := postsales.last10(p_number); n integer;
begin
  if not postsales.can_see_calls() then raise exception 'not allowed'; end if;
  delete from postsales.internal_numbers where last10 = l10;
  -- its calls go back to being worked out afresh (unless a person decided them)
  update postsales.agent_calls set party = null, identity_method = null
   where postsales.last10(coalesce(phone_e164, number)) = l10 and coalesce(identity_method,'') <> 'manual' and is_internal;
  update postsales.agent_calls set is_internal = false where postsales.last10(coalesce(phone_e164, number)) = l10;
  get diagnostics n = row_count;
  return n;
end $$;

-- a person says who this call was with; nothing overwrites it afterwards
create or replace function postsales.link_call_buyer(p_call_id text, p_unit_id bigint, p_customer_id bigint, p_name text)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not postsales.can_see_calls() then raise exception 'not allowed'; end if;
  update postsales.agent_calls set
    party = 'customer', unit_id = p_unit_id, customer_id = coalesce(p_customer_id, customer_id),
    contact_name = nullif(btrim(p_name),''), identity_method = 'manual', identity_confidence = 'high',
    identity_reason = 'Confirmed by ' || coalesce(lower(app.current_user_email()),'staff'), identified_at = now()
   where call_id = p_call_id;
end $$;

-- a person says what kind of caller this was (customer / staff / vendor / prospect / other)
create or replace function postsales.set_call_party(p_call_id text, p_party text)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not postsales.can_see_calls() then raise exception 'not allowed'; end if;
  if p_party is not null and p_party not in ('customer','staff','vendor','prospect','other') then raise exception 'unknown party'; end if;
  update postsales.agent_calls set party = p_party, party_reason = 'Set by ' || coalesce(lower(app.current_user_email()),'staff'),
         identity_method = case when p_party is null then null else 'manual' end,
         identity_confidence = case when p_party is null then null else 'high' end
   where call_id = p_call_id;
end $$;

revoke all on function postsales.mark_internal(text, text), postsales.unmark_internal(text),
  postsales.link_call_buyer(text, bigint, bigint, text), postsales.set_call_party(text, text) from public, anon;
grant execute on function postsales.mark_internal(text, text), postsales.unmark_internal(text),
  postsales.link_call_buyer(text, bigint, bigint, text), postsales.set_call_party(text, text) to authenticated;

-- ---------------------------------------------------------------- apply it to the calls already here
-- (the trigger does the work; nothing a person decided is touched)
update postsales.agent_calls set is_internal = false;
