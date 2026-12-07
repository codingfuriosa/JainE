-- A banker was marked as one of our own numbers (7 Dec 2026, found on the first audit of what the call reading
-- marked internal). The rule "the call was read as a colleague and the agent has the number saved under a name"
-- was too loose: one reading that says "staff" on a number saved as "... banker" is enough to hide a loan officer.
-- The rule is now:
--   * a number is marked internal from the calls only when at least TWO calls on it were read as a colleague AND
--     those outnumber every other reading of that number (customer, vendor, prospect, other); and
--   * never when the agent's saved name says what the person is outside the company (banker, bank, advocate,
--     lawyer, broker, finance, loan).
-- The one wrongly marked number is undone and remembered as "not ours"; its calls are read afresh.

create or replace function postsales.fill_call_links() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  l10 text; lab text; v record; n_staff integer; n_other integer; nm text;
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

  -- a colleague identified FROM THE CALLS becomes one of our own numbers - on repeated evidence, not on one reading
  if not new.is_internal and new.party = 'staff' and coalesce(new.identity_method, '') <> 'manual' and length(l10) = 10
     and coalesce(new.phonebook_name, '') !~* '(banker|bank|advocate|lawyer|broker|finance|loan)'
     and not exists (select 1 from postsales.not_internal_numbers x where x.last10 = l10) then
    select count(*) filter (where c.party = 'staff'),
           count(*) filter (where c.party is not null and c.party <> 'staff')
      into n_staff, n_other
      from postsales.agent_calls c
     where c.call_id <> new.call_id and postsales.last10(coalesce(c.phone_e164, c.number)) = l10;
    n_staff := n_staff + 1;                     -- this call
    if n_staff >= 2 and n_staff > n_other then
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

-- undo what the old rule got wrong: a number marked from the calls whose saved name says it is outside the company.
-- (Numbers marked on a single reading that look right - "Anand H. O", "Aditya Dwc" - are left; the new rule
-- would wait for a second reading, but hiding those calls was the right result.)
-- Separate statements on purpose: the calls' own trigger must see the number already gone from internal_numbers.
create temp table _wrong on commit drop as
select i.last10
  from postsales.internal_numbers i
 where i.source = 'identified from calls'
   and i.label ~* '(banker|bank|advocate|lawyer|broker|finance|loan)';

insert into postsales.not_internal_numbers (last10, decided_by)
select last10, 'rule tightened 7 Dec 2026' from _wrong
on conflict (last10) do nothing;

delete from postsales.internal_numbers where last10 in (select last10 from _wrong);

update postsales.agent_calls
   set party = null, party_reason = null, identity_method = null, identity_confidence = null, identity_reason = null,
       identity_candidates = null, identity_error = null, identity_tries = 0, is_internal = false
 where postsales.last10(coalesce(phone_e164, number)) in (select last10 from _wrong)
   and coalesce(identity_method, '') <> 'manual';
