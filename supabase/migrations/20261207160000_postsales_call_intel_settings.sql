-- CALL INTELLIGENCE SETTINGS (7 Dec 2026). One switch for now: whether the AI drafts tickets from new calls.
-- It starts OFF. While it is off, nothing is read and no draft is made; while it is on, the AI writes DRAFTS only -
-- a person still has to publish each one. The two people who can see Call Intelligence can flip it from the tab.

create table if not exists postsales.call_intel_settings (
  key text primary key,
  value text not null,
  changed_by text,
  changed_at timestamptz not null default now());
alter table postsales.call_intel_settings enable row level security;
drop policy if exists call_intel_settings_read on postsales.call_intel_settings;
create policy call_intel_settings_read on postsales.call_intel_settings for select to authenticated using (postsales.can_see_call_intel());
grant select on postsales.call_intel_settings to authenticated;
grant select, insert, update, delete on postsales.call_intel_settings to service_role;
insert into postsales.call_intel_settings (key, value) values ('tickets_auto', 'off') on conflict (key) do nothing;

create or replace function postsales.set_tickets_auto(p_on boolean)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not postsales.can_see_call_intel() then raise exception 'not allowed'; end if;
  insert into postsales.call_intel_settings (key, value, changed_by, changed_at)
    values ('tickets_auto', case when p_on then 'on' else 'off' end, lower(app.current_user_email()), now())
    on conflict (key) do update set value = excluded.value, changed_by = excluded.changed_by, changed_at = now();
end $$;
revoke all on function postsales.set_tickets_auto(boolean) from public, anon;
grant execute on function postsales.set_tickets_auto(boolean) to authenticated;
