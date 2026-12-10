-- BOOKING DOCUMENT EMAILS: EVERY POST SALES USER MAY EMAIL OR REJECT (10 Dec 2026, Ayush).
-- Until now acc.booking_doc_can_act() said yes to Pallabita Ghosh (customercare1@) only. Now it says yes to her and to
-- every active user in the Post Sales department who has the Post Sales module (customercare2, customercare3, mis, wecare).
-- The emails themselves still go out from Pallabita Ghosh's mailbox (CUSTOMER_MAIL_USER in customer-invite) - unchanged.
-- Applied by one-time cron job at 20:05 IST 10 Dec (schema change: no DDL in office hours).
create or replace function acc.booking_doc_can_act()
returns boolean
language sql stable security definer
set search_path to 'adm', 'acc', 'public'
as $function$
  select lower(coalesce(app.current_user_email(),'')) = 'customercare1@thejaingroup.com'
      or exists (select 1 from adm.users u
                  where lower(u.email) = lower(coalesce(app.current_user_email(),''))
                    and u.active
                    and 'Post Sales' = any(u.department)
                    and 'postsales' = any(u.modules));
$function$;
