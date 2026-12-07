-- POST SALES CALLS: ANY STAFF MEMBER WE IDENTIFY IS MARKED INTERNAL (7 Dec 2026, sir: "if you identify any staff
-- member then you mark them internal").
-- Two ways a staff member is identified, and both now mark the number as one of our own:
--   1. The staff records. Every phone in acc.user_phone (the numbers our own users log in with) is one of ours.
--      sync_staff_numbers() adds them to internal_numbers (source 'staff record'); it runs daily and once now.
--   2. A call. When the call was read and the other person was a colleague, the number becomes internal if the
--      agent has it saved under a name, or if more than one call on that number was judged a colleague - one
--      anonymous reading is not enough to hide a number for good.
-- Anything marked wrongly is undone with "This is not one of our numbers" in the call's Who-is-this window; that
-- decision is remembered (not_internal_numbers) so neither rule marks the number again.

create table if not exists postsales.not_internal_numbers (
  last10 text primary key check (last10 ~ '^[0-9]{10}$'),
  decided_by text,
  decided_at timestamptz not null default now());
alter table postsales.not_internal_numbers enable row level security;
drop policy if exists not_internal_read on postsales.not_internal_numbers;
create policy not_internal_read on postsales.not_internal_numbers for select to authenticated using (postsales.can_see_calls());
grant select on postsales.not_internal_numbers to authenticated;
grant select, insert, update, delete on postsales.not_internal_numbers to service_role;

-- 1. the staff records
create or replace function postsales.sync_staff_numbers() returns integer
language plpgsql security definer set search_path to '' as $$
declare n integer;
begin
  with src as (
    select postsales.last10(u.phone) as l10,
           coalesce(nullif(btrim(p.full_name), ''), split_part(u.email, '@', 1)) as nm,
           lower(u.email) as em
      from acc.user_phone u
      left join acc.user_profile p on lower(p.email) = lower(u.email)
     where length(postsales.last10(u.phone)) = 10),
  ins as (
    insert into postsales.internal_numbers (last10, label, kind, email, source)
    select distinct on (s.l10) s.l10, s.nm || ' (staff)', 'staff', s.em, 'staff record'
      from src s
     where not exists (select 1 from postsales.not_internal_numbers x where x.last10 = s.l10)
       and not exists (select 1 from postsales.internal_numbers i where i.last10 = s.l10)
     order by s.l10, s.nm
    on conflict (last10) do nothing
    returning last10)
  select count(*) into n from ins;
  -- calls already in the log on those numbers: touching them lets the trigger mark them internal
  update postsales.agent_calls set is_internal = false
   where not is_internal
     and postsales.last10(coalesce(phone_e164, number)) in (select i.last10 from postsales.internal_numbers i where i.source = 'staff record');
  return n;
end $$;
revoke all on function postsales.sync_staff_numbers() from public, anon, authenticated;
grant execute on function postsales.sync_staff_numbers() to service_role;

-- 2. a colleague identified from a call
create or replace function postsales.fill_call_links() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  l10 text; lab text; v record; n integer; nm text;
begin
  -- the agent: by FasterQ's own id first, by the SIM they were holding second
  if new.agent_email is null then
    select a.email into new.agent_email from postsales.call_agents a where a.agent_user_id = new.agent_user_id limit 1;
  end if;
  if new.agent_email is null and new.agent_phone is not null then
    select a.email into new.agent_email from postsales.call_agents a
     where postsales.last10(a.agent_phone) = postsales.last10(new.agent_phone) limit 1;
  end if;

  l10 := postsales.last10(coalesce(new.phone_e164, new.number));

  -- 1. the organisation's own numbers
  new.is_internal := false; new.internal_label := null;
  if length(l10) = 10 then
    select i.label into lab from postsales.internal_numbers i where i.last10 = l10;
    if found then new.is_internal := true; new.internal_label := lab; end if;
  end if;

  -- a colleague identified FROM A CALL becomes one of our own numbers
  if not new.is_internal and new.party = 'staff' and coalesce(new.identity_method, '') <> 'manual' and length(l10) = 10
     and not exists (select 1 from postsales.not_internal_numbers x where x.last10 = l10) then
    select count(*) into n from postsales.agent_calls c
     where c.call_id <> new.call_id and c.party = 'staff'
       and postsales.last10(coalesce(c.phone_e164, c.number)) = l10;
    if n >= 1 or coalesce(new.phonebook_name, '') ~ '[A-Za-z]{3}' then
      nm := case when coalesce(new.phonebook_name, '') ~ '[A-Za-z]{3}' then btrim(new.phonebook_name)
                 else 'Colleague (identified from calls)' end;
      insert into postsales.internal_numbers (last10, label, kind, source)
        values (l10, nm, 'staff', 'identified from calls') on conflict (last10) do nothing;
      new.is_internal := true; new.internal_label := nm;
      -- the other calls on this number follow (each one's own trigger marks it)
      update postsales.agent_calls set is_internal = false
       where postsales.last10(coalesce(phone_e164, number)) = l10 and call_id <> new.call_id and not is_internal;
    end if;
  end if;

  if new.is_internal then
    if coalesce(new.identity_method, '') <> 'manual' then new.party := 'staff'; end if;
  elsif new.identity_method is null and new.party is null and length(l10) = 10 then
    -- 2. the number against every record of a buyer
    select * into v from postsales.identify_by_phone(l10);
    if v.outcome = 'single' then
      new.party := 'customer';
      new.unit_id := coalesce(v.unit_id, new.unit_id);
      new.customer_id := coalesce(new.customer_id, v.customer_id);
      new.contact_name := v.contact_name;
      new.identity_method := 'phone';
      new.identity_confidence := v.confidence;
      new.identity_reason := v.reason;
      new.identity_candidates := null;
      new.identified_at := now();
    elsif v.outcome = 'multiple' then
      new.customer_id := null; new.unit_id := null; new.contact_name := null;
      new.identity_candidates := v.candidates;
      new.identity_reason := v.reason;
    end if;
  end if;

  new.updated_at := now();
  return new;
end $$;

-- the Who-is-this window: marking a number ours forgets an earlier "not ours"; saying it is not ours remembers it
create or replace function postsales.mark_internal(p_number text, p_label text)
returns integer language plpgsql security definer set search_path to '' as $$
declare l10 text := postsales.last10(p_number); n integer;
begin
  if not postsales.can_see_calls() then raise exception 'not allowed'; end if;
  if length(l10) <> 10 then raise exception 'that is not a 10-digit number'; end if;
  delete from postsales.not_internal_numbers where last10 = l10;
  insert into postsales.internal_numbers (last10, label, kind, source, added_by)
    values (l10, coalesce(nullif(btrim(p_label), ''), 'Marked internal'), 'staff', 'marked in Call Recordings', lower(app.current_user_email()))
    on conflict (last10) do update set label = excluded.label;
  update postsales.agent_calls set is_internal = false where postsales.last10(coalesce(phone_e164, number)) = l10;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function postsales.unmark_internal(p_number text)
returns integer language plpgsql security definer set search_path to '' as $$
declare l10 text := postsales.last10(p_number); n integer;
begin
  if not postsales.can_see_calls() then raise exception 'not allowed'; end if;
  insert into postsales.not_internal_numbers (last10, decided_by) values (l10, lower(app.current_user_email()))
    on conflict (last10) do update set decided_by = excluded.decided_by, decided_at = now();
  delete from postsales.internal_numbers where last10 = l10;
  update postsales.agent_calls set party = null, identity_method = null
   where postsales.last10(coalesce(phone_e164, number)) = l10 and coalesce(identity_method, '') <> 'manual' and is_internal;
  update postsales.agent_calls set is_internal = false where postsales.last10(coalesce(phone_e164, number)) = l10;
  get diagnostics n = row_count;
  return n;
end $$;

-- run once now, and every day
select postsales.sync_staff_numbers();
select cron.schedule('postsales-sync-staff-numbers', '20 1 * * *', 'select postsales.sync_staff_numbers()');
