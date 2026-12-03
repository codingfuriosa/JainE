-- 3 Dec 2026 (Ayush): "Name changes not to be kept". Farvision no longer rewrites the Client Name; the name stays as it was
-- entered (CRM / Booking Form / Excel / by hand). The Farvision cancellation date (same 2 Dec change) stays.
-- The 38 names rewritten at 20:05 IST 2 Dec were put back by hand at ~12:00 IST 3 Dec; part 2 puts back any that a
-- Farvision check renamed again during the day. Applied by one-time cron cpm_keep_names_once 20:05 IST 3 Dec.

-- 1. sync_one: drop the "client is named as Farvision names them" update
do $$ declare f text := pg_get_functiondef('cpm.sync_one(uuid,boolean)'::regprocedure); a int; z int; begin
  a := position('  update cpm.bookings x set client_name = v.nm' in f);
  z := position('x.client_name is distinct from v.nm;' in f);
  if a = 0 or z = 0 or z < a then raise exception 'sync_one text not as expected'; end if;
  f := substr(f, 1, a - 1) || substr(f, z + length('x.client_name is distinct from v.nm;') + 1);
  f := replace(f, '-- 2 Dec 2026: the client is named as Farvision names them; the cancellation date is Farvision''s',
                  '-- the cancellation date is Farvision''s (3 Dec 2026: the client name is never rewritten from Farvision)');
  if position('set client_name = v.nm' in f) > 0 then raise exception 'name update still there'; end if;
  execute f;
end $$;

-- 2. names Farvision renamed again before part 1 took effect go back to what they were before 20:05 IST 2 Dec
with orig as (
  select distinct on (a.row_id) a.row_id::text rid, a.before->>'client_name' was
  from cpm.audit a where a.tbl = 'bookings' and a.action = 'update' and a.at between '2026-12-02T14:30:00Z' and '2026-12-02T14:45:00Z'
   and (a.before->>'client_name') is distinct from (a.after->>'client_name') order by a.row_id, a.at),
renamed as (
  select distinct a.row_id::text rid from cpm.audit a
   where a.tbl = 'bookings' and a.action = 'update' and a.by is null and a.at > '2026-12-03T06:35:00Z'
     and (a.before->>'client_name') is distinct from (a.after->>'client_name'))
update cpm.bookings b set client_name = o.was, updated_at = now()
  from orig o join renamed r on r.rid = o.rid
 where b.id::text = o.rid and b.client_name is distinct from o.was;
