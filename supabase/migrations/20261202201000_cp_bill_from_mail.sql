-- 2 Dec 2026 (Ayush, final): a CP's brokerage "Bill Raised" = the day the CP's invoice is ENTERED IN INVOICE PROCESSING
-- (JainE "New Bill Recording", flow 26) - that day in IST, not the date printed on the bill.
-- The CP-email reader (edge fn cp-bill-mail + cpm.bill_mails + cpm.bill_mail_apply) is built but PARKED: no cron. Ayush is
-- asking whether Bill Raised should follow the email instead; if so, a Gemini check that the mail really is an invoice
-- comes first.
-- Applied by one-time cron cpm_billpage_once 20:10 IST 2 Dec (no DDL in office hours).

-- every CP invoice mail seen once, with what JainE did with it
create table if not exists cpm.bill_mails (
  msg_id      text primary key,
  mail_from   text,
  subject     text,
  files       text,
  received_at timestamptz,
  partner_id  bigint,
  booking_id  uuid,
  result      text,      -- 'filled' | 'already raised' | 'needs check' | 'not a CP'
  note        text,
  created_at  timestamptz not null default now()
);
alter table cpm.bill_mails enable row level security;
drop policy if exists bill_mails_rw on cpm.bill_mails;
create policy bill_mails_rw on cpm.bill_mails for all to authenticated using (cpm.can()) with check (cpm.can());
grant select, insert, update, delete on cpm.bill_mails to authenticated, service_role;

-- which booking a CP's invoice mail is for:
--  1. the CP = the sender's saved email (partner primary / extra email, else a booking's CP email)
--  2. that CP's Active bookings still without an emailed bill
--  3. the one the mail names (flat, or client's first + last name, in the subject, attachment names or text)
--  4. none named and the CP has only one booking whose brokerage is payable -> that one
--  anything else is kept as 'needs check' and noted on the CP's open bookings
create or replace function cpm.bill_mail_apply(p_mails jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare m jsonb; frm text; pid bigint; hay text; d date; bid uuid; res text; nt text; cand uuid[]; named uuid[]; pay uuid[]; out jsonb := '[]'::jsonb; done int;
begin
  for m in select * from jsonb_array_elements(coalesce(p_mails, '[]'::jsonb)) loop
    if coalesce(m->>'msg_id','') = '' or exists (select 1 from cpm.bill_mails x where x.msg_id = m->>'msg_id') then continue; end if;
    frm := lower(trim(coalesce(m->>'from','')));
    d := ((m->>'at')::timestamptz at time zone 'Asia/Kolkata')::date;
    pid := null; bid := null; res := null; nt := null; cand := null; named := null; pay := null;
    select pt.id into pid from cpm.partners pt
     where lower(trim(pt.primary_email)) = frm or exists (select 1 from unnest(pt.extra_emails) x where lower(trim(x)) = frm) limit 1;
    if pid is null then
      select b.partner_id into pid from cpm.bookings b where lower(trim(b.cp_email)) = frm and b.partner_id is not null order by b.booking_date desc limit 1;
    end if;
    hay := lower(coalesce(m->>'subject','') || ' ' || coalesce(m->>'files','') || ' ' || coalesce(m->>'text',''));
    if pid is null then
      res := 'not a CP';
    else
      select array_agg(b.id order by b.booking_date) into cand from cpm.bookings b
        left join cpm.payouts po on po.booking_id = b.id and po.kind = 'brokerage'
       where b.partner_id = pid and b.unit_status = 'Active' and b.booking_date <= d
         and (po.bill_date is null or coalesce(po.updated_by,'') like 'JainE Bill Recording%');
      select array_agg(b.id) into named from cpm.bookings b
       where b.id = any(coalesce(cand, '{}'))
         and ((b.flat is not null and length(b.flat) >= 3 and position(lower(b.flat) in hay) > 0)
           or (length(split_part(trim(split_part(b.client_name, '|', 1)), ' ', 1)) >= 3
               and position(lower(split_part(trim(split_part(b.client_name, '|', 1)), ' ', 1)) in hay) > 0
               and position(lower(regexp_replace(trim(split_part(b.client_name, '|', 1)), '^.*\s', '')) in hay) > 0));
      select array_agg(b.id) into pay from cpm.bookings b join cpm.milestones ms on ms.booking_id = b.id
       where b.id = any(coalesce(cand, '{}')) and ms.brokerage_payable;
      if coalesce(array_length(named, 1), 0) = 1 then bid := named[1]; nt := 'named in the mail';
      elsif coalesce(array_length(named, 1), 0) = 0 and coalesce(array_length(pay, 1), 0) = 1 then bid := pay[1]; nt := 'the CP''s only booking with brokerage payable';
      elsif cand is null then res := 'already raised'; nt := 'No booking of this CP is waiting for a bill';
      else res := 'needs check'; nt := 'Could not tell which of the CP''s bookings this invoice is for';
      end if;
    end if;
    if bid is not null then
      insert into cpm.payouts (booking_id, kind, bill_date, updated_by, updated_at)
      values (bid, 'brokerage', d, 'CP email ' || frm, now())
      on conflict (booking_id, kind) do update set bill_date = excluded.bill_date, updated_by = excluded.updated_by, updated_at = now()
       where cpm.payouts.bill_date is null or coalesce(cpm.payouts.updated_by,'') like 'JainE Bill Recording%';
      get diagnostics done = row_count;
      res := case when done > 0 then 'filled' else 'already raised' end;
      update cpm.bookings set review = nullif(regexp_replace(coalesce(review,''), '(; )?CP invoice email [^;]*', '', 'g'), '') where id = bid;
    elsif res = 'needs check' then
      update cpm.bookings set review = concat_ws('; ', nullif(regexp_replace(coalesce(review,''), '(; )?CP invoice email [^;]*', '', 'g'), ''),
             'CP invoice email of ' || to_char(d, 'DD Mon') || ' (' || left(coalesce(m->>'subject',''), 60) || ') - could not tell which booking; type the Bill Raised date')
       where id = any(cand);
    end if;
    insert into cpm.bill_mails (msg_id, mail_from, subject, files, received_at, partner_id, booking_id, result, note)
    values (m->>'msg_id', frm, left(m->>'subject', 300), left(m->>'files', 500), (m->>'at')::timestamptz, pid, bid, res, nt)
    on conflict (msg_id) do nothing;
    out := out || jsonb_build_object('from', frm, 'subject', m->>'subject', 'date', d, 'booking', bid, 'result', res);
  end loop;
  insert into cpm.settings (key, value, updated_at) values ('last_bill_mail', now()::text || ' ' || out::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return out;
end $f$;
revoke all on function cpm.bill_mail_apply(jsonb) from public, anon, authenticated;
grant execute on function cpm.bill_mail_apply(jsonb) to service_role;

-- Bill Recording: Bill Raised = the day the CP's bill was entered in Invoice Processing (IST), not the bill's own date
do $$ declare f text := pg_get_functiondef('cpm.bill_match()'::regprocedure); begin
  f := replace(f, 'select c.jaine_id, c.created_at::date cdate,', 'select c.jaine_id, (c.created_at at time zone ''Asia/Kolkata'')::date cdate,');
  f := replace(f, '      values (bk.id, ''brokerage'', coalesce(nullif(f.bdate,'''')::date, f.cdate), f.jaine_id::text, bk.amount, ''JainE Bill Recording'', now())' || chr(10) ||
                  '      on conflict (booking_id, kind) do update set doc_id = excluded.doc_id, bill_date = coalesce(cpm.payouts.bill_date, excluded.bill_date), updated_by = excluded.updated_by, updated_at = now();',
                  '      values (bk.id, ''brokerage'', f.cdate, f.jaine_id::text, bk.amount, ''JainE Bill Recording'', now())   -- 2 Dec 2026: Bill Raised = the day it entered Invoice Processing' || chr(10) ||
                  '      on conflict (booking_id, kind) do update set doc_id = excluded.doc_id, bill_date = excluded.bill_date, updated_by = excluded.updated_by, updated_at = now();');
  if position('the day it entered Invoice Processing' in f) = 0 or position('at time zone ''Asia/Kolkata'')::date cdate' in f) = 0 then
    raise exception 'bill_match text not as expected';
  end if;
  execute f;
end $$;

-- the CP bills already matched: Bill Raised moved to the day each was entered in Invoice Processing
update cpm.payouts po set bill_date = (c.created_at at time zone 'Asia/Kolkata')::date, updated_at = now()
  from acc.flow_cases c
 where po.kind = 'brokerage' and coalesce(po.updated_by,'') like 'JainE Bill Recording%'
   and c.jaine_id::text = po.doc_id and c.title ilike '%bill record%'
   and po.bill_date is distinct from (c.created_at at time zone 'Asia/Kolkata')::date;
