const fs=require('fs');let s=fs.readFileSync('shape.js','utf8');
const r=(a,b)=>{ if(!s.includes(a)) throw new Error('missing '+a.slice(0,60)); s=s.split(a).join(b); };
// plain words instead of an "Includes" column
r(`    const inc = [x.gst_included ? 'GST' : null, x.edc_included ? 'EDC' : null, x.parking_included === true ? 'Parking' : null].filter(Boolean).join(' · ');`,
  `    const incA = [x.edc_included ? 'EDC' : null, x.gst_included ? 'GST' : null, x.parking_included === true ? 'parking' : null].filter(Boolean);
    const inc = incA.length ? 'incl. ' + (incA.length > 1 ? incA.slice(0, -1).join(', ') + ' & ' + incA[incA.length - 1] : incA[0]) : '';`);
r(`incl: inc || '—'`,`incl: inc`);
r(`price: 'Ask Sales Manager', incl: '—'`,`price: 'Ask Sales Manager', incl: ''`);
// staff notes are not shown at all
r(`    loc, why, amen: d.am.map((a) => a.name + (a.status ? ' (' + a.status + ')' : '')), nearby, staff`,`    loc, why, amen: d.am.map((a) => a.name + (a.status ? ' (' + a.status + ')' : '')), nearby, parkLabel: cheap ? 'With ' + cheap.name.toLowerCase().replace(/ car parking$| parking$/, '') + ' parking' : ''`);
// new height estimate for the new layout
s=s.replace(/\/\/ rough height of each project[\s\S]*?\n\}\);\nfs\.writeFileSync/, `// rough height of each project's screen for its frame on the canvas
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
fs.writeFileSync`);
fs.writeFileSync('shape.js',s);console.log('ok');
