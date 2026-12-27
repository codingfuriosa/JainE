-- WHAT A CUSTOMER SEES OF THEIR TICKETS AND CONVERSATIONS (27 Dec 2026), found when reading the first real threads before switching on.
--   * The text of a ticket that JAIN-E or the WhatsApp bot raised is written by us ("the company has not yet ..."), but Zoho Desk files
--     it as an email from the customer, so the portal showed it under "You". Hidden from customers, on the Support page too.
--   * Zoho Desk often keeps the first email of a ticket twice, seconds apart. The second copy is hidden.
--   * Calls: only the date, the length and who it was with. What was said stays with staff (Customer 360) for now.
-- Staff see everything as before. Nothing is deleted.
create or replace function cust.thread_is_noise(p_id bigint) returns boolean
language sql stable security definer set search_path to '' as $f$
  select exists (
    select 1 from cust.support_ticket_threads h join cust.support_tickets t on t.id = h.ticket_id
     where h.id = p_id and (
       (h.direction is distinct from 'out' and (
          (t.source = 'call' and regexp_replace(btrim(h.content), '\s+', ' ', 'g') = regexp_replace(btrim(t.description), '\s+', ' ', 'g'))
          or (h.content ~* '^\s*Issue Summary\M' and h.content ~* '\mCustomer Details\M' and h.content ~* '\mNext Steps\M')))
       or exists (select 1 from cust.support_ticket_threads o
                   where o.ticket_id = h.ticket_id and o.id <> h.id and o.direction is not distinct from h.direction and o.content = h.content
                     and (o.zoho_created_time, o.id) < (h.zoho_created_time, h.id) and o.zoho_created_time > h.zoho_created_time - interval '10 minutes'))) $f$;
revoke all on function cust.thread_is_noise(bigint) from public, anon;
grant execute on function cust.thread_is_noise(bigint) to authenticated;
drop policy if exists support_ticket_threads_no_noise on cust.support_ticket_threads;
create policy support_ticket_threads_no_noise on cust.support_ticket_threads as restrictive for select to authenticated
  using ((select not app.is_customer()) or not cust.thread_is_noise(id));

create or replace function cust.my_conversations(p_customer bigint default null, p_before timestamptz default null)
returns table (at timestamptz, channel text, mine boolean, who text, body text, media text, turns jsonb, seconds integer, ticket text, ticket_subject text, ticket_open boolean)
language plpgsql stable security definer set search_path to '' as $f$
declare c bigint := app.current_customer_id();
begin
  if c is null then                       -- not a customer: staff previewing a portal, the people who may read these conversations anyway
    if p_customer is null or not postsales.can_see_calls() then return; end if;
    c := p_customer;
  elsif not exists (select 1 from cust.units u where u.customer_id = c and u.deleted_at is null and cust.feature_on('conversations', u.project_id, u.tower)) then
    return;
  end if;
  return query
  with calls as materialized (
    select a.call_id, a.start_time, a.inbound, a.agent_name, a.duration_sec, right(regexp_replace(coalesce(a.phone_e164, a.number, ''), '\D', '', 'g'), 10) l10
      from postsales.agent_calls a
     where a.customer_id = c and a.party = 'customer' and a.is_internal is not true and a.identity_method = 'phone' and jsonb_typeof(a.transcript_turns) = 'array'
  ), chats as materialized (
    select m.id, m.sent_at, m.direction, m.body, m.kind, m.media_name, right(regexp_replace(coalesce(m.chat_phone, ''), '\D', '', 'g'), 10) l10
      from postsales.wa_chat_messages m where m.customer_id = c and m.kind <> 'query_summary'
  ), mine_now as materialized (
    select n.l10 from (select calls.l10 from calls union select chats.l10 from chats) n
     where exists (select 1 from postsales.identify_by_phone(n.l10) i where i.outcome = 'single' and i.confidence = 'high' and i.customer_id = c)
  ), tix as materialized (
    select t.* from cust.support_tickets t left join cust.units u on u.id = t.unit_id
     where t.deleted_at is null and ((u.customer_id = c and u.deleted_at is null) or (t.unit_id is null and t.customer_id = c))
  ), about as (                            -- the ticket a call or chat belongs to, if it is one the customer can see
    select distinct on (l.channel, l.source_id) l.channel, l.source_id, x.zoho_ticket_number num, x.subject subj, x.status <> 'closed' is_open
      from postsales.customer_queries q join postsales.query_links l on l.query_id = q.id join postsales.query_tickets t on t.query_id = q.id
      join tix x on x.zoho_ticket_id = t.zoho_ticket_id
     where l.channel in ('call','whatsapp') order by l.channel, l.source_id, t.closed, t.created_time desc
  ), everything as (
    select a.start_time e_at, 'call'::text e_ch, a.inbound e_mine, split_part(btrim(coalesce(a.agent_name, '')), ' ', 1) e_who, null::text e_body, null::text e_media, null::jsonb e_turns, a.duration_sec e_sec, b.num, b.subj, b.is_open
      from calls a join mine_now using (l10) left join about b on b.channel = 'call' and b.source_id = a.call_id
    union all
    select m.sent_at, 'whatsapp', m.direction = 'in', '', case when m.kind = 'text' then m.body end, case when m.kind <> 'text' then m.kind || coalesce(': ' || m.media_name, '') end, null, null, b.num, b.subj, b.is_open
      from chats m join mine_now using (l10) left join about b on b.channel = 'whatsapp' and b.source_id = m.id::text
    union all
    select coalesce(h.zoho_created_time, h.created_at), 'email', h.direction is distinct from 'out', case when h.direction = 'out' then split_part(btrim(coalesce(h.author_name, '')), ' ', 1) else '' end, h.content, null, null, null, t.zoho_ticket_number, t.subject, t.status <> 'closed'
      from cust.support_ticket_threads h join tix t on t.id = h.ticket_id
     where cust.thread_for_customer(h.ticket_id, h.direction, h.author_type, h.author_name) and not cust.thread_is_noise(h.id)
    union all
    select coalesce(h.zoho_commented_time, h.created_at), 'portal', coalesce(h.posted_by_customer, false), '', h.content, null, null, null, t.zoho_ticket_number, t.subject, t.status <> 'closed'
      from cust.support_ticket_comments h join tix t on t.id = h.ticket_id
    union all
    select t.created_at, 'portal', true, '', coalesce(nullif(btrim(t.description), ''), t.subject), null, null, null, t.zoho_ticket_number, t.subject, t.status <> 'closed'
      from tix t where t.source = 'portal'
  )
  select e.* from everything e where p_before is null or e.e_at < p_before order by e.e_at desc limit 150;
end $f$;
revoke all on function cust.my_conversations(bigint, timestamptz) from public, anon;
grant execute on function cust.my_conversations(bigint, timestamptz) to authenticated;
notify pgrst, 'reload schema';
