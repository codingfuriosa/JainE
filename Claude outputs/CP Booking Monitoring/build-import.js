// CP BOOKING MONITORING - history import (26 Nov 2026). Reads the Channel Sales team's workbook
// "Channel_Partner_Booking Masterfile with tracker.xlsx" (unzipped) and the Farvision match (cpmatch.json) and writes
// import.sql: partners, bookings, locked brokerage / incentive snapshots, milestones, payouts. Repeatable (excel_row is unique).
// Rules (Ayush 26 Nov): rows the tracker files under Dream Gurukul in blocks D / E are Dream Ananta (as in Farvision);
// the sheet's own brokerage % and amounts are kept as they are (never recalculated); no email is queued for history.
// node build-import.js <unzipped workbook dir> <cpmatch.json> <readsheet.js>
const fs = require('fs'), path = require('path');
const [dir, matchFile, reader] = process.argv.slice(2);
const R = require(path.resolve(reader));
const E = R(dir, 2), H = E[2];
const I = (k) => { const i = H.indexOf(k); if (i < 0) throw new Error('no column ' + k); return i; };
const xd = (n) => typeof n === 'number' && n > 30000 && n < 60000 ? new Date(Date.UTC(1899, 11, 30) + n * 864e5).toISOString().slice(0, 10) : null;
const q = (v) => v == null || v === '' ? 'null' : typeof v === 'number' ? String(Math.round(v * 100) / 100) : typeof v === 'boolean' ? String(v) : "'" + String(v).replace(/'/g, "''") + "'";
const clean = (s) => s == null ? null : String(s).replace(/\s+/g, ' ').trim() || null;
const fyq = (d) => { const y = +d.slice(0, 4), m = +d.slice(5, 7); const fy0 = m >= 4 ? y : y - 1; const qn = m >= 4 ? Math.floor((m - 4) / 3) + 1 : 4;
  return { fy: 'FY' + fy0 + '-' + String(fy0 + 1).slice(2), quarter: 'FY' + fy0 + '-' + String(fy0 + 1).slice(2) + ' Q' + qn, month: d.slice(0, 7) }; };
const M = JSON.parse(fs.readFileSync(matchFile, 'utf8')).res;

const rows = []; let k = 0;
E.slice(3).forEach((r, idx) => { if (typeof r[0] !== 'number') return; rows.push({ r, excelRow: idx + 4, m: M[k] && M[k].m }); k++; });
const out = ['begin;'], skipped = [], fixed = [], report = { rows: rows.length };

// 1. partners: the Partners tab, plus any name used on Entry; emails remembered against the partner they were typed for
const P = R(dir, 11).slice(3).filter((r) => r[0]);
const pmap = {};
P.forEach((r) => { const n = clean(r[0]); if (!n || /^asx$/i.test(n)) { skipped.push('Partner "' + n + '" (test row, no bookings)'); return; }
  pmap[n.toLowerCase()] = { name: n, firm: clean(r[1]), phone: clean(r[2]), email: clean(r[3]), rera: clean(r[4]), on: xd(r[5]), emails: new Set() }; });
rows.forEach(({ r }) => { const n = clean(r[I('Channel Partner')]); if (!n) return; const p = pmap[n.toLowerCase()] || (pmap[n.toLowerCase()] = { name: n, emails: new Set() });
  const e = clean(r[I('CP Email')]); if (e) p.emails.add(e.toLowerCase()); });
Object.values(pmap).forEach((p) => { const em = [...p.emails]; const prim = p.email || em[0] || null; const extra = em.filter((x) => x !== (prim || '').toLowerCase());
  out.push(`insert into cpm.partners (name, firm, phone, primary_email, extra_emails, rera_no, onboarded_on, created_by) values (${q(p.name)}, ${q(p.firm)}, ${q(p.phone)}, ${q(prim)}, ${extra.length ? "array[" + extra.map(q).join(',') + "]" : "'{}'"}, ${q(p.rera)}, ${q(p.on)}, 'excel import') on conflict (lower(regexp_replace(name, '\\s+', ' ', 'g'))) do nothing;`); });
report.partners = Object.keys(pmap).length;

// 2. bookings
let nB = 0, cons = 0, brok = 0, inc = 0;
rows.forEach(({ r, excelRow, m }) => {
  const isBooking = String(r[I('Booking?')] || '').trim().toLowerCase() === 'yes';
  const date = xd(r[I('Date')]); let project = clean(r[I('Project')]); const client = clean(r[I('Client Name')]); const flat = clean(r[I('Unit / Flat Details')]);
  if (!isBooking || !date || !project || !client) { skipped.push(`Entry row ${excelRow}: ${[date, clean(r[I('Channel Partner')]), project, client, flat].filter(Boolean).join(' | ') || '(empty)'} - ${!isBooking ? 'not a booking (visit / "Booking? = No")' : 'no date / project / client'}`); return; }
  const notes = [];
  if (project === 'Dream Gurukul' && /^\s*[DE]\s*-/i.test(flat || '')) { project = 'Dream Ananta'; notes.push('Tracker had Dream Gurukul; block ' + flat.trim()[0].toUpperCase() + ' is Dream Ananta in Farvision (moved 26 Nov 2026 on Ayush\'s word)'); fixed.push(`${date} ${client} ${flat}`); }
  const t = fyq(date), pname = clean(r[I('Channel Partner')]);
  const fvStatus = m ? (m.st === 'Cancel' ? 'Cancelled' : 'Active') : null;
  const sheetStatus = /cancel/i.test(String(r[I('Unit Status')] || '')) ? 'Cancelled' : 'Active';
  const status = fvStatus || sheetStatus;
  let review = null;
  if (!m) review = 'Not found in Farvision yet - link it when it appears';
  else if (fvStatus === 'Cancelled' && sheetStatus !== 'Cancelled') { review = 'Cancelled in Farvision (the tracker said Active) - cancellation date not given by Farvision; please confirm'; notes.push('Farvision booking ' + m.bk + ' is cancelled'); }
  if (m && client && m.cust && !new RegExp((client.split(/[\s|&]+/)[0] || '').slice(0, 4), 'i').test(m.cust)) notes.push('Farvision name: ' + m.cust);
  const consv = typeof r[I('Consideration Value ₹')] === 'number' ? r[I('Consideration Value ₹')] : null;
  const park = String(r[I('Car Parking')] || '').trim().toLowerCase(); const car = park === 'yes' ? true : park === 'no' ? false : null;
  const cancelDate = xd(r[I('Cancellation Date')]);
  const bid = `(select id from cpm.bookings where excel_row=${excelRow})`;
  out.push(`insert into cpm.bookings (source, excel_row, fv_booking_no, booking_date, fy, quarter, month, partner_id, cp_executive, cp_email, project, client_name, unit_type, flat, consideration, total_cost, car_parking, unit_status, cancellation_date, cancellation_reason, review, note, created_by)
 values ('excel', ${excelRow}, ${q(m && m.bk)}, ${q(date)}, ${q(t.fy)}, ${q(t.quarter)}, ${q(t.month)}, (select id from cpm.partners where lower(regexp_replace(name, '\\s+', ' ', 'g'))=lower(${q(pname)})), ${q(clean(r[I('CP Executive')]))}, ${q(clean(r[I('CP Email')]))}, ${q(project)}, ${q(client)}, ${q(clean(r[I('Unit Type')]))}, ${q(flat)}, ${q(consv)}, ${q(typeof r[I('Total Cost ₹')] === 'number' ? r[I('Total Cost ₹')] : null)}, ${q(car)}, ${q(status)}, ${q(cancelDate)}, ${q(clean(r[I('Cancellation Reason')]))}, ${q(review)}, ${q(notes.join('; ') || null)}, 'excel import')
 on conflict (excel_row) do nothing;`);
  // locked snapshots, exactly as the sheet has them
  const pct = r[I('Brokerage %')], bAmt = r[I('Brokerage ₹')], qtr = r[I('Qtr Bookings')], incF = r[I('Full Exec Incentive ₹')];
  if (typeof bAmt === 'number') out.push(`insert into cpm.calc_snapshots (booking_id, kind, pct, slab, qtr_count, base_value, amount, config_version, source, created_by) select ${bid}, 'brokerage', ${q(typeof pct === 'number' ? Math.round(pct * 10000) / 10000 : null)}, ${q(typeof r[I('Slab Min')] === 'number' ? 'from ' + r[I('Slab Min')] + ' bookings' : null)}, ${q(typeof qtr === 'number' ? qtr : null)}, ${q(consv)}, ${q(bAmt)}, 'Excel tracker', 'excel', 'excel import' where not exists (select 1 from cpm.calc_snapshots s where s.booking_id=${bid} and s.kind='brokerage');`);
  if (typeof incF === 'number') out.push(`insert into cpm.calc_snapshots (booking_id, kind, amount, config_version, source, created_by) select ${bid}, 'incentive', ${q(incF)}, 'Excel tracker', 'excel', 'excel import' where not exists (select 1 from cpm.calc_snapshots s where s.booking_id=${bid} and s.kind='incentive');`);
  // milestones (the sheet writes DONE or a date)
  const ms = (v) => ({ done: v != null && String(v).trim() !== '', date: xd(v) });
  const a = ms(r[I('10% Paid Date')]), b = ms(r[I('20% Paid Date')]), c = ms(r[I('Agreement Signed Date')]);
  out.push(`insert into cpm.milestones (booking_id, p10, p10_date, p20, p20_date, agreement, agreement_date, source) select ${bid}, ${a.done}, ${q(a.date)}, ${b.done}, ${q(b.date)}, ${c.done}, ${q(c.date)}, 'excel' where not exists (select 1 from cpm.milestones x where x.booking_id=${bid});`);
  // payouts: brokerage, executive 50%, executive full - separate
  const docs = H.map((h, i) => /^Doc ID for tracking/.test(h) ? i : -1).filter((i) => i >= 0);   // [brokerage doc, incentive 50% doc]
  const sentM = String(r[I('Brokerage Email Sent')] || '').match(/(\d{2}-[A-Za-z]{3}-\d{4})/); const sent = sentM ? new Date(sentM[1] + ' UTC').toISOString().slice(0, 10) : null;
  const pay = (kind, bill, doc, paid, amt, sentOn) => { if (!bill && !doc && !paid && !sentOn) return;
    out.push(`insert into cpm.payouts (booking_id, kind, bill_date, doc_id, paid_date, amount, email_sent_on, updated_by) select ${bid}, '${kind}', ${q(bill)}, ${q(doc)}, ${q(paid)}, ${q(amt)}, ${q(sentOn)}, 'excel import' on conflict (booking_id, kind) do nothing;`); };
  const docv = (v) => v == null || v === '' ? null : String(v).trim();
  pay('brokerage', xd(r[I('Bill Raised Date')]), docv(r[docs[0]]), xd(r[I('Payout Paid Date')]), typeof bAmt === 'number' ? bAmt : null, sent);
  pay('exec50', xd(r[I('Incentive 50% Invoice')]), docv(r[docs[1]]), xd(r[I('Incentive 50% Cheque Ready')]), typeof incF === 'number' ? incF / 2 : null, null);
  pay('execfull', xd(r[I('Incentive Full Invoice')]), null, xd(r[I('Incentive Full Cheque Ready')]), typeof incF === 'number' ? incF / 2 : null, null);
  if (status === 'Cancelled') out.push(`insert into cpm.cancellations (booking_id, prev_status, new_status, cancel_date, source_event, notify_status) select ${bid}, 'Active', 'Cancelled', ${q(cancelDate)}, ${q(fvStatus === 'Cancelled' ? 'farvision:' + m.bk : 'excel')}, 'history - no email sent' where not exists (select 1 from cpm.cancellations x where x.booking_id=${bid});`);
  nB++; cons += consv || 0; brok += typeof bAmt === 'number' ? bAmt : 0; inc += typeof incF === 'number' ? incF : 0;
});
out.push(`insert into cpm.settings (key, value, updated_by) values ('excel_import', ${q(JSON.stringify({ at: new Date().toISOString(), bookings: nB, consideration: Math.round(cons * 100) / 100, brokerage: Math.round(brok * 100) / 100, incentive: inc }))}, 'excel import') on conflict (key) do update set value = excluded.value, updated_at = now();`);
out.push('commit;');
fs.writeFileSync(path.join(__dirname, 'import.sql'), out.join('\n') + '\n');
Object.assign(report, { bookings: nB, consideration: Math.round(cons * 100) / 100, brokerage: Math.round(brok * 100) / 100, incentive: inc, gurukulToAnanta: fixed.length, skipped });
fs.writeFileSync(path.join(__dirname, 'import-report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
