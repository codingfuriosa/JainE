-- CP Monitoring - one Executive Incentive Claim link PER BOOKING (1 Dec 2026, Ayush):
--  * "for the last 2 customers including and other customers excluding whichever customer comes they will have their own Executive
--    Form Link and the link will be made as the row appears" -> cpm.exec_links, one row per booking, made by a trigger when a booking
--    is added to the Booking Log; seeded now for the two latest (Amarjeet Kumar Saha 27 Nov, John Ravi Gomes 28 Nov). Older bookings
--    keep using the general form (exec-claim.html without a token).
--  * "like Digital Booking Form every data which is put will be saved as its filled ... when the First 50% is given and second 50% is
--    eligible then the same form is sent again so the data filled earlier should be saved" -> draft (every answer) and docs (PAN,
--    Aadhaar, cheque, uploaded once) live on the link and are never cleared by a submit.
--  * The booking comes from the link (no searching by name), so its claim is always linked; the stages offered follow what was
--    claimed already (1st 50% -> 2nd 50%; Full 100% only when nothing was claimed).
--  * "if FULL 100% is chosen ... their EXECUTIVE 50% Section will fade out as it will stay blank anyways" -> a Full claim fills only
--    Exec Full (with the whole incentive); Exec 50% stays empty.
-- Applied by one-time cron 20:10 IST 1 Dec (no DDL in office hours).

create table if not exists cpm.exec_links (
  token       text primary key,
  booking_id  uuid not null unique references cpm.bookings(id) on delete cascade,
  draft       jsonb not null default '{}',      -- every answer typed so far (executive, bank, claim fields)
  docs        jsonb not null default '[]',      -- [{kind: pan|aadhaar|cheque, path: s3:..., name, size, type}] uploaded as soon as picked
  created_at  timestamptz not null default now(),
  saved_at    timestamptz,
  opened_at   timestamptz);
alter table cpm.exec_links enable row level security;
drop policy if exists exec_links_read on cpm.exec_links;
create policy exec_links_read on cpm.exec_links for select to authenticated using (cpm.can());
grant select on cpm.exec_links to authenticated;
grant all on cpm.exec_links to service_role;

alter table cpm.exec_claim_items add column if not exists link_token text;
alter table cpm.exec_claim_items add column if not exists invoice_pdf text;      -- s3: path of the invoice (+ the executive's documents) PDF
alter table cpm.exec_claim_items add column if not exists mail jsonb;            -- {at, to, ok, error} of the claim email from Avishek Das's mailbox

create or replace function cpm.new_link_token() returns text language sql volatile set search_path = '' as $$
  select translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_')
$$;

-- a link for every booking added from now on
create or replace function cpm.bookings_exec_link_trg() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into cpm.exec_links (token, booking_id) values (cpm.new_link_token(), new.id) on conflict (booking_id) do nothing;
  return null;
end $$;
revoke all on function cpm.bookings_exec_link_trg() from public, anon, authenticated;
drop trigger if exists bookings_exec_link on cpm.bookings;
create trigger bookings_exec_link after insert on cpm.bookings for each row execute function cpm.bookings_exec_link_trg();

-- ...and for the two latest bookings
insert into cpm.exec_links (token, booking_id)
select cpm.new_link_token(), b.id from cpm.bookings b where b.id in ('9d0571f4-5ba6-4324-bda7-6aca67ca1844', 'a236b48c-10d1-44d3-b22a-185c2dca3e44')
on conflict (booking_id) do nothing;

-- what the form shows for a link: the booking (read-only), its incentive, the stages claimed already, the saved draft and documents
create or replace function cpm.exec_link_load(p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare l cpm.exec_links; b cpm.bookings; inc numeric; st text[];
begin
  select * into l from cpm.exec_links where token = p_token; if l.token is null then return null; end if;
  select * into b from cpm.bookings where id = l.booking_id;
  select amount into inc from cpm.calc_snapshots where booking_id = b.id and kind = 'incentive' and is_current;
  if inc is null then inc := (cpm.incentive_for(b.project, b.unit_type, b.booking_date)).amount; end if;
  select coalesce(array_agg(distinct stage), '{}') into st from cpm.exec_claim_items where booking_id = b.id;
  update cpm.exec_links set opened_at = now() where token = p_token;
  return jsonb_build_object('booking', jsonb_build_object('project', b.project, 'flat', b.flat, 'unit_type', b.unit_type, 'client_name', b.client_name,
           'booking_date', b.booking_date, 'cp_executive', b.cp_executive, 'status', b.unit_status),
         'incentive', inc, 'claimed', to_jsonb(st), 'draft', l.draft, 'docs', l.docs, 'saved_at', l.saved_at);
end $$;

create or replace function cpm.exec_link_save(p_token text, p_draft jsonb, p_docs jsonb default null) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update cpm.exec_links set draft = coalesce(p_draft, draft), docs = coalesce(p_docs, docs), saved_at = now() where token = p_token;
  return found;
end $$;

-- the claim: as before, plus p.booking_id (from a link) links the item straight to its booking, and Full fills only Exec Full
create or replace function cpm.exec_claim_submit(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c uuid; ref text; it jsonb; i int := 0; inv text; bid uuid; n int; note text; amt numeric; anote text; ut text; proj text; d date;
        total numeric := 0; items jsonb := '[]'::jsonb; cfg cpm.incentive_config; inc numeric; today date := (now() at time zone 'Asia/Kolkata')::date;
        fixed uuid := nullif(p->>'booking_id','')::uuid;
begin
  ref := 'EIC-' || to_char(today, 'YYMMDD') || '-' || lpad(((select count(*) from cpm.exec_claims where (submitted_at at time zone 'Asia/Kolkata')::date = today) + 1)::text, 3, '0');
  insert into cpm.exec_claims (ref, exec_name, company, address, phone, email, pan, aadhaar, bank_name, account_no, ifsc, files, declared, ip)
  values (ref, p->>'exec_name', nullif(p->>'company',''), p->>'address', p->>'phone', lower(p->>'email'), upper(p->>'pan'), p->>'aadhaar',
          p->>'bank_name', p->>'account_no', upper(p->>'ifsc'), coalesce(p->'files','[]'::jsonb), coalesce((p->>'declared')::boolean, false), p->>'ip')
  returning id into c;
  for it in select * from jsonb_array_elements(p->'items') loop
    i := i + 1; inv := ref || '/' || i; proj := it->>'project'; ut := nullif(it->>'unit_type',''); d := (it->>'booking_date')::date;
    if fixed is not null then
      bid := fixed; note := 'Linked to the Booking Log (the booking''s own form link)';
    else
      -- the general form: the Booking Log row with the same site, (client alike OR same flat), booking date within 15 days, exactly one
      select count(*), min(b.id::text)::uuid into n, bid from cpm.bookings b
       where cpm.same_site(b.project, proj) and b.booking_date between d - 15 and d + 15
         and (cpm.name_close(it->>'client_name', b.client_name)
              or (regexp_replace(lower(coalesce(b.flat,'')), '[^a-z0-9]', '', 'g') like '%' || regexp_replace(lower(coalesce(it->>'block','') || (it->>'flat')), '[^a-z0-9]', '', 'g')
                  and length(regexp_replace(it->>'flat', '[^A-Za-z0-9]', '', 'g')) >= 2));
      if n <> 1 then bid := null; note := case when n = 0 then 'Not found in the Booking Log - the CP team will link it' else n || ' bookings fit - the CP team will link it' end;
      else note := 'Linked to the Booking Log'; end if;
    end if;
    inc := null; anote := null;
    if bid is not null then select amount into inc from cpm.calc_snapshots where booking_id = bid and kind = 'incentive' and is_current; end if;
    if inc is null then cfg := cpm.incentive_for(proj, ut, d); inc := cfg.amount; end if;
    if inc is null then anote := 'To be confirmed by the CP team'; amt := null;
    else amt := case when it->>'stage' = 'full' then inc else inc / 2 end; total := total + amt; end if;
    insert into cpm.exec_claim_items (claim_id, seq, invoice_no, stage, project, unit_type, flat, block, booking_date, cheque_utr, cheque_clear_date, agreement_date,
                                      client_name, client_phone, client_email, amount, amount_note, booking_id, match_note, link_token)
    values (c, i, inv, it->>'stage', proj, ut, it->>'flat', nullif(it->>'block',''), d, nullif(it->>'cheque_utr',''), nullif(it->>'cheque_clear_date','')::date,
            nullif(it->>'agreement_date','')::date, it->>'client_name', it->>'client_phone', nullif(lower(it->>'client_email'),''), amt, anote, bid, note, nullif(p->>'link_token',''));
    -- the Booking Log: the submission date is the executive invoice date (never overwrites a date already there).
    -- 1st 50% -> Exec 50% (half); 2nd 50% -> Exec Full (half); Full 100% -> Exec Full only, with the whole incentive (Exec 50% stays empty)
    if bid is not null then
      if it->>'stage' = 'first50' then
        insert into cpm.payouts (booking_id, kind, bill_date, amount, updated_by) values (bid, 'exec50', today, inc / 2, 'Executive claim ' || inv)
        on conflict (booking_id, kind) do update set bill_date = coalesce(cpm.payouts.bill_date, excluded.bill_date), updated_by = case when cpm.payouts.bill_date is null then excluded.updated_by else cpm.payouts.updated_by end;
      end if;
      if it->>'stage' in ('second50','full') then
        insert into cpm.payouts (booking_id, kind, bill_date, amount, updated_by) values (bid, 'execfull', today, case when it->>'stage' = 'full' then inc else inc / 2 end, 'Executive claim ' || inv)
        on conflict (booking_id, kind) do update set bill_date = coalesce(cpm.payouts.bill_date, excluded.bill_date), amount = coalesce(excluded.amount, cpm.payouts.amount),
          updated_by = case when cpm.payouts.bill_date is null then excluded.updated_by else cpm.payouts.updated_by end;
      end if;
    end if;
    items := items || jsonb_build_object('id', (select id from cpm.exec_claim_items where invoice_no = inv), 'invoice_no', inv, 'client', it->>'client_name', 'amount', amt, 'amount_note', anote, 'stage', it->>'stage');
  end loop;
  update cpm.exec_claims set total_amount = total where id = c;
  return jsonb_build_object('id', c, 'ref', ref, 'total', total, 'items', items);
end $$;

revoke all on function cpm.exec_link_load(text), cpm.exec_link_save(text, jsonb, jsonb), cpm.exec_claim_submit(jsonb), cpm.new_link_token() from public, anon, authenticated;
grant execute on function cpm.exec_link_load(text), cpm.exec_link_save(text, jsonb, jsonb), cpm.exec_claim_submit(jsonb) to service_role;
notify pgrst, 'reload schema';
