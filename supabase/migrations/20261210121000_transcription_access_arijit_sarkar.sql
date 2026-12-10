-- Transcription module access for Arijit Sarkar (agm.sales@thejaingroup.com), 10 Dec 2026.
-- Access to a module is adm.users.modules (app.has_module / allowedSet in 06-nav.js), matched on email.
-- Their row already exists; 'transcription' is added to the modules they already have, nothing removed.
update adm.users
   set modules = coalesce(modules, '{}') || array['transcription']
 where lower(email) = 'agm.sales@thejaingroup.com'
   and not ('transcription' = any(coalesce(modules, '{}')));
