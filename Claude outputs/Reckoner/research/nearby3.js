// Fast nearby: named places geocoded (OSM Overpass candidates or Nominatim), road km/min by OSRM from the project pin.
const fs=require('fs'); const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const UA={'User-Agent':'reckoner-research/1.0'};
const P={
 'Dream Exotica':[22.6935009,88.4811797,[
  ['NSCBI Airport','Airport',22.65636,88.44481],['Madhyamgram Railway Station','Railway Station',22.69478,88.45302],['Hridaypur Railway Station','Railway Station',22.711,88.47],['Barasat Junction','Railway Station',22.72419,88.48378],
  ['Narayana Multispeciality Hospital','Hospital',22.70533,88.47224],['Madhyamgram Rural Hospital','Hospital',22.69169,88.46645],['Barasat District Hospital','Hospital',22.72176,88.49252],
  ['MBC Sudhir Memorial Institute','School',22.68415,88.46319],['Barasat Government College','School',22.71712,88.48088]]],
 'Dream Valley':[26.744705,88.403168,[
  ['Siliguri Junction','Railway Station',26.72379,88.41371],['New Jalpaiguri Junction','Railway Station',26.68286,88.44248],['Tenzing Norgay Bus Terminus','Landmark',26.72512,88.41487],
  ['Bagdogra Airport','Airport','Bagdogra Airport'],['North Bengal Medical College','Hospital','North Bengal Medical College and Hospital'],['Neotia Getwel Healthcare Centre','Hospital','Neotia Getwel'],
  ['City Centre Siliguri','Shopping','City Centre Siliguri'],['Vega Circle Mall','Shopping','Vega Circle'],['Don Bosco School','School','Don Bosco School Siliguri'],['Delhi Public School Siliguri','School','Delhi Public School Siliguri']]],
 'Dream One':[22.5936252,88.4749613,[
  ['Eco Park','Landmark','Eco Park, New Town'],['NSCBI Airport','Airport',22.65636,88.44481],['Biswa Bangla Convention Centre','Landmark','Biswa Bangla Convention Centre'],['Tata Medical Center','Hospital','Tata Medical Center'],
  ['Charnock Hospital','Hospital','Charnock Hospital'],['Axis Mall','Shopping','Axis Mall New Town'],['City Centre 2','Shopping','City Centre 2 Rajarhat'],['Delhi Public School Newtown','School','Delhi Public School Newtown'],['Bidhannagar Road Station','Railway Station','Bidhannagar Road railway station']]],
 'Dream Palazzo':[22.639236,88.472423,[
  ['NSCBI Airport','Airport',22.65636,88.44481],['City Centre 2','Shopping','City Centre 2 Rajarhat'],['Axis Mall','Shopping','Axis Mall New Town'],['Charnock Hospital','Hospital','Charnock Hospital'],['Rajarhat Chowmatha','Landmark','Rajarhat Chowmatha'],['Biman Bandar Station','Railway Station','Biman Bandar railway station'],['Delhi Public School Megacity','School','Delhi Public School Megacity'],['Eco Park','Landmark','Eco Park, New Town']]],
 'Dream Residency Manor':[22.63394,88.45087,[
  ['NSCBI Airport','Airport',22.65636,88.44481],['City Centre 2','Shopping','City Centre 2 Rajarhat'],['Axis Mall','Shopping','Axis Mall New Town'],['Charnock Hospital','Hospital','Charnock Hospital'],['Rajarhat Chowmatha','Landmark','Rajarhat Chowmatha'],['Biman Bandar Station','Railway Station','Biman Bandar railway station'],['Delhi Public School Megacity','School','Delhi Public School Megacity'],['Eco Park','Landmark','Eco Park, New Town']]],
 'Dream EcoCity Bungalows':[23.5006618,87.3596332,[
  ['Durgapur Railway Station','Railway Station','Durgapur railway station'],['Kazi Nazrul Islam Airport','Airport','Kazi Nazrul Islam Airport'],['Junction Mall','Shopping','Junction Mall Durgapur'],['Mission Hospital','Hospital','Mission Hospital Durgapur'],['Muchipara Market','Shopping','Muchipara'],['St. Michael\'s School','School','St. Michael\'s School Durgapur']]]
};
function hav(a,b,c,d){const R=6371,t=Math.PI/180;const x=Math.sin((c-a)*t/2)**2+Math.cos(a*t)*Math.cos(c*t)*Math.sin((d-b)*t/2)**2;return 2*R*Math.asin(Math.sqrt(x));}
async function geo(q,lat,lng){const vb=[lng-0.25,lat+0.25,lng+0.25,lat-0.25].join(',');
 const r=await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&bounded=1&viewbox='+vb+'&q='+encodeURIComponent(q),{headers:UA});await sleep(1100);const j=await r.json();return j[0]?[+j[0].lat,+j[0].lon,j[0].display_name]:null;}
async function route(a,b){const r=await fetch('https://router.project-osrm.org/route/v1/driving/'+a[1]+','+a[0]+';'+b[1]+','+b[0]+'?overview=false',{headers:UA});const j=await r.json();await sleep(600);return j.code==='Ok'?{km:j.routes[0].distance/1000,min:j.routes[0].duration/60}:null;}
(async()=>{const out=[];
 for(const [p,[lat,lng,list]] of Object.entries(P)){ for(const [n,c,a,b] of list){
  let la=a,lo=b,m=n; if(typeof a==='string'){const g=await geo(a,lat,lng).catch(()=>null); if(!g){console.log('X',p,n);continue;} [la,lo,m]=g;}
  const x=await route([lat,lng],[la,lo]).catch(()=>null), y=await route([la,lo],[lat,lng]).catch(()=>null); const best=[x,y].filter(Boolean).sort((u,v)=>u.km-v.km)[0];
  if(!best){console.log('noroute',p,n);continue;}
  const row={project:p,name:n,category:c,km:Math.round(best.km*10)/10,min:Math.max(1,Math.round(best.min)),crow:Math.round(hav(lat,lng,la,lo)*10)/10,matched:String(m).slice(0,80)}; out.push(row); console.log(p,'|',n,'|',row.km,'km',row.min,'min | crow',row.crow,'|',row.matched);}}
 fs.writeFileSync('nearby3/nearby3.json',JSON.stringify(out,null,1));})();
