-- CP portal security test, 1 Dec 2026: 25 of 26 checks passed. The one gap: the 120-a-minute limit counted only SUCCESSFUL visits, so
-- wrong-link guesses were never logged or slowed down. (A link is 32 random bytes, so guessing is not practical - but it is closed now.)
-- Now every wrong link is logged too (portal_id empty, what = 'bad link'), and one address gets at most 20 wrong links a minute
-- (still 120 requests a minute in all). Applied by one-time cron 20:20 IST 1 Dec (no DDL in office hours).
alter table cpm.cp_portal_access alter column portal_id drop not null;
create or replace function cpm.portal_open(p_hash text, p_what text, p_ip text, p_agent text) returns uuid language plpgsql security definer set search_path = '' as $$
declare pid uuid; ip text := cpm.token_hash(coalesce(p_ip,''));
begin
  if (select count(*) from cpm.cp_portal_access where ip_hash = ip and at > now() - interval '1 minute') >= 120 then raise exception 'rate'; end if;
  if (select count(*) from cpm.cp_portal_access where ip_hash = ip and portal_id is null and at > now() - interval '1 minute') >= 20 then raise exception 'rate'; end if;
  select id into pid from cpm.cp_portals where token_hash = p_hash and status = 'Enabled';
  if pid is null then
    insert into cpm.cp_portal_access (portal_id, what, ip_hash, agent) values (null, 'bad link', ip, left(p_agent, 120));
    return null;
  end if;
  insert into cpm.cp_portal_access (portal_id, what, ip_hash, agent) values (pid, left(p_what, 40), ip, left(p_agent, 120));
  update cpm.cp_portals set last_accessed_at = now() where id = pid;
  return pid;
end $$;
