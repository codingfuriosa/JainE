// Overpass name search around a point. node ovp.js "regex" lat lng radius_m
const [re,lat,lng,rad]=process.argv.slice(2);
const q=`[out:json][timeout:40];nwr(around:${rad||8000},${lat},${lng})["name"~"${re}",i];out center 40;`;
(async()=>{const r=await fetch((process.env.OVP||'https://overpass.kumi.systems/api/interpreter')+'',{method:'POST',headers:{'User-Agent':'reckoner-research/1.0','Content-Type':'application/x-www-form-urlencoded'},body:'data='+encodeURIComponent(q)});
const t=await r.text();let j;try{j=JSON.parse(t)}catch(e){console.log('ERR',r.status,t.slice(0,300));return}
for(const e of j.elements){const la=e.lat??e.center?.lat,lo=e.lon??e.center?.lon;const tg=e.tags||{};const k=['amenity','shop','highway','railway','building','leisure','tourism','place','office','landuse'].find(k=>tg[k]);
console.log(la?.toFixed(5),lo?.toFixed(5),e.type+'/'+e.id,(k?k+'='+tg[k]:''),'|',tg.name,tg['addr:street']?'| '+tg['addr:street']:'')}})()
