/* ============================ CP MONITORING — WHATSAPP MONITORING (4 Dec 2026) ============================
   Ayush: "CP Monitoring -> WhatsApp Monitoring ... Dashboard, Templates, Campaign Management, Inbox / Chatbox, Analytics and
   Reports, Settings" and then "Don't make the AI part, just make the interface right now".
   4 Dec 2026 PM redesign (Ayush: "The Interface is very bad fix it ... Report like that of WhatsApp Templates ... Inbox will be
   better ... Templates should be better ... the UI should be very easy for users to understand ... 20 Templates, sample numbers
   ... a new Tab named Buckets ... each CP in a Column ... dragged from one column to another"). "Campaigns" is now
   "Send & Schedule" (send a template to many CPs now, on a date, or repeating).
   Routes: cp_monitor/w/<tab>[/<id>]. Tabs: Inbox, Buckets, Templates, Reports, Settings.
   7 Dec 2026 (Ayush's list): Dashboard, Send & Schedule and the Settings tabs (Number, Groups, Rules, Sample data) removed; the Inbox has a "Not read"
   pill and full screen and no side panel; Send / Schedule / Repeat start from each template and open a page (CPs on the left, preview + when on the
   right, a calendar picker like Accountability's); one-page Settings for the CP numbers; the template editor is Name, picture, message, buttons.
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
const WAM_TABS=['Inbox','Buckets','Templates','Replies','Reports','Settings'];
const WAM_TIC=['fa-solid fa-inbox','fa-solid fa-table-columns','fa-regular fa-file-lines','fa-solid fa-reply-all','fa-solid fa-chart-column','fa-solid fa-gear'];
const WT={inbox:0,buck:1,tpl:2,repl:3,rep:4,set:5};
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
    wamAll(()=>W().rpc('bucket_board').order('contact_id',{ascending:true,nullsFirst:true}).order('partner_id',{ascending:true,nullsFirst:true})).catch(function(){ return null; })]);   // 7 Dec 2026: more than 1000 CPs, so read in pages
  if(st.error) throw st.error; if(pl.error) throw pl.error;
  const partners={}; (pl.data||[]).forEach(p=>partners[p.id]=p);
  WAM={settings:st.data||{id:1},contacts:ct,groups:gr,members:gm,templates:tp,campaigns:cp,convs:cv,partners,buckets:bk,board:bd,
       msgs:{},open:null,q:'',iflt:'all',bq:'',tf:{q:'',st:'all'},cf:'all',rr:{q:'30',from:'',to:'',day:null,view:0},rp:{q:'30',tpl:'all',s:''},turl:{},lastOut:{},fs:false,pickFor:null,openCt:null};
  // 7 Dec 2026: the latest message we sent in each chat, to show "Not read" (last 45 days)
  try{ const m=await wamAll(()=>W().from('messages').select('id,conversation_id,status,read_at,created_at').eq('direction','out').gte('created_at',new Date(Date.now()-45*864e5).toISOString()).order('id'));
    m.forEach(x=>{ WAM.lastOut[x.conversation_id]={id:x.id,status:x.status,read_at:x.read_at,created_at:x.created_at}; }); }catch(_e){}
  await wamTplUrls();
}
function wamContact(id){ return WAM.contacts.find(c=>c.id===id); }
function wamFirm(c){ if(!c) return ''; const p=WAM.partners[c.partner_id]; if(p) return p.firm&&p.firm!==p.name?p.firm:''; const n=String(c.notes||''); if(/^(CP|Executive) · /.test(n)) return n.split(' · ')[2]||''; return /^Sample · /.test(n)?n.slice(9):''; }
function wamCpName(c){ if(!c) return 'Unknown'; const p=WAM.partners[c.partner_id]; if(p) return p.name||p.firm; const f=wamFirm(c); return f||c.person||('+'+c.wa_number); }
// 7 Dec 2026 (Ayush): sending is switched OFF for every CP - only the test number may be messaged. Set WAM_TEST_ONLY=false here AND TEST_ONLY=false in supabase/functions/_shared/wam.ts (then deploy wam-send + wam-dispatch) to open it up.
const WAM_TEST_ONLY=true, WAM_TEST_NUMBER='918617258705';
function wamIsTest(c){ return !!c&&c.wa_number===WAM_TEST_NUMBER; }
function wamCanSend(c){ return !WAM_TEST_ONLY||wamIsTest(c); }
function wamEligible(c){ return c&&c.consent&&!c.opted_out_at&&!c.is_sample&&wamCanSend(c); }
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
  const mk=()=>{ const un=WAM?WAM.convs.filter(c=>c.unread>0).length:0;   // 7 Dec 2026: the badge counts chats not opened yet - it clears once the chat is seen (it used to count every chat waiting for our reply)
    if(window.CPAPP) return CPM_CSS+WAM_CSS+WC_CSS;   // the phone app: no JainE header, number banner or tabs
    return WAM_CSS+WC_CSS+cpmHead('WhatsApp Monitoring',!wamOnly())+wamBanner()+'<div class="tabs wm-tabs">'+WAM_TABS.map((t,i)=>'<div class="tab '+(i===ti?'active':'')+'" onclick="navTo(\'cp_monitor/w/'+i+'\')"><i class="'+WAM_TIC[i]+'"></i> '+esc(t)+(i===WT.inbox&&un?' <b class="wm-tb">'+un+'</b>':'')+'</div>').join('')+'</div>'; };
  let head=mk();
  try{
    if(!WAM){ v.innerHTML=head+WAM_LOAD; await wamLoad(); if(PAGE!=='cp_monitor') return; }
    if(window.CPAPP&&ti===WT.inbox&&WAM&&typeof wcSoft==='function'&&wcSoft(seg)) return;   // 8 Dec 2026: moving between the list and a chat does not rebuild the page
    head=mk(); v.innerHTML=head+'<div id="wamBody"></div>';
    wamRt();
    await [wamInbox,wamBuckets,wamTemplates,wamReplies,wamReports,wamSettings][ti]($('wamBody'),seg.slice(2));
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
    +'<span class="wm-live"><i></i>'+(live?'Connected':'Not connected')+'</span></div>';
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
  if(kind==='m'&&r.conversation_id&&r.direction==='out'){ const o=WAM.lastOut[r.conversation_id]; if(!o||r.id>=o.id) WAM.lastOut[r.conversation_id]={id:r.id,status:r.status,read_at:r.read_at,created_at:r.created_at}; }
  if(kind==='m'&&r.conversation_id&&WAM.msgs[r.conversation_id]){ const a=WAM.msgs[r.conversation_id], i=a.findIndex(x=>x.id===r.id); if(i>=0) a[i]=r; else a.push(r); }
  // the chat that is open on screen is being read: keep its unread count at 0
  if(kind==='m'&&r.direction==='in'&&WAM.open&&r.conversation_id===WAM.open&&!document.hidden&&$('wamChat')){ const c=WAM.convs.find(x=>x.id===WAM.open); if(c&&c.unread){ c.unread=0; W().from('conversations').update({unread:0}).eq('id',c.id).then(()=>{}); } }
  if(PAGE==='cp_monitor'&&$('wamInbox')) wamInboxPaint();
}

/* ---------------------------------------------------------------- shared modal */
function wamModal(title,html,w,sub){ wamModalClose(); const d=document.createElement('div'); d.id='wamModal'; d.className='wam-mod';
  d.innerHTML='<div class="wam-mbox" style="max-width:'+(w||560)+'px"><div class="wam-mh"><div><b>'+wamE(title)+'</b>'+(sub?'<div class="wam-sub">'+sub+'</div>':'')+'</div><button onclick="wamModalClose()"><i class="fa-solid fa-xmark"></i></button></div><div class="wam-mb">'+html+'</div></div>';
  d.addEventListener('mousedown',e=>{ if(e.target===d) wamModalClose(); }); document.body.appendChild(d); }
window.wamModalClose=function(){ const d=$('wamModal'); if(d) d.remove(); };
function wamVal(id){ const e=$(id); return e?String(e.value||'').trim():''; }

/* the Inbox (chat list, WhatsApp-style chat, media, reactions, pins, voice, templates) now lives in 65-wa-monitor2.js */


/* ================================================================ BUCKETS - each CP's stage, drag a card to move it */
async function wamBuckets(b){
  if(!WAM.buckets||!WAM.board){ b.innerHTML='<div class="card card-pad wm-empty" style="margin-top:14px"><i class="fa-solid fa-moon"></i> Buckets are not set up yet.</div>'; return; }
  // 7 Dec 2026 (Ayush): executives' numbers are not in Buckets, only CPs
  const q=WAM.bq.toLowerCase(), cards=WAM.board.filter(r=>!(r.contact_id&&(wamContact(r.contact_id)||{}).role==='Executive')).filter(r=>!q||(r.name+' '+(r.firm||'')+' '+(r.projects||[]).join(' ')).toLowerCase().includes(q));
  const cols=WAM.buckets.slice(); if(cards.some(r=>!r.bucket_id)) cols.unshift({id:0,name:'Not placed yet',about:'Drag each CP to its column',color:'#94a3b8'});
  const key=r=>r.partner_id?'p'+r.partner_id:'c'+r.contact_id;
  b.innerHTML='<div class="wm-bar"><div class="cpm-search"><i class="fa-solid fa-magnifying-glass"></i><input placeholder="Search CP or project" value="'+wamE(WAM.bq)+'" oninput="WAM.bq=this.value;wamBuckets($(\'wamBody\'));const i=document.querySelector(\'#wamBody .cpm-search input\');i.focus();i.setSelectionRange(i.value.length,i.value.length)"></div>'
    +'<span class="wam-sub"><b>'+wamN(cards.length)+'</b> CPs in '+cols.length+' buckets</span><span class="cpm-sp"></span><span class="wam-sub"><i class="fa-regular fa-hand"></i> Drag a card to another bucket</span></div>'
    +'<div class="wm-board">'+cols.map(k=>{ const L=cards.filter(r=>(r.bucket_id||0)===k.id).sort((a,c)=>(c.bookings||0)-(a.bookings||0)||String(a.name).localeCompare(String(c.name)));
      return '<div class="wm-col" data-b="'+k.id+'" style="--bc:'+wamE(k.color)+'" ondragover="wamDragOver(event)" ondragleave="this.classList.remove(\'over\')" ondrop="wamDrop(event)">'
        +'<div class="wm-colh"><div class="r1"><b>'+wamE(k.name)+'</b><i>'+L.length+'</i></div>'+(k.about?'<span>'+wamE(k.about)+'</span>':'')+'</div>'
        +'<div class="wm-cards">'+(L.map(r=>'<div class="wm-kc" draggable="true" data-k="'+key(r)+'" ondragstart="wamDragStart(event)" ondragend="this.classList.remove(\'drag\')" onclick="wamCardMenu(this,\''+key(r)+'\')">'
          +wamAv(r.name,30)+'<div class="b"><b>'+wamE(r.name)+'</b><span>'+wamE(r.contact_id?(wamFirm(wamContact(r.contact_id))||wamNum((wamContact(r.contact_id)||{}).wa_number)):(r.firm&&r.firm!==r.name?r.firm:((r.projects||[]).slice(0,2).join(' · ')||'No projects yet')))+'</span></div>'
          +(r.bookings?'<em title="'+r.bookings+' booking'+(r.bookings===1?'':'s')+(r.last_booking?', last '+wamE(fmtDateShort(r.last_booking)):'')+'">'+r.bookings+'</em>':'')
          +'</div>').join('')||'<div class="wm-drop">Drop a CP here</div>')+'</div></div>'; }).join('')+'</div>';
}
// while a card is dragged, the board scrolls by itself when the pointer nears its left or right edge (and a column's list near its top or bottom)
let WAM_DG=null;
function wamDragMove(e){ if(WAM_DG){ WAM_DG.x=e.clientX; WAM_DG.y=e.clientY; } }
function wamDragStop(){ if(!WAM_DG) return; clearInterval(WAM_DG.t); WAM_DG=null; document.removeEventListener('dragover',wamDragMove); document.removeEventListener('drop',wamDragStop); document.removeEventListener('dragend',wamDragStop); }
function wamDragTick(){ const d=WAM_DG, bd=document.querySelector('.wm-board'); if(!d||!bd||d.x==null) return;
  const r=bd.getBoundingClientRect(), z=90, sp=(dist)=>Math.ceil((1-Math.max(0,dist)/z)*22);
  if(d.y>=r.top-30&&d.y<=r.bottom+30){ if(d.x<r.left+z) bd.scrollLeft-=sp(d.x-r.left); else if(d.x>r.right-z) bd.scrollLeft+=sp(r.right-d.x); }
  const el=document.elementFromPoint(d.x,d.y), cl=el&&el.closest&&el.closest('.wm-cards');
  if(cl){ const c=cl.getBoundingClientRect(); if(d.y<c.top+50) cl.scrollTop-=sp(d.y-c.top); else if(d.y>c.bottom-50) cl.scrollTop+=sp(c.bottom-d.y); } }
window.wamDragStart=function(e){ cpmPopClose(); e.dataTransfer.setData('text/plain',e.currentTarget.dataset.k); e.dataTransfer.effectAllowed='move'; e.currentTarget.classList.add('drag');
  wamDragStop(); WAM_DG={x:null,y:null,t:setInterval(wamDragTick,16)}; document.addEventListener('dragover',wamDragMove); document.addEventListener('drop',wamDragStop); document.addEventListener('dragend',wamDragStop); };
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
window.wamCardMenu=function(el,k){ if(CPM_POP&&CPM_POP.btn===el){ cpmPopClose(); return; } const r=WAM.board.find(x=>k[0]==='p'?x.partner_id===+k.slice(1):x.contact_id===+k.slice(1)); if(!r) return;
  const cts=WAM.contacts.filter(c=>r.partner_id?c.partner_id===r.partner_id:c.id===r.contact_id), cv=WAM.convs.find(c=>cts.some(x=>x.id===c.contact_id));
  cpmPopShow(el,'<div class="cpm-ph">'+wamE(r.name)+'</div>'+(r.moved_by?'<div class="wam-sub" style="padding:0 10px 6px">In this bucket since '+wamE(fmtDateShort(r.moved_at))+' · '+wamE(String(r.moved_by).split('@')[0])+'</div>':'')
    +(cv?'<div class="cpm-po" onclick="cpmPopClose();navTo(\'cp_monitor/w/'+WT.inbox+'/'+cv.id+'\')"><i class="fa-brands fa-whatsapp" style="margin:0;color:#16a34a"></i> Open the chat</div>':'')
    +'<div class="cpm-ph" style="font-size:11px">Move to</div>'+WAM.buckets.filter(b=>b.id!==r.bucket_id).map(b=>'<div class="cpm-po" onclick="cpmPopClose();wamMove('+(r.partner_id||'null')+','+(r.contact_id||'null')+','+b.id+')"><span class="wm-dotc" style="background:'+wamE(b.color)+'"></span>'+wamE(b.name)+'</div>').join(''),260); CPM_POP={btn:el}; };

/* ================================================================ TEMPLATES (7 Dec 2026: Send / Schedule / Repeat start from each template) */
const WAM_TST={draft:['Draft','#64748b','#f1f5f9'],submitted:['Waiting for Meta','#b45309','#fffbeb'],approved:['Approved','#15803d','#f0fdf4'],rejected:['Rejected','#b91c1c','#fef2f2'],paused:['Paused by Meta','#b45309','#fffbeb'],disabled:['Disabled','#64748b','#f1f5f9']};
const WAM_TF=[['all','All'],['approved','Approved'],['submitted','Waiting for Meta'],['draft','Drafts'],['rejected','Rejected']];
async function wamTemplates(b,seg){
  const s0=seg&&seg[0];
  if(s0==='send') return wamSendPage(b,+seg[1],seg[2],seg[3]?+seg[3]:null);
  if(s0==='run') return wamCampDetail(b,+seg[1]);
  if(s0) return wamTplEdit(b,s0==='new'?null:+s0);
  if(!WAM.tstat||!WAM.cstat){ b.innerHTML=WAM_LOAD;
    const [m,cm]=await Promise.all([wamAll(()=>W().from('messages').select('template_id,status,delivered_at,read_at,clicked_at,replied_at').eq('direction','out').not('template_id','is',null).order('id')),
      wamAll(()=>W().from('messages').select('campaign_id,status,delivered_at,read_at,clicked_at,replied_at').not('campaign_id','is',null).order('id'))]);
    WAM.tstat={}; const g={}; m.forEach(x=>(g[x.template_id]=g[x.template_id]||[]).push(x)); Object.keys(g).forEach(k=>WAM.tstat[k]=wamStats(g[k]));
    WAM.cstat={}; const h={}; cm.forEach(x=>(h[x.campaign_id]=h[x.campaign_id]||[]).push(x)); Object.keys(h).forEach(k=>WAM.cstat[k]=wamStats(h[k])); }
  const f=WAM.tf, q=f.q.toLowerCase(), pick=WAM.pickFor?wamContact(WAM.pickFor):null;
  const T=WAM.templates.filter(t=>(f.st==='all'||t.status===f.st||(f.st==='submitted'&&t.status==='paused'))&&(!q||(t.name+' '+t.body).toLowerCase().includes(q)));
  const KB=[['adhoc','fa-solid fa-paper-plane','Send'],['scheduled','fa-regular fa-calendar','Schedule'],['recurring','fa-solid fa-rotate','Repeat']];
  b.innerHTML=(pick?'<div class="wm-help"><i class="fa-regular fa-paper-plane"></i><div>Choose the template for <b>'+wamE(wamCpName(pick))+'</b> and press <b>Send</b> on it. <a style="cursor:pointer;font-weight:700;margin-left:6px" onclick="WAM.pickFor=null;wamTemplates($(\'wamBody\'))">Cancel</a></div></div>':'')
    +'<div class="wm-bar"><div class="cpm-search"><i class="fa-solid fa-magnifying-glass"></i><input placeholder="Search templates" value="'+wamE(f.q)+'" oninput="WAM.tf.q=this.value;wamTemplates($(\'wamBody\'));const i=document.querySelector(\'#wamBody .cpm-search input\');i.focus();i.setSelectionRange(i.value.length,i.value.length)"></div>'
    +'<div class="wm-chips">'+WAM_TF.map(x=>{ const n=x[0]==='all'?WAM.templates.length:WAM.templates.filter(t=>t.status===x[0]).length; return '<button class="'+(f.st===x[0]?'on':'')+'" onclick="WAM.tf.st=\''+x[0]+'\';wamTemplates($(\'wamBody\'))">'+x[1]+' <b>'+n+'</b></button>'; }).join('')+'</div>'
    +'<span class="cpm-sp"></span>'+(WAM.templates.some(t=>t.status==='submitted'||t.status==='paused')?'<button class="cpm-btn" onclick="wamTplSync(this)"><i class="fa-solid fa-rotate"></i> Check Meta</button>':'')
    +'<button class="cpm-btn wam-pri" onclick="navTo(\'cp_monitor/w/'+WT.tpl+'/new\')"><i class="fa-solid fa-plus"></i> New template</button></div>'
    +(T.length?'<div class="wm-tgrid">'+T.map(t=>{ const s=WAM.tstat[t.id], ok=t.status==='approved';
      return '<div class="wm-tc" onclick="navTo(\'cp_monitor/w/'+WT.tpl+'/'+t.id+'\')"><div class="wm-tcp">'+wamBubble(t)+'</div>'
        +'<div class="wm-tcb"><div class="n"><b title="'+wamE(t.name)+'">'+wamE(t.name)+'</b>'+wamChip(WAM_TST,t.status)+'</div>'
        +'<div class="m">'+(s?'<span class="st"><i class="fa-solid fa-paper-plane"></i> '+wamN(s.sent)+' · <i class="fa-solid fa-check-double"></i> '+wamPct(s.read,s.del)+'</span>':'<span class="st">Not sent yet</span>')+'</div>'
        +(t.rejected_reason?'<div class="r">'+wamE(t.rejected_reason)+'</div>':'')
        +(ok?'<div class="wm-tact">'+KB.map(k=>'<button onclick="event.stopPropagation();wamGoSend('+t.id+',\''+k[0]+'\')"><i class="'+k[1]+'"></i> '+k[2]+'</button>').join('')+'</div>'
          :'<div class="wm-tact off">'+(t.status==='draft'||t.status==='rejected'?'Open it, finish it and submit it to Meta':'Send, Schedule and Repeat open when Meta approves it')+'</div>')+'</div></div>'; }).join('')+'</div>'
      :'<div class="card card-pad wm-empty">'+(WAM.templates.length?'No template here':'No templates yet. Click New template.')+'</div>')
    +wamSendsBox();
}
window.wamGoSend=function(tid,kind){ navTo('cp_monitor/w/'+WT.tpl+'/send/'+tid+'/'+kind); };
// every send, schedule and repeat that was made from a template
// every send, schedule and repeat that was made from a template
const WAM_CF_=[['all','All'],['active','On'],['paused','Paused'],['completed','Done']];
function wamSendsBox(){
  const C=WAM.campaigns.filter(c=>WAM.cf==='all'||c.status===WAM.cf);
  if(!WAM.campaigns.length) return '';
  return '<div class="wm-bar" style="margin-top:24px"><b style="font-size:15px">Sends, schedules and repeats</b><div class="wm-chips">'+WAM_CF_.map(x=>{ const n=x[0]==='all'?WAM.campaigns.length:WAM.campaigns.filter(c=>c.status===x[0]).length; return '<button class="'+(WAM.cf===x[0]?'on':'')+'" onclick="WAM.cf=\''+x[0]+'\';wamTemplates($(\'wamBody\'))">'+x[1]+' <b>'+n+'</b></button>'; }).join('')+'</div></div>'
    +(C.length?'<div class="cpm-tw"><table class="cpm-t wm-ct"><thead><tr><th>What</th><th>To</th><th>When</th><th>Next</th><th class="n">Sent</th><th class="n">Read</th><th class="n">Replied</th><th>Status</th><th></th></tr></thead><tbody>'
      +C.map(c=>{ const t=WAM.templates.find(x=>x.id===c.template_id), s=WAM.cstat[c.id], k=WAM_KIND.find(x=>x[0]===c.kind)||WAM_KIND[0];
        return '<tr><td style="cursor:pointer" onclick="navTo(\'cp_monitor/w/'+WT.tpl+'/run/'+c.id+'\')"><div class="wm-tn">'+wamThumb(t,36)+'<div><b>'+wamE(t?t.name:'No template')+'</b><span>'+wamE(c.name)+'</span></div></div></td>'
          +'<td>'+wamE(wamAudText(c.audience))+'<div class="wam-sub">'+wamAudience(c.audience).length+' numbers</div></td><td><i class="'+k[1]+'" style="color:#0f766e;margin-right:5px"></i>'+wamE(wamWhen(c))+'</td>'
          +'<td>'+(c.status==='active'&&c.next_run_at?wamE(wamTime(c.next_run_at))+(c.skip_next?' <span class="wam-sub">(skipped)</span>':''):'—')+'</td>'
          +'<td class="n">'+(s?wamN(s.sent):'—')+'</td><td class="n">'+(s?wamPct(s.read,s.del):'—')+'</td><td class="n">'+(s?wamPct(s.rep,s.read):'—')+'</td><td>'+wamChip(WAM_CST,c.status)+'</td>'
          +'<td style="text-align:right;white-space:nowrap">'+wamCampActs(c)+'</td></tr>'; }).join('')+'</tbody></table></div>'
      :'<div class="card card-pad wm-empty">Nothing here</div>');
}

/* ---------------------------------------------------------------- the template editor: name, picture, message, buttons */
let WAM_T=null;
const WAM_HT=[['none','fa-solid fa-ban','None','Text only'],['image','fa-regular fa-image','Photo','JPG or PNG, 5 MB'],['video','fa-solid fa-video','Video','MP4, 16 MB'],['document','fa-solid fa-file-pdf','PDF','Brochure, price list'],['text','fa-solid fa-heading','Title','Bold line on top']];
const WAM_BT={quick_reply:['fa-solid fa-reply','Quick reply'],url:['fa-solid fa-arrow-up-right-from-square','Website link'],phone:['fa-solid fa-phone','Call']};
async function wamTplEdit(b,id){
  const t=id?WAM.templates.find(x=>x.id===id):null;
  if(id&&!t){ b.innerHTML='<div class="card card-pad">Template not found</div>'; return; }
  WAM_T=JSON.parse(JSON.stringify(t||{name:'',language:'en',category:'MARKETING',header_type:'none',header_text:'',body:'',footer:'',buttons:[],variables:[],status:'draft'}));
  WAM_T.mediaUrl=wamTplImg(WAM_T)||null;
  if(WAM_T.header_media&&!/^asset:/.test(WAM_T.header_media)&&!WAM_T.mediaUrl){ const r=await sb.storage.from('wam-media').createSignedUrl(WAM_T.header_media,3600); if(!r.error) WAM_T.mediaUrl=r.data.signedUrl; }
  const ro=(WAM_T.status!=='draft'&&WAM_T.status!=='rejected')||WAM_T.is_sample;
  const step=(n,t,s)=>'<div class="wm-step"><i>'+n+'</i><div><b>'+t+'</b>'+(s?'<span>'+s+'</span>':'')+'</div></div>';
  b.innerHTML='<div class="wm-bar"><button class="cpm-btn" onclick="navTo(\'cp_monitor/w/'+WT.tpl+'\')"><i class="fa-solid fa-arrow-left"></i> All templates</button><b style="font-size:15px">'+(id?wamE(WAM_T.name):'New template')+'</b>'+wamChip(WAM_TST,WAM_T.status)
    +'<span class="cpm-sp"></span>'+(id&&WAM_T.status==='draft'&&!WAM_T.is_sample?'<button class="cpm-btn" style="color:#b91c1c" onclick="wamTplDel('+id+')"><i class="fa-regular fa-trash-can"></i> Delete draft</button>':'')
    +(id?'<button class="cpm-btn" onclick="wamTplCopy()"><i class="fa-regular fa-copy"></i> Make a copy</button>':'')+'</div>'
    +(ro?'<div class="wm-help"><i class="fa-solid fa-lock"></i> This template is with Meta ('+wamE((WAM_TST[WAM_T.status]||[''])[0])+'), so it cannot be changed. Use <b>Make a copy</b> to change it.</div>':'')
    +(WAM_T.status==='rejected'&&WAM_T.rejected_reason?'<div class="wm-help warn"><i class="fa-solid fa-triangle-exclamation"></i> Meta said: '+wamE(WAM_T.rejected_reason)+' - change it and submit again.</div>':'')
    +'<div class="wam-tpl"><div class="wm-form'+(ro?' ro':'')+'">'
    +step(1,'Name')
    +'<div class="wm-fb"><input id="wtName" class="wam-in" placeholder="e.g. gurukul_school_launch" value="'+wamE(WAM_T.name)+'" oninput="WAM_T.name=this.value.toLowerCase().trim().replace(/[^a-z0-9]+/g,\'_\').replace(/^_+/,\'\');this.value=WAM_T.name;wamTplChk()"></div>'
    +step(2,'Picture on top','Optional')
    +'<div class="wm-fb"><div class="wm-ht" id="wtHseg">'+WAM_HT.map(h=>'<button data-h="'+h[0]+'" class="'+(WAM_T.header_type===h[0]?'on':'')+'" onclick="WAM_T.header_type=\''+h[0]+'\';wamTplRe()"><i class="'+h[1]+'"></i><b>'+h[2]+'</b><span>'+h[3]+'</span></button>').join('')+'</div><div id="wtHead"></div></div>'
    +step(3,'Message')
    +'<div class="wm-fb"><div class="wm-tb2"><button title="Bold" onclick="wamTplWrap(\'*\')"><b>B</b></button><button title="Italic" onclick="wamTplWrap(\'_\')"><i>I</i></button><button title="Strike" onclick="wamTplWrap(\'~\')"><s>S</s></button><span></span><em>Add a detail that changes for each CP:</em>'+WAM_FIELDS.map(f=>'<button class="wm-fld" onclick="wamTplVar(\''+f[0]+'\')"><i class="fa-solid fa-plus"></i> '+f[1]+'</button>').join('')+'</div>'
    +'<textarea id="wtBody" class="wam-in wm-ta" rows="7" maxlength="1024" placeholder="Hello {{1}}, …" oninput="WAM_T.body=this.value;wamTplPrev()">'+wamE(WAM_T.body)+'</textarea><div class="wm-cnt" id="wtCnt"></div><div id="wtVars"></div></div>'
    +step(4,'Buttons','Optional')
    +'<div class="wm-fb"><div id="wtBtns"></div></div>'
    +'</div><div class="wam-prevw"><div class="wm-ptitle">How the CP sees it</div><div class="wm-phone"><div class="wm-phh"><i class="fa-solid fa-arrow-left"></i>'+wamAv('J',26)+'<div><b>The Jain Group</b><span>Business account</span></div></div><div id="wtPrev"></div></div>'
    +'<div class="wm-chk" id="wtChk"></div>'
    +(ro?'':'<div class="wm-acts"><button class="cpm-btn" onclick="wamTplSave()"><i class="fa-regular fa-floppy-disk"></i> Save draft</button><button class="cpm-btn wam-pri" onclick="wamTplSubmit()"><i class="fa-solid fa-paper-plane"></i> Submit to Meta</button></div>')
    +'</div></div>';
  wamTplRe();
}
window.wamTplRe=function(){
  const H=$('wtHead'); if(!H) return; const ht=WAM_T.header_type;
  document.querySelectorAll('#wtHseg button').forEach(b=>b.classList.toggle('on',b.getAttribute('data-h')===ht));
  H.innerHTML=ht==='none'?'':ht==='text'?'<input class="wam-in" style="margin-top:10px" maxlength="60" placeholder="Title (60 characters)" value="'+wamE(WAM_T.header_text||'')+'" oninput="WAM_T.header_text=this.value;wamTplPrev(true)">'
    :'<label class="wm-drop2"><input type="file" hidden accept="'+(ht==='image'?'image/jpeg,image/png':ht==='video'?'video/mp4':'application/pdf')+'" onchange="wamTplMedia(this)">'
      +(WAM_T.header_media_name?'<i class="fa-solid fa-circle-check" style="color:#16a34a"></i><b>'+wamE(WAM_T.header_media_name)+'</b><span>Click to replace</span>':'<i class="fa-solid fa-cloud-arrow-up"></i><b>Click to upload the '+(ht==='document'?'PDF':ht==='image'?'photo':'video')+'</b><span>'+(ht==='image'?'JPG or PNG, up to 5 MB':ht==='video'?'MP4, up to 16 MB':'PDF, up to 100 MB')+'</span>')+'</label>';
  wamTplBtns();
  wamTplPrev();
};
/* buttons: any mix of quick replies, website links and a call, in any order WhatsApp accepts (the two kinds each stay together) */
function wamBtnGroup(x){ return x.type==='quick_reply'?'q':'c'; }
function wamBtnsOrdered(bs){ let n=0; for(let i=1;i<bs.length;i++) if(wamBtnGroup(bs[i])!==wamBtnGroup(bs[i-1])) n++; return n<=1; }
function wamBtnLimit(bs,type,skip){ const o=bs.filter((x,i)=>i!==skip);
  if(o.length>=10) return 'Up to 10 buttons';
  if(type==='url'&&o.filter(x=>x.type==='url').length>=2) return 'At most 2 website links';
  if(type==='phone'&&o.some(x=>x.type==='phone')) return 'Only 1 call button'; return ''; }
window.wamTplBtns=function(){ const E=$('wtBtns'); if(!E) return; const bs=WAM_T.buttons||(WAM_T.buttons=[]);
  const row=(x,i)=>'<div class="wm-btnr"><div class="mv"><button title="Move up"'+(i?'':' disabled')+' onclick="wamTplBtnMv('+i+',-1)"><i class="fa-solid fa-chevron-up"></i></button><button title="Move down"'+(i<bs.length-1?'':' disabled')+' onclick="wamTplBtnMv('+i+',1)"><i class="fa-solid fa-chevron-down"></i></button></div>'
    +'<select class="wam-in" onchange="wamTplBtnType('+i+',this.value)">'+Object.keys(WAM_BT).map(k=>'<option value="'+k+'"'+(x.type===k?' selected':'')+'>'+WAM_BT[k][1]+'</option>').join('')+'</select>'
    +'<input class="wam-in" maxlength="25" placeholder="Text on the button, e.g. '+(x.type==='url'?'View project':x.type==='phone'?'Call CP Team':'Interested')+'" value="'+wamE(x.text||'')+'" oninput="WAM_T.buttons['+i+'].text=this.value;wamTplPrev(true)">'
    +(x.type==='url'?'<input class="wam-in" placeholder="https://thejaingroup.com/…" value="'+wamE(x.url||'')+'" oninput="WAM_T.buttons['+i+'].url=this.value;wamTplChk()">':x.type==='phone'?'<input class="wam-in" placeholder="+91 …" value="'+wamE(x.phone||'')+'" oninput="WAM_T.buttons['+i+'].phone=this.value;wamTplChk()">':'<span class="wam-sub">The CP taps it to answer you</span>')
    +'<div class="act"><button title="Make a copy" onclick="wamTplBtnDup('+i+')"><i class="fa-regular fa-copy"></i></button><button title="Remove" onclick="WAM_T.buttons.splice('+i+',1);wamTplRe()"><i class="fa-solid fa-xmark"></i></button></div></div>';
  E.innerHTML=bs.map(row).join('')
    +(wamBtnsOrdered(bs)?'':'<div class="wm-bwarn"><i class="fa-solid fa-triangle-exclamation"></i> WhatsApp needs the quick replies together and the links / calls together. <button onclick="wamTplBtnTidy()">Tidy the order</button></div>')
    +'<div class="wm-addb">'+Object.keys(WAM_BT).map(k=>'<button onclick="wamTplBtn(\''+k+'\')"><i class="'+WAM_BT[k][0]+'"></i> '+WAM_BT[k][1]+'</button>').join('')+'</div>'; };
window.wamTplBtn=function(type){ const bs=WAM_T.buttons||(WAM_T.buttons=[]), e=wamBtnLimit(bs,type,-1); if(e) return toast(e,'warn');
  const nb={type,text:''}; if(type==='url') nb.static=true; let at=-1;   // 8 Dec 2026: a website button is a plain link (no tracking address shown by WhatsApp)
   bs.forEach((x,i)=>{ if(wamBtnGroup(x)===wamBtnGroup(nb)) at=i; });
  if(at<0) bs.push(nb); else bs.splice(at+1,0,nb); wamTplRe(); };
window.wamTplBtnMv=function(i,d){ const bs=WAM_T.buttons, j=i+d; if(j<0||j>=bs.length) return; const x=bs[i]; bs[i]=bs[j]; bs[j]=x; wamTplRe(); };
window.wamTplBtnDup=function(i){ const bs=WAM_T.buttons, x=bs[i], e=wamBtnLimit(bs,x.type,-1); if(e) return toast(e,'warn'); bs.splice(i+1,0,JSON.parse(JSON.stringify(x))); wamTplRe(); };
window.wamTplBtnType=function(i,type){ const bs=WAM_T.buttons, e=wamBtnLimit(bs,type,i); if(e){ toast(e,'warn'); wamTplRe(); return; } bs[i].type=type; if(type==='url'&&bs[i].static===undefined) bs[i].static=true; wamTplRe(); };
window.wamTplBtnTidy=function(){ const bs=WAM_T.buttons, g=wamBtnGroup(bs[0]); WAM_T.buttons=bs.filter(x=>wamBtnGroup(x)===g).concat(bs.filter(x=>wamBtnGroup(x)!==g)); wamTplRe(); };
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
window.wamTplPrev=function(keepVars){
  const P=$('wtPrev'); if(!P) return;
  const used=(WAM_T.body.match(/\{\{(\d+)\}\}/g)||[]).map(x=>+x.replace(/\D/g,''));
  WAM_T.variables=(WAM_T.variables||[]).filter(v=>used.indexOf(v.n)!==-1);
  used.forEach(n=>{ if(!WAM_T.variables.some(v=>v.n===n)) WAM_T.variables.push({n,field:'custom',sample:''}); });
  WAM_T.variables.sort((a,b)=>a.n-b.n);
  const V=$('wtVars'); if(V&&!keepVars) V.innerHTML=WAM_T.variables.length?'<div class="wm-vars"><div class="h"><span>In the text</span><span>Filled with</span><span>Example</span></div>'+WAM_T.variables.map((v,i)=>'<div><b>{{'+v.n+'}}</b><select class="wam-in" onchange="WAM_T.variables['+i+'].field=this.value;if(!WAM_T.variables['+i+'].sample&&this.value!==\'custom\')WAM_T.variables['+i+'].sample=wamSampleFor(this.value);wamTplPrev()">'+WAM_FIELDS.map(f=>'<option value="'+f[0]+'"'+(v.field===f[0]?' selected':'')+'>'+f[1]+'</option>').join('')+'</select><input class="wam-in" placeholder="e.g. '+wamE(wamSampleFor(v.field))+'" value="'+wamE(v.sample||'')+'" oninput="WAM_T.variables['+i+'].sample=this.value;wamTplPrev(true)"></div>').join('')+'</div>':'';
  if(V&&keepVars&&!WAM_T.variables.length) V.innerHTML='';
  const C=$('wtCnt'); if(C) C.textContent=(WAM_T.body||'').length+' / 1024';
  P.innerHTML=wamBubble(WAM_T,{img:WAM_T.mediaUrl||'',time:new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})});
  wamTplChk();
};
window.wamTplCopy=function(){ const t=JSON.parse(JSON.stringify(WAM_T)); delete t.id; t.status='draft'; t.is_sample=false; t.meta_id=null; t.rejected_reason=null;
  if(t.header_media&&/^asset:/.test(t.header_media)){ t.header_media=null; t.header_media_name=null; }
  let n=(t.name||'template')+'_copy', i=2; while(WAM.templates.some(x=>x.name===n)) n=t.name+'_copy'+i++; t.name=n;
  navTo('cp_monitor/w/'+WT.tpl+'/new'); setTimeout(()=>{ WAM_T=Object.assign(WAM_T||{},t); WAM_T.mediaUrl=null; const e=$('wtName'); if(e){ e.value=t.name; const ta=$('wtBody'); if(ta) ta.value=t.body; wamTplRe(); } },60); };
function wamTplCheck(){ const L=wamTplList(); const bad=L.find(x=>!x[1]); return bad?bad[2]:''; }
function wamTplList(){ const t=WAM_T, L=[], bs=t.buttons||[];
  L.push(['Name',/^[a-z0-9_]{1,512}$/.test(t.name||'')&&!WAM.templates.some(x=>x.name===t.name&&x.id!==t.id),!t.name?'Give the template a name':'Another template already has this name']);
  if(['image','video','document'].includes(t.header_type)) L.push([t.header_type==='document'?'PDF uploaded':t.header_type==='image'?'Photo uploaded':'Video uploaded',!!t.header_media,'Upload the '+(t.header_type==='document'?'PDF':t.header_type)]);
  if(t.header_type==='text') L.push(['Title written',!!String(t.header_text||'').trim(),'Write the title']);
  L.push(['Message written',!!String(t.body||'').trim(),'Write the message']);
  if((t.variables||[]).length) L.push(['Examples for each detail',(t.variables||[]).every(v=>String(v.sample||'').trim()),'Meta needs an example for every detail - fill the examples under the message']);
  if(bs.length){ L.push(['Buttons complete',bs.every(x=>String(x.text||'').trim()&&(x.type!=='url'||/^https?:\/\/\S+\.\S+/.test(x.url||''))&&(x.type!=='phone'||!!wamPhone(x.phone))),'Every button needs its text, and a full link (https://…) or a phone number with country code, e.g. +91 98765 43210']);
    L.push(['Buttons in an order WhatsApp accepts',wamBtnsOrdered(bs)&&bs.length<=10&&bs.filter(x=>x.type==='url').length<=2&&bs.filter(x=>x.type==='phone').length<=1,'Press "Tidy the order" under the buttons (up to 10 buttons, 2 links, 1 call)']); }
  return L; }
// 8 Dec 2026: Meta wants the number with its country code, digits only (+919876543210). 10 digits = India, a leading 0 is dropped; anything that cannot be a real number gives ''.
function wamPhone(v){ let d=String(v||'').replace(/\D/g,''); if(d.length===11&&d[0]==='0') d=d.slice(1); if(d.length===10) d='91'+d; if(d.length===13&&d.startsWith('910')) d='91'+d.slice(3); if(d.startsWith('91')&&d.length!==12) return ''; return /^[1-9]\d{9,14}$/.test(d)?'+'+d:''; }
window.wamTplChk=function(){ const C=$('wtChk'); if(!C) return; const L=wamTplList(), ok=L.every(x=>x[1]);
  C.innerHTML='<b>'+(ok?'<i class="fa-solid fa-circle-check" style="color:#16a34a"></i> Ready for Meta':'Before you submit')+'</b>'+L.map(x=>'<div class="'+(x[1]?'ok':'')+'"><i class="fa-'+(x[1]?'solid fa-check':'regular fa-circle')+'"></i> '+wamE(x[0])+'</div>').join(''); };
window.wamTplSave=async function(silent){
  const err=wamTplList().slice(0,1).find(x=>!x[1]); if(err){ toast(err[2],'warn'); return null; }
  const t=WAM_T, btn=(t.buttons||[]).map(x=>x.type==='url'?{type:'url',text:x.text,url:x.url}:x.type==='phone'?{type:'phone',text:x.text,phone:wamPhone(x.phone)}:{type:'quick_reply',text:x.text});
  const row={name:t.name,language:t.language,category:t.category,header_type:t.header_type,header_text:t.header_type==='text'?t.header_text:null,header_media:['image','video','document'].includes(t.header_type)?t.header_media:null,header_media_name:['image','video','document'].includes(t.header_type)?t.header_media_name:null,body:t.body,footer:t.footer||null,buttons:btn,variables:t.variables||[],updated_by:state.email,updated_at:new Date().toISOString()};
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
  if(!wamLive()) return toast('Saved. The WhatsApp number is not connected yet, so it cannot go to Meta','warn');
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
  if(!wamLive()) return toast('The WhatsApp number is not connected yet','warn');
  const nx=c.kind==='recurring'?wamNext(c,new Date()):c.kind==='scheduled'?new Date(c.send_at):new Date();
  if(!nx) return toast('No date left before the end date','warn');
  if(c.kind==='scheduled'&&nx<new Date()) return toast('The scheduled time has passed - edit it','warn');
  const n=wamAudience(c.audience).length;
  if(!confirm((c.kind==='adhoc'?'Send now':c.kind==='scheduled'?'Schedule for '+wamTime(nx):'Start repeating, first on '+wamTime(nx))+' to '+n+' CP number'+(n===1?'':'s')+'?')) return;
  wamCampSet(id,{status:'active',next_run_at:nx.toISOString(),skip_next:false}); };
window.wamCampEdit=function(id){ const c=WAM.campaigns.find(x=>x.id===id); if(c) navTo('cp_monitor/w/'+WT.tpl+'/send/'+c.template_id+'/'+c.kind+'/'+c.id); };

/* ================================================================ SEND PAGE (7 Dec 2026) - opened from a template: who gets it on the left, preview + when on the right */
const WAM_MONL=['January','February','March','April','May','June','July','August','September','October','November','December'];
let WAM_SP=null, WDP=null;
function wamBoardMap(){ if(!WAM.bmap||WAM.bmapN!==WAM.board.length){ const m={}; WAM.board.forEach(x=>{ m[x.partner_id?'p'+x.partner_id:'c'+x.contact_id]=x; }); WAM.bmap=m; WAM.bmapN=WAM.board.length; } return WAM.bmap; }
function wamBucketOf(c){ if(!WAM.board||!WAM.buckets) return null; const r=wamBoardMap()[c.partner_id?'p'+c.partner_id:'c'+c.id]; return r&&r.bucket_id?(WAM.buckets.find(k=>k.id===r.bucket_id)||null):null; }
function wamIstDate(iso){ return new Date(new Date(iso).getTime()+5.5*3600e3).toISOString().slice(0,10); }
function wamIstTime(iso){ return new Date(new Date(iso).getTime()+5.5*3600e3).toISOString().slice(11,16); }
function wamDmy(iso){ return iso?new Date(iso+'T00:00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short',year:'numeric'}):''; }
function wamTm(x){ const p=String(x||'').split(':'), h=+p[0], m=+p[1]||0; return (h%12||12)+(m?':'+String(m).padStart(2,'0'):'')+(h<12?' AM':' PM'); }
async function wamSendPage(b,tid,kind,cid){
  const t=WAM.templates.find(x=>x.id===tid);
  if(!t){ b.innerHTML='<div class="card card-pad">Template not found</div>'; return; }
  if(['adhoc','scheduled','recurring'].indexOf(kind)<0) kind='adhoc';
  const c=cid?WAM.campaigns.find(x=>x.id===cid):null, tom=wamIso(new Date(Date.now()+864e5));
  const ctm=!c&&WAM.spCt?WAM.spCt:null;   // opened from inside one CP's chat: no "Who gets it" column, and it goes back to that chat
  const ids=c?wamAudience(c.audience).map(x=>x.id):(ctm?[ctm]:(WAM.pickFor?[WAM.pickFor]:[]));
  WAM_SP=c?JSON.parse(JSON.stringify(c)):{id:null,name:'',var_values:{},frequency:'weekly',send_time:'11:00',start_date:tom,end_date:null};
  WAM_SP.var_values=WAM_SP.var_values||{};
  Object.assign(WAM_SP,{kind,template_id:tid,sel:new Set(ids),q:'',tab:-1,ctMode:ctm,from:WAM.spFrom||null,sdate:c&&c.send_at?wamIstDate(c.send_at):tom,stime:c&&c.send_at?wamIstTime(c.send_at):'11:00'});
  if(WAM_SP.send_time) WAM_SP.send_time=String(WAM_SP.send_time).slice(0,5);
  WAM.pickFor=null; WAM.spCt=null; WAM.spFrom=null;
  const bk=(ctm||window.CPAPP||WAM_SP.from==='inbox')?'<button class="cpm-btn" onclick="wcSpBack()"><i class="fa-solid fa-arrow-left"></i> Back</button>':'<button class="cpm-btn" onclick="navTo(\'cp_monitor/w/'+WT.tpl+'\')"><i class="fa-solid fa-arrow-left"></i> Templates</button>';
  const KL={adhoc:['fa-solid fa-paper-plane','Send now'],scheduled:['fa-regular fa-calendar','Schedule once'],recurring:['fa-solid fa-rotate','Repeat']};
  b.innerHTML='<div class="wm-bar">'+bk+'<div class="wm-tn" style="gap:10px">'+wamThumb(t,34)+'<b style="font-size:15px">'+wamE(t.name)+'</b></div><span class="wm-kb"><i class="'+KL[kind][0]+'"></i> '+KL[kind][1]+'</span></div>'
    +(t.status!=='approved'?'<div class="wm-help warn"><i class="fa-solid fa-triangle-exclamation"></i> This template is not approved by Meta yet, so it cannot be sent.</div>':'')
    +(ctm?'<div class="wm-help"><i class="fa-solid fa-user"></i> For <b>'+wamE(wamCpName(wamContact(ctm))||'this CP')+'</b></div>':'')
    +'<div class="wsp'+(ctm?' ct':'')+'"><div class="wm-box wsp-l"><div class="wsp-in"><div class="wsp-lh"><b><i class="fa-solid fa-users"></i> Who gets it</b><span id="wspCnt"></span></div>'
    +'<div class="wsp-tb"><div class="cpm-search"><i class="fa-solid fa-magnifying-glass"></i><input id="wspQ" placeholder="Search CP, firm or number" oninput="WAM_SP.q=this.value;wamSpList()"></div></div>'
    +'<div class="wsp-bks" id="wspBk"></div><div class="wsp-sa" id="wspSa"></div><div class="wsp-list" id="wspList"></div></div></div>'
    +'<div class="wsp-r"><div class="wm-box" id="wspWhenBox"><div class="wm-sec" id="wspWhen"></div></div><div id="wspVars"></div>'
    +'<div class="wsp-go"><div class="wsp-n" id="wspN"></div><button class="cpm-btn wam-pri" id="wspBtn" onclick="wamSpGo()">'+(kind==='adhoc'?'<i class="fa-solid fa-paper-plane"></i> Send':kind==='scheduled'?'<i class="fa-regular fa-calendar-check"></i> Schedule':'<i class="fa-regular fa-floppy-disk"></i> Save')+'</button></div><div class="wm-phone sm">'+wamBubble(t)+'</div></div></div>';
  wamSpBkDraw(); wamSpList(); wamSpVars(); wamSpWhen(); wamSpCount();
}
// tabs, one row, scrolling sideways: All CPs, then one per bucket. A tab opens that bucket's CPs.
function wamSpBkDraw(){ const E=$('wspBk'); if(!E) return; if(!WAM.buckets||!WAM.board){ E.style.display='none'; WAM_SP.tab=-1; return; }
  const cnt={}, sel={}; WAM.contacts.forEach(c=>{ const k=wamBucketOf(c), id=k?k.id:0; cnt[id]=(cnt[id]||0)+1; if(WAM_SP.sel.has(c.id)&&wamEligible(c)) sel[id]=(sel[id]||0)+1; });
  const tot=WAM.contacts.length, st=Object.values(sel).reduce((a,b)=>a+b,0);
  const L=[[-1,'All CPs','#0f766e',tot,st]].concat(WAM.buckets.map(k=>[k.id,k.name,k.color,cnt[k.id]||0,sel[k.id]||0])).concat(cnt[0]?[[0,'Not placed','#94a3b8',cnt[0],sel[0]||0]]:[]);
  E.innerHTML=L.map(x=>'<button class="'+(WAM_SP.tab===x[0]?'on':'')+'" style="--bc:'+wamE(x[2])+'" onclick="wamSpBkT('+x[0]+')" title="'+wamE(x[1])+'">'+wamE(x[1])+' <b>'+(x[4]?x[4]+'/':'')+x[3]+'</b></button>').join('');
  const on=E.querySelector('button.on'); if(on&&on.scrollIntoView) on.scrollIntoView({block:'nearest',inline:'nearest'}); }
window.wamSpBkT=function(id){ WAM_SP.tab=id; wamSpBkDraw(); wamSpList(); };
function wamSpRows(){ const q=WAM_SP.q.toLowerCase(), tb=WAM_SP.tab;
  return WAM.contacts.map(c=>({c,k:wamBucketOf(c)})).filter(x=>(tb<0||tb===(x.k?x.k.id:0))&&(!q||(wamCpName(x.c)+' '+(x.c.person||'')+' '+x.c.wa_number+' '+wamFirm(x.c)).toLowerCase().includes(q))); }
window.wamSpList=function(){ const E=$('wspList'); if(!E) return; const R=wamSpRows(); wamSpSa(R);
  E.innerHTML=R.length?R.map(x=>{ const c=x.c, ok=wamEligible(c);
    return '<label class="wsp-row'+(ok?'':' off')+'"><input type="checkbox"'+(ok?'':' disabled')+(WAM_SP.sel.has(c.id)?' checked':'')+' onchange="wamSpTick('+c.id+',this.checked)">'+wamAv(wamCpName(c),32)
      +'<div class="n"><b>'+wamE(wamCpName(c))+'</b><span>'+wamE((c.person&&c.person!==wamCpName(c)?c.person+' · ':'')+wamNum(c.wa_number))+'</span></div>'
      +(ok?(x.k?'<em class="wsp-bk" style="--bc:'+wamE(x.k.color)+'">'+wamE(x.k.name)+'</em>':''):'<em class="wsp-no">'+(!wamCanSend(c)?'Sending off':c.opted_out_at?'Opted out':'Has not agreed to messages')+'</em>')+'</label>'; }).join('')
    :'<div class="wm-empty">'+(WAM.contacts.length?'No CP matches':'No CP numbers yet. Add them in Settings.')+'</div>'; };
// the row above the list: one box selects (or clears) every CP shown - the whole open group, or all CPs on the All tab
function wamSpSa(R){ const E=$('wspSa'); if(!E) return; R=R||wamSpRows(); const el=R.filter(x=>wamEligible(x.c)), k=el.filter(x=>WAM_SP.sel.has(x.c.id)).length;
  const nm=WAM_SP.tab<0?'all CPs shown':'the whole '+((WAM.buckets||[]).find(b=>b.id===WAM_SP.tab)||{name:'Not placed'}).name+' group';
  E.style.display=R.length?'':'none';
  E.innerHTML='<label><input type="checkbox" id="wspSaB"'+(el.length&&k===el.length?' checked':'')+(el.length?'':' disabled')+' onchange="wamSpAll(this.checked)"> <b>Select '+wamE(nm)+'</b> <span>'+k+' of '+el.length+'</span></label>'+(WAM_SP.sel.size?'<a onclick="WAM_SP.sel.clear();wamSpList();wamSpBkDraw();wamSpCount()">Clear all</a>':'');
  const b=$('wspSaB'); if(b) b.indeterminate=k>0&&k<el.length; }
window.wamSpTick=function(id,on){ if(on) WAM_SP.sel.add(id); else WAM_SP.sel.delete(id); wamSpSa(); wamSpBkDraw(); wamSpCount(); };
window.wamSpAll=function(on){ wamSpRows().forEach(x=>{ if(!wamEligible(x.c)) return; if(on) WAM_SP.sel.add(x.c.id); else WAM_SP.sel.delete(x.c.id); }); wamSpList(); wamSpBkDraw(); wamSpCount(); };
function wamSpIds(){ return [...WAM_SP.sel].filter(id=>wamEligible(wamContact(id))); }
window.wamSpCount=function(){ const n=wamSpIds().length, a=$('wspCnt'), b=$('wspN');
  if(a) a.innerHTML='<b>'+n+'</b> selected'; if(b) b.innerHTML='<i class="fa-solid fa-users"></i> '+n+' CP number'+(n===1?'':'s')+(WAM_SP.kind==='recurring'?' each time':''); };
window.wamSpVars=function(){ const V=$('wspVars'); if(!V) return; const t=WAM.templates.find(x=>x.id===WAM_SP.template_id), cus=t?(t.variables||[]).filter(v=>v.field==='custom'):[];
  V.innerHTML=cus.length?'<div class="wm-box"><div class="wm-sec">'+cus.map((v,i)=>'<label class="wam-l"'+(i?'':' style="margin-top:0"')+'>Text for {{'+v.n+'}}</label><input class="wam-in" value="'+wamE(WAM_SP.var_values[v.n]||'')+'" oninput="WAM_SP.var_values[\''+v.n+'\']=this.value">').join('')+'</div></div>':''; };
// date and time of the send (scheduled) or of the first send and the end (repeat)
window.wamSpWhen=function(){ const E=$('wspWhen'), B=$('wspWhenBox'), f=WAM_SP; if(!E) return; B.style.display=f.kind==='adhoc'?'none':'';
  const dbtn=(field,ph)=>'<button type="button" class="wdp-btn" onclick="wamDpOpen(this,\''+field+'\')"><i class="fa-regular fa-calendar"></i><span>'+(f[field]?wamE(wamDmy(f[field])):ph)+'</span><i class="fa-solid fa-chevron-down c"></i></button>';
  const tm=field=>'<div class="wtm"><input type="time" class="wam-in" value="'+wamE(f[field]||'')+'" onchange="WAM_SP.'+field+'=this.value;wamSpWhen()">'+['09:00','11:00','14:00','17:00'].map(x=>'<button type="button" class="'+(f[field]===x?'on':'')+'" onclick="WAM_SP.'+field+'=\''+x+'\';wamSpWhen()">'+wamTm(x)+'</button>').join('')+'</div>';
  E.innerHTML=f.kind==='scheduled'?'<label class="wam-l" style="margin-top:0">Date</label>'+dbtn('sdate','Choose the date')+'<label class="wam-l">Time <span>India time</span></label>'+tm('stime')
    :f.kind==='recurring'?'<label class="wam-l" style="margin-top:0">How often</label><div class="wsp-fr">'+WAM_FREQ.map(x=>'<button type="button" class="'+(f.frequency===x[0]?'on':'')+'" onclick="WAM_SP.frequency=\''+x[0]+'\';wamSpWhen()">'+x[1]+'</button>').join('')+'</div>'
      +'<label class="wam-l">First send</label>'+dbtn('start_date','Choose the date')+'<label class="wam-l">Time <span>India time</span></label>'+tm('send_time')
      +'<label class="wam-l">Stop after <span>optional</span></label>'+dbtn('end_date','No end date')+(f.end_date?'<button type="button" class="wdp-x" onclick="WAM_SP.end_date=null;wamSpWhen()">Remove the end date</button>':''):''; };
/* the calendar: month arrows, today marked, Today / Tomorrow / Next week - the same look as the one in Accountability */
window.wamDpOpen=function(btn,field){ if(CPM_POP&&CPM_POP.btn===btn){ cpmPopClose(); return; }
  const d=new Date((WAM_SP[field]||wamIso(new Date()))+'T00:00:00'); WDP={field,y:d.getFullYear(),m:d.getMonth(),btn}; CPM_POP={btn}; wamDpDraw(); };
function wamDpDraw(){ const s=WDP, today=wamIso(new Date()), min=s.field==='end_date'&&WAM_SP.start_date&&WAM_SP.start_date>today?WAM_SP.start_date:today, sel=WAM_SP[s.field]||'';
  const first=new Date(s.y,s.m,1).getDay(), n=new Date(s.y,s.m+1,0).getDate(), pn=new Date(s.y,s.m,0).getDate(), p2=x=>String(x).padStart(2,'0'); let i, h='<div class="wdp"><div class="wdp-h"><button type="button" onclick="wamDpMv(-1)"><i class="fa-solid fa-chevron-left"></i></button><b>'+WAM_MONL[s.m]+' '+s.y+'</b><button type="button" onclick="wamDpMv(1)"><i class="fa-solid fa-chevron-right"></i></button></div>'
    +'<div class="wdp-dow">'+['S','M','T','W','T','F','S'].map(x=>'<span>'+x+'</span>').join('')+'</div><div class="wdp-g">';
  for(i=0;i<first;i++) h+='<button type="button" class="pad" disabled>'+(pn-first+i+1)+'</button>';
  for(let d=1;d<=n;d++){ const iso=s.y+'-'+p2(s.m+1)+'-'+p2(d); h+='<button type="button" class="'+(iso===sel?'on':'')+(iso===today?' today':'')+'"'+(iso<min?' disabled':' onclick="wamDpPick(\''+iso+'\')"')+'>'+d+'</button>'; }
  const tail=(first+n)%7; if(tail) for(i=1;i<=7-tail;i++) h+='<button type="button" class="pad" disabled>'+i+'</button>';
  const q=(l,k)=>{ const iso=wamIso(new Date(Date.now()+k*864e5)); return '<button type="button"'+(iso<min?' disabled':' onclick="wamDpPick(\''+iso+'\')"')+'>'+l+'</button>'; };
  cpmPopShow(s.btn,h+'</div><div class="wdp-q">'+q('Today',0)+q('Tomorrow',1)+q('Next week',7)+'</div></div>',272); }
window.wamDpMv=function(d){ let m=WDP.m+d, y=WDP.y; if(m<0){ m=11; y--; } if(m>11){ m=0; y++; } WDP.m=m; WDP.y=y; wamDpDraw(); };
window.wamDpPick=function(iso){ WAM_SP[WDP.field]=iso; if(WDP.field==='start_date'&&WAM_SP.end_date&&WAM_SP.end_date<iso) WAM_SP.end_date=null; cpmPopClose(); wamSpWhen(); };
// Send / Schedule / Save: the send goes live at once (a one-off send within a minute, a schedule or repeat on its date)
window.wamSpGo=async function(){
  const f=WAM_SP, t=WAM.templates.find(x=>x.id===f.template_id);
  if(!t||t.status!=='approved') return toast('The template must be approved by Meta first','warn');
  if(!wamLive()) return toast('The WhatsApp number is not connected yet','warn');
  const ids=wamSpIds(); if(!ids.length) return toast('Choose at least one CP','warn');
  if((t.variables||[]).some(v=>v.field==='custom'&&!String(f.var_values[v.n]||'').trim())) return toast('Fill the text for every field','warn');
  const row={name:f.name||(t.name.replace(/_/g,' ')+' - '+new Date().toLocaleDateString('en-IN',{day:'numeric',month:'short'})),template_id:t.id,kind:f.kind,audience:{mode:'contacts',ids},var_values:f.var_values,send_at:null,frequency:null,start_date:null,send_time:null,end_date:null,updated_by:state.email,updated_at:new Date().toISOString()};
  let nx=null;
  if(f.kind==='scheduled'){ if(!f.sdate||!f.stime) return toast('Choose the date and the time','warn'); nx=new Date(f.sdate+'T'+f.stime+':00+05:30'); if(nx<new Date()) return toast('Choose a time that is still to come','warn'); row.send_at=nx.toISOString(); }
  else if(f.kind==='recurring'){ if(!f.start_date||!f.send_time) return toast('Choose the first date and the time','warn'); if(f.end_date&&f.end_date<f.start_date) return toast('The stop date is before the first date','warn');
    Object.assign(row,{frequency:f.frequency,start_date:f.start_date,send_time:f.send_time,end_date:f.end_date||null}); nx=wamNext(row,new Date()); if(!nx) return toast('No date is left before the end date','warn'); }
  else { if(!confirm('Send "'+t.name+'" now to '+ids.length+' CP number'+(ids.length===1?'':'s')+'?')) return; nx=new Date(); }
  const btn=$('wspBtn'); if(btn) btn.disabled=true;
  if(f.id&&f.status==='paused') row.next_run_at=nx.toISOString();
  let r=f.id?await W().from('campaigns').update(row).eq('id',f.id).select().single():await W().from('campaigns').insert(Object.assign(row,{status:'draft'})).select().single();
  if(!r.error&&r.data.status==='draft') r=await W().from('campaigns').update({status:'active',next_run_at:nx.toISOString(),skip_next:false,updated_by:state.email,updated_at:new Date().toISOString()}).eq('id',r.data.id).select().single();
  if(r.error){ if(btn) btn.disabled=false; return toast(r.error.message,'err'); }
  const i=WAM.campaigns.findIndex(x=>x.id===r.data.id); if(i>=0) WAM.campaigns[i]=r.data; else WAM.campaigns.unshift(r.data);
  WAM.cstat=null; toast(f.kind==='adhoc'?'Sending - it goes out within a minute':f.kind==='scheduled'?'Scheduled':'Saved','ok'); wcSpBack(); };
async function wamCampDetail(b,id){
  const c=WAM.campaigns.find(x=>x.id===id); if(!c){ b.innerHTML='<div class="card card-pad">Not found</div>'; return; }
  b.innerHTML=WAM_LOAD;
  const [runs,msgs]=await Promise.all([wamAll(()=>W().from('campaign_runs').select('*').eq('campaign_id',id).order('run_at',{ascending:false})),
    wamAll(()=>W().from('messages').select('id,contact_id,run_id,status,error,sent_at,delivered_at,read_at,clicked_at,replied_at').eq('campaign_id',id).order('id'))]);
  const t=WAM.templates.find(x=>x.id===c.template_id), S=wamStats(msgs);
  const tk=d=>d?'<i class="fa-solid fa-check" style="color:#16a34a"></i> <span class="wam-sub">'+wamE(wamTime(d))+'</span>':'<span class="wam-sub">—</span>';
  b.innerHTML='<div class="wm-bar"><button class="cpm-btn" onclick="navTo(\'cp_monitor/w/'+WT.tpl+'\')"><i class="fa-solid fa-arrow-left"></i> Templates</button><b style="font-size:16px">'+wamE(c.name)+'</b>'+wamChip(WAM_CST,c.status)+(c.is_sample?WAM_SAMPLE:'')+'<span class="cpm-sp"></span>'+(c.is_sample?'':wamCampActs(c))+'</div>'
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
function wamRange(r0){ const r=r0||WAM.rr, t=new Date(), iso=wamIso(t);
  if(r.day) return {s:r.day,e:r.day};
  if(r.q==='custom'&&r.from) return {s:r.from,e:r.to||r.from};
  if(r.q==='today') return {s:iso,e:iso};
  if(r.q==='yest'){ const y=wamIso(new Date(t.getTime()-864e5)); return {s:y,e:y}; }
  const n=+r.q||30; return {s:wamIso(new Date(t.getTime()-(n-1)*864e5)),e:iso}; }
const WAM_RV=['Templates','Sends','CPs'];
// 7 Dec 2026 (Ayush): Reports show TEMPLATE data only - never the genuine texts typed to CPs (nor the free_text_message wrapper they travel in)
function wamFtId(){ const t=WAM.templates.find(x=>x.name==='free_text_message'); return t?t.id:null; }
function wamTplMsg(m){ return m.direction==='out'&&m.kind==='template'&&!!m.template_id&&m.template_id!==wamFtId(); }
async function wamReports(b){
  const R=wamRange(), r=WAM.rr, sh=iso=>new Date(iso+'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  b.innerHTML='<div class="wm-bar"><div class="wm-seg">'+[['today','Today'],['yest','Yesterday'],['7','Last 7 days'],['14','Last 14 days'],['30','Last 30 days'],['90','Last 90 days']].map(x=>'<button class="'+(r.q===x[0]&&!r.day?'on':'')+'" onclick="WAM.rr.q=\''+x[0]+'\';WAM.rr.day=null;wamReports($(\'wamBody\'))">'+x[1]+'</button>').join('')
    +'<button class="'+(r.q==='custom'&&!r.day?'on':'')+'" onclick="wamRepCustom(this)"><i class="fa-regular fa-calendar"></i> Custom</button></div><span class="wam-sub" style="margin-left:6px">'+sh(R.s)+(R.e!==R.s?' – '+sh(R.e):'')+'</span>'
    +(r.day?'<button class="wm-clr" onclick="WAM.rr.day=null;wamReports($(\'wamBody\'))">'+sh(r.day)+' <i class="fa-solid fa-xmark"></i></button>':'')
    +'<span class="cpm-sp"></span><button class="cpm-btn" onclick="wamRepXls()"><i class="fa-solid fa-file-arrow-down"></i> Download report</button></div><div id="wamRep">'+WAM_LOAD+'</div>';
  const from=new Date(R.s+'T00:00:00').toISOString(), to=new Date(R.e+'T23:59:59.999').toISOString();
  const msgs=await wamAll(()=>W().from('messages').select('id,contact_id,conversation_id,direction,kind,sender_kind,sent_by,campaign_id,template_id,status,created_at,read_at,delivered_at,clicked_at,replied_at').gte('created_at',from).lte('created_at',to).order('id'));
  const E=$('wamRep'); if(!E) return; WAM.rmsgs=msgs;
  const out=msgs.filter(wamTplMsg), S=wamStats(out);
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
function wamRepRows(){ const msgs=WAM.rmsgs||[], out=msgs.filter(wamTplMsg), v=WAM.rr.view;
  if(v===0){ const g={}; out.forEach(m=>{ if(m.template_id) (g[m.template_id]=g[m.template_id]||[]).push(m); });
    return Object.keys(g).map(id=>({t:WAM.templates.find(x=>x.id===+id)||{id:+id,name:'(deleted template)'},s:wamStats(g[id])})).sort((a,c)=>c.s.sent-a.s.sent); }
  if(v===1){ const g={}; out.forEach(m=>{ if(m.campaign_id) (g[m.campaign_id]=g[m.campaign_id]||[]).push(m); });
    return Object.keys(g).map(id=>({c:WAM.campaigns.find(x=>x.id===+id)||{id:+id,name:'(deleted)'},s:wamStats(g[id])})).sort((a,c)=>c.s.sent-a.s.sent); }
  const per={}; out.forEach(m=>{ const p=per[m.contact_id]||(per[m.contact_id]={ct:wamContact(m.contact_id),o:[]}); p.o.push(m); });
  return Object.values(per).filter(p=>p.ct).map(p=>Object.assign(p,{s:wamStats(p.o)})).sort((a,c)=>(c.s.rep+c.s.click)-(a.s.rep+a.s.click)||c.s.read-a.s.read); }
window.wamRepTable=function(){ const T=$('wamRepT'); if(!T) return; const v=WAM.rr.view, rows=wamRepRows();
  document.querySelectorAll('#wamRep .wm-chips button').forEach((b,i)=>b.classList.toggle('on',i===v));
  const pc=(a,b,red)=>'<b'+(red&&a?' style="color:#dc2626"':'')+'>'+wamN(a)+'</b><span>'+(b?wamPct(a,b):'')+'</span>';
  const head=cols=>'<div class="wm-rt"><table><thead><tr>'+cols.map((c,i)=>'<th'+(i>=(v===3?1:1)?' class="n"':'')+'>'+c+'</th>').join('')+'</tr></thead><tbody>';
  if(!rows.length){ T.innerHTML='<div class="card card-pad wm-empty">Nothing in this period</div>'; return; }
  if(v===0){ T.innerHTML=head(['Template','Sent','Delivered','Read','Clicked','Replied','Not delivered'])+rows.map(x=>{ const t=x.t, s=x.s, btn=(t.buttons||[]);
      return '<tr><td><div class="wm-tn">'+wamThumb(t,44)+'<div><b class="one">'+wamE(String(t.body||t.name).split('\n')[0].replace(/[*_~]/g,'').slice(0,70))+'</b><span>'+wamE(t.name)+(t.is_sample?' · sample':'')+'</span>'
        +(btn.length?'<div class="wm-bchips">'+btn.map(b=>b.type==='url'?'<em class="u">'+wamE(b.text)+' · '+s.click+'</em>':b.type==='phone'?'<em class="off" title="WhatsApp does not report call taps">'+wamE(b.text)+' · not counted</em>':'<em>'+wamE(b.text)+'</em>').join('')+'</div>':'')+'</div></div></td>'
        +'<td class="n">'+pc(s.sent)+'</td><td class="n">'+pc(s.del,s.sent)+'</td><td class="n">'+pc(s.read,s.del)+'</td><td class="n">'+pc(s.click,s.read)+'</td><td class="n">'+pc(s.rep,s.read)+'</td><td class="n">'+pc(s.nd,0,1)+'</td></tr>'; }).join('')+'</tbody></table></div>'; return; }
  if(v===1){ T.innerHTML=head(['Send','Sent','Delivered','Read','Clicked','Replied','Not delivered'])+rows.map(x=>{ const c=x.c, s=x.s, t=WAM.templates.find(y=>y.id===c.template_id);
      return '<tr style="cursor:pointer" onclick="navTo(\'cp_monitor/w/'+WT.tpl+'/run/'+c.id+'\')"><td><div class="wm-tn">'+wamThumb(t,40)+'<div><b>'+wamE(c.name)+'</b><span>'+wamE(wamWhen(c))+'</span></div></div></td><td class="n">'+pc(s.sent)+'</td><td class="n">'+pc(s.del,s.sent)+'</td><td class="n">'+pc(s.read,s.del)+'</td><td class="n">'+pc(s.click,s.read)+'</td><td class="n">'+pc(s.rep,s.read)+'</td><td class="n">'+pc(s.nd,0,1)+'</td></tr>'; }).join('')+'</tbody></table></div>'; return; }
  T.innerHTML=head(['CP','Templates got','Read','Tapped','Replied','How engaged'])+rows.map(p=>{ const s=p.s, eng=!s.sent?'—':s.rep>=2||s.click>=2?'<span class="wm-eng hi">Very engaged</span>':s.rep||s.click?'<span class="wm-eng md">Engaged</span>':s.read?'<span class="wm-eng lo">Reads only</span>':'<span class="wm-eng no">Not engaging</span>';
      return '<tr><td><div class="wm-tn">'+wamAv(wamCpName(p.ct),32)+'<div><b>'+wamE(wamCpName(p.ct))+'</b><span>'+wamE((p.ct.person&&p.ct.person!==wamCpName(p.ct)?p.ct.person+' · ':'')+wamNum(p.ct.wa_number))+'</span></div></div></td><td class="n">'+wamN(s.sent)+'</td><td class="n">'+pc(s.read,s.del)+'</td><td class="n">'+pc(s.click,s.read)+'</td><td class="n">'+pc(s.rep,s.read)+'</td><td class="n">'+eng+'</td></tr>'; }).join('')+'</tbody></table></div>';
};
/* ---------------------------------------------------------------- Replies: every CP reply to a template (7 Dec 2026, Ayush) */
async function wamReplies(b){
  const r=WAM.rp, R=wamRange(r), ft=wamFtId(), sh=iso=>new Date(iso+'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  const tp=WAM.templates.filter(t=>t.id!==ft&&t.status!=='draft').sort((a,c)=>String(a.name).localeCompare(c.name));
  b.innerHTML='<div class="wm-bar"><div class="wm-seg">'+[['today','Today'],['yest','Yesterday'],['7','Last 7 days'],['14','Last 14 days'],['30','Last 30 days'],['90','Last 90 days']].map(x=>'<button class="'+(r.q===x[0]?'on':'')+'" onclick="WAM.rp.q=\''+x[0]+'\';wamReplies($(\'wamBody\'))">'+x[1]+'</button>').join('')+'</div>'
    +'<span class="wam-sub" style="margin-left:6px">'+sh(R.s)+(R.e!==R.s?' – '+sh(R.e):'')+'</span><span class="cpm-sp"></span>'
    +'<select class="wam-in" style="width:210px" onchange="WAM.rp.tpl=this.value;wamRplTable()"><option value="all">All templates</option>'+tp.map(t=>'<option value="'+t.id+'"'+(String(r.tpl)===String(t.id)?' selected':'')+'>'+wamE(t.name)+'</option>').join('')+'</select>'
    +'<input class="wam-in" style="width:220px" placeholder="Search a CP, number or reply" value="'+wamE(r.s)+'" oninput="WAM.rp.s=this.value;wamRplTable()"></div><div id="wamRpl">'+WAM_LOAD+'</div>';
  const from=new Date(R.s+'T00:00:00').toISOString(), to=new Date(R.e+'T23:59:59.999').toISOString();
  const [sent,inn]=await Promise.all([
    wamAll(()=>W().from('messages').select('id,contact_id,conversation_id,template_id,campaign_id,created_at,replied_at').eq('direction','out').eq('kind','template').not('replied_at','is',null).gte('replied_at',from).lte('replied_at',to).order('replied_at',{ascending:false}).order('id')),
    wamAll(()=>W().from('messages').select('id,contact_id,kind,body,media_name,created_at').eq('direction','in').gte('created_at',from).lte('created_at',to).order('id'))]);
  if(!$('wamRpl')) return;
  const byC={}; inn.forEach(m=>{ (byC[m.contact_id]=byC[m.contact_id]||[]).push(m); });
  WAM.rpData=sent.filter(m=>m.template_id!==ft).map(m=>{ const at=new Date(m.replied_at).getTime(), L=byC[m.contact_id]||[];
    let rep=L.find(x=>new Date(x.created_at).getTime()===at); if(!rep) rep=L.filter(x=>Math.abs(new Date(x.created_at).getTime()-at)<6e4)[0];
    return {m,ct:wamContact(m.contact_id),t:WAM.templates.find(x=>x.id===m.template_id),rep}; });
  wamRplTable();
}
window.wamRplTable=function(){ const E=$('wamRpl'); if(!E||!WAM.rpData) return; const r=WAM.rp, q=String(r.s||'').trim().toLowerCase();
  const txt=x=>x.rep?(x.rep.body||('['+x.rep.kind+']'+(x.rep.media_name?' '+x.rep.media_name:''))):'(reply)';
  const rows=WAM.rpData.filter(x=>(r.tpl==='all'||String(x.m.template_id)===String(r.tpl))&&(!q||(x.ct?(wamCpName(x.ct)+' '+x.ct.wa_number+' '+(x.ct.person||'')):'').toLowerCase().indexOf(q)>=0||txt(x).toLowerCase().indexOf(q)>=0||(x.t?x.t.name:'').toLowerCase().indexOf(q)>=0));
  const dur=ms=>{ const m=Math.max(0,ms/6e4); return m<1?'under a minute':m<60?Math.round(m)+' min':m<1440?Math.round(m/6)/10+' h':Math.round(m/144)/10+' days'; };
  if(!rows.length){ E.innerHTML='<div class="card card-pad wm-empty">No replies to a template in this period'+(WAM.rpData.length?' for this search':'')+'</div>'; return; }
  E.innerHTML='<div class="wam-sub" style="margin:2px 0 8px">'+wamN(rows.length)+' repl'+(rows.length===1?'y':'ies')+' to templates</div><div class="wm-rt"><table><thead><tr><th>CP</th><th>Template</th><th>Reply</th><th class="n">Replied</th><th class="n">After</th></tr></thead><tbody>'
    +rows.map(x=>{ const ct=x.ct, t=x.t;
      return '<tr style="cursor:pointer" onclick="navTo(\'cp_monitor/w/'+WT.inbox+'/'+x.m.conversation_id+'\')"><td><div class="wm-tn">'+wamAv(ct?wamCpName(ct):'?',32)+'<div><b>'+wamE(ct?wamCpName(ct):'Unknown')+'</b><span>'+wamE(ct?((ct.person&&ct.person!==wamCpName(ct)?ct.person+' · ':'')+wamNum(ct.wa_number)):'')+'</span></div></div></td>'
        +'<td><div class="wm-tn">'+(t?wamThumb(t,36):'')+'<div><b class="one">'+wamE(t?t.name:'(deleted template)')+'</b></div></div></td>'
        +'<td style="max-width:420px"><div class="one" title="'+wamE(txt(x))+'">'+wamE(txt(x).slice(0,240))+'</div></td><td class="n">'+wamE(wamTime(x.m.replied_at))+'</td><td class="n">'+wamE(dur(new Date(x.m.replied_at)-new Date(x.m.created_at)))+'</td></tr>'; }).join('')+'</tbody></table></div>'; };
window.wamRepXls=async function(){
  try{ if(typeof XLSX==='undefined'){ await new Promise((res,rej)=>{ const s=document.createElement('script'); s.src='https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js'; s.onload=res; s.onerror=rej; document.head.appendChild(s); }); } }
  catch(e){ toast('Could not load the Excel maker - check the internet connection','err'); return; }
  const R=wamRange(), rows=wamRepRows(), v=WAM.rr.view, st=s=>[s.sent,s.del,s.read,s.click,s.rep,s.nd];
  const H=['Sent','Delivered','Read','Clicked','Replied','Not delivered'];
  const aoa=v===0?[['Template','First line'].concat(H)].concat(rows.map(x=>[x.t.name,String(x.t.body||'').split('\n')[0]].concat(st(x.s))))
    :v===1?[['Send','When'].concat(H)].concat(rows.map(x=>[x.c.name,wamWhen(x.c)].concat(st(x.s))))
    :[['CP','Number','Templates got','Read','Tapped','Replied']].concat(rows.map(p=>[wamCpName(p.ct),wamNum(p.ct.wa_number),p.s.sent,p.s.read,p.s.click,p.s.rep]));
  const ws=XLSX.utils.aoa_to_sheet([['WhatsApp Monitoring - '+WAM_RV[v]+' - '+R.s+(R.e!==R.s?' to '+R.e:'')],[]].concat(aoa));
  ws['!cols']=aoa[0].map((h,i)=>({wch:i===0?34:i===1&&v<2?50:14}));
  const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,WAM_RV[v].replace(/[^A-Za-z ]/g,'').slice(0,28));
  XLSX.writeFile(wb,'WhatsApp Monitoring - '+WAM_RV[v].replace(/&/g,'and')+' - '+R.s+(R.e!==R.s?' to '+R.e:'')+'.xlsx'); };

/* ================================================================ SETTINGS: one page - the CP WhatsApp numbers */
async function wamSettings(E){
  const q=(WAM.cq||'').toLowerCase();
  const L=WAM.contacts.filter(c=>!q||(wamCpName(c)+' '+(c.person||'')+' '+c.wa_number).toLowerCase().includes(q));
  E.innerHTML='<div class="wm-bar"><div class="cpm-search"><i class="fa-solid fa-magnifying-glass"></i><input placeholder="Search" value="'+wamE(WAM.cq||'')+'" oninput="WAM.cq=this.value;wamSettings($(\'wamBody\'));const i=document.querySelector(\'#wamBody .cpm-search input\');i.focus();i.setSelectionRange(i.value.length,i.value.length)"></div><span class="wam-sub">'+WAM.contacts.length+' numbers · '+WAM.contacts.filter(wamEligible).length+' can be messaged · '+WAM.contacts.filter(c=>c.opted_out_at).length+' opted out</span><span class="cpm-sp"></span>'
    +'<button class="cpm-btn" onclick="wamCtBulk()"><i class="fa-solid fa-file-import"></i> Add many</button><button class="cpm-btn wam-pri" onclick="wamCtForm()"><i class="fa-solid fa-plus"></i> Add number</button></div>'
    +(L.length?'<div class="cpm-tw"><table class="cpm-t"><thead><tr><th>CP</th><th>Person</th><th>WhatsApp</th><th>Bucket</th><th>Agreed to messages</th><th>Status</th><th></th></tr></thead><tbody>'
      +L.slice(0,300).map(c=>'<tr><td><div class="wm-tn">'+wamAv(wamCpName(c),30)+'<div><b>'+wamE(wamCpName(c))+'</b>'+(c.is_sample?' '+WAM_SAMPLE:'')+'<span>'+wamE(c.partner_id?'CP ID '+c.partner_id:'Not a CP record')+'</span></div></div></td><td>'+wamE(c.person||'—')+(c.role?' <span class="wam-sub">'+wamE(c.role)+'</span>':'')+'</td><td>'+wamE(wamNum(c.wa_number))+'</td><td>'+(()=>{ const k=wamBucketOf(c); return k?'<span class="wm-bkp" style="--bc:'+wamE(k.color)+'">'+wamE(k.name)+'</span>':'<span class="wam-sub">—</span>'; })()+'</td><td>'+(c.consent?'<span style="color:#15803d"><i class="fa-solid fa-check"></i> Yes</span> <span class="wam-sub">'+wamE(c.consent_source||'')+'</span>':'<span style="color:#b45309">No</span>')+'</td>'
        +'<td>'+(c.opted_out_at?'<span style="color:#b91c1c">Opted out '+wamE(fmtDate(c.opted_out_at))+'</span>':'Active')+'</td><td style="text-align:right"><button class="wm-ib" onclick="wamCtForm('+c.id+')"><i class="fa-regular fa-pen-to-square"></i></button></td></tr>').join('')+'</tbody></table></div>'+(L.length>300?'<div class="wam-sub" style="padding:10px 4px">Showing the first 300 of '+L.length+' - search to find the rest.</div>':'')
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
  const i=WAM.contacts.findIndex(x=>x.id===r.data.id); if(i>=0) WAM.contacts[i]=r.data; else WAM.contacts.push(r.data); wamModalClose(); toast('Saved','ok'); wamSettings($('wamBody')); };
window.wamCtDel=async function(id){ if(!confirm('Delete this number? Its conversation and messages are deleted too.')) return; const r=await W().from('contacts').delete().eq('id',id); if(r.error) return toast(r.error.message,'err');
  WAM.contacts=WAM.contacts.filter(x=>x.id!==id); WAM.convs=WAM.convs.filter(x=>x.contact_id!==id); wamModalClose(); wamSettings($('wamBody')); };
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
  WAM.contacts=WAM.contacts.concat(r.data); wamModalClose(); toast(r.data.length+' numbers added','ok'); wamSettings($('wamBody')); };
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
+'.wm-inbox{display:grid;grid-template-columns:350px minmax(0,1fr);height:calc(100vh - 235px);min-height:520px;margin-top:12px;background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden}.wm-inbox.fs{position:fixed;inset:0;z-index:9000;height:100vh;margin:0;border-radius:0;border:0}'
+'.wm-pill{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:700;border-radius:999px;padding:1px 8px;white-space:nowrap}.wm-pill.nr{background:#fff7ed;color:#c2410c}.wm-pill.fl{background:#fef2f2;color:#b91c1c}'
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
+'.wam-b{position:relative}.wm-rp{position:absolute;top:4px;right:4px;width:24px;height:24px;border:0;border-radius:50%;background:rgba(255,255,255,.92);color:#54656f;cursor:pointer;display:none;align-items:center;justify-content:center;font-size:11px;box-shadow:0 1px 2px rgba(0,0,0,.2);z-index:2}.wam-b:hover .wm-rp{display:flex}.wm-rp:hover{color:#0f766e}'
+'.wm-q{border-left:4px solid #0f766e;background:rgba(0,0,0,.06);border-radius:6px;padding:4px 8px;margin-bottom:4px;cursor:pointer;min-width:0}.wm-q b{display:block;font-size:11.5px;color:#0f766e}.wm-q span{display:block;font-size:12px;color:#54656f;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:360px}'
+'.wm-qbar{display:flex;align-items:center;gap:8px;padding:8px 14px 0;background:#f0f2f5}.wm-qbar .wm-q{flex:1;background:#fff;cursor:default}.wm-qbar button{border:0;background:none;font-size:16px;color:#54656f;cursor:pointer}.wm-hl{outline:2px solid #0f766e;outline-offset:2px}'
+'.wam-b .tx{white-space:normal;word-wrap:break-word;line-height:1.42}.wam-b .mt{font-size:10.5px;color:#667781;text-align:right;margin-top:2px}.wam-b .mt span{margin-right:6px;font-weight:600}.wm-tt{font-size:10.5px;font-weight:700;color:#0f766e;margin-bottom:3px}.wm-bimg{display:block;width:100%;max-width:300px;border-radius:7px;margin-bottom:4px}'
+'.wam-file{display:block;cursor:pointer;color:#0f766e;font-weight:600;margin-bottom:4px}'
+'.wm-win.tpl{color:#92400e!important;background:#fffbeb!important}.wm-win.tpl i{font-size:11px!important;vertical-align:0!important}'
+'.wm-win{font-size:11.5px;color:#15803d;padding:6px 16px;background:#f0fdf4;border-top:1px solid var(--line)}.wm-win i{font-size:7px;vertical-align:2px;margin-right:4px}.wm-win.shut{color:#92400e;background:#fffbeb}.wm-win.shut i{font-size:11px;vertical-align:0}.wm-win.smp{color:#6d28d9;background:#f5f3ff}.wm-win.smp i{font-size:11px;vertical-align:0}'
+'.wam-rep{display:flex;gap:8px;align-items:flex-end;padding:10px 14px;background:#f0f2f5}.wam-rep textarea{flex:1;border:1px solid var(--line);border-radius:20px;padding:10px 16px;font:inherit;font-size:13.5px;resize:none;max-height:120px;line-height:1.35}.wam-rep .wm-ib{border-radius:50%;width:40px;height:40px;margin:0}'
+'.wam-send{width:42px;height:42px;flex:none;border-radius:50%;border:0;background:#16a34a;color:#fff;cursor:pointer;font-size:15px}.wam-send:hover{background:#15803d}'
+'.wm-id{border-left:1px solid var(--line);overflow:auto;background:#fcfcfd}.wm-idh{display:flex;flex-direction:column;align-items:center;gap:4px;padding:22px 16px 14px;border-bottom:1px solid var(--line);text-align:center}.wm-idh b{font-size:15px;margin-top:6px}.wm-idh span{font-size:12px;color:#64748b}'
+'.wm-sec{padding:12px 16px;border-bottom:1px solid #f1f5f9}.wm-kv{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;padding:4px 0}.wm-kv>span{color:#64748b;flex:none}.wm-kv>div{text-align:right}'
+'.wm-tag{display:inline-block;font-size:11px;background:#f1f5f9;color:#334155;border-radius:6px;padding:2px 7px;margin:1px 0;white-space:nowrap}.wm-tag.g{background:#f0fdf4;color:#15803d;font-weight:600}.wm-tag.wa{background:#ecfdf5;color:#047857}'
+'.wm-sel{display:flex;align-items:center;justify-content:space-between;cursor:pointer;text-align:left}'
/* buckets board */
+'.wm-board{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(180px,1fr);gap:12px;overflow-x:auto;padding:2px 2px 12px;align-items:stretch}'   /* 7 Dec 2026: the columns grow with their cards - the page scrolls, not each column */
+'.wm-col{--bc:#64748b;background:#f1f5f9;border-radius:14px;display:flex;flex-direction:column;min-height:0;border-top:4px solid var(--bc);transition:background .12s,box-shadow .12s}.wm-col.over{background:#e0f2fe;box-shadow:inset 0 0 0 2px #38bdf8}'
+'.wm-colh{padding:12px 14px 10px}.wm-colh .r1{display:flex;align-items:center;gap:8px}.wm-colh b{flex:1;min-width:0;font-size:13.5px;color:#0f172a;line-height:1.25}.wm-colh .r1>i{font-style:normal;font-weight:700;font-size:12px;border-radius:999px;padding:2px 10px;background:#fff;color:var(--bc);box-shadow:0 0 0 1px var(--bc) inset}.wm-colh span{display:block;font-size:11.5px;color:#64748b;line-height:1.35;margin-top:4px}'
+'.wm-cards{padding:0 10px 10px;display:flex;flex-direction:column;gap:7px;flex:1;min-height:80px}'
+'.wm-kc{display:flex;align-items:center;gap:9px;background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px;cursor:grab;box-shadow:0 1px 2px rgba(15,23,42,.04);transition:box-shadow .12s,transform .12s}.wm-kc:hover{box-shadow:0 4px 12px rgba(15,23,42,.1)}.wm-kc.drag{opacity:.45;transform:rotate(1.5deg)}'
+'.wm-kc .b{flex:1;min-width:0}.wm-kc .b b{display:block;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wm-kc .b span{display:block;font-size:11px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wm-kc>em{font-style:normal;font-size:11px;font-weight:700;color:#15803d;background:#f0fdf4;border-radius:6px;padding:1px 7px}'
+'.wm-drop{border:2px dashed #cbd5e1;border-radius:10px;padding:18px;text-align:center;font-size:12px;color:#94a3b8}.wm-dotc{width:9px;height:9px;border-radius:50%;display:inline-block;margin-right:4px}.wm-bkp{display:inline-block;font-size:11px;font-weight:600;border-radius:999px;padding:2px 9px;background:#f8fafc;color:var(--bc);box-shadow:0 0 0 1px var(--bc) inset;white-space:nowrap}'
/* templates */
+'.wm-tgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px}'
+'.wm-tc{background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden;cursor:pointer;display:flex;flex-direction:column;transition:box-shadow .12s,transform .12s}.wm-tc:hover{box-shadow:0 8px 22px rgba(15,23,42,.1);transform:translateY(-1px)}'
+'.wm-tcp{background:#efeae2;padding:14px 14px 12px;height:250px;overflow:hidden;position:relative}.wm-tcp:after{content:"";position:absolute;left:0;right:0;bottom:0;height:36px;background:linear-gradient(transparent,#efeae2)}'
+'.wm-tcp .ph-b{max-width:none;font-size:12px}.wm-tcp .ph-tx{font-size:12px;line-height:1.35}.wm-tcp .ph-b img{max-height:120px;object-fit:cover}.wm-tcp .ph-media{height:100px}.wm-tcp .ph-btn{max-width:none;font-size:12px;padding:6px}'
+'.wm-tcb{padding:11px 13px}.wm-tcb .n{display:flex;justify-content:space-between;gap:8px;align-items:center}.wm-tcb .n b{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
+'.wm-tcb .m{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:11.5px;color:#64748b;margin-top:5px}.wm-tcb .m .st{margin-left:auto}.wm-tcb .r{font-size:11.5px;color:#b91c1c;margin-top:5px}'
+'.wm-tact{display:flex;gap:6px;margin-top:10px}.wm-tact button{flex:1;border:1px solid var(--line);background:#fff;border-radius:9px;padding:7px 4px;font:inherit;font-size:12px;font-weight:700;color:#0f766e;cursor:pointer}.wm-tact button:hover{background:#0f766e;border-color:#0f766e;color:#fff}.wm-tact button i{margin-right:3px}.wm-tact.off{display:block;font-size:11.5px;color:#94a3b8;margin-top:8px}'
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
+'.wm-btnr{display:grid;grid-template-columns:28px 128px minmax(0,1fr) minmax(0,1.2fr) 72px;gap:8px;align-items:center;margin-bottom:8px;background:#f8fafc;border:1px solid var(--line);border-radius:10px;padding:8px}.wm-btnr .mv{display:flex;flex-direction:column;gap:2px}.wm-btnr .mv button,.wm-btnr .act button{border:0;background:#fff;border:1px solid var(--line);border-radius:6px;width:26px;height:20px;font-size:9px;color:#64748b;cursor:pointer}.wm-btnr .mv button:disabled{opacity:.35;cursor:default}.wm-btnr .act{display:flex;gap:4px}.wm-btnr .act button{width:30px;height:30px;font-size:12px}.wm-btnr .act button:hover,.wm-btnr .mv button:not(:disabled):hover{color:#0f766e;border-color:#0f766e}'
+'.wm-bwarn{background:#fffbeb;border:1px solid #fde68a;color:#92400e;border-radius:10px;padding:8px 12px;font-size:12.5px;margin-bottom:8px}.wm-bwarn button{border:0;background:#0f766e;color:#fff;border-radius:7px;padding:4px 10px;font:inherit;font-size:12px;font-weight:700;cursor:pointer;margin-left:6px}'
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
+'@media(max-width:900px){.wm-inbox{grid-template-columns:1fr;height:auto}.wm-ic{min-height:480px}.wam-tpl,.wm-grid2,.wm-cfg,.wm-cd{grid-template-columns:1fr}.wam-prevw{position:static}.wsp{grid-template-columns:1fr}.wsp-r{position:static}.wsp-l{height:520px}.wm-btnr{grid-template-columns:1fr}.wm-board{height:auto}.wm-ht{grid-template-columns:repeat(3,1fr)}.wm-fb{padding-left:20px}.wam-mb:has(.wm-pkr){grid-template-columns:1fr}}'
/* send page */
+'.wm-kb{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:#0f766e;background:#f0fdfa;border:1px solid #99f6e4;border-radius:999px;padding:4px 12px}'
+'.wsp{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:16px;align-items:stretch}.wsp-l{margin:0;position:relative;min-height:480px}.wsp-in{position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden}.wsp-r{display:flex;flex-direction:column;gap:12px}.wsp-r .wm-box{margin:0}.wsp-r .wm-phone.sm{min-height:0;max-height:none;overflow:visible}'
+'.wsp-lh{display:flex;align-items:center;gap:8px;padding:13px 16px 6px;font-size:14px}.wsp-lh b i{color:#0f766e;margin-right:5px}.wsp-lh span{margin-left:auto;font-size:12.5px;color:#0f766e;background:#f0fdfa;border-radius:999px;padding:2px 11px}'
+'.wsp-tb{display:flex;gap:8px;align-items:center;padding:6px 16px 8px;flex-wrap:wrap}.wsp-tb .cpm-search{flex:1 1 220px;max-width:340px}'
+'.wsp-bks{display:flex;flex-wrap:nowrap;gap:0;overflow-x:auto;overflow-y:hidden;padding:0 16px;border-bottom:1px solid #e2e8f0;scrollbar-width:thin}.wsp-bks button{--bc:#64748b;flex:none;display:inline-flex;align-items:center;gap:6px;border:0;border-bottom:3px solid transparent;background:none;padding:10px 14px 9px;margin-bottom:-1px;font:inherit;font-size:13px;font-weight:600;color:#64748b;cursor:pointer;white-space:nowrap}.wsp-bks button:hover{color:#0f172a}.wsp-bks button b{font-size:11px;font-weight:700;color:#94a3b8;background:#f1f5f9;border-radius:999px;padding:1px 7px}.wsp-bks button.on{color:#0f172a;border-bottom-color:var(--bc)}.wsp-bks button.on b{background:var(--bc);color:#fff}'
+'.wsp-sa{display:flex;align-items:center;gap:10px;padding:9px 16px;background:#f8fafc;border-bottom:1px solid #f1f5f9;font-size:12.5px}.wsp-sa label{display:flex;align-items:center;gap:9px;cursor:pointer;flex:1;min-width:0}.wsp-sa input{width:16px;height:16px;accent-color:#0f766e;flex:none}.wsp-sa span{color:#64748b}.wsp-sa a{color:#0f766e;font-weight:600;cursor:pointer;white-space:nowrap}'
+'.wsp-list{flex:1;overflow:auto;min-height:0}.wsp-row{display:flex;align-items:center;gap:11px;padding:9px 16px;border-bottom:1px solid #f8fafc;cursor:pointer}.wsp-row:hover{background:#f8fafc}.wsp-row.off{opacity:.55;cursor:default}.wsp-row input{width:16px;height:16px;accent-color:#0f766e;flex:none}'
+'.wsp-row .n{flex:1;min-width:0}.wsp-row .n b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wsp-row .n span{display:block;font-size:11.5px;color:#64748b}.wsp-bk{--bc:#64748b;font-style:normal;font-size:11px;font-weight:600;border-radius:999px;padding:2px 9px;color:var(--bc);box-shadow:0 0 0 1px var(--bc) inset;white-space:nowrap}.wsp-no{font-style:normal;font-size:11px;color:#b45309;white-space:nowrap}'
+'.wsp-go{background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px 14px}.wsp-n{font-size:13px;font-weight:600;color:#0f766e;margin-bottom:10px}.wsp-go .cpm-btn{width:100%;justify-content:center;height:44px;font-size:14px}'
+'.wsp-fr{display:flex;flex-wrap:wrap;gap:6px}.wsp-fr button{border:1px solid var(--line);background:#fff;border-radius:9px;padding:7px 11px;font:inherit;font-size:12px;font-weight:600;color:#334155;cursor:pointer}.wsp-fr button.on{background:#0f766e;border-color:#0f766e;color:#fff}'
+'.wtm{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.wtm .wam-in{width:128px}.wtm button{border:1px solid var(--line);background:#fff;border-radius:999px;padding:6px 11px;font:inherit;font-size:12px;font-weight:600;color:#334155;cursor:pointer}.wtm button.on{background:#f0fdfa;border-color:#0f766e;color:#0f766e}'
+'.wdp-btn{display:flex;align-items:center;gap:9px;width:100%;box-sizing:border-box;border:1px solid var(--line);background:#fff;border-radius:9px;padding:9px 12px;font:inherit;font-size:13px;font-weight:600;color:#0f172a;cursor:pointer;text-align:left}.wdp-btn:hover{border-color:#0f766e}.wdp-btn>i:first-child{color:#0f766e}.wdp-btn span{flex:1}.wdp-btn .c{font-size:10px;color:#94a3b8}.wdp-x{border:0;background:none;color:#b91c1c;font:inherit;font-size:12px;cursor:pointer;padding:6px 0 0}'
+'.wdp{padding:4px}.wdp-h{display:flex;align-items:center;gap:2px;margin-bottom:4px}.wdp-h b{flex:1;text-align:center;font-size:12.5px}.wdp-h button{width:26px;height:26px;border:0;border-radius:7px;background:transparent;color:#64748b;cursor:pointer;font-size:11px}.wdp-h button:hover{background:#f0fdfa;color:#0f766e}'
+'.wdp-dow,.wdp-g{display:grid;grid-template-columns:repeat(7,1fr)}.wdp-dow span{text-align:center;font-size:10px;font-weight:700;color:#94a3b8;padding-bottom:3px}.wdp-g{gap:1px}.wdp-g button{height:31px;border:0;border-radius:7px;background:transparent;font:inherit;font-size:12.5px;color:#0f172a;cursor:pointer;position:relative;padding:0}'
+'.wdp-g button:hover:not([disabled]):not(.on){background:#f0fdfa}.wdp-g button.pad{color:#94a3b8;opacity:.4}.wdp-g button[disabled]{color:#94a3b8;opacity:.3;cursor:default}.wdp-g button.on{background:#0f766e;color:#fff;font-weight:700}.wdp-g button.today:not(.on)::after{content:"";position:absolute;left:50%;bottom:4px;width:3px;height:3px;margin-left:-1.5px;border-radius:50%;background:#0f766e}'
+'.wdp-q{display:flex;gap:6px;margin-top:8px;padding-top:8px;border-top:1px solid #f1f5f9}.wdp-q button{flex:1;border:1px solid var(--line);background:#fff;border-radius:8px;padding:6px 4px;font:inherit;font-size:12px;font-weight:600;color:#334155;cursor:pointer}.wdp-q button:hover:not([disabled]){border-color:#0f766e;color:#0f766e}.wdp-q button[disabled]{opacity:.4;cursor:default}'
+'</style>';
