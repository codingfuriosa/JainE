/* ============================ CRM & SALES — SITE VISIT LEADS REPORT (4 Dec 2026) ============================
   Ayush: "Make a new Tab like Qualified Leads named Site Visit Leads where I want this Year's Site Visit data like Qualified
   Leads Daily, Weekly and Monthly". Same projects, columns, labels and source rule as Qualified Leads (23b): the CRM's Site
   Visits from Online + Other Project Campaign, per project, from 1 Jan 2026. Read straight from camp.crm_source_daily (the
   CRM's source report, re-read every night), so no table of its own. Daily = every day up to the last day read; Weekly =
   finished Mon-Sun weeks; Monthly = every month, this one up to the last day read. */
let CSV={kind:'daily',days:null};
const CSV_FROM='2026-01-01';
async function csvLoad(){
  const wrap=$('csvWrap'); if(!wrap) return;
  if(!CSV.days){ loader(wrap);
    const ids=CQ_COLS.map(function(c){ return c[0]; }), out=[];
    for(let f=0;;f+=1000){
      const q=await sb.schema('camp').from('crm_source_daily').select('day,bu_id,tot_sv').eq('level',0).in('source',['Online','Other Project Campaign'])
        .in('bu_id',ids).gte('day',CSV_FROM).order('day').order('bu_id').order('source').range(f,f+999);
      if(q.error){ wrap.innerHTML='<div class="card card-pad" style="color:#b91c1c">Could not load: '+esc(q.error.message)+'</div>'; return; }
      out.push.apply(out,q.data||[]); if(!q.data||q.data.length<1000) break; }
    const days={}; out.forEach(function(r){ const d=days[r.day]||(days[r.day]={}); d[r.bu_id]=(d[r.bu_id]||0)+(r.tot_sv||0); });
    CSV.days=days; }
  csvPaint();
}
function csvIso(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function csvAdd(s,n){ const p=s.split('-'), d=new Date(+p[0],+p[1]-1,+p[2]+n); return csvIso(d); }
function csvPeriods(kind,last){
  const out=[];
  if(kind==='daily'){ for(let s=CSV_FROM;s<=last;s=csvAdd(s,1)) out.push([s,s]); }
  else if(kind==='weekly'){ const p=CSV_FROM.split('-'), d0=new Date(+p[0],+p[1]-1,+p[2]); let s=csvAdd(CSV_FROM,-((d0.getDay()+6)%7));   // Monday on or before 1 Jan
    for(;csvAdd(s,6)<=last;s=csvAdd(s,7)) out.push([s,csvAdd(s,6)]); }
  else { for(let s=CSV_FROM;s<=last;){ const p=s.split('-'), n=csvIso(new Date(+p[0],+p[1],1)), e=csvAdd(n,-1); out.push([s,e<last?e:last]); s=n; } }
  return out;
}
function csvPaint(){
  const wrap=$('csvWrap'); if(!wrap||!CSV.days) return;
  const all=Object.keys(CSV.days).sort(), last=all[all.length-1];
  const k=CQ_KINDS.filter(function(x){ return x[0]===CSV.kind; })[0];
  const th='<th style="text-align:left">'+k[2]+'</th>'+CQ_COLS.map(function(c){ return '<th>'+esc(c[1])+'</th>'; }).join('')+'<th>Total</th>';
  const body=!last?'':csvPeriods(CSV.kind,last).reverse().map(function(p){ const v={}; let t=0;
    for(let d=p[0];d<=p[1];d=csvAdd(d,1)){ const x=CSV.days[d]; if(x) for(const b in x) v[b]=(v[b]||0)+x[b]; }
    const cells=CQ_COLS.map(function(c){ const n=v[c[0]]||0; t+=n; return '<td'+(n?'':' style="color:#cbd5e1"')+'>'+n+'</td>'; }).join('');
    return '<tr><td style="text-align:left;font-weight:600">'+esc(cqLabel(CSV.kind,p[0],p[1]))+'</td>'+cells+'<td><b>'+t+'</b></td></tr>'; }).join('');
  wrap.innerHTML='<div class="cq-tabs">'+CQ_KINDS.map(function(x){ return '<button type="button" class="'+(x[0]===CSV.kind?'on':'')+'" onclick="csvKind(\''+x[0]+'\')">'+x[1]+'</button>'; }).join('')+'</div>'
    +'<div class="card" style="padding:0;overflow:auto;max-height:70vh"><table class="cq-t"><thead><tr>'+th+'</tr></thead><tbody>'
    +(body||'<tr><td colspan="13" style="text-align:center;color:var(--slate);padding:24px">Nothing yet</td></tr>')+'</tbody></table></div>'
    +'<div style="font-size:12px;color:var(--slate);margin-top:10px;line-height:1.5">Site visits from Online + Other Project Campaign, as the CRM counts them, from 1 January 2026. The CRM is read again every night, so recent figures can still change.'+(last?' Up to '+esc(cqDay(last,true))+'.':'')+'</div>';
}
window.csvKind=function(k){ CSV.kind=k; csvPaint(); };
