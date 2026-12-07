-- 7 Dec 2026, on the Administrator's word: Generate Form (Digital Booking Form links) is for the Administrator, Arijit Sarkar (Manager, Sales) and the whole Sales department.
-- (pdfCanGenerate() in src/core/24d-post-sales-digital-forms.js and staffUser() in supabase/functions/booking-form-public say the same.)
-- Applied live 7 Dec 2026. The test forms and links made until then (17 links, 11 submitted forms) were deleted the same day.
create or replace function acc.can_generate_booking_form()
returns boolean language sql stable security definer set search_path to '' as $$
  select lower(coalesce(app.current_user_email(),'')) in ('ayushruia1@gmail.com','agm.sales@thejaingroup.com')
      or exists (select 1 from acc.user_profile p where lower(p.email) = lower(app.current_user_email()) and 'Sales' = any(p.department))
$$;
