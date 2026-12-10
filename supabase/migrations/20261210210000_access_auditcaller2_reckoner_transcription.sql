-- Reckoner and Transcription module access for auditcaller2@thejaingroup.com, 10 Dec 2026.
-- Access to a module is adm.users.modules (app.has_module / allowedSet in 06-nav.js), matched on email.
-- They have not signed in yet and signing in does not create an adm.users row (adm.provision_new_user
-- only writes adm.user_permissions), so the row is created here; if it already exists the two modules
-- are added to what they have, nothing removed. Dashboard, Settings, Network and Scoreboard are always on.
insert into adm.users (email, level, active, modules)
values ('auditcaller2@thejaingroup.com', 'Employee', true, array['reckoner','transcription'])
on conflict (email) do update
   set modules = (select array(select distinct m from unnest(coalesce(adm.users.modules, '{}') || array['reckoner','transcription']) m order by m)),
       active = true;
