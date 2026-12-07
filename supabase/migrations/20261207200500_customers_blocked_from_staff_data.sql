-- CUSTOMERS CAN ONLY REACH CUSTOMER-PORTAL DATA (7 Dec 2026).
-- A customer's portal login is an ordinary Supabase "authenticated" user, the same database role as
-- staff. The cust.* tables are correctly limited to the customer's own rows, but many staff tables
-- were open to ANY signed-in user (policies "using (true)" / auth.role()='authenticated', or no RLS at
-- all), so a customer using the public API key with their own login could read - and on several
-- tables change - staff data. Checked as a real customer login on 7 Dec: 183 legal cases, 42 finance
-- transactions, the mail log and 857 CRM performance rows were readable; fin_transactions / mis_cases
-- could be updated or deleted. No staff account is linked to a customer record (0 of 44 customer
-- logins), so "not a customer" never blocks an employee.
--
-- What this does, in every schema the API exposes except cust (whose own policies stay as they are):
--  1. Tables with RLS on: a RESTRICTIVE policy no_customer_access - every existing policy still
--     applies to staff exactly as before; for a customer login nothing passes.
--  2. Tables with RLS off that the API roles can reach: RLS switched on with an all-open policy
--     (so nothing changes for staff, anon or jobs) plus the same restrictive policy.
--  3. Views that run with their owner's rights (RLS does not apply to them): wrapped as
--     select * from (<the same query>) where not a customer - same columns, same rights, same grants.
-- Customers' own portal uses only cust.*, app.* functions and edge functions, so it is unaffected.

do $$
declare
  r record; v_def text; n_rls int := 0; n_norls int := 0; n_views int := 0;
  v_schemas text[] := array['public','acc','adm','doc','hr','crm','proj','comp','kraya','rec','fin','inv','ast',
                            'con','cmp','sup','bud','recruit','camp','postsales','app','feedback','purchase','eng',
                            'accounts','rk','cpm','wam'];
begin
  -- 1 + 2: tables
  for r in
    select n.nspname s, c.relname t, c.relrowsecurity rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r','p') and n.nspname = any(v_schemas)
       and (has_table_privilege('authenticated', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'insert')
         or has_table_privilege('authenticated', c.oid, 'update') or has_table_privilege('authenticated', c.oid, 'delete'))
  loop
    if not r.rls then
      execute format('alter table %I.%I enable row level security', r.s, r.t);
      execute format('drop policy if exists open_as_before on %I.%I', r.s, r.t);
      execute format('create policy open_as_before on %I.%I for all using (true) with check (true)', r.s, r.t);
      n_norls := n_norls + 1;
    else
      n_rls := n_rls + 1;
    end if;
    execute format('drop policy if exists no_customer_access on %I.%I', r.s, r.t);
    execute format('create policy no_customer_access on %I.%I as restrictive for all to authenticated '
                   'using ((select not app.is_customer())) with check ((select not app.is_customer()))', r.s, r.t);
  end loop;

  -- 3: owner-rights views
  for r in
    select n.nspname s, c.relname t, c.oid
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind = 'v' and n.nspname = any(v_schemas)
       and coalesce(array_to_string(c.reloptions, ','), '') not ilike '%security_invoker=true%'
       and has_table_privilege('authenticated', c.oid, 'select')
       -- a view the app writes through (acc.google_connections, public.dg_*_public - public flat
       -- inventory and staff Gmail status) would stop accepting writes once wrapped: left as it is
       and not exists (select 1 from information_schema.views iv where iv.table_schema = n.nspname and iv.table_name = c.relname
                        and (iv.is_updatable = 'YES' or iv.is_insertable_into = 'YES'))
  loop
    v_def := rtrim(rtrim(pg_get_viewdef(r.oid, true)), ';');
    if v_def ilike '%app.is_customer()%' then continue; end if;   -- already wrapped
    execute format('create or replace view %I.%I as select q.* from (%s) q where (select not app.is_customer())', r.s, r.t, v_def);
    n_views := n_views + 1;
  end loop;

  raise notice 'no_customer_access: % tables with RLS, % tables given RLS, % views wrapped', n_rls, n_norls, n_views;
end $$;
