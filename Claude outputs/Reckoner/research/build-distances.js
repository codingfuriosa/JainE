// Builds distances.json: project anchors + curated place matches (OSM Nominatim / Photon / Wikipedia coords),
// road distance + drive time via the public OSRM server (free-flow, no traffic).
const fs = require('fs');
const { hav } = require('./geo.js');
const L = JSON.parse(fs.readFileSync(__dirname + '/landmarks.json', 'utf8'));

const P = {
  'Dream World City': { lat: 22.4354, lng: 88.3070, conf: 'medium', how: 'Daulatpur (Bishnupur), Pailan - OSM place node + Wikipedia. Listings put the project near Pailan World School, Daulatpur / Nepalgunge Rd. Exact site not on OSM; approx +/-1 km' },
  'Dream Diamond': { lat: 22.41751, lng: 88.30518, conf: 'medium', how: 'Amgachia, Bishnupur-I (RERA address "Amgachia, Pailan Bishnupur") - OSM suburb node. Exact site not on OSM; approx +/-1 km' },
  'Dream Gurukul': { lat: 22.67705, lng: 88.45897, conf: 'low', how: 'Old Jessore Road, Madhyamgram 700132 (RERA address) - OSM road segment near Ganganagar / Doltala, where Julien Day School Ganganagar is. Exact site not on OSM; approx +/-1 km' },
  'Dream Ananta': { lat: 22.67705, lng: 88.45897, conf: 'low', how: 'Same anchor as Dream Gurukul: Old Jessore Road, Madhyamgram 700132 (RERA "ward no 26, 700132"); approx +/-1 km' },
  'Dream EcoCity': { lat: 23.50412, lng: 87.35301, conf: 'medium', how: 'Muchipara bus stop on NH19, Durgapur (OSM); address is "Market, Muchipara"; approx +/-0.5 km' },
  'Dream Exotica': { lat: null, lng: null, conf: null, how: 'Not placed: Badu Road "beside WB electricity power house", Abdalpur - neither Abdalpur nor the power house is on OSM' },
  'Dream One': { lat: 22.59552, lng: 88.47184, conf: 'medium', how: 'Eco Park Gate No. 1, Biswa Bangla Sarani (OSM); project is opposite Gate 1; approx +/-0.3 km' },
  'Dream Valley': { lat: 26.73956, lng: 88.40272, conf: 'medium', how: 'Savin Kingdom, Hill Cart Road, Siliguri (OSM); project is beside Savin Kingdom; approx +/-0.3 km' },
};

const OSM = 'OpenStreetMap (Nominatim)';
const J = { // Joka / Pailan (World City + Diamond)
  'Aminia': { n: 'Nearest mapped Aminia is Bansdroni (~9 km); no Joka/Pailan outlet on OSM' },
  'Arsalan': { n: 'Only Park Circus / Ripon St outlets on OSM (~15 km); no Joka/Pailan outlet mapped' },
  'Asha Biryani House': { n: 'Not on OSM' },
  'Azad Hind Dhaba': { m: 'Azad Hind Dhaba, Diamond Harbour Road, Thakurpukur', lat: 22.47331, lng: 88.31017, c: 'low', n: OSM + '; nearest mapped branch, on DH Road at Thakurpukur. Sheet says 1 min, so a closer local outlet may be meant' },
  'Haldiram': { n: 'Nearest mapped Haldiram is Bhowanipore (~13 km); no Joka/Pailan outlet mapped' },
  'Hatari': { n: 'Not on OSM' },
  'New La-jawaab': { n: 'Not on OSM' },
  'New Panjabi Hotel': { n: 'Not on OSM' },
  'The Mughal Cafe': { n: 'Not on OSM' },
  'Bharat Sevasram Sangha': { m: 'Bharat Sevashram Sangha Hospital, Diamond Harbour Road, Joka', lat: 22.43987, lng: 88.29345, c: 'high', n: OSM },
  'BM Birla': { m: 'B.M. Birla Heart Research Centre, Alipore', lat: 22.53279, lng: 88.32833, c: 'medium', n: OSM + '; the only BM Birla hospital in Kolkata. Sheet says 1 min, which does not fit Alipore' },
  'BP Poddar': { m: 'B.P. Poddar Hospital, New Alipore', lat: 22.51177, lng: 88.33243, c: 'medium', n: OSM },
  'CMRI': { m: 'The Calcutta Medical Research Institute, DH Road, Alipore', lat: 22.53225, lng: 88.32790, c: 'high', n: OSM },
  'ESI - 2.5': { m: 'ESIC Medical College & Hospital, Joka', lat: 22.45266, lng: 88.29821, c: 'medium', n: 'Wikipedia coords (matches the OSM ESIC blood bank on DH Road, Joka); "2.5" read as a distance note' },
  'Narayan Hospital': { n: 'No Narayana hospital mapped near Joka (nearest mapped are in Howrah, ~15 km); which branch is meant is unclear' },
  'Thakurpukur Cancer Hospital': { m: 'Saroj Gupta Cancer Centre & Research Institute (Thakurpukur Cancer Hospital), MG Road', lat: 22.45902, lng: 88.31950, c: 'high', n: OSM },
  'Vidhyasagar State General Hospital': { m: 'Vidyasagar State General Hospital, Behala', lat: 22.49872, lng: 88.31633, c: 'high', n: OSM },
  'Woodland': { m: 'Woodlands Multispeciality Hospital, Alipore', lat: 22.53224, lng: 88.32919, c: 'high', n: OSM },
  'Joka Metro': { m: 'Joka metro station', lat: 22.45224, lng: 88.30175, c: 'high', n: 'Wikipedia / OSM' },
  'Calcutta Business School': { m: 'Calcutta Business School, Diamond Harbour Road, Bishnupur', lat: 22.3905, lng: 88.273, c: 'medium', n: 'Wikipedia coords (not on OSM)' },
  'D. A. V. Public School': { n: 'Not on OSM near Joka; several DAV schools in Kolkata, branch unclear' },
  'DPS Joka': { n: 'Delhi Public School Joka is not on OSM' },
  'Globsyn': { n: 'Globsyn Business School Amtala campus is not on OSM (only the Salt Lake Sector V one is mapped - wrong one)' },
  'Gurukul Vidhya Mandir': { n: 'Not on OSM' },
  'Kendriya Vidyalaya': { m: 'Kendriya Vidyalaya Joka (KV Joka), Daulatpur', lat: 22.44165, lng: 88.30451, c: 'high', n: OSM },
  'M P Birla': { m: 'M.P. Birla Foundation Higher Secondary School, Behala', lat: 22.49307, lng: 88.31956, c: 'medium', n: OSM + ' + Wikipedia' },
  'Mount Litera School': { n: 'Not on OSM' },
  'Pailan International School': { n: 'Not on OSM' },
  'Vivekananda Mission School': { n: 'Not on OSM (branch unclear)' },
  'Great Eastern': { n: 'No Great Eastern store mapped near Joka' },
  'Khosla Electronics': { n: 'Not on OSM' },
  'M Bazar': { n: 'Not on OSM' },
  'Pailan Bazar': { n: 'Not on OSM' },
  'Reliance Trends': { n: 'Nearest mapped Trends is Rash Behari Ave (~11 km); no Joka outlet mapped' },
  'Sales Emporium': { n: 'Not on OSM' },
};
const AIRPORT = { m: 'Netaji Subhas Chandra Bose Intl Airport - Integrated Terminal', lat: 22.64229, lng: 88.43937, c: 'high', n: OSM + ' (terminal building)' };
const M = { // Madhyamgram (Gurukul, Ananta, Exotica)
  'NSCBI Airport': AIRPORT,
  'Airport': AIRPORT,
  'Care & Cure Hospital, Barasat': { m: 'Care and Cure Hospital, Barasat-Barrackpore Road, Champadali', lat: 22.72388, lng: 88.47380, c: 'high', n: OSM },
  'Heartland Hospital': { n: 'Not on OSM' },
  'Icon Healthcare Multispeciality Hospital, Madhyamgram': { n: 'Not on OSM' },
  'Madhyamgram Government Hospital': { m: 'Madhyamgram Rural Hospital, Badu Road', lat: 22.69166, lng: 88.46658, c: 'medium', n: OSM + '; the state-run hospital in Madhyamgram (Madhyamgram Municipality Hospital, 0.4 km away, is the other possibility)' },
  'Narayana Multispeciality Hospital': { m: 'Narayana Multi Speciality Hospital, NH12, Barasat/Madhyamgram', lat: 22.70533, lng: 88.47224, c: 'high', n: OSM },
  'Romalinda Multispeciality Hospital': { n: 'Not on OSM' },
  'Madhyamgram Metro Station (upcoming)': { m: 'Madhyamgram (proposed Yellow Line station, interchange with Madhyamgram railway station)', lat: 22.69478, lng: 88.45302, c: 'low', n: 'Proposed station. Wikipedia Yellow Line table lists it as an interchange with Madhyamgram railway station, so placed at the railway station; exact site not fixed' },
  'New Barrackpore Metro Station (upcoming)': { n: 'Not in the current Yellow Line station list on Wikipedia (Birati, Michael Nagar, Bidhanpally, Madhyamgram...) after the 2025 realignment; no cited location' },
  'Madhyamgram Railway Station': { m: 'Madhyamgram railway station', lat: 22.69478, lng: 88.45302, c: 'high', n: OSM },
  'Julien Day School': { n: 'Julien Day School Ganganagar (Old Jessore Rd, 700132) is not on OSM; it is the project reference point itself' },
  'Abdalpur Shoolofoot bus stop': { n: 'Not on OSM, and Dream Exotica itself could not be placed' },
  'Madhyamgram Chowmatha': { m: 'Madhyamgram Choumatha junction, Badu Road / Jessore Road', lat: 22.69239, lng: 88.46541, c: 'high', n: OSM + '; no km because Dream Exotica could not be placed' },
};
const D = { // Durgapur
  'Mission Hospital': { m: 'The Mission Hospital, Ashabari Sarani', lat: 23.52003, lng: 87.35533, c: 'high', n: OSM },
  'Vivekananda Hospital': { m: 'Vivekananda Hospital, Dr. Zakir Hussain Avenue', lat: 23.52306, lng: 87.33948, c: 'high', n: OSM },
  'Muchipara bus stop': { n: 'The project anchor is this bus stop (distance ~0); not measured separately' },
  "St. Michael's School": { m: "St. Michael's School, Astronaut's Avenue", lat: 23.51049, lng: 87.34879, c: 'high', n: OSM },
  "St. Xavier's School": { m: "St. Xavier's School, St. Xaviers Road", lat: 23.52734, lng: 87.33984, c: 'high', n: 'OSM (Photon) + Wikipedia' },
  'Muchipara Market': { n: 'Not on OSM; the project address is "Market, Muchipara" (adjacent)' },
};
const N = { // New Town
  'Eco Park Gate No. 1': { n: 'The project anchor is opposite Gate 1 (distance ~0); not measured separately' },
  'Police Phari bus stop': { n: 'Not on OSM' },
  'Westin Hotel': { m: 'The Westin Kolkata Rajarhat, Biswa Bangla Sarani', lat: 22.59973, lng: 88.47173, c: 'medium', n: OSM + ' hotel node (a second "The Westin" area is mapped 0.9 km south)' },
};
const S = { 'Darjeeling More': { m: 'Darjeeling More junction, NH10', lat: 26.73238, lng: 88.40769, c: 'high', n: OSM } };
const byProj = { 'Dream World City': J, 'Dream Diamond': J, 'Dream Gurukul': M, 'Dream Ananta': M, 'Dream Exotica': M, 'Dream EcoCity': D, 'Dream One': N, 'Dream Valley': S };

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function osrm(a, b) {
  const u = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=false`;
  for (let t = 0; t < 3; t++) {
    await sleep(1100 + t * 3000);
    try { const r = await fetch(u, { headers: { 'User-Agent': 'reckoner-research/1.0' } }); const j = await r.json(); if (j.code === 'Ok') return j.routes[0]; } catch (e) {}
  }
  return null;
}

(async () => {
  const out = {
    generated: new Date().toISOString(),
    method: 'Geocode: OpenStreetMap Nominatim/Photon (bounded to the project area) or Wikipedia coordinates where OSM lacks the place. Road route: router.project-osrm.org driving profile (free-flow, no traffic), km 1 decimal, min rounded.',
    projects: [], places: [],
  };
  for (const p of L) {
    const a = P[p.project];
    out.projects.push({ project: p.project, lat: a.lat, lng: a.lng, how_found: a.how, confidence: a.conf });
    for (const l of p.landmarks) {
      const m = byProj[p.project][l.name];
      if (!m) { console.log('NO CONFIG', p.project, l.name); continue; }
      const row = { id: l.id, project: p.project, name: l.name, km: null, min: null, matched_name: m.m || null, lat: m.lat ?? null, lng: m.lng ?? null, confidence: m.c || null, note: m.n || '' };
      if (m.lat != null && a.lat != null) {
        const crow = hav(a.lat, a.lng, m.lat, m.lng);
        if (crow > 25) row.note += ' | WARN straight-line > 25 km';
        // Route both ways and keep the shorter: avoids one-way / divided-road snapping artefacts at either end.
        const r1 = await osrm(a, m), r2 = await osrm(m, a);
        const r = [r1, r2].filter(Boolean).sort((x, y) => x.duration - y.duration)[0] || null;
        if (r) { row.km = Math.round(r.distance / 100) / 10; row.min = Math.round(r.duration / 60); row.straight_km = Math.round(crow * 10) / 10; }
        else row.note += ' | OSRM failed';
      }
      out.places.push(row);
      console.log(p.project.padEnd(17), l.name.slice(0, 34).padEnd(35), row.km, row.min, row.straight_km ?? '', row.confidence || '');
    }
  }
  fs.writeFileSync(__dirname + '/distances.json', JSON.stringify(out, null, 1));
})();
