-- TICKETS FROM CALLS - THE REVIEW QUEUE (7 Dec 2026). Sir's design, answered one by one:
--   * Where: the customer's portal (cust.support_tickets, source 'call') and Zoho Desk (channel Phone), like a
--     ticket the customer raised themselves. Only for a call identified as a PORTAL customer - a call from a
--     buyer who has no portal record has nobody to show the ticket to, so it never becomes a draft.
--   * Which calls: only real issues or requests, judged by the AI from the transcript (assess.ts in
--     postsales-calls-transcribe). General enquiries, thank-yous and calls with nothing left to do are skipped.
--   * Staff approve first: the AI only writes a DRAFT here. Nothing reaches the customer's portal or Zoho Desk
--     until Prerna or the Administrator presses Publish in Call Intelligence (publish_call_ticket below).
-- Same two people as everything else in Call Intelligence: can_see_call_intel(). Nothing here is readable or
-- changeable by anyone else.

alter table postsales.agent_calls
  add column if not exists ticket_assessed_at timestamptz,
  add column if not exists ticket_verdict text check (ticket_verdict in ('ticket','skip')),
  add column if not exists ticket_reason text,
  add column if not exists ticket_error text,
  add column if not exists ticket_tries integer not null default 0;

create table if not exists postsales.call_tickets (
  id bigserial primary key,
  call_id text not null unique references postsales.agent_calls(call_id) on delete cascade,
  customer_id bigint not null references cust.customers(id),
  unit_id bigint,
  state text not null default 'pending' check (state in ('pending','published','hidden')),
  subject text not null,
  description text not null,                 -- what the customer will see; staff can edit it before publishing
  category text,
  urgency text check (urgency in ('high','normal','low')),
  reason text,                               -- why the AI thought this is a ticket (for the reviewer, never shown to the customer)
  ticket_id bigint,                          -- cust.support_tickets.id once published
  decided_by text, decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create index if not exists call_tickets_state on postsales.call_tickets (state, created_at desc);

alter table postsales.call_tickets enable row level security;
drop policy if exists call_tickets_read on postsales.call_tickets;
create policy call_tickets_read on postsales.call_tickets for select to authenticated using (postsales.can_see_call_intel());
grant select on postsales.call_tickets to authenticated;
grant select, insert, update, delete on postsales.call_tickets to service_role;
grant usage, select on all sequences in schema postsales to service_role;

-- The queue as the tab reads it: the draft, the call behind it, the customer, the flat, and what the customer
-- already has open (so the reviewer sees a repeat). One call, so the tab never needs the identification columns itself.
create or replace function postsales.call_ticket_rows(p_state text default 'pending')
returns table (id bigint, call_id text, state text, subject text, description text, category text, urgency text, reason text,
               created_at timestamptz, decided_by text, decided_at timestamptz, ticket_id bigint,
               start_time timestamptz, agent_name text, duration_sec integer, inbound boolean, number text, transcript_summary text,
               identity_method text, identity_confidence text, customer_id bigint, customer_name text, customer_email text,
               flat text, zoho_ticket_number text, zoho_status text, zoho_synced boolean, open_tickets jsonb)
language sql stable security definer set search_path to '' as $$
  select t.id, t.call_id, t.state, t.subject, t.description, t.category, t.urgency, t.reason,
         t.created_at, t.decided_by, t.decided_at, t.ticket_id,
         c.start_time, c.agent_name, c.duration_sec, c.inbound, c.number, c.transcript_summary,
         c.identity_method, c.identity_confidence, t.customer_id, cu.full_name, cu.email,
         (select concat_ws(' · ', p.name, u.tower, u.unit_code) from cust.units u left join cust.projects p on p.id = u.project_id where u.id = t.unit_id),
         st.zoho_ticket_number, st.zoho_status, (st.zoho_ticket_id is not null),
         (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'subject', o.subject, 'status', o.status, 'created_at', o.created_at) order by o.created_at desc), '[]'::jsonb)
            from cust.support_tickets o
           where o.customer_id = t.customer_id and o.deleted_at is null and o.status <> 'closed' and o.id is distinct from t.ticket_id)
    from postsales.call_tickets t
    join postsales.agent_calls c on c.call_id = t.call_id
    join cust.customers cu on cu.id = t.customer_id
    left join cust.support_tickets st on st.id = t.ticket_id
   where postsales.can_see_call_intel() and (p_state is null or t.state = p_state)
   order by t.created_at desc
   limit 300
$$;
revoke all on function postsales.call_ticket_rows(text) from public, anon;
grant execute on function postsales.call_ticket_rows(text) to authenticated;

-- PUBLISH: the one place a ticket from a call comes into being. A person presses it; nothing else calls it.
-- It creates the portal ticket (source 'call', channel Phone) and marks the draft published; the tab then asks
-- the zoho-desk function to create the matching Zoho Desk ticket.
create or replace function postsales.publish_call_ticket(p_id bigint, p_subject text, p_description text)
returns bigint language plpgsql security definer set search_path to '' as $$
declare d record; tid bigint; v_unit bigint; v_subject text := btrim(coalesce(p_subject, '')); v_desc text := btrim(coalesce(p_description, ''));
begin
  if not postsales.can_see_call_intel() then raise exception 'not allowed'; end if;
  if v_subject = '' or v_desc = '' then raise exception 'A ticket needs a subject and a description'; end if;
  select * into d from postsales.call_tickets where id = p_id for update;
  if not found then raise exception 'That draft does not exist'; end if;
  if d.state <> 'pending' then raise exception 'That one has already been decided (%)', d.state; end if;
  if not exists (select 1 from cust.customers where id = d.customer_id and deleted_at is null) then
    raise exception 'That customer is no longer in the portal';
  end if;
  -- the flat only if it really is this customer's
  select u.id into v_unit from cust.units u where u.id = d.unit_id and u.customer_id = d.customer_id and u.deleted_at is null;
  insert into cust.support_tickets (unit_id, customer_id, subject, description, status, source, created_by, zoho_channel)
    values (v_unit, d.customer_id, left(v_subject, 500), v_desc, 'open', 'call', lower(app.current_user_email()), 'Phone')
    returning id into tid;
  update postsales.call_tickets set state = 'published', ticket_id = tid, subject = left(v_subject, 500), description = v_desc,
         decided_by = lower(app.current_user_email()), decided_at = now(), updated_at = now() where id = p_id;
  return tid;
end $$;

create or replace function postsales.hide_call_ticket(p_id bigint)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not postsales.can_see_call_intel() then raise exception 'not allowed'; end if;
  update postsales.call_tickets set state = 'hidden', decided_by = lower(app.current_user_email()), decided_at = now(), updated_at = now()
   where id = p_id and state = 'pending';
  if not found then raise exception 'That one is not waiting any more'; end if;
end $$;

create or replace function postsales.restore_call_ticket(p_id bigint)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not postsales.can_see_call_intel() then raise exception 'not allowed'; end if;
  update postsales.call_tickets set state = 'pending', decided_by = null, decided_at = null, updated_at = now()
   where id = p_id and state = 'hidden';
  if not found then raise exception 'That one is not hidden'; end if;
end $$;

revoke all on function postsales.publish_call_ticket(bigint, text, text), postsales.hide_call_ticket(bigint), postsales.restore_call_ticket(bigint) from public, anon;
grant execute on function postsales.publish_call_ticket(bigint, text, text), postsales.hide_call_ticket(bigint), postsales.restore_call_ticket(bigint) to authenticated;
