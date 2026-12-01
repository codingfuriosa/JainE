-- The sync function writes as the service role. A brand new schema does not inherit the default
-- privileges the older tables were created under, so the grants are made explicitly here.
-- (Found the hard way: the first live run came back "permission denied for table agent_calls".)
grant usage on schema postsales to service_role;
grant select, insert, update, delete on
  postsales.agent_calls, postsales.call_agents, postsales.call_sync_runs to service_role;
grant usage, select on all sequences in schema postsales to service_role;
grant execute on function postsales.can_see_calls() to authenticated, service_role;
