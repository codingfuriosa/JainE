-- "Date of Agreement" (and any other scheduled-date step): the Tracker only SHOWS the date. The owner
-- enters it on the step itself - they press Receive, then Done, and Done asks for the date.
--   * acc.wf_set_manual_date no longer finishes the step by itself and now refuses a step that has not
--     been received yet;
--   * a step of this kind cannot be finished (forwarded_at set - by wf_forward or wf_done, whoever calls
--     them) while it has no date, so the date cannot be skipped from any screen or bulk action.

create or replace function acc.wf_set_manual_date(p_case_step_id bigint, p_date date)
 returns void
 language plpgsql
 security definer
 set search_path to 'acc', 'public'
as $function$
declare v_email text := app.current_user_email(); v_owner text; v_flow bigint; v_recv timestamptz;
begin
  if v_email is null then raise exception 'not signed in'; end if;
  select s.owner_email, c.flow_id, cs.received_at into v_owner, v_flow, v_recv
    from acc.flow_case_steps cs
    join acc.flow_cases c on c.id = cs.case_id
    join acc.flow_steps s on s.flow_id = c.flow_id and s.seq = cs.seq
   where cs.id = p_case_step_id;
  if v_flow is null then raise exception 'step not found'; end if;
  if not (acc.wf_is_admin_dept() or lower(coalesce(v_owner,'')) = lower(v_email)) then
    raise exception 'Only the Administration department or this step''s owner can set that date';
  end if;
  if v_recv is null then
    raise exception 'Receive this step first - the date is entered after it has been received';
  end if;
  update acc.flow_case_steps
     set manual_date = p_date, manual_date_by = v_email, manual_date_at = now()
   where id = p_case_step_id;
end; $function$;

create or replace function acc.date_step_needs_date()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'acc', 'public'
as $function$
declare v_title text;
begin
  if new.manual_date is null then
    select s.title into v_title
      from acc.flow_cases c join acc.flow_steps s on s.flow_id = c.flow_id and s.seq = new.seq
     where c.id = new.case_id and s.is_manual_date;
    if found then
      raise exception 'Enter the date for "%" before finishing this step (use Done on the step).', v_title;
    end if;
  end if;
  return new;
end; $function$;

drop trigger if exists trg_date_step_needs_date on acc.flow_case_steps;
create trigger trg_date_step_needs_date
  before update of forwarded_at on acc.flow_case_steps
  for each row
  when (old.forwarded_at is null and new.forwarded_at is not null)
  execute function acc.date_step_needs_date();
