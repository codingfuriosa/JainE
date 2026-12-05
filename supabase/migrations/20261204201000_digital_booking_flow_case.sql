-- 4 Dec 2026 (Ayush): a submitted Digital Booking Form registers itself in the Booking Form Flow (flow 41, "Receiving Booking Form").
--
-- WHO RAISES IT. Not a Sales Executive: flow_cases.created_by is the made-up identity digitalbookingform@thejaingroup.com. It has no mailbox
-- and no login; accountability.js writes its name ("Digital Booking Form") instead of looking it up.
--
-- NO SEND BACK ON STEP 1 for those bookings (Ayush): "Send back" from the first step hands the case to whoever raised it, and that is not a person.
-- The button is hidden in accountability.js and acc.wf_reject refuses it here, so a stale page cannot do it either.
--
-- WHY A FUNCTION OF ITS OWN. acc.wf_create_instance needs a signed-in user (app.current_user_email()) and checks that user may raise the flow; the
-- customer's form has neither. This one is the same insert - the case, its five steps, the first step's task and its owners - for flow 41 only, with
-- no sign-in, callable by the service role only (the booking-form-public edge function). It is idempotent: one case per form, ever.
--
-- The case's one "Attachment" detail holds the files as comma-separated s3: paths, exactly like a form Sales uploads; trigger_details is what
-- trg_booking_audit_requeue and the booking check list read, so the cost sheet, PAN and Aadhaar get read the usual way.

alter table acc.digital_booking_forms
  add column if not exists flow_case_id bigint,
  add column if not exists flow_register jsonb;

create or replace function acc.wf_create_digital_booking_case(p_form_id uuid, p_attachment text)
 returns bigint
 language plpgsql
 security definer
 set search_path to 'acc', 'public'
as $function$
declare
  c_flow constant bigint := 41;
  c_by   constant text   := 'digitalbookingform@thejaingroup.com';
  v_flow acc.flows; v_form acc.digital_booking_forms; v_caseno int; v_case_id bigint;
  v_first acc.flow_case_steps; v_due timestamptz; v_task_id bigint; c text; v_details jsonb;
begin
  select * into v_form from acc.digital_booking_forms where id = p_form_id for update;
  if not found then raise exception 'form not found'; end if;
  if v_form.flow_case_id is not null then return v_form.flow_case_id; end if;   -- already registered
  if coalesce(btrim(p_attachment), '') = '' then raise exception 'no attachment'; end if;
  select * into v_flow from acc.flows where id = c_flow;
  if not found then raise exception 'workflow not found'; end if;

  v_details := jsonb_build_array(jsonb_build_object('label', 'Attachment', 'value', p_attachment));
  select coalesce(max(case_no), 0) + 1 into v_caseno from acc.flow_cases where flow_id = c_flow;
  insert into acc.flow_cases(flow_id, title, trigger_details, case_no, jaine_id, current_step, status, created_by, variant)
    values (c_flow, coalesce(v_flow.trigger_event, v_flow.name), v_details, v_caseno, null, 1, 'Pending', c_by, null)
    returning id into v_case_id;

  insert into acc.flow_case_steps(case_id, step_id, seq, title, person, candidates, duration_value, duration_unit, description, status)
  select v_case_id, st.id, st.seq, st.title,
         case when array_length(cand.list, 1) = 1 then cand.list[1] else null end,
         cand.list, st.duration_value, st.duration_unit, st.description, 'pending'
    from acc.flow_steps st
    cross join lateral (
      select coalesce(nullif(st.owner_emails, '{}'),
                      case when coalesce(st.owner_email, '') <> '' then array[st.owner_email] end,
                      '{}'::text[]) as list
    ) cand
   where st.flow_id = c_flow
   order by st.seq;

  select * into v_first from acc.flow_case_steps where case_id = v_case_id order by seq limit 1;
  if found and coalesce(array_length(v_first.candidates, 1), 0) > 0 then
    v_due := acc.wf_due(now(), v_first.duration_value, v_first.duration_unit);
    insert into acc.ptasks(title, description, due_date, order_index, flow_case_step_id, delegator, created_by)
      values (coalesce(v_flow.name, 'Workflow'),
              coalesce(v_flow.name, 'Workflow') || ': ' || coalesce(v_first.title, ''),
              (v_due at time zone 'Asia/Kolkata')::date, 0, v_first.id, c_by, c_by)
      returning id into v_task_id;   -- the description is renamed from the first file's name by acc.ptask_desc_from_flow, as for every booking
    update acc.flow_case_steps set task_id = v_task_id, appeared_at = now(), due_at = v_due, status = 'pending' where id = v_first.id;
    foreach c in array v_first.candidates loop
      insert into acc.ptask_assignees(task_id, email) values (v_task_id, c) on conflict do nothing;
      insert into acc.task_rank(task_id, viewer_email, rank)
        values (v_task_id, c, coalesce((select max(rank) from acc.task_rank where lower(viewer_email) = lower(c)), 0) + 1)
        on conflict (task_id, viewer_email) do nothing;
    end loop;
  end if;

  update acc.digital_booking_forms
     set flow_case_id = v_case_id, flow_register = jsonb_build_object('at', now(), 'case_no', v_caseno)
   where id = p_form_id;
  return v_case_id;
end; $function$;

revoke all on function acc.wf_create_digital_booking_case(uuid, text) from public, anon, authenticated;
grant execute on function acc.wf_create_digital_booking_case(uuid, text) to service_role;

-- acc.wf_reject refuses Send back from the first step of a Digital Booking Form booking. The live definition is patched in place (one guard
-- after the line that reads the raiser) so nothing else in it can drift from what is deployed.
do $do$
declare d text; marker text := E'  v_raiser := lower(nullif(btrim(coalesce(v_case.created_by,'''')),''''));';
begin
  select pg_get_functiondef(p.oid) into d
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'acc' and p.proname = 'wf_reject' and pg_get_function_identity_arguments(p.oid) = 'p_fcs_id bigint, p_reason text';
  if d is null then raise exception 'wf_reject not found'; end if;
  if position('DIGITAL_BOOKING_NO_SEND_BACK' in d) > 0 then return; end if;       -- already patched
  if position(marker in d) = 0 then raise exception 'wf_reject has changed: patch by hand'; end if;
  d := replace(d, marker, marker || E'\n  if v_raiser = ''digitalbookingform@thejaingroup.com'' and v.seq = v_first_seq then   -- DIGITAL_BOOKING_NO_SEND_BACK\n    raise exception ''A Digital Booking Form booking cannot be sent back from its first step.'';\n  end if;');
  execute d;
end $do$;

-- Sweeper: every minute, but it only calls the function when some form submitted since 4 Dec has no case yet. digital-form-flow (its own edge function,
-- so the live customer form is never touched) registers a form once its Responses PDF is built, or after 10 minutes without one.
select cron.unschedule('digital-booking-register-flow') where exists (select 1 from cron.job where jobname = 'digital-booking-register-flow');
select cron.schedule('digital-booking-register-flow', '* * * * *', $cron$
select net.http_post(url:='https://rkxsgtauigjrpcjkmccu.supabase.co/functions/v1/digital-form-flow',
  headers:=jsonb_build_object('Content-Type','application/json','apikey','sb_publishable_16E3r7KtxA7RMVdtm08gkA_DSEAo94n','x-ads-secret',(select value from acc.job_secrets where name='ads_daily')),
  body:=jsonb_build_object('action','register_all'),
  timeout_milliseconds:=60000)
where exists (select 1 from acc.digital_booking_forms f where f.flow_case_id is null and f.submitted_at > timestamptz '2026-12-04 00:00:00+05:30');
$cron$);
