-- CP BOOKING MONITORING - payout bills from JainE's Bill Recording (26 Nov 2026, Ayush: "Yes, automate it").
-- Every night (01:30 IST) cpm.bill_match() reads JainE Bill Recording cases (acc.flow_cases, Vendor / Bill Date / Amount)
-- not used yet, and fills a payout's Doc ID (the JainE Id) and, if empty, its bill date:
--   CP brokerage : the bill's amount = the booking's brokerage, or brokerage + 18% GST (the vendor is often a person,
--                  e.g. Saikat Chowdhury bills for Property Beach, so the amount decides); exactly one open booking fits.
--   Executive    : the bill's amount = half the booking's incentive AND the vendor is the booking's CP executive (first
--                  name alike, and surname when the tracker has one); goes to the 50% payout first, then the full one;
--                  exactly one booking fits.
-- Anything that fits more than one booking is left alone (never a wrong Id). Payout dates are not guessed.
-- Dry run 26 Nov on today's data: found 7 of the 9 Ids filled by hand that day, nothing wrong.
create or replace function cpm.bill_match() returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; s record; n int; out jsonb := '[]'::jsonb;
begin
  for f in
    select c.jaine_id, c.created_at::date cdate,
           max(case when e->>'label' = 'Vendor' then e->>'value' end) vendor,
           max(case when e->>'label' = 'Bill Date' then e->>'value' end) bdate,
           nullif(regexp_replace(max(case when e->>'label' = 'Amount' then e->>'value' end), '[^0-9.]', '', 'g'), '')::numeric amt
      from acc.flow_cases c, jsonb_array_elements(case when jsonb_typeof(c.trigger_details) = 'array' then c.trigger_details else '[]'::jsonb end) e
     where c.title ilike '%bill record%' and c.created_at > now() - interval '120 days'
       and not exists (select 1 from cpm.payouts p where p.doc_id = c.jaine_id::text)
     group by c.jaine_id, c.created_at order by c.jaine_id
  loop
    if f.amt is null or f.amt <= 0 then continue; end if;
    -- open slots this bill fits
    create temp table if not exists cpm_fit (bid uuid, kind text, amt numeric) on commit drop;
    truncate cpm_fit;
    insert into cpm_fit
    select b.id, 'brokerage', s1.amount
      from cpm.bookings b join cpm.calc_snapshots s1 on s1.booking_id = b.id and s1.kind = 'brokerage' and s1.is_current and s1.amount > 0
      left join cpm.payouts p on p.booking_id = b.id and p.kind = 'brokerage'
     where b.unit_status = 'Active' and p.doc_id is null
       and (abs(f.amt - s1.amount) <= 2 or abs(f.amt - round(s1.amount * 1.18, 2)) <= 2)
       and coalesce(nullif(f.bdate,'')::date, f.cdate) >= b.booking_date;
    insert into cpm_fit
    select b.id, case when p5.doc_id is null then 'exec50' else 'execfull' end, s2.amount / 2
      from cpm.bookings b join cpm.calc_snapshots s2 on s2.booking_id = b.id and s2.kind = 'incentive' and s2.is_current and s2.amount > 0
      left join cpm.payouts p5 on p5.booking_id = b.id and p5.kind = 'exec50'
      left join cpm.payouts pf on pf.booking_id = b.id and pf.kind = 'execfull'
     where b.unit_status = 'Active' and (p5.doc_id is null or pf.doc_id is null)
       and abs(f.amt - s2.amount / 2) <= 1
       and coalesce(nullif(f.bdate,'')::date, f.cdate) >= b.booking_date - 7
       and b.cp_executive is not null
       and extensions.similarity(lower(split_part(trim(b.cp_executive), ' ', 1)), lower(split_part(trim(f.vendor), ' ', 1))) >= 0.45
       and (position(' ' in trim(b.cp_executive)) = 0
            or extensions.similarity(lower(regexp_replace(trim(b.cp_executive), '^.*\s', '')), lower(regexp_replace(trim(f.vendor), '^.*\s', ''))) >= 0.4);
    -- one bill for the whole incentive (a 100% claim, e.g. Ajoy Das 25,000 = JainE 236) fills both executive payouts
    insert into cpm_fit
    select b.id, 'both', s2.amount / 2
      from cpm.bookings b join cpm.calc_snapshots s2 on s2.booking_id = b.id and s2.kind = 'incentive' and s2.is_current and s2.amount > 0
      left join cpm.payouts p5 on p5.booking_id = b.id and p5.kind = 'exec50'
      left join cpm.payouts pf on pf.booking_id = b.id and pf.kind = 'execfull'
     where b.unit_status = 'Active' and p5.doc_id is null and pf.doc_id is null
       and abs(f.amt - s2.amount) <= 1
       and coalesce(nullif(f.bdate,'')::date, f.cdate) >= b.booking_date - 7
       and b.cp_executive is not null
       and extensions.similarity(lower(split_part(trim(b.cp_executive), ' ', 1)), lower(split_part(trim(f.vendor), ' ', 1))) >= 0.45
       and (position(' ' in trim(b.cp_executive)) = 0
            or extensions.similarity(lower(regexp_replace(trim(b.cp_executive), '^.*\s', '')), lower(regexp_replace(trim(f.vendor), '^.*\s', ''))) >= 0.4);
    select count(*) into n from cpm_fit;
    if n <> 1 then
      if n > 1 then out := out || jsonb_build_object('jaine_id', f.jaine_id, 'vendor', f.vendor, 'amount', f.amt, 'result', n || ' bookings fit - left for a person'); end if;
      continue;
    end if;
    select * into s from cpm_fit;
    insert into cpm.payouts (booking_id, kind, bill_date, doc_id, amount, updated_by, updated_at)
    select s.bid, k, coalesce(nullif(f.bdate,'')::date, f.cdate), f.jaine_id::text, s.amt, 'JainE Bill Recording', now()
      from unnest(case when s.kind = 'both' then array['exec50','execfull'] else array[s.kind] end) k
    on conflict (booking_id, kind) do update set doc_id = excluded.doc_id, bill_date = coalesce(cpm.payouts.bill_date, excluded.bill_date),
           updated_by = excluded.updated_by, updated_at = now();
    out := out || jsonb_build_object('jaine_id', f.jaine_id, 'vendor', f.vendor, 'amount', f.amt, 'kind', s.kind,
                                     'client', (select client_name from cpm.bookings where id = s.bid), 'result', 'filled');
  end loop;
  insert into cpm.settings (key, value, updated_at) values ('last_bill_match', now()::text || ' ' || out::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return out;
end $$;
revoke all on function cpm.bill_match() from public, anon, authenticated;

select cron.unschedule('cpm_bill_match_daily') where exists (select 1 from cron.job where jobname = 'cpm_bill_match_daily');
select cron.schedule('cpm_bill_match_daily', '0 20 * * *', $c$ select cpm.bill_match(); $c$);   -- 01:30 IST
select cpm.bill_match();
