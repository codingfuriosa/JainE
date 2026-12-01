// Photon (OSM) search with location bias. node photon.js "q" lat lng
const fs=require('fs');const CF=__dirname+'/photon-cache.json';let cache={};try{cache=JSON.parse(fs.readFileSync(CF,'utf8'))}catch(e){}
const {hav}=require('./geo.js');
async function photon(q,lat,lng){const key=q+'|'+lat+','+lng;if(cache[key])return cache[key];
 await new Promise(r=>setTimeout(r,1100));
 const u='https://photon.komoot.io/api/?limit=10&q='+encodeURIComponent(q)+(lat?`&lat=${lat}&lon=${lng}&location_bias_scale=0.5`:'');
 const r=await fetch(u,{headers:{'User-Agent':'reckoner-research/1.0'}});if(!r.ok)throw new Error('HTTP '+r.status);const j=await r.json();
 const out=j.features.map(f=>{const p=f.properties;return{lat:f.geometry.coordinates[1],lng:f.geometry.coordinates[0],name:[p.name,p.street,p.district,p.city,p.county,p.postcode].filter(Boolean).join(', '),cls:p.osm_key+'/'+p.osm_value}});
 cache[key]=out;fs.writeFileSync(CF,JSON.stringify(cache,null,1));return out}
module.exports={photon};
if(require.main===module)(async()=>{const[q,lat,lng]=process.argv.slice(2);for(const x of await photon(q,lat,lng))console.log(x.lat.toFixed(5),x.lng.toFixed(5),lat?hav(+lat,+lng,x.lat,x.lng).toFixed(1)+'km':'',x.cls,'|',x.name)})();
