-- 2 Dec 2026 (Ayush): the CP emails as approved in Claude Design ("CP Emails" canvas).
--  * short subjects:  "Raise brokerage invoice · Dream Ananta E-3D"  /  "Booking cancelled · Dream Ananta D-4H"
--  * a formatted HTML body (cpm.emails.body_html, 720px, no logo/header strip and no footer strip - Ayush 2 Dec PM) with the booking in a table - Consideration Amount added - the
--    "Please raise your invoice to" box and "The Jain Group - Caring for Your Dreams"; body keeps a plain-text copy.
--  * invoice-to company by project / Dream World City tower:
--      Dream Gurukul, Dream Ananta, Dream World City 1/... -> Dream Gateway Hotels Limited
--      Dream World City 2/...                              -> Jain Group Project Pvt Ltd
--      anything else -> NO invoice email to the CP (status suppressed); a 'team_reminder' to the CP Team instead.
-- Emails are still only QUEUED (no sender yet). Applied by one-time cron cpm_emaildesign_once 20:15 IST 2 Dec.

alter table cpm.emails add column if not exists body_html text;

create or replace function cpm.bill_to(p_project text, p_flat text) returns jsonb
language sql immutable set search_path = '' as $f$
  select case
    when p_project ~* 'gurukul|ananta' or (p_project ~* 'world city' and coalesce(p_flat,'') ~ '^\s*1\s*[/-]')
      then jsonb_build_object('company','Dream Gateway Hotels Limited','address','44/2A, Hazra Road, Ballygunge, Kolkata, West Bengal – 700019',
                              'k3','GST No','v3','19AADCD0692H1ZL','k4','CIN No','v4','U55101WB2009PLC132430')
    when p_project ~* 'world city' and coalesce(p_flat,'') ~ '^\s*2\s*[/-]'
      then jsonb_build_object('company','Jain Group Project Pvt Ltd','address','44/2A, Hazra Road, Ballygunge, Kolkata, West Bengal – 700019',
                              'k3','GST No','v3','19AACCJ1203D1Z7','k4','PAN','v4','AACCJ1203D')
  end
$f$;

create or replace function cpm.email_content(p_booking uuid, p_kind text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $f$
declare bk cpm.bookings; who cpm.partners; br cpm.calc_snapshots; inc cpm.calc_snapshots; bt jsonb;
  cli text; unit text; subj text; html text; txt text; trs text := ''; plain text := ''; note text;
  ms cpm.milestones; m10 text; m20 text; mag text;
  td1 text := 'padding:9px 14px;background:#f8fafc;color:#475569;border-bottom:1px solid #e2e8f0;width:44%';
  td2 text := 'padding:9px 14px;border-bottom:1px solid #e2e8f0';
begin
  select * into bk from cpm.bookings where id = p_booking;
  if bk.id is null then return null; end if;
  select * into who from cpm.partners where id = bk.partner_id;
  select * into br from cpm.calc_snapshots where booking_id = bk.id and kind = 'brokerage' order by is_current desc, created_at desc limit 1;
  select * into inc from cpm.calc_snapshots where booking_id = bk.id and kind = 'incentive' order by is_current desc, created_at desc limit 1;
  cli  := replace(trim(bk.client_name), ' || ', ' & ');
  unit := concat_ws(' · ', nullif(bk.flat,''), nullif(bk.unit_type,''));

  -- one table row (html + plain); v is already formatted text
  create temp table if not exists _r (n int, k text, v text, hl text) on commit drop; truncate pg_temp._r;
  -- the client's milestones (2 Dec 2026, Ayush: the data carries the milestones, the text stays brief)
  select * into ms from cpm.milestones where booking_id = bk.id;
  -- each milestone named in full, with its date ('sec' rows are section headings across the table)
  m10 := case when ms.p10 then '✓ Completed' || coalesce(' on ' || to_char(ms.p10_date,'DD Mon YYYY'),'') else 'Pending' end;
  m20 := case when ms.p20 then '✓ Completed' || coalesce(' on ' || to_char(ms.p20_date,'DD Mon YYYY'),'') else 'Pending' end;
  mag := case when ms.agreement then '✓ Completed' || coalesce(' on ' || to_char(ms.agreement_date,'DD Mon YYYY'),'') else 'Pending' end;
  if p_kind = 'cancellation' then
    subj := 'Booking cancelled · ' || bk.project || coalesce(' ' || nullif(bk.flat,''), '');
    insert into pg_temp._r values (0,'Booking details',null,'sec'),(1,'Client',cli,'b'),(2,'Project',bk.project,null),(3,'Unit / Flat',unit,null),(4,'CP Executive',coalesce(bk.cp_executive,'-'),null),
      (5,'Booking Date',coalesce(to_char(bk.booking_date,'DD Mon YYYY'),'-'),null),
      (6,'Brokerage milestones reached before cancellation',null,'sec'),
      (7,'1. Client paid 10% of the consideration',m10,'ms'),(8,'2. Client paid 20% of the consideration',m20,'ms'),(9,'3. Agreement for Sale executed',mag,'ms'),
      (10,'Cancellation',null,'sec'),(11,'Cancellation Date',coalesce(to_char(bk.cancellation_date,'DD Mon YYYY'),'-'),'cancel');
  else
    subj := 'Raise brokerage invoice · ' || bk.project || coalesce(' ' || nullif(bk.flat,''), '');
    bt := cpm.bill_to(bk.project, bk.flat);
    insert into pg_temp._r values (0,'Booking details',null,'sec'),(1,'Client',cli,'b'),(2,'Project',bk.project,null),(3,'Unit / Flat',unit,null),
      (4,'Booking Date',coalesce(to_char(bk.booking_date,'DD Mon YYYY'),'-'),null),
      (5,'Consideration Amount',coalesce('₹' || cpm.inr(bk.consideration),'-'),null),(6,'CP Executive',coalesce(bk.cp_executive,'-'),null),
      (7,'Brokerage milestones',null,'sec'),
      (8,'1. Client paid 10% of the consideration',m10,'ms'),(9,'2. Client paid 20% of the consideration',m20,'ms'),(10,'3. Agreement for Sale executed',mag,'ms'),
      (11,'Brokerage payable',null,'sec'),
      (12,'Brokerage Rate',coalesce(to_char(round(br.amount / nullif(coalesce(br.base_value, bk.consideration),0) * 100, 2),'FM990.00') || '%','-'),null),(13,'Brokerage Amount',coalesce('₹' || cpm.inr(round(br.amount)),'-'),'big');
    if inc.amount is not null then
      insert into pg_temp._r values (14,'Executive Incentive (full)','₹' || cpm.inr(round(inc.amount)),null),(15,'50% on booking','₹' || cpm.inr(round(inc.amount/2)),'sub'),
        (16,'Balance 50% (now due)','₹' || cpm.inr(inc.amount - round(inc.amount/2)),'sub');
    end if;
  end if;

  select string_agg(case when hl = 'sec' then '<tr><td colspan="2" style="padding:10px 14px 7px;background:#ffffff;color:#0f766e;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;border-bottom:2px solid #ccfbf1">' || cpm.h(k) || '</td></tr>'
         else '<tr><td style="' ||
           case hl when 'big' then replace(td1,'#f8fafc;color:#475569','#f0fdfa;color:#0f766e;font-weight:600') when 'cancel' then replace(td1,'#f8fafc;color:#475569','#fff7ed;color:#9a3412;font-weight:600')
                   when 'sub' then replace(td1,'padding:9px 14px','padding:9px 14px 9px 28px') else td1 end || '">' || cpm.h(k) || '</td><td style="' ||
           case hl when 'b' then td2 || ';font-weight:600' when 'big' then td2 || ';background:#f0fdfa;font-weight:700;font-size:15px;color:#0f172a'
                   when 'cancel' then td2 || ';background:#fff7ed;font-weight:700;color:#0f172a'
                   when 'ms' then td2 || case when v like '✓%' then ';color:#166534;font-weight:600' else ';color:#b45309;font-weight:600' end
                   else td2 end || '">' || cpm.h(v) || '</td></tr>' end, '' order by n),
         string_agg(case when hl = 'sec' then E'\n' || upper(k) else rpad(k || ':', 44) || v end, E'\n' order by n)
    into trs, plain from pg_temp._r;

  html := '<div style="background:#eef2f6;padding:24px 12px;font-family:Inter,Arial,Helvetica,sans-serif;color:#1e293b">'
    || '<table role="presentation" cellpadding="0" cellspacing="0" style="max-width:720px;width:100%;margin:0 auto;background:#ffffff;border:1px solid #dfe5ec;border-radius:10px;border-collapse:separate;overflow:hidden">'
    || '<tr><td style="padding:30px 40px 28px;font-size:14.5px;line-height:1.65">'
    || '<p style="margin:0 0 14px">Dear ' || cpm.h(coalesce(who.name,'Partner')) || ',</p>'
    || case when p_kind='cancellation'
         then '<p style="margin:0 0 14px">Greetings from The Jain Group, and thank you for your continued partnership.</p>'
              || '<p style="margin:0 0 14px">Please note that the booking below has been <b>cancelled</b>. For your reference, the table also shows the brokerage milestones the client had reached before the cancellation.</p>'
         else '<p style="margin:0 0 14px">Greetings from The Jain Group, and congratulations on closing this booking with us. We truly appreciate your partnership.</p>'
              || '<p style="margin:0 0 6px">You are now eligible to raise your brokerage invoice, as the booking has completed all milestones:</p>'
              || '<ul style="margin:0 0 6px;padding-left:22px"><li style="margin:0 0 3px"><b>20% of the consideration amount received</b></li><li><b>Execution of the Agreement for Sale</b></li></ul>'
              || '<p style="margin:0 0 14px">The details are given below for your reference.</p>' end
    || '<table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:13.5px;border:1px solid #e2e8f0;margin:0 0 16px">' || trs || '</table>'
    || case when p_kind='cancellation'
         then '<p style="margin:0 0 14px">Kindly update your records.</p>'
         else coalesce('<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 16px;font-size:13px;line-height:1.7;margin:0 0 16px">'
              || '<div style="font-size:11px;font-weight:700;letter-spacing:.08em;color:#0f766e;margin-bottom:4px">PLEASE RAISE YOUR INVOICE TO</div>'
              || '<div><b>Company Name:</b> ' || (bt->>'company') || '</div><div><b>Address:</b> ' || (bt->>'address') || '</div>'
              || '<div><b>' || (bt->>'k3') || ':</b> ' || (bt->>'v3') || '</div><div><b>' || (bt->>'k4') || ':</b> ' || (bt->>'v4') || '</div></div>', '')
              || '<p style="margin:0 0 14px">Kindly share the invoice in reply to this email.</p>' end
    || '<p style="margin:0">Thanks &amp; Regards,<br><b>CP Team</b><br>The Jain Group</p></td></tr></table></div>';

  txt := 'Dear ' || coalesce(who.name,'Partner') || E',\n\n'
    || case when p_kind='cancellation' then E'Greetings from The Jain Group, and thank you for your continued partnership.\n\nPlease note that the booking below has been cancelled. For your reference, the details also show the brokerage milestones the client had reached before the cancellation.\n\n'
            else E'Greetings from The Jain Group, and congratulations on closing this booking with us. We truly appreciate your partnership.\n\nYou are now eligible to raise your brokerage invoice, as the booking has completed all milestones:\n  • 20% of the consideration amount received\n  • Execution of the Agreement for Sale\nThe details are given below for your reference.\n\n' end
    || plain || E'\n\n'
    || case when p_kind='cancellation'
         then E'Kindly update your records.\n\n'
         else coalesce(E'Please raise your invoice to:\nCompany Name: ' || (bt->>'company') || E'\nAddress: ' || (bt->>'address') || E'\n' || (bt->>'k3') || ': ' || (bt->>'v3')
              || E'\n' || (bt->>'k4') || ': ' || (bt->>'v4') || E'\n\n', '')
              || E'Kindly share the invoice in reply to this email.\n\n' end
    || E'Thanks & Regards,\nCP Team\nThe Jain Group';

  if p_kind <> 'cancellation' and bt is null then note := 'Invoice-to company not known for ' || bk.project || coalesce(' ' || bk.flat,'') || ' - check before approving'; end if;
  return jsonb_build_object('subject', subj, 'html', html, 'text', txt, 'note', note);
end $f$;
revoke all on function cpm.email_content(uuid, text) from public, anon;

-- helpers: HTML escape, Indian number format
create or replace function cpm.h(t text) returns text language sql immutable set search_path = '' as $f$
  select replace(replace(replace(coalesce(t,''),'&','&amp;'),'<','&lt;'),'>','&gt;') $f$;
create or replace function cpm.inr(n numeric) returns text language sql immutable set search_path = '' as $f$
  select case when n is null then null else
    case when length(trunc(abs(n))::text) <= 3 then trunc(abs(n))::text
         else regexp_replace(left(trunc(abs(n))::text, length(trunc(abs(n))::text)-3), '(\d)(?=(\d\d)+$)', '\1,', 'g') || ',' || right(trunc(abs(n))::text, 3) end end $f$;

-- 2 Dec 2026 (Ayush): a booking of any OTHER project (no invoice-to company) gets NO invoice email to the CP; the CP Team is
-- reminded instead (kind 'team_reminder', to EVERYONE in the CP Sales department registered in JainE (acc.user_profile) - queued like every CP email).
alter table cpm.emails drop constraint if exists emails_kind_check;
alter table cpm.emails add constraint emails_kind_check check (kind = any (array['invoice_request','cancellation','team_reminder']));

-- every queued (not yet sent) email takes the new subject + body; replaces the old cancellation-only text trigger
create or replace function cpm.email_text_trg() returns trigger language plpgsql security definer set search_path = '' as $f$
declare c jsonb; bk cpm.bookings; who cpm.partners; br cpm.calc_snapshots; team text; subj text;
begin
  c := cpm.email_content(new.booking_id, new.kind);
  if c is null then return new; end if;
  new.subject := c->>'subject'; new.body := c->>'text'; new.body_html := c->>'html';
  if new.kind = 'invoice_request' and c->>'note' is not null then
    new.status := 'suppressed';
    new.why := 'Not sent to the CP - no invoice-to company for this project; the CP Team is reminded instead';
    select * into bk from cpm.bookings where id = new.booking_id;
    select * into who from cpm.partners where id = bk.partner_id;
    select * into br from cpm.calc_snapshots where booking_id = bk.id and kind = 'brokerage' order by is_current desc, created_at desc limit 1;
    select string_agg(distinct lower(u.email), ', ') into team from acc.user_profile u where 'CP Sales' = any(u.department) and u.email is not null;
    subj := 'Brokerage payable - raise with CP · ' || bk.project || coalesce(' ' || nullif(bk.flat,''), '');
    insert into cpm.emails (booking_id, partner_id, kind, recipient, subject, body, body_html, status, why, event_key)
    values (bk.id, bk.partner_id, 'team_reminder', team, subj,
      E'Dear CP Team,\n\nBrokerage is now payable for the booking below, but no invoice request email was sent to the channel partner because the invoice-to company for '
        || bk.project || E' is not set in JainE. Please ask the CP for their invoice directly.\n\n'
        || 'Client: ' || replace(trim(bk.client_name), ' || ', ' & ') || E'\nProject: ' || bk.project || E'\nUnit / Flat: ' || coalesce(bk.flat,'-')
        || E'\nChannel Partner: ' || coalesce(who.name,'-') || E'\nCP Executive: ' || coalesce(bk.cp_executive,'-')
        || E'\nBrokerage Amount: ' || coalesce('Rs ' || cpm.inr(round(br.amount)),'-') || E'\n\nThe Jain Group — Caring for Your Dreams',
      '<div style="font-family:Inter,Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#1e293b;max-width:640px">'
        || '<p>Dear CP Team,</p><p>Brokerage is now payable for the booking below, but <b>no invoice request email was sent to the channel partner</b> because the invoice-to company for '
        || cpm.h(bk.project) || ' is not set in JainE. Please ask the CP for their invoice directly.</p>'
        || '<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13.5px;border:1px solid #e2e8f0">'
        || '<tr><td style="padding:8px 14px;background:#f8fafc;color:#475569;border-bottom:1px solid #e2e8f0">Client</td><td style="padding:8px 14px;border-bottom:1px solid #e2e8f0;font-weight:600">' || cpm.h(replace(trim(bk.client_name), ' || ', ' & ')) || '</td></tr>'
        || '<tr><td style="padding:8px 14px;background:#f8fafc;color:#475569;border-bottom:1px solid #e2e8f0">Project</td><td style="padding:8px 14px;border-bottom:1px solid #e2e8f0">' || cpm.h(bk.project) || '</td></tr>'
        || '<tr><td style="padding:8px 14px;background:#f8fafc;color:#475569;border-bottom:1px solid #e2e8f0">Unit / Flat</td><td style="padding:8px 14px;border-bottom:1px solid #e2e8f0">' || cpm.h(coalesce(bk.flat,'-')) || '</td></tr>'
        || '<tr><td style="padding:8px 14px;background:#f8fafc;color:#475569;border-bottom:1px solid #e2e8f0">Channel Partner</td><td style="padding:8px 14px;border-bottom:1px solid #e2e8f0">' || cpm.h(coalesce(who.name,'-')) || '</td></tr>'
        || '<tr><td style="padding:8px 14px;background:#f8fafc;color:#475569;border-bottom:1px solid #e2e8f0">CP Executive</td><td style="padding:8px 14px;border-bottom:1px solid #e2e8f0">' || cpm.h(coalesce(bk.cp_executive,'-')) || '</td></tr>'
        || '<tr><td style="padding:8px 14px;background:#f0fdfa;color:#0f766e;font-weight:600">Brokerage Amount</td><td style="padding:8px 14px;background:#f0fdfa;font-weight:700">' || coalesce('₹' || cpm.inr(round(br.amount)),'-') || '</td></tr></table>'
        || '<p style="color:#64748b;font-size:12px;margin-top:18px"><b>THE JAIN GROUP</b> — <i>Caring for Your Dreams</i></p></div>',
      'queued', case when team is null then 'Nobody is in the CP Sales department in JainE' end, 'team:' || bk.id)
    on conflict (event_key) do nothing;
  elsif c->>'note' is not null and position(c->>'note' in coalesce(new.why,'')) = 0 then
    new.why := concat_ws('; ', nullif(new.why,''), c->>'note');
  end if;
  return new;
end $f$;
drop trigger if exists email_text on cpm.emails;
create trigger email_text before insert or update of body on cpm.emails for each row
  when (new.kind in ('cancellation','invoice_request') and new.status <> 'sent') execute function cpm.email_text_trg();

-- the emails already queued
update cpm.emails set body = body where status <> 'sent' and kind in ('cancellation','invoice_request');
