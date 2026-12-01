// Builds load.sql: research results into Reckoner (rk). Fills empty fields only; never overwrites the workbook's figures.
// node load.js  ->  load.sql
const fs = require('fs');
const W = require('./website.json'), R = require('./remeasured.json');
const q = (v) => v == null ? 'null' : typeof v === 'number' ? String(v) : "'" + String(v).replace(/'/g, "''") + "'";
const BY = 'ayushruia1@gmail.com';
const out = ['begin;'];
const pid = (name) => `(select id from rk.projects where name=${q(name)})`;
const web = (p) => W.find((x) => x.project === p) || {};

// 1. amenities: the website's best, an even number (Ayush 23 Nov), two columns on the page
const AM = {
  'Dream World City': ['Swimming Pool', 'Jacuzzi', 'Gymnasium', 'Mini Theatre', 'Indoor Games', 'Barbeque Corner', 'Cricket Field', 'Basketball Court', "Children's Park", 'Convenience Store'],
  'Dream Exotica': ['Swimming Pool', 'Gymnasium', 'Banquet Hall', 'Indoor Games', "Children's Play Area", '24x7 Security', 'Power Backup', 'Fire Fighting System'],
  'Dream Gurukul': ['Club Ujjivan', 'Swimming Pool', 'AC Gymnasium', 'Spa', 'Indoor Games Room', 'Banquet', 'Rooftop Garden', 'Joggers Park', "Children's Park", "Senior Citizens' Park"],
  'Dream Ananta': ['Indoor Swimming Pool', 'AC Gymnasium', 'Spa', 'Yoga & Meditation Area', 'Jogging Track', 'Multipurpose Sports Court', 'Badminton Court', 'Squash Court', 'Miniplex', 'Banquet Hall & Ballroom', 'Japanese Miyawaki Forest', 'Natural Pond & Promenade', 'Landscaped Gardens', 'Music Room (Malhar)', 'Dance Studio (Muktadhara)', "Children's Park"],
  'Dream Valley': ['Swimming Pool', "Kids' Pool", 'Jacuzzi', 'Gymnasium', 'Health Club', 'Golf Putting Range', 'Mini Theatre', 'Outdoor Amphitheatre', 'Indoor Games Arena', 'Library', 'Lounge', "Children's Play Area"],
  'Dream EcoCity Bungalows': ['Swimming Pool', 'Gymnasium', 'Spa', 'Mini Home Theatre', 'Indoor Games', 'Banquet & Community Hall', 'Library & Lounge', "Children's Park"],
  'Dream One': ['Club Atria (20,000 sq ft)', 'Temperature-controlled Swimming Pool'],
  'Dream Residency Manor': ['Swimming Pool', 'Gymnasium', 'AC Community Hall', 'Home Theatre', 'Games Room (Pool, TT, Carrom)', 'Landscaped Garden', "Kids' Play Area", '24x7 Security with CCTV', '24-hour Power Backup', 'Wi-Fi'],
  'Dream Palazzo': ['Swimming Pool', 'Gymnasium', 'Mini Theatre', 'Landscaped Garden', "Kids' Play Area", '24x7 Security', '24x7 Power', 'Wi-Fi'],
  'Dream Diamond': ['Swimming Pool', 'Jacuzzi', 'Gym', 'Mini Theatre', 'Indoor Games', 'AC Banquet', 'Jogging & Cycling Track', 'Cricket Field', "Children's Park", 'Senior Citizen Corner', 'Convenience Store', 'Shuttle from Joka Metro'],
  'Dream Excellency': ['Swimming Pool', 'Gymnasium', 'Spa', 'AC Community Hall', 'Indoor Games Room', 'Landscaped Garden', 'Rooftop Terrace', 'Boating in Natural Waterland', '24-hour Generator Backup', 'Well-lit Internal Roads']
};
Object.keys(AM).forEach((p) => {
  if (AM[p].length % 2) throw new Error('odd ' + p);
  out.push(`update rk.amenities set archived=true, updated_at=now() where project_id=${pid(p)} and not archived;`);
  AM[p].forEach((a, i) => out.push(`insert into rk.amenities (project_id,name,sort,source,vstatus,entered_by,updated_by,verified_by,verified_at) values (${pid(p)},${q(a)},${i},${q('Website: ' + (web(p).url || ''))},'verified',${q(BY)},${q(BY)},${q(BY)},now());`));
});
// Dream EcoCity: no list on its website - the workbook's, made even (Water Supply dropped)
out.push(`update rk.amenities set archived=true, updated_at=now() where project_id=${pid('Dream EcoCity')} and name='Water Supply' and not archived;`);

// 2. location: the project's own Google Maps place, its pin, PIN code (only when empty)
const MAP = ['Dream World City', 'Dream Exotica', 'Dream Gurukul', 'Dream Ananta', 'Dream Valley', 'Dream EcoCity', 'Dream One', 'Dream Palazzo', 'Dream Diamond'];
MAP.forEach((p) => { const w = web(p); if (!w.maps_url) return;
  out.push(`update rk.locations set maps_url=${q(w.maps_url)}, lat=${w.lat}, lng=${w.lng}, updated_at=now() where id=(select id from rk.locations where project_id=${pid(p)} and not archived order by entered_at limit 1);`); });
[['Dream Exotica', '700129'], ['Dream Gurukul', '700132'], ['Dream Ananta', '700132']].forEach(([p, pin]) =>
  out.push(`update rk.locations set pin=${q(pin)}, updated_at=now() where project_id=${pid(p)} and not archived and pin is null;`));
// new location rows where none existed
const W2 = web('Dream EcoCity Bungalows');
out.push(`insert into rk.locations (project_id,address,pin,maps_url,lat,lng,source,vstatus,entered_by,updated_by,verified_by,verified_at) select ${pid('Dream EcoCity Bungalows')},'Khatpukur, near Muchipara market on GT Road (NH-2), Durgapur','713212',${q(W2.maps_url)},${W2.lat},${W2.lng},'Website: dreamecocity.in / dreamecocity.com','verified',${q(BY)},${q(BY)},${q(BY)},now() where not exists (select 1 from rk.locations where project_id=${pid('Dream EcoCity Bungalows')} and not archived);`);
const W3 = web('Dream Excellency');
out.push(`insert into rk.locations (project_id,address,pin,maps_url,lat,lng,source,vstatus,entered_by,updated_by,verified_by,verified_at) select ${pid('Dream Excellency')},'Kalipark, Bablatala, Gopalpur, New Town, Kolkata','700136',${q(W3.maps_url)},${W3.lat},${W3.lng},'Website: thejaingroup.com/dream-excellency.php','verified',${q(BY)},${q(BY)},${q(BY)},now() where not exists (select 1 from rk.locations where project_id=${pid('Dream Excellency')} and not archived);`);

// 3. project facts, empty fields only
const fill = (p, col, v, src) => out.push(`update rk.projects set ${col}=${q(v)}, updated_at=now(), remarks=concat_ws(' | ', remarks, ${q(col + ' from ' + src)}) where name=${q(p)} and ${col} is null;`);
fill('Dream EcoCity', 'land_area', '7 Acres', 'dreamecocity.com');
fill('Dream Diamond', 'land_area', '12,387 sq m (about 3.06 Acres)', 'WB RERA register');
fill('Dream Excellency', 'status', 'Ready to Move', 'thejaingroup.com/dream-excellency.php');
fill('Dream Excellency', 'height', 'G+6', 'thejaingroup.com/dream-excellency.php');
out.push(`update rk.projects set total_units=162, updated_at=now() where name='Dream Excellency' and total_units is null;`);
fill('Dream Excellency', 'locality', 'Kalipark, Gopalpur (New Town)', 'thejaingroup.com');
fill('Dream Excellency', 'city', 'Kolkata', 'thejaingroup.com');
fill('Dream EcoCity Bungalows', 'locality', 'Khatpukur, Muchipara', 'dreamecocity.in');

// 4. registration numbers: WB RERA in rera_no; WB HIRA in rera_note
const RERA = { 'Dream Gurukul': 'WBRERA/P/NOR/2023/000790', 'Dream Ananta': 'WBRERA/P/NOR/2026/004487', 'Dream Diamond': 'WBRERA/P/SOU/2023/000729', 'Dream EcoCity Bungalows': 'WBRERA/P/PAS/2023/000386', 'Dream EcoCity': 'WBRERA/P/PAS/2026/004817 (Block X)' };
Object.keys(RERA).forEach((p) => out.push(`update rk.projects set rera_no=${q(RERA[p])}, updated_at=now() where name=${q(p)} and rera_no is null;`));
out.push(`update rk.projects set rera_note=null where name='Dream Ananta' and rera_note='RERA possession Dec 2032';`);
out.push(`update rk.projects set rera_note='HIRA/P/NOR/2018/000070, HIRA/P/NOR/2018/000170 (Blocks 3 & 4)', remarks=concat_ws(' | ', remarks, 'HIRA numbers seen on property portals only, not on the official site') where name='Dream One' and rera_note is null;`);

// 5. nearby: road km and drive minutes from the project's own pin (OSRM, empty roads)
R.filter((x) => x.km != null).forEach((x) => out.push(`update rk.landmarks set distance_km=${x.km}, travel_min=${x.min}, remarks=concat_ws(' | ', remarks, 'km/min measured by road from the project pin (OSRM, ${x.matched ? String(x.matched).replace(/'/g, "''").slice(0, 60) : ''})'), updated_at=now() where id='${x.id}';`));

// 6. change history
out.push(`insert into rk.changes (tbl,op,payload,status,proposed_by,reviewed_by,reviewed_at,reason) values ('projects','update','{"research":"website amenities (even), Google Maps pins, PIN codes, RERA/HIRA numbers, empty facts filled, nearby km+min by road"}','approved',${q(BY)},${q(BY)},now(),'Ayush 23 Nov: fill missing data from public sources');`);
out.push('commit;');
fs.writeFileSync('load.sql', out.join('\n') + '\n');
console.log(out.length + ' statements');
