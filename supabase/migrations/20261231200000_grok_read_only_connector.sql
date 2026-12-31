/* GROK READ-ONLY CONNECTOR (31 Dec 2026).

   Lets Grok LOOK UP JAIN-E data through the edge function jaine-connector. It can never write, and it can only see the
   views in the schema "grok" below. A table that has no view here does not exist for Grok; a new table is hidden until
   somebody adds a view for it.

   LEFT OUT ON PURPOSE: passwords, API keys, login tokens, Aadhaar, PAN, GSTIN (it contains the PAN), bank account and
   instrument numbers, payment narrations, KYC, HR and recruitment (salaries), legal cases, files and recording links,
   the filled-in values of workflow forms, and calls between staff.

   HOW IT IS KEPT SAFE
     1. grok.read() runs as the role grok_reader, which may read the views in "grok" and nothing else.
     2. Grok never sends SQL. It names a list, columns and filters; every name is checked against the view first.
     3. grok.read() is STABLE, so PostgreSQL itself refuses any write inside it.
     4. The login key Grok gets works only here (acc.connector_grants). It is NOT a JAIN-E / Supabase login.
     5. Only a super admin can approve it; if that person stops being super admin the connection stops too.
     6. Every question is written to acc.connector_log. grok-connect.html shows it and has the switch-off button. */

-- ------------------------------------------------------------------------------------------------ the reader
do $$ begin
  if not exists (select 1 from pg_roles where rolname='grok_reader') then create role grok_reader nologin noinherit; end if;
end $$;
grant grok_reader to postgres with set true;
create schema if not exists grok;
revoke all on schema grok from public;
grant usage on schema grok to grok_reader, service_role;

-- hides identity and account numbers that people type or say inside free text; phone numbers are kept
create or replace function grok.mask(t text) returns text language sql immutable parallel safe as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace($1,
    '\m([0-9]{2})?[A-Z]{5}[0-9]{4}[A-Z]([0-9A-Z]{3})?\M', '[hidden]', 'gi'),
    '(?<![0-9])[2-9][0-9]{3}[ -][0-9]{4}[ -][0-9]{4}(?![0-9])', '[hidden]', 'g'),
    '(?<![0-9])(?!(0|91)?[6-9][0-9]{9}(?![0-9]))[0-9]{9,18}(?![0-9])', '[hidden]', 'g'),
    '(?<![0-9])([0-9][ ,.-]{1,2}){8,17}[0-9](?![0-9])', '[hidden]', 'g'),
    '\m(otp|password|passcode)\M(\s+is\s+|[^0-9A-Za-z]{1,5})\S+', '\1 [hidden]', 'gi')
$$;
revoke all on function grok.mask(text) from public;
grant execute on function grok.mask(text) to grok_reader;

-- ------------------------------------------------------------------------------------------------ PROJECTS AND UNITS
create or replace view grok.projects as
  select p.id, p.name from cust.projects p where p.deleted_at is null;
comment on view grok.projects is 'Projects|Projects as used in bookings, payments, purchase and site work (project_id elsewhere).';

create or replace view grok.project_facts as
  select p.name as project, p.code, p.category, p.status, p.stage, p.city, p.locality, p.developer, p.land_area, p.towers, p.height,
         p.total_units, p.open_space, p.launch_date, p.possession_date, p.possession_note, p.rera_no, p.rera_note, p.description
  from rk.projects p where not coalesce(p.archived,false);
comment on view grok.project_facts is 'Projects|Sales facts of each project: location, size, RERA, launch and possession dates.';

create or replace view grok.project_configurations as
  select p.name as project, c.name, c.kind, c.bedrooms, c.bathrooms, c.balconies, c.sba_min, c.sba_max, c.built_up, c.carpet, c.area_note,
         c.floors, c.facing, c.room_sizes, c.features
  from rk.configurations c join rk.projects p on p.id=c.project_id where not coalesce(c.archived,false);
comment on view grok.project_configurations is 'Projects|Flat types and areas offered in each project (areas in sq ft).';

create or replace view grok.project_charges as
  select p.name as project, c.name, c.kind, c.amount, c.unit, c.note, c.in_base, c.in_final, c.gst_included, c.confirmed
  from rk.charges c join rk.projects p on p.id=c.project_id where not coalesce(c.archived,false) and not coalesce(c.internal,false);
comment on view grok.project_charges is 'Projects|Charges told to buyers for each project.';

create or replace view grok.project_amenities as
  select p.name as project, a.name, a.category, a.description, a.status, a.place
  from rk.amenities a join rk.projects p on p.id=a.project_id where not coalesce(a.archived,false);
comment on view grok.project_amenities is 'Projects|Amenities of each project.';

create or replace view grok.project_landmarks as
  select p.name as project, l.name, l.category, l.distance_km, l.travel_min, l.travel_note
  from rk.landmarks l join rk.projects p on p.id=l.project_id where not coalesce(l.archived,false);
comment on view grok.project_landmarks is 'Projects|Places near each project and the distance.';

create or replace view grok.project_bank_approvals as
  select p.name as project, b.bank, b.status from rk.bank_approvals b join rk.projects p on p.id=b.project_id where not coalesce(b.archived,false);
comment on view grok.project_bank_approvals is 'Projects|Banks that give home loans on each project.';

create or replace view grok.units as
  select u.id as unit_id, u.project_id, p.name as project, u.tower, u.unit_code, u.floor_no, u.unit_type, u.unit_category, u.status,
         u.booking_no, u.customer_id, c.full_name as customer, u.agreement_value, u.carpet_area_sqft, u.built_up_area_sqft,
         u.super_built_up_area_sqft, u.land_area_sqft
  from cust.units u left join cust.projects p on p.id=u.project_id left join cust.customers c on c.id=u.customer_id and c.deleted_at is null
  where u.deleted_at is null;
comment on view grok.units is 'Projects|Sold units from Farvision with the customer. status is booked or cancelled: filter status = booked for live customers.';

create or replace view grok.flats as
  select f.id as flat_id, t.project_id, p.name as project, t.name as tower, fl.floor_no, f.flat_code, f.bhk, f.sba_sqft, f.built_up_sqft, f.carpet_sqft, f.status
  from postsales.flats f join postsales.towers t on t.id=f.tower_id left join postsales.floors fl on fl.id=f.floor_id left join cust.projects p on p.id=t.project_id
  where f.deleted_at is null and t.deleted_at is null;
comment on view grok.flats is 'Projects|All flats of the towers set up in Post Sales, sold or not, with their status.';

-- ------------------------------------------------------------------------------------------------ CUSTOMERS, BOOKINGS, PAYMENTS
create or replace view grok.customers as
  select c.id as customer_id, c.full_name as customer, c.phone, c.email, c.status, c.created_at from cust.customers c where c.deleted_at is null;
comment on view grok.customers is 'Customers and payments|Customers of the portal with phone and email.';

create or replace view grok.bookings as
  select b.id as booking_id, b.project_id, p.name as project, t.name as tower, f.flat_code, b.floor_no, b.booking_no, b.booking_date, b.status,
         b.farvision_unit_id as unit_id, u.customer_id, c.full_name as customer, b.sba_sqft, b.rate, b.discount_type, b.discount_value, b.parking_count,
         b.plan_name, b.unit_net, b.unit_gst, b.parking_net, b.parking_gst, b.edc_net, b.edc_gst, b.total_consideration, b.grand_total, b.purpose,
         b.loan_required, b.loan_bank, b.source, b.reason_chosen, b.sales_person, b.closed_by, grok.mask(b.remarks) as remarks,
         b.cancelled_on, grok.mask(b.cancel_reason) as cancel_reason, b.cancel_charge, b.fv_late_fee as late_fee, b.fv_late_fee_as_of as late_fee_as_of, b.created_at
  from postsales.bookings b left join cust.projects p on p.id=b.project_id left join postsales.towers t on t.id=b.tower_id
  left join postsales.flats f on f.id=b.flat_id left join cust.units u on u.id=b.farvision_unit_id
  left join cust.customers c on c.id=u.customer_id and c.deleted_at is null;
comment on view grok.bookings is 'Customers and payments|Bookings in Post Sales with price, plan, sales person and cancellation. grand_total includes GST.';

create or replace view grok.booking_milestones as
  select m.booking_id, b.booking_no, m.seq, m.name, m.trigger_type, m.due_days, m.unit_pct, m.unit_net, m.unit_gst, m.parking_net, m.parking_gst, m.edc_net, m.edc_gst, m.gross_total
  from postsales.booking_milestones m join postsales.bookings b on b.id=m.booking_id;
comment on view grok.booking_milestones is 'Customers and payments|Payment plan of each booking, milestone by milestone.';

create or replace view grok.booking_charges as
  select c.booking_id, b.booking_no, c.seq, c.kind, c.name, c.basis, c.rate, c.qty, c.amount, c.gst_rate, c.gst_amount
  from postsales.booking_charges c join postsales.bookings b on b.id=c.booking_id;
comment on view grok.booking_charges is 'Customers and payments|Extra charges in each booking.';

create or replace view grok.dues as
  select s.unit_id, u.project_id, p.name as project, u.tower, u.unit_code, u.status as unit_status, u.customer_id, c.full_name as customer, s.as_on_date,
         s.total_consideration, s.bill_outstanding, s.on_account, s.net_outstanding, s.late_fee_accrued, s.no_of_bills
  from cust.outstanding_snapshot s join cust.units u on u.id=s.unit_id and u.deleted_at is null left join cust.projects p on p.id=u.project_id
  left join cust.customers c on c.id=u.customer_id and c.deleted_at is null
  where s.is_current and s.deleted_at is null;
comment on view grok.dues is 'Customers and payments|Latest outstanding of each unit from Farvision, one row per unit. net_outstanding = bill_outstanding less on_account.';

create or replace view grok.dues_by_bill as
  select o.unit_id, u.project_id, p.name as project, u.tower, u.unit_code, c.full_name as customer, o.document_no, o.document_date, o.due_date, o.overdue_days,
         o.schedule, o.revenue_head, o.component, o.bill_amount, o.paid_amount, o.on_account, o.bill_outstanding
  from cust.outstanding_items o join cust.units u on u.id=o.unit_id and u.deleted_at is null left join cust.projects p on p.id=u.project_id
  left join cust.customers c on c.id=u.customer_id and c.deleted_at is null
  where o.is_current and o.deleted_at is null;
comment on view grok.dues_by_bill is 'Customers and payments|Unpaid bills of each unit from Farvision with overdue days.';

create or replace view grok.invoices as
  select i.id as invoice_id, i.unit_id, u.project_id, p.name as project, u.tower, u.unit_code, u.status as unit_status, c.full_name as customer, i.document_no, i.document_date, i.due_date,
         i.invoice_type, i.status, x.amount, x.tax, x.net_amount
  from cust.invoices i join cust.units u on u.id=i.unit_id and u.deleted_at is null left join cust.projects p on p.id=u.project_id
  left join cust.customers c on c.id=u.customer_id and c.deleted_at is null
  left join (select invoice_id, sum(amount) amount, sum(tax) tax, sum(net_amount) net_amount from cust.invoice_items group by 1) x on x.invoice_id=i.id
  where i.is_current and i.deleted_at is null;
comment on view grok.invoices is 'Customers and payments|Demand invoices from Farvision. net_amount = amount + tax.';

create or replace view grok.invoice_items as
  select x.invoice_id, i.unit_id, i.document_no, x.schedule, x.revenue_head, x.amount, x.tax, x.net_amount
  from cust.invoice_items x join cust.invoices i on i.id=x.invoice_id and i.is_current and i.deleted_at is null
  join cust.units u on u.id=i.unit_id and u.deleted_at is null;
comment on view grok.invoice_items is 'Customers and payments|Lines of each demand invoice.';

create or replace view grok.receipts as
  select r.id as receipt_id, r.unit_id, u.project_id, p.name as project, u.tower, u.unit_code, u.status as unit_status, c.full_name as customer, r.receipt_no, r.receipt_date,
         r.payment_mode, r.total_amount, r.is_reversed
  from cust.money_receipts r join cust.units u on u.id=r.unit_id and u.deleted_at is null left join cust.projects p on p.id=u.project_id
  left join cust.customers c on c.id=u.customer_id and c.deleted_at is null
  where r.is_current and r.deleted_at is null;
comment on view grok.receipts is 'Customers and payments|Money received from customers (Farvision). Filter is_reversed = false for money that really came in.';

create or replace view grok.receipt_items as
  select x.receipt_id, r.unit_id, r.receipt_no, x.against_demand_no, x.schedule, x.revenue_head, x.amount, x.line_type, x.invoice_date
  from cust.receipt_items x join cust.money_receipts r on r.id=x.receipt_id and r.is_current and r.deleted_at is null
  join cust.units u on u.id=r.unit_id and u.deleted_at is null;
comment on view grok.receipt_items is 'Customers and payments|What each receipt was adjusted against.';

create or replace view grok.receipt_reversals as
  select r.unit_id, p.name as project, u.unit_code, r.receipt_reversal_no, r.receipt_reversal_date, r.receipt_no, r.receipt_date, r.reversal_amount, r.total_reversal_amount, grok.mask(r.reason) as reason
  from cust.receipt_reversals r join cust.units u on u.id=r.unit_id and u.deleted_at is null left join cust.projects p on p.id=u.project_id
  where r.is_current and r.deleted_at is null;
comment on view grok.receipt_reversals is 'Customers and payments|Receipts that were reversed, for example bounced cheques.';

create or replace view grok.cost_sheet_items as
  select x.unit_id, p.name as project, u.unit_code, x.component, x.milestone, x.percentage, x.amount, x.tax_amount, x.bill_amount, x.received_amount, x.balance_amount, x.onaccount_amount
  from cust.cost_sheet_items x join cust.units u on u.id=x.unit_id and u.deleted_at is null left join cust.projects p on p.id=u.project_id
  where x.is_current and x.deleted_at is null;
comment on view grok.cost_sheet_items is 'Customers and payments|Current cost sheet lines of each unit.';

create or replace view grok.construction_stages as
  select p.name as project, t.name as tower, e.floor_no, s.name as stage, s.level, e.completed_on, e.remarks
  from postsales.stage_events e join postsales.stages s on s.id=e.stage_id left join postsales.towers t on t.id=e.tower_id left join cust.projects p on p.id=e.project_id;
comment on view grok.construction_stages is 'Customers and payments|Construction stages completed, which make instalments due.';

-- ------------------------------------------------------------------------------------------------ TICKETS, CALLS, WHATSAPP
create or replace view grok.support_tickets as
  select t.id as ticket_id, t.zoho_ticket_number as ticket_number, grok.mask(t.subject) as subject, grok.mask(t.description) as description, coalesce(t.zoho_status,t.status) as status,
         t.source, t.zoho_channel as channel, t.unit_id, p.name as project, u.unit_code, t.customer_id, c.full_name as customer, coalesce(t.zoho_created_time,t.created_at) as created_at, t.last_synced_at
  from cust.support_tickets t left join cust.units u on u.id=t.unit_id left join cust.projects p on p.id=u.project_id
  left join cust.customers c on c.id=t.customer_id and c.deleted_at is null where t.deleted_at is null;
comment on view grok.support_tickets is 'Tickets, calls and WhatsApp|Support tickets shown in the customer portal, matched with Zoho Desk.';

create or replace view grok.support_ticket_messages as
  select x.ticket_id, t.zoho_ticket_number as ticket_number, x.direction, x.author_name, x.author_type, grok.mask(x.content) as content, x.zoho_created_time as sent_at
  from cust.support_ticket_threads x join cust.support_tickets t on t.id=x.ticket_id and t.deleted_at is null;
comment on view grok.support_ticket_messages is 'Tickets, calls and WhatsApp|Emails inside each support ticket.';

create or replace view grok.customer_queries as
  select q.id as query_id, q.customer_id, q.unit_id, q.person_name, q.person_phone, q.person_email, q.flats, grok.mask(q.subject) as subject, grok.mask(q.summary) as summary, grok.mask(q.next_step) as next_step,
         q.category, q.urgency, q.settled, q.came_back, z.number as ticket_number, z.status as ticket_status, z.closed as ticket_closed, z.created_time as ticket_created_at, z.closed_time as ticket_closed_at,
         q.first_at, q.last_at, q.created_at
  from postsales.customer_queries q
  left join lateral (select k.number,k.status,k.closed,k.created_time,k.closed_time from postsales.query_tickets k where k.query_id=q.id order by k.created_time desc nulls last limit 1) z on true
  where not coalesce(q.hidden,false);
comment on view grok.customer_queries is 'Tickets, calls and WhatsApp|One row per customer problem, joined from email, calls, WhatsApp and portal, with its newest Zoho ticket.';

create or replace view grok.query_contacts as
  select l.query_id, l.channel, l.at, grok.mask(l.said) as said, l.label
  from postsales.query_links l join postsales.customer_queries q on q.id=l.query_id and not coalesce(q.hidden,false);
comment on view grok.query_contacts is 'Tickets, calls and WhatsApp|Every call, chat, email or portal message behind each customer query, with time.';

create or replace view grok.calls as
  select a.call_id, a.start_time, a.inbound, a.answered, a.duration_sec, a.agent_name, a.phone_e164 as phone, coalesce(a.contact_name,a.phonebook_name) as contact_name, a.party,
         a.customer_id, a.unit_id, a.has_transcript, grok.mask(a.transcript_summary) as summary, grok.mask(a.transcript) as transcript
  from postsales.agent_calls a where not coalesce(a.is_internal,false) and a.party is distinct from 'staff';
comment on view grok.calls is 'Tickets, calls and WhatsApp|Customer-care calls with summary and words. Calls between staff are left out. Ask for transcript only for a few calls.';

create or replace view grok.whatsapp_messages as
  select m.id, m.wa_profile as agent, m.chat_phone, m.chat_name, m.direction, m.sender_name, grok.mask(m.body) as body, m.kind, m.sent_at, m.customer_id, m.unit_id
  from postsales.wa_chat_messages m;
comment on view grok.whatsapp_messages is 'Tickets, calls and WhatsApp|WhatsApp chats between customer-care agents and customers. direction in = from the customer.';

create or replace view grok.email_tickets as
  select t.id as email_ticket_id, t.channel, t.customer_name, t.customer_email, t.customer_phone, t.unit_id, t.project, t.tower, t.unit_code, grok.mask(t.subject) as subject, t.category, grok.mask(t.summary) as summary,
         t.urgency, t.status, t.first_received_at, t.last_customer_at, t.first_reply_at, t.last_reply_at, t.resolved_at, t.assigned_to, t.messages
  from postsales.tickets t where t.is_ticket;
comment on view grok.email_tickets is 'Tickets, calls and WhatsApp|Customer email conversations of the Post Sales mailboxes with reply times.';

create or replace view grok.email_messages as
  select m.ticket_id as email_ticket_id, m.direction, m.from_name, m.from_email, grok.mask(m.subject) as subject, m.sent_at, grok.mask(m.body) as body
  from postsales.ticket_messages m join postsales.tickets t on t.id=m.ticket_id and t.is_ticket;
comment on view grok.email_messages is 'Tickets, calls and WhatsApp|Emails inside each email ticket.';

-- ------------------------------------------------------------------------------------------------ TASKS AND WORKFLOWS
create or replace view grok.staff as
  select p.email, p.full_name, p.designation, p.department, p.reporting_manager from acc.user_profile p;
comment on view grok.staff is 'Tasks and workflows|JAIN-E users: name, designation, department and manager.';

create or replace view grok.tasks as
  select t.id as task_id, j.name as task_group, grok.mask(t.title) as title, grok.mask(t.description) as description, t.delegator, a.assignees, t.due_date, t.progress, t.status,
         (t.status<>'Completed' and t.due_date < (now() at time zone 'Asia/Kolkata')::date) as overdue, t.parent_task_id, t.source, t.created_by, t.created_at, t.updated_at, t.completed_at, t.approved_by, t.approved_at
  from acc.ptasks t left join acc.projects j on j.id=t.project_id
  left join (select task_id, string_agg(email, ', ' order by email) assignees from acc.ptask_assignees group by 1) a on a.task_id=t.id
  where t.manpower_request_id is null and t.job_description_id is null and t.candidate_id is null and t.interview_id is null and t.referral_id is null;
comment on view grok.tasks is 'Tasks and workflows|Tasks in Accountability. status is Pending, Awaiting Approval or Completed. People are shown by email (see staff).';

create or replace view grok.task_comments as
  select c.task_id, c.author, grok.mask(c.body) as body, c.system, c.created_at from acc.ptask_comments c join grok.tasks t on t.task_id=c.task_id;
comment on view grok.task_comments is 'Tasks and workflows|Comments on tasks.';

create or replace view grok.task_subtasks as
  select s.task_id, grok.mask(s.title) as title, s.people, s.done, s.created_at, s.done_at from acc.ptask_subtasks s join grok.tasks t on t.task_id=s.task_id;
comment on view grok.task_subtasks is 'Tasks and workflows|Subtasks of tasks.';

create or replace view grok.workflow_cases as
  select c.id as case_id, c.case_no, f.name as workflow, grok.mask(c.title) as title, c.status, c.current_step, s.title as current_step_title, c.created_by, c.created_at, c.updated_at, c.returned_at, grok.mask(c.returned_reason) as returned_reason, c.returned_by
  from acc.flow_cases c join acc.flows f on f.id=c.flow_id left join acc.flow_steps s on s.flow_id=c.flow_id and s.seq=c.current_step;
comment on view grok.workflow_cases is 'Tasks and workflows|Workflow entries (invoice processing, reimbursement, challan, booking form) and the step they are on. The values filled in the forms are not included.';

create or replace view grok.workflow_case_steps as
  select x.case_id, f.name as workflow, x.seq, x.title, x.person, x.status, x.appeared_at, x.received_at, x.forwarded_at, x.due_at, x.overdue, x.claimed_by
  from acc.flow_case_steps x join acc.flow_cases c on c.id=x.case_id join acc.flows f on f.id=c.flow_id;
comment on view grok.workflow_case_steps is 'Tasks and workflows|Every step of every workflow entry with who has it and when it moved.';

-- ------------------------------------------------------------------------------------------------ PURCHASE
create or replace view grok.vendors as
  select v.id as vendor_id, v.code, coalesce(v.trade_name,v.legal_name) as vendor, v.legal_name, v.vendor_type, v.city, v.state, v.payment_terms, v.status, v.created_at
  from purchase.vendors v where v.deleted_at is null;
comment on view grok.vendors is 'Purchase|Vendors (no PAN, GSTIN or bank details).';

create or replace view grok.purchase_items as
  select i.id as item_id, i.code, i.name, i.make, i.hsn_code, i.gst_rate, i.active from purchase.items i where i.deleted_at is null;
comment on view grok.purchase_items is 'Purchase|Material master.';

create or replace view grok.indents as
  select i.id as indent_id, i.doc_no, p.name as project, i.indent_date, i.required_by, i.purpose, i.status, i.raised_by, i.submitted_at, i.approved_at, i.closed_at, i.created_at
  from purchase.indents i left join cust.projects p on p.id=i.project_id where i.deleted_at is null;
comment on view grok.indents is 'Purchase|Material requests from sites.';

create or replace view grok.indent_lines as
  select l.indent_id, i.doc_no, l.line_no, m.name as item, l.qty, l.ordered_qty, l.short_closed_qty, l.remark
  from purchase.indent_lines l join purchase.indents i on i.id=l.indent_id and i.deleted_at is null left join purchase.items m on m.id=l.item_id;
comment on view grok.indent_lines is 'Purchase|Items in each material request.';

create or replace view grok.quotations as
  select r.doc_no as rfq_no, p.name as project, r.rfq_date, coalesce(v.trade_name,v.legal_name) as vendor, q.revision, q.is_current, q.submitted_at, q.payment_terms, q.delivery_terms, q.remarks,
         l.rfq_line_id, l.quoting, l.rate, l.gst_rate, l.make, l.remark
  from purchase.quotation_lines l join purchase.quotations q on q.id=l.quotation_id join purchase.rfq_vendors rv on rv.id=q.rfq_vendor_id
  join purchase.rfqs r on r.id=rv.rfq_id and r.deleted_at is null left join purchase.vendors v on v.id=rv.vendor_id left join cust.projects p on p.id=r.project_id;
comment on view grok.quotations is 'Purchase|Rates quoted by vendors, line by line.';

create or replace view grok.purchase_orders as
  select o.id as po_id, o.doc_no, p.name as project, coalesce(v.trade_name,v.legal_name) as vendor, o.po_date, o.status, o.revision, o.payment_terms, o.delivery_terms, o.remarks,
         o.total_basic, o.total_gst, o.total_amount, o.raised_by, o.submitted_at, o.approved_at, o.closed_at, o.cancelled_at, o.cancel_reason, o.created_at
  from purchase.pos o left join cust.projects p on p.id=o.project_id left join purchase.vendors v on v.id=o.vendor_id where o.deleted_at is null;
comment on view grok.purchase_orders is 'Purchase|Purchase orders with value and approval dates.';

create or replace view grok.purchase_order_lines as
  select l.po_id, o.doc_no, l.line_no, m.name as item, l.qty, l.received_qty, l.short_closed_qty, l.rate, l.gst_rate, l.amount, l.gst_amount, l.make, l.remark
  from purchase.po_lines l join purchase.pos o on o.id=l.po_id and o.deleted_at is null left join purchase.items m on m.id=l.item_id;
comment on view grok.purchase_order_lines is 'Purchase|Items in each purchase order with ordered and received quantity.';

create or replace view grok.goods_received as
  select g.id as grn_id, g.doc_no, p.name as project, coalesce(v.trade_name,v.legal_name) as vendor, o.doc_no as po_no, g.grn_date, g.challan_no, g.invoice_no, g.status, l.line_no, m.name as item,
         l.received_qty, l.accepted_qty, l.rejected_qty, l.rejection_reason, l.rate
  from purchase.grn_lines l join purchase.grns g on g.id=l.grn_id and g.deleted_at is null left join purchase.pos o on o.id=g.po_id
  left join purchase.vendors v on v.id=g.vendor_id left join cust.projects p on p.id=g.project_id left join purchase.items m on m.id=l.item_id;
comment on view grok.goods_received is 'Purchase|Material received at site, line by line.';

create or replace view grok.purchase_bills as
  select b.id as bill_id, b.doc_no, b.bill_type, p.name as project, coalesce(v.trade_name,v.legal_name) as vendor, o.doc_no as po_no, b.invoice_no, b.invoice_date, b.bill_date, b.due_date,
         b.taxable_value, b.gst_total, b.tds_amount, b.total_amount, b.payable_amount, b.debit_noted, b.status, b.accounts_status, b.booked_at, b.cancelled_at, b.created_at
  from purchase.bills b left join cust.projects p on p.id=b.project_id left join purchase.vendors v on v.id=b.vendor_id left join purchase.pos o on o.id=b.po_id where b.deleted_at is null;
comment on view grok.purchase_bills is 'Purchase|Vendor bills booked in Purchase.';

create or replace view grok.stock as
  select w.name as warehouse, p.name as project, m.name as item, s.qty, s.avg_rate, s.value, s.updated_at
  from purchase.stock_balances s join purchase.warehouses w on w.id=s.warehouse_id left join cust.projects p on p.id=w.project_id left join purchase.items m on m.id=s.item_id;
comment on view grok.stock is 'Purchase|Stock in each store now.';

create or replace view grok.past_purchases as
  select v.name as vendor, coalesce(x.category,v.category) as category, x.business_unit, x.purchase_date, x.invoice_no, x.quantity, x.unit_price, x.amount
  from kraya.vtrend_purchases x left join kraya.vtrend_vendors v on v.id=x.vendor_id;
comment on view grok.past_purchases is 'Purchase|Older purchases used in vendor trend analysis.';

-- ------------------------------------------------------------------------------------------------ SITE WORK
create or replace view grok.site_schedule as
  select s.project, s.name as schedule, a.id as activity_id, a.parent_id, a.code, a.name as activity, a.is_group, a.tower, a.floor, a.flat, a.work_category, c.name as contractor, a.assigned_to,
         a.planned_start, a.planned_duration, a.actual_start, a.actual_finish, a.progress_pct, a.notes
  from acc.sched_activities a join acc.sched_schedules s on s.id=a.schedule_id left join acc.sched_contractors c on c.id=a.contractor_id;
comment on view grok.site_schedule is 'Site work|Construction schedule: planned and actual dates and progress of each activity.';

create or replace view grok.inspections as
  select i.id, i.ts as inspected_at, i.project, i.block, i.floor, i.flat, i.work_category, i.component, i.section, i.sub_area, i.inspection_check, i.status, i.remarks, i.rectified, i.overall_remark, i.inspector
  from acc.inspection i;
comment on view grok.inspections is 'Site work|Site quality inspection points and their result.';

create or replace view grok.work_orders as
  select w.id as work_order_id, w.wo_no, p.name as project, coalesce(v.trade_name,v.legal_name) as contractor, w.title, w.wo_date, w.start_date, w.end_date, w.status, w.retention_pct, w.tds_pct, w.gst_pct,
         x.amount, w.issued_at, w.closed_at
  from eng.work_orders w left join cust.projects p on p.id=w.project_id left join purchase.vendors v on v.id=w.vendor_id
  left join (select wo_id, sum(amount) amount from eng.wo_items group by 1) x on x.wo_id=w.id;
comment on view grok.work_orders is 'Site work|Contractor work orders with total value.';

create or replace view grok.boq as
  select b.id as boq_item_id, p.name as project, t.name as tower, fl.floor_no, f.flat_code, g.name as activity_group, a.name as activity, a.uom, b.portion, b.qty, b.rate, b.qty*b.rate as amount, b.remarks
  from eng.boq_items b left join cust.projects p on p.id=b.project_id left join postsales.towers t on t.id=b.tower_id left join postsales.floors fl on fl.id=b.floor_id
  left join postsales.flats f on f.id=b.flat_id left join eng.activities a on a.id=b.activity_id left join eng.activity_groups g on g.id=a.group_id;
comment on view grok.boq is 'Site work|Bill of quantities.';

create or replace view grok.work_done as
  select d.id, w.wo_no, p.name as project, a.name as activity, a.uom, d.entry_date, d.qty, i.rate, d.status, d.remarks, d.entered_by, d.verified_by, d.verified_at, r.bill_no as ra_bill_no
  from eng.work_done d left join eng.wo_items i on i.id=d.wo_item_id left join eng.work_orders w on w.id=i.wo_id left join cust.projects p on p.id=w.project_id
  left join eng.boq_items b on b.id=coalesce(d.boq_item_id,i.boq_item_id) left join eng.activities a on a.id=b.activity_id left join eng.ra_bills r on r.id=d.ra_bill_id;
comment on view grok.work_done is 'Site work|Work measured at site against work orders.';

create or replace view grok.contractor_bills as
  select r.id, r.bill_no, r.ra_seq, w.wo_no, p.name as project, coalesce(v.trade_name,v.legal_name) as contractor, r.bill_date, r.period_from, r.period_to, r.due_date, r.status, r.retention_pct, r.tds_pct, r.gst_pct, r.other_deduction, r.remarks
  from eng.ra_bills r join eng.work_orders w on w.id=r.wo_id left join cust.projects p on p.id=w.project_id left join purchase.vendors v on v.id=w.vendor_id;
comment on view grok.contractor_bills is 'Site work|Running account bills of contractors.';

create or replace view grok.site_budgets as
  select b.id, p.name as project, t.name as tower, h.name as budget_head, g.name as activity_group, m.name as item, b.direction, b.area_sqft, b.amount, b.remarks
  from eng.budgets b left join cust.projects p on p.id=b.project_id left join postsales.towers t on t.id=b.tower_id left join eng.budget_heads h on h.id=b.head_id
  left join eng.activity_groups g on g.id=b.group_id left join purchase.items m on m.id=b.item_id;
comment on view grok.site_budgets is 'Site work|Budgets set for site work.';

-- ------------------------------------------------------------------------------------------------ ADS AND MARKETING
create or replace view grok.ads_campaigns as
  select e.platform, e.id as campaign_id, e.name as campaign, a.name as account, a.project, e.status, e.objective, e.daily_budget, e.lifetime_budget, e.updated_at
  from camp.ads_entities e left join camp.ads_accounts a on a.platform=e.platform and a.account_id=e.account_id where e.kind='campaign';
comment on view grok.ads_campaigns is 'Ads and marketing|Meta and Google campaigns with status and budget.';

create or replace view grok.ads_daily as
  select d.day, d.platform, a.project, a.name as account, d.campaign_id, e.name as campaign, d.spend, d.impressions, d.clicks, d.results, d.form_leads, d.reach, d.frequency, d.imp_share, d.budget_lost_is, d.rank_lost_is
  from camp.ads_daily d left join camp.ads_accounts a on a.platform=d.platform and a.account_id=d.account_id
  left join camp.ads_entities e on e.platform=d.platform and e.kind='campaign' and e.id=d.campaign_id;
comment on view grok.ads_daily is 'Ads and marketing|Spend and results of each campaign for each day. reach cannot be added over days.';

create or replace view grok.ads_ad_daily as
  select d.day, d.platform, a.project, d.campaign_id, c.name as campaign, d.adset_id, s.name as adset, d.ad_id, e.name as ad, d.spend, d.impressions, d.clicks, d.results, d.form_leads, d.v_plays, d.v_3s, d.v_p100
  from camp.ads_ad_daily d left join camp.ads_accounts a on a.platform=d.platform and a.account_id=d.account_id
  left join camp.ads_entities c on c.platform=d.platform and c.kind='campaign' and c.id=d.campaign_id
  left join camp.ads_entities s on s.platform=d.platform and s.kind='adset' and s.id=d.adset_id
  left join camp.ads_entities e on e.platform=d.platform and e.kind='ad' and e.id=d.ad_id;
comment on view grok.ads_ad_daily is 'Ads and marketing|Spend and results of each single ad for each day.';

create or replace view grok.crm_source_daily as
  select d.day, d.business_unit, d.level, d.top_source, d.source, d.self_leads as leads, d.self_q as qualified, d.self_sv as site_visits, d.self_rv as revisits, d.self_bk as booked, d.self_lost as lost
  from camp.crm_source_daily d;
comment on view grok.crm_source_daily is 'Ads and marketing|Lead counts by source for each project and day, from the CRM. Each row counts only its own source, so rows can be added.';

create or replace view grok.crm_ads_daily as
  select d.day, d.src as platform, d.level, d.campaign_id, d.adset_id, d.ad_id, d.name, d.cost, d.leads, d.qualified, d.site_visited, d.booked, d.lost from camp.crm_adset_daily d;
comment on view grok.crm_ads_daily is 'Ads and marketing|CRM result of ads: leads, qualified, site visits, bookings. Use ONE level at a time; levels repeat the same leads.';

create or replace view grok.crm_google_daily as
  select d.day, d.business_unit, d.campaign_type, d.campaign_id, d.campaign, d.cost, d.leads, d.qualified, d.site_visited, d.booked, d.lost from camp.crm_google_daily d;
comment on view grok.crm_google_daily is 'Ads and marketing|CRM result of Google campaigns for each day.';

create or replace view grok.crm_monthly as
  select m.month, m.business_unit, m.leads, m.qualified, m.site_visited, m.booked from camp.crm_source_monthly m;
comment on view grok.crm_monthly is 'Ads and marketing|Monthly leads, qualified, site visits and bookings of each project.';

create or replace view grok.google_keywords as
  select k.campaign_name as campaign, k.ad_group_name as ad_group, k.keyword, k.match_type, k.quality_score, k.ad_relevance, k.landing_page, k.expected_ctr, k.read_at from camp.ads_kw_quality k;
comment on view grok.google_keywords is 'Ads and marketing|Quality score of Google keywords.';

create or replace view grok.social_posts as
  select s.id as post_id, s.page_name, s.network, s.kind, s.message, s.permalink, s.created_time, s.likes, s.comments, s.shares, s.saves, s.interactions, s.views, s.reach, s.clicks, s.video_views, s.follows, s.content_type, s.post_name
  from camp.social_posts s;
comment on view grok.social_posts is 'Ads and marketing|Facebook and Instagram posts with likes, reach and views.';

create or replace view grok.whatsapp_campaigns_daily as
  select d.day, t.name as template, t.category, t.status, d.sent, d.delivered, d.read, d.clicked, d.replied
  from camp.wa_template_daily d left join camp.wa_templates t on t.id=d.template_id;
comment on view grok.whatsapp_campaigns_daily is 'Ads and marketing|WhatsApp marketing templates sent, read and replied each day.';

create or replace view grok.whatsapp_cost_daily as
  select d.day, d.category, d.pricing_type, d.volume, d.cost from camp.wa_cost_daily d;
comment on view grok.whatsapp_cost_daily is 'Ads and marketing|Cost of WhatsApp messages each day.';

revoke all on all tables in schema grok from public, anon, authenticated;
grant select on all tables in schema grok to grok_reader;

-- ------------------------------------------------------------------------------------------------ THE ONE WAY TO READ
create or replace function grok.col(p_rel oid, p_name text) returns text language plpgsql stable set search_path to '' as $$
declare part text; c text := p_name;
begin
  if c ~ '^(day|week|month|year):' then part := split_part(c,':',1); c := substr(c, length(part)+2); end if;
  perform 1 from pg_catalog.pg_attribute a where a.attrelid=p_rel and a.attname=c and a.attnum>0 and not a.attisdropped
    and (part is null or a.atttypid in ('date'::regtype,'timestamptz'::regtype));
  if not found then raise exception 'No such column here: %. Use describe_data to see the columns.', left(coalesce(p_name,'(empty)'),80); end if;
  if part is null then return format('%I', c); end if;
  -- dates are shown in Indian time
  return (select case when a.atttypid='date'::regtype then format('date_trunc(%L, %I)::date', part, c)
                      else format('date_trunc(%L, %I at time zone ''Asia/Kolkata'')::date', part, c) end
          from pg_catalog.pg_attribute a where a.attrelid=p_rel and a.attname=c);
end $$;

create or replace function grok.read(p jsonb) returns jsonb language plpgsql stable security definer set search_path to '' set timezone to 'Asia/Kolkata' as $$
declare
  act text := p->>'action'; rel oid; rname text; sel text[] := '{}'; names text[] := '{}'; grp text[] := '{}'; cond text[] := '{}';
  f jsonb; m jsonb; x text; e text; typ text; op text; nm text; ord text; q text; rows jsonb; n int := least(greatest(coalesce((p->>'limit')::int,50),1),200);
  grouped boolean;
begin
  if act='list' then
    return (select jsonb_agg(jsonb_build_object('data',c.relname,'group',split_part(d,'|',1),'about',split_part(d,'|',2)) order by c.oid)
      from pg_catalog.pg_class c, lateral (select pg_catalog.obj_description(c.oid,'pg_class') d) z where c.relnamespace='grok'::regnamespace and c.relkind='v');
  end if;
  select c.oid, c.relname into rel, rname from pg_catalog.pg_class c where c.relnamespace='grok'::regnamespace and c.relkind='v' and c.relname=p->>'data';
  if rel is null then raise exception 'No such list: %. Use list_data to see what is available.', left(coalesce(p->>'data','(empty)'),80); end if;
  if act='describe' then
    return jsonb_build_object('data',rname,'about',split_part(pg_catalog.obj_description(rel,'pg_class'),'|',2),'columns',
      (select jsonb_agg(a.attname||' ('||pg_catalog.format_type(a.atttypid,null)||')' order by a.attnum) from pg_catalog.pg_attribute a where a.attrelid=rel and a.attnum>0 and not a.attisdropped));
  end if;
  if act is distinct from 'get' then raise exception 'Unknown action'; end if;

  if jsonb_array_length(coalesce(p->'filters','[]'))>20 or jsonb_array_length(coalesce(p->'measures','[]'))>10 or jsonb_array_length(coalesce(p->'group_by','[]'))>5 then
    raise exception 'Too many filters, measures or groups'; end if;
  grouped := jsonb_array_length(coalesce(p->'measures','[]'))>0 or jsonb_array_length(coalesce(p->'group_by','[]'))>0;
  if grouped then
    for x in select jsonb_array_elements_text(coalesce(p->'group_by','[]')) loop
      e := grok.col(rel,x); nm := replace(x,':','_'); grp := grp||e; sel := sel||format('%s as %I',e,nm); names := names||nm;
    end loop;
    for m in select jsonb_array_elements(case when jsonb_array_length(coalesce(p->'measures','[]'))=0 then '[{"fn":"count"}]'::jsonb else p->'measures' end) loop
      op := m->>'fn';
      if op='count' then e := 'count(*)'; nm := 'count';
      elsif op='count_distinct' then e := format('count(distinct %s)', grok.col(rel,m->>'column')); nm := 'distinct_'||(m->>'column');
      elsif op in ('sum','avg','min','max') then e := format('%s(%s)', op, grok.col(rel,m->>'column')); if op='avg' then e := format('round((%s)::numeric,2)',e); end if; nm := op||'_'||(m->>'column');
      else raise exception 'Unknown measure: use count, count_distinct, sum, avg, min or max'; end if;
      nm := replace(nm,':','_'); if nm = any(names) then continue; end if;
      sel := sel||format('%s as %I',e,nm); names := names||nm;
    end loop;
  else
    for x in select jsonb_array_elements_text(coalesce(nullif(p->'columns','[]'::jsonb),(select jsonb_agg(a.attname order by a.attnum) from pg_catalog.pg_attribute a
               where a.attrelid=rel and a.attnum>0 and not a.attisdropped and a.attname not in ('transcript','body','content','description')))) loop
      e := grok.col(rel,x); nm := replace(x,':','_'); if nm = any(names) then continue; end if;
      sel := sel||format('%s as %I',e,nm); names := names||nm;
    end loop;
  end if;

  for f in select jsonb_array_elements(coalesce(p->'filters','[]')) loop
    e := grok.col(rel,f->>'column'); op := f->>'op';
    select case when f->>'column' ~ '^(day|week|month|year):' then 'date' else pg_catalog.format_type(a.atttypid,null) end into typ
      from pg_catalog.pg_attribute a where a.attrelid=rel and a.attname=regexp_replace(f->>'column','^(day|week|month|year):','');
    if op in ('=','<','<=','>','>=') then cond := cond||format('%s %s %L::%s', e, op, f->>'value', typ);
    elsif op='!=' then cond := cond||format('%s is distinct from %L::%s', e, f->>'value', typ);
    elsif op='contains' then cond := cond||format('%s::text ilike %L', e, '%'||replace(replace(replace(coalesce(f->>'value',''),'\','\\'),'%','\%'),'_','\_')||'%');
    elsif op='in' then
      if jsonb_typeof(f->'value') is distinct from 'array' or jsonb_array_length(f->'value') not between 1 and 100 then raise exception '"in" needs a list of 1 to 100 values'; end if;
      cond := cond||format('%s in (%s)', e, (select string_agg(format('%L::%s',v,typ),',') from jsonb_array_elements_text(f->'value') v));
    elsif op='is_null' then cond := cond||format('%s is null', e);
    elsif op='not_null' then cond := cond||format('%s is not null', e);
    else raise exception 'Unknown filter: use =, !=, <, <=, >, >=, contains, in, is_null or not_null'; end if;
  end loop;

  x := nullif(p->>'order_by','');
  if x is null then ord := case when grouped then '1' else null end;
  elsif replace(x,':','_') = any(names) then ord := format('%I', replace(x,':','_'));
  elsif grouped then raise exception 'order_by must be one of: %', array_to_string(names,', ');
  else ord := grok.col(rel,x); end if;
  q := format('select %s from grok.%I%s%s%s limit %s offset %s', array_to_string(sel,', '), rname,
    case when cardinality(cond)>0 then ' where '||array_to_string(cond,' and ') else '' end,
    case when cardinality(grp)>0 then ' group by '||array_to_string(grp,', ') else '' end,
    case when ord is not null then ' order by '||ord||case when (p->>'desc')::boolean then ' desc nulls last' else ' asc nulls last' end else '' end,
    n+1, least(greatest(coalesce((p->>'offset')::int,0),0),100000));
  execute 'select coalesce(jsonb_agg(t),''[]'') from ('||q||') t' into rows;
  return jsonb_build_object('data',rname,'rows',case when jsonb_array_length(rows)>n then rows - n else rows end,'more',jsonb_array_length(rows)>n);
end $$;
grant create on schema grok to grok_reader;
alter function grok.col(oid,text) owner to grok_reader;
alter function grok.read(jsonb) owner to grok_reader;
revoke create on schema grok from grok_reader;
revoke all on function grok.col(oid,text), grok.read(jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------ WHO IS CONNECTED
create table if not exists acc.connector_clients (client_id text primary key, client_name text not null, redirect_uris text[] not null, created_at timestamptz not null default now());
create table if not exists acc.connector_codes (code_hash text primary key, client_id text not null references acc.connector_clients on delete cascade, redirect_uri text not null, challenge text not null,
  approved_by text not null, expires_at timestamptz not null, used_at timestamptz, grant_id bigint);
create table if not exists acc.connector_grants (id bigint generated always as identity primary key, client_id text not null references acc.connector_clients on delete cascade, approved_by text not null,
  created_at timestamptz not null default now(), access_hash text unique, access_until timestamptz, refresh_hash text unique, refresh_until timestamptz, old_refresh_hash text, old_refresh_until timestamptz,
  last_used_at timestamptz, stopped_at timestamptz, stopped_by text);
create table if not exists acc.connector_log (id bigint generated always as identity primary key, grant_id bigint not null references acc.connector_grants on delete cascade, at timestamptz not null default now(),
  action text not null, args jsonb, row_count int, ms int, error text);
create index if not exists connector_log_grant_at on acc.connector_log (grant_id, at desc);
create index if not exists connector_grants_old_refresh on acc.connector_grants (old_refresh_hash);
do $$ declare t text; begin
  foreach t in array array['connector_clients','connector_codes','connector_grants','connector_log'] loop
    execute format('alter table acc.%I enable row level security', t);
    execute format('revoke all on acc.%I from public, anon, authenticated, service_role', t);
    execute format('drop policy if exists no_customer_access on acc.%I', t);
    execute format('create policy no_customer_access on acc.%I as restrictive for all to authenticated using ((select not app.is_customer())) with check ((select not app.is_customer()))', t);
  end loop;
end $$;

create or replace function acc.connector_is_super(p_email text) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from adm.user_permissions p where lower(p.email)=lower(p_email) and p.super_admin) $$;

-- only Grok's own addresses may receive the login
create or replace function acc.connector_uri_ok(p text) returns boolean language sql immutable set search_path to '' as $$
  select coalesce(p ~ '^https://([a-z0-9-]+\.)*(grok\.com|x\.ai)(/[^\s#\\@]*)?$', false) $$;

create or replace function acc.connector_register(p_name text, p_uris text[]) returns text language plpgsql security definer set search_path to '' as $$
declare v text := 'jc_'||replace(gen_random_uuid()::text,'-','');
begin
  if coalesce(cardinality(p_uris),0) not between 1 and 5 or exists (select 1 from unnest(p_uris) u where not acc.connector_uri_ok(u)) then raise exception 'redirect_uri not allowed'; end if;
  delete from acc.connector_clients c where c.created_at < now()-interval '1 day' and not exists (select 1 from acc.connector_grants g where g.client_id=c.client_id);
  if (select count(*) from acc.connector_clients where created_at > now()-interval '1 day') >= 100 then raise exception 'too many registrations'; end if;
  insert into acc.connector_clients(client_id,client_name,redirect_uris) values (v, coalesce(nullif(left(btrim(p_name),60),''),'Unnamed app'), p_uris);
  return v;
end $$;

create or replace function acc.connector_client(p_client text, p_redirect text) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('name',c.client_name,'host',substring(p_redirect from '^https://([^/]+)')) from acc.connector_clients c where c.client_id=p_client and p_redirect = any(c.redirect_uris) $$;

create or replace function acc.connector_approve(p_client text, p_redirect text, p_challenge text, p_email text, p_code_hash text) returns boolean language plpgsql security definer set search_path to '' as $$
begin
  if not acc.connector_is_super(p_email) then raise exception 'only a super admin can allow this'; end if;
  if acc.connector_client(p_client,p_redirect) is null then raise exception 'unknown app'; end if;
  if coalesce(p_challenge,'') !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'bad challenge'; end if;
  delete from acc.connector_codes where expires_at < now()-interval '1 day';
  insert into acc.connector_codes(code_hash,client_id,redirect_uri,challenge,approved_by,expires_at) values (p_code_hash,p_client,p_redirect,p_challenge,lower(p_email),now()+interval '5 minutes');
  return true;
end $$;

create or replace function acc.connector_token(p_client text, p_code_hash text, p_redirect text, p_challenge text, p_old_refresh text, p_access text, p_refresh text) returns boolean language plpgsql security definer set search_path to '' as $$
declare k acc.connector_codes; g acc.connector_grants; v bigint;
begin
  if p_code_hash is not null then
    select * into k from acc.connector_codes where code_hash=p_code_hash for update;
    if k.code_hash is null then return false; end if;
    if k.used_at is not null then   -- a code used twice may have been stolen: stop what it opened
      update acc.connector_grants set stopped_at=now(), stopped_by='code used twice' where id=k.grant_id and stopped_at is null; return false; end if;
    if k.expires_at<now() or k.client_id is distinct from p_client or k.redirect_uri is distinct from p_redirect or k.challenge is distinct from p_challenge or not acc.connector_is_super(k.approved_by) then return false; end if;
    insert into acc.connector_grants(client_id,approved_by,access_hash,access_until,refresh_hash,refresh_until)
      values (p_client,k.approved_by,p_access,now()+interval '1 hour',p_refresh,now()+interval '60 days') returning id into v;
    update acc.connector_codes set used_at=now(), grant_id=v where code_hash=p_code_hash;
    return true;
  end if;
  select * into g from acc.connector_grants where client_id=p_client and (refresh_hash=p_old_refresh or old_refresh_hash=p_old_refresh) for update;
  if g.id is null or g.stopped_at is not null or g.refresh_until<now() or not acc.connector_is_super(g.approved_by) then return false; end if;
  if g.refresh_hash is distinct from p_old_refresh and g.old_refresh_until<now() then
    update acc.connector_grants set stopped_at=now(), stopped_by='old key used again' where id=g.id; return false; end if;
  update acc.connector_grants set access_hash=p_access, access_until=now()+interval '1 hour', old_refresh_hash=p_old_refresh, old_refresh_until=now()+interval '2 minutes',
    refresh_hash=p_refresh, refresh_until=now()+interval '60 days' where id=g.id;
  return true;
end $$;

-- every question goes through here: is the key good, read, write it in the log
create or replace function acc.connector_call(p_access text, p_args jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare g acc.connector_grants; r jsonb; err text; t timestamptz := clock_timestamp();
begin
  select * into g from acc.connector_grants where access_hash=p_access and access_until>now() and stopped_at is null;
  if g.id is null or not acc.connector_is_super(g.approved_by) then return jsonb_build_object('denied',true); end if;
  if p_args is null then return jsonb_build_object('ok',true); end if;
  if (select count(*) from acc.connector_log where grant_id=g.id and at>now()-interval '1 minute')>=60 then return jsonb_build_object('error','Too many questions in one minute. Wait a little and try again.'); end if;
  begin r := grok.read(p_args); exception when others then err := left(sqlerrm,300); end;
  insert into acc.connector_log(grant_id,action,args,row_count,ms,error)
    values (g.id, left(coalesce(p_args->>'action','?'),20), case when length(p_args::text)<4000 then p_args - 'action' end, jsonb_array_length(r->'rows'), extract(milliseconds from clock_timestamp()-t)::int, err);
  update acc.connector_grants set last_used_at=now() where id=g.id;
  return case when err is null then jsonb_build_object('result',r) else jsonb_build_object('error',err) end;
end $$;

-- for grok-connect.html (signed-in super admins)
create or replace function acc.connector_status() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not app.is_superadmin() then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'connections',(select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',c.client_name,'approved_by',g.approved_by,'created_at',g.created_at,'last_used_at',g.last_used_at,'stopped_at',g.stopped_at,
        'on',g.stopped_at is null and g.refresh_until>now(),'questions',(select count(*) from acc.connector_log l where l.grant_id=g.id)) order by g.id desc),'[]') from acc.connector_grants g join acc.connector_clients c using (client_id)),
    'log',(select coalesce(jsonb_agg(x order by x.at desc),'[]') from (select l.at,l.action,l.args,l.row_count,l.error from acc.connector_log l order by l.id desc limit 50) x),
    'lists',(select jsonb_object_agg(z.g,z.n) from (select split_part(obj_description(k.oid,'pg_class'),'|',1) g, jsonb_agg(replace(k.relname,'_',' ') order by k.oid) n from pg_catalog.pg_class k where k.relnamespace='grok'::regnamespace and k.relkind='v' group by 1) z));
end $$;
create or replace function acc.connector_stop(p_id bigint) returns boolean language plpgsql security definer set search_path to '' as $$
begin
  if not app.is_superadmin() then raise exception 'not allowed'; end if;
  update acc.connector_grants set stopped_at=now(), stopped_by=app.current_user_email(), access_hash=null, refresh_hash=null, old_refresh_hash=null where id=p_id and stopped_at is null;
  return found;
end $$;

revoke all on function acc.connector_is_super(text), acc.connector_uri_ok(text), acc.connector_register(text,text[]), acc.connector_client(text,text), acc.connector_approve(text,text,text,text,text),
  acc.connector_token(text,text,text,text,text,text,text), acc.connector_call(text,jsonb), acc.connector_status(), acc.connector_stop(bigint) from public, anon, authenticated;
grant execute on function acc.connector_register(text,text[]), acc.connector_client(text,text), acc.connector_approve(text,text,text,text,text), acc.connector_token(text,text,text,text,text,text,text), acc.connector_call(text,jsonb) to service_role;
grant execute on function acc.connector_status(), acc.connector_stop(bigint) to authenticated;
notify pgrst, 'reload schema';
