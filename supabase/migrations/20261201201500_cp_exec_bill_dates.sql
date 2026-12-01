-- CP Monitoring, 1 Dec 2026 (Ayush): "The JainE Id won't be manual. Invoice Date will be captured when the Invoice is generated or the
-- latest Invoice regarding that executive is first entered in Invoice Processing" (Bill Recording).
-- So an executive payout's Invoice Date is whichever comes first:
--   * the day JainE generates the invoice from the claim form (cpm.exec_claim_submit, already), or
--   * the day that executive's bill is first entered in Bill Recording - for an executive who never used the form.
-- cpm.exec_bill_dates(): every Bill Recording case since 1 Sep 2026 whose Vendor is a CP executive's name (first and last name alike)
-- and whose JainE Id is not used yet -> that executive's latest active booking still without an Exec 50% (else Exec Full) invoice
-- gets Invoice Date = the day the bill was entered and Doc ID = its JainE Id. Runs with the nightly bill match (01:30 IST).
-- Applied by one-time cron 20:15 IST 1 Dec (no DDL in office hours).
create or replace function cpm.exec_bill_dates() returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; b record; k text; out jsonb := '[]'::jsonb;
begin
  for f in
    select c.jaine_id, c.created_at, (c.created_at at time zone 'Asia/Kolkata')::date cdate, max(case when e->>'label' = 'Vendor' then e->>'value' end) vendor
      from acc.flow_cases c, jsonb_array_elements(case when jsonb_typeof(c.trigger_details) = 'array' then c.trigger_details else '[]'::jsonb end) e
     where c.title ilike '%bill record%' and c.created_at >= '2026-09-01'
       and not exists (select 1 from cpm.payouts po where po.doc_id = c.jaine_id::text)
     group by c.jaine_id, c.created_at order by c.created_at
  loop
    if f.vendor is null or position(' ' in trim(f.vendor)) = 0 then continue; end if;   -- a full name only (first + last)
    select bk.id, bk.client_name, (select po.kind from cpm.payouts po where po.booking_id = bk.id and po.kind = 'exec50' and po.bill_date is not null) has50 into b
      from cpm.bookings bk
     where bk.unit_status = 'Active' and bk.cp_executive is not null and position(' ' in trim(bk.cp_executive)) > 0
       and extensions.similarity(lower(split_part(trim(bk.cp_executive), ' ', 1)), lower(split_part(trim(f.vendor), ' ', 1))) >= 0.45
       and extensions.similarity(lower(regexp_replace(trim(bk.cp_executive), '^.*\s', '')), lower(regexp_replace(trim(f.vendor), '^.*\s', ''))) >= 0.4
       and bk.booking_date <= f.cdate
       and not exists (select 1 from cpm.payouts po where po.booking_id = bk.id and po.kind = 'execfull' and po.bill_date is not null)
     order by bk.booking_date desc limit 1;
    if b.id is null then continue; end if;
    k := case when b.has50 is null then 'exec50' else 'execfull' end;
    insert into cpm.payouts (booking_id, kind, bill_date, doc_id, updated_by, updated_at)
    values (b.id, k, f.cdate, f.jaine_id::text, 'JainE Bill Recording', now())
    on conflict (booking_id, kind) do update set bill_date = least(coalesce(cpm.payouts.bill_date, excluded.bill_date), excluded.bill_date),
      doc_id = coalesce(cpm.payouts.doc_id, excluded.doc_id), updated_by = excluded.updated_by, updated_at = now();
    out := out || jsonb_build_object('jaine_id', f.jaine_id, 'vendor', f.vendor, 'client', b.client_name, 'kind', k);
  end loop;
  return out;
end $$;
revoke all on function cpm.exec_bill_dates() from public, anon, authenticated;

-- nightly with the bill match
select cron.unschedule(jobid) from cron.job where jobname = 'cpm_bill_match_daily';
select cron.schedule('cpm_bill_match_daily', '0 20 * * *', $c$ select cpm.bill_match(); select cpm.exec_bill_dates(); $c$);
select cpm.exec_bill_dates();
