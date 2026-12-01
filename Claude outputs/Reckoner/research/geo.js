// Nominatim geocode helper with on-disk cache, 1 req/s. Usage: node geo.js "query" [lat lng radiusKm]
const fs=require('fs');const CF=__dirname+'/geocode-cache.json';
let cache={};try{cache=JSON.parse(fs.readFileSync(CF,'utf8'))}catch(e){}
let last=0;
async function geocode(q,opt={}){
  const key=q+(opt.vb?'|'+opt.vb:'');
  if(cache[key])return cache[key];
  const wait=last+1100-Date.now();if(wait>0)await new Promise(r=>setTimeout(r,wait));
  let url='https://nominatim.openstreetmap.org/search?format=json&limit=8&countrycodes=in&q='+encodeURIComponent(q);
  if(opt.vb)url+='&viewbox='+opt.vb+'&bounded=1';
  const r=await fetch(url,{headers:{'User-Agent':'reckoner-research/1.0'}});last=Date.now();
  if(!r.ok)throw new Error('HTTP '+r.status);
  const j=await r.json();const out=j.map(x=>({lat:+x.lat,lng:+x.lon,name:x.display_name,cls:x.class,type:x.type}));
  cache[key]=out;fs.writeFileSync(CF,JSON.stringify(cache,null,1));return out;
}
function hav(a,b,c,d){const R=6371,t=Math.PI/180;const x=Math.sin((c-a)*t/2)**2+Math.cos(a*t)*Math.cos(c*t)*Math.sin((d-b)*t/2)**2;return 2*R*Math.asin(Math.sqrt(x))}
function vb(lat,lng,km){const dl=km/111,dg=km/(111*Math.cos(lat*Math.PI/180));return [lng-dg,lat+dl,lng+dg,lat-dl].map(v=>v.toFixed(4)).join(',')}
module.exports={geocode,hav,vb};
if(require.main===module){(async()=>{const[q,lat,lng,km]=process.argv.slice(2);const o=lat?{vb:vb(+lat,+lng,+(km||25))}:{};
 const res=await geocode(q,o);for(const x of res)console.log(x.lat.toFixed(5),x.lng.toFixed(5),lat?hav(+lat,+lng,x.lat,x.lng).toFixed(1)+'km':'',x.cls+'/'+x.type,'|',x.name)})()}
