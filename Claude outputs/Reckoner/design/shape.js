// Turns the Reckoner export into the per-project data the design shows. node shape.js export.json rk-data.json
const fs = require('fs');
const raw = fs.readFileSync(process.argv[2], 'utf8');
const j = JSON.parse(raw.slice(raw.indexOf('{')));
const all = j.rows[0].data;
const LEADS = { 'Dream World City': 1125, 'Dream Exotica': 236, 'Dream Gurukul': 229, 'Dream Ananta': 147, 'Dream Valley': 70, 'Dream EcoCity': 56, 'Dream One': 50, 'Dream Residency Manor': 18, 'Dream EcoCity Bungalows': 7, 'Dream Palazzo': 4, 'Dream Diamond': 0 };
const inr = (n) => { n = Math.round(Number(n)); const s = String(n), l = s.slice(-3), r = s.slice(0, -3); return '₹' + (r ? r.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + l; };
const trim = (x) => String(Math.round(x * 100) / 100);
const big = (n) => { n = Number(n); if (n >= 1e7) return '₹' + trim(n / 1e7) + ' Cr'; if (n >= 1e5) return '₹' + trim(n / 1e5) + ' L'; return inr(n); };
const money = (c) => c.amount == null ? 'Ask Sales Manager' : c.unit === 'percent' ? trim(c.amount) + '%' : c.unit === 'per_sqft' ? inr(c.amount) + ' / sq ft' : big(c.amount);
const num = (n) => Number(n).toLocaleString('en-IN');
const area = (c) => { if (c.sba_min == null && c.sba_max == null) return ''; if (c.sba_min != null && c.sba_max != null && Number(c.sba_min) !== Number(c.sba_max)) return num(c.sba_min) + ' – ' + num(c.sba_max); return num(c.sba_min != null ? c.sba_min : c.sba_max); };
const sqft = (s) => { const m = String(s || '').match(/(\d[\d,.]*)\s*sq\s*ft/i); return m ? m[1] : null; };
const MON = /(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s*\d{4}|\b20\d\d\b/i;
const possShort = (n) => { n = String(n || ''); if (!n) return ''; const h = n.match(/handover\b[^;]*/i); if (h) { const m = h[0].match(MON); if (m) return 'Handover ' + m[0]; } const d = n.match(MON); return d ? d[0] : n; };
const LMORDER = ['Metro Station', 'Railway Station', 'Airport', 'School', 'Hospital', 'Shopping', 'Dining', 'Highway', 'Landmark'];
const t = (a) => [a.travel_min != null ? num(a.travel_min) + ' min' : null, a.distance_km != null ? num(a.distance_km) + ' km' : null].filter(Boolean).join(' · ') || a.travel_note || '';
const shortName = (n) => n.replace(/^Dream /, '').replace('Residency Manor', 'Manor').replace('EcoCity Bungalows', 'Eco Bungalows').replace('Gateway Pailan', 'Gateway').replace('Jain-Pailan', 'Jain-Pailan');

const out = all.map((d) => {
  const p = d.p, cfg = d.cfg, chg = d.chg, notes = d.notes;
  const cfgOf = (id) => cfg.find((c) => c.id === id);
  const prices = chg.filter((c) => c.kind === 'unit_price' && !c.internal);
  const parking = chg.filter((c) => c.kind === 'parking' && !c.internal).sort((a, b) => (a.amount || 0) - (b.amount || 0));
  const cheap = parking.find((x) => x.amount != null);
  const priceRows = [];
  const pushPrice = (x, c, first) => {
    const incA = [x.edc_included ? 'EDC' : null, x.gst_included ? 'GST' : null, x.parking_included === true ? 'parking' : null].filter(Boolean);
    const inc = incA.length ? 'incl. ' + (incA.length > 1 ? incA.slice(0, -1).join(', ') + ' & ' + incA[incA.length - 1] : incA[0]) : '';
    const withP = x.parking_included === true ? 'Included' : (cheap && x.amount != null && x.unit === 'lump_sum' ? big(Number(x.amount) + Number(cheap.amount)) : '—');
    priceRows.push({ type: c ? c.name : x.name, rep: !first, size: sqft(x.name) || (c ? area(c) : '') || '—', price: money(x), incl: inc, withp: withP, note: x.note || '', label: c && x.name !== c.name ? x.name : '' });
  };
  cfg.forEach((c) => { const ps = prices.filter((x) => x.configuration_id === c.id); if (!ps.length) priceRows.push({ type: c.name, rep: false, size: area(c) || '—', price: 'Ask Sales Manager', incl: '', withp: '—', note: '', label: '', ask: true }); ps.forEach((x, i) => pushPrice(x, c, i === 0)); });
  prices.filter((x) => !x.configuration_id || !cfgOf(x.configuration_id)).forEach((x) => pushPrice(x, null, true));
  const charges = chg.filter((c) => !c.internal && c.kind !== 'unit_price' && c.kind !== 'parking').map((c) => ({ name: c.name, value: money(c), note: c.note || '' }));
  const details = cfg.map((c) => ({ type: c.name, text: [c.room_sizes ? 'Rooms ' + c.room_sizes : null, c.facing ? 'Facing ' + c.facing : null, [c.bathrooms != null ? num(c.bathrooms) + ' toilets' : null, c.balconies != null ? num(c.balconies) + ' balconies' : null].filter(Boolean).join(', ') || null, c.carpet ? 'Carpet ' + num(c.carpet) + ' sq ft' : null, c.built_up ? 'Built-up ' + num(c.built_up) + ' sq ft' : null, c.area_note || null, c.features || null].filter(Boolean).join(' · ') })).filter((x) => x.text);
  const booking = notes.filter((n) => n.kind === 'booking_procedure').map((n) => n.body);
  const avail = notes.filter((n) => n.kind === 'other' && /availab/i.test(n.title || '')).map((n) => n.body);
  const units = d.units.map((u) => 'Unit ' + u.unit_no + (u.tower ? ', ' + u.tower : '') + (u.floor ? ' · ' + u.floor + ' floor' : '') + (u.area ? ' · ' + num(u.area) + ' sq ft' : '') + (u.quoted_price ? ' · ' + big(u.quoted_price) : ''));
  const why = notes.filter((n) => ['usp', 'selling_point', 'differentiator', 'pitch', 'target_customer'].includes(n.kind) && !n.internal).map((n) => ({ title: n.title || '', body: n.body }));
  const staff = chg.filter((c) => c.internal).map((c) => { const cc = cfgOf(c.configuration_id); return c.name + (cc && c.name.indexOf(cc.name) === -1 ? ' (' + cc.name + ')' : '') + ': ' + money(c) + (c.note ? ' - ' + c.note : ''); })
    .concat(notes.filter((n) => n.internal || ['guideline', 'do_not_promise', 'faq'].includes(n.kind)).map((n) => (n.title ? n.title + ': ' : '') + n.body))
    .concat(d.off.filter((o) => o.internal).map((o) => o.title + (o.details ? ' - ' + o.details : '')));
  const g = {}; d.lm.forEach((a) => { (g[a.category || 'Landmark'] = g[a.category || 'Landmark'] || []).push(a); });
  const nearby = LMORDER.concat(Object.keys(g)).filter((k, i, a) => g[k] && a.indexOf(k) === i).map((k) => ({ cat: k, items: g[k].slice().sort((a, b) => (a.travel_min == null ? 1e9 : a.travel_min) - (b.travel_min == null ? 1e9 : b.travel_min)).map((a) => ({ name: a.name, t: t(a) })) }));
  const facts = [
    ['Possession', [p.status, p.possession_note].filter(Boolean).join(' - ')],
    ['Booking amount', booking[0] || ''],
    ['Land', p.land_area || ''],
    ['Towers', [p.towers, p.height].filter(Boolean).join(' · ')],
    ['Total units', p.total_units != null ? num(p.total_units) : ''],
    ['Open space', p.open_space || ''],
    ['Stage', p.stage || ''],
    ['RERA', [p.rera_no, p.rera_note].filter(Boolean).join(' - ')],
    ['Home loans', d.bank.map((b) => b.bank).join(' · ')]
  ].filter((f) => f[1]).map((f) => ({ k: f[0], v: f[1] }));
  const loc = d.loc.map((l) => { const addr = [l.address, l.pin && String(l.address || '').indexOf(l.pin) === -1 ? l.pin : null].filter(Boolean).join(' - '); return { addr, dir: l.directions || '', map: l.maps_url || 'https://www.google.com/maps/search/' + encodeURIComponent(addr) }; });
  const offers = d.off.filter((o) => !o.internal).map((o) => ({ title: o.title, details: o.details || '', until: o.valid_until ? 'Until ' + o.valid_until : 'No end date - confirm before offering' }));
  const has = !!(cfg.length || chg.length || d.am.length || d.loc.length);
  return {
    key: (p.code || p.name).toLowerCase().replace(/[^a-z0-9]+/g, ''), name: p.name, tab: shortName(p.name), leads: LEADS[p.name] || 0, has,
    place: [p.locality, p.city].filter(Boolean).join(', '), status: p.status || possShort(p.possession_note) || '',
    facts, prices: priceRows, parking: parking.map((x) => ({ name: x.name.replace(/ car parking$/i, '').replace(/ parking$/i, ''), value: money(x), note: x.note || '' })),
    charges, offers, details, avail, units, booking: booking.slice(1), plan: d.plan.map((s) => s.stage + ': ' + [s.percent != null ? num(s.percent) + '%' : null, s.amount != null ? inr(s.amount) : null].filter(Boolean).join(' · ')),
    loc, why, amen: d.am.map((a) => a.name + (a.status ? ' (' + a.status + ')' : '')), nearby, parkLabel: cheap ? 'With ' + cheap.name.toLowerCase().replace(/ car parking$| parking$/, '') + ' parking' : ''
  };
}).sort((a, b) => (b.has - a.has) || (b.leads - a.leads) || a.name.localeCompare(b.name));
// rough height of each project's screen for its frame on the canvas
const lines = (txt, per) => Math.max(1, Math.ceil(String(txt || '').length / per));
out.forEach((x) => {
  const flats = 56 + x.prices.reduce((s, r) => s + 40 + ((r.incl || r.note || r.label) ? 16 : 0), 0) + (x.parking.length ? 112 : 64) + x.charges.length * 30;
  const facts = 44 + x.facts.reduce((s, f) => s + 18 + lines(f.v, 26) * 19, 0);
  const ow = (x.offers.length ? 44 + x.offers.length * 58 : 44 + 24) + 14 + 44 + x.why.reduce((s, w) => s + 10 + lines(w.title + w.body, 34) * 20, 0);
  const loc = 50 + x.loc.reduce((s, l) => s + lines(l.addr, 36) * 20 + lines(l.dir, 40) * 19 + 30, 0);
  const am = 50 + Math.ceil(x.amen.length / 2) * 23;
  const av = 50 + [].concat(x.avail, x.units, x.booking, x.plan).reduce((s, a) => s + 8 + lines(a, 40) * 20, 0);
  const det = x.details.length ? 56 + x.details.reduce((s, d) => s + 16 + lines(d.text, 110) * 20, 0) : 0;
  const near = x.nearby.length ? 56 + x.nearby.reduce((s, g) => s + 12 + lines(g.items.map((i) => i.name + i.t).join('   '), 120) * 30, 0) : 0;
  x.h = Math.round(130 + Math.max(flats, facts, ow) + 14 + Math.max(loc, am, av) + 14 + (det ? det + 14 : 0) + (near ? near + 14 : 0) + 30);
  if (!x.has) x.h = 260;
});
fs.writeFileSync(process.argv[3], JSON.stringify(out));
console.log(out.map((x) => x.key + ' ' + x.name + ' h' + x.h + ' prices' + x.prices.length + ' park' + x.parking.length + ' lm' + x.nearby.reduce((s, g) => s + g.items.length, 0)).join('\n'));
console.log('bytes', fs.statSync(process.argv[3]).size);
