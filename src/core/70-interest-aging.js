/* INTEREST AND AGING (23 Dec 2026, Ayush) - shared by Post Sales > Reports > Interest and Aging Report and by the
   Interest / Age filters on Outstanding Reminders.

   Who: every Active customer in Farvision's latest Customer Outstanding Summary with a Net Outstanding above zero.
   Net Outstanding is Farvision's own figure from that file.

   Demand-wise: each customer's dues are split into the demands they came from, the same way the Reminder Letter
   does it (24c-post-sales-reminders.js prmLetterData / customer-invite/reminder-letter.ts): every demand line in
   Farvision's Invoice Register, less what the Receipt Register allocated to it; money received against no demand
   is used up on the oldest demands first. One demand = one demand number (all its lines together).

   Age of a demand = days since it was raised (demand date), today counted. It goes in exactly one column:
     0 - 15 | 16 - 30 | 31 - 45 | 46 - 60 | More than 2 months (61 - 180) | More than 6 months (181 - 365) |
     More than a year (366 and over)
   Interest on a demand = its unpaid amount x 16.65% / 365 for every day after the 30th day from the demand date
   (a demand 35 days old carries 5 days of interest). Nothing in the first 30 days.

   READ-ONLY: nothing here writes anything. Loaded once per page visit and kept in memory (IA.data). */
const IA_RATE=0.1665, IA_FREE_DAYS=30;
const IA_BUCKETS=[
  {k:'b0',h:'0 - 15',lo:0,hi:15},{k:'b1',h:'16 - 30',lo:16,hi:30},{k:'b2',h:'31 - 45',lo:31,hi:45},{k:'b3',h:'46 - 60',lo:46,hi:60},
  {k:'b4',h:'More than 2 months',lo:61,hi:180},{k:'b5',h:'More than 6 months',lo:181,hi:365},{k:'b6',h:'More than a year',lo:366,hi:Infinity}];
const IA={data:null,loading:null};
window.IA_BUCKETS=IA_BUCKETS;
function iaBucket(days){ return IA_BUCKETS.find(b=>days>=b.lo&&days<=b.hi)||IA_BUCKETS[0]; }
function iaHead(h){ return String(h||'').replace(/\s+at\s+(ADJUSTABLE|DEPOSIT|ACTUAL)\s+at\s*/ig,' ').replace(/[_ ]+\d+\s*$/,'').replace(/\s+/g,' ').trim(); }
function iaToday(){ return new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10); }
const iaDays=(a,b)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/864e5);
const iaR2=n=>Math.round((Number(n)||0)*100)/100;
// PostgREST gives at most 1000 rows a call
async function iaAll(build){
  let out=[]; for(let from=0;;from+=1000){ const {data,error}=await build().range(from,from+999); if(error) throw error; out=out.concat(data||[]); if(!data||data.length<1000) return out; }
}
async function iaChunks(ids,size,fn){ let out=[]; for(let i=0;i<ids.length;i+=size) out=out.concat(await fn(ids.slice(i,i+size))); return out; }

// One customer's demands, from their invoices and receipts. Same rules as the Reminder Letter.
function iaDemands(invs,rcs,today){
  const key=(doc,sch,h)=>(doc||'')+'|'+String(sch||'').replace(/\s+/g,' ').trim().toUpperCase()+'|'+iaHead(h).toUpperCase();
  const got={};
  rcs.filter(r=>!r.is_reversed).forEach(r=>(r.receipt_items||[]).forEach(i=>{ const k=key(i.against_demand_no,i.schedule,i.revenue_head); got[k]=(got[k]||0)+Number(i.amount||0); }));
  const lines=[], seen={};
  invs.filter(i=>i.status!=='Cancel').sort((a,b)=>String(a.document_date).localeCompare(String(b.document_date))).forEach(i=>{
    const items=(i.invoice_items||[]).slice().sort((a,b)=>(a.sort_order||0)-(b.sort_order||0));
    const sched=[...new Set(items.map(x=>String(x.schedule||'').trim()))];
    items.forEach(it=>{
      const k=key(i.document_no,it.schedule,it.revenue_head);
      if(seen[k]){ seen[k].bill+=Number(it.net_amount||0); return; }
      seen[k]={no:i.document_no,date:i.document_date,due:i.due_date||i.document_date,schedule:String(it.schedule||'').trim(),head:iaHead(it.revenue_head),
        bill:Number(it.net_amount||0),k,ord:sched.indexOf(String(it.schedule||'').trim())};
      lines.push(seen[k]);
    });
  });
  lines.forEach(l=>{ l.rec=Math.min(l.bill,got[l.k]||0); l.bal=iaR2(l.bill-l.rec); });
  const byAge=(a,b)=>String(a.date).localeCompare(String(b.date))||String(a.no).localeCompare(String(b.no))||(a.ord-b.ord);
  let loose=Object.keys(got).filter(k=>k.split('|')[0]==='').reduce((a,k)=>a+got[k],0);
  lines.slice().sort(byAge).forEach(l=>{ if(loose<=0||l.bal<=0) return; const t=Math.min(loose,l.bal); l.rec+=t; l.bal=iaR2(l.bal-t); loose-=t; });
  // group the lines of one demand number into one demand
  const dm={};
  lines.filter(l=>l.bal>0.5).sort(byAge).forEach(l=>{
    const d=dm[l.no]=dm[l.no]||{no:l.no,date:l.date,due:l.due,parts:[],bill:0,rec:0,bal:0};
    d.bill+=l.bill; d.rec+=l.rec; d.bal+=l.bal;
    const p=l.schedule||l.head; if(p&&d.parts.indexOf(p)===-1) d.parts.push(p);   // the milestones the demand is for
  });
  return Object.values(dm).map(d=>{
    const days=d.date?Math.max(0,iaDays(d.date,today)):0, charged=Math.max(0,days-IA_FREE_DAYS), perDay=d.bal*IA_RATE/365;
    return {...d,bill:iaR2(d.bill),rec:iaR2(d.rec),bal:iaR2(d.bal),days,bucket:iaBucket(days).k,charged,perDay:iaR2(perDay),interest:iaR2(perDay*charged)};
  }).sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.no).localeCompare(String(b.no)));
}

/* Everything, once: [{booking_no, project, name, flat, unit_code, tower, net, bill_os, on_account, demands, b0..b6, interest,
   oldest, demand_total, file_date}] */
async function iaLoad(force){
  if(IA.data&&!force) return IA.data;
  if(IA.loading&&!force) return IA.loading;
  IA.loading=(async()=>{
    const C=()=>sb.schema('cust'), today=iaToday();
    /* Who may read the Farvision tables: Post Sales / Customer Portal staff (app.is_custportal_staff). Anyone else
       holding the 'fin_ia' grant (Finance > Interest and Aging Report, 23 Dec 2026) gets the same rows through
       cust.ia_report_data() - read-only, just the columns this report uses. */
    let staff=!!(window.state&&state.super);
    if(!staff){ try{ const r=await sb.schema('app').rpc('is_custportal_staff'); staff=r.data===true; }catch(e){ staff=false; } }
    let ob,fv,U={},invs,rcs;
    if(staff){
      const {data,error:oe}=await C().from('import_batches').select('imported_at,raw_rows').eq('import_type','outstanding').eq('status','completed')
        .order('imported_at',{ascending:false}).limit(1).maybeSingle();
      if(oe) throw oe; ob=data;
      fv=((ob&&ob.raw_rows)||[]).filter(r=>r&&r.bookingNo&&r.status==='Active'&&Number(r.netOutstanding||0)>0);
      const bnos=[...new Set(fv.map(r=>String(r.bookingNo)))];
      const units=await iaChunks(bnos,150,ch=>iaAll(()=>C().from('units').select('id,booking_no,unit_code,tower,project_id').in('booking_no',ch).is('deleted_at',null).order('id')));
      units.forEach(u=>{ if(!U[u.booking_no]||u.id>U[u.booking_no].id) U[u.booking_no]=u; });
      const uids=Object.values(U).map(u=>u.id);
      [invs,rcs]=await Promise.all([
        iaChunks(uids,60,ch=>iaAll(()=>C().from('invoices').select('id,unit_id,document_no,document_date,due_date,status,invoice_items(schedule,revenue_head,net_amount,sort_order)')
          .in('unit_id',ch).eq('is_current',true).is('deleted_at',null).order('id'))),
        iaChunks(uids,60,ch=>iaAll(()=>C().from('money_receipts').select('id,unit_id,is_reversed,receipt_items(against_demand_no,schedule,revenue_head,amount)')
          .in('unit_id',ch).eq('is_current',true).is('deleted_at',null).order('id')))]);
    } else {
      const {data,error}=await C().rpc('ia_report_data');
      if(error) throw error;
      const d=data||{}; ob={imported_at:d.imported_at}; fv=d.rows||[]; invs=d.invoices||[]; rcs=d.receipts||[];
      (d.units||[]).forEach(u=>{ U[u.booking_no]=u; });
    }
    const byU=(arr)=>{ const m={}; arr.forEach(x=>(m[x.unit_id]=m[x.unit_id]||[]).push(x)); return m; };
    const IV=byU(invs), RC=byU(rcs);
    const rows=fv.map(r=>{
      const u=U[String(r.bookingNo)]||null;
      let demands=u?iaDemands(IV[u.id]||[],RC[u.id]||[],today):[];
      /* MATCHED TO FARVISION'S BILL OUTSTANDING, so the age columns always add up to Farvision's own figure:
         - demands found come to MORE than it: Farvision has had money the Receipt Register did not tie to a demand -
           it is used up on the oldest demands first, as Farvision does;
         - they come to LESS: the rest is from demands older than the Invoice Register (it starts in Nov 2023), so it
           is one line "Earlier demands" in More than a year. Its demand date is not known, so no interest is put on it.
         (23 Dec 2026: Farvision's registers from 2010 were loaded for these customers - import batches 1445 and 1446 -
         so this is now down to a handful where Farvision's own Bill Outstanding does not match its registers.) */
      const billOs=Number(r.billOutstanding||0);
      let extra=iaR2(demands.reduce((a,d)=>a+d.bal,0)-billOs);
      if(extra>1){
        demands.forEach(d=>{ if(extra<=0) return; const t=Math.min(extra,d.bal); d.rec=iaR2(d.rec+t); d.bal=iaR2(d.bal-t); extra=iaR2(extra-t);
          d.perDay=iaR2(d.bal*IA_RATE/365); d.interest=iaR2(d.perDay*d.charged); });
        demands=demands.filter(d=>d.bal>0.5);
      } else if(extra< -1){
        demands.unshift({no:'',date:null,due:null,parts:['Earlier demands - Farvision\'s Bill Outstanding is more than its registers show'],bill:-extra,rec:0,bal:-extra,
          days:null,bucket:'b6',charged:0,perDay:0,interest:0,earlier:true});
      }
      const o={booking_no:String(r.bookingNo),project:String(r.businessUnit||'').trim(),name:String(r.customerName||'').trim(),
        unit_code:r.unitCode||'',tower:r.tower||'',flat:[r.unitCode,r.tower].filter(Boolean).join(', '),
        net:iaR2(r.netOutstanding),bill_os:iaR2(r.billOutstanding),on_account:iaR2(r.onAccount),
        email:r.email||'',mobile:r.mobile||'',demands,file_date:ob&&ob.imported_at,linked:!!u};
      IA_BUCKETS.forEach(b=>o[b.k]=iaR2(demands.filter(d=>d.bucket===b.k).reduce((a,d)=>a+d.bal,0)));
      o.interest=iaR2(demands.reduce((a,d)=>a+d.interest,0));
      o.demand_total=iaR2(demands.reduce((a,d)=>a+d.bal,0));
      o.earlier=demands.some(d=>d.earlier);
      o.oldest=demands.length?Math.max(...demands.map(d=>d.earlier?366:d.days)):null;
      o.age=o.oldest==null?'':iaBucket(o.oldest).k;
      return o;
    });
    IA.data={rows,file_date:ob&&ob.imported_at,today};
    return IA.data;
  })();
  try{ return await IA.loading; } finally{ IA.loading=null; }
}
window.iaLoad=iaLoad;

/* The two filters both pages offer. Interest: any / with interest / none / over an amount. Age: the column the
   customer's OLDEST unpaid demand is in. */
const IA_INT_OPTS=[['','All interest'],['yes','With interest'],['no','No interest yet'],['10000','Interest over ₹10,000'],['100000','Interest over ₹1 lakh'],['500000','Interest over ₹5 lakh']];
const IA_AGE_OPTS=[['','All ages']].concat(IA_BUCKETS.map(b=>[b.k,'Oldest demand: '+b.h+(b.k==='b4'?' (61 - 180 days)':b.k==='b5'?' (181 - 365 days)':b.k==='b6'?' (366+ days)':' days')]));
function iaIntOk(r,f){ if(!f) return true; const i=r?Number(r.interest||0):0; return f==='yes'?i>0.5:f==='no'?i<=0.5:i>Number(f); }
function iaAgeOk(r,f){ return !f||(!!r&&r.age===f); }
function iaSelect(id,opts,val,onch){ return '<select id="'+id+'" class="ia-sel" onchange="'+onch+'">'+opts.map(o=>'<option value="'+o[0]+'"'+(String(val||'')===o[0]?' selected':'')+'>'+esc(o[1])+'</option>').join('')+'</select>'; }
window.IA_INT_OPTS=IA_INT_OPTS; window.IA_AGE_OPTS=IA_AGE_OPTS; window.iaIntOk=iaIntOk; window.iaAgeOk=iaAgeOk; window.iaSelect=iaSelect;
window.iaBucketOf=iaBucket;

/* THE REPORT ITSELF, shared (23 Dec 2026): Post Sales > Reports > Interest and Aging Report and Finance > Interest and Aging
   Report draw the very same thing from here, so the two can never differ.
     iaReportView(host, {onRows(title, sub, cols, rows)})  - onRows lets Post Sales feed its own Excel / PDF buttons;
                                                             without it the report puts its own Excel button up.
   Filters sit in one grid: all in one row on a normal screen, one under the other on a narrow one (Ayush, 23 Dec:
   "either one in a row and stacked or all dropdowns in one row"). Sort: Net Outstanding (highest first, as before) or
   Interest greatest to lowest / lowest to greatest. */
const IA_SORT_OPTS=[['','Net Outstanding'],['int_desc','Interest: Greatest to Lowest'],['int_asc','Interest: Lowest to Greatest']];
/* Held back (23 Dec 2026, Ayush: "filter out people who are held back and then either put them or exclude them"): the same people
   Outstanding Reminders counts as Held back - put on hold there (postsales.reminder_holds, with its reason) or with no email. */
const IA_HELD_OPTS=[['','Show them'],['out','Leave them out'],['only','Only held back']];
const IAV={f:{proj:'',int:'',age:'',held:'',sort:'',q:''},redraw:null};
function iaInr(n){ const v=Math.round(Number(n)||0); return v<0?'−'+custInr(-v):custInr(v); }
function iaDmy(s){ s=String(s||'').slice(0,10); const m=s.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m?m[3]+'-'+m[2]+'-'+m[1]:s; }
function iaProjName(p){ return String(p||'').replace(/\(.*?\)/g,'').replace(/\s+/g,' ').trim().toLowerCase().replace(/\b\w/g,c=>c.toUpperCase()); }
function iaCss(){
  if(document.getElementById('iaViewCss')) return;
  const st=document.createElement('style'); st.id='iaViewCss'; st.textContent=
    '.ia-fgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) minmax(0,1.3fr) minmax(0,1.8fr) minmax(0,1.2fr);gap:10px;align-items:end;width:100%}'
    +'.ia-fgrid.c3{grid-template-columns:repeat(3,minmax(0,1fr))}'
    +'.ia-fgrid label{display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:600;color:var(--slate);text-transform:uppercase;letter-spacing:.3px;min-width:0}'
    +'.ia-fgrid select,.ia-fgrid input{height:38px;width:100%;min-width:0;max-width:none;border:1px solid var(--line);border-radius:8px;padding:0 10px;font:inherit;font-size:13.5px;text-transform:none;letter-spacing:0;font-weight:400;color:var(--ink);background:var(--bg-card,#fff)}'
    +'@media (max-width:900px){.ia-fgrid,.ia-fgrid.c3{grid-template-columns:minmax(0,1fr)}}'
    +'.ia-fbar{padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--bg-card,#fff);margin-bottom:14px}'
    +'.ia-tbl td,.ia-tbl th{white-space:nowrap}.ia-tbl th{font-size:12px}.ia-tbl .ia-nm{white-space:normal;min-width:190px}.ia-zero{color:#cbd5e1}'
    +'.ia-held{display:inline-block;margin-top:3px;padding:1px 7px;border-radius:999px;background:#fee2e2;color:#991b1b;font-size:11px;font-weight:600}'
    +'.ia-tbl td.n,.ia-tbl th.n{text-align:right}.ia-hint{font-size:12.5px;color:var(--slate);line-height:1.5}';
  document.head.appendChild(st);
}
window.iaCss=iaCss;
window.iaViewSet=function(k,v){ IAV.f[k]=v; if(IAV.redraw) IAV.redraw(); };
async function iaReportView(host,opts){
  opts=opts||{}; iaCss();
  const mine=IAV.token={}; const stale=()=>IAV.token!==mine||!host.isConnected;
  host.innerHTML='<div class="empty" style="padding:30px"><i class="fa-solid fa-spinner fa-spin"></i><div>Working out every demand…</div></div>';
  let D;
  try{ D=await iaLoad(); }catch(e){ if(stale()) return; host.innerHTML='<div class="empty"><div>Could not read the Farvision data: '+esc(e.message||String(e))+'</div></div>'; return; }
  // who is held back - read fresh each time the report opens, so a hold put on in Reminders shows straight away
  let holds={};
  try{ const {data:hl}=await sb.schema('postsales').from('reminder_holds').select('booking_no,reason'); (hl||[]).forEach(h=>{ holds[h.booking_no]=h.reason||'On hold'; }); }catch(e){}
  if(stale()) return;
  D.rows.forEach(r=>{ r.held=holds[r.booking_no]?'On hold: '+holds[r.booking_no]:(!String(r.email||'').trim()?'No email':''); });
  const all=D.rows, f=IAV.f, money=v=>Number(v)?iaInr(v):'<span class="ia-zero">—</span>';
  const projects=[...new Set(all.map(r=>r.project))].sort();
  const lb=(t,inner)=>'<label>'+t+inner+'</label>';
  host.innerHTML='<div class="ia-fbar"><div class="ia-fgrid">'
      +lb('Project','<select onchange="iaViewSet(\'proj\',this.value)"><option value="">All projects</option>'+projects.map(p=>'<option value="'+esc(p)+'"'+(p===f.proj?' selected':'')+'>'+esc(iaProjName(p))+'</option>').join('')+'</select>')
      +lb('Interest',iaSelect('iaInt',IA_INT_OPTS,f.int,"iaViewSet('int',this.value)"))
      +lb('Age',iaSelect('iaAge',IA_AGE_OPTS,f.age,"iaViewSet('age',this.value)"))
      +lb('Held back',iaSelect('iaHeld',IA_HELD_OPTS,f.held,"iaViewSet('held',this.value)"))
      +lb('Sort',iaSelect('iaSort',IA_SORT_OPTS,f.sort,"iaViewSet('sort',this.value)"))
      +lb('Search','<input id="iaQ" value="'+esc(f.q)+'" placeholder="Customer Id, name, mobile, email or flat" oninput="iaViewSet(\'q\',this.value)">')
    +'</div></div><div id="iaBody"></div>';
  const ageCols=IA_BUCKETS.map(b=>({h:b.h+(b.lo<61?' days':''),k:b.k,t:'inr',sum:1}));
  const cols=[{h:'Customer Id',k:'booking_no'},{h:'Customer Name',k:'name'},{h:'Contact Id',k:'mobile'},{h:'Email',k:'email'},{h:'Flat',k:'flat'},{h:'Project',k:'projectL'},{h:'Held back',k:'held'},
    {h:'Net Outstanding',k:'net',t:'inr',sum:1},{h:'Interest',k:'interest',t:'inr',sum:1}].concat(ageCols);
  IAV.redraw=function(){
    const body=document.getElementById('iaBody'); if(!body||stale()) return;
    const q=(f.q||'').toLowerCase();
    const rows=all.filter(r=>(!f.proj||r.project===f.proj)&&iaIntOk(r,f.int)&&iaAgeOk(r,f.age)&&(!f.held||(f.held==='only'?!!r.held:!r.held))
      &&(!q||[r.booking_no,r.name,r.mobile,r.email,r.flat].join(' ').toLowerCase().includes(q)))
      .sort(f.sort==='int_desc'?(a,b)=>b.interest-a.interest||b.net-a.net:f.sort==='int_asc'?(a,b)=>a.interest-b.interest||b.net-a.net:(a,b)=>b.net-a.net);
    const T=k=>rows.reduce((s,r)=>s+(Number(r[k])||0),0);
    const title='Interest and Aging Report', sub=(f.proj?iaProjName(f.proj):'All projects')+' · as on '+iaDmy(D.today)+' · interest 16.65% a year after 30 days';
    const xrows=rows.map(r=>({...r,projectL:iaProjName(r.project)}));
    const fdesc=[f.proj?'Project: '+iaProjName(f.proj):'',f.int?(IA_INT_OPTS.find(o=>o[0]===f.int)||[])[1]:'',f.age?(IA_AGE_OPTS.find(o=>o[0]===f.age)||[])[1]:'',
      f.held?'Held back: '+(IA_HELD_OPTS.find(o=>o[0]===f.held)||[])[1]:'',f.q?'Search: "'+f.q+'"':'','Sorted by '+(IA_SORT_OPTS.find(o=>o[0]===(f.sort||''))||[])[1]].filter(Boolean).join(' · ');
    IAV.export={title,sub,fdesc,today:D.today,file_date:D.file_date,rows:xrows};
    if(opts.onRows) opts.onRows(title,sub,cols,xrows);
    const W=6+IA_BUCKETS.length;
    const tr=rows.map(r=>'<tr><td>'+esc(r.booking_no)+'</td><td class="ia-nm"><b>'+esc(r.name)+'</b><div class="ia-hint">'+esc(r.flat)+(f.proj?'':' · '+esc(iaProjName(r.project)))+'</div>'+(r.held?'<span class="ia-held" title="Held back in Outstanding Reminders">'+esc(r.held)+'</span>':'')+'</td>'
        +'<td>'+esc(r.mobile||'')+'</td><td>'+esc(r.email||'')+'</td>'
        +'<td class="n"><b>'+iaInr(r.net)+'</b></td><td class="n">'+(r.interest?iaInr(r.interest):'₹0')+'</td>'
        +IA_BUCKETS.map(b=>'<td class="n">'+money(r[b.k])+'</td>').join('')+'</tr>').join('');
    const over60=rows.reduce((s,r)=>s+(Number(r.b4)||0)+(Number(r.b5)||0)+(Number(r.b6)||0),0);
    body.innerHTML=(opts.onRows?'':'<div style="display:flex;justify-content:flex-end;margin:-4px 0 10px"><button class="btn" onclick="iaExcel(this)"><i class="fa-solid fa-file-excel" style="color:#16a34a"></i> Excel</button></div>')
      +'<div class="ia-hint" style="margin-bottom:10px"><i class="fa-solid fa-file-excel" style="color:#16a34a"></i> From Farvision\'s Customer Outstanding Summary imported '+(D.file_date?iaDmy(D.file_date):'—')+', with its Invoice and Receipt Registers. Active customers with a Net Outstanding above zero.</div>'
      +mKpis([['Customers',String(rows.length),'with dues'],['Net Outstanding',iaInr(T('net')),''],['Interest',iaInr(T('interest')),'built up to '+iaDmy(D.today)],['Over 60 days',iaInr(over60),'demands older than 2 months',over60?'#b91c1c':undefined]])
      +'<div class="card" style="padding:0;margin-top:14px"><div style="overflow-x:auto"><table class="tbl ia-tbl"><thead><tr><th>Customer Id</th><th>Customer Name</th><th>Contact Id</th><th>Email</th><th class="n">Net Outstanding</th><th class="n">Interest</th>'
      +IA_BUCKETS.map(b=>'<th class="n">'+esc(b.h)+(b.lo<61?'<div style="font-weight:400;opacity:.7">days</div>':'')+'</th>').join('')+'</tr></thead><tbody>'
      +(tr||'<tr><td colspan="'+W+'"><div class="empty" style="padding:28px"><div>Nobody for these filters</div></div></td></tr>')+'</tbody>'
      +(rows.length?'<tfoot><tr><td style="font-weight:700" colspan="4">Total ('+rows.length+')</td><td class="n" style="font-weight:700">'+iaInr(T('net'))+'</td><td class="n" style="font-weight:700">'+iaInr(T('interest'))+'</td>'+IA_BUCKETS.map(b=>'<td class="n" style="font-weight:700">'+money(T(b.k))+'</td>').join('')+'</tr></tfoot>':'')
      +'</table></div></div>'
      +'<div class="ia-hint" style="margin-top:10px">Each unpaid demand goes in one age column by days since it was raised: 0 - 15, 16 - 30, 31 - 45, 46 - 60, more than 2 months (61 - 180 days), more than 6 months (181 - 365 days), more than a year (366 days and over). Interest = unpaid amount × 16.65% ÷ 365 for each day after the 30th. The Age filter picks customers by their oldest unpaid demand.</div>';
  };
  IAV.redraw();
}
window.iaReportView=iaReportView;
/* THE EXCEL (23 Dec 2026, Ayush: "the excel is not properly formatted"). One layout for both pages - Post Sales' Excel button
   comes here too: title, what it covers and which filters were on; the header in navy with "Age of unpaid demands" over the seven
   age columns; fixed widths; rupees in Indian grouping (12,34,567), age cells left empty when nothing is due; header and the first
   three columns frozen; a filter on every column; a bold total row (SUM formulas); landscape, fit to page width. */
const IA_XL_INR='[>=10000000]"₹"##\\,##\\,##\\,##0;[>=100000]"₹"##\\,##\\,##0;"₹"#,##0';
window.iaExcel=async function(btn){
  const x=IAV.export; if(!x){ toast('Open the report first','err'); return; }
  const restore=btn?btn.innerHTML:''; if(btn){ btn.disabled=true; btn.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i> Excel'; }
  try{
    if(!(await usbLoadXlsx())) throw new Error('Excel could not be loaded - please try again');
    const NAVY='FF1E3A8A', LINE={style:'thin',color:{argb:'FFD4D4D8'}};
    const C=[
      {h:'Sl No.',w:7,v:(r,i)=>i+1,al:'center'},
      {h:'Customer Id',w:25,v:r=>r.booking_no},
      {h:'Customer Name',w:30,v:r=>r.name,wrap:1},
      {h:'Flat',w:20,v:r=>r.flat,wrap:1},
      {h:'Project',w:18,v:r=>r.projectL,wrap:1},
      {h:'Contact Id',w:17,v:r=>r.mobile||''},
      {h:'Email',w:32,v:r=>r.email||'',wrap:1},
      {h:'Held back',w:22,v:r=>r.held||'',wrap:1,red:1},
      {h:'Net Outstanding',w:17,v:r=>Math.round(r.net),money:1,bold:1},
      {h:'Interest',w:15,v:r=>Math.round(r.interest),money:1}
    ].concat(IA_BUCKETS.map(b=>({h:b.lo<61?b.h+' days':b.h+'\n('+b.lo+(b.hi===Infinity?'+':' - '+b.hi)+' days)',w:15,k:b.k,v:r=>Math.round(r[b.k]||0)||null,money:1,age:1})));
    const n=C.length, firstAge=C.findIndex(c=>c.age)+1;
    const wb=new ExcelJS.Workbook(); wb.creator='JAIN-E'; wb.created=new Date();
    const ws=wb.addWorksheet('Interest and Aging',{views:[{state:'frozen',xSplit:3,ySplit:6}]});
    C.forEach((c,i)=>{ ws.getColumn(i+1).width=c.w; });
    const band=(row,text,font,h)=>{ ws.mergeCells(row,1,row,n); const cl=ws.getCell(row,1); cl.value=text; cl.font=font; cl.alignment={vertical:'middle',horizontal:'left'}; if(h) ws.getRow(row).height=h; };
    band(1,'Interest and Aging Report',{size:15,bold:true,color:{argb:NAVY}},24);
    band(2,x.sub,{size:10.5,color:{argb:'FF475569'}},16);
    band(3,'Filters: '+(x.fdesc||'none'),{size:10,italic:true,color:{argb:'FF475569'}},16);
    band(4,'From Farvision\'s Customer Outstanding Summary imported '+(x.file_date?iaDmy(x.file_date):'-')+' · made on '+iaDmy(iaToday())+' · JAIN-E',{size:9,color:{argb:'FF94A3B8'}},14);
    // row 5: a heading over the age columns
    ws.mergeCells(5,firstAge,5,n);
    const g=ws.getCell(5,firstAge); g.value='Age of unpaid demands (days since the demand date)';
    g.font={bold:true,size:10,color:{argb:'FFFFFFFF'}}; g.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF3B5BDB'}}; g.alignment={horizontal:'center',vertical:'middle'};
    ws.getRow(5).height=18;
    const head=ws.getRow(6); head.values=C.map(c=>c.h); head.height=36;
    head.eachCell(cl=>{ cl.font={bold:true,size:10,color:{argb:'FFFFFFFF'}}; cl.fill={type:'pattern',pattern:'solid',fgColor:{argb:NAVY}};
      cl.alignment={horizontal:'center',vertical:'middle',wrapText:true}; cl.border={top:LINE,left:LINE,bottom:LINE,right:LINE}; });
    x.rows.forEach((r,ri)=>{
      const row=ws.addRow(C.map(c=>{ const v=c.v(r,ri); return v===undefined?'':v; }));
      row.eachCell({includeEmpty:true},(cl,ci)=>{ const c=C[ci-1];
        cl.border={top:LINE,left:LINE,bottom:LINE,right:LINE};
        cl.font={size:10,bold:!!c.bold,color:c.red&&cl.value?{argb:'FFB91C1C'}:undefined};
        if(ri%2===1) cl.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF5F7FF'}};
        if(c.money){ cl.numFmt=IA_XL_INR; cl.alignment={horizontal:'right',vertical:'top'}; }
        else cl.alignment={horizontal:c.al||'left',vertical:'top',wrapText:!!c.wrap};
      });
    });
    const first=7, last=6+x.rows.length;
    if(x.rows.length){
      const tot=ws.addRow(C.map((c,i)=>{ if(i===0) return 'Total ('+x.rows.length+' customer'+(x.rows.length===1?'':'s')+')'; if(!c.money) return null;
        const L=ws.getColumn(i+1).letter; return {formula:'SUM('+L+first+':'+L+last+')',result:Math.round(x.rows.reduce((s,r)=>s+(Number(c.k?r[c.k]:(c.h==='Interest'?r.interest:r.net))||0),0))}; }));
      ws.mergeCells(tot.number,1,tot.number,firstAge-3);
      tot.height=20;
      tot.eachCell({includeEmpty:true},(cl,ci)=>{ const c=C[ci-1]; cl.font={bold:true,size:10.5}; cl.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE0E7FF'}};
        cl.border={top:{style:'medium',color:{argb:NAVY}},left:LINE,bottom:{style:'medium',color:{argb:NAVY}},right:LINE};
        if(c&&c.money){ cl.numFmt=IA_XL_INR; cl.alignment={horizontal:'right',vertical:'middle'}; } else cl.alignment={vertical:'middle'}; });
      ws.autoFilter={from:{row:6,column:1},to:{row:last,column:n}};
    }
    ws.pageSetup={orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,margins:{left:0.3,right:0.3,top:0.5,bottom:0.5,header:0.2,footer:0.3},printTitlesRow:'5:6'};
    ws.headerFooter={oddFooter:'&L&8JAIN-E · Interest and Aging Report&R&8Page &P of &N'};
    const buf=await wb.xlsx.writeBuffer();
    const url=URL.createObjectURL(new Blob([buf],{type:'application/octet-stream'})), a=document.createElement('a');
    a.href=url; a.download='Interest and Aging Report - '+iaDmy(iaToday())+'.xlsx'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>{ try{ URL.revokeObjectURL(url); }catch(e){} },4000);
    toast('Excel downloaded - '+x.rows.length+' customers','ok');
  }catch(e){ toast('Could not make the Excel: '+((e&&e.message)||e),'err'); }
  finally{ if(btn){ btn.disabled=false; btn.innerHTML=restore; } }
};
