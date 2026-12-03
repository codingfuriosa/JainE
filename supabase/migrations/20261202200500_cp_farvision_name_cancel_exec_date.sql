-- 2 Dec 2026 (Ayush):
--  * Client Name = exactly what Farvision names the customer (title Mr/Mrs/Ms/Dr dropped). Every Farvision check rewrites it.
--  * Cancellation Date = Farvision only (never typed; the page shows it read-only).
--  * Executive Invoice Date = the claim form submission only. Bill Recording gives the Doc ID, never the date.
-- Applied by one-time cron cpm_fvname_once 20:05 IST 2 Dec (no DDL in office hours).

-- 1. sync_one: Farvision's customer name and cancellation date overwrite the row
do $$ declare f text := pg_get_functiondef('cpm.sync_one(uuid,boolean)'::regprocedure); begin
  f := replace(f, '  b := cpm.fv_booking(bk.fv_booking_no);',
    '  b := cpm.fv_booking(bk.fv_booking_no);' || chr(10) ||
    '  -- 2 Dec 2026: the client is named as Farvision names them; the cancellation date is Farvision''s' || chr(10) ||
    '  update cpm.bookings x set client_name = v.nm, updated_at = now()' || chr(10) ||
    '    from (select nullif(regexp_replace(initcap(regexp_replace(trim(coalesce(b->>''customer'','''')), ''^(Mr|Mrs|Ms|Dr)\.?\s*'', '''', ''i'')), ''[\s.]+$'', ''''), '''') nm) v' || chr(10) ||
    '   where x.id = p_id and v.nm is not null and x.client_name is distinct from v.nm;' || chr(10) ||
    '  update cpm.bookings set cancellation_date = nullif(b->>''cancel_date'','''')::date, updated_at = now()' || chr(10) ||
    '   where id = p_id and unit_status = ''Cancelled'' and nullif(b->>''cancel_date'','''') is not null and cancellation_date is distinct from nullif(b->>''cancel_date'','''')::date;' || chr(10) ||
    '  select * into bk from cpm.bookings where id = p_id;');
  f := replace(f, 'cancellation_date = coalesce(cancellation_date, nullif(b->>''cancel_date'','''')::date),',
                  'cancellation_date = nullif(b->>''cancel_date'','''')::date,');
  if position('the client is named as Farvision names them' in f) = 0 or position('cancellation_date = coalesce(cancellation_date' in f) > 0 then
    raise exception 'sync_one text not as expected';
  end if;
  execute f;
end $$;

-- 2. exec_bill_dates: Bill Recording fills the executive Doc ID only - the Invoice Date stays the claim form's
do $$ declare f text := pg_get_functiondef('cpm.exec_bill_dates()'::regprocedure); begin
  f := replace(f, '    values (b.id, k, f.cdate, f.jaine_id::text, ''JainE Bill Recording'', now())' || chr(10) ||
                  '    on conflict (booking_id, kind) do update set bill_date = least(coalesce(cpm.payouts.bill_date, excluded.bill_date), excluded.bill_date),' || chr(10) ||
                  '      doc_id = coalesce(cpm.payouts.doc_id, excluded.doc_id), updated_by = excluded.updated_by, updated_at = now();',
                  '    values (b.id, k, null, f.jaine_id::text, ''JainE Bill Recording'', now())   -- 2 Dec 2026: the date is the claim form''s, never the bill''s' || chr(10) ||
                  '    on conflict (booking_id, kind) do update set doc_id = coalesce(cpm.payouts.doc_id, excluded.doc_id), updated_at = now();');
  if position('the date is the claim form''s' in f) = 0 then raise exception 'exec_bill_dates text not as expected'; end if;
  execute f;
end $$;

-- 3. rename the rows Farvision already has
update cpm.bookings bk set client_name = v.nm, updated_at = now()
  from (select x.id, nullif(regexp_replace(initcap(regexp_replace(trim(coalesce(cpm.fv_booking(x.fv_booking_no)->>'customer','')), '^(Mr|Mrs|Ms|Dr)\.?\s*', '', 'i')), '[\s.]+$', ''), '') nm
          from cpm.bookings x where x.fv_booking_no is not null) v
 where bk.id = v.id and v.nm is not null and bk.client_name is distinct from v.nm;
