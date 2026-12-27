-- Tickets are raised by JAIN-E itself for everybody, not only for customers on record: somebody we cannot match gets the ticket in
-- Zoho Desk alone (query_claim makes the portal half only for a customer). A phone or an email is needed, or query_claim would refuse.
-- Everything else is as before: 30 minutes of quiet, nothing settled, hidden, doubtful or already ticketed, and nothing from before
-- the switch was turned on.
create or replace function postsales.query_auto_due() returns setof bigint
language sql stable security definer set search_path to '' as $f$
  select q.id from postsales.customer_queries q, postsales.call_intel_settings s
   where s.key = 'queries_tickets' and s.value = 'auto' and q.last_at >= s.changed_at and q.last_at < now() - interval '30 minutes'
     and (q.customer_id is not null or coalesce(q.person_phone,'') <> '' or coalesce(q.person_email,'') <> '')
     and not q.hidden and not q.settled and not q.came_back and q.maybe_same_as is null
     and q.cited = '{}' and q.auto_tries < 3 and (q.raising_at is null or q.raising_at < now() - interval '10 minutes')
     and not exists (select 1 from postsales.query_tickets t where t.query_id = q.id)
     and not exists (select 1 from postsales.query_links l where l.query_id = q.id and l.channel in ('zoho','portal'))
   order by q.last_at limit 5 $f$;
