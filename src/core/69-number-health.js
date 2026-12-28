/* =============================================================================================
   NUMBER HEALTH (module id 'number_health', 24 Dec 2026). Which Knowlarity numbers are marked spam on Truecaller.
   Super admins and NUMBER_HEALTH_PEOPLE (06-nav.js); the database checks acc.number_health_people too, so add a person in both.

   Tab Today = yesterday's calls, checked today, with Start. Tab All data = today, the last 7 or the last 30 days, Both are grouped by call date, newest first, with that day's own results; the tiles count each number once, by its latest result.
   READ ONLY. Three columns: number, project, and what CallVerifier read on Truecaller (acc.number_health_checks).
   Numbers without a project are left out, of the totals too (28 Dec 2026); they stay in acc.number_health_calls.
   Nobody can set a result here (28 Dec 2026: "we cant choose from UI that number is spam or not").
   ============================================================================================= */
let NH={tab:'today',range:7,days:1,d:null,err:null,loading:false,f:'all',q:''};
const NH_RES={spam:['Spam','#b91c1c','#fef2f2'],clean:['Not spam','#15803d','#f0fdf4'],todo:['Not checked','#475569','#f1f5f9']};
const NH_CSS='<style>.nh-k{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px}.nh-c{padding:14px 16px}.nh-c .l{font-size:12.5px;color:var(--slate);font-weight:600}.nh-c .v{font-size:26px;font-weight:700;margin-top:4px;font-variant-numeric:tabular-nums}'
  +'.nh-note{padding:12px 14px;border-radius:10px;margin-bottom:14px;font-size:13.5px;line-height:1.5;background:var(--err-50);border:1px solid #fecaca;color:#991b1b}.nh-sub{font-size:12.5px;color:var(--slate)}'
  +'.nh-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px}.nh-bar input,.nh-bar select{height:36px;border:1px solid var(--line);border-radius:9px;padding:0 10px;font:inherit;font-size:13px;background:#fff;color:inherit}'
  +'.nh-w{overflow-x:auto;margin-bottom:16px}.nh-tab{background:none;border-width:0 0 2px;font-family:inherit;margin-bottom:0}.nh-day{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline;margin:18px 0 8px;font-size:15px}.nh-t{table-layout:fixed;min-width:560px}.nh-t th:first-child{width:20%}.nh-t th:last-child{width:26%}.nh-num{font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap}.nh-p{display:inline-block;padding:4px 10px;border-radius:7px;font-size:12.5px;font-weight:600;white-space:nowrap}</style>';
function nhYesterday(){ return new Date(Date.now()+330*6e4-864e5).toISOString().slice(0,10); }
function nhWhen(t){ return new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true}); }
function nhN(v){ return Number(v||0).toLocaleString('en-IN'); }
function nhPaint(){ if(PAGE==='number_health') renderPage(); }
async function nhLoad(){
  if(NH.loading) return;
  NH.loading=true; NH.err=null; nhPaint();
  try{ const r=await sb.rpc('number_health_day',{p_days:NH.days}); if(r.error) throw r.error; NH.d=r.data; }
  catch(e){ NH.err=e.message||'Could not load the numbers'; }
  NH.loading=false; nhPaint();
}
window.nhLoad=nhLoad;
// The CRM usually answers within seconds; look for the numbers every 3 seconds, for up to a minute.
window.nhGet=async function(){
  if(NH.getting) return;
  NH.getting=true; NH.err=null; renderPage();
  try{
    let r=await sb.rpc('number_health_fetch'); if(r.error) throw r.error;
    let got=false;
    for(let i=0;i<20&&!got;i++){ await new Promise(function(z){ setTimeout(z,3000); }); r=await sb.rpc('number_health_day',{p_days:NH.days}); if(r.error) throw r.error; NH.d=r.data; got=r.data.numbers.length>0; }
    if(!got) throw new Error('The CRM has not sent the numbers yet. Try again in a few minutes.');
  }catch(e){ NH.err=e.message||'Could not get the numbers'; }
  NH.getting=false; nhPaint();
};
// The Start button: only on the office computer, where tools/number-health-local.mjs answers /phone/. The live site never asks.
const NH_LOCAL=/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
let nhPh=null, nhTimer=null, nhAsk=0;
async function nhPhone(what){
  clearTimeout(nhTimer); nhTimer=null;
  if(!NH_LOCAL||PAGE!=='number_health') return;
  if(!what&&nhAsk<0) return;   // Start or Stop is on its way: its answer comes first
  const mine=what?(nhAsk=-Math.abs(nhAsk)-1):++nhAsk;
  let got;
  try{ const r=await fetch('/phone/'+(what||'status'),{method:what?'POST':'GET',headers:{'x-nh':'1'}}); if(!r.ok) throw new Error(); got=await r.json(); }
  catch(e){ got=null; }
  if(mine!==nhAsk) return;      // an older answer must not cover a newer one
  nhAsk=Math.abs(nhAsk);
  const was=JSON.stringify(nhPh), done=nhPh?nhPh.done+'|'+nhPh.day:null;
  if(got) nhPh=got;
  else { if(!nhPh) return; nhPh={phase:'error',message:'The program on this computer is not running.',spam:[],skipped:[],phone:{ok:false,why:''}}; }
  if(done!==null&&nhPh.day&&nhPh.done+'|'+nhPh.day!==done) nhLoad();   // new CRM numbers, or a new result
  else if(JSON.stringify(nhPh)!==was) nhPaint();
  clearTimeout(nhTimer); nhTimer=setTimeout(nhPhone,nhPh.running?2000:5000);
}
window.nhPhone=nhPhone;
function nhPanel(){
  const p=nhPh; if(!p) return '';
  const time=function(t){ return new Date(t).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'}); };
  let t='';
  if(p.phase==='starting'||p.phase==='fetching') t='<b>Step 1 of 2.</b> Getting yesterday\'s numbers from the CRM.';
  else if(p.phase==='checking') t='<b>Step 2 of 2.</b> Checking '+esc(p.current||'')+' · '+p.done+' of '+p.total+' done in Truecaller. Do not touch the phone.';
  else if(p.phase==='waiting') t='Truecaller is limiting searches. Continues at '+time(p.resume_at)+' · '+p.done+' of '+p.total+' done. Keep the phone connected.';
  else if(p.phase==='done') t=p.total?'Finished: '+p.spam.length+' spam, '+p.clean+' not spam'+(p.skipped.length?', '+p.skipped.length+' skipped after 2 tries':'')+'.':'Every number with a project is already checked.';
  else if(p.phase==='stopped') t='Stopped. '+p.done+' of '+p.total+' done. Start continues with the rest.';
  else if(p.phase==='error') t=esc(p.message);
  if(p.old_crm) t+=' The CRM did not answer, so the numbers fetched earlier were used.';
  if(!p.running&&p.phone&&!p.phone.ok) t=(t?t+' ':'')+esc(p.phone.why);
  else if(!t) t='Phone connected. Start gets yesterday\'s numbers from the CRM, then checks them in Truecaller.';
  return '<div class="card card-pad nh-bar">'+(p.running?'<button class="btn btn-sm" onclick="nhPhone(\'stop\')"><i class="fa-solid fa-stop"></i> Stop</button>'
    :'<button class="btn btn-primary btn-sm" onclick="nhPhone(\'start\')"'+(p.phone&&p.phone.ok?'':' disabled')+'><i class="fa-solid fa-play"></i> Start</button>')+'<span aria-live="polite">'+t+'</span></div>';
}
window.nhTab=function(t){ NH.tab=t; NH.days=t==='all'?NH.range:1; NH.f='all'; NH.q=''; NH.err=null; renderPage(); };
window.nhDays=function(n){ NH.range=NH.days=Number(n); NH.err=null; renderPage(); };
window.nhSet=function(k,val){ NH[k]=val; renderPage(); };
function nhProjects(x){ return (x.projects||[]).filter(function(b){ return b.name; }).map(function(b){ return esc(b.name); }).join(', ')||'—'; }

VIEWS.number_health=function(v){
  if(!NH.loading&&!NH.err&&(!NH.d||NH.d.day!==nhYesterday()||NH.d.days!==NH.days)){ nhLoad(); return; }
  const d=NH.d&&NH.d.day===nhYesterday()&&NH.d.days===NH.days?NH.d:null, at=document.activeElement&&document.activeElement.id==='nhQ'?document.activeElement.selectionStart:null;
  let h=NH_CSS+mHead('fa-phone-volume','#1d4ed8','Number Health')
    +'<div class="tabs" role="tablist">'+[['today','Today'],['all','All data']].map(function(o){ const on=NH.tab===o[0]; return '<button type="button" role="tab" aria-selected="'+on+'" class="tab nh-tab'+(on?' active':'')+'" onclick="nhTab(\''+o[0]+'\')">'+o[1]+'</button>'; }).join('')+'</div>'
    +'<div class="nh-bar">'+(NH.tab!=='all'?'':'<select aria-label="Period" onchange="nhDays(this.value)">'+[[1,'Today'],[7,'Last 7 days'],[30,'Last month']].map(function(o){ return '<option value="'+o[0]+'"'+(NH.days===o[0]?' selected':'')+'>'+o[1]+'</option>'; }).join('')+'</select>')
    +(d?'<span class="nh-sub">'+(d.fetched_at?'Last fetched from the CRM: <b>'+nhWhen(d.fetched_at)+'</b>':'Not fetched from the CRM yet')+'</span>':'')+'</div>';
  if(NH.tab==='today') h+=nhPanel(); if(NH_LOCAL&&!nhTimer) nhPhone();
  if(NH.err) h+='<div class="nh-note">'+esc(NH.err)+' <button class="btn btn-sm" onclick="nhLoad()">Try again</button></div>';
  if(!d){ v.innerHTML=h+(NH.loading?'<div class="loader"><div class="spin"></div></div>':''); return; }
  if(!d.numbers.length&&NH.days>1){ v.innerHTML=h+'<div class="card card-pad">No numbers in this period.</div>'; return; }
  if(!d.numbers.length){ v.innerHTML=h+'<div class="card card-pad">Yesterday\'s numbers have not arrived from the CRM. <div style="margin-top:12px"><button class="btn btn-primary btn-sm" onclick="nhGet()"'+(NH.getting?' disabled':'')+'>'+(NH.getting?'Getting numbers…':'Get numbers now')+'</button></div></div>'; return; }
  const o=['spam','clean','todo'], st=function(x){ return x.result||'todo'; };
  const all=d.numbers.filter(function(x){ return (x.projects||[]).some(function(b){ return b.name; }); })
    .sort(function(x,y){ return (x.day<y.day?1:x.day>y.day?-1:0)||(o.indexOf(st(x))-o.indexOf(st(y)))||(y.outgoing-x.outgoing); });
  const last={}; all.forEach(function(x){ if(!last[x.number]||(!last[x.number].result&&x.result)) last[x.number]=x; });
  const each=Object.keys(last).map(function(k){ return last[k]; }), n=function(a,s){ return a.filter(function(x){ return st(x)===s; }).length; }, c=function(s){ return n(each,s); }, q=NH.q.replace(/\D/g,'');
  const rows=all.filter(function(x){ return (NH.f==='all'||st(x)===NH.f)&&(!q||x.number.indexOf(q)!==-1); });
  const tile=function(l,n){ return '<div class="card nh-c"><div class="l">'+l+'</div><div class="v">'+nhN(n)+'</div></div>'; };
  const opt=function(k,l){ return '<option value="'+k+'"'+(NH.f===k?' selected':'')+'>'+l+'</option>'; };
  h+='<div class="nh-k">'+tile('Numbers',each.length)+tile('Spam',c('spam'))+tile('Not spam',c('clean'))+tile('Not checked',c('todo'))+'</div>'
    +'<div class="nh-bar"><input id="nhQ" placeholder="Find a number" inputmode="numeric" aria-label="Find a number" value="'+esc(NH.q)+'" oninput="nhSet(\'q\',this.value)">'
    +'<select aria-label="Result" onchange="nhSet(\'f\',this.value)">'+opt('all','All numbers')+opt('spam','Spam')+opt('clean','Not spam')+opt('todo','Not checked')+'</select><span class="nh-sub">'+rows.length+' shown</span></div>';
  const days=rows.map(function(x){ return x.day; }).filter(function(x,i,a){ return a.indexOf(x)===i; });
  h+=days.map(function(day){ const of=all.filter(function(x){ return x.day===day; }), todo=n(of,'todo');
    return '<div class="nh-day"><b>'+fmtDate(day)+'</b><span class="nh-sub">'+of.length+' numbers · '+n(of,'spam')+' spam · '+n(of,'clean')+' not spam'+(todo?' · '+todo+' not checked':'')+'</span></div>'
      +'<div class="card nh-w"><table class="tbl nh-t"><thead><tr><th>Number</th><th>Project</th><th>Truecaller result</th></tr></thead><tbody>'
      +rows.filter(function(x){ return x.day===day; }).map(function(x){ const t=NH_RES[st(x)];
        return '<tr><td class="nh-num">'+esc(x.number)+'</td><td>'+nhProjects(x)+'</td><td><span class="nh-p" style="color:'+t[1]+';background:'+t[2]+'">'+t[0]+'</span>'
          +(x.result!=='clean'&&x.detail?' <span class="nh-sub">'+esc(x.detail)+'</span>':'')+'</td></tr>'; }).join('')+'</tbody></table></div>'; }).join('')
    ||'<div class="card card-pad" style="text-align:center;color:var(--slate)">No numbers match.</div>';
  v.innerHTML=h;
  if(at!==null&&$('nhQ')){ $('nhQ').focus(); $('nhQ').setSelectionRange(at,at); }
};
