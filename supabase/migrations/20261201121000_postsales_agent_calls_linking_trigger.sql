-- Fill in the two things FasterQ cannot tell us: which of our logins made the call, and which
-- customer was on the other end. Done as a trigger rather than in the sync function so a row is
-- right however it arrives - a backfill, a manual correction, a future webhook.
--
-- The customer match is a convenience and never a filter: of 132 numbers called in one sample week,
-- 26 were customers we hold. The rest are prospects, vendors and wrong numbers, and a call to one
-- of those is still a call that belongs in the list.
create or replace function postsales.fill_call_links()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  last10 text;
begin
  -- the agent: by FasterQ's own id first, by the SIM they were holding second
  if new.agent_email is null then
    select a.email into new.agent_email
      from postsales.call_agents a
     where a.agent_user_id = new.agent_user_id
     limit 1;
  end if;
  if new.agent_email is null and new.agent_phone is not null then
    select a.email into new.agent_email
      from postsales.call_agents a
     where right(regexp_replace(coalesce(a.agent_phone,''),'[^0-9]','','g'),10)
         = right(regexp_replace(new.agent_phone,'[^0-9]','','g'),10)
     limit 1;
  end if;

  -- the customer, by the last ten digits (we store 9831…, they send +919831…)
  if new.customer_id is null then
    last10 := right(regexp_replace(coalesce(new.phone_e164, new.number, ''),'[^0-9]','','g'),10);
    if length(last10) = 10 then
      select c.id into new.customer_id
        from cust.customers c
       where right(regexp_replace(coalesce(c.phone,''),'[^0-9]','','g'),10) = last10
       order by c.id
       limit 1;
    end if;
  end if;

  new.updated_at := now();
  return new;
end $$;

drop trigger if exists fill_call_links on postsales.agent_calls;
create trigger fill_call_links
  before insert or update on postsales.agent_calls
  for each row execute function postsales.fill_call_links();
