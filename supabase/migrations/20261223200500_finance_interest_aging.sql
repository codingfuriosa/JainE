-- FINANCE > INTEREST AND AGING REPORT (23 Dec 2026, Ayush: "give the same report in Finance Vault rename it to Finance and give
-- the Finance Module report access to me - ayushruia1@gmail.com and Sridip Chattopadhyay").
--
-- The report (iaLoad / iaReportView in src/core/70-interest-aging.js) reads Farvision's tables, which only Post Sales /
-- Customer Portal staff may read (app.is_custportal_staff). Sridip (finance@thejaingroup.com, department Finance) is not staff,
-- so the new 'fin_ia' grant reads the same rows through this one function: read-only, only the columns the report uses,
-- only the customers it lists (Active in the latest Customer Outstanding Summary with a Net Outstanding above zero).
-- Applied by a one-time pg_cron job at 20:05 IST on 23 Dec 2026 (no DDL in office hours), which also gives Sridip the grant.

create or replace function cust.ia_report_data()
returns jsonb
language plpgsql stable security definer set search_path to ''
as $f$
declare
  v_at timestamptz; v_rows jsonb;
begin
  if not (app.is_superadmin() or app.is_custportal_staff() or app.has_module('fin_ia')) then
    raise exception 'Not authorised for the Interest and Aging Report';
  end if;

  select b.imported_at,
         coalesce(jsonb_agg(jsonb_build_object(
           'bookingNo', r->>'bookingNo', 'businessUnit', r->>'businessUnit', 'customerName', r->>'customerName',
           'unitCode', r->>'unitCode', 'tower', r->>'tower', 'status', r->>'status', 'mobile', r->>'mobile', 'email', r->>'email',
           'netOutstanding', r->'netOutstanding', 'billOutstanding', r->'billOutstanding', 'onAccount', r->'onAccount'))
           filter (where r->>'status' = 'Active' and coalesce(nullif(r->>'netOutstanding','')::numeric, 0) > 0 and coalesce(r->>'bookingNo','') <> ''),
           '[]'::jsonb)
    into v_at, v_rows
  from (select id, imported_at, raw_rows from cust.import_batches
         where import_type = 'outstanding' and status = 'completed' order by imported_at desc limit 1) b
  cross join lateral jsonb_array_elements(b.raw_rows) r
  group by b.imported_at;

  return (
    with bn as (select distinct x->>'bookingNo' bno from jsonb_array_elements(coalesce(v_rows, '[]'::jsonb)) x),
    u as (select distinct on (u.booking_no) u.id, u.booking_no
            from cust.units u join bn on bn.bno = u.booking_no
           where u.deleted_at is null order by u.booking_no, u.id desc)
    select jsonb_build_object(
      'imported_at', v_at,
      'rows', coalesce(v_rows, '[]'::jsonb),
      'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'booking_no', u.booking_no)) from u), '[]'::jsonb),
      'invoices', coalesce((select jsonb_agg(jsonb_build_object(
          'id', i.id, 'unit_id', i.unit_id, 'document_no', i.document_no, 'document_date', i.document_date,
          'due_date', i.due_date, 'status', i.status,
          'invoice_items', coalesce((select jsonb_agg(jsonb_build_object('schedule', it.schedule, 'revenue_head', it.revenue_head,
                                       'net_amount', it.net_amount, 'sort_order', it.sort_order))
                                     from cust.invoice_items it where it.invoice_id = i.id), '[]'::jsonb)))
        from cust.invoices i join u on u.id = i.unit_id where i.is_current and i.deleted_at is null), '[]'::jsonb),
      'receipts', coalesce((select jsonb_agg(jsonb_build_object(
          'id', m.id, 'unit_id', m.unit_id, 'is_reversed', m.is_reversed,
          'receipt_items', coalesce((select jsonb_agg(jsonb_build_object('against_demand_no', ri.against_demand_no, 'schedule', ri.schedule,
                                       'revenue_head', ri.revenue_head, 'amount', ri.amount))
                                     from cust.receipt_items ri where ri.receipt_id = m.id), '[]'::jsonb)))
        from cust.money_receipts m join u on u.id = m.unit_id where m.is_current and m.deleted_at is null), '[]'::jsonb))
  );
end
$f$;
revoke all on function cust.ia_report_data() from public, anon;
grant execute on function cust.ia_report_data() to authenticated;

-- Sridip Chattopadhyay (finance@thejaingroup.com) gets the report. ayushruia1@gmail.com (Administrator) and system.admin@ (Ayush Ruia) got the grant on
-- 23 Dec in the day; as super admin he reads the tables directly anyway.
update adm.users set modules = array_append(coalesce(modules, '{}'), 'fin_ia')
 where lower(email) = 'finance@thejaingroup.com' and not ('fin_ia' = any(coalesce(modules, '{}')));
