/* =============================================================================================
   RECKONER - THE PAGE (23 Nov 2026, third design - Ayush).
   "Project Tab wise ... in most frequent leads order"; "no More dropdown"; "data priority wise"; "the lesser the scroll
   the better, but not noisy, no irrelevant negative space"; "nearby locations and amenities organized better";
   "everything is verified" (no verification marks); "editing easy for who can; PRINT independent; no adding, no deleting";
   "Project Name and Location aligned with the buttons and search bar".
   Layout: project strip / name + location ... Find, Print / six facts / the details in tight columns, in priority order
   (prices, sizes, availability, offers, booking, location, selling points, staff notes) / Nearby and Amenities as
   full-width grids. Editors (rkCanApprove: super admins, Sales Heads) get a pencil on each line; a save is final
   (proposed + approved at once, so it is still in rk.changes).
   ============================================================================================= */
// Reckoner project -> CRM business unit (camp.crm_source_daily.bu_id), for the lead order
const RK_BU={'Dream World City':3,'Dream Exotica':4,'Dream Gurukul':70,'Dream Ananta':171,'Dream Valley':6,'Dream EcoCity':5,'Dream One':2,'Dream Residency Manor':8,'Dream EcoCity Bungalows':68,'Dream Palazzo':7,'Dream Diamond':138};
// qualified leads, last 90 days, read 23 Nov 2026 - used until rk.lead_counts() exists (it is read live after that)
const RK_LEADS_SNAP={3:1125,4:236,70:229,171:147,6:70,5:56,2:50,8:18,68:7,7:4,138:0};
RK.leads=null; RK.cur=null; RK.find='';
const RK_LM_ICON={School:'fa-school',Hospital:'fa-hospital','Metro Station':'fa-train-subway','Railway Station':'fa-train',Airport:'fa-plane',Shopping:'fa-bag-shopping',Dining:'fa-utensils',Highway:'fa-road',Landmark:'fa-location-dot'};

const RK2_CSS='<style>'
+'.rk2-strip{display:flex;gap:4px;background:#f1f5f9;border-radius:12px;padding:4px;overflow-x:auto;scrollbar-width:thin;margin:0 0 12px}'
+'.rk2-strip button{border:0;background:transparent;border-radius:9px;padding:8px 14px;font-size:13.5px;font-weight:600;color:#475569;cursor:pointer;white-space:nowrap;font-family:inherit}'
+'.rk2-strip button:hover{color:#0f172a}'
+'.rk2-strip button.on{background:#fff;color:#0f172a;box-shadow:0 1px 3px rgba(15,23,42,.14)}'
+'.rk2-strip button.empty{color:#94a3b8;font-weight:500}'
+'.rk2-bar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:0 0 12px}'
+'.rk2-bar h2{margin:0;font-size:22px;color:#0f172a;white-space:nowrap}'
+'.rk2-bar .loc{color:#475569;font-size:13.5px;min-width:0}'
+'.rk2-bar .tools{margin-left:auto;display:flex;gap:8px;align-items:center}'
+'.rk2-find{border:1px solid var(--line);border-radius:10px;padding:8px 12px 8px 32px;font-size:14px;width:250px;font-family:inherit;background:#fff url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2714%27 height=%2714%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%2394a3b8%27 stroke-width=%272.5%27%3E%3Ccircle cx=%2711%27 cy=%2711%27 r=%277%27/%3E%3Cpath d=%27m20 20-4-4%27/%3E%3C/svg%3E") no-repeat 11px center}'
+'.rk2-glance{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;margin:0 0 12px}'
+'.rk2-g{background:#fff;border:1px solid var(--line);border-radius:10px;padding:9px 12px}'
+'.rk2-g .k{font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:.04em;font-weight:600}'
+'.rk2-g .v{font-size:15px;font-weight:700;color:#0f172a;line-height:1.3;margin-top:2px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}'
+'.rk2-g .s{font-size:12px;color:#64748b;margin-top:1px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}'
+'.rk2-main{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:12px;align-items:start}'
+'.rk2-t{width:100%;border-collapse:collapse;font-size:13.5px}'
+'.rk2-t th{text-align:left;font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:.04em;font-weight:600;padding:2px 8px 5px 0;border-bottom:1px solid var(--line)}'
+'.rk2-t td{padding:6px 8px 6px 0;border-top:1px solid #f1f5f9;vertical-align:baseline;color:#1e293b}'
+'.rk2-t tr:nth-child(2) td{border-top:0}'
+'.rk2-t td.c{font-weight:600;white-space:nowrap}'
+'.rk2-t td.c.rep{color:#cbd5e1}'
+'.rk2-t td.p{font-weight:700;white-space:nowrap;color:#0f172a}'
+'.rk2-t td.z{white-space:nowrap;color:#334155}'
+'.rk2-t td.n{color:#64748b;font-size:12.5px}'
+'.rk2-t tr.d td{padding-top:0;border-top:0;color:#64748b;font-size:12px}'
+'.rk2-chips{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13.5px;margin-top:2px}'
+'.rk2-chips span b{font-weight:700}'
+'.rk2-lm.x{display:none}'
+'[data-grp].open .rk2-lm.x,.rk2-body.finding .rk2-lm.x{display:flex}'
+'.rk2-more{font-size:12px;color:#0f766e;cursor:pointer;padding:1px 0 2px 20px;display:inline-block}'
+'[data-grp].open .rk2-more,.rk2-body.finding .rk2-more{display:none}'
+'.rk2-warnsm{color:#b45309;font-size:12px}'
+'@media(max-width:900px){.rk2-main{grid-template-columns:1fr}}'
+'.rk2-cols{column-width:330px;column-gap:12px}'
+'.rk2-sec{background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin:0 0 12px;break-inside:avoid;display:inline-block;width:100%;box-sizing:border-box}'
+'.rk2-sec h3{margin:0 0 6px;font-size:12px;color:#0f766e;text-transform:uppercase;letter-spacing:.05em;display:flex;align-items:center;gap:7px}'
+'.rk2-row{display:flex;gap:10px;align-items:baseline;padding:5px 0;border-top:1px solid #f1f5f9;font-size:13.5px;color:#1e293b}'
+'.rk2-row:first-of-type{border-top:0}'
+'.rk2-row .a{flex:1 1 45%;color:#334155}'
+'.rk2-row .b{flex:1 1 55%;font-weight:600;text-align:right}'
+'.rk2-row .n{display:block;font-weight:400;font-size:12px;color:#64748b;margin-top:1px}'
+'.rk2-sub{font-size:11.5px;color:#64748b;font-weight:600;text-transform:uppercase;letter-spacing:.04em;margin:8px 0 2px}'
+'.rk2-li{padding:4px 0;font-size:13.5px;line-height:1.45;color:#1e293b;display:flex;gap:8px;align-items:baseline}'
+'.rk2-li>i{color:#0f766e;font-size:11px;flex:0 0 auto}'
+'.rk2-int .rk2-li>i{color:#7c3aed}'
+'.rk2-lock{color:#7c3aed;font-size:10.5px;margin-left:4px}'
+'.rk2-pen{border:0;background:transparent;color:#94a3b8;cursor:pointer;padding:0 3px;font-size:11.5px;opacity:0;flex:0 0 auto}'
+'[data-it]:hover>.rk2-pen,[data-it]:hover .rk2-pen,.rk2-pen:focus{opacity:1}'
+'.rk2-pen:hover{color:#0f766e}'
+'.rk2-wide{background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin:0 0 12px}'
+'.rk2-wide h3{margin:0 0 8px;font-size:12px;color:#0f766e;text-transform:uppercase;letter-spacing:.05em;display:flex;align-items:center;gap:7px}'
+'.rk2-lmg{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:4px 18px}'
+'.rk2-lmh{font-size:12px;font-weight:700;color:#334155;margin:0 0 2px;display:flex;align-items:center;gap:6px}'
+'.rk2-lmh i{color:#0f766e;width:14px;text-align:center}'
+'.rk2-lm{display:flex;gap:8px;align-items:baseline;font-size:13px;padding:2px 0 2px 20px;color:#1e293b}'
+'.rk2-lm .t{margin-left:auto;color:#475569;font-size:12px;white-space:nowrap;font-weight:600}'
+'.rk2-amg{display:grid;grid-template-columns:repeat(auto-fill,minmax(175px,1fr));gap:3px 14px}'
+'.rk2-am{font-size:13px;color:#1e293b;padding:2px 0;display:flex;gap:7px;align-items:baseline}'
+'.rk2-am>i{color:#16a34a;font-size:11px}'
+'.rk2-hl{background:#fef08a;border-radius:2px}'
+'.rk2-nores{padding:24px;text-align:center;color:#64748b;font-size:14px;display:none}'
+'.rk2-none{color:#94a3b8;font-size:13.5px}'
+'@media(max-width:1100px){.rk2-glance{grid-template-columns:repeat(3,minmax(0,1fr))}}'
+'@media(max-width:600px){.rk2-glance{grid-template-columns:1fr 1fr}.rk2-bar .tools{margin-left:0;width:100%}.rk2-find{flex:1;width:auto}.rk2-bar h2{font-size:19px}}'
+'@media print{.rk2-strip,.rk2-bar .tools,.rk2-pen{display:none!important}.rk2-cols{column-width:300px}}'
+'</style>';

/* ---------------------------------------------------------------- order */
async function rkLeads(){
  if(RK.leads) return RK.leads;
  let m=Object.assign({},RK_LEADS_SNAP);
  try{ const r=await RKS().rpc('lead_counts'); if(!r.error&&Array.isArray(r.data)&&r.data.length){ m={}; r.data.forEach(function(x){ m[x.bu_id]=Number(x.q90)||0; }); } }catch(e){}
  RK.leads=m; return m;
}
function rkHasData(p){ const n=(RK.stats[p.id]||{}).n||{}; return !!(n.configurations||n.charges||n.amenities||n.locations); }
function rkOrdered(){
  const L=RK.leads||RK_LEADS_SNAP;
  return (RK.projects||[]).slice().sort(function(a,b){
    const ha=rkHasData(a)?1:0, hb=rkHasData(b)?1:0; if(ha!==hb) return hb-ha;
    const la=L[RK_BU[a.name]]||0, lb=L[RK_BU[b.name]]||0; if(la!==lb) return lb-la;
    return a.name.localeCompare(b.name); });
}

/* ---------------------------------------------------------------- the page */
VIEWS.reckoner=async function(v,seg){
  setCrumb(['Sales','Reckoner']);
  const s0=seg&&seg[0]||'', head=RK_CSS+RK2_CSS;
  try{
    if(!RK.projects){ v.innerHTML=head+'<div class="loader"><div class="spin"></div></div>'; await Promise.all([rkBase(),rkLeads()]); if(PAGE!=='reckoner') return; }
    const list=rkOrdered(); if(!list.length){ v.innerHTML=head+'<div class="rk2-wide rk2-none">No projects yet.</div>'; return; }
    let id=(s0==='p'&&seg[1])?seg[1]:(RK.cur||list[0].id);
    if(!list.some(function(p){ return p.id===id; })) id=list[0].id;
    RK.cur=id;
    const strip=rkStrip(list,id);
    if(!RK.proj[id]){ v.innerHTML=head+strip+'<div class="loader"><div class="spin"></div></div>'; await rkDetail(id); if(PAGE!=='reckoner'||RK.cur!==id) return; }
    v.innerHTML=head+strip+rkSheet(RK.proj[id]);
    if(RK.find) rkFindApply();
    setTimeout(function(){ list.slice(0,6).forEach(function(p){ if(!RK.proj[p.id]) rkDetail(p.id).catch(function(){}); }); },400);
  }catch(e){
    v.innerHTML=head+'<div class="card card-pad" style="font-size:13.5px;color:#b91c1c"><i class="fa-solid fa-triangle-exclamation"></i> Reckoner could not be shown: '+esc(String((e&&e.message)||e))+'. <a href="javascript:void(0)" onclick="rkReload()">Try again</a></div>';
    try{ console.error('reckoner',e); }catch(_e){}
  }
};
window.rkReload=function(){ RK.projects=null; RK.proj={}; RK.leads=null; renderPage(); };
window.rkPick=function(id){ RK.cur=id; navTo('reckoner/p/'+id); };
function rkStrip(list,id){
  const L=RK.leads||RK_LEADS_SNAP;
  return '<div class="rk2-strip">'+list.map(function(p){
    return '<button class="'+(p.id===id?'on':'')+(rkHasData(p)?'':' empty')+'" onclick="rkPick(\''+p.id+'\')" title="'+esc(p.name)+(RK_BU[p.name]!=null?' - '+(L[RK_BU[p.name]]||0)+' qualified leads in 90 days':'')+'">'+esc(p.name.replace(/^Dream /,''))+'</button>'; }).join('')+'</div>';
}

/* ---------------------------------------------------------------- find */
let RK_FT=null;
window.rkFindIn=function(v){ RK.find=v; clearTimeout(RK_FT); RK_FT=setTimeout(rkFindApply,120); };
function rkFindApply(){
  const q=String(RK.find||'').trim().toLowerCase(), root=document.querySelector('.rk2-body'); if(!root) return;
  root.querySelectorAll('.rk2-hl').forEach(function(m){ const p=m.parentNode; m.replaceWith(document.createTextNode(m.textContent)); p.normalize(); });
  const words=q.split(/\s+/).filter(Boolean); let any=false;
  root.querySelectorAll('[data-sec]').forEach(function(sec){
    const title=String(sec.getAttribute('data-sec')).toLowerCase(), its=Array.from(sec.querySelectorAll('[data-it]'));
    const hit=its.map(function(it){ return !words.length||words.every(function(w){ return it.textContent.toLowerCase().indexOf(w)!==-1; }); });
    const n=hit.filter(Boolean).length, byTitle=words.length&&!n&&words.every(function(w){ return title.indexOf(w)!==-1; });
    its.forEach(function(it,i){ const ok=hit[i]||byTitle; it.style.display=ok?'':'none'; if(hit[i]&&words.length) rkMark(it,words); });
    // a Nearby group whose places are all hidden goes too
    sec.querySelectorAll('[data-grp]').forEach(function(g){ g.style.display=Array.from(g.querySelectorAll('[data-it]')).some(function(x){ return x.style.display!=='none'; })?'':'none'; });
    const vis=n>0||byTitle; sec.style.display=vis?'':'none'; if(vis) any=true;
  });
  root.classList.toggle('finding',words.length>0);
  const g=root.querySelector('.rk2-glance'); if(g) g.style.display=words.length?'none':'';
  const nr=root.querySelector('.rk2-nores'); if(nr) nr.style.display=any?'none':'block';
}
function rkMark(el,words){
  const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT,null), nodes=[]; let n; while((n=walk.nextNode())) nodes.push(n);
  nodes.forEach(function(t){ const s=t.nodeValue, low=s.toLowerCase(); let hit=-1, len=0;
    words.forEach(function(w){ const i=low.indexOf(w); if(i!==-1&&(hit===-1||i<hit)){ hit=i; len=w.length; } });
    if(hit===-1) return; const sp=document.createElement('span'); sp.className='rk2-hl'; sp.textContent=s.slice(hit,hit+len);
    const after=t.splitText(hit); after.nodeValue=after.nodeValue.slice(len); t.parentNode.insertBefore(sp,after); });
}

/* ---------------------------------------------------------------- the project sheet */
function rkLock(r){ return r&&r.internal?'<i class="fa-solid fa-lock rk2-lock" title="Internal - do not tell the customer"></i>':''; }
function rkPen(tbl,r,pid){ return rkCanApprove()&&r&&r.id?'<button class="rk2-pen" title="Edit" onclick="event.stopPropagation();rkEdit(\''+tbl+'\',\''+r.id+'\',\''+pid+'\')"><i class="fa-solid fa-pen"></i></button>':''; }
function rkSecW(key,title,icon,inner){ if(!inner) return ''; return '<div class="rk2-sec" data-sec="'+esc(key)+'"><h3><i class="fa-solid '+icon+'"></i> '+title+'</h3>'+inner+'</div>'; }
function rkRow(a,b,note,r,tbl,pid){ return '<div class="rk2-row" data-it><span class="a">'+a+'</span><span class="b">'+b+rkLock(r)+(note?'<span class="n">'+note+'</span>':'')+'</span>'+(tbl?rkPen(tbl,r,pid):'')+'</div>'; }
function rkLi(html,r,tbl,pid,icon){ return '<div class="rk2-li" data-it><i class="fa-solid '+(icon||'fa-circle')+'" style="'+(icon?'':'font-size:5px;margin-top:7px')+'"></i><span style="flex:1">'+html+rkLock(r)+'</span>'+rkPen(tbl,r,pid)+'</div>'; }
// a short possession value for the fact box: "Handover Dec 2030", "October 2028" ...
const RK_MON=/(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s*\d{4}|\b20\d\d\b/i;
function rkPossShort(n){ n=String(n||''); if(!n) return '';
  const h=n.match(/handover\b[^;]*/i); if(h){ const m=h[0].match(RK_MON); if(m) return 'Handover '+m[0]; }
  const d=n.match(RK_MON); return d?d[0]:(n.length>28?n.slice(0,26)+'…':n); }
function rkMoney(c){ if(c.amount==null) return 'Ask Sales Manager'; if(c.unit==='percent') return rkNum(c.amount)+'%'; if(c.unit==='per_sqft') return rkInr(c.amount)+' / sq ft'; return Number(c.amount)>=1e5?rkCr(c.amount):rkInr(c.amount); }

function rkSheet(d){
  const p=d.p, id=p.id, live=function(rows){ return (rows||[]).filter(function(r){ return !r.archived&&r.vstatus!=='rejected'; }); };
  const cfg=live(d.cfg), chg=live(d.chg), notes=live(d.notes), am=live(d.am), lm=live(d.lm), loc=live(d.loc), bank=live(d.bank), off=live(d.off), plan=live(d.plan), docs=live(d.docs), units=d.units||[];
  const prices=chg.filter(function(c){ return c.kind==='unit_price'; }), others=chg.filter(function(c){ return c.kind!=='unit_price'; });
  const pub=prices.filter(function(c){ return !c.internal&&c.amount!=null&&c.unit==='lump_sum'; }).map(function(c){ return Number(c.amount); });
  const sizes=[]; cfg.forEach(function(c){ if(c.sba_min!=null) sizes.push(Number(c.sba_min)); if(c.sba_max!=null) sizes.push(Number(c.sba_max)); });
  const book=notes.find(function(n){ return n.kind==='booking_procedure'; });
  const range=function(a,f){ if(!a.length) return null; const lo=Math.min.apply(null,a), hi=Math.max.apply(null,a); return lo===hi?f(lo):f(lo)+' – '+f(hi); };
  // each box keeps to 2 + 1 lines so the row stays even; the whole text is in its tooltip
  const tile=function(k,v,s){ const tip=String((v||'')+(s?' - '+s:'')).replace(/<[^>]+>/g,''); return '<div class="rk2-g" title="'+tip+'"><div class="k">'+k+'</div><div class="v">'+(v||'<span class="rk2-none">—</span>')+'</div>'+(s?'<div class="s">'+s+'</div>':'')+'</div>'; };
  const ed=rkCanApprove();

  // name + location on the same line as Find and Print
  let h='<div class="rk2-body"><div class="rk2-bar"><h2>'+esc(p.name)+'</h2><span class="loc"><i class="fa-solid fa-location-dot" style="color:#0f766e"></i> '+(esc([p.locality,p.city].filter(Boolean).join(', '))||'Location not recorded')+'</span>'
    +(ed?'<button class="btn btn-sm" title="Edit project facts (status, possession, land, towers, units, RERA...)" onclick="rkEdit(\'projects\',\''+id+'\',\''+id+'\')"><i class="fa-solid fa-pen"></i> Edit facts</button>':'')
    +'<span class="tools"><input class="rk2-find" id="rkFind" type="search" placeholder="Find: parking, 3 BHK, school..." value="'+esc(RK.find)+'" oninput="rkFindIn(this.value)">'
    +'<button class="btn btn-sm" onclick="window.print()"><i class="fa-solid fa-print"></i> Print</button></span></div>';

  // the six things asked first
  h+='<div class="rk2-glance">'
    +tile('Price',range(pub,rkCr),pub.length&&prices.some(function(c){ return /onwards/i.test(c.note||''); })?'onwards':'')
    +tile('Configurations',esc(cfg.map(function(c){ return c.name; }).join(' · ')))
    +tile('Sizes',range(sizes,function(x){ return rkNum(x); })?range(sizes,function(x){ return rkNum(x); })+' sq ft':null,sizes.length?'super built-up':'')
    +tile('Possession',esc(p.status||(p.possession_date?fmtDate(p.possession_date):'')||rkPossShort(p.possession_note)),esc(p.possession_note||''))
    +tile('Booking',book?esc(book.body.replace(/^Booking amount\s*/i,'')):null)
    +tile('Project',esc([p.land_area,p.total_units!=null?rkNum(p.total_units)+' units':null].filter(Boolean).join(' · ')),esc([p.towers?p.towers.replace(/\s*\(.*$/,'')+' towers':null,p.height].filter(Boolean).join(' · ')))
    +'</div>';

  const cfgOf=function(cid){ return cfg.find(function(x){ return x.id===cid; }); };
  const sqft=function(s){ const m=String(s||'').match(/(\d[\d,.]*)\s*sq\s*ft/i); return m?m[1]+' sq ft':null; };
  const pen=function(tbl,r){ return '<td style="width:1%">'+rkPen(tbl,r,id)+'</td>'; };

  // 1. what each configuration is and costs - one line each, read straight across
  const custPrices=prices.filter(function(x){ return !x.internal; });
  let rows='';
  cfg.forEach(function(c){
    const ps=custPrices.filter(function(x){ return x.configuration_id===c.id; });
    const bits=[c.room_sizes?'Rooms '+c.room_sizes:null,c.facing?'Facing '+c.facing:null,[c.bathrooms!=null?rkNum(c.bathrooms)+' toilets':null,c.balconies!=null?rkNum(c.balconies)+' balconies':null].filter(Boolean).join(', ')||null,c.carpet?'Carpet '+rkNum(c.carpet)+' sq ft':null,c.built_up?'Built-up '+rkNum(c.built_up)+' sq ft':null,c.area_note||null,c.features||null].filter(Boolean);
    if(!ps.length) rows+='<tr data-it><td class="c">'+esc(c.name)+'</td><td class="z">'+(rkArea(c)||'')+'</td><td class="p"><span class="rk2-none" style="font-weight:400">Ask Sales Manager</span></td><td class="n"></td>'+pen('configurations',c)+'</tr>';
    ps.forEach(function(x,i){ rows+='<tr data-it><td class="c'+(i?' rep':'')+'">'+esc(c.name)+'</td><td class="z">'+esc(sqft(x.name)||rkArea(c)||'')+'</td><td class="p">'+esc(rkMoney(x))+'</td><td class="n">'+esc(x.note||'')+'</td>'+pen('charges',x)+'</tr>'; });
    if(bits.length) rows+='<tr class="d" data-it><td></td><td colspan="3">'+esc(bits.join(' · '))+'</td>'+pen('configurations',c)+'</tr>';
  });
  custPrices.filter(function(x){ return !x.configuration_id||!cfgOf(x.configuration_id); }).forEach(function(x){ rows+='<tr data-it><td class="c">'+esc(x.name)+'</td><td class="z">'+esc(sqft(x.name)||'')+'</td><td class="p">'+esc(rkMoney(x))+'</td><td class="n">'+esc(x.note||'')+'</td>'+pen('charges',x)+'</tr>'; });
  const extra=others.filter(function(x){ return !x.internal; });
  const tbl=rows?'<table class="rk2-t"><tr><th>Type</th><th>Size</th><th>Price</th><th>Note</th><th></th></tr>'+rows+'</table>':'';
  const ext=extra.length?'<div class="rk2-sub">Parking & other charges</div><div class="rk2-chips">'+extra.map(function(x){ return '<span data-it>'+esc(x.name)+' <b>'+esc(rkMoney(x))+'</b>'+(x.note?' <span style="color:#64748b;font-size:12px">('+esc(x.note)+')</span>':'')+rkPen('charges',x,id)+'</span>'; }).join('')+'</div>':'';
  const left=rkSecW('prices price cost size sizes configurations bhk rooms parking charges','Configurations & prices','fa-indian-rupee-sign',tbl+ext);

  // 2. beside it: booking, what is left, offers
  const avail=notes.filter(function(n){ return n.kind==='other'&&/availab/i.test(n.title||''); });
  window._rkInvRows=units.map(function(u){ const c=cfgOf(u.configuration_id); return Object.assign({},u,{configuration:c?c.name:''}); });
  let side=rkSecW('booking amount token bank loan','Booking & loans','fa-file-signature',notes.filter(function(n){ return n.kind==='booking_procedure'; }).map(function(n){ return rkLi(esc(n.body),n,'sales_notes',id); }).join('')
    +(bank.length?'<div class="rk2-sub">Bank loans from</div><div data-it style="font-size:13.5px;line-height:1.6">'+bank.map(function(b){ return '<span style="white-space:nowrap">'+esc(b.bank)+rkPen('bank_approvals',b,id)+'</span>'; }).join(' · ')+'</div>':''));
  side+=rkSecW('availability available units floors','Availability','fa-door-open',avail.map(function(n){ return rkLi(esc(n.body),n,'sales_notes',id); }).join('')
    +units.map(function(u){ const c=cfgOf(u.configuration_id); return rkLi('<b>Unit '+esc(u.unit_no)+(u.tower?', '+esc(u.tower):'')+'</b> '+esc([u.floor?u.floor+' floor':null,u.area?rkNum(u.area)+' sq ft':null,c?c.name:null].filter(Boolean).join(' · '))+(u.quoted_price?' - <b>'+esc(rkCr(u.quoted_price))+'</b>':'')+(u.note?' <span style="color:#64748b">('+esc(u.note)+')</span>':''),u,'units',id); }).join(''));
  side+=rkSecW('offers offer discount','Offers','fa-tag',off.map(function(o){ return rkLi('<b>'+esc(o.title)+'</b>'+(o.details?' - '+esc(o.details):'')+(o.valid_until?' <span style="color:#64748b">(until '+esc(fmtDate(o.valid_until))+')</span>':'<br><span class="rk2-warnsm"><i class="fa-solid fa-triangle-exclamation"></i> No end date - confirm before offering</span>'),o,'offers',id,'fa-gift'); }).join(''));
  // two stacks side by side, each closing up on its own (no gaps): money and place on the left, the rest on the right

  // 3. where it is, how to sell it, what staff must know
  let C='', CL=left, CR=side;
  CL+=rkSecW('location address directions map','Location','fa-location-dot',loc.map(function(l){
    const addr=[l.address,l.pin&&String(l.address||'').indexOf(l.pin)===-1?l.pin:null].filter(Boolean).join(' - ');
    const map=l.maps_url||(l.lat&&l.lng?'https://www.google.com/maps?q='+l.lat+','+l.lng:'https://www.google.com/maps/search/'+encodeURIComponent(addr));
    return '<div data-it style="font-size:13.5px;line-height:1.5;padding:2px 0"><b>'+esc(addr)+'</b>'+rkCopyBtn(addr)+rkPen('locations',l,id)
      +(l.directions?'<div style="color:#475569;margin-top:2px">'+esc(l.directions)+'</div>':'')
      +'<a href="'+esc(map)+'" target="_blank" rel="noopener" style="font-size:12.5px"><i class="fa-solid fa-map-location-dot"></i> Google Maps</a></div>'; }).join(''));
  const pitch=notes.filter(function(n){ return ['usp','selling_point','differentiator','pitch','target_customer'].indexOf(n.kind)!==-1&&!n.internal; });
  CL+=rkSecW('selling points usp pitch why','Selling points','fa-star',pitch.map(function(n){ return rkLi((n.title?'<b>'+esc(n.title)+'</b> ':'')+'<span style="white-space:pre-wrap">'+esc(n.body)+'</span>',n,'sales_notes',id,'fa-check'); }).join(''));
  // internal rates and notes live only here, never among the customer prices
  const inl=notes.filter(function(n){ return n.internal||['guideline','do_not_promise','faq'].indexOf(n.kind)!==-1; });
  const intc=chg.filter(function(x){ return x.internal; });
  if(inl.length||intc.length) CR+='<div class="rk2-sec rk2-int" data-sec="internal staff notes guideline base rate"><h3 style="color:#6d28d9"><i class="fa-solid fa-lock"></i> For staff only - do not quote</h3>'
    +intc.map(function(x){ return rkLi('<b>'+esc(x.name)+(x.configuration_id&&cfgOf(x.configuration_id)&&x.name.indexOf(cfgOf(x.configuration_id).name)===-1?' ('+esc(cfgOf(x.configuration_id).name)+')':'')+':</b> '+esc(rkMoney(x))+(x.note?' <span style="color:#64748b">- '+esc(x.note)+'</span>':''),x,'charges',id); }).join('')
    +inl.map(function(n){ return rkLi((n.title?'<b>'+esc(n.title)+':</b> ':'')+esc(n.body),n,'sales_notes',id); }).join('')+'</div>';
  CR+=rkSecW('payment plan','Payment plan','fa-list-ol',plan.map(function(s){ return rkRow(esc(s.stage),esc([s.percent!=null?rkNum(s.percent)+'%':null,s.amount!=null?rkInr(s.amount):null].filter(Boolean).join(' · ')),esc(s.note||''),s,'payment_plans',id); }).join(''));
  CR+=rkSecW('documents brochure floor plan cost sheet','Documents','fa-folder-open',docs.map(function(x){ return rkLi((x.s3_key?'<a href="javascript:void(0)" onclick="rkOpenDoc(\''+id+'\',\''+x.id+'\')">'+esc(x.title)+'</a>':esc(x.title))+' <span style="color:#64748b;font-size:12px">'+esc(x.category)+'</span>',x,'documents',id,'fa-file'); }).join(''));
  C=CL+CR; h+='<div class="rk2-main">'+(CL?'<div>'+CL+'</div>':'')+(CR?'<div>'+CR+'</div>':'')+'</div>';

  // Nearby: one small list per kind of place, nearest first
  const g={}; lm.forEach(function(a){ (g[a.category||'Landmark']=g[a.category||'Landmark']||[]).push(a); });
  const order=(RK.lists.landmark||[]).concat(Object.keys(g)).filter(function(k,i,a){ return g[k]&&a.indexOf(k)===i; });
  if(order.length) h+='<div class="rk2-wide" data-sec="nearby schools hospitals metro airport station shopping dining"><h3><i class="fa-solid fa-signs-post"></i> Nearby</h3><div class="rk2-lmg">'+order.map(function(k){
    const items=g[k].slice().sort(function(a,b){ return (a.travel_min==null?1e9:a.travel_min)-(b.travel_min==null?1e9:b.travel_min); });
    return '<div data-grp><div class="rk2-lmh"><i class="fa-solid '+(RK_LM_ICON[k]||'fa-location-dot')+'"></i>'+esc(k)+'</div>'+items.map(function(a,i){
      const t=[a.travel_min!=null?rkNum(a.travel_min)+' min':null,a.distance_km!=null?rkNum(a.distance_km)+' km':null].filter(Boolean).join(' · ')||a.travel_note||'';
      return '<div class="rk2-lm'+(i>=3?' x':'')+'" data-it><span>'+esc(a.name)+'</span><span class="t">'+esc(t)+'</span>'+rkPen('landmarks',a,id)+'</div>'; }).join('')
      // 3 nearest of each kind; the rest one click away
      +(items.length>3?'<a class="rk2-more" onclick="this.parentNode.classList.add(\'open\')">+'+(items.length-3)+' more</a>':'')+'</div>'; }).join('')+'</div></div>';
  // Amenities: a tidy grid of ticks
  if(am.length) h+='<div class="rk2-wide" data-sec="amenities amenity facilities club"><h3><i class="fa-solid fa-person-swimming"></i> Amenities</h3><div class="rk2-amg">'+am.map(function(a){
    return '<div class="rk2-am" data-it><i class="fa-solid fa-check"></i><span>'+esc(a.name)+(a.status?' <span style="color:#64748b">('+esc(a.status)+')</span>':'')+'</span>'+rkPen('amenities',a,id)+'</div>'; }).join('')+'</div></div>';

  if(!C&&!order.length&&!am.length) h+='<div class="rk2-wide rk2-none">Nothing has been recorded for '+esc(p.name)+' yet.</div>';
  return h+'<div class="rk2-nores">Nothing on this project matches "'+esc(RK.find)+'".</div></div>';
}
