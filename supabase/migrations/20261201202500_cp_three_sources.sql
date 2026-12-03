-- CP Monitoring, 1 Dec 2026 (Ayush): "the Booking Date is different ... CRM has shown wrong, take it from Booking Form Flow or ERP.
-- Take only the Executive Name from CRM. And check if any new Customer comes in either of the 3 sources, add it."
--  * CRM (RealtyBucket broker intimations): ONLY the CP executive's name is taken from it (also when it links to an existing row).
--  * Booking Form flow (the AI read of "Receiving Booking Form" cases): booking date, client, flat, area, rate, consideration, CP.
--  * ERP (Farvision): when it has the booking it overrides the booking form (cpm.fill_from_fv, already).
--  * NEW: a booking form whose agent is a CP (booking_agent filled, not NIL / direct) and that is not in the Booking Log is added,
--    every hour - like Priyanka Halder (30 Nov), who never came through the CRM. A Farvision-only booking has no CP in it, so it is
--    not added (it is not known to be a CP booking).
-- Applied by one-time cron 20:25 IST 1 Dec (no DDL in office hours).

alter table cpm.bookings add column if not exists form_case int;     -- the Booking Form flow case the row was read from

-- the booking date written on the form (DD/MM/YYYY), if it is sensible: within 30 days before / 3 days after the case was raised
create or replace function cpm.form_date(p_result jsonb, p_case_day date) returns date language plpgsql immutable set search_path = '' as $$
declare v text := coalesce(p_result->'fields'->'booking_date'->>'value', ''); d date;
begin
  if v !~ '^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$' then return null; end if;
  begin d := to_date(regexp_replace(v, '[.-]', '/', 'g'), 'DD/MM/YYYY'); exception when others then return null; end;
  if d between p_case_day - 30 and p_case_day + 3 then return d; end if;
  return null;
end $$;

-- form_fill: also the booking date (Farvision outranks - form_fill only runs while a row has no Farvision booking) and the case number
do $$ declare f text := pg_get_functiondef('cpm.form_fill(uuid)'::regprocedure); begin
  f := replace(f, 'pid bigint; nm text; co text;', 'pid bigint; nm text; co text; fd date; tq record;');
  f := replace(f, '  f := a.result->''fields'';', '  f := a.result->''fields'';' || chr(10) || '  fd := cpm.form_date(a.result, (a.created_at at time zone ''Asia/Kolkata'')::date);');
  f := replace(f, '     partner_id = coalesce(partner_id, pid),', '     partner_id = coalesce(partner_id, pid), booking_date = coalesce(fd, booking_date), form_case = a.case_no,');
  f := replace(f, '   where id = p_id;' || chr(10) || '  select * into bk from cpm.bookings where id = p_id;',
                  '   where id = p_id;' || chr(10) || '  select * into tq from cpm.fy_quarter((select x.booking_date from cpm.bookings x where x.id = p_id));' || chr(10) || '  update cpm.bookings set fy = tq.fy, quarter = tq.quarter, month = tq.month where id = p_id;'
                  || chr(10) || '  select * into bk from cpm.bookings where id = p_id;');
  if position('form_case = a.case_no' in f) = 0 or position('cpm.form_date(' in f) = 0 or position('select * into tq from cpm.fy_quarter' in f) = 0 then raise exception 'form_fill text not as expected'; end if;
  execute f;
end $$;

-- rb_match: linking a CRM entry to a row already in the Booking Log also takes the CRM executive's name (and nothing else)
do $$ declare f text := pg_get_functiondef('cpm.rb_match(date,date)'::regprocedure); n int; begin
  n := (length(f) - length(replace(f, 'update cpm.bookings set rb_id = coalesce(rb_id, r.id::text) where id = bid;', ''))) / length('update cpm.bookings set rb_id = coalesce(rb_id, r.id::text) where id = bid;');
  f := replace(f, 'update cpm.bookings set rb_id = coalesce(rb_id, r.id::text) where id = bid;',
                  'update cpm.bookings set rb_id = coalesce(rb_id, r.id::text), cp_executive = coalesce(nullif(trim(regexp_replace(coalesce(r.broker,''''), ''\s+'', '' '', ''g'')), ''''), cp_executive) where id = bid;');
  if n < 2 then raise exception 'rb_match text not as expected (%)', n; end if;
  execute f;
end $$;

-- NEW customers from the Booking Form flow
create or replace function cpm.form_add_new() returns jsonb language plpgsql security definer set search_path = '' as $$
declare a record; f jsonb; agent text; proj text; nm text; d date; bid uuid; pid bigint; t record; fl text; blk text; out jsonb := '[]'::jsonb;
begin
  perform set_config('cpm.internal', 'on', true);
  for a in select c.case_no, c.created_at, au.result from acc.flow_cases c join acc.booking_audits au on au.case_id = c.id
            where c.title = 'Receiving Booking Form' and au.result is not null and c.created_at >= '2026-11-25'
              and not exists (select 1 from cpm.bookings b where b.form_case = c.case_no)
            order by c.created_at loop
    f := a.result->'fields';
    agent := trim(coalesce(f->'booking_agent'->>'value', ''));
    if agent = '' or agent ~* '^(nil|na|n/a|none|direct|self|-+)$' then continue; end if;          -- not a CP booking
    proj := cpm.project_of(f->'project_name'->>'value'); nm := initcap(f->'customer_name'->>'value');
    if proj is null or nm is null then continue; end if;
    d := coalesce(cpm.form_date(a.result, (a.created_at at time zone 'Asia/Kolkata')::date), (a.created_at at time zone 'Asia/Kolkata')::date);
    blk := substring(upper(coalesce(f->'block'->>'value','')) from '^\s*(?:BLOCK|TOWER|BLK)?\s*([0-9A-Z]+(?:[/-][0-9A-Z]+)*)');
    fl := cpm.flat_of(blk, nullif(f->'flat'->>'value','NIL'));
    -- already in the Booking Log? (the CRM lead, the client's name, or the flat - same site, within 15 days)
    select b.id into bid from cpm.bookings b
     where cpm.same_site(b.project, proj) and b.booking_date between d - 15 and d + 15
       and ((a.result->'crm_lead'->>'lead_id' is not null and exists (select 1 from cpm.rb_intimations x where x.id::text = b.rb_id and x.lead_id::text = a.result->'crm_lead'->>'lead_id'))
            or cpm.name_close(split_part(b.client_name, '|', 1), nm)
            or (fl is not null and cpm.flat_key(b.flat) = cpm.flat_key(fl)))
     order by abs(b.booking_date - d) limit 1;
    if bid is not null then
      update cpm.bookings set form_case = coalesce(form_case, a.case_no) where id = bid;
      continue;
    end if;
    select pt.id into pid from cpm.partners pt where cpm.norm(agent) like '%' || cpm.norm(pt.name) || '%' order by length(pt.name) desc limit 1;
    select * into t from cpm.fy_quarter(d);
    insert into cpm.bookings (source, booking_date, fy, quarter, month, partner_id, cp_executive, project, client_name, unit_status, note, review, created_by, form_case)
    values ('manual', d, t.fy, t.quarter, t.month, pid, nullif(trim(split_part(agent, '(', 1)), ''), proj, nm, 'Active',
            'From the booking form (flow case ' || a.case_no || '): agent ' || agent || '. Not in the CRM broker feed.',
            'From the booking form - Farvision will confirm flat, consideration and milestones', 'Booking Form flow', a.case_no)
    returning id into bid;
    insert into cpm.milestones (booking_id, source) values (bid, 'farvision') on conflict do nothing;
    perform cpm.form_fill(bid);                       -- flat, BHK, area, rate, list rate, consideration, co-applicants, incentive
    perform cpm.recalc_brokerage(pid, t.quarter, proj);
    out := out || jsonb_build_object('case', a.case_no, 'client', nm, 'project', proj, 'agent', agent);
  end loop;
  perform set_config('cpm.internal', 'off', true);
  return out;
end $$;
revoke all on function cpm.form_add_new() from public, anon, authenticated;

-- the rows read from booking forms so far
update cpm.bookings set form_case = 53 where id = '9d0571f4-5ba6-4324-bda7-6aca67ca1844' and form_case is null;   -- Amarjeet Kumar Saha
update cpm.bookings set form_case = 54 where id = 'a236b48c-10d1-44d3-b22a-185c2dca3e44' and form_case is null;   -- John Ravi Gomes
update cpm.bookings set form_case = 51 where id = '4bb08c71-77ac-465d-8a19-037b8031ed40' and form_case is null;   -- Tapas Kumar Nandi
update cpm.bookings set form_case = 55 where client_name like 'Priyanka Halder%' and form_case is null;            -- Priyanka Halder
update cpm.bookings set form_case = 52 where id = '5eab2cbd-c9ad-4269-aae6-fa74f3865802' and form_case is null;   -- Pintu Mondal (was Dipsikha Singha Roy)

-- every hour, 09:15-21:15 IST
select cron.unschedule(jobid) from cron.job where jobname = 'cpm_form_add_hourly';
select cron.schedule('cpm_form_add_hourly', '45 3-15 * * *', $c$ select cpm.form_add_new(); $c$);
select cpm.form_add_new();
-- ============================================================================================================================
-- 1 Dec 2026, later (Ayush): "new rows are made from primarily the Booking Form Flow and then if CRM shows, CRM's data to be put.
-- But data should always be rechecked with Booking Form Flow and primarily FarVision."
-- ORDER OF TRUST: Farvision (ERP) > Booking Form flow > CRM. The CRM only names the executive.
--  * form_fill now: reads the booking's own form first (form_case); consideration = the cost sheet's TOTAL FLAT VALUE (it already has
--    PLC, floor rise and parking - the form's PLC / floor-rise boxes are per-sq-ft rates, not amounts); its note is written once; if the
--    consideration changes and the brokerage is not billed, the brokerage is worked out again.
--  * cpm.form_recheck(), every hour: every row read from a booking form and not yet in Farvision is checked against its form again.
--    Rows in Farvision follow Farvision (the daily Farvision sync).
--  * a booking form that matches a row the CRM made first is linked to it and its data put in at once.
do $$ declare f text := pg_get_functiondef('cpm.form_fill(uuid)'::regprocedure); begin
  f := replace(f, '     and ((lead is not null and', '     and ((c.case_no = bk.form_case) or (lead is not null and');
  f := replace(f, '   order by (au.result', '   order by (c.case_no = bk.form_case) desc nulls last, (au.result');
  f := replace(f, '  v_amt := coalesce(cpm.num(a.result->>''unit_price''), v_sba * v_rate);',
    '  select (l->>''amount'')::numeric into v_amt from jsonb_array_elements(coalesce(a.result->''cost_sheets''->0->''line_items'', ''[]''::jsonb)) l'
    || ' where l->>''kind'' = ''SUBTOTAL'' and l->>''label'' ~* ''total flat value'' limit 1;' || chr(10)
    || '  if v_amt is null then v_amt := coalesce(cpm.num(a.result->>''unit_price''), v_sba * v_rate) + coalesce(cpm.num(nullif(a.result->>''parking_value'',''NIL'')),0); end if;');
  f := replace(f, '  if v_amt is not null then v_amt := v_amt + coalesce(cpm.num(nullif(f->''plc''->>''value'',''NIL'')),0) + coalesce(cpm.num(nullif(f->''flc''->>''value'',''NIL'')),0) + coalesce(cpm.num(nullif(a.result->>''parking_value'',''NIL'')),0); end if;',
    '  if v_amt is not null and v_amt is distinct from bk.consideration and not exists (select 1 from cpm.payouts po where po.booking_id = p_id and po.kind = ''brokerage'' and po.bill_date is not null) then'
    || chr(10) || '    update cpm.calc_snapshots set is_current = false where booking_id = p_id and kind = ''brokerage'' and is_current;' || chr(10) || '  end if;');
  f := replace(f, '     note = coalesce(note || '' · '', '''') || ''Booking form (flow case '' || a.case_no || ''): agent '' || coalesce(f->''booking_agent''->>''value'',''-''),',
    '     note = case when coalesce(note, '''') like ''%flow case '' || a.case_no || ''%'' then note else coalesce(note || '' · '', '''') || ''Booking form (flow case '' || a.case_no || ''): agent '' || coalesce(f->''booking_agent''->>''value'',''-'') end,');
  if position('c.case_no = bk.form_case' in f) = 0 or position('total flat value' in f) = 0 or position('is distinct from bk.consideration' in f) = 0 or position('like ''%flow case ''' in f) = 0 then
    raise exception 'form_fill (second patch) text not as expected'; end if;
  execute f;
end $$;

do $$ declare f text := pg_get_functiondef('cpm.form_add_new()'::regprocedure); begin
  f := replace(f, '      update cpm.bookings set form_case = coalesce(form_case, a.case_no) where id = bid;' || chr(10) || '      continue;',
                  '      update cpm.bookings set form_case = coalesce(form_case, a.case_no) where id = bid;' || chr(10) || '      perform cpm.form_fill(bid);   -- the form''s data, unless Farvision has the booking' || chr(10) || '      continue;');
  if position('perform cpm.form_fill(bid);   -- the form' in f) = 0 then raise exception 'form_add_new text not as expected'; end if;
  execute f;
end $$;

create or replace function cpm.form_recheck() returns int language plpgsql security definer set search_path = '' as $$
declare r record; k int := 0;
begin
  perform set_config('cpm.internal', 'on', true);
  for r in select id from cpm.bookings where form_case is not null and fv_booking_no is null and source <> 'excel' loop
    if cpm.form_fill(r.id) then k := k + 1; end if;
  end loop;
  perform set_config('cpm.internal', 'off', true);
  return k;
end $$;
revoke all on function cpm.form_recheck() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'cpm_form_add_hourly';
select cron.schedule('cpm_form_add_hourly', '45 3-15 * * *', $c$ select cpm.form_add_new(); select cpm.form_recheck(); $c$);
select cpm.form_recheck();

notify pgrst, 'reload schema';
