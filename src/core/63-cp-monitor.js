
/* ============================ CP BOOKING MONITORING (26 Nov 2026) ============================
   Ayush's "Master Implementation Prompt - JAINe CP Booking Monitoring Module": replaces the Channel Sales team's Excel
   "Channel_Partner_Booking Masterfile with tracker". Five tabs, all worked out from the same records (schema cpm):
     Booking Log (the source of truth) | CP Pending | Excess Brokerage | Monthly Summary | Partner Summary
   - Everything comes in by itself: new CP bookings from the CRM's broker feed (cp-broker-sync, 01:00 IST) matched to
     Farvision; milestones and cancellations from Farvision (13:00 IST). No Sync or Add button (Ayush 26 Nov: "everything
     automatically").
   - Brokerage % and amount, and the executive incentive, are worked out ONCE when a booking comes in and locked
     (cpm.calc_snapshots); a later slab or configuration change never touches an old booking.
   - Only what nobody else knows is typed, right in the row (no pop-ups, Ayush 26 Nov): the CP (dropdown, or a new name),
     CP executive and email, total cost, the bill / doc ID / payout dates of the 3 payouts, the cancellation date. Each
     field shows a tick to save once changed; dates use the same date box as Accountability.
   - The 39 columns sit in 7 groups. Each group shows its main point; clicking the group's heading opens its columns.
   - Invoice-request and cancellation emails are QUEUED, never sent on their own (CP mailbox not connected, monitoring off).
   - History: the Excel tracker's 51 bookings (16 "Dream Gurukul" D / E-block rows are Dream Ananta, on Ayush's word). */
const CPM_TABS=['Booking Log','CP Pending','Excess Brokerage','Monthly Summary','Partner Summary','Executive Claims'];   // Executive Claims a tab of its own (Ayush 28 Nov)
let CPM_PG=0, CPM=null, CPM_F={q:'',fy:[],project:[],cp:[],quarter:[],status:[],pay:[],raised:[],unraised:[]}, CPM_SUM={month:[],project:[]}, CPM_PS={q:'',sort:'total'};
let CPM_OPEN=(function(){ try{ return JSON.parse(localStorage.getItem('cpm_open')||'[]'); }catch(e){ return []; } })();
const CPM_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
// the tracker's own base rates (its Config tab) - only to show the Excess Brokerage report
const CPM_BASE_OLD={'Dream World City':0.025,'Dream Gurukul':0.03,'Dream Ananta':0.03,'Dream Exotica':0.03,'Dream One':0.035,'Dream Valley':0.03,'Dream Eco City':0.03};
function cpmInr(n){ if(n==null||!isFinite(n)) return '<span class="cpm-na">NA</span>'; return '₹'+Math.round(Number(n)).toLocaleString('en-IN'); }
function cpmInrT(n){ if(n==null||!isFinite(n)) return 'NA'; return '₹'+Math.round(Number(n)).toLocaleString('en-IN'); }
function cpmD(s){ if(!s) return ''; const p=String(s).slice(0,10).split('-'); return (+p[2])+' '+CPM_MON[+p[1]-1]+" '"+p[0].slice(2); }
function cpmPct(x){ return x==null?'<span class="cpm-na">NA</span>':(Math.round(x*10000)/100)+'%'; }
function cpmToday(){ return new Date(Date.now()+330*60000).toISOString().slice(0,10); }
function cpmDays(a,b){ return Math.round((Date.parse(b)-Date.parse(a))/864e5); }
function cpmEsc(s){ return esc(s==null?'':String(s)); }
async function cpmPages(mk){ const out=[]; for(let f=0;;f+=1000){ const r=await mk().range(f,f+999); if(r.error) throw r.error; out.push.apply(out,r.data||[]); if(!r.data||r.data.length<1000) break; } return out; }
let CPM_CL=[];   // the executive claims, read before the rows are worked out (a Full 100% claim changes Exec 50% / Full)
let CPM_STEPS={};   // Doc ID -> where that bill is in Invoice Processing (cpm.bill_steps)
// 2 Dec 2026 (Ayush): the LIVE Invoice Processing step of a CP / Executive bill - its number and name
function cpmStep(doc){   // as approved in the Claude Design prototype: NA / number + name + bar + "Step X of Y" / green tick Completed
  if(!doc) return '';
  const s=CPM_STEPS[doc];
  if(!s) return '';   // a Doc ID with no "New Bill Recording" case (old Excel numbers): NA, never the Doc ID (Ayush 2 Dec)
  const done=/done|complete|closed/i.test(s.status||''), of=+s.of||0, no=+s.no||0, pc=of?Math.min(100,Math.round(no/of*100)):0;
  const tip=' title="Invoice Processing · Doc '+cpmEsc(doc)+(s.at?' · updated '+cpmD(s.at):'')+'"';
  if(done) return '<span class="cpm-ip ok"'+tip+'><i><span class="fa-solid fa-check"></span></i><b>Completed</b></span>';
  return '<span class="cpm-ip"'+tip+'><i>'+no+'</i><span><b>'+cpmEsc(s.title||'Step '+no)+'</b>'
    +(of?'<span class="cpm-ip-r"><u><s style="width:'+pc+'%"></s></u><small>Step '+no+' of '+of+'</small></span>':'')+'</span></span>';
}
const CPM_NA='<span class="cpm-ip-na">NA</span>';
// 7 Dec 2026 (Ayush): a Doc ID whose bill is in JainE Bill Recording is a link to that bill's Invoice Processing page, with a document button beside it that opens the bill itself.
// A Doc ID with no Bill Recording case (the old Excel numbers) stays plain.
function cpmDocId(doc){
  if(!doc) return '';
  const s=CPM_STEPS[doc];
  if(!s||!s.case_id) return '<b>'+cpmEsc(doc)+'</b>';
  return '<span class="cpm-dcl"><a class="cpm-lk cpm-dcn" title="Open this bill in Invoice Processing" onclick="event.stopPropagation();cpmOpenBill('+(+s.case_id)+')"><b>'+cpmEsc(doc)+'</b></a>'
    +(s.file?'<button type="button" class="cpm-dcb" title="Open the bill document" aria-label="Open the bill document" data-f="'+cpmEsc(s.file)+'" onclick="event.stopPropagation();cpmBillDoc(this)"><i class="fa-solid fa-file-lines"></i></button>':'')+'</span>';
}
window.cpmOpenBill=function(caseId){ const w=window.open(fileFor('tasks')+'#/workflow/case/'+caseId,'_blank'); if(!w) toast('Your browser blocked the new tab. Allow pop-ups for this site, then press the Doc ID again.','warn'); };
window.cpmBillDoc=function(b){ const f=b&&b.dataset&&b.dataset.f; if(!f) return; if(/^s3:/.test(f)) s3OpenSigned(f); else toast('This bill has no document to open','warn'); };
async function cpmLoad(){
  const S=sb.schema('cpm');
  const got=await Promise.all([
    // 3 Dec 2026: rows run old to new (Ayush)
    cpmPages(()=>S.from('bookings').select('*').order('booking_date',{ascending:true}).order('created_at',{ascending:true})),
    cpmPages(()=>S.from('partners').select('*').order('name')),
    cpmPages(()=>S.from('calc_snapshots').select('booking_id,kind,pct,slab,qtr_count,base_value,amount,config_version,source,created_at').eq('is_current',true)),
    cpmPages(()=>S.from('milestones').select('*')),
    cpmPages(()=>S.from('payouts').select('*')),
    cpmPages(()=>S.from('emails').select('id,booking_id,kind,recipient,subject,status,why,created_at,sent_at').order('created_at',{ascending:false})),
    S.from('settings').select('key,value').then(r=>{ if(r.error) throw r.error; return r.data||[]; }),
    S.from('rb_runs').select('ran_at,ok').order('ran_at',{ascending:false}).limit(1).then(r=>r.data||[]),
    S.from('exec_claims').select('*,items:exec_claim_items(*)').order('submitted_at',{ascending:false}).limit(500).then(r=>r.error?[]:(r.data||[])),
    S.from('slab_config').select('project,min_count,max_count,pct,effective_from,effective_to,needs_confirm').then(r=>r.error?[]:(r.data||[])),
    S.from('exec_links').select('booking_id,token,saved_at').then(r=>r.error?[]:(r.data||[])),   // 1 Dec 2026: each booking's own Executive form link
    S.rpc('bill_steps').then(r=>r.error?{}:(r.data||{}),()=>({})),   // 2 Dec 2026: each bill's live Invoice Processing step, by Doc ID
    // 2 Dec 2026: the Updates tab - value changes from the change log, and what this person has marked seen (no table yet -> no tab)
    cpmPages(()=>S.from('audit').select('id,tbl,row_id,action,before,after,by,at').in('tbl',['bookings','milestones','payouts']).in('action',['update','insert']).gte('at',CPM_UPD_FROM).order('at')).catch(()=>[]),
    S.from('updates_seen').select('booking_id,seen_at').then(r=>r.error?null:(r.data||[]),()=>null)]);
  const [bk,pt,sn,ms,po,em,st,rb,cl,sl,lnk,stp,au,seen]=got; CPM_STEPS=stp||{};
  const LNK={}; (lnk||[]).forEach(x=>LNK[x.booking_id]=x); CPM_CL=cl||[];
  const P={}; pt.forEach(p=>P[p.id]=p);
  const snap={}; sn.forEach(s=>{ (snap[s.booking_id]=snap[s.booking_id]||{})[s.kind]=s; });
  const M={}; ms.forEach(m=>M[m.booking_id]=m);
  const PO={}; po.forEach(p=>{ (PO[p.booking_id]=PO[p.booking_id]||{})[p.kind]=p; });
  const set={}; st.forEach(s=>set[s.key]=s.value);
  const target=+set.pay_target_days||7;
  CPM={P:P,partners:pt,emails:em,set:set,target:target,snap:snap,M:M,PO:PO,rb:rb[0]||null,claims:cl,slabs:sl,links:LNK,raw:bk,rows:bk.map(b=>cpmRow(b,P,snap,M,PO,target)),
    audit:au||[],seen:seen};
  cpmUpdBuild();
}
// one booking with everything worked out (status of each payment, amounts pending)
function cpmRow(b,P,snap,M,PO,target){
  const s=(snap[b.id]||{}), br=s.brokerage||null, inc=s.incentive||null, m=M[b.id]||{}, po=PO[b.id]||{};
  const pay=function(p){ if(!p||!p.bill_date) return {st:'Not raised',days:null};
    const days=cpmDays(p.bill_date,p.paid_date||cpmToday());
    return {st:p.paid_date?(days<=target?'On time':'Late'):(days>target?'Overdue':'Pending'),days:days}; };
  const r=Object.assign({},b,{partner:P[b.partner_id]||null,cp:(P[b.partner_id]||{}).name||'',br:br,inc:inc,m:m,po:po,
    pct:br?Number(br.pct):null,brok:br?Number(br.amount):null,incFull:inc?Number(inc.amount):null,qtr:br?br.qtr_count:null,
    payable:!!m.brokerage_payable,active:b.unit_status==='Active'});
  r.bPay=pay(po.brokerage); r.e50=pay(po.exec50); r.eFull=pay(po.execfull);
  const half=r.incFull!=null?r.incFull/2:null;
  // 1 Dec 2026: claimed as Full 100% -> Exec Full is the whole incentive and Exec 50% stays empty (shown faded)
  r.fullClaim=!!(CPM_CL||[]).some(c=>(c.items||[]).some(it=>it.booking_id===b.id&&it.stage==='full'));
  r.brokPaid=po.brokerage&&po.brokerage.paid_date?(r.brok||0):0;
  r.brokBilledUnpaid=po.brokerage&&po.brokerage.bill_date&&!po.brokerage.paid_date?(r.brok||0):0;
  r.brokNotBilled=r.active&&!(po.brokerage&&po.brokerage.bill_date)?(r.brok||0):0;
  r.incPaid=r.fullClaim?(po.execfull&&po.execfull.paid_date?(r.incFull||0):0):(po.exec50&&po.exec50.paid_date?half||0:0)+(po.execfull&&po.execfull.paid_date?half||0:0);
  r.incPending=r.active?((half||0)*2-r.incPaid):0;
  r.incNotBilled=!r.active?0:r.fullClaim?(po.execfull&&po.execfull.bill_date?0:(r.incFull||0)):((po.exec50&&po.exec50.bill_date?0:half||0)+(po.execfull&&po.execfull.bill_date?0:half||0));
  return r;
}
function cpmRecalc(){ CPM.P={}; CPM.partners.forEach(p=>CPM.P[p.id]=p); CPM.rows=CPM.raw.map(b=>cpmRow(b,CPM.P,CPM.snap,CPM.M,CPM.PO,CPM.target)); }

// CP Monitoring (Master Prompt v2, 27 Nov 2026): a landing page with two cards - Booking Monitoring (this file) and
// Page Monitoring (64-cp-pages.js). Routes: cp_monitor | cp_monitor/b/<tab> | cp_monitor/p/<tab>
function cpmTabs(base,tabs,ti){
  // Booking Monitoring: the Updates tab (index 6) goes first with a red count while anything is unseen, and is hidden otherwise
  const nUp=base==='b'&&CPM?cpmUpdCount():0;
  const up=nUp?'<div class="tab '+(ti===6?'active':'')+'" onclick="navTo(\'cp_monitor/b/6\')">Updates <span class="cpm-badge">'+nUp+'</span></div>':'';
  return '<div class="tabs" id="cpmTabsBar">'+up+tabs.map((t,i)=>'<div class="tab '+(i===ti?'active':'')+'" onclick="navTo(\'cp_monitor/'+base+'/'+i+'\')">'+esc(t)+'</div>').join('')+'</div>'; }
function cpmHead(title,back){ return CPM_CSS+'<div class="page-head cpm-head"><div>'+(back?'<button class="cpm-back" onclick="navTo(\'cp_monitor\')"><i class="fa-solid fa-arrow-left"></i> Back to CP Monitoring</button>':'')
  +'<h1><i class="fa-solid fa-handshake-angle" style="color:#0f766e"></i> '+esc(title)+'</h1></div>'
  +'</div>'; }   // 1 Dec 2026 (Ayush): the general "Executive form link" button removed - each booking has its own link (copy icon in its row)
VIEWS.cp_monitor=async function(v,seg){
  seg=seg||[];
  if(!window._cpmIntro){ window._cpmIntro=1; cpmReactor(); }
  // 4 Dec 2026: WhatsApp Monitoring (65-wa-monitor.js). Someone with only 'cp_whatsapp' always lands there.
  if(seg[0]==='w'||wamOnly()) return wamView(v,seg[0]==='w'?seg:['w']);
  if(seg[0]==='p'){ setCrumb(['Sales','CP Monitoring','Page Monitoring']); return cppView(v,seg); }
  if(seg[0]!=='b'){ setCrumb(['Sales','CP Monitoring']); return cpmLanding(v); }
  setCrumb(['Sales','CP Monitoring','Booking Monitoring']);
  // 2 Dec 2026 (Ayush): tab 6 = Updates, shown FIRST and opened by default while it has anything unseen; hidden when all seen
  let ti=Math.min(6,Math.max(0,parseInt(seg[1])||0));
  let head=cpmHead('Booking Monitoring',true)+cpmTabs('b',CPM_TABS,ti);
  try{
    if(!CPM){ v.innerHTML=head+'<div class="loader"><div class="spin"></div></div>'; await cpmLoad(); if(PAGE!=='cp_monitor') return; }
    const nUp=cpmUpdCount();
    if(seg[1]==null&&nUp) ti=6;
    if(ti===6&&!nUp) ti=0;
    head=cpmHead('Booking Monitoring',true)+cpmTabs('b',CPM_TABS,ti);
    cpmPopClose();
    // 2 Dec 2026 (Ayush): a booking opens as its own page (cp_monitor/b/<tab>/<booking id>), not a popup
    if(seg[2]){ const r=CPM.rows.find(x=>x.id===seg[2]);
      if(r){ setCrumb(['Sales','CP Monitoring','Booking Monitoring',r.client_name]); cpmPanelClose(); v.innerHTML=CPM_CSS+cpmBookingPage(r,ti); cpmBookingPageFill(r); window.scrollTo(0,0); return; } }
    v.innerHTML=head+'<div id="cpmBody" data-ti="'+ti+'">'+CPM_VIEWS[ti]()+'</div>';
  }catch(e){
    const msg=String((e&&e.message)||e);
    v.innerHTML=head+'<div class="card card-pad" style="color:#b91c1c">Could not load: '+esc(msg)+'</div>';
  }
};
window.cpmReload=async function(){ CPM=null; renderPage(); };
const CPM_VIEWS=[cpmLog,cpmPending,cpmExcess,cpmMonthly,cpmPartners,cpmClaims,cpmUpdates];
/* 2 Dec 2026 (Ayush): "Connect Google for Avishek Das one time - once connected I want it hidden". Replaces the App Password
   for the CP team mailbox. Shown ONLY to Avishek (sm.sales4@) and only until his Google is connected with both Gmail
   permissions (send + read-only); the server (google-oauth-start mode=cp&check=1) is asked, never a token. */
const CPM_MAILBOX='sm.sales4@thejaingroup.com';
let CPM_G=null;
async function cpmGStrip(v){
  try{
    const qs=new URLSearchParams(location.search), g=qs.get('google');
    if(g){ toast(g==='ok'?'Google connected - CP emails will go from your mailbox':'Google was not connected: '+(qs.get('msg')||'try again'),g==='ok'?'ok':'err');
      history.replaceState(null,'',location.pathname+location.hash); if(g==='ok') CPM_G=null; }
    if(String((state&&state.email)||'').toLowerCase()!==CPM_MAILBOX) return;
    if(CPM_G===null){ const {data:{session}}=await sb.auth.getSession();
      const r=await fetch(SUPABASE_URL+'/functions/v1/google-oauth-start?mode=cp&check=1',{headers:{'Authorization':'Bearer '+((session&&session.access_token)||''),'apikey':SUPABASE_KEY}});
      CPM_G=r.ok?await r.json():{owner:false}; }
    if(!CPM_G.owner||CPM_G.connected||$('cpmGStrip')||PAGE!=='cp_monitor') return;
    const d=document.createElement('div'); d.id='cpmGStrip';
    d.style.cssText='display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:#f0fdfa;border:1px solid #99f6e4;border-radius:10px;padding:12px 16px;margin:0 0 14px;font-size:13.5px';
    d.innerHTML='<i class="fa-brands fa-google" style="color:#0f766e;font-size:18px"></i><div style="flex:1;min-width:220px"><b>Connect your Google mailbox once</b><div style="color:#475569;font-size:12.5px">So JainE can send the CP and Executive claim emails from '+CPM_MAILBOX+' and read the CPs\' invoice replies (read-only). No password needed. This box goes away once connected.</div></div>'
      +'<button class="btn btn-primary" onclick="cpmGConnect(this)"><i class="fa-brands fa-google"></i> Connect Google</button>';
    v.prepend(d);
  }catch(e){ /* the strip is optional */ }
}
window.cpmGConnect=async function(btn){
  if(btn) btn.disabled=true;
  try{ const {data:{session}}=await sb.auth.getSession();
    const r=await fetch(SUPABASE_URL+'/functions/v1/google-oauth-start?mode=cp&return='+encodeURIComponent(location.origin),{headers:{'Authorization':'Bearer '+((session&&session.access_token)||''),'apikey':SUPABASE_KEY}});
    const o=await r.json().catch(()=>({}));
    if(!r.ok||!o.url){ toast(o.error||'Could not start Google sign-in','err'); if(btn) btn.disabled=false; return; }
    location.href=o.url;
  }catch(e){ toast(String((e&&e.message)||e),'err'); if(btn) btn.disabled=false; }
};
{ const _cpmView=VIEWS.cp_monitor; VIEWS.cp_monitor=async function(v,seg){ const r=await _cpmView(v,seg); cpmGStrip(v); return r; }; }
function cpmRedrawTab(ti){ const b=$('cpmBody'); if(!b) return; const w=b.querySelector('.cpm-tw'), sx=w?w.scrollLeft:0, sy=w?w.scrollTop:0;
  b.innerHTML=CPM_VIEWS[ti]();
  const w2=b.querySelector('.cpm-tw'); if(w2){ w2.scrollLeft=sx; w2.scrollTop=sy; } }
window.cpmRedrawTab=cpmRedrawTab;
window.cpmRedraw=function(){ const b=$('cpmBody'); if(!b) return; const a=document.activeElement, keep=a&&a.closest&&a.closest('.cpm-search')?1:0;
  cpmRedrawTab(0); if(keep){ const i=b.querySelector('.cpm-search input'); if(i){ i.focus(); i.setSelectionRange(i.value.length,i.value.length); } } };

/* ---------------------------------------------------------------- one dropdown look for every choice (Ayush 26 Nov) */
// a floating panel under the button it was opened from; closes on a click outside or Escape
let CPM_POP=null;
function cpmPopClose(){ const p=$('cpmPop'); if(p) p.remove(); CPM_POP=null; }
function cpmPopShow(btn,html,w){
  let p=$('cpmPop'); if(!p){ p=document.createElement('div'); p.id='cpmPop'; p.className='cpm-pop'; document.body.appendChild(p); }
  p.style.width=(w||260)+'px'; p.innerHTML=html;
  const r=btn.getBoundingClientRect(), W=w||260;
  let left=r.left; if(left+W>window.innerWidth-10) left=Math.max(10,r.right-W);
  p.style.left=left+'px';
  const below=window.innerHeight-r.bottom;
  if(below<300&&r.top>below){ p.style.top=''; p.style.bottom=(window.innerHeight-r.top+6)+'px'; p.style.maxHeight=(r.top-16)+'px'; }
  else { p.style.bottom=''; p.style.top=(r.bottom+6)+'px'; p.style.maxHeight=(below-16)+'px'; }
  return p;
}
document.addEventListener('mousedown',e=>{ if(!CPM_POP) return; const p=$('cpmPop'); if(p&&!p.contains(e.target)&&!(CPM_POP.btn&&CPM_POP.btn.contains(e.target))) cpmPopClose(); });
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&CPM_POP) cpmPopClose(); });
window.addEventListener('resize',()=>{ if(CPM_POP) cpmPopClose(); });

// FILTERS: one dropdown; its main points listed, a click opens that point's choices
function cpmFilterSecs(which){
  const R=CPM.rows, f=CPM_F, m=CPM_SUM;
  if(which==='mon'){ const lbl=x=>CPM_MON[+x.slice(5)-1]+' '+x.slice(0,4);
    return [{k:'month',t:'Month',o:[...new Set(R.map(r=>r.month))].sort().reverse().map(x=>[x,lbl(x)]),obj:m,all:'All months'},
            {k:'project',t:'Project',o:[...new Set(R.map(r=>r.project))].sort().map(x=>[x,x]),obj:m,all:'All projects'}]; }
  return [{k:'fy',t:'Financial year',o:[...new Set(R.map(r=>r.fy).filter(Boolean))].sort().reverse().map(x=>[x,x.replace('FY','FY ')]),obj:f,all:'All years'},
          {k:'project',t:'Project',o:[...new Set(R.map(r=>r.project))].sort().map(x=>[x,x]),obj:f,all:'All projects'},
          {k:'cp',t:'Channel partner',o:CPM.partners.map(p=>[String(p.id),p.name]),obj:f,all:'All channel partners',search:1},
          {k:'quarter',t:'Quarter',o:[...new Set(R.map(r=>r.quarter))].sort().reverse().map(x=>[x,x.replace('FY','FY ')]),obj:f,all:'All quarters'},
          {k:'status',t:'Unit status',o:[['Active','Active'],['Cancelled','Cancelled']],obj:f,all:'Active & cancelled'},
          {k:'pay',t:'Stage',o:[['p10','10% Paid'],['p20','20% Paid'],['agreement','Agreement Signed'],['payable','Brokerage payable'],['late','Late / overdue payout']],obj:f,all:'Any stage'},
          // 10 Dec 2026 (Ayush): Bill raised / Bill not raised, each split into the 3 bills - CP invoice, 50% and Full (checked per bill, not CP bill only)
          {k:'raised',t:'Bill raised',o:[['cp','CP invoice'],['e50','Executive 50%'],['full','Executive Full']],obj:f,all:'Any bill'},
          {k:'unraised',t:'Bill not raised',o:[['cp','CP invoice'],['e50','Executive 50%'],['full','Executive Full']],obj:f,all:'Any bill'}];
}
function cpmFilterBtn(which){ const n=cpmFilterSecs(which).reduce((a,s)=>a+s.obj[s.k].length,0);
  return '<button class="cpm-btn cpm-fbtn'+(n?' on':'')+'" onclick="cpmFilterOpen(this,\''+which+'\')"><i class="fa-solid fa-sliders"></i> Filters'+(n?' <b>'+n+'</b>':'')+' <i class="fa-solid fa-chevron-down cv"></i></button>'; }
window.cpmFilterOpen=function(btn,which){ if(CPM_POP&&CPM_POP.btn===btn){ cpmPopClose(); return; } CPM_POP={btn:btn,which:which,sec:null,q:''}; cpmFilterDraw(); };
function cpmFilterDraw(){ const P=CPM_POP; if(!P) return; const secs=cpmFilterSecs(P.which);
  const h=secs.map(s=>{ const cur=s.obj[s.k], lb=v=>(s.o.find(o=>String(o[0])===String(v))||[0,v])[1], name=!cur.length?s.all:cur.length===1?lb(cur[0]):cur.length===2?lb(cur[0])+', '+lb(cur[1]):cur.length+' chosen', open=P.sec===s.k;
    let x='<div class="cpm-ps'+(open?' open':'')+'"><div class="cpm-psh" onclick="CPM_POP.sec=CPM_POP.sec===\''+s.k+'\'?null:\''+s.k+'\';CPM_POP.q=\'\';cpmFilterDraw()"><span>'+s.t+'</span><em class="'+(cur.length?'set':'')+'">'+cpmEsc(name)+'</em><i class="fa-solid fa-chevron-'+(open?'down':'right')+'"></i></div>';
    if(open){ const q=P.q.toLowerCase(), list=[['',s.all]].concat(s.o).filter(o=>!q||String(o[1]).toLowerCase().indexOf(q)!==-1);
      x+='<div class="cpm-pl">'+(s.search?'<input class="cpm-pq" placeholder="Search" value="'+cpmEsc(P.q)+'" oninput="CPM_POP.q=this.value;cpmFilterDraw();const i=document.querySelector(\'#cpmPop .cpm-pq\');i.focus();i.setSelectionRange(i.value.length,i.value.length)">':'')
        +list.map(o=>{ const all=o[0]==='', on=all?!cur.length:cur.indexOf(String(o[0]))!==-1;
          return '<div class="cpm-po'+(on?' sel':'')+'" onclick="cpmFilterSet(\''+s.k+'\',\''+cpmEsc(String(o[0])).replace(/'/g,"\\'")+'\')">'
            +(all?'':'<i class="fa-'+(on?'solid fa-square-check':'regular fa-square')+' cpm-ck"></i>')+cpmEsc(o[1])+(all&&on?'<i class="fa-solid fa-check"></i>':'')+'</div>'; }).join('')+'</div>'; }
    return x+'</div>'; }).join('');
  const any=secs.some(s=>s.obj[s.k].length);
  cpmPopShow(P.btn,'<div class="cpm-ph">Filters'+(any?'<a onclick="cpmFilterClear()">Clear all</a>':'')+'</div>'+h,280); }
// a click ticks / unticks one value (the section stays open so more can be ticked); 'All ...' clears the filter
window.cpmFilterSet=function(k,v){ const P=CPM_POP; const s=cpmFilterSecs(P.which).find(x=>x.k===k), a=s.obj[k], i=a.indexOf(v);
  if(v==='') a.length=0; else if(i===-1) a.push(v); else a.splice(i,1);
  const ti=P.which==='mon'?3:0; cpmRedrawTab(ti); const b=document.querySelector('#cpmBody .cpm-fbtn'); if(b){ P.btn=b; cpmFilterDraw(); } else cpmPopClose(); };
window.cpmFilterClear=function(){ const P=CPM_POP; cpmFilterSecs(P.which).forEach(s=>s.obj[s.k].length=0); cpmRedrawTab(P.which==='mon'?3:0); const b=document.querySelector('#cpmBody .cpm-fbtn'); if(b){ P.btn=b; cpmFilterDraw(); } else cpmPopClose(); };

// CHOOSE-OR-ADD (channel partner, CP executive): open it, type to search, pick one, or add a new one - kept for next time
function cpmCombo(kind,id,cur){ return '<button class="cpm-cb'+(cur?'':' empty')+'" onclick="cpmComboOpen(this,\''+kind+'\',\''+id+'\')"><span>'+cpmEsc(cur||(kind==='cp'?'Choose partner':'Choose executive'))+'</span><i class="fa-solid fa-chevron-down"></i></button>'; }
function cpmComboList(kind,id){
  if(kind==='cp') return CPM.partners.map(p=>({v:String(p.id),t:p.name}));
  const b=CPM.raw.find(x=>x.id===id)||{}, mine={}, all={};
  CPM.raw.forEach(x=>{ const n=String(x.cp_executive||'').trim(); if(!n) return; const k=n.toLowerCase(); if(!all[k]) all[k]=n; if(x.partner_id&&x.partner_id===b.partner_id) mine[k]=1; });
  (CPM.extraEx||[]).forEach(n=>{ const k=n.toLowerCase(); if(!all[k]) all[k]=n; });
  return Object.keys(all).sort((a,c)=>(mine[c]?1:0)-(mine[a]?1:0)||a.localeCompare(c)).map(k=>({v:all[k],t:all[k],mine:!!mine[k]}));
}
window.cpmComboOpen=function(btn,kind,id){ if(CPM_POP&&CPM_POP.btn===btn){ cpmPopClose(); return; } CPM_POP={btn:btn,kind:kind,id:id,q:''}; cpmComboDraw(true); };
function cpmComboDraw(focus){ const P=CPM_POP; if(!P) return; const q=P.q.trim(), ql=q.toLowerCase();
  const b=CPM.raw.find(x=>x.id===P.id)||{}, cur=P.kind==='cp'?String(b.partner_id||''):String(b.cp_executive||'');
  const list=cpmComboList(P.kind,P.id).filter(o=>!ql||o.t.toLowerCase().indexOf(ql)!==-1);
  const exact=cpmComboList(P.kind,P.id).some(o=>o.t.toLowerCase()===ql);
  cpmPopShow(P.btn,'<input class="cpm-pq" placeholder="'+(P.kind==='cp'?'Search or add a channel partner':'Search or add an executive')+'" value="'+cpmEsc(P.q)+'" oninput="CPM_POP.q=this.value;cpmComboDraw(true)" onkeydown="if(event.key===\'Enter\'){const f=document.querySelector(\'#cpmPop .cpm-po\');if(f)f.click();}">'
    +'<div class="cpm-pl">'+(P.kind==='cp'&&!q&&cur?'<div class="cpm-po" style="color:#b91c1c" onclick="cpmComboPick(\'\')"><i class="fa-solid fa-xmark"></i> None (no channel partner)</div>':'')+(q&&!exact?'<div class="cpm-po add" onclick="cpmComboAdd()"><i class="fa-solid fa-plus"></i> Add “'+cpmEsc(q)+'”</div>':'')
    +list.map(o=>'<div class="cpm-po'+(String(o.v).toLowerCase()===cur.toLowerCase()?' sel':'')+'" onclick="cpmComboPick(\''+cpmEsc(o.v).replace(/'/g,"\\'")+'\')">'+cpmEsc(o.t)+(o.mine?'<small>this partner</small>':'')+(String(o.v).toLowerCase()===cur.toLowerCase()?'<i class="fa-solid fa-check"></i>':'')+'</div>').join('')
    +(!list.length&&!q?'<div class="cpm-pe">Nothing yet - type a name to add it</div>':'')+'</div>',260);
  if(focus){ const i=document.querySelector('#cpmPop .cpm-pq'); if(i){ i.focus(); i.setSelectionRange(i.value.length,i.value.length); } } }
window.cpmComboPick=async function(v){ const P=CPM_POP; cpmPopClose();
  if(P.kind==='cp') await cpmSetCp(P.id,v===''?null:Number(v)); else await cpmSetField(P.id,'cp_executive',v); };
window.cpmComboAdd=async function(){ const P=CPM_POP, n=P.q.trim().replace(/\s+/g,' '); if(!n) return; cpmPopClose();
  if(P.kind==='cp'){ const {data,error}=await sb.schema('cpm').from('partners').insert({name:n,created_by:state.email}).select('*').single();
    if(error){ toast(error.message,'err'); return; } CPM.partners.push(data); CPM.partners.sort((a,b)=>a.name.localeCompare(b.name)); CPM.P[data.id]=data; await cpmSetCp(P.id,data.id); }
  else { (CPM.extraEx=CPM.extraEx||[]).push(n); await cpmSetField(P.id,'cp_executive',n); } };

/* ---------------------------------------------------------------- shared bits */
function cpmSel(onchange,opts,cur,all,cls){ return '<div class="cpm-dd'+(cls?' '+cls:'')+'"><select onchange="'+onchange+'">'+(all!=null?'<option value="">'+cpmEsc(all)+'</option>':'')
  +opts.map(x=>'<option value="'+cpmEsc(x[0])+'"'+(String(x[0])===String(cur==null?'':cur)?' selected':'')+'>'+cpmEsc(x[1])+'</option>').join('')+'</select><i class="fa-solid fa-chevron-down"></i></div>'; }
function cpmSt(t){ const c={'On time':'g','Done':'g','Active':'g','Paid':'g','Yes':'g','Pending':'a','Not raised':'n','Late':'r','Overdue':'r','Cancelled':'r','No':'n'}[t]||'n'; return '<span class="cpm-st '+c+'">'+cpmEsc(t)+'</span>'; }
function cpmMs(done,d){ return done?'<span class="cpm-st g">'+(d?cpmD(d):'Done')+'</span>':'<span class="cpm-st a">Pending</span>'; }
function cpmKpis(arr){ return '<div class="cpm-kpis">'+arr.map(k=>'<div class="cpm-kpi'+(k[3]?' '+k[3]:'')+'"><div class="l">'+cpmEsc(k[0])+'</div><div class="v">'+k[1]+'</div>'+(k[2]?'<div class="s">'+cpmEsc(k[2])+'</div>':'')+'</div>').join('')+'</div>'; }
// a typed field: the tick appears once it is changed; Enter saves too
function cpmIn(type,val,save,ph,w){ return '<span class="cpm-ed"><input type="'+type+'" value="'+cpmEsc(val==null?'':val)+'" data-old="'+cpmEsc(val==null?'':val)+'"'+(ph?' placeholder="'+cpmEsc(ph)+'"':'')+(w?' style="width:'+w+'px"':'')
  +' oninput="cpmDirty(this)" onchange="cpmDirty(this)" onkeydown="if(event.key===\'Enter\'){this.nextElementSibling.click();}"><button class="cpm-ok" title="Save" onclick="'+save+'"><i class="fa-solid fa-check"></i></button></span>'; }
window.cpmDirty=function(i){ i.parentNode.classList.toggle('dirty',i.value!==i.dataset.old); };
function cpmVal(btn){ const i=btn.previousElementSibling; return i.value.trim()===''?null:i.value.trim(); }
function cpmSaved(){ toast('Saved','ok'); cpmRecalc(); cpmRedrawTab(+($('cpmBody')||{dataset:{ti:0}}).dataset.ti||0); }

/* ---------------------------------------------------------------- saving, right in the row */
window.cpmSetB=function(btn,id,field){ return cpmSetField(id,field,cpmVal(btn)); };
async function cpmSetField(id,field,v){
  if((field==='total_cost'||field==='consideration')&&v!=null&&v!==''){ v=Number(String(v).replace(/[,₹\s]/g,'')); if(!isFinite(v)){ toast('Enter an amount','warn'); return; } }
  if(field==='cp_email'&&v) v=v.toLowerCase();
  const upd={updated_at:new Date().toISOString()}; upd[field]=v;
  const b=CPM.raw.find(x=>x.id===id); if(!b) return;
  if(field==='cancellation_date'&&v&&b.review&&/cancellation date/i.test(b.review)) upd.review=b.review.split('; ').filter(x=>!/cancellation date/i.test(x)).join('; ')||null;
  const {error}=await sb.schema('cpm').from('bookings').update(upd).eq('id',id); if(error){ toast(error.message,'err'); return; }
  if(field==='cp_email'&&v&&b.partner_id){ await sb.schema('cpm').rpc('remember_email',{p_partner:b.partner_id,p_email:v}); const p=CPM.P[b.partner_id]; if(p) p.primary_email=v; }
  Object.assign(b,upd);
  if(field==='consideration'){ toast('Saved - working out the brokerage','ok'); cpmReload(); return; }   // the DB trigger locks the brokerage from it
  cpmSaved();
}

window.cpmSetP=async function(btn,id,kind,field){
  const v=cpmVal(btn), b=CPM.raw.find(x=>x.id===id); if(!b) return;
  const old=((CPM.PO[id]||{})[kind])||{}, rec={bill_date:old.bill_date||null,doc_id:old.doc_id||null,paid_date:old.paid_date||null}; rec[field]=v;
  if(rec.paid_date&&!rec.bill_date){ toast('Enter the '+(kind==='brokerage'?'bill raised':'invoice')+' date first','warn'); return; }
  if(rec.paid_date&&rec.bill_date&&rec.paid_date<rec.bill_date){ toast('The payout date is before the bill date','warn'); return; }
  const r=CPM.rows.find(x=>x.id===id), amt=kind==='brokerage'?r.brok:(r.incFull!=null?r.incFull/2:null);
  const row=Object.assign({booking_id:id,kind:kind,amount:amt,updated_by:state.email,updated_at:new Date().toISOString()},rec);
  const {data,error}=await sb.schema('cpm').from('payouts').upsert(row,{onConflict:'booking_id,kind'}).select('*').single();
  if(error){ toast(error.message,'err'); return; }
  (CPM.PO[id]=CPM.PO[id]||{})[kind]=data; cpmSaved();
};
/* 1 Dec 2026 (Ayush picked five CPs in a row on John Ravi Gomes and could not go back to none; the brokerage stayed blank and a
   Blox.xyz email stayed): None is a choice; an email that was the old CP's saved one follows the CP (the new CP's, or blank); after
   a change the page reads the booking again, since the database works out its brokerage (and redoes it when the CP changes). */
async function cpmSetCp(id,pid){
  const b=CPM.raw.find(x=>x.id===id); if(!b) return;
  const oldP=CPM.P[b.partner_id], newP=pid?CPM.P[pid]:null;
  const upd={partner_id:pid||null,updated_at:new Date().toISOString()};
  const auto=!b.cp_email||(oldP&&oldP.primary_email&&String(b.cp_email).toLowerCase()===String(oldP.primary_email).toLowerCase());
  if(auto) upd.cp_email=(newP&&newP.primary_email)||null;
  const {error}=await sb.schema('cpm').from('bookings').update(upd).eq('id',id);
  if(error){ toast(error.message,'err'); return; }
  toast(pid?'Saved - working out the brokerage':'Channel partner removed','ok'); cpmReload();
}

/* ---------------------------------------------------------------- 1. Booking Log */
// 4 Dec 2026 (Ayush: "multiple filters can be given"): every filter takes several values - any of them inside one filter, all filters together
function cpmAny(sel,v){ return !sel||!sel.length||sel.indexOf(String(v))!==-1; }
function cpmStage(r,p){ return p==='p10'||p==='p20'||p==='agreement'?!!(r.m||{})[p]:p==='payable'?r.payable:p==='notraised'?r.active&&r.bPay.st==='Not raised':p==='late'?(r.bPay.st==='Late'||r.bPay.st==='Overdue'):p==='review'?!!r.review:true; }
// Is one bill (cp = CP invoice, e50 = executive 50%, full = executive Full) raised - i.e. entered in Invoice Processing (bill_date)?
// 'Not raised' = the booking is still active, the bill is missing, and that bill is due at all (an executive bill needs an incentive;
// the 50% bill is not due when the executive claimed the Full 100%).
function cpmBill(r,k,raised){
  const p=(r.po||{})[k==='cp'?'brokerage':k==='e50'?'exec50':'execfull'], has=!!(p&&p.bill_date);
  if(raised) return has;
  if(has||!r.active) return false;
  if(k==='cp') return true;
  if(!(r.incFull>0)) return false;
  return k==='e50'?!r.fullClaim:true;
}
function cpmFiltered(){ const f=CPM_F, q=f.q.toLowerCase();
  return CPM.rows.filter(r=>cpmAny(f.fy,r.fy)&&cpmAny(f.project,r.project)&&cpmAny(f.cp,r.partner_id)&&cpmAny(f.quarter,r.quarter)
    &&cpmAny(f.status,r.unit_status)
    &&(!f.pay.length||f.pay.some(p=>cpmStage(r,p)))
    &&(!f.raised.length||f.raised.some(k=>cpmBill(r,k,true)))&&(!f.unraised.length||f.unraised.some(k=>cpmBill(r,k,false)))
    &&(!q||[r.client_name,r.cp,r.cp_executive,r.flat,r.project,r.fv_booking_no].join(' ').toLowerCase().indexOf(q)!==-1)); }
window.cpmToggle=function(g){ const i=CPM_OPEN.indexOf(g); if(i===-1) CPM_OPEN.push(g); else CPM_OPEN.splice(i,1); try{ localStorage.setItem('cpm_open',JSON.stringify(CPM_OPEN)); }catch(e){} cpmRedrawTab(0); };
window.cpmAll=function(open){ CPM_OPEN=open?CPM_GROUPS.map(g=>g.k):[]; try{ localStorage.setItem('cpm_open',JSON.stringify(CPM_OPEN)); }catch(e){} cpmRedrawTab(0); };
function cpmPayCols(kind,lab){ // the 3 payouts share their columns
  const key=kind==='brokerage'?'bPay':kind==='exec50'?'e50':'eFull';
  const cols0=[
    // 2 Dec 2026: CP Bill Raised = the day the CP emailed the invoice (cp-bill-mail reads Avishek's mailbox); typing = fallback
    [lab[0],r=>kind==='brokerage'?(/^CP email /.test((r.po.brokerage||{}).updated_by||'')
        ?'<span title="From the CP\'s invoice email ('+cpmEsc(r.po.brokerage.updated_by.slice(9))+')"><i class="fa-regular fa-envelope cpm-i"></i> '+cpmD(r.po.brokerage.bill_date)+'</span>'
        :cpmIn('date',(r.po[kind]||{}).bill_date,"cpmSetP(this,'"+r.id+"','"+kind+"','bill_date')"))
      :((r.po[kind]||{}).bill_date?cpmD(r.po[kind].bill_date):'<span class="cpm-na" title="Filled when the executive submits the claim form">-</span>')],   // 2 Dec 2026: exec Invoice Date = form submission only
    [lab[1],r=>(r.po[kind]||{}).doc_id?cpmDocId((r.po[kind]||{}).doc_id):'<span class="cpm-na" title="Filled from Bill Recording">-</span>'],   // 1 Dec 2026: not typed - from JainE Bill Recording
    ['Invoice Processing',r=>cpmStep((r.po[kind]||{}).doc_id)||CPM_NA],   // 2 Dec 2026: live step
    [lab[2],r=>cpmIn('date',(r.po[kind]||{}).paid_date,"cpmSetP(this,'"+r.id+"','"+kind+"','paid_date')")],
    [lab[3],r=>r[key].days==null?'':'<b>'+r[key].days+'</b>','n'],
    ['Status',r=>cpmSt(r[key].st)]];
  if(kind==='brokerage') cols0.push(['Invoice Email Sent',r=>cpmD((r.po.brokerage||{}).email_sent_on)||'<span class="cpm-na">Not sent</span>']);
  // Exec 50% of a booking claimed as Full 100%: faded, nothing to fill
  const cols=kind!=='exec50'?cols0:cols0.map(c=>[c[0],r=>r.fullClaim?'<span class="cpm-na" style="opacity:.45" title="Claimed as Full 100% - see Executive full">-</span>':c[1](r),c[2],c[3]]);
  return cols;
}
// each booking's own Executive Incentive Claim link (cpm.exec_links), copied with one click
window.cpmExecLink=function(id){ const l=(CPM.links||{})[id]; if(!l) return; const u=location.origin+'/exec-claim.html?t='+l.token;
  try{ navigator.clipboard.writeText(u); toast('Executive form link copied','ok'); }catch(e){ prompt('Executive form link for this booking',u); } };
function cpmExecLinkCell(r){ const l=(CPM.links||{})[r.id]; return l?'<a class="cpm-lk" title="Copy the Executive Incentive Claim link for this booking'+(l.saved_at?' (the executive has started filling it)':'')+'" onclick="cpmExecLink(\''+r.id+'\')"><i class="fa-regular fa-copy"></i></a>':''; }
const CPM_GROUPS=[
  {k:'bk',t:'Booking',main:[
      ['',r=>cpmExecLinkCell(r)],   // 1 Dec 2026: the booking's own Executive form link - a copy icon before Booking Date
      ['Booking Date',r=>'<b>'+cpmD(r.booking_date)+'</b>'],
      ['Channel Partner',r=>cpmCombo('cp',r.id,r.cp)],
      ['Project',r=>cpmEsc(r.project)],
      ['Client Name',r=>'<div class="cpm-cl cpm-lnk" title="Open the Booking Form and Cost Sheet" onclick="cpmForm(event,\''+r.id+'\')"><i class="fa-regular fa-file-pdf cpm-i"></i> '+cpmEsc(r.client_name)+(!r.fv_booking_no&&r.source!=='excel'?'<span class="cpm-tag" title="From the CRM and the Booking Form flow - Farvision rechecks it and corrects any value">Farvision to confirm</span>':'')+(r.active&&r.review?' <i class="fa-solid fa-circle-info cpm-i" title="'+cpmEsc(r.review)+'"></i>':'')+'</div>'],
      ['Flat',r=>cpmEsc(r.flat)]],
    more:[
      ['Month',r=>r.month?CPM_MON[+r.month.slice(5)-1]+' '+r.month.slice(0,4):''],
      ['Quarter',r=>cpmEsc(r.quarter.replace('FY',''))],
      ['CP Executive',r=>cpmCombo('ex',r.id,r.cp_executive)],
      ['CP Email',r=>cpmIn('email',r.cp_email,"cpmSetB(this,'"+r.id+"','cp_email')",'email',170)],
      ['Unit Type',r=>cpmEsc(r.unit_type)],
      // 27 Nov 2026: Farvision's real area and rate; discount = below the usual rate of the project's bookings within 45 days
      ['Sq Ft',r=>r.sba!=null?Number(r.sba).toLocaleString('en-IN'):'<span class="cpm-na">-</span>','n'],
      ['Rate / Sq Ft',r=>r.rate!=null?'₹'+Number(r.rate).toLocaleString('en-IN',{maximumFractionDigits:2}):'<span class="cpm-na">-</span>','n'],
      ['Discount',r=>r.std_rate==null?'<span class="cpm-na">-</span>':(+r.discount>0?'<span title="Usual rate ₹'+Number(r.std_rate).toLocaleString('en-IN')+' / sq ft for '+cpmEsc(r.project)+' bookings within 45 days">'+cpmInr(r.discount)+' <span class="cpm-na">(₹'+Math.round(r.std_rate-r.rate).toLocaleString('en-IN')+'/sq ft)</span></span>':'<span class="cpm-na">None</span>'),'n'],
      ['Consideration',r=>cpmInr(r.consideration),'n'],
      ['Total Cost',r=>cpmIn('text',r.total_cost!=null?Math.round(r.total_cost):'',"cpmSetB(this,'"+r.id+"','total_cost')",'₹',104)],
      ['Car Parking',r=>r.car_parking==null?'<span class="cpm-na">-</span>':r.car_parking?'Yes':'No'],
      ['Qtr Bookings',r=>{ const n=cpmQtrCount(r); return n==null?'<span class="cpm-na">-</span>':'<span title="'+(r.qtr!=null?'Brokerage locked as booking #'+r.qtr+' of the quarter':'')+'">'+n+'</span>'; },'n']]},
  {k:'br',t:'Brokerage & incentive',main:[['Brokerage',r=>cpmInr(r.brok)+' <span class="cpm-na">'+(r.pct!=null?'· '+(Math.round(r.pct*10000)/100)+'%':'')+'</span>','n']],
    more:[['Brokerage %',r=>cpmPct(r.pct),'n'],['Brokerage ₹',r=>cpmInr(r.brok),'n'],['Full Exec Incentive',r=>cpmInr(r.incFull),'n']]},
  {k:'ms',t:'Client milestones',main:[['Brokerage Payable',r=>'<span class="cpm-dots" title="10% · 20% · Agreement"><i class="'+(r.m.p10?'on':'')+'"></i><i class="'+(r.m.p20?'on':'')+'"></i><i class="'+(r.m.agreement?'on':'')+'"></i></span> '+cpmSt(r.payable?'Yes':'No')]],
    more:[['10% Paid',r=>cpmMs(r.m.p10,r.m.p10_date)],['20% Paid',r=>cpmMs(r.m.p20,r.m.p20_date)],['Agreement',r=>cpmMs(r.m.agreement,r.m.agreement_date)],['Brokerage Payable',r=>cpmSt(r.payable?'Yes':'No')]]},
  // 2 Dec 2026: the main column of each payout also shows its bill's live Invoice Processing step
  {k:'cp',t:'CP invoice & payout',main:[['CP Payout',r=>'<div class="cpm-pm">'+cpmSt(r.bPay.st)+((r.po.brokerage||{}).paid_date?' <span class="cpm-na">'+cpmD(r.po.brokerage.paid_date)+'</span>':'')+cpmStep((r.po.brokerage||{}).doc_id)+'</div>']],
    more:cpmPayCols('brokerage',['Bill Raised','CP Invoice Doc ID','Payout Date','Days to Pay'])},
  {k:'e5',t:'Executive 50%',main:[['Exec 50%',r=>r.fullClaim?'<span class="cpm-na" style="opacity:.5" title="Claimed as Full 100%">Full claim</span>':'<div class="cpm-pm">'+cpmSt(r.e50.st)+cpmStep((r.po.exec50||{}).doc_id)+'</div>']],more:cpmPayCols('exec50',['Invoice Date','Doc ID','Cheque Date','Days'])},
  {k:'ef',t:'Executive full',main:[['Exec Full',r=>'<div class="cpm-pm">'+cpmSt(r.eFull.st)+(r.fullClaim?' <span class="cpm-na">100%</span>':'')+cpmStep((r.po.execfull||{}).doc_id)+'</div>']],more:cpmPayCols('execfull',['Invoice Date','Doc ID','Cheque Date','Days'])},
  {k:'cx',t:'Cancellation',main:[['Unit Status',r=>cpmSt(r.unit_status)]],
    more:[['Unit Status',r=>cpmSt(r.unit_status)],['Cancellation Date',r=>r.cancellation_date?cpmD(r.cancellation_date):'<span class="cpm-na" title="'+(r.active?'':'Farvision has not given the cancellation date yet')+'">-</span>']]}];   // 2 Dec 2026: Farvision only, never typed
// 2 Dec 2026 (Ayush): a booking is COMPLETED when the CP brokerage is paid and the executive incentive is paid in full
// (both halves, or the Full 100% claim); a booking with no executive incentive needs only the brokerage. Shown green.
function cpmDone(r){
  if(!r.active) return false;
  const pd=k=>!!(r.po[k]&&r.po[k].paid_date);
  if(!pd('brokerage')) return false;
  if(!r.incFull) return true;
  return r.fullClaim?pd('execfull'):(pd('exec50')&&pd('execfull'));
}
// the groups with their columns as they are open/closed now (open = a Set of group keys)
function cpmGroupsFor(open){ return CPM_GROUPS.map(g=>({g:g,open:open.has(g.k)})).map(x=>Object.assign(x,{cols:x.g.k==='bk'?(x.open?x.g.main.slice(0,2).concat(x.g.main.slice(2),x.g.more):x.g.main):(x.open?x.g.more:x.g.main)})); }
// one table for the Booking Log and the Updates tab. chg = {bookingId: {"group|column": change}} highlights the changed cells
function cpmTableHtml(G,rows,chg,toggle){
  const cell=(x,c,ci,r)=>{ const k=x.g.k+'|'+c[0], ch=chg&&chg[r.id]&&chg[r.id][k];
    return '<td class="'+(ci===0?'gs ':'')+(c[2]==='n'?'n':'')+(c[3]==='w'?' w':'')+(ch?' cpm-chg':'')+'"'+(ch?' title="'+cpmEsc(cpmChgTip(ch))+'"':'')+'>'+c[1](r)+'</td>'; };
  return '<div class="cpm-tw"><table class="cpm-t"><thead><tr class="g">'+G.map(x=>'<th colspan="'+x.cols.length+'" class="gh'+(x.open?' open':'')+'"'+(toggle&&x.g.more.length?' onclick="cpmToggle(\''+x.g.k+'\')"':' style="cursor:default"')+'>'
      +(x.g.more.length?'<i class="fa-solid fa-chevron-'+(x.open?'down':'right')+'"></i> ':'')+x.g.t+(x.open||!x.g.more.length?'':' <span>+'+(x.g.more.length)+'</span>')+'</th>').join('')+'</tr>'
    +'<tr>'+G.map(x=>x.cols.map((c,ci)=>'<th class="'+(ci===0?'gs ':'')+(c[2]==='n'?'n':'')+(c[3]==='w'?' w':'')+'">'+c[0]+'</th>').join('')).join('')+'</tr></thead><tbody>'
    +(rows.length?rows.map(r=>'<tr class="clk'+(r.active?'':' cx')+(cpmDone(r)?' done':'')+(chg&&chg[r.id]&&chg[r.id]['_new|']?' cpm-newrow':'')+'" onclick="cpmRowClick(event,\''+r.id+'\')">'+G.map(x=>x.cols.map((c,ci)=>cell(x,c,ci,r)).join('')).join('')+'</tr>').join('')
      :'<tr><td colspan="60" class="cpm-none">No booking matches these filters.</td></tr>')+'</tbody></table></div>';
}
function cpmLog(){
  const f=CPM_F, rows=cpmFiltered();
  const per=50, pages=Math.max(1,Math.ceil(rows.length/per)); if(CPM_PG>=pages) CPM_PG=pages-1; const shown=rows.slice(CPM_PG*per,CPM_PG*per+per);
  const nDone=rows.filter(cpmDone).length;
  // 2 Dec 2026 (Ayush): the page switcher sits at the top, beside Excel
  const pager='<div class="cpm-pager"><span>'+rows.length+' booking'+(rows.length===1?'':'s')+'</span>'+(pages>1?'<button class="cpm-btn" '+(CPM_PG?'':'disabled')+' onclick="CPM_PG--;cpmRedrawTab(0)">‹</button><span>Page '+(CPM_PG+1)+' of '+pages+'</span><button class="cpm-btn" '+(CPM_PG<pages-1?'':'disabled')+' onclick="CPM_PG++;cpmRedrawTab(0)">›</button>':'')+'</div>';
  let h='<div class="cpm-bar"><div class="cpm-search"><i class="fa-solid fa-magnifying-glass"></i><input value="'+cpmEsc(f.q)+'" placeholder="Search client, CP, executive, flat" oninput="CPM_F.q=this.value;cpmRedraw()"></div>'
    +cpmFilterBtn('log')
    +(nDone?'<span class="cpm-donekey" title="CP brokerage paid and the executive incentive paid in full"><i></i> Completed '+nDone+'</span>':'')
    +'<span class="cpm-sp"></span><button class="cpm-btn" onclick="cpmAll('+(CPM_OPEN.length<CPM_GROUPS.length?'true':'false')+')"><i class="fa-solid fa-'+(CPM_OPEN.length<CPM_GROUPS.length?'up-right-and-down-left-from-center':'down-left-and-up-right-to-center')+'"></i> '+(CPM_OPEN.length<CPM_GROUPS.length?'Open all columns':'Close all columns')+'</button>'
    +'<button class="cpm-btn" onclick="cpmExport()"><i class="fa-solid fa-file-excel"></i> Excel</button>'+pager+'</div>';
  return h+cpmTableHtml(cpmGroupsFor(new Set(CPM_OPEN)),shown,null,true);
}

/* ---------------------------------------------------------------- 0. Updates (2 Dec 2026, Ayush)
   Any value change on a booking row that the CP Team may need to look at: the booking's own values, the client's 10% / 20% /
   agreement, and the bills (raised, Doc ID, paid). Farvision's own checking is left out: the values it fills when it confirms a
   CRM / Booking Form booking (and its area / rate / discount reading). Changes made by hand by anyone are not shown (2 Dec 2026).
   The changed cells are highlighted (several per row if several changed). The eye marks one booking seen, Seen all marks all;
   seen = gone (cpm.updates_seen, per person). The tab shows a red count, opens first while anything is unseen, and hides when
   all is seen. */
const CPM_UPD_FROM='2026-12-01T18:30:00Z';   // changes from 2 Dec 2026 (IST) on
const CPM_ALL='00000000-0000-0000-0000-000000000000';
const CPM_PAYG={brokerage:['cp',{bill_date:'Bill Raised',doc_id:'CP Invoice Doc ID',paid_date:'Payout Date'}],
  exec50:['e5',{bill_date:'Invoice Date',doc_id:'Doc ID',paid_date:'Cheque Date'}],execfull:['ef',{bill_date:'Invoice Date',doc_id:'Doc ID',paid_date:'Cheque Date'}]};
const CPM_WATCH={
  bookings:{booking_date:['bk','Booking Date','d'],partner_id:['bk','Channel Partner','cp'],project:['bk','Project'],client_name:['bk','Client Name'],flat:['bk','Flat'],
    cp_executive:['bk','CP Executive'],cp_email:['bk','CP Email'],unit_type:['bk','Unit Type'],consideration:['bk','Consideration','inr'],total_cost:['bk','Total Cost','inr'],
    car_parking:['bk','Car Parking','yn'],unit_status:['cx','Unit Status'],cancellation_date:['cx','Cancellation Date','d']},
  milestones:{p10:['ms','10% Paid','yn'],p10_date:['ms','10% Paid','d'],p20:['ms','20% Paid','yn'],p20_date:['ms','20% Paid','d'],agreement:['ms','Agreement','yn'],agreement_date:['ms','Agreement','d'],brokerage_payable:['ms','Brokerage Payable','yn']}};
let CPM_UPD={};   // bookingId -> {"group|column": {was, now, at, by, fmt}}
function cpmUpdFmt(fmt,v){ if(v==null||v==='') return 'blank';
  if(fmt==='d') return cpmD(v); if(fmt==='yn') return v===true||v==='true'?'Yes':'No'; if(fmt==='inr') return cpmInrT(Number(v));
  if(fmt==='cp') return ((CPM.P||{})[v]||{}).name||'another CP'; return String(v); }
function cpmChgTip(c){ return 'Changed '+cpmD(c.at)+' '+new Date(c.at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'})+(c.by?' by '+c.by:'')+' - was: '+cpmUpdFmt(c.fmt,c.was)+', now: '+cpmUpdFmt(c.fmt,c.now); }
function cpmUpdBuild(){
  CPM_UPD={};
  if(!CPM) return;   // 2 Dec 2026: the tab shows even before the seen table exists (Seen then waits for it)
  const me=String((state&&state.email)||'').toLowerCase(), S={}; let all=0;
  (CPM.seen||[]).forEach(s=>{ const t=Date.parse(s.seen_at); if(s.booking_id===CPM_ALL) all=t; else S[s.booking_id]=t; });
  const live=new Set(CPM.raw.map(b=>b.id));
  (CPM.audit||[]).forEach(a=>{
    if(a.by) return;   // 2 Dec 2026 (Ayush): a change a PERSON made by hand never shows - only what JainE changed by itself (Farvision, CRM, Booking Form, Bill Recording)
    const B=a.before||{}, A=a.after||{}; let bid, map, g=null;
    // 2 Dec 2026 (Ayush): a NEW row (booking added - from the CRM, the Booking Form flow or Farvision) shows too, as "New booking"
    if(a.tbl==='bookings'&&a.action==='insert'){ const nb=a.row_id||A.id; if(!nb||!live.has(nb)) return;
      if(Date.parse(a.at)<=Math.max(all,S[nb]||0)) return;
      (CPM_UPD[nb]=CPM_UPD[nb]||{})['_new|']={isNew:true,at:a.at,by:a.by||'JainE (CRM / Booking Form / Farvision)'}; return; }
    if(a.tbl==='bookings'){ if(a.action!=='update') return;
      if((!B.fv_booking_no&&B.source!=='excel')||B.fv_booking_no!==A.fv_booking_no) return;   // Farvision confirming the booking
      bid=a.row_id; map=CPM_WATCH.bookings; }
    else if(a.tbl==='milestones'){ if(a.action!=='update') return; bid=A.booking_id||a.row_id; map=CPM_WATCH.milestones; }
    else { const pg=CPM_PAYG[A.kind]; if(!pg) return; bid=A.booking_id; g=pg[0]; map={}; Object.keys(pg[1]).forEach(k=>map[k]=[g,pg[1][k],k==='doc_id'?'':'d']); }
    if(!bid||!live.has(bid)) return;
    const t=Date.parse(a.at); if(t<=Math.max(all,S[bid]||0)) return;
    Object.keys(map).forEach(k=>{ const w=B[k]==null?null:B[k], n=A[k]==null?null:A[k]; if(JSON.stringify(w)===JSON.stringify(n)) return;
      const m=map[k], key=m[0]+'|'+m[1], o=(CPM_UPD[bid]=CPM_UPD[bid]||{}), prev=o[key];
      o[key]={was:prev?prev.was:w,now:n,at:a.at,by:a.by||(a.tbl==='payouts'&&k==='doc_id'?'Bill Recording':'JainE / Farvision'),fmt:m[2]||''}; });
  });
  Object.keys(CPM_UPD).forEach(bid=>{ const o=CPM_UPD[bid]; Object.keys(o).forEach(k=>{ if(!o[k].isNew&&cpmUpdFmt(o[k].fmt,o[k].was)===cpmUpdFmt(o[k].fmt,o[k].now)) delete o[k]; }); if(!Object.keys(o).length) delete CPM_UPD[bid]; });
}
const cpmIsNew=id=>!!(CPM_UPD[id]&&CPM_UPD[id]['_new|']);
function cpmUpdCount(){ return Object.keys(CPM_UPD).length; }
function cpmUpdates(){
  const ids=Object.keys(CPM_UPD); if(!ids.length) return '<div class="cpm-none">Everything has been seen.</div>';
  const last=id=>Math.max.apply(null,Object.values(CPM_UPD[id]).map(c=>Date.parse(c.at)));
  const rows=CPM.rows.filter(r=>CPM_UPD[r.id]).sort((a,b)=>last(b.id)-last(a.id));
  const open=new Set(); ids.forEach(id=>Object.keys(CPM_UPD[id]).forEach(k=>{ const g=k.split('|')[0], col=k.split('|')[1], G=CPM_GROUPS.find(x=>x.k===g);
    if(G&&!G.main.some(c=>c[0]===col)) open.add(g); }));
  const tm=t=>new Date(t).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'});
  const lead={g:{k:'up',t:'Update',main:[],more:[]},open:false,cols:[
    ['',r=>'<button class="cpm-eye" title="Seen - remove from Updates" onclick="cpmSeen(event,\''+r.id+'\')"><i class="fas fa-eye"></i></button>'],
    ['Changed',r=>{ const o=CPM_UPD[r.id], c=Object.keys(o).filter(k=>!o[k].isNew).length, t=last(r.id);
      if(o['_new|']){ const n=o['_new|']; return '<span class="cpm-newtag" title="Added '+cpmEsc(cpmD(n.at)+' '+tm(n.at)+' by '+n.by)+'">New booking</span> <b>'+cpmD(new Date(Date.parse(n.at)).toISOString())+'</b> <span class="cpm-na">'+tm(n.at)+(c?' · '+c+' value'+(c===1?'':'s')+' changed since':'')+'</span>'; }
      return '<b>'+cpmD(new Date(t).toISOString())+'</b> <span class="cpm-na">'+tm(t)+' · '+c+' value'+(c===1?'':'s')+'</span>'; }]]};
  return '<div class="cpm-bar"><span class="cpm-uphint"><span class="cpm-chgkey"></span> Changed values are highlighted - point at one to see what it was. <span class="cpm-newkey"></span> New bookings are shown in blue. <i class="fas fa-eye"></i> marks a booking seen.</span><span class="cpm-sp"></span>'
    +'<button class="cpm-btn cpm-btn-p" onclick="cpmSeenAll()"><i class="fas fa-check-double"></i> Seen all ('+rows.length+')</button></div>'
    +cpmTableHtml([lead].concat(cpmGroupsFor(open)),rows,CPM_UPD,false);
}
async function cpmSeenSave(list){
  if(CPM.seen==null){ toast('Seen starts working after 20:25 IST tonight (its table is added then)','err'); return false; }
  const me=String((state&&state.email)||'').toLowerCase(), now=new Date().toISOString();
  const {error}=await sb.schema('cpm').from('updates_seen').upsert(list.map(id=>({email:me,booking_id:id,seen_at:now})),{onConflict:'email,booking_id'});
  if(error){ toast(error.message,'err'); return false; }
  list.forEach(id=>{ const s=CPM.seen.find(x=>x.booking_id===id); if(s) s.seen_at=now; else CPM.seen.push({booking_id:id,seen_at:now}); });
  cpmUpdBuild(); return true;
}
function cpmAfterSeen(){ const bar=$('cpmTabsBar');
  if(!cpmUpdCount()){ toast('All updates seen','ok'); navTo('cp_monitor/b/0'); return; }
  if(bar) bar.outerHTML=cpmTabs('b',CPM_TABS,6); cpmRedrawTab(6); }
window.cpmSeen=async function(e,id){ if(e) e.stopPropagation(); if(await cpmSeenSave([id])) cpmAfterSeen(); };
window.cpmSeenAll=async function(){ if(await cpmSeenSave([CPM_ALL])) cpmAfterSeen(); };

/* ---------------------------------------------------------------- Excel (2 Dec 2026, Ayush: "perfectly formatted")
   Title + what it holds, coloured section bands over the columns, bold headers, real dates and ₹ amounts (Indian grouping),
   coloured statuses, completed rows green, cancelled rows grey, totals at the bottom, filters, frozen header, set widths. */
function cpmIpText(doc){ if(!doc) return 'NA'; const s=CPM_STEPS[doc]; if(!s) return 'NA'; if(/done|complete|closed/i.test(s.status||'')) return 'Completed';
  return 'Step '+(+s.no||0)+(+s.of?' of '+s.of:'')+' · '+(s.title||''); }
window.cpmExport=async function(){
  try{
    if(typeof XLSX==='undefined'||!XLSX.__style){
      await new Promise((res,rej)=>{ const s=document.createElement('script'); s.src='https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js'; s.onload=res; s.onerror=rej; document.head.appendChild(s); });
      XLSX.__style=1; }
  }catch(e){ toast('Could not load the Excel maker - check the internet connection','err'); return; }
  const rows=cpmFiltered();
  const D='d', INR='inr', PCT='pct', NUM='num', ST='st', MS='ms', B='bold';
  const pv=(r,k,f)=>(r.po[k]||{})[f];
  const SECS=[
    {t:'BOOKING',c:'0F766E',l:'CCFBF1',cols:[['Booking Date',r=>r.booking_date,D,13],['Month',r=>r.month?CPM_MON[+r.month.slice(5)-1]+' '+r.month.slice(0,4):'',0,10],['Quarter',r=>r.quarter,0,11],
      ['Channel Partner',r=>r.cp,B,26],['CP Executive',r=>r.cp_executive,0,20],['CP Email',r=>r.cp_email,0,28],['Project',r=>r.project,0,17],['Client Name',r=>r.client_name,B,30],
      ['Unit Type',r=>r.unit_type,0,10],['Flat',r=>r.flat,0,11],['Sq Ft',r=>r.sba,NUM,9],['Rate / Sq Ft',r=>r.rate,INR,12],['Consideration',r=>r.consideration,INR,15],
      ['Total Cost',r=>r.total_cost,INR,15],['Car Parking',r=>r.car_parking==null?'':r.car_parking?'Yes':'No',0,11],['Qtr Bookings',r=>r.qtr,NUM,11]]},
    {t:'BROKERAGE & INCENTIVE',c:'4338CA',l:'E0E7FF',cols:[['Brokerage %',r=>r.pct,PCT,12],['Brokerage',r=>r.brok,INR+B,14],['Full Exec Incentive',r=>r.incFull,INR,15]]},
    {t:'CLIENT MILESTONES',c:'B45309',l:'FEF3C7',cols:[['10% Payment',r=>r.m.p10?'Done':'Pending',MS,12],['20% Payment',r=>r.m.p20?'Done':'Pending',MS,12],['Agreement Signed',r=>r.m.agreement?'Done':'Pending',MS,14],['Brokerage Payable',r=>r.payable?'Yes':'No',MS,14]]},
    {t:'CP INVOICE & PAYOUT',c:'0369A1',l:'E0F2FE',cols:[['Bill Raised',r=>pv(r,'brokerage','bill_date'),D,13],['CP Invoice Doc ID',r=>pv(r,'brokerage','doc_id'),0,14],['Invoice Processing',r=>cpmIpText(pv(r,'brokerage','doc_id')),0,30],
      ['Payout Date',r=>pv(r,'brokerage','paid_date'),D,13],['Days to Pay',r=>r.bPay.days,NUM,10],['Status',r=>r.bPay.st,ST,12],['Invoice Email Sent',r=>pv(r,'brokerage','email_sent_on'),D,14]]},
    {t:'EXECUTIVE 50%',c:'7C3AED',l:'EDE9FE',cols:[['Invoice Date',r=>r.fullClaim?'':pv(r,'exec50','bill_date'),D,13],['Doc ID',r=>r.fullClaim?'':pv(r,'exec50','doc_id'),0,11],['Invoice Processing',r=>r.fullClaim?'Full claim':cpmIpText(pv(r,'exec50','doc_id')),0,30],
      ['Cheque Date',r=>r.fullClaim?'':pv(r,'exec50','paid_date'),D,13],['Days',r=>r.fullClaim?'':r.e50.days,NUM,8],['Status',r=>r.fullClaim?'':r.e50.st,ST,12]]},
    {t:'EXECUTIVE FULL',c:'9333EA',l:'F3E8FF',cols:[['Invoice Date',r=>pv(r,'execfull','bill_date'),D,13],['Doc ID',r=>pv(r,'execfull','doc_id'),0,11],['Invoice Processing',r=>cpmIpText(pv(r,'execfull','doc_id')),0,30],
      ['Cheque Date',r=>pv(r,'execfull','paid_date'),D,13],['Days',r=>r.eFull.days,NUM,8],['Status',r=>r.eFull.st,ST,12]]},
    {t:'CANCELLATION',c:'BE123C',l:'FFE4E6',cols:[['Unit Status',r=>r.unit_status,ST,12],['Cancellation Date',r=>r.cancellation_date,D,15],['Needs a look',r=>r.review||'',0,40]]}];
  const cols=[]; SECS.forEach(s=>s.cols.forEach(c=>cols.push(Object.assign({s:s},{h:c[0],f:c[1],k:c[2]||'',w:c[3]}))));
  const N=cols.length, ws={}, A=(r,c)=>XLSX.utils.encode_cell({r:r,c:c});
  const thin={style:'thin',color:{rgb:'E2E8F0'}}, box={top:thin,bottom:thin,left:thin,right:thin};
  const font=(o)=>Object.assign({name:'Calibri',sz:10.5,color:{rgb:'1E293B'}},o||{});
  const INRF='[>=10000000]"₹"##\\,##\\,##\\,##0;[>=100000]"₹"##\\,##\\,##0;"₹"#,##0';
  const serial=s=>{ const p=String(s).slice(0,10).split('-'); return (Date.UTC(+p[0],+p[1]-1,+p[2])-Date.UTC(1899,11,30))/864e5; };
  const ST_C={'On time':['DCFCE7','166534'],'Paid':['DCFCE7','166534'],'Done':['DCFCE7','166534'],'Yes':['DCFCE7','166534'],'Active':['DCFCE7','166534'],
    'Pending':['FEF3C7','92400E'],'Late':['FEE2E2','B91C1C'],'Overdue':['FEE2E2','B91C1C'],'Cancelled':['FEE2E2','B91C1C'],'Not raised':['F1F5F9','64748B'],'No':['F1F5F9','64748B']};
  // title rows
  const now=new Date(), fil=[CPM_F.fy.length&&CPM_F.fy.map(x=>'FY '+x).join(', '),CPM_F.project.join(', '),CPM_F.cp.length&&CPM_F.cp.map(c=>(CPM.P[c]||{}).name||'No CP').join(', '),CPM_F.quarter.join(', '),CPM_F.status.join(', '),CPM_F.raised.length&&('Bill raised: '+CPM_F.raised.join('/')),CPM_F.unraised.length&&('Bill not raised: '+CPM_F.unraised.join('/')),CPM_F.q&&('search "'+CPM_F.q+'"')].filter(Boolean).join(' · ');
  ws[A(0,0)]={v:'CP Booking Monitoring - Booking Log',t:'s',s:{font:font({sz:16,bold:true,color:{rgb:'0F766E'}})}};
  ws[A(1,0)]={v:'The Jain Group · made '+now.toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'})+' IST · '+rows.length+' bookings'+(fil?' · filters: '+fil:' · all bookings')
    +' · green rows = completed (CP brokerage and executive incentive paid)',t:'s',s:{font:font({italic:true,color:{rgb:'64748B'}})}};
  // section band (row 3) and headers (row 4)
  const merges=[{s:{r:0,c:0},e:{r:0,c:Math.min(N-1,11)}},{s:{r:1,c:0},e:{r:1,c:Math.min(N-1,20)}}]; let c0=0;
  SECS.forEach(s=>{ const n=s.cols.length; for(let i=0;i<n;i++) ws[A(3,c0+i)]={v:i===0?s.t:'',t:'s',s:{font:font({bold:true,sz:10,color:{rgb:'FFFFFF'}}),fill:{fgColor:{rgb:s.c}},alignment:{horizontal:'center',vertical:'center'},border:{left:i===0?{style:'medium',color:{rgb:'FFFFFF'}}:thin}}};
    if(n>1) merges.push({s:{r:3,c:c0},e:{r:3,c:c0+n-1}}); c0+=n; });
  cols.forEach((c,i)=>ws[A(4,i)]={v:c.h,t:'s',s:{font:font({bold:true,sz:10,color:{rgb:'0F172A'}}),fill:{fgColor:{rgb:c.s.l}},alignment:{horizontal:/inr|num|pct/.test(c.k)?'right':'left',vertical:'center',wrapText:true},border:{top:thin,bottom:{style:'medium',color:{rgb:c.s.c}},left:thin,right:thin}}});
  // data
  let R=5; const tot={};
  rows.forEach((r,ri)=>{ const done=cpmDone(r), cx=!r.active, band=done?'F0FDF4':(ri%2?'F8FAFC':'FFFFFF');
    cols.forEach((c,i)=>{ let v=c.f(r); const st={font:font({bold:/bold/.test(c.k),italic:cx,color:{rgb:cx?'94A3B8':'1E293B'}}),fill:{fgColor:{rgb:band}},border:box,alignment:{vertical:'center',horizontal:/inr|num|pct/.test(c.k)?'right':(c.k===ST||c.k===MS?'center':'left')}};
      let cell;
      if(v==null||v===''){ cell={v:'',t:'s',s:st}; }
      else if(c.k===D){ cell={v:serial(v),t:'n',z:'dd mmm yyyy',s:Object.assign(st,{alignment:{horizontal:'center',vertical:'center'}})}; }
      else if(/inr/.test(c.k)){ cell={v:Math.round(Number(v)),t:'n',z:INRF,s:st}; tot[i]=(tot[i]||0)+(r.active?Math.round(Number(v)):0); }
      else if(c.k===PCT){ cell={v:Number(v),t:'n',z:'0.00%',s:st}; }
      else if(c.k===NUM){ cell={v:Number(v),t:'n',z:'#,##0',s:st}; }
      else if(c.k===ST||c.k===MS){ const k=ST_C[v]||['F1F5F9','475569']; cell={v:String(v),t:'s',s:Object.assign(st,{fill:{fgColor:{rgb:cx?band:k[0]}},font:font({bold:true,sz:10,color:{rgb:cx?'94A3B8':k[1]}})})}; }
      else cell={v:String(v),t:'s',s:st};
      if(i===0&&done) cell.s.border=Object.assign({},box,{left:{style:'thick',color:{rgb:'16A34A'}}});
      ws[A(R,i)]=cell; });
    R++; });
  // totals (active bookings only)
  cols.forEach((c,i)=>ws[A(R,i)]={v:i===0?'Total (active bookings)':(tot[i]!=null?tot[i]:''),t:i===0||tot[i]==null?'s':'n',z:tot[i]!=null?INRF:undefined,
    s:{font:font({bold:true,color:{rgb:'0F172A'}}),fill:{fgColor:{rgb:'E2E8F0'}},border:{top:{style:'medium',color:{rgb:'0F766E'}},bottom:thin,left:thin,right:thin},alignment:{horizontal:i===0?'left':'right',vertical:'center'}}});
  if(N>1) merges.push({s:{r:R,c:0},e:{r:R,c:3}});
  ws['!ref']=XLSX.utils.encode_range({s:{r:0,c:0},e:{r:R,c:N-1}});
  ws['!merges']=merges;
  ws['!cols']=cols.map(c=>({wch:c.w}));
  ws['!rows']=[{hpt:26},{hpt:18},{hpt:6},{hpt:22},{hpt:32}];
  ws['!autofilter']={ref:XLSX.utils.encode_range({s:{r:4,c:0},e:{r:Math.max(5,R-1),c:N-1}})};
  ws['!views']=[{state:'frozen',xSplit:0,ySplit:5,topLeftCell:'A6'}];
  ws['!freeze']={xSplit:0,ySplit:5};
  const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,'Booking Log');
  XLSX.writeFile(wb,'CP Booking Log '+cpmToday()+'.xlsx');
};

/* ---------------------------------------------------------------- 2. CP Pending (click a CP: the Bills Not Raised table filters to it) */
let CPM_PCP='';
function cpmByCp(rows){ const g={}; rows.forEach(r=>{ const k=r.partner_id||0; (g[k]=g[k]||[]).push(r); }); return g; }
function cpmPending(){
  const g=cpmByCp(CPM.rows), sum=(a,k)=>a.reduce((t,r)=>t+(r[k]||0),0);
  const list=Object.keys(g).map(k=>{ const a=g[k], act=a.filter(r=>r.active);
    return {id:k,name:(CPM.P[k]||{}).name||'No CP',n:a.length,payable:sum(act.filter(r=>r.payable),'brok'),raised:act.filter(r=>r.po.brokerage&&r.po.brokerage.bill_date).length,
      billsPending:act.filter(r=>r.po.brokerage&&r.po.brokerage.bill_date&&!r.po.brokerage.paid_date).length,
      notRaised:act.filter(r=>!(r.po.brokerage&&r.po.brokerage.bill_date)).length,billedUnpaid:sum(act,'brokBilledUnpaid'),inc:sum(act,'incPending'),notBilled:sum(act,'brokNotBilled')+sum(act,'incNotBilled'),
      total:sum(act,'brokBilledUnpaid')+sum(act,'brokNotBilled')+sum(act,'incPending')}; }).sort((a,b)=>b.total-a.total);
  const T=list.reduce((t,x)=>{ ['n','payable','raised','billsPending','notRaised','billedUnpaid','inc','notBilled','total'].forEach(k=>t[k]+=x[k]); return t; },{n:0,payable:0,raised:0,billsPending:0,notRaised:0,billedUnpaid:0,inc:0,notBilled:0,total:0});
  const nr=CPM.rows.filter(r=>r.active&&!(r.po.brokerage&&r.po.brokerage.bill_date)&&(!CPM_PCP||String(r.partner_id||0)===CPM_PCP));
  const cpName=CPM_PCP?((CPM.P[CPM_PCP]||{}).name||'No CP'):'';
  return cpmKpis([['Brokerage billed, unpaid',cpmInrT(T.billedUnpaid),T.billsPending+' bills waiting for payment'],['Not yet billed',cpmInrT(T.notBilled),T.notRaised+' bookings without a brokerage bill'],['Executive incentive pending',cpmInrT(T.inc),''],['Total outstanding',cpmInrT(T.total),'','hi']])
    +'<div class="cpm-card"><div class="cpm-tw"><table class="cpm-t"><thead><tr><th>Channel Partner</th><th class="n">Total Bookings</th><th class="n">Brokerage Payable</th><th class="n">Bills Raised</th><th class="n">Bills Pending</th><th class="n">Bills Not Raised</th><th class="n">Brokerage Payment Pending</th><th class="n">Executive Incentive Pending</th><th class="n">Amount Not Yet Billed</th><th class="n">Total Pending</th></tr></thead><tbody>'
    +list.map(x=>'<tr class="clk'+(CPM_PCP===String(x.id)?' sel':'')+'" onclick="CPM_PCP=CPM_PCP===\''+x.id+'\'?\'\':\''+x.id+'\';cpmRedrawTab(1)"><td class="b">'+cpmEsc(x.name)+'</td><td class="n">'+x.n+'</td><td class="n">'+cpmInr(x.payable)+'</td><td class="n">'+x.raised+'</td><td class="n">'+x.billsPending+'</td><td class="n">'+x.notRaised+'</td><td class="n">'+cpmInr(x.billedUnpaid)+'</td><td class="n">'+cpmInr(x.inc)+'</td><td class="n">'+cpmInr(x.notBilled)+'</td><td class="n b">'+cpmInr(x.total)+'</td></tr>').join('')
    +'<tr class="tot"><td>Total</td><td class="n">'+T.n+'</td><td class="n">'+cpmInr(T.payable)+'</td><td class="n">'+T.raised+'</td><td class="n">'+T.billsPending+'</td><td class="n">'+T.notRaised+'</td><td class="n">'+cpmInr(T.billedUnpaid)+'</td><td class="n">'+cpmInr(T.inc)+'</td><td class="n">'+cpmInr(T.notBilled)+'</td><td class="n">'+cpmInr(T.total)+'</td></tr></tbody></table></div></div>'
    +'<div class="cpm-sec-h"><h3>Bills Not Raised'+(cpName?' · '+cpmEsc(cpName)+' <a onclick="CPM_PCP=\'\';cpmRedrawTab(1)">Show all</a>':'')+'</h3><span class="cpm-na">'+nr.length+' booking'+(nr.length===1?'':'s')+' · '+cpmInrT(nr.reduce((t,r)=>t+r.brokNotBilled+r.incNotBilled,0))+' not billed</span></div>'
    +'<div class="cpm-tw"><table class="cpm-t"><thead><tr><th>Booking Date</th><th>Channel Partner</th><th>Project</th><th>Client Name</th><th>Unit Type</th><th>Flat</th><th class="n">Consideration</th><th>10%</th><th>20%</th><th>Agreement</th><th class="n">Brokerage Not Billed</th><th class="n">Incentive Not Billed</th><th class="n">Total Not Billed</th></tr></thead><tbody>'
    +(nr.length?nr.map(r=>'<tr class="clk" onclick="cpmDrawer(\''+r.id+'\')"><td>'+cpmD(r.booking_date)+'</td><td>'+cpmEsc(r.cp||'-')+'</td><td>'+cpmEsc(r.project)+'</td><td class="b">'+cpmEsc(r.client_name)+'</td><td>'+cpmEsc(r.unit_type)+'</td><td>'+cpmEsc(r.flat)+'</td><td class="n">'+cpmInr(r.consideration)+'</td><td>'+cpmMs(r.m.p10)+'</td><td>'+cpmMs(r.m.p20)+'</td><td>'+cpmMs(r.m.agreement)+'</td><td class="n">'+cpmInr(r.brokNotBilled)+'</td><td class="n">'+cpmInr(r.incNotBilled)+'</td><td class="n b">'+cpmInr(r.brokNotBilled+r.incNotBilled)+'</td></tr>').join('')
      :'<tr><td colspan="13" class="cpm-none">Every bill is raised.</td></tr>')+'</tbody></table></div>';
}

/* ---------------------------------------------------------------- 3. Excess Brokerage (a report: never paid twice)
   Base % = what the booking's brokerage was locked at (amount / consideration). Upgraded % = the slab for the CP's FINAL
   count in that quarter and project (Gurukul + Ananta together): from the slab sheet where one exists for the date,
   otherwise the tracker's own upgraded % column. Excess = consideration x (upgraded - base), shown only when above zero. */
function cpmSlab(project,date,n){ const c=(CPM.slabs||[]).filter(s=>s.project===project&&!s.needs_confirm&&date>=s.effective_from&&(!s.effective_to||date<=s.effective_to)&&n>=s.min_count&&(s.max_count==null||n<=s.max_count));
  return c.length?Number(c[0].pct):null; }
function cpmSite(p){ return p==='Dream Gurukul'||p==='Dream Ananta'?'GA':p; }
function cpmQtrCount(r){ if(!r.partner_id) return null; return CPM.rows.filter(x=>x.partner_id===r.partner_id&&x.quarter===r.quarter&&cpmSite(x.project)===cpmSite(r.project)).length; }
function cpmExcess(){
  const rows=CPM.rows.filter(r=>r.brok!=null&&r.consideration).map(r=>{ const base=r.brok/Number(r.consideration), n=cpmQtrCount(r);
      const up=n?(cpmSlab(r.project,r.booking_date,n)!=null?cpmSlab(r.project,r.booking_date,n):(r.pct!=null?r.pct:null)):null;
      return {r:r,base:base,up:up,ex:up!=null?up-base:0}; })
    .filter(x=>x.up!=null&&x.ex>0.0001).map(x=>Object.assign(x,{amt:Number(x.r.consideration)*x.ex}));
  const T=rows.reduce((a,x)=>a+x.amt,0);
  return cpmKpis([['Bookings above their locked slab',String(rows.length),''],['Excess brokerage',cpmInrT(T),'analysis only - not a second payout','hi']])
    +'<div class="cpm-card"><div class="cpm-tw"><table class="cpm-t"><thead><tr><th>CP Name</th><th>Project</th><th>Quarter</th><th>Client Name</th><th>Flat</th><th>Booking Date</th><th class="n">Consideration</th><th class="n">Base %</th><th class="n">Upgraded %</th><th class="n">Excess %</th><th class="n">Excess Brokerage</th></tr></thead><tbody>'
    +(rows.length?rows.map(x=>'<tr class="clk" onclick="cpmDrawer(\''+x.r.id+'\')"><td class="b">'+cpmEsc(x.r.cp)+'</td><td>'+cpmEsc(x.r.project)+'</td><td>'+cpmEsc(x.r.quarter.replace('FY',''))+'</td><td>'+cpmEsc(x.r.client_name)+'</td><td>'+cpmEsc(x.r.flat)+'</td><td>'+cpmD(x.r.booking_date)+'</td><td class="n">'+cpmInr(x.r.consideration)+'</td><td class="n">'+cpmPct(x.base)+'</td><td class="n">'+cpmPct(x.up)+'</td><td class="n">'+cpmPct(x.ex)+'</td><td class="n b">'+cpmInr(x.amt)+'</td></tr>').join(''):'<tr><td colspan="11" class="cpm-none">No booking is above its locked slab.</td></tr>')
    +'</tbody></table></div></div>';
}

/* ---------------------------------------------------------------- 4. Monthly Summary (+ charts) */
function cpmBars(items,fmt,color){ const mx=Math.max(1,...items.map(i=>i[1]));
  return '<div class="cpm-bars">'+items.map(i=>'<div class="cpm-bar1"><span class="l">'+cpmEsc(i[0])+'</span><span class="b"><i style="width:'+Math.max(2,Math.round(i[1]/mx*100))+'%;background:'+(color||'#0f766e')+'"></i></span><span class="v">'+fmt(i[1])+'</span></div>').join('')+'</div>'; }
function cpmCols(items,fmt,color){ const mx=Math.max(1,...items.map(i=>i[1]));
  return '<div class="cpm-cols">'+items.map(i=>'<div class="c" title="'+cpmEsc(i[0]+': '+fmt(i[1]))+'"><span class="v">'+fmt(i[1])+'</span><span class="b" style="height:'+Math.max(3,Math.round(i[1]/mx*120))+'px;background:'+(color||'#0f766e')+'"></span><span class="l">'+cpmEsc(i[0])+'</span></div>').join('')+'</div>'; }
function cpmMonthly(){
  const f=CPM_SUM, all=CPM.rows, projects=[...new Set(all.map(r=>r.project))].sort();
  const rows=all.filter(r=>cpmAny(f.month,r.month)&&cpmAny(f.project,r.project));
  const sum=(a,fn)=>a.reduce((t,r)=>t+(fn(r)||0),0), act=rows.filter(r=>r.active);
  const lbl=m=>CPM_MON[+m.slice(5)-1]+" '"+m.slice(2,4);
  const g={}; rows.forEach(r=>{ const k=r.month+'|'+r.project; (g[k]=g[k]||[]).push(r); });
  const keys=Object.keys(g).sort().reverse();
  const trendRows=all.filter(r=>cpmAny(f.project,r.project)), byM={}; trendRows.forEach(r=>{ (byM[r.month]=byM[r.month]||[]).push(r); });
  const ms=Object.keys(byM).sort();
  const byP={}; rows.forEach(r=>{ byP[r.project]=(byP[r.project]||0)+1; });
  const paid=sum(rows,r=>r.brokPaid+r.incPaid), pend=sum(act,r=>r.brokBilledUnpaid+r.brokNotBilled+r.incPending);
  const inr=n=>n>=1e5?'₹'+(n/1e5).toFixed(1)+' L':'₹'+Math.round(n).toLocaleString('en-IN');
  return '<div class="cpm-bar cpm-bar-top">'+cpmFilterBtn('mon')+'</div>'
    +cpmKpis([['Bookings',String(rows.length),(rows.length-act.length)+' cancelled'],['Consideration',cpmInrT(sum(rows,r=>+r.consideration)),''],['Brokerage',cpmInrT(sum(rows,r=>r.brok)),''],['Executive incentive',cpmInrT(sum(rows,r=>r.incFull)),'']])
    +cpmKpis([['Paid',cpmInrT(paid),'brokerage + incentive'],['Pending',cpmInrT(pend),'brokerage + incentive','hi']])
    +'<div class="cpm-charts">'
    +'<div class="cpm-chart"><h4>Bookings by month</h4>'+cpmCols(ms.map(m=>[lbl(m),byM[m].length]),n=>String(n))+'</div>'
    +'<div class="cpm-chart"><h4>Brokerage by month</h4>'+cpmCols(ms.map(m=>[lbl(m),byM[m].reduce((t,r)=>t+(r.brok||0),0)]),inr,'#6366f1')+'</div>'
    +'<div class="cpm-chart"><h4>Bookings by project</h4>'+cpmBars(Object.keys(byP).sort((a,b)=>byP[b]-byP[a]).map(p=>[p,byP[p]]),n=>String(n),'#0ea5e9')+'</div>'
    +'<div class="cpm-chart"><h4>Paid vs pending</h4>'+cpmBars([['Paid',paid],['Pending',pend]],inr,'#16a34a')+'</div></div>'
    +'<div class="cpm-card"><div class="cpm-tw"><table class="cpm-t"><thead><tr><th>Month</th><th>Project</th><th class="n">Bookings</th><th class="n">Active</th><th class="n">Cancelled</th><th class="n">Consideration</th><th class="n">Brokerage</th><th class="n">Executive Incentive</th><th class="n">Paid</th><th class="n">Pending</th></tr></thead><tbody>'
    +keys.map(k=>{ const a=g[k], ac=a.filter(r=>r.active);
      return '<tr><td class="b">'+lbl(k.split('|')[0])+'</td><td>'+cpmEsc(k.split('|')[1])+'</td><td class="n">'+a.length+'</td><td class="n">'+ac.length+'</td><td class="n">'+(a.length-ac.length)+'</td><td class="n">'+cpmInr(sum(a,r=>+r.consideration))+'</td><td class="n">'+cpmInr(sum(a,r=>r.brok))+'</td><td class="n">'+cpmInr(sum(a,r=>r.incFull))+'</td><td class="n">'+cpmInr(sum(a,r=>r.brokPaid+r.incPaid))+'</td><td class="n b">'+cpmInr(sum(ac,r=>r.brokBilledUnpaid+r.brokNotBilled+r.incPending))+'</td></tr>'; }).join('')
    +'</tbody></table></div></div>';
}

/* ---------------------------------------------------------------- 5. Partner Summary (click a CP: its detail) */
function cpmPartners(){
  const g=cpmByCp(CPM.rows), sum=(a,k)=>a.reduce((t,r)=>t+(+r[k]||0),0);
  let list=Object.keys(g).map(k=>{ const a=g[k], act=a.filter(r=>r.active);
    return {id:k,name:(CPM.P[k]||{}).name||'No CP',n:a.length,act:act.length,can:a.length-act.length,proj:new Set(a.map(r=>r.project)).size,cons:sum(a,'consideration'),brok:sum(a,'brok'),inc:sum(a,'incFull'),
      bPaid:sum(a,'brokPaid'),bPend:sum(act,'brokBilledUnpaid')+sum(act,'brokNotBilled'),iPaid:sum(a,'incPaid'),iPend:sum(act,'incPending')}; });
  list.forEach(x=>x.total=x.bPend+x.iPend);
  const q=CPM_PS.q.toLowerCase(); if(q) list=list.filter(x=>x.name.toLowerCase().indexOf(q)!==-1);
  const s=CPM_PS.sort; list.sort((a,b)=>s==='name'?a.name.localeCompare(b.name):(b[s]||0)-(a[s]||0));
  const hd=[['name','Channel Partner'],['n','Total Bookings'],['act','Active'],['can','Cancelled'],['proj','Projects'],['cons','Consideration'],['brok','Brokerage Earned'],['bPaid','Brokerage Paid'],['bPend','Brokerage Pending'],['inc','Exec Incentive'],['iPaid','Incentive Paid'],['iPend','Incentive Pending'],['total','Total Outstanding']];
  return '<div class="cpm-card"><div class="cpm-bar"><div class="cpm-search"><i class="fa-solid fa-magnifying-glass"></i><input value="'+cpmEsc(CPM_PS.q)+'" placeholder="Search a channel partner" oninput="CPM_PS.q=this.value;cpmRedrawTab(4);const i=document.querySelector(\'.cpm-search input\');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length);}"></div></div>'
    +'<div class="cpm-tw"><table class="cpm-t"><thead><tr>'+hd.map((h,i)=>'<th class="srt'+(i?' n':'')+'" onclick="CPM_PS.sort=\''+h[0]+'\';cpmRedrawTab(4)">'+h[1]+(CPM_PS.sort===h[0]?' <i class="fa-solid fa-arrow-down-wide-short"></i>':'')+'</th>').join('')+'</tr></thead><tbody>'
    +list.map(x=>'<tr class="clk" onclick="cpmPartnerDetail(\''+x.id+'\')"><td class="b">'+cpmEsc(x.name)+'</td><td class="n">'+x.n+'</td><td class="n">'+x.act+'</td><td class="n">'+x.can+'</td><td class="n">'+x.proj+'</td><td class="n">'+cpmInr(x.cons)+'</td><td class="n">'+cpmInr(x.brok)+'</td><td class="n">'+cpmInr(x.bPaid)+'</td><td class="n">'+cpmInr(x.bPend)+'</td><td class="n">'+cpmInr(x.inc)+'</td><td class="n">'+cpmInr(x.iPaid)+'</td><td class="n">'+cpmInr(x.iPend)+'</td><td class="n b">'+cpmInr(x.total)+'</td></tr>').join('')
    +'</tbody></table></div></div>';
}
window.cpmPartnerDetail=function(pid){ const rows=CPM.rows.filter(r=>String(r.partner_id||0)===String(pid)), p=CPM.P[pid]||{name:'No CP'}, sum=(fn)=>rows.reduce((t,r)=>t+(fn(r)||0),0);
  const ems=(p.primary_email?[p.primary_email]:[]).concat(p.extra_emails||[]);
  cpmPanel('<div class="cpm-ph2"><div><h3>'+cpmEsc(p.name)+'</h3><div class="cpm-na">'+cpmEsc(ems.join(' · ')||'No email saved')+'</div></div></div>'
    +cpmKpis([['Bookings',String(rows.length),rows.filter(r=>!r.active).length+' cancelled'],['Brokerage earned',cpmInrT(sum(r=>r.brok)),''],['Brokerage paid',cpmInrT(sum(r=>r.brokPaid)),''],['Outstanding',cpmInrT(sum(r=>r.active?r.brokBilledUnpaid+r.brokNotBilled+r.incPending:0)),'','hi']])
    +'<div class="cpm-tw" style="margin-top:14px"><table class="cpm-t"><thead><tr><th>Booking Date</th><th>Project</th><th>Client</th><th>Flat</th><th class="n">Consideration</th><th class="n">Brokerage</th><th>Payable</th><th>Bill</th><th>Payout</th><th>Exec 50%</th><th>Exec Full</th><th>Unit</th></tr></thead><tbody>'
    +rows.map(r=>'<tr class="clk" onclick="cpmDrawer(\''+r.id+'\')"><td>'+cpmD(r.booking_date)+'</td><td>'+cpmEsc(r.project)+'</td><td class="b">'+cpmEsc(r.client_name)+'</td><td>'+cpmEsc(r.flat)+'</td><td class="n">'+cpmInr(r.consideration)+'</td><td class="n">'+cpmInr(r.brok)+'</td><td>'+cpmSt(r.payable?'Yes':'No')+'</td><td>'+cpmD((r.po.brokerage||{}).bill_date)+'</td><td>'+cpmSt(r.bPay.st)+'</td><td>'+cpmSt(r.e50.st)+'</td><td>'+cpmSt(r.eFull.st)+'</td><td>'+cpmSt(r.unit_status)+'</td></tr>').join('')
    +'</tbody></table></div>');
};

/* ---------------------------------------------------------------- the booking drawer: every field, milestone history, audit history */
function cpmPanel(html){ let p=$('cpmPanel'); if(!p){ p=document.createElement('div'); p.id='cpmPanel'; document.body.appendChild(p); }
  p.innerHTML='<div class="cpm-pbg" onclick="cpmPanelClose()"></div><div class="cpm-pin"><button class="cpm-px" onclick="cpmPanelClose()"><i class="fa-solid fa-xmark"></i></button>'+html+'</div>'; document.body.style.overflow='hidden'; }
window.cpmPanelClose=function(){ const p=$('cpmPanel'); if(p) p.remove(); document.body.style.overflow=''; };
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&$('cpmPanel')) cpmPanelClose(); });
// link a booking that is not in Farvision yet (e.g. from the CRM) to its Farvision booking by hand
window.cpmFvPick=async function(id){ const r=CPM.rows.find(x=>x.id===id); if(!r) return;
  const {data,error}=await sb.schema('cpm').rpc('fv_candidates',{p_from:'2026-04-01'}); if(error){ toast(error.message,'err'); return; }
  const C=(data||[]).sort((a,b)=>Math.abs(new Date(a.booking_date)-new Date(r.booking_date))-Math.abs(new Date(b.booking_date)-new Date(r.booking_date))).slice(0,40);
  cpmPanel('<div class="cpm-ph2"><div><h3>Link '+cpmEsc(r.client_name)+' to Farvision</h3><div class="cpm-na">Farvision bookings of this year not in the Booking Log yet, nearest to '+cpmD(r.booking_date)+' first. The flat, consideration and milestones then come from Farvision.</div></div></div>'
    +(C.length?'<table class="cpm-crmt"><thead><tr><th>Booked</th><th>Client</th><th>Project</th><th>Flat</th><th></th></tr></thead><tbody>'+C.map(c=>'<tr><td>'+cpmD(c.booking_date)+'</td><td class="b">'+cpmEsc(c.customer)+'<div class="cpm-na">'+cpmEsc(c.booking_no)+'</div></td><td>'+cpmEsc(c.project)+'</td><td>'+cpmEsc(c.flat)+'</td><td><button class="cpm-btn" onclick="cpmFvLink(\''+id+'\',\''+cpmEsc(c.booking_no)+'\',this)">Link</button></td></tr>').join('')+'</tbody></table>'
      :'<div class="cpm-none">No Farvision booking of this year is waiting to be linked.</div>')); };
window.cpmFvLink=async function(id,fv,btn){ if(btn) btn.disabled=true;
  const {error}=await sb.schema('cpm').rpc('link_fv',{p_id:id,p_fv:fv});
  if(error){ if(btn) btn.disabled=false; toast(/link_fv|schema cache|does not exist/i.test(error.message)?'Linking by hand is set up tonight after 20:10 IST':error.message,'err'); return; }
  toast('Linked to Farvision '+fv,'ok'); cpmPanelClose(); cpmReload(); };
/* ---------------------------------------------------------------- 2 Dec 2026 (Ayush): one booking = its own page
   Opened by clicking its row anywhere in Booking Monitoring (route cp_monitor/b/<tab>/<booking id>). Clicking the
   client's NAME instead opens their Booking Form + Cost Sheet (the file uploaded in the "Receiving Booking Form" flow). */
window.cpmDrawer=function(id){ const b=$('cpmBody'), ti=b?(b.getAttribute('data-ti')||0):(location.hash.split('/')[2]||0); cpmPanelClose(); navTo('cp_monitor/b/'+ti+'/'+id); };
window.cpmRowClick=function(e,id){ if(e&&e.target&&e.target.closest('input,select,textarea,button,a,label,.cpm-ed,.cpm-cb,.cpm-lk,.cpm-lnk')) return; cpmDrawer(id); };
// the client's Booking Form + Cost Sheet: one file opens straight away, several are listed to choose from
// 2 Dec 2026 (Ayush): ONLY the Booking Form and the Cost Sheet - never the KYC / ID cards or the payment proofs.
// The upload is one PDF holding everything; the AI reader of the Booking Form flow noted each part and its pages in order
// (result.read.documents_seen), so those pages are cut out here with pdf-lib. A file the reader could not split is not opened.
// cut on the server (edge function cp-booking-form): the browser cannot read the S3 file itself
window.cpmForm=async function(e,id){ if(e) e.stopPropagation();
  const tab=typeof openPendingTab==='function'?openPendingTab():null, shut=()=>{ if(tab) try{ tab.close(); }catch(_e){} };
  try{
    const {data:{session}}=await sb.auth.getSession();
    const res=await fetch(SUPABASE_URL+'/functions/v1/cp-booking-form',{method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+((session&&session.access_token)||''),'apikey':SUPABASE_KEY},body:JSON.stringify({id:id})});
    if(!res.ok){ const o=await res.json().catch(()=>({})); shut();
      toast(o.error==='none'?'No Booking Form for this customer in the Booking Form flow yet - it opens here once the form is submitted there'
        :o.error==='unsplit'?'This booking file could not be split into Booking Form / Cost Sheet pages by the AI reader, so it is not opened (it also holds KYC and payment proofs)'
        :'Could not open the Booking Form: '+(o.error||res.status),'warn'); return; }
    const url=URL.createObjectURL(await res.blob());
    if(tab&&!tab.closed){ tab.location.href=url; } else window.open(url,'_blank');
  }catch(err){ shut(); toast('Could not open the Booking Form: '+(err.message||err),'err'); }
};
// 2 Dec 2026 (Ayush: "too noisy, so many containers"): ONE calm sheet - a header, one summary line, the progress line,
// one payouts table, two plain columns of details, the form check only where it differs, history folded away.
function cpmBookingPage(r,ti){
  const kv=(k,v)=>'<div class="bp-kv"><span>'+k+'</span><b>'+(v==null||v===''?'<i class="cpm-na">-</i>':v)+'</b></div>';
  const link=(CPM.links||{})[r.id];
  const stp=(on,lab,d)=>'<div class="bp-s'+(on?' on':'')+'"><i></i><span>'+lab+'</span><small>'+(on?(d?cpmD(d):'Done'):'Pending')+'</small></div>';
  const prow=(lab,k,st,dl)=>{ const p=r.po[k]||{};
    return '<tr><td><b>'+lab+'</b></td><td>'+cpmSt(st.st)+'</td><td>'+(cpmStep(p.doc_id)||CPM_NA)+'</td>'
      +'<td>'+(cpmD(p.bill_date)||'<span class="cpm-na">-</span>')+'<div class="bp-sm">'+dl+'</div></td><td>'+(p.doc_id?cpmDocId(p.doc_id):'<span class="cpm-na">-</span>')+'</td>'
      +'<td>'+(cpmD(p.paid_date)||'<span class="cpm-na">-</span>')+'</td><td class="n">'+(st.days==null?'<span class="cpm-na">-</span>':st.days)+'</td></tr>'; };
  return '<div class="bp">'
    +'<a class="bp-back" onclick="navTo(\'cp_monitor/b/'+ti+'\')"><i class="fa-solid fa-arrow-left"></i> Booking Monitoring</a>'
    +'<div class="bp-head"><div><h1>'+cpmEsc(r.client_name)+'</h1>'
      +'<div class="bp-sub">'+cpmEsc(r.project)+' · '+cpmEsc(r.flat||'-')+(r.unit_type?' · '+cpmEsc(r.unit_type):'')+' · booked '+cpmD(r.booking_date)+' · '+cpmEsc(r.cp||'No channel partner')+' '+cpmSt(r.unit_status)+'</div></div>'
      +'<div class="bp-act"><button class="cpm-btn" onclick="cpmForm(event,\''+r.id+'\')"><i class="fa-regular fa-file-pdf"></i> Booking Form & Cost Sheet</button>'
      +(link?'<button class="cpm-btn ghost" title="Copy the Executive Incentive Claim link" onclick="cpmExecLink(\''+r.id+'\')"><i class="fa-regular fa-copy"></i></button>':'')+'</div></div>'
    +(r.active&&r.review?'<div class="bp-note"><i class="fa-solid fa-circle-info"></i> '+cpmEsc(r.review)+'</div>':'')
    +'<div class="bp-sum">'
      +'<div><span>Consideration</span><b>'+cpmInrT(r.consideration)+'</b></div>'
      +'<div><span>Brokerage</span><b>'+cpmInrT(r.brok)+'</b>'+(r.pct!=null?'<small>'+(Math.round(r.pct*10000)/100)+'% · #'+(r.qtr||'-')+' in quarter</small>':'')+'</div>'
      +'<div><span>Executive incentive</span><b>'+cpmInrT(r.incFull)+'</b>'+(r.cp_executive?'<small>'+cpmEsc(r.cp_executive)+'</small>':'')+'</div>'
      +'<div><span>Brokerage payable</span><b class="'+(r.payable?'y':'')+'">'+(r.payable?'Yes':'Not yet')+'</b></div></div>'
    +'<div class="bp-prog">'+stp(r.m.p10,'10% paid',r.m.p10_date)+stp(r.m.p20,'20% paid',r.m.p20_date)+stp(r.m.agreement,'Agreement',r.m.agreement_date)
      +stp(!!(r.po.brokerage||{}).bill_date,'CP bill raised',(r.po.brokerage||{}).bill_date)+stp(!!(r.po.brokerage||{}).paid_date,'CP paid',(r.po.brokerage||{}).paid_date)+'</div>'
    +'<h3 class="bp-h">Payouts</h3>'
    +'<table class="bp-t"><thead><tr><th></th><th>Status</th><th>Invoice Processing</th><th>Bill / invoice date</th><th>Doc ID</th><th>Paid</th><th class="n">Days</th></tr></thead><tbody>'
      +prow('CP brokerage','brokerage',r.bPay,'entered in Invoice Processing')
      +(r.fullClaim?'<tr><td><b>Executive 50%</b></td><td colspan="6" class="cpm-na">Claimed as Full 100% - see below</td></tr>':prow('Executive 50%','exec50',r.e50,'claim form'))
      +prow('Executive full'+(r.fullClaim?' (100%)':''),'execfull',r.eFull,'claim form')+'</tbody></table>'
    +'<h3 class="bp-h">Details</h3><div class="bp-cols"><div>'
      +kv('Flat',cpmEsc(r.flat))+kv('Unit type',cpmEsc(r.unit_type))+kv('Area',r.sba!=null?Number(r.sba).toLocaleString('en-IN')+' sq ft':null)
      +kv('Rate',r.rate!=null?'₹'+Number(r.rate).toLocaleString('en-IN')+' / sq ft':null)+kv('Discount',+r.discount>0?cpmInr(r.discount):'None')
      +kv('Total cost',r.total_cost!=null?cpmInr(r.total_cost):null)+kv('Car parking',r.car_parking==null?null:r.car_parking?'Yes':'No')
      +kv('Cancellation',r.cancellation_date?cpmD(r.cancellation_date):null)+'</div><div>'
      +kv('Channel partner',cpmEsc(r.cp))+kv('CP executive',cpmEsc(r.cp_executive))+kv('CP email',cpmEsc(r.cp_email))
      +kv('Farvision',r.fv_booking_no?cpmEsc(r.fv_booking_no):'<span class="cpm-na">Not linked</span> <a class="cpm-lk" onclick="cpmFvPick(\''+r.id+'\')">Link</a>')
      +kv('Quarter',cpmEsc((r.quarter||'').replace('FY',''))+' · '+cpmQtrCount(r)+' bookings now')+kv('Slab sheet',cpmEsc(r.br&&r.br.config_version))
      +kv('Emails to CP',CPM.emails.filter(e=>e.booking_id===r.id).map(e=>cpmEsc((e.kind==='cancellation'?'Cancellation':e.kind==='team_reminder'?'CP Team reminder':'Invoice request')+' · '+e.status)).join('<br>')||'None')+'</div></div>'
    +'<div id="cpmBpForm" class="bp-form cpm-na">Checking against the Booking Form…</div>'
    +(r.note?'<div class="bp-foot">'+cpmEsc(r.note)+'</div>':'')
    +'</div>';
}
// the Booking Form against the Booking Log: one line when they agree, the differences when they do not
async function cpmBookingPageFill(r){ const id=r.id;
  sb.schema('cpm').rpc('booking_form',{p_id:id}).then(({data,error})=>{ const el=$('cpmBpForm'); if(!el) return;
    if(error){ el.textContent=error.message; return; }
    if(!data||!data.found){ el.innerHTML='<i class="fa-regular fa-file"></i> No Booking Form found for this customer in the Booking Form flow'; return; }
    const fc=data.consideration!=null?+data.consideration:null, diff=fc!=null&&r.consideration!=null?Math.round(+r.consideration-fc):null;
    const parkF=data.parking&&!/^nil$/i.test(data.parking), d=[];
    if(diff) d.push('Consideration: form '+cpmInrT(fc)+' → now '+cpmInrT(r.consideration)+' <b class="'+(diff>0?'up':'down')+'">'+(diff>0?'+':'−')+cpmInrT(Math.abs(diff))+'</b>');
    if(r.car_parking!=null&&parkF!==!!r.car_parking) d.push('Car parking: form '+(parkF?cpmEsc(data.parking):'none')+' → now '+(r.car_parking?'Yes':'No'));
    if(data.area&&r.sba!=null&&Math.abs(+String(data.area).replace(/[^0-9.]/g,'')-+r.sba)>1) d.push('Area: form '+cpmEsc(data.area)+' → now '+Number(r.sba).toLocaleString('en-IN'));
    el.className='bp-form'; el.innerHTML='<i class="fa-regular fa-file-lines"></i> Booking Form #'+cpmEsc(data.case_no)+' · '+cpmD(data.submitted)
      +(d.length?' — differs:<ul>'+d.map(x=>'<li>'+x+'</li>').join('')+'</ul>':' — <span class="ok">matches the Booking Log</span>');
  });
};

/* ---------------------------------------------------------------- settings: the 7-day monitoring threshold and the contract's term */
window.cpmSettings=function(btn){ if(CPM_POP&&CPM_POP.btn===btn){ cpmPopClose(); return; } CPM_POP={btn:btn};
  cpmPopShow(btn,'<div class="cpm-ph">Settings</div><div style="padding:4px 8px 8px"><label class="cpm-sl">Payment monitoring threshold (calendar days)<input id="cpmSt1" type="number" min="1" value="'+cpmEsc(CPM.set.pay_target_days||7)+'"></label>'
    +'<label class="cpm-sl">Contract payment term (working days after invoice)<input id="cpmSt2" type="number" min="1" value="'+cpmEsc(CPM.set.contract_pay_working_days||14)+'"></label>'
    +'<div class="cpm-na" style="margin:4px 0 10px">The threshold colours On time / Late here. The contract term (from the slab sheet) is shown to CPs; it does not change any status.</div>'
    +'<button class="cpm-btn" style="width:100%;justify-content:center" onclick="cpmSettingsSave()">Save</button></div>',300); };
window.cpmSettingsSave=async function(){ const a=+($('cpmSt1')||{}).value, b=+($('cpmSt2')||{}).value; if(!(a>0&&b>0)){ toast('Enter numbers above 0','warn'); return; }
  const S=sb.schema('cpm'); const r=await S.from('settings').upsert([{key:'pay_target_days',value:String(a),updated_by:state.email,updated_at:new Date().toISOString()},{key:'contract_pay_working_days',value:String(b),updated_by:state.email,updated_at:new Date().toISOString()}],{onConflict:'key'});
  if(r.error){ toast(r.error.message,'err'); return; } cpmPopClose(); toast('Saved','ok'); cpmReload(); };

/* ---------------------------------------------------------------- landing: the two cards */
async function cpmLanding(v){
  v.innerHTML=cpmHead('CP Monitoring',false)+'<div class="loader"><div class="spin"></div></div>';
  let nb='', np='';
  try{ const S=sb.schema('cpm'); const [b,p,e]=await Promise.all([S.from('bookings').select('id',{count:'exact',head:true}),S.from('cp_portals').select('id',{count:'exact',head:true}),S.from('cp_portals').select('id',{count:'exact',head:true}).eq('status','Enabled')]);
    nb=(b.count||0)+' bookings'; np=(p.error||e.error||!p.count)?'Being set up tonight':(e.count||0)+' of '+(p.count||0)+' portals enabled'; }catch(_e){}
  if(PAGE!=='cp_monitor') return;
  v.innerHTML=cpmHead('CP Monitoring',false)+'<div class="cpm-cards">'
    +'<div class="cpm-card2" onclick="navTo(\'cp_monitor/b/0\')"><div class="ic" style="background:#ecfdf5;color:#0f766e"><i class="fa-solid fa-chart-column"></i></div><h2>Booking Monitoring</h2><p>Channel Partner bookings, brokerage, executive incentives, invoices and payments.</p><div class="m">'+cpmEsc(nb)+'</div><span class="go">Open <i class="fa-solid fa-arrow-right"></i></span></div>'
    +'<div class="cpm-card2" onclick="navTo(\'cp_monitor/p/0\')"><div class="ic" style="background:#eef2ff;color:#4f46e5"><i class="fa-solid fa-globe"></i></div><h2>Page Monitoring</h2><p>Each Channel Partner\'s own portal: links, project information, rewards, media and documents.</p><div class="m">'+cpmEsc(np)+'</div><span class="go">Open <i class="fa-solid fa-arrow-right"></i></span></div>'
    +(wamAllowed()?'<div class="cpm-card2" onclick="navTo(\'cp_monitor/w/0\')"><div class="ic" style="background:#f0fdf4;color:#16a34a"><i class="fa-brands fa-whatsapp"></i></div><h2>WhatsApp Monitoring</h2><p>Message Channel Partners from the official Jain Group number: templates, campaigns, replies and reports.</p><div class="m">Templates, campaigns, inbox</div><span class="go">Open <i class="fa-solid fa-arrow-right"></i></span></div>':'')
    +'</div>';
}

const CPM_CSS='<style>'
+'.cpm-head{margin-bottom:6px}.cpm-card{margin-top:14px}'
+'.cpm-bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:14px 0 12px}.cpm-bar-top{margin:14px 0 0}.cpm-sp{flex:1}'
+'.cpm-search{position:relative;flex:1 1 240px;max-width:360px}.cpm-search i{position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--slate);font-size:12px}.cpm-search input{width:100%;height:38px;border:1px solid var(--line);border-radius:10px;padding:0 10px 0 32px;font:inherit;font-size:13px;background:#fff}'
+'.cpm-search input:focus{outline:none;border-color:#0f766e;box-shadow:0 0 0 3px rgba(15,118,110,.13)}'
+'.cpm-btn{height:38px;border:1px solid var(--line);border-radius:10px;background:#fff;padding:0 13px;font:inherit;font-size:13px;font-weight:500;color:var(--ink);cursor:pointer;display:inline-flex;align-items:center;gap:7px;transition:.15s}.cpm-btn:hover{border-color:#99d5cc;color:#0f766e}'
+'.cpm-fbtn .cv{font-size:9px;color:#94a3b8;margin-left:2px}.cpm-fbtn b{background:#0f766e;color:#fff;border-radius:999px;font-size:11px;min-width:18px;height:18px;display:inline-flex;align-items:center;justify-content:center;padding:0 5px}.cpm-fbtn.on{border-color:#0f766e;color:#0f766e}'
+'.cpm-pop{position:fixed;z-index:9999;background:#fff;border:1px solid #e2e8f0;border-radius:12px;box-shadow:0 12px 32px rgba(15,23,42,.16);overflow:auto;padding:6px;font-size:13px;animation:cpmPopIn .14s ease-out;box-sizing:border-box}'
+'@keyframes cpmPopIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}'
+'.cpm-ph{display:flex;justify-content:space-between;align-items:center;padding:6px 8px 8px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:#64748b}.cpm-ph a{cursor:pointer;color:#0f766e;text-transform:none;letter-spacing:0;font-size:12px;font-weight:600}'
+'.cpm-ps{border-radius:9px}.cpm-ps.open{background:#f8fafc}.cpm-psh{display:flex;align-items:center;gap:8px;padding:9px 10px;border-radius:9px;cursor:pointer}.cpm-psh:hover{background:#f1f5f9}'
+'.cpm-psh span{font-weight:600;color:var(--ink);flex:none}.cpm-psh em{font-style:normal;color:#94a3b8;margin-left:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:140px;font-size:12.5px}.cpm-psh em.set{color:#0f766e;font-weight:600}.cpm-psh i{font-size:9px;color:#94a3b8}'
+'.cpm-pl{padding:2px 4px 6px;max-height:260px;overflow:auto}.cpm-pq{width:100%;height:34px;border:1px solid var(--line);border-radius:8px;padding:0 10px;font:inherit;font-size:13px;margin:2px 0 6px;box-sizing:border-box}.cpm-pq:focus{outline:none;border-color:#0f766e;box-shadow:0 0 0 3px rgba(15,118,110,.13)}'
+'.cpm-po{display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:7px;cursor:pointer;color:var(--ink)}.cpm-po:hover{background:#ecfdf5}.cpm-po.sel{font-weight:600;color:#0f766e}.cpm-po i{margin-left:auto;font-size:11px;color:#0f766e}.cpm-po i.cpm-ck{margin-left:0;font-size:14px;color:#94a3b8}.cpm-po.sel i.cpm-ck{color:#0f766e}.cpm-po small{margin-left:auto;font-size:10.5px;color:#94a3b8}'
+'.cpm-po.add{color:#0f766e;font-weight:600}.cpm-po.add i{margin:0;font-size:11px}.cpm-pe{padding:10px;color:#94a3b8;font-size:12px}'
+'.cpm-cb{height:30px;border:1px solid var(--line);border-radius:8px;background:#fff;padding:0 9px 0 10px;font:inherit;font-size:12.5px;font-weight:600;color:var(--ink);cursor:pointer;display:inline-flex;align-items:center;gap:8px;min-width:140px;max-width:190px;justify-content:space-between;transition:.15s}'
+'.cpm-cb span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cpm-cb i{font-size:9px;color:#94a3b8}.cpm-cb:hover{border-color:#0f766e}.cpm-cb.empty{color:#94a3b8;font-weight:400}'
+'.cpm-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin-top:14px}.cpm-kpi{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px 16px}'
+'.cpm-kpi .l{font-size:12px;color:var(--slate);font-weight:600}.cpm-kpi .v{font-size:22px;font-weight:700;margin-top:6px;color:var(--ink);font-variant-numeric:tabular-nums}.cpm-kpi .s{font-size:11.5px;color:var(--slate);margin-top:3px}.cpm-kpi.hi .v{color:#0f766e}'
+'.cpm-tw{overflow-x:auto;background:#fff;border:1px solid var(--line);border-radius:12px}'
+'.cpm-t{border-collapse:separate;border-spacing:0;font-size:12.5px;width:100%}.cpm-t th{background:#f8fafc;color:#475569;font-size:11px;font-weight:700;text-align:left;padding:9px 10px;border-bottom:1px solid var(--line);white-space:nowrap}'
+'.cpm-t th.n,.cpm-t td.n{text-align:right}.cpm-t th.srt{cursor:pointer}.cpm-t th.srt:hover{color:#0f766e}'
+'.cpm-t tr.g th{background:#fff;color:#0f172a;font-size:12px;font-weight:700;cursor:pointer;user-select:none;padding:11px 10px;border-left:1px solid #eef2f7}.cpm-t tr.g th:first-child{border-left:0}'
+'.cpm-t tr.g th i{font-size:9px;color:#94a3b8;margin-right:6px}.cpm-t tr.g th span{font-weight:500;color:#94a3b8;margin-left:6px;font-size:11px}.cpm-t tr.g th:hover,.cpm-t tr.g th:hover i{color:#0f766e}'
+'.cpm-t .gs{border-left:1px solid #eef2f7}'
+'.cpm-t td{padding:8px 10px;border-bottom:1px solid #f1f5f9;white-space:nowrap;vertical-align:middle}.cpm-t td.n{font-variant-numeric:tabular-nums}.cpm-t td.b{font-weight:600}.cpm-t tbody tr:hover td{background:#fafcff}'
+'.cpm-t tr.cx td{color:#94a3b8;background:#fafafa}.cpm-t tr.cx .cpm-cl{text-decoration:line-through}.cpm-t tr.tot td{font-weight:700;background:#f8fafc}'
+'.cpm-cl{font-weight:600;max-width:260px;overflow:hidden;text-overflow:ellipsis}.cpm-i{color:#94a3b8;font-size:11px;cursor:help}'
+'.cpm-t th.w,.cpm-t td.w{min-width:250px}.cpm-pb{display:flex;align-items:center;gap:4px;width:100%}.cpm-pb span{flex:1;text-align:center;font-size:10.5px;font-weight:600;padding:3px 4px;border-radius:5px;background:#f1f5f9;color:#94a3b8}'
+'.cpm-pb span.on{background:#dcfce7;color:#166534}.cpm-pb b{flex:none;width:64px;text-align:center;font-size:11px;padding:3px 0;border-radius:999px;background:#f1f5f9;color:#64748b}.cpm-pb.yes b{background:#16a34a;color:#fff}'
+'.cpm-dots{display:inline-flex;gap:3px;vertical-align:middle;margin-right:6px}.cpm-dots i{width:8px;height:8px;border-radius:50%;background:#e2e8f0}.cpm-dots i.on{background:#16a34a}'
+'.cpm-st{display:inline-block;font-size:11px;font-weight:700;padding:2px 9px;border-radius:999px}.cpm-st.g{background:#dcfce7;color:#166534}.cpm-st.a{background:#f1f5f9;color:#64748b}.cpm-st.r{background:#fee2e2;color:#b91c1c}.cpm-st.n{background:#f1f5f9;color:#64748b}'
+'.cpm-ed{display:inline-flex;align-items:center;gap:4px}.cpm-ed input{height:30px;border:1px solid var(--line);border-radius:8px;padding:0 8px;font:inherit;font-size:12.5px;font-weight:600;color:var(--ink);background:#fff}'
+'.cpm-ed input[type=date]{width:130px;padding:0 6px}.cpm-ed input:focus{outline:none;border-color:#0f766e;box-shadow:0 0 0 3px rgba(15,118,110,.13)}.cpm-ed input::placeholder{font-weight:400;color:#94a3b8}'
+'.cpm-ok,.cpm-x{width:28px;height:28px;border-radius:7px;border:1px solid var(--line);background:#fff;display:none;align-items:center;justify-content:center;cursor:pointer;font-size:12px;color:#475569}'
+'.cpm-ed.dirty .cpm-ok,.cpm-ed.dirty .cpm-x{display:inline-flex}.cpm-ed.dirty .cpm-ok{background:#0f766e;border-color:#0f766e;color:#fff}.cpm-ed.dirty input{border-color:#0f766e}'
+'.cpm-lk{color:#0f766e;font-weight:600;cursor:pointer}.cpm-lk:hover{text-decoration:underline}.cpm-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}'
+'.cpm-na{color:#94a3b8;font-size:12px}.cpm-none{text-align:center;color:var(--slate);padding:24px!important}'
+'.cpm-back{display:inline-flex;align-items:center;gap:8px;height:34px;padding:0 14px;margin-bottom:10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#334155;font-size:13px;font-weight:600;font-family:inherit;cursor:pointer;box-shadow:0 1px 2px rgba(15,23,42,.06);transition:.15s}.cpm-back:hover{border-color:#0f766e;color:#0f766e;background:#f0fdfa}.cpm-crm{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 12px;padding:10px 14px;border:1px solid #fcd34d;background:#fffbeb;border-radius:10px;font-size:13px;color:#78350f}.cpm-crm b{color:#92400e}.cpm-tag{display:inline-block;margin-left:6px;padding:1px 7px;border-radius:999px;font-size:10.5px;font-weight:600;background:#fef3c7;color:#92400e;white-space:nowrap}.cpm-crmt{width:100%;border-collapse:collapse}.cpm-crmt td{padding:9px 10px;border-bottom:1px solid #eef2f6;font-size:13px;vertical-align:top}.cpm-crmt th{padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#64748b;border-bottom:1px solid #e2e8f0}.cpm-hb{display:flex;gap:8px;flex-wrap:wrap}'
+'.cpm-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:20px;margin-top:18px}'
+'.cpm-card2{background:#fff;border:1px solid var(--line);border-radius:18px;padding:28px;cursor:pointer;transition:.18s;position:relative;min-height:220px;display:flex;flex-direction:column}'
+'.cpm-card2:hover{border-color:#0f766e;box-shadow:0 12px 32px rgba(15,23,42,.08);transform:translateY(-2px)}.cpm-card2 .ic{width:52px;height:52px;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:22px}'
+'.cpm-card2 h2{margin:18px 0 6px;font-size:20px}.cpm-card2 p{margin:0;color:var(--slate);font-size:14px;line-height:1.55}.cpm-card2 .m{margin-top:14px;font-size:13px;font-weight:600;color:var(--ink2)}.cpm-card2 .go{margin-top:auto;padding-top:16px;color:#0f766e;font-weight:600;font-size:13.5px}'
+'.cpm-t tr.clk{cursor:pointer}.cpm-t tr.sel td{background:#ecfdf5!important}.cpm-lnk{cursor:pointer}.cpm-lnk:hover{color:#0f766e;text-decoration:underline}'
+'.cpm-badge{background:#0f766e;color:#fff;border-radius:999px;font-size:11px;padding:0 7px;margin-left:2px}'
+'.cpm-pager{display:flex;align-items:center;gap:10px;justify-content:flex-end;margin-top:10px;font-size:12.5px;color:var(--slate)}.cpm-pager .cpm-btn{height:30px;padding:0 10px}.cpm-pager .cpm-btn:disabled{opacity:.4;cursor:default}'
+'/* 2 Dec 2026 (Ayush): pager beside Excel, Updates tab, completed rows, sticky section + column headers */.cpm-bar .cpm-pager{margin-top:0;margin-left:4px}.cpm-badge{display:inline-flex;align-items:center;justify-content:center;min-width:19px;height:19px;padding:0 5px;margin-left:6px;border-radius:999px;background:#dc2626;color:#fff;font-size:11px;font-weight:700;line-height:1;vertical-align:1px}.cpm-tw{max-height:calc(100vh - 230px);overflow:auto}.cpm-t thead th{position:sticky;top:0;z-index:3}.cpm-t thead tr.g th{height:40px;box-sizing:border-box}.cpm-t thead tr.g~tr th{top:40px;box-shadow:0 1px 0 var(--line)}.cpm-t tr.done td{background:#f0fdf4}.cpm-t tr.done td:first-child{box-shadow:inset 3px 0 0 #16a34a}.cpm-t tbody tr.done:hover td{background:#e7f9ee}.cpm-donekey{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:#166534;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:999px;padding:4px 11px}.cpm-donekey i{width:9px;height:9px;border-radius:2px;background:#16a34a}.cpm-t td.cpm-chg{background:#fef9c3 !important;box-shadow:inset 0 0 0 2px #facc15;font-weight:600}.cpm-chgkey{display:inline-block;width:14px;height:12px;border-radius:3px;background:#fef9c3;box-shadow:inset 0 0 0 2px #facc15;vertical-align:-1px;margin-right:4px}.cpm-t tr.cpm-newrow td{background:#eff6ff}.cpm-t tr.cpm-newrow td:first-child{box-shadow:inset 3px 0 0 #2563eb}.cpm-newtag{display:inline-block;background:#dbeafe;color:#1d4ed8;font-size:11px;font-weight:700;border-radius:999px;padding:2px 9px;margin-right:4px}.cpm-newkey{display:inline-block;width:14px;height:12px;border-radius:3px;background:#eff6ff;box-shadow:inset 3px 0 0 #2563eb;vertical-align:-1px;margin:0 4px 0 8px}.cpm-uphint{font-size:12.5px;color:var(--slate)}.cpm-uphint .fa-eye{color:#0f766e;margin:0 2px}.cpm-eye{width:30px;height:30px;border:1px solid var(--line);border-radius:8px;background:#fff;color:#0f766e;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}.cpm-eye:hover{background:#f0fdfa;border-color:#5eead4}.cpm-btn-p{background:#0f766e;border-color:#0f766e;color:#fff}.cpm-btn-p:hover{background:#115e59;color:#fff}'
+'.cpm-sec-h{display:flex;align-items:baseline;gap:12px;margin:22px 0 10px;flex-wrap:wrap}.cpm-sec-h h3{margin:0;font-size:15px}.cpm-sec-h a{font-size:12.5px;color:#0f766e;cursor:pointer;margin-left:8px;font-weight:600}'
+'.cpm-charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px;margin-top:14px}.cpm-chart{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px 16px}.cpm-chart h4{margin:0 0 12px;font-size:12px;text-transform:uppercase;letter-spacing:.4px;color:var(--slate)}'
+'.cpm-cols{display:flex;align-items:flex-end;gap:6px;height:170px;overflow-x:auto}.cpm-cols .c{flex:1;min-width:34px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:4px}.cpm-cols .b{width:70%;border-radius:5px 5px 0 0}.cpm-cols .v{font-size:10.5px;color:var(--slate);white-space:nowrap}.cpm-cols .l{font-size:10.5px;color:var(--slate);white-space:nowrap}'
+'.cpm-bars{display:flex;flex-direction:column;gap:8px}.cpm-bar1{display:grid;grid-template-columns:120px 1fr 80px;gap:8px;align-items:center;font-size:12.5px}.cpm-bar1 .l{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cpm-bar1 .b{background:#f1f5f9;border-radius:6px;height:12px;overflow:hidden}.cpm-bar1 .b i{display:block;height:100%;border-radius:6px}.cpm-bar1 .v{text-align:right;font-weight:600}'
+'#cpmPanel{position:fixed;inset:0;z-index:9000}#cpmPanel .cpm-pbg{position:fixed;inset:0;background:rgba(15,23,42,.45)}#cpmPanel{display:flex;align-items:center;justify-content:center;padding:24px}#cpmPanel .cpm-pin{position:relative;width:min(860px,100%);max-height:calc(100vh - 48px);background:#f8fafc;overflow:auto;padding:24px 26px;border-radius:14px;box-shadow:0 24px 60px rgba(15,23,42,.28);animation:cpmPop .16s ease-out}@keyframes cpmPop{from{opacity:0;transform:scale(.97)}to{opacity:1;transform:none}}'
+'@keyframes cpmIn{from{transform:translateX(30px);opacity:0}to{transform:none;opacity:1}}.cpm-px{position:absolute;right:18px;top:16px;width:34px;height:34px;border-radius:9px;border:1px solid var(--line);background:#fff;cursor:pointer}'
+'.cpm-ph2{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin:0 44px 14px 0}.cpm-ph2 h3{margin:0;font-size:19px}'
+'.cpm-dgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}.cpm-dsec{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 14px}.cpm-dsec h4{margin:0 0 8px;font-size:11.5px;text-transform:uppercase;letter-spacing:.4px;color:#0f766e}'
// 2 Dec 2026: live Invoice Processing step badge + the booking's own page
+'.cpm-pm{display:flex;flex-direction:column;align-items:flex-start;gap:4px}'
+'.cpm-ip{display:inline-flex;align-items:center;gap:10px;white-space:nowrap}.cpm-ip>i{flex:none;width:26px;height:26px;border-radius:50%;background:#0f766e;color:#fff;font-style:normal;font-size:12px;font-weight:700;display:inline-flex;align-items:center;justify-content:center}'
+'.cpm-ip>span{display:flex;flex-direction:column;gap:4px;min-width:150px}.cpm-ip b{font-size:13px;font-weight:600;color:#0f172a}'
+'.cpm-ip-r{display:flex;align-items:center;gap:8px}.cpm-ip-r u{display:block;width:96px;height:4px;border-radius:9px;background:#e2e8f0;overflow:hidden;text-decoration:none}.cpm-ip-r s{display:block;height:4px;background:#0f766e;text-decoration:none}'
+'.cpm-ip-r small{font-size:11px;color:#64748b;font-weight:600}.cpm-ip.ok>i{background:#16a34a;font-size:11px}.cpm-ip.ok b{font-weight:700;color:#15803d}'
+'.cpm-ip-na{font-size:12px;font-weight:700;color:#94a3b8;letter-spacing:.04em}'
+'.cpm-dcl{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}.cpm-dcn b{color:#0f766e}.cpm-dcb{border:1px solid #cbd5e1;background:#fff;color:#475569;width:26px;height:26px;border-radius:7px;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;font-size:12px;padding:0}.cpm-dcb:hover{background:#0f766e;border-color:#0f766e;color:#fff}'
+'.bp{background:#fff;border:1px solid var(--line);border-radius:16px;padding:22px 26px 18px;color:#0f172a}'
+'.bp-back{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:#64748b;cursor:pointer;margin-bottom:12px}.bp-back:hover{color:#0f766e}'
+'.bp-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap}.bp-head h1{margin:0;font-size:22px;font-weight:700}'
+'.bp-sub{color:#64748b;font-size:13px;margin-top:5px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}.bp-act{display:flex;gap:8px}.cpm-btn.ghost{padding:0 10px}'
+'.bp-note{margin-top:14px;color:#92400e;background:#fffbeb;border-radius:8px;padding:8px 12px;font-size:12.5px}'
+'.bp-sum{display:grid;grid-template-columns:repeat(4,1fr);margin:20px 0 6px;border-top:1px solid #eef2f7;border-bottom:1px solid #eef2f7}'
+'.bp-sum>div{padding:14px 16px 14px 0}.bp-sum>div+div{padding-left:16px;border-left:1px solid #eef2f7}.bp-sum span{display:block;font-size:11.5px;color:#64748b;font-weight:600}'
+'.bp-sum b{display:block;font-size:19px;margin-top:3px}.bp-sum b.y{color:#15803d}.bp-sum small{display:block;font-size:11.5px;color:#94a3b8;margin-top:2px}'
+'.bp-prog{display:flex;margin:16px 0 4px}.bp-s{flex:1;position:relative;text-align:center;font-size:12px;color:#94a3b8}'
+'.bp-s i{display:block;width:12px;height:12px;border-radius:50%;background:#e2e8f0;margin:0 auto 6px;position:relative;z-index:1}.bp-s.on i{background:#16a34a}'
+'.bp-s:not(:last-child)::after{content:"";position:absolute;top:5px;left:50%;width:100%;height:2px;background:#e2e8f0}.bp-s.on:not(:last-child)::after{background:#86efac}'
+'.bp-s span{display:block;font-weight:600;color:#475569}.bp-s.on span{color:#0f172a}.bp-s small{font-size:11px}'
+'.bp-h{font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.06em;margin:24px 0 8px}'
+'.bp-t{width:100%;border-collapse:collapse;font-size:13px}.bp-t th{text-align:left;font-size:11px;color:#94a3b8;font-weight:600;padding:6px 10px 6px 0;border-bottom:1px solid #eef2f7}'
+'.bp-t td{padding:10px 10px 10px 0;border-bottom:1px solid #f1f5f9;vertical-align:middle}.bp-t .n{text-align:right}.bp-sm{font-size:11px;color:#94a3b8}'
+'.bp-cols{display:grid;grid-template-columns:1fr 1fr;gap:0 40px}.bp-kv{display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-bottom:1px solid #f1f5f9;font-size:13px}'
+'.bp-kv span{color:#64748b}.bp-kv b{font-weight:600;text-align:right}'
+'.bp-form{margin-top:18px;font-size:13px;color:#334155}.bp-form ul{margin:6px 0 0 18px;padding:0}.bp-form li{margin:3px 0}.bp-form .ok{color:#15803d;font-weight:600}.bp-form b.up{color:#b45309}.bp-form b.down{color:#b91c1c}'
+'.bp-foot{margin-top:12px;font-size:12px;color:#94a3b8}.bp-hist{margin-top:18px;border-top:1px solid #eef2f7;padding-top:12px}.bp-hist summary{cursor:pointer;font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.06em}'
+'.bp-ht td{font-size:12px;padding:6px 12px 6px 0}.bp-ms{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:12px;color:#475569}.bp-ms b{color:#0f172a;font-weight:600}'
+'.bp-hist h4{font-size:12px;color:#475569;margin:12px 0 6px}.bp-hist .cpm-ah{font-size:12px;margin-bottom:8px}'
+'@media(max-width:760px){.bp{padding:16px}.bp-sum{grid-template-columns:1fr 1fr}.bp-sum>div:nth-child(3){border-left:0;padding-left:0}.bp-cols{grid-template-columns:1fr}.bp-t{display:block;overflow-x:auto}}'
+'.cpm-kv{display:flex;justify-content:space-between;gap:12px;padding:4px 0;font-size:13px;border-bottom:1px dashed #eef2f7}.cpm-kv:last-child{border-bottom:0}.cpm-kv span{color:var(--slate)}.cpm-kv b{font-weight:600;text-align:right}'
+'.cpm-ah{font-size:12.5px;padding:6px 0;border-bottom:1px solid #f1f5f9;color:var(--ink2);line-height:1.5}.cpm-ah b{color:var(--ink)}'
+'.cpm-sl{display:block;font-size:12.5px;font-weight:600;color:var(--ink2);margin-bottom:10px}.cpm-sl input{display:block;width:100%;height:34px;border:1px solid var(--line);border-radius:8px;padding:0 10px;margin-top:4px;font:inherit;box-sizing:border-box}'
+'</style>';

/* ---------------------------------------------------------------- the opening: an arc reactor powering up (Ayush 26 Nov,
   "for fun"). Plays once each time the module is opened, over the work area; a click skips it. Drawn here in SVG/CSS. */
function cpmReactor(){
  if(window.CPAPP||(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  const seg=n=>{ let s=''; for(let i=0;i<n;i++){ const a=i*360/n; s+='<rect x="-9" y="-118" width="18" height="34" rx="3" transform="rotate('+a+')"/>'; } return s; };
  const tick=n=>{ let s=''; for(let i=0;i<n;i++){ s+='<line x1="0" y1="-160" x2="0" y2="'+(i%5?-152:-144)+'" transform="rotate('+(i*360/n)+')"/>'; } return s; };
  const el=document.createElement('div'); el.id='cpmArc'; el.title='Click to skip';
  el.innerHTML='<style>'
    +'#cpmArc{position:fixed;inset:0;z-index:10000;background:radial-gradient(circle at 50% 50%,#0b1e2d 0%,#050b12 60%,#020409 100%);display:flex;align-items:center;justify-content:center;flex-direction:column;cursor:pointer;animation:arcOut .6s ease-in 3.1s forwards;overflow:hidden}'
    +'#cpmArc svg{width:min(70vmin,560px);height:min(70vmin,560px);overflow:visible;filter:drop-shadow(0 0 18px rgba(80,220,255,.55))}'
    +'#cpmArc .ring{fill:none;stroke:#7fe7ff;stroke-width:3;opacity:0;animation:arcIn .5s ease-out forwards}'
    +'#cpmArc .r1{animation-delay:.15s}#cpmArc .r2{animation-delay:.35s;stroke-width:1.5;stroke-dasharray:4 10}#cpmArc .r3{animation-delay:.55s;stroke-width:6;stroke:#38bdf8}'
    +'#cpmArc .ticks{stroke:#7fe7ff;stroke-width:2;opacity:0;animation:arcIn .4s ease-out .3s forwards,spin 14s linear infinite}'
    +'#cpmArc .segs{fill:#0ea5e9;stroke:#bff4ff;stroke-width:1.5;opacity:0;animation:segOn .9s steps(10) .6s forwards,spinR 6s linear .6s infinite}'
    +'#cpmArc .inner{fill:none;stroke:#bff4ff;stroke-width:2;stroke-dasharray:30 14;animation:spin 3s linear infinite;opacity:0;animation-delay:0s;}'
    +'#cpmArc .inner{animation:arcIn .4s ease-out .9s forwards,spin 3s linear infinite}'
    +'#cpmArc .tri{fill:none;stroke:#e0fbff;stroke-width:4;opacity:0;animation:arcIn .3s ease-out 1.3s forwards,spinR 9s linear infinite}'
    +'#cpmArc .core{fill:url(#arcCore);opacity:0;transform-origin:center;animation:coreOn 1.2s cubic-bezier(.2,.8,.2,1) 1.4s forwards,pulse 1.1s ease-in-out 2.6s infinite}'
    +'#cpmArc .flash{position:absolute;inset:0;background:radial-gradient(circle,#e6fdff 0%,rgba(127,231,255,.6) 25%,rgba(5,11,18,0) 60%);opacity:0;animation:flash 1s ease-out 2.4s forwards;pointer-events:none}'
    +'#cpmArc .lbl{margin-top:26px;font:600 13px/1 inherit;letter-spacing:6px;text-transform:uppercase;color:#7fe7ff;opacity:0;animation:arcIn .5s ease-out 1.9s forwards;text-shadow:0 0 12px rgba(127,231,255,.8)}'
    +'#cpmArc .lbl b{display:block;margin-top:10px;font-size:10px;letter-spacing:4px;color:#3b82a6;font-weight:600}'
    +'#cpmArc g.spin{transform-origin:0 0}'
    +'@keyframes arcIn{from{opacity:0;transform:scale(.85)}to{opacity:1;transform:scale(1)}}'
    +'@keyframes segOn{from{opacity:0}to{opacity:1}}'
    +'@keyframes spin{to{transform:rotate(360deg)}}@keyframes spinR{to{transform:rotate(-360deg)}}'
    +'@keyframes coreOn{0%{opacity:0;transform:scale(.2)}60%{opacity:1;transform:scale(1.15)}100%{opacity:1;transform:scale(1)}}'
    +'@keyframes pulse{50%{transform:scale(1.07);filter:brightness(1.3)}}'
    +'@keyframes flash{0%{opacity:0}35%{opacity:1}100%{opacity:0}}'
    +'@keyframes arcOut{to{opacity:0;visibility:hidden}}'
    +'#cpmArc .ring,#cpmArc .ticks,#cpmArc .segs,#cpmArc .inner,#cpmArc .tri,#cpmArc .core{transform-box:fill-box;transform-origin:center}'
    +'</style>'
    +'<svg viewBox="-200 -200 400 400"><defs><radialGradient id="arcCore"><stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#c8f7ff"/><stop offset=".7" stop-color="#38bdf8"/><stop offset="1" stop-color="#0369a1" stop-opacity="0"/></radialGradient></defs>'
    +'<circle class="ring r1" r="178"/><circle class="ring r2" r="168"/><g class="ticks">'+tick(60)+'</g><circle class="ring r3" r="128"/>'
    +'<g class="segs">'+seg(10)+'</g><circle class="inner" r="76"/>'
    +'<polygon class="tri" points="0,-62 54,31 -54,31"/><circle class="core" r="58"/></svg>'
    +'<div class="lbl">CP Booking Monitoring<b>Systems online</b></div><div class="flash"></div>';
  const done=()=>{ if(el.parentNode) el.remove(); };
  el.addEventListener('click',done); el.addEventListener('animationend',e=>{ if(e.animationName==='arcOut') done(); });
  setTimeout(done,4200);
  document.body.appendChild(el);
}

/* ---------------------------------------------------------------- 6. Executive Claims (exec-claim.html, 26 Nov 2026) */
const CPM_STAGE={first50:'1st 50%',second50:'2nd 50%',full:'Full 100%'};
window.cpmFormLink=function(){ const u=location.origin+'/exec-claim.html';
  try{ navigator.clipboard.writeText(u); toast('Form link copied: '+u,'ok'); }catch(e){ prompt('Executive Incentive Claim form link',u); } };
window.cpmDoc=async function(path){
  const {data}=await sb.auth.getSession(); const t=data&&data.session&&data.session.access_token; if(!t){ toast('Please sign in again','warn'); return; }
  const w=window.open('','_blank');
  const r=await fetch(SUPABASE_URL+'/functions/v1/exec-claim',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({action:'file',path:path})});
  const d=await r.json().catch(()=>({})); if(d&&d.url){ if(w) w.location=d.url; else location.href=d.url; } else { if(w) w.close(); toast((d&&d.error)||'Could not open the document','err'); } };
function cpmClaims(){
  const C=CPM.claims||[];
  if(!C.length) return '<div class="cpm-bar"><span class="cpm-na">No executive claims yet. Send each booking its own form link - the copy icon at the start of its row in the Booking Log.</span></div>';
  const rows=[]; C.forEach(c=>(c.items||[]).sort((a,b)=>a.seq-b.seq).forEach(it=>rows.push({c:c,it:it})));
  const fileBtn=(c,k,lab)=>{ const f=(c.files||[]).find(x=>x.kind===k); return f?'<a class="cpm-lk" onclick="cpmDoc(\''+cpmEsc(f.path)+'\')">'+lab+'</a>':''; };
  return cpmKpis([['Claims',String(C.length),''],['Bookings claimed',String(rows.length),rows.filter(x=>!x.it.booking_id).length+' not linked yet'],['Amount claimed',cpmInrT(C.reduce((a,c)=>a+(+c.total_amount||0),0)),'']])
    +'<div class="cpm-card"><div class="cpm-tw"><table class="cpm-t"><thead><tr><th>Submitted</th><th>Invoice No</th><th>Executive</th><th>Contact</th><th>Stage</th><th>Project</th><th>Flat</th><th>Client</th><th>Client Contact</th><th>Booking Date</th><th>Cheque / UTR</th><th>Clearance</th><th>Agreement</th><th class="n">Amount</th><th>Booking Log</th><th>Address &amp; IDs</th><th>Bank</th><th>Documents</th><th>Invoice</th><th>Email to CP team</th></tr></thead><tbody>'
    +rows.map(x=>{ const c=x.c, it=x.it, b=it.booking_id?CPM.raw.find(r=>r.id===it.booking_id):null;
      return '<tr><td>'+cpmD((c.submitted_at||'').slice(0,10))+'</td><td class="b">'+cpmEsc(it.invoice_no)+'</td><td class="b">'+cpmEsc(c.exec_name)+(c.company?'<div class="cpm-na">'+cpmEsc(c.company)+'</div>':'')+'</td>'
        +'<td>'+cpmEsc(c.phone)+'<div class="cpm-na">'+cpmEsc(c.email)+'</div></td><td>'+cpmEsc(CPM_STAGE[it.stage]||it.stage)+'</td><td>'+cpmEsc(it.project)+'</td><td>'+cpmEsc([it.block,it.flat].filter(Boolean).join('-'))+(it.unit_type?'<div class="cpm-na">'+cpmEsc(it.unit_type)+'</div>':'')+'</td>'
        +'<td>'+cpmEsc(it.client_name)+'</td><td>'+cpmEsc(it.client_phone||'')+(it.client_email?'<div class="cpm-na">'+cpmEsc(it.client_email)+'</div>':'')+'</td><td>'+cpmD(it.booking_date)+'</td><td>'+cpmEsc(it.cheque_utr||'')+'</td><td>'+cpmD(it.cheque_clear_date)+'</td><td>'+cpmD(it.agreement_date)+'</td><td class="n">'+(it.amount!=null?cpmInr(it.amount):'<span class="cpm-na">To confirm</span>')+'</td>'
        +'<td>'+(b?'<span class="cpm-st g">'+cpmEsc(b.client_name.split('|')[0].trim())+'</span>':'<span class="cpm-st n" title="'+cpmEsc(it.match_note||'')+'">Not linked</span>')+'</td>'
        +'<td style="white-space:normal;min-width:200px">'+cpmEsc(c.address)+'<div class="cpm-na">PAN '+cpmEsc(c.pan)+' · Aadhaar ••••'+cpmEsc(String(c.aadhaar||'').slice(-4))+'</div></td>'
        +'<td>'+cpmEsc(c.bank_name)+'<div class="cpm-na">'+cpmEsc(c.account_no)+' · '+cpmEsc(c.ifsc)+'</div></td>'
        +'<td>'+[fileBtn(c,'pan','PAN'),fileBtn(c,'aadhaar','Aadhaar'),fileBtn(c,'cheque','Cheque')].filter(Boolean).join(' · ')+'</td>'
        // 1 Dec 2026: the invoice PDF (invoice + the executive's documents) and the email to Sandip Das, Sourish Podder and Sanhita Mukherjee
        +'<td>'+(it.invoice_pdf?'<a class="cpm-lk" onclick="cpmDoc(\''+cpmEsc(it.invoice_pdf)+'\')"><i class="fa-regular fa-file-pdf"></i> Invoice</a>':'<span class="cpm-na">-</span>')+'</td>'
        +'<td>'+(!it.mail?'<span class="cpm-na">-</span>':it.mail.ok?'<span class="cpm-st g">Sent '+cpmD(String(it.mail.at||'').slice(0,10))+'</span>':'<span class="cpm-st a" title="'+cpmEsc(it.mail.error||'')+'">Not sent</span>')+'</td></tr>'; }).join('')
    +'</tbody></table></div></div>';
}
