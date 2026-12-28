/* =============================================================================================
   NUMBER HEALTH (module id 'number_health', 24 Dec 2026). Which Knowlarity numbers are marked spam on Truecaller.
   Super admins and NUMBER_HEALTH_PEOPLE (06-nav.js); the database checks acc.number_health_people too, so add a person in both.

   ALWAYS YESTERDAY, READ ONLY. Three columns: number, project, and what CallVerifier read on Truecaller (acc.number_health_checks).
   Nobody can set a result here (28 Dec 2026: "we cant choose from UI that number is spam or not").
   ============================================================================================= */
let NH={d:null,err:null,loading:false,f:'all',q:''};
const NH_RES={spam:['Spam','#b91c1c','#fef2f2'],clean:['Not spam','#15803d','#f0fdf4'],todo:['Not checked','#475569','#f1f5f9']};
const NH_CSS='<style>.nh-k{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px}.nh-c{padding:14px 16px}.nh-c .l{font-size:12.5px;color:var(--slate);font-weight:600}.nh-c .v{font-size:26px;font-weight:700;margin-top:4px;font-variant-numeric:tabular-nums}'
  +'.nh-note{padding:12px 14px;border-radius:10px;margin-bottom:14px;font-size:13.5px;line-height:1.5;background:var(--err-50);border:1px solid #fecaca;color:#991b1b}.nh-sub{font-size:12.5px;color:var(--slate)}'
  +'.nh-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px}.nh-bar input,.nh-bar select{height:36px;border:1px solid var(--line);border-radius:9px;padding:0 10px;font:inherit;font-size:13px;background:#fff;color:inherit}'
  +'.nh-w{overflow-x:auto;margin-bottom:16px}.nh-num{font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap}.nh-p{display:inline-block;padding:4px 10px;border-radius:7px;font-size:12.5px;font-weight:600;white-space:nowrap}</style>';
function nhYesterday(){ return new Date(Date.now()+330*6e4-864e5).toISOString().slice(0,10); }
function nhN(v){ return Number(v||0).toLocaleString('en-IN'); }
function nhPaint(){ if(PAGE==='number_health') renderPage(); }
async function nhLoad(){
  if(NH.loading) return;
  NH.loading=true; NH.err=null; nhPaint();
  try{ const r=await sb.rpc('number_health_day'); if(r.error) throw r.error; NH.d=r.data; }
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
    for(let i=0;i<20&&!got;i++){ await new Promise(function(z){ setTimeout(z,3000); }); r=await sb.rpc('number_health_day'); if(r.error) throw r.error; NH.d=r.data; got=r.data.numbers.length>0; }
    if(!got) throw new Error('The CRM has not sent the numbers yet. Try again in a few minutes.');
  }catch(e){ NH.err=e.message||'Could not get the numbers'; }
  NH.getting=false; nhPaint();
};
window.nhSet=function(k,val){ NH[k]=val; renderPage(); };
function nhProjects(x){ return (x.projects||[]).filter(function(b){ return b.name; }).map(function(b){ return esc(b.name); }).join(', ')||'—'; }

VIEWS.number_health=function(v){
  if(!NH.loading&&!NH.err&&(!NH.d||NH.d.day!==nhYesterday())){ nhLoad(); return; }
  const d=NH.d&&NH.d.day===nhYesterday()?NH.d:null, at=document.activeElement&&document.activeElement.id==='nhQ'?document.activeElement.selectionStart:null;
  let h=NH_CSS+mHead('fa-phone-volume','#1d4ed8','Number Health')
    +'<div class="nh-bar"><b>Yesterday, '+fmtDate(nhYesterday())+'</b><button class="btn btn-sm" onclick="nhLoad()"'+(NH.loading?' disabled':'')+'><i class="fa-solid fa-rotate"></i> Refresh</button></div>';
  if(NH.err) h+='<div class="nh-note">'+esc(NH.err)+'</div>';
  if(!d){ v.innerHTML=h+(NH.loading?'<div class="loader"><div class="spin"></div></div>':''); return; }
  if(!d.numbers.length){ v.innerHTML=h+'<div class="card card-pad">Yesterday\'s numbers have not arrived from the CRM. <div style="margin-top:12px"><button class="btn btn-primary btn-sm" onclick="nhGet()"'+(NH.getting?' disabled':'')+'>'+(NH.getting?'Getting numbers…':'Get numbers now')+'</button></div></div>'; return; }
  const o=['spam','clean','todo'], st=function(x){ return x.result||'todo'; };
  const all=d.numbers.slice().sort(function(x,y){ return (o.indexOf(st(x))-o.indexOf(st(y)))||(y.outgoing-x.outgoing); }), c=function(s){ return all.filter(function(x){ return st(x)===s; }).length; }, q=NH.q.replace(/\D/g,'');
  const rows=all.filter(function(x){ return (NH.f==='all'||st(x)===NH.f)&&(!q||x.number.indexOf(q)!==-1); });
  const tile=function(l,n){ return '<div class="card nh-c"><div class="l">'+l+'</div><div class="v">'+nhN(n)+'</div></div>'; };
  const opt=function(k,l){ return '<option value="'+k+'"'+(NH.f===k?' selected':'')+'>'+l+'</option>'; };
  h+='<div class="nh-k">'+tile('Numbers',all.length)+tile('Spam',c('spam'))+tile('Not spam',c('clean'))+tile('Not checked',c('todo'))+'</div>'
    +'<div class="nh-bar"><input id="nhQ" placeholder="Find a number" inputmode="numeric" aria-label="Find a number" value="'+esc(NH.q)+'" oninput="nhSet(\'q\',this.value)">'
    +'<select aria-label="Result" onchange="nhSet(\'f\',this.value)">'+opt('all','All numbers')+opt('spam','Spam')+opt('clean','Not spam')+opt('todo','Not checked')+'</select><span class="nh-sub">'+rows.length+' shown</span></div>'
    +'<div class="card nh-w"><table class="tbl"><thead><tr><th>Number</th><th>Project</th><th>Truecaller result</th></tr></thead><tbody>'
    +(rows.map(function(x){ const t=NH_RES[st(x)];
      return '<tr><td class="nh-num">'+esc(x.number)+'</td><td>'+nhProjects(x)+'</td><td><span class="nh-p" style="color:'+t[1]+';background:'+t[2]+'">'+t[0]+'</span>'
        +(x.result==='spam'&&x.detail?' <span class="nh-sub">'+esc(x.detail)+'</span>':'')+'</td></tr>'; }).join('')
      ||'<tr><td colspan="3" style="text-align:center;color:var(--slate);padding:28px">No numbers match.</td></tr>')+'</tbody></table></div>';
  v.innerHTML=h;
  if(at!==null&&$('nhQ')){ $('nhQ').focus(); $('nhQ').setSelectionRange(at,at); }
};
