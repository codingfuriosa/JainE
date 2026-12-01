-- WHATSAPP TEMPLATES FOR THE WHOLE SALES AND PRE SALES DEPARTMENTS (1 Dec 2026). Since 27 Nov the page gives everyone in
-- those departments the Templates tab (06-nav.js watTplDept), and from 1 Dec that tab also lists the approved templates of
-- the projects with no drip sheet (Dream Valley, Eco City, One, Diamond ...) read from camp.wa_templates. Those people do
-- not hold the 'wa_templates' / 'campaigns' module, so the read policies also let in Sales and Pre Sales by department.
-- Read only; nothing else changes. Applied by one-time cron wa_tpl_sales_once 20:05 IST 1 Dec.
create or replace function camp.wa_sales_dept() returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from acc.user_profile p where lower(p.email) = lower(app.current_user_email())
                   and p.department && array['Sales','Pre Sales']::text[])
      or exists (select 1 from adm.users u where lower(u.email) = lower(app.current_user_email()) and u.active
                   and u.department && array['Sales','Pre Sales']::text[])
$$;
revoke all on function camp.wa_sales_dept() from public, anon;
grant execute on function camp.wa_sales_dept() to authenticated;
drop policy if exists wa_templates_read on camp.wa_templates;
create policy wa_templates_read on camp.wa_templates for select to authenticated
  using ((select app.has_module('wa_templates')) or (select app.has_module('campaigns')) or (select camp.wa_sales_dept()));
drop policy if exists wa_accounts_read on camp.wa_accounts;
create policy wa_accounts_read on camp.wa_accounts for select to authenticated
  using ((select app.has_module('wa_templates')) or (select app.has_module('campaigns')) or (select camp.wa_sales_dept()));
notify pgrst, 'reload schema';
