
/* ============================ CP MONITORING · PAGE MONITORING (27 Nov 2026) ============================
   Master Development Prompt v2, section 10-13. The internal workspace for every Channel Partner's public portal (cp.html).
   Three tabs: CP Pages | Project Data | Media & Documents (rewards included).
   - Every CP gets a portal by itself (database trigger on cpm.partners); nothing to create here.
   - The link is a bearer link: no login, no password, no OTP. Whoever has it can open it - stated in Settings below.
   - Enable / Disable takes effect on the portal's very next request (the server checks it every time), open tabs included.
   - "New link" makes a new token; the old link stops working at once.
   - Project Data is structured (description, highlights, unit types, amenities, specifications, location, connectivity),
     edited as a Draft and Published; every save is kept in cp_project_history. CPs can never edit it.
   - Files go to the private S3 bucket (portal/cp-portal/...) through the existing s3-sign; CPs only ever get 5-minute links
     made by the cp-portal function after it has checked the file is theirs. */
const CPP_TABS=['CP Pages','Project Data','Media & Documents'];
let CPP=null, CPP_Q='', CPP_PROJ=null, CPP_MT='rewards', CPP_MCP='';
function cppUrl(t){ return location.origin+'/cp.html#t='+t; }
async function cppLoad(){
  const S=sb.schema('cpm');
  const q=(t,sel,ord)=>{ let x=S.from(t).select(sel||'*'); if(ord) x=x.order(ord[0],{ascending:!!ord[1]}); return x.then(r=>{ if(r.error) throw r.error; return r.data||[]; }); };
  const [po,pt,bk,pr,ct,rw,md]=await Promise.all([q('cp_portals','*'),q('partners','*',['name',1]),q('bookings','id,partner_id,unit_status'),q('cp_projects','*',['sort',1]),
    q('cp_portal_content','*'),q('cp_rewards','*',['reward_date',0]),q('cp_media','*',['created_at',0])]);
  const P={}; pt.forEach(p=>P[p.id]=p);
  CPP={portals:po,partners:pt,P:P,bookings:bk,projects:pr,content:ct,rewards:rw.filter(r=>!r.deleted_at),media:md.filter(m=>!m.deleted_at)};
}
async function cppView(v,seg){
  const ti=Math.min(2,Math.max(0,parseInt(seg[1])||0));
  const head=cpmHead('Page Monitoring',true)+CPP_CSS+cpmTabs('p',CPP_TABS,ti);
  try{
    if(!CPP){ v.innerHTML=head+'<div class="loader"><div class="spin"></div></div>'; await cppLoad(); if(PAGE!=='cp_monitor') return; }
    v.innerHTML=head+'<div id="cppBody" data-ti="'+ti+'">'+[cppPages,cppProjects,cppMedia][ti]()+'</div>';
  }catch(e){ const m=String((e&&e.message)||e);
    v.innerHTML=head+'<div class="card card-pad" style="color:'+(/does not exist|schema cache|cp_port/.test(m)?'var(--slate)':'#b91c1c')+'">'+(/does not exist|schema cache|cp_port/.test(m)?'<i class="fa-solid fa-moon"></i> Page Monitoring is being set up tonight - it shows here from 8:30 PM.':'Could not load: '+esc(m))+'</div>'; }
}
function cppRedraw(){ const b=$('cppBody'); if(!b) return; const ti=+b.dataset.ti||0; b.innerHTML=[cppPages,cppProjects,cppMedia][ti](); }
window.cppReload=async function(){ CPP=null; renderPage(); };

/* ---------------------------------------------------------------- 1. CP Pages */
function cppPages(){
  const q=CPP_Q.toLowerCase(), cnt={}; CPP.bookings.forEach(b=>{ if(b.partner_id) cnt[b.partner_id]=(cnt[b.partner_id]||0)+1; });
  const rows=CPP.portals.map(p=>Object.assign({},p,{cp:CPP.P[p.partner_id]||{}})).filter(p=>!q||[p.cp.name,p.cp.firm,p.cp.primary_email].join(' ').toLowerCase().indexOf(q)!==-1)
    .sort((a,b)=>(cnt[b.partner_id]||0)-(cnt[a.partner_id]||0)||String(a.cp.name).localeCompare(String(b.cp.name)));
  const on=CPP.portals.filter(p=>p.status==='Enabled').length;
  return cpmKpis([['Portals',String(CPP.portals.length),'one for every channel partner'],['Enabled',String(on),(CPP.portals.length-on)+' disabled','hi'],['Visited in the last 7 days',String(CPP.portals.filter(p=>p.last_accessed_at&&Date.now()-Date.parse(p.last_accessed_at)<7*864e5).length),'']])
    +'<div class="cpm-bar"><div class="cpm-search"><i class="fa-solid fa-magnifying-glass"></i><input value="'+cpmEsc(CPP_Q)+'" placeholder="Search a channel partner" oninput="CPP_Q=this.value;cppRedraw();const i=document.querySelector(\'#cppBody .cpm-search input\');i.focus();i.setSelectionRange(i.value.length,i.value.length)"></div><span class="cpm-sp"></span>'
    +'<button class="cpm-btn" onclick="cppPortalSettings()"><i class="fa-solid fa-gear"></i> Portal settings</button></div>'
    +'<div class="cpm-tw"><table class="cpm-t"><thead><tr><th>CP Name</th><th>Firm Name</th><th>CP Email</th><th class="n">Total Bookings</th><th>Page Status</th><th>Page Created</th><th>Last Accessed</th><th>Page Link</th><th>Actions</th></tr></thead><tbody>'
    +(rows.length?rows.map(p=>'<tr><td class="b">'+cpmEsc(p.cp.name)+'</td><td>'+cpmEsc(p.cp.firm||'')+'</td><td>'+cpmEsc(p.cp.primary_email||'')+'</td><td class="n">'+(cnt[p.partner_id]||0)+'</td>'
      +'<td><label class="cpp-sw"><input type="checkbox" '+(p.status==='Enabled'?'checked':'')+' onchange="cppToggle(\''+p.id+'\',this.checked)"><span></span></label> '+cpmSt(p.status==='Enabled'?'Active':'Cancelled').replace('Active','Enabled').replace('Cancelled','Disabled')+'</td>'
      +'<td>'+cpmD(p.created_at)+'</td><td>'+(p.last_accessed_at?cpmD(p.last_accessed_at)+' <span class="cpm-na">'+new Date(p.last_accessed_at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})+'</span>':'<span class="cpm-na">Never</span>')+'</td>'
      +'<td><span class="cpp-link">…'+cpmEsc(p.token.slice(-8))+'</span></td>'
      +'<td class="cpp-act"><button class="cpm-btn" title="Copy link" onclick="cppCopy(\''+p.id+'\')"><i class="fa-regular fa-copy"></i></button><button class="cpm-btn" title="Preview" onclick="cppPreview(\''+p.id+'\')"><i class="fa-regular fa-eye"></i></button><button class="cpm-btn" title="Settings" onclick="cppSettings(\''+p.id+'\')"><i class="fa-solid fa-sliders"></i></button></td></tr>').join('')
      :'<tr><td colspan="9" class="cpm-none">No portal matches.</td></tr>')+'</tbody></table></div>';
}
window.cppCopy=function(id){ const p=CPP.portals.find(x=>x.id===id); if(!p) return; const u=cppUrl(p.token);
  try{ navigator.clipboard.writeText(u); toast('Link copied','ok'); }catch(e){ prompt('Portal link',u); } };
window.cppPreview=function(id){ const p=CPP.portals.find(x=>x.id===id); if(p) window.open(cppUrl(p.token),'_blank','noopener'); };
window.cppToggle=async function(id,on){
  const {error}=await sb.schema('cpm').from('cp_portals').update({status:on?'Enabled':'Disabled',status_changed_at:new Date().toISOString(),status_changed_by:state.email}).eq('id',id);
  if(error){ toast(error.message,'err'); cppRedraw(); return; }
  const p=CPP.portals.find(x=>x.id===id); if(p) p.status=on?'Enabled':'Disabled'; toast(on?'Portal enabled':'Portal disabled - the link stops working now','ok'); cppRedraw(); };
window.cppSettings=function(id){ const p=CPP.portals.find(x=>x.id===id); if(!p) return; const cp=CPP.P[p.partner_id]||{};
  openModal('<div class="modal-head"><h3><i class="fa-solid fa-sliders"></i> '+cpmEsc(cp.name)+' · portal</h3><span class="x" onclick="closeModal()">&times;</span></div><div class="modal-body" style="width:min(94vw,560px)">'
    +'<div class="cpm-kv"><span>Status</span><b>'+cpmEsc(p.status)+(p.status_changed_at?' · '+cpmD(p.status_changed_at)+' by '+cpmEsc(p.status_changed_by||''):'')+'</b></div>'
    +'<div class="cpm-kv"><span>Created</span><b>'+cpmD(p.created_at)+'</b></div><div class="cpm-kv"><span>Link last replaced</span><b>'+(p.token_rotated_at?cpmD(p.token_rotated_at):'Never')+'</b></div>'
    +'<label class="cpp-chk"><input type="checkbox" '+(p.override_active?'checked':'')+' onchange="cppOverride(\''+p.id+'\',this.checked)"> Keep this portal enabled even if the CP is deactivated</label>'
    +'<div class="cpp-warn"><b>About this link.</b> The portal has no login, password or OTP: anyone who has the link can open it, and it can be forwarded. JainE cannot tell who is viewing; "Last Accessed" only shows that the link was opened. If a link reaches the wrong person, replace it - the old link stops working at once - and send the new one to the CP.</div>'
    +'</div><div class="modal-foot"><button class="btn" onclick="closeModal()">Close</button><button class="btn" style="color:#b91c1c" onclick="cppRotate(\''+p.id+'\')"><i class="fa-solid fa-rotate"></i> Replace link</button></div>','md'); };
window.cppOverride=async function(id,on){ const {error}=await sb.schema('cpm').from('cp_portals').update({override_active:on}).eq('id',id); if(error){ toast(error.message,'err'); return; } const p=CPP.portals.find(x=>x.id===id); if(p) p.override_active=on; toast('Saved','ok'); };
window.cppRotate=async function(id){ if(!confirm('Replace this portal\'s link? The current link will stop working immediately.')) return;
  const {data,error}=await sb.schema('cpm').rpc('portal_rotate',{p_portal:id}); if(error){ toast(error.message,'err'); return; }
  const p=CPP.portals.find(x=>x.id===id); if(p){ p.token=data; p.token_rotated_at=new Date().toISOString(); }
  closeModal(); try{ navigator.clipboard.writeText(cppUrl(data)); }catch(e){} toast('New link made and copied - the old one no longer works','ok'); cppRedraw(); };
/* About Jain Group + Help & Contact (shown in every portal) */
window.cppPortalSettings=function(){ const g=k=>(CPP.content.find(c=>c.key===k)||{}).draft||{};
  const a=g('about'), h=g('help');
  openModal('<div class="modal-head"><h3><i class="fa-solid fa-gear"></i> Portal content for every CP</h3><span class="x" onclick="closeModal()">&times;</span></div><div class="modal-body" style="width:min(96vw,760px)">'
    +'<h4 class="cpp-h4">About Jain Group</h4><div class="cpm-sub" style="margin:-4px 0 10px">The rest of About (why us, values, journey, leaders, awards, hotels, portfolio) comes from the Jain Group website and is kept as it is when you save.</div>'
    +'<label class="cpm-sl">Tagline<input id="cppA0" value="'+cpmEsc(a.tagline||'')+'"></label>'
    +'<label class="cpm-sl">Our Story (a blank line between paragraphs)<textarea id="cppA1" rows="6">'+cpmEsc((a.intro||(a.text?[a.text]:[])).join('\n\n'))+'</textarea></label>'
    +'<label class="cpm-sl">Highlight cards (one per line: number | label | detail)<textarea id="cppA2" rows="6">'+cpmEsc((a.highlights||[]).map(x=>[x.n,x.l,x.d].join(' | ')).join('\n'))+'</textarea></label>'
    +'<div class="cpp-g2"><label class="cpm-sl">Mission<textarea id="cppA3" rows="3">'+cpmEsc(a.mission||'')+'</textarea></label><label class="cpm-sl">Vision<textarea id="cppA4" rows="3">'+cpmEsc(a.vision||'')+'</textarea></label></div>'
    +'<h4 class="cpp-h4">Help & Contact</h4><div class="cpp-g2"><label class="cpm-sl">CP Team contact person<input id="cppH1" value="'+cpmEsc(h.person||'')+'"></label><label class="cpm-sl">Official email<input id="cppH2" value="'+cpmEsc(h.email||'')+'"></label>'
    +'<label class="cpm-sl">Phone numbers<input id="cppH3" value="'+cpmEsc(h.phones||'')+'"></label><label class="cpm-sl">Office address<input id="cppH4" value="'+cpmEsc(h.address||'')+'"></label></div>'
    +'<label class="cpm-sl">Invoice submission guidance<textarea id="cppH5" rows="3">'+cpmEsc(h.invoice||'')+'</textarea></label>'
    +'<label class="cpm-sl">How brokerage works<textarea id="cppH6" rows="3">'+cpmEsc(h.process||'')+'</textarea></label>'
    +'<label class="cpm-sl">Payment timelines<textarea id="cppH7" rows="2">'+cpmEsc(h.timelines||'')+'</textarea></label>'
    +'<label class="cpm-sl">FAQs (first line: topic | question, then the answer, a blank line between)<textarea id="cppH8" rows="10">'+cpmEsc((h.faqs||[]).map(f=>(f.c?f.c+' | ':'')+f.q+'\n'+f.a).join('\n\n'))+'</textarea></label>'
    +'</div><div class="modal-foot"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn" onclick="cppPortalSave(false)">Save draft</button><button class="btn btn-primary" onclick="cppPortalSave(true)"><i class="fa-solid fa-upload"></i> Save & publish</button></div>','lg'); };
window.cppPortalSave=async function(pub){ const v=id=>($(id)||{}).value||'';
  // keep every other About / Help key (from the website) and change only the fields this form shows
  const g=k=>(CPP.content.find(c=>c.key===k)||{}).draft||{};
  const about=Object.assign({},g('about'),{tagline:v('cppA0').trim(),intro:v('cppA1').split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean),
    highlights:v('cppA2').split('\n').map(x=>x.split('|').map(y=>y.trim())).filter(x=>x[0]).map(x=>({n:x[0],l:x[1]||'',d:x[2]||''})),mission:v('cppA3').trim(),vision:v('cppA4').trim()});
  delete about.text; delete about.facts;
  const faqs=v('cppH8').split(/\n\s*\n/).map(b=>b.split('\n')).filter(x=>x[0]&&x[0].trim()).map(x=>{ const i=x[0].indexOf(' | '); return {c:i>0?x[0].slice(0,i).trim():'General',q:(i>0?x[0].slice(i+3):x[0]).trim(),a:x.slice(1).join(' ').trim()}; });
  const help=Object.assign({},g('help'),{person:v('cppH1').trim(),email:v('cppH2').trim(),phones:v('cppH3').trim(),address:v('cppH4').trim(),invoice:v('cppH5').trim(),process:v('cppH6').trim(),timelines:v('cppH7').trim(),faqs:faqs});
  const now=new Date().toISOString(), S=sb.schema('cpm');
  const rows=[['about',about],['help',help]].map(x=>Object.assign({key:x[0],draft:x[1],updated_by:state.email,updated_at:now},pub?{published:x[1],published_at:now}:{}));
  const {error}=await S.from('cp_portal_content').upsert(rows,{onConflict:'key'}); if(error){ toast(error.message,'err'); return; }
  rows.forEach(r=>{ const c=CPP.content.find(x=>x.key===r.key); if(c) Object.assign(c,r); }); closeModal(); toast(pub?'Published to every portal':'Draft saved','ok'); };

/* ---------------------------------------------------------------- 2. Project Data (structured, Draft -> Published, history) */
/* 2 Dec 2026 (Ayush: "Project data should be easy to add" + brochures, plans, walkthroughs): key facts, the lists (one per line),
   and MEDIA & LINKS - brochure, master plan, floor plans, walkthrough video, gallery, price list, website - each a link
   (web address, YouTube, or a file kept with the portal) or a file uploaded here. Kept in the project's draft as `links`. */
const CPP_LT=[['brochure','Brochure'],['master_plan','Master plan'],['floor_plan','Floor plan'],['walkthrough_video','Walkthrough video'],['video','Video'],['gallery','Gallery photo'],['price_list','Price list'],['website','Website'],['other','Other']];
const CPP_FACTS=[['rera','RERA number'],['possession','Possession'],['price_range','Price range'],['land_area','Land area'],['towers_floors','Towers / floors'],['website','Website']];
const CPP_FIELDS=[['description','Description','text'],['location','Location','line'],['highlights','Highlights','list'],['unit_types','Unit types','list'],['amenities','Amenities','list'],['specifications','Specifications','list'],['connectivity','Connectivity','list'],['other','Other information','text']];
function cppProjects(){
  const P=CPP.projects; if(!CPP_PROJ&&P.length) CPP_PROJ=P[0].id; const p=P.find(x=>x.id===CPP_PROJ);
  const changed=p&&JSON.stringify(p.draft||{})!==JSON.stringify(p.published||{});
  return '<div class="cpp-split"><div class="cpp-list">'+P.map(x=>'<div class="cpp-li'+(x.id===CPP_PROJ?' on':'')+'" onclick="CPP_PROJ='+x.id+';CPP_LINKS=null;cppRedraw()"><b>'+cpmEsc(x.project)+'</b><span>'+(x.status==='Published'?(JSON.stringify(x.draft)!==JSON.stringify(x.published)?'Published · changes not published':'Published'):'Draft')+'</span></div>').join('')
    +'<button class="cpm-btn" style="width:100%;justify-content:center;margin-top:8px" onclick="cppNewProject()"><i class="fa-solid fa-plus"></i> Add project</button></div>'
    +'<div class="cpp-ed">'+(p?'<div class="cpp-edh"><div><h3>'+cpmEsc(p.project)+'</h3><span class="cpm-na">'+(p.published_at?'Published '+cpmD(p.published_at)+' by '+cpmEsc(p.published_by||''):'Not published')+(changed?' · draft has unpublished changes':'')+'</span></div>'
      +'<div class="cpm-hb"><button class="cpm-btn" onclick="cppProjPreview()"><i class="fa-regular fa-eye"></i> Preview</button><button class="cpm-btn" onclick="cppProjHistory()"><i class="fa-solid fa-clock-rotate-left"></i> History</button><button class="cpm-btn" onclick="cppProjSave(false)">Save draft</button><button class="cpm-btn cpp-pub" onclick="cppProjSave(true)"><i class="fa-solid fa-upload"></i> Publish</button></div></div>'
      +'<h4 class="cpp-h4">Key facts</h4><div class="cpp-g3">'+CPP_FACTS.map(k=>'<label class="cpm-sl">'+k[1]+'<input id="cppK_'+k[0]+'" value="'+cpmEsc(((p.draft||{}).facts||{})[k[0]]||'')+'"></label>').join('')+'</div>'
      +'<h4 class="cpp-h4">Media &amp; links <span class="cpm-na" style="text-transform:none;letter-spacing:0;font-weight:400">brochures, plans, walkthroughs - paste a link or upload a file</span></h4><div id="cppLinks">'+cppLinksHtml(p)+'</div>'
      +'<h4 class="cpp-h4">About the project</h4>'
      +CPP_FIELDS.map(f=>{ const val=(p.draft||{})[f[0]]; return '<label class="cpm-sl">'+f[1]+(f[2]==='list'?' <span class="cpm-na">(one per line)</span>':'')
        +(f[2]==='line'?'<input id="cppF_'+f[0]+'" value="'+cpmEsc(val||'')+'">':'<textarea id="cppF_'+f[0]+'" rows="'+(f[2]==='text'?4:5)+'">'+cpmEsc(f[2]==='list'?(val||[]).join('\n'):(val||''))+'</textarea>')+'</label>'; }).join('')
      :'<div class="cpm-none">No project.</div>')+'</div></div>';
}
function cppProjRead(){ const o={}; CPP_FIELDS.forEach(f=>{ const v=(($('cppF_'+f[0])||{}).value||'').trim(); o[f[0]]=f[2]==='list'?v.split('\n').map(x=>x.trim()).filter(Boolean):v; });
  const fx={}; CPP_FACTS.forEach(k=>{ const v=(($('cppK_'+k[0])||{}).value||'').trim(); if(v) fx[k[0]]=v; }); o.facts=fx;
  o.links=cppLinksRead(); return o; }
let CPP_LINKS=null;   // the links being edited (rows of {type,title,url|media})
function cppLinksHtml(p){ if(!CPP_LINKS||CPP_LINKS._p!==p.id){ CPP_LINKS=((p.draft||{}).links||[]).map(x=>Object.assign({},x)); CPP_LINKS._p=p.id; }
  const L=CPP_LINKS, opt=c=>CPP_LT.map(t=>'<option value="'+t[0]+'"'+(t[0]===c?' selected':'')+'>'+t[1]+'</option>').join('');
  return '<table class="cpm-t cpp-lt"><thead><tr><th style="width:150px">Type</th><th>Title</th><th>Link or file</th><th style="width:86px"></th></tr></thead><tbody>'
    +(L.length?L.map((x,i)=>'<tr><td><select onchange="CPP_LINKS['+i+'].type=this.value">'+opt(x.type)+'</select></td><td><input value="'+cpmEsc(x.title||'')+'" oninput="CPP_LINKS['+i+'].title=this.value" placeholder="e.g. Dream Ananta brochure"></td>'
      +'<td>'+(x.media?'<a class="cpm-lk" onclick="cppOpenMedia(\''+x.media+'\')"><i class="fa-solid fa-paperclip"></i> Uploaded file</a>':'<input value="'+cpmEsc(x.url||'')+'" oninput="CPP_LINKS['+i+'].url=this.value" placeholder="https://… (web page, YouTube, PDF or image)">')+'</td>'
      +'<td class="cpp-act">'+(x.url&&!x.media?'<button class="cpm-btn" title="Open" onclick="window.open(cppLinkUrl(CPP_LINKS['+i+'].url),\'_blank\',\'noopener\')"><i class="fa-solid fa-arrow-up-right-from-square"></i></button>':'')+'<button class="cpm-btn" title="Remove" onclick="CPP_LINKS.splice('+i+',1);cppLinksRedraw()"><i class="fa-regular fa-trash-can"></i></button></td></tr>').join('')
      :'<tr><td colspan="4" class="cpm-none">No brochures, plans or videos yet.</td></tr>')+'</tbody></table>'
    +'<div class="cpm-hb" style="margin:8px 0 4px"><button class="cpm-btn" onclick="CPP_LINKS.push({type:\'brochure\',title:\'\',url:\'\'});cppLinksRedraw()"><i class="fa-solid fa-link"></i> Add link</button><button class="cpm-btn" onclick="cppLinkUpload()"><i class="fa-solid fa-upload"></i> Upload file</button></div>'; }
function cppLinksRedraw(){ const p=CPP.projects.find(x=>x.id===CPP_PROJ), el=$('cppLinks'); if(p&&el) el.innerHTML=cppLinksHtml(p); }
function cppLinksRead(){ return (CPP_LINKS||[]).map(x=>({type:x.type||'other',title:String(x.title||'').trim(),url:x.media?undefined:String(x.url||'').trim()||undefined,media:x.media||undefined}))
  .filter(x=>x.url||x.media).map(x=>{ if(!x.title) x.title=(CPP_LT.find(t=>t[0]===x.type)||['',''])[1]; return x; }); }
function cppLinkUrl(u){ return /^https?:/i.test(u)?u:location.origin+'/'+String(u).replace(/^\/+/,''); }
window.cppOpenMedia=function(id){ const m=CPP.media.find(x=>x.id===id); if(m) s3OpenSigned(m.path); else toast('File not found','warn'); };
// a file uploaded straight into the project's Media & links (kept in cp_media, shown in the portal once the project is published)
window.cppLinkUpload=async function(){ const p=CPP.projects.find(x=>x.id===CPP_PROJ); if(!p) return;
  const f=await cppPick('image/*,application/pdf,video/mp4'); if(!f) return; const path=await cppPut(f,'projects'); if(!path) return;
  const isImg=/^image\//.test(f.type), type=/plan/i.test(f.name)?(/master/i.test(f.name)?'master_plan':'floor_plan'):/brochure/i.test(f.name)?'brochure':/price/i.test(f.name)?'price_list':isImg?'gallery':/video/.test(f.type)?'walkthrough_video':'brochure';
  const title=f.name.replace(/\.\w+$/,'').replace(/[_-]+/g,' ').trim();
  const {data,error}=await sb.schema('cpm').from('cp_media').insert({kind:isImg?'gallery':'document',project:p.project,title:title,path:path,mime:f.type,size_bytes:f.size,published:true,created_by:state.email}).select('*').single();
  if(error){ toast(error.message,'err'); return; } CPP.media.unshift(data); CPP_LINKS.push({type:type,title:title,media:data.id}); cppLinksRedraw(); toast('Uploaded - check its type, then Save draft or Publish','ok'); };
window.cppProjSave=async function(pub){ const p=CPP.projects.find(x=>x.id===CPP_PROJ); if(!p) return; const c=cppProjRead(), now=new Date().toISOString(), S=sb.schema('cpm');
  const upd=Object.assign({draft:c,updated_at:now,updated_by:state.email},pub?{published:c,status:'Published',published_at:now,published_by:state.email}:{});
  const {error}=await S.from('cp_projects').update(upd).eq('id',p.id); if(error){ toast(error.message,'err'); return; }
  await S.from('cp_project_history').insert({project_id:p.id,by:state.email,action:pub?'published':'draft saved',content:c});
  Object.assign(p,upd); toast(pub?'Published - every portal shows it now':'Draft saved','ok'); cppRedraw(); };
window.cppNewProject=async function(){ const n=(prompt('Project name (as in the Booking Log, e.g. Dream Diamond)')||'').trim(); if(!n) return;
  const {data,error}=await sb.schema('cpm').from('cp_projects').insert({project:n,sort:999,updated_by:state.email}).select('*').single(); if(error){ toast(error.message,'err'); return; }
  CPP.projects.push(data); CPP_PROJ=data.id; cppRedraw(); };
window.cppProjHistory=async function(){ const p=CPP.projects.find(x=>x.id===CPP_PROJ); if(!p) return;
  const {data}=await sb.schema('cpm').from('cp_project_history').select('at,by,action').eq('project_id',p.id).order('at',{ascending:false}).limit(60);
  openModal('<div class="modal-head"><h3>'+cpmEsc(p.project)+' · history</h3><span class="x" onclick="closeModal()">&times;</span></div><div class="modal-body" style="width:min(94vw,520px)">'
    +((data||[]).map(h=>'<div class="cpm-ah"><b>'+cpmD(h.at)+' '+new Date(h.at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})+'</b> · '+cpmEsc(h.by||'')+' · '+cpmEsc(h.action)+'</div>').join('')||'<div class="cpm-na">No edits yet - the first version came from the Reckoner.</div>')
    +'</div><div class="modal-foot"><button class="btn" onclick="closeModal()">Close</button></div>','md'); };
window.cppProjPreview=function(){ const p=CPP.projects.find(x=>x.id===CPP_PROJ); if(!p) return; const c=cppProjRead();
  const list=a=>(a||[]).length?'<ul>'+a.map(x=>'<li>'+cpmEsc(x)+'</li>').join('')+'</ul>':'';
  openModal('<div class="modal-head"><h3>Preview · as CPs will see it</h3><span class="x" onclick="closeModal()">&times;</span></div><div class="modal-body cpp-prev" style="width:min(94vw,720px)"><h2>'+cpmEsc(p.project)+'</h2>'
    +(c.location?'<p class="cpm-na"><i class="fa-solid fa-location-dot"></i> '+cpmEsc(c.location)+'</p>':'')+(c.description?'<p>'+cpmEsc(c.description)+'</p>':'')
    +[['Highlights','highlights'],['Unit types','unit_types'],['Amenities','amenities'],['Specifications','specifications'],['Connectivity','connectivity']].map(s=>(c[s[1]]||[]).length?'<h4>'+s[0]+'</h4>'+list(c[s[1]]):'').join('')
    +(c.other?'<h4>More</h4><p>'+cpmEsc(c.other)+'</p>':'')+'</div><div class="modal-foot"><button class="btn" onclick="closeModal()">Close</button></div>','lg'); };

/* ---------------------------------------------------------------- 3. Media & Documents (project media, rewards, CP documents) */
const CPP_OK=/^(image\/(jpeg|png|webp|gif)|application\/pdf|video\/mp4)$/, CPP_MAX=25*1024*1024;
function cppMedia(){
  const t=CPP_MT, sub=[['rewards','Rewards'],['project','Project media'],['docs','CP documents']];
  let h='<div class="cpp-subt">'+sub.map(s=>'<button class="'+(s[0]===t?'on':'')+'" onclick="CPP_MT=\''+s[0]+'\';cppRedraw()">'+s[1]+'</button>').join('')+'</div>';
  if(t==='rewards'){ const R=CPP.rewards.filter(r=>!CPP_MCP||String(r.partner_id)===CPP_MCP);
    h+='<div class="cpm-bar">'+cppCpSel()+'<span class="cpm-sp"></span><button class="cpm-btn cpp-pub" onclick="cppReward()"><i class="fa-solid fa-plus"></i> Add reward</button></div>'
      +'<div class="cpm-tw"><table class="cpm-t"><thead><tr><th>Channel Partner</th><th>Reward</th><th>Award / Recognition</th><th>Project</th><th>Date</th><th>Image</th><th>Certificate</th><th>Shown</th><th></th></tr></thead><tbody>'
      +(R.length?R.map(r=>'<tr><td class="b">'+cpmEsc((CPP.P[r.partner_id]||{}).name)+'</td><td>'+cpmEsc(r.name)+(r.description?'<div class="cpm-na">'+cpmEsc(r.description.slice(0,80))+'</div>':'')+'</td><td>'+cpmEsc(r.award||'')+'</td><td>'+cpmEsc(r.project||'')+'</td><td>'+cpmD(r.reward_date)+'</td>'
        +'<td>'+(r.image_path?'<a class="cpm-lk" onclick="s3OpenSigned(\''+cpmEsc(r.image_path)+'\')">View</a>':'')+'</td><td>'+(r.cert_path?'<a class="cpm-lk" onclick="s3OpenSigned(\''+cpmEsc(r.cert_path)+'\')">View</a>':'')+'</td><td>'+cpmSt(r.published?'Yes':'No')+'</td>'
        +'<td class="cpp-act"><button class="cpm-btn" onclick="cppReward(\''+r.id+'\')"><i class="fa-solid fa-pen"></i></button><button class="cpm-btn" onclick="cppRewardDel(\''+r.id+'\')"><i class="fa-regular fa-trash-can"></i></button></td></tr>').join('')
        :'<tr><td colspan="9" class="cpm-none">No rewards yet.</td></tr>')+'</tbody></table></div>'; }
  else { const isP=t==='project', M=CPP.media.filter(m=>isP?!!m.project:(!m.project&&(!CPP_MCP||String(m.partner_id)===CPP_MCP)));
    h+='<div class="cpm-bar">'+(isP?'':cppCpSel())+'<span class="cpm-sp"></span><button class="cpm-btn cpp-pub" onclick="cppUpload(\''+t+'\')"><i class="fa-solid fa-upload"></i> Upload</button></div>'
      +'<div class="cpp-grid">'+(M.length?M.map(m=>'<div class="cpp-tile"><div class="cpp-th" onclick="s3OpenSigned(\''+cpmEsc(m.path)+'\')"><i class="fa-regular '+(/pdf/.test(m.mime||'')?'fa-file-pdf':/video/.test(m.mime||'')?'fa-file-video':'fa-image')+'"></i></div>'
        +'<b>'+cpmEsc(m.title||'Untitled')+'</b><span class="cpm-na">'+cpmEsc(isP?m.project:((CPP.P[m.partner_id]||{}).name||''))+' · '+cpmEsc(({project_image:'Project image',gallery:'Gallery',document:'Document',invoice_doc:'Invoice document'})[m.kind]||m.kind)+' · '+Math.round((m.size_bytes||0)/1024)+' KB</span>'
        +'<div class="cpp-tb"><label class="cpp-chk"><input type="checkbox" '+(m.published?'checked':'')+' onchange="cppMediaPub(\''+m.id+'\',this.checked)"> Shown</label><button class="cpm-btn" title="Replace" onclick="cppReplace(\''+m.id+'\')"><i class="fa-solid fa-arrow-right-arrow-left"></i></button><button class="cpm-btn" title="Delete" onclick="cppMediaDel(\''+m.id+'\')"><i class="fa-regular fa-trash-can"></i></button></div></div>').join('')
        :'<div class="cpm-none" style="grid-column:1/-1">Nothing uploaded yet.</div>')+'</div>'
      +(isP?'':'<div class="cpm-na" style="margin-top:10px">CP documents are shown only in that CP\'s portal. Brokerage invoices come from JainE Invoice Processing (Bill Recording) by themselves - they are not uploaded here.</div>'); }
  return h;
}
function cppCpSel(){ return cpmSel('CPP_MCP=this.value;cppRedraw()',CPP.partners.map(p=>[String(p.id),p.name]),CPP_MCP,'All channel partners'); }
function cppPick(accept){ return new Promise(res=>{ const i=document.createElement('input'); i.type='file'; i.accept=accept||'image/*,application/pdf,video/mp4'; i.onchange=()=>res(i.files&&i.files[0]); i.click(); }); }
async function cppPut(file,folder){
  if(!file) return null; if(!CPP_OK.test(file.type||'')){ toast('Photos, PDFs or MP4 videos only','warn'); return null; } if(file.size>CPP_MAX){ toast('Up to 25 MB per file','warn'); return null; }
  toast('Uploading…','info'); const r=await uploadFileToS3('cp-portal/'+folder+'/'+s3Stamp()+'_'+s3SafeName(file.name),file); if(r.error){ toast(r.error.message,'err'); return null; } return r.data.path; }
window.cppUpload=async function(t){ const isP=t==='project'; let proj=null, pid=null, kind='document';
  if(isP){ const names=CPP.projects.map(p=>p.project); proj=prompt('Which project? ('+names.join(', ')+')',names[0]||''); if(!proj) return; proj=names.find(n=>n.toLowerCase()===proj.trim().toLowerCase()); if(!proj){ toast('Pick a project from the list','warn'); return; }
    kind=confirm('Is this the main project image? (OK = main image, Cancel = gallery)')?'project_image':'gallery'; }
  else { if(!CPP_MCP){ toast('Choose the channel partner first','warn'); return; } pid=Number(CPP_MCP); }
  const f=await cppPick(); if(!f) return; const path=await cppPut(f,isP?'projects':'cp/'+pid); if(!path) return;
  const title=(prompt('Title',f.name.replace(/\.\w+$/,''))||f.name).trim();
  const {data,error}=await sb.schema('cpm').from('cp_media').insert({kind:kind,project:proj,partner_id:pid,title:title,path:path,mime:f.type,size_bytes:f.size,created_by:state.email}).select('*').single();
  if(error){ toast(error.message,'err'); return; } CPP.media.unshift(data); toast('Uploaded','ok'); cppRedraw(); };
window.cppReplace=async function(id){ const m=CPP.media.find(x=>x.id===id); if(!m) return; const f=await cppPick(); if(!f) return; const path=await cppPut(f,m.project?'projects':'cp/'+m.partner_id); if(!path) return;
  const {error}=await sb.schema('cpm').from('cp_media').update({path:path,mime:f.type,size_bytes:f.size}).eq('id',id); if(error){ toast(error.message,'err'); return; } Object.assign(m,{path:path,mime:f.type,size_bytes:f.size}); toast('Replaced','ok'); cppRedraw(); };
window.cppMediaPub=async function(id,on){ const {error}=await sb.schema('cpm').from('cp_media').update({published:on}).eq('id',id); if(error){ toast(error.message,'err'); return; } const m=CPP.media.find(x=>x.id===id); if(m) m.published=on; };
window.cppMediaDel=async function(id){ if(!confirm('Delete this file from the portal?')) return;
  const {error}=await sb.schema('cpm').from('cp_media').update({deleted_at:new Date().toISOString(),deleted_by:state.email}).eq('id',id); if(error){ toast(error.message,'err'); return; }
  CPP.media=CPP.media.filter(x=>x.id!==id); toast('Deleted','ok'); cppRedraw(); };
/* rewards */
window.cppReward=function(id){ const r=id?CPP.rewards.find(x=>x.id===id):{partner_id:CPP_MCP?Number(CPP_MCP):'',published:true};
  window._cppRw=Object.assign({},r);
  openModal('<div class="modal-head"><h3><i class="fa-solid fa-trophy"></i> '+(id?'Edit':'Add')+' reward</h3><span class="x" onclick="closeModal()">&times;</span></div><div class="modal-body" style="width:min(94vw,560px)">'
    +'<label class="cpm-sl">Channel partner'+cpmSel('_cppRw.partner_id=Number(this.value)',CPP.partners.map(p=>[String(p.id),p.name]),r.partner_id,'Choose')+'</label>'
    +'<label class="cpm-sl">Reward name<input id="cppR1" value="'+cpmEsc(r.name||'')+'"></label><label class="cpm-sl">Award / Recognition<input id="cppR2" value="'+cpmEsc(r.award||'')+'" placeholder="e.g. Top CP - Q2 FY 2026-27"></label>'
    +'<div class="cpp-g2"><label class="cpm-sl">Project<input id="cppR3" value="'+cpmEsc(r.project||'')+'" list="cppPl"></label><label class="cpm-sl">Date<input id="cppR4" type="date" value="'+cpmEsc(r.reward_date||'')+'"></label></div>'
    +'<datalist id="cppPl">'+CPP.projects.map(p=>'<option>'+cpmEsc(p.project)+'</option>').join('')+'</datalist>'
    +'<label class="cpm-sl">Description<textarea id="cppR5" rows="3">'+cpmEsc(r.description||'')+'</textarea></label>'
    +'<div class="cpp-g2"><div class="cpm-sl">Image<div><button class="cpm-btn" onclick="cppRwFile(\'image_path\',this)">'+(r.image_path?'Replace image':'Upload image')+'</button></div></div><div class="cpm-sl">Certificate<div><button class="cpm-btn" onclick="cppRwFile(\'cert_path\',this)">'+(r.cert_path?'Replace certificate':'Upload certificate')+'</button></div></div></div>'
    +'<label class="cpp-chk"><input type="checkbox" id="cppR6" '+(r.published!==false?'checked':'')+'> Show in the CP\'s portal</label>'
    +'</div><div class="modal-foot"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="cppRewardSave()">Save</button></div>','md'); };
window.cppRwFile=async function(k,btn){ const f=await cppPick(k==='cert_path'?'image/*,application/pdf':'image/*'); if(!f) return; const p=await cppPut(f,'rewards'); if(!p) return; _cppRw[k]=p; btn.textContent='Uploaded ✓'; };
window.cppRewardSave=async function(){ const r=_cppRw, v=id=>(($(id)||{}).value||'').trim();
  if(!r.partner_id){ toast('Choose the channel partner','warn'); return; } if(!v('cppR1')){ toast('Enter the reward name','warn'); return; }
  const row={partner_id:r.partner_id,name:v('cppR1'),award:v('cppR2')||null,project:v('cppR3')||null,reward_date:v('cppR4')||null,description:v('cppR5')||null,image_path:r.image_path||null,cert_path:r.cert_path||null,published:$('cppR6').checked,updated_at:new Date().toISOString(),updated_by:state.email};
  const S=sb.schema('cpm'); const q=r.id?S.from('cp_rewards').update(row).eq('id',r.id).select('*').single():S.from('cp_rewards').insert(Object.assign(row,{created_by:state.email})).select('*').single();
  const {data,error}=await q; if(error){ toast(error.message,'err'); return; }
  CPP.rewards=CPP.rewards.filter(x=>x.id!==data.id); CPP.rewards.unshift(data); closeModal(); toast('Saved - the CP\'s portal shows it now','ok'); cppRedraw(); };
window.cppRewardDel=async function(id){ if(!confirm('Delete this reward from the CP\'s portal?')) return;
  const {error}=await sb.schema('cpm').from('cp_rewards').update({deleted_at:new Date().toISOString(),deleted_by:state.email}).eq('id',id); if(error){ toast(error.message,'err'); return; }
  CPP.rewards=CPP.rewards.filter(x=>x.id!==id); toast('Deleted','ok'); cppRedraw(); };

const CPP_CSS='<style>'
+'.cpp-sw{position:relative;display:inline-block;width:34px;height:19px;vertical-align:middle}.cpp-sw input{opacity:0;width:0;height:0}.cpp-sw span{position:absolute;inset:0;background:#cbd5e1;border-radius:999px;cursor:pointer;transition:.15s}'
+'.cpp-sw span:before{content:"";position:absolute;width:15px;height:15px;left:2px;top:2px;background:#fff;border-radius:50%;transition:.15s}.cpp-sw input:checked+span{background:#0f766e}.cpp-sw input:checked+span:before{transform:translateX(15px)}'
+'.cpp-link{font-family:ui-monospace,monospace;font-size:12px;color:var(--slate)}.cpp-act{white-space:nowrap}.cpp-act .cpm-btn{height:30px;width:32px;padding:0;justify-content:center;margin-right:4px}'
+'.cpp-warn{background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:10px 12px;font-size:12.5px;line-height:1.55;color:#78350f;margin-top:12px}.cpp-chk{display:flex;gap:8px;align-items:center;font-size:13px;margin:10px 0;cursor:pointer}'
+'.cpp-h4{margin:14px 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:.4px;color:#0f766e}.cpp-g2{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}.cpm-sl textarea{display:block;width:100%;border:1px solid var(--line);border-radius:8px;padding:8px 10px;margin-top:4px;font:inherit;font-size:13px;box-sizing:border-box;resize:vertical}'
+'.cpp-split{display:grid;grid-template-columns:260px 1fr;gap:16px;margin-top:14px;align-items:start}.cpp-list{background:#fff;border:1px solid var(--line);border-radius:12px;padding:8px;position:sticky;top:12px}'
+'.cpp-li{padding:9px 10px;border-radius:8px;cursor:pointer}.cpp-li:hover{background:#f8fafc}.cpp-li.on{background:#ecfdf5}.cpp-li b{display:block;font-size:13.5px}.cpp-li span{font-size:11.5px;color:var(--slate)}'
+'.cpp-ed{background:#fff;border:1px solid var(--line);border-radius:12px;padding:18px}.cpp-edh{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}.cpp-edh h3{margin:0;font-size:18px}'
+'.cpp-pub{background:#0f766e!important;color:#fff!important;border-color:#0f766e!important}.cpp-prev h2{margin:0 0 4px}.cpp-prev h4{margin:14px 0 6px;font-size:12px;text-transform:uppercase;color:#0f766e;letter-spacing:.4px}.cpp-prev ul{margin:0;padding-left:18px;line-height:1.7;font-size:13.5px}'
+'.cpp-subt{display:inline-flex;background:#f1f5f9;border-radius:10px;padding:3px;margin:14px 0 4px}.cpp-subt button{border:0;background:none;padding:7px 14px;border-radius:8px;font:inherit;font-size:13px;font-weight:600;color:var(--slate);cursor:pointer}.cpp-subt button.on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.08)}'
+'.cpp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}.cpp-tile{background:#fff;border:1px solid var(--line);border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:4px}'
+'.cpp-th{height:110px;border-radius:9px;background:#f1f5f9;display:flex;align-items:center;justify-content:center;font-size:30px;color:#94a3b8;cursor:pointer;margin-bottom:4px}.cpp-tile b{font-size:13px}.cpp-tb{display:flex;align-items:center;gap:6px;margin-top:4px}.cpp-tb .cpp-chk{margin:0 auto 0 0;font-size:12px}.cpp-tb .cpm-btn{height:28px;width:30px;padding:0;justify-content:center}'
+'.cpp-g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 12px}.cpp-lt td{vertical-align:middle}.cpp-lt input,.cpp-lt select{width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:7px;padding:6px 8px;font:inherit;font-size:13px;background:#fff}'
+'@media(max-width:820px){.cpp-g3{grid-template-columns:1fr}.cpp-split{grid-template-columns:1fr}.cpp-list{position:static}.cpp-g2{grid-template-columns:1fr}}'
+'</style>';
