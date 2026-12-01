-- CP MONITORING - Page Monitoring + the CP public portal (27 Nov 2026, Master Development Prompt v2, Phase 2).
-- One portal per Channel Partner, created by itself when the CP is added. No login: a bearer link. The link holds a
-- 43-character random token (256 bits); the database looks a portal up by the token's SHA-256 hash. The token itself is
-- also kept, readable ONLY by people with the CP Monitoring module (the "Copy Link" button needs it); "New link" replaces
-- it and the old link stops working at once. Every portal request goes through the edge function cp-portal, which hashes
-- the token and calls cpm.portal_* below (service role only). Those functions decide the CP themselves and return an
-- explicit ALLOWLIST of fields - never the internal tables. Disabled portal -> every request refused, open tabs included.

-- ---------------------------------------------------------------- portals
create table if not exists cpm.cp_portals (
  id               uuid primary key default gen_random_uuid(),
  partner_id       bigint not null unique references cpm.partners(id) on delete cascade,
  token            text not null,
  token_hash       text not null unique,
  status           text not null default 'Enabled' check (status in ('Enabled','Disabled')),
  override_active  boolean not null default false,     -- keep Enabled even if the CP is deactivated (admin choice)
  created_at       timestamptz not null default now(),
  status_changed_at timestamptz,
  status_changed_by text,
  token_rotated_at timestamptz,
  last_accessed_at timestamptz);
create table if not exists cpm.cp_portal_access (
  id bigserial primary key, portal_id uuid not null references cpm.cp_portals(id) on delete cascade,
  at timestamptz not null default now(), what text, ip_hash text, agent text);
create index if not exists cp_portal_access_portal on cpm.cp_portal_access (portal_id, at desc);
create index if not exists cp_portal_access_ip on cpm.cp_portal_access (ip_hash, at desc);

create or replace function cpm.new_token() returns text language sql volatile set search_path = '' as $$
  select translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_')
$$;
create or replace function cpm.token_hash(t text) returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(coalesce(t,''), 'sha256'), 'hex')
$$;

-- a portal for every CP, now and whenever one is added; deactivating a CP disables its portal unless overridden
create or replace function cpm.partner_portal_trg() returns trigger language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if tg_op = 'INSERT' then
    t := cpm.new_token();
    insert into cpm.cp_portals (partner_id, token, token_hash) values (new.id, t, cpm.token_hash(t)) on conflict (partner_id) do nothing;
  elsif tg_op = 'UPDATE' and old.active and not new.active then
    update cpm.cp_portals set status = 'Disabled', status_changed_at = now(), status_changed_by = 'CP deactivated'
     where partner_id = new.id and not override_active and status = 'Enabled';
  end if;
  return null;
end $$;
drop trigger if exists partner_portal on cpm.partners;
create trigger partner_portal after insert or update of active on cpm.partners for each row execute function cpm.partner_portal_trg();
insert into cpm.cp_portals (partner_id, token, token_hash)
select p.id, t.t, cpm.token_hash(t.t) from cpm.partners p cross join lateral (select cpm.new_token() t) t
 where not exists (select 1 from cpm.cp_portals x where x.partner_id = p.id);

-- module people: new link (old one dies at once)
create or replace function cpm.portal_rotate(p_portal uuid) returns text language plpgsql security definer set search_path = '' as $$
declare t text := cpm.new_token();
begin
  if not cpm.can() then raise exception 'Not allowed'; end if;
  update cpm.cp_portals set token = t, token_hash = cpm.token_hash(t), token_rotated_at = now() where id = p_portal;
  return t;
end $$;
grant execute on function cpm.portal_rotate(uuid) to authenticated;

-- ---------------------------------------------------------------- content the portal shows (edited inside JainE only)
create table if not exists cpm.cp_projects (
  id            bigserial primary key,
  project       text not null unique,                 -- the Booking Log's project name
  sort          int not null default 100,
  draft         jsonb not null default '{}',          -- {description, highlights[], unit_types[], amenities[], specifications[], location, connectivity[], other}
  published     jsonb,
  status        text not null default 'Draft' check (status in ('Draft','Published')),
  published_at  timestamptz,
  published_by  text,
  updated_at    timestamptz not null default now(),
  updated_by    text);
create table if not exists cpm.cp_project_history (
  id bigserial primary key, project_id bigint not null references cpm.cp_projects(id) on delete cascade,
  at timestamptz not null default now(), by text, action text not null, content jsonb);
create table if not exists cpm.cp_portal_content (
  key          text primary key check (key in ('about','help')),
  draft        jsonb not null default '{}',
  published    jsonb,
  published_at timestamptz,
  updated_at   timestamptz not null default now(),
  updated_by   text);
insert into cpm.cp_portal_content (key) values ('about'), ('help') on conflict do nothing;

create table if not exists cpm.cp_rewards (
  id           uuid primary key default gen_random_uuid(),
  partner_id   bigint not null references cpm.partners(id) on delete cascade,
  name         text not null,
  description  text,
  reward_date  date,
  project      text,
  award        text,
  image_path   text,
  cert_path    text,
  published    boolean not null default true,
  created_at   timestamptz not null default now(), created_by text,
  updated_at   timestamptz not null default now(), updated_by text,
  deleted_at   timestamptz, deleted_by text);
create table if not exists cpm.cp_media (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('project_image','gallery','document','invoice_doc')),
  project      text,
  partner_id   bigint references cpm.partners(id) on delete cascade,   -- set = only that CP sees it
  title        text,
  path         text not null,                        -- s3:...
  mime         text,
  size_bytes   bigint,
  sort         int not null default 100,
  published    boolean not null default true,
  created_at   timestamptz not null default now(), created_by text,
  deleted_at   timestamptz, deleted_by text);
create index if not exists cp_media_proj on cpm.cp_media (project) where deleted_at is null;

-- milestone history (every change of 10% / 20% / agreement / payable)
create table if not exists cpm.milestone_history (
  id bigserial primary key, booking_id uuid not null references cpm.bookings(id) on delete cascade, at timestamptz not null default now(),
  field text not null, old_value text, new_value text);
create or replace function cpm.milestone_hist_trg() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.p10 is distinct from new.p10 then insert into cpm.milestone_history (booking_id, field, old_value, new_value) values (new.booking_id, '10% Payment', old.p10::text, new.p10::text); end if;
  if old.p20 is distinct from new.p20 then insert into cpm.milestone_history (booking_id, field, old_value, new_value) values (new.booking_id, '20% Payment', old.p20::text, new.p20::text); end if;
  if old.agreement is distinct from new.agreement then insert into cpm.milestone_history (booking_id, field, old_value, new_value) values (new.booking_id, 'Agreement Signed', old.agreement::text, new.agreement::text); end if;
  if old.brokerage_payable is distinct from new.brokerage_payable then insert into cpm.milestone_history (booking_id, field, old_value, new_value) values (new.booking_id, 'Brokerage Payable', old.brokerage_payable::text, new.brokerage_payable::text); end if;
  return null;
end $$;
drop trigger if exists milestone_hist on cpm.milestones;
create trigger milestone_hist after update on cpm.milestones for each row execute function cpm.milestone_hist_trg();

-- RLS + audit like every other cpm table
do $$ declare t text; begin
  foreach t in array array['cp_portals','cp_portal_access','cp_projects','cp_project_history','cp_portal_content','cp_rewards','cp_media','milestone_history'] loop
    execute format('alter table cpm.%I enable row level security', t);
    execute format('drop policy if exists %I_rw on cpm.%I', t, t);
    execute format('create policy %I_rw on cpm.%I for all to authenticated using (cpm.can()) with check (cpm.can())', t, t);
    execute format('grant select, insert, update, delete on cpm.%I to authenticated', t);
    execute format('grant all on cpm.%I to service_role', t);
  end loop;
  foreach t in array array['cp_portals','cp_projects','cp_portal_content','cp_rewards','cp_media'] loop
    execute format('drop trigger if exists %I_audit on cpm.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on cpm.%I for each row execute function cpm.audit_row()', t, t);
  end loop;
end $$;
grant usage, select on all sequences in schema cpm to authenticated, service_role;

-- settings: the contract's payment term next to the 7-day monitoring threshold
insert into cpm.settings (key, value) values ('contract_pay_working_days', '14') on conflict do nothing;

-- the projects, filled from the Reckoner's checked facts (published so every portal shows all projects at once)
insert into cpm.cp_projects (project, sort, draft, published, status, published_at, published_by)
select x.project, x.sort, x.c, x.c, 'Published', now(), 'Reckoner' from (
  select case p.name when 'Dream EcoCity' then 'Dream Eco City' when 'Dream EcoCity Bungalows' then 'Dream Eco City Bungalows' else p.name end project,
         row_number() over (order by p.name) * 10 sort,
         jsonb_build_object(
           'description', coalesce(p.description, ''),
           'location', concat_ws(', ', p.locality, p.city),
           'highlights', to_jsonb(array_remove(array[
               case when p.status is not null then p.status end,
               case when p.land_area is not null then 'Land: ' || p.land_area end,
               case when p.towers is not null then 'Towers: ' || p.towers end,
               case when p.height is not null then 'Height: ' || p.height end,
               case when p.open_space is not null then 'Open space: ' || p.open_space end,
               case when p.possession_note is not null then 'Possession: ' || p.possession_note end,
               case when p.rera_no is not null then 'RERA: ' || p.rera_no end], null)),
           'unit_types', coalesce((select jsonb_agg(c.name || coalesce(' · ' || c.sba_min || coalesce('–' || c.sba_max, '') || ' sq ft', '') order by c.sort, c.name)
                                     from rk.configurations c where c.project_id = p.id and not coalesce(c.archived, false)), '[]'::jsonb),
           'amenities', coalesce((select jsonb_agg(a.name order by a.sort, a.name) from rk.amenities a where a.project_id = p.id and not coalesce(a.archived, false)), '[]'::jsonb),
           'specifications', '[]'::jsonb,
           'connectivity', coalesce((select jsonb_agg(l.name || coalesce(' · ' || l.distance_km || ' km', '') order by l.sort, l.distance_km nulls last)
                                       from rk.landmarks l where l.project_id = p.id and not coalesce(l.archived, false)), '[]'::jsonb),
           'other', '') c
    from rk.projects p where p.locality is not null and not coalesce(p.archived, false)) x
on conflict (project) do nothing;

-- ---------------------------------------------------------------- cancellation email: the v2 wording (spec section 4)
create or replace function cpm.email_text_trg() returns trigger language plpgsql security definer set search_path = '' as $$
declare bk cpm.bookings; who cpm.partners;
begin
  if new.kind <> 'cancellation' then return new; end if;
  select * into bk from cpm.bookings where id = new.booking_id; select * into who from cpm.partners where id = bk.partner_id;
  new.subject := 'Booking Status Update – ' || bk.project || ' | ' || bk.client_name || ' | ' || coalesce(bk.flat, '');
  new.body := 'Dear ' || coalesce(who.name, 'Partner') || E',\n\nThis is to inform you that the booking of ' || bk.client_name || ' at ' || bk.project || ', Unit ' || coalesce(bk.flat, '')
    || E', has been marked as cancelled in our records.\n\nBooking Details:\n\n- Client Name: ' || bk.client_name || E'\n- Project: ' || bk.project
    || E'\n- Unit Type: ' || coalesce(bk.unit_type, '') || E'\n- Flat Details: ' || coalesce(bk.flat, '') || E'\n- Booking Date: ' || to_char(bk.booking_date, 'DD Mon YYYY')
    || E'\n- Cancellation Date: ' || coalesce(to_char(bk.cancellation_date, 'DD Mon YYYY'), '{{Cancellation Date}}')
    || E'\n\nThis communication is being shared for informational purposes only and should not be construed as any decision regarding brokerage or incentive settlement.'
    || E'\n\nFor any clarification, please contact our CP Team.\n\nWarm regards,\nThe Jain Group';
  return new;
end $$;
drop trigger if exists email_text on cpm.emails;
create trigger email_text before insert or update of body on cpm.emails for each row when (new.kind = 'cancellation' and new.status <> 'sent') execute function cpm.email_text_trg();

-- the calculator's flat value per project and BHK: the CP deck's Ananta values, the Reckoner's published prices elsewhere
create or replace view cpm.calc_prices with (security_invoker = true) as
  select 'Dream Ananta'::text project, v.bhk, v.label, v.amount from (values (2,'2 BHK',6500000::numeric),(3,'3 BHK',7500000),(4,'4 BHK',12500000)) v(bhk,label,amount)
  union all
  (select distinct on (pn, cf.bedrooms) pn, cf.bedrooms, cf.bedrooms || ' BHK', c.amount
    from rk.charges c join rk.projects p on p.id = c.project_id join rk.configurations cf on cf.id = c.configuration_id
    cross join lateral (select case p.name when 'Dream EcoCity' then 'Dream Eco City' else p.name end pn) n
   where c.kind = 'unit_price' and c.unit = 'lump_sum' and not coalesce(c.internal,false) and not coalesce(c.archived,false)
     and coalesce(c.vstatus,'') not in ('rejected','na') and cf.bedrooms between 1 and 5 and p.name not in ('Dream Ananta')
   order by pn, cf.bedrooms, c.amount);
revoke all on cpm.calc_prices from anon, authenticated;
grant select on cpm.calc_prices to service_role;

-- ---------------------------------------------------------------- the portal's server side (service role only)
-- which portal: by token hash, Enabled only; logs the visit; at most 120 requests a minute from one address
create or replace function cpm.portal_open(p_hash text, p_what text, p_ip text, p_agent text) returns uuid language plpgsql security definer set search_path = '' as $$
declare pid uuid; ip text := cpm.token_hash(coalesce(p_ip,''));
begin
  if (select count(*) from cpm.cp_portal_access where ip_hash = ip and at > now() - interval '1 minute') >= 120 then raise exception 'rate'; end if;
  select id into pid from cpm.cp_portals where token_hash = p_hash and status = 'Enabled';
  if pid is null then return null; end if;
  insert into cpm.cp_portal_access (portal_id, what, ip_hash, agent) values (pid, left(p_what, 40), ip, left(p_agent, 120));
  update cpm.cp_portals set last_accessed_at = now() where id = pid;
  return pid;
end $$;

-- EVERYTHING the portal may show, field by field (allowlist). Never select * from an internal table here.
create or replace function cpm.portal_data(p_hash text, p_ip text, p_agent text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare pid uuid; cp cpm.partners; q text; fy text; today date := (now() at time zone 'Asia/Kolkata')::date; out jsonb;
begin
  pid := cpm.portal_open(p_hash, 'data', p_ip, p_agent);
  if pid is null then return null; end if;
  select pt.* into cp from cpm.cp_portals po join cpm.partners pt on pt.id = po.partner_id where po.id = pid;
  select t.quarter, t.fy into q, fy from cpm.fy_quarter(today) t;
  with b as (
    select bk.id, bk.booking_date, bk.fy, bk.quarter, bk.project, bk.client_name, bk.unit_type, bk.flat, bk.consideration, bk.car_parking,
           bk.unit_status, bk.cancellation_date, m.p10, m.p20, m.agreement, coalesce(m.brokerage_payable, false) payable,
           s.pct, s.amount brokerage, po.bill_date, po.doc_id, po.paid_date
      from cpm.bookings bk
      left join cpm.milestones m on m.booking_id = bk.id
      left join cpm.calc_snapshots s on s.booking_id = bk.id and s.kind = 'brokerage' and s.is_current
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
        'brokerage_pct', b.pct, 'brokerage', b.brokerage, 'payable', b.payable) order by b.booking_date desc) from b), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object(
        'doc_id', b.doc_id, 'booking', b.client_name, 'flat', b.flat, 'project', b.project, 'invoice_date', b.bill_date, 'amount', b.brokerage,
        'payout_date', b.paid_date, 'status', case when b.paid_date is not null then 'Paid' else 'Under processing' end,
        'file', case when exists (select 1 from acc.flow_cases fc where fc.jaine_id::text = b.doc_id) then 'inv:' || b.doc_id end) order by b.bill_date desc)
      from b where b.bill_date is not null), '[]'::jsonb),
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
end $$;

-- a file: only if it belongs to this CP (or is a published project file). Returns the s3 path for the edge function to sign.
create or replace function cpm.portal_file(p_hash text, p_ref text, p_ip text) returns text language plpgsql security definer set search_path = '' as $$
declare pid uuid; cpid bigint; path text; parts text[] := string_to_array(coalesce(p_ref,''), ':');
begin
  pid := cpm.portal_open(p_hash, 'file', p_ip, null); if pid is null then return null; end if;
  select partner_id into cpid from cpm.cp_portals where id = pid;
  if parts[1] = 'md' then
    select md.path into path from cpm.cp_media md where md.id::text = parts[2] and md.published and md.deleted_at is null
       and (md.partner_id = cpid or (md.partner_id is null and md.project is not null));
  elsif parts[1] = 'rw' then
    select case when parts[3] = 'cert' then r.cert_path else r.image_path end into path from cpm.cp_rewards r
     where r.id::text = parts[2] and r.partner_id = cpid and r.published and r.deleted_at is null;
  elsif parts[1] = 'inv' then
    -- the bill must be on one of THIS CP's bookings
    select max(case when e->>'label' = 'Attachment' then e->>'value' end) into path
      from acc.flow_cases fc, jsonb_array_elements(case when jsonb_typeof(fc.trigger_details) = 'array' then fc.trigger_details else '[]'::jsonb end) e
     where fc.jaine_id::text = parts[2]
       and exists (select 1 from cpm.payouts po join cpm.bookings bk on bk.id = po.booking_id where po.doc_id = parts[2] and po.kind = 'brokerage' and bk.partner_id = cpid);
  end if;
  return path;
end $$;
revoke all on function cpm.portal_open(text,text,text,text), cpm.portal_data(text,text,text), cpm.portal_file(text,text,text) from public, anon, authenticated;
grant execute on function cpm.portal_data(text,text,text), cpm.portal_file(text,text,text) to service_role;
notify pgrst, 'reload schema';

-- ---------------------------------------------------------------- About Jain Group + Help & Contact, from the Jain Group website (Ayush's
-- own site: Our Story, Home, Awards, Hospitality, Our Development, Contact), published straight away; editable in Page Monitoring
update cpm.cp_portal_content set draft = x.c::jsonb, published = x.c::jsonb, published_at = now(), updated_by = 'Jain Group website' from (values
('about', $j${
 "tagline": "Enablers of people's dreams",
 "intro": [
  "The Jain Group is one of the most dynamic and admired organisations in the Real Estate, Hospitality and Finance sectors in East India. More than three decades ago, the visionary Founder & CMD, Prem Jain, established the auto-financing division — Jain Finance Corporation — earning recognition as a seasoned player in automobile finance.",
  "Topaz Motors came into being in 1998 as a car dealership, and within two years bagged the Best Dealer Award for Eastern India, going on to become a Skoda Auto India dealer. The Group then ventured into Real Estate, creating residential spaces across Kolkata, Siliguri and Durgapur under the Dream Homes brand.",
  "Having developed millions of square feet of residential and commercial real estate, the Group has diversified into 5-star hospitality through a strategic alliance with IHG and its Holiday Inn brand — committed to shaping the future of cities across the country."
 ],
 "highlights": [
  {
   "n": "50+",
   "l": "Years of trust",
   "d": "Across Finance, Real Estate and Hospitality in Eastern India"
  },
  {
   "n": "4,000+",
   "l": "Families settled",
   "d": "Supported by a dedicated community management team"
  },
  {
   "n": "2.5 Mn+",
   "l": "Sq ft delivered",
   "d": "Residential and commercial space completed"
  },
  {
   "n": "3",
   "l": "Cities",
   "d": "Kolkata, Siliguri and Durgapur"
  },
  {
   "n": "100%",
   "l": "Projects in India's Top 100",
   "d": "The only Indian developer with every project listed (Realty+ & CRISIL)"
  },
  {
   "n": "IHG",
   "l": "Holiday Inn partner",
   "d": "The first Holiday Inn in Eastern India"
  }
 ],
 "mission": "To engage in the issues that concern individuals, families and communities through an uncompromising commitment to create outstanding living, work and leisure environments. Our Dream Homes are built on the concept of comfort and luxury coming together, presented in the most marvellous way.",
 "vision": "To be one of the most recognised, admired and loved companies in India — for having constantly worked towards fulfilling people's dreams.",
 "why": [
  {
   "t": "50+ Years of Trust",
   "d": "Five decades of delivering on our promises across Real Estate, Hospitality and Finance in Eastern India.",
   "i": "fa-handshake"
  },
  {
   "t": "Quality Construction",
   "d": "Hi-tech building technologies and uncompromising standards at every stage of development.",
   "i": "fa-helmet-safety"
  },
  {
   "t": "Customer-First",
   "d": "Over 4,000 families settled, supported by a dedicated community management team.",
   "i": "fa-people-roof"
  },
  {
   "t": "Future-Ready Homes",
   "d": "Global tie-ups like Versace and Hager — first-of-their-kind future-ready homes in Eastern India.",
   "i": "fa-bolt"
  },
  {
   "t": "Prime Locations",
   "d": "Sought-after addresses across Kolkata, Siliguri and Durgapur, close to what matters most.",
   "i": "fa-location-dot"
  },
  {
   "t": "Award-Winning",
   "d": "Recognised by CRISIL, CNBC and others for excellence in affordable housing and innovation.",
   "i": "fa-award"
  }
 ],
 "values": [
  {
   "t": "Corporate Governance",
   "d": "An equal-opportunity employer fostering a conducive work environment. Our people are our biggest assets; we encourage professional excellence within a spirit of teamwork."
  },
  {
   "t": "Ethics",
   "d": "Everyone at the Group shares one value: they are enablers of dreams. Rigid ethical codes and transparent business practices help us implement our strategies with integrity."
  },
  {
   "t": "Strategy",
   "d": "High levels of product planning, scientifically captured market data and an R&D-assisted design team drive our growth."
  },
  {
   "t": "Health & Safety",
   "d": "Committed to safety procedures and a proper work environment at our sites, managing environmental, health and safety risk in all operations."
  }
 ],
 "growth": "Headquartered in Kolkata, the Group's presence spans Jharkhand, Bihar and Odisha, and major cities including Jamshedpur, Durgapur and Siliguri. Its residential properties in Durgapur, Siliguri and Kolkata perform strongly in both sales and trust, with steadily rising revenue from its diversified businesses — led by flagship company Dream Gateway Hotels Ltd.",
 "timeline": [
  {
   "y": "2024",
   "t": "Excellence in Customer Service at the Realty+ Conclave (East); Best Residential Project — Dream One; two awards for Dream Gurukul."
  },
  {
   "y": "2019",
   "t": "The only Indian developer with all projects in India's Top 100 (Realty+ & CRISIL); tie-up with Snack It."
  },
  {
   "y": "2018",
   "t": "Launched the 'Rediscover Bengal' coffee-table book."
  },
  {
   "y": "2017",
   "t": "National Award from S.P. Jain, Mumbai for marketing innovation; 137-room Holiday Inn, Kolkata Airport with IHG."
  },
  {
   "y": "2016",
   "t": "Delivered our 4,000th customer and completed 2.5 million sq ft."
  },
  {
   "y": "2015",
   "t": "Two more 5-star hotels announced in Siliguri & Durgapur; Prosenjit and Arpita Chatterjee as brand ambassadors; CRISIL National Award for Affordable Housing."
  },
  {
   "y": "2014",
   "t": "Tied up with IHG to launch the first Holiday Inn in Eastern India."
  },
  {
   "y": "2013",
   "t": "National Award from CNBC for Affordable Housing."
  },
  {
   "y": "2011",
   "t": "Into the steel city of Durgapur with a luxurious residential project."
  },
  {
   "y": "2010",
   "t": "Baichung Bhutia as brand ambassador; ITES and educational establishments set up."
  },
  {
   "y": "2009",
   "t": "Into Siliguri with the first 5-star residential project."
  },
  {
   "y": "2003",
   "t": "Real Estate division established."
  },
  {
   "y": "1998",
   "t": "Topaz Motors — dealer of Daewoo & Skoda vehicles."
  },
  {
   "y": "1996",
   "t": "Jain Finance Corporation established."
  },
  {
   "y": "1985",
   "t": "Minerals processing and trading across Eastern India."
  },
  {
   "y": "1975",
   "t": "Where it began — China clay mine and pottery factories in Rajasthan."
  }
 ],
 "leaders": [
  {
   "name": "Prem Jain",
   "role": "Chairman, Jain Group",
   "img": "prem-jain.jpg",
   "quote": "To achieve anything in life requires a strong vision, faith and belief in oneself, determination and lots of hard work. All things are possible for those who believe in their dreams — and we believe we are enablers of people's dreams."
  },
  {
   "name": "Shrayans Jain",
   "role": "Vice Chairman, Jain Group",
   "img": "shrayans-jain.jpg",
   "quote": "Christened the Group's real estate division 'Dream Developers' in the early 2000s; under his leadership the company has grown over five-fold in five years and branched into Hospitality and IT-enabled services."
  },
  {
   "name": "Rishi Jain",
   "role": "Executive Director, Jain Group",
   "img": "rishi-jain.jpg",
   "quote": "Drives the contemporary corporate side of a rapidly advancing Group across Real Estate, Hospitality and IT-enabled services. S.P. Jain Institute and Indian School of Business alumnus."
  }
 ],
 "awards": [
  {
   "y": "2024",
   "t": "Excellence in Customer Service — 16th Realty+ Conclave Excellence Awards, East"
  },
  {
   "y": "2024",
   "t": "Best Residential Project — Dream One, New Town"
  },
  {
   "y": "2024",
   "t": "Excellence in On-Site Experience Centre (Ongoing) — Dream Gurukul"
  },
  {
   "y": "2024",
   "t": "Eastern India's most innovative project — Dream Gurukul"
  },
  {
   "y": "2023",
   "t": "Design Project of the Year — Dream One, New Town (Realty+ East)"
  },
  {
   "y": "2022",
   "t": "Residential Project, Mixed-Use (Metro, Ongoing) — Dream One"
  },
  {
   "y": "2019",
   "t": "Best Residential Project in India (mid-segment) — Dream Exotica (CNBC Awaaz)"
  },
  {
   "y": "2019",
   "t": "Best Eco-friendly Project in Eastern India — Dream Eco City"
  },
  {
   "y": "2019",
   "t": "Best Themed Project in Eastern India — Dream World City"
  },
  {
   "y": "2019",
   "t": "Best Residential Project in East India (Non-metro) — Dream World City"
  },
  {
   "y": "2019",
   "t": "Man of the Year — our Chairman"
  },
  {
   "y": "2015",
   "t": "National Award for Affordable Housing — CRISIL"
  },
  {
   "y": "2013",
   "t": "National Award for Affordable Housing — CNBC"
  }
 ],
 "hospitality": [
  {
   "t": "Holiday Inn, Kolkata Airport",
   "d": "A joint venture with IHG, 5 km from Netaji Subhash Chandra Bose International Airport — 137 rooms, all-day restaurant, patisserie, grill bar, gym and pool.",
   "s": "Open",
   "img": "h-holiday-inn-kolkata.jpg"
  },
  {
   "t": "Sarovar Portico, New Town",
   "d": "128 rooms and suites opposite Eco Park; 'Golpo' all-day diner and the 'Conclave' boardroom.",
   "s": "Open",
   "img": "h-sarovar-portico.webp"
  },
  {
   "t": "Holiday Inn, Durgapur",
   "d": "Durgapur's first internationally branded hotel, beside NSHM Knowledge Campus — 130 rooms, three banquet halls, pool.",
   "s": "Upcoming",
   "img": "h-holiday-inn-durgapur.jpg"
  },
  {
   "t": "Holiday Inn, Siliguri",
   "d": "The first internationally branded hotel in North Bengal, on Hill Cart Road — 100 rooms, three banquet halls, health club.",
   "s": "Upcoming",
   "img": "h-holiday-inn-siliguri.jpg"
  }
 ],
 "portfolio": {
  "ongoing": [
   "Dream Ananta — Madhyamgram",
   "Dream Gurukul — Madhyamgram",
   "Dream World City — Joka",
   "Dream Diamond — Joka"
  ],
  "completed": [
   "Dream One — New Town",
   "Dream Eco City — Durgapur",
   "Dream Valley — Siliguri",
   "Dream Exotica — Madhyamgram",
   "Dream Palazzo — Rajarhat",
   "Dream Residency Manor — Rajarhat"
  ],
  "sold_out": [
   "Dream Arcadia",
   "Dream Pratham",
   "Dream Excellency",
   "Dream Villa",
   "Dream Park",
   "Dream Residency"
  ]
 }
}$j$),
('help', $j${
 "person": "CP Team, The Jain Group",
 "email": "marketing@thejaingroup.com",
 "phones": "+91 91639 83355 (Sales & WhatsApp) · 033 4031 9999",
 "address": "44/2A, Hazra Road, Near Panditya More, Kolkata 700 019",
 "invoice": "When a booking shows \"Brokerage Payable: Yes\" in My Bookings (10% and 20% received and the agreement signed), raise your brokerage invoice for that booking and share it with the CP Team, with the client name, project and flat on it.",
 "process": "Brokerage is a percentage of the booking's consideration value (flat price + PLC + floor rise + car parking, without GST). The percentage depends on the project and on how many bookings you make in that project in the quarter; each new quarter starts again from the first slab.",
 "timelines": "Payment within 14 working days after a valid brokerage invoice is submitted.",
 "faqs": [
  {
   "c": "Getting started",
   "q": "How do I start working with the Jain Group as a Channel Partner?",
   "a": "Get in touch with the CP Team. Once you are empanelled, we send you this portal link, where you can see your bookings, brokerage and payments."
  },
  {
   "c": "Getting started",
   "q": "How do I register my client with the Jain Group?",
   "a": "Share the client's name and phone number with the CP Team or our sales team before the site visit, so the lead is recorded against your name in our CRM."
  },
  {
   "c": "Getting started",
   "q": "How do I book a site visit for my client?",
   "a": "Call or WhatsApp +91 91639 83355, or write to the CP Team with the client's name, project and preferred time. Our experience centres are on site."
  },
  {
   "c": "Getting started",
   "q": "My client already enquired with the Jain Group. Is the booking still mine?",
   "a": "Every lead is checked against our CRM records. If you have a question about a client, write to the CP Team with the client's name and phone number before the booking."
  },
  {
   "c": "Projects",
   "q": "Which projects can I sell?",
   "a": "Every project shown in the Brokerage Calculator has CP brokerage slabs. Project Wise shows all our projects with their details."
  },
  {
   "c": "Projects",
   "q": "Where do I find brochures, floor plans and price details?",
   "a": "Open a project in Project Wise; its brochures, plans and images are listed there. For a current price list, ask the CP Team or our sales team."
  },
  {
   "c": "Projects",
   "q": "Are the calculator prices the final price list?",
   "a": "No. They are published starting prices for each configuration, used only to show what you could earn. The final price is the one on the client's booking."
  },
  {
   "c": "Projects",
   "q": "What are PLC and floor rise?",
   "a": "PLC (preferential location charge) is added for a preferred position such as a corner, garden or park-facing flat. Floor rise is added for higher floors. Both count in the consideration value."
  },
  {
   "c": "Brokerage",
   "q": "How is my brokerage calculated?",
   "a": "Brokerage = the booking's consideration value × the slab percentage for that project. The Brokerage Calculator shows every project's slabs."
  },
  {
   "c": "Brokerage",
   "q": "What is the consideration value?",
   "a": "The flat's base price plus PLC, floor rise and car parking where it applies. GST, EDC, maintenance and other charges are not included."
  },
  {
   "c": "Brokerage",
   "q": "How is my slab decided?",
   "a": "By how many bookings you make in that project in the quarter (Dream Gurukul and Dream Ananta count together). The more bookings, the higher the slab."
  },
  {
   "c": "Brokerage",
   "q": "Does a new quarter reset my slab?",
   "a": "Yes. Every financial quarter (Apr–Jun, Jul–Sep, Oct–Dec, Jan–Mar) starts again from the first slab."
  },
  {
   "c": "Brokerage",
   "q": "If I reach a higher slab later in the quarter, what happens to earlier bookings?",
   "a": "Each booking's brokerage is fixed when it is booked. Any upgrade for earlier bookings in the quarter is handled by the CP Team as per the approved terms."
  },
  {
   "c": "Brokerage",
   "q": "Is the calculator amount final?",
   "a": "No. It is an estimate from the published starting prices and slabs. The final amount is the one shown in My Bookings."
  },
  {
   "c": "Executive incentive",
   "q": "What is the executive incentive?",
   "a": "A separate amount paid to your executive for each booking (by project and BHK). It is never added to your brokerage."
  },
  {
   "c": "Executive incentive",
   "q": "How does my executive claim it?",
   "a": "Through the Jain Group Executive Incentive Claim form: 50% after the booking cheque clears, the balance after 20% is received and the agreement is signed, or 100% at once."
  },
  {
   "c": "Bookings",
   "q": "Why is a booking missing from My Bookings?",
   "a": "A booking appears once it is entered in our records and linked to you. If one is missing after a few days, contact the CP Team with the client name and flat."
  },
  {
   "c": "Bookings",
   "q": "What happens if a booking is cancelled?",
   "a": "We inform you by email and the booking shows Cancelled with its date. The email is for information only; any settlement follows the approved business rules."
  },
  {
   "c": "Bookings",
   "q": "What do 10%, 20% and Agreement mean?",
   "a": "The client's payment and documentation milestones. When all three are Done, the brokerage becomes payable."
  },
  {
   "c": "Payment",
   "q": "When does a booking's brokerage become payable?",
   "a": "When the client has paid 10% and then 20% of the consideration value and the agreement is signed. My Bookings then shows Brokerage Payable: Yes."
  },
  {
   "c": "Payment",
   "q": "How do I raise my invoice?",
   "a": "Prepare your brokerage invoice with the client name, project, flat and amount, and share it with the CP Team. One invoice per booking."
  },
  {
   "c": "Payment",
   "q": "How soon am I paid?",
   "a": "Within 14 working days after a valid invoice is submitted."
  },
  {
   "c": "Payment",
   "q": "Where can I see my invoice's status?",
   "a": "Brokerage & Payments lists each invoice with its JainE document ID, status and payout date."
  },
  {
   "c": "Payment",
   "q": "Can I download a statement?",
   "a": "Yes. In Brokerage & Payments, pick a month and press Statement."
  },
  {
   "c": "Payment",
   "q": "Which bank account do you pay into?",
   "a": "The account on your invoice and on record with the CP Team. To change it, write to the CP Team from your registered email."
  },
  {
   "c": "Invoice & tax",
   "q": "What should my brokerage invoice show?",
   "a": "Your firm name, address, PAN, GSTIN (if registered), invoice number and date, the client's name, project and flat, the brokerage amount, and your bank details."
  },
  {
   "c": "Invoice & tax",
   "q": "Should I add GST to my invoice?",
   "a": "If you are GST-registered, add GST at the applicable rate and show your GSTIN. Brokerage itself is worked out on the consideration value without GST."
  },
  {
   "c": "Invoice & tax",
   "q": "Is TDS deducted from my brokerage?",
   "a": "Yes. TDS is deducted as per income-tax rules and shows against your PAN in Form 26AS."
  },
  {
   "c": "Invoice & tax",
   "q": "Why is my invoice on hold?",
   "a": "Usually because the amount does not match the booking, a detail such as PAN, GSTIN or bank account is missing, or a client milestone is still pending. The CP Team will tell you what is needed."
  },
  {
   "c": "Rewards",
   "q": "How do rewards work?",
   "a": "The Jain Group recognises Channel Partners for their performance. Your rewards and certificates appear in Rewards, and each one opens to show its details."
  },
  {
   "c": "Portal",
   "q": "Who can open this portal?",
   "a": "Anyone with this link. Please do not forward it. If it reaches someone else, ask the CP Team for a new link — the old one stops working at once."
  },
  {
   "c": "Portal",
   "q": "How often is the data updated?",
   "a": "Every day, from our booking and accounts systems."
  },
  {
   "c": "Portal",
   "q": "Where can I see project details for my clients?",
   "a": "Project Wise has every Jain Group project with highlights, unit types, amenities and connectivity — and your own bookings in each."
  },
  {
   "c": "Portal",
   "q": "Who do I contact for anything else?",
   "a": "The CP Team — details are at the top of this page."
  },
  {
   "c": "Portal",
   "q": "Does this portal work on my phone?",
   "a": "Yes. Open the link in your phone's browser; you can add it to your home screen to open it like an app."
  },
  {
   "c": "Portal",
   "q": "Can I share this link with my executives?",
   "a": "The link shows your whole business with us, so share it only with people you trust. If you want it changed, ask the CP Team for a new link."
  }
 ]
}$j$)
) x(k, c) where key = x.k;
