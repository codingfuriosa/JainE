const {geocode,hav,vb}=require('./geo.js');const {photon}=require('./photon.js');
const A={joka:[22.43,88.30],mmg:[22.70,88.46],dgp:[23.5041,87.3530],nt:[22.5955,88.4718]};
const Q={joka:["Calcutta Medical Research Institute","Asha Biryani House","Hatari Restaurant","Mughal","Delhi Public School","Joka DPS","Pailan World School","Mount Litera Zee School","Vivekananda Mission","Globsyn Knowledge Campus","Calcutta Business School Bishnupur","D.A.V.","Gurukul","Khosla","Great Eastern Appliances","Spencer","Bazar","Pailan Hat","ESI","Esi Hospital Joka","Narayana Superspeciality Hospital Howrah","Behala","Thakurpukur","Mughal Cafe Joka","Punjabi Dhaba","Dhaba","Mall","Trends"],
mmg:["Netaji Subhash Chandra Bose International Airport","Kolkata Airport","Heartland Hospital Madhyamgram","Icon Healthcare","Romalinda Hospital","Julien Day","Day School","New Barrackpore Metro Station","Madhyamgram Metro Station","Birati","Doltala More","Sodepur Road","Shoolofoot","Shulofoot","Abdalpur Bus Stop"],
dgp:["St. Xavier's","Xavier","St Xavier's School Durgapur","Muchipara Bazar","Market"],
nt:["Police Phari Bus Stop","Phari","Kadampukur More"]};
(async()=>{for(const a in Q){const [la,lo]=A[a];for(const q of Q[a]){let r=[],p=[];try{r=await geocode(q,{vb:vb(la,lo,25)})}catch(e){}
 try{p=(await photon(q,la,lo)).filter(x=>hav(la,lo,x.lat,x.lng)<30)}catch(e){}
 console.log(`## [${a}] ${q} (N${r.length} P${p.length})`);for(const x of r.slice(0,5))console.log('   N',x.lat.toFixed(5),x.lng.toFixed(5),hav(la,lo,x.lat,x.lng).toFixed(1)+'km',x.cls+'/'+x.type,'|',x.name.slice(0,120));
 for(const x of p.slice(0,4))console.log('   P',x.lat.toFixed(5),x.lng.toFixed(5),hav(la,lo,x.lat,x.lng).toFixed(1)+'km',x.cls,'|',x.name.slice(0,120))}}})();
