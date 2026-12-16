/* INVOICE PROCESSING - GENERATE EXCEL (16 Dec 2026, Ayush)
   For Sandip Das (the 'bill_report' access) and Administrators only. Sandip's bills as an Excel workbook, one sheet
   per month (the month the bill was entered), oldest first, the current month as on today:
     Vendor Name / CP Name | Amount | Bill Date | JainE Id | Payment Done
   Four reports: JainE Vendor, JainE CP (since JainE started), Wheredoc Vendor, Wheredoc CP (1 Feb 2026 to
   today, before JainE). The rows come from the bill-report edge function (read-only); see it for what
   counts as "Payment Done" and as a CP bill. */
const BRP_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
// Administrators, and anyone given the "bill_report" access (Sandip Das). No login is written here.
function brpCan(){
  if(typeof state==='undefined'||!state||state.isCustomer||state.impersonating) return false;
  if(state.super) return true;
  const m=state.roles&&state.roles.modules; return Array.isArray(m)&&m.indexOf('bill_report')!==-1;
}
window.brpCan=brpCan;
/* The button sits in Invoice Processing's header beside "New", put there by this file: whenever the
   header is drawn (the workflow page redraws it on every visit) while the open workflow is Invoice
   Processing (window._wfFlowId, set by accountability.js when it draws a workflow), it gets
   "Generate Excel" if it has none yet. */
function brpPlaceButton(){
  if(Number(window._wfFlowId)!==26||!brpCan()) return;
  document.querySelectorAll('.wf-head-new').forEach(function(box){
    if(box.querySelector('.brp-btn')) return;
    const b=document.createElement('button');
    b.className='ac-btn brp-btn'; b.title='Download Sandip Das\'s bills as Excel, one sheet per month';
    b.innerHTML='<i class="fa-solid fa-file-excel"></i><span class="wf-btxt">Generate Excel</span>';
    b.onclick=function(ev){ brpMenu(ev); };
    box.insertBefore(b,box.firstChild);
  });
}
if(/accountability\.html/.test(location.pathname)&&typeof MutationObserver!=='undefined'){
  let brpT=null;
  new MutationObserver(function(){ clearTimeout(brpT); brpT=setTimeout(brpPlaceButton,60); })
    .observe(document.documentElement,{childList:true,subtree:true});
}
window.brpMenu=function(ev){
  if(ev) ev.stopPropagation();
  let m=document.getElementById('brpMenu');
  if(m){ m.remove(); return; }
  const btn=ev&&ev.currentTarget, r=btn?btn.getBoundingClientRect():{left:20,bottom:80};
  m=document.createElement('div'); m.id='brpMenu';
  m.style.cssText='position:fixed;z-index:9999;background:#fff;border:1px solid #e2e8f0;border-radius:10px;box-shadow:0 10px 30px rgba(15,23,42,.15);padding:6px;min-width:230px;font-size:13px';
  m.style.top=(r.bottom+6)+'px'; m.style.left=Math.max(8,Math.min(r.left,window.innerWidth-250))+'px';
  const item=function(src,kind,label,sub){
    return '<button onclick="brpGenerate(\''+src+'\',\''+kind+'\')" style="display:block;width:100%;text-align:left;border:0;background:none;padding:8px 10px;border-radius:7px;cursor:pointer" onmouseover="this.style.background=\'#f1f5f9\'" onmouseout="this.style.background=\'none\'">'
      +'<b>'+label+'</b><div style="color:#64748b;font-size:11.5px">'+sub+'</div></button>';
  };
  m.innerHTML='<div style="padding:4px 10px;color:#94a3b8;font-size:11px;font-weight:700;letter-spacing:.04em">JAINE</div>'
    +item('jaine','vendor','Vendor Report','Since JainE started')
    +item('jaine','cp','CP Report','Since JainE started')
    +'<div style="padding:8px 10px 4px;color:#94a3b8;font-size:11px;font-weight:700;letter-spacing:.04em;border-top:1px solid #f1f5f9;margin-top:4px">WHEREDOC</div>'
    +item('wheredoc','vendor','Vendor Report','1 Feb 2026 to today')
    +item('wheredoc','cp','CP Report','1 Feb 2026 to today');
  document.body.appendChild(m);
  setTimeout(function(){ document.addEventListener('click',function close(e){ if(!m.contains(e.target)){ m.remove(); document.removeEventListener('click',close); } }); },0);
};
function brpDate(s){   // 'YYYY-MM-DD' -> a real date for Excel, '' stays blank
  const x=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(s||'')); return x?new Date(Date.UTC(+x[1],+x[2]-1,+x[3])):'';
}
window.brpGenerate=async function(src,kind){
  const m=document.getElementById('brpMenu'); if(m) m.remove();
  const what=(src==='wheredoc'?'Wheredoc ':'JainE ')+(kind==='cp'?'CP':'Vendor')+' Report';
  toast('Making the '+what+'…','info');
  let res;
  try{
    const {data:{session}}=await sb.auth.getSession();
    const r=await fetch(SUPABASE_URL+'/functions/v1/bill-report',{method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+((session&&session.access_token)||''),'apikey':SUPABASE_KEY},
      body:JSON.stringify({source:src,kind:kind})});
    res=await r.json().catch(function(){ return {ok:false,error:'Unexpected answer (HTTP '+r.status+')'}; });
  }catch(e){ res={ok:false,error:'Could not reach JainE: '+((e&&e.message)||e)}; }
  if(!res||!res.ok){ toast((res&&res.error)||'The report could not be made','err'); return; }
  if(!(await usbLoadXlsx())){ toast('Excel could not be loaded - please try again','err'); return; }
  // every month from the first one to this one gets its sheet, even a month with no bills
  const today=new Date(Date.now()+330*60000).toISOString().slice(0,10);
  const first=src==='wheredoc'?'2026-02':((res.rows[0]&&res.rows[0].month)||today.slice(0,7));
  const months=[]; let y=+first.slice(0,4), mo=+first.slice(5,7);
  while((y*100+mo)<=(+today.slice(0,4)*100+ +today.slice(5,7))){ months.push(y+'-'+String(mo).padStart(2,'0')); if(++mo>12){ mo=1; y++; } }
  const nameHd=kind==='cp'?'CP Name':'Vendor Name', idHd=src==='wheredoc'?'DocId':'JainE Id';
  const wb=new ExcelJS.Workbook();
  months.forEach(function(mk){
    const rows=res.rows.filter(function(r){ return r.month===mk; });
    const label=BRP_MON[+mk.slice(5)-1]+' '+mk.slice(0,4), ws=wb.addWorksheet(label);
    ws.columns=[{header:nameHd,width:38},{header:'Amount',width:15},{header:'Bill Date',width:13},{header:idHd,width:11},{header:'Payment Done',width:15}];
    const hd=ws.getRow(1); hd.font={bold:true,color:{argb:'FFFFFFFF'}}; hd.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF1E3A8A'}};
    rows.forEach(function(r){ ws.addRow([r.name||'',r.amount==null?'':r.amount,brpDate(r.bill_date),r.jaine_id==null?'':r.jaine_id,brpDate(r.paid_on)]); });
    if(rows.length){
      const t=ws.addRow(['Total ('+rows.length+' bill'+(rows.length===1?'':'s')+')',{formula:'SUM(B2:B'+(rows.length+1)+')'},'','','']); t.font={bold:true};
    }
    ws.getColumn(2).numFmt='#,##0.00'; ws.getColumn(3).numFmt='dd-mm-yyyy'; ws.getColumn(5).numFmt='dd-mm-yyyy';
    ws.views=[{state:'frozen',ySplit:1}];
    if(mk===today.slice(0,7)) ws.getCell('G1').value='As on '+today.slice(8,10)+'-'+today.slice(5,7)+'-'+today.slice(0,4);
  });
  const buf=await wb.xlsx.writeBuffer(), a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([buf],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  a.download=what+' - as on '+today.slice(8,10)+'-'+today.slice(5,7)+'-'+today.slice(0,4)+'.xlsx'; a.click();
  toast(what+': '+res.rows.length+' bills in '+months.length+' monthly sheets','ok');
};
