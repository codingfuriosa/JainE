/* ============================ CP MONITORING — WHATSAPP MONITORING (4 Dec 2026) ============================
   Ayush: "CP Monitoring -> WhatsApp Monitoring ... Dashboard, Templates, Campaign Management, Inbox / Chatbox, Analytics and
   Reports, Settings" and then "Don't make the AI part, just make the interface right now".
   4 Dec 2026 PM redesign (Ayush: "The Interface is very bad fix it ... Report like that of WhatsApp Templates ... Inbox will be
   better ... Templates should be better ... the UI should be very easy for users to understand ... 20 Templates, sample numbers
   ... a new Tab named Buckets ... each CP in a Column ... dragged from one column to another"). "Campaigns" is now
   "Send & Schedule" (send a template to many CPs now, on a date, or repeating).
   Routes: cp_monitor/w/<tab>[/<id>]. Tabs: Dashboard, Inbox, Buckets, Send & Schedule, Templates, Reports, Settings.
   Data: schema wam (20261204203000; buckets + is_sample rows: 20261204202500, applied by cron 20:25 IST 4 Dec).
   CPs are the existing cpm.partners, read through wam.partner_list() / wam.bucket_board(); wam.contacts holds their numbers.
   Sending (live): edge function wam-send (replies, files, one-CP templates, Submit to Meta, status refresh), wam-dispatch
   (campaigns, cron every minute), wa-replies (CP messages, ticks, template approvals), wam-link (tracked website buttons).
   Sample rows (is_sample) are for the look only: their numbers have no consent, their campaigns are never active, and a
   sample template is never offered for sending. Settings > Sample data removes them. */
function wamLive(){ return !!(WAM&&WAM.settings&&WAM.settings.phone_number_id); }
async function wamCall(action,body){
  const {data:{session}}=await sb.auth.getSession();
  const r=await fetch(SUPABASE_URL+'/functions/v1/wam-send',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+((session&&session.access_token)||''),'apikey':SUPABASE_KEY},body:JSON.stringify(Object.assign({action},body||{}))});
  const o=await r.json().catch(()=>({error:'No answer from the server ('+r.status+')'}));
  if(!r.ok||o.error) throw new Error(o.error||('Failed ('+r.status+')'));
  return o;
}
const WAM_TABS=['Dashboard','Inbox','Buckets','Send & Schedule','Templates','Reports','Settings'];
const WAM_TIC=['fa-solid fa-gauge-high','fa-solid fa-inbox','fa-solid fa-table-columns','fa-solid fa-paper-plane','fa-regular fa-file-lines','fa-solid fa-chart-column','fa-solid fa-gear'];
const WT={dash:0,inbox:1,buck:2,send:3,tpl:4,rep:5,set:6};
const WAM_ST={ai_enabled:['AI Enabled','#7c3aed','#f5f3ff'],human_assigned:['Assigned','#0369a1','#f0f9ff'],human_active:['In progress','#15803d','#f0fdf4'],ai_paused:['AI Paused','#64748b','#f1f5f9'],escalation_pending:['Needs a senior','#b91c1c','#fef2f2']};
const WAM_FIELDS=[['cp_name','CP name'],['cp_firm','CP firm'],['person','Contact person'],['project','Project'],['custom','Fixed text']];
const WAM_FREQ=[['daily','Every day'],['weekly','Every week'],['fortnightly','Every 2 weeks'],['monthly','Every month'],['quarterly','Every 3 months']];
const WAM_C={sent:'#94a3b8',del:'#2563eb',read:'#16a34a',nd:'#dc2626',rep:'#f59e0b',click:'#7c3aed'};
let WAM=null, WAM_RT=null;
const W=()=>sb.schema('wam');
function wamE(s){ return esc(s==null?'':String(s)); }
function wamQ(s){ return wamE(s).replace(/'/g,"\\'"); }   // inside onclick='...'
function wamOnly(){ if(state.super) return false; const m=(state.roles&&state.roles.modules)||[]; return m.indexOf('cp_whatsapp')!==-1&&m.indexOf('cp_monitor')===-1; }
function wamAllowed(){ if(state.super) return true; const m=(state.roles&&state.roles.modules)||[]; return m.indexOf('cp_whatsapp')!==-1; }
function wamTime(d){ if(!d) return ''; const t=new Date(d), now=new Date();
  return t.toDateString()===now.toDateString()?t.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}):t.toLocaleDateString('en-IN',{day:'2-digit',month:'short'})+' '+t.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}); }
function wamAgo(d){ if(!d) return ''; const m=(Date.now()-new Date(d).getTime())/60000; if(m<1) return 'now'; if(m<60) return Math.round(m)+'m'; if(m<1440) return Math.round(m/60)+'h';
  const t=new Date(d); return m<10080?t.toLocaleDateString('en-IN',{weekday:'short'}):t.toLocaleDateString('en-IN',{day:'2-digit',month:'short'}); }
function wamPct(a,b){ return b?Math.round(a*1000/b)/10+'%':'—'; }
function wamN(n){ return Number(n||0).toLocaleString('en-IN'); }
async function wamAll(q){ const out=[]; for(let f=0;;f+=1000){ const r=await q().range(f,f+999); if(r.error) throw r.error; out.push.apply(out,r.data||[]); if(!r.data||r.data.length<1000) break; } return out; }
function wamMissing(e){ return /wam\.|schema|does not exist|relation|Could not find|not.*exposed/i.test(String((e&&e.message)||e)); }
const WAM_LOAD='<div class="loader"><div class="spin"></div></div>';
function wamHue(s){ let h=0; s=String(s||''); for(let i=0;i<s.length;i++) h=(h*31+s.charCodeAt(i))%360; return h; }
function wamAv(name,size){ const h=wamHue(name); return '<div class="wm-av" style="'+(size?'width:'+size+'px;height:'+size+'px;font-size:'+Math.round(size*.4)+'px;':'')+'background:hsl('+h+',70%,92%);color:hsl('+h+',55%,32%)">'+wamE(String(name||'?').trim().slice(0,1).toUpperCase())+'</div>'; }
function wamChip(m,k){ const s=m[k]||[k,'#64748b','#f1f5f9']; return '<span class="wam-chip" style="color:'+s[1]+';background:'+s[2]+'">'+wamE(s[0])+'</span>'; }
const WAM_SAMPLE='<span class="wm-smp" title="Sample data - for the look only">Sample</span>';

/* ---------------------------------------------------------------- load everything the tabs need (small tables) */
async function wamLoad(){
  const opt=async p=>{ try{ const r=await p; return r&&!r.error?r.data:null; }catch(_e){ return null; } };
  const [st,ct,gr,gm,tp,cp,cv,pl,bk,bd]=await Promise.all([
    W().from('settings').select('*').eq('id',1).maybeSingle(),
    wamAll(()=>W().from('contacts').select('*').order('id')),
    wamAll(()=>W().from('groups').select('*').order('name')),
    wamAll(()=>W().from('group_members').select('*').order('group_id')),
    wamAll(()=>W().from('templates').select('*').order('updated_at',{ascending:false})),
    wamAll(()=>W().from('campaigns').select('*').order('created_at',{ascending:false})),
    wamAll(()=>W().from('conversations').select('*').order('last_at',{ascending:false,nullsFirst:false})),
    W().rpc('partner_list'),
    opt(W().from('buckets').select('*').order('sort')),     // 4 Dec 2026: Buckets (tables made 20:25 IST 4 Dec)
    opt(W().rpc('bucket_board'))]);
  if(st.error) throw st.error; if(pl.error) throw pl.error;
  const partners={}; (pl.data||[]).forEach(p=>partners[p.id]=p);
  WAM={settings:st.data||{id:1},contacts:ct,groups:gr,members:gm,templates:tp,campaigns:cp,convs:cv,partners,buckets:bk,board:bd,
       msgs:{},open:null,q:'',iflt:'all',bq:'',tf:{q:'',st:'all'},cf:'all',rr:{q:'30',from:'',to:'',day:null,view:0},days:30,set:0,turl:{}};
  await wamTplUrls();
}
function wamHasSamples(){ return !!WAM&&(WAM.templates.some(t=>t.is_sample)||WAM.contacts.some(c=>c.is_sample)); }
function wamContact(id){ return WAM.contacts.find(c=>c.id===id); }
function wamFirm(c){ if(!c) return ''; const p=WAM.partners[c.partner_id]; if(p) return p.firm&&p.firm!==p.name?p.firm:''; const n=String(c.notes||''); return /^Sample · /.test(n)?n.slice(9):''; }
function wamCpName(c){ if(!c) return 'Unknown'; const p=WAM.partners[c.partner_id]; if(p) return p.name||p.firm; const f=wamFirm(c); return f||c.person||('+'+c.wa_number); }
function wamEligible(c){ return c&&c.consent&&!c.opted_out_at&&!c.is_sample; }
function wamNum(n){ n=String(n||''); return n.length===12&&n.slice(0,2)==='91'?'+91 '+n.slice(2,7)+' '+n.slice(7):'+'+n; }
function wamWaiting(c){ return c.unread>0||(c.last_in_at&&(!c.last_at||c.last_in_at>=c.last_at)); }
// template header picture: 'asset:<path>' = a file in JainE itself (sample templates), else a signed link to wam-media
async function wamTplUrls(){ const need=WAM.templates.filter(t=>t.header_type==='image'&&t.header_media&&!/^asset:/.test(t.header_media)&&!WAM.turl[t.id]);
  if(!need.length) return; try{ const r=await sb.storage.from('wam-media').createSignedUrls(need.map(t=>t.header_media),3600); (r.data||[]).forEach((x,i)=>{ if(x&&x.signedUrl) WAM.turl[need[i].id]=x.signedUrl; }); }catch(_e){} }
function wamTplImg(t){ if(!t||t.header_type!=='image'||!t.header_media) return ''; return /^asset:/.test(t.header_media)?t.header_media.slice(6):(WAM.turl[t.id]||''); }
function wamFmt(text,vars){
  return wamE(text||'').replace(/\{\{(\d+)\}\}/g,(m,n)=>{ const v=(vars||[]).find(x=>x.n===+n); return '<b class="wm-var">'+wamE((v&&v.sample)||wamSampleFor(v&&v.field))+'</b>'; })
    .replace(/\*([^*\n]+)\*/g,'<b>$1</b>').replace(/(^|\s)_([^_\n]+)_/g,'$1<i>$2</i>').replace(/~([^~\n]+)~/g,'<s>$1</s>').replace(/\n/g,'<br>'); }
function wamSampleFor(f){ return {cp_name:'Rahul Realty',cp_firm:'Rahul Realty LLP',person:'Rahul',project:'Dream Gurukul',custom:'…'}[f]||'…'; }
// a WhatsApp bubble of a template (cards, editor preview, send forms)
function wamBubble(t,o){ o=o||{}; const ht=t.header_type, img=o.img!==undefined?o.img:wamTplImg(t);
  const head=ht==='text'?'<div class="ph-ht">'+wamE(t.header_text||'')+'</div>':ht==='image'?(img?'<img src="'+wamE(img)+'" alt="">':'<div class="ph-media"><i class="fa-regular fa-image"></i></div>')
    :ht==='video'?'<div class="ph-media vid"><i class="fa-solid fa-play"></i></div>':ht==='document'?'<div class="ph-doc"><i class="fa-solid fa-file-pdf"></i> '+wamE(t.header_media_name||'Document.pdf')+'</div>':'';
  return '<div class="ph-b">'+head+'<div class="ph-tx">'+(wamFmt(t.body,t.variables)||'<span style="color:#94a3b8">Your message…</span>')+'</div>'+(t.footer?'<div class="ph-ft">'+wamE(t.footer)+'</div>':'')
    +'<div class="ph-tm">'+(o.time||'11:00')+'</div></div>'+(t.buttons||[]).map(x=>'<div class="ph-btn"><i class="fa-solid fa-'+(x.type==='url'?'arrow-up-right-from-square':x.type==='phone'?'phone':'reply')+'"></i> '+wamE(x.text||'Button')+'</div>').join(''); }
function wamThumb(t,size){ const s=size||40, img=wamTplImg(t);
  if(img) return '<img class="wm-th" style="width:'+s+'px;height:'+s+'px" src="'+wamE(img)+'" alt="">';
  const ic={video:'fa-solid fa-video',document:'fa-solid fa-file-pdf',text:'fa-solid fa-heading',image:'fa-regular fa-image'}[t&&t.header_type]||'fa-regular fa-message';
  return '<div class="wm-th ic" style="width:'+s+'px;height:'+s+'px"><i class="'+ic+'"></i></div>'; }
// out-message figures, the way WhatsApp Templates counts them: sent = every attempt, not delivered = sent - delivered
function wamStats(L){ const sent=L.filter(m=>m.status!=='queued').length, del=L.filter(m=>m.delivered_at||m.status==='delivered'||m.status==='read').length,
  read=L.filter(m=>m.read_at||m.status==='read').length; return {sent,del,read,nd:Math.max(0,sent-del),click:L.filter(m=>m.clicked_at).length,rep:L.filter(m=>m.replied_at).length,fail:L.filter(m=>m.status==='failed').length}; }
function wamStatCards(S){ const c=(col,l,v,s,t)=>'<div class="wm-stat"'+(t?' title="'+wamE(t)+'"':'')+'><div class="l"><i style="background:'+col+'"></i>'+l+'</div><div class="v">'+wamN(v)+'</div><div class="s">'+(s||'&nbsp;')+'</div></div>';
  return '<div class="wm-stats">'+c(WAM_C.sent,'Sent',S.sent,'','Every message JainE tried to send')+c(WAM_C.del,'Delivered',S.del,S.sent?wamPct(S.del,S.sent)+' of sent':'')
    +c(WAM_C.read,'Read',S.read,S.del?wamPct(S.read,S.del)+' of delivered':'')+c(WAM_C.nd,'Not delivered',S.nd,S.sent?wamPct(S.nd,S.sent)+' of sent':'')
    +c(WAM_C.rep,'Replied',S.rep,S.read?wamPct(S.rep,S.read)+' of read':'')+c(WAM_C.click,'Clicked',S.click,S.read?wamPct(S.click,S.read)+' of read':'','Website buttons, tracked by JainE')+'</div>'; }

/* ---------------------------------------------------------------- page */
async function wamView(v,seg){
  if(!wamAllowed()){ v.innerHTML=cpmHead('WhatsApp Monitoring',!wamOnly())+'<div class="card card-pad">You do not have access to WhatsApp Monitoring. Ask the administrator for "CP Monitoring: WhatsApp Monitoring" in Security.</div>'; return; }
  const ti=Math.min(WAM_TABS.length-1,Math.max(0,parseInt(seg[1])||0));
  setCrumb(['Sales','CP Monitoring','WhatsApp Monitoring',WAM_TABS[ti]]);
  const mk=()=>{ const un=WAM?WAM.convs.filter(c=>!c.is_sample||true).filter(wamWaiting).length:0;
    return WAM_CSS+cpmHead('WhatsApp Monitoring',!wamOnly())+wamBanner()+'<div class="tabs wm-tabs">'+WAM_TABS.map((t,i)=>'<div class="tab '+(i===ti?'active':'')+'" onclick="navTo(\'cp_monitor/w/'+i+'\')"><i class="'+WAM_TIC[i]+'"></i> '+esc(t)+(i===WT.inbox&&un?' <b class="wm-tb">'+un+'</b>':'')+'</div>').join('')+'</div>'; };
  let head=mk();
  try{
    if(!WAM){ v.innerHTML=head+WAM_LOAD; await wamLoad(); if(PAGE!=='cp_monitor') return; }
    head=mk(); v.innerHTML=head+'<div id="wamBody"></div>';
    wamRt();
    await [wamDash,wamInbox,wamBuckets,wamCampaigns,wamTemplates,wamReports,wamSettings][ti]($('wamBody'),seg.slice(2));
  }catch(e){
    v.innerHTML=head+(wamMissing(e)
      ?'<div class="card card-pad" style="margin-top:14px;color:var(--slate)"><i class="fa-solid fa-moon"></i> WhatsApp Monitoring is being set up tonight - it opens here after that.</div>'
      :'<div class="card card-pad" style="margin-top:14px;color:#b91c1c">Could not load: '+wamE(e.message||e)+'</div>');
  }
}
function wamBanner(){
  const s=WAM&&WAM.settings||{};
  const live=!!s.phone_number_id;
  return '<div class="wm-ban'+(live?'':' off')+'"><i class="fa-brands fa-whatsapp"></i><b>'+(s.display_number?wamE((s.display_name||'')+' · '+s.display_number):'No number chosen yet')+'</b>'
    +'<span class="wm-live"><i></i>'+(live?'Connected':'Not connected')+'</span>'
    +(wamHasSamples()?'<span class="wm-smpban"><i class="fa-solid fa-flask"></i> Sample data is showing - <a onclick="WAM.set=4;navTo(\'cp_monitor/w/'+WT.set+'\')">remove it</a></span>':'')+'</div>';
}
window.wamReload=function(){ WAM=null; renderPage(); };
function wamRt(){
  if(WAM_RT||!sb.channel) return;
  try{ WAM_RT=sb.channel('wam-live')
      .on('postgres_changes',{event:'*',schema:'wam',table:'messages'},function(p){ wamOnLive('m',p); })
      .on('postgres_changes',{event:'*',schema:'wam',table:'conversations'},function(p){ wamOnLive('c',p); })
      .subscribe(); }catch(_e){}
}
function wamOnLive(kind,p){
  if(!WAM) return; const r=p.new||{};
  if(kind==='c'){ const i=WAM.convs.findIndex(c=>c.id===r.id); if(i>=0) WAM.convs[i]=r; else if(r.id) WAM.convs.unshift(r);
    WAM.convs.sort((a,b)=>String(b.last_at||'').localeCompare(String(a.last_at||'')));
    // someone new wrote to the number: their contact row was just made by the webhook
    if(r.contact_id&&!wamContact(r.contact_id)){ W().from('contacts').select('*').eq('id',r.contact_id).maybeSingle().then(x=>{ if(x.data){ WAM.contacts.push(x.data); if($('wamInbox')) wamInboxPaint(); } }); } }
  if(kind==='m'&&r.conversation_id&&WAM.msgs[r.conversation_id]){ const a=WAM.msgs[r.conversation_id], i=a.findIndex(x=>x.id===r.id); if(i>=0) a[i]=r; else a.push(r); }
  if(PAGE==='cp_monitor'&&$('wamInbox')) wamInboxPaint();
}

/* ---------------------------------------------------------------- shared modal */
function wamModal(title,html,w,sub){ wamModalClose(); const d=document.createElement('div'); d.id='wamModal'; d.className='wam-mod';
  d.innerHTML='<div class="wam-mbox" style="max-width:'+(w||560)+'px"><div class="wam-mh"><div><b>'+wamE(title)+'</b>'+(sub?'<div class="wam-sub">'+sub+'</div>':'')+'</div><button onclick="wamModalClose()"><i class="fa-solid fa-xmark"></i></button></div><div class="wam-mb">'+html+'</div></div>';
  d.addEventListener('mousedown',e=>{ if(e.target===d) wamModalClose(); }); document.body.appendChild(d); }
window.wamModalClose=function(){ const d=$('wamModal'); if(d) d.remove(); };
function wamVal(id){ const e=$(id); return e?String(e.value||'').trim():''; }

/* ================================================================ DASHBOARD */
async function wamDash(b){
  const days=WAM.days, since=days?new Date(Date.now()-days*864e5).toISOString():'1970-01-01';
  b.innerHTML=WAM_LOAD;
  const m=await wamAll(()=>W().from('messages').select('id,contact_id,direction,sender_kind,status,template_id,campaign_id,created_at,delivered_at,read_at,clicked_at,replied_at').gte('created_at',since).order('id'));
  const out=m.filter(x=>x.direction==='out'), inn=m.filter(x=>x.direction==='in'), S=wamStats(out);
  const wait=WAM.convs.filter(wamWaiting).slice(0,7);
  const soon=WAM.campaigns.filter(c=>c.status==='active'&&c.next_run_at).sort((a,c)=>String(a.next_run_at).localeCompare(String(c.next_run_at))).slice(0,5);
  const byT={}; out.forEach(x=>{ if(x.template_id) (byT[x.template_id]=byT[x.template_id]||[]).push(x); });
  const top=Object.keys(byT).map(id=>({t:WAM.templates.find(t=>t.id===+id),s:wamStats(byT[id])})).filter(x=>x.t).sort((a,c)=>c.s.sent-a.s.sent).slice(0,5);
  const card=(t,ic,body,act)=>'<div class="wm-box"><div class="wm-bh"><i class="'+ic+'"></i> '+t+(act||'')+'</div>'+body+'</div>';
  const B=WAM.buckets&&WAM.board?WAM.buckets.map(k=>({k,n:WAM.board.filter(r=>r.bucket_id===k.id).length})):null, bmax=B?Math.max.apply(null,B.map(x=>x.n).concat([1])):1;
  b.innerHTML='<div class="wm-bar"><div class="wm-seg">'+[[1,'Today'],[7,'7 days'],[30,'30 days'],[90,'90 days'],[0,'All time']].map(x=>'<button class="'+(days===x[0]?'on':'')+'" onclick="WAM.days='+x[0]+';wamDash($(\'wamBody\'))">'+x[1]+'</button>').join('')+'</div>'
    +'<span class="cpm-sp"></span><span class="wam-sub">'+wamN(WAM.contacts.filter(c=>!c.is_sample).length)+' CP numbers · '+wamN(WAM.contacts.filter(wamEligible).length)+' can be messaged</span></div>'
    +wamStatCards(S)
    +'<div class="wm-grid2">'
    +card('Waiting for a reply','fa-regular fa-comments',wait.length?wait.map(c=>{ const ct=wamContact(c.contact_id); return '<div class="wm-li" onclick="navTo(\'cp_monitor/w/1/'+c.id+'\')">'+wamAv(wamCpName(ct),34)+'<div class="t"><b>'+wamE(wamCpName(ct))+(c.is_sample?' '+WAM_SAMPLE:'')+'</b><span>'+wamE(c.last_text||'')+'</span></div><em>'+wamE(wamAgo(c.last_in_at||c.last_at))+'</em>'+(c.unread?'<i class="wm-un">'+c.unread+'</i>':'')+'</div>'; }).join('')
        :'<div class="wm-empty"><i class="fa-regular fa-circle-check"></i> Every CP message has a reply</div>','<a class="wm-more" onclick="WAM.iflt=\'reply\';navTo(\'cp_monitor/w/1\')">Open Inbox</a>')
    +'<div>'+card('Coming up','fa-regular fa-clock',soon.length?soon.map(c=>{ const t=WAM.templates.find(x=>x.id===c.template_id); return '<div class="wm-li" onclick="navTo(\'cp_monitor/w/'+WT.send+'/'+c.id+'\')">'+wamThumb(t,34)+'<div class="t"><b>'+wamE(c.name)+'</b><span>'+wamE(wamWhen(c))+'</span></div><em>'+wamE(wamTime(c.next_run_at))+'</em></div>'; }).join('')
        :'<div class="wm-empty">Nothing scheduled. <a onclick="navTo(\'cp_monitor/w/'+WT.send+'\')">Send or schedule a template</a></div>')
    +(B?card('CP buckets','fa-solid fa-table-columns',B.map(x=>'<div class="wm-bk" onclick="navTo(\'cp_monitor/w/'+WT.buck+'\')"><span>'+wamE(x.k.name)+'</span><div><i style="width:'+Math.max(4,x.n/bmax*100)+'%;background:'+wamE(x.k.color)+'"></i></div><b>'+x.n+'</b></div>').join(''),'<a class="wm-more" onclick="navTo(\'cp_monitor/w/'+WT.buck+'\')">Open Buckets</a>'):'')+'</div>'
    +'</div>'
    +card('Templates used most','fa-regular fa-file-lines',top.length?'<div class="cpm-tw" style="border:0"><table class="cpm-t"><thead><tr><th>Template</th><th class="n">Sent</th><th class="n">Read</th><th class="n">Clicked</th><th class="n">Replied</th></tr></thead><tbody>'
        +top.map(x=>'<tr style="cursor:pointer" onclick="navTo(\'cp_monitor/w/'+WT.tpl+'/'+x.t.id+'\')"><td><div class="wm-tn">'+wamThumb(x.t,30)+'<b>'+wamE(x.t.name)+'</b></div></td><td class="n">'+wamN(x.s.sent)+'</td><td class="n">'+wamPct(x.s.read,x.s.del)+'</td><td class="n">'+wamPct(x.s.click,x.s.read)+'</td><td class="n">'+wamPct(x.s.rep,x.s.read)+'</td></tr>').join('')+'</tbody></table></div>'
        :'<div class="wm-empty">No template sent in this period</div>','<a class="wm-more" onclick="navTo(\'cp_monitor/w/'+WT.rep+'\')">Full report</a>')
    +'<div class="wam-note">'+wamN(inn.length)+' messages from CPs in this period, from '+new Set(inn.map(x=>x.contact_id)).size+' CPs. Every figure is counted by JainE from its own records.</div>';
}

/* ================================================================ INBOX */
const WAM_IF=[['all','All'],['reply','Waiting'],['unread','Unread'],['mine','Mine']];
async function wamInbox(b,seg){
  if(seg&&seg[0]) WAM.open=+seg[0];
  b.innerHTML='<div class="wm-inbox" id="wamInbox"><div class="wm-il"><div class="wm-ilh"><div class="cpm-search"><i class="fa-solid fa-magnifying-glass"></i><input id="wamQ" placeholder="Search CP, firm or number" value="'+wamE(WAM.q)+'" oninput="WAM.q=this.value;wamInboxPaint()"></div>'
    +'<button class="wm-ib" title="Start a conversation" onclick="wamNewChat()"><i class="fa-solid fa-pen-to-square"></i></button></div><div class="wm-chips" id="wamIf"></div><div id="wamList"></div></div>'
    +'<div class="wm-ic" id="wamChat"></div><div class="wm-id" id="wamInfo"></div></div>';
  await wamInboxPaint(true);
}
async function wamInboxPaint(fetch){
  const L=$('wamList'); if(!L) return;
  const q=WAM.q.toLowerCase();
  const all=WAM.convs.map(c=>({c,ct:wamContact(c.contact_id)})).filter(x=>x.ct);
  const fl=x=>WAM.iflt==='reply'?wamWaiting(x.c):WAM.iflt==='unread'?x.c.unread>0:WAM.iflt==='mine'?x.c.assigned_to===state.email:true;
  $('wamIf').innerHTML=WAM_IF.map(f=>{ const n=all.filter(x=>f[0]==='all'||(f[0]==='reply'?wamWaiting(x.c):f[0]==='unread'?x.c.unread>0:x.c.assigned_to===state.email)).length;
    return '<button class="'+(WAM.iflt===f[0]?'on':'')+'" onclick="WAM.iflt=\''+f[0]+'\';wamInboxPaint()">'+f[1]+(n&&f[0]!=='all'?' <b>'+n+'</b>':'')+'</button>'; }).join('');
  const rows=all.filter(fl).filter(x=>!q||(wamCpName(x.ct)+' '+(x.ct.person||'')+' '+x.ct.wa_number+' '+wamFirm(x.ct)).toLowerCase().includes(q));
  L.innerHTML=rows.length?rows.map(x=>{ const w=wamWaiting(x.c);
    return '<div class="wm-ci'+(WAM.open===x.c.id?' on':'')+'" onclick="wamOpen('+x.c.id+')">'+wamAv(wamCpName(x.ct),42)+'<div class="wm-cm"><div class="t"><b>'+wamE(wamCpName(x.ct))+'</b><span class="'+(x.c.unread?'g':'')+'">'+wamE(wamAgo(x.c.last_at))+'</span></div>'
      +'<div class="t"><em>'+(x.c.last_at&&x.c.last_in_at&&x.c.last_at>x.c.last_in_at?'<i class="fa-solid fa-check-double" style="color:#53bdeb;font-size:10px"></i> ':'')+wamE(x.c.last_text||'No messages yet')+'</em>'+(x.c.unread?'<i class="wm-un">'+x.c.unread+'</i>':w?'<i class="wm-dot" title="Waiting for a reply"></i>':'')+'</div>'
      +'<div class="t2">'+(x.ct.person&&x.ct.person!==wamCpName(x.ct)?'<span>'+wamE(x.ct.person)+'</span>':'')+(x.c.status==='escalation_pending'?wamChip(WAM_ST,x.c.status):'')+(x.c.is_sample?WAM_SAMPLE:'')+'</div></div></div>'; }).join('')
    :'<div class="wm-empty">'+(WAM.convs.length?'No conversation here':'No conversations yet.<br>They start when a CP writes to the number, or when you send them a template.')+'</div>';
  if(WAM.open) await wamChatPaint(fetch);
  else { $('wamChat').innerHTML='<div class="wm-blank"><i class="fa-brands fa-whatsapp"></i><b>Choose a conversation</b><span>CP replies arrive here live. Reply within 24 hours of their last message; after that, send an approved template.</span></div>'; $('wamInfo').innerHTML=''; }
}
window.wamOpen=async function(id){ WAM.open=id; history.replaceState(null,'','#cp_monitor/w/1/'+id);
  const c=WAM.convs.find(x=>x.id===id); if(c&&c.unread){ c.unread=0; W().from('conversations').update({unread:0}).eq('id',id).then(()=>{}); }
  await wamInboxPaint(true); };
function wamDay(d){ const t=new Date(d), n=new Date(), y=new Date(Date.now()-864e5); return t.toDateString()===n.toDateString()?'Today':t.toDateString()===y.toDateString()?'Yesterday':t.toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric'}); }
async function wamChatPaint(fetch){
  const C=$('wamChat'), c=WAM.convs.find(x=>x.id===WAM.open); if(!C) return;
  if(!c){ C.innerHTML='<div class="wm-blank">Conversation not found</div>'; return; }
  const ct=wamContact(c.contact_id);
  if(fetch||!WAM.msgs[c.id]){ const [m,n]=await Promise.all([wamAll(()=>W().from('messages').select('*').eq('conversation_id',c.id).order('created_at')),W().from('notes').select('*').eq('conversation_id',c.id).order('at')]);
    WAM.msgs[c.id]=m; WAM.notes=n.data||[]; }
  const msgs=WAM.msgs[c.id]||[], open24=c.last_in_at&&(Date.now()-new Date(c.last_in_at).getTime())<24*3600e3;
  const tick=m=>m.direction!=='out'?'':m.status==='read'?'<i class="fa-solid fa-check-double" style="color:#53bdeb"></i>':m.status==='delivered'?'<i class="fa-solid fa-check-double"></i>':m.status==='sent'?'<i class="fa-solid fa-check"></i>':m.status==='failed'?'<i class="fa-solid fa-circle-exclamation" style="color:#dc2626" title="'+wamE(m.error||'Failed')+'"></i>':'<i class="fa-regular fa-clock"></i>';
  const who=m=>m.direction==='in'?'':m.sender_kind==='campaign'?'Scheduled send':m.sender_kind==='system'?'System':m.sender_kind==='ai'?'AI':(m.sent_by||'').split('@')[0];
  let lastDay='';
  const body=msgs.map(m=>{ const d=wamDay(m.created_at), sep=d!==lastDay?'<div class="wm-dsep"><span>'+d+'</span></div>':''; lastDay=d;
    const t=m.template_id?WAM.templates.find(x=>x.id===m.template_id):null, img=t?wamTplImg(t):'';
    return sep+'<div class="wam-b '+(m.direction==='in'?'in':'out')+'">'+(t?'<div class="wm-tt"><i class="fa-regular fa-file-lines"></i> Template · '+wamE(t.name)+'</div>':'')
      +(img?'<img class="wm-bimg" src="'+wamE(img)+'" alt="">':'')
      +(m.media_name&&!img?'<a class="wam-file" onclick="wamMedia(\''+wamQ(m.media_path||'')+'\')"><i class="fa-solid fa-paperclip"></i> '+wamE(m.media_name)+'</a>':'')
      +(m.body?'<div class="tx">'+wamFmt(m.body)+'</div>':'')
      +'<div class="mt">'+(who(m)?'<span>'+wamE(who(m))+'</span>':'')+wamE(new Date(m.created_at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}))+' '+tick(m)+'</div></div>'; }).join('');
  C.innerHTML='<div class="wm-chh">'+wamAv(wamCpName(ct),38)+'<div style="flex:1;min-width:0"><b>'+wamE(wamCpName(ct))+'</b><div class="wam-sub">'+wamE(wamNum(ct&&ct.wa_number))+(ct&&ct.person&&ct.person!==wamCpName(ct)?' · '+wamE(ct.person):'')+'</div></div>'
    +'<button class="cpm-btn" onclick="wamSendTemplate('+c.id+')"'+(c.is_sample?' disabled':'')+'><i class="fa-regular fa-file-lines"></i> Send template</button></div>'
    +'<div class="wam-msgs" id="wamMsgs">'+(msgs.length?body:'<div class="wm-empty" style="margin:auto">No messages yet. Start with an approved template.</div>')+'</div>'
    +(c.is_sample?'<div class="wm-win smp"><i class="fa-solid fa-flask"></i> Sample conversation - replies cannot be sent</div>'
      :'<div class="wm-win'+(open24?'':' shut')+'">'+(open24?'<i class="fa-solid fa-circle"></i> You can reply until '+wamE(wamTime(new Date(new Date(c.last_in_at).getTime()+24*3600e3))):'<i class="fa-solid fa-lock"></i> The CP has not written in the last 24 hours - WhatsApp allows only an approved template now')+'</div>'
      +'<div class="wam-rep">'+(open24
        ?'<label class="wm-ib" title="Attach a photo, video or PDF"><i class="fa-solid fa-paperclip"></i><input type="file" id="wamFile" hidden onchange="wamFilePicked()"></label><textarea id="wamTxt" rows="1" placeholder="Type a reply - Enter to send, Shift+Enter for a new line" oninput="this.style.height=\'auto\';this.style.height=Math.min(120,this.scrollHeight)+\'px\'" onkeydown="if(event.key===\'Enter\'&&!event.shiftKey){event.preventDefault();wamSend('+c.id+')}"></textarea><button class="wam-send" onclick="wamSend('+c.id+')" title="Send"><i class="fa-solid fa-paper-plane"></i></button>'
        :'<button class="cpm-btn wam-pri" style="flex:1;justify-content:center;height:42px" onclick="wamSendTemplate('+c.id+')"><i class="fa-regular fa-file-lines"></i> Choose a template to send</button>')+'</div><div id="wamPicked" class="wam-sub" style="padding:0 14px 8px"></div>');
  const M=$('wamMsgs'); if(M) M.scrollTop=M.scrollHeight;
  wamInfoPaint(c,ct);
}
// right panel: who the CP is, their bucket, status, owner and team notes
function wamInfoPaint(c,ct){
  const I=$('wamInfo'); if(!I) return; const p=WAM.partners[ct&&ct.partner_id]||null;
  const br=WAM.board?WAM.board.find(r=>p?r.partner_id===p.id:r.contact_id===(ct&&ct.id)):null;
  const row=(l,v)=>'<div class="wm-kv"><span>'+l+'</span><div>'+v+'</div></div>';
  I.innerHTML='<div class="wm-idh">'+wamAv(wamCpName(ct),64)+'<b>'+wamE(wamCpName(ct))+'</b><span>'+wamE(wamFirm(ct)||(p?'CP ID '+p.id:''))+'</span>'+(c.is_sample?WAM_SAMPLE:'')+'</div>'
    +'<div class="wm-sec">'+row('WhatsApp',wamE(wamNum(ct&&ct.wa_number)))+row('Person',wamE((ct&&ct.person)||'—'))
    +row('Messages',ct&&ct.opted_out_at?'<span style="color:#b91c1c">Opted out</span>':ct&&ct.consent?'<span style="color:#15803d">Agreed</span>':'<span style="color:#b45309">No consent yet</span>')
    +(br?row('Bookings',br.bookings?'<b>'+br.bookings+'</b>'+(br.last_booking?' · last '+wamE(fmtDateShort(br.last_booking)):''):'—'):'')
    +(br&&br.projects&&br.projects.length?row('Projects',br.projects.map(x=>'<span class="wm-tag">'+wamE(x)+'</span>').join(' ')):'')+'</div>'
    +(WAM.buckets&&br?'<div class="wm-sec"><label class="wam-l" style="margin-top:0">Bucket</label><select class="wam-in" onchange="wamMove('+(br.partner_id||'null')+','+(br.contact_id||'null')+',+this.value)">'+(br.bucket_id?'':'<option value="">Not placed</option>')+WAM.buckets.map(k=>'<option value="'+k.id+'"'+(k.id===br.bucket_id?' selected':'')+'>'+wamE(k.name)+'</option>').join('')+'</select></div>':'')
    +'<div class="wm-sec"><label class="wam-l" style="margin-top:0">Status</label><select class="wam-in" onchange="wamConvSet('+c.id+',{status:this.value})">'+Object.keys(WAM_ST).filter(k=>k!=='ai_enabled'&&k!=='ai_paused'||k===c.status).map(k=>'<option value="'+k+'"'+(k===c.status?' selected':'')+'>'+WAM_ST[k][0]+'</option>').join('')+'</select>'
    +'<label class="wam-l">Handled by</label><button class="wam-in wm-sel" onclick="wamAssign('+c.id+',this)"><span>'+wamE(c.assigned_to?c.assigned_to.split('@')[0]:'Nobody yet')+'</span><i class="fa-solid fa-chevron-down"></i></button></div>'
    +'<div class="wm-sec"><label class="wam-l" style="margin-top:0">Team notes <span>not sent to the CP</span></label>'+(WAM.notes||[]).map(n=>'<div class="wam-nt"><div>'+wamE(n.body)+'</div><span>'+wamE((n.by||'').split('@')[0])+' · '+wamE(wamTime(n.at))+'</span></div>').join('')
    +'<textarea id="wamNote" class="wam-in" rows="2" placeholder="Add a note for the team"></textarea><button class="cpm-btn" style="margin-top:6px;width:100%;justify-content:center" onclick="wamNoteAdd('+c.id+')">Add note</button></div>';
}
window.wamFilePicked=function(){ const f=$('wamFile').files[0]; $('wamPicked').textContent=f?('Attached: '+f.name):''; };
window.wamConvSet=async function(id,patch){ const r=await W().from('conversations').update(patch).eq('id',id); if(r.error){ toast(r.error.message,'err'); return; }
  Object.assign(WAM.convs.find(x=>x.id===id)||{},patch); toast('Saved','ok'); wamInboxPaint(); };
window.wamAssign=function(id,btn){ cpmPopShow(btn,'<div class="cpm-ph">Who handles this CP?</div><div class="cpm-po" onclick="cpmPopClose();wamConvSet('+id+',{assigned_to:state.email,status:\'human_assigned\'})">Me ('+wamE(state.email)+')</div>'
  +'<div style="padding:6px"><input class="cpm-pq" id="wamAsg" placeholder="Someone else: their JainE email"><button class="cpm-btn" style="width:100%;justify-content:center" onclick="const v=wamVal(\'wamAsg\');if(v){cpmPopClose();wamConvSet('+id+',{assigned_to:v.toLowerCase(),status:\'human_assigned\'})}">Assign</button></div>'
  +'<div class="cpm-po" onclick="cpmPopClose();wamConvSet('+id+',{assigned_to:null})">Nobody</div>',280); };
window.wamNoteAdd=async function(id){ const t=wamVal('wamNote'); if(!t) return; const r=await W().from('notes').insert({conversation_id:id,body:t}).select().single(); if(r.error){ toast(r.error.message,'err'); return; }
  (WAM.notes=WAM.notes||[]).push(r.data); wamChatPaint(); };
window.wamSend=async function(id){
  const t=wamVal('wamTxt'), f=$('wamFile')&&$('wamFile').files[0]; if(!t&&!f) return;
  if(!wamLive()){ toast('Choose the WhatsApp number in Settings first','warn'); return; }
  if(f&&f.size>100*1048576){ toast('Files up to 100 MB','warn'); return; }
  const btn=document.querySelector('.wam-send'); if(btn) btn.disabled=true;
  try{
    let media_path=null, media_name=null;
    if(f){ media_name=f.name; media_path='out/'+new Date().toISOString().slice(0,10)+'/'+Date.now()+'-'+f.name.replace(/[^\w.\-]+/g,'_');
      const up=await sb.storage.from('wam-media').upload(media_path,f,{upsert:false}); if(up.error) throw up.error; }
    const o=await wamCall('reply',{conversation_id:id,text:t,media_path,media_name});
    (WAM.msgs[id]=WAM.msgs[id]||[]).push(o.message);
    const c=WAM.convs.find(x=>x.id===id); if(c){ c.last_at=o.message.created_at; c.last_text=t||('['+(media_name||'file')+']'); c.unread=0; if(!c.assigned_to) c.assigned_to=state.email; }
    await wamInboxPaint();
  }catch(e){ toast(String(e.message||e),'err'); if(btn) btn.disabled=false; }
};
// an approved template to one CP (the only way to write first, or after the 24-hour window)
function wamSendable(){ return WAM.templates.filter(t=>t.status==='approved'&&!t.is_sample); }
window.wamSendTemplate=function(id){
  if(!wamLive()) return toast('Choose the WhatsApp number in Settings first','warn');
  const T=wamSendable();
  if(!T.length) return wamModal('Send a template','<div class="wam-note">No template is approved by Meta yet. Make one in Templates and submit it - approval usually takes minutes.</div><button class="cpm-btn" onclick="wamModalClose();navTo(\'cp_monitor/w/'+WT.tpl+'\')">Go to Templates</button>');
  window.WAM_STI=T[0].id;
  wamModal('Send a template','<div class="wm-pick">'+T.map(t=>'<div class="wm-pk'+(t.id===WAM_STI?' on':'')+'" data-t="'+t.id+'" onclick="WAM_STI='+t.id+';wamStVars()">'+wamThumb(t,36)+'<div><b>'+wamE(t.name)+'</b><span>'+wamE(String(t.body||'').replace(/\s+/g,' ').slice(0,70))+'</span></div></div>').join('')+'</div>'
    +'<div class="wm-pkr"><div class="wm-phone sm" id="wstP"></div><div id="wstV"></div><div class="wam-note">CP name, firm, person and project are filled in for this CP automatically.</div><button class="cpm-btn wam-pri" id="wstGo" style="margin-top:10px;width:100%;justify-content:center" onclick="wamStGo('+id+')"><i class="fa-solid fa-paper-plane"></i> Send</button></div>',860,'Only templates approved by Meta are listed');
  wamStVars();
};
window.wamStVars=function(){ const t=WAM.templates.find(x=>x.id===WAM_STI), V=$('wstV'); if(!V) return;
  document.querySelectorAll('.wm-pk').forEach(e=>e.classList.toggle('on',+e.dataset.t===WAM_STI));
  $('wstP').innerHTML=t?wamBubble(t):'';
  V.innerHTML=(t?(t.variables||[]).filter(v=>v.field==='custom'):[]).map(v=>'<label class="wam-l">Text for {{'+v.n+'}}</label><input class="wam-in wstC" data-n="'+v.n+'">').join(''); };
window.wamStGo=async function(id){ const tid=WAM_STI, vals={}; document.querySelectorAll('.wstC').forEach(i=>vals[i.dataset.n]=i.value.trim());
  if(Object.values(vals).some(v=>!v)) return toast('Fill the text for every field','warn');
  const b=$('wstGo'); if(b) b.disabled=true;
  try{ const o=await wamCall('template',{conversation_id:id,template_id:tid,var_values:vals}); (WAM.msgs[id]=WAM.msgs[id]||[]).push(o.message); wamModalClose(); toast('Sent','ok'); await wamInboxPaint(); }
  catch(e){ toast(String(e.message||e),'err'); if(b) b.disabled=false; } };
window.wamMedia=async function(path){ if(!path) return; const r=await sb.storage.from('wam-media').createSignedUrl(path,300); if(r.error){ toast(r.error.message,'err'); return; } window.open(r.data.signedUrl,'_blank'); };
window.wamNewChat=function(){
  const L=WAM.contacts.filter(wamEligible);
  wamModal('Start a conversation',L.length?'<div class="cpm-search" style="max-width:none;margin-bottom:8px"><i class="fa-solid fa-magnifying-glass"></i><input placeholder="Search CP" oninput="const q=this.value.toLowerCase();document.querySelectorAll(\'.wm-ncr\').forEach(e=>e.style.display=e.textContent.toLowerCase().includes(q)?\'\':\'none\')"></div>'
    +'<div class="wm-pick" style="max-height:340px">'+L.map(c=>'<div class="wm-pk wm-ncr" onclick="wamNewChatGo('+c.id+')">'+wamAv(wamCpName(c),34)+'<div><b>'+wamE(wamCpName(c))+'</b><span>'+wamE((c.person?c.person+' · ':'')+wamNum(c.wa_number))+'</span></div></div>').join('')+'</div>'
    +'<div class="wam-note">WhatsApp lets a business write first only with an approved template - you choose it next.</div>'
    :'<div class="wam-note">No CP number has agreed to messages yet. Add numbers in Settings > Contacts.</div><button class="cpm-btn" onclick="wamModalClose();WAM.set=1;navTo(\'cp_monitor/w/'+WT.set+'\')">Go to Contacts</button>',520);
};
window.wamNewChatGo=async function(cid){ let c=WAM.convs.find(x=>x.contact_id===cid);
  if(!c){ const r=await W().from('conversations').insert({contact_id:cid,assigned_to:state.email,status:'human_assigned'}).select().single(); if(r.error){ toast(r.error.message,'err'); return; } c=r.data; WAM.convs.unshift(c); }
  wamModalClose(); await wamOpen(c.id); wamSendTemplate(c.id); };

/* ================================================================ BUCKETS (4 Dec 2026) - each CP's stage, drag a card to move it */
async function wamBuckets(b){
  if(!WAM.buckets||!WAM.board){ b.innerHTML='<div class="card card-pad wm-empty" style="margin-top:14px"><i class="fa-solid fa-moon"></i> Buckets are set up tonight at 20:25 IST (no database changes in office hours). Every CP is placed in a column then, and can be dragged from there.</div>'; return; }
  const q=WAM.bq.toLowerCase(), cards=WAM.board.filter(r=>!q||(r.name+' '+(r.firm||'')+' '+(r.projects||[]).join(' ')).toLowerCase().includes(q));
  const cols=WAM.buckets.slice(); if(cards.some(r=>!r.bucket_id)) cols.unshift({id:0,name:'Not placed yet',about:'Drag each CP to its column',color:'#94a3b8'});
  const key=r=>r.partner_id?'p'+r.partner_id:'c'+r.contact_id;
  b.innerHTML='<div class="wm-bar"><div class="cpm-search"><i class="fa-solid fa-magnifying-glass"></i><input placeholder="Search CP or project" value="'+wamE(WAM.bq)+'" oninput="WAM.bq=this.value;wamBuckets($(\'wamBody\'));const i=document.querySelector(\'#wamBody .cpm-search input\');i.focus();i.setSelectionRange(i.value.length,i.value.length)"></div>'
    +'<span class="cpm-sp"></span><span class="wam-sub"><i class="fa-regular fa-hand"></i> Drag a CP card to another column to move it. Every move is saved with who moved it.</span></div>'
    +'<div class="wm-board">'+cols.map(k=>{ const L=cards.filter(r=>(r.bucket_id||0)===k.id).sort((a,c)=>(c.bookings||0)-(a.bookings||0)||String(a.name).localeCompare(String(c.name)));
      return '<div class="wm-col" data-b="'+k.id+'" ondragover="wamDragOver(event)" ondragleave="this.classList.remove(\'over\')" ondrop="wamDrop(event)">'
        +'<div class="wm-colh" style="border-top-color:'+wamE(k.color)+'"><div><b>'+wamE(k.name)+'</b><span>'+wamE(k.about||'')+'</span></div><i style="background:'+wamE(k.color)+'1a;color:'+wamE(k.color)+'">'+L.length+'</i></div>'
        +'<div class="wm-cards">'+(L.map(r=>'<div class="wm-kc" draggable="true" data-k="'+key(r)+'" ondragstart="wamDragStart(event)" ondragend="this.classList.remove(\'drag\')" onclick="wamCardMenu(this,\''+key(r)+'\')">'
          +'<div class="h">'+wamAv(r.name,30)+'<div><b>'+wamE(r.name)+'</b>'+(r.firm&&r.firm!==r.name?'<span>'+wamE(r.firm)+'</span>':'')+'</div></div>'
          +'<div class="f">'+(r.is_sample?WAM_SAMPLE:'')+(r.bookings?'<span class="wm-tag g"><i class="fa-solid fa-house"></i> '+r.bookings+' booking'+(r.bookings===1?'':'s')+'</span>':'<span class="wm-tag">No bookings</span>')
          +(r.last_booking?'<span class="wm-tag">Last '+wamE(fmtDateShort(r.last_booking))+'</span>':'')+(r.numbers?'<span class="wm-tag wa"><i class="fa-brands fa-whatsapp"></i> '+r.numbers+'</span>':'')+'</div>'
          +((r.projects||[]).length?'<div class="p">'+wamE(r.projects.slice(0,3).join(' · '))+(r.projects.length>3?' +'+(r.projects.length-3):'')+'</div>':'')
          +'</div>').join('')||'<div class="wm-drop">Drop a CP here</div>')+'</div></div>'; }).join('')+'</div>';
}
window.wamDragStart=function(e){ e.dataTransfer.setData('text/plain',e.currentTarget.dataset.k); e.dataTransfer.effectAllowed='move'; e.currentTarget.classList.add('drag'); };
window.wamDragOver=function(e){ e.preventDefault(); e.dataTransfer.dropEffect='move'; e.currentTarget.classList.add('over'); };
window.wamDrop=function(e){ e.preventDefault(); const col=e.currentTarget; col.classList.remove('over'); const k=e.dataTransfer.getData('text/plain'), bid=+col.dataset.b; if(!k||!bid) return;
  wamMove(k[0]==='p'?+k.slice(1):null,k[0]==='c'?+k.slice(1):null,bid); };
window.wamMove=async function(pid,cid,bid){
  const r=WAM.board.find(x=>pid?x.partner_id===pid:x.contact_id===cid); if(!r||!bid||r.bucket_id===bid) return;
  const old=r.bucket_id; r.bucket_id=bid; r.moved_at=new Date().toISOString(); r.moved_by=state.email;
  if($('wamBody')&&document.querySelector('.wm-board')) wamBuckets($('wamBody'));
  const x=await W().rpc('move_cp',{p_partner:pid,p_contact:cid,p_bucket:bid});
  if(x.error){ r.bucket_id=old; toast(x.error.message,'err'); if(document.querySelector('.wm-board')) wamBuckets($('wamBody')); return; }
  toast(r.name+' moved to '+((WAM.buckets.find(k=>k.id===bid)||{}).name||''),'ok'); };
// a click on a card: move it without dragging (phones), or open its chat
window.wamCardMenu=function(el,k){ const r=WAM.board.find(x=>k[0]==='p'?x.partner_id===+k.slice(1):x.contact_id===+k.slice(1)); if(!r) return;
  const cts=WAM.contacts.filter(c=>r.partner_id?c.partner_id===r.partner_id:c.id===r.contact_id), cv=WAM.convs.find(c=>cts.some(x=>x.id===c.contact_id));
  cpmPopShow(el,'<div class="cpm-ph">'+wamE(r.name)+'</div>'+(r.moved_by?'<div class="wam-sub" style="padding:0 10px 6px">In this column since '+wamE(fmtDateShort(r.moved_at))+' · '+wamE(String(r.moved_by).split('@')[0])+'</div>':'')
    +(cv?'<div class="cpm-po" onclick="cpmPopClose();navTo(\'cp_monitor/w/1/'+cv.id+'\')"><i class="fa-brands fa-whatsapp" style="margin:0;color:#16a34a"></i> Open the chat</div>':'')
    +'<div class="cpm-ph" style="font-size:11px">Move to</div>'+WAM.buckets.filter(b=>b.id!==r.bucket_id).map(b=>'<div class="cpm-po" onclick="cpmPopClose();wamMove('+(r.partner_id||'null')+','+(r.contact_id||'null')+','+b.id+')"><span class="wm-dotc" style="background:'+wamE(b.color)+'"></span>'+wamE(b.name)+'</div>').join(''),260); };

/* ================================================================ TEMPLATES */
const WAM_TST={draft:['Draft','#64748b','#f1f5f9'],submitted:['Waiting for Meta','#b45309','#fffbeb'],approved:['Approved','#15803d','#f0fdf4'],rejected:['Rejected','#b91c1c','#fef2f2'],paused:['Paused by Meta','#b45309','#fffbeb'],disabled:['Disabled','#64748b','#f1f5f9']};
const WAM_TF=[['all','All'],['approved','Approved'],['submitted','Waiting for Meta'],['draft','Drafts'],['rejected','Rejected']];
async function wamTemplates(b,seg){
  if(seg&&seg[0]) return wamTplEdit(b,seg[0]==='new'?null:+seg[0]);
  if(!WAM.tstat){ b.innerHTML=WAM_LOAD; const m=await wamAll(()=>W().from('messages').select('template_id,status,delivered_at,read_at,clicked_at,replied_at').eq('direction','out').not('template_id','is',null).order('id'));
    WAM.tstat={}; const g={}; m.forEach(x=>(g[x.template_id]=g[x.template_id]||[]).push(x)); Object.keys(g).forEach(k=>WAM.tstat[k]=wamStats(g[k])); }
  const f=WAM.tf, q=f.q.toLowerCase();
  const T=WAM.templates.filter(t=>(f.st==='all'||t.status===f.st||(f.st==='submitted'&&t.status==='paused'))&&(!q||(t.name+' '+t.body).toLowerCase().includes(q)));
  b.innerHTML='<div class="wm-bar"><div class="cpm-search"><i class="fa-solid fa-magnifying-glass"></i><input placeholder="Search templates" value="'+wamE(f.q)+'" oninput="WAM.tf.q=this.value;wamTemplates($(\'wamBody\'));const i=document.querySelector(\'#wamBody .cpm-search input\');i.focus();i.setSelectionRange(i.value.length,i.value.length)"></div>'
    +'<div class="wm-chips">'+WAM_TF.map(x=>{ const n=x[0]==='all'?WAM.templates.length:WAM.templates.filter(t=>t.status===x[0]).length; return '<button class="'+(f.st===x[0]?'on':'')+'" onclick="WAM.tf.st=\''+x[0]+'\';wamTemplates($(\'wamBody\'))">'+x[1]+' <b>'+n+'</b></button>'; }).join('')+'</div>'
    +'<span class="cpm-sp"></span>'+(WAM.templates.some(t=>(t.status==='submitted'||t.status==='paused')&&!t.is_sample)?'<button class="cpm-btn" onclick="wamTplSync(this)"><i class="fa-solid fa-rotate"></i> Check Meta</button>':'')
    +'<button class="cpm-btn wam-pri" onclick="navTo(\'cp_monitor/w/'+WT.tpl+'/new\')"><i class="fa-solid fa-plus"></i> New template</button></div>'
    +'<div class="wm-help"><i class="fa-solid fa-circle-info"></i> A template is a message Meta has checked. Only <b>approved</b> templates can start a chat with a CP or be sent to many CPs at once.</div>'
    +(T.length?'<div class="wm-tgrid">'+T.map(t=>{ const s=WAM.tstat[t.id];
      return '<div class="wm-tc" onclick="navTo(\'cp_monitor/w/'+WT.tpl+'/'+t.id+'\')"><div class="wm-tcp">'+wamBubble(t)+'</div>'
        +'<div class="wm-tcb"><div class="n"><b title="'+wamE(t.name)+'">'+wamE(t.name)+'</b>'+wamChip(WAM_TST,t.status)+'</div>'
        +'<div class="m"><span>'+(t.category==='UTILITY'?'Information':'Promotional')+'</span>'+(t.is_sample?WAM_SAMPLE:'')+(s?'<span class="st"><i class="fa-solid fa-paper-plane"></i> '+wamN(s.sent)+' · <i class="fa-solid fa-check-double"></i> '+wamPct(s.read,s.del)+'</span>':'<span class="st">Not sent yet</span>')+'</div>'
        +(t.rejected_reason?'<div class="r">'+wamE(t.rejected_reason)+'</div>':'')+'</div></div>'; }).join('')+'</div>'
      :'<div class="card card-pad wm-empty">'+(WAM.templates.length?'No template here':'No templates yet. Click New template.')+'</div>');
}
let WAM_T=null;
const WAM_HT=[['none','fa-solid fa-ban','None','Text only'],['image','fa-regular fa-image','Photo','JPG or PNG, 5 MB'],['video','fa-solid fa-video','Video','MP4, 16 MB'],['document','fa-solid fa-file-pdf','PDF','Brochure, price list'],['text','fa-solid fa-heading','Title','Bold line on top']];
async function wamTplEdit(b,id){
  const t=id?WAM.templates.find(x=>x.id===id):null;
  if(id&&!t){ b.innerHTML='<div class="card card-pad">Template not found</div>'; return; }
  WAM_T=JSON.parse(JSON.stringify(t||{name:'',language:'en',category:'MARKETING',header_type:'none',header_text:'',body:'',footer:'',buttons:[],variables:[],status:'draft'}));
  WAM_T.mediaUrl=wamTplImg(WAM_T)||null;
  if(WAM_T.header_media&&!/^asset:/.test(WAM_T.header_media)&&!WAM_T.mediaUrl){ const r=await sb.storage.from('wam-media').createSignedUrl(WAM_T.header_media,3600); if(!r.error) WAM_T.mediaUrl=r.data.signedUrl; }
  const ro=(WAM_T.status!=='draft'&&WAM_T.status!=='rejected')||WAM_T.is_sample;
  const step=(n,t,s)=>'<div class="wm-step"><i>'+n+'</i><div><b>'+t+'</b>'+(s?'<span>'+s+'</span>':'')+'</div></div>';
  b.innerHTML='<div class="wm-bar"><button class="cpm-btn" onclick="navTo(\'cp_monitor/w/'+WT.tpl+'\')"><i class="fa-solid fa-arrow-left"></i> All templates</button><b style="font-size:15px">'+(id?wamE(WAM_T.name):'New template')+'</b>'+wamChip(WAM_TST,WAM_T.status)+(WAM_T.is_sample?WAM_SAMPLE:'')
    +'<span class="cpm-sp"></span>'+(id&&WAM_T.status==='draft'&&!WAM_T.is_sample?'<button class="cpm-btn" style="color:#b91c1c" onclick="wamTplDel('+id+')"><i class="fa-regular fa-trash-can"></i> Delete draft</button>':'')
    +(id?'<button class="cpm-btn" onclick="wamTplCopy()"><i class="fa-regular fa-copy"></i> Make a copy</button>':'')+'</div>'
    +(WAM_T.is_sample?'<div class="wm-help warn"><i class="fa-solid fa-flask"></i> Sample template - it shows how a template looks. Make a copy to turn it into a real one.</div>'
      :ro?'<div class="wm-help"><i class="fa-solid fa-lock"></i> This template is with Meta ('+wamE((WAM_TST[WAM_T.status]||[''])[0])+'), so it cannot be changed. Use <b>Make a copy</b> to change it.</div>':'')
    +(WAM_T.status==='rejected'&&WAM_T.rejected_reason?'<div class="wm-help warn"><i class="fa-solid fa-triangle-exclamation"></i> Meta said: '+wamE(WAM_T.rejected_reason)+' - change it and submit again.</div>':'')
    +'<div class="wam-tpl"><div class="wm-form'+(ro?' ro':'')+'">'
    +step(1,'Name and type')
    +'<div class="wm-fb"><label class="wam-l">Template name <span>for your team - lower case, e.g. gurukul_school_launch</span></label><input id="wtName" class="wam-in" placeholder="e.g. Gurukul school launch" value="'+wamE(WAM_T.name)+'" oninput="WAM_T.name=this.value.toLowerCase().trim().replace(/[^a-z0-9]+/g,\'_\').replace(/^_+/,\'\');this.value=WAM_T.name;wamTplChk()">'
    +'<div class="wm-cat">'+[['MARKETING','fa-solid fa-bullhorn','Promotional','Launches, offers, invites, brochures'],['UTILITY','fa-solid fa-circle-info','Information','Reminders, updates, payouts']].map(c=>'<button data-c="'+c[0]+'" class="'+(WAM_T.category===c[0]?'on':'')+'" onclick="WAM_T.category=\''+c[0]+'\';wamTplRe()"><i class="'+c[1]+'"></i><b>'+c[2]+'</b><span>'+c[3]+'</span></button>').join('')+'</div>'
    +'<label class="wam-l">Language</label><select class="wam-in" style="max-width:220px" onchange="WAM_T.language=this.value">'+[['en','English'],['en_US','English (US)'],['hi','Hindi'],['bn','Bengali']].map(c=>'<option value="'+c[0]+'"'+(WAM_T.language===c[0]?' selected':'')+'>'+c[1]+'</option>').join('')+'</select></div>'
    +step(2,'Picture on top','Optional - a photo gets far more reads')
    +'<div class="wm-fb"><div class="wm-ht" id="wtHseg">'+WAM_HT.map(h=>'<button data-h="'+h[0]+'" class="'+(WAM_T.header_type===h[0]?'on':'')+'" onclick="WAM_T.header_type=\''+h[0]+'\';wamTplRe()"><i class="'+h[1]+'"></i><b>'+h[2]+'</b><span>'+h[3]+'</span></button>').join('')+'</div><div id="wtHead"></div></div>'
    +step(3,'Message')
    +'<div class="wm-fb"><div class="wm-tb2"><button title="Bold" onclick="wamTplWrap(\'*\')"><b>B</b></button><button title="Italic" onclick="wamTplWrap(\'_\')"><i>I</i></button><button title="Strike" onclick="wamTplWrap(\'~\')"><s>S</s></button><span></span><em>Add a detail that changes for each CP:</em>'+WAM_FIELDS.map(f=>'<button class="wm-fld" onclick="wamTplVar(\''+f[0]+'\')"><i class="fa-solid fa-plus"></i> '+f[1]+'</button>').join('')+'</div>'
    +'<textarea id="wtBody" class="wam-in wm-ta" rows="7" maxlength="1024" placeholder="Hello {{1}}, …" oninput="WAM_T.body=this.value;wamTplPrev()">'+wamE(WAM_T.body)+'</textarea><div class="wm-cnt" id="wtCnt"></div><div id="wtVars"></div>'
    +'<label class="wam-l">Small grey line at the bottom <span>optional, 60 characters</span></label><input class="wam-in" maxlength="60" placeholder="e.g. The Jain Group · Your Dream. Our Commitment." value="'+wamE(WAM_T.footer||'')+'" oninput="WAM_T.footer=this.value;wamTplPrev()"></div>'
    +step(4,'Buttons','Optional - what the CP can tap')
    +'<div class="wm-fb"><div id="wtBtns"></div><div class="wm-addb"><button onclick="wamTplBtn(\'url\')"><i class="fa-solid fa-arrow-up-right-from-square"></i> Website</button><button onclick="wamTplBtn(\'phone\')"><i class="fa-solid fa-phone"></i> Call us</button><button onclick="wamTplBtn(\'quick_reply\')"><i class="fa-solid fa-reply"></i> Quick reply</button></div>'
    +'<div class="wam-sub">Up to 10 buttons: 2 website, 1 call. Website taps are counted by JainE (who tapped, when).</div></div>'
    +'</div><div class="wam-prevw"><div class="wm-ptitle">How the CP sees it</div><div class="wm-phone"><div class="wm-phh"><i class="fa-solid fa-arrow-left"></i>'+wamAv('J',26)+'<div><b>The Jain Group</b><span>Business account</span></div></div><div id="wtPrev"></div></div>'
    +'<div class="wm-chk" id="wtChk"></div>'
    +(ro?'':'<div class="wm-acts"><button class="cpm-btn" onclick="wamTplSave()"><i class="fa-regular fa-floppy-disk"></i> Save draft</button><button class="cpm-btn wam-pri" onclick="wamTplSubmit()"><i class="fa-solid fa-paper-plane"></i> Submit to Meta</button></div>')
    +'</div></div>';
  wamTplRe();
}
window.wamTplRe=function(){
  const H=$('wtHead'); if(!H) return; const ht=WAM_T.header_type;
  document.querySelectorAll('#wtHseg button').forEach(b=>b.classList.toggle('on',b.getAttribute('data-h')===ht));
  document.querySelectorAll('.wm-cat button').forEach(b=>b.classList.toggle('on',b.getAttribute('data-c')===WAM_T.category));
  H.innerHTML=ht==='none'?'':ht==='text'?'<input class="wam-in" style="margin-top:10px" maxlength="60" placeholder="Title (60 characters)" value="'+wamE(WAM_T.header_text||'')+'" oninput="WAM_T.header_text=this.value;wamTplPrev()">'
    :'<label class="wm-drop2"><input type="file" hidden accept="'+(ht==='image'?'image/jpeg,image/png':ht==='video'?'video/mp4':'application/pdf')+'" onchange="wamTplMedia(this)">'
      +(WAM_T.header_media_name?'<i class="fa-solid fa-circle-check" style="color:#16a34a"></i><b>'+wamE(WAM_T.header_media_name)+'</b><span>Click to replace</span>':'<i class="fa-solid fa-cloud-arrow-up"></i><b>Click to upload the '+(ht==='document'?'PDF':ht==='image'?'photo':'video')+'</b><span>'+(ht==='image'?'JPG or PNG, up to 5 MB':ht==='video'?'MP4, up to 16 MB':'PDF, up to 100 MB')+'</span>')+'</label>';
  const ic={url:'fa-solid fa-arrow-up-right-from-square',phone:'fa-solid fa-phone',quick_reply:'fa-solid fa-reply'}, lb={url:'Website',phone:'Call us',quick_reply:'Quick reply'};
  $('wtBtns').innerHTML=(WAM_T.buttons||[]).map((x,i)=>'<div class="wm-btnr"><span class="k"><i class="'+ic[x.type]+'"></i> '+lb[x.type]+'</span><input class="wam-in" maxlength="25" placeholder="Button text, e.g. '+(x.type==='url'?'View project':x.type==='phone'?'Call CP Team':'Interested')+'" value="'+wamE(x.text||'')+'" oninput="WAM_T.buttons['+i+'].text=this.value;wamTplPrev()">'
    +(x.type==='url'?'<input class="wam-in" placeholder="https://thejaingroup.com/…" value="'+wamE(x.url||'')+'" oninput="WAM_T.buttons['+i+'].url=this.value;wamTplChk()">':x.type==='phone'?'<input class="wam-in" placeholder="+91 …" value="'+wamE(x.phone||'')+'" oninput="WAM_T.buttons['+i+'].phone=this.value;wamTplChk()">':'<span></span>')
    +'<button class="wm-ib" title="Remove" onclick="WAM_T.buttons.splice('+i+',1);wamTplRe()"><i class="fa-solid fa-xmark"></i></button></div>').join('');
  wamTplPrev();
};
window.wamTplWrap=function(ch){ const ta=$('wtBody'); if(!ta) return; const a=ta.selectionStart, z=ta.selectionEnd, s=ta.value.slice(a,z)||'text';
  ta.value=ta.value.slice(0,a)+ch+s+ch+ta.value.slice(z); WAM_T.body=ta.value; ta.focus(); ta.setSelectionRange(a+1,a+1+s.length); wamTplPrev(); };
window.wamTplMedia=async function(inp){ const f=inp.files[0]; if(!f) return; const lim=WAM_T.header_type==='image'?5:WAM_T.header_type==='video'?16:100;
  if(f.size>lim*1048576){ toast('Too large - the limit is '+lim+' MB','warn'); return; }
  const path='templates/'+Date.now()+'-'+f.name.replace(/[^\w.\-]+/g,'_'); toast('Uploading…');
  const r=await sb.storage.from('wam-media').upload(path,f,{upsert:false}); if(r.error){ toast(r.error.message,'err'); return; }
  WAM_T.header_media=path; WAM_T.header_media_name=f.name; WAM_T.mediaUrl=URL.createObjectURL(f); wamTplRe(); toast('Uploaded','ok'); };
window.wamTplVar=function(field){ const ta=$('wtBody'); const used=(WAM_T.body.match(/\{\{(\d+)\}\}/g)||[]).map(x=>+x.replace(/\D/g,'')); const n=(used.length?Math.max.apply(null,used):0)+1;
  const tag='{{'+n+'}}', p=ta.selectionStart||ta.value.length; ta.value=ta.value.slice(0,p)+tag+ta.value.slice(p); WAM_T.body=ta.value;
  WAM_T.variables=(WAM_T.variables||[]).filter(v=>v.n!==n).concat([{n,field,sample:field==='custom'?'':wamSampleFor(field)}]); wamTplPrev(); ta.focus(); };
window.wamTplBtn=function(type){ const bs=WAM_T.buttons||(WAM_T.buttons=[]);
  if(bs.length>=10) return toast('Up to 10 buttons','warn'); if(type==='url'&&bs.filter(x=>x.type==='url').length>=2) return toast('At most 2 website buttons','warn'); if(type==='phone'&&bs.some(x=>x.type==='phone')) return toast('Only 1 call button','warn');
  bs.push({type,text:''}); wamTplRe(); };
window.wamTplPrev=function(){
  const P=$('wtPrev'); if(!P) return;
  const used=(WAM_T.body.match(/\{\{(\d+)\}\}/g)||[]).map(x=>+x.replace(/\D/g,''));
  WAM_T.variables=(WAM_T.variables||[]).filter(v=>used.indexOf(v.n)!==-1);
  used.forEach(n=>{ if(!WAM_T.variables.some(v=>v.n===n)) WAM_T.variables.push({n,field:'custom',sample:''}); });
  WAM_T.variables.sort((a,b)=>a.n-b.n);
  const V=$('wtVars'); if(V) V.innerHTML=WAM_T.variables.length?'<div class="wm-vars"><div class="h"><span>In the text</span><span>Filled with</span><span>Example Meta will see</span></div>'+WAM_T.variables.map((v,i)=>'<div><b>{{'+v.n+'}}</b><select class="wam-in" onchange="WAM_T.variables['+i+'].field=this.value;if(!WAM_T.variables['+i+'].sample&&this.value!==\'custom\')WAM_T.variables['+i+'].sample=wamSampleFor(this.value);wamTplPrev()">'+WAM_FIELDS.map(f=>'<option value="'+f[0]+'"'+(v.field===f[0]?' selected':'')+'>'+f[1]+'</option>').join('')+'</select><input class="wam-in" placeholder="e.g. '+wamE(wamSampleFor(v.field))+'" value="'+wamE(v.sample||'')+'" oninput="WAM_T.variables['+i+'].sample=this.value;wamTplPrev(true)"></div>').join('')+'</div>':'';
  const C=$('wtCnt'); if(C) C.textContent=(WAM_T.body||'').length+' / 1024';
  P.innerHTML=wamBubble(WAM_T,{img:WAM_T.mediaUrl||'',time:new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})});
  wamTplChk();
};
window.wamTplCopy=function(){ const t=JSON.parse(JSON.stringify(WAM_T)); delete t.id; t.status='draft'; t.is_sample=false; t.meta_id=null; t.rejected_reason=null;
  if(t.header_media&&/^asset:/.test(t.header_media)){ t.header_media=null; t.header_media_name=null; }
  let n=(t.name||'template')+'_copy', i=2; while(WAM.templates.some(x=>x.name===n)) n=t.name+'_copy'+i++; t.name=n;
  navTo('cp_monitor/w/'+WT.tpl+'/new'); setTimeout(()=>{ WAM_T=Object.assign(WAM_T||{},t); WAM_T.mediaUrl=null; const e=$('wtName'); if(e){ e.value=t.name; const ta=$('wtBody'); if(ta) ta.value=t.body; wamTplRe(); } },60); };
function wamTplCheck(){ const L=wamTplList(); const bad=L.find(x=>!x[1]); return bad?bad[2]:''; }
function wamTplList(){ const t=WAM_T, L=[];
  L.push(['Name',/^[a-z0-9_]{1,512}$/.test(t.name||'')&&!WAM.templates.some(x=>x.name===t.name&&x.id!==t.id),!t.name?'Give the template a name':'Another template already has this name']);
  if(['image','video','document'].includes(t.header_type)) L.push([t.header_type==='document'?'PDF uploaded':t.header_type==='image'?'Photo uploaded':'Video uploaded',!!t.header_media,'Upload the '+(t.header_type==='document'?'PDF':t.header_type)]);
  if(t.header_type==='text') L.push(['Title written',!!String(t.header_text||'').trim(),'Write the title']);
  L.push(['Message written',!!String(t.body||'').trim(),'Write the message']);
  if((t.variables||[]).length) L.push(['Examples for each detail',(t.variables||[]).every(v=>String(v.sample||'').trim()),'Meta needs an example for every detail - fill the examples under the message']);
  if((t.buttons||[]).length) L.push(['Buttons complete',(t.buttons||[]).every(x=>String(x.text||'').trim()&&(x.type!=='url'||/^https?:\/\/\S+\.\S+/.test(x.url||''))&&(x.type!=='phone'||/^\+?\d{10,15}$/.test(String(x.phone||'').replace(/[\s-]/g,'')))),'Every button needs its text, and a full link (https://…) or phone number']);
  return L; }
window.wamTplChk=function(){ const C=$('wtChk'); if(!C) return; const L=wamTplList(), ok=L.every(x=>x[1]);
  C.innerHTML='<b>'+(ok?'<i class="fa-solid fa-circle-check" style="color:#16a34a"></i> Ready for Meta':'Before you submit')+'</b>'+L.map(x=>'<div class="'+(x[1]?'ok':'')+'"><i class="fa-'+(x[1]?'solid fa-check':'regular fa-circle')+'"></i> '+wamE(x[0])+'</div>').join(''); };
window.wamTplSave=async function(silent){
  const err=wamTplList().slice(0,1).find(x=>!x[1]); if(err){ toast(err[2],'warn'); return null; }
  const t=WAM_T, row={name:t.name,language:t.language,category:t.category,header_type:t.header_type,header_text:t.header_type==='text'?t.header_text:null,header_media:['image','video','document'].includes(t.header_type)?t.header_media:null,header_media_name:['image','video','document'].includes(t.header_type)?t.header_media_name:null,body:t.body,footer:t.footer||null,buttons:t.buttons||[],variables:t.variables||[],updated_by:state.email,updated_at:new Date().toISOString()};
  if(t.status==='rejected') row.status='draft';
  const r=t.id?await W().from('templates').update(row).eq('id',t.id).select().single():await W().from('templates').insert(row).select().single();
  if(r.error){ toast(r.error.message,'err'); return null; }
  const i=WAM.templates.findIndex(x=>x.id===r.data.id); if(i>=0) WAM.templates[i]=r.data; else WAM.templates.unshift(r.data);
  if(!silent) toast('Draft saved','ok');
  if(!t.id) navTo('cp_monitor/w/'+WT.tpl+'/'+r.data.id); else WAM_T.id=r.data.id;
  return r.data;
};
window.wamTplSubmit=async function(){ const err=wamTplCheck(); if(err){ toast(err,'warn'); return; }
  const saved=await wamTplSave(true); if(!saved) return;
  if(!wamLive()) return toast('Saved. Choose the WhatsApp number in Settings, then submit','warn');
  if(!confirm('Send "'+saved.name+'" to Meta for approval? It cannot be changed while Meta checks it.')) return;
  toast('Sending to Meta…');
  try{ const o=await wamCall('submit_template',{template_id:saved.id}); const i=WAM.templates.findIndex(x=>x.id===saved.id); if(i>=0) WAM.templates[i]=o.template;
    toast(o.template.status==='approved'?'Approved by Meta':'Submitted - Meta usually decides within minutes','ok'); navTo('cp_monitor/w/'+WT.tpl); }
  catch(e){ toast(String(e.message||e),'err'); } };
window.wamTplSync=async function(btn){ if(btn) btn.disabled=true;
  try{ const o=await wamCall('sync_templates'); (o.templates||[]).forEach(t=>{ const i=WAM.templates.findIndex(x=>x.id===t.id); if(i>=0) WAM.templates[i]=t; }); toast('Statuses checked with Meta','ok'); wamTemplates($('wamBody')); }
  catch(e){ toast(String(e.message||e),'err'); if(btn) btn.disabled=false; } };
window.wamTplDel=async function(id){ if(!confirm('Delete this draft template?')) return; const r=await W().from('templates').delete().eq('id',id); if(r.error){ toast(r.error.message,'err'); return; }
  WAM.templates=WAM.templates.filter(x=>x.id!==id); navTo('cp_monitor/w/'+WT.tpl); };

/* ================================================================ SEND & SCHEDULE (was "Campaigns") */
const WAM_CST={draft:['Not started','#64748b','#f1f5f9'],active:['On','#15803d','#f0fdf4'],paused:['Paused','#b45309','#fffbeb'],cancelled:['Cancelled','#b91c1c','#fef2f2'],completed:['Done','#0369a1','#f0f9ff']};
const WAM_KIND=[['adhoc','fa-solid fa-bolt','Send now','One message to many CPs, right away'],['scheduled','fa-regular fa-calendar','Schedule once','Goes out by itself on the date and time you pick'],['recurring','fa-solid fa-rotate','Repeat','Every day, week, 2 weeks, month or 3 months']];
function wamAudience(a){ a=a||{mode:'all'}; let L=WAM.contacts.filter(wamEligible);
  if(a.mode==='contacts') L=L.filter(c=>(a.ids||[]).indexOf(c.id)!==-1);
  else if(a.mode==='groups'){ const s=new Set(WAM.members.filter(m=>(a.ids||[]).indexOf(m.group_id)!==-1).map(m=>m.contact_id)); L=L.filter(c=>s.has(c.id)); }
  else if(a.mode==='project') L=L.filter(c=>((WAM.partners[c.partner_id]||{}).projects||[]).indexOf(a.project)!==-1);
  return L; }
function wamAudText(a){ a=a||{}; return a.mode==='contacts'?(a.ids||[]).length+' chosen CPs':a.mode==='groups'?'Groups: '+(a.ids||[]).map(id=>(WAM.groups.find(g=>g.id===id)||{}).name).filter(Boolean).join(', '):a.mode==='project'?'CPs of '+(a.project||''):'All CPs who agreed'; }
function wamWhen(c){ if(c.kind==='recurring') return (WAM_FREQ.find(f=>f[0]===c.frequency)||[0,''])[1]+' at '+String(c.send_time||'').slice(0,5)+(c.start_date?' from '+fmtDateShort(c.start_date):'')+(c.end_date?' to '+fmtDateShort(c.end_date):'');
  return c.kind==='scheduled'?'On '+wamTime(c.send_at):'Sent right away'; }
// next occurrence of a recurring campaign on or after 'from' (IST wall time)
function wamNext(c,from){
  if(!c.start_date||!c.send_time) return null; const [h,mi]=String(c.send_time).split(':').map(Number);
  const at=d=>new Date(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')+'T'+String(h).padStart(2,'0')+':'+String(mi).padStart(2,'0')+':00+05:30');
  const s=new Date(c.start_date+'T00:00:00'); let d=new Date(s), n=0;
  const step={daily:[0,1],weekly:[0,7],fortnightly:[0,14],monthly:[1,0],quarterly:[3,0]}[c.frequency]||[0,1];
  while(n++<2000){ const cand=step[0]?new Date(s.getFullYear(),s.getMonth()+step[0]*(n-1),Math.min(s.getDate(),new Date(s.getFullYear(),s.getMonth()+step[0]*(n-1)+1,0).getDate())):new Date(s.getTime()+step[1]*(n-1)*864e5);
    d=cand; const t=at(d); if(c.end_date&&d>new Date(c.end_date+'T23:59:59')) return null; if(t>=from) return t; }
  return null; }
const WAM_CF_=[['all','All'],['active','On'],['draft','Not started'],['paused','Paused'],['completed','Done']];
async function wamCampaigns(b,seg){
  if(seg&&seg[0]) return wamCampDetail(b,+seg[0]);
  if(!WAM.cstat){ b.innerHTML=WAM_LOAD; const m=await wamAll(()=>W().from('messages').select('campaign_id,status,delivered_at,read_at,clicked_at,replied_at').not('campaign_id','is',null).order('id'));
    WAM.cstat={}; const g={}; m.forEach(x=>(g[x.campaign_id]=g[x.campaign_id]||[]).push(x)); Object.keys(g).forEach(k=>WAM.cstat[k]=wamStats(g[k])); }
  const C=WAM.campaigns.filter(c=>WAM.cf==='all'||c.status===WAM.cf);
  b.innerHTML='<div class="wm-kinds">'+WAM_KIND.map(k=>'<button onclick="wamCampForm(null,\''+k[0]+'\')"><i class="'+k[1]+'"></i><div><b>'+k[2]+'</b><span>'+k[3]+'</span></div><em><i class="fa-solid fa-plus"></i></em></button>').join('')+'</div>'
    +'<div class="wm-help"><i class="fa-solid fa-circle-info"></i> Pick an approved template and the CPs to get it - JainE sends it from the Jain Group number and counts delivered, read, taps and replies for each one.</div>'
    +'<div class="wm-bar"><div class="wm-chips">'+WAM_CF_.map(x=>{ const n=x[0]==='all'?WAM.campaigns.length:WAM.campaigns.filter(c=>c.status===x[0]).length; return '<button class="'+(WAM.cf===x[0]?'on':'')+'" onclick="WAM.cf=\''+x[0]+'\';wamCampaigns($(\'wamBody\'))">'+x[1]+' <b>'+n+'</b></button>'; }).join('')+'</div></div>'
    +(C.length?'<div class="cpm-tw"><table class="cpm-t wm-ct"><thead><tr><th>What</th><th>To</th><th>When</th><th>Next</th><th class="n">Sent</th><th class="n">Read</th><th class="n">Replied</th><th>Status</th><th></th></tr></thead><tbody>'
      +C.map(c=>{ const t=WAM.templates.find(x=>x.id===c.template_id), s=WAM.cstat[c.id], k=WAM_KIND.find(x=>x[0]===c.kind)||WAM_KIND[0];
        return '<tr><td style="cursor:pointer" onclick="navTo(\'cp_monitor/w/'+WT.send+'/'+c.id+'\')"><div class="wm-tn">'+wamThumb(t,36)+'<div><b>'+wamE(c.name)+'</b>'+(c.is_sample?' '+WAM_SAMPLE:'')+'<span>'+wamE(t?t.name:'No template')+'</span></div></div></td>'
          +'<td>'+wamE(wamAudText(c.audience))+'<div class="wam-sub">'+wamAudience(c.audience).length+' numbers</div></td><td><i class="'+k[1]+'" style="color:#0f766e;margin-right:5px"></i>'+wamE(wamWhen(c))+'</td>'
          +'<td>'+(c.status==='active'&&c.next_run_at?wamE(wamTime(c.next_run_at))+(c.skip_next?' <span class="wam-sub">(skipped)</span>':''):'—')+'</td>'
          +'<td class="n">'+(s?wamN(s.sent):'—')+'</td><td class="n">'+(s?wamPct(s.read,s.del):'—')+'</td><td class="n">'+(s?wamPct(s.rep,s.read):'—')+'</td><td>'+wamChip(WAM_CST,c.status)+'</td>'
          +'<td style="text-align:right;white-space:nowrap">'+(c.is_sample?'':wamCampActs(c))+'</td></tr>'; }).join('')+'</tbody></table></div>'
      :'<div class="card card-pad wm-empty">'+(WAM.campaigns.length?'Nothing here':'Nothing sent yet. Choose Send now, Schedule once or Repeat above.')+'</div>');
}
function wamCampActs(c){ const B=(fn,ic,t)=>'<button class="wm-ib" title="'+t+'" onclick="'+fn+'"><i class="'+ic+'"></i></button>';
  let h=''; if(c.status==='draft'||c.status==='paused') h+=B('wamCampEdit('+c.id+')','fa-regular fa-pen-to-square','Edit');
  if(c.status==='active'){ h+=B('wamCampSet('+c.id+',{status:\'paused\'})','fa-solid fa-pause','Pause'); if(c.kind==='recurring') h+=B('wamCampSet('+c.id+',{skip_next:'+!c.skip_next+'})','fa-solid fa-forward','Skip / un-skip the next one'); }
  if(c.status==='paused') h+=B('wamCampStart('+c.id+')','fa-solid fa-play','Resume');
  if(c.status==='draft') h+='<button class="cpm-btn wam-pri" style="height:30px" onclick="wamCampStart('+c.id+')"><i class="fa-solid fa-play"></i> Start</button>';
  if(c.status!=='cancelled'&&c.status!=='completed') h+=B('if(confirm(\'Cancel this? Nothing more will be sent.\'))wamCampSet('+c.id+',{status:\'cancelled\'})','fa-solid fa-ban','Cancel');
  return h; }
window.wamCampSet=async function(id,patch){ patch.updated_by=state.email; patch.updated_at=new Date().toISOString();
  const r=await W().from('campaigns').update(patch).eq('id',id).select().single(); if(r.error){ toast(r.error.message,'err'); return; }
  const i=WAM.campaigns.findIndex(x=>x.id===id); WAM.campaigns[i]=r.data; toast('Saved','ok'); renderPage(); };
window.wamCampStart=async function(id){ const c=WAM.campaigns.find(x=>x.id===id), t=WAM.templates.find(x=>x.id===c.template_id);
  if(!t||t.status!=='approved'||t.is_sample) return toast('The template must be approved by Meta first','warn');
  if(!wamAudience(c.audience).length) return toast('No CP in this list has agreed to messages','warn');
  if(!wamLive()) return toast('Choose the WhatsApp number in Settings first','warn');
  const nx=c.kind==='recurring'?wamNext(c,new Date()):c.kind==='scheduled'?new Date(c.send_at):new Date();
  if(!nx) return toast('No date left before the end date','warn');
  if(c.kind==='scheduled'&&nx<new Date()) return toast('The scheduled time has passed - edit it','warn');
  const n=wamAudience(c.audience).length;
  if(!confirm((c.kind==='adhoc'?'Send now':c.kind==='scheduled'?'Schedule for '+wamTime(nx):'Start repeating, first on '+wamTime(nx))+' to '+n+' CP number'+(n===1?'':'s')+'?')) return;
  wamCampSet(id,{status:'active',next_run_at:nx.toISOString(),skip_next:false}); };
window.wamCampEdit=function(id){ wamCampForm(WAM.campaigns.find(x=>x.id===id)); };
window.wamCampForm=function(c,kind){
  c=c||{name:'',template_id:null,kind:kind||'adhoc',audience:{mode:'all'},var_values:{},frequency:'weekly',send_time:'11:00',start_date:new Date(Date.now()+864e5).toISOString().slice(0,10)};
  window.WAM_CF=JSON.parse(JSON.stringify(c));
  const tpls=WAM.templates.filter(t=>t.status!=='disabled'&&!t.is_sample), sec=(n,t)=>'<div class="wm-step sm"><i>'+n+'</i><div><b>'+t+'</b></div></div>';
  wamModal(c.id?'Edit':'Send a template to many CPs','<div class="wm-cfg"><div>'
    +sec(1,'Which template')+'<select id="wcTpl" class="wam-in" onchange="WAM_CF.template_id=+this.value;wamCampVars()"><option value="">Choose a template…</option>'+tpls.map(t=>'<option value="'+t.id+'"'+(t.id===c.template_id?' selected':'')+'>'+wamE(t.name)+(t.status==='approved'?'':' - '+(WAM_TST[t.status]||[''])[0])+'</option>').join('')+'</select><div id="wcVars"></div>'
    +sec(2,'Who gets it')+'<div class="wam-seg">'+[['all','Everyone who agreed'],['contacts','Pick CPs'],['groups','Groups'],['project','By project']].map(m=>'<button id="wcm_'+m[0]+'" class="'+(c.audience.mode===m[0]?'on':'')+'" onclick="WAM_CF.audience={mode:\''+m[0]+'\',ids:[]};wamCampAud()">'+m[1]+'</button>').join('')+'</div><div id="wcAud"></div>'
    +sec(3,'When')+'<div class="wam-seg">'+WAM_KIND.map(m=>'<button id="wck_'+m[0]+'" class="'+(c.kind===m[0]?'on':'')+'" onclick="WAM_CF.kind=\''+m[0]+'\';wamCampWhen()"><i class="'+m[1]+'"></i> '+m[2]+'</button>').join('')+'</div><div id="wcWhen"></div>'
    +sec(4,'Name it')+'<input id="wcName" class="wam-in" value="'+wamE(c.name)+'" placeholder="e.g. Gurukul - December offer">'
    +'<div class="wam-note">Only CPs who agreed to messages and have not opted out are counted. Saved first - press <b>Start</b> in the list to send.</div>'
    +'<button class="cpm-btn wam-pri" style="margin-top:12px;height:40px;padding:0 22px" onclick="wamCampSave()">Save</button></div>'
    +'<div class="wm-cfp"><div class="wm-ptitle">Preview</div><div class="wm-phone sm" id="wcPrev"><div class="wm-empty">Choose a template</div></div></div></div>',980);
  wamCampVars(); wamCampAud(); wamCampWhen();
};
window.wamCampNew=function(){ wamCampForm(null); };
window.wamCampVars=function(){ const V=$('wcVars'); if(!V) return; const t=WAM.templates.find(x=>x.id===WAM_CF.template_id); const cus=t?(t.variables||[]).filter(v=>v.field==='custom'):[];
  V.innerHTML=cus.map(v=>'<label class="wam-l">Text for {{'+v.n+'}}</label><input class="wam-in" value="'+wamE((WAM_CF.var_values||{})[v.n]||'')+'" oninput="WAM_CF.var_values[\''+v.n+'\']=this.value">').join('')
    +(t&&t.status!=='approved'?'<div class="wam-sub" style="color:#b45309;margin-top:6px"><i class="fa-solid fa-triangle-exclamation"></i> Not approved by Meta yet - you can save, but it starts only after approval.</div>':'');
  const P=$('wcPrev'); if(P) P.innerHTML=t?wamBubble(t):'<div class="wm-empty">Choose a template</div>'; };
window.wamCampAud=function(){ const A=$('wcAud'); if(!A) return; const a=WAM_CF.audience; ['all','contacts','groups','project'].forEach(m=>{ const e=$('wcm_'+m); if(e) e.className=a.mode===m?'on':''; });
  const chk=(id,lab,on)=>'<label class="wam-ck"><input type="checkbox" '+(on?'checked':'')+' onchange="const s=new Set(WAM_CF.audience.ids||[]);this.checked?s.add('+id+'):s.delete('+id+');WAM_CF.audience.ids=[...s];wamCampCount()"> '+wamE(lab)+'</label>';
  const projects=[...new Set(Object.values(WAM.partners).flatMap(p=>p.projects||[]))].sort();
  A.innerHTML=(a.mode==='contacts'?'<div class="wam-list">'+(WAM.contacts.filter(wamEligible).map(c=>chk(c.id,wamCpName(c)+(c.person?' - '+c.person:'')+' ('+wamNum(c.wa_number)+')',(a.ids||[]).indexOf(c.id)!==-1)).join('')||'<div class="wam-sub">No CP number has agreed to messages yet</div>')+'</div>'
    :a.mode==='groups'?'<div class="wam-list">'+(WAM.groups.map(g=>chk(g.id,g.name,(a.ids||[]).indexOf(g.id)!==-1)).join('')||'<div class="wam-sub">No groups yet - make them in Settings > Groups</div>')+'</div>'
    :a.mode==='project'?'<select class="wam-in" style="margin-top:8px" onchange="WAM_CF.audience.project=this.value;wamCampCount()"><option value="">Choose project…</option>'+projects.map(p=>'<option'+(a.project===p?' selected':'')+'>'+wamE(p)+'</option>').join('')+'</select><div class="wam-sub">CPs who have booked in that project</div>':'')+'<div class="wm-cnt2" id="wcCount"></div>';
  wamCampCount(); };
window.wamCampCount=function(){ const e=$('wcCount'); if(e){ const n=wamAudience(WAM_CF.audience).length; e.innerHTML='<i class="fa-solid fa-users"></i> '+n+' CP number'+(n===1?'':'s')+' will get it'; } };
window.wamCampWhen=function(){ const E=$('wcWhen'); if(!E) return; const k=WAM_CF.kind; ['adhoc','scheduled','recurring'].forEach(m=>{ const e=$('wck_'+m); if(e) e.className=k===m?'on':''; });
  const dt=WAM_CF.send_at?new Date(new Date(WAM_CF.send_at).getTime()+5.5*3600e3).toISOString().slice(0,16):'';
  E.innerHTML=k==='scheduled'?'<label class="wam-l">Date and time <span>India time</span></label><input type="datetime-local" class="wam-in" style="max-width:260px" value="'+dt+'" onchange="WAM_CF.send_at=this.value?new Date(this.value+\':00+05:30\').toISOString():null">'
    :k==='recurring'?'<div class="wam-2"><div><label class="wam-l">How often</label><select class="wam-in" onchange="WAM_CF.frequency=this.value">'+WAM_FREQ.map(f=>'<option value="'+f[0]+'"'+(WAM_CF.frequency===f[0]?' selected':'')+'>'+f[1]+'</option>').join('')+'</select></div><div><label class="wam-l">At what time <span>India</span></label><input type="time" class="wam-in" value="'+wamE(String(WAM_CF.send_time||'').slice(0,5))+'" onchange="WAM_CF.send_time=this.value"></div></div>'
      +'<div class="wam-2"><div><label class="wam-l">First send on</label><input type="date" class="wam-in" value="'+wamE(WAM_CF.start_date||'')+'" onchange="WAM_CF.start_date=this.value"></div><div><label class="wam-l">Stop after <span>optional</span></label><input type="date" class="wam-in" value="'+wamE(WAM_CF.end_date||'')+'" onchange="WAM_CF.end_date=this.value||null"></div></div><div class="wam-sub">Weekly and every-2-weeks repeat on the first date\'s weekday; monthly on its date. Any single send can be skipped from the list.</div>'
    :'<div class="wam-sub" style="margin-top:8px">Goes out as soon as you press Start.</div>'; };
window.wamCampSave=async function(){
  const f=WAM_CF; f.name=wamVal('wcName'); if(!f.template_id) return toast('Choose a template','warn');
  if(!f.name){ const t=WAM.templates.find(x=>x.id===f.template_id); f.name=(t?t.name.replace(/_/g,' '):'Send')+' - '+new Date().toLocaleDateString('en-IN',{day:'numeric',month:'short'}); }
  if(f.audience.mode==='project'&&!f.audience.project) return toast('Choose the project','warn');
  if((f.audience.mode==='contacts'||f.audience.mode==='groups')&&!(f.audience.ids||[]).length) return toast('Choose at least one','warn');
  if(f.kind==='scheduled'&&(!f.send_at||new Date(f.send_at)<new Date())) return toast('Choose a future date and time','warn');
  if(f.kind==='recurring'&&(!f.start_date||!f.send_time)) return toast('Choose the first date and the time','warn');
  if(f.kind==='recurring'&&f.end_date&&f.end_date<f.start_date) return toast('The stop date is before the first date','warn');
  const row={name:f.name,template_id:f.template_id,kind:f.kind,audience:f.audience,var_values:f.var_values||{},send_at:f.kind==='scheduled'?f.send_at:null,frequency:f.kind==='recurring'?f.frequency:null,start_date:f.kind==='recurring'?f.start_date:null,send_time:f.kind==='recurring'?f.send_time:null,end_date:f.kind==='recurring'?f.end_date||null:null,updated_by:state.email,updated_at:new Date().toISOString()};
  if(f.status==='paused'&&f.kind==='recurring'){ const nx=wamNext(row,new Date()); row.next_run_at=nx?nx.toISOString():null; }
  const r=f.id?await W().from('campaigns').update(row).eq('id',f.id).select().single():await W().from('campaigns').insert(Object.assign(row,{status:'draft'})).select().single();
  if(r.error) return toast(r.error.message,'err');
  const i=WAM.campaigns.findIndex(x=>x.id===r.data.id); if(i>=0) WAM.campaigns[i]=r.data; else WAM.campaigns.unshift(r.data);
  wamModalClose(); toast('Saved - press Start to send','ok'); renderPage(); };
async function wamCampDetail(b,id){
  const c=WAM.campaigns.find(x=>x.id===id); if(!c){ b.innerHTML='<div class="card card-pad">Not found</div>'; return; }
  b.innerHTML=WAM_LOAD;
  const [runs,msgs]=await Promise.all([wamAll(()=>W().from('campaign_runs').select('*').eq('campaign_id',id).order('run_at',{ascending:false})),
    wamAll(()=>W().from('messages').select('id,contact_id,run_id,status,error,sent_at,delivered_at,read_at,clicked_at,replied_at').eq('campaign_id',id).order('id'))]);
  const t=WAM.templates.find(x=>x.id===c.template_id), S=wamStats(msgs);
  const tk=d=>d?'<i class="fa-solid fa-check" style="color:#16a34a"></i> <span class="wam-sub">'+wamE(wamTime(d))+'</span>':'<span class="wam-sub">—</span>';
  b.innerHTML='<div class="wm-bar"><button class="cpm-btn" onclick="navTo(\'cp_monitor/w/'+WT.send+'\')"><i class="fa-solid fa-arrow-left"></i> Send & Schedule</button><b style="font-size:16px">'+wamE(c.name)+'</b>'+wamChip(WAM_CST,c.status)+(c.is_sample?WAM_SAMPLE:'')+'<span class="cpm-sp"></span>'+(c.is_sample?'':wamCampActs(c))+'</div>'
    +'<div class="wm-cd"><div>'+wamStatCards(S)
    +'<div class="wm-box"><div class="wm-bh"><i class="fa-solid fa-clock-rotate-left"></i> Each send</div>'+(runs.length?'<div class="cpm-tw" style="border:0"><table class="cpm-t"><thead><tr><th>When</th><th class="n">CPs</th><th class="n">Delivered</th><th class="n">Read</th><th class="n">Replied</th><th>Note</th></tr></thead><tbody>'
      +runs.map(r=>{ const m=msgs.filter(x=>x.run_id===r.id), s=wamStats(m); return '<tr><td>'+wamE(wamTime(r.run_at))+'</td><td class="n">'+(r.total||m.length)+'</td><td class="n">'+s.del+'</td><td class="n">'+s.read+'</td><td class="n">'+s.rep+'</td><td class="wam-sub">'+wamE(r.status==='done'?'':r.status)+' '+wamE(r.note||'')+'</td></tr>'; }).join('')+'</tbody></table></div>':'<div class="wm-empty">Not sent yet</div>')+'</div>'
    +'<div class="wm-box"><div class="wm-bh"><i class="fa-solid fa-users"></i> Each CP</div>'+(msgs.length?'<div class="cpm-tw" style="border:0;max-height:480px;overflow:auto"><table class="cpm-t"><thead><tr><th>CP</th><th>Delivered</th><th>Read</th><th>Tapped</th><th>Replied</th></tr></thead><tbody>'
      +msgs.map(m=>{ const ct=wamContact(m.contact_id); return '<tr><td><div class="wm-tn">'+wamAv(wamCpName(ct),28)+'<div><b>'+wamE(wamCpName(ct))+'</b><span>'+wamE(wamNum(ct&&ct.wa_number))+'</span></div></div>'+(m.status==='failed'?'<div class="wam-sub" style="color:#b91c1c">'+wamE(m.error||'Failed')+'</div>':'')+'</td><td>'+tk(m.delivered_at)+'</td><td>'+tk(m.read_at)+'</td><td>'+tk(m.clicked_at)+'</td><td>'+tk(m.replied_at)+'</td></tr>'; }).join('')+'</tbody></table></div>':'<div class="wm-empty">No messages yet</div>')+'</div></div>'
    +'<div><div class="wm-box"><div class="wm-bh"><i class="fa-solid fa-circle-info"></i> Details</div><div class="wm-sec">'
    +[['When',wamE(wamWhen(c))],['To',wamE(wamAudText(c.audience))],['Template',wamE(t?t.name:'—')],['Made by',wamE(String(c.created_by||'').split('@')[0])]].map(x=>'<div class="wm-kv"><span>'+x[0]+'</span><div>'+x[1]+'</div></div>').join('')+'</div></div>'
    +(t?'<div class="wm-phone sm">'+wamBubble(t)+'</div>':'')+'</div></div>';
}

/* ================================================================ REPORTS - laid out like WhatsApp Templates > Deliveries */
function wamIso(d){ return new Date(d.getTime()-d.getTimezoneOffset()*6e4).toISOString().slice(0,10); }
function wamRange(){ const r=WAM.rr, t=new Date(), iso=wamIso(t);
  if(r.day) return {s:r.day,e:r.day};
  if(r.q==='custom'&&r.from) return {s:r.from,e:r.to||r.from};
  if(r.q==='today') return {s:iso,e:iso};
  if(r.q==='yest'){ const y=wamIso(new Date(t.getTime()-864e5)); return {s:y,e:y}; }
  const n=+r.q||30; return {s:wamIso(new Date(t.getTime()-(n-1)*864e5)),e:iso}; }
const WAM_RV=['Templates','Send & Schedule','CPs','Team'];
async function wamReports(b){
  const R=wamRange(), r=WAM.rr, sh=iso=>new Date(iso+'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  b.innerHTML='<div class="wm-bar"><div class="wm-seg">'+[['today','Today'],['yest','Yesterday'],['7','Last 7 days'],['14','Last 14 days'],['30','Last 30 days'],['90','Last 90 days']].map(x=>'<button class="'+(r.q===x[0]&&!r.day?'on':'')+'" onclick="WAM.rr.q=\''+x[0]+'\';WAM.rr.day=null;wamReports($(\'wamBody\'))">'+x[1]+'</button>').join('')
    +'<button class="'+(r.q==='custom'&&!r.day?'on':'')+'" onclick="wamRepCustom(this)"><i class="fa-regular fa-calendar"></i> Custom</button></div><span class="wam-sub" style="margin-left:6px">'+sh(R.s)+(R.e!==R.s?' – '+sh(R.e):'')+'</span>'
    +(r.day?'<button class="wm-clr" onclick="WAM.rr.day=null;wamReports($(\'wamBody\'))">'+sh(r.day)+' <i class="fa-solid fa-xmark"></i></button>':'')
    +'<span class="cpm-sp"></span><button class="cpm-btn" onclick="wamRepXls()"><i class="fa-solid fa-file-arrow-down"></i> Download report</button></div><div id="wamRep">'+WAM_LOAD+'</div>';
  const from=new Date(R.s+'T00:00:00').toISOString(), to=new Date(R.e+'T23:59:59.999').toISOString();
  const msgs=await wamAll(()=>W().from('messages').select('id,contact_id,conversation_id,direction,sender_kind,sent_by,campaign_id,template_id,status,created_at,read_at,delivered_at,clicked_at,replied_at').gte('created_at',from).lte('created_at',to).order('id'));
  const E=$('wamRep'); if(!E) return; WAM.rmsgs=msgs;
  const out=msgs.filter(m=>m.direction==='out'), S=wamStats(out);
  // by day
  const days=[]; for(let d=new Date(R.s+'T00:00:00');wamIso(d)<=R.e;d=new Date(d.getTime()+864e5)) days.push(wamIso(d));
  const byD={}; out.forEach(m=>{ const k=wamIso(new Date(m.created_at)); (byD[k]=byD[k]||[]).push(m); });
  E.innerHTML=wamStatCards(S)+(days.length>1?'<div class="wm-box"><div class="wm-bh"><b>By day</b> <span class="wam-sub">'+sh(R.s)+' – '+sh(R.e)+'</span><span class="cpm-sp"></span><span class="wm-lg"><i style="background:'+WAM_C.sent+'"></i>Sent <i style="background:'+WAM_C.del+'"></i>Delivered <i style="background:'+WAM_C.read+'"></i>Read</span><span class="wam-sub" style="margin-left:12px">Click a bar for that day</span></div>'+wamChart(days,byD)+'</div>':'')
    +'<div class="wm-bar" style="margin-top:14px"><div class="wm-chips">'+WAM_RV.map((x,i)=>'<button class="'+(r.view===i?'on':'')+'" onclick="WAM.rr.view='+i+';wamRepTable()">'+x+'</button>').join('')+'</div></div><div id="wamRepT"></div>';
  wamRepTable();
}
window.wamRepCustom=function(btn){ const R=wamRange(); cpmPopShow(btn,'<div class="cpm-ph">Choose the dates</div><div style="padding:8px 10px 10px"><label class="wam-l" style="margin-top:0">From</label><input type="date" id="wrF" class="wam-in" value="'+R.s+'"><label class="wam-l">To</label><input type="date" id="wrT" class="wam-in" value="'+R.e+'">'
  +'<button class="cpm-btn wam-pri" style="width:100%;justify-content:center;margin-top:10px" onclick="const f=wamVal(\'wrF\'),t=wamVal(\'wrT\');if(!f)return;cpmPopClose();WAM.rr={q:\'custom\',from:f<=(t||f)?f:t,to:f<=(t||f)?(t||f):f,day:null,view:WAM.rr.view};wamReports($(\'wamBody\'))">Show</button></div>',240); };
function wamChart(days,byD){
  const W_=1000, H=230, pl=34, pb=24, pt=10, n=days.length, gw=(W_-pl-6)/n, bw=Math.max(1.5,Math.min(9,gw/4.2));
  const vals=days.map(d=>wamStats(byD[d]||[])), mx=Math.max(4,...vals.map(v=>v.sent)), nice=Math.ceil(mx/4)*4, y=v=>pt+(H-pt-pb)*(1-v/nice);
  let s='<svg class="wm-chart" viewBox="0 0 '+W_+' '+H+'" preserveAspectRatio="none">';
  for(let i=0;i<=4;i++){ const v=nice*i/4; s+='<line x1="'+pl+'" x2="'+W_+'" y1="'+y(v)+'" y2="'+y(v)+'" stroke="#eef2f7"/><text x="'+(pl-6)+'" y="'+(y(v)+3)+'" text-anchor="end">'+Math.round(v)+'</text>'; }
  const every=Math.ceil(n/14);
  days.forEach((d,i)=>{ const v=vals[i], x0=pl+i*gw+(gw-bw*3-2)/2, lbl=new Date(d+'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'});
    s+='<g class="bar" onclick="WAM.rr.day=\''+d+'\';wamReports($(\'wamBody\'))"><title>'+lbl+' - sent '+v.sent+', delivered '+v.del+', read '+v.read+'</title><rect x="'+(pl+i*gw)+'" y="'+pt+'" width="'+gw+'" height="'+(H-pt-pb)+'" fill="transparent"/>'
      +[[v.sent,WAM_C.sent],[v.del,WAM_C.del],[v.read,WAM_C.read]].map((b,j)=>'<rect x="'+(x0+j*(bw+1))+'" y="'+y(b[0])+'" width="'+bw+'" height="'+Math.max(0,H-pb-y(b[0]))+'" rx="1.5" fill="'+b[1]+'"/>').join('')+'</g>';
    if(i%every===0) s+='<text x="'+(pl+i*gw+gw/2)+'" y="'+(H-6)+'" text-anchor="middle">'+lbl+'</text>'; });
  return s+'</svg>'; }
function wamRepRows(){ const msgs=WAM.rmsgs||[], out=msgs.filter(m=>m.direction==='out'), v=WAM.rr.view;
  if(v===0){ const g={}; out.forEach(m=>{ if(m.template_id) (g[m.template_id]=g[m.template_id]||[]).push(m); });
    return Object.keys(g).map(id=>({t:WAM.templates.find(x=>x.id===+id)||{id:+id,name:'(deleted template)'},s:wamStats(g[id])})).sort((a,c)=>c.s.sent-a.s.sent); }
  if(v===1){ const g={}; out.forEach(m=>{ if(m.campaign_id) (g[m.campaign_id]=g[m.campaign_id]||[]).push(m); });
    return Object.keys(g).map(id=>({c:WAM.campaigns.find(x=>x.id===+id)||{id:+id,name:'(deleted)'},s:wamStats(g[id])})).sort((a,c)=>c.s.sent-a.s.sent); }
  if(v===2){ const per={}; msgs.forEach(m=>{ const p=per[m.contact_id]||(per[m.contact_id]={ct:wamContact(m.contact_id),o:[],inn:0,last:null}); if(m.direction==='out') p.o.push(m); else { p.inn++; if(!p.last||m.created_at>p.last) p.last=m.created_at; } });
    return Object.values(per).filter(p=>p.ct).map(p=>Object.assign(p,{s:wamStats(p.o)})).sort((a,c)=>(c.inn+c.s.click)-(a.inn+a.s.click)||c.s.read-a.s.read); }
  const by={}, conv={}; msgs.forEach(m=>{ (conv[m.conversation_id]=conv[m.conversation_id]||[]).push(m); });
  Object.values(conv).forEach(L=>{ L.sort((a,c)=>a.id-c.id); let waitFrom=null; L.forEach(m=>{ if(m.direction==='in'){ if(!waitFrom) waitFrom=m.created_at; return; }
    if(m.sender_kind!=='human'||!m.sent_by) return; const e=by[m.sent_by]||(by[m.sent_by]={who:m.sent_by,n:0,convs:new Set(),rt:[]}); e.n++; e.convs.add(m.conversation_id);
    if(waitFrom){ e.rt.push((new Date(m.created_at)-new Date(waitFrom))/60000); waitFrom=null; } }); });
  WAM.convs.forEach(c=>{ if(c.assigned_to&&wamWaiting(c)){ const e=by[c.assigned_to]||(by[c.assigned_to]={who:c.assigned_to,n:0,convs:new Set(),rt:[]}); e.pend=(e.pend||0)+1; } });
  return Object.values(by).sort((a,c)=>c.n-a.n); }
function wamFmtMin(x){ return x<60?Math.round(x)+' min':x<1440?Math.round(x/6)/10+' h':Math.round(x/144)/10+' days'; }
window.wamRepTable=function(){ const T=$('wamRepT'); if(!T) return; const v=WAM.rr.view, rows=wamRepRows();
  document.querySelectorAll('#wamRep .wm-chips button').forEach((b,i)=>b.classList.toggle('on',i===v));
  const pc=(a,b,red)=>'<b'+(red&&a?' style="color:#dc2626"':'')+'>'+wamN(a)+'</b><span>'+(b?wamPct(a,b):'')+'</span>';
  const head=cols=>'<div class="wm-rt"><table><thead><tr>'+cols.map((c,i)=>'<th'+(i>=(v===3?1:1)?' class="n"':'')+'>'+c+'</th>').join('')+'</tr></thead><tbody>';
  if(!rows.length){ T.innerHTML='<div class="card card-pad wm-empty">Nothing in this period</div>'; return; }
  if(v===0){ T.innerHTML=head(['Template','Sent','Delivered','Read','Clicked','Replied','Not delivered'])+rows.map(x=>{ const t=x.t, s=x.s, btn=(t.buttons||[]);
      return '<tr><td><div class="wm-tn">'+wamThumb(t,44)+'<div><b class="one">'+wamE(String(t.body||t.name).split('\n')[0].replace(/[*_~]/g,'').slice(0,70))+'</b><span>'+wamE(t.name)+(t.is_sample?' · sample':'')+'</span>'
        +(btn.length?'<div class="wm-bchips">'+btn.map(b=>b.type==='url'?'<em class="u">'+wamE(b.text)+' · '+s.click+'</em>':b.type==='phone'?'<em class="off" title="WhatsApp does not report call taps">'+wamE(b.text)+' · not counted</em>':'<em>'+wamE(b.text)+'</em>').join('')+'</div>':'')+'</div></div></td>'
        +'<td class="n">'+pc(s.sent)+'</td><td class="n">'+pc(s.del,s.sent)+'</td><td class="n">'+pc(s.read,s.del)+'</td><td class="n">'+pc(s.click,s.read)+'</td><td class="n">'+pc(s.rep,s.read)+'</td><td class="n">'+pc(s.nd,0,1)+'</td></tr>'; }).join('')+'</tbody></table></div>'; return; }
  if(v===1){ T.innerHTML=head(['Send & Schedule','Sent','Delivered','Read','Clicked','Replied','Not delivered'])+rows.map(x=>{ const c=x.c, s=x.s, t=WAM.templates.find(y=>y.id===c.template_id);
      return '<tr style="cursor:pointer" onclick="navTo(\'cp_monitor/w/'+WT.send+'/'+c.id+'\')"><td><div class="wm-tn">'+wamThumb(t,40)+'<div><b>'+wamE(c.name)+'</b><span>'+wamE(wamWhen(c))+'</span></div></div></td><td class="n">'+pc(s.sent)+'</td><td class="n">'+pc(s.del,s.sent)+'</td><td class="n">'+pc(s.read,s.del)+'</td><td class="n">'+pc(s.click,s.read)+'</td><td class="n">'+pc(s.rep,s.read)+'</td><td class="n">'+pc(s.nd,0,1)+'</td></tr>'; }).join('')+'</tbody></table></div>'; return; }
  if(v===2){ T.innerHTML=head(['CP','Got','Read','Tapped','Replied to','Wrote to us','Last message','How engaged'])+rows.map(p=>{ const s=p.s, eng=!s.sent&&!p.inn?'—':p.inn>=2||s.click>=2?'<span class="wm-eng hi">Very engaged</span>':p.inn||s.click?'<span class="wm-eng md">Engaged</span>':s.read?'<span class="wm-eng lo">Reads only</span>':'<span class="wm-eng no">Not engaging</span>';
      return '<tr><td><div class="wm-tn">'+wamAv(wamCpName(p.ct),32)+'<div><b>'+wamE(wamCpName(p.ct))+'</b><span>'+wamE((p.ct.person&&p.ct.person!==wamCpName(p.ct)?p.ct.person+' · ':'')+wamNum(p.ct.wa_number))+'</span></div></div></td><td class="n">'+wamN(s.sent)+'</td><td class="n">'+pc(s.read,s.del)+'</td><td class="n">'+pc(s.click,s.read)+'</td><td class="n">'+pc(s.rep,s.read)+'</td><td class="n"><b>'+p.inn+'</b></td><td class="n">'+wamE(p.last?wamTime(p.last):'—')+'</td><td class="n">'+eng+'</td></tr>'; }).join('')+'</tbody></table></div>'; return; }
  T.innerHTML=head(['Team member','Replies sent','CPs handled','Average reply time','Waiting now'])+rows.map(e=>'<tr><td><div class="wm-tn">'+wamAv(e.who,30)+'<b>'+wamE(String(e.who).split('@')[0])+'</b></div></td><td class="n"><b>'+e.n+'</b></td><td class="n">'+e.convs.size+'</td><td class="n">'+(e.rt.length?wamFmtMin(e.rt.reduce((a,b)=>a+b,0)/e.rt.length):'—')+'</td><td class="n">'+(e.pend?'<b style="color:#b45309">'+e.pend+'</b>':'0')+'</td></tr>').join('')+'</tbody></table></div><div class="wam-note">Reply time = from the CP\'s first unanswered message to the team member\'s reply.</div>';
};
window.wamRepXls=async function(){
  try{ if(typeof XLSX==='undefined'){ await new Promise((res,rej)=>{ const s=document.createElement('script'); s.src='https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js'; s.onload=res; s.onerror=rej; document.head.appendChild(s); }); } }
  catch(e){ toast('Could not load the Excel maker - check the internet connection','err'); return; }
  const R=wamRange(), rows=wamRepRows(), v=WAM.rr.view, st=s=>[s.sent,s.del,s.read,s.click,s.rep,s.nd];
  const H=['Sent','Delivered','Read','Clicked','Replied','Not delivered'];
  const aoa=v===0?[['Template','First line'].concat(H)].concat(rows.map(x=>[x.t.name,String(x.t.body||'').split('\n')[0]].concat(st(x.s))))
    :v===1?[['Send & Schedule','When'].concat(H)].concat(rows.map(x=>[x.c.name,wamWhen(x.c)].concat(st(x.s))))
    :v===2?[['CP','Number','Got','Read','Tapped','Replied to','Wrote to us','Last message']].concat(rows.map(p=>[wamCpName(p.ct),wamNum(p.ct.wa_number),p.s.sent,p.s.read,p.s.click,p.s.rep,p.inn,p.last?wamTime(p.last):'']))
    :[['Team member','Replies sent','CPs handled','Average reply (minutes)','Waiting now']].concat(rows.map(e=>[e.who,e.n,e.convs.size,e.rt.length?Math.round(e.rt.reduce((a,b)=>a+b,0)/e.rt.length):'',e.pend||0]));
  const ws=XLSX.utils.aoa_to_sheet([['WhatsApp Monitoring - '+WAM_RV[v]+' - '+R.s+(R.e!==R.s?' to '+R.e:'')],[]].concat(aoa));
  ws['!cols']=aoa[0].map((h,i)=>({wch:i===0?34:i===1&&v<2?50:14}));
  const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,WAM_RV[v].replace(/[^A-Za-z ]/g,'').slice(0,28));
  XLSX.writeFile(wb,'WhatsApp Monitoring - '+WAM_RV[v].replace(/&/g,'and')+' - '+R.s+(R.e!==R.s?' to '+R.e:'')+'.xlsx'); };

/* ================================================================ SETTINGS: number, contacts, groups, rules, sample data */
const WAM_SET=['Number','Contacts','Groups','Rules','Sample data'];
async function wamSettings(b){
  b.innerHTML='<div class="wm-bar"><div class="wm-seg">'+WAM_SET.map((r,i)=>'<button class="'+(WAM.set===i?'on':'')+'" onclick="WAM.set='+i+';wamSettings($(\'wamBody\'))">'+r+'</button>').join('')+'</div></div><div id="wamSet"></div>';
  await [wamSetNumber,wamSetContacts,wamSetGroups,wamSetRules,wamSetSamples][WAM.set]($('wamSet'));
}
async function wamSetNumber(E){
  const s=WAM.settings; let phones=[];
  try{ const a=await sb.schema('camp').from('wa_accounts').select('id,name,phones').order('name'); (a.data||[]).forEach(x=>(x.phones||[]).forEach(p=>phones.push({waba:x.id,acc:x.name,id:p.id,name:p.verified_name,num:p.display_phone_number,q:p.quality_rating,st:p.status}))); }catch(_e){}
  E.innerHTML='<div class="wm-box" style="max-width:720px"><div class="wm-bh"><i class="fa-brands fa-whatsapp"></i> The official Jain Group number</div><div class="wm-sec">'
    +(s.phone_number_id?'<div class="wam-cur"><i class="fa-brands fa-whatsapp"></i><div><b>'+wamE(s.display_name||'')+'</b> · '+wamE(s.display_number||'')+'<div class="wam-sub">WhatsApp account '+wamE(s.waba_id)+' · number id '+wamE(s.phone_number_id)+'</div></div></div>':'<div class="wam-sub">No number chosen yet.</div>')
    +(phones.length?'<label class="wam-l">Choose from Jain Group\'s WhatsApp numbers</label><select id="wsNum" class="wam-in"><option value="">Choose…</option>'+phones.map((p,i)=>'<option value="'+i+'"'+(p.id===s.phone_number_id?' selected':'')+'>'+wamE(p.name+' - '+p.num+' ('+p.acc+', quality '+(p.q||'?')+(p.st&&p.st!=='CONNECTED'?', '+p.st:'')+')')+'</option>').join('')+'</select>'
      :'<div class="wam-note">The list of Jain Group numbers could not be read with your access. Ask an administrator to choose the number.</div>')
    +'<button class="cpm-btn wam-pri" style="margin-top:10px" onclick="wamNumSave()">Save</button></div></div>';
  window.WAM_PH=phones;
}
window.wamNumSave=async function(){ const i=wamVal('wsNum'); if(i==='') return toast('Choose a number','warn'); const p=WAM_PH[+i];
  const row={id:1,waba_id:p.waba,phone_number_id:p.id,display_number:p.num,display_name:p.name,updated_by:state.email,updated_at:new Date().toISOString()};
  const r=await W().from('settings').upsert(row).select().single(); if(r.error) return toast(r.error.message,'err'); WAM.settings=r.data; toast('Saved','ok'); renderPage(); };
async function wamSetContacts(E){
  const q=(WAM.cq||'').toLowerCase();
  const L=WAM.contacts.filter(c=>!q||(wamCpName(c)+' '+(c.person||'')+' '+c.wa_number).toLowerCase().includes(q));
  E.innerHTML='<div class="wm-bar"><div class="cpm-search"><i class="fa-solid fa-magnifying-glass"></i><input placeholder="Search" value="'+wamE(WAM.cq||'')+'" oninput="WAM.cq=this.value;wamSetContacts($(\'wamSet\'));const i=document.querySelector(\'#wamSet .cpm-search input\');i.focus();i.setSelectionRange(i.value.length,i.value.length)"></div><span class="wam-sub">'+WAM.contacts.length+' numbers · '+WAM.contacts.filter(wamEligible).length+' can be messaged · '+WAM.contacts.filter(c=>c.opted_out_at).length+' opted out</span><span class="cpm-sp"></span>'
    +'<button class="cpm-btn" onclick="wamCtBulk()"><i class="fa-solid fa-file-import"></i> Add many</button><button class="cpm-btn wam-pri" onclick="wamCtForm()"><i class="fa-solid fa-plus"></i> Add number</button></div>'
    +(L.length?'<div class="cpm-tw"><table class="cpm-t"><thead><tr><th>CP</th><th>Person</th><th>WhatsApp</th><th>Agreed to messages</th><th>Status</th><th></th></tr></thead><tbody>'
      +L.map(c=>'<tr><td><div class="wm-tn">'+wamAv(wamCpName(c),30)+'<div><b>'+wamE(wamCpName(c))+'</b>'+(c.is_sample?' '+WAM_SAMPLE:'')+'<span>'+wamE(c.partner_id?'CP ID '+c.partner_id:'Not a CP record')+'</span></div></div></td><td>'+wamE(c.person||'—')+(c.role?' <span class="wam-sub">'+wamE(c.role)+'</span>':'')+'</td><td>'+wamE(wamNum(c.wa_number))+'</td><td>'+(c.consent?'<span style="color:#15803d"><i class="fa-solid fa-check"></i> Yes</span> <span class="wam-sub">'+wamE(c.consent_source||'')+'</span>':'<span style="color:#b45309">No</span>')+'</td>'
        +'<td>'+(c.opted_out_at?'<span style="color:#b91c1c">Opted out '+wamE(fmtDate(c.opted_out_at))+'</span>':'Active')+'</td><td style="text-align:right"><button class="wm-ib" onclick="wamCtForm('+c.id+')"><i class="fa-regular fa-pen-to-square"></i></button></td></tr>').join('')+'</tbody></table></div>'
      :'<div class="card card-pad wm-empty">No CP numbers yet. Add them one by one, or many at once.</div>');
}
function wamNorm(n){ let d=String(n||'').replace(/\D/g,''); if(d.length===10) d='91'+d; if(d.length===11&&d[0]==='0') d='91'+d.slice(1); return /^[0-9]{11,15}$/.test(d)?d:''; }
function wamCpOptions(sel){ return '<option value="">Choose the CP…</option>'+Object.values(WAM.partners).sort((a,b)=>String(a.name).localeCompare(String(b.name))).map(p=>'<option value="'+p.id+'"'+(p.id===sel?' selected':'')+'>'+wamE(p.name+(p.firm&&p.firm!==p.name?' ('+p.firm+')':'')+' · ID '+p.id+(p.active?'':' · inactive'))+'</option>').join(''); }
window.wamCtForm=function(id){ const c=id?wamContact(id):{consent:false};
  wamModal(id?'Edit number':'Add a CP WhatsApp number','<label class="wam-l">Channel Partner <span>from CP Monitoring\'s list - no new CP is created</span></label><select id="wfP" class="wam-in">'+wamCpOptions(c.partner_id)+'</select>'
    +'<div class="wam-2"><div><label class="wam-l">Person</label><input id="wfPe" class="wam-in" value="'+wamE(c.person||'')+'"></div><div><label class="wam-l">Role</label><input id="wfR" class="wam-in" value="'+wamE(c.role||'')+'" placeholder="Owner / Executive"></div></div>'
    +'<label class="wam-l">WhatsApp number</label><input id="wfN" class="wam-in" value="'+wamE(c.wa_number?'+'+c.wa_number:'')+'" placeholder="+91 98300 12345">'
    +'<label class="wam-ck" style="margin-top:10px"><input type="checkbox" id="wfC" '+(c.consent?'checked':'')+'> The CP has agreed to get WhatsApp messages from Jain Group</label>'
    +'<label class="wam-l">How they agreed</label><select id="wfS" class="wam-in">'+['','CP onboarding form','CP portal','Written / email','Verbal (recorded)','Messaged us first','Own number (test)'].map(o=>'<option'+(o===(c.consent_source||'')?' selected':'')+'>'+o+'</option>').join('')+'</select>'
    +(id?'<label class="wam-ck" style="margin-top:10px"><input type="checkbox" id="wfO" '+(c.opted_out_at?'checked':'')+'> Opted out (no more sends)</label>':'')
    +'<label class="wam-l">Notes</label><input id="wfNo" class="wam-in" value="'+wamE(c.notes||'')+'">'
    +'<div style="display:flex;gap:8px;margin-top:12px"><button class="cpm-btn wam-pri" onclick="wamCtSave('+(id||0)+')">Save</button>'+(id?'<button class="cpm-btn" style="color:#b91c1c" onclick="wamCtDel('+id+')">Delete</button>':'')+'</div>'); };
window.wamCtSave=async function(id){ const num=wamNorm(wamVal('wfN')); if(!num) return toast('Enter a valid mobile number','warn'); const pid=+wamVal('wfP')||null; const old=id?wamContact(id):null;
  if(!pid&&!(old&&old.is_sample)) return toast('Choose the CP','warn');
  const cons=$('wfC').checked, src=wamVal('wfS'); if(cons&&!src) return toast('Say how the CP agreed','warn');
  if(cons&&old&&old.is_sample) return toast('A sample number cannot be messaged','warn');
  const oo=$('wfO')?$('wfO').checked:false;
  const row={partner_id:pid,person:wamVal('wfPe')||null,role:wamVal('wfR')||null,wa_number:num,consent:cons,consent_source:cons?src:null,consent_at:cons?(old&&old.consent_at||new Date().toISOString()):null,opted_out_at:oo?(old&&old.opted_out_at||new Date().toISOString()):null,notes:wamVal('wfNo')||null,updated_at:new Date().toISOString()};
  const r=id?await W().from('contacts').update(row).eq('id',id).select().single():await W().from('contacts').insert(row).select().single();
  if(r.error) return toast(/duplicate|unique/i.test(r.error.message)?'This number is already added':r.error.message,'err');
  const i=WAM.contacts.findIndex(x=>x.id===r.data.id); if(i>=0) WAM.contacts[i]=r.data; else WAM.contacts.push(r.data); wamModalClose(); toast('Saved','ok'); wamSetContacts($('wamSet')); };
window.wamCtDel=async function(id){ if(!confirm('Delete this number? Its conversation and messages are deleted too.')) return; const r=await W().from('contacts').delete().eq('id',id); if(r.error) return toast(r.error.message,'err');
  WAM.contacts=WAM.contacts.filter(x=>x.id!==id); WAM.convs=WAM.convs.filter(x=>x.contact_id!==id); wamModalClose(); wamSetContacts($('wamSet')); };
window.wamCtBulk=function(){ wamModal('Add many numbers','<div class="wam-sub">Paste from Excel - one line per number: <b>CP ID or CP name</b>, <b>person</b>, <b>WhatsApp number</b>. Separate with a tab or comma.</div>'
  +'<textarea id="wbT" class="wam-in" rows="8" placeholder="12, Rahul Sen, 9830012345&#10;Skyline Realty, Priya, +91 98300 54321"></textarea>'
  +'<label class="wam-ck" style="margin-top:8px"><input type="checkbox" id="wbC"> All of these CPs have agreed to get WhatsApp messages</label><label class="wam-l">How they agreed</label><select id="wbS" class="wam-in">'+['','CP onboarding form','CP portal','Written / email','Verbal (recorded)'].map(o=>'<option>'+o+'</option>').join('')+'</select>'
  +'<button class="cpm-btn" style="margin-top:10px" onclick="wamCtBulkCheck()">Check</button><div id="wbOut"></div>',680); };
window.wamCtBulkCheck=function(){
  const lines=wamVal('wbT').split(/\r?\n/).map(l=>l.trim()).filter(Boolean), P=Object.values(WAM.partners), have=new Set(WAM.contacts.map(c=>c.wa_number));
  const rows=lines.map(l=>{ const p=l.split(/\t|,/).map(x=>x.trim()); const key=p[0]||'', num=wamNorm(p[p.length-1]), person=p.length>2?p.slice(1,-1).join(' '):'';
    let cp=/^\d+$/.test(key)?WAM.partners[+key]:null; if(!cp){ const k=key.toLowerCase(); const m=P.filter(x=>String(x.name).toLowerCase()===k||String(x.firm||'').toLowerCase()===k); if(m.length===1) cp=m[0]; else if(!m.length){ const m2=P.filter(x=>String(x.name).toLowerCase().includes(k)); if(m2.length===1) cp=m2[0]; } }
    return {line:l,cp,num,person,dup:num&&have.has(num)}; });
  window.WAM_BULK=rows; const ok=rows.filter(r=>r.cp&&r.num&&!r.dup);
  $('wbOut').innerHTML='<div class="cpm-tw" style="margin-top:10px;max-height:260px;overflow:auto"><table class="cpm-t"><thead><tr><th>Line</th><th>CP found</th><th>Number</th><th>Result</th></tr></thead><tbody>'
    +rows.map((r,i)=>'<tr><td>'+wamE(r.line)+'</td><td>'+(r.cp?wamE(r.cp.name+' · ID '+r.cp.id):'<select class="wam-in" style="height:30px" onchange="WAM_BULK['+i+'].cp=WAM.partners[+this.value]||null">'+wamCpOptions(null)+'</select>')+'</td><td>'+(r.num?'+'+r.num:'<span style="color:#b91c1c">invalid</span>')+'</td><td>'+(r.dup?'Already added':!r.num?'Skipped':r.cp?'Will be added':'Pick the CP')+'</td></tr>').join('')+'</tbody></table></div>'
    +'<button class="cpm-btn wam-pri" style="margin-top:10px" onclick="wamCtBulkSave()">Add '+ok.length+' (and any CP picked above)</button>'; };
window.wamCtBulkSave=async function(){ const cons=$('wbC').checked, src=wamVal('wbS'); if(cons&&!src) return toast('Say how they agreed','warn');
  const rows=(WAM_BULK||[]).filter(r=>r.cp&&r.num&&!r.dup), seen=new Set(); const ins=rows.filter(r=>!seen.has(r.num)&&seen.add(r.num)).map(r=>({partner_id:r.cp.id,person:r.person||null,wa_number:r.num,consent:cons,consent_source:cons?src:null,consent_at:cons?new Date().toISOString():null}));
  if(!ins.length) return toast('Nothing to add','warn'); const r=await W().from('contacts').insert(ins).select(); if(r.error) return toast(r.error.message,'err');
  WAM.contacts=WAM.contacts.concat(r.data); wamModalClose(); toast(r.data.length+' numbers added','ok'); wamSetContacts($('wamSet')); };
async function wamSetGroups(E){
  E.innerHTML='<div class="wm-bar"><span class="wam-sub">A group is a saved list of CP numbers, e.g. "Top 20 CPs" or "Gurukul CPs" - pick it when you send.</span><span class="cpm-sp"></span><button class="cpm-btn wam-pri" onclick="wamGrForm()"><i class="fa-solid fa-plus"></i> New group</button></div>'
    +(WAM.groups.length?'<div class="cpm-tw"><table class="cpm-t"><thead><tr><th>Group</th><th>About</th><th class="n">Numbers</th><th></th></tr></thead><tbody>'+WAM.groups.map(g=>'<tr><td class="b">'+wamE(g.name)+'</td><td>'+wamE(g.description||'')+'</td><td class="n">'+WAM.members.filter(m=>m.group_id===g.id).length+'</td><td style="text-align:right"><button class="wm-ib" onclick="wamGrForm('+g.id+')"><i class="fa-regular fa-pen-to-square"></i></button></td></tr>').join('')+'</tbody></table></div>'
      :'<div class="card card-pad wm-empty">No groups yet.</div>');
}
window.wamGrForm=function(id){ const g=id?WAM.groups.find(x=>x.id===id):{}; const mem=new Set(WAM.members.filter(m=>m.group_id===id).map(m=>m.contact_id));
  wamModal(id?'Edit group':'New group','<label class="wam-l">Name</label><input id="wgN" class="wam-in" value="'+wamE(g.name||'')+'"><label class="wam-l">About</label><input id="wgD" class="wam-in" value="'+wamE(g.description||'')+'">'
    +'<label class="wam-l">Numbers in the group</label><div class="wam-list">'+(WAM.contacts.filter(c=>!c.is_sample).map(c=>'<label class="wam-ck"><input type="checkbox" class="wgM" value="'+c.id+'" '+(mem.has(c.id)?'checked':'')+'> '+wamE(wamCpName(c)+(c.person?' - '+c.person:'')+' ('+wamNum(c.wa_number)+')')+(wamEligible(c)?'':' <span class="wam-sub">not agreed / opted out</span>')+'</label>').join('')||'<div class="wam-sub">Add CP numbers first</div>')+'</div>'
    +'<div style="display:flex;gap:8px;margin-top:12px"><button class="cpm-btn wam-pri" onclick="wamGrSave('+(id||0)+')">Save</button>'+(id?'<button class="cpm-btn" style="color:#b91c1c" onclick="wamGrDel('+id+')">Delete group</button>':'')+'</div>',600); };
window.wamGrSave=async function(id){ const n=wamVal('wgN'); if(!n) return toast('Name the group','warn'); const row={name:n,description:wamVal('wgD')||null};
  const r=id?await W().from('groups').update(row).eq('id',id).select().single():await W().from('groups').insert(row).select().single(); if(r.error) return toast(/unique|duplicate/i.test(r.error.message)?'A group with this name exists':r.error.message,'err');
  const gid=r.data.id, want=[...document.querySelectorAll('.wgM:checked')].map(x=>+x.value);
  const d=await W().from('group_members').delete().eq('group_id',gid); if(d.error) return toast(d.error.message,'err');
  if(want.length){ const a=await W().from('group_members').insert(want.map(c=>({group_id:gid,contact_id:c}))); if(a.error) return toast(a.error.message,'err'); }
  const i=WAM.groups.findIndex(x=>x.id===gid); if(i>=0) WAM.groups[i]=r.data; else WAM.groups.push(r.data);
  WAM.members=WAM.members.filter(m=>m.group_id!==gid).concat(want.map(c=>({group_id:gid,contact_id:c}))); wamModalClose(); toast('Saved','ok'); wamSetGroups($('wamSet')); };
window.wamGrDel=async function(id){ if(!confirm('Delete this group? The numbers stay.')) return; const r=await W().from('groups').delete().eq('id',id); if(r.error) return toast(r.error.message,'err');
  WAM.groups=WAM.groups.filter(g=>g.id!==id); WAM.members=WAM.members.filter(m=>m.group_id!==id); wamModalClose(); wamSetGroups($('wamSet')); };
async function wamSetRules(E){ const s=WAM.settings;
  E.innerHTML='<div class="wm-box" style="max-width:640px"><div class="wm-sec"><label class="wam-l" style="margin-top:0">Opt-out words <span>a CP who sends one of these gets no more sends</span></label><input id="wrO" class="wam-in" value="'+wamE((s.optout_words||[]).join(', '))+'">'
    +'<div class="wam-2"><div><label class="wam-l">Office hours start</label><input type="time" id="wrS" class="wam-in" value="'+wamE(String(s.office_start||'10:00').slice(0,5))+'"></div><div><label class="wam-l">Office hours end</label><input type="time" id="wrE" class="wam-in" value="'+wamE(String(s.office_end||'21:00').slice(0,5))+'"></div></div>'
    +'<label class="wam-l">Sending speed <span>messages per minute</span></label><input type="number" min="1" max="1000" id="wrP" class="wam-in" value="'+wamE(s.send_per_minute||60)+'">'
    +'<button class="cpm-btn wam-pri" style="margin-top:12px" onclick="wamRulesSave()">Save</button></div></div>'; }
window.wamRulesSave=async function(){ const w=wamVal('wrO').split(',').map(x=>x.trim().toUpperCase()).filter(Boolean), p=Math.max(1,Math.min(1000,+wamVal('wrP')||60));
  const r=await W().from('settings').upsert({id:1,optout_words:w,office_start:wamVal('wrS')||'10:00',office_end:wamVal('wrE')||'21:00',send_per_minute:p,updated_by:state.email,updated_at:new Date().toISOString()}).select().single();
  if(r.error) return toast(r.error.message,'err'); WAM.settings=r.data; toast('Saved','ok'); };
async function wamSetSamples(E){ const t=WAM.templates.filter(x=>x.is_sample).length, c=WAM.contacts.filter(x=>x.is_sample).length, k=WAM.campaigns.filter(x=>x.is_sample).length;
  E.innerHTML='<div class="wm-box" style="max-width:640px"><div class="wm-bh"><i class="fa-solid fa-flask"></i> Sample data</div><div class="wm-sec">'
    +(t||c||k?'<div style="font-size:13.5px;line-height:1.6">Showing <b>'+t+'</b> sample templates, <b>'+c+'</b> sample CPs (fictional names, numbers in the unused +91 90000 range) and <b>'+k+'</b> sample sends with their delivered / read figures, so every screen can be seen filled in.<br><br>Nothing is ever sent to them: the sample numbers have no consent, sample sends are never switched on, and sample templates are never offered for sending.</div>'
      +'<button class="cpm-btn" style="margin-top:14px;color:#b91c1c" onclick="wamSamplesDel(this)"><i class="fa-regular fa-trash-can"></i> Remove all sample data</button>'
      :'<div class="wam-sub">No sample data. Every figure here is real.</div>')+'</div></div>'; }
window.wamSamplesDel=async function(btn){ if(!confirm('Remove all sample templates, CPs, chats and sends? Real data is not touched.')) return; btn.disabled=true;
  const r=await W().rpc('remove_samples'); if(r.error){ btn.disabled=false; return toast(r.error.message,'err'); } toast('Sample data removed','ok'); WAM=null; renderPage(); };

const WAM_CSS='<style>'
+'.wm-ban{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:#fff;border:1px solid var(--line);border-radius:12px;padding:8px 14px;margin:10px 0 2px;font-size:13px}.wm-ban>i{font-size:20px;color:#16a34a}.wm-ban.off>i{color:#94a3b8}'
+'.wm-live{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;font-weight:700;color:#15803d;background:#f0fdf4;border-radius:999px;padding:3px 10px}.wm-live i{width:7px;height:7px;border-radius:50%;background:#16a34a}.wm-ban.off .wm-live{color:#b45309;background:#fffbeb}.wm-ban.off .wm-live i{background:#f59e0b}'
+'.wm-smpban{margin-left:auto;font-size:12px;color:#7c3aed;background:#f5f3ff;border-radius:999px;padding:4px 12px}.wm-smpban a{color:#6d28d9;font-weight:700;cursor:pointer;text-decoration:underline}'
+'.wm-tabs .tab i{font-size:12px;margin-right:3px;opacity:.75}.wm-tb{background:#16a34a;color:#fff;border-radius:999px;font-size:10.5px;padding:1px 7px;margin-left:3px}'
+'.wm-smp{display:inline-block;font-size:10px;font-weight:700;color:#7c3aed;background:#f5f3ff;border:1px solid #ddd6fe;border-radius:999px;padding:0 7px;margin-left:4px;vertical-align:1px;white-space:nowrap}'
+'.wm-bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:14px 0 10px}.wm-bar .cpm-search{max-width:300px;flex:1 1 220px}'
+'.wm-seg{display:inline-flex;flex-wrap:wrap;gap:6px}.wm-seg button,.wm-chips button{border:1px solid var(--line);background:#fff;font:inherit;font-size:12.5px;font-weight:600;color:#334155;padding:7px 14px;border-radius:9px;cursor:pointer}'
+'.wm-seg button.on{background:#0f172a;border-color:#0f172a;color:#fff}.wm-chips{display:flex;flex-wrap:wrap;gap:6px}.wm-chips button{border-radius:999px;padding:6px 13px}.wm-chips button b{font-weight:700;color:#94a3b8;margin-left:2px}.wm-chips button.on{background:#0f172a;color:#fff;border-color:#0f172a}.wm-chips button.on b{color:#cbd5e1}'
+'.wm-stats{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px;margin:4px 0 14px}.wm-stat{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 16px}.wm-stat .l{display:flex;align-items:center;gap:6px;font-size:12px;color:#475569;font-weight:600}.wm-stat .l i{width:8px;height:8px;border-radius:50%}'
+'.wm-stat .v{font-size:25px;font-weight:700;color:#0f172a;margin-top:4px;letter-spacing:-.5px}.wm-stat .s{font-size:11.5px;color:#64748b;margin-top:1px}'
+'.wm-box{background:#fff;border:1px solid var(--line);border-radius:14px;margin-bottom:14px;overflow:hidden}.wm-bh{display:flex;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid #f1f5f9;font-size:13.5px;font-weight:700;color:#0f172a}.wm-bh>i{color:#0f766e}'
+'.wm-more{margin-left:auto;font-size:12px;font-weight:600;color:#0f766e;cursor:pointer}.wm-grid2{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:14px}'
+'.wm-li{display:flex;gap:10px;align-items:center;padding:10px 16px;border-bottom:1px solid #f8fafc;cursor:pointer}.wm-li:hover{background:#f8fafc}.wm-li .t{flex:1;min-width:0}.wm-li .t b{display:block;font-size:13px}.wm-li .t span{display:block;font-size:12px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wm-li em{font-style:normal;font-size:11px;color:#94a3b8;white-space:nowrap}'
+'.wm-empty{text-align:center;color:#64748b;padding:22px;font-size:13px;line-height:1.6}.wm-empty a{color:#0f766e;font-weight:600;cursor:pointer}.wm-empty>i{color:#16a34a;margin-right:4px}'
+'.wm-bk{display:grid;grid-template-columns:150px 1fr 32px;gap:10px;align-items:center;padding:7px 16px;font-size:12.5px;cursor:pointer}.wm-bk:hover{background:#f8fafc}.wm-bk div{height:8px;background:#f1f5f9;border-radius:99px;overflow:hidden}.wm-bk div i{display:block;height:100%;border-radius:99px}.wm-bk b{text-align:right}'
+'.wm-av{width:36px;height:36px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px}'
+'.wm-un{font-style:normal;background:#16a34a;color:#fff;border-radius:999px;font-size:10.5px;min-width:18px;height:18px;display:inline-flex;align-items:center;justify-content:center;padding:0 5px;flex:none}.wm-dot{width:9px;height:9px;border-radius:50%;background:#f59e0b;flex:none}'
+'.wm-tn{display:flex;gap:10px;align-items:center;min-width:0}.wm-tn b{display:block;font-size:13px}.wm-tn span{display:block;font-size:11.5px;color:#64748b}.wm-tn b.one{max-width:340px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
+'.wm-th{border-radius:8px;object-fit:cover;flex:none;display:block}.wm-th.ic{background:#f1f5f9;color:#64748b;display:flex;align-items:center;justify-content:center;font-size:15px}'
+'.wm-help{display:flex;gap:9px;align-items:flex-start;background:#f0f9ff;border:1px solid #e0f2fe;color:#075985;border-radius:10px;padding:9px 13px;font-size:12.5px;line-height:1.5;margin:0 0 12px}.wm-help.warn{background:#faf5ff;border-color:#ede9fe;color:#5b21b6}.wm-help>i{margin-top:3px}'
/* inbox */
+'.wm-inbox{display:grid;grid-template-columns:340px minmax(0,1fr) 290px;height:calc(100vh - 235px);min-height:520px;margin-top:12px;background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden}'
+'.wm-il{border-right:1px solid var(--line);display:flex;flex-direction:column;min-height:0}.wm-ilh{display:flex;gap:8px;padding:12px 12px 8px}.wm-ilh .cpm-search{flex:1;max-width:none}.wm-il .wm-chips{padding:0 12px 10px;border-bottom:1px solid var(--line)}.wm-il .wm-chips button{padding:4px 11px;font-size:12px}#wamList{overflow:auto;flex:1}'
+'.wm-ib{width:34px;height:34px;flex:none;border:1px solid var(--line);background:#fff;border-radius:9px;color:#475569;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;margin-left:4px}.wm-ib:hover{background:#f1f5f9;color:#0f766e}'
+'.wm-ci{display:flex;gap:11px;padding:11px 14px;cursor:pointer;border-bottom:1px solid #f1f5f9}.wm-ci:hover{background:#f8fafc}.wm-ci.on{background:#f0fdf4;box-shadow:inset 3px 0 #16a34a}'
+'.wm-cm{flex:1;min-width:0}.wm-cm .t{display:flex;justify-content:space-between;gap:6px;align-items:center}.wm-cm b{font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.wm-cm .t>span{font-size:11px;color:#94a3b8;flex:none}.wm-cm .t>span.g{color:#16a34a;font-weight:700}'
+'.wm-cm em{font-style:normal;font-size:12.5px;color:#64748b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:2px}.wm-cm .t2{display:flex;gap:6px;align-items:center;margin-top:3px;font-size:11px;color:#94a3b8}.wm-cm .t2:empty{display:none}'
+'.wm-ic{display:flex;flex-direction:column;min-height:0;background:#efeae2 url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2740%27 height=%2740%27%3E%3Ccircle cx=%272%27 cy=%272%27 r=%271%27 fill=%27%23e2dbd0%27/%3E%3C/svg%3E")}'
+'.wm-chh{display:flex;gap:10px;align-items:center;padding:10px 16px;background:#fff;border-bottom:1px solid var(--line)}.wm-chh b{font-size:14.5px}'
+'.wm-blank{margin:auto;text-align:center;color:#64748b;max-width:320px;font-size:13px;line-height:1.6;display:flex;flex-direction:column;align-items:center;gap:6px}.wm-blank i{font-size:44px;color:#16a34a;opacity:.5}.wm-blank b{color:#0f172a;font-size:15px}'
+'.wam-msgs{flex:1;overflow:auto;padding:16px 7%;display:flex;flex-direction:column;gap:5px}'
+'.wm-dsep{align-self:center;margin:8px 0}.wm-dsep span{background:#fff;border-radius:8px;font-size:11.5px;color:#54656f;padding:4px 12px;box-shadow:0 1px 1px rgba(0,0,0,.06)}'
+'.wam-b{max-width:62%;padding:6px 9px 5px;border-radius:9px;font-size:13.5px;box-shadow:0 1px 1px rgba(0,0,0,.08);background:#fff;align-self:flex-start}.wam-b.out{background:#d9fdd3;align-self:flex-end}'
+'.wam-b .tx{white-space:normal;word-wrap:break-word;line-height:1.42}.wam-b .mt{font-size:10.5px;color:#667781;text-align:right;margin-top:2px}.wam-b .mt span{margin-right:6px;font-weight:600}.wm-tt{font-size:10.5px;font-weight:700;color:#0f766e;margin-bottom:3px}.wm-bimg{display:block;width:100%;max-width:300px;border-radius:7px;margin-bottom:4px}'
+'.wam-file{display:block;cursor:pointer;color:#0f766e;font-weight:600;margin-bottom:4px}'
+'.wm-win{font-size:11.5px;color:#15803d;padding:6px 16px;background:#f0fdf4;border-top:1px solid var(--line)}.wm-win i{font-size:7px;vertical-align:2px;margin-right:4px}.wm-win.shut{color:#92400e;background:#fffbeb}.wm-win.shut i{font-size:11px;vertical-align:0}.wm-win.smp{color:#6d28d9;background:#f5f3ff}.wm-win.smp i{font-size:11px;vertical-align:0}'
+'.wam-rep{display:flex;gap:8px;align-items:flex-end;padding:10px 14px;background:#f0f2f5}.wam-rep textarea{flex:1;border:1px solid var(--line);border-radius:20px;padding:10px 16px;font:inherit;font-size:13.5px;resize:none;max-height:120px;line-height:1.35}.wam-rep .wm-ib{border-radius:50%;width:40px;height:40px;margin:0}'
+'.wam-send{width:42px;height:42px;flex:none;border-radius:50%;border:0;background:#16a34a;color:#fff;cursor:pointer;font-size:15px}.wam-send:hover{background:#15803d}'
+'.wm-id{border-left:1px solid var(--line);overflow:auto;background:#fcfcfd}.wm-idh{display:flex;flex-direction:column;align-items:center;gap:4px;padding:22px 16px 14px;border-bottom:1px solid var(--line);text-align:center}.wm-idh b{font-size:15px;margin-top:6px}.wm-idh span{font-size:12px;color:#64748b}'
+'.wm-sec{padding:12px 16px;border-bottom:1px solid #f1f5f9}.wm-kv{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;padding:4px 0}.wm-kv>span{color:#64748b;flex:none}.wm-kv>div{text-align:right}'
+'.wm-tag{display:inline-block;font-size:11px;background:#f1f5f9;color:#334155;border-radius:6px;padding:2px 7px;margin:1px 0;white-space:nowrap}.wm-tag.g{background:#f0fdf4;color:#15803d;font-weight:600}.wm-tag.wa{background:#ecfdf5;color:#047857}'
+'.wm-sel{display:flex;align-items:center;justify-content:space-between;cursor:pointer;text-align:left}'
/* buckets board */
+'.wm-board{display:flex;gap:12px;overflow-x:auto;padding:2px 2px 14px;align-items:flex-start;min-height:60vh}'
+'.wm-col{flex:0 0 268px;background:#f1f5f9;border-radius:14px;display:flex;flex-direction:column;max-height:calc(100vh - 260px);transition:background .12s,box-shadow .12s}.wm-col.over{background:#e0f2fe;box-shadow:inset 0 0 0 2px #38bdf8}'
+'.wm-colh{display:flex;gap:8px;align-items:flex-start;padding:12px 12px 10px;border-top:4px solid #64748b;border-radius:14px 14px 0 0}.wm-colh>div{flex:1;min-width:0}.wm-colh b{display:block;font-size:13.5px;color:#0f172a}.wm-colh span{display:block;font-size:11.5px;color:#64748b;line-height:1.35;margin-top:2px}'
+'.wm-colh>i{font-style:normal;font-weight:700;font-size:12px;border-radius:999px;padding:2px 9px}.wm-cards{overflow:auto;padding:0 10px 10px;display:flex;flex-direction:column;gap:8px;min-height:80px}'
+'.wm-kc{background:#fff;border:1px solid #e2e8f0;border-radius:11px;padding:10px 11px;cursor:grab;box-shadow:0 1px 2px rgba(15,23,42,.05);transition:box-shadow .12s,transform .12s}.wm-kc:hover{box-shadow:0 4px 12px rgba(15,23,42,.1)}.wm-kc.drag{opacity:.45;transform:rotate(1.5deg)}'
+'.wm-kc .h{display:flex;gap:8px;align-items:center}.wm-kc .h>div{flex:1;min-width:0}.wm-kc .h b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wm-kc .h span{display:block;font-size:11px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
+'.wm-kc .f{display:flex;flex-wrap:wrap;gap:4px;margin-top:8px}.wm-kc .p{font-size:11px;color:#64748b;margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
+'.wm-drop{border:2px dashed #cbd5e1;border-radius:10px;padding:18px;text-align:center;font-size:12px;color:#94a3b8}.wm-dotc{width:9px;height:9px;border-radius:50%;display:inline-block;margin-right:4px}'
/* templates */
+'.wm-tgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px}'
+'.wm-tc{background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden;cursor:pointer;display:flex;flex-direction:column;transition:box-shadow .12s,transform .12s}.wm-tc:hover{box-shadow:0 8px 22px rgba(15,23,42,.1);transform:translateY(-1px)}'
+'.wm-tcp{background:#efeae2;padding:14px 14px 12px;height:250px;overflow:hidden;position:relative}.wm-tcp:after{content:"";position:absolute;left:0;right:0;bottom:0;height:36px;background:linear-gradient(transparent,#efeae2)}'
+'.wm-tcp .ph-b{max-width:none;font-size:12px}.wm-tcp .ph-tx{font-size:12px;line-height:1.35}.wm-tcp .ph-b img{max-height:120px;object-fit:cover}.wm-tcp .ph-media{height:100px}.wm-tcp .ph-btn{max-width:none;font-size:12px;padding:6px}'
+'.wm-tcb{padding:11px 13px}.wm-tcb .n{display:flex;justify-content:space-between;gap:8px;align-items:center}.wm-tcb .n b{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
+'.wm-tcb .m{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:11.5px;color:#64748b;margin-top:5px}.wm-tcb .m .st{margin-left:auto}.wm-tcb .r{font-size:11.5px;color:#b91c1c;margin-top:5px}'
+'.wm-form{background:#fff;border:1px solid var(--line);border-radius:14px;padding:6px 0 10px}.wm-form.ro{pointer-events:none;opacity:.72}'
+'.wm-step{display:flex;gap:11px;align-items:center;padding:16px 20px 4px}.wm-step>i{font-style:normal;width:26px;height:26px;flex:none;border-radius:50%;background:#0f766e;color:#fff;font-size:12.5px;font-weight:700;display:flex;align-items:center;justify-content:center}'
+'.wm-step b{display:block;font-size:14.5px;color:#0f172a}.wm-step span{display:block;font-size:12px;color:#64748b}.wm-step.sm{padding:14px 0 6px}.wm-step.sm>i{width:22px;height:22px;font-size:11.5px}.wm-step.sm b{font-size:13.5px}'
+'.wm-fb{padding:4px 20px 16px 57px;border-bottom:1px solid #f1f5f9}.wm-fb:last-child{border-bottom:0}'
+'.wm-cat,.wm-ht{display:grid;gap:8px;margin-top:10px}.wm-cat{grid-template-columns:1fr 1fr}.wm-ht{grid-template-columns:repeat(5,minmax(0,1fr))}'
+'.wm-cat button,.wm-ht button{border:1.5px solid var(--line);background:#fff;border-radius:11px;padding:11px 12px;text-align:left;cursor:pointer;font:inherit;display:flex;flex-direction:column;gap:2px}.wm-ht button{align-items:center;text-align:center;padding:12px 6px}'
+'.wm-cat button i,.wm-ht button i{font-size:16px;color:#64748b;margin-bottom:4px}.wm-cat button b,.wm-ht button b{font-size:13px;color:#0f172a}.wm-cat button span,.wm-ht button span{font-size:11px;color:#64748b;line-height:1.3}'
+'.wm-cat button.on,.wm-ht button.on{border-color:#0f766e;background:#f0fdfa;box-shadow:0 0 0 3px rgba(15,118,110,.1)}.wm-cat button.on i,.wm-ht button.on i{color:#0f766e}'
+'.wm-drop2{display:flex;flex-direction:column;align-items:center;gap:3px;border:2px dashed #cbd5e1;border-radius:12px;padding:18px;margin-top:10px;cursor:pointer;text-align:center}.wm-drop2:hover{border-color:#0f766e;background:#f0fdfa}.wm-drop2 i{font-size:22px;color:#0f766e}.wm-drop2 b{font-size:13px}.wm-drop2 span{font-size:11.5px;color:#64748b}'
+'.wm-tb2{display:flex;flex-wrap:wrap;align-items:center;gap:5px;border:1px solid var(--line);border-bottom:0;border-radius:10px 10px 0 0;padding:6px 8px;background:#f8fafc;margin-top:8px}.wm-tb2>button{border:0;background:transparent;width:30px;height:28px;border-radius:6px;cursor:pointer;font-size:13px}.wm-tb2>button:hover{background:#e2e8f0}'
+'.wm-tb2>span{width:1px;height:18px;background:#cbd5e1;margin:0 4px}.wm-tb2 em{font-style:normal;font-size:11.5px;color:#64748b;margin-right:2px}.wm-tb2 .wm-fld{width:auto!important;border:1px solid #c7d2fe!important;background:#eef2ff!important;color:#4338ca;font-size:11.5px!important;font-weight:600;padding:0 9px;border-radius:999px!important;height:24px!important}'
+'.wm-ta{border-radius:0 0 10px 10px!important;min-height:150px;line-height:1.5}.wm-cnt{text-align:right;font-size:11px;color:#94a3b8;margin-top:3px}.wm-var{background:#e0e7ff;color:#3730a3;border-radius:4px;padding:0 3px;font-weight:600}'
+'.wm-vars{border:1px solid #e0e7ff;background:#f8faff;border-radius:10px;padding:8px 10px;margin-top:6px}.wm-vars>div{display:grid;grid-template-columns:48px 1fr 1fr;gap:8px;align-items:center;margin-top:6px}.wm-vars>.h{margin:0;font-size:11px;color:#64748b;font-weight:600}.wm-vars b{color:#4338ca;font-size:12.5px}'
+'.wm-addb{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}.wm-addb button{border:1.5px dashed #cbd5e1;background:#fff;border-radius:10px;padding:8px 14px;font:inherit;font-size:12.5px;font-weight:600;color:#334155;cursor:pointer}.wm-addb button:hover{border-color:#0f766e;color:#0f766e;background:#f0fdfa}'
+'.wm-btnr{display:grid;grid-template-columns:110px 1fr 1fr 36px;gap:8px;align-items:center;margin-bottom:8px;background:#f8fafc;border:1px solid var(--line);border-radius:10px;padding:8px}.wm-btnr .k{font-size:12px;font-weight:700;color:#0f766e}'
+'.wam-tpl{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:20px;margin-top:4px}.wam-prevw{position:sticky;top:76px;align-self:start}.wm-ptitle{font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px;text-align:center}'
+'.wm-phone{background:#efeae2;border-radius:26px;padding:0 12px 18px;min-height:380px;border:9px solid #111827;overflow:hidden}.wm-phone.sm{border-width:6px;border-radius:20px;padding:14px 12px;min-height:0}'
+'.wm-phh{display:flex;gap:8px;align-items:center;background:#075e54;color:#fff;margin:0 -12px 14px;padding:10px 12px}.wm-phh b{display:block;font-size:13px}.wm-phh span{display:block;font-size:10.5px;opacity:.8}.wm-phh>i{font-size:13px}'
+'.wm-chk{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-top:12px;font-size:12.5px}.wm-chk>b{display:block;margin-bottom:6px;font-size:13px}.wm-chk div{color:#94a3b8;padding:2px 0}.wm-chk div.ok{color:#15803d}.wm-chk div i{width:16px}'
+'.wm-acts{display:flex;gap:8px;margin-top:12px}.wm-acts .cpm-btn{flex:1;justify-content:center;height:42px}'
+'.ph-b{background:#fff;border-radius:0 9px 9px 9px;padding:4px;box-shadow:0 1px 1px rgba(0,0,0,.08);max-width:290px}.ph-b img{width:100%;border-radius:7px;display:block}.ph-media{height:150px;border-radius:7px;background:linear-gradient(135deg,#cbd5e1,#94a3b8);display:flex;align-items:center;justify-content:center;font-size:30px;color:#fff}'
+'.ph-doc{background:#f1f5f9;border-radius:7px;padding:12px;font-size:12.5px;font-weight:600}.ph-doc i{color:#dc2626}.ph-ht{font-weight:700;padding:6px 6px 0;font-size:14px}.ph-tx{padding:6px;font-size:13.5px;line-height:1.4;word-wrap:break-word}'
+'.ph-ft{padding:0 6px;font-size:11.5px;color:#8696a0}.ph-tm{text-align:right;font-size:10.5px;color:#8696a0;padding:0 6px 2px}.ph-btn{background:#fff;border-radius:9px;margin-top:3px;max-width:290px;text-align:center;padding:9px;color:#0284c7;font-size:13.5px;font-weight:500;box-shadow:0 1px 1px rgba(0,0,0,.08)}'
/* send & schedule */
+'.wm-kinds{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:14px 0 12px}.wm-kinds button{display:flex;gap:12px;align-items:center;text-align:left;background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px 16px;font:inherit;cursor:pointer;transition:box-shadow .12s,border-color .12s}'
+'.wm-kinds button:hover{border-color:#0f766e;box-shadow:0 6px 16px rgba(15,118,110,.12)}.wm-kinds button>i{width:40px;height:40px;flex:none;border-radius:11px;background:#f0fdfa;color:#0f766e;display:flex;align-items:center;justify-content:center;font-size:17px}'
+'.wm-kinds b{display:block;font-size:14px;color:#0f172a}.wm-kinds span{display:block;font-size:12px;color:#64748b;margin-top:1px}.wm-kinds em{margin-left:auto;color:#0f766e;font-style:normal}'
+'.wm-ct td{vertical-align:middle}.wm-cfg{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:22px}.wm-cfp{position:sticky;top:0;align-self:start}.wm-cnt2{margin-top:8px;font-size:12.5px;font-weight:600;color:#0f766e}'
+'.wm-cd{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:16px}.wm-cd .wm-stats{grid-template-columns:repeat(3,minmax(0,1fr))}'
+'.wm-pick{display:flex;flex-direction:column;gap:6px;max-height:420px;overflow:auto}.wm-pk{display:flex;gap:10px;align-items:center;border:1.5px solid var(--line);border-radius:10px;padding:8px 10px;cursor:pointer}.wm-pk:hover{background:#f8fafc}.wm-pk.on{border-color:#0f766e;background:#f0fdfa}'
+'.wm-pk>div{min-width:0}.wm-pk b{display:block;font-size:13px}.wm-pk span{display:block;font-size:11.5px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wam-mb:has(.wm-pkr){display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:16px}'
/* reports */
+'.wm-lg{font-size:11.5px;color:#475569;font-weight:500;display:flex;align-items:center;gap:5px}.wm-lg i{width:9px;height:9px;border-radius:2px;display:inline-block;margin-left:8px}'
+'.wm-chart{display:block;width:100%;height:240px;padding:8px 12px 4px;box-sizing:border-box}.wm-chart text{font-size:10px;fill:#64748b;font-family:inherit}.wm-chart .bar{cursor:pointer}.wm-chart .bar:hover rect:first-child{fill:#f1f5f9}'
+'.wm-clr{border:0;background:#0f172a;color:#fff;border-radius:999px;font:inherit;font-size:12px;padding:5px 12px;cursor:pointer}'
+'.wm-rt{background:#fff;border:1px solid var(--line);border-radius:14px;overflow:auto}.wm-rt table{width:100%;border-collapse:collapse}.wm-rt th{font-size:11px;text-transform:uppercase;letter-spacing:.4px;color:#64748b;font-weight:700;text-align:left;padding:11px 14px;border-bottom:1px solid var(--line);background:#fafbfc;white-space:nowrap}'
+'.wm-rt td{padding:11px 14px;border-bottom:1px solid #f1f5f9;font-size:13px;vertical-align:middle}.wm-rt tr:last-child td{border-bottom:0}.wm-rt .n{text-align:right}.wm-rt td.n b{display:block;font-size:13.5px}.wm-rt td.n span{display:block;font-size:11px;color:#94a3b8}'
+'.wm-bchips{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}.wm-bchips em{font-style:normal;font-size:10.5px;font-weight:600;border-radius:999px;padding:2px 8px;background:#f1f5f9;color:#475569}.wm-bchips em.u{background:#eff6ff;color:#1d4ed8}.wm-bchips em.off{color:#94a3b8;background:#f8fafc}'
+'.wm-eng{font-size:11px;font-weight:700;border-radius:999px;padding:2px 9px;white-space:nowrap}.wm-eng.hi{background:#dcfce7;color:#15803d}.wm-eng.md{background:#ecfdf5;color:#047857}.wm-eng.lo{background:#fffbeb;color:#b45309}.wm-eng.no{background:#fef2f2;color:#b91c1c}'
/* shared older pieces kept */
+'.wam-pri{background:#0f766e!important;color:#fff!important;border-color:#0f766e!important}.wam-note{font-size:12px;color:var(--slate);margin-top:10px;line-height:1.5}.wam-sub{font-size:12px;color:var(--slate)}'
+'.wam-chip{display:inline-block;font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:999px;white-space:nowrap}'
+'.wam-mod{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9990;display:flex;align-items:flex-start;justify-content:center;padding:5vh 16px;overflow:auto}.wam-mbox{background:#fff;border-radius:16px;width:100%;box-shadow:0 24px 60px rgba(0,0,0,.25)}'
+'.wam-mh{display:flex;justify-content:space-between;align-items:flex-start;padding:16px 20px;border-bottom:1px solid var(--line)}.wam-mh b{font-size:15.5px}.wam-mh button{border:0;background:none;font-size:17px;cursor:pointer;color:var(--slate)}.wam-mb{padding:6px 20px 20px}'
+'.wam-l{display:block;font-size:12px;font-weight:600;color:#475569;margin:12px 0 5px}.wam-l span{font-weight:400;color:#94a3b8}.wam-in{width:100%;box-sizing:border-box;min-height:38px;border:1px solid var(--line);border-radius:9px;padding:8px 10px;font:inherit;font-size:13px;background:#fff}'
+'.wam-in:focus{outline:none;border-color:#0f766e;box-shadow:0 0 0 3px rgba(15,118,110,.13)}.wam-2{display:grid;grid-template-columns:1fr 1fr;gap:10px}'
+'.wam-seg{display:inline-flex;flex-wrap:wrap;gap:4px;background:#f1f5f9;border-radius:10px;padding:4px}.wam-seg button{border:0;background:transparent;font:inherit;font-size:12.5px;font-weight:600;color:var(--slate);padding:7px 13px;border-radius:7px;cursor:pointer}.wam-seg button.on{background:#fff;color:#0f766e;box-shadow:0 1px 3px rgba(15,23,42,.12)}'
+'.wam-ck{display:flex;gap:8px;align-items:center;font-size:13px;padding:4px 0;cursor:pointer}.wam-list{max-height:220px;overflow:auto;border:1px solid var(--line);border-radius:9px;padding:6px 10px;margin-top:8px}'
+'.wam-nt{background:#fffbeb;border:1px solid #fde68a;border-radius:9px;padding:8px 10px;margin-bottom:8px;font-size:12.5px}.wam-nt span{display:block;font-size:11px;color:#92400e;margin-top:4px}'
+'.wam-cur{display:flex;gap:12px;align-items:center;background:#f0fdf4;border-radius:10px;padding:10px 12px;margin-bottom:6px}.wam-cur>i{font-size:22px;color:#16a34a}'
+'@media(max-width:1300px){.wm-inbox{grid-template-columns:300px minmax(0,1fr)}.wm-id{display:none}.wm-stats{grid-template-columns:repeat(3,minmax(0,1fr))}}'
+'@media(max-width:900px){.wm-inbox{grid-template-columns:1fr;height:auto}.wm-ic{min-height:480px}.wam-tpl,.wm-grid2,.wm-cfg,.wm-cd{grid-template-columns:1fr}.wam-prevw{position:static}.wm-kinds{grid-template-columns:1fr}.wm-ht{grid-template-columns:repeat(3,1fr)}.wm-fb{padding-left:20px}.wam-mb:has(.wm-pkr){grid-template-columns:1fr}}'
+'</style>';
