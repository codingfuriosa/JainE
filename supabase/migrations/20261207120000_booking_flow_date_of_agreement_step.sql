-- Booking Form Flow (41): a "Date of Agreement" step on every booking.
--
-- WHY: Post Sales need somewhere to record the date the agreement was made, against each booking.
--
-- HOW: step 6 is a "scheduled date" step (is_manual_date). Its date shows in the Tracker; it is entered on
-- the step itself (see 20261207140000). Every booking already in the system gets the step
-- (wf_materialise_steps adds the missing row), and every new booking gets it from the workflow.
-- The step has no deadline (no_overdue): nobody is chased for it until sir decides on one.
-- (This file also first made saving the date finish the step; 20261207140000 replaces that.)

insert into acc.flow_steps(flow_id, seq, title, owner_email, owner_emails, duration_value, duration_unit,
                           description, is_manual_date, no_overdue)
select 41, 6, 'Date of Agreement', 'customercare1@thejaingroup.com', array['customercare1@thejaingroup.com'],
       15, 'days', 'Enter the date of the agreement.', true, true
 where not exists (select 1 from acc.flow_steps where flow_id = 41 and seq = 6);

select acc.wf_materialise_steps(id) from acc.flow_cases where flow_id = 41;
