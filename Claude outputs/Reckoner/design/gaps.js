// What each project is missing, against what Pre-Sales needs on a call. node gaps.js export.json
const fs = require('fs');
const raw = fs.readFileSync(process.argv[2], 'utf8');
const all = JSON.parse(raw.slice(raw.indexOf('{'))).rows[0].data;
const out = [];
all.forEach((d) => {
  const p = d.p, miss = [], q = [];
  const prices = d.chg.filter((c) => c.kind === 'unit_price' && !c.internal);
  const parking = d.chg.filter((c) => c.kind === 'parking' && !c.internal && c.amount != null);
  const book = d.notes.filter((n) => n.kind === 'booking_procedure');
  const why = d.notes.filter((n) => ['usp', 'selling_point', 'pitch', 'differentiator'].includes(n.kind) && !n.internal);
  const avail = d.notes.filter((n) => n.kind === 'other' && /availab/i.test(n.title || ''));
  if (!d.cfg.length && !prices.length && !d.am.length && !d.loc.length) { out.push({ name: p.name, empty: true }); return; }
  // flats & prices
  const noPrice = d.cfg.filter((c) => !prices.some((x) => x.configuration_id === c.id));
  if (noPrice.length) miss.push('Price for: ' + noPrice.map((c) => c.name).join(', '));
  const noSize = d.cfg.filter((c) => c.sba_min == null && c.sba_max == null && c.built_up == null);
  if (noSize.length) miss.push('Size (sq ft) for: ' + noSize.map((c) => c.name).join(', '));
  const unclearIncl = prices.filter((x) => x.gst_included == null && x.parking_included == null && x.edc_included == null && !/includ|all/i.test(x.note || ''));
  if (unclearIncl.length) miss.push('What the price includes (GST / EDC / parking) for: ' + unclearIncl.map((x) => x.name).join(', '));
  if (!parking.length) miss.push('Car parking price');
  const extra = d.chg.filter((c) => !c.internal && c.amount == null && c.kind !== 'unit_price');
  if (extra.length) miss.push('Amount for: ' + extra.map((c) => c.name).join(', ') + ' (sheet says "' + (extra[0].note || 'ask') + '")');
  // facts
  if (!p.status && !p.possession_date && !p.possession_note) miss.push('Possession / status');
  if (!book.length) miss.push('Booking amount');
  if (!p.land_area) miss.push('Land area');
  if (!p.towers) miss.push('Number of towers');
  if (!p.height) miss.push('Height (floors)');
  if (p.total_units == null) miss.push('Total units');
  if (!p.rera_no) miss.push('RERA number');
  if (!d.bank.length) miss.push('Home-loan bank names');
  // location
  if (!d.loc.length) miss.push('Address');
  else { if (!d.loc.some((l) => l.pin)) miss.push('PIN code'); if (!d.loc.some((l) => l.maps_url || (l.lat && l.lng))) miss.push('Exact Google Maps pin'); }
  if (!d.lm.length) miss.push('Nearby places (metro, station, schools, hospitals...)');
  else if (!d.lm.some((a) => a.distance_km != null)) miss.push('Distances in km for nearby places (only minutes given)');
  // selling
  if (!d.am.length) miss.push('Amenities');
  if (!why.length) miss.push('Why buy / selling points');
  if (!d.cfg.some((c) => c.room_sizes)) miss.push('Room sizes');
  if (!d.cfg.some((c) => c.facing)) miss.push('Facing');
  if (!avail.length && !d.units.length) miss.push('Availability');
  if (!d.units.length) miss.push('Free-unit list (unit no., tower, floor)');
  if (!d.plan.length) miss.push('Payment plan');
  d.off.filter((o) => !o.internal && !o.valid_until).forEach((o) => miss.push('End date for offer "' + o.title + '"'));
  // open questions recorded on the data
  [].concat(d.cfg, d.chg, d.notes, d.loc, d.lm, d.off, [p]).forEach((r) => { if (r.remarks && /CONFLICT|\?|confirm|unclear|needed/i.test(r.remarks)) q.push(r.remarks.replace(/\s+/g, ' ')); });
  out.push({ name: p.name, miss, q: Array.from(new Set(q)) });
});
fs.writeFileSync('gaps.json', JSON.stringify(out, null, 1));
out.forEach((o) => { console.log('\n## ' + o.name + (o.empty ? ' - NOTHING RECORDED' : ' (' + o.miss.length + ' missing, ' + o.q.length + ' questions)')); (o.miss || []).forEach((m) => console.log(' - ' + m)); (o.q || []).forEach((m) => console.log(' ? ' + m)); });
