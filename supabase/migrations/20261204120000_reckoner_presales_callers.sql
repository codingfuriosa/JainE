-- Reckoner access for the Pre-Sales callers (4 Dec 2026).
-- Access to a module is adm.users.modules (app.has_module / allowedSet in 06-nav.js), matched on email.
-- Users already in adm.users get 'reckoner' added to what they have. Users with no row yet (some have
-- never signed in) get a row now with the baseline modules everyone without a row already gets
-- (DEFAULT_MODULES in 06-nav.js) plus 'reckoner', so they see it the first time they sign in.
with e(email) as (values
  ('system6thejaingroup@gmail.com'),
  ('jaingroupcaller1@thejaingroup.com'),
  ('jaingroupcaller2@thejaingroup.com'),
  ('jaingroupcaller3@thejaingroup.com'),
  ('jaingroupcaller4@thejaingroup.com'),
  ('jaingroupcaller6@thejaingroup.com'),
  ('jaingroupcaller7@thejaingroup.com'),
  ('jaingroupcaller8@thejaingroup.com'),
  ('jaingroupcaller9@thejaingroup.com'),
  ('jaingroupcaller11@thejaingroup.com'),
  ('mgr.presales@thejaingroup.com')
), upd as (
  update adm.users u
     set modules = coalesce(u.modules, array['dashboard','tasks','projects','settings','network','scheduling']) || array['reckoner']
    from e
   where u.email = e.email
     and not ('reckoner' = any(coalesce(u.modules, '{}')))
  returning u.email
)
insert into adm.users (email, full_name, active, modules)
select e.email, p.full_name, true, array['dashboard','tasks','projects','settings','network','scheduling','reckoner']
  from e
  left join acc.user_profile p on lower(p.email) = e.email
 where not exists (select 1 from adm.users u where lower(u.email) = e.email);
