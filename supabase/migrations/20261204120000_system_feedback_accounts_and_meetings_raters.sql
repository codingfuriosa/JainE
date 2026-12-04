-- System Feedbacks can now be rated by Accounts people and by JainE-Meetings users, for the feedbacks
-- addressed to them. Who sees and rates what is decided here, in the database:
--   * a feedback with no audience   -> Sales and Pre Sales (and digitalmarketing@), as before
--   * audience = department names   -> people in those departments (Post Sales, Accounts, ...)
--   * audience has 'JainE-Meetings' -> anyone on a JainE-Meetings meeting (ops_ws_is_participant)
-- Systems people never rate. Nothing else changes.

create or replace function feedback.is_meeting_user()
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select coalesce(public.ops_ws_is_participant(), false)
$function$;

create or replace function feedback.is_system_rater()
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select not feedback.is_systems()
     and (lower(coalesce(app.current_user_email(),'')) = 'digitalmarketing@thejaingroup.com'
          or feedback.my_depts() && array['Sales','Pre Sales','Post Sales','Accounts']::text[]
          or feedback.is_meeting_user())
$function$;

create or replace function feedback.item_for_me(p_audience text[])
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select case when p_audience is null or cardinality(p_audience) = 0
              then lower(coalesce(app.current_user_email(),'')) = 'digitalmarketing@thejaingroup.com'
                   or feedback.my_depts() && array['Sales','Pre Sales']::text[]
              else feedback.my_depts() && p_audience
                   or ('JainE-Meetings' = any(p_audience) and feedback.is_meeting_user()) end
$function$;

-- the two feedbacks that were Design forms
update feedback.system_items set audience = array['Accounts']      where id = 38 and title = 'Accounts Google Sheet automation';
update feedback.system_items set audience = array['JainE-Meetings'] where id = 39 and title = 'JainE-Meetings';
