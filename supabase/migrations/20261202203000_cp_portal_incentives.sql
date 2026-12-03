-- 2 Dec 2026 (Ayush): "For Get My Ghar Brokerage is 0% ... check for all and fix for all".
-- Brokerage figures were right for every CP; what was missing was the executive incentive - paid to 20 CPs but never shown,
-- so 14 CPs saw "0% paid". The portal now gets each booking's incentive and every incentive payment.
-- Applied by one-time cron at 20:10 IST (no schema changes 09:00-20:00 IST).
CREATE OR REPLACE FUNCTION cpm.portal_data(p_hash text, p_ip text, p_agent text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pid uuid; cp cpm.partners; q text; fy text; today date := (now() at time zone 'Asia/Kolkata')::date; out jsonb;
begin
  pid := cpm.portal_open(p_hash, 'data', p_ip, p_agent);
  if pid is null then return null; end if;
  select pt.* into cp from cpm.cp_portals po join cpm.partners pt on pt.id = po.partner_id where po.id = pid;
  select t.quarter, t.fy into q, fy from cpm.fy_quarter(today) t;
  with b as (
    select bk.id, bk.booking_date, bk.fy, bk.quarter, bk.project, bk.client_name, bk.unit_type, bk.flat, bk.consideration, bk.car_parking,
           bk.unit_status, bk.cancellation_date, m.p10, m.p20, m.agreement, coalesce(m.brokerage_payable, false) payable,
           s.pct, s.amount brokerage, po.bill_date, po.doc_id, po.paid_date,
           si.amount incentive,
           (select sum(x.amount) from cpm.payouts x where x.booking_id = bk.id and x.kind in ('exec50','execfull') and x.paid_date is not null) incentive_paid
      from cpm.bookings bk
      left join cpm.milestones m on m.booking_id = bk.id
      left join cpm.calc_snapshots s on s.booking_id = bk.id and s.kind = 'brokerage' and s.is_current
      left join cpm.calc_snapshots si on si.booking_id = bk.id and si.kind = 'incentive' and si.is_current
      left join cpm.payouts po on po.booking_id = bk.id and po.kind = 'brokerage'
     where bk.partner_id = cp.id)
  select jsonb_build_object(
    'cp', jsonb_build_object('name', cp.name, 'firm', cp.firm),
    'as_on', today, 'fy', fy, 'quarter', q,
    'about', (select published from cpm.cp_portal_content where key = 'about'),
    'help', (select published from cpm.cp_portal_content where key = 'help'),
    'bookings', coalesce((select jsonb_agg(jsonb_build_object(
        'ref', md5(b.id::text || p_hash), 'booking_date', b.booking_date, 'fy', b.fy, 'quarter', b.quarter, 'project', b.project, 'client_name', b.client_name,
        'unit_type', b.unit_type, 'flat', b.flat, 'consideration', b.consideration, 'car_parking', b.car_parking, 'unit_status', b.unit_status,
        'cancellation_date', b.cancellation_date, 'p10', coalesce(b.p10, false), 'p20', coalesce(b.p20, false), 'agreement', coalesce(b.agreement, false),
        'brokerage_pct', b.pct, 'brokerage', b.brokerage, 'payable', b.payable,
        'incentive', b.incentive, 'incentive_paid', coalesce(b.incentive_paid, 0)) order by b.booking_date desc) from b), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object(
        'doc_id', b.doc_id, 'booking', b.client_name, 'flat', b.flat, 'project', b.project, 'invoice_date', b.bill_date, 'amount', b.brokerage,
        'payout_date', b.paid_date, 'status', case when b.paid_date is not null then 'Paid' else 'Under processing' end,
        'file', case when exists (select 1 from acc.flow_cases fc where fc.jaine_id::text = b.doc_id) then 'inv:' || b.doc_id end) order by b.bill_date desc)
      from b where b.bill_date is not null), '[]'::jsonb),
    -- 2 Dec 2026 (Ayush: "fix for all"): executive incentive payments, so a CP sees every rupee paid, not only brokerage
    'incentive_payments', coalesce((select jsonb_agg(jsonb_build_object(
        'doc_id', x.doc_id, 'booking', bk.client_name, 'flat', bk.flat, 'project', bk.project,
        'kind', case x.kind when 'exec50' then 'Executive incentive (50%)' else 'Executive incentive (full)' end,
        'invoice_date', x.bill_date, 'amount', x.amount, 'payout_date', x.paid_date,
        'status', case when x.paid_date is not null then 'Paid' else 'Under processing' end,
        'file', case when x.doc_id is not null and exists (select 1 from acc.flow_cases fc where fc.jaine_id::text = x.doc_id) then 'inv:' || x.doc_id end)
        order by coalesce(x.paid_date, x.bill_date) desc)
      from cpm.payouts x join cpm.bookings bk on bk.id = x.booking_id
     where bk.partner_id = cp.id and x.kind in ('exec50','execfull') and (x.bill_date is not null or x.paid_date is not null)), '[]'::jsonb),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'description', r.description, 'date', r.reward_date, 'project', r.project,
        'award', r.award, 'image', case when r.image_path is not null then 'rw:' || r.id || ':image' end, 'certificate', case when r.cert_path is not null then 'rw:' || r.id || ':cert' end)
        order by r.reward_date desc nulls last) from cpm.cp_rewards r where r.partner_id = cp.id and r.published and r.deleted_at is null), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('project', p.project, 'content', p.published,
        'media', coalesce((select jsonb_agg(jsonb_build_object('id', 'md:' || md.id, 'kind', md.kind, 'title', md.title, 'mime', md.mime) order by md.sort, md.created_at)
                    from cpm.cp_media md where md.project = p.project and md.published and md.deleted_at is null and (md.partner_id is null or md.partner_id = cp.id)), '[]'::jsonb))
        order by p.sort, p.project) from cpm.cp_projects p where p.status = 'Published' and p.published is not null), '[]'::jsonb),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('id', 'md:' || md.id, 'title', md.title, 'mime', md.mime, 'kind', md.kind) order by md.created_at desc)
        from cpm.cp_media md where md.partner_id = cp.id and md.project is null and md.published and md.deleted_at is null), '[]'::jsonb),
    -- published slabs for the calculator (no counts, no other CP's data)
    'slabs', coalesce((select jsonb_agg(jsonb_build_object('project', s.project, 'min', s.min_count, 'max', s.max_count, 'pct', s.pct) order by s.project, s.min_count)
        from cpm.slab_config s where not s.needs_confirm and today between s.effective_from and coalesce(s.effective_to, today)), '[]'::jsonb),
    'contract_days', (select value from cpm.settings where key = 'contract_pay_working_days'),
    -- the calculator: published flat prices per project + BHK (Reckoner, checked), and the executive incentive per BHK
    'prices', coalesce((select jsonb_agg(jsonb_build_object('project', x.project, 'bhk', x.bhk, 'label', x.label, 'amount', x.amount) order by x.project, x.bhk, x.amount)
        from cpm.calc_prices x), '[]'::jsonb),
    'incentives', coalesce((select jsonb_agg(jsonb_build_object('project', i.project, 'unit_type', i.unit_type, 'amount', i.amount))
        from cpm.incentive_config i where not i.needs_confirm and today between i.effective_from and coalesce(i.effective_to, today)), '[]'::jsonb))
  into out;
  return out;
end $function$;
