-- STAFF MAIL INSIDE CUSTOMER TICKETS (found 26 Dec 2026). Zoho Desk also files our own staff's emails under a ticket as "incoming", with
-- no author type: replies to the customer, but also mail between colleagues (a cost approval, a remark from Legal). The portal
-- showed them to the customer as "You". A customer now gets only what they wrote themselves and what an agent sent from Zoho Desk.
create or replace function cust.thread_for_customer(p_ticket bigint, p_direction text, p_author_type text, p_author text) returns boolean
language sql stable security definer set search_path to '' as $f$
  select p_direction = 'out' or p_author_type = 'END_USER' or exists (
    select 1 from cust.support_tickets t left join cust.units u on u.id = t.unit_id join cust.customers c on c.id = coalesce(t.customer_id, u.customer_id),
           regexp_split_to_table(lower(c.full_name), '[^a-z]+') w
     where t.id = p_ticket and length(w) > 2 and w not in ('mrs','miss','and','the') and position(w in lower(coalesce(p_author, ''))) > 0) $f$;
revoke all on function cust.thread_for_customer(bigint, text, text, text) from public, anon;
grant execute on function cust.thread_for_customer(bigint, text, text, text) to authenticated;
drop policy if exists support_ticket_threads_no_staff_mail on cust.support_ticket_threads;
create policy support_ticket_threads_no_staff_mail on cust.support_ticket_threads as restrictive for select to authenticated
  using ((select not app.is_customer()) or cust.thread_for_customer(ticket_id, direction, author_type, author_name));
