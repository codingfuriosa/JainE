/* ---------- Usability, tab 2: New Features ----------
   What has reached the business lately, and whether it stuck.

   A FEATURE IS "RELEASED" THE FIRST TIME SOMEBODY OUTSIDE SYSTEMS USES IT. Nobody presses a button
   to hand a feature over, so there is nothing to record; the first click by someone who is not us
   is the closest honest moment, and it is the one public.erp_feature_release keeps. The same row
   is what sends the Systems department its email, so the page and the alert can never disagree
   about what went out or when.

   WHY PEOPLE AND LAST SEVEN DAYS SIT BESIDE THE USE COUNT. Every feature's first week looks busy:
   it gets announced, people open it once, the number goes up. The question worth asking a
   fortnight later is whether anyone is still using it, and whether it reached further than the one
   person standing next to whoever built it. Ten uses by one person is a habit of one, not an
   adopted feature - so the count of PEOPLE is given equal weight to the count of uses, and
   "Died off" is called out as its own state rather than being left to look like low activity. */

const USBNF={days:30,rows:null,err:null,q:''};

/* "Died off" is not in USB_BANDS - that list describes how busy something is, and this describes
   something else: it was used after release and then stopped. Kept separate so neither meaning
   has to bend to fit the other. */
function usbNfBandStyle(b){
  if(b==='Died off') return {ink:'#b91c1c',bg:'#fee2e2'};
  return usbBandStyle(b);
}

async function usbNfLoad(){
  USBNF.rows=null; USBNF.err=null;
  try{
    const {data,error}=await sb.rpc('erp_new_features_report',{p_days:USBNF.days});
    if(error) throw error;
    USBNF.rows=data||[];
  }catch(e){
    USBNF.err=(e&&e.message)||String(e);
  }
}

function usbNfWhen(t){
  if(!t) return '—';
  try{ return new Date(t).toLocaleDateString('en-IN',{day:'2-digit',month:'short'}); }
  catch(e){ return '—'; }
}

async function usbNewFeaturesHtml(host){
  host.innerHTML='<div class="loader"><div class="spin"></div></div>';
  await usbNfLoad();
  if(USBNF.rows===null){
    host.innerHTML='<div class="card card-pad empty" style="padding:40px"><i class="fa-solid fa-lock"></i>'
      +'<div>'+esc(USBNF.err||'Could not load the new features')+'</div></div>';
    return;
  }
  const rows=USBNF.rows;
  const live=rows.filter(function(r){ return Number(r.uses_7d||0)>0; }).length;
  const died=rows.filter(function(r){ return Number(r.uses_since||0)>0 && Number(r.uses_7d||0)===0; }).length;
  const never=rows.filter(function(r){ return Number(r.uses_since||0)===0; }).length;
  const onePerson=rows.filter(function(r){ return Number(r.users_since||0)===1; }).length;

  const chip=function(d,label){
    return '<button class="btn btn-sm'+(USBNF.days===d?' btn-primary':'')+'" onclick="usbNfDays('+d+')">'+esc(label)+'</button>';
  };

  host.innerHTML=
     '<div class="card card-pad" style="background:#f0f9ff;border-color:#bae6fd;font-size:13.5px;margin-bottom:12px">'
      +'<i class="fa-solid fa-rocket" style="color:#0369a1"></i> Features that reached somebody outside Systems in this period. '
      +'Systems is emailed the moment each one does. '
      +'<b>'+rows.length+'</b> released · <b>'+live+'</b> still used this week · <b>'+died+'</b> died off · <b>'+onePerson+'</b> reached only one person.'
     +'</div>'
    +'<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">'
      +'<span style="font-size:12.5px;color:var(--slate)">Released in the last</span>'
      +chip(7,'7 days')+chip(30,'30 days')+chip(90,'90 days')+chip(365,'year')
      +'<input class="sel" id="usbNfQ" placeholder="Search a feature" value="'+esc(USBNF.q)+'" '
        +'oninput="USBNF.q=this.value;usbNfPaint()" style="flex:1 1 200px;max-width:280px;height:34px">'
      +'<span id="usbNfCount" style="font-size:12.5px;color:var(--slate);margin-left:auto"></span>'
    +'</div>'
    +'<div id="usbNfList"></div>';
  usbNfPaint();
}

window.usbNfDays=async function(d){
  USBNF.days=Number(d)||30;
  const host=$('usbNfBody'); if(host) await usbNewFeaturesHtml(host);
};

window.usbNfPaint=function(){
  const host=$('usbNfList'); if(!host||!USBNF.rows) return;
  const q=String(USBNF.q||'').trim().toLowerCase();
  const list=USBNF.rows.filter(function(r){
    if(!q) return true;
    return [r.feature,r.module_label,r.tab,r.first_user,r.feature_key]
      .some(function(x){ return String(x||'').toLowerCase().indexOf(q)!==-1; });
  });
  const c=$('usbNfCount'); if(c) c.textContent=list.length+' of '+USBNF.rows.length;

  if(!list.length){
    host.innerHTML='<div class="card card-pad empty">Nothing was released to anyone outside Systems in this period.</div>';
    return;
  }
  const rows=list.map(function(r){
    const st=usbNfBandStyle(r.band);
    const people=Number(r.users_since||0), uses=Number(r.uses_since||0);
    const p7=Number(r.users_7d||0), u7=Number(r.uses_7d||0);
    /* One person is the thing worth noticing, so it is said in words rather than left as a 1 in a
       column of numbers that all look alike. */
    const reach=people===0 ? '<span style="color:var(--slate)">nobody yet</span>'
      : people===1 ? '<b>1</b> <span style="color:#b45309">person only</span>'
      : '<b>'+people+'</b> people';
    return [
      '<b>'+esc(r.feature||r.feature_key)+'</b><div style="font-size:11.5px;color:var(--slate)">'
        +esc(r.module_label||'—')+' › '+esc(r.tab||'—')+'</div>',
      esc(usbNfWhen(r.released_at))+'<div style="font-size:11.5px;color:var(--slate)">'
        +esc(String(r.days_live||0))+' day'+(Number(r.days_live)===1?'':'s')+' live</div>',
      '<span style="font-size:12px">'+esc(r.first_user||'—')+'</span>'
        +(r.first_dept?'<div style="font-size:11.5px;color:var(--slate)">'+esc(r.first_dept)+'</div>':''),
      reach,
      String(uses),
      u7? ('<b>'+u7+'</b> use'+(u7===1?'':'s')+'<div style="font-size:11.5px;color:var(--slate)">by '+p7+'</div>')
        : '<span style="color:var(--slate)">none</span>',
      esc(usbNfWhen(r.last_used)),
      '<span class="pill" style="background:'+st.bg+';color:'+st.ink+'">'+esc(r.band||'—')+'</span>'
    ];
  });
  host.innerHTML=mTable(
    ['Feature','Released','First used by','Reached','Uses','Last 7 days','Last used','How it is going'], rows);
};
