// Re-measures road km / minutes from each project's website pin (website.json) to the places distances.json could place.
// Public OSRM, both directions, shorter kept; 1 request per second. node remeasure.js
const fs = require('fs');
const W = require('./website.json'), D = require('./distances.json');
const pin = {}; W.forEach((x) => { if (x.lat && x.lng) pin[x.project] = [Number(x.lat), Number(x.lng)]; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function route(a, b) {
  const u = 'https://router.project-osrm.org/route/v1/driving/' + a[1] + ',' + a[0] + ';' + b[1] + ',' + b[0] + '?overview=false';
  const r = await fetch(u, { headers: { 'User-Agent': 'reckoner-research/1.0' } }); const j = await r.json();
  if (j.code !== 'Ok' || !j.routes || !j.routes[0]) return null; return { km: j.routes[0].distance / 1000, min: j.routes[0].duration / 60 };
}
(async () => {
  const out = [];
  for (const p of D.places) {
    const from = pin[p.project];
    if (!from || p.lat == null || p.lng == null) { out.push({ id: p.id, project: p.project, name: p.name, km: null, min: null, note: !from ? 'no project pin' : 'place not found' }); continue; }
    const a = await route(from, [p.lat, p.lng]); await sleep(1100);
    const b = await route([p.lat, p.lng], from); await sleep(1100);
    const best = [a, b].filter(Boolean).sort((x, y) => x.km - y.km)[0];
    out.push({ id: p.id, project: p.project, name: p.name, matched: p.matched_name, km: best ? Math.round(best.km * 10) / 10 : null, min: best ? Math.max(1, Math.round(best.min)) : null, confidence: p.confidence, old_km: p.km });
    process.stdout.write('.');
  }
  fs.writeFileSync('remeasured.json', JSON.stringify(out, null, 1));
  const got = out.filter((x) => x.km != null);
  console.log('\n' + got.length + ' measured'); got.forEach((x) => console.log(x.project + ' | ' + x.name + ' | ' + x.km + ' km ' + x.min + ' min (was ' + x.old_km + ')'));
})();
