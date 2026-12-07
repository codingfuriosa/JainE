-- WHAT THE NEW FEATURES TAB ASKS: not "was it used" but "did it stick".
--
-- A feature's first week always looks busy - it gets announced, people open it once, the number
-- goes up. The honest question a fortnight later is whether anyone is still using it, and whether
-- it reached more than the one person standing next to whoever built it. So every row carries BOTH
-- the total since release and the last seven days, and the count of PEOPLE beside the count of
-- uses: ten uses by one person is a habit of one, not an adopted feature.
--
-- Same door as the rest of Usability: Systems and the Administrator, refused in the database.
create or replace function public.erp_new_features_report(p_days integer default 90)
returns table(
  feature_key   text,
  module_label  text,
  tab           text,
  feature       text,
  released_at   timestamptz,
  days_live     integer,
  first_user    text,
  first_dept    text,
  users_since   bigint,
  uses_since    bigint,
  users_7d      bigint,
  uses_7d       bigint,
  last_used     timestamptz,
  depts         text,
  band          text
)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (app.is_superadmin()
          or exists(select 1 from adm.users u
                     where u.email = app.current_user_email()
                       and u.active
                       and 'usability' = any(coalesce(u.modules,'{}')))) then
    raise exception 'Usability is limited to the Systems department';
  end if;

  return query
  select r.feature_key,
         coalesce(r.module_label, r.module_id, '—'),
         coalesce(nullif(r.tab,''), '—'),
         coalesce(nullif(r.feature,''), r.feature_key),
         r.released_at,
         greatest(1, (current_date - (r.released_at at time zone 'Asia/Kolkata')::date))::integer as days_live,
         r.first_user, r.first_dept,
         coalesce(a.users, 0), coalesce(a.uses, 0),
         coalesce(w.users, 0), coalesce(w.uses, 0),
         a.last_used,
         coalesce(a.depts, '—'),
         -- "Died off" is its own state, not a low number: it was used after release and stopped.
         case
           when coalesce(a.uses,0) = 0 then 'Inactive'
           when coalesce(w.uses,0) = 0 then 'Died off'
           when (a.uses * 30.0 / greatest(1,(current_date - (r.released_at at time zone 'Asia/Kolkata')::date))) <= 5  then 'Less'
           when (a.uses * 30.0 / greatest(1,(current_date - (r.released_at at time zone 'Asia/Kolkata')::date))) <= 30 then 'Active'
           else 'Very Active' end as band
    from public.erp_feature_release r
    left join lateral (
      select count(*) as uses,
             count(distinct lower(e.user_email)) as users,
             max(e.occurred_at) as last_used,
             string_agg(distinct e.department, ', ' order by e.department) as depts
        from public.erp_usage_events e
       where e.feature_key = r.feature_key
         and e.occurred_at >= r.released_at
         and not public.erp_is_systems_person(e.user_email)
    ) a on true
    left join lateral (
      select count(*) as uses, count(distinct lower(e.user_email)) as users
        from public.erp_usage_events e
       where e.feature_key = r.feature_key
         and e.occurred_at >= now() - interval '7 days'
         and not public.erp_is_systems_person(e.user_email)
    ) w on true
   where (r.released_at at time zone 'Asia/Kolkata')::date >= current_date - greatest(p_days, 1)
   order by r.released_at desc;
end $$;

grant execute on function public.erp_new_features_report(integer) to authenticated;