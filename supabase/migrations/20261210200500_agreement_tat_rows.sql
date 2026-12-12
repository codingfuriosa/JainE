-- Agreement TAT Report rows for the 'ps_tat' grant (10 Dec 2026, Ayush: give auditcaller2 "Post Sales but only Agreement TAT
-- will be visible"). The Farvision tables are readable only by Post Sales staff (app.is_custportal_staff), so an account holding
-- only 'ps_tat' gets just the columns this one report shows, and nothing else in cust.*. Same rows as repAgreementTat() in
-- postsales.js: current Farvision rows with an Agreement Date or booked on/after p_from, cancelled Post Sales bookings left out.
create or replace function postsales.agreement_tat_rows(p_from date)
returns table(booking_no text, booking_date date, agreement_date date, project text, tower text, unit_code text, contact_name text, co_applicant_name text)
language sql stable security definer set search_path to ''
as $f$
  select fc.booking_no::text, fc.booking_date::date, fc.agreement_date::date, p.name::text, u.tower::text, fc.unit_code::text,
         fc.contact_name::text, fc.co_applicant_name::text
  from cust.farvision_contacts fc
  left join cust.units u on u.id = fc.unit_id
  left join cust.projects p on p.id = u.project_id
  where (app.is_superadmin() or app.is_custportal_staff() or app.has_module('ps_tat') or app.has_module('postsales'))
    and fc.is_current and fc.deleted_at is null
    and (fc.agreement_date is not null or fc.booking_date >= p_from)
    and not exists (select 1 from postsales.bookings b where b.booking_no = fc.booking_no and b.status ilike '%cancel%')
  order by fc.booking_date desc, fc.id
$f$;
revoke all on function postsales.agreement_tat_rows(date) from public, anon;
grant execute on function postsales.agreement_tat_rows(date) to authenticated;
