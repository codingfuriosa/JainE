/* ============================ CRM & SALES — MONTHLY REPORT (4 Dec 2026) ============================
   Ayush: "make a new Tab in CRM & Sales named Monthly Report. There will be 2 Sub Tabs named CRM & FarVision ... in this
   format (a Monthly Bookings screen: month switcher, total this month vs last month, by project and by site executive -
   tap to filter - then a searchable list and Download Excel) ... the colour code like Qualified and Site Visit Leads ...
   Monthly which Bookings have come, total, and even Projects can be chosen, and rename it to Booked Leads".
   Asked which list the CRM sub-tab holds, he chose BOTH: every Booking Form Flow entry as a row, with the CRM's own
   Booked count per project beside it.

   Everything comes from one read-only database function, acc.crm_monthly_report(from, to) (migration
   20261204200500), so a viewer needs no access to the booking audits or FarVision tables:
     form - Booking Form entries, dated by the booking date printed on the form (the AI read), else the CRM's
            booked-on date, else the day the entry was raised. Client / project / flat come from the form;
            phone and Lead ID from the matched CRM lead; site executive is the CRM's Sales Executive on that lead
            when the CRM has one - otherwise NA. Form check = the booking check's verdict.
     crm  - the CRM's Booked count per project for the month (all sources), from the nightly CRM report.
     fv   - FarVision bookings by their booking date: client, project, tower-unit, booking number. FarVision
            holds no site executive, so that panel is not shown there. */
let CMR={sub:'crm',month:null,proj:'all',exec:'all',q:'',cache:{}};
const CMR_MON=['January','February','March','April','May','June','July','August','September','October','November','December'];
function cmrMonthNow(){ const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); }
function cmrShift(m,n){ const p=m.split('-'), d=new Date(+p[0],+p[1]-1+n,1); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); }
function cmrRange(m){ const p=m.split('-'), last=new Date(+p[0],+p[1],0).getDate(); return [m+'-01',m+'-'+String(last).padStart(2,'0')]; }
function cmrMonLabel(m,short){ const p=m.split('-'); return (short?CMR_MON[+p[1]-1].slice(0,3):CMR_MON[+p[1]-1])+(short?'':' '+p[0]); }
function cmrDay(d){ if(!d) return 'NA'; const p=String(d).slice(0,10).split('-'); return (+p[2])+' '+CMR_MON[+p[1]-1].slice(0,3); }
// "DREAM ANANTA" and "Ananta" are the same project: compare on the name without "Dream" and without punctuation
function cmrKey(s){ return String(s||'').toLowerCase().replace(/\(.*?\)/g,'').replace(/\bdream\b/g,'').replace(/[^a-z]/g,''); }
function cmrTitle(s){ return String(s||'').toLowerCase().replace(/\(.*?\)/g,'').trim().replace(/\b[a-z]/g,function(c){ return c.toUpperCase(); }); }
const CMR_NA='<span style="color:#94a3b8;font-weight:600;font-size:11.5px">NA</span>';

async function cmrGet(m){
  if(CMR.cache[m]) return CMR.cache[m];
  const r=cmrRange(m);
  const q=await sb.schema('acc').rpc('crm_monthly_report',{p_from:r[0],p_to:r[1]});
  if(q.error) throw q.error;
  return (CMR.cache[m]=q.data||{form:[],crm:[],fv:[]});
}
async function cmrLoad(){
  const wrap=$('cmrWrap'); if(!wrap) return;
  if(!CMR.month) CMR.month=cmrMonthNow();
  if(!CMR.cache[CMR.month]) loader(wrap);
  // 7 Dec 2026 ("Data did not come??"): one load failed - most likely before the sign-in had finished - and the old
  // "being set up" note (meant for the night the function was created) showed instead. Now it tries once more after a
  // second, and if it still fails it says what went wrong.
  const both=function(){ return Promise.all([cmrGet(CMR.month),cmrGet(cmrShift(CMR.month,-1))]); };
  try{ await both(); }
  catch(e1){
    await new Promise(function(r){ setTimeout(r,1200); });
    try{ await both(); }
    catch(e){ wrap.innerHTML='<div class="card card-pad" style="color:#b91c1c">Could not load the Monthly Report: '+esc(e.message||String(e))
      +' <button class="btn btn-sm" style="margin-left:8px" onclick="cmrLoad()">Try again</button></div>'; return; } }
  cmrPaint();
}
// the rows of the open sub-tab, in one shape: {date, client, sub, phone, project, flat, exec, lead, check, extra}
function cmrRows(d){
  if(CMR.sub==='fv') return (d.fv||[]).map(function(r){ return {date:r.date, client:cmrTitle(r.client), sub:r.co?cmrTitle(r.co):'', phone:r.phone,
    project:cmrTitle(r.project), flat:[r.tower?String(r.tower).replace(/^block\s*/i,''):'',r.unit].filter(Boolean).join('-'), booking_no:r.booking_no}; });
  /* 8 Dec 2026: a form the reader gave up on says "Read failed", not "Not read yet". */
  /* ONE BOOKING, ONE COUNT (8 Dec 2026: "kichu muchbena ... ami sudhu chai jno counting problem na hoi monthly report a").
     Nothing is deleted: when the same booking was filed more than once (same client and project, and no two different
     flats), the copy with the most in it - a cost sheet, then a flat, then a good reading, then the latest - is the one
     counted and shown in full, any of its empty columns filled from the other copies; the other copies stay in the list,
     faded, marked "Copy of Id N", and are not counted. */
  /* CRM FIRST (8 Dec 2026: "sept oct nov er booking data CRM theke nao ... onno kothao theke keno niccho?"). Each row is
     now one of the CRM's own booked leads for the month, dated by the CRM's booked-on day, named and placed as the CRM
     has them; its Booking Form is attached by Lead ID (flat, cost sheet, check) and the form's own name shows under it
     when it differs. A lead with no form says "No Booking Form". Forms of the month that no CRM booked lead points to
     come last, marked "Not booked in CRM", and are not counted. */
  const rows=(d.form||[]).map(function(r){
    const client=r.client?cmrTitle(r.client):'', fc=r.form_client?cmrTitle(r.form_client):'';
    const bare=function(s){ return cmrKey(String(s).replace(/^\s*(mrs|mr|ms|miss|dr|smt|shri|sri|md)\b\.?\s*/i,'')); };
    // CRM first, then the Booking Form, then FarVision (8 Dec 2026: "1st priority thakbe CRM data then booking form and then farvision")
    const vc=r.fv_client?cmrTitle(r.fv_client):'';
    const sub=fc&&bare(fc)!==bare(client)?'Form: '+fc:(!fc&&vc&&bare(vc)!==bare(client)?'FarVision: '+vc:'');
    return {date:r.date, client:client, sub:sub, phone:r.phone, project:r.project||'',
      flat:[r.block,r.flat].filter(Boolean).join('-'), flatFv:r.flat_from==='farvision', fv:r.fv||null, exec:r.site_exec||'', lead:r.lead_id||'', check:r.check, read:r.read, audit:r.audit||'',
      id:r.case_id, no:r.case_no||r.case_id, file:r.file||'', cs:r.cs||null,
      nocrm:r.in_crm===false, hasForm:r.has_form!==false, formClient:fc}; });
  const score=function(x){ return (x.cs&&x.cs.total?8:0)+(x.flat?4:0)+(x.read&&x.audit!=='failed'?2:0); };
  const groups=[];
  rows.forEach(function(x){
    if(!x.client||!x.hasForm) return;
    const k=x.lead?'L'+x.lead:cmrKey(x.client)+'|'+cmrKey(x.project);
    const g=groups.find(function(g){ return g.k===k&&(!x.flat||!g.flat||cmrKey(g.flat)===cmrKey(x.flat)); });
    if(g){ g.m.push(x); if(!g.flat&&x.flat) g.flat=x.flat; } else groups.push({k:k, flat:x.flat, m:[x]});
  });
  groups.forEach(function(g){
    if(g.m.length<2) return;
    const main=g.m.slice().sort(function(a,b){ return score(b)-score(a)||(+b.no)-(+a.no); })[0];
    g.m.forEach(function(x){ if(x===main) return; x.dupOf=main.no;
      ['phone','flat','exec','lead'].forEach(function(f){ if(!main[f]&&x[f]) main[f]=x[f]; });
      if(!main.cs&&x.cs) main.cs=x.cs; });
    main.copies=g.m.length-1;
  });
  return rows;
}
/* COST SHEET BESIDE EACH LEAD (7 Dec 2026: "every lead er pase oi lead er cost sheet attach chai"). The Booking Form PDF
   carries the cost sheet; the booking audit has already read it (line items, totals, which page). The cell shows the
   cost sheet's grand total; a click opens the sheet as read, with a button that opens the form's own PDF at that page. */
function cmrInr(v){ return v==null||v===''||isNaN(+v)?'':'\u20b9'+inrGroup(String(Math.round(+v))); }
/* MONTH'S COST SHEET TOTAL (9 Dec 2026: "proti month er cost sheet er total jno dewa thake"). A booking counts with its
   Booking Form cost sheet total; with no form cost sheet, FarVision's agreement value (as the row shows it); copies and
   forms not booked in the CRM are not added. */
function cmrCsAmt(r){
  if(r.cs&&r.cs.total&&!isNaN(+r.cs.total)) return {a:+r.cs.total,src:'form'};
  if(r.fv&&r.fv.value&&!r.file&&!isNaN(+r.fv.value)) return {a:+r.fv.value,src:'fv'};
  return null;
}
function cmrCsSum(rows){
  const t={all:0,form:0,fv:0,nForm:0,nFv:0,none:0,n:0};
  rows.forEach(function(r){ if(r.dupOf||r.nocrm) return; t.n++; const x=cmrCsAmt(r);
    if(!x){ t.none++; return; } t.all+=x.a; if(x.src==='form'){ t.form+=x.a; t.nForm++; } else { t.fv+=x.a; t.nFv++; } });
  return t;
}
function cmrCr(v){ return '\u20b9'+(v/1e7).toFixed(2)+' Cr'; }
function cmrCsCell(r){
  if(r.cs&&r.cs.total) return '<button type="button" class="cmr-cs" onclick="cmrCost('+(+r.id)+')" title="Open the cost sheet"><i class="fa-solid fa-file-invoice"></i> '+cmrInr(r.cs.total)+'</button>';
  // no cost sheet read from a Booking Form: FarVision's agreement value, marked as such
  if(r.fv&&r.fv.value&&!r.file) return '<span class="cmr-mono" title="No Booking Form cost sheet - agreement value from FarVision'+(r.fv.booking_no?' ('+esc(r.fv.booking_no)+')':'')+'">'+cmrInr(r.fv.value)+' <span class="cmr-fvt">FarVision</span></span>';
  if(r.file) return '<button type="button" class="cmr-cs ghost" onclick="cmrCostPdf('+(+r.id)+')" title="The cost sheet has not been read - open the Booking Form"><i class="fa-solid fa-file-pdf"></i> Open form</button>';
  return CMR_NA;
}
function cmrFormRow(id){ const d=CMR.cache[CMR.month]||{}; return (d.form||[]).find(function(f){ return +f.case_id===+id; }); }
window.cmrCost=function(id){
  const f=cmrFormRow(id); if(!f||!f.cs) return;
  const cs=f.cs, items=cs.items||[];
  const vd=String(cs.verdict||''), vcls=/^ok|good/i.test(vd)?'ok':vd?'chk':'wait';
  const rowsH=items.map(function(it){ const k=String(it.k||'').toUpperCase(), strong=k==='SUBTOTAL'||k==='TOTAL';
    return '<tr'+(strong?' class="cmr-cs-sub"':'')+'><td>'+esc(it.l||'')+'</td><td class="cmr-mono" style="text-align:right">'+(it.a==null?'':cmrInr(it.a))+'</td></tr>'; }).join('');
  openModal('<div class="modal-head"><h3><i class="fa-solid fa-file-invoice"></i> Cost sheet - '+esc(f.client?cmrTitle(f.client):'NA')+'</h3><span class="x" onclick="closeModal()">&times;</span></div>'
    +'<div class="modal-body">'
      +'<div class="cmr-s" style="margin-bottom:8px">'+esc([f.project,[f.block,f.flat].filter(Boolean).join('-'),f.lead_id?'Lead '+f.lead_id:''].filter(Boolean).join(' \u00b7 '))+'</div>'
      +'<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px"><b style="font-size:20px">'+cmrInr(cs.total)+'</b>'
        +'<span class="cmr-s">'+esc((cs.basis?cs.basis+' \u00b7 ':'')+(cs.which||''))+'</span>'
        +(vd?'<span class="cmr-b '+vcls+'">'+esc(vd)+'</span>':'')+'</div>'
      +(cs.reason?'<div class="cmr-s" style="margin-bottom:10px">'+esc(cs.reason)+'</div>':'')
      +(rowsH?'<div style="overflow:auto;max-height:55vh"><table class="cmr-t"><thead><tr><th>Charge</th><th style="text-align:right">Amount</th></tr></thead><tbody>'+rowsH+'</tbody></table></div>'
             :'<div class="cmr-s">No line items were read from this cost sheet.</div>')
      +'<div class="cmr-s" style="margin-top:10px">As read from the Booking Form by the booking audit - open the form to see the signed sheet itself.</div>'
    +'</div>'
    +'<div class="modal-foot">'+(f.file?'<button class="btn btn-primary" onclick="cmrCostPdf('+(+id)+')"><i class="fa-solid fa-file-pdf"></i> Open cost sheet in form'+(cs.page?' (page '+cs.page+')':'')+'</button>':'')
      +'<button class="btn" onclick="closeModal()">Close</button></div>','lg');
};
window.cmrCostPdf=async function(id){
  const f=cmrFormRow(id); if(!f||!f.file) return;
  const tab=openPendingTab();
  const url=await s3SignedUrl(f.file);
  if(!url){ try{ tab&&tab.close(); }catch(_e){} toast('Could not open the Booking Form just now','err'); return; }
  const go=url+(f.cs&&f.cs.page?'#page='+f.cs.page:'');
  if(tab&&!tab.closed){ try{ tab.location.href=go; return; }catch(_e){} }
  window.open(go,'_blank');
};
function cmrPaint(){
  const wrap=$('cmrWrap'); const d=CMR.cache[CMR.month]; if(!wrap||!d) return;
  const prev=CMR.cache[cmrShift(CMR.month,-1)]||{};
  const fv=CMR.sub==='fv';
  const allRows=cmrRows(d), all=allRows.filter(function(r){ return !r.dupOf; }), allPrev=cmrRows(prev).filter(function(r){ return !r.dupOf; });
  // on the CRM tab "Forms" counts Booking Forms (one per booking), including forms not booked in the CRM
  const isForm=function(r){ return fv||r.hasForm!==false; };
  // projects of this month, with the CRM's own Booked count matched by name on the CRM tab
  const projs={}; all.forEach(function(r){ const k=cmrKey(r.project)||'na'; const p=(projs[k]=projs[k]||{name:r.project||'NA',n:0,crm:0}); if(isForm(r)) p.n++; });
  if(!fv) (d.crm||[]).forEach(function(c){ const k=cmrKey(c.project)||'na'; (projs[k]=projs[k]||{name:c.project,n:0,crm:0}).crm+=c.bk; });
  const crmTotal=(d.crm||[]).reduce(function(a,c){ return a+c.bk; },0);
  if(CMR.proj!=='all'&&!projs[CMR.proj]) CMR.proj='all';
  const inProj=all.filter(function(r){ return CMR.proj==='all'||cmrKey(r.project)===CMR.proj; });
  const listed=allRows.filter(function(r){ return CMR.proj==='all'||cmrKey(r.project)===CMR.proj; });
  const execs={}; if(!fv) inProj.forEach(function(r){ if(r.nocrm) return; const k=r.exec||'NA'; execs[k]=(execs[k]||0)+1; });
  if(CMR.exec!=='all'&&!execs[CMR.exec]) CMR.exec='all';
  const q=CMR.q.trim().toLowerCase();
  const rows=(fv?inProj:listed).filter(function(r){
    if(!fv&&CMR.exec!=='all'&&(r.exec||'NA')!==CMR.exec) return false;
    if(!q) return true;
    return [r.client,r.sub,r.phone,r.project,r.flat,r.exec,r.lead,r.booking_no].join(' ').toLowerCase().indexOf(q)>=0; });
  /* 7 Dec 2026: on the CRM tab the headline is the CRM's own Booked count (the Source Wise Leads Expandable report for the
     whole month, camp.crm_source_monthly) - the number the CRM report shows; the Booking Form entries are listed below it. */
  const crmOf=function(x){ return (x.crm||[]).reduce(function(a,c){ return a+(CMR.proj==='all'||cmrKey(c.project)===CMR.proj?c.bk:0); },0); };
  const nf=inProj.filter(isForm).length, nfp=allPrev.filter(function(r){ return CMR.proj==='all'||cmrKey(r.project)===CMR.proj; }).length;
  const n=fv?nf:crmOf(d), np=fv?nfp:crmOf(prev), diff=n-np;
  const pk=Object.keys(projs).sort(function(a,b){ return (fv?0:projs[b].crm-projs[a].crm)||(projs[b].n-projs[a].n)||(projs[b].crm-projs[a].crm)||projs[a].name.localeCompare(projs[b].name); });
  const chip=function(k,num,label,crm){ return '<button type="button" class="cmr-chip'+(CMR.proj===k?' on':'')+'" onclick="cmrProj(\''+k+'\')"><b>'+num+'</b><span>'+esc(label)+'</span>'
    +(crm!=null?'<em>'+crm+'</em>':'')+'</button>'; };
  const ek=Object.keys(execs).sort(function(a,b){ return execs[b]-execs[a]||(a==='NA')-(b==='NA')||a.localeCompare(b); }), emax=Math.max.apply(null,ek.map(function(k){ return execs[k]; }).concat([1]));
  const badge=function(r){
    if(r.dupOf) return '<span class="cmr-b wait" title="The same booking filed again - not counted; Id '+esc(String(r.dupOf))+' is the one counted">Copy of Id '+esc(String(r.dupOf))+'</span>';
    if(r.nocrm) return '<span class="cmr-b bad" title="No booked lead in the CRM points to this Booking Form - not counted. Mark it Booked in the CRM (or fix the name / phone there) and it joins the list.">Not booked in CRM</span>';
    if(r.hasForm===false) return '<span class="cmr-b wait" title="Booked in the CRM, but no Booking Form carries this Lead ID yet">No Booking Form</span>';
    const dup=r.copies?' <span class="cmr-b wait" title="This booking was filed '+(r.copies+1)+' times; counted once, empty columns filled from the other filings">+'+r.copies+' cop'+(r.copies>1?'ies':'y')+'</span>':'';
    if(!r.read||r.audit==='failed') return (r.audit==='failed'?'<span class="cmr-b bad" title="The booking audit could not read this form">Read failed</span>':'<span class="cmr-b wait">Not read yet</span>')+dup;
    if(r.check==='Good') return '<span class="cmr-b ok">All OK</span>'+dup; if(r.check) return '<span class="cmr-b chk">Needs check</span>'+dup; return CMR_NA+dup; };
  const head=fv?['Date','Client','Project','Flat','Booking No.']:['Date','Client','Project','Flat','Site executive','Lead ID','Cost sheet','Form check'];
  const body=rows.map(function(r){
    const client='<b>'+(r.client?esc(r.client):'NA')+'</b>'+(r.sub?'<div class="cmr-s">'+esc(r.sub)+'</div>':'')+(r.phone?'<div class="cmr-s">'+esc(r.phone)+'</div>':'');
    return '<tr'+(r.dupOf||r.nocrm?' class="cmr-copy"':'')+'><td class="cmr-d">'+esc(cmrDay(r.date))+'</td><td>'+client+'</td><td>'+(r.project?esc(r.project):CMR_NA)+'</td><td>'+(r.flat?esc(r.flat)+(r.flatFv?' <span class="cmr-fvt" title="Not on the Booking Form - from FarVision">FarVision</span>':''):CMR_NA)+'</td>'
      +(fv?'<td class="cmr-mono">'+(r.booking_no?esc(r.booking_no):CMR_NA)+'</td>'
          :'<td>'+(r.exec?esc(r.exec):CMR_NA)+'</td><td class="cmr-mono">'+(r.lead?esc(r.lead):CMR_NA)+'</td><td>'+cmrCsCell(r)+'</td><td>'+badge(r)+'</td>')+'</tr>'; }).join('');
  // the month's cost sheet total: for the whole card (project chosen) and for the rows on screen (every filter)
  const tCard=fv?null:cmrCsSum(inProj), tRows=fv?null:cmrCsSum(rows);
  const tNote=function(t){ return [t.nForm?t.nForm+' from Booking Form cost sheets':'', t.nFv?t.nFv+' FarVision value ('+cmrInr(t.fv)+')':'', t.none?t.none+' with no cost sheet yet':''].filter(Boolean).join(' · '); };
  const foot=fv||!tRows.n?'':'<tfoot><tr class="cmr-foot"><td></td><td colspan="5"><b>Total · '+tRows.n+' booking'+(tRows.n>1?'s':'')+'</b><div class="cmr-s">'+esc(tNote(tRows))+'</div></td>'
    +'<td class="cmr-mono"><b>'+cmrInr(tRows.all)+'</b><div class="cmr-s">'+cmrCr(tRows.all)+'</div></td><td></td></tr></tfoot>';
  wrap.innerHTML='<div class="cmr-top"><div class="cq-tabs" style="margin:0">'
      +[['crm','CRM'],['fv','FarVision']].map(function(x){ return '<button type="button" class="'+(x[0]===CMR.sub?'on':'')+'" onclick="cmrSub(\''+x[0]+'\')">'+x[1]+'</button>'; }).join('')+'</div>'
    +'<div class="cmr-nav"><button type="button" onclick="cmrMonth(-1)" aria-label="Previous month"><i class="fa-solid fa-chevron-left"></i></button><b>'+esc(cmrMonLabel(CMR.month))+'</b>'
      +'<button type="button" onclick="cmrMonth(1)"'+(CMR.month>=cmrMonthNow()?' disabled':'')+' aria-label="Next month"><i class="fa-solid fa-chevron-right"></i></button></div>'
    +'<button type="button" class="btn btn-primary" onclick="cmrExcel()"><i class="fa-solid fa-file-excel"></i> Download Excel</button></div>'
    +'<div class="card cmr-sum'+(fv?' fv':'')+'">'
      +'<div class="cmr-tot"><div class="cmr-l">Booked Leads</div><div class="cmr-big">'+n+'</div>'
        +'<div class="cmr-vs '+(diff>0?'up':diff<0?'dn':'')+'">'+(diff>0?'+':'')+diff+' vs '+esc(cmrMonLabel(cmrShift(CMR.month,-1),true))+'</div>'
        +(fv?'<div class="cmr-src">As booked in FarVision</div>':'<div class="cmr-src">As per CRM (Source Wise report) · Booking Forms received '+nf+'</div>'
          +'<div class="cmr-l" style="margin:12px 0 4px">Cost sheet total</div><div class="cmr-amt" title="'+esc(tNote(tCard))+'">'+cmrInr(tCard.all)+'</div>'
          +'<div class="cmr-src">'+cmrCr(tCard.all)+(tCard.none?' · '+tCard.none+' without a cost sheet':'')+(tCard.nFv?' · incl. '+tCard.nFv+' FarVision value':'')+'</div>')+'</div>'
      +'<div class="cmr-proj"><div class="cmr-l">By project (tap to filter)</div><div class="cmr-chips">'
        +(fv?chip('all',all.length,'All projects',null):chip('all',crmTotal,'All projects','Forms '+all.filter(isForm).length))
        +pk.map(function(k){ return fv?chip(k,projs[k].n,projs[k].name,null):chip(k,projs[k].crm,projs[k].name,'Forms '+projs[k].n); }).join('')+'</div></div>'
      +(fv?'':'<div class="cmr-ex"><div class="cmr-l">By site executive (tap to filter)</div>'
        +(ek.length?ek.map(function(k){ return '<div class="cmr-er'+(CMR.exec===k?' on':'')+'" onclick="cmrExec(\''+esc(k).replace(/'/g,"\\'")+'\')"><span title="'+esc(k)+'">'+esc(k)+'</span>'
          +'<i style="width:'+Math.round(execs[k]/emax*100)+'%"></i><b>'+execs[k]+'</b></div>'; }).join(''):'<div class="cmr-s">Nothing this month</div>')+'</div>')
    +'</div>'
    +'<div class="card" style="padding:0;margin-top:14px"><div class="cmr-bar"><input id="cmrQ" class="input" placeholder="Search client, flat, phone'+(fv?', booking no.':', lead ID')+'" value="'+esc(CMR.q)+'" oninput="cmrSearch(this.value)">'
      +'<span class="cmr-s">'+(fv?rows.length+' of '+nf
        :rows.filter(function(r){ return !r.dupOf&&!r.nocrm; }).length+' CRM bookings'
          +(rows.some(function(r){ return r.dupOf||r.nocrm; })?' \u00b7 faded rows are the same booking filed again, not counted':''))+'</span></div>'
      +'<div style="overflow:auto"><table class="cmr-t"><thead><tr>'+head.map(function(h){ return '<th>'+h+'</th>'; }).join('')+'</tr></thead><tbody>'
      +(body||'<tr><td colspan="'+head.length+'" style="text-align:center;color:var(--slate);padding:24px">No Booked Leads'+(q?' match the search':' this month')+'</td></tr>')+'</tbody>'+foot+'</table></div></div>'
    // Booking Forms of the month that no CRM booked lead points to: not in the list, not counted - named here so they get fixed in the CRM
    +(fv?'':(function(){ const u=(d.unbooked||[]).filter(function(x){ return CMR.proj==='all'||cmrKey(x.project)===CMR.proj; });
      return u.length?'<div class="card cmr-unb"><b>'+u.length+' Booking Form'+(u.length>1?'s':'')+' this month not booked in the CRM</b> - not in the list above, not counted. Mark '+(u.length>1?'them':'it')+' Booked in the CRM (or fix the Lead ID / name there) and '+(u.length>1?'they join':'it joins')+' the list within the hour:'
        +u.map(function(x){ return '<div>• '+esc(x.client?cmrTitle(x.client):'NA')+' · '+esc(cmrDay(x.date))+(x.project?' · '+esc(x.project):'')+(x.flat?' · '+esc(x.flat):'')+(x.lead_on_form?' · Lead ID on form '+esc(String(x.lead_on_form))+' (not Booked in CRM)':'')+' · Id '+esc(String(x.case_no||x.case_id))+'</div>'; }).join('')+'</div>':''; })())
    +'<div style="font-size:12px;color:var(--slate);margin-top:10px;line-height:1.5">'
      +(fv?'Every booking FarVision holds, by its booking date (FarVision is read every night). FarVision does not record the site executive.'
          :'Only the leads the CRM shows as Booked this month, by the CRM\'s booking date, name and project (the CRM is re-read every hour). Each column is taken from the CRM first, then the lead\'s Booking Form (attached by Lead ID: flat, cost sheet, form check - the name on the form shows under the CRM name when it differs), then FarVision where the form has nothing (marked "FarVision"). Site executive is the CRM\'s Sales Executive on that lead where the CRM records one - otherwise NA. The big number and each project\'s number are the CRM\'s Booked count (Source Wise report); "Forms" is how many of these bookings have a Booking Form.')+'</div>';
}
window.cmrSub=function(s){ CMR.sub=s; CMR.proj='all'; CMR.exec='all'; CMR.q=''; cmrPaint(); };
window.cmrMonth=function(n){ const m=cmrShift(CMR.month,n); if(m>cmrMonthNow()) return; CMR.month=m; CMR.exec='all'; cmrLoad(); };
window.cmrProj=function(k){ CMR.proj=k; CMR.exec='all'; cmrPaint(); };
window.cmrExec=function(k){ CMR.exec=CMR.exec===k?'all':k; cmrPaint(); };
window.cmrSearch=function(v){ CMR.q=v; clearTimeout(window._cmrT); window._cmrT=setTimeout(function(){ cmrPaint(); const el=$('cmrQ'); if(el){ el.focus(); el.setSelectionRange(el.value.length,el.value.length); } },250); };
// The rows on screen (project, executive and search filters applied) as a real .xlsx; CSV if ExcelJS cannot be fetched.
window.cmrExcel=async function(){
  const d=CMR.cache[CMR.month]; if(!d) return;
  const fv=CMR.sub==='fv';
  const rows=cmrRows(d).filter(function(r){ return !r.dupOf&&!r.nocrm&&(CMR.proj==='all'||cmrKey(r.project)===CMR.proj)&&(fv||CMR.exec==='all'||(r.exec||'NA')===CMR.exec)
    &&(!CMR.q.trim()||[r.client,r.sub,r.phone,r.project,r.flat,r.exec,r.lead,r.booking_no].join(' ').toLowerCase().indexOf(CMR.q.trim().toLowerCase())>=0); });
  // CRM tab: the CRM's booked leads only (copies and forms not booked in the CRM are left out), so the row count is the CRM's
  const head=fv?['Date','Client','Co-applicant','Phone','Project','Flat','Booking No.']:['Date','Client','Name on Booking Form','Phone','Project','Flat','Site executive','Lead ID','Cost sheet total','FarVision booking no.','FarVision value','Form check'];
  const data=rows.map(function(r){ return fv?[r.date,r.client,r.sub,r.phone||'',r.project,r.flat,r.booking_no||'']
    :[r.date,r.client||'NA',r.hasForm===false?'No Booking Form':(r.formClient||r.client||'NA'),r.phone||'',r.project||'NA',r.flat?r.flat+(r.flatFv?' (FarVision)':''):'NA',r.exec||'NA',r.lead||'NA',r.cs&&r.cs.total?Math.round(+r.cs.total):'NA',
      r.fv&&r.fv.booking_no?r.fv.booking_no:'NA',r.fv&&r.fv.value?Math.round(+r.fv.value):'NA',
      r.hasForm===false?'No Booking Form':r.audit==='failed'?'Read failed':!r.read?'Not read yet':r.check==='Good'?'All OK':r.check?'Needs check':'NA']; });
  // the month's cost sheet total under the list (CRM tab): Booking Form cost sheets, then with FarVision value where there is no form
  if(!fv&&rows.length){
    const t=cmrCsSum(rows), blank=function(){ return head.map(function(){ return ''; }); };
    const r1=blank(), r2=blank(); r1[1]='TOTAL - Booking Form cost sheets ('+t.nForm+')'; r1[8]=Math.round(t.form);
    r2[1]='TOTAL - with FarVision value where no form ('+(t.nForm+t.nFv)+' of '+t.n+')'; r2[8]=Math.round(t.all); r2[10]=Math.round(t.fv);
    data.push(blank(), r1, r2);
  }
  const name='Booked Leads - '+(fv?'FarVision':'CRM')+' - '+cmrMonLabel(CMR.month);
  if(await usbLoadXlsx()){
    const wb=new ExcelJS.Workbook(), ws=wb.addWorksheet('Booked Leads');
    ws.addRow(head).font={bold:true}; data.forEach(function(r){ ws.addRow(r); });
    ws.columns.forEach(function(c,i){ c.width=Math.min(40,Math.max(10,head[i].length+2,...data.map(function(r){ return String(r[i]||'').length+2; }))); });
    const buf=await wb.xlsx.writeBuffer(), a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([buf],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})); a.download=name+'.xlsx'; a.click();
  } else {
    const csv=[head].concat(data).map(function(r){ return r.map(function(v){ return '"'+String(v==null?'':v).replace(/"/g,'""')+'"'; }).join(','); }).join('\n');
    const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'})); a.download=name+'.csv'; a.click();
    toast('Excel could not be loaded - downloaded as CSV','warn');
  }
};
// Light card colours as on Qualified Leads / Site Visit Leads (white cards, slate text, the grey segmented switch)
const CMR_CSS='<style>'
  +'.cmr-top{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px}'
  +'.cmr-nav{display:inline-flex;align-items:center;gap:6px;margin-left:auto;background:var(--bg-card,#fff);border:1px solid var(--line);border-radius:10px;padding:4px}'
  +'.cmr-nav b{min-width:140px;text-align:center;font-size:13.5px;color:var(--ink)}'
  +'.cmr-nav button{border:0;background:transparent;width:30px;height:30px;border-radius:7px;cursor:pointer;color:var(--slate)}.cmr-nav button:hover{background:#f1f5f9}.cmr-nav button:disabled{opacity:.35;cursor:default}'
  +'.cmr-sum{display:grid;grid-template-columns:200px minmax(0,1fr) 300px;padding:0}.cmr-sum.fv{grid-template-columns:200px minmax(0,1fr)}'
  +'.cmr-sum>div{padding:16px 18px;min-width:0}.cmr-sum>div+div{border-left:1px solid var(--line)}'
  +'.cmr-l{font-size:11px;text-transform:uppercase;letter-spacing:.3px;color:var(--slate);font-weight:700;margin-bottom:10px}'
  +'.cmr-big{font-size:46px;font-weight:800;line-height:1;color:var(--brand)}'
  +'.cmr-vs{font-size:12px;font-weight:700;color:var(--slate);margin-top:8px}.cmr-vs.up{color:#15803d}.cmr-vs.dn{color:#b91c1c}'
  +'.cmr-src{font-size:11.5px;color:var(--slate);margin-top:6px;line-height:1.4}'
  +'.cmr-chips{display:flex;flex-wrap:wrap;gap:8px}'
  +'.cmr-chip{display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:92px;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg-card,#fff);cursor:pointer;font:inherit;text-align:left}'
  +'.cmr-chip b{font-size:18px;color:var(--ink)}.cmr-chip span{font-size:11.5px;color:var(--slate);white-space:nowrap}.cmr-chip em{font-style:normal;font-size:10.5px;font-weight:700;color:#7c3aed}'
  +'.cmr-chip:hover{border-color:#c7d2fe}.cmr-chip.on{border-color:var(--brand);background:#eef2ff}.cmr-chip.on span{color:var(--brand)}'
  +'.cmr-er{display:grid;grid-template-columns:118px minmax(0,1fr) 22px;align-items:center;gap:8px;font-size:12.5px;padding:3px 4px;border-radius:6px;cursor:pointer}'
  +'.cmr-er span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--ink)}.cmr-er i{display:block;height:7px;border-radius:4px;background:var(--brand);opacity:.75}'
  +'.cmr-er b{text-align:right;font-variant-numeric:tabular-nums}.cmr-er:hover{background:#f8fafc}.cmr-er.on{background:#eef2ff}.cmr-er.on i{opacity:1}'
  +'.cmr-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border-bottom:1px solid var(--line)}.cmr-bar input{max-width:320px}'
  +'.cmr-t{width:100%;border-collapse:collapse;font-size:13px}.cmr-t th{position:sticky;top:0;background:#f8fafc;font-size:11px;text-transform:uppercase;letter-spacing:.3px;color:var(--slate);padding:9px 12px;text-align:left;border-bottom:1px solid var(--line);white-space:nowrap}'
  +'.cmr-t td{padding:10px 12px;border-bottom:1px solid #eef1f4;vertical-align:middle}.cmr-t tr:hover td{background:#f8fafc}'
  +'.cmr-cs{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;padding:4px 10px;border-radius:8px;border:1px solid var(--line);background:var(--bg-card,#fff);color:var(--brand);cursor:pointer;white-space:nowrap;font-variant-numeric:tabular-nums}'
  +'.cmr-cs:hover{background:#f1f5f9}.cmr-cs.ghost{color:var(--slate);font-weight:600}.cmr-cs-sub td{font-weight:700;background:#f8fafc}'
  +'.cmr-d{white-space:nowrap;font-weight:600}.cmr-s{font-size:11.5px;color:var(--slate)}.cmr-mono{font-variant-numeric:tabular-nums}'
  +'.cmr-amt{font-size:20px;font-weight:800;color:var(--ink);font-variant-numeric:tabular-nums;line-height:1.1}'
  +'.cmr-foot td{background:#f8fafc;border-top:2px solid var(--line);vertical-align:top}'
  +'.cmr-fvt{display:inline-block;font-size:9.5px;font-weight:700;letter-spacing:.2px;padding:1px 5px;border-radius:5px;background:#f1f5f9;color:#64748b;vertical-align:1px}'
  +'.cmr-unb{margin-top:12px;padding:12px 14px;font-size:12.5px;line-height:1.6}.cmr-unb b{color:#991b1b}'
  +'.cmr-b{display:inline-block;font-size:11px;font-weight:700;padding:3px 9px;border-radius:20px;white-space:nowrap}.cmr-b.ok{background:#dcfce7;color:#166534}.cmr-b.chk{background:#fef3c7;color:#92400e}.cmr-b.wait{background:#f1f5f9;color:#64748b}.cmr-b.bad{background:#fee2e2;color:#991b1b}.cmr-copy td{opacity:.5}'
  +'@media(max-width:1000px){.cmr-sum,.cmr-sum.fv{grid-template-columns:minmax(0,1fr)}.cmr-sum>div+div{border-left:0;border-top:1px solid var(--line)}}'
  +'</style>';
