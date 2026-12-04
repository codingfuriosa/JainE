-- CRM & SALES > MONTHLY REPORT (4 Dec 2026, Ayush): "a new Tab in CRM & Sales named Monthly Report, 2 sub tabs CRM &
-- FarVision ... monthly which Bookings have come, total, and Projects can be chosen ... rename it to Booked Leads".
-- CRM sub-tab = BOTH (asked): every Booking Form Flow entry (flow 41) as a row, with the CRM's own Booked count per project
-- beside it. FarVision sub-tab = every booking FarVision holds, by its booking date.
--
-- One read-only function so the page needs no access to the tables underneath (booking audits, FarVision contacts):
--   form : Booking Form entries whose booking date falls in [p_from, p_to] - the date printed on the form (the AI read),
--          else the CRM's booked-on date, else the day the entry was raised (IST)
--   crm  : the CRM's Booked count per business unit, all sources (camp.crm_source_daily level 0), same dates
--   fv   : FarVision bookings (cust.farvision_contacts, current rows) by booking date
-- Site executive = the CRM's Sales Executive on that lead's follow-ups (latest), when the lead is matched and known.

create or replace function acc.crm_monthly_report(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare v jsonb;
begin
  if app.current_user_email() is null or (select app.is_customer()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  with f as (
    select c.id, c.case_no, c.status, c.created_at, a.result r
      from acc.flow_cases c
      left join acc.booking_audits a on a.case_id = c.id
     where c.flow_id = 41
  ), d as (
    select f.*,
           coalesce(
             case when (r->'fields'->'booking_date'->>'value') ~ '^\d{1,2}/\d{1,2}/\d{4}$'
                  then to_date(r->'fields'->'booking_date'->>'value', 'DD/MM/YYYY') end,
             (r->'crm_lead'->>'booked_on')::timestamptz::date,
             (f.created_at at time zone 'Asia/Kolkata')::date) as bdate
      from f
  )
  select jsonb_build_object(
    'form', coalesce((select jsonb_agg(jsonb_build_object(
        'case_id', d.id, 'case_no', d.case_no, 'status', d.status, 'date', d.bdate,
        'client', nullif(d.r->'fields'->'customer_name'->>'value', 'NIL'),
        'phone', d.r->'crm_lead'->>'mobile',
        'project', coalesce(nullif(d.r->'fields'->'project_name'->>'value', 'NIL'), d.r->'crm_lead'->>'business_unit_name'),
        'block', nullif(d.r->'fields'->'block'->>'value', 'NIL'),
        'flat', nullif(d.r->'fields'->'flat'->>'value', 'NIL'),
        'lead_id', coalesce(d.r->'crm_lead'->>'lead_id', nullif(d.r->'fields'->'lead_id_on_form'->>'value', 'NIL')),
        'site_exec', (select fu.personnel_name from acc.crm_followups fu
                       where fu.lead_id::text = d.r->'crm_lead'->>'lead_id' and fu.personnel_role ilike '%sales%'
                       order by fu.communication_time desc nulls last limit 1),
        'check', d.r->'quality_gate'->>'verdict',
        'read', d.r is not null) order by d.bdate, d.case_no)
      from d where d.bdate between p_from and p_to), '[]'::jsonb),
    'crm', coalesce((select jsonb_agg(jsonb_build_object('project', s.business_unit, 'bk', s.bk) order by s.bk desc)
      from (select business_unit, sum(tot_bk)::int bk from camp.crm_source_daily
             where level = 0 and day between p_from and p_to group by business_unit having sum(tot_bk) > 0) s), '[]'::jsonb),
    'fv', coalesce((select jsonb_agg(jsonb_build_object(
        'date', fc.booking_date, 'client', fc.contact_name, 'co', fc.co_applicant_name, 'phone', fc.contact_phone,
        'project', p.name, 'tower', u.tower, 'unit', fc.unit_code, 'booking_no', fc.booking_no) order by fc.booking_date, fc.booking_no)
      from cust.farvision_contacts fc
      left join cust.units u on u.id = fc.unit_id
      left join cust.projects p on p.id = u.project_id
     where fc.is_current and fc.deleted_at is null and fc.booking_date between p_from and p_to), '[]'::jsonb)
  ) into v;
  return v;
end $$;
revoke all on function acc.crm_monthly_report(date, date) from public, anon;
grant execute on function acc.crm_monthly_report(date, date) to authenticated;
