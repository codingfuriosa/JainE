-- WHO THE ALERT GOES TO, answered by the database rather than by the mailer.
--
-- The first version of feature-release-alert read adm.users straight from the edge function and
-- fell over with "permission denied for schema adm" - the service role reaches acc and public
-- through PostgREST but not adm. It failed SILENTLY for two days because the path only runs when
-- there is something to announce: 46 cron runs all returned 200 saying "nothing new", and the
-- first run that had real news (7 Dec 2026, 07:05 UTC, six Campaign Analytics features opened by
-- Marketing) returned 500. Nothing was lost - unannounced rows stay unannounced until a run
-- succeeds - but it is a reminder that a path which only runs on the rare case is a path nobody
-- has tested.
--
-- Granting the schema would have fixed the symptom. This fixes the shape: the rule for "is this
-- person Systems" already existed in erp_is_systems_person(), and the mailer kept a second copy of
-- it in TypeScript. Now there is one definition, so the people who get told can never drift from
-- the people whose own use does not count as a release.
create or replace function public.erp_systems_recipients()
returns table(email text, full_name text)
language sql stable security definer set search_path to '' as $$
  select u.email,
         (select p.full_name from acc.user_profile p where lower(p.email) = lower(u.email))
    from adm.users u
   where u.active
     and 'Systems' = any(coalesce(u.department,'{}'))
   order by u.email;
$$;

revoke all on function public.erp_systems_recipients() from public, anon;
grant execute on function public.erp_systems_recipients() to service_role;
