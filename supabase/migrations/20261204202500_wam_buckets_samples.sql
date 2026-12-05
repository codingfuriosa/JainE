-- 4 Dec 2026 (Ayush): WhatsApp Monitoring
--  1. "Make a new Tab named Buckets where there are Columns ... the lifestyle of the CP: Fresh approach, Not Accustomed,
--     Accustomed but no Site Visits, Site Visits but no Bookings, Old Visits Cold presently ... each CP will be in a Column
--     as Tabs and each can be dragged from one column to another". Added "Booking partners" (the CPs who book now).
--  2. "Make some like 20 Templates add some sample Numbers to make it look like it": sample rows, all marked is_sample, with
--     fictional CPs and numbers. Sample numbers have no consent (never messaged); sample campaigns are never 'active'
--     (wam-dispatch never picks them); the page never offers a sample template for sending. Settings > Sample data removes them.
-- Applied by the one-time cron 'wam-buckets-once' at 20:25 IST 4 Dec (no schema changes in office hours).

alter table wam.templates     add column if not exists is_sample boolean not null default false;
alter table wam.contacts      add column if not exists is_sample boolean not null default false;
alter table wam.campaigns     add column if not exists is_sample boolean not null default false;
alter table wam.conversations add column if not exists is_sample boolean not null default false;
alter table wam.messages      add column if not exists is_sample boolean not null default false;

-- the columns of the board (editable later: name, about, colour, order)
create table if not exists wam.buckets (
  id         bigserial primary key,
  name       text not null unique,
  about      text,
  color      text not null default '#64748b',
  sort       int  not null default 0,
  created_at timestamptz not null default now()
);
insert into wam.buckets (name, about, color, sort) values
  ('Fresh approach',              'New CP - first contact still to be made',                          '#0ea5e9', 1),
  ('Not accustomed',              'Contacted, does not know our projects well yet',                   '#8b5cf6', 2),
  ('Accustomed, no site visits',  'Knows our projects but has not brought a client for a site visit', '#f59e0b', 3),
  ('Site visits, no bookings',    'Brings site visits, none has turned into a booking',               '#ec4899', 4),
  ('Booking partners',            'Booked with us in the last 90 days',                               '#16a34a', 5),
  ('Old visits, cold now',        'Worked with us before, quiet for more than 90 days',               '#64748b', 6)
on conflict (name) do nothing;

-- where each CP sits: a real CP (cpm.partners) or a WhatsApp number that has no CP record (e.g. the sample CPs)
create table if not exists wam.cp_buckets (
  id         bigserial primary key,
  partner_id bigint unique references cpm.partners(id) on delete cascade,
  contact_id bigint unique references wam.contacts(id) on delete cascade,
  bucket_id  bigint not null references wam.buckets(id),
  moved_at   timestamptz not null default now(),
  moved_by   text,
  check ((partner_id is null) <> (contact_id is null))
);
create table if not exists wam.cp_bucket_moves (
  id          bigserial primary key,
  partner_id  bigint,
  contact_id  bigint,
  from_bucket bigint,
  to_bucket   bigint,
  at          timestamptz not null default now(),
  by          text
);

do $$ declare t text; begin
  foreach t in array array['buckets','cp_buckets','cp_bucket_moves'] loop
    execute format('alter table wam.%I enable row level security', t);
    execute format('drop policy if exists %I_rw on wam.%I', t, t);
    execute format('create policy %I_rw on wam.%I for all to authenticated using (wam.can()) with check (wam.can())', t, t);
    execute format('grant select, insert, update, delete on wam.%I to authenticated', t);
    execute format('grant all on wam.%I to service_role', t);
  end loop;
end $$;
grant usage, select on all sequences in schema wam to authenticated, service_role;

-- the board: every CP with its column and a few facts for the card (cpm.* is closed to WhatsApp-only users)
create or replace function wam.bucket_board() returns table (
  partner_id bigint, contact_id bigint, name text, firm text, bucket_id bigint, moved_at timestamptz, moved_by text,
  bookings int, last_booking date, projects text[], numbers int, is_sample boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, null::bigint, p.name, p.firm, cb.bucket_id, cb.moved_at, cb.moved_by,
         (select count(*)::int from cpm.bookings b where b.partner_id = p.id and b.unit_status = 'Active'),
         (select max(b.booking_date) from cpm.bookings b where b.partner_id = p.id),
         coalesce((select array_agg(distinct b.project order by b.project) from cpm.bookings b where b.partner_id = p.id and b.project is not null), '{}'),
         (select count(*)::int from wam.contacts c where c.partner_id = p.id), false
    from cpm.partners p left join wam.cp_buckets cb on cb.partner_id = p.id
   where wam.can() and p.active
  union all
  select null, c.id, coalesce(nullif(split_part(coalesce(c.notes,''), ' · ', 2), ''), c.person, '+' || c.wa_number), c.person, cb.bucket_id, cb.moved_at, cb.moved_by,
         0, null, '{}', 1, c.is_sample
    from wam.contacts c left join wam.cp_buckets cb on cb.contact_id = c.id
   where wam.can() and c.partner_id is null
$$;
grant execute on function wam.bucket_board() to authenticated;

-- move a CP to a column (drag and drop); every move is kept
create or replace function wam.move_cp(p_partner bigint, p_contact bigint, p_bucket bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare old bigint; who text := coalesce(app.current_user_email(), 'JainE');
begin
  if not wam.can() then raise exception 'Not allowed'; end if;
  if (p_partner is null) = (p_contact is null) then raise exception 'Give a CP or a number'; end if;
  select bucket_id into old from wam.cp_buckets where (partner_id = p_partner) or (contact_id = p_contact);
  if old is not distinct from p_bucket then return; end if;
  if p_partner is not null then
    insert into wam.cp_buckets (partner_id, bucket_id, moved_at, moved_by) values (p_partner, p_bucket, now(), who)
    on conflict (partner_id) do update set bucket_id = excluded.bucket_id, moved_at = now(), moved_by = who;
  else
    insert into wam.cp_buckets (contact_id, bucket_id, moved_at, moved_by) values (p_contact, p_bucket, now(), who)
    on conflict (contact_id) do update set bucket_id = excluded.bucket_id, moved_at = now(), moved_by = who;
  end if;
  insert into wam.cp_bucket_moves (partner_id, contact_id, from_bucket, to_bucket, by) values (p_partner, p_contact, old, p_bucket, who);
end $$;
grant execute on function wam.move_cp(bigint, bigint, bigint) to authenticated;

-- first placement of the real CPs: booked in the last 90 days -> Booking partners, else -> Old visits, cold now
insert into wam.cp_buckets (partner_id, bucket_id, moved_by)
select p.id, (select id from wam.buckets where name = case when (select max(b.booking_date) from cpm.bookings b where b.partner_id = p.id) >= current_date - 90
                                                         then 'Booking partners' else 'Old visits, cold now' end), 'JainE (first placement)'
  from cpm.partners p where p.active
on conflict (partner_id) do nothing;

-- ---------------------------------------------------------------- SAMPLE DATA (all is_sample; Settings > Sample data removes it)
do $$
declare
  cps text[][] := array[
    ['Rakesh Agarwal','Agarwal Realty'],['Sneha Das','Kolkata Homes Hub'],['Imran Sheikh','Sheikh Properties'],
    ['Priya Banerjee','Nest Finders'],['Arindam Ghosh','Ghosh & Sons Estates'],['Neha Jaiswal','Urban Key Realty'],
    ['Sourav Mitra','Mitra Property Point'],['Kavita Saha','Saha Realcon'],['Abhishek Roy','RoyHomes Advisory'],
    ['Pooja Mukherjee','DreamKey Partners'],['Vikram Singh','Singh Realty Group'],['Ananya Bose','Bose Estate Consultants']];
  bks text[] := array['Fresh approach','Fresh approach','Fresh approach','Not accustomed','Not accustomed','Not accustomed',
    'Accustomed, no site visits','Accustomed, no site visits','Accustomed, no site visits','Site visits, no bookings','Site visits, no bookings','Site visits, no bookings'];
  i int; cid bigint; conv bigint; tid bigint; camp bigint; run bigint; d date; k int; st text; t0 timestamptz; tids bigint[] := '{}';
  tp record;
begin
  if exists (select 1 from wam.templates where is_sample) then return; end if;

  -- 20 sample templates (Meta-style names, real projects, statuses as Meta would show them)
  for tp in select * from (values
    ('gurukul_school_launch',       'MARKETING','image','Dream Gurukul',   E'Hello {{1}} 👋\n\n*Dream Gurukul* now has a school inside the campus - homes where children walk to class.\n\nShare it with your buyers looking for 2 & 3 BHK in New Town.','approved'),
    ('ananta_rooftop_lounge',       'MARKETING','image','Dream Ananta',    E'Hi {{1}}, sunset views from the *Dream Ananta* rooftop lounge are ready to show.\n\nBook a site visit for your clients this weekend.','approved'),
    ('exotica_price_update_dec',    'MARKETING','text', 'Dream Exotica',   E'Dear {{1}},\n\nThe *Dream Exotica* price list is revised from 15 December. Lock your clients in at today''s rate.','approved'),
    ('world_city_ready_flats',      'MARKETING','image','Dream World City',E'Hi {{1}}, ready-to-move flats at *Dream World City* - keys in 30 days.\n\nPerfect for buyers who want to move in now.','approved'),
    ('cp_meet_invite_jan',          'MARKETING','image','',                E'Dear {{1}},\n\nYou are invited to the *Jain Group CP Meet* on 18 January at Hyatt Regency, Kolkata.\n\nAwards, new launches and dinner. Please confirm.','approved'),
    ('brokerage_slab_q4',           'UTILITY',  'text', '',                E'Hello {{1}},\n\nThe brokerage slabs for Jan-Mar are live: more bookings, higher brokerage.\n\nOpen the CP portal to see your slab.','approved'),
    ('site_visit_reminder',         'UTILITY',  'none', '',                E'Hi {{1}}, a reminder: your client''s site visit at {{2}} is tomorrow at 11 am. Our site team will receive you at the gate.','approved'),
    ('booking_congrats_cp',         'UTILITY',  'none', '',                E'Congratulations {{1}}! 🎉\n\nYour client''s booking at {{2}} is confirmed. Thank you for working with The Jain Group.','approved'),
    ('invoice_request_cp',          'UTILITY',  'none', '',                E'Hello {{1}},\n\nThe brokerage for your client''s booking at {{2}} is now payable. Please email your invoice to the CP Team.','approved'),
    ('valley_weekend_offer',        'MARKETING','image','Dream Valley',    E'Hi {{1}}, this weekend only at *Dream Valley*: free car parking on 3 BHK bookings.\n\nBring your clients for a visit.','approved'),
    ('eco_city_plots_launch',       'MARKETING','image','Dream Eco City',  E'Dear {{1}},\n\n*Dream Eco City* plots are open for booking - gated, green and near the highway.\n\nAsk for the brochure.','approved'),
    ('gurukul_brochure_pdf',        'MARKETING','document','Dream Gurukul',E'Hi {{1}}, here is the latest *Dream Gurukul* brochure with floor plans and prices. Share it with your buyers.','approved'),
    ('ananta_walkthrough_video',    'MARKETING','video','Dream Ananta',    E'Hi {{1}}, take a 60-second walk through the *Dream Ananta* show flat. Forward it to clients who could not visit.','approved'),
    ('one_possession_update',       'UTILITY',  'text', 'Dream One',       E'Hello {{1}},\n\n*Dream One* Tower B possession starts 10 January. Let your clients know.','approved'),
    ('festive_greetings_cp',        'MARKETING','image','',                E'Dear {{1}},\n\nWarm festive wishes from all of us at The Jain Group. Thank you for being our partner this year. 🪔','submitted'),
    ('palazzo_preview_invite',      'MARKETING','image','Dream Palazzo',   E'Hi {{1}}, you are invited to a private preview of *Dream Palazzo* before the public launch. Limited CP slots.','submitted'),
    ('cp_portal_login_help',        'UTILITY',  'none', '',                E'Hello {{1}}, your CP portal link is ready: bookings, brokerage and brochures in one place. Tap below to open it.','approved'),
    ('referral_bonus_cp',           'MARKETING','image','',                E'Hi {{1}}, refer a new channel partner and earn a bonus on their first booking with us.','draft'),
    ('exotica_last_units',          'MARKETING','text', 'Dream Exotica',   E'Dear {{1}},\n\nOnly a few 3 BHK units are left at *Dream Exotica*. Call us to block one for your client.','rejected'),
    ('monthly_cp_newsletter',       'MARKETING','image','',                E'Hi {{1}}, your monthly Jain Group update: new launches, price changes and the top CPs of the month.','draft')
  ) as x(name, cat, ht, proj, body, st) loop
    insert into wam.templates (name, language, category, header_type, header_text, header_media, header_media_name, body, footer, buttons, variables, status, submitted_at, rejected_reason, created_by, updated_by, is_sample)
    values (tp.name, 'en', tp.cat, tp.ht,
            case when tp.ht = 'text' then coalesce(nullif(tp.proj,''), 'The Jain Group') end,
            -- 'asset:' = a picture already in JainE's own files (the page shows it; a sample is never sent to Meta)
            case when tp.ht = 'image' then 'asset:assets/cp-portal/' || case tp.proj when 'Dream Gurukul' then 'p-dream-gurukul.jpg' when 'Dream Ananta' then 'ananta-aerial.jpg'
                 when 'Dream World City' then 'p-dream-world-city.jpg' when 'Dream Valley' then 'p-dream-valley.jpg' when 'Dream Eco City' then 'p-dream-eco-city.jpg'
                 when 'Dream Palazzo' then 'p-dream-palazzo.jpg' else case when tp.name like 'cp_meet%' then 'trophy.jpg' else 'p-dream-exotica.jpg' end end end,
            case tp.ht when 'image' then 'photo.jpg' when 'video' then 'Dream Ananta show flat.mp4' when 'document' then 'Dream Gurukul brochure.pdf' end,
            tp.body, 'The Jain Group · Your Dream. Our Commitment.',
            case when tp.cat = 'MARKETING' then '[{"type":"url","text":"View project","url":"https://thejaingroup.com/"},{"type":"quick_reply","text":"Interested"}]'::jsonb
                 else '[{"type":"quick_reply","text":"Noted"}]'::jsonb end,
            case when tp.body like '%{{2}}%' then '[{"n":1,"field":"cp_name","sample":"Rahul Realty"},{"n":2,"field":"project","sample":"Dream Gurukul"}]'::jsonb
                 else '[{"n":1,"field":"cp_name","sample":"Rahul Realty"}]'::jsonb end,
            tp.st, case when tp.st <> 'draft' then now() - interval '20 days' end,
            case when tp.st = 'rejected' then 'Meta: the message reads as too promotional for the chosen category - reword it' end,
            'sample data', 'sample data', true)
    returning id into tid;
    if tp.st = 'approved' then tids := tids || tid; end if;
  end loop;

  -- 12 sample CPs: fictional people and firms, numbers in the unused +91 90000 0xxxx range, no consent (never messaged)
  for i in 1..12 loop
    insert into wam.contacts (partner_id, person, role, wa_number, consent, notes, created_by, is_sample)
    values (null, cps[i][1], 'Owner', '91900000' || lpad((1000 + i * 37)::text, 4, '0'), false, 'Sample · ' || cps[i][2], 'sample data', true)
    returning id into cid;
    insert into wam.cp_buckets (contact_id, bucket_id, moved_by) values (cid, (select id from wam.buckets where name = bks[i]), 'sample data');
  end loop;

  -- 6 sample campaigns, each run once a week over the last 30 days to the 12 sample CPs, with realistic ticks
  for k in 1..6 loop
    tid := tids[k];
    insert into wam.campaigns (name, template_id, kind, audience, frequency, start_date, send_time, send_at, status, created_by, updated_by, is_sample)
    values ((array['Gurukul school launch','Ananta rooftop - weekend push','Exotica price revision','World City ready flats','CP Meet January invite','Brokerage slabs Q4'])[k],
            tid, case when k in (1,4) then 'recurring' when k = 5 then 'scheduled' else 'adhoc' end, '{"mode":"all"}'::jsonb,
            case when k in (1,4) then 'weekly' end, case when k in (1,4) then current_date - 28 end, case when k in (1,4) then '11:00'::time end,
            case when k = 5 then now() - interval '6 days' end,
            case when k in (1,4) then 'paused' else 'completed' end, 'sample data', 'sample data', true)
    returning id into camp;
    for d in select g::date from generate_series((current_date - 28 + k)::timestamp, (current_date - 1)::timestamp, make_interval(days => case when k in (1,4) then 7 else 40 end)) g loop
      t0 := (d + time '11:00') at time zone 'Asia/Kolkata';
      insert into wam.campaign_runs (campaign_id, run_at, status, total) values (camp, t0, 'done', 12) returning id into run;
      insert into wam.messages (contact_id, direction, sender_kind, campaign_id, run_id, template_id, kind, body, status, created_at, sent_at, delivered_at, read_at, clicked_at, replied_at, failed_at, error, is_sample)
      select c.id, 'out', 'campaign', camp, run, tid, 'template', (select body from wam.templates where id = tid),
             s.st, t0, case when s.st <> 'failed' then t0 end,
             case when s.st in ('delivered','read') then t0 + interval '1 minute' end,
             case when s.st = 'read' then t0 + (random() * interval '5 hours') end,
             case when s.st = 'read' and random() < 0.28 then t0 + (random() * interval '8 hours') end,
             case when s.st = 'read' and random() < 0.18 then t0 + (random() * interval '9 hours') end,
             case when s.st = 'failed' then t0 end, case when s.st = 'failed' then 'Sample: number not on WhatsApp' end, true
        from wam.contacts c cross join lateral (select case when r < 0.04 then 'failed' when r < 0.16 then 'sent' when r < 0.38 then 'delivered' else 'read' end st from (select random() r where c.id is not null) z) s
       where c.is_sample;
    end loop;
  end loop;

  -- sample conversations: a few CPs who wrote back
  for i in 1..12 loop
    select id into cid from wam.contacts where is_sample order by id offset i - 1 limit 1;
    if i % 2 = 1 or i = 12 then
      t0 := now() - ((13 - i) * interval '7 hours');
      insert into wam.conversations (contact_id, status, assigned_to, last_in_at, last_at, last_text, unread, is_sample)
      values (cid, case when i % 3 = 0 then 'escalation_pending' when i % 4 = 1 then 'human_active' else 'human_assigned' end,
              case when i % 3 = 0 then null else 'CP Team (sample)' end, t0, t0 + case when i <= 6 then interval '12 minutes' else interval '0' end,
              null, case when i > 6 then 1 else 0 end, true)
      returning id into conv;
      insert into wam.messages (conversation_id, contact_id, direction, sender_kind, sent_by, kind, body, status, created_at, sent_at, delivered_at, read_at, is_sample) values
        (conv, cid, 'in',  'cp',    null, 'text', (array['Is the Gurukul school CBSE?','Please send the Ananta price list','My client wants a site visit on Sunday','What is the brokerage on Exotica now?','Can you share the World City floor plans?','Interested'])[1 + (i % 6)], 'received', t0 - interval '40 minutes', null, null, null, true),
        (conv, cid, 'in',  'cp',    null, 'text', (array['Need 2 BHK on a higher floor','Thanks','Around 11 am works','Is it the same for 3 BHK?','PDF please','Call me after 4'])[1 + (i % 6)], 'received', t0, null, null, null, true);
      if i <= 6 then
        insert into wam.messages (conversation_id, contact_id, direction, sender_kind, sent_by, kind, body, status, created_at, sent_at, delivered_at, read_at, is_sample) values
          (conv, cid, 'out', 'human', 'CP Team (sample)', 'text',
           (array['Sure - sharing it now. Our site team will call you to fix the time.','Yes, it is. I am sending the details here.','Noted - the site visit is booked for Sunday 11 am.','The brokerage is 2.5% on Exotica till March.','Sending the floor plans in a minute.','Will call you at 4.'])[1 + (i % 6)],
           'read', t0 + interval '12 minutes', t0 + interval '12 minutes', t0 + interval '13 minutes', t0 + interval '20 minutes', true);
      end if;
      update wam.conversations set last_text = (select body from wam.messages where conversation_id = conv order by created_at desc limit 1) where id = conv;
    end if;
  end loop;
  update wam.messages m set conversation_id = (select id from wam.conversations c where c.contact_id = m.contact_id)
   where m.is_sample and m.conversation_id is null and exists (select 1 from wam.conversations c where c.contact_id = m.contact_id);
end $$;

-- Settings > Sample data: remove every sample row (cp_buckets / links / clicks of sample rows go with them)
create or replace function wam.remove_samples() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not wam.can() then raise exception 'Not allowed'; end if;
  delete from wam.messages where is_sample or campaign_id in (select id from wam.campaigns where is_sample);
  delete from wam.campaign_runs where campaign_id in (select id from wam.campaigns where is_sample);
  delete from wam.campaigns where is_sample;
  delete from wam.conversations where is_sample;
  delete from wam.contacts where is_sample;
  delete from wam.templates where is_sample and id not in (select template_id from wam.campaigns where template_id is not null);
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function wam.remove_samples() to authenticated;
