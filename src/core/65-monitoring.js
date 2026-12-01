/* =============================================================================================
   MONITORING - CAMPAIGN ANALYTICS (30 Nov 2026, Ayush: "Remove everything stick to one module. Campaign Analytics
   from now on - whichever feature is used, where things are clicked - Heatmap, Analysis ... I wanna see if users are
   using my module, if not everyone then who is").
   One page, the Administrator (Ayush) only - canMonitor(); the database refuses everyone else (acc.mon_is_admin):
     1. People   - everyone who has Campaign Analytics in their menu: using it, not using it, never used it
     2. Features - every tracked feature by tab: used / rarely / never
     3. Heatmap  - the real Campaign Analytics tab, with where people clicked drawn over it, and the most-clicked list
     4. Analysis - daily trend, day x hour, tabs, and plain findings from the data
   Data: acc.mon_usage_hourly (summary of erp_usage_events, every hour) and the click positions in erp_usage_events
   (feature campaigns.click_map.record_click_position - see 66-monitoring-tracking.js). Your own use is left out unless
   ticked. Nothing is invented: what has no data says so.
   ============================================================================================= */
const MON_ADMIN='ayushruia1@gmail.com';
function canMonitor(){ return String((state&&state.email)||'').toLowerCase()===MON_ADMIN; }
const MON_CLICK='campaigns.click_map.record_click_position';
const MON_TABS=[['overview','Campaigns','campaigns'],['ads','Ads','ads'],['audience','Audience','audience'],['checklist','Checklist','checklist'],['analytics','Analytics','analytics'],['sources','Sources','sources']];
let MON={preset:'30',from:null,to:null,mine:false,data:null,err:null,pf:'all',heatTab:'overview',clicks:null,clicksKey:'',charts:{}};

function monIstToday(){ return new Date(Date.now()+330*6e4).toISOString().slice(0,10); }
function monAdd(d,n){ const t=new Date(d+'T00:00:00Z'); t.setUTCDate(t.getUTCDate()+n); return t.toISOString().slice(0,10); }
function monN(n){ return Number(n||0).toLocaleString('en-IN'); }
function monPct(a,b){ return b?Math.round(a/b*100)+'%':'—'; }
function monDur(ms){ ms=Number(ms)||0; if(!ms) return '—'; const s=Math.round(ms/1000); if(s<60) return s+'s'; const m=Math.floor(s/60); if(m<60) return m+'m '+(s%60)+'s'; return Math.floor(m/60)+'h '+(m%60)+'m'; }
function monShortD(d){ return d?new Date(d+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}):'—'; }
function monHum(k){ const x=String(k||'').split('.').pop().replace(/_/g,' '); return x.charAt(0).toUpperCase()+x.slice(1); }
function monName(e){ return typeof nameOf==='function'?nameOf(e):e; }
async function monPaged(mk){ const out=[]; for(let f=0;;f+=1000){ const q=await mk().range(f,f+999); if(q.error) throw q.error; out.push.apply(out,q.data||[]); if(!q.data||q.data.length<1000) return out; } }
const MON_PRESETS=[['7','Last 7 days'],['30','Last 30 days'],['90','Last 90 days'],['month','This month'],['prev','Last month'],['custom','Custom']];
function monRange(){ const t=monIstToday(), p=MON.preset;
  if(p==='month') return {s:t.slice(0,8)+'01',e:t};
  if(p==='prev'){ const f=monAdd(t.slice(0,8)+'01',-1); return {s:f.slice(0,8)+'01',e:f}; }
  if(p==='custom'&&MON.from&&MON.to) return {s:MON.from,e:MON.to};
  const n=+p||30; return {s:monAdd(t,-(n-1)),e:t}; }

// the screen-open keys of Campaign Analytics (from the recorder's own map) = a visit
function monVisitKeys(){ const s=new Set(); try{ Object.keys(USAGE_VIEWS).forEach(k=>{ if(k.indexOf('campaigns/')===0){ const v=USAGE_VIEWS[k]; (Array.isArray(v)?v:[v]).forEach(x=>s.add(x)); } }); }catch(_e){} return s; }
// which tab an event belongs to: the tab it happened on (sub-tab), else the key's own tab part
function monTabOf(r){ const lab=String(r.subtab||'').split(' · ')[0]; const t=MON_TABS.find(x=>x[1]===lab); if(t) return t[0];
  const seg=String(r.feature_key).split('.')[1]; const t2=MON_TABS.find(x=>x[2]===seg); return t2?t2[0]:null; }
function monTabLabel(id){ const t=MON_TABS.find(x=>x[0]===id); return t?t[1]:'Other'; }

/* ---------------------------------------------------------------- data */
async function monLoad(){
  MON.err=null;
  try{
    try{ await getPeople(); }catch(_e){}   // names for nameOf
    const [rows,users,perm]=await Promise.all([
      monPaged(()=>sb.schema('acc').from('mon_usage_hourly').select('hr,user_email,department,feature_key,subtab,action,n,active_ms').eq('module_id','campaigns').order('hr').order('user_email').order('feature_key').order('subtab').order('action')),
      sb.schema('adm').from('users').select('email,full_name,modules,department'),
      sb.schema('adm').from('user_permissions').select('email,super_admin')]);
    if(users.error) throw users.error;
    const vk=monVisitKeys();
    rows.forEach(r=>{ const d=new Date(Date.parse(r.hr)+330*6e4); r.d=d.toISOString().slice(0,10); r.h=d.getUTCHours(); r.wd=(d.getUTCDay()+6)%7; r.u=String(r.user_email).toLowerCase(); r.ms=Number(r.active_ms)||0;
      r.click=r.feature_key===MON_CLICK; r.visit=!r.click&&vk.has(r.feature_key); r.tab=monTabOf(r); });
    const sup=new Set(((perm&&perm.data)||[]).filter(p=>p.super_admin).map(p=>String(p.email).toLowerCase()));
    // who has Campaign Analytics in their menu - the same rule the menu uses (06-nav.js allowedSet / expandModules)
    const people=(users.data||[]).map(u=>{ const e=String(u.email||'').toLowerCase(); let has=sup.has(e);
      if(!has){ const m=u.modules; if(m==null) has=(typeof DEFAULT_MODULES!=='undefined'&&DEFAULT_MODULES.indexOf('campaigns')>-1);
        else if(Array.isArray(m)&&m.length) has=expandModules(new Set(m)).has('campaigns'); }
      const dep=Array.isArray(u.department)?u.department.join(', '):(u.department||'');
      return {e:e,name:u.full_name||monName(e),dept:dep,access:has,sup:sup.has(e)}; }).filter(p=>p.e);
    MON.data={rows:rows,people:people,first:rows.length?rows[0].d:null,at:Date.now()};
  }catch(e){ MON.err=e; MON.data=null; }
}
function monRows(r,f){ return MON.data.rows.filter(x=>x.d>=r.s&&x.d<=r.e&&(MON.mine||x.u!==MON_ADMIN)&&(!f||f(x))); }

/* ---------------------------------------------------------------- page */
const MON_CSS='<style>'
+'.mon-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 14px}'
+'.mon-seg{display:inline-flex;background:#f1f5f9;border-radius:10px;padding:3px;gap:2px;flex-wrap:wrap}.mon-seg button{border:0;background:transparent;border-radius:8px;padding:6px 12px;font:inherit;font-size:12.5px;font-weight:600;color:#475569;cursor:pointer;white-space:nowrap}.mon-seg button.on{background:#fff;color:#0f172a;box-shadow:0 1px 3px rgba(15,23,42,.12)}'
+'.mon-k{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin:0 0 16px}.mon-c{background:#fff;border:1px solid var(--line);border-radius:12px;padding:13px 15px}.mon-c .l{font-size:12px;color:var(--slate);font-weight:600}.mon-c .v{font-size:24px;font-weight:800;margin-top:4px}.mon-c .s{font-size:11.5px;color:var(--slate);margin-top:2px}'
+'.mon-card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px;margin:0 0 16px}.mon-h{font-weight:800;font-size:15px;margin:0 0 4px}.mon-sub{font-size:12.5px;color:var(--slate);margin:0 0 12px}'
+'.mon-t{width:100%;border-collapse:collapse;font-size:13px}.mon-t th{background:#f8fafc;font-size:11px;text-transform:uppercase;letter-spacing:.3px;color:var(--slate);padding:8px 10px;text-align:left;border-bottom:1px solid var(--line);white-space:nowrap}.mon-t td{padding:8px 10px;border-bottom:1px solid #f1f5f9;vertical-align:middle}.mon-t .n{text-align:right;font-variant-numeric:tabular-nums}'
+'.mon-st{display:inline-block;font-size:11px;font-weight:700;padding:2px 9px;border-radius:20px;white-space:nowrap}.mon-st.u{background:#dcfce7;color:#166534}.mon-st.r{background:#fef3c7;color:#92400e}.mon-st.x{background:#fee2e2;color:#991b1b}.mon-st.g{background:#f1f5f9;color:#475569}'
+'.mon-grp td{background:#f8fafc;font-weight:800;font-size:12px;color:#334155}'
+'.mon-hm{border-collapse:separate;border-spacing:2px;font-size:11px}.mon-hm td{min-width:24px;height:22px;text-align:center;border-radius:4px}.mon-hm td.lb{text-align:left;font-weight:600;color:#334155;padding-right:8px;min-width:0}.mon-hm th{font-weight:600;color:var(--slate);font-size:10.5px}'
+'.mon-heat{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:14px}.mon-frame{position:relative;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:#f8fafc}.mon-frame iframe{width:100%;height:760px;border:0;display:block}'
+'.mon-f{font-size:13px;padding:8px 0;border-bottom:1px solid #f1f5f9;display:flex;gap:8px}.mon-f b{flex:none}'
+'.mon-note{font-size:12px;color:var(--slate);line-height:1.55;margin:8px 0 0}'
+'@media(max-width:1000px){.mon-k{grid-template-columns:repeat(2,minmax(0,1fr))}.mon-heat{grid-template-columns:1fr}}'
+'</style>';
VIEWS.monitoring=async function(v){
  if(!canMonitor()) return noAccess(v);
  setCrumb(['Administration','Monitoring']);
  Object.values(MON.charts).forEach(c=>{ try{ c.destroy(); }catch(_e){} }); MON.charts={};
  v.innerHTML=MON_CSS+mHead('fa-wave-square','#7c3aed','Monitoring · Campaign Analytics')+'<div id="monBody"><div class="loader"><div class="spin"></div></div></div>';
  if(!MON.data||Date.now()-MON.data.at>10*60*1000) await monLoad();
  if(PAGE!=='monitoring') return; monPaint();
};
window.monSet=function(k,v){ MON[k]=v; if(k==='preset'||k==='mine') MON.clicks=null; monPaint(); };
function monPaint(){
  const b=$('monBody'); if(!b) return;
  Object.values(MON.charts).forEach(c=>{ try{ c.destroy(); }catch(_e){} }); MON.charts={};
  if(!MON.data){ b.innerHTML='<div class="card card-pad" style="color:#b91c1c">Could not load: '+esc(String((MON.err&&MON.err.message)||MON.err||''))+'</div>'; return; }
  const r=monRange();
  let h='<div class="mon-bar"><div class="mon-seg">'+MON_PRESETS.map(x=>'<button class="'+(MON.preset===x[0]?'on':'')+'" onclick="monSet(\'preset\',\''+x[0]+'\')">'+x[1]+'</button>').join('')+'</div>'
    +(MON.preset==='custom'?'<input type="date" id="monF" value="'+esc(MON.from||'')+'" max="'+monIstToday()+'" style="height:34px"><input type="date" id="monT" value="'+esc(MON.to||'')+'" max="'+monIstToday()+'" style="height:34px"><button class="btn" style="height:34px" onclick="MON.from=$(\'monF\').value;MON.to=$(\'monT\').value;MON.clicks=null;if(MON.from&&MON.to&&MON.from<=MON.to)monPaint();else toast(\'Choose From and To\',\'warn\')">Apply</button>':'')
    +'<span style="font-size:12.5px;color:var(--slate)">'+esc(monShortD(r.s))+' – '+esc(monShortD(r.e))+'</span>'
    +'<label style="font-size:12.5px;display:inline-flex;gap:6px;align-items:center;margin-left:auto"><input type="checkbox"'+(MON.mine?' checked':'')+' onchange="monSet(\'mine\',this.checked)"> Include my own use</label>'
    +'<button class="btn" style="height:34px" onclick="MON.data=null;MON.clicks=null;renderPage()"><i class="fa-solid fa-rotate"></i> Reload</button></div>';
  h+=monCardsHtml(r)+monPeopleHtml(r)+monFeaturesHtml(r)+monHeatHtml(r)+monAnalysisHtml(r);
  b.innerHTML=h;
  monTrendDraw(r); monHeatLoad(r);
}

/* ---------------------------------------------------------------- 1. cards */
function monPerPerson(r){ const m={}; monRows(r).forEach(x=>{ const o=m[x.u]=m[x.u]||{visits:0,actions:0,clicks:0,ms:0,days:new Set(),last:'',tabs:{}};
  if(x.click) o.clicks+=x.n; else if(x.visit){ o.visits+=x.n; o.ms+=x.ms; } else o.actions+=x.n;
  o.days.add(x.d); if(x.d>o.last) o.last=x.d; if(x.tab&&!x.click) o.tabs[x.tab]=(o.tabs[x.tab]||0)+x.n; }); return m; }
function monCardsHtml(r){
  const pp=MON.data.people.filter(p=>p.access&&(MON.mine||p.e!==MON_ADMIN)), per=monPerPerson(r);
  const using=pp.filter(p=>per[p.e]), notUsing=pp.length-using.length;
  const all=monRows(r), visits=all.filter(x=>x.visit).reduce((a,x)=>a+x.n,0), acts=all.filter(x=>!x.visit&&!x.click).reduce((a,x)=>a+x.n,0);
  const outsiders=Object.keys(per).filter(e=>!pp.some(p=>p.e===e)).length;
  const c=(l,v,s)=>'<div class="mon-c"><div class="l">'+l+'</div><div class="v">'+v+'</div><div class="s">'+(s||'&nbsp;')+'</div></div>';
  return '<div class="mon-k">'+c('People with access',monN(pp.length),'have Campaign Analytics in their menu')
    +c('Using it',monN(using.length),monPct(using.length,pp.length)+' of them, in this period'+(outsiders?' (+'+outsiders+' without access)':''))
    +c('Not using it',monN(notUsing),'<span style="color:'+(notUsing?'#b91c1c':'inherit')+'">'+monPct(notUsing,pp.length)+' never opened it in this period</span>')
    +c('Visits',monN(visits),visits&&using.length?(Math.round(visits/using.length*10)/10)+' per person using it':'')
    +c('Actions',monN(acts),'filters, tabs, rows, previews, downloads')+'</div>'; }

/* ---------------------------------------------------------------- 2. people */
function monPeopleHtml(r){
  const pp=MON.data.people.filter(p=>p.access&&(MON.mine||p.e!==MON_ADMIN)), per=monPerPerson(r);
  const ever={}; MON.data.rows.forEach(x=>{ if(!x.click&&(MON.mine||x.u!==MON_ADMIN)&&(!ever[x.u]||x.d>ever[x.u])) ever[x.u]=x.d; });
  const list=pp.map(p=>({p:p,s:per[p.e],ever:ever[p.e]})).sort((a,b)=>((b.s?b.s.visits+b.s.actions:0)-(a.s?a.s.visits+a.s.actions:0))||a.p.name.localeCompare(b.p.name));
  const f=MON.pf, shown=list.filter(x=>f==='all'||(f==='using'?!!x.s:!x.s));
  const nU=list.filter(x=>x.s).length;
  return '<div class="mon-card"><div class="mon-h">Who is using Campaign Analytics</div><div class="mon-sub">Everyone who has it in their menu. Not using = did not open it in this period.</div>'
    +'<div class="mon-bar"><div class="mon-seg">'+[['all','Everyone ('+list.length+')'],['using','Using ('+nU+')'],['not','Not using ('+(list.length-nU)+')']].map(x=>'<button class="'+(f===x[0]?'on':'')+'" onclick="monSet(\'pf\',\''+x[0]+'\')">'+x[1]+'</button>').join('')+'</div></div>'
    +'<div style="overflow-x:auto"><table class="mon-t"><thead><tr><th>Person</th><th>Department</th><th>Status</th><th class="n">Visits</th><th class="n">Actions</th><th class="n">Clicks</th><th class="n">Days used</th><th class="n">Time</th><th>Most used tab</th><th>Last used</th></tr></thead><tbody>'
    +shown.map(x=>{ const s=x.s, top=s?Object.keys(s.tabs).sort((a,b)=>s.tabs[b]-s.tabs[a])[0]:null;
      const st=s?'<span class="mon-st u">Using</span>':x.ever?'<span class="mon-st r">Not in this period</span>':'<span class="mon-st x">Never used</span>';
      return '<tr><td><b style="font-weight:600">'+esc(x.p.name)+'</b><div style="font-size:11.5px;color:var(--slate)">'+esc(x.p.e)+'</div></td><td>'+esc(x.p.dept||'—')+'</td><td>'+st+'</td>'
        +'<td class="n">'+(s?monN(s.visits):'—')+'</td><td class="n">'+(s?monN(s.actions):'—')+'</td><td class="n">'+(s?monN(s.clicks):'—')+'</td><td class="n">'+(s?s.days.size:'—')+'</td><td class="n">'+(s?monDur(s.ms):'—')+'</td>'
        +'<td>'+(top?esc(monTabLabel(top)):'—')+'</td><td>'+(s?esc(monShortD(s.last)):x.ever?esc(monShortD(x.ever)):'—')+'</td></tr>'; }).join('')
    +'</tbody></table></div><div class="mon-note">Never used = no use recorded since Campaign Analytics tracking began ('+esc(monShortD(MON.data.first))+'). Time = how long the page was open: up to 30 minutes a visit before 30 Nov, active time only from 30 Nov.</div></div>'; }

/* ---------------------------------------------------------------- 3. features */
function monFeaturesHtml(r){
  const plan=(typeof MON_PLAN!=='undefined'&&MON_PLAN.campaigns)?MON_PLAN.campaigns.tabs:[];
  const st={}; monRows(r,x=>!x.click).forEach(x=>{ const o=st[x.feature_key]=st[x.feature_key]||{n:0,p:new Set(),last:''}; o.n+=x.n; o.p.add(x.u); if(x.d>o.last) o.last=x.d; });
  const seen=new Set(); let h='';
  const row=(k,label)=>{ seen.add(k); const o=st[k]; const s=!o?'<span class="mon-st x">Never used</span>':o.n<3?'<span class="mon-st r">Rarely used</span>':'<span class="mon-st u">Used</span>';
    return '<tr><td>'+esc(label||monHum(k))+'</td><td>'+s+'</td><td class="n">'+(o?monN(o.n):0)+'</td><td class="n">'+(o?o.p.size:0)+'</td><td>'+(o?esc(monShortD(o.last)):'—')+'</td></tr>'; };
  plan.forEach(t=>{ h+='<tr class="mon-grp"><td colspan="5">'+esc(t.label)+' tab</td></tr>'+row(t.view_key,'Opened the '+t.label+' tab')+(t.features||[]).map(k=>row(k)).join(''); });
  const vk=monVisitKeys(); h='<tr class="mon-grp"><td colspan="5">Page</td></tr>'+[...vk].filter(k=>st[k]).map(k=>row(k,'Opened Campaign Analytics ('+monHum(k)+')')).join('')+h;
  const other=Object.keys(st).filter(k=>!seen.has(k)).sort((a,b)=>st[b].n-st[a].n);
  if(other.length) h+='<tr class="mon-grp"><td colspan="5">Older features (from before the page was rebuilt)</td></tr>'+other.map(k=>row(k)).join('');
  const all=plan.reduce((a,t)=>a+1+(t.features||[]).length,0), used=plan.reduce((a,t)=>a+[t.view_key].concat(t.features||[]).filter(k=>st[k]).length,0);
  return '<div class="mon-card"><div class="mon-h">Which features are used</div><div class="mon-sub">'+used+' of '+all+' features of today\'s page used in this period. Rarely used = fewer than 3 times.</div>'
    +'<div style="overflow-x:auto;max-height:520px"><table class="mon-t"><thead><tr><th>Feature</th><th>Status</th><th class="n">Uses</th><th class="n">People</th><th>Last used</th></tr></thead><tbody>'+h+'</tbody></table></div>'
    +'<div class="mon-note">Each tab\'s buttons, filters, rows and previews are counted from 30 Nov 2026 (when this tracking goes live); before that only page opens and a few older features were recorded.</div></div>'; }

/* ---------------------------------------------------------------- 4. click heatmap over the real page */
function monHeatHtml(r){
  return '<div class="mon-card"><div class="mon-h">Where people click</div><div class="mon-sub">The real Campaign Analytics page, with every click in this period drawn on it - the redder, the more clicks. Pick a tab.</div>'
    +'<div class="mon-bar"><div class="mon-seg">'+MON_TABS.map(t=>'<button class="'+(MON.heatTab===t[0]?'on':'')+'" onclick="monSet(\'heatTab\',\''+t[0]+'\')">'+t[1]+'</button>').join('')+'</div><span id="monHeatInfo" style="font-size:12.5px;color:var(--slate)"></span></div>'
    +'<div class="mon-heat"><div class="mon-frame"><iframe id="monFrame" src="campaigns.html?monpreview=1"></iframe></div><div><div style="font-weight:700;font-size:13px;margin-bottom:6px">Most clicked on this tab</div><div id="monTop" class="mon-note">Loading…</div></div></div>'
    +'<div class="mon-note">Positions are scaled to the width of each person\'s screen. Clicks are recorded from 30 Nov 2026, once this tracking is live - nothing before that.</div></div>'; }
async function monHeatLoad(r){
  const key=r.s+'|'+r.e+'|'+MON.mine;
  if(MON.clicksKey!==key||!MON.clicks){
    try{ MON.clicks=await monPaged(()=>{ let q=sb.from('erp_usage_events').select('user_email,occurred_at,meta').eq('feature_key',MON_CLICK).gte('occurred_at',r.s+'T00:00:00+05:30').lt('occurred_at',monAdd(r.e,1)+'T00:00:00+05:30').order('occurred_at');
      if(!MON.mine) q=q.neq('user_email',MON_ADMIN); return q; }); MON.clicksKey=key; }
    catch(e){ MON.clicks=[]; }
  }
  const cl=(MON.clicks||[]).filter(c=>c.meta&&(c.meta.tab||'overview')===MON.heatTab);
  const top={}; cl.forEach(c=>{ const k=(c.meta.label||'?')+'||'+(c.meta.kind||''); const o=top[k]=top[k]||{n:0,p:new Set()}; o.n++; o.p.add(String(c.user_email).toLowerCase()); });
  const tk=Object.keys(top).sort((a,b)=>top[b].n-top[a].n).slice(0,25), t=$('monTop');
  if(t) t.innerHTML=cl.length?'<table class="mon-t"><tbody>'+tk.map(k=>{ const p=k.split('||'); return '<tr><td>'+esc(p[0])+'<div style="font-size:11px;color:var(--slate)">'+esc(p[1])+' · '+top[k].p.size+' '+(top[k].p.size===1?'person':'people')+'</div></td><td class="n"><b>'+top[k].n+'</b></td></tr>'; }).join('')+'</tbody></table>'
    :'No clicks recorded on the '+esc(monTabLabel(MON.heatTab))+' tab in this period.';
  const info=$('monHeatInfo'); if(info) info.textContent=cl.length?monN(cl.length)+' clicks on '+monTabLabel(MON.heatTab):'';
  const fr=$('monFrame'); if(!fr) return;
  const draw=function(){ try{
    const w=fr.contentWindow, d=fr.contentDocument; if(!w||!d) return;
    if(typeof w.caTab!=='function'||!d.getElementById('caTabs')) return setTimeout(draw,600);
    // keep the person's own remembered tab: the preview switches tabs, then puts it back
    let keep=null; try{ keep=localStorage.getItem('caWhere'); }catch(_e){}
    let cur=null; try{ cur=w.eval('typeof CA_TAB!=="undefined"?CA_TAB:null'); }catch(_e){}   // CA_TAB is a page variable, not on window
    if(cur!==MON.heatTab){ w.caTab(MON.heatTab); try{ if(keep!=null) localStorage.setItem('caWhere',keep); }catch(_e){} return setTimeout(draw,1200); }
    const v=d.getElementById('view'); if(!v) return;
    /* SAME LAYOUT AS THE CLICKS: the page reflows with width, so the preview is drawn at the screen width most clicks were
       made at (the median), then scaled down to fit this box - otherwise a click on one button lands on another. */
    const ws=cl.map(c=>+c.meta.w||0).filter(Boolean).sort((p,q)=>p-q), target=ws.length?ws[Math.floor(ws.length/2)]:1100;
    const box=fr.parentElement.clientWidth, chrome=fr.offsetWidth-v.clientWidth, want=Math.max(box,target+chrome);
    if(Math.abs(fr.offsetWidth-want)>4){ const sc=box/want; fr.style.width=want+'px'; fr.style.height=Math.round(760/sc)+'px'; fr.style.transform='scale('+sc+')'; fr.style.transformOrigin='0 0'; fr.parentElement.style.height='760px'; return setTimeout(draw,900); }
    v.style.position='relative'; let cv=d.getElementById('monHeatCv'); if(cv) cv.remove();
    cv=d.createElement('canvas'); cv.id='monHeatCv'; const W=v.clientWidth, H=Math.max(v.scrollHeight,600);
    cv.width=W; cv.height=H; cv.style.cssText='position:absolute;left:0;top:0;width:'+W+'px;height:'+H+'px;pointer-events:none;z-index:50';
    v.appendChild(cv); const g=cv.getContext('2d');
    // density: soft dots added up, then coloured blue -> yellow -> red
    const acc=d.createElement('canvas'); acc.width=W; acc.height=H; const a=acc.getContext('2d');
    cl.forEach(c=>{ const x=(+c.meta.x||0)*W, y=+c.meta.y||0; const gr=a.createRadialGradient(x,y,0,x,y,26); gr.addColorStop(0,'rgba(0,0,0,0.35)'); gr.addColorStop(1,'rgba(0,0,0,0)'); a.fillStyle=gr; a.fillRect(x-26,y-26,52,52); });
    if(!cl.length) return;
    const img=a.getImageData(0,0,W,H), px=img.data;
    for(let i=0;i<px.length;i+=4){ const al=px[i+3]/255; if(!al) continue; const t2=Math.min(1,al*1.4);
      const rr=t2<.5?Math.round(255*t2*2):255, gg=t2<.5?Math.round(160+95*t2*2):Math.round(255*(1-t2)*2), bb=t2<.5?Math.round(255*(1-t2*2)):0;
      px[i]=rr; px[i+1]=gg; px[i+2]=bb; px[i+3]=Math.round(Math.min(.8,.25+t2*.6)*255); }
    g.putImageData(img,0,0);
  }catch(e){ console.warn('heatmap',e); } };
  if(fr.contentDocument&&fr.contentDocument.readyState==='complete'&&fr.contentWindow.caTab) draw(); else fr.onload=function(){ setTimeout(draw,1500); };
}

/* ---------------------------------------------------------------- 5. analysis */
function monAnalysisHtml(r){
  const pp=MON.data.people.filter(p=>p.access&&(MON.mine||p.e!==MON_ADMIN)), per=monPerPerson(r), rows=monRows(r);
  const tabs={}; rows.forEach(x=>{ if(x.click||!x.tab) return; const o=tabs[x.tab]=tabs[x.tab]||{n:0,p:new Set()}; o.n+=x.n; o.p.add(x.u); });
  const tabList=MON_TABS.map(t=>({t:t,o:tabs[t[0]]})), maxT=Math.max(1,...tabList.map(x=>x.o?x.o.n:0));
  const g=Array.from({length:7},()=>Array(24).fill(0)); rows.forEach(x=>{ if(!x.click) g[x.wd][x.h]+=x.n; }); const mx=Math.max(1,...g.map(a=>Math.max(...a)));
  const sh=n=>!n?'#f8fafc':['#dbeafe','#93c5fd','#3b82f6','#1d4ed8'][Math.min(3,Math.floor(n/mx*3.999))];
  // findings, measured from the data only
  const F=[]; const using=pp.filter(p=>per[p.e]);
  F.push(using.length+' of '+pp.length+' people with access used Campaign Analytics in this period'+(pp.length-using.length?'; '+(pp.length-using.length)+' did not open it.':'.'));
  const ever=new Set(MON.data.rows.filter(x=>!x.click).map(x=>x.u)); const never=pp.filter(p=>!ever.has(p.e)).length; if(never) F.push(never+' of them have never opened it since tracking began ('+monShortD(MON.data.first)+').');
  const ranked=using.map(p=>({p:p,n:per[p.e].visits+per[p.e].actions})).sort((a,b)=>b.n-a.n), tot=ranked.reduce((a,x)=>a+x.n,0);
  if(ranked.length>=3&&tot) F.push('The 3 heaviest users ('+ranked.slice(0,3).map(x=>esc(x.p.name)).join(', ')+') account for '+monPct(ranked.slice(0,3).reduce((a,x)=>a+x.n,0),tot)+' of all use.');
  const usedTabs=tabList.filter(x=>x.o).sort((a,b)=>b.o.n-a.o.n);
  if(usedTabs.length) F.push('Most used tab: '+usedTabs[0].t[1]+' ('+monN(usedTabs[0].o.n)+'). '+(tabList.filter(x=>!x.o).length?'Not used at all: '+tabList.filter(x=>!x.o).map(x=>x.t[1]).join(', ')+'.':''));
  const busiest=g.flatMap((a,i)=>a.map((n,hh)=>({n:n,i:i,hh:hh}))).sort((a,b)=>b.n-a.n)[0]; if(busiest&&busiest.n) F.push('Busiest time: '+['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'][busiest.i]+' around '+busiest.hh+':00.');
  return '<div class="mon-card"><div class="mon-h">Analysis</div><div class="mon-sub">From the recorded use only.</div>'
    +F.map(x=>'<div class="mon-f"><b>·</b><span>'+x+'</span></div>').join('')
    +'<div style="height:260px;margin-top:14px"><canvas id="monTrend"></canvas></div>'
    +'<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:18px;margin-top:16px">'
    +'<div><div style="font-weight:700;font-size:13px;margin-bottom:6px">Tabs</div><table class="mon-t"><thead><tr><th>Tab</th><th class="n">Uses</th><th class="n">People</th><th></th></tr></thead><tbody>'
      +tabList.map(x=>'<tr><td>'+esc(x.t[1])+'</td><td class="n">'+monN(x.o?x.o.n:0)+'</td><td class="n">'+(x.o?x.o.p.size:0)+'</td><td style="width:40%"><div style="height:8px;border-radius:8px;background:#e2e8f0"><div style="height:8px;border-radius:8px;background:#2563eb;width:'+Math.round((x.o?x.o.n:0)/maxT*100)+'%"></div></div></td></tr>').join('')+'</tbody></table></div>'
    +'<div><div style="font-weight:700;font-size:13px;margin-bottom:6px">When it is used (IST)</div><div style="overflow-x:auto"><table class="mon-hm"><tr><th></th>'+Array.from({length:24},(_,i)=>'<th>'+i+'</th>').join('')+'</tr>'
      +g.map((a,i)=>'<tr><td class="lb">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i]+'</td>'+a.map(n=>'<td style="background:'+sh(n)+';color:'+(n/mx>.55?'#fff':'#0f172a')+'" title="'+n+'">'+(n||'')+'</td>').join('')+'</tr>').join('')+'</table></div></div></div></div>'; }
function monTrendDraw(r){
  const cv=$('monTrend'); if(!cv||typeof Chart==='undefined') return;
  const days=[]; for(let d=r.s; d<=r.e; d=monAdd(d,1)) days.push(d);
  const V={},A={},P={}; days.forEach(d=>{ V[d]=0; A[d]=0; P[d]=new Set(); });
  monRows(r).forEach(x=>{ if(!(x.d in V)||x.click) return; if(x.visit) V[x.d]+=x.n; else A[x.d]+=x.n; P[x.d].add(x.u); });
  MON.charts.trend=new Chart(cv,{type:'line',data:{labels:days.map(monShortD),datasets:[
      {label:'People',data:days.map(d=>P[d].size),borderColor:'#16a34a',backgroundColor:'#16a34a',tension:.25,pointRadius:2},
      {label:'Visits',data:days.map(d=>V[d]),borderColor:'#2563eb',backgroundColor:'#2563eb',tension:.25,pointRadius:2},
      {label:'Actions',data:days.map(d=>A[d]),borderColor:'#7c3aed',backgroundColor:'#7c3aed',tension:.25,pointRadius:2}]},
    options:{responsive:true,maintainAspectRatio:false,animation:false,interaction:{mode:'index',intersect:false},plugins:{legend:{position:'top',align:'end',labels:{boxWidth:10,font:{size:11}}}},scales:{y:{beginAtZero:true,ticks:{precision:0}},x:{grid:{display:false}}}}}); }
