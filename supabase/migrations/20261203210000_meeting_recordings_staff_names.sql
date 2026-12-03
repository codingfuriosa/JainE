-- 3 Dec 2026: the AI that writes a meeting's suggestions was given "everyone in the company" from adm.users.full_name,
-- which only 11 of the 90 active users have filled - Riya, Manash, Sriyans and most others were missing, so a task said
-- to "Shreyansh" could not be given to Sriyans Ruia, and one was given to the wrong person. The page names people with
-- acc.people() (the user's own profile and sign-in names too); the AI now gets the same names.
create or replace function ops.rec_staff()
returns jsonb
language sql stable security definer
set search_path to 'public'
as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'dept', x.dept, 'title', x.title) order by x.name), '[]'::jsonb)
    from (select distinct on (lower(u.email))
                 btrim(coalesce(nullif(btrim(u.full_name), ''), nullif(btrim(pr.full_name), ''),
                                nullif(btrim(au.raw_user_meta_data->>'full_name'), ''), nullif(btrim(au.raw_user_meta_data->>'name'), ''))) as name,
                 coalesce(array_to_string(coalesce(pr.department, u.department), ', '), '') as dept,
                 coalesce(u.job_title, '') as title
            from adm.users u
            left join auth.users au on lower(au.email) = lower(u.email)
            left join acc.user_profile pr on lower(pr.email) = lower(u.email)
           where u.active
           order by lower(u.email)) x
   where x.name is not null and x.name <> '';
$$;
revoke all on function ops.rec_staff() from public, anon, authenticated;

-- the four functions that hand a recording to the edge function: their staff list -> ops.rec_staff()
do $$
declare f text; d text; n text;
begin
  foreach f in array array['public.ops_rec_claim', 'public.ops_rec_claim_an', 'public.ops_rec_claim_en', 'public.ops_rec_context'] loop
    select pg_get_functiondef(f::regproc) into d;
    n := regexp_replace(d, $re$coalesce\(\(select jsonb_agg\(jsonb_build_object\('name', u\.full_name.*?nullif\(btrim\(u\.full_name\), ''\) is not null\), '\[\]'::jsonb\)$re$, 'ops.rec_staff()');
    if n = d then raise exception 'staff list not found in %', f; end if;
    execute n;
  end loop;
end $$;
