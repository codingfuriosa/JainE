/* ============================ POST SALES - OUTSTANDING REMINDERS (30 Oct 2026) ============================
   The list of customers to remind about their outstanding amount, rebuilt every morning from
   Farvision's "Customer Outstanding Summary" that the Customer Portal imports
   (postsales.outstanding_reminder_list): Dream Gurukul, Dream Ananta, Dream Gateway Pailan Projects and
   Dream Jain-Pailan, Net Outstanding of Rs 5,000 or more (PRM_MIN), each with their email and what changed since the
   file before. The email itself is fixed (postsales.reminder_settings) - its wording is changed on
   request, not on this page; here it can only be seen, filled in for any one customer.
   Nothing on this page emails anybody: sending to customers is not switched on. Route: postsales/reminders. */
const PRM={rows:[],settings:null,f:{proj:'',view:'remind',q:'',int:'',age:''},sel:new Set(),ia:null};
const PRM_MIN=5000;   // Rs - smallest Net Outstanding that gets a reminder
function prmProj(p){
  return String(p||'').replace(/\(.*?\)/g,'').replace(/\s+/g,' ').trim().toLowerCase().replace(/\b\w/g,c=>c.toUpperCase());
}
function prmInr(n){ return Math.round(Number(n)||0).toLocaleString('en-IN'); }
function prmShort(n){ n=Number(n)||0; return n>=1e7?(Math.round(n/1e5)/100)+' Cr':(n>=1e5?(Math.round(n/1e3)/100)+' L':prmInr(n)); }
function prmFlat(r){ return [r.unit_code,r.tower].filter(Boolean).join(', '); }
function prmName(r){ return String(r.customer_name||'').replace(/^(mr|mrs|ms|dr|miss)\.?\s+/i,'').trim(); }
function prmFill(text,r){
  const d=new Date().toLocaleDateString('en-IN',{day:'2-digit',month:'2-digit',year:'numeric'});
  return String(text||'').replace(/\{Customer Name\}/g,String(r.customer_name||'').trim()).replace(/\{Project\}/g,prmProj(r.project))
    .replace(/\{Flat\}/g,prmFlat(r)).replace(/\{Net Outstanding\}/g,prmInr(r.net_outstanding)).replace(/\{Date\}/g,d);
}
function prmStyles(){
  if($('prmStyles')) return;
  const s=document.createElement('style'); s.id='prmStyles';
  s.textContent=`
  .prs{font-size:13.5px;line-height:1.55;width:min(92vw,560px);max-width:100%;box-sizing:border-box;overflow-x:hidden}
  .prs-sum{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin-bottom:16px}
  .prs-sum>div{border:1px solid var(--line);border-radius:12px;padding:10px 14px;background:var(--bg-soft,#f8fafc)}
  .prs-k{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--slate)}
  .prs-v{font-size:20px;font-weight:800;color:var(--ink);margin-top:2px}
  .prs-lbl{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--slate);margin-bottom:6px}
  .prs-seg{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:4px;border:1px solid var(--line);border-radius:12px;background:var(--bg-soft,#f8fafc);margin-bottom:12px}
  .prs-seg button{border:0;background:transparent;border-radius:9px;padding:8px 6px;font:inherit;font-size:12.5px;font-weight:600;color:var(--slate);cursor:pointer;display:flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .prs-seg button.on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(15,23,42,.12)}
  .prs-seg .fa-whatsapp{color:#16a34a}
  .prs-chs{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin-bottom:12px}
  .prs-ch{display:flex;gap:10px;align-items:flex-start;border:1px solid var(--line);border-radius:12px;padding:12px;transition:opacity .15s}
  .prs-ch.off{opacity:.45;background:var(--bg-soft,#f8fafc)}
  .prs-ic{width:34px;height:34px;border-radius:10px;display:flex;align-items:center;justify-content:center;flex:none;font-size:16px}
  .prs-ch.em .prs-ic{background:#ede9fe;color:#5b21b6}
  .prs-ch.wa .prs-ic{background:#dcfce7;color:#15803d}
  .prs-tx{min-width:0}
  .prs-n{font-size:18px;font-weight:800;color:var(--ink);line-height:1.2}
  .prs-n span{font-size:12.5px;font-weight:600;color:var(--slate)}
  .prs-from{font-size:12px;color:var(--slate);margin-top:2px}
  .prs-miss{font-size:12px;color:#b45309;margin-top:4px}
  .prs-note{font-size:12.5px;color:var(--slate);background:var(--bg-soft,#f8fafc);border-radius:10px;padding:9px 12px}
  .prs-note i{margin-right:4px}
  .prs-msg{margin-top:10px}
  .prs-msg summary{cursor:pointer;font-size:12.5px;font-weight:600;color:#15803d}
  .prs-bubble{margin-top:8px;padding:12px 14px;background:#dcf8c6;border-radius:4px 14px 14px 14px;white-space:pre-wrap;font-size:13px;line-height:1.55;max-height:230px;overflow:auto;color:#111b21}
  .prs-for{font-size:11.5px;color:var(--slate);margin-top:4px}
  .prs-tests label{border-bottom:1px solid var(--line)}
  @media(max-width:560px){.prs-chs,.prs-sum{grid-template-columns:1fr}.prs-seg{grid-template-columns:1fr}}
  .prm-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px}
  .prm-src{font-size:12.5px;color:var(--slate)}
  .prm-src b{color:var(--ink)}
  .prm-stats{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px;margin-bottom:16px}
  @media(max-width:1100px){.prm-stats{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:700px){.prm-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
  .prm-stat{background:var(--bg-card,#fff);border:1px solid var(--line);border-radius:14px;padding:14px 16px;cursor:pointer;transition:border-color .12s,box-shadow .12s}
  .prm-stat:hover{border-color:#c4b5fd}
  .prm-stat.on{border-color:#7e22ce;box-shadow:0 0 0 3px #f3e8ff}
  .prm-stat .l{font-size:11.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--slate)}
  .prm-stat .v{font-size:24px;font-weight:800;color:var(--ink);margin-top:6px;line-height:1.1}
  .prm-stat .s{font-size:12px;color:var(--slate);margin-top:4px}
  .prm-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:12px 14px;border-bottom:1px solid var(--line)}
  .prm-chip{height:32px;padding:0 13px;border-radius:20px;border:1px solid var(--line);background:#fff;font:600 12.5px inherit;font-family:inherit;color:var(--ink);cursor:pointer;white-space:nowrap}
  .prm-chip.on{background:#7e22ce;border-color:#7e22ce;color:#fff}
  .prm-chip .n{opacity:.7;font-weight:500;margin-left:4px}
  .prm-q{position:relative;margin-left:auto;width:260px;max-width:100%}
  .prm-q i{position:absolute;left:11px;top:50%;transform:translateY(-50%);color:var(--slate);font-size:12px}
  .prm-q input{width:100%;box-sizing:border-box;height:34px;padding:0 10px 0 30px;border:1px solid var(--line);border-radius:9px;font:13px inherit;font-family:inherit}
  #prmTbl{width:100%;border-collapse:collapse}
  #prmTbl th{position:sticky;top:0;background:var(--bg-subtle,#f8fafc);text-align:left;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--slate);padding:9px 14px;border-bottom:1px solid var(--line);z-index:1}
  #prmTbl td{padding:11px 14px;border-bottom:1px solid var(--line-2,#eef1f6);vertical-align:middle;font-size:13px}
  #prmTbl tr.grp td{background:#faf5ff;font-weight:700;color:#581c87;font-size:12.5px;padding:8px 14px}
  #prmTbl tr.grp td .t{float:right;font-weight:800}
  #prmTbl tbody tr.row:hover td{background:var(--bg-hover,#f8fafc)}
  .prm-who{display:flex;align-items:center;gap:10px;min-width:0}
  .prm-who .avatar-sm{width:32px;height:32px;font-size:11px;flex:none}
  .prm-nm{font-weight:650;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .prm-sub{font-size:11.5px;color:var(--slate);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .prm-amt{text-align:right;white-space:nowrap;font-weight:800;font-variant-numeric:tabular-nums}
  .prm-old{display:block;font-size:11.5px;font-weight:500;color:var(--slate);text-decoration:line-through}
  .prm-badge{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:20px;font-size:11px;font-weight:700;margin-left:6px;vertical-align:middle}
  .prm-badge.new{background:#dbeafe;color:#1e40af}
  .prm-badge.changed{background:#fef3c7;color:#92400e}
  .prm-badge.removed{background:#dcfce7;color:#166534}
  .prm-badge.held{background:#fee2e2;color:#991b1b}
  .prm-act{white-space:nowrap;text-align:right}
  .prm-ibtn{width:32px;height:32px;border-radius:8px;border:1px solid var(--line);background:#fff;color:var(--slate);cursor:pointer;margin-left:4px}
  .prm-ibtn:hover{border-color:#7e22ce;color:#7e22ce}
  .prm-email{font-size:12.5px;color:var(--ink-2,#334155)}
  .prm-cb{width:16px;height:16px;accent-color:#7e22ce;cursor:pointer;vertical-align:middle}
  #prmTbl tbody tr.row.sel td{background:#faf5ff}
  .prm-selbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px;border-bottom:1px solid var(--line);background:var(--bg-subtle,#f8fafc);font-size:13px}
  .prm-selbar b{color:var(--ink)}`;
  document.head.appendChild(s);
}
window.prmRender=async function(host){
  prmStyles(); loader(host);
  const [l,s]=await Promise.all([sb.schema('postsales').rpc('outstanding_reminder_list'), sb.schema('postsales').from('reminder_settings').select('*').eq('id',1).maybeSingle()]);
  if(l.error){ host.innerHTML='<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><div>Could not build the list: '+esc(l.error.message)+'</div></div>'; return; }
  // Nobody is reminded about less than PRM_MIN (2 Nov 2026, Ayush) - Farvision leaves rounding pennies of
  // Rs 1-6 on settled flats, and a reminder for those reads as a mistake. Removed rows keep showing.
  /* Only Active customers (3 Nov 2026). Since the import keeps cancelled bookings' rows too, the Outstanding
     file's cancelled bookings came into this list - 29 of them on 3 Nov. Farvision's Customer Status decides. */
  try{ await prmFvRead(); }catch(_e){ PRM_FVSTATUS={}; }
  PRM.rows=((l.data||[]).filter(r=>r.change==='removed'||(Number(r.net_outstanding||0)>=PRM_MIN&&PRM_FVSTATUS[r.booking_no]==='Active'))); PRM.settings=s.data||{};
  const keep=new Set(PRM.rows.map(r=>r.booking_no)); PRM.sel.forEach(k=>{ if(!keep.has(k)) PRM.sel.delete(k); });
  await prmSchedRead();
  prmDraw(host);
};
// Interest / Age filters: the customer's demand-wise figures (iaLoad), read the first time either is used.
function prmIaOk(r){
  if(!PRM.f.int&&!PRM.f.age) return true;
  if(!PRM.ia) return false;
  const x=PRM.ia[r.booking_no];
  return iaIntOk(x,PRM.f.int)&&iaAgeOk(x,PRM.f.age);
}
window.prmIaPick=async function(k,v){
  PRM.f[k]=v;
  if(v&&!PRM.ia){
    PRM.iaBusy=true; prmDraw();
    try{ const D=await iaLoad(); const m={}; D.rows.forEach(x=>m[x.booking_no]=x); PRM.ia=m; }
    catch(e){ toast('Could not work out interest and age: '+(e.message||e),'err'); PRM.f[k]=''; }
    PRM.iaBusy=false;
  }
  prmDraw();
};
// Who belongs in each view.
function prmIn(r,view){
  if(view==='removed') return r.change==='removed';
  if(r.change==='removed') return false;
  if(view==='remind') return !r.held&&!!r.email;
  if(view==='changes') return r.change==='new'||r.change==='changed';
  if(view==='held') return r.held||!r.email;
  return true;
}
function prmDraw(host){
  if(typeof iaCss==="function") iaCss();   // the shared filter grid (70-interest-aging.js)
  host=host||$('prmBody'); if(!host) return;
  const any=PRM.rows[0]||{};
  const remind=PRM.rows.filter(r=>prmIn(r,'remind')), changes=PRM.rows.filter(r=>prmIn(r,'changes')),
        held=PRM.rows.filter(r=>prmIn(r,'held')), removed=PRM.rows.filter(r=>prmIn(r,'removed'));
  const total=remind.reduce((a,r)=>a+Number(r.net_outstanding||0),0);
  const stat=(view,l,v,s)=>'<div class="prm-stat'+(PRM.f.view===view?' on':'')+'" data-v="'+view+'" onclick="PRM.f.view=\''+view+'\';prmDraw()"><div class="l">'+l+'</div><div class="v">'+v+'</div><div class="s">'+s+'</div></div>';
  const projects=[...new Set(PRM.rows.filter(r=>r.change!=='removed').map(r=>r.project))].sort();
  const pc=p=>PRM.rows.filter(r=>prmIn(r,PRM.f.view)&&(!p||r.project===p)).length;
  host.innerHTML='<div class="prm-head"><div class="prm-src"><i class="fa-solid fa-file-excel" style="color:#16a34a"></i> From Farvision\u2019s <b>Customer Outstanding Summary</b>, '
      +(any.file_date?pstDT(any.file_date):'—')+(any.prev_file_date?' &middot; compared with '+pstDT(any.prev_file_date):'')+'</div>'
      +'<div class="prm-q"><i class="fa-solid fa-magnifying-glass"></i><input placeholder="Search name, flat, email…" value="'+esc(PRM.f.q)+'" oninput="PRM.f.q=this.value;prmList()"></div></div>'
    +'<div class="prm-stats">'
      +stat('remind','To remind',remind.length,'₹'+prmShort(total)+' outstanding')
      +stat('changes','Changes today',changes.length,changes.filter(r=>r.change==='new').length+' new &middot; '+changes.filter(r=>r.change==='changed').length+' amount changed')
      +stat('removed','Removed',removed.length,'paid up or no longer due')
      +stat('held','Held back',held.length,'disputed or no email')
      +stat('log','Sent log',PRM.logAll==null?'…':prmInr(PRM.logAll),PRM.logToday==null?'reminders sent':PRM.logToday+' sent today')
      +stat('sched','Scheduled',PRM.sched?Object.keys(PRM.sched).filter(k=>PRM.sched[k].active).length:'—',PRM.sched?'go 15 min after each import':'ready from 8 PM tonight')
    +'</div>'
    +(PRM.f.view==='sched'?'<div class="card" style="padding:0;overflow:hidden" id="prmSched"></div>':PRM.f.view==='log'?'<div class="card" style="padding:0;overflow:hidden" id="prmLog"></div>':'<div class="card" style="padding:0;overflow:hidden">'
      +'<div class="prm-tools">'
        /* 23 Dec 2026, Ayush: the project pills became a dropdown, with two more beside it - Interest and Age, worked out
           demand by demand (70-interest-aging.js, the same figures as Reports > Interest and Aging Report). */
        /* One grid (23 Dec, Ayush: "all dropdowns in one row" or stacked): three equal columns, one under the other on a narrow screen. */
        +'<div class="ia-fgrid c3">'
        +'<label>Project<select onchange="PRM.f.proj=this.value;prmDraw()"><option value="">All projects ('+pc('')+')</option>'
          +projects.map(p=>'<option value="'+esc(p)+'"'+(PRM.f.proj===p?' selected':'')+'>'+esc(prmProj(p))+' ('+pc(p)+')</option>').join('')+'</select></label>'
        +'<label>Interest'+iaSelect('prmInt',IA_INT_OPTS,PRM.f.int,"prmIaPick('int',this.value)")+'</label>'
        +'<label>Age'+iaSelect('prmAge',IA_AGE_OPTS,PRM.f.age,"prmIaPick('age',this.value)")+'</label>'
        +'</div>'
        +(PRM.iaBusy?'<span class="prm-sub"><i class="fa-solid fa-spinner fa-spin"></i> Working out interest and age…</span>':'')
      +'</div>'
      +'<div class="prm-selbar" id="prmSelBar"></div>'
      +'<div style="overflow:auto;max-height:calc(100vh - 400px)" id="prmList"></div>'
    +'</div>');
  if(PRM.f.view==='sched') prmSchedDraw(); else if(PRM.f.view==='log') prmLogLoad(); else prmList();
  if(PRM.logToday==null) prmLogCount();
}
/* SENT LOG (20 Nov 2026, Ayush: "I want a proper Log System in Reminders"). Every reminder email - who it went to,
   when, for how much, which flat, from which mailbox, who sent it, with what letter, sent or failed - from
   postsales.reminder_send_log. Two sources: JAIN-E (this page) and Farvision (reminders Farvision sends through the
   same customercare2 mailbox, read back from its Sent folder). Tests are kept apart. Nothing here sends anything. */
PRM.log={rows:null,period:'all',src:'',type:'real',ch:'',q:''};
async function prmLogCount(){
  const d=new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10)+'T00:00:00+05:30';
  // the card: every reminder ever sent (21 Nov 2026 - it showed only today's, so it looked empty on a day nothing went), today's below
  // 23 Dec 2026: counts reminders (email + WhatsApp of one Send = 1), not log rows
  const all=[]; for(let f=0;;f+=1000){ const {data}=await sb.schema('postsales').from('reminder_send_log').select('booking_no,recipient_email,recipient_phone,sent_by,test,source,channel,ok,status,sent_at').eq('test',false).eq('ok',true).order('sent_at',{ascending:false}).range(f,f+999);
    all.push.apply(all,data||[]); if(!data||data.length<1000) break; }
  const gs=prmLogGroup(all); PRM.logToday=gs.filter(g=>g.sent_at>=d||new Date(g.sent_at)>=new Date(d)).length; PRM.logAll=gs.length;
  const v=document.querySelector('.prm-stat[data-v=log] .v'), sm=document.querySelector('.prm-stat[data-v=log] .s');
  if(v) v.textContent=prmInr(PRM.logAll); if(sm) sm.textContent=PRM.logToday+' sent today';
}
async function prmLogLoad(){
  const host=$('prmLog'); if(!host) return;
  if(!PRM.log.rows){ host.innerHTML='<div class="loader" style="padding:30px"><div class="spin"></div></div>';
    const out=[]; for(let f=0;;f+=1000){ const {data,error}=await sb.schema('postsales').from('reminder_send_log').select('*').order('sent_at',{ascending:false}).range(f,f+999);
      if(error){ host.innerHTML='<div class="empty" style="padding:26px">Could not read the log: '+esc(error.message)+'</div>'; return; }
      out.push.apply(out,data||[]); if(!data||data.length<1000) break; }
    PRM.log.rows=out; }
  prmLogDraw();
}
// Farvision's reminders sent through the mailboxes, into the log now (the weekly job does the same every Monday)
window.prmLogSync=async function(){
  const b=$('prmLogSyncBtn'); if(b){ b.disabled=true; b.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i> Reading mailboxes…'; }
  try{
    const {data:{session}}=await sb.auth.getSession();
    const rq=await fetch(SUPABASE_URL+'/functions/v1/customer-invite',{method:'POST',headers:{'Content-Type':'application/json','apikey':SUPABASE_KEY,'Authorization':'Bearer '+((session&&session.access_token)||'')},body:JSON.stringify({action:'reminder_log_sync',days:8})});
    const o=await rq.json().catch(()=>({}));
    if(!rq.ok||o.error){ toast(o.error||('HTTP '+rq.status),'err'); }
    else{ const added=(o.mailboxes||[]).reduce((a,m)=>a+(m.added||0),0); toast(added?added+' new Farvision reminder'+(added===1?'':'s')+' added to the log':'Nothing new in the mailboxes','ok'); }
  }catch(e){ toast(e.message,'err'); }
  PRM.log.rows=null; PRM.logToday=null; prmLogCount(); prmLogLoad();
};
function prmLogAmt(r){ if(r.amount!=null) return Number(r.amount); const m=String(r.error||'').match(/^amount ([\d.]+)/); if(m) return Number(m[1]);
  // sends from before the log kept the amount (20 Nov 2026): the booking's Net Outstanding, which is what the email gave
  const x=!r.test&&r.ok&&PRM.rows.find(y=>y.booking_no===r.booking_no); return x?Number(x.net_outstanding):null; }
function prmLogSrc(r){ return r.source||(/^Farvision/.test(r.sent_by||'')?'Farvision':'JAIN-E'); }
/* 23 Dec 2026 (Ayush): "Remove the Failed Ones keep the correct ones ... Email and Whatsapp One Log and even if one of
   them is sent 1 Log". One row per reminder: the email and the WhatsApp of one Send (same booking, same sender, within
   15 minutes) are one row; failed / not-on-WhatsApp parts are left out, and a reminder where nothing went is not shown.
   Queued WhatsApp stays (handed to the bot, its report still to come). The rows themselves stay in the database. */
function prmLogOkPart(r){ return r.ok||r.status==='queued'; }
function prmLogGroup(rows){
  const out=[], open={};
  rows.filter(prmLogOkPart).slice().sort((a,b)=>String(b.sent_at).localeCompare(String(a.sent_at))).forEach(function(r){
    const k=[r.booking_no||r.recipient_email||r.recipient_phone,r.sent_by||'',r.test?1:0,prmLogSrc(r)].join('|'), g=open[k], t=new Date(r.sent_at).getTime();
    if(g&&!g.parts.some(p=>(p.channel||'email')===(r.channel||'email'))&&Math.abs(g.t-t)<=15*60e3){ g.parts.push(r); return; }
    const n={t:t,parts:[r]}; open[k]=n; out.push(n); });
  out.forEach(g=>{ g.parts.sort((a,b)=>((a.channel||'email')==='email'?0:1)-((b.channel||'email')==='email'?0:1)); g.r=g.parts[0];
    g.sent=g.parts.some(p=>p.ok); g.queued=!g.sent; g.sent_at=g.parts.reduce((m,p)=>p.sent_at<m?p.sent_at:m,g.parts[0].sent_at); });
  return out;
}
window.prmLogDraw=function(){
  const host=$('prmLog'); if(!host||!PRM.log.rows) return;
  const L=PRM.log, q=L.q.trim().toLowerCase();
  const day=new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10);
  const since={today:day+'T00:00:00+05:30',d7:new Date(Date.now()-7*864e5).toISOString(),d30:new Date(Date.now()-30*864e5).toISOString()}[L.period]||'';
  const rows=L.rows.filter(function(r){
    if(since&&r.sent_at<since) return false;
    if(L.type==='real'&&r.test) return false; if(L.type==='test'&&!r.test) return false;
    if(L.src&&prmLogSrc(r)!==L.src) return false;
    if(q&&[r.customer_name,r.booking_no,r.recipient_email,r.recipient_phone,r.unit,r.project,r.sent_by].join(' ').toLowerCase().indexOf(q)===-1) return false;
    return true; });
  const groups=prmLogGroup(rows).filter(g=>!L.ch||g.parts.some(p=>(p.channel||'email')===L.ch));
  const sent=groups.filter(g=>g.sent), queued=groups.filter(g=>g.queued), amt=sent.reduce((a,g)=>a+(prmLogAmt(g.r)||0),0);
  const chip=(k,v,l)=>'<button class="prm-chip'+(L[k]===v?' on':'')+'" onclick="PRM.log.'+k+'=\''+v+'\';prmLogDraw()">'+l+'</button>';
  const dt=s=>{ const d=new Date(s); return d.toLocaleDateString('en-IN',{day:'2-digit',month:'short',timeZone:'Asia/Kolkata'})+' '+d.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'}); };
  const proj=r=>r.project||(PRM.rows.find(x=>x.booking_no===r.booking_no)||{}).project||'';
  host.innerHTML='<div class="prm-tools">'
      +chip('period','today','Today')+chip('period','d7','Last 7 days')+chip('period','d30','Last 30 days')+chip('period','all','All')
      +'<span style="width:1px;height:22px;background:var(--line);margin:0 4px"></span>'
      +chip('src','','All sources')+chip('src','JAIN-E','JAIN-E')+chip('src','Farvision','Farvision')
      +'<span style="width:1px;height:22px;background:var(--line);margin:0 4px"></span>'
      +chip('type','real','Customers')+chip('type','test','Tests')
      +'<span style="width:1px;height:22px;background:var(--line);margin:0 4px"></span>'
      +chip('ch','','Email + WhatsApp')+chip('ch','email','Email')+chip('ch','whatsapp','WhatsApp')
      +'<div class="prm-q"><i class="fa-solid fa-magnifying-glass"></i><input placeholder="Search name, flat, email…" value="'+esc(L.q)+'" oninput="PRM.log.q=this.value;prmLogDraw()"></div></div>'
    +'<div class="prm-selbar"><span><b>'+sent.length+'</b> sent'+(queued.length?' &middot; <b style="color:#b45309">'+queued.length+'</b> queued':'')+(L.type==='real'?' &middot; ₹'+prmInr(amt)+' reminded':'')+'</span>'
      +'<button class="btn btn-sm" style="margin-left:auto" id="prmLogSyncBtn" title="Reads customercare2 and customercare1 Sent folders for reminders Farvision sent (last 8 days) and adds new ones here. Also runs by itself every Monday 7 AM." onclick="prmLogSync()"><i class="fa-solid fa-envelope-circle-check"></i> Check mailboxes now</button>'
      +'<button class="btn btn-sm" onclick="PRM.log.rows=null;prmLogLoad();prmLogCount()"><i class="fa-solid fa-rotate"></i> Refresh</button></div>'
    +'<div style="overflow:auto;max-height:calc(100vh - 400px)"><table id="prmTbl"><thead><tr><th>Sent</th><th>Customer</th><th>Sent to</th><th style="text-align:right">Amount</th><th>From / by</th><th>Letter</th><th>Status</th></tr></thead><tbody>'
    +(groups.length?groups.map(function(g){ const r=g.r, a=prmLogAmt(r), src=prmLogSrc(r), em=g.parts.find(p=>(p.channel||'email')==='email'), wa=g.parts.find(p=>p.channel==='whatsapp');
        return '<tr class="row"><td style="white-space:nowrap">'+esc(dt(g.sent_at))+'</td>'
          +'<td><div class="prm-nm">'+esc(String(r.customer_name||'').trim()||'—')+'</div><div class="prm-sub">'+esc([prmProj(proj(r)),r.unit].filter(Boolean).join(' · '))+(r.booking_no?' &middot; '+esc(r.booking_no):'')+'</div></td>'
          +'<td class="prm-email">'+(em?'<div><i class="fa-regular fa-envelope" style="color:#5b21b6"></i> '+esc(em.recipient_email||'')+'</div>':'')+(wa?'<div><i class="fa-brands fa-whatsapp" style="color:#16a34a"></i> '+esc(wa.recipient_phone||'')+(wa.wa_profile?' <span class="prm-sub" style="display:inline">· '+esc(wa.wa_profile)+'</span>':'')+'</div>':'')+'</td>'
          +'<td class="prm-amt">'+(a!=null?'₹'+prmInr(a):'<span style="color:var(--slate);font-weight:500">—</span>')+'</td>'
          +'<td><div style="font-size:12.5px">'+(em?esc(em.from_email||''):esc(r.from_email||''))+'</div><div class="prm-sub"><span class="prm-badge" style="margin:0;background:'+(src==='Farvision'?'#fef3c7;color:#92400e':'#ede9fe;color:#5b21b6')+'">'+src+'</span> '+(src==='JAIN-E'?esc(r.sent_by||''):'')+(r.test?' <span class="prm-badge" style="background:#e0f2fe;color:#075985">Test</span>':'')+'</div></td>'
          +'<td class="prm-sub" style="max-width:220px">'+esc(r.attachment||(/attachment (.+)$/.exec(r.error||'')||[])[1]||'')+'</td>'
          +'<td style="white-space:nowrap">'+g.parts.map(p=>{ const w=p.channel==='whatsapp', lab=w?'WhatsApp':'Email';
              return p.ok?'<span class="prm-badge removed" style="margin:0 4px 0 0">'+lab+' sent</span>':'<span class="prm-badge" style="margin:0 4px 0 0;background:#fef3c7;color:#92400e" title="Handed to the WhatsApp bot - waiting for its report">'+lab+' queued</span>'; }).join('')+'</td></tr>'; }).join('')
      :'<tr><td colspan="7"><div class="empty" style="padding:26px">Nothing sent in this period</div></td></tr>')
    +'</tbody></table></div>';
};
window.prmList=function(){
  const host=$('prmList'); if(!host) return;
  const f=PRM.f, q=f.q.trim().toLowerCase();
  const rows=PRM.rows.filter(function(r){
    if(!prmIn(r,f.view)) return false;
    if(f.proj&&r.project!==f.proj) return false;
    if(!prmIaOk(r)) return false;
    if(q&&[r.customer_name,r.unit_code,r.tower,r.email,r.phone,r.booking_no].join(' ').toLowerCase().indexOf(q)===-1) return false;
    return true;
  });
  const badge=r=>(r.change==='new'?'<span class="prm-badge new">New</span>':'')+(r.change==='changed'?'<span class="prm-badge changed">Changed</span>':'')
    +(r.change==='removed'?'<span class="prm-badge removed">Removed</span>':'')+(r.held?'<span class="prm-badge held">Held</span>':'')
    +(PRM.sched&&PRM.sched[r.booking_no]&&PRM.sched[r.booking_no].active?'<span class="prm-badge" style="background:#ecfdf5;color:#065f46" title="Scheduled reminder"><i class="fa-regular fa-clock" style="margin-right:3px"></i>'+esc(prmSchedLabel(PRM.sched[r.booking_no]))+'</span>':'');
  const groups={}; rows.forEach(r=>{ (groups[r.project]=groups[r.project]||[]).push(r); });
  const body=Object.keys(groups).sort().map(function(p){
    const g=groups[p], t=g.reduce((a,r)=>a+Number(r.net_outstanding||0),0);
    const can=g.filter(prmPick), allOn=can.length&&can.every(r=>PRM.sel.has(r.booking_no));
    PRM._grp=PRM._grp||[]; const gi=PRM._grp.indexOf(p)>=0?PRM._grp.indexOf(p):(PRM._grp.push(p)-1);
    return '<tr class="grp"><td style="width:38px">'+(can.length?'<input type="checkbox" class="prm-cb"'+(allOn?' checked':'')+' title="Select this whole group" onchange="prmSelGroup('+gi+',this.checked)">':'')+'</td><td colspan="4">'+esc(prmProj(p))+' &middot; '+g.length+' customer'+(g.length===1?'':'s')
      +'<span class="t">₹'+prmInr(t)+'</span></td></tr>'
      +g.map(function(r){ const ix=PRM.rows.indexOf(r);
        const selectable=prmPick(r);
        return '<tr class="row'+(PRM.sel.has(r.booking_no)?' sel':'')+'"><td style="width:38px">'+(selectable?'<input type="checkbox" class="prm-cb"'+(PRM.sel.has(r.booking_no)?' checked':'')+' onchange="prmSel('+ix+',this.checked)">':'')+'</td><td><div class="prm-who">'+avatar(prmName(r)||'?')+'<div style="min-width:0"><div class="prm-nm">'+esc(String(r.customer_name||'').trim())+badge(r)+'</div>'
          +'<div class="prm-sub">Flat '+esc(prmFlat(r))+' &middot; '+esc(r.booking_no||'')+'</div>'
          +(r.held?'<div class="prm-sub" style="color:#b91c1c"><i class="fa-solid fa-hand"></i> '+esc(r.hold_reason||'')+'</div>':'')+'</div></div></td>'
          +'<td class="prm-email">'+(r.email?esc(r.email):'<span style="color:#b91c1c">No email on record</span>')
            +'<div class="prm-sub prm-ph">'+(prmPhone(r.phone)?'<i class="fa-brands fa-whatsapp" style="color:#16a34a"></i> '+esc(prmPhone(r.phone)):(r.phone?'<span style="color:#b91c1c" title="An Indian mobile has 10 digits starting with 6, 7, 8 or 9. Correct it in Farvision; until then this customer gets email only.">Wrong mobile in Farvision ('+esc(r.phone)+') · email only</span>':'<span style="color:#b91c1c">No mobile in Farvision · email only</span>'))+'</div></td>'
          +'<td class="prm-amt">₹'+prmInr(r.net_outstanding)+(r.change==='changed'||r.change==='removed'?'<span class="prm-old">₹'+prmInr(r.prev_net)+'</span>':'')+'</td>'
          +'<td class="prm-act">'+(r.change!=='removed'
            ?'<button class="prm-ibtn" title="See the email this customer would get" onclick="prmPreview('+ix+')"><i class="fa-solid fa-eye"></i></button>'
              +'<button class="prm-ibtn" title="Open the Reminder Letter that goes with the email" onclick="prmLetter('+ix+')"><i class="fa-solid fa-file-pdf"></i></button>'
              +(r.held?'<button class="prm-ibtn" title="Release - remind again" onclick="prmUnhold('+ix+')"><i class="fa-solid fa-rotate-left"></i></button>'
                :'<button class="prm-ibtn" title="Hold - do not remind" onclick="prmHold('+ix+')"><i class="fa-solid fa-hand"></i></button>'):'')+'</td></tr>'; }).join('');
  }).join('');
  host.innerHTML='<table id="prmTbl"><thead><tr><th></th><th>Customer</th><th>Email / WhatsApp</th><th style="text-align:right">Net Outstanding</th><th></th></tr></thead><tbody>'
    +(body||'<tr><td colspan="5"><div class="empty" style="padding:26px">Nobody here</div></td></tr>')+'</tbody></table>';
  prmSelBar();
};
function prmEmailHtml(subj,body,to){
  const st=PRM.settings||{};
  return '<div style="color:var(--slate);font-size:12.5px;line-height:1.75;overflow-wrap:anywhere"><b>From</b> The Jain Group &lt;customercare2@thejaingroup.com&gt;'
      +(to!=null?'<br><b>To</b> '+esc(to||'(no email)'):'')+'<br><b>Subject</b> '+esc(subj)
      +'<br><b>Attachment</b> Reminder Letter (PDF)'+(st.attachment_name?', '+esc(st.attachment_name):'')+'</div>'
    +'<div style="margin-top:12px;padding:16px;border:1px solid var(--line);border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;line-height:1.65;font-size:13.5px">'+esc(body)+'</div>';
}
window.prmPreview=function(ix){
  const r=PRM.rows[ix]; if(!r) return;
  const st=PRM.settings||{};
  openModal('<div class="modal-head"><h3><i class="fa-solid fa-envelope-open-text"></i> '+esc(String(r.customer_name||'').trim())+' - preview, not sent</h3><span class="x" onclick="closeModal()">&times;</span></div>'
    +'<div class="modal-body" style="width:min(94vw,660px);max-width:100%;box-sizing:border-box;overflow-x:hidden">'+prmEmailHtml(prmFill(st.subject,r),prmFill(st.body,r),r.email)+'</div>'
    +'<div class="modal-foot"><button class="btn" onclick="closeModal()">Close</button></div>','md');
};
window.prmHold=async function(ix){
  const r=PRM.rows[ix]; if(!r) return;
  const reason=prompt('Why should '+String(r.customer_name||'this customer').trim()+' not be reminded? (e.g. amount disputed)');
  if(!reason||!reason.trim()) return;
  const {error}=await sb.schema('postsales').from('reminder_holds').upsert({booking_no:r.booking_no,customer_name:r.customer_name,reason:reason.trim(),held_by:state.email},{onConflict:'booking_no'});
  if(error){ toast(error.message,'err'); return; }
  r.held=true; r.hold_reason=reason.trim(); toast('Held - they will not be reminded','ok'); prmDraw();
};
window.prmUnhold=async function(ix){
  const r=PRM.rows[ix]; if(!r) return;
  const {error}=await sb.schema('postsales').from('reminder_holds').delete().eq('booking_no',r.booking_no);
  if(error){ toast(error.message,'err'); return; }
  r.held=false; r.hold_reason=null; toast('Released','ok'); prmDraw();
};

/* WHO GETS IT: a tick per customer, a tick per project group, and select-all / unselect-all for
   whatever is on screen - so it can be everyone but a few, or only a few. Remembered while the page is open. */
/* 23 Dec 2026: a customer with a mobile but no email can be ticked too - for WhatsApp. Email sends skip them. */
function prmPick(r){ return r.change!=='removed'&&!r.held&&(!!r.email||!!prmPhone(r.phone)); }
// an Indian mobile as +91XXXXXXXXXX, or '' (the server reads it the same way - wa-reminder.ts waPhone)
const PRM_DELAY_CLAUSE="Delay Charges: If any demand is not paid within 30 days of the date it is raised, interest at 16.65% per annum will be charged on the unpaid demand amount as delay charges, from the 31st day until the date of payment. To avoid delay charges, please clear the above dues at the earliest.";
function prmPhone(s){ const ps=String(s||'').split(/[\/,;&]| or /i); for(const p of ps){ let d=p.replace(/\D/g,'');
  if(d.length===12&&d.indexOf('91')===0) d=d.slice(2); else if(d.length===11&&d[0]==='0') d=d.slice(1); else if(d.length===13&&d.indexOf('091')===0) d=d.slice(3);
  if(/^[6-9]\d{9}$/.test(d)) return '+91'+d; } return ''; }
function prmShown(){
  const f=PRM.f, q=f.q.trim().toLowerCase();
  return PRM.rows.filter(r=>prmIn(r,f.view)&&(!f.proj||r.project===f.proj)&&prmPick(r)&&prmIaOk(r)
    &&(!q||[r.customer_name,r.unit_code,r.tower,r.email,r.phone,r.booking_no].join(' ').toLowerCase().indexOf(q)!==-1));
}
function prmSelBar(){
  const b=$('prmSelBar'); if(!b) return;
  const sel=PRM.rows.filter(r=>PRM.sel.has(r.booking_no));
  const total=sel.reduce((a,r)=>a+Number(r.net_outstanding||0),0);
  b.innerHTML='<span><b>'+sel.length+'</b> selected'+(sel.length?' &middot; ₹'+prmInr(total):'')+'</span>'
    +'<button class="btn btn-sm" onclick="prmSelShown(true)">Select all shown</button>'
    +'<button class="btn btn-sm" onclick="prmSelShown(false)">Unselect all shown</button>'
    +(sel.length?'<button class="btn btn-sm" onclick="PRM.sel.clear();prmList()">Clear selection</button>':'')
    +'<button class="btn btn-sm" style="margin-left:auto"'+(sel.length&&PRM.sched?'':' disabled title="'+(PRM.sched?'Tick customers to schedule':'Scheduling is ready from 8 PM tonight')+'"')+' onclick="prmSchedAsk(event)"><i class="fa-regular fa-clock"></i> Schedule'+(sel.length?' ('+sel.length+')':'')+'</button>'
    +'<button class="btn btn-sm"'+(sel.length&&sel.length<=5?'':' disabled title="Tick 1 to 5 customers to test with"')+' onclick="prmTestAsk()"><i class="fa-solid fa-flask"></i> Send test'+(sel.length&&sel.length<=5?' ('+sel.length+')':'')+'</button>'
    +'<button class="btn btn-sm btn-primary"'+(sel.length?'':' disabled')+' onclick="prmSendAsk()"><i class="fa-solid fa-paper-plane"></i> Send reminder'+(sel.length?' to '+sel.length:'')+'</button>';
}
/* SENDING (2 Nov 2026) - anyone with the Post Sales module, from Pallabita Ghosh's customer-care mailbox.
   Each ticked customer's Reminder Letter is drawn here and goes with their email; the server decides who
   actually gets one (on the list, Rs 5,000 or more, email on record, not held, not reminded today). A letter
   whose total is not the customer's Net Outstanding is not sent. Ten customers to a call. */
function prmB64(bytes){ let s=''; for(let i=0;i<bytes.length;i+=0x8000) s+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000)); return btoa(s); }
/* 20 Nov 2026 (Ayush: "if so many emails are sent they should go one by one, if time is taken that's fine"):
   ONE customer per call, one after the other. Each letter is built, checked (its total = the customer's Net
   Outstanding) and sent on its own, and the server checks it again (whole PDF, total, every {field} filled)
   before it goes. A call that fails on the network is tried once more; Stop finishes the one in hand and stops.
   test_to = test address ids: the same email and letter go to those addresses only (Send test). */
async function prmSendOne(r,session,testTo){
  const d=await prmLetterData(r.booking_no);
  if(d.net==null||Math.abs(d.total-Number(r.net_outstanding||0))>1) return {skipped:'letter total ₹'+prmInr(d.total)+' does not match Net Outstanding ₹'+prmInr(r.net_outstanding)};
  const letters={}; letters[r.booking_no]={filename:'Reminder Letter - '+String(r.booking_no).replace(/[^\w\-]+/g,'_')+'.pdf',pdf_base64:prmB64(await prmLetterPdf(d)),total:d.total};
  const body=JSON.stringify(Object.assign({action:'reminder_send_customers',booking_nos:[r.booking_no],letters:letters},testTo?{test_to:testTo}:{}));
  for(let tryNo=1;;tryNo++){
    try{
      const rq=await fetch(SUPABASE_URL+'/functions/v1/customer-invite',{method:'POST',
        headers:{'Content-Type':'application/json','apikey':SUPABASE_KEY,'Authorization':'Bearer '+((session&&session.access_token)||'')},body:body});
      const out=await rq.json().catch(()=>({}));
      if(!rq.ok||out.error) return {fatal:out.error||('HTTP '+rq.status)};
      return out;
    }catch(e){ if(tryNo>=2) return {failed:e.message}; await new Promise(z=>setTimeout(z,3000)); }
  }
}
window.prmSendGo=async function(testTo,rows){
  const sel=rows||PRM.rows.filter(r=>PRM.sel.has(r.booking_no)&&prmPick(r)&&r.email);
  const go=$('prmGo'), box=$('prmSendBody'); if(go){ go.disabled=false; go.innerHTML='<i class="fa-solid fa-stop"></i> Stop'; go.onclick=function(){ PRM.stop=true; go.disabled=true; go.textContent='Stopping…'; }; }
  PRM.stop=false;
  const say=t=>{ if(box) box.innerHTML=t; };
  const res={sent:0,failed:[],skipped:[],done:0};
  const {data:{session}}=await sb.auth.getSession();
  for(const r of sel){
    if(PRM.stop) break;
    say('<i class="fa-solid fa-spinner fa-spin"></i> '+(testTo?'Test - ':'')+'Sending '+(res.done+1)+' of '+sel.length+': <b>'+esc(prmName(r))+'</b>'
      +'<div style="font-size:12px;color:var(--slate);margin-top:6px">'+res.sent+' sent &middot; '+res.skipped.length+' skipped &middot; '+res.failed.length+' not sent. One at a time - keep this window open.</div>');
    let out;
    try{ out=await prmSendOne(r,session,testTo); }catch(e){ out={skipped:e.message}; }
    res.done++;
    if(out.fatal){ res.failed.push(prmName(r)+' - '+out.fatal); if(/switched on|sign in|Post Sales module|mailbox/i.test(out.fatal)) break; continue; }
    if(out.skipped&&!out.results){ res.skipped.push(prmName(r)+' - '+out.skipped); continue; }
    if(out.failed&&!out.results){ res.failed.push(prmName(r)+' - '+out.failed); continue; }
    res.sent+=out.sent||0;
    (out.results||[]).forEach(x=>{ if(x.skipped) res.skipped.push(prmName(r)+' - '+x.error); else if(!x.ok) res.failed.push(prmName(r)+(x.to?' ('+x.to+')':'')+' - '+x.error); });
  }
  say('<b style="color:#15803d"><i class="fa-solid fa-circle-check"></i> '+res.sent+' '+(testTo?'test email':'reminder')+(res.sent===1?'':'s')+' sent</b>'
    +(PRM.stop?' <span style="color:var(--slate)">- stopped after '+res.done+' of '+sel.length+'</span>':'')
    +(res.failed.length?'<div style="margin-top:8px;color:#b91c1c"><b>Not sent ('+res.failed.length+')</b><br>'+res.failed.map(esc).join('<br>')+'</div>':'')
    +(res.skipped.length?'<div style="margin-top:8px;color:var(--slate)"><b>Skipped ('+res.skipped.length+')</b><br>'+res.skipped.map(esc).join('<br>')+'</div>':''));
  if(go){ go.disabled=false; go.innerHTML='Close'; go.onclick=closeModal; }
  PRM.log.rows=null; PRM.logToday=null; prmLogCount();
  if(res.sent&&!testTo&&!PRM._combo){ PRM.sel.clear(); prmList(); }
};
/* ONE SET OF BUTTONS FOR EMAIL AND WHATSAPP (23 Dec 2026, Ayush: "There won't be separate buttons for Whatsapp").
   Send reminder and Send test each ask "Send by": Email + WhatsApp (default), Email only or WhatsApp only. Email goes as
   it always has (customercare2, one at a time); WhatsApp goes to the Grok bot (customer-invite wa_reminder_send): the
   server checks each customer, builds the Reminder Letter, keeps it in S3 with a 2-hour link and hands the message to
   the bot, one request per WhatsApp account (Post Sales > Setup > WhatsApp accounts). The Sent log shows both. */
const PRM_SENDBY={both:'Email + WhatsApp',email:'Email only',whatsapp:'WhatsApp only'};
function prmSendBySel(){ const cur=PRM.sendBy||'both';
  return '<div class="prs-seg" role="tablist">'+Object.keys(PRM_SENDBY).map(k=>'<button type="button" class="'+(cur===k?'on':'')+'" onclick="prmSendByPick(\''+k+'\')">'
    +(k==='email'?'<i class="fa-solid fa-envelope"></i>':k==='whatsapp'?'<i class="fa-brands fa-whatsapp"></i>':'<i class="fa-solid fa-envelope"></i><i class="fa-brands fa-whatsapp"></i>')
    +' '+PRM_SENDBY[k]+'</button>').join('')+'</div>'; }
window.prmSendByPick=function(k){ PRM.sendBy=k; document.querySelectorAll('.prs-seg button').forEach((b,i)=>b.classList.toggle('on',Object.keys(PRM_SENDBY)[i]===k)); prmSendCounts(); };
function prmSendRows(){ const all=PRM.rows.filter(r=>PRM.sel.has(r.booking_no)&&prmPick(r)); return {all:all,em:all.filter(r=>r.email),wa:all.filter(r=>prmPhone(r.phone))}; }
window.prmSendCounts=function(){
  const el=$('prmCounts'); if(!el) return; const s=prmSendRows(), ch=PRM.sendBy||'both', test=!!el.dataset.test;
  const card=(on,cls,icon,n,word,from,miss)=>'<div class="prs-ch '+cls+(on?'':' off')+'"><div class="prs-ic">'+icon+'</div><div class="prs-tx">'
    +'<div class="prs-n">'+(on?n:'—')+' <span>'+word+'</span></div><div class="prs-from">'+(on?from:'Not sending this way')+'</div>'
    +(on&&miss?'<div class="prs-miss"><i class="fa-solid fa-circle-exclamation"></i> '+miss+'</div>':'')+'</div></div>';
  const mE=s.all.length-s.em.length, mW=s.all.length-s.wa.length;
  el.innerHTML=card(ch!=='whatsapp','em','<i class="fa-solid fa-envelope"></i>',s.em.length,'email'+(s.em.length===1?'':'s'),test?'From your Gmail, marked [TEST]':'From the customercare2 mailbox',mE?mE+' ha'+(mE===1?'s':'ve')+' no email':'')
    +card(ch!=='email','wa','<i class="fa-brands fa-whatsapp"></i>',s.wa.length,'WhatsApp'+(s.wa.length===1?'':'s'),test?'To the test numbers ticked below':'From the project’s WhatsApp account',mW?mW+' ha'+(mW===1?'s':'ve')+' no usable mobile':'');
};
window.prmSendAsk=function(){
  const s=prmSendRows(); if(!s.all.length) return;
  const total=s.all.reduce((a,r)=>a+Number(r.net_outstanding||0),0), first=s.wa[0]||s.all[0];
  openModal('<div class="modal-head"><h3><i class="fa-solid fa-paper-plane"></i> Send outstanding reminders</h3><span class="x" onclick="closeModal()">&times;</span></div>'
    +'<div class="modal-body prs"><div id="prmSendBody">'
      +'<div class="prs-sum"><div><div class="prs-k">Customers</div><div class="prs-v">'+s.all.length+'</div></div><div><div class="prs-k">Outstanding</div><div class="prs-v">₹'+prmInr(total)+'</div></div></div>'
      +'<div class="prs-lbl">Send by</div>'+prmSendBySel()
      +'<div id="prmCounts" class="prs-chs"></div>'
      +'<div class="prs-note"><i class="fa-solid fa-paperclip"></i> Each one carries the customer’s own Reminder Letter (PDF). Anyone already reminded today that way is skipped.</div>'
      +(first&&PRM.settings&&PRM.settings.wa_body?'<details class="prs-msg"><summary>Preview the WhatsApp message</summary><div class="prs-bubble">'+esc(prmWaMsg(first))+'</div><div class="prs-for">Shown for '+esc(prmName(first))+'</div></details>':'')
    +'</div></div>'
    +'<div class="modal-foot"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="prmGo" onclick="prmSendBoth()"><i class="fa-solid fa-paper-plane"></i> Send reminders</button></div>','md');
  prmSendCounts();
};
// test: emailIds / waIds = test recipient ids; real: none
window.prmSendBoth=async function(test){
  const ch=PRM.sendBy||'both', s=prmSendRows();
  const em=test?s.em.slice(0,5):s.em, wa=test?s.wa.slice(0,5):s.wa;
  const emT=test?test.em:null, waT=test?test.wa:null;
  const doEm=ch!=='whatsapp'&&em.length&&(!test||emT.length), doWa=ch!=='email'&&wa.length&&(!test||waT.length);
  if(!doEm&&!doWa){ toast(test?'Tick a test address or number for the chosen way of sending':'Nobody to send to that way','err'); return; }
  PRM._combo=true; let pre='';
  try{
    if(doEm){ await prmSendGo(emT||undefined,em); const b=$('prmSendBody'); pre=b?b.innerHTML:''; }
    if(doWa) await prmWaGo(waT||undefined,wa,pre);
  } finally { PRM._combo=false; }
  if(!test){ PRM.sel.clear(); prmList(); }
};
/* SEND TEST - the ticked customers' real email / WhatsApp message and Reminder Letter, to test addresses and numbers
   only (postsales.reminder_test_recipients: a row has an email, a mobile, or both). The customer gets nothing. */
window.prmTestAsk=async function(){
  const s=prmSendRows(); if(!s.all.length||s.all.length>5) return;
  const {data:tt}=await sb.schema('postsales').from('reminder_test_recipients').select('id,email,phone,customer_name').order('id');
  PRM.tests=(tt||[]).filter(t=>t.email||prmPhone(t.phone)); if(!PRM.testOn) PRM.testOn=new Set(PRM.tests.filter(t=>t.email===state.email||prmPhone(t.phone)).map(t=>t.id));
  const list=()=>PRM.tests.length?PRM.tests.map(t=>'<label style="display:flex;align-items:center;gap:8px;padding:5px 0"><input type="checkbox" class="prm-cb"'+(PRM.testOn.has(t.id)?' checked':'')+' onchange="prmTestPick('+t.id+',this.checked)"> '
      +(t.email?'<i class="fa-solid fa-envelope" style="color:var(--slate)"></i> '+esc(t.email):'')+(t.email&&prmPhone(t.phone)?' &nbsp; ':'')+(prmPhone(t.phone)?'<i class="fa-brands fa-whatsapp" style="color:#16a34a"></i> '+esc(prmPhone(t.phone)):'')
    +'<button class="prm-ibtn" style="margin-left:auto;width:26px;height:26px" title="Remove" onclick="prmTestDel('+t.id+')"><i class="fa-solid fa-xmark"></i></button></label>').join('')
    :'<div class="prm-sub" style="padding:4px 0">No test addresses yet - add one below.</div>';
  openModal('<div class="modal-head"><h3><i class="fa-solid fa-flask"></i> Send test</h3><span class="x" onclick="closeModal()">&times;</span></div>'
    +'<div class="modal-body prs"><div id="prmSendBody"><div class="prs-lbl">Send by</div>'+prmSendBySel()
      +'<div class="prs-note" style="margin:0 0 12px"><i class="fa-solid fa-flask"></i> The real reminder and Reminder Letter of <b>'+s.all.map(r=>esc(prmName(r))).join(', ')+'</b> go <b>only</b> to the test addresses and numbers ticked below - email from your Gmail (ayushruia1@gmail.com) marked [TEST], WhatsApp from the account set for their project. The customer gets nothing.</div>'
      +'<div id="prmCounts" class="prs-chs" data-test="1"></div>'
      +'<div class="prs-lbl" style="margin-top:14px">Test addresses and numbers</div><div id="prmTestList" class="prs-tests">'+list()+'</div>'
      +'<div style="display:flex;gap:6px;margin-top:6px"><input id="prmTestNew" placeholder="Add a test email or mobile number" style="flex:1;height:34px;padding:0 10px;border:1px solid var(--line);border-radius:8px"><button class="btn btn-sm" onclick="prmTestAdd()">Add</button></div>'
    +'</div></div>'
    +'<div class="modal-foot"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="prmGo" onclick="prmTestGo()"><i class="fa-solid fa-flask"></i> Send test</button></div>','md');
  PRM._testList=list; prmSendCounts();
};
window.prmTestPick=function(id,on){ if(on) PRM.testOn.add(id); else PRM.testOn.delete(id); };
window.prmTestAdd=async function(){
  const el=$('prmTestNew'), raw=String(el&&el.value||'').trim(), mail=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)?raw.toLowerCase():'', ph=mail?'':prmPhone(raw);
  if(!mail&&!ph){ toast('Enter an email address or a 10-digit mobile number','err'); return; }
  const {data,error}=await sb.schema('postsales').from('reminder_test_recipients').insert({customer_name:'Test - '+(mail||ph),email:mail||null,phone:ph||null,project:'TEST',flat:'Test',net_outstanding:10000,added_by:state.email}).select('id,email,phone,customer_name').single();
  if(error){ toast(error.message,'err'); return; }
  PRM.tests.push(data); PRM.testOn.add(data.id); $('prmTestList').innerHTML=PRM._testList(); el.value='';
};
window.prmTestDel=async function(id){
  const {error}=await sb.schema('postsales').from('reminder_test_recipients').delete().eq('id',id);
  if(error){ toast(error.message,'err'); return; }
  PRM.tests=PRM.tests.filter(t=>t.id!==id); PRM.testOn.delete(id); $('prmTestList').innerHTML=PRM._testList();
};
window.prmTestGo=function(){
  const on=PRM.tests.filter(t=>PRM.testOn.has(t.id));
  const em=on.filter(t=>t.email).map(t=>t.id).slice(0,5), wa=on.filter(t=>prmPhone(t.phone)).map(t=>t.id).slice(0,5);
  if(!em.length&&!wa.length){ toast('Tick at least one test address or number','err'); return; }
  prmSendBoth({em:em,wa:wa});
};
async function prmWaCall(payload){
  const {data:{session}}=await sb.auth.getSession();
  const rq=await fetch(SUPABASE_URL+'/functions/v1/customer-invite',{method:'POST',headers:{'Content-Type':'application/json','apikey':SUPABASE_KEY,'Authorization':'Bearer '+((session&&session.access_token)||'')},body:JSON.stringify(Object.assign({action:'wa_reminder_send'},payload))});
  const o=await rq.json().catch(()=>({}));
  if(!rq.ok||o.error) throw new Error(o.error||('HTTP '+rq.status));
  return o;
}
function prmWaMsg(r){ const t=(PRM.settings&&PRM.settings.wa_body)||''; return t.replace(/\{Amount\}|\{Net Outstanding\}/g,prmInr(r.net_outstanding)).replace(/\{Customer Name\}/g,String(r.customer_name||'').trim()).replace(/\{Project\}/g,prmProj(r.project)).replace(/\{Flat\}/g,prmFlat(r)); }
// WhatsApp to the bot, ten customers a call. pre = what the email part already reported (shown above).
window.prmWaGo=async function(testTo,rows,pre){
  const sel=rows||[]; pre=pre?pre+'<hr style="border:0;border-top:1px solid var(--line);margin:10px 0">':'';
  const go=$('prmGo'), box=$('prmSendBody'); if(go){ go.disabled=true; go.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i> Sending…'; go.onclick=null; }
  const say=t=>{ if(box) box.innerHTML=pre+t; };
  const res={queued:0,failed:[],skipped:[]};
  for(let i=0;i<sel.length;i+=10){
    const part=sel.slice(i,i+10);
    say('<i class="fa-solid fa-spinner fa-spin"></i> WhatsApp '+(testTo?'test - ':'')+'building letters and handing over '+(i+1)+'-'+(i+part.length)+' of '+sel.length+'…'
      +'<div style="font-size:12px;color:var(--slate);margin-top:6px">'+res.queued+' handed to WhatsApp &middot; '+res.skipped.length+' skipped &middot; '+res.failed.length+' not sent. Keep this window open.</div>');
    let o; try{ o=await prmWaCall(Object.assign({booking_nos:part.map(r=>r.booking_no)},testTo?{test_to:testTo}:{})); }
    catch(e){ res.failed.push(e.message); if(/not set up|switched on|sign in|Post Sales module/i.test(e.message)) break; continue; }
    res.queued+=o.queued||0;
    const nm=b=>{ const r=PRM.rows.find(x=>x.booking_no===b); return r?prmName(r):b; };
    (o.results||[]).forEach(x=>{ if(x.skipped) res.skipped.push(nm(x.booking_no)+' - '+x.error); else if(!x.ok) res.failed.push(nm(x.booking_no)+(x.to?' ('+x.to+')':'')+' - '+x.error); });
  }
  say('<b style="color:'+(res.queued?'#15803d':'#b91c1c')+'"><i class="fa-brands fa-whatsapp"></i> '+res.queued+' WhatsApp '+(testTo?'test ':'')+'message'+(res.queued===1?'':'s')+' handed to the bot</b>'
    +(res.queued?'<div style="font-size:12px;color:var(--slate);margin-top:4px">The Sent log shows each as Queued until the bot reports Sent or Not on WhatsApp.</div>':'')
    +(res.failed.length?'<div style="margin-top:8px;color:#b91c1c"><b>Not sent ('+res.failed.length+')</b><br>'+res.failed.map(esc).join('<br>')+'</div>':'')
    +(res.skipped.length?'<div style="margin-top:8px;color:var(--slate)"><b>Skipped ('+res.skipped.length+')</b><br>'+res.skipped.map(esc).join('<br>')+'</div>':''));
  if(go){ go.disabled=false; go.innerHTML='Close'; go.onclick=closeModal; }
  PRM.log.rows=null; PRM.logToday=null; prmLogCount();
};
/* THE REMINDER LETTER (2 Nov 2026) - Farvision's "Reminder Letter", built by JAIN-E from its own data so
   it can go with the email: the company block from Post Sales > Setup, the customer from Farvision's
   contacts (Customer Portal import), the PAN from the Booking Form flow where the booking went through it,
   and the outstanding table as each demand line billed minus what receipts were allocated to that same
   demand and charge (Farvision's own receipt allocation). Lines fully paid drop out, as on Farvision's.
   Checked against Farvision's letter for Debarun Bhattacharya, Gurukul B/4G: the same three lines,
   9,474 + 29,001 + 43,859 = 82,334. */
let PRM_PAN=null;
function prmMoney(n){ return (Math.round((Number(n)||0)*100)/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function prmDmy(d){ if(!d) return ''; const p=String(d).slice(0,10).split('-'); return p[2]+'/'+p[1]+'/'+p[0]; }
function prmWords(n){
  n=Math.round(Number(n)||0); if(!n) return 'Zero';
  const a=['','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'];
  const b=['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
  const two=x=>x<20?a[x]:(b[Math.floor(x/10)]+(x%10?' '+a[x%10]:''));
  const three=x=>(x>=100?a[Math.floor(x/100)]+' Hundred'+(x%100?' ':''):'')+(x%100?two(x%100):'');
  const cr=Math.floor(n/1e7); n%=1e7; const lk=Math.floor(n/1e5); n%=1e5; const th=Math.floor(n/1e3); n%=1e3;
  return [cr?(cr>99?prmWords(cr):two(cr))+' Crore':'',lk?two(lk)+' Lakh':'',th?two(th)+' Thousand':'',n?three(n):''].filter(Boolean).join(' ');
}
// "VEHICLE PARKING_4" / "ADVANCE MAINTENANCE  at ADJUSTABLE at _2" -> what the charge is called on paper.
function prmHead(h){ return String(h||'').replace(/\s+at\s+(ADJUSTABLE|DEPOSIT|ACTUAL)\s+at\s*/ig,' ').replace(/[_ ]+\d+\s*$/,'').replace(/\s+/g,' ').trim(); }
async function prmPans(){
  if(PRM_PAN) return PRM_PAN;
  const {data}=await sb.schema('acc').from('booking_audits')
    .select('pan:result->fields->customer_pan->>value,flat:result->fields->flat->>value,name:result->fields->customer_name->>value');
  PRM_PAN=(data||[]).filter(x=>x.pan&&/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(String(x.pan).trim())); return PRM_PAN;
}
/* The PAN Farvision prints, from its Customer Outstanding file - masked there ("XXXXX3204H"), as on its own
   letters. Used where the booking did not go through the Booking Form flow, which has the full PAN. Read once. */
let PRM_FVPAN=null, PRM_FVSTATUS=null;
async function prmFvRead(){
  const {data}=await sb.schema('cust').from('import_batches').select('raw_rows').eq('import_type','outstanding').eq('status','completed')
    .order('imported_at',{ascending:false}).limit(1).maybeSingle();
  PRM_FVPAN={}; PRM_FVSTATUS={};
  ((data&&data.raw_rows)||[]).forEach(r=>{ if(!r.bookingNo) return; if(r.pan) PRM_FVPAN[r.bookingNo]=String(r.pan).trim().toUpperCase(); PRM_FVSTATUS[r.bookingNo]=r.status||''; });
}
async function prmFvPans(){ if(!PRM_FVPAN) await prmFvRead(); return PRM_FVPAN; }
async function prmLetterData(bookingNo){
  const C=sb.schema('cust');
  const {data:u,error}=await C.from('units').select('id,project_id,tower,unit_code,application_no').eq('booking_no',bookingNo).is('deleted_at',null).order('id',{ascending:false}).limit(1).maybeSingle();
  if(error||!u) throw new Error('This booking is not in the Customer Portal data');
  const [ct,pj,su,inv,rc,os,pans]=await Promise.all([
    C.from('farvision_contacts').select('contact_name,contact_phone,contact_email,contact_address').eq('unit_id',u.id).eq('is_current',true).is('deleted_at',null).order('id',{ascending:false}).limit(1).maybeSingle(),
    C.from('projects').select('name').eq('id',u.project_id).maybeSingle(),
    sb.schema('postsales').from('project_setup').select('company_name,company_address,company_pan,company_gstin').eq('project_id',u.project_id).maybeSingle(),
    C.from('invoices').select('document_no,document_date,due_date,status,invoice_items(schedule,revenue_head,net_amount,sort_order)').eq('unit_id',u.id).eq('is_current',true).is('deleted_at',null),
    C.from('money_receipts').select('is_reversed,receipt_items(against_demand_no,schedule,revenue_head,amount)').eq('unit_id',u.id).eq('is_current',true).is('deleted_at',null),
    C.from('outstanding_snapshot').select('net_outstanding,bill_outstanding,on_account,late_fee_accrued,as_on_date').eq('unit_id',u.id).eq('is_current',true).is('deleted_at',null).maybeSingle(),
    prmPans()]);
  /* A line is one demand + one instalment + one charge: Farvision can put a whole payment plan in a single
     demand, with "Unit Cost" under every instalment, and receipts are allocated to each separately. */
  const key=(doc,sch,h)=>(doc||'')+'|'+String(sch||'').replace(/\s+/g,' ').trim().toUpperCase()+'|'+prmHead(h).toUpperCase();
  const got={}; ((rc.data)||[]).filter(r=>!r.is_reversed).forEach(r=>(r.receipt_items||[]).forEach(i=>{
    const k=key(i.against_demand_no,i.schedule,i.revenue_head); got[k]=(got[k]||0)+Number(i.amount||0); }));
  const today=new Date(); today.setHours(0,0,0,0);
  const lines=[], seen={};
  ((inv.data)||[]).filter(i=>i.status!=='Cancel').sort((a,b)=>String(a.document_date).localeCompare(String(b.document_date))).forEach(i=>{
    const items=(i.invoice_items||[]).sort((a,b)=>(a.sort_order||0)-(b.sort_order||0));
    const sched=[...new Set(items.map(x=>String(x.schedule||'').trim()))];   // instalments in the demand's own order
    items.forEach(it=>{
      const head=prmHead(it.revenue_head), k=key(i.document_no,it.schedule,it.revenue_head);
      if(seen[k]){ seen[k].bill+=Number(it.net_amount||0); return; }
      const due=i.due_date||i.document_date;
      seen[k]={particulars:String(it.schedule||'').trim()+'.'+head, bill_no:i.document_no, bill_date:i.document_date, due_date:due,
               days:due?Math.max(0,Math.round((today-new Date(due+'T00:00:00'))/864e5)):'', bill:Number(it.net_amount||0), k:k,
               ord:sched.indexOf(String(it.schedule||'').trim())};
      lines.push(seen[k]);
    });
  });
  lines.forEach(l=>{ l.rec=Math.min(l.bill,got[l.k]||0); l.bal=Math.round((l.bill-l.rec)*100)/100; });
  // Farvision's order: oldest demand first, charges A-Z within it.
  const byAge=(a,b)=>String(a.bill_date).localeCompare(String(b.bill_date))||a.bill_no.localeCompare(b.bill_no)||(a.ord-b.ord)||a.particulars.localeCompare(b.particulars);
  /* Receipt lines with no demand number (money received but not set against a demand in the register) go
     against the oldest unpaid lines first - Debarun-style letters were lakhs too high without this. */
  let loose=Object.keys(got).filter(k=>k.split('|')[0]==='').reduce((a,k)=>a+got[k],0);
  lines.slice().sort(byAge).forEach(l=>{ if(loose<=0||l.bal<=0) return; const t=Math.min(loose,l.bal); l.rec+=t; l.bal=Math.round((l.bal-t)*100)/100; loose-=t; });
  let due=lines.filter(l=>l.bal>0.5).sort(byAge);
  /* THE AMOUNT IS ALWAYS FARVISION'S. Where the demand-by-demand detail rebuilt from the registers does not
     come to Farvision's Bill Outstanding (old or re-issued demands, receipts set against other demands), the
     letter carries one line with Farvision's own figure instead of a breakdown that would state a wrong one. */
  const snap=os.data||null, billOs=snap&&snap.bill_outstanding!=null?Number(snap.bill_outstanding):null;
  const summary=billOs!=null&&Math.abs(due.reduce((a,l)=>a+l.bal,0)-billOs)>1;
  if(summary) due=billOs>0.5?[{particulars:'Total outstanding as per our records as on '+prmDmy(snap.as_on_date),bill_no:'',bill_date:'',due_date:'',days:'',bill:billOs,rec:0,bal:billOs}]:[];
  const c=ct.data||{}, nm=String(c.contact_name||'').trim();
  const first=nm.replace(/^(mr|mrs|ms|dr|miss)\.?\s+/i,'').split(/\s+/)[0].toUpperCase();
  const pan=(pans||[]).find(p=>String(p.flat||'').trim().toUpperCase()===String(u.unit_code||'').toUpperCase()
                              &&String(p.name||'').toUpperCase().indexOf(first)!==-1);
  const flr=String(u.unit_code||'').match(/^(\d+)/), cat=String(u.unit_code||'').replace(/^\d+[-\d]*/,'');
  return {booking_no:bookingNo, unit:u, project:(pj.data||{}).name||'', setup:su.data||{}, contact:c, name:nm,
          pan:pan?String(pan.pan).toUpperCase():((await prmFvPans())[bookingNo]||''), floor:flr?flr[1]:'', category:cat, lines:due, summary:summary,
          onacc:snap?Math.max(0,Number(snap.on_account||0)):0,
          total:due.reduce((a,l)=>a+l.bal,0)-(snap?Math.max(0,Number(snap.on_account||0)):0), net:snap?Number(snap.net_outstanding||0):null,
          late:os.data?Number(os.data.late_fee_accrued||0):0, ref:'JRM/'+u.id+'/'+new Date().toISOString().slice(0,10).replace(/-/g,'')};
}
// Drawn like Farvision's: a 612 x 864 page, company block, the addressee against a reference column,
// the outstanding table and the late payment fee summary.
async function prmLetterPdf(d){
  const L=await loadPdfLib(); if(!L) throw new Error('The PDF library could not be loaded');
  const doc=await L.PDFDocument.create(); doc.setTitle('Reminder Letter '+d.booking_no);
  const reg=await doc.embedFont(L.StandardFonts.Helvetica), bold=await doc.embedFont(L.StandardFonts.HelveticaBold);
  const W=612, H=864, M=36, INK=L.rgb(0,0,0), GREY=L.rgb(.93,.93,.93);
  const clean=t=>String(t==null?'':t).replace(/₹/g,'Rs.').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/[^ -ÿ]/g,'').trim();
  const wrap=(t,w,f,s)=>{ const out=[]; let ln=''; clean(t).split(/\s+/).filter(Boolean).forEach(wd=>{ const x=ln?ln+' '+wd:wd; if(f.widthOfTextAtSize(x,s)>w&&ln){ out.push(ln); ln=wd; } else ln=x; }); if(ln) out.push(ln); return out.length?out:['']; };
  let pg=doc.addPage([W,H]), y=H-M;
  const txt=(t,x,yy,o)=>{ o=o||{}; const f=o.bold?bold:reg, s=o.size||8, c=clean(t); const tw=f.widthOfTextAtSize(c,s);
    pg.drawText(c,{x:o.align==='center'?(W-tw)/2:o.align==='right'?x-tw:x,y:yy,size:s,font:f,color:INK}); };
  const st=d.setup||{};
  txt(String(st.company_name||'THE JAIN GROUP').toUpperCase(),0,y-12,{bold:true,size:12,align:'center'}); y-=24;
  wrap(String(st.company_address||'').replace(/\n/g,', '),W-2*M,reg,8).forEach(l=>{ txt(l,0,y-8,{align:'center'}); y-=11; });
  y-=6; if(st.company_gstin){ txt('GSTIN',M,y-8); txt(': '+st.company_gstin,M+80,y-8); y-=14; }
  if(st.company_pan){ txt('PAN',M,y-8); txt(': '+st.company_pan,M+80,y-8); y-=14; }
  y-=6; txt('Reminder Letter',0,y-10,{bold:true,size:10,align:'center'}); txt('Date :  '+prmDmy(new Date().toISOString()),W-M,y-20,{align:'right'}); y-=36;
  const c=d.contact||{}, half=310;
  /* Farvision's address field repeats itself ("MIDNAPORE,MIDNAPORE,WEST MIDNAPORE") - the same part twice in
     a row is printed once, and the PIN gets its label as on Farvision's letter. Nothing else is changed. */
  const addr=String(c.contact_address||'').split(/\s*,\s*/).reduce((a,p)=>{ const t=p.replace(/\s+/g,' ').trim(); if(t&&(!a.length||a[a.length-1].toUpperCase()!==t.toUpperCase())) a.push(t); return a; },[])
    .join(', ').replace(/\s*\b(\d{6})\s*$/,' PIN:$1');
  const left=[[d.name,'',true]].concat(wrap(addr,half-M-20,reg,8).map(l=>[l,'']))
    .concat([['',''],['Contact No',': '+(c.contact_phone||'')],['Email',': '+String(c.contact_email||'').toUpperCase()],['GSTIN',': UnRegistered'],['PAN',': '+(d.pan||'-')]]);
  const right=[['Reminder No',': '+d.ref],['Reminder Date',': '+prmDmy(new Date().toISOString())],['Project',': '+d.project],['Floor',': '+d.floor],
    ['Category',': '+d.category],['Unit No',': '+(d.unit.unit_code||'')],['Tower',': '+(d.unit.tower||'')],['Booking No.',': '+d.booking_no],['Application No.',': '+(d.unit.application_no||'')]];
  const top=y;
  left.forEach((r,i)=>{ const yy=top-8-i*12.5; if(r[1]===''||r[2]){ txt(r[0],M,yy,{bold:!!r[2]}); } else { txt(r[0],M,yy); txt(r[1],M+64,yy); } });
  right.forEach((r,i)=>{ const yy=top-8-i*12.5; txt(r[0],half+37,yy); txt(r[1],half+110,yy); });
  y=top-12.5*Math.max(left.length,right.length)-14;
  txt('Dear Sir/Madam,',M,y-8); y-=20;
  wrap('According to which you had to deposit your due payment against the total value of your Unit. But after repeated Demand / reminder, you have not made payments. Now the company is providing you an opportunity to pay your dues, mentioned as under:',W-2*M,reg,8)
    .forEach(l=>{ txt(l,M,y-8); y-=11; });
  y-=10; txt('Outstanding details :',M+4,y-10,{bold:true,size:9.5}); y-=22;
  /* 20 Nov 2026 (Ayush: "the Table's last 2 Column's data is overlapping"): Rec Amt. and Bal Amt. were 52 and 42pt
     wide, too narrow for lakh figures such as 7,70,070.00, so the numbers ran into the column beside them. The money
     columns are now 68pt each (the same 540pt page width overall), and a figure that still does not fit is set a
     little smaller to stay inside its own box - it never crosses a line. */
  const cw=[126,82,48,48,32,68,68,68], ttl=['Particulars','Bill No.','Bill Date','Due Date','Due Days','Bill Amt.','Rec Amt.','Bal Amt.'], rgt=[0,0,0,0,1,1,1,1];
  const row=(cells,o)=>{ o=o||{}; const f=o.bold?bold:reg, s=7.6, pad=3, lh=s+2.6;
    const laid=cells.map((t,i)=>(rgt[i]&&!o.head)?[clean(t)]:wrap(t,cw[i]-2*pad,f,s)); const h=Math.max(...laid.map(x=>x.length))*lh+2*pad;
    if(y-h<M+30){ pg=doc.addPage([W,H]); y=H-M; if(!o.head) row(ttl,{bold:true,fill:GREY,head:true}); }
    let x=M; laid.forEach((ls,i)=>{ if(o.fill) pg.drawRectangle({x:x,y:y-h,width:cw[i],height:h,color:o.fill});
      pg.drawRectangle({x:x,y:y-h,width:cw[i],height:h,borderColor:INK,borderWidth:.5});
      ls.forEach((ln,j)=>{ let ss=s, tw=f.widthOfTextAtSize(ln,s); const room=cw[i]-2*pad; if(tw>room){ ss=s*room/tw; tw=room; }
        pg.drawText(ln,{x:rgt[i]?x+cw[i]-pad-tw:x+pad,y:y-pad-s-j*lh+1.5,size:ss,font:f,color:INK}); });
      x+=cw[i]; }); y-=h; };
  row(ttl,{bold:true,fill:GREY,head:true});
  d.lines.forEach(l=>row([l.particulars,l.bill_no,prmDmy(l.bill_date),prmDmy(l.due_date),String(l.days),prmMoney(l.bill),prmMoney(l.rec),prmMoney(l.bal)]));
  const sb_=d.lines.reduce((a,l)=>a+l.bill,0), sr=d.lines.reduce((a,l)=>a+l.rec,0);
  row(['Sub Total :','','','','',prmMoney(sb_),prmMoney(sr),prmMoney(d.lines.reduce((a,l)=>a+l.bal,0))],{bold:true,fill:GREY});
  // Money received but not yet set against any demand - Farvision's "On Account" - comes off the total.
  if(d.onacc>0.5) row(['Less : Amount received on account (not yet adjusted)','','','','','','','-'+prmMoney(d.onacc)],{bold:true});
  y-=12; wrap('Total Payable : Rupees '+prmWords(d.total)+' Only',W-2*M-80,bold,8.5).forEach((l,i,a)=>{ txt(l,M+4,y-9,{bold:true,size:8.5}); if(i===a.length-1) txt(prmMoney(d.total),W-M,y-9,{bold:true,size:8.5,align:'right'}); y-=12; });
  y-=14; if(y<M+90){ pg=doc.addPage([W,H]); y=H-M; }
  txt('Late Payment Fees Summary as on '+prmDmy(new Date().toISOString()),M,y-10,{bold:true,size:9}); y-=20;
  const lw=[120,105,105,105,105], lt=['','Late Payment Fee Accrued','Late Payment Fee Waived','Late Payment Fee Paid','Late Payment Fee Outstanding'];
  // Each heading wraps inside its own box - "Late Payment Fee Outstanding" ran into the box beside it.
  const lrow=(cells,b)=>{ const f=b?bold:reg, s=7.4, lines=cells.map((t,i)=>wrap(t,lw[i]-8,f,s)), h=Math.max(...lines.map(l=>l.length))*(s+2.4)+7;
    let x=M; lines.forEach((ls,i)=>{ pg.drawRectangle({x:x,y:y-h,width:lw[i],height:h,borderColor:INK,borderWidth:.5,color:b?GREY:undefined});
      ls.forEach((ln,j)=>{ const tw=f.widthOfTextAtSize(ln,s); pg.drawText(ln,{x:i?x+lw[i]-4-tw:x+4,y:y-4-s-j*(s+2.4)+1.5,size:s,font:f,color:INK}); }); x+=lw[i]; }); y-=h; };
  lrow(lt,true); lrow(['Sub Total :-',prmMoney(d.late),'-','-',prmMoney(d.late)]);
  // 23 Dec 2026 (Ayush): delay-charge clause - 16.65% a year on a demand unpaid 30 days after it is raised (as in the Interest and Aging Report)
  y-=20; if(y<M+130){ pg=doc.addPage([W,H]); y=H-M; }
  wrap(PRM_DELAY_CLAUSE,W-2*M,bold,8).forEach(l=>{ txt(l,M,y-8,{bold:true}); y-=11; });
  y-=12; txt('Please ignore this letter if the payment has already been made.',M,y-8); y-=24;
  txt('For '+String(st.company_name||'The Jain Group'),M,y-8,{bold:true}); y-=40; txt('Authorised Signatory',M,y-8,{bold:true});
  const pages=doc.getPages(); pages.forEach((p,i)=>{ const t='Page '+(i+1)+' of '+pages.length; p.drawText(t,{x:(W-reg.widthOfTextAtSize(t,6.5))/2,y:22,size:6.5,font:reg,color:INK});
    const s='This is a system generated letter. No signature required.'; p.drawText(s,{x:M,y:22,size:6.5,font:reg,color:L.rgb(.4,.4,.4)}); });
  return await doc.save();
}
// Opens a customer's letter in a new tab - nothing is sent.
window.prmLetter=async function(ix){
  const r=PRM.rows[ix]; if(!r) return;
  const w=window.open('','_blank');
  try{
    const d=await prmLetterData(r.booking_no);
    if(d.net!=null&&Math.abs(d.net-d.total)>1) toast('Letter lines total ₹'+prmInr(d.total)+' but Farvision’s outstanding says ₹'+prmInr(d.net)+' - check before sending','warn');
    const url=URL.createObjectURL(new Blob([await prmLetterPdf(d)],{type:'application/pdf'}));
    if(w) w.location=url; else location.assign(url);
  }catch(e){ if(w) w.close(); toast('Could not build the letter: '+e.message,'err'); }
};
window.prmSel=function(ix,on){ const r=PRM.rows[ix]; if(!r) return; if(on) PRM.sel.add(r.booking_no); else PRM.sel.delete(r.booking_no); prmList(); };
window.prmSelGroup=function(gi,on){ const p=(PRM._grp||[])[gi]; PRM.rows.filter(r=>r.project===p&&prmPick(r)).forEach(r=>{ if(on) PRM.sel.add(r.booking_no); else PRM.sel.delete(r.booking_no); }); prmList(); };
window.prmSelShown=function(on){ prmShown().forEach(r=>{ if(on) PRM.sel.add(r.booking_no); else PRM.sel.delete(r.booking_no); }); prmList(); };


/* SCHEDULES (20 Nov 2026, Ayush: "a person can choose some customers and then select in what frequency their email will
   go - Daily, Weekly, Fortnightly or Monthly ... 15 mins after the Import is fully done ... if the Import does not happen
   that day the Email won't go"). postsales.reminder_schedules, one per customer. The server sends them (customer-invite
   reminder_schedule_run) 15 minutes after the day's Farvision import; anyone scheduled can still be sent by hand. */
const PRM_DOW=['','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
async function prmSchedRead(){
  const {data,error}=await sb.schema('postsales').from('reminder_schedules').select('*');
  if(error){ PRM.sched=null; return; }   // the table arrives tonight
  PRM.sched={}; (data||[]).forEach(s=>{ PRM.sched[s.booking_no]=s; });
  PRM.schedHasCh=data&&data.length?('channel' in data[0]):PRM.schedHasCh;
  if(PRM.schedHasCh==null){ const t=await sb.schema('postsales').from('reminder_schedules').select('channel').limit(1); PRM.schedHasCh=!t.error; }
}
function prmOrd(n){ const s=n%100; return n+((s>10&&s<14)?'th':({1:'st',2:'nd',3:'rd'}[n%10]||'th')); }
const PRM_CH={email:'Email',whatsapp:'WhatsApp',both:'Email + WhatsApp'};
function prmSchedLabel(s){ const f=prmSchedFreq(s); return s.channel&&s.channel!=='email'?f+' · '+PRM_CH[s.channel]:f; }
function prmSchedFreq(s){
  if(s.frequency==='daily') return 'Daily';
  if(s.frequency==='weekly') return 'Weekly · '+PRM_DOW[s.weekday].slice(0,3);
  if(s.frequency==='fortnightly') return 'Fortnightly · '+PRM_DOW[s.weekday].slice(0,3);
  return 'Monthly · '+prmOrd(s.month_day);
}
// the next day it is due (an import has to happen that day for it to go)
function prmSchedNext(s){
  const ist=new Date(Date.now()+5.5*3600e3); const d=new Date(Date.UTC(ist.getUTCFullYear(),ist.getUTCMonth(),ist.getUTCDate()));
  const start=new Date(s.start_date+'T00:00:00Z');
  for(let i=0;i<70;i++){ const dd=new Date(d.getTime()+i*864e5); if(dd<start) continue;
    const dow=((dd.getUTCDay()+6)%7)+1, last=new Date(Date.UTC(dd.getUTCFullYear(),dd.getUTCMonth()+1,0)).getUTCDate();
    const ok=s.frequency==='daily'||(s.frequency==='weekly'&&dow===s.weekday)||(s.frequency==='fortnightly'&&dow===s.weekday&&Math.floor((dd-start)/864e5/7)%2===0)
      ||(s.frequency==='monthly'&&dd.getUTCDate()===Math.min(s.month_day,last));
    if(ok) return dd.toISOString().slice(0,10); }
  return null;
}
/* SCHEDULE = THE ACCOUNTABILITY DATE PICKER, AS ITS OWN DROPDOWN (25 Nov 2026, Ayush: "why is it opening in a popup - it will be a normal date picker like it opens in Accountability"):
   the Schedule button opens the picker right under itself, as a task's due date does - Every day, Weekly, Fortnightly, Monthly - and Done saves it for the ticked customers. */
function prmDpClose(){
  const el=document.getElementById('prmDpPop'); if(el) el.remove();
  if(PRM._dpOut){ document.removeEventListener('mousedown',PRM._dpOut,true); PRM._dpOut=null; }
  window.removeEventListener('resize',prmDpClose);
}
window.prmSchedAsk=async function(ev){
  if(ev&&ev.stopPropagation) ev.stopPropagation();
  const btn=(ev&&ev.currentTarget)||null;
  if(document.getElementById('prmDpPop')){ prmDpClose(); return; }
  const sel=PRM.rows.filter(r=>PRM.sel.has(r.booking_no)&&prmPick(r)); if(!sel.length||!PRM.sched) return;
  // the date picker lives in Accountability's script (not on this page): load it first
  if(typeof window.accDpMount!=='function'&&typeof ensurePageScript==='function'){ try{ await ensurePageScript('tasks'); }catch(e){} }
  if(typeof window.accDpMount!=='function'){ toast('The date picker is still loading - try again in a moment','err'); return; }
  const now=new Date(Date.now()+5.5*3600e3), dom=now.getUTCDate();
  const el=document.createElement('div'); el.id='prmDpPop'; el.style.cssText='position:fixed;z-index:100000;top:0;left:0;visibility:hidden';
  // 23 Dec 2026: how it goes - Email, WhatsApp or both - above the picker (once the channel column exists)
  PRM.schedCh=PRM.schedCh||'email';
  el.innerHTML=(PRM.schedHasCh?'<div style="background:var(--bg-card,#fff);border:1px solid var(--line);border-radius:12px 12px 0 0;border-bottom:0;padding:10px 12px;display:flex;align-items:center;gap:8px;font-size:13px"><b>Send by</b>'
      +'<select id="prmSchedCh" onchange="PRM.schedCh=this.value" style="flex:1;height:32px;border:1px solid var(--line);border-radius:8px;padding:0 8px">'
      +Object.keys(PRM_CH).map(k=>'<option value="'+k+'"'+(PRM.schedCh===k?' selected':'')+'>'+PRM_CH[k]+'</option>').join('')+'</select></div>':'')
    +'<div id="prmDpBox"></div>'; document.body.appendChild(el);
  window.accDpMount($('prmDpBox'),null,{footer:true,plain:true,freqs:['daily','weekly','fortnightly','monthly'],freq:'weekly',dow:now.getUTCDay(),dom:dom,
    onDone:function(r){ if(!r){ prmDpClose(); return; } prmSchedSave(r); }});
  // under the button (above it when there is no room), kept inside the window - placed again once it has its real size
  const place=function(){ const m=8, vw=document.documentElement.clientWidth, vh=window.innerHeight, q=el.getBoundingClientRect(), w=q.width, h=q.height, r=btn?btn.getBoundingClientRect():{left:m,right:m,top:80,bottom:80};
    let top=r.bottom+4; if(top+h>vh-m) top=r.top-h-4; if(top<m) top=m;
    el.style.top=top+'px'; el.style.left=Math.max(m,Math.min(r.right-w,vw-w-m))+'px'; el.style.visibility='visible'; };
  place(); requestAnimationFrame(place); setTimeout(place,120);
  PRM._dpOut=function(e){ if(el.contains(e.target)||(btn&&btn.contains(e.target))) return; prmDpClose(); };
  setTimeout(function(){ document.addEventListener('mousedown',PRM._dpOut,true); },0);
  window.addEventListener('resize',prmDpClose);
};
window.prmSchedSave=async function(res){
  const sel=PRM.rows.filter(r=>PRM.sel.has(r.booking_no)&&prmPick(r)); if(!sel.length){ prmDpClose(); return; }
  const pk=res&&res.recur; if(!pk){ toast('Choose how often','err'); return; }
  const f=pk.freq, wd=pk.weekdays&&pk.weekdays.length?(pk.weekdays[0]===0?7:pk.weekdays[0]):null, md=pk.monthdays&&pk.monthdays.length?(pk.monthdays[0]==='last'?31:Number(pk.monthdays[0])):null;
  // the first fortnightly day the picker offered (it decides which weeks count); every other schedule starts today
  const today=new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10), start=f==='fortnightly'&&pk.start?pk.start:today;
  const done=document.querySelector('#prmDpPop .dp-done'); if(done){ done.disabled=true; done.textContent='Saving…'; }
  const rows=sel.map(r=>Object.assign({booking_no:r.booking_no,customer_name:String(r.customer_name||'').trim(),project:prmProj(r.project),frequency:f,
    weekday:(f==='weekly'||f==='fortnightly')?wd:null,month_day:f==='monthly'?md:null,start_date:start,active:true,created_by:state.email,updated_at:new Date().toISOString()},
    PRM.schedHasCh?{channel:PRM.schedCh||'email'}:{}));
  // WhatsApp needs a mobile; Email needs an email - say who will be left out
  const ch=PRM.schedHasCh?(PRM.schedCh||'email'):'email', noWay=sel.filter(r=>(ch==='email'&&!r.email)||(ch==='whatsapp'&&!prmPhone(r.phone)));
  if(noWay.length&&!confirm(noWay.length+' of these customers '+(ch==='email'?'have no email':'have no usable mobile')+' and will be skipped each time. Schedule anyway?')){ if(done){ done.disabled=false; done.textContent='Done'; } return; }
  const {error}=await sb.schema('postsales').from('reminder_schedules').upsert(rows,{onConflict:'booking_no'});
  if(error){ toast(error.message,'err'); if(done){ done.disabled=false; done.textContent='Done'; } return; }
  prmDpClose(); toast(sel.length+' customer'+(sel.length===1?'':'s')+' scheduled','ok'); PRM.sel.clear(); await prmSchedRead(); prmDraw();
};
window.prmSchedDraw=function(){
  const host=$('prmSched'); if(!host) return;
  if(!PRM.sched){ host.innerHTML='<div class="empty" style="padding:26px">Scheduling is being set up - it is ready from 8 PM tonight.</div>'; return; }
  const list=Object.values(PRM.sched).sort((a,b)=>(b.active-a.active)||String(a.project).localeCompare(String(b.project))||String(a.customer_name).localeCompare(String(b.customer_name)));
  const net=b=>{ const r=PRM.rows.find(x=>x.booking_no===b); return r?Number(r.net_outstanding):null; };
  host.innerHTML='<div class="prm-selbar"><span><b>'+list.filter(s=>s.active).length+'</b> scheduled'+(list.some(s=>!s.active)?' &middot; '+list.filter(s=>!s.active).length+' paused':'')+'</span>'
      +'<span style="margin-left:auto;font-size:12px;color:var(--slate)">Each goes 15 min after that day’s import. No import that day = not sent that day.</span></div>'
    +'<div style="overflow:auto;max-height:calc(100vh - 400px)"><table id="prmTbl"><thead><tr><th>Customer</th><th>How often</th><th>Next due</th><th>Last sent</th><th style="text-align:right">Outstanding now</th><th></th></tr></thead><tbody>'
    +(list.length?list.map(s=>{ const n=net(s.booking_no), nx=s.active?prmSchedNext(s):null;
      return '<tr class="row"'+(s.active?'':' style="opacity:.55"')+'><td><div class="prm-nm">'+esc(s.customer_name||'')+'</div><div class="prm-sub">'+esc(s.project||'')+' &middot; '+esc(s.booking_no)+'</div></td>'
        +'<td>'+esc(prmSchedLabel(s))+(s.active?'':' <span class="prm-badge held" style="margin:0">Paused</span>')+'</td>'
        +'<td>'+(nx?esc(prmDmy(nx)):'—')+'</td>'
        +'<td>'+(s.last_sent_on?esc(prmDmy(s.last_sent_on)):'—')+(s.last_note&&s.last_note!=='sent'?'<div class="prm-sub" style="color:#b91c1c;white-space:normal">'+esc(s.last_note)+'</div>':'')+'</td>'
        +'<td class="prm-amt">'+(n!=null?'₹'+prmInr(n):'<span style="color:var(--slate);font-weight:500">not due</span>')+'</td>'
        +'<td class="prm-act"><button class="prm-ibtn" title="'+(s.active?'Pause':'Resume')+'" onclick="prmSchedToggle('+s.id+','+(!s.active)+')"><i class="fa-solid fa-'+(s.active?'pause':'play')+'"></i></button>'
        +'<button class="prm-ibtn" title="Remove the schedule" onclick="prmSchedDel('+s.id+')"><i class="fa-solid fa-trash"></i></button></td></tr>'; }).join('')
      :'<tr><td colspan="6"><div class="empty" style="padding:26px">Nobody is scheduled yet. Tick customers under To remind and press Schedule.</div></td></tr>')
    +'</tbody></table></div>';
};
window.prmSchedToggle=async function(id,on){
  const {error}=await sb.schema('postsales').from('reminder_schedules').update({active:on,updated_at:new Date().toISOString()}).eq('id',id);
  if(error){ toast(error.message,'err'); return; } await prmSchedRead(); prmDraw();
};
window.prmSchedDel=async function(id){
  if(!confirm('Remove this customer’s schedule? (They can still be reminded by hand.)')) return;
  const {error}=await sb.schema('postsales').from('reminder_schedules').delete().eq('id',id);
  if(error){ toast(error.message,'err'); return; } await prmSchedRead(); prmDraw();
};
