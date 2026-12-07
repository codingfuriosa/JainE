-- Booking Form Flow, step 6 "Date of Agreement": the owner is Prerna Gupta for now, not customercare1@.
-- Changed in the three places an owner lives: the step, and every instance's copy of it (person +
-- candidates). No tasks existed for step 6 at that point, so there were no ptask_assignees to move.
-- (Prerna is looked up by name, so this file carries no address; it was applied with her login.)

with p as (select lower(email) as email from acc.user_profile where full_name = 'Prerna Gupta' limit 1)
update acc.flow_steps set owner_email = (select email from p), owner_emails = array[(select email from p)]
 where flow_id = 41 and seq = 6 and exists (select 1 from p);

with p as (select lower(email) as email from acc.user_profile where full_name = 'Prerna Gupta' limit 1)
update acc.flow_case_steps cs
   set person = (select email from p), candidates = array[(select email from p)]
  from acc.flow_steps s
 where s.flow_id = 41 and s.seq = 6 and cs.step_id = s.id and cs.forwarded_at is null and exists (select 1 from p);
