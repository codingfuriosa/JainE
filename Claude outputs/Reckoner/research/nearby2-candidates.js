// Pulls named POI candidates from OSM Overpass around each project pin for the Nearby panel.
// node nearby2-candidates.js [nameFilter] [lat lng]  -> nearby2/cand-<slug>.txt (per kind, sorted by straight-line km)
const fs = require('fs');
const P = [
  ['Dream Exotica', 22.693500885120745, 88.48117971496174],
  ['Dream Valley', 26.744705, 88.403168],
  ['Dream One', 22.593625185171962, 88.47496131495997],
  ['Dream Palazzo', 22.639236, 88.472423],
  ['Dream Residency Manor', 22.63394, 88.45087],
  ['Dream EcoCity Bungalows', 23.500661804187647, 87.35963321485707],
];
const only = process.argv[2];
if (process.argv[4]) P.push([only, Number(process.argv[3]), Number(process.argv[4])]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function hav(a, b, c, d) { const R = 6371, t = Math.PI / 180; const x = Math.sin((c - a) * t / 2) ** 2 + Math.cos(a * t) * Math.cos(c * t) * Math.sin((d - b) * t / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }
async function ovp(q) {
  for (let i = 0; i < 12; i++) {
    const host = i % 2 ? 'https://maps.mail.ru/osm/tools/overpass/api/interpreter' : 'https://overpass-api.de/api/interpreter';
    try {
      const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 90000);
      const r = await fetch(host, { signal: ac.signal, method: 'POST', headers: { 'User-Agent': 'reckoner-research/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
      clearTimeout(tm);
      const t = await r.text(); const j = JSON.parse(t);
      if (j.remark) console.error('remark', j.remark.slice(0, 120));
      if (!j.remark || j.elements.length) return j;
    } catch (e) { console.error('ovp fail', host, String(e.message).slice(0, 80)); }
    await sleep(15000 + i * 5000);
  }
  return null;
}
(async () => {
  for (const [name, lat, lng] of P) {
    if (only && name !== only && !name.includes(only)) continue;
    const a = (r) => `(around:${r},${lat},${lng})`;
    const parts = [
      `nwr${a(15000)}["railway"~"station|halt"]["name"];nwr${a(15000)}["public_transport"="station"]["name"];`,
      `nwr${a(7000)}["amenity"="hospital"]["name"];`,
      `nwr${a(6000)}["amenity"~"^(school|college|university)$"]["name"];`,
      `nwr${a(8000)}["shop"~"^(mall|department_store)$"]["name"];nwr${a(8000)}["amenity"="marketplace"]["name"];nwr${a(8000)}["building"="retail"]["name"];`,
      `nwr${a(8000)}["tourism"~"attraction|museum|theme_park"]["name"];nwr${a(8000)}["leisure"~"^(park|stadium)$"]["name"];`,
    ];
    const els = [];
    for (let k = 0; k < parts.length; k++) { const cf = "nearby2/raw-" + name.replace(/W+/g, "-") + "-" + k + ".json"; let r = fs.existsSync(cf) ? JSON.parse(fs.readFileSync(cf, "utf8")) : null; if (!r) { r = await ovp("[out:json][timeout:60];(" + parts[k] + ");out center tags;"); if (!r) { console.log(name, "part", k, "FAILED"); continue; } fs.writeFileSync(cf, JSON.stringify(r)); await sleep(4000); } els.push(...r.elements); console.log(name, "part", k, r.elements.length); }
    const rows = [], seen = new Set();
    for (const e of els) {
      const id = e.type + '/' + e.id; if (seen.has(id)) continue; seen.add(id);
      const la = e.lat ?? e.center?.lat, lo = e.lon ?? e.center?.lon, tg = e.tags || {};
      const kind = tg.aeroway ? 'airport' : (tg.railway || tg.public_transport) ? ('rail:' + (tg.station || tg.railway || '') + (tg.subway ? ' subway' : '')) : tg.amenity ? tg.amenity : tg.shop ? 'shop=' + tg.shop : tg.building ? 'building=' + tg.building : tg.tourism ? 'tourism=' + tg.tourism : 'leisure=' + tg.leisure;
      const extra = [tg.network, tg.operator, tg.iata, tg['aerodrome:type'], tg.healthcare, tg.beds && 'beds=' + tg.beds, tg['isced:level'], tg.website].filter(Boolean).join(' ');
      rows.push({ d: hav(lat, lng, la, lo), kind, name: tg.name, id, la, lo, extra });
    }
    rows.sort((x, y) => (x.kind < y.kind ? -1 : x.kind > y.kind ? 1 : x.d - y.d));
    const out = rows.map((r) => `${r.kind.padEnd(22)} ${r.d.toFixed(2).padStart(6)}  ${r.name} | ${r.id} ${r.la?.toFixed(5)},${r.lo?.toFixed(5)} ${r.extra}`).join('\n');
    fs.writeFileSync('nearby2/cand-' + name.replace(/\W+/g, '-') + '.txt', out);
    console.log(name, 'total', rows.length);
  }
})();
