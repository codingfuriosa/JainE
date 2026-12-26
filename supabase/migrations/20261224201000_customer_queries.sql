-- ONE QUERY, ONE TICKET (24 Dec 2026). The same customer reports one issue on WhatsApp, on the phone, by email (Zoho Desk) and in
-- the portal, and each could become its own ticket. Here every contact is filed under one QUERY per customer per issue, and a
-- query can have only one live ticket raised from JAIN-E.
--   * Filing is done by the edge function customer-queries (OpenAI), every 5 minutes, while the switch 'queries_auto' is 'on'.
--     It starts 'off'.
--   * A person raises the ticket with a button, or, when the switch 'queries_tickets' is 'auto', JAIN-E raises it by itself for a
--     customer on record (query_auto_due). It starts as 'ask'. Either way a second one is refused (query_claim).
--   * An open Zoho Desk ticket gets a PRIVATE note of the customer's calls, WhatsApp and other tickets on the same issue (26 Dec 2026,
--     query_notes). Tickets already in Zoho Desk are never closed or merged from here. Two on one query are shown as a duplicate.
-- Seen by the people who may hear the call recordings (postsales.can_see_calls); changed by the two people of Call Intelligence
-- (postsales.can_see_call_intel). Customers see none of it.

create table if not exists postsales.customer_queries (
  id            bigint generated always as identity primary key,
  person_key    text not null,               -- c:<customer> | u:<flat> | p:<last 10 digits> | e:<email>
  customer_id   bigint references cust.customers(id),
  unit_id       bigint,
  person_name   text, person_phone text, person_email text, flats text,
  subject       text not null, summary text not null, next_step text, category text,
  urgency       text not null default 'normal' check (urgency in ('high','normal','low')),
  hidden        boolean not null default false,               -- a person said it needs no ticket
  maybe_same_as bigint references postsales.customer_queries(id) on delete set null,
  settled       boolean not null default false,               -- after the last contact nothing was left for us to do
  auto_tries    integer not null default 0,
  came_back     boolean not null default false,               -- the customer came back after the ticket was closed
  cited         text[] not null default '{}',                 -- ticket numbers the WhatsApp bot's notes name for it
  support_ticket_id bigint,                                   -- the portal ticket raised from here
  raising_at    timestamptz, raised_by text, raised_at timestamptz,
  first_at timestamptz not null, last_at timestamptz not null,
  decided_by text, decided_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index if not exists customer_queries_person on postsales.customer_queries (person_key, last_at desc);
create index if not exists customer_queries_last on postsales.customer_queries (last_at desc);

create table if not exists postsales.query_links (              -- the contacts behind a query
  query_id bigint not null references postsales.customer_queries(id) on delete cascade,
  channel text not null check (channel in ('call','whatsapp','zoho','portal')),
  source_id text not null, at timestamptz not null, said text, label text,
  primary key (channel, source_id, query_id));
create index if not exists query_links_query on postsales.query_links (query_id, at desc);

create table if not exists postsales.query_tickets (            -- a Zoho Desk ticket belongs to one query only
  zoho_ticket_id text primary key,
  query_id bigint not null references postsales.customer_queries(id) on delete cascade,
  number text, subject text, status text, closed boolean not null default false,
  created_time timestamptz, closed_time timestamptz, url text, checked_at timestamptz not null default now());
create index if not exists query_tickets_query on postsales.query_tickets (query_id);

create table if not exists postsales.query_intake (             -- what has been sorted, so nothing is read twice
  channel text not null, source_id text not null, at timestamptz, person_key text,
  verdict text check (verdict in ('query','none')), reason text, tries integer not null default 0, error text,
  updated_at timestamptz not null default now(), primary key (channel, source_id));
create index if not exists query_intake_updated on postsales.query_intake (updated_at desc);

create table if not exists postsales.query_notes (              -- which contacts have been written on which Zoho ticket
  zoho_ticket_id text not null references postsales.query_tickets(zoho_ticket_id) on delete cascade,
  channel text not null, source_id text not null, noted_at timestamptz not null default now(),
  primary key (zoho_ticket_id, channel, source_id));

do $$ declare t text; begin
  foreach t in array array['customer_queries','query_links','query_tickets','query_intake','query_notes'] loop
    execute format('alter table postsales.%I enable row level security', t);
    execute format('revoke all on postsales.%I from public, anon, authenticated', t);
    execute format('grant all on postsales.%I to service_role', t);
    execute format('drop policy if exists no_customer_access on postsales.%I', t);
    execute format('create policy no_customer_access on postsales.%I as restrictive for all to authenticated using ((select not app.is_customer())) with check ((select not app.is_customer()))', t);
  end loop;
end $$;
grant usage, select on all sequences in schema postsales to service_role;
grant select, insert, update on postsales.call_intel_settings to service_role;

insert into postsales.call_intel_settings (key, value, changed_at) values ('queries_auto','off',now()), ('queries_tickets','ask',now()), ('queries_lock','',now() - interval '1 day')
  on conflict (key) do nothing;

-- one run at a time; a run that died frees itself after 5 minutes
create or replace function postsales.query_work_claim() returns boolean
language plpgsql security definer set search_path to '' as $f$
begin
  update postsales.call_intel_settings set value = 'busy', changed_at = now()
   where key = 'queries_lock' and (value <> 'busy' or changed_at < now() - interval '5 minutes');
  return found;
end $f$;
create or replace function postsales.query_work_release() returns void
language sql security definer set search_path to '' as $f$
  update postsales.call_intel_settings set value = '', changed_at = now() where key = 'queries_lock' $f$;

-- One contact's result, all of it or none of it. p = {person, intake:[..ids], item, verdict, reason, queries:[..]}
create or replace function postsales.query_save(p jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare q jsonb; t jsonb; l jsonb; v_id bigint; ids jsonb := '{}'; pr jsonb := p->'person'; v_maybe bigint;
begin
  for q in select * from jsonb_array_elements(coalesce(p->'queries','[]')) loop
    v_id := (q->>'id')::bigint;
    select c.id into v_maybe from postsales.customer_queries c where c.id = (q->>'maybe_id')::bigint;
    if v_id is null then
      insert into postsales.customer_queries (person_key, customer_id, unit_id, person_name, person_phone, person_email, flats, subject, summary,
             next_step, category, urgency, maybe_same_as, came_back, settled, cited, first_at, last_at)
      values (pr->>'key', (pr->>'customer_id')::bigint, (pr->>'unit_id')::bigint, pr->>'name', pr->>'phone', pr->>'email', pr->>'flats', q->>'subject', q->>'summary',
             nullif(q->>'next_step',''), q->>'category', q->>'urgency', v_maybe, (q->>'came_back')::boolean, coalesce((q->>'settled')::boolean, false),
             array(select jsonb_array_elements_text(q->'cited')), (q->>'first_at')::timestamptz, (q->>'last_at')::timestamptz)
      returning id into v_id;
    else
      update postsales.customer_queries c set summary = q->>'summary', next_step = nullif(q->>'next_step',''), urgency = q->>'urgency',
             came_back = (q->>'came_back')::boolean, settled = coalesce((q->>'settled')::boolean, false), cited = array(select jsonb_array_elements_text(q->'cited')),
             first_at = least(c.first_at, (q->>'first_at')::timestamptz), last_at = greatest(c.last_at, (q->>'last_at')::timestamptz),
             updated_at = now()
       where c.id = v_id;
      if not found then raise exception 'query % is gone', v_id; end if;
    end if;
    ids := ids || jsonb_build_object(q->>'ref', v_id);
    for l in select * from jsonb_array_elements(coalesce(q->'links','[]')) loop
      insert into postsales.query_links (query_id, channel, source_id, at, said, label)
        values (v_id, l->>'channel', l->>'source_id', (l->>'at')::timestamptz, l->>'said', l->>'label') on conflict do nothing;
    end loop;
    for t in select * from jsonb_array_elements(coalesce(q->'tix','[]')) loop
      insert into postsales.query_tickets (zoho_ticket_id, query_id, number, subject, status, closed, created_time, closed_time, url)
        values (t->>'id', v_id, t->>'number', t->>'subject', t->>'status', (t->>'closed')::boolean, (t->>'created')::timestamptz, (t->>'closed_at')::timestamptz, t->>'url')
        on conflict (zoho_ticket_id) do nothing;
    end loop;
  end loop;
  insert into postsales.query_intake (channel, source_id, at, person_key, verdict, reason)
    select p->'item'->>'channel', x, (p->'item'->>'at')::timestamptz, pr->>'key', p->>'verdict', nullif(p->>'reason','')
      from jsonb_array_elements_text(p->'intake') x
    on conflict (channel, source_id) do update set verdict = excluded.verdict, reason = excluded.reason, person_key = excluded.person_key, error = null, updated_at = now();
  return ids;
end $f$;

create or replace function postsales.query_failed(p_channel text, p_ids text[], p_at timestamptz, p_error text) returns void
language sql security definer set search_path to '' as $f$
  insert into postsales.query_intake (channel, source_id, at, tries, error) select p_channel, x, p_at, 1, left(p_error, 400) from unnest(p_ids) x
    on conflict (channel, source_id) do update set tries = postsales.query_intake.tries + 1, error = excluded.error, updated_at = now() $f$;

revoke all on function postsales.query_work_claim(), postsales.query_work_release(), postsales.query_save(jsonb), postsales.query_failed(text,text[],timestamptz,text) from public, anon, authenticated;
grant execute on function postsales.query_work_claim(), postsales.query_work_release(), postsales.query_save(jsonb), postsales.query_failed(text,text[],timestamptz,text) to service_role;

/* ---------------------------------------------------------------- what the screen reads */
create or replace function postsales.query_rows(p_since timestamptz)
returns table (id bigint, person_key text, customer_id bigint, person_name text, person_phone text, person_email text, flats text, subject text, summary text,
               next_step text, category text, urgency text, hidden boolean, maybe_same_as bigint, came_back boolean, settled boolean, support_ticket_id bigint, raising boolean,
               raised_by text, first_at timestamptz, last_at timestamptz, links jsonb, tickets jsonb, open_tickets integer)
language sql stable security definer set search_path to '' as $f$
  select q.id, q.person_key, q.customer_id, q.person_name, q.person_phone, q.person_email, q.flats, q.subject, q.summary, q.next_step, q.category, q.urgency,
         q.hidden, q.maybe_same_as, q.came_back, q.settled, q.support_ticket_id, coalesce(q.raising_at > now() - interval '3 minutes', false), q.raised_by, q.first_at, q.last_at,
         (select coalesce(jsonb_agg(jsonb_build_object('channel', l.channel, 'source_id', l.source_id, 'at', l.at, 'said', l.said, 'label', l.label,
                 'noted', exists (select 1 from postsales.query_notes n join postsales.query_tickets t on t.zoho_ticket_id = n.zoho_ticket_id where t.query_id = q.id and n.channel = l.channel and n.source_id = l.source_id)) order by l.at desc), '[]')
            from postsales.query_links l where l.query_id = q.id),
         (select coalesce(jsonb_agg(jsonb_build_object('id', t.zoho_ticket_id, 'number', t.number, 'subject', t.subject, 'status', t.status, 'closed', t.closed, 'url', t.url, 'created', t.created_time) order by t.closed, t.created_time), '[]')
            from postsales.query_tickets t where t.query_id = q.id),
         (select count(*)::int from postsales.query_tickets t where t.query_id = q.id and not t.closed)
    from postsales.customer_queries q
   where postsales.can_see_calls()
     and (q.last_at >= p_since or exists (select 1 from postsales.query_tickets t where t.query_id = q.id and not t.closed))
   order by q.last_at desc, q.id $f$;

create or replace function postsales.query_status() returns jsonb
language sql stable security definer set search_path to '' as $f$
  select case when postsales.can_see_calls() then jsonb_build_object(
    'auto', (select value from postsales.call_intel_settings where key = 'queries_auto'),
    'tickets', (select value from postsales.call_intel_settings where key = 'queries_tickets'),
    'can_act', postsales.can_see_call_intel(),
    'last_sorted', (select max(updated_at) from postsales.query_intake where verdict is not null),
    'last_run', (select value::jsonb from postsales.call_intel_settings where key = 'queries_last'),
    'failed', (select count(*) from postsales.query_intake where verdict is null and tries >= 3)) end $f$;

/* ---------------------------------------------------------------- what staff may do */
create or replace function postsales.query_must_act() returns text
language plpgsql stable security definer set search_path to '' as $f$
begin
  if not postsales.can_see_call_intel() then raise exception 'You can view this list but not change it.'; end if;
  return lower(app.current_user_email());
end $f$;

create or replace function postsales.query_set_auto(p_on boolean) returns void
language plpgsql security definer set search_path to '' as $f$
declare who text := postsales.query_must_act();
begin
  update postsales.call_intel_settings set value = case when p_on then 'on' else 'off' end, changed_by = who, changed_at = now() where key = 'queries_auto';
end $f$;

-- 'auto' counts from now on: what was already waiting stays for a person
create or replace function postsales.query_set_tickets(p_auto boolean) returns void
language plpgsql security definer set search_path to '' as $f$
declare who text := postsales.query_must_act();
begin
  update postsales.call_intel_settings set value = case when p_auto then 'auto' else 'ask' end, changed_by = who, changed_at = now() where key = 'queries_tickets';
end $f$;

create or replace function postsales.query_hide(p_id bigint, p_hide boolean) returns void
language plpgsql security definer set search_path to '' as $f$
declare who text := postsales.query_must_act();
begin
  update postsales.customer_queries set hidden = p_hide, decided_by = who, decided_at = now(), updated_at = now() where id = p_id;
end $f$;

-- Two queries that are one: everything moves to p_into. Only for the same person, unless p_across says the two are one person too.
create or replace function postsales.query_merge(p_from bigint, p_into bigint, p_across boolean default false) returns void
language plpgsql security definer set search_path to '' as $f$
declare who text := postsales.query_must_act(); a postsales.customer_queries; b postsales.customer_queries;
begin
  if p_from = p_into then raise exception 'Those are the same query.'; end if;
  perform 1 from postsales.customer_queries where id in (p_from, p_into) order by id for update;
  select * into a from postsales.customer_queries where id = p_from;
  select * into b from postsales.customer_queries where id = p_into;
  if a.id is null or b.id is null then raise exception 'One of those is no longer there. Reload the page.'; end if;
  if a.person_key <> b.person_key and (not p_across or (a.customer_id is not null and b.customer_id is not null)) then
    raise exception 'Those two belong to different customers.'; end if;
  if greatest(a.raising_at, b.raising_at) > now() - interval '3 minutes' then raise exception 'A ticket is being raised for one of them. Try again in a minute.'; end if;
  insert into postsales.query_links (query_id, channel, source_id, at, said, label)
    select p_into, l.channel, l.source_id, l.at, l.said, l.label from postsales.query_links l where l.query_id = p_from on conflict do nothing;
  update postsales.query_tickets set query_id = p_into where query_id = p_from;
  update postsales.customer_queries set maybe_same_as = null where maybe_same_as = p_from and id = p_into;
  update postsales.customer_queries set maybe_same_as = p_into where maybe_same_as = p_from and id <> p_into;
  update postsales.customer_queries set first_at = least(a.first_at, b.first_at), last_at = greatest(a.last_at, b.last_at), hidden = false,
         summary = case when a.last_at > b.last_at then a.summary else b.summary end, next_step = case when a.last_at > b.last_at then a.next_step else b.next_step end,
         urgency = case when 'high' in (a.urgency, b.urgency) then 'high' else b.urgency end, came_back = a.came_back or b.came_back,
         cited = array(select distinct x from unnest(a.cited || b.cited) x), support_ticket_id = coalesce(b.support_ticket_id, a.support_ticket_id),
         maybe_same_as = nullif(b.maybe_same_as, p_from), decided_by = who, decided_at = now(), updated_at = now()
   where id = p_into;
  delete from postsales.customer_queries where id = p_from;
end $f$;

create or replace function postsales.query_not_same(p_id bigint) returns void
language plpgsql security definer set search_path to '' as $f$
declare who text := postsales.query_must_act();
begin update postsales.customer_queries set maybe_same_as = null, decided_by = who, decided_at = now(), updated_at = now() where id = p_id; end $f$;

-- A contact filed under the wrong query gets a query of its own (its Zoho ticket goes with it).
create or replace function postsales.query_split(p_id bigint, p_channel text, p_source_id text) returns bigint
language plpgsql security definer set search_path to '' as $f$
declare who text := postsales.query_must_act(); l postsales.query_links; v_new bigint; v_subject text;
begin
  perform 1 from postsales.customer_queries where id = p_id for update;
  select * into l from postsales.query_links where query_id = p_id and channel = p_channel and source_id = p_source_id;
  if l.query_id is null then raise exception 'That contact is no longer there. Reload the page.'; end if;
  if (select count(*) from postsales.query_links where query_id = p_id) < 2 then raise exception 'It is the only contact in this query.'; end if;
  select subject into v_subject from postsales.query_tickets where zoho_ticket_id = p_source_id and query_id = p_id;
  insert into postsales.customer_queries (person_key, customer_id, unit_id, person_name, person_phone, person_email, flats, subject, summary, category, first_at, last_at, decided_by, decided_at)
    select person_key, customer_id, unit_id, person_name, person_phone, person_email, flats, left(coalesce(v_subject, l.said, subject), 120), coalesce(l.said, summary), category, l.at, l.at, who, now()
      from postsales.customer_queries where id = p_id returning id into v_new;
  update postsales.query_links set query_id = v_new where query_id = p_id and channel = p_channel and source_id = p_source_id;
  update postsales.query_tickets set query_id = v_new where zoho_ticket_id = p_source_id and query_id = p_id;
  update postsales.customer_queries q set updated_at = now(),
         first_at = (select min(at) from postsales.query_links where query_id = p_id), last_at = (select max(at) from postsales.query_links where query_id = p_id) where q.id = p_id;
  return v_new;
end $f$;

-- RAISING THE ONE TICKET. The row is locked and marked, so two people pressing at once cannot make two. For a portal customer
-- the portal ticket is made here; the edge function then makes the Zoho Desk one and calls query_raised.
create or replace function postsales.query_claim(p_id bigint, p_subject text, p_description text, who text) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare q postsales.customer_queries; v_unit bigint; v_tid bigint; v_num text;
        s text := left(btrim(coalesce(p_subject,'')), 500); d text := btrim(coalesce(p_description,'')); ch text;
begin
  if s = '' or d = '' then raise exception 'A ticket needs a subject and a description.'; end if;
  select * into q from postsales.customer_queries where id = p_id for update;
  if q.id is null then raise exception 'That query is no longer there. Reload the page.'; end if;
  select number into v_num from postsales.query_tickets where query_id = p_id and not closed limit 1;
  if v_num is not null then raise exception 'This query already has ticket #%.', v_num; end if;
  if q.raising_at > now() - interval '3 minutes' then raise exception 'Its ticket is being raised right now.'; end if;
  if q.customer_id is null and coalesce(q.person_email,'') = '' and coalesce(q.person_phone,'') = '' then raise exception 'There is no phone or email to raise a ticket for.'; end if;
  ch := case (select channel from postsales.query_links where query_id = p_id order by at desc limit 1) when 'call' then 'Phone' when 'whatsapp' then 'WhatsApp' else 'Web' end;
  v_tid := q.support_ticket_id;
  -- a portal ticket left without its Zoho half by an earlier failure is used again; one already in Zoho Desk is not
  if v_tid is not null and not exists (select 1 from cust.support_tickets where id = v_tid and zoho_ticket_id is null and deleted_at is null) then v_tid := null; end if;
  if q.customer_id is not null then
    if not exists (select 1 from cust.customers where id = q.customer_id and deleted_at is null) then raise exception 'That customer is no longer in the portal.'; end if;
    select u.id into v_unit from cust.units u where u.id = q.unit_id and u.customer_id = q.customer_id and u.deleted_at is null;
    if v_tid is null then
      insert into cust.support_tickets (unit_id, customer_id, subject, description, status, source, created_by, zoho_channel)
        values (v_unit, q.customer_id, s, d, 'open', 'call', who, ch) returning id into v_tid;
    else update cust.support_tickets set subject = s, description = d where id = v_tid; end if;
  end if;
  update postsales.customer_queries set raising_at = now(), support_ticket_id = v_tid, raised_by = who, updated_at = now() where id = p_id;
  return jsonb_build_object('support_ticket_id', v_tid, 'person_key', q.person_key, 'name', coalesce((select full_name from cust.customers where id = q.customer_id), q.person_name),
    'email', coalesce(nullif((select email from cust.customers where id = q.customer_id),''), q.person_email), 'phone', coalesce(nullif((select phone from cust.customers where id = q.customer_id),''), q.person_phone), 'channel', ch);
end $f$;

create or replace function postsales.query_claim_raise(p_id bigint, p_subject text, p_description text) returns jsonb
language plpgsql security definer set search_path to '' as $f$
begin return postsales.query_claim(p_id, p_subject, p_description, postsales.query_must_act()); end $f$;

/* ---------------------------------------------------------------- tickets JAIN-E raises by itself, while 'queries_tickets' is 'auto'
   Only for a customer on record, something still to do, no ticket of any kind (nor one the WhatsApp bot says it raised), no doubt
   about it being the same as another query, and half an hour of quiet, so the customer's own email can arrive first. */
create or replace function postsales.query_auto_due() returns setof bigint
language sql stable security definer set search_path to '' as $f$
  select q.id from postsales.customer_queries q, postsales.call_intel_settings s
   where s.key = 'queries_tickets' and s.value = 'auto' and q.last_at >= s.changed_at and q.last_at < now() - interval '30 minutes'
     and (q.customer_id is not null or q.unit_id is not null) and not q.hidden and not q.settled and not q.came_back and q.maybe_same_as is null
     and q.cited = '{}' and q.auto_tries < 3 and (q.raising_at is null or q.raising_at < now() - interval '10 minutes')
     and not exists (select 1 from postsales.query_tickets t where t.query_id = q.id)
     and not exists (select 1 from postsales.query_links l where l.query_id = q.id and l.channel in ('zoho','portal'))
   order by q.last_at limit 5 $f$;
create or replace function postsales.query_claim_auto(p_id bigint) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare q postsales.customer_queries; d text; r jsonb;
begin
  perform 1 from postsales.customer_queries where id = p_id for update;
  if not exists (select 1 from postsales.query_auto_due() x where x = p_id) then return null; end if;
  select * into q from postsales.customer_queries where id = p_id;
  d := q.summary || coalesce(E'\n\nNext step discussed: ' || q.next_step, '') || E'\n\nContacted us by: ' ||
       (select string_agg(distinct case l.channel when 'call' then 'phone' else 'WhatsApp' end, ', ') from postsales.query_links l where l.query_id = p_id) || '.';
  r := postsales.query_claim(p_id, q.subject, d, 'JAIN-E (automatic)');
  update postsales.customer_queries set auto_tries = auto_tries + 1 where id = p_id;
  return r || jsonb_build_object('subject', q.subject, 'description', d);
end $f$;

/* ---------------------------------------------------------------- the note on the Zoho Desk ticket
   For each open ticket: the customer's other contacts on the same issue that are not written on it yet. */
create or replace function postsales.query_notes_due() returns table (zoho_ticket_id text, number text, links jsonb)
language sql stable security definer set search_path to '' as $f$
  select t.zoho_ticket_id, t.number, jsonb_agg(jsonb_build_object('channel', l.channel, 'source_id', l.source_id, 'at', l.at, 'said', l.said, 'label', l.label) order by l.at)
    from postsales.query_tickets t join postsales.query_links l on l.query_id = t.query_id
   where not t.closed and l.source_id <> t.zoho_ticket_id
     and not exists (select 1 from postsales.query_notes n where n.zoho_ticket_id = t.zoho_ticket_id and n.channel = l.channel and n.source_id = l.source_id)
   group by t.zoho_ticket_id, t.number order by max(l.at) desc limit 15 $f$;
-- written down first and taken back if Zoho refuses, so two runs cannot both write it
create or replace function postsales.query_noted(p_ticket text, p_links jsonb, p_ok boolean) returns void
language plpgsql security definer set search_path to '' as $f$
begin
  if p_ok then insert into postsales.query_notes (zoho_ticket_id, channel, source_id) select p_ticket, x->>'channel', x->>'source_id' from jsonb_array_elements(p_links) x on conflict do nothing;
  else delete from postsales.query_notes n using jsonb_array_elements(p_links) x where n.zoho_ticket_id = p_ticket and n.channel = x->>'channel' and n.source_id = x->>'source_id'; end if;
end $f$;
revoke all on function postsales.query_claim(bigint,text,text,text), postsales.query_auto_due(), postsales.query_claim_auto(bigint), postsales.query_notes_due(), postsales.query_noted(text,jsonb,boolean) from public, anon, authenticated;
grant execute on function postsales.query_auto_due(), postsales.query_claim_auto(bigint), postsales.query_notes_due(), postsales.query_noted(text,jsonb,boolean) to service_role;

create or replace function postsales.query_raised(p_id bigint, p_ticket jsonb) returns void
language plpgsql security definer set search_path to '' as $f$
begin
  if p_ticket is null then update postsales.customer_queries set raising_at = null, updated_at = now() where id = p_id; return; end if;
  insert into postsales.query_tickets (zoho_ticket_id, query_id, number, subject, status, closed, created_time, url)
    values (p_ticket->>'id', p_id, p_ticket->>'number', p_ticket->>'subject', p_ticket->>'status', false, (p_ticket->>'created')::timestamptz, p_ticket->>'url')
    on conflict (zoho_ticket_id) do update set query_id = excluded.query_id;
  insert into postsales.query_intake (channel, source_id, at, verdict, reason) values ('zoho', p_ticket->>'id', now(), 'query', 'raised from JAIN-E') on conflict do nothing;
  update cust.support_tickets t set zoho_ticket_id = p_ticket->>'id', zoho_ticket_number = p_ticket->>'number', zoho_status = p_ticket->>'status', zoho_channel = p_ticket->>'channel',
         zoho_created_time = (p_ticket->>'created')::timestamptz, last_synced_at = now()
    from postsales.customer_queries q where q.id = p_id and t.id = q.support_ticket_id;
  update postsales.customer_queries set raising_at = null, raised_at = now(), came_back = false, hidden = false, updated_at = now() where id = p_id;
end $f$;

revoke all on function postsales.query_must_act() from public, anon, authenticated;
revoke all on function postsales.query_raised(bigint, jsonb) from public, anon, authenticated;
grant execute on function postsales.query_raised(bigint, jsonb) to service_role;
revoke all on function postsales.query_rows(timestamptz), postsales.query_status(), postsales.query_set_auto(boolean), postsales.query_set_tickets(boolean), postsales.query_hide(bigint, boolean),
  postsales.query_merge(bigint, bigint, boolean), postsales.query_not_same(bigint), postsales.query_split(bigint, text, text), postsales.query_claim_raise(bigint, text, text) from public, anon;
grant execute on function postsales.query_rows(timestamptz), postsales.query_status(), postsales.query_set_auto(boolean), postsales.query_set_tickets(boolean), postsales.query_hide(bigint, boolean),
  postsales.query_merge(bigint, bigint, boolean), postsales.query_not_same(bigint), postsales.query_split(bigint, text, text), postsales.query_claim_raise(bigint, text, text) to authenticated;

select cron.schedule('customer-queries', '3-59/5 * * * *', $job$
  select net.http_post(
    url := 'https://rkxsgtauigjrpcjkmccu.supabase.co/functions/v1/customer-queries',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-job-token', (select value from acc.job_secrets where name = 'postsales_calls')),
    body := jsonb_build_object('action', 'work'), timeout_milliseconds := 150000)
  where (select value from postsales.call_intel_settings where key = 'queries_auto') = 'on';
$job$);
notify pgrst, 'reload schema';
