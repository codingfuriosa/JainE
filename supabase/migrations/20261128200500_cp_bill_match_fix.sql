-- 28 Nov: cpm.bill_match failed on 27 Nov 20:00 IST ('record "p" is not assigned yet'): the payouts alias p clashed
-- with the record variable p. Alias renamed to po; same function otherwise. Applied by one-time cron 20:05 IST 28 Nov.
create or replace function cpm.bill_match() returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; p record; pid bigint; n int; bk record; out jsonb := '[]'::jsonb; x record;
begin
  -- 4. CP brokerage bills
  for f in
    select c.jaine_id, c.created_at::date cdate,
           max(case when e->>'label' = 'Vendor' then e->>'value' end) vendor,
           max(case when e->>'label' = 'Bill Date' then e->>'value' end) bdate,
           nullif(regexp_replace(max(case when e->>'label' = 'Amount' then e->>'value' end), '[^0-9.]', '', 'g'), '')::numeric amt
      from acc.flow_cases c, jsonb_array_elements(case when jsonb_typeof(c.trigger_details) = 'array' then c.trigger_details else '[]'::jsonb end) e
     where c.title ilike '%bill record%' and c.created_at > now() - interval '120 days'
       and not exists (select 1 from cpm.payouts po where po.doc_id = c.jaine_id::text)
     group by c.jaine_id, c.created_at order by c.jaine_id
  loop
    if f.amt is null or f.amt <= 0 or f.vendor is null then continue; end if;
    -- which CP: the vendor is the CP's name, or a name that CP's brokerage bills came under before
    select count(distinct id), min(id) into n, pid from (
      select pt.id from cpm.partners pt where extensions.similarity(cpm.norm(pt.name), cpm.norm(f.vendor)) >= 0.45
      union
      select b.partner_id from cpm.payouts po join cpm.bookings b on b.id = po.booking_id
        join lateral (select max(case when e->>'label' = 'Vendor' then e->>'value' end) v from acc.flow_cases c2, jsonb_array_elements(case when jsonb_typeof(c2.trigger_details) = 'array' then c2.trigger_details else '[]'::jsonb end) e where c2.jaine_id::text = po.doc_id) vv on true
       where po.kind = 'brokerage' and po.doc_id is not null and cpm.norm(vv.v) = cpm.norm(f.vendor) and b.partner_id is not null) s;
    if n <> 1 then continue; end if;
    -- that CP's latest booking still without a brokerage bill
    select b.id, b.client_name, s1.amount into bk from cpm.bookings b
      join cpm.calc_snapshots s1 on s1.booking_id = b.id and s1.kind = 'brokerage' and s1.is_current and s1.amount > 0
      left join cpm.payouts po on po.booking_id = b.id and po.kind = 'brokerage'
     where b.partner_id = pid and b.unit_status = 'Active' and po.doc_id is null
     order by b.booking_date desc, b.created_at desc limit 1;
    if bk.id is null then continue; end if;
    if abs(f.amt - bk.amount) <= bk.amount * 0.03 or abs(f.amt - bk.amount * 1.18) <= bk.amount * 1.18 * 0.03 then
      insert into cpm.payouts (booking_id, kind, bill_date, doc_id, amount, updated_by, updated_at)
      values (bk.id, 'brokerage', coalesce(nullif(f.bdate,'')::date, f.cdate), f.jaine_id::text, bk.amount, 'JainE Bill Recording', now())
      on conflict (booking_id, kind) do update set doc_id = excluded.doc_id, bill_date = coalesce(cpm.payouts.bill_date, excluded.bill_date), updated_by = excluded.updated_by, updated_at = now();
      out := out || jsonb_build_object('jaine_id', f.jaine_id, 'vendor', f.vendor, 'amount', f.amt, 'kind', 'brokerage', 'client', bk.client_name, 'result', 'filled');
    end if;
  end loop;
  -- 5. executive bills: each executive payout with a form date and no Doc ID gets the latest bill in that executive's name
  for x in
    select po.booking_id, po.kind, po.bill_date, b.cp_executive, b.client_name from cpm.payouts po join cpm.bookings b on b.id = po.booking_id
     where po.kind in ('exec50','execfull') and po.doc_id is null and po.bill_date is not null and b.cp_executive is not null
     order by po.bill_date
  loop
    select c.jaine_id, max(case when e->>'label' = 'Vendor' then e->>'value' end) vendor into f
      from acc.flow_cases c, jsonb_array_elements(case when jsonb_typeof(c.trigger_details) = 'array' then c.trigger_details else '[]'::jsonb end) e
     where c.title ilike '%bill record%' and c.created_at::date >= x.bill_date - 3
       and not exists (select 1 from cpm.payouts po where po.doc_id = c.jaine_id::text)
     group by c.jaine_id
    having extensions.similarity(lower(split_part(trim(x.cp_executive), ' ', 1)), lower(split_part(trim(max(case when e->>'label' = 'Vendor' then e->>'value' end)), ' ', 1))) >= 0.45
       and (position(' ' in trim(x.cp_executive)) = 0
            or extensions.similarity(lower(regexp_replace(trim(x.cp_executive), '^.*\s', '')), lower(regexp_replace(trim(max(case when e->>'label' = 'Vendor' then e->>'value' end)), '^.*\s', ''))) >= 0.4)
     order by c.jaine_id desc limit 1;
    if not found then continue; end if;
    update cpm.payouts set doc_id = f.jaine_id::text, updated_by = 'JainE Bill Recording', updated_at = now() where booking_id = x.booking_id and kind = x.kind and doc_id is null;
    out := out || jsonb_build_object('jaine_id', f.jaine_id, 'vendor', f.vendor, 'kind', x.kind, 'client', x.client_name, 'result', 'filled');
  end loop;
  insert into cpm.settings (key, value, updated_at) values ('last_bill_match', now()::text || ' ' || out::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return out;
end $$;
revoke all on function cpm.bill_match() from public, anon, authenticated;

select cpm.bill_match();
