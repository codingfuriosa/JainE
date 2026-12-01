-- CP BOOKING MONITORING - Executive Incentive Claim form (26 Nov 2026, Ayush: "Build the Executive incentive form in JainE").
-- Replaces the Google Apps Script "Executive Incentive Claim" form, field for field: the executive's details, ONE bank
-- account, one block per booking (claim stage 1st 50% / 2nd 50% / 100% full, project, unit type, flat, block, booking
-- date, cheque / UTR, clearance date, agreement date, client name / contact / email), PAN, Aadhaar and cancelled-cheque
-- documents (AWS, private bucket), and the declaration. Public page exec-claim.html -> edge function exec-claim ->
-- cpm.exec_claim_submit (this file). For executives only; CPs get no form.
-- Each booking block gets its own invoice number. A block is matched to the Booking Log (same site, client name alike or
-- the same flat, booking date within 15 days, exactly one booking); then its submission date becomes the Exec 50% /
-- Exec Full invoice date (spec 16.4 / 17) unless one is there already. Nothing found -> the claim waits for the CP team.
create table if not exists cpm.exec_claims (
  id            uuid primary key default gen_random_uuid(),
  ref           text unique not null,
  exec_name     text not null,
  company       text,
  address       text not null,
  phone         text not null,
  email         text not null,
  pan           text not null,
  aadhaar       text not null,
  bank_name     text not null,
  account_no    text not null,
  ifsc          text not null,
  files         jsonb not null default '[]',      -- [{kind: pan|aadhaar|cheque, path: s3:..., name, size, type}]
  declared      boolean not null default false,
  total_amount  numeric,
  ip            text,
  status        text not null default 'Received' check (status in ('Received','Checked','Rejected')),
  note          text,
  submitted_at  timestamptz not null default now());
create table if not exists cpm.exec_claim_items (
  id               uuid primary key default gen_random_uuid(),
  claim_id         uuid not null references cpm.exec_claims(id) on delete cascade,
  seq              int not null,
  invoice_no       text unique not null,
  stage            text not null check (stage in ('first50','second50','full')),
  project          text not null,
  unit_type        text,
  flat             text not null,
  block            text,
  booking_date     date not null,
  cheque_utr       text,
  cheque_clear_date date,
  agreement_date   date,
  client_name      text not null,
  client_phone     text not null,
  client_email     text,
  amount           numeric,
  amount_note      text,
  booking_id       uuid references cpm.bookings(id) on delete set null,
  match_note       text,
  created_at       timestamptz not null default now());
create index if not exists exec_claim_items_claim on cpm.exec_claim_items (claim_id);
do $$ declare t text; begin
  foreach t in array array['exec_claims','exec_claim_items'] loop
    execute format('alter table cpm.%I enable row level security', t);
    execute format('drop policy if exists %I_rw on cpm.%I', t, t);
    execute format('create policy %I_rw on cpm.%I for all to authenticated using (cpm.can()) with check (cpm.can())', t, t);
    execute format('grant select, insert, update, delete on cpm.%I to authenticated', t);
    execute format('grant all on cpm.%I to service_role', t);
  end loop;
end $$;

-- what the form may show: projects and unit types with the incentive in force on a date (no booking data)
create or replace function cpm.exec_claim_options() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('projects', coalesce(jsonb_agg(x order by x->>'project'), '[]'::jsonb)) from (
    select jsonb_build_object('project', project, 'units', jsonb_agg(jsonb_build_object('unit_type', unit_type, 'amount', amount, 'from', effective_from, 'to', effective_to) order by unit_type)) x
      from cpm.incentive_config where not needs_confirm group by project) s
$$;

create or replace function cpm.exec_claim_submit(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c uuid; ref text; it jsonb; i int := 0; inv text; bid uuid; n int; note text; amt numeric; anote text; ut text; proj text; d date;
        total numeric := 0; items jsonb := '[]'::jsonb; cfg cpm.incentive_config; inc numeric; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  ref := 'EIC-' || to_char(today, 'YYMMDD') || '-' || lpad(((select count(*) from cpm.exec_claims where (submitted_at at time zone 'Asia/Kolkata')::date = today) + 1)::text, 3, '0');
  insert into cpm.exec_claims (ref, exec_name, company, address, phone, email, pan, aadhaar, bank_name, account_no, ifsc, files, declared, ip)
  values (ref, p->>'exec_name', nullif(p->>'company',''), p->>'address', p->>'phone', lower(p->>'email'), upper(p->>'pan'), p->>'aadhaar',
          p->>'bank_name', p->>'account_no', upper(p->>'ifsc'), coalesce(p->'files','[]'::jsonb), coalesce((p->>'declared')::boolean, false), p->>'ip')
  returning id into c;
  for it in select * from jsonb_array_elements(p->'items') loop
    i := i + 1; inv := ref || '/' || i; proj := it->>'project'; ut := nullif(it->>'unit_type',''); d := (it->>'booking_date')::date;
    -- the Booking Log row: same site, (client alike OR same flat), booking date within 15 days, exactly one
    select count(*), min(b.id::text)::uuid into n, bid from cpm.bookings b
     where cpm.same_site(b.project, proj) and b.booking_date between d - 15 and d + 15
       and (cpm.name_close(it->>'client_name', b.client_name)
            or (regexp_replace(lower(coalesce(b.flat,'')), '[^a-z0-9]', '', 'g') like '%' || regexp_replace(lower(coalesce(it->>'block','') || (it->>'flat')), '[^a-z0-9]', '', 'g')
                and length(regexp_replace(it->>'flat', '[^A-Za-z0-9]', '', 'g')) >= 2));
    if n <> 1 then bid := null; note := case when n = 0 then 'Not found in the Booking Log - the CP team will link it' else n || ' bookings fit - the CP team will link it' end;
    else note := 'Linked to the Booking Log'; end if;
    -- amount: the booking's locked incentive, else the incentive in force on the booking date
    inc := null; anote := null;
    if bid is not null then select amount into inc from cpm.calc_snapshots where booking_id = bid and kind = 'incentive' and is_current; end if;
    if inc is null then cfg := cpm.incentive_for(proj, ut, d); inc := cfg.amount; end if;
    if inc is null then anote := 'To be confirmed by the CP team'; amt := null;
    else amt := case when it->>'stage' = 'full' then inc else inc / 2 end; total := total + amt; end if;
    insert into cpm.exec_claim_items (claim_id, seq, invoice_no, stage, project, unit_type, flat, block, booking_date, cheque_utr, cheque_clear_date, agreement_date,
                                      client_name, client_phone, client_email, amount, amount_note, booking_id, match_note)
    values (c, i, inv, it->>'stage', proj, ut, it->>'flat', nullif(it->>'block',''), d, nullif(it->>'cheque_utr',''), nullif(it->>'cheque_clear_date','')::date,
            nullif(it->>'agreement_date','')::date, it->>'client_name', it->>'client_phone', nullif(lower(it->>'client_email'),''), amt, anote, bid, note);
    -- the Booking Log: the submission date is the executive invoice date (never overwrites a date already there)
    if bid is not null then
      if it->>'stage' in ('first50','full') then
        insert into cpm.payouts (booking_id, kind, bill_date, amount, updated_by) values (bid, 'exec50', today, inc / 2, 'Executive claim ' || inv)
        on conflict (booking_id, kind) do update set bill_date = coalesce(cpm.payouts.bill_date, excluded.bill_date), updated_by = case when cpm.payouts.bill_date is null then excluded.updated_by else cpm.payouts.updated_by end;
      end if;
      if it->>'stage' in ('second50','full') then
        insert into cpm.payouts (booking_id, kind, bill_date, amount, updated_by) values (bid, 'execfull', today, inc / 2, 'Executive claim ' || inv)
        on conflict (booking_id, kind) do update set bill_date = coalesce(cpm.payouts.bill_date, excluded.bill_date), updated_by = case when cpm.payouts.bill_date is null then excluded.updated_by else cpm.payouts.updated_by end;
      end if;
    end if;
    items := items || jsonb_build_object('invoice_no', inv, 'client', it->>'client_name', 'amount', amt, 'amount_note', anote);
  end loop;
  update cpm.exec_claims set total_amount = total where id = c;
  return jsonb_build_object('ref', ref, 'total', total, 'items', items);
end $$;
revoke all on function cpm.exec_claim_submit(jsonb), cpm.exec_claim_options() from public, anon, authenticated;
grant execute on function cpm.exec_claim_submit(jsonb), cpm.exec_claim_options() to service_role;

-- Bill Recording: an executive who claims 100% at once sends ONE bill for the full incentive (Ajoy Das, 25,000, JainE 236)
-- -> that bill fills both executive payouts. Added to cpm.bill_match (20261126204500) below by re-creating it.
notify pgrst, 'reload schema';
