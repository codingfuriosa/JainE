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
const IA_SORT_OPTS=[['','Net Outstanding (highest first)'],['int_desc','Interest: Greatest to Lowest'],['int_asc','Interest: Lowest to Greatest']];
const IAV={f:{proj:'',int:'',age:'',sort:'',q:''},redraw:null};
function iaInr(n){ const v=Math.round(Number(n)||0); return v<0?'−'+custInr(-v):custInr(v); }
function iaDmy(s){ s=String(s||'').slice(0,10); const m=s.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m?m[3]+'-'+m[2]+'-'+m[1]:s; }
function iaProjName(p){ return String(p||'').replace(/\(.*?\)/g,'').replace(/\s+/g,' ').trim().toLowerCase().replace(/\b\w/g,c=>c.toUpperCase()); }
function iaCss(){
  if(document.getElementById('iaViewCss')) return;
  const st=document.createElement('style'); st.id='iaViewCss'; st.textContent=
    '.ia-fgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) minmax(0,1.9fr) minmax(0,1.2fr);gap:10px;align-items:end;width:100%}'
    +'.ia-fgrid.c3{grid-template-columns:repeat(3,minmax(0,1fr))}'
    +'.ia-fgrid label{display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:600;color:var(--slate);text-transform:uppercase;letter-spacing:.3px;min-width:0}'
    +'.ia-fgrid select,.ia-fgrid input{height:38px;width:100%;min-width:0;max-width:none;border:1px solid var(--line);border-radius:8px;padding:0 10px;font:inherit;font-size:13.5px;text-transform:none;letter-spacing:0;font-weight:400;color:var(--ink);background:var(--bg-card,#fff)}'
    +'@media (max-width:900px){.ia-fgrid,.ia-fgrid.c3{grid-template-columns:minmax(0,1fr)}}'
    +'.ia-fbar{padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--bg-card,#fff);margin-bottom:14px}'
    +'.ia-tbl td,.ia-tbl th{white-space:nowrap}.ia-tbl th{font-size:12px}.ia-tbl .ia-nm{white-space:normal;min-width:190px}.ia-zero{color:#cbd5e1}'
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
  if(stale()) return;
  const all=D.rows, f=IAV.f, money=v=>Number(v)?iaInr(v):'<span class="ia-zero">—</span>';
  const projects=[...new Set(all.map(r=>r.project))].sort();
  const lb=(t,inner)=>'<label>'+t+inner+'</label>';
  host.innerHTML='<div class="ia-fbar"><div class="ia-fgrid">'
      +lb('Project','<select onchange="iaViewSet(\'proj\',this.value)"><option value="">All projects</option>'+projects.map(p=>'<option value="'+esc(p)+'"'+(p===f.proj?' selected':'')+'>'+esc(iaProjName(p))+'</option>').join('')+'</select>')
      +lb('Interest',iaSelect('iaInt',IA_INT_OPTS,f.int,"iaViewSet('int',this.value)"))
      +lb('Age',iaSelect('iaAge',IA_AGE_OPTS,f.age,"iaViewSet('age',this.value)"))
      +lb('Sort',iaSelect('iaSort',IA_SORT_OPTS,f.sort,"iaViewSet('sort',this.value)"))
      +lb('Search','<input id="iaQ" value="'+esc(f.q)+'" placeholder="Customer Id, name, mobile, email or flat" oninput="iaViewSet(\'q\',this.value)">')
    +'</div></div><div id="iaBody"></div>';
  const ageCols=IA_BUCKETS.map(b=>({h:b.h+(b.lo<61?' days':''),k:b.k,t:'inr',sum:1}));
  const cols=[{h:'Customer Id',k:'booking_no'},{h:'Customer Name',k:'name'},{h:'Contact Id',k:'mobile'},{h:'Email',k:'email'},{h:'Flat',k:'flat'},{h:'Project',k:'projectL'},
    {h:'Net Outstanding',k:'net',t:'inr',sum:1},{h:'Interest',k:'interest',t:'inr',sum:1}].concat(ageCols);
  IAV.redraw=function(){
    const body=document.getElementById('iaBody'); if(!body||stale()) return;
    const q=(f.q||'').toLowerCase();
    const rows=all.filter(r=>(!f.proj||r.project===f.proj)&&iaIntOk(r,f.int)&&iaAgeOk(r,f.age)
      &&(!q||[r.booking_no,r.name,r.mobile,r.email,r.flat].join(' ').toLowerCase().includes(q)))
      .sort(f.sort==='int_desc'?(a,b)=>b.interest-a.interest||b.net-a.net:f.sort==='int_asc'?(a,b)=>a.interest-b.interest||b.net-a.net:(a,b)=>b.net-a.net);
    const T=k=>rows.reduce((s,r)=>s+(Number(r[k])||0),0);
    const title='Interest and Aging Report', sub=(f.proj?iaProjName(f.proj):'All projects')+' · as on '+iaDmy(D.today)+' · interest 16.65% a year after 30 days';
    const xrows=rows.map(r=>({...r,projectL:iaProjName(r.project)}));
    if(opts.onRows) opts.onRows(title,sub,cols,xrows); else IAV.export={title,sub,cols,rows:xrows};
    const W=6+IA_BUCKETS.length;
    const tr=rows.map(r=>'<tr><td>'+esc(r.booking_no)+'</td><td class="ia-nm"><b>'+esc(r.name)+'</b><div class="ia-hint">'+esc(r.flat)+(f.proj?'':' · '+esc(iaProjName(r.project)))+'</div></td>'
        +'<td>'+esc(r.mobile||'')+'</td><td>'+esc(r.email||'')+'</td>'
        +'<td class="n"><b>'+iaInr(r.net)+'</b></td><td class="n">'+(r.interest?iaInr(r.interest):'₹0')+'</td>'
        +IA_BUCKETS.map(b=>'<td class="n">'+money(r[b.k])+'</td>').join('')+'</tr>').join('');
    const over60=rows.reduce((s,r)=>s+(Number(r.b4)||0)+(Number(r.b5)||0)+(Number(r.b6)||0),0);
    body.innerHTML=(opts.onRows?'':'<div style="display:flex;justify-content:flex-end;margin:-4px 0 10px"><button class="btn" onclick="iaExcel()"><i class="fa-solid fa-file-excel" style="color:#16a34a"></i> Excel</button></div>')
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
// Excel for the Finance page (Post Sales uses its own Excel / PDF buttons through onRows)
window.iaExcel=async function(){
  const x=IAV.export; if(!x) return;
  const XL=await loadXLSX(); if(!XL){ toast('Could not load the Excel writer','err'); return; }
  const aoa=[[x.title],[x.sub],[],x.cols.map(c=>c.h)].concat(x.rows.map(r=>x.cols.map(c=>c.t==='inr'?Math.round((Number(r[c.k])||0)*100)/100:(r[c.k]==null?'':String(r[c.k])))));
  aoa.push(x.cols.map((c,i)=>i===0?'Total ('+x.rows.length+')':c.sum?Math.round(x.rows.reduce((s,r)=>s+(Number(r[c.k])||0),0)*100)/100:''));
  const ws=XL.utils.aoa_to_sheet(aoa), wb=XL.utils.book_new(); XL.utils.book_append_sheet(wb,ws,'Interest and Aging');
  XL.writeFile(wb,'Interest and Aging Report - '+iaDmy(iaToday())+'.xlsx');
};
