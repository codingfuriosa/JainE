/* ============================ WHATSAPP MONITORING - THE INBOX IS NOW A CHAT APP (7 Dec 2026) ============================
   Ayush: "In the Inbox when the CP gives Photo, Video, Location, Document, Excel, PDF, Docx ... should go properly like it goes in WhatsApp ...
   make a literal App for Mobile for the CP Team ... the same JainE login ... Contacts, a search bar, a contact can be pinned, last message date or
   time, proper text, media, voice record, reply, camera, a profile, reactions, text can be deleted, read or not read, copying text, pinning text
   inside a contact which both see ... a send Template button ... one common Send Template with the CP field."
   ONE implementation, two doors: the Inbox tab of CP Monitoring (laptop or phone) and the installable app cpchat.html (same code, no JainE frame,
   window.CPAPP = true). Whatever happens in one shows in the other at once (Supabase realtime on wam.messages / wam.conversations).
   Data: wam.messages (+ reply_to, reactions, deleted_at, pinned_at - migration 20261207240000), wam.chat_pins (a person's own pinned chats).
   Sending goes through wam-send: reply (text / photo / video / voice / file, optional quote), react, template. Delete = hidden for the whole team in
   JainE only: WhatsApp gives a business no way to take a sent message back from the CP, and the screen says so. */
const WC_RX=['👍','❤️','😂','😮','😢','🙏'];
let WC_INST=null, WC_AU=null;
window.addEventListener('beforeinstallprompt',e=>{ e.preventDefault(); WC_INST=e; });
const wcApp=()=>!!window.CPAPP;
const wcMob=()=>!!(window.matchMedia&&window.matchMedia('(max-width:820px)').matches);
const wcStandalone=()=>!!((window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches)||navigator.standalone);

/* ---------------------------------------------------------------- small helpers */
function wcStamp(d){ if(!d) return ''; const t=new Date(d), n=new Date(), y=new Date(Date.now()-864e5);
  if(t.toDateString()===n.toDateString()) return t.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'});
  if(t.toDateString()===y.toDateString()) return 'Yesterday';
  if(n-t<6*864e5) return t.toLocaleDateString('en-IN',{weekday:'long'});
  return t.toLocaleDateString('en-IN',{day:'2-digit',month:'2-digit',year:'numeric'}); }
function wcHm(d){ return new Date(d).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}); }
function wamDay(d){ const t=new Date(d), n=new Date(), y=new Date(Date.now()-864e5); return t.toDateString()===n.toDateString()?'Today':t.toDateString()===y.toDateString()?'Yesterday':t.toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric'}); }
// "Not read": the last message we sent is delivered but the CP has not opened it (and has not written since)
function wamNoRead(c){ const o=(WAM.lastOut||{})[c.id]; return !!o&&!o.read_at&&o.status!=='read'&&(o.status==='sent'||o.status==='delivered')&&(!c.last_in_at||new Date(c.last_in_at)<new Date(o.created_at)); }
function wamOutFailed(c){ const o=(WAM.lastOut||{})[c.id]; return !!o&&o.status==='failed'&&(!c.last_in_at||new Date(c.last_in_at)<new Date(o.created_at)); }
function wcTick(st){ return st==='read'?'<i class="fa-solid fa-check-double wc-rd" title="Read"></i>':st==='delivered'?'<i class="fa-solid fa-check-double" title="Delivered, not read yet"></i>':st==='sent'?'<i class="fa-solid fa-check" title="Sent"></i>':st==='failed'?'<i class="fa-solid fa-circle-exclamation wc-fl" title="Not sent"></i>':'<i class="fa-regular fa-clock" title="Sending"></i>'; }
function wcExt(n){ return (String(n||'').split('.').pop()||'').toLowerCase(); }
function wcDocIc(n){ const e=wcExt(n);
  return /^pdf$/.test(e)?['fa-solid fa-file-pdf','#e11d48','PDF']:/^(xls|xlsx|csv|xlsm)$/.test(e)?['fa-solid fa-file-excel','#16a34a','Excel']:/^(doc|docx)$/.test(e)?['fa-solid fa-file-word','#2563eb','Word']
    :/^(ppt|pptx)$/.test(e)?['fa-solid fa-file-powerpoint','#ea580c','PowerPoint']:/^(zip|rar|7z)$/.test(e)?['fa-solid fa-file-zipper','#7c3aed','Archive']:/^(txt)$/.test(e)?['fa-solid fa-file-lines','#64748b','Text']:['fa-solid fa-file','#64748b',(e||'file').toUpperCase()]; }
function wcLoc(b){ const m=String(b||'').match(/(-?\d{1,3}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)\s*$/); if(!m) return null;
  return {lat:+m[1],lng:+m[2],txt:String(b).replace(/^\[Location\]\s*/,'').replace(m[0],'').trim()}; }
function wcTileOld(lat,lng){ const z=16, n=Math.pow(2,z), x=(lng+180)/360*n, r=lat*Math.PI/180, y=(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n, tx=Math.floor(x), ty=Math.floor(y), px=Math.round(-(x-tx)*256+135), py=Math.round(-(y-ty)*256+65), u=[], p=[];
  for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){ u.push("url(https://tile.openstreetmap.org/"+z+"/"+(tx+dx)+"/"+(ty+dy)+".png)"); p.push((px+dx*256)+"px "+(py+dy*256)+"px"); }
  return {bg:"background-image:"+u.join(",")+";background-position:"+p.join(",")+";background-repeat:no-repeat"}; }
function wcTile(lat,lng){ const z=16, n=Math.pow(2,z), x=(lng+180)/360*n, r=lat*Math.PI/180, y=(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n, tx=Math.floor(x), ty=Math.floor(y), px=Math.round(-(x-tx)*256+135), py=Math.round(-(y-ty)*256+65); let h='';
  for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) h+='<img alt="" loading="lazy" onerror="this.remove()" style="position:absolute;width:256px;height:256px;max-width:none;left:'+(px+dx*256)+'px;top:'+(py+dy*256)+'px" src="https://tile.openstreetmap.org/'+z+'/'+(tx+dx)+'/'+(ty+dy)+'.png">';
  return {imgs:h}; }
function wcText(b){ return wamFmt(b||'').replace(/(https?:\/\/[^\s<]*[^\s<.,;:!?)])/g,'<a href="$1" target="_blank" rel="noopener">$1</a>'); }
function wcSnip(m){ if(!m) return ''; const t=m.template_id?WAM.templates.find(x=>x.id===m.template_id):null, k=m.kind, cap=String(m.body||'').replace(/\s+/g,' ').trim();
  // like WhatsApp: a photo / video / file shows its kind (and caption), never the file name
  const lab={image:'\uD83D\uDCF7 Photo',video:'\uD83C\uDFA5 Video',audio:'\uD83C\uDFA4 Voice message',sticker:'Sticker',document:'\uD83D\uDCC4 Document',location:'\uD83D\uDCCD Location',contacts:'\uD83D\uDC64 Contact'}[k];
  if(lab) return (lab+(cap&&k!=='location'&&k!=='contacts'&&k!=='audio'?' '+cap:'')).slice(0,120);
  return String(m.body||(t?'Template · '+t.name:m.media_name?'\uD83D\uDCCE File':'['+(k||'message')+']')).replace(/\s+/g,' ').slice(0,120); }
function wcCur(){ const c=WAM.convs.find(x=>x.id===WAM.open)||null, ct=c?wamContact(c.contact_id):(WAM.openCt?wamContact(WAM.openCt):null); return {c,ct}; }
function wcOpen24(c){ return !!(c&&c.last_in_at&&(Date.now()-new Date(c.last_in_at).getTime())<24*3600e3); }

/* ---------------------------------------------------------------- private media: signed links, kept for the hour */
async function wcSign(ps){ const now=Date.now(), need=[...new Set(ps)].filter(p=>p&&!/^(asset:|blob:)/.test(p)&&(!WAM.murl[p]||now-WAM.murl[p].t>45*60000));
  for(let i=0;i<need.length;i+=50){ const part=need.slice(i,i+50);
    try{ const r=await sb.storage.from('wam-media').createSignedUrls(part,3600); (r.data||[]).forEach(x=>{ if(x&&x.signedUrl&&x.path) WAM.murl[x.path]={u:x.signedUrl,t:now}; }); }catch(_e){} } }
async function wcFill(root){ const R=root||document, els=[...R.querySelectorAll('[data-mp]')]; if(els.length){ await wcSign(els.map(e=>e.dataset.mp));
    els.forEach(e=>{ const o=WAM.murl[e.dataset.mp]; if(!o) return; const u=o.u+(e.tagName==='VIDEO'?'#t=0.1':''); if(e.getAttribute('src')!==u) e.setAttribute('src',u); }); }
  const au=[...R.querySelectorAll('.wc-au[data-au]')]; if(au.length){ await wcSign(au.map(e=>e.dataset.au));
    au.forEach(e=>{ const p=e.dataset.au, d=e.querySelector('.wc-dur'); if(!d||d.dataset.s) return; if(WAM.adur[p]){ d.textContent=WAM.adur[p]; d.dataset.s=1; return; }
      const o=WAM.murl[p]; if(!o) return; d.dataset.s=1; const a=new Audio(); a.preload='metadata'; a.onloadedmetadata=()=>{ if(isFinite(a.duration)){ const s=Math.round(a.duration); WAM.adur[p]=Math.floor(s/60)+':'+String(s%60).padStart(2,'0'); d.textContent=WAM.adur[p]; } }; a.src=o.u; }); } }

/* ---------------------------------------------------------------- the list of chats */
const WAM_IF=[['all','All'],['unread','Unread'],['reply','Waiting for us'],['noread','Not read']];
async function wamInbox(b,seg){
  if(seg&&seg[0]){ WAM.open=+seg[0]; WAM.openCt=null; } else if(wcMob()){ WAM.open=null; WAM.openCt=null; }
  WAM.fs=false; WAM.shell=''; WAM.pins=WAM.pins||{}; WAM.murl=WAM.murl||{}; WAM.draft=WAM.draft||{}; WAM.adur=WAM.adur||{}; WAM.pinIdx=WAM.pinIdx||{};
  if(!WAM.pinsLoaded){ WAM.pinsLoaded=true; try{ const r=await W().from('chat_pins').select('contact_id,pinned_at').eq('email',state.email); (r.data||[]).forEach(x=>{ WAM.pins[x.contact_id]=x.pinned_at; }); }catch(_e){} }
  const app=wcApp();
  b.innerHTML='<div class="wc'+(app?' app':'')+'" id="wamInbox" data-pane="'+(WAM.open||WAM.openCt?'chat':'list')+'"><div class="wc-l">'
    +'<div class="wc-lh">'+(app?'<img src="assets/cpchat/icon-192.png" alt="" class="wc-logo"><b class="wc-lt">JainE Chat</b>':'<b class="wc-lt">Chats</b>')+'<span style="flex:1"></span>'
    +'<button class="wc-ibtn" title="Send a template to CPs" onclick="wcTpl(0)"><i class="fa-solid fa-paper-plane"></i></button>'
    +(app?'':'<button class="wc-ibtn wc-fsb" id="wamFsB" title="Full screen" onclick="wamFs()"><i class="fa-solid fa-expand"></i></button>')
    +'<button class="wc-ibtn" title="More" onclick="wcListMenu(event)"><i class="fa-solid fa-ellipsis-vertical"></i></button></div>'
    +(wamLive()?'':'<div class="wc-off"><i class="fa-solid fa-plug-circle-xmark"></i> The WhatsApp number is not connected yet</div>')
    +'<div class="wc-sr"><i class="fa-solid fa-magnifying-glass"></i><input id="wamQ" placeholder="Search CP, firm or number" value="'+wamE(WAM.q)+'" oninput="WAM.q=this.value;wamInboxPaint()"></div>'
    +'<div class="wc-chips" id="wamIf"></div><div class="wc-list" id="wamList"></div></div><div class="wc-c" id="wamChat"></div></div>';
  wcBindList($('wamList'));
  await wamInboxPaint(true);
}
window.wamFs=function(){ WAM.fs=!WAM.fs; const e=$('wamInbox'); if(!e) return; e.classList.toggle('fs',WAM.fs);
  const b=$('wamFsB'); if(b){ b.title=WAM.fs?'Exit full screen (Esc)':'Full screen'; b.innerHTML='<i class="fa-solid fa-'+(WAM.fs?'compress':'expand')+'"></i>'; } };
document.addEventListener('keydown',function(e){ if(e.key!=='Escape') return; if($('wcVw')){ wcVwClose(); return; } if($('wcMenu')){ wcMenuClose(); return; } if($('wcSheet')){ wcSheetClose(); return; } if($('wcProf')){ wcProfClose(); return; }
  if(WAM&&WAM.fs&&!document.getElementById('wamModal')&&!document.getElementById('cpmPop')) window.wamFs(); });
function wcPrev(c,ct){ const t=String(c.last_text||'').trim(); if(!t) return wamE(wamNum(ct.wa_number));
  const m=t.match(/^\[(image|photo|video|audio|voice note|document|sticker|location|contact)\]\s*(.*)$/i), k=m?m[1].toLowerCase():'', rest=m?m[2]:'';
  const ic={image:['fa-solid fa-camera','Photo'],photo:['fa-solid fa-camera','Photo'],video:['fa-solid fa-video','Video'],audio:['fa-solid fa-microphone','Voice message'],'voice note':['fa-solid fa-microphone','Voice message'],document:['fa-solid fa-file-lines',rest||'Document'],sticker:['fa-regular fa-face-smile','Sticker'],location:['fa-solid fa-location-dot','Location'],contact:['fa-solid fa-address-card','Contact']}[k];
  return ic?'<i class="'+ic[0]+'"></i> '+wamE(ic[1]):wamE(t); }
async function wamInboxPaint(fetch){
  const L=$('wamList'); if(!L) return;
  const q=WAM.q.toLowerCase(), byCt={}; WAM.convs.forEach(c=>byCt[c.contact_id]=c);
  const all=WAM.contacts.map(ct=>({c:byCt[ct.id]||null,ct})).sort((a,b)=>((WAM.pins[b.ct.id]?1:0)-(WAM.pins[a.ct.id]?1:0))||(WAM.pins[a.ct.id]&&WAM.pins[b.ct.id]?String(WAM.pins[b.ct.id]).localeCompare(String(WAM.pins[a.ct.id])):0)
    ||((a.c?0:1)-(b.c?0:1))||(a.c&&b.c?String(b.c.last_at||'').localeCompare(String(a.c.last_at||'')):String(wamCpName(a.ct)).localeCompare(String(wamCpName(b.ct)))));
  const is=(f,x)=>f==='all'?true:!x.c?false:f==='reply'?wamWaiting(x.c):f==='unread'?x.c.unread>0:f==='noread'?wamNoRead(x.c):true;
  $('wamIf').innerHTML=WAM_IF.map(f=>{ const n=f[0]==='all'?0:all.filter(x=>is(f[0],x)).length; return '<button class="'+(WAM.iflt===f[0]?'on':'')+'" onclick="WAM.iflt=\''+f[0]+'\';wamInboxPaint()">'+f[1]+(n?' <b>'+n+'</b>':'')+'</button>'; }).join('');
  const rows=all.filter(x=>is(WAM.iflt,x)).filter(x=>!q||(wamCpName(x.ct)+' '+(x.ct.person||'')+' '+x.ct.wa_number+' '+wamFirm(x.ct)).toLowerCase().includes(q)), more=rows.length>300?rows.length-300:0;
  L.innerHTML=rows.length?rows.slice(0,300).map(x=>{ const c=x.c, ct=x.ct, nr=c&&wamNoRead(c), fl=c&&wamOutFailed(c), on=c?WAM.open===c.id:WAM.openCt===ct.id, lo=c&&WAM.lastOut[c.id];
      const mine=c&&c.last_at&&(!c.last_in_at||c.last_at>c.last_in_at), pin=!!WAM.pins[ct.id];
      return '<div class="wc-r'+(on?' on':'')+'" data-ct="'+ct.id+'" onclick="'+(c?'wamOpen('+c.id+')':'wamOpenCt('+ct.id+')')+'">'+wamAv(wamCpName(ct),48)+'<div class="wc-rb"><div class="t"><b>'+wamE(wamCpName(ct))+'</b><span class="'+(c&&c.unread?'g':'')+'">'+(c?wamE(wcStamp(c.last_at)):'')+'</span></div>'
        +'<div class="t"><em>'+(mine&&lo?wcTick(lo.status)+' ':'')+(c?wcPrev(c,ct):wamE(wamNum(ct.wa_number)))+'</em>'+(pin?'<i class="fa-solid fa-thumbtack wc-pn"></i>':'')+(c&&c.unread?'<i class="wm-un">'+c.unread+'</i>':'')+'</div>'
        +((nr||fl||(ct.person&&ct.person!==wamCpName(ct)))?'<div class="t2">'+(nr?'<span class="wm-pill nr" title="The CP has not read our last message"><i class="fa-regular fa-eye-slash"></i> Not read</span>':'')+(fl?'<span class="wm-pill fl"><i class="fa-solid fa-circle-exclamation"></i> Not delivered</span>':'')+(ct.person&&ct.person!==wamCpName(ct)?'<span>'+wamE(ct.person)+'</span>':'')+'</div>':'')+'</div></div>'; }).join('')
      +(more?'<div class="wm-empty">'+more+' more - search to find them.</div>':'')
    :'<div class="wm-empty">'+(WAM.contacts.length?'No CP here':'No CP numbers yet.<br>Add them in <a onclick="navTo(\'cp_monitor/w/'+WT.set+'\')">Settings</a>.')+'</div>';
  const I=$('wamInbox'); if(I) I.dataset.pane=(WAM.open||WAM.openCt)?'chat':'list';
  if(WAM.open) await wamChatPaint(fetch);
  else if(WAM.openCt&&wamContact(WAM.openCt)) await wcBlankPaint(wamContact(WAM.openCt));
  else { WAM.shell=''; $('wamChat').innerHTML='<div class="wm-blank"><i class="fa-brands fa-whatsapp"></i><b>Choose a CP</b><span>CP replies arrive here live.</span></div>'; }
}
// right-click or long press on a chat: pin it, open the profile, send a template
function wcBindList(L){ if(!L) return; let tm=null, lp=false;
  const ct=e=>{ const r=e.target.closest('.wc-r'); return r?+r.dataset.ct:0; };
  L.addEventListener('contextmenu',e=>{ const id=ct(e); if(!id) return; e.preventDefault(); wcRowMenu(e,id); });
  L.addEventListener('touchstart',e=>{ const id=ct(e); lp=false; clearTimeout(tm); if(!id) return; tm=setTimeout(()=>{ lp=true; if(navigator.vibrate) try{ navigator.vibrate(15); }catch(_e){} wcRowMenu(null,id); },520); },{passive:true});
  ['touchend','touchmove','touchcancel'].forEach(n=>L.addEventListener(n,()=>clearTimeout(tm),{passive:true}));
  L.addEventListener('click',e=>{ if(lp){ e.stopPropagation(); e.preventDefault(); lp=false; } },true); }
function wcRowMenu(e,ctId){ const ct=wamContact(ctId); if(!ct) return; const pin=!!WAM.pins[ctId];
  wcMenuOpen(e,'',[[pin?'fa-solid fa-thumbtack':'fa-solid fa-thumbtack',pin?'Unpin chat':'Pin chat to the top','wcPinChat('+ctId+')'],['fa-regular fa-id-card','Contact info','wcProfile('+ctId+')']].concat(wamCanSend(ct)?[['fa-regular fa-file-lines','Send a template','wcTpl('+ctId+')']]:[]),wamCpName(ct)); }
window.wcPinChat=async function(ctId){ wcMenuClose(); const was=!!WAM.pins[ctId];
  if(was) delete WAM.pins[ctId]; else WAM.pins[ctId]=new Date().toISOString(); wamInboxPaint();
  const r=was?await W().from('chat_pins').delete().eq('email',state.email).eq('contact_id',ctId):await W().from('chat_pins').upsert({email:state.email,contact_id:ctId,pinned_at:WAM.pins[ctId]},{onConflict:'email,contact_id'});
  if(r.error){ if(was) WAM.pins[ctId]=new Date().toISOString(); else delete WAM.pins[ctId]; wamInboxPaint(); toast(r.error.message,'err'); } };
window.wcListMenu=function(e){ const it=[['fa-solid fa-paper-plane','Send a template to CPs','wcTpl(0)'],['fa-solid fa-rotate','Refresh','wamReload()']];
  if(!wcStandalone()) it.push(['fa-solid fa-mobile-screen-button',wcApp()?'Install this app':'Get the phone app','wcInstall()']);
  if(wcApp()){ it.push(['fa-solid fa-house','Open JainE','location.href=\'index.html\'']); it.push(['fa-solid fa-right-from-bracket','Sign out','wcSignOut()']); }
  wcMenuOpen(e,'',it); };
window.wcInstall=async function(){ wcMenuClose();
  if(WC_INST){ try{ WC_INST.prompt(); await WC_INST.userChoice; }catch(_e){} WC_INST=null; return; }
  wamModal('Get JainE Chat on your phone','<div class="wc-how"><p>Open <b>'+wamE(location.origin+location.pathname.replace(/[^/]*$/,'')+'cpchat.html')+'</b> on the phone and sign in with your JainE login. It stays signed in.</p>'
    +'<p><b>Android (Chrome):</b> tap the menu <i class="fa-solid fa-ellipsis-vertical"></i> then <b>Install app</b> / <b>Add to Home screen</b>.</p><p><b>iPhone (Safari):</b> tap Share <i class="fa-solid fa-arrow-up-from-bracket"></i> then <b>Add to Home Screen</b>.</p><p>It then opens full screen with its own icon, like any other app.</p></div>',480); };
window.wcSignOut=async function(){ wcMenuClose(); try{ await sb.auth.signOut({scope:'local'}); }catch(_e){} location.replace(LOGIN_PAGE); };

/* ---------------------------------------------------------------- popup menu (a popover on a laptop, a bottom sheet on a phone) */
function wcMenuOpen(e,head,items,title){ wcMenuClose(); const sheet=wcMob()||!e, d=document.createElement('div'); d.id='wcMenu'; d.className='wc-mnbg'+(sheet?' sheet':'');
  d.innerHTML='<div class="wc-mn">'+(title?'<div class="wc-mnt">'+wamE(title)+'</div>':'')+head+items.map(x=>'<button class="wc-mi'+(x[3]?' bad':'')+'" onclick="'+x[2]+'"><i class="'+x[0]+'"></i><span>'+wamE(x[1])+'</span></button>').join('')+'</div>';
  d.addEventListener('mousedown',ev=>{ if(ev.target===d) wcMenuClose(); }); d.addEventListener('touchstart',ev=>{ if(ev.target===d) wcMenuClose(); },{passive:true});
  document.body.appendChild(d);
  if(!sheet){ const m=d.firstChild, w=m.offsetWidth, h=m.offsetHeight; m.style.left=Math.max(8,Math.min(e.clientX,innerWidth-w-8))+'px'; m.style.top=Math.max(8,Math.min(e.clientY,innerHeight-h-8))+'px'; } }
function wcMenuClose(){ const d=$('wcMenu'); if(d) d.remove(); }

/* ---------------------------------------------------------------- opening a chat */
function wcUrl(path){ const h='#/'+path.split('/').slice(1).join('/'); if(location.hash===h) return; if(wcMob()){ history.pushState(null,'',h); WAM.pushed=true; } else history.replaceState(null,'',h); LAST_RENDER_HASH=location.hash; }
window.wamOpen=async function(id){ WAM.open=id; WAM.openCt=null; wcUrl('cp_monitor/w/'+WT.inbox+'/'+id);
  const c=WAM.convs.find(x=>x.id===id); if(c&&c.unread){ c.unread=0; W().from('conversations').update({unread:0}).eq('id',id).then(()=>{}); }
  // 8 Dec 2026: the chat slides in straight away (the list is not redrawn), shows what we already have and refreshes behind it
  const I=$('wamInbox'); if(!I||!$('wamList')){ await wamInboxPaint(true); return; }
  const had=!!WAM.msgs[id], p=wamChatPaint(false);   // a chat we already have is drawn at once, off-screen; a new one shows its spinner
  requestAnimationFrame(()=>{ if(WAM.open!==id) return; I.dataset.pane='chat'; wcRowOn(c&&c.contact_id); if(window.wcEnter) wcEnter(); });
  await p; if(had&&WAM.open===id) wamChatPaint(true); };
window.wcEnter=function(){ if(wcMob()) return; const C=$('wamChat'); if(!C) return; C.classList.remove('enter'); void C.offsetWidth; C.classList.add('enter'); };
function wcRowOn(ctId){ document.querySelectorAll('#wamList .wc-r.on').forEach(e=>e.classList.remove('on')); if(ctId){ const r=document.querySelector('#wamList .wc-r[data-ct="'+ctId+'"]'); if(r) r.classList.add('on'); } }
// Back / Forward inside the Inbox: just move the pane, no rebuild (a rebuild reloaded the list and flashed)
window.wcSoft=function(seg){ const I=$('wamInbox'); if(!I||!$('wamList')||!$('wamChat')) return false; const rest=(seg||[]).slice(2), id=rest[0]?+rest[0]:0;
  if(id){ if(WAM.open!==id||WAM.openCt){ WAM.open=id; WAM.openCt=null; I.dataset.pane='chat'; const c=WAM.convs.find(x=>x.id===id); wcRowOn(c&&c.contact_id); wamChatPaint(false); } return true; }
  if(wcMob()){ WAM.open=null; WAM.openCt=null; I.dataset.pane='list'; wcRowOn(0); const L=$('wamList'), top=L.scrollTop; wamInboxPaint(); L.scrollTop=top; return true; }
  return false; };
window.wamOpenCt=function(id){ WAM.open=null; WAM.openCt=id; wcUrl('cp_monitor/w/'+WT.inbox); wamInboxPaint(); };
window.wcBack=function(){ if(WAM.pushed){ WAM.pushed=false; history.back(); return; } WAM.open=null; WAM.openCt=null; WAM.shell=''; history.replaceState(null,'','#/w/'+WT.inbox); LAST_RENDER_HASH=location.hash; wamInboxPaint(); };
function wcShell(){ return '<div class="wc-ch"><button class="wc-ibtn wc-bk" onclick="wcBack()" title="Back"><i class="fa-solid fa-arrow-left"></i></button><div class="wc-hd" id="wcHd" onclick="wcProfile()"></div><div class="wc-ha" id="wcHa"></div></div>'
  +'<div id="wcPinBar"></div><div class="wc-msgs" id="wamMsgs"></div>'
  +'<div class="wc-ft"><div id="wamQuote"></div><div id="wcPrev"></div><div class="wc-win" id="wcWin"></div><div class="wc-comp" id="wcComp"></div></div>'
  +'<input type="file" id="wcFCam" accept="image/*,video/*" capture="environment" hidden onchange="wcPick(this)">'
  +'<input type="file" id="wcFGal" accept="image/*,video/*" hidden onchange="wcPick(this)"><input type="file" id="wcFDoc" hidden onchange="wcPick(this)">'; }
function wcHead(c,ct){ $('wcHd').innerHTML=wamAv(wamCpName(ct),40)+'<div class="n"><b>'+wamE(wamCpName(ct))+'</b><span>'+wamE(wamNum(ct&&ct.wa_number))+(ct&&ct.person&&ct.person!==wamCpName(ct)?' · '+wamE(ct.person):'')+'</span></div>';
  $('wcHa').innerHTML=(wamCanSend(ct)?'<button class="wc-tplb" onclick="wcTpl('+ct.id+')" title="Send a template"><i class="fa-regular fa-file-lines"></i><span>Template</span></button>':'')+'<button class="wc-ibtn" title="Contact info" onclick="wcProfile()"><i class="fa-solid fa-circle-info"></i></button>'; }
function wcWin(c,ct){ const sendOk=wamCanSend(ct), open24=wcOpen24(c), ft=WAM.templates.find(t=>t.name==='free_text_message'&&t.status==='approved'), E=$('wcWin'); if(!E) return;
  E.className='wc-win'+(!sendOk||!(open24||ft)?' shut':!open24?' tpl':'');
  E.innerHTML=!sendOk?'<i class="fa-solid fa-lock"></i> Sending is switched off for now - only the test number can be messaged.'
    :!c?'<i class="fa-solid fa-lock"></i> No messages yet - start with an approved template.'
    :open24?'<i class="fa-solid fa-circle"></i> You can reply until '+wamE(wamTime(new Date(new Date(c.last_in_at).getTime()+24*3600e3)))
    :ft?'<i class="fa-solid fa-envelope"></i> The CP has not written in the last 24 hours - your message goes inside our standard template (WhatsApp rule).'
    :'<i class="fa-solid fa-lock"></i> The CP has not written in the last 24 hours, so only a template can be sent. To type here, get the template free_text_message approved in Templates.'; }
async function wamChatPaint(fetch){
  const C=$('wamChat'), c=WAM.convs.find(x=>x.id===WAM.open); if(!C) return;
  if(!c){ WAM.shell=''; C.innerHTML='<div class="wm-blank">Conversation not found</div>'; return; }
  const ct=wamContact(c.contact_id);
  const first=WAM.shell!=='c'+c.id; if(first){ WAM.shell='c'+c.id; C.innerHTML=wcShell(); wcBindMsgs($('wamMsgs')); wcHead(c,ct); if(!WAM.msgs[c.id]) $('wamMsgs').innerHTML='<div class="wc-ld"><i class="fa-solid fa-circle-notch fa-spin"></i></div>'; }
  if(fetch||!WAM.msgs[c.id]){ const r=await wamAll(()=>W().from('messages').select('*').eq('conversation_id',c.id).order('created_at')); if(WAM.open!==c.id) return; WAM.msgs[c.id]=r; }
  wcHead(c,ct); wcWin(c,ct); wcComposer(c,ct); wcPinBar(c); $('wamQuote').innerHTML=wcQuoteHtml(c.id); wcMsgsPaint(c,ct,first);
}
async function wcBlankPaint(ct){ const C=$('wamChat'); if(!C) return; const first=WAM.shell!=='t'+ct.id; if(first){ WAM.shell='t'+ct.id; C.innerHTML=wcShell(); }
  wcHead(null,ct); wcWin(null,ct); wcComposer(null,ct); $('wcPinBar').innerHTML=''; $('wamMsgs').innerHTML='<div class="wm-empty" style="margin:auto">No messages yet.'+(wamCanSend(ct)?'<br>Start with an approved template.':'')+'</div>'; }

/* ---------------------------------------------------------------- the messages */
function wcMedia(m,t){ const k=m.kind, p=m.media_path, n=m.media_name||'', loc=k==='location'?wcLoc(m.body):null; if(k==='template') return {h:'',skip:false};
  if(m.deleted_at) return {h:'',skip:true};
  if(k==='image'||(k==='sticker')){ const s=m._local||''; return {h:'<div class="wc-mw"><img class="'+(k==='sticker'?'wc-stk':'wc-img')+'" '+(s?'src="'+s+'"':'data-mp="'+wamE(p||'')+'"')+' alt="" loading="lazy" onclick="wcView('+m.id+')" onload="wcImgLoad()"></div>',skip:false}; }
  if(k==='video'){ const s=m._local||''; return {h:'<div class="wc-mw wc-vid" onclick="wcView('+m.id+')"><video class="wc-img" '+(s?'src="'+s+'"':'data-mp="'+wamE(p||'')+'"')+' preload="metadata" muted playsinline></video><span class="wc-play"><i class="fa-solid fa-play"></i></span></div>',skip:false}; }
  if(k==='audio'){ let bars='', s=m.id*7919; for(let i=0;i<28;i++){ s=(s*1103515245+12345)&0x7fffffff; bars+='<i style="height:'+(18+(s%65))+'%"></i>'; }
    return {h:'<div class="wc-au" data-au="'+wamE(p||'')+'" data-id="'+m.id+'"><button onclick="wcPlay(this)"><i class="fa-solid fa-play"></i></button><div class="wc-wv" onclick="wcSeek(event,this)">'+bars+'</div><span class="wc-dur">0:00</span></div>',skip:false}; }
  if(k==='document'){ const ic=wcDocIc(n); return {h:'<div class="wc-doc" onclick="wcView('+m.id+')"><i class="'+ic[0]+'" style="color:'+ic[1]+'"></i><div><b>'+wamE(n||'Document')+'</b><span>'+ic[2]+(wcExt(n)==='pdf'?' · tap to open':' · tap to download')+'</span></div><em><i class="fa-solid fa-download"></i></em></div>',skip:false}; }
  if(loc){ const tl=wcTile(loc.lat,loc.lng); return {h:'<a class="wc-loc" href="https://www.google.com/maps?q='+loc.lat+','+loc.lng+'" target="_blank" rel="noopener"><div class="wc-map">'+tl.imgs+'<i class="fa-solid fa-location-dot"></i></div><div class="wc-lt2"><b>'+wamE(loc.txt?loc.txt.split('  ')[0].slice(0,60):'Location')+'</b><span>Open in Maps</span></div></a>',skip:true}; }
  if(k==='contacts'){ return {h:'<div class="wc-doc"><i class="fa-solid fa-address-card" style="color:#0f766e"></i><div><b>'+wamE(String(m.body||'').replace(/^\[Contact\]\s*/,'')||'Contact')+'</b><span>Shared contact</span></div></div>',skip:true}; }
  if(p&&n) return {h:'<div class="wc-doc" onclick="wcView('+m.id+')"><i class="fa-solid fa-paperclip"></i><div><b>'+wamE(n)+'</b><span>Tap to open</span></div></div>',skip:false};
  return {h:'',skip:false}; }
function wcMsg(m,x){ const out=m.direction==='out', gone=!!m.deleted_at, t=m.template_id?WAM.templates.find(y=>y.id===m.template_id):null, qm=m.reply_to?x.msgs.find(y=>y.id===m.reply_to):null;
  const who=out?(m.sender_kind==='campaign'?'Scheduled send':m.sender_kind==='system'?'System':m.sender_kind==='ai'?'AI':(m.sent_by||'').split('@')[0]):'';
  let h='', tb='';
  if(gone) h='<div class="wc-gone"><i class="fa-solid fa-ban"></i> This message was deleted</div>';
  else{ const md=wcMedia(m,t), img=t?wamTplImg(t):'';
    if(qm) h+='<div class="wm-q" onclick="wcQuoteGo('+qm.id+')"><b>'+wamE(qm.direction==='in'?wamCpName(x.ct):'You')+'</b><span>'+(qm.deleted_at?'<i>deleted message</i>':wamE(wcSnip(qm)))+'</span></div>';
    if(t&&img) h+='<div class="wc-mw"><img class="wc-img" src="'+wamE(img)+'" alt="" onload="wcImgLoad()"></div>';
    h+=md.h; if(m.body&&!md.skip) h+='<div class="wc-tx">'+wcText(m.body)+'</div>';
    if(t&&(t.buttons||[]).length) tb='<div class="wc-tbs">'+t.buttons.map(b=>'<span><i class="fa-solid fa-'+(b.type==='url'?'arrow-up-right-from-square':b.type==='phone'?'phone':'reply')+'"></i> '+wamE(b.text||'Button')+'</span>').join('')+'</div>'; }
  h+='<div class="wc-mt">'+(m.pinned_at&&!gone?'<i class="fa-solid fa-thumbtack" title="Pinned"></i>':'')+(who?'<span>'+wamE(who)+'</span>':'')+wcHm(m.created_at)+(out?' '+wcTick(m.status):'')+'</div>'
    +(m.status==='failed'&&m.error?'<div class="wc-err">'+wamE(m.error)+'</div>':'');
  const rx=Array.isArray(m.reactions)?m.reactions:[];
  return '<div class="wc-row '+(out?'out':'in')+'" id="wm'+m.id+'" data-id="'+m.id+'"><div class="wc-b'+(gone?' gone':'')+(t&&!gone?' tpl':'')+'"'+(t?' title="Template: '+wamE(t.name)+'"':'')+'>'+h+(gone?'':'<button class="wc-dd" onclick="wcMsgMenu(event,'+m.id+')" title="Options"><i class="fa-solid fa-chevron-down"></i></button>')+'</div>'
    +tb+(rx.length&&!gone?'<div class="wc-rx" onclick="wcMsgMenu(event,'+m.id+')">'+[...new Set(rx.map(r=>r.emoji))].join('')+(rx.length>1?' '+rx.length:'')+'</div>':'')+'</div>'; }
function wcMsgsPaint(c,ct,force){ const M=$('wamMsgs'); if(!M) return; const msgs=WAM.msgs[c.id]||[], x={ct,msgs}, items=[]; let last='';
  msgs.forEach(m=>{ const d=wamDay(m.created_at); if(d!==last){ items.push(['d'+d,'<div class="wc-ds"><span>'+d+'</span></div>']); last=d; } items.push(['m'+m.id,wcMsg(m,x)]); });
  if(!items.length){ M.innerHTML='<div class="wm-empty" style="margin:auto">No messages yet. Start with an approved template.</div>'; WAM.mk=null; return; }
  const stick=force||M.scrollHeight-M.scrollTop-M.clientHeight<90, top=M.scrollTop, prev=WAM.mk;
  const same=prev&&prev.cid===c.id&&prev.keys.length<=items.length&&prev.keys.every((k,i)=>k===items[i][0])&&M.children.length===prev.keys.length;
  if(same){ items.forEach((it,i)=>{ if(i<prev.keys.length){ if(prev.html[i]!==it[1]){ const t=document.createElement('div'); t.innerHTML=it[1]; M.children[i].replaceWith(t.firstChild); } } else M.insertAdjacentHTML('beforeend',it[1]); }); }
  else{ M.innerHTML=items.map(i=>i[1]).join(''); }
  WAM.mk={cid:c.id,keys:items.map(i=>i[0]),html:items.map(i=>i[1])}; WAM.stick=stick;
  if(stick) M.scrollTop=M.scrollHeight; else M.scrollTop=top;
  wcFill(M); }
window.wcImgLoad=function(){ const M=$('wamMsgs'); if(M&&WAM.stick) M.scrollTop=M.scrollHeight; };
function wcBindMsgs(M){ if(!M) return; let tm=null, sx=0, sy=0, row=null, sw=false, lp=false;
  const idOf=b=>+b.closest('[data-id]').dataset.id;
  M.addEventListener('scroll',()=>{ WAM.stick=M.scrollHeight-M.scrollTop-M.clientHeight<90; },{passive:true});
  M.addEventListener('touchstart',e=>{ const b=e.target.closest('.wc-b'); if(!b||e.touches.length!==1||e.target.closest('a,button,.wc-au,video')){ row=null; return; } row=b; sw=false; lp=false; sx=e.touches[0].clientX; sy=e.touches[0].clientY; clearTimeout(tm);
    tm=setTimeout(()=>{ lp=true; if(navigator.vibrate) try{ navigator.vibrate(15); }catch(_e){} wcMsgMenu(null,idOf(b)); },480); },{passive:true});
  M.addEventListener('touchmove',e=>{ if(!row) return; const dx=e.touches[0].clientX-sx, dy=e.touches[0].clientY-sy; if(Math.abs(dx)>8||Math.abs(dy)>8) clearTimeout(tm);
    if(!lp&&dx>10&&dx>Math.abs(dy)*1.6){ sw=true; row.style.transition='none'; row.style.transform='translateX('+Math.min(dx,80)+'px)'; } },{passive:true});
  M.addEventListener('touchend',e=>{ clearTimeout(tm); if(row){ const dx=((e.changedTouches||[])[0]||{}).clientX-sx; row.style.transition='transform .15s'; row.style.transform=''; if(sw&&dx>60) wcReplyTo(idOf(row)); } row=null; sw=false; });
  M.addEventListener('contextmenu',e=>{ const b=e.target.closest('.wc-b'); if(!b) return; e.preventDefault(); wcMsgMenu(e,idOf(b)); }); }

/* ---------------------------------------------------------------- one message: reply, react, copy, pin, info, delete */
function wcMsgById(id){ const c=WAM.convs.find(x=>x.id===WAM.open); return c?(WAM.msgs[c.id]||[]).find(m=>m.id===id):null; }
window.wcMsgMenu=function(e,id){ if(e&&e.stopPropagation) e.stopPropagation(); const m=wcMsgById(id), {c,ct}=wcCur(); if(!m||!c||m.deleted_at) return;
  const open24=wcOpen24(c), sendOk=wamCanSend(ct), mine=(Array.isArray(m.reactions)?m.reactions:[]).find(r=>r.by==='team'), it=[];
  const rx=(open24&&sendOk&&m.direction==='in'&&m.meta_id)?'<div class="wc-rxb">'+WC_RX.map(em=>'<button class="'+(mine&&mine.emoji===em?'on':'')+'" onclick="wcReact('+id+',\''+em+'\')">'+em+'</button>').join('')+'<button class="more" title="More reactions" onclick="wcRxMore('+id+')"><i class="fa-solid fa-plus"></i></button></div>':'';
  if(open24&&sendOk&&m.status!=='failed'&&m.id>0) it.push(['fa-solid fa-reply','Reply','wcMenuClose();wcReplyTo('+id+')']);
  if(m.body&&!/^\[(Location|Contact)\]/.test(m.body)) it.push(['fa-regular fa-copy','Copy text','wcCopy('+id+')']);
  if(m.id>0) it.push(['fa-solid fa-thumbtack',m.pinned_at?'Unpin message':'Pin message','wcPinMsg('+id+')']);
  it.push(['fa-solid fa-circle-info','Message info','wcMsgInfo('+id+')']);
  if(m.id>0) it.push(['fa-regular fa-trash-can','Delete from JainE','wcDelMsg('+id+')',true]);
  wcMenuOpen(e,rx,it); };
const WC_RX_ALL=["👍","❤️","😂","😮","😢","🙏","👏","🔥","🎉","😍","😊","🙌","👌","💯","✅","❌","😁","😅","🤝","🤗","😎","🤔","😉","😘","🥳","💪","👀","🙂","😇","🤩","😭","😡","😴","🤞","⭐","🌹","🏡","🏢","📞","💼","🙋","👋","🥰","😌","😃","😄","😆","😏","😬","😱","😳","😥","😔","🙎","👎","✌️","💚","💙","💛","🧡","🌟","🎊","🎁","☕","🚀","💰","📅","🔑","📍","⏰"];
window.wcRxMore=function(id){ const m=wcMsgById(id), mine=m&&(Array.isArray(m.reactions)?m.reactions:[]).find(r=>r.by==='team'), b=document.querySelector('#wcMenu .wc-rxb'), mn=document.querySelector('#wcMenu .wc-mn'); if(!b||!mn) return;
  mn.classList.add('big'); b.className='wc-rxg'; b.innerHTML=WC_RX_ALL.map(em=>'<button class="'+(mine&&mine.emoji===em?'on':'')+'" onclick="wcReact('+id+',\''+em+'\')">'+em+'</button>').join(''); };

/* ---------------------------------------------------------------- send a location (a map, a pin in the middle, drag to move) */
const WL={z:16,x:0,y:0,addr:'',name:'',t:null};
function wlPx(lat,lng,z){ const n=256*Math.pow(2,z), sn=Math.sin(lat*Math.PI/180); return {x:(lng+180)/360*n, y:(0.5-Math.log((1+sn)/(1-sn))/(4*Math.PI))*n}; }
function wlLL(x,y,z){ const n=256*Math.pow(2,z), k=Math.PI-2*Math.PI*y/n; return {lat:180/Math.PI*Math.atan(0.5*(Math.exp(k)-Math.exp(-k))), lng:x/n*360-180}; }
function wlSet(lat,lng,z){ if(z) WL.z=z; const p=wlPx(lat,lng,WL.z); WL.x=p.x; WL.y=p.y; wlPaint(); wlNameSoon(); }
function wlPaint(){ const M=$('wcLm'), T=$('wcLt'); if(!M||!T) return; const w=M.clientWidth, h=M.clientHeight, n=Math.pow(2,WL.z), ox=WL.x-w/2, oy=WL.y-h/2, have={};
  for(let ty=Math.floor(oy/256); ty<=Math.floor((oy+h)/256); ty++) for(let tx=Math.floor(ox/256); tx<=Math.floor((ox+w)/256); tx++){ if(ty<0||ty>=n) continue; const k=WL.z+'/'+(((tx%n)+n)%n)+'/'+ty+'/'+tx; have[k]=1;
    let im=T.querySelector('img[data-k="'+k+'"]'); if(!im){ im=document.createElement('img'); im.dataset.k=k; im.alt=''; im.draggable=false; im.setAttribute('onerror','this.style.visibility="hidden"'); im.src='https://tile.openstreetmap.org/'+WL.z+'/'+(((tx%n)+n)%n)+'/'+ty+'.png'; T.appendChild(im); }
    im.style.left=Math.round(tx*256-ox)+'px'; im.style.top=Math.round(ty*256-oy)+'px'; }
  T.querySelectorAll('img').forEach(im=>{ if(!have[im.dataset.k]) im.remove(); }); }
function wlNameSoon(){ clearTimeout(WL.t); const e=$('wcLname'); if(e) e.textContent='Finding the place...'; WL.addr=''; WL.name=''; WL.t=setTimeout(async()=>{ const M=$('wcLm'); if(!M) return; const q=wlLL(WL.x,WL.y,WL.z);
    try{ const r=await fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat='+q.lat.toFixed(6)+'&lon='+q.lng.toFixed(6)); const j=await r.json(); if(!$('wcLm')) return; const dn=String(j.display_name||''), parts=dn.split(', ');
      WL.name=(j.name||parts[0]||'').slice(0,100); WL.addr=parts.slice(parts[0]===WL.name?1:0).join(', ').slice(0,200); $('wcLname').textContent=dn||q.lat.toFixed(5)+', '+q.lng.toFixed(5); }
    catch(_e){ if($('wcLname')) $('wcLname').textContent=q.lat.toFixed(5)+', '+q.lng.toFixed(5); } },700); }
window.wcLocOpen=function(){ const {c}=wcCur(); if(!c) return; wcLocClose(); const d=document.createElement('div'); d.id='wcLoc'; d.className='wc-sheet wc-lcs';
  d.innerHTML='<div class="wc-sh-h"><button class="wc-ibtn" onclick="wcLocClose()" title="Close"><i class="fa-solid fa-xmark"></i></button><div><b>Send location</b><span>Move the map to put the pin where you want</span></div></div>'
    +'<div class="wc-sh-s"><div class="wc-sr"><i class="fa-solid fa-magnifying-glass"></i><input id="wcLq" placeholder="Search a place" onkeydown="if(event.key===\'Enter\')wcLocFind()"></div></div>'
    +'<div class="wc-lmap" id="wcLm"><div class="wc-ltiles" id="wcLt"></div><i class="fa-solid fa-location-dot wc-lpin"></i>'
    +'<div class="wc-lz"><button onclick="wcLocZoom(1)" title="Zoom in"><i class="fa-solid fa-plus"></i></button><button onclick="wcLocZoom(-1)" title="Zoom out"><i class="fa-solid fa-minus"></i></button></div>'
    +'<button class="wc-lme" onclick="wcLocMe()" title="My location"><i class="fa-solid fa-location-crosshairs"></i></button></div>'
    +'<div class="wc-lfoot"><div id="wcLname" class="wc-lnm">...</div><button class="wc-lgo" onclick="wcLocSend()"><i class="fa-solid fa-paper-plane"></i> Send this location</button></div>';
  document.body.appendChild(d); const M=$('wcLm'); let g=null;
  M.addEventListener('pointerdown',e=>{ g={x:e.clientX,y:e.clientY}; try{ M.setPointerCapture(e.pointerId); }catch(_e){} });
  M.addEventListener('pointermove',e=>{ if(!g) return; WL.x-=e.clientX-g.x; WL.y-=e.clientY-g.y; g={x:e.clientX,y:e.clientY}; wlPaint(); });
  const up=()=>{ if(g){ g=null; wlNameSoon(); } }; M.addEventListener('pointerup',up); M.addEventListener('pointercancel',up);
  M.addEventListener('wheel',e=>{ e.preventDefault(); wcLocZoom(e.deltaY<0?1:-1); },{passive:false});
  wlSet(22.5726,88.3639,15); wcLocMe(true); };   // Kolkata until the phone says where it is
window.wcLocClose=function(){ const d=$('wcLoc'); if(d) d.remove(); };
window.wcLocZoom=function(dz){ const z=Math.max(3,Math.min(19,WL.z+dz)); if(z===WL.z) return; const q=wlLL(WL.x,WL.y,WL.z); document.querySelectorAll('#wcLt img').forEach(i=>i.remove()); wlSet(q.lat,q.lng,z); };
window.wcLocMe=function(quiet){ if(!navigator.geolocation){ if(!quiet) toast('This phone cannot share its location','warn'); return; }
  navigator.geolocation.getCurrentPosition(p=>{ if($('wcLm')){ document.querySelectorAll('#wcLt img').forEach(i=>i.remove()); wlSet(p.coords.latitude,p.coords.longitude,17); } },()=>{ if(!quiet) toast('Allow location access for this app to use your position','warn'); },{enableHighAccuracy:true,timeout:9000,maximumAge:30000}); };
window.wcLocFind=async function(){ const q=($('wcLq')||{}).value||''; if(!q.trim()) return;
  try{ const r=await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q='+encodeURIComponent(q.trim())); const j=await r.json(); if(!j.length){ toast('No place found','warn'); return; }
    document.querySelectorAll('#wcLt img').forEach(i=>i.remove()); wlSet(+j[0].lat,+j[0].lon,16); }catch(_e){ toast('The place search did not answer - move the map instead','warn'); } };
window.wcLocSend=async function(){ const {c,ct}=wcCur(); if(!c||!$('wcLm')) return; if(!wamLive()){ toast('The WhatsApp number is not connected yet','warn'); return; }
  if(window.WAM_SENDING) return; window.WAM_SENDING=true; const id=c.id, q=wlLL(WL.x,WL.y,WL.z), lat=+q.lat.toFixed(6), lng=+q.lng.toFixed(6), name=WL.name, addr=WL.addr; wcLocClose();
  const rq=WAM.quote&&WAM.quote.cid===id?WAM.quote.mid:null, tmpId=-Date.now();
  const tmp={id:tmpId,conversation_id:id,contact_id:c.contact_id,direction:'out',sender_kind:'human',sent_by:state.email,kind:'location',body:'[Location] '+[name,addr].filter(Boolean).join('  ')+' '+lat+','+lng,status:'queued',created_at:new Date().toISOString(),reactions:[],reply_to:rq};
  (WAM.msgs[id]=WAM.msgs[id]||[]).push(tmp); WAM.quote=null; $('wamQuote').innerHTML=''; WAM.stick=true; wcMsgsPaint(c,ct,true);
  try{ const o=await wamCall('reply',{conversation_id:id,location:{lat,lng,name,address:addr},reply_to:rq&&rq>0?rq:null});
    const a=WAM.msgs[id], i=a.findIndex(x=>x.id===tmpId); if(i>=0) a.splice(i,1);
    const j=a.findIndex(x=>x.id===o.message.id); if(j>=0) a[j]=o.message; else a.push(o.message); a.sort((x,y)=>String(x.created_at).localeCompare(String(y.created_at)));
    c.last_at=o.message.created_at; c.last_text='[Location]'; c.unread=0; if(!c.assigned_to) c.assigned_to=state.email; WAM.lastOut[id]={id:o.message.id,status:o.message.status,read_at:null,created_at:o.message.created_at};
    await wamInboxPaint();
  }catch(e){ const a=WAM.msgs[id], i=a.findIndex(x=>x.id===tmpId); if(i>=0) a.splice(i,1); wcMsgsPaint(c,ct); toast(String(e.message||e),'err'); }
  finally{ window.WAM_SENDING=false; } };
window.wcCopy=async function(id){ wcMenuClose(); const m=wcMsgById(id); if(!m) return; try{ await navigator.clipboard.writeText(m.body||''); toast('Copied','ok'); }catch(_e){ const t=document.createElement('textarea'); t.value=m.body||''; document.body.appendChild(t); t.select(); try{ document.execCommand('copy'); toast('Copied','ok'); }catch(_e2){ toast('Could not copy','warn'); } t.remove(); } };
function wcPut(m){ const a=WAM.msgs[m.conversation_id]; if(!a) return; const i=a.findIndex(x=>x.id===m.id); if(i>=0) a[i]=m; else a.push(m); }
window.wcReact=async function(id,em){ wcMenuClose(); const m=wcMsgById(id); if(!m) return; const mine=(Array.isArray(m.reactions)?m.reactions:[]).find(r=>r.by==='team'), emoji=mine&&mine.emoji===em?'':em;
  try{ const o=await wamCall('react',{message_id:id,emoji}); wcPut(o.message); const {c,ct}=wcCur(); if(c) wcMsgsPaint(c,ct); }catch(e){ toast(String(e.message||e),'err'); } };
window.wcPinMsg=async function(id){ wcMenuClose(); const m=wcMsgById(id); if(!m) return; const was=!!m.pinned_at, patch=was?{pinned_at:null,pinned_by:null}:{pinned_at:new Date().toISOString(),pinned_by:state.email}, old={pinned_at:m.pinned_at,pinned_by:m.pinned_by};
  Object.assign(m,patch); const {c,ct}=wcCur(); if(c){ wcPinBar(c); wcMsgsPaint(c,ct); }
  const r=await W().from('messages').update(patch).eq('id',id); if(r.error){ Object.assign(m,old); if(c){ wcPinBar(c); wcMsgsPaint(c,ct); } toast(r.error.message,'err'); } };
window.wcDelMsg=function(id){ wcMenuClose(); const m=wcMsgById(id); if(!m) return;
  if(!confirm('Delete this message from JainE?\n\nIt disappears for everybody on the team here. It is NOT deleted on the CP\u2019s WhatsApp - WhatsApp does not let a business number take a sent message back.')) return;
  (async()=>{ const at=new Date().toISOString(), old={deleted_at:m.deleted_at,deleted_by:m.deleted_by,pinned_at:m.pinned_at}; Object.assign(m,{deleted_at:at,deleted_by:state.email,pinned_at:null,pinned_by:null}); const {c,ct}=wcCur(); if(c){ wcPinBar(c); wcMsgsPaint(c,ct); }
    const r=await W().from('messages').update({deleted_at:at,deleted_by:state.email,pinned_at:null,pinned_by:null}).eq('id',id); if(r.error){ Object.assign(m,old); if(c){ wcPinBar(c); wcMsgsPaint(c,ct); } toast(r.error.message,'err'); } })(); };
window.wcMsgInfo=function(id){ wcMenuClose(); const m=wcMsgById(id); if(!m) return; const row=(l,v)=>v?'<div class="wm-kv"><span>'+l+'</span><div>'+wamE(v)+'</div></div>':'', f=d=>d?new Date(d).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
  wamModal('Message info','<div class="wm-sec" style="border:0">'+(m.direction==='out'?row('Sent by',(m.sent_by||m.sender_kind||'').replace(/@.*/,''))+row('Sent',f(m.sent_at||m.created_at))+row('Delivered',f(m.delivered_at))+row('Read by the CP',f(m.read_at)):row('Received',f(m.created_at)))
    +(m.status==='failed'?row('Not sent',m.error||'Failed'):'')+row('Pinned',m.pinned_at?f(m.pinned_at)+' by '+String(m.pinned_by||'').replace(/@.*/,''):'')+'</div>',420); };

/* ---------------------------------------------------------------- reply (quote) and pinned messages */
window.wcReplyTo=function(id){ const {c}=wcCur(); if(!c) return; WAM.quote={cid:c.id,mid:id}; $('wamQuote').innerHTML=wcQuoteHtml(c.id); const t=$('wamTxt'); if(t) t.focus(); };
window.wamQuoteSet=function(cid,mid){ if(cid){ WAM.quote={cid,mid}; } else WAM.quote=null; const el=$('wamQuote'); if(el) el.innerHTML=cid?wcQuoteHtml(cid):''; };
function wcQuoteHtml(cid){ const q=WAM.quote; if(!q||q.cid!==cid) return ''; const m=(WAM.msgs[cid]||[]).find(x=>x.id===q.mid); if(!m) return ''; const {ct}=wcCur();
  return '<div class="wc-qbar"><div class="wm-q"><b>'+wamE(m.direction==='in'?wamCpName(ct):'You')+'</b><span>'+wamE(wcSnip(m))+'</span></div><button title="Cancel reply" onclick="wamQuoteSet(0,0)"><i class="fa-solid fa-xmark"></i></button></div>'; }
window.wcQuoteGo=function(mid){ const el=$('wm'+mid); if(!el) return; el.scrollIntoView({block:'center',behavior:'smooth'}); el.classList.add('wm-hl'); setTimeout(()=>el.classList.remove('wm-hl'),1400); };
function wcPinned(c){ return (WAM.msgs[c.id]||[]).filter(m=>m.pinned_at&&!m.deleted_at).sort((a,b)=>String(a.pinned_at).localeCompare(String(b.pinned_at))); }
function wcPinBar(c){ const E=$('wcPinBar'); if(!E) return; const P=wcPinned(c); if(!P.length){ E.innerHTML=''; return; } const i=(WAM.pinIdx[c.id]||0)%P.length, m=P[P.length-1-i];
  E.innerHTML='<div class="wc-pinbar" onclick="wcPinGo()"><i class="fa-solid fa-thumbtack"></i><div><b>Pinned message'+(P.length>1?' '+(i+1)+' of '+P.length:'')+'</b><span>'+wamE(wcSnip(m))+'</span></div><button title="Unpin" onclick="event.stopPropagation();wcPinMsg('+m.id+')"><i class="fa-solid fa-xmark"></i></button></div>'; }
window.wcPinGo=function(){ const {c}=wcCur(); if(!c) return; const P=wcPinned(c); if(!P.length) return; const i=(WAM.pinIdx[c.id]||0)%P.length; wcQuoteGo(P[P.length-1-i].id); WAM.pinIdx[c.id]=(i+1)%P.length; wcPinBar(c); };

/* ---------------------------------------------------------------- the box you type in */
function wcComposer(c,ct){ const E=$('wcComp'); if(!E) return; const sendOk=wamCanSend(ct), open24=wcOpen24(c), ft=WAM.templates.find(t=>t.name==='free_text_message'&&t.status==='approved'), canType=!!c&&sendOk&&(open24||!!ft);
  const key=[ct.id,sendOk,canType,open24,WAM.rec?1:0].join(); if(E.dataset.k===key) return; E.dataset.k=key;
  if(WAM.rec){ E.innerHTML='<button class="wc-ibtn red" onclick="wcRecStop(false)" title="Cancel"><i class="fa-regular fa-trash-can"></i></button><div class="wc-rec"><i class="wc-rdot"></i><b id="wcRecT">0:00</b><span class="wc-rbars"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span></div><button class="wc-sendb" onclick="wcRecStop(true)" title="Send"><i class="fa-solid fa-paper-plane"></i></button>'; return; }
  if(!canType){ E.innerHTML=sendOk?'<button class="wc-wide" onclick="wcTpl('+ct.id+')"><i class="fa-regular fa-file-lines"></i> Choose a template to send</button>':'<button class="wc-wide" disabled><i class="fa-solid fa-lock"></i> Sending is off for this CP</button>'; return; }
  E.innerHTML=(open24?'<button class="wc-ibtn" onclick="wcAttach(event)" title="Attach"><i class="fa-solid fa-paperclip"></i></button>':'')
    +'<textarea id="wamTxt" rows="1" placeholder="Message" oninput="wcInput(this)" onkeydown="wcKey(event,'+c.id+')"></textarea><button class="wc-sendb" id="wcSendB" onclick="wcSendBtn('+c.id+')" title="Send"><i class="fa-solid fa-microphone"></i></button>';
  const ta=$('wamTxt'); if(ta&&WAM.draft[c.id]){ ta.value=WAM.draft[c.id]; } wcInput(ta); }
window.wcInput=function(ta){ if(!ta) return; ta.style.height='auto'; ta.style.height=Math.min(120,ta.scrollHeight)+'px'; if(WAM.open) WAM.draft[WAM.open]=ta.value;
  const b=$('wcSendB'), {c}=wcCur(); if(b){ const has=!!ta.value.trim()||!!WAM.pf||!wcOpen24(c); b.innerHTML='<i class="fa-solid fa-'+(has?'paper-plane':'microphone')+'"></i>'; b.classList.toggle('mic',!has); } };
window.wcKey=function(e,id){ if(e.key==='Enter'&&!e.shiftKey&&!wcMob()){ e.preventDefault(); wcSend(id); } };
window.wcSendBtn=function(id){ const ta=$('wamTxt'), {c}=wcCur(); if((ta&&ta.value.trim())||WAM.pf||!wcOpen24(c)) wcSend(id); else wcRecStart(); };
window.wcAttach=function(e){ if(e) e.stopPropagation(); const old=$('wcAtt'); if(old){ old.remove(); return; } const d=document.createElement('div'); d.id='wcAtt'; d.className='wc-att';
  d.innerHTML=[['fa-solid fa-location-dot','Location','#16a34a',''],['fa-solid fa-image','Photos & videos','#2563eb','wcFGal'],['fa-solid fa-file-lines','Document','#0f766e','wcFDoc'],['fa-solid fa-camera','Camera','#e11d48','wcFCam']]
    .map(x=>'<button onclick="'+(x[3]?'$(\''+x[3]+'\').click();':'wcLocOpen();')+'$(\'wcAtt\')&&$(\'wcAtt\').remove()"><span style="background:'+x[2]+'"><i class="'+x[0]+'"></i></span>'+x[1]+'</button>').join('');
  $('wcComp').parentNode.appendChild(d); setTimeout(()=>document.addEventListener('click',function f(){ const a=$('wcAtt'); if(a) a.remove(); document.removeEventListener('click',f); }),0); };
function wcShrink(f){ return new Promise(res=>{ const img=new Image(), u=URL.createObjectURL(f);
  img.onload=()=>{ const s=Math.min(1,1600/Math.max(img.width,img.height)); if(s===1&&f.size<4*1048576){ URL.revokeObjectURL(u); return res(f); }
    const cv=document.createElement('canvas'); cv.width=Math.round(img.width*s); cv.height=Math.round(img.height*s); cv.getContext('2d').drawImage(img,0,0,cv.width,cv.height);
    cv.toBlob(b=>{ URL.revokeObjectURL(u); res(b?new File([b],f.name.replace(/\.\w+$/,'')+'.jpg',{type:'image/jpeg'}):f); },'image/jpeg',.85); };
  img.onerror=()=>{ URL.revokeObjectURL(u); res(f); }; img.src=u; }); }
window.wcPick=async function(inp){ let f=inp.files&&inp.files[0]; inp.value=''; if(!f) return;
  if(/^image\/(jpeg|png|webp)$/.test(f.type)) f=await wcShrink(f);
  const lim=/^video\//.test(f.type)?16:/^audio\//.test(f.type)?16:/^image\//.test(f.type)?5:100;
  if(f.size>lim*1048576) return toast((/^video\//.test(f.type)?'Videos':/^image\//.test(f.type)?'Photos':/^audio\//.test(f.type)?'Audio':'Files')+' up to '+lim+' MB on WhatsApp','warn');
  if(WAM.pf&&WAM.pf.url) URL.revokeObjectURL(WAM.pf.url); WAM.pf={file:f,url:/^(image|video)\//.test(f.type)?URL.createObjectURL(f):null}; wcPfShow(); wcInput($('wamTxt')); const t=$('wamTxt'); if(t) t.focus(); };
function wcPfShow(){ const E=$('wcPrev'); if(!E) return; const p=WAM.pf; if(!p){ E.innerHTML=''; return; } const f=p.file, ic=wcDocIc(f.name);
  E.innerHTML='<div class="wc-pv">'+(p.url&&/^image/.test(f.type)?'<img src="'+p.url+'" alt="">':p.url?'<video src="'+p.url+'#t=0.1" muted playsinline></video>':'<i class="'+(/^audio/.test(f.type)?'fa-solid fa-music':ic[0])+'" style="color:'+(/^audio/.test(f.type)?'#0f766e':ic[1])+'"></i>')
    +'<div class="n"><b>'+wamE(f.name)+'</b><span>'+(f.size>1048576?(f.size/1048576).toFixed(1)+' MB':Math.max(1,Math.round(f.size/1024))+' KB')+' · add a caption below</span></div><button onclick="wcPfClear()" title="Remove"><i class="fa-solid fa-xmark"></i></button></div>'; }
window.wcPfClear=function(){ if(WAM.pf&&WAM.pf.url) URL.revokeObjectURL(WAM.pf.url); WAM.pf=null; wcPfShow(); wcInput($('wamTxt')); };
function wcKindOfFile(f){ return /^image\//.test(f.type)?'image':/^video\//.test(f.type)?'video':/^audio\//.test(f.type)?'audio':'document'; }
window.wcSend=async function(id,voice){
  const ta=$('wamTxt'), t=(ta&&ta.value.trim())||'', f=voice||(WAM.pf&&WAM.pf.file), c=WAM.convs.find(x=>x.id===id); if((!t&&!f)||!c) return;
  if(!wamLive()){ toast('The WhatsApp number is not connected yet','warn'); return; }
  if(window.WAM_SENDING) return; window.WAM_SENDING=true;   // one press, one message (Enter held down or pressed twice)
  const rq=WAM.quote&&WAM.quote.cid===id?WAM.quote.mid:null, tmpId=-Date.now(), local=f&&/^(image|video)\//.test(f.type)?URL.createObjectURL(f):null;
  const tmp={id:tmpId,conversation_id:id,contact_id:c.contact_id,direction:'out',sender_kind:'human',sent_by:state.email,kind:f?wcKindOfFile(f):'text',body:t||null,media_name:f?f.name:null,media_path:null,status:'queued',created_at:new Date().toISOString(),reactions:[],reply_to:rq,_local:local};
  (WAM.msgs[id]=WAM.msgs[id]||[]).push(tmp); const ct=wamContact(c.contact_id);
  if(ta){ ta.value=''; } WAM.draft[id]=''; WAM.pf=null; wcPfShow(); WAM.quote=null; $('wamQuote').innerHTML=''; wcInput(ta); WAM.stick=true; wcMsgsPaint(c,ct,true);
  try{
    let media_path=null, media_name=null;
    if(f){ media_name=f.name; media_path='out/'+new Date().toISOString().slice(0,10)+'/'+Date.now()+'-'+f.name.replace(/[^\w.\-]+/g,'_');
      const up=await sb.storage.from('wam-media').upload(media_path,f,{upsert:false,contentType:f.type||undefined}); if(up.error) throw up.error; }
    const o=await wamCall('reply',{conversation_id:id,text:t,media_path,media_name,reply_to:rq&&rq>0?rq:null});
    const a=WAM.msgs[id], i=a.findIndex(x=>x.id===tmpId); if(i>=0) a.splice(i,1);
    const j=a.findIndex(x=>x.id===o.message.id); if(j>=0) a[j]=o.message; else a.push(o.message); a.sort((x,y)=>String(x.created_at).localeCompare(String(y.created_at)));
    c.last_at=o.message.created_at; c.last_text=t||('['+(media_name?wcKindOfFile(f):'file')+'] '+(media_name||'')); c.unread=0; if(!c.assigned_to) c.assigned_to=state.email;
    WAM.lastOut[id]={id:o.message.id,status:o.message.status,read_at:null,created_at:o.message.created_at};
    if(local) setTimeout(()=>URL.revokeObjectURL(local),20000);
    await wamInboxPaint();
  }catch(e){ const a=WAM.msgs[id], i=a.findIndex(x=>x.id===tmpId); if(i>=0) a.splice(i,1); wcMsgsPaint(c,ct); toast(String(e.message||e),'err'); const t2=$('wamTxt'); if(t2&&!t2.value){ t2.value=t; wcInput(t2); } }
  finally{ window.WAM_SENDING=false; }
};

/* ---------------------------------------------------------------- voice: record, turn into an MP3 (WhatsApp does not take the browser's format), send */
function wcLame(){ return new Promise((ok,no)=>{ if(window.lamejs) return ok(); const s=document.createElement('script'); s.src='vendor/lamejs-1.2.1.min.js'; s.onload=()=>ok(); s.onerror=()=>no(new Error('The voice encoder could not be loaded')); document.head.appendChild(s); }); }
async function wcToMp3(blob){ await wcLame(); const ac=new (window.AudioContext||window.webkitAudioContext)(); let buf; try{ buf=await ac.decodeAudioData(await blob.arrayBuffer()); } finally{ try{ ac.close(); }catch(_e){} }
  const ch=buf.getChannelData(0), pcm=new Int16Array(ch.length); for(let i=0;i<ch.length;i++){ const v=Math.max(-1,Math.min(1,ch[i])); pcm[i]=v<0?v*0x8000:v*0x7fff; }
  const enc=new lamejs.Mp3Encoder(1,buf.sampleRate,64), out=[]; for(let i=0;i<pcm.length;i+=1152){ const d=enc.encodeBuffer(pcm.subarray(i,i+1152)); if(d.length) out.push(new Uint8Array(d)); } const e=enc.flush(); if(e.length) out.push(new Uint8Array(e));
  return new Blob(out,{type:'audio/mpeg'}); }
window.wcRecStart=async function(){ const {c,ct}=wcCur(); if(!c||WAM.rec) return;
  if(!navigator.mediaDevices||!window.MediaRecorder){ toast('Voice recording is not supported on this browser','warn'); return; }
  let s; try{ s=await navigator.mediaDevices.getUserMedia({audio:true}); }catch(_e){ toast('Allow the microphone to record a voice message','warn'); return; }
  const mime=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(t=>MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported(t))||'', r=new MediaRecorder(s,mime?{mimeType:mime}:{}), ch=[];
  r.ondataavailable=e=>{ if(e.data&&e.data.size) ch.push(e.data); };
  WAM.rec={r,s,ch,t0:Date.now(),cid:c.id,iv:setInterval(()=>{ const sec=Math.round((Date.now()-WAM.rec.t0)/1000), t=$('wcRecT'); if(t) t.textContent=Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0'); if(sec>=300) wcRecStop(true); },250)};
  r.start(250); wcComposer(c,ct); };
window.wcRecStop=function(send){ const R=WAM.rec; if(!R) return; WAM.rec=null; clearInterval(R.iv); const secs=(Date.now()-R.t0)/1000, {c,ct}=wcCur(), id=R.cid;
  R.r.onstop=async()=>{ R.s.getTracks().forEach(t=>t.stop()); if(!send) return; if(secs<1){ toast('Hold on a little longer to record a message','warn'); return; }
    try{ const blob=await wcToMp3(new Blob(R.ch,{type:R.r.mimeType||'audio/webm'})), f=new File([blob],'voice-'+new Date().toISOString().replace(/[^\d]/g,'').slice(0,14)+'.mp3',{type:'audio/mpeg'}); await wcSend(id,f); }
    catch(e){ toast('The voice message could not be sent: '+String(e.message||e),'err'); } };
  try{ R.r.stop(); }catch(_e){ R.s.getTracks().forEach(t=>t.stop()); }
  if(c) wcComposer(c,ct); };
window.wcPlay=function(btn){ const box=btn.closest('.wc-au'), p=box.dataset.au; const o=WAM.murl[p]; if(!o){ wcSign([p]).then(()=>wcPlay(btn)); return; }
  if(WC_AU&&WC_AU.box===box){ if(WC_AU.a.paused) WC_AU.a.play(); else WC_AU.a.pause(); return; }
  if(WC_AU){ WC_AU.a.pause(); wcAuUi(WC_AU.box,false,0); }
  const a=new Audio(o.u); WC_AU={a,box}; a.ontimeupdate=()=>wcAuUi(box,!a.paused,a.duration?a.currentTime/a.duration:0); a.onplay=()=>wcAuUi(box,true,a.duration?a.currentTime/a.duration:0); a.onpause=()=>wcAuUi(box,false,a.duration?a.currentTime/a.duration:0);
  a.onended=()=>{ wcAuUi(box,false,0); WC_AU=null; }; a.play().catch(()=>toast('The voice message could not be played','warn')); };
function wcAuUi(box,playing,frac){ if(!document.body.contains(box)) return; const b=box.querySelector('button i'); if(b) b.className='fa-solid fa-'+(playing?'pause':'play'); box.querySelectorAll('.wc-wv i').forEach((x,i,all)=>x.classList.toggle('on',i/all.length<frac)); }
window.wcSeek=function(e,el){ const box=el.closest('.wc-au'); if(!WC_AU||WC_AU.box!==box||!WC_AU.a.duration) return; const r=el.getBoundingClientRect(); WC_AU.a.currentTime=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*WC_AU.a.duration; };

/* ---------------------------------------------------------------- full-screen viewer: photo, video, PDF; other files download */
window.wcView=async function(id){ const m=wcMsgById(id); if(!m) return; const p=m.media_path, n=m.media_name||'file', k=m.kind; if(!p&&!m._local) return;
  if(p) await wcSign([p]); const o=p&&WAM.murl[p], url=m._local||(o&&o.u); if(!url){ toast('Could not open the file','err'); return; }
  const dl=async()=>{ if(m._local) return m._local; const r=await sb.storage.from('wam-media').createSignedUrl(p,300,{download:n}); return r.data&&r.data.signedUrl; };
  if(k==='document'&&wcExt(n)!=='pdf'){ const u=await dl(); if(u){ const a=document.createElement('a'); a.href=u; a.download=n; document.body.appendChild(a); a.click(); a.remove(); } return; }
  const d=document.createElement('div'); d.id='wcVw'; d.className='wc-vw';
  d.innerHTML='<div class="wc-vwh"><button onclick="wcVwClose()" title="Close"><i class="fa-solid fa-arrow-left"></i></button><b>'+wamE(n)+'</b><button onclick="wcVwDl('+id+')" title="Download"><i class="fa-solid fa-download"></i></button></div><div class="wc-vwb">'
    +(k==='video'?'<video src="'+url+'" controls autoplay playsinline></video>':k==='document'?'<iframe src="'+url+'" title="'+wamE(n)+'"></iframe>':'<img src="'+url+'" alt="">')+'</div>';
  document.body.appendChild(d); };
window.wcVwClose=function(){ const d=$('wcVw'); if(d) d.remove(); };
window.wcVwDl=async function(id){ const m=wcMsgById(id); if(!m||!m.media_path) return; const r=await sb.storage.from('wam-media').createSignedUrl(m.media_path,300,{download:m.media_name||'file'}); if(r.data&&r.data.signedUrl){ const a=document.createElement('a'); a.href=r.data.signedUrl; a.download=m.media_name||'file'; document.body.appendChild(a); a.click(); a.remove(); } };

/* ---------------------------------------------------------------- profile: what we want to know about this CP (not what WhatsApp shows) */
window.wcProfile=function(ctId){ const cur=wcCur(), ct=wamContact(ctId||(cur.ct&&cur.ct.id)); if(!ct) return; wcProfClose(); const c=WAM.convs.find(x=>x.contact_id===ct.id)||null, p=WAM.partners[ct.partner_id], k=wamBucketOf(ct), msgs=c?(WAM.msgs[c.id]||[]):[];
  const row=(l,v)=>v?'<div class="wm-kv"><span>'+l+'</span><div>'+v+'</div></div>':'', f=d=>d?new Date(d).toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
  const media=msgs.filter(m=>!m.deleted_at&&(m.kind==='image'||m.kind==='video')&&m.media_path).slice(-30).reverse(), docs=msgs.filter(m=>!m.deleted_at&&m.kind==='document'&&m.media_path).slice(-20).reverse(), pins=c?wcPinned(c):[];
  const d=document.createElement('div'); d.id='wcProf'; d.className='wc-prof';
  d.innerHTML='<div class="wc-ph"><button class="wc-ibtn" onclick="wcProfClose()"><i class="fa-solid fa-arrow-left"></i></button><b>Contact info</b></div><div class="wc-pb"><div class="wc-pt">'+wamAv(wamCpName(ct),88)+'<b>'+wamE(wamCpName(ct))+'</b><span>'+wamE(wamNum(ct.wa_number))+'</span></div>'
    +'<div class="wc-pa"><a href="tel:+'+wamE(ct.wa_number)+'"><i class="fa-solid fa-phone"></i>Call</a><button onclick="navigator.clipboard&&navigator.clipboard.writeText(\'+'+wamE(ct.wa_number)+'\').then(()=>toast(\'Number copied\',\'ok\'))"><i class="fa-regular fa-copy"></i>Copy</button>'
    +(wamCanSend(ct)?'<button onclick="wcProfClose();wcTpl('+ct.id+')"><i class="fa-regular fa-file-lines"></i>Template</button>':'')+'<button onclick="wcPinChat('+ct.id+');wcProfClose()"><i class="fa-solid fa-thumbtack"></i>'+(WAM.pins[ct.id]?'Unpin':'Pin')+'</button></div>'
    +'<div class="wm-sec">'+row('Firm',wamE(wamFirm(ct)))+row('Contact person',wamE(ct.person&&ct.person!==wamCpName(ct)?ct.person:''))+row('Type',wamE(ct.role||'CP'))+row('Group',k?'<span class="wm-bkp" style="--bc:'+wamE(k.color)+'">'+wamE(k.name)+'</span>':'Not placed')
    +row('Projects',p&&(p.projects||[]).length?p.projects.map(x=>'<span class="wm-tag">'+wamE(x)+'</span>').join(' '):'')+row('Messages',ct.opted_out_at?'<span class="wm-tag" style="color:#b91c1c">Opted out</span>':ct.consent?'<span class="wm-tag g">Agreed to receive</span>':'<span class="wm-tag">Not agreed yet</span>')
    +row('Looked after by',wamE(c&&c.assigned_to?String(c.assigned_to).replace(/@.*/,''):''))+row('Last message from the CP',f(c&&c.last_in_at))+row('Last message',f(c&&c.last_at))+row('Messages in this chat',c?msgs.filter(m=>m.direction==='in').length+' from the CP · '+msgs.filter(m=>m.direction==='out').length+' from us':'')
    +row('24-hour window',c?(wcOpen24(c)?'Open - you can reply':'Closed - only a template'):'')+'</div>'
    +(pins.length?'<div class="wm-sec"><div class="wc-sh"><i class="fa-solid fa-thumbtack"></i> Pinned messages <em>'+pins.length+'</em></div>'+pins.slice().reverse().map(m=>'<div class="wc-pm" onclick="wcProfClose();wcQuoteGo('+m.id+')"><b>'+wamE(m.direction==='in'?wamCpName(ct):'You')+'</b><span>'+wamE(wcSnip(m))+'</span></div>').join('')+'</div>':'')
    +(media.length?'<div class="wm-sec"><div class="wc-sh"><i class="fa-solid fa-image"></i> Photos and videos <em>'+media.length+'</em></div><div class="wc-gal">'+media.map(m=>m.kind==='image'?'<img data-mp="'+wamE(m.media_path)+'" onclick="wcProfClose();wcView('+m.id+')" alt="">':'<div class="v" onclick="wcProfClose();wcView('+m.id+')"><video data-mp="'+wamE(m.media_path)+'" preload="metadata" muted playsinline></video><i class="fa-solid fa-play"></i></div>').join('')+'</div></div>':'')
    +(docs.length?'<div class="wm-sec"><div class="wc-sh"><i class="fa-solid fa-file-lines"></i> Documents <em>'+docs.length+'</em></div>'+docs.map(m=>{ const ic=wcDocIc(m.media_name); return '<div class="wc-pm doc" onclick="wcProfClose();wcView('+m.id+')"><i class="'+ic[0]+'" style="color:'+ic[1]+'"></i><div><b>'+wamE(m.media_name||'Document')+'</b><span>'+f(m.created_at)+'</span></div></div>'; }).join('')+'</div>':'')
    +'</div>';
  const host=$('wamInbox')||document.body; host.appendChild(d); wcFill(d); };
window.wcProfClose=function(){ const d=$('wcProf'); if(d) d.remove(); };

/* ---------------------------------------------------------------- templates: one full-screen list; Send now / Schedule / Repeat (to this CP, or to many) */
window.wcTpl=function(ctId){ wcMenuClose(); wcProfClose(); wcSheetClose(); const ct=ctId?wamContact(ctId):null, d=document.createElement('div'); d.id='wcSheet'; d.className='wc-sheet'; WAM.tq='';
  d.innerHTML='<div class="wc-sh-h"><button class="wc-ibtn" onclick="wcSheetClose()" title="Close"><i class="fa-solid fa-xmark"></i></button><div><b>Send a template</b><span>'+(ct?'to '+wamE(wamCpName(ct)):'to one or many CPs - you choose them next')+'</span></div></div>'
    +'<div class="wc-sh-s"><div class="wc-sr"><i class="fa-solid fa-magnifying-glass"></i><input placeholder="Search templates" oninput="WAM.tq=this.value;wcTplList('+(ctId||0)+')"></div></div><div class="wc-sh-b" id="wcTplList"></div>';
  document.body.appendChild(d); wcTplList(ctId||0); };
function wcPlain(t){ return String(t.body||'').replace(/\{\{(\d+)\}\}/g,(m,n)=>{ const v=(t.variables||[]).find(x=>x.n===+n); return (v&&v.sample)||wamSampleFor(v&&v.field); }).replace(/[*_~]/g,'').replace(/\s+/g,' ').trim(); }
function wcTplList(ctId){ const E=$('wcTplList'); if(!E) return; const q=String(WAM.tq||'').toLowerCase(), ct=ctId?wamContact(ctId):null,
    L=WAM.templates.filter(t=>t.status==='approved'&&!t.is_sample&&t.name!=='free_text_message').filter(t=>!q||(t.name+' '+t.body).toLowerCase().includes(q)), can=!ct||wamCanSend(ct);
  E.innerHTML=(!can?'<div class="wm-help warn"><i class="fa-solid fa-lock"></i> Sending is switched off for this CP for now.</div>':'')
    +(L.length?'<div class="wc-tg">'+L.map(t=>'<div class="wc-tc"><div class="wc-tcp" onclick="this.parentNode.classList.toggle(\'open\')">'+wamBubble(t)+'</div><div class="wc-tcm" onclick="this.parentNode.classList.toggle(\'open\')">'+(wamTplImg(t)?'<img src="'+wamE(wamTplImg(t))+'" alt="">':'<span class="ni"><i class="fa-regular fa-file-lines"></i></span>')+'<div><b>'+wamE(t.name.replace(/_/g,' '))+'</b><p>'+wamE(wcPlain(t))+'</p><em>Tap to read all</em></div></div><div class="wc-tca"><b>'+wamE(t.name.replace(/_/g,' '))+'</b><div><button class="wam-pri" onclick="wcTplGo('+t.id+',\'adhoc\','+ctId+')"><i class="fa-solid fa-paper-plane"></i> Send now</button><button onclick="wcTplGo('+t.id+',\'scheduled\','+ctId+')"><i class="fa-regular fa-calendar"></i> Schedule</button><button onclick="wcTplGo('+t.id+',\'recurring\','+ctId+')"><i class="fa-solid fa-rotate"></i> Repeat</button></div></div></div>').join('')+'</div>'
      :'<div class="wm-empty">No approved template'+(q?' matches':' yet - get one approved in Templates')+'.</div>'); }
window.wcSheetClose=function(){ const d=$('wcSheet'); if(d) d.remove(); };
window.wcTplGo=function(tid,kind,ctId){ wcSheetClose(); WAM.spCt=ctId||null; WAM.pickFor=ctId||null; WAM.spFrom='inbox';
  if(wcApp()){ wcSendPop(tid,kind); return; }   // the phone app: a popup over the chat; JainE (website) keeps the page
  navTo('cp_monitor/w/'+WT.tpl+'/send/'+tid+'/'+kind); };
async function wcSendPop(tid,kind){ wcSendPopClose(); const d=document.createElement('div'); d.id='wcSend'; d.className='wc-sheet wc-spop';
  d.innerHTML='<div class="wc-sh-h"><button class="wc-ibtn" onclick="wcSpBack()" title="Close"><i class="fa-solid fa-xmark"></i></button><div><b>'+({adhoc:'Send now',scheduled:'Schedule',recurring:'Repeat'}[kind]||'Send')+'</b></div></div><div class="wc-sh-b wc-spb" id="wcSendBody"></div>';
  document.body.appendChild(d); try{ await wamSendPage($('wcSendBody'),tid,kind,null); }catch(e){ $('wcSendBody').innerHTML='<div class="wm-help warn">'+wamE(e.message||e)+'</div>'; } }
function wcSendPopClose(){ const d=$('wcSend'); if(d) d.remove(); }
// where to go when a template action is done: back to the chat it started from; from the common button, the list (app) or Templates (website)
window.wcSpBack=function(){ if($('wcSend')){ wcSendPopClose(); return; }   // popup: just close it, the chat / list underneath is where you were
  const ct=WAM_SP&&WAM_SP.ctMode; if(ct){ const c=WAM.convs.find(x=>x.contact_id===ct); if(c){ WAM.open=c.id; WAM.openCt=null; navTo('cp_monitor/w/'+WT.inbox+'/'+c.id); } else { WAM.open=null; WAM.openCt=ct; navTo('cp_monitor/w/'+WT.inbox); } }
  else navTo('cp_monitor/w/'+(wcApp()||(WAM_SP&&WAM_SP.from==='inbox')?WT.inbox:WT.tpl)); };

/* ---------------------------------------------------------------- the same code serves the phone app: look */
const WC_CSS='<style>'
+'@media(max-width:900px){.wsp{grid-template-columns:minmax(0,1fr)}.wsp-r{position:static}.wsp-l{height:430px;min-height:0}.wsp.ct .wsp-l{display:none}.wm-phone.sm{border-width:0;border-radius:14px;padding:0;background:transparent;box-shadow:none;max-width:none;width:100%}.wc-spb .wm-box{border-radius:14px}}'
+'.wc-tcm{display:none}.wc-lcs{z-index:9760}.wc-lmap{position:relative;flex:1;min-height:260px;overflow:hidden;background:#e5e3df;touch-action:none;cursor:grab;user-select:none}.wc-lmap:active{cursor:grabbing}.wc-ltiles img{position:absolute;width:256px;height:256px;max-width:none;user-select:none;-webkit-user-drag:none}'
+'.wc-lpin{position:absolute;left:50%;top:50%;transform:translate(-50%,-100%);font-size:38px;color:#e11d48;filter:drop-shadow(0 2px 2px rgba(0,0,0,.35));pointer-events:none}.wc-lz{position:absolute;right:12px;top:12px;display:flex;flex-direction:column;gap:6px}.wc-lz button,.wc-lme{width:42px;height:42px;border:0;border-radius:12px;background:#fff;color:#111b21;font-size:16px;box-shadow:0 2px 8px rgba(11,20,26,.28);cursor:pointer}.wc-lme{position:absolute;right:12px;bottom:14px;color:#0f766e;font-size:19px}'
+'.wc-lfoot{background:#fff;padding:12px 14px calc(14px + env(safe-area-inset-bottom));box-shadow:0 -2px 10px rgba(11,20,26,.1)}.wc-lnm{font-size:13.5px;color:#54656f;line-height:1.35;margin-bottom:10px;min-height:36px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.wc-lgo{width:100%;border:0;border-radius:999px;background:#00a884;color:#fff;font-size:15px;font-weight:700;padding:13px;cursor:pointer}'
+'@media(max-width:820px){.wc-tg{gap:10px}.wc-tg .wc-tcp{display:none}.wc-tg .wc-tc.open .wc-tcp{display:block;max-height:none}.wc-tg .wc-tcm{display:flex;gap:12px;padding:12px 12px 6px;align-items:flex-start;cursor:pointer}.wc-tcm>img,.wc-tcm .ni{width:78px;height:78px;border-radius:10px;flex:none;object-fit:cover;background:#e9edef;display:flex;align-items:center;justify-content:center;color:#8696a0;font-size:26px}.wc-tcm b{display:block;font-size:15px;color:#111b21;text-transform:capitalize}.wc-tcm p{margin:3px 0 2px;font-size:13px;color:#54656f;line-height:1.38;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.wc-tcm em{font-style:normal;font-size:11.5px;color:#00a884;font-weight:600}.wc-tg .wc-tc.open .wc-tcm{display:none}.wc-tg .wc-tc.open .wc-tcp{padding:8px}.wc-tg .wc-tca{padding:6px 12px 12px}.wc-tg .wc-tca>b{display:none}.wc-tg .wc-tca div{flex-wrap:nowrap}.wc-tg .wc-tca button{min-width:0;padding:10px 4px;font-size:12.5px}.wc-sh-b{padding:10px}}'
+'@media(min-width:821px){.wc-c.enter{animation:wcEnter .26s cubic-bezier(.22,.9,.3,1)}}@keyframes wcEnter{from{opacity:0;transform:translateX(22px)}to{opacity:1;transform:none}}'

+'@keyframes wcUp{from{transform:translateY(26px);opacity:0}to{transform:none;opacity:1}}@keyframes wcRt{from{transform:translateX(44px);opacity:0}to{transform:none;opacity:1}}@keyframes wcFd{from{opacity:0}to{opacity:1}}@keyframes wcPop{from{transform:scale(.94);opacity:0}to{transform:none;opacity:1}}'
+'.wc-sheet{animation:wcUp .28s cubic-bezier(.22,.9,.3,1)}.wc-prof{animation:wcRt .28s cubic-bezier(.22,.9,.3,1)}.wc-vw{animation:wcFd .2s}.wc-mnbg.sheet{animation:wcFd .2s}.wc-mnbg.sheet .wc-mn{animation:wcUp .26s cubic-bezier(.22,.9,.3,1)}.wc-mnbg:not(.sheet) .wc-mn{animation:wcPop .14s ease-out;transform-origin:top left}.wc-att{animation:wcPop .16s ease-out;transform-origin:bottom left}'
+'.wc-ld{margin:auto;color:#667781;font-size:22px;padding:40px}.wc-msgs{animation:wcFd .18s}'
+'.wc-sheet img,.wc-b.tpl img,.ph-b img{-webkit-touch-callout:none;-webkit-user-drag:none;user-select:none}.wc-b.tpl .wc-mw,.wc-sheet .ph-b img{pointer-events:none}'
+'@media(prefers-reduced-motion:reduce){.wc-l,.wc-c,.wc-sheet,.wc-prof,.wc-vw,.wc-mnbg,.wc-mn,.wc-att,.wc-msgs{transition:none!important;animation:none!important}}'
+'.wc-b.tpl{width:min(330px,86%);padding:3px 3px 3px}.wc-b.tpl .wc-mw{margin:0 0 4px}.wc-b.tpl .wc-img{width:100%;max-height:none;min-height:0;border-radius:8px;aspect-ratio:16/9}.wc-b.tpl .wc-tx{padding:2px 7px 0}.wc-b.tpl .wc-mt{padding:0 6px 1px}'
+'.wc-tbs{display:flex;flex-direction:column;gap:2px;width:min(330px,86%);margin-top:2px}.wc-tbs span{display:block;text-align:center;background:#fff;border-radius:9px;padding:9px 8px;font-size:13.5px;color:#027eb5;font-weight:600;box-shadow:0 1px .5px rgba(11,20,26,.13)}.wc-tbs i{margin-right:5px;font-size:12px}'
+'.wc-rxb button.more{background:#f0f2f5;font-size:16px;color:#54656f}.wc-mn.big .wc-mi,.wc-mn.big .wc-mnt{display:none}.wc-rxg{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;max-height:min(46vh,300px);overflow:auto;padding:6px 2px}.wc-rxg button{border:0;background:none;font-size:25px;cursor:pointer;border-radius:10px;height:42px;line-height:1}.wc-rxg button:hover,.wc-rxg button.on{background:#e7fce3}'
+'.wc-spb .wm-bar>.cpm-btn{display:none}.wc-spop{z-index:9750}.wc-spb{padding:12px 12px 30px}.wc-map img{user-select:none}.wc-map{overflow:hidden}'
+'.wc{--g:#008069;display:grid;grid-template-columns:370px minmax(0,1fr);height:calc(100vh - 235px);min-height:520px;margin-top:12px;background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden;position:relative;color:#111b21;font-size:14px}'
+'.wc.fs{position:fixed;inset:0;z-index:9000;height:100vh;margin:0;border-radius:0;border:0}.wc.app{position:fixed;inset:0;height:100vh;height:100dvh;margin:0;border:0;border-radius:0;z-index:1}'
+'.wc button{font-family:inherit}.wc-l{display:flex;flex-direction:column;min-height:0;border-right:1px solid #e9edef;background:#fff}.wc-c{display:flex;flex-direction:column;min-height:0;min-width:0;position:relative;background:#efeae2 url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2740%27 height=%2740%27%3E%3Ccircle cx=%272%27 cy=%272%27 r=%271%27 fill=%27%23e2dbd0%27/%3E%3C/svg%3E")}'
+'.wc-lh{display:flex;align-items:center;gap:4px;padding:10px 12px 6px;min-height:52px}.wc-lt{font-size:19px;font-weight:700}.wc-logo{width:32px;height:32px;border-radius:8px;margin-right:6px}.wc.app .wc-lh{background:var(--g);color:#fff;padding-top:calc(10px + env(safe-area-inset-top))}.wc.app .wc-lh .wc-ibtn{color:#fff}.wc.app .wc-lh .wc-ibtn:hover{background:rgba(255,255,255,.15)}'
+'.wc-ibtn{width:38px;height:38px;flex:none;border:0;background:transparent;border-radius:50%;color:#54656f;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;font-size:16px}.wc-ibtn:hover{background:#f0f2f5}.wc-ibtn.red{color:#dc2626}'
+'.wc-off{margin:0 12px 6px;font-size:12px;color:#92400e;background:#fffbeb;border-radius:8px;padding:6px 10px}.wc-sr{margin:6px 12px;display:flex;align-items:center;gap:10px;background:#f0f2f5;border-radius:10px;padding:0 14px;height:38px;color:#54656f}.wc-sr input{border:0;background:transparent;flex:1;font:inherit;font-size:14px;outline:none;min-width:0}'
+'.wc-chips{display:flex;gap:6px;padding:2px 12px 8px;overflow-x:auto;scrollbar-width:none}.wc-chips::-webkit-scrollbar{display:none}.wc-chips button{flex:none;border:0;background:#f0f2f5;color:#54656f;font-size:13px;font-weight:600;border-radius:999px;padding:6px 13px;cursor:pointer}.wc-chips button b{font-weight:700;color:#8696a0;margin-left:2px}.wc-chips button.on{background:#d9fdd3;color:#005c4b}.wc-chips button.on b{color:#005c4b}'
+'.wc-list{flex:1;overflow:auto;min-height:0}.wc-r{display:flex;gap:13px;padding:0 14px;cursor:pointer;align-items:center;-webkit-user-select:none;user-select:none}.wc-r:hover{background:#f5f6f6}.wc-r.on{background:#f0f2f5}.wc-r .wm-av{flex:none}'
+'.wc-rb{flex:1;min-width:0;padding:11px 0;border-bottom:1px solid #f0f2f5}.wc-rb .t{display:flex;justify-content:space-between;align-items:center;gap:8px}.wc-rb b{font-size:16px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.wc-rb .t>span{font-size:12px;color:#667781;flex:none}.wc-rb .t>span.g{color:#00a884;font-weight:600}'
+'.wc-rb em{font-style:normal;font-size:13.5px;color:#667781;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:2px;flex:1;min-width:0}.wc-rb em i{font-size:12px;margin-right:2px}.wc-rb .t2{display:flex;gap:6px;align-items:center;margin-top:3px;font-size:11px;color:#8696a0}.wc-pn{color:#8696a0;font-size:12px;transform:rotate(45deg)}'
+'.wc .wm-un{background:#25d366;color:#fff}.wc-rd{color:#53bdeb}.wc-fl{color:#dc2626}.wc-rb em .fa-check,.wc-rb em .fa-check-double{font-size:11px}'
+'.wc-ch{display:flex;align-items:center;gap:6px;padding:8px 12px;background:#f0f2f5;border-bottom:1px solid #e9edef}.wc.app .wc-ch{background:var(--g);color:#fff;padding-top:calc(8px + env(safe-area-inset-top))}.wc.app .wc-ch .wc-ibtn{color:#fff}.wc.app .wc-ch .wc-ibtn:hover{background:rgba(255,255,255,.15)}.wc.app .wc-ch .wc-hd .n span{color:#d1f4ec}.wc-bk{display:none}'
+'.wc-hd{display:flex;gap:11px;align-items:center;flex:1;min-width:0;cursor:pointer}.wc-hd .n{min-width:0}.wc-hd .n b{display:block;font-size:16px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.wc-hd .n span{display:block;font-size:12.5px;color:#667781;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.wc-ha{display:flex;align-items:center;gap:2px}'
+'.wc-tplb{display:inline-flex;align-items:center;gap:7px;border:0;background:#fff;color:#00695c;font-weight:700;font-size:13px;border-radius:999px;padding:8px 14px;cursor:pointer;box-shadow:0 1px 2px rgba(0,0,0,.15)}.wc-tplb:hover{background:#e7fce3}'
+'.wc-pinbar{display:flex;align-items:center;gap:10px;padding:7px 14px;background:#fff;border-bottom:1px solid #e9edef;cursor:pointer;font-size:13px}.wc-pinbar>i{color:#667781;transform:rotate(45deg)}.wc-pinbar>div{flex:1;min-width:0}.wc-pinbar b{display:block;font-size:12px;color:#00a884}.wc-pinbar span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#3b4a54}.wc-pinbar button{border:0;background:none;color:#667781;cursor:pointer;font-size:15px}'
+'.wc-msgs{flex:1;overflow-y:auto;padding:14px 7% 10px;display:flex;flex-direction:column;min-height:0;overscroll-behavior:contain}.wc-ds{align-self:center;margin:10px 0 6px}.wc-ds span{background:#fff;border-radius:8px;font-size:12px;color:#54656f;padding:5px 12px;box-shadow:0 1px .5px rgba(11,20,26,.13)}'
+'.wc-row{display:flex;flex-direction:column;margin-bottom:3px;position:relative}.wc-row.out{align-items:flex-end}.wc-row.in{align-items:flex-start}.wc-b{position:relative;max-width:min(540px,80%);padding:6px 9px 4px;border-radius:9px;background:#fff;box-shadow:0 1px .5px rgba(11,20,26,.13);word-wrap:break-word;overflow-wrap:anywhere;font-size:14.2px;line-height:1.38}.wc-row.out .wc-b{background:#d9fdd3;border-top-right-radius:2px}.wc-row.in .wc-b{border-top-left-radius:2px}'
+'.wc-tx{white-space:normal}.wc-tx a{color:#027eb5}.wc-mt{display:flex;gap:5px;justify-content:flex-end;align-items:center;font-size:11px;color:#667781;margin-top:1px;white-space:nowrap}.wc-mt span{font-weight:600;margin-right:3px}.wc-mt .fa-thumbtack{font-size:9px;transform:rotate(45deg)}.wc-mt .fa-check,.wc-mt .fa-check-double,.wc-mt .fa-clock,.wc-mt .fa-circle-exclamation{font-size:11px}.wc-err{font-size:11px;color:#b91c1c;text-align:right}'
+'.wc-gone{color:#667781;font-style:italic;font-size:13.5px;padding:2px 2px}.wc-b.gone{background:#f7f8f8!important}.wc-dd{position:absolute;top:2px;right:2px;width:24px;height:24px;border:0;border-radius:50%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.9) 40%);color:#667781;cursor:pointer;display:none;align-items:center;justify-content:center;font-size:11px}.wc-row.out .wc-dd{background:linear-gradient(90deg,transparent,#d9fdd3 40%)}.wc-b:hover .wc-dd{display:flex}'
+'.wc-rx{margin:-7px 8px 2px;background:#fff;border-radius:999px;padding:1px 7px;font-size:13px;box-shadow:0 1px 2px rgba(11,20,26,.25);z-index:1;cursor:pointer;line-height:1.5}.wc-row.out .wc-rx{align-self:flex-end}'
+'.wc-mw{margin:-2px -4px 4px;position:relative}.wc-img{display:block;width:268px;max-width:100%;min-height:110px;max-height:340px;object-fit:cover;border-radius:7px;cursor:pointer;background:#e9edef}.wc-stk{display:block;width:150px;max-width:100%;cursor:pointer}.wc-vid{cursor:pointer}.wc-play{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none}.wc-play i{width:46px;height:46px;border-radius:50%;background:rgba(0,0,0,.55);color:#fff;display:flex;align-items:center;justify-content:center;font-size:17px;padding-left:3px}'
+'.wc-doc{display:flex;align-items:center;gap:11px;background:rgba(11,20,26,.06);border-radius:8px;padding:10px 12px;margin:0 0 4px;cursor:pointer;min-width:230px}.wc-doc>i{font-size:30px}.wc-doc div{flex:1;min-width:0}.wc-doc b{display:block;font-size:13.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.wc-doc span{display:block;font-size:11.5px;color:#667781}.wc-doc em{font-style:normal;color:#667781}'
+'.wc-loc{display:block;text-decoration:none;color:inherit;background:rgba(11,20,26,.06);border-radius:8px;overflow:hidden;margin:0 0 4px;width:270px;max-width:100%}.wc-map{height:130px;background:#dfe5e7 no-repeat;position:relative}.wc-map i{position:absolute;left:50%;top:50%;transform:translate(-50%,-100%);color:#ea4335;font-size:30px;text-shadow:0 1px 3px rgba(0,0,0,.4)}.wc-lt2{padding:7px 10px}.wc-lt2 b{display:block;font-size:13.5px}.wc-lt2 span{display:block;font-size:12px;color:#027eb5;margin-top:1px}'
+'.wc-au{display:flex;align-items:center;gap:9px;min-width:250px;padding:2px 2px 0}.wc-au>button{width:38px;height:38px;border:0;border-radius:50%;background:#00a884;color:#fff;cursor:pointer;flex:none;font-size:14px}.wc-wv{display:flex;align-items:center;gap:2px;height:30px;flex:1;cursor:pointer}.wc-wv i{flex:1;background:#b3bcc1;border-radius:2px;min-width:2px}.wc-wv i.on{background:#00a884}.wc-dur{font-size:11.5px;color:#667781;min-width:30px}'
+'.wc-tb{display:flex;flex-direction:column;gap:3px;margin:5px -3px 2px}.wc-tb span{display:block;text-align:center;background:rgba(255,255,255,.7);border-radius:6px;padding:6px;font-size:12.5px;color:#027eb5;font-weight:600}'
+'.wc-ft{position:relative;background:#f0f2f5}.wc-win{font-size:11.5px;color:#15803d;padding:5px 16px;background:#f0fdf4;border-top:1px solid #e9edef}.wc-win i{font-size:7px;vertical-align:2px;margin-right:4px}.wc-win.shut,.wc-win.tpl{color:#92400e;background:#fffbeb}.wc-win.shut i,.wc-win.tpl i{font-size:11px;vertical-align:0}'
+'.wc-comp{display:flex;gap:8px;align-items:flex-end;padding:8px 10px calc(8px + env(safe-area-inset-bottom))}.wc-comp textarea{flex:1;border:0;border-radius:22px;padding:11px 16px;font:inherit;font-size:15px;resize:none;max-height:120px;line-height:1.3;outline:none;background:#fff;min-width:0}'
+'.wc-sendb{width:44px;height:44px;flex:none;border-radius:50%;border:0;background:#00a884;color:#fff;cursor:pointer;font-size:17px}.wc-sendb:hover{background:#008f72}.wc-wide{flex:1;height:44px;border:0;border-radius:22px;background:#00a884;color:#fff;font-weight:700;font-size:14px;cursor:pointer}.wc-wide:disabled{background:#d1d7db;color:#667781;cursor:default}'
+'.wc-rec{flex:1;display:flex;align-items:center;gap:10px;background:#fff;border-radius:22px;height:44px;padding:0 16px}.wc-rdot{width:11px;height:11px;border-radius:50%;background:#dc2626;animation:wcb 1s infinite}.wc-rec b{font-size:15px;font-weight:600;min-width:38px}.wc-rbars{display:flex;gap:3px;align-items:center;height:22px}.wc-rbars i{width:3px;background:#00a884;border-radius:2px;animation:wcw .9s infinite ease-in-out}.wc-rbars i:nth-child(2n){animation-delay:.2s}.wc-rbars i:nth-child(3n){animation-delay:.4s}@keyframes wcb{50%{opacity:.25}}@keyframes wcw{0%,100%{height:5px}50%{height:20px}}'
+'.wc-att{position:absolute;left:10px;bottom:62px;background:#fff;border-radius:16px;box-shadow:0 8px 28px rgba(11,20,26,.28);padding:8px;display:grid;grid-template-columns:repeat(2,1fr);gap:4px;z-index:5}.wc-att button{display:flex;align-items:center;gap:12px;border:0;background:none;padding:9px 16px 9px 9px;border-radius:10px;font-size:14px;font-weight:600;cursor:pointer;color:#111b21;text-align:left}.wc-att button:hover{background:#f0f2f5}.wc-att span{width:40px;height:40px;border-radius:50%;color:#fff;display:flex;align-items:center;justify-content:center;font-size:17px}'
+'.wc-pv{display:flex;align-items:center;gap:12px;margin:8px 10px 0;background:#fff;border-radius:12px;padding:8px 10px}.wc-pv img,.wc-pv video{width:54px;height:54px;object-fit:cover;border-radius:8px}.wc-pv>i{font-size:32px;width:54px;text-align:center}.wc-pv .n{flex:1;min-width:0}.wc-pv b{display:block;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.wc-pv span{font-size:11.5px;color:#667781}.wc-pv button{border:0;background:none;font-size:17px;color:#667781;cursor:pointer}'
+'.wc-qbar{display:flex;align-items:center;gap:8px;padding:8px 10px 0}.wc-qbar .wm-q{flex:1;background:#fff;cursor:default;max-width:none}.wc-qbar .wm-q span{max-width:none}.wc-qbar button{border:0;background:none;font-size:17px;color:#667781;cursor:pointer}'
+'.wc .wm-q{border-left:4px solid #00a884;background:rgba(11,20,26,.06);border-radius:6px;padding:4px 9px;margin:0 0 4px;cursor:pointer;min-width:0}.wc .wm-q b{display:block;font-size:12px;color:#00a884}.wc .wm-q span{display:block;font-size:12.5px;color:#54656f;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:360px}.wm-hl{outline:2px solid #00a884;outline-offset:2px;border-radius:9px}'
/* menus, viewer, profile, template sheet */
+'.wc-mnbg{position:fixed;inset:0;z-index:9800;background:transparent}.wc-mnbg.sheet{background:rgba(11,20,26,.45);display:flex;align-items:flex-end;justify-content:center}.wc-mn{position:fixed;background:#fff;border-radius:14px;box-shadow:0 8px 30px rgba(11,20,26,.3);padding:6px;min-width:220px;max-width:92vw}.wc-mnbg.sheet .wc-mn{position:relative;width:100%;max-width:520px;border-radius:18px 18px 0 0;padding:8px 8px calc(10px + env(safe-area-inset-bottom))}'
+'.wc-mnt{padding:8px 12px;font-weight:700;font-size:14px;color:#3b4a54}.wc-mi{display:flex;align-items:center;gap:14px;width:100%;border:0;background:none;padding:12px 14px;border-radius:10px;font-size:15px;cursor:pointer;color:#111b21;text-align:left}.wc-mi:hover{background:#f0f2f5}.wc-mi i{width:20px;text-align:center;color:#54656f}.wc-mi.bad,.wc-mi.bad i{color:#dc2626}'
+'.wc-rxb{display:flex;justify-content:space-around;gap:2px;padding:6px 4px 8px;border-bottom:1px solid #f0f2f5;margin-bottom:4px}.wc-rxb button{border:0;background:none;font-size:27px;cursor:pointer;border-radius:50%;width:44px;height:44px;line-height:1}.wc-rxb button:hover,.wc-rxb button.on{background:#e7fce3}'
+'.wc-vw{position:fixed;inset:0;z-index:9900;background:#0b141a;display:flex;flex-direction:column}.wc-vwh{display:flex;align-items:center;gap:12px;padding:10px 14px;color:#fff}.wc-vwh b{flex:1;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.wc-vwh button{border:0;background:none;color:#fff;font-size:19px;width:40px;height:40px;cursor:pointer;border-radius:50%}.wc-vwh button:hover{background:rgba(255,255,255,.12)}.wc-vwb{flex:1;min-height:0;display:flex;align-items:center;justify-content:center}.wc-vwb img,.wc-vwb video{max-width:100%;max-height:100%;object-fit:contain}.wc-vwb iframe{width:100%;height:100%;border:0;background:#fff}'
+'.wc-prof{position:absolute;top:0;right:0;bottom:0;width:380px;max-width:100%;background:#f0f2f5;z-index:30;display:flex;flex-direction:column;box-shadow:-6px 0 24px rgba(11,20,26,.18)}.wc-ph{display:flex;align-items:center;gap:10px;padding:10px 14px;background:#fff;border-bottom:1px solid #e9edef}.wc-ph b{font-size:16px}.wc-pb{flex:1;overflow:auto}.wc-pt{display:flex;flex-direction:column;align-items:center;gap:5px;background:#fff;padding:22px 16px 14px;text-align:center}.wc-pt b{font-size:20px;margin-top:6px;font-weight:600}.wc-pt span{color:#667781;font-size:14px}'
+'.wc-pa{display:flex;gap:8px;justify-content:center;background:#fff;padding:6px 12px 16px;margin-bottom:8px}.wc-pa a,.wc-pa button{flex:1;max-width:96px;display:flex;flex-direction:column;align-items:center;gap:6px;border:1px solid #e9edef;background:#fff;border-radius:10px;padding:10px 4px;font-size:12px;font-weight:600;color:#00695c;cursor:pointer;text-decoration:none}.wc-pa i{font-size:17px}'
+'.wc-prof .wm-sec{background:#fff;margin-bottom:8px;border:0}.wc-sh{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;color:#54656f;margin-bottom:8px}.wc-sh em{font-style:normal;margin-left:auto;font-weight:600;color:#8696a0}.wc-pm{padding:8px 4px;border-top:1px solid #f0f2f5;cursor:pointer;font-size:13px}.wc-pm b{display:block;font-size:12px;color:#00a884}.wc-pm span{color:#3b4a54}.wc-pm.doc{display:flex;gap:10px;align-items:center}.wc-pm.doc>i{font-size:24px}.wc-pm.doc b{color:#111b21;font-size:13px}'
+'.wc-gal{display:grid;grid-template-columns:repeat(3,1fr);gap:3px}.wc-gal img,.wc-gal .v{width:100%;aspect-ratio:1;object-fit:cover;background:#dfe5e7;cursor:pointer;position:relative;display:block}.wc-gal .v video{width:100%;height:100%;object-fit:cover}.wc-gal .v i{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.6)}'
+'.wc-sheet{position:fixed;inset:0;z-index:9700;background:#f0f2f5;display:flex;flex-direction:column}.wc-sh-h{display:flex;align-items:center;gap:10px;padding:10px 14px calc(10px);padding-top:calc(10px + env(safe-area-inset-top));background:#008069;color:#fff}.wc-sh-h .wc-ibtn{color:#fff}.wc-sh-h b{display:block;font-size:17px}.wc-sh-h span{display:block;font-size:12.5px;color:#d1f4ec}.wc-sh-s{background:#fff}.wc-sh-b{flex:1;overflow:auto;padding:14px}'
+'.wc-tg{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px;max-width:1200px;margin:0 auto}.wc-tc{background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 1px 3px rgba(11,20,26,.12);display:flex;flex-direction:column}.wc-tcp{background:#efeae2;padding:12px;max-height:340px;overflow:auto}.wc-tcp .ph-b{max-width:none}.wc-tca{padding:12px 14px}.wc-tca>b{display:block;font-size:14px;text-transform:capitalize;margin-bottom:9px}.wc-tca div{display:flex;gap:6px;flex-wrap:wrap}'
+'.wc-tca button{flex:1;min-width:92px;border:1px solid #d1d7db;background:#fff;border-radius:999px;padding:9px 10px;font-size:13px;font-weight:700;color:#00695c;cursor:pointer}.wc-tca button.wam-pri{background:#00a884;border-color:#00a884;color:#fff}.wc-how{font-size:13.5px;line-height:1.6;color:#334155}.wc-how p{margin:0 0 10px}'
/* the phone: one pane at a time */
+'@media(max-width:820px){.wc{grid-template-columns:minmax(0,1fr);height:calc(100vh - 175px);height:calc(100dvh - 175px);margin-top:8px;border-radius:10px}.wc.app{height:100vh;height:100dvh;margin:0;border-radius:0}.wc-l,.wc-c{position:absolute;inset:0;width:100%}.wc-l{transition:transform .3s cubic-bezier(.22,.9,.3,1),opacity .3s,visibility 0s}.wc-c{z-index:2;box-shadow:-10px 0 26px rgba(11,20,26,.16);transition:transform .3s cubic-bezier(.22,.9,.3,1),visibility 0s}.wc[data-pane=list] .wc-c{transform:translateX(102%);visibility:hidden;transition:transform .3s cubic-bezier(.22,.9,.3,1),visibility 0s linear .3s}.wc[data-pane=chat] .wc-l{transform:translateX(-26%);opacity:.55;visibility:hidden;transition:transform .3s cubic-bezier(.22,.9,.3,1),opacity .3s,visibility 0s linear .3s}.wc-bk{display:inline-flex}.wc-fsb{display:none}'
+'.wc-msgs{padding:10px 10px 8px}.wc-b{max-width:86%}.wc-img{width:min(268px,64vw)}.wc-prof{width:100%}.wc-tplb span{display:none}.wc-tplb{padding:9px 11px}.wc-b{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}.wc-tg{grid-template-columns:1fr}.wc-att{grid-template-columns:1fr 1fr;left:6px;right:6px}}'
+'html.cpapp #wamBody>.wm-bar,html.cpapp #wamBody>.wsp,html.cpapp #wamBody>.wm-help{margin-left:12px;margin-right:12px}html.cpapp #wamBody{padding-bottom:30px}'
+'.wsp.ct{grid-template-columns:minmax(0,640px);justify-content:center}.wsp.ct .wsp-l{display:none}'
+'</style>';
