/* ============================ CRM & SALES — DAILY UPDATES TAB ============================
   Read-only viewer over acc.crm_daily_updates: the Qualified / Site Visits / Agent Visits rollup
   that the daily-crm-updates scheduled task extracts from RealtyBucket and writes to Supabase
   each morning (replacing the old "CRM Updates" Google Sheet). Nothing on this tab writes data —
   it only ever selects from the table, one report_date at a time, most recent first by default,
   with a date picker so any past day can be reopened. */
/* OTHER VISITS (12 Dec 2026, Ayush: "for the other rows not included excluding CP make a new Row for it in CRM Updates and JainE Desk
   as well named Other Visits"): every CRM source whose site visits are in neither Site Visits (Online, Hoarding, Other Project
   Campaign, Newspaper, Kiosk) nor Agent Visits - Walk In, Reference, Leaflet, Event and any other or bracketed source (ChatGPT and Social Media count in Site Visits). Read from the
   same CRM pull (verification.excluded), so every saved day has it; agents / channel partners are left out. Returns
   {month, yesterday, types:{source:{month,yesterday}}}; null when the day was saved without that detail. */
function crmOtherVisits(r){
  const V=r&&r.verification; if(!V||(!V.month&&!V.yesterday)) return null;
  const o={month:0,yesterday:0,types:{}};
  ['month','yesterday'].forEach(function(w){ ((V[w]&&V[w].excluded)||[]).forEach(function(x){
    const n=String(x.source||'').trim(); if(!n||/^agent|channel\s*partner|^cp\b|^chatgpt$|^social\s*media$/i.test(n)) return;   // ChatGPT / Social Media count in Site Visits (12 Dec 2026)
    const v=Number(x.v)||0, t=o.types[n]=o.types[n]||{month:0,yesterday:0}; t[w]+=v; o[w]+=v; }); });
  return o;
}
function crmOtherVisitsTotal(rows){
  let any=false; const o={month:0,yesterday:0,types:{}};
  rows.forEach(function(r){ const x=crmOtherVisits(r); if(!x) return; any=true; o.month+=x.month; o.yesterday+=x.yesterday;
    Object.keys(x.types).forEach(function(n){ const t=o.types[n]=o.types[n]||{month:0,yesterday:0}; t.month+=x.types[n].month; t.yesterday+=x.types[n].yesterday; }); });
  return any?o:null;
}
let CRM_DU_DATE=null; // yyyy-mm-dd string picked by the user; null = "most recent available"
async function crmDuLoad(){
  const wrap=$('crmDuWrap'); if(!wrap)return;
  loader(wrap);
  try{
    let dateStr=CRM_DU_DATE;
    if(!dateStr){
      const {data:latest,error:e1}=await sb.schema('acc').from('crm_daily_updates').select('report_date').order('report_date',{ascending:false}).limit(1).maybeSingle();
      if(e1)throw e1;
      dateStr=latest?latest.report_date:null;
    }
    if(!dateStr){
      wrap.innerHTML=crmDuDatePicker(null)+'<div class="card card-pad empty" style="padding:36px;text-align:center"><i class="fa-regular fa-chart-bar"></i><div>No CRM Updates recorded yet</div><p style="max-width:380px;margin:6px auto 0;color:var(--slate)">The daily-crm-updates task writes here every morning once it runs.</p></div>';
      return;
    }
    const {data,error}=await sb.schema('acc').from('crm_daily_updates').select('*').eq('report_date',dateStr).order('sort_order',{ascending:true});
    if(error)throw error;
    crmDuRender(dateStr,data||[]);
  }catch(e){
    wrap.innerHTML=crmDuDatePicker(CRM_DU_DATE)+'<div class="card card-pad empty" style="padding:32px"><i class="fa-solid fa-triangle-exclamation"></i><div>Could not load CRM Updates</div><p>'+esc((e&&e.message)||String(e))+'</p></div>';
  }
}
function crmDuDatePicker(dateStr){
  return '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px">'
    +'<label style="font-size:13px;color:var(--slate)">Report date</label>'
    +'<input type="date" class="sel" id="crmDuDate" value="'+esc(dateStr||'')+'" onchange="crmDuOnDateChange(this.value)" style="max-width:170px;height:38px">'
    +'<span style="font-size:12px;color:var(--slate)">Month = 1st of the month through this date &middot; Yesterday = this date only</span>'
    +'</div>';
}
function crmDuRender(dateStr,rows){
  const wrap=$('crmDuWrap'); if(!wrap)return;
  const props=rows.filter(function(r){return !r.is_total;});
  const total=rows.find(function(r){return r.is_total;});
  // Leads added 23 Nov 2026 (the CRM report now carries them); a day saved before then shows a dash
  const ov=function(o){ return o?o.month+' / '+o.yesterday:'—'; };   // no per-source split (12 Dec 2026)
  const ld=function(r){ return (r.month_leads==null&&r.yesterday_leads==null)?'—':((r.month_leads||0)+' / '+(r.yesterday_leads||0)); };
  const rowsHtml=props.map(function(r){
    return [r.property_label,ld(r),r.month_qualified+' / '+r.yesterday_qualified,r.month_visits+' / '+r.yesterday_visits,r.agent_month_visits+' / '+r.agent_yesterday_visits,ov(crmOtherVisits(r))];
  });
  if(total){
    rowsHtml.push(['<b>Total</b>','<b>'+ld(total)+'</b>','<b>'+total.month_qualified+' / '+total.yesterday_qualified+'</b>','<b>'+total.month_visits+' / '+total.yesterday_visits+'</b>','<b>'+total.agent_month_visits+' / '+total.agent_yesterday_visits+'</b>','<b>'+ov(crmOtherVisitsTotal(props))+'</b>']);
  }
  const tableHtml=rowsHtml.length
    ? mTable(['Property','Leads (Month / Yesterday)','Qualified (Month / Yesterday)','Site Visits (Month / Yesterday)','Agent Visits (Month / Yesterday)','Other Visits (Month / Yesterday)'],rowsHtml)
    : '<div class="card card-pad empty" style="padding:32px;text-align:center">No rows recorded for '+esc(fmtDate(dateStr))+'</div>';
  const runAt=props.length&&props[0].run_at?('<div style="font-size:12px;color:var(--slate);margin-top:10px">Last extracted '+esc(fmtDate(props[0].run_at))+'</div>'):'';
  const otNote=rowsHtml.length?'<div style="font-size:12px;color:var(--slate);margin-top:10px">Other Visits = Walk In, Reference, Leaflet, Event, Brochure and any other source that is in neither Site Visits nor Agent Visits.</div>':'';
  wrap.innerHTML=crmDuDatePicker(dateStr)+tableHtml+otNote+runAt;
}
window.crmDuOnDateChange=function(v){ CRM_DU_DATE=v||null; crmDuLoad(); };

