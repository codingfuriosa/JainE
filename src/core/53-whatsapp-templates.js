/* =============================================================================================
   WHATSAPP TEMPLATES (module id 'wa_templates', 17 Nov 2026 - Ayush).
   Tab 1 TEMPLATES: the WhatsApp drip flow of each project, from the team's sheet "Lead Nurturing 2026
   (Drip Marketing) - All Projects" (sheets Gurukul, Dream World City, Dream Ananta - After Launch).
   One project at a time, little noise, little scrolling (layout notes at WAT_CSS). A click on a template
   shows the message the way WhatsApp draws it, with its template ID.
   The sheet is read once into assets/wa-templates/flows.json (+ img/) - to change a flow, change the
   sheet and re-read it (scratch genflows.js).
   Tab 2 DELIVERIES: camp.wa_* filled nightly by the edge function wa-deliveries-sync.
   Who sees it: everyone with Campaign Analytics ('campaigns'), plus a direct 'wa_templates' grant. The whole Sales and
   Pre Sales departments see the Templates tab only (27 Nov 2026, watTplOnly() in 06-nav.js).
   ============================================================================================= */
const WAT_TABS=['Templates','Deliveries','Knocking','Replies','Master Edit'];   // Master Edit: 8 Dec 2026 (watEditOk only)   // Replies: 25 Nov 2026   // Knocking: 17 Nov 2026
let WAT_DATA=null, WAT_PROJ=null, WAT_STAGE=0;
const WAT_STAGE_COL={'enquiry':'#2563eb','qualified':'#7c3aed','ov':'#d97706','site visit':'#059669','miss ov':'#dc2626'};
/* LAYOUT (17 Nov 2026, third version - Ayush: "clumsy ... much less noisy, easier to explore ... remove extra text",
   then "the Template Id is important, visible without clicking the row", "rows full width, on click just the Look
   opens along with the Id", "how it will look in WhatsApp, the Look container enlarges - no scroll inside it", and
   "in phone nothing is responsive"). Project = segmented switch; the lead's journey = one row of big stage boxes;
   the stage = full-width rows (day, kind, headline, template id); a click opens the WhatsApp look under the row. */
const WAT_CSS='<style>'
+'.wat-top{display:flex;align-items:center;gap:12px;margin:0 0 16px}'
+'.wat-seg-all{flex-wrap:nowrap;scrollbar-width:thin}.wat-seg-all button{flex:0 0 auto;white-space:nowrap}'   // all projects on one row, scrolled sideways (1 Dec 2026)
+'.wat-seg{display:inline-flex;background:#f1f5f9;border-radius:12px;padding:4px;gap:2px;max-width:100%;overflow-x:auto;scrollbar-width:none}'
+'.wat-seg::-webkit-scrollbar{display:none}'
+'.wat-seg button{border:0;background:transparent;border-radius:9px;padding:9px 18px;font-size:14px;font-weight:600;color:#475569;cursor:pointer;font-family:inherit;white-space:nowrap}'
+'.wat-seg button.on{background:#fff;color:#0f172a;box-shadow:0 1px 3px rgba(15,23,42,.12)}'
+'.wat-links{margin-left:auto;display:flex;gap:6px;flex-shrink:0}'
+'.wat-links a{width:36px;height:36px;border-radius:9px;border:1px solid var(--line);display:inline-flex;align-items:center;justify-content:center;color:#475569;background:#fff}'
+'.wat-journey{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:0 0 16px}'
+'.wat-step{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px 16px;cursor:pointer;text-align:left;font-family:inherit}'
+'.wat-step:hover{border-color:#94a3b8}'
+'.wat-step .nm{font-size:14px;font-weight:700;color:#0f172a;display:flex;align-items:center;gap:8px}'
+'.wat-step .nm i{width:10px;height:10px;border-radius:50%;display:inline-block}'
+'.wat-step .ct{font-size:26px;font-weight:700;color:#0f172a;margin-top:6px;line-height:1}'
+'.wat-step .ct small{font-size:12.5px;font-weight:500;color:var(--slate);margin-left:6px}'
+'.wat-step.on{border-width:2px;padding:13px 15px;box-shadow:0 4px 14px rgba(15,23,42,.08)}'
+'.wat-list{background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden}'
+'.wat-row{display:grid;grid-template-columns:62px 30px minmax(0,1fr) auto 18px;align-items:center;gap:12px;padding:12px 16px;border-top:1px solid #f1f5f9;cursor:pointer}'
+'.wat-list>.wat-row:first-child{border-top:0}'
+'.wat-row:hover{background:#f8fafc}.wat-row.on{background:#f0fdf4}'
+'.wat-row .d{font-size:12px;color:var(--slate);font-weight:600;white-space:nowrap}.wat-row .d b{font-size:16px;color:#0f172a;margin-left:3px}'
+'.wat-row .k{width:30px;height:30px;border-radius:8px;background:#f1f5f9;color:#475569;display:flex;align-items:center;justify-content:center;font-size:13px}'
+'.wat-row .t{font-size:13.5px;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
+'.wat-row .id{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;color:#334155;background:#f1f5f9;border-radius:6px;padding:3px 8px;white-space:nowrap;max-width:320px;overflow:hidden;text-overflow:ellipsis}'
+'.wat-row .id.none{background:transparent;color:#94a3b8;font-family:inherit}'
+'.wat-row .cv{color:#94a3b8;font-size:12px;transition:transform .15s}.wat-row.on .cv{transform:rotate(180deg)}'
+'.wat-row.skip .t{color:#94a3b8;text-decoration:line-through}'
+'.wat-open{border-top:1px solid #dcfce7;background:#f6fef9;padding:18px 16px;display:flex;gap:22px;flex-wrap:wrap;align-items:flex-start}'
+'.wat-look{background:#efeae2;border-radius:16px;padding:16px 14px;width:380px;max-width:100%;box-sizing:border-box}'
+'.wat-bub{background:#fff;border-radius:0 10px 10px 10px;box-shadow:0 1px 1px rgba(0,0,0,.1);overflow:hidden}'
+'.wat-bub .mm{padding:4px 4px 0}'
+'.wat-bub img,.wat-bub video{display:block;width:100%;height:auto;border-radius:7px;background:#000}'
+'.wat-pdf{display:flex;align-items:center;gap:10px;padding:12px;margin:4px;border-radius:7px;background:#f5f6f6;color:#0f172a;text-decoration:none;font-size:13px;font-weight:600;word-break:break-all}'
+'.wat-pdf i{font-size:24px;color:#dc2626;flex-shrink:0}'
+'.wat-txt{padding:9px 11px 4px;white-space:pre-wrap;font-size:14px;line-height:1.45;color:#111b21;word-break:break-word}'
+'.wat-tm{text-align:right;font-size:11px;color:#667781;padding:0 10px 6px}'
+'.wat-btn{border-top:1px solid #f0f2f5;padding:10px;text-align:center;color:#027eb5;font-size:14px;font-weight:500}'
+'.wat-btn i{margin-right:6px;font-size:12px}'
+'.wat-det{flex:1;min-width:220px;font-size:13px}'
+'.wat-det .lbl{font-size:11px;font-weight:600;color:var(--slate);text-transform:uppercase;letter-spacing:.04em;margin:0 0 4px}'
+'.wat-det .big{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:15px;font-weight:600;color:#0f172a;display:flex;align-items:center;gap:8px;word-break:break-all;margin-bottom:16px}'
+'.wat-det .big button{border:1px solid var(--line);background:#fff;border-radius:7px;padding:4px 8px;cursor:pointer;color:#475569;flex-shrink:0}'
+'.wat-det .kv{display:grid;grid-template-columns:90px 1fr;gap:7px 10px}.wat-det .kv>div:nth-child(odd){color:var(--slate)}'
+'.wat-todo{padding:12px 16px;border-top:1px dashed var(--line);background:#fafafa;font-size:12.5px;color:var(--slate)}'
+'.wat-todo div{padding:3px 0}'
+'.wat-wel{margin-bottom:12px}'
+'@media(max-width:720px){'
+'.wat-top{flex-wrap:wrap}.wat-links{margin-left:0}'
+'.wat-journey{display:flex;overflow-x:auto;scrollbar-width:none;gap:8px}.wat-journey::-webkit-scrollbar{display:none}'
+'.wat-step{flex:0 0 auto;min-width:118px;padding:10px 12px}.wat-step.on{padding:9px 11px}.wat-step .ct{font-size:21px}'
+'.wat-row{grid-template-columns:50px minmax(0,1fr) 16px;grid-template-areas:"d t cv" "d id cv";gap:3px 10px;padding:11px 12px}'
+'.wat-row .d{grid-area:d}.wat-row .k{display:none}.wat-row .t{grid-area:t;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}'
+'.wat-row .id{grid-area:id;justify-self:start;max-width:100%;font-size:11px}.wat-row .cv{grid-area:cv}'
+'.wat-open{padding:14px 10px}.wat-look{width:100%}'
+'}'
+'</style>';

/* 18 Nov 2026 (Ayush: "Templates does not load", "after Templates or Knocking I can't open Deliveries"): a failed read of the
   sheet used to be remembered as an empty sheet - Templates then showed nothing for the rest of the visit and Deliveries
   broke on the missing project list. Now a failure is not kept (the next visit to the tab tries again, twice), and the
   page says what went wrong. Opened as a file (file:///...) the browser blocks the read - JainE must be opened at
   http://localhost:8080 (or the live site). */
let WAT_ERR=null;
async function watLoad(){
  WAT_ERR=null;
  if(location.protocol==='file:'){ WAT_ERR='file'; return; }
  for(let tries=0;tries<2&&!WAT_DATA;tries++){
    try{ const r=await fetch('assets/wa-templates/flows.json?v=3',{cache:'no-cache'}); if(!r.ok) throw new Error('HTTP '+r.status);
      const d=await r.json(); if(d&&Array.isArray(d.projects)&&d.projects.length) WAT_DATA=d; else throw new Error('empty'); }
    catch(e){ WAT_ERR=String((e&&e.message)||e); }
  }
  if(WAT_DATA){ WAT_ERR=null; if(!WAT_PROJ) WAT_PROJ=WAT_DATA.projects[0].key; }
}
function watErrBox(){ return '<div class="card card-pad" style="color:#b91c1c;font-size:13.5px"><i class="fa-solid fa-triangle-exclamation"></i> '
  +(WAT_ERR==='file'?'This page was opened as a file, so the browser blocks its data. Open JainE at <b>http://localhost:8080/wa_templates.html</b> instead.'
    :'The templates sheet could not be read ('+esc(WAT_ERR||'unknown')+'). <a href="javascript:void(0)" onclick="WAT_DATA=null;renderPage()">Try again</a>')+'</div>'; }
function watKind(t){ t=String(t||'').toLowerCase();
  if(/video/.test(t)) return ['fa-solid fa-video','Video'];
  if(/pdf/.test(t)) return ['fa-regular fa-file-pdf','PDF'];
  if(/image/.test(t)) return ['fa-regular fa-image','Image'];
  if(/text/.test(t)) return ['fa-regular fa-message','Text'];
  return ['fa-regular fa-circle','']; }
// A short title for the card: the message's first real line (not "Dear {{Customer Name}},"), else the template name
function watTitle(s){
  const lines=String(s.text||'').split('\n').map(function(l){ return l.trim().replace(/^[^A-Za-z{]*watch\s+(the\s+)?video[^A-Za-z]*(to\s+see\s+)?/i,'').replace(/^https?:\/\/\S+\s*/,'').trim(); }).filter(function(l){ const w=l.replace(/[^A-Za-z ]/g,'').trim();
    return w&&!/^(dear|hi|hello|hey)\b/i.test(w)&&!/^\{\{?[^}]*\}?\}?,?$/.test(l)&&!(w===w.toUpperCase()&&w.length<30)&&!/^CTA\b/i.test(w); });   // not the greeting, not a "WATCH VIDEO 👆" banner
  let t=(lines[0]||'').replace(/\*+/g,'').replace(/\s+/g,' ');
  if(!t&&s.name) t=s.name.replace(/_/g,' ');
  if(!t&&s.note) t=s.note.replace(/[{}]/g,'').replace(/\b(creative|video|image)?\s*to\s+(make|create)\s*:?/ig,'$1').replace(/\s+/g,' ').replace(/^[\s:]+/,'').trim();
  t=t||'(no text yet)';
  return t.charAt(0).toUpperCase()+t.slice(1); }
function watButtons(s){ const m=String(s.text||'').match(/CTA\s*[-–—:]+\s*(.+)$/im); return m?m[1].trim():''; }
function watIsPlan(s){ return !s.name&&!s.text; }
function watIsSkip(s){ return /^skip$/i.test(String(s.status||'')); }

function watProj(){ const P=WAT_DATA.projects; return P.filter(function(x){ return x.key===WAT_PROJ; })[0]||P[0]; }   // a Meta-only project (m_*) falls back to the first flow outside Templates
// the message without its "CTA - ..." line (those become the buttons under the bubble)
function watBody(s){ return String(s.text||'').replace(/\n?\s*CTA\s*[-–—:]+.*$/im,'').trim(); }
function watBtnList(s){ const b=watButtons(s); if(!b) return []; return b.replace(/[👇👆.\s]+$/u,'').split(/\s*(?:&|,|\band\b)\s*/i).map(function(x){ return x.trim(); }).filter(Boolean); }
// the picture / video / PDF exactly where WhatsApp puts it: inside the bubble, above the text
/* TWO LINKS IN ONE CELL (5 Dec 2026, Ayush: "the Meta Templates that goes with Media does not load in Laptop"): 41 Attachments
   cells of the drip sheet hold two links on separate lines (the EU copy and the newer India copy). Used as one address the
   browser got a broken link and showed nothing. Now each link is its own address: the newest (last) first, the others as
   fall-backs (<source> for videos, onerror for pictures). */
function watLinks(v){ return String(v||'').split(/\s+/).filter(function(x){ return /^https?:\/\//i.test(x); }); }
/* THE PICTURE FROM META (31 Dec 2026: "many template images do not load"). Ananta's and Exotica's rows have no link in the sheet's
   Attachments column, the Meta-only projects (Dream Valley, Eco City, One, Diamond) never had theirs read, and a link in the sheet can
   be dead. Meta keeps each approved template's own picture / video / PDF (camp.wa_templates, refreshed by the sync). It is used
   where the sheet gives none, and as the last fall-back where the sheet's link fails. WAT_MM: template name -> [{acc,fmt,url}]. */
let WAT_MM=null, WAT_MM_P=null;
function watHead(c){ const u=c&&c.type==='HEADER'&&c.example&&c.example.header_handle&&c.example.header_handle[0];
  return u&&/^https:\/\//i.test(u)?{fmt:String(c.format||'').toUpperCase(),url:u}:null; }
function watMMLoad(){ if(WAT_MM) return Promise.resolve();
  if(!WAT_MM_P) WAT_MM_P=(async function(){ const C=sb.schema('camp');
    const got=await Promise.all([C.from('wa_accounts').select('id,name'),C.from('wa_templates').select('waba_id,name,status,components').eq('status','APPROVED').order('id').range(0,999)]);
    if(got[0].error||got[1].error) return;   // no access or a failed read: the page stays as the sheet has it, asked again next time
    const acc={}, m={}; (got[0].data||[]).forEach(function(a){ acc[a.id]=a.name; });
    (got[1].data||[]).forEach(function(t){ const h=(t.components||[]).map(watHead).filter(Boolean)[0]; if(h) (m[t.name]=m[t.name]||[]).push({acc:acc[t.waba_id]||'',fmt:h.fmt,url:h.url}); });
    WAT_MM=m; })().catch(function(){}).finally(function(){ WAT_MM_P=null; });
  return WAT_MM_P; }
function watMM(s,label){ if(s.mm) return s.mm; const L=(WAT_MM&&s.name&&Object.prototype.hasOwnProperty.call(WAT_MM,s.name)&&WAT_MM[s.name])||[];
  const pn=function(x){ return String(x||'').toLowerCase().replace(/dream|by jain group/g,'').replace(/[^a-z0-9]/g,''); };
  return L.filter(function(x){ return pn(x.acc)===pn(label); })[0]||null; }   // the project's own number only: another project's copy may carry another picture
function watMedia(s,label){
  const mm=watMM(s,label);
  let L=watLinks(s.attach).reverse();
  if(!L.length) L=(s.preview||[]).filter(function(x){ return x&&!/^assets\//.test(x); }).flatMap(watLinks);
  const u=L[0];
  if(!u){ if(!mm) return '';
    if(mm.fmt==='VIDEO') return '<div class="mm"><video controls preload="metadata" playsinline src="'+esc(mm.url)+'#t=0.5"></video></div>';
    if(mm.fmt==='DOCUMENT') return '<a class="wat-pdf" href="'+esc(mm.url)+'" target="_blank" rel="noopener"><i class="fa-solid fa-file-pdf"></i>Open the PDF</a>';
    return mm.fmt==='IMAGE'?'<div class="mm"><img src="'+esc(mm.url)+'" alt="" loading="lazy"></div>':''; }
  if(/\.(mp4|mov|webm)(\?|$)/i.test(u)) return '<div class="mm"><video controls preload="metadata" playsinline>'+L.filter(function(x){ return /\.(mp4|mov|webm)(\?|$)/i.test(x); }).map(function(x){ return '<source src="'+esc(x)+'#t=0.5">'; }).join('')+(mm&&mm.fmt==='VIDEO'?'<source src="'+esc(mm.url)+'#t=0.5">':'')+'</video></div>';
  if(/\.pdf(\?|$)/i.test(u)) return '<a class="wat-pdf" href="'+esc(u)+'" target="_blank" rel="noopener"><i class="fa-solid fa-file-pdf"></i>'+esc(decodeURIComponent(u.split('/').pop().replace(/\+/g,' ')))+'</a>';
  const rest=L.slice(1).filter(function(x){ return /\.(jpe?g|png|webp|gif)(\?|$)/i.test(x); }).concat(mm&&mm.fmt==='IMAGE'?[mm.url]:[]);
  return '<div class="mm"><img src="'+esc(u)+'" alt="" loading="lazy"'+(rest.length?' data-alt="'+esc(rest.join(' '))+'" onerror="var a=(this.dataset.alt||\'\').split(\' \').filter(Boolean);if(a.length){this.dataset.alt=a.slice(1).join(\' \');this.src=a[0];}"':'')+'></div>'; }
function watLook(s,label){
  return '<div class="wat-look"><div class="wat-bub">'+watMedia(s,label)
    +'<div class="wat-txt">'+(watBody(s)?esc(watBody(s)):'<i style="color:#8696a0">No message written yet</i>')+'</div><div class="wat-tm">10:30</div>'
    +watBtnList(s).map(function(b){ return '<div class="wat-btn"><i class="fa-solid fa-reply"></i>'+esc(b)+'</div>'; }).join('')+'</div></div>'; }
function watDetail(st,s){
  const k=watKind(s.type);
  return '<div class="wat-det"><div class="lbl">Template ID</div><div class="big">'+(s.name?esc(s.name)+'<button title="Copy" onclick="event.stopPropagation();watCopy(\''+esc(s.name)+'\')"><i class="fa-regular fa-copy"></i></button>':'<span style="color:#94a3b8;font-family:inherit;font-weight:500">Not given in the sheet</span>')+'</div>'
    +'<div class="kv"><div>Stage</div><div>'+esc(st.name)+'</div><div>Sent on</div><div>'+(s.day==null?'-':'Day '+s.day)+'</div>'
    +'<div>Kind</div><div>'+esc(k[1]||'-')+'</div>'+(s.status?'<div>Status</div><div>'+esc(s.status)+'</div>':'')+'</div></div>'; }
window.watCopy=function(t){ try{ navigator.clipboard.writeText(t); toast('Copied','ok'); }catch(_e){} };

/* ALL PROJECTS (1 Dec 2026, Ayush: "In Templates ... data of all Projects not only the 3"). The drip sheet has flows for
   Dream Gurukul, Dream World City, Dream Ananta and (added 1 Dec) Dream Exotica. The other projects have no drip plan in the
   sheet, so for them the tab lists every APPROVED template on the project's own WhatsApp number at Meta (camp.wa_templates,
   read nightly), newest knocking questions last; a click opens the same WhatsApp look. Hotels / group numbers (Jain Group,
   Holiday Inn, Golpo, Durbaar) are not projects and are left out. */
const WAT_META_PROJ=[['m_valley','Dream Valley'],['m_ecocity','Dream Eco City'],['m_one','Dream One'],['m_diamond','Dream Diamond'],['m_diamond_old','Dream Diamond Bungalow (Old)']];
const WAT_META={};   // account name -> {rows} | {err}
function watMetaLoad(label){
  if(WAT_META[label]) return; WAT_META[label]={loading:true};
  const C=sb.schema('camp');
  C.from('wa_accounts').select('id,name').eq('name',label).then(function(a){
    const acc=(a.data||[])[0]; if(a.error||!acc){ WAT_META[label]={err:a.error?a.error.message:'not found'}; if(PAGE==='wa_templates') renderPage(); return; }
    return C.from('wa_templates').select('id,name,category,status,components').eq('waba_id',acc.id).eq('status','APPROVED').order('name').then(function(t){
      WAT_META[label]=t.error?{err:t.error.message}:{rows:t.data||[]}; if(PAGE==='wa_templates') renderPage(); });
  }).catch(function(e){ WAT_META[label]={err:String((e&&e.message)||e)}; if(PAGE==='wa_templates') renderPage(); });
}
function watMetaStep(t){
  const C=t.components||[], g=function(k){ return C.filter(function(x){ return x.type===k; })[0]||null; };
  const body=(g('BODY')||{}).text||'', head=g('HEADER'), btns=((g('BUTTONS')||{}).buttons||[]).map(function(b){ return b.text; });
  const fmt=head?String(head.format||'').toLowerCase():'text';
  return {text:body+(btns.length?'\nCTA - '+btns.join(' & '):''), name:t.name, day:null, status:'', type:fmt==='document'?'pdf':fmt, attach:'', mm:watHead(head)};
}
function watMetaView(label,P){
  const sw=watProjSwitch(P,label);
  const M=WAT_META[label]; if(!M||M.loading){ watMetaLoad(label); return sw+'<div class="loader"><div class="spin"></div></div>'; }
  if(M.err) return sw+'<div class="card card-pad" style="color:var(--slate)">Templates for '+esc(label)+' could not be read'+(/permission|denied/i.test(M.err)?' - your access to them starts tonight.':': '+esc(M.err))+'</div>';
  const rows=M.rows.slice().sort(function(a,b){ return (/^ask_question/i.test(a.name)?1:0)-(/^ask_question/i.test(b.name)?1:0)||a.name.localeCompare(b.name); });
  window._watRows=[];
  const groups=[['Templates',rows.filter(function(t){ return !/^ask_question/i.test(t.name); })],['Knocking questions',rows.filter(function(t){ return /^ask_question/i.test(t.name); })]];
  let h=sw+'<div class="mon-note" style="font-size:12.5px;color:var(--slate);margin:0 0 10px">No drip plan in the sheet for '+esc(label)+' - these are all '+rows.length+' approved templates on its WhatsApp number at Meta.</div>';
  groups.forEach(function(g){ if(!g[1].length) return;
    let r=''; g[1].forEach(function(t){ const s2=watMetaStep(t), k=watKind(s2.type), i=window._watRows.push({p:{label:label},st:{name:(t.category||'').charAt(0)+String(t.category||'').slice(1).toLowerCase()},s:s2})-1;
      r+='<div class="wat-row" onclick="watPop('+i+')"><div class="d"></div><div class="k" title="'+esc(k[1])+'"><i class="'+k[0]+'"></i></div><div class="t">'+esc(watTitle(s2))+'</div><div class="id">'+esc(t.name)+'</div><i class="fa-solid fa-chevron-right cv"></i></div>'; });
    h+='<div style="font-weight:700;font-size:13px;margin:12px 2px 6px">'+esc(g[0])+' <span style="color:var(--slate);font-weight:500">('+g[1].length+')</span></div><div class="wat-list">'+r+'</div>'; });
  return h;
}
function watProjSwitch(P,cur){
  return '<div class="wat-top"><div class="wat-seg wat-seg-all">'+P.map(function(x){ return '<button class="'+(x.key===cur||x.label===cur?'on':'')+'" onclick="watPick(\''+x.key+'\')">'+esc(x.label)+'</button>'; }).join('')
    +WAT_META_PROJ.map(function(x){ return '<button class="'+(x[1]===cur?'on':'')+'" onclick="watPick(\''+x[0]+'\')">'+esc(x[1])+'</button>'; }).join('')+'</div></div>'; }
function watTemplates(){
  const P=WAT_DATA.projects;
  const mp=WAT_META_PROJ.filter(function(x){ return x[0]===WAT_PROJ; })[0]; if(mp) return watMetaView(mp[1],P);
  const p=watProj();
  if(!p) return '<div class="card card-pad" style="color:var(--slate)">The template sheet could not be read.</div>';
  if(WAT_STAGE>=p.stages.length) WAT_STAGE=0;
  const real=function(st){ return st.steps.filter(function(t){ return !watIsPlan(t); }); };
  let h=watProjSwitch(P,p.key);
  h+='<div class="wat-journey">'+p.stages.map(function(st,i){
    const c=WAT_STAGE_COL[st.name.toLowerCase()]||'#64748b', on=i===WAT_STAGE;
    return '<button class="wat-step'+(on?' on':'')+'" style="'+(on?'border-color:'+c:'')+'" onclick="watStage('+i+')"><div class="nm"><i style="background:'+c+'"></i>'+esc(st.name)+'</div>'
      +'<div class="ct">'+real(st).length+'<small>templates</small></div></button>'; }).join('')+'</div>';
  const st=p.stages[WAT_STAGE];
  window._watRows=[];
  const row=function(key,s,title){ const k=watKind(s.type), i=window._watRows.push({p:p,st:st,s:s,title:title})-1;
    return '<div class="wat-row'+(watIsSkip(s)?' skip':'')+'" onclick="watPop('+i+')">'
      +'<div class="d">'+(s.day==null?'':'Day<b>'+s.day+'</b>')+'</div><div class="k" title="'+esc(k[1])+'"><i class="'+k[0]+'"></i></div>'
      +'<div class="t">'+esc(title||watTitle(s))+'</div>'
      +(s.name?'<div class="id">'+esc(s.name)+'</div>':'<div class="id none">'+(watIsSkip(s)?'Skipped':'No ID')+'</div>')
      +'<i class="fa-solid fa-chevron-right cv"></i></div>'; };
  let rows='';
  if(p.welcome&&WAT_STAGE===0) p.welcome.options.forEach(function(o,i){ rows+=row('w'+i,{text:o.text,day:null,type:'text',name:''},p.welcome.title+' · '+o.name.replace(/^Option\s*\d+\s*:\s*/i,'')); });
  st.steps.forEach(function(s,i){ if(!watIsPlan(s)) rows+=row('s'+i,s); });
  const todo=st.steps.filter(watIsPlan);
  if(todo.length) rows+='<div class="wat-todo"><b style="color:#475569">Still to make</b>'+todo.map(function(s){ return '<div>· '+esc(watTitle(s))+'</div>'; }).join('')+'</div>';
  return h+'<div class="wat-list">'+(rows||'<div style="padding:16px;color:var(--slate)">No templates in this stage.</div>')+'</div>';
}
window.watPick=function(k){ WAT_PROJ=k; WAT_STAGE=0; WAD_STAGE=-1; renderPage(); };
window.watStage=function(i){ WAT_STAGE=i; renderPage(); };

// Sales / Pre Sales without Campaign Analytics: the Templates tab alone, no tab strip, nothing else loaded
async function watTplOnlyView(v){
  const head=WAT_CSS+mHead('fa-comments','#16a34a','WhatsApp Templates');
  if(!WAT_DATA){ v.innerHTML=head+'<div class="loader"><div class="spin"></div></div>'; await watLoad(); if(PAGE!=='wa_templates') return; }
  v.innerHTML=head+(WAT_DATA?watTemplates():watErrBox());
}
VIEWS.wa_templates=async function(v,seg){
  setCrumb(['Growth & Strategy','WhatsApp Templates']);
  if(typeof watTplOnly==='function'&&watTplOnly()) return watTplOnlyView(v);
  if(String(seg[0])==='4') return watMaster(v,seg);   // Master Edit (8 Dec 2026)
  const ti=mTab(seg,WAT_TABS.length);
  const head=WAT_CSS+mHead('fa-comments','#16a34a','WhatsApp Templates'), load=head+mTabs('wa_templates',watTabs(),ti)+'<div class="loader"><div class="spin"></div></div>';
  try{
    if(!WAT_DATA){ v.innerHTML=load; await watLoad(); if(PAGE!=='wa_templates') return; }
    // Templates and Deliveries need the sheet; Knocking does not
    if(!WAT_DATA&&ti<2){ v.innerHTML=head+mTabs('wa_templates',watTabs(),ti)+watErrBox(); return; }
    if(ti>0){
      if(!WAD){ v.innerHTML=load; await wadPrep(); if(PAGE!=='wa_templates') return; }
      const acc=ti===1?wadAccOf(wadProj()):ti===3?warAcc():((WAD.acc||[]).filter(function(a){ return /ananta/i.test(a.name); })[0]||null);
      if(acc&&!WAD.byAcc[acc.id]){ v.innerHTML=load; await wadLoadAcc(acc.id); if(PAGE!=='wa_templates') return; }
    }
    const body=ti===0?watTemplates():ti===1?watDeliveries():ti===3?watReplies():watKnocking();
    v.innerHTML=head+mTabs('wa_templates',watTabs(),ti)+body;
    if(ti===1) wadDrawChart();
    // while Templates or Knocking is open, Deliveries' figures load in the background, so the tab opens at once
    if(ti!==1&&WAT_DATA) setTimeout(function(){ wadPrep().then(function(){ const a=wadAccFor(watProj().label); if(a) return wadLoadAcc(a.id); }).catch(function(){}); },300);
  }catch(e){
    v.innerHTML=head+mTabs('wa_templates',watTabs(),ti)+'<div class="card card-pad" style="color:#b91c1c;font-size:13.5px"><i class="fa-solid fa-triangle-exclamation"></i> This tab could not be shown: '+esc(String((e&&e.message)||e))+'. <a href="javascript:void(0)" onclick="WAD=null;renderPage()">Try again</a></div>';
    try{ console.error('wa_templates',e); }catch(_e){}
  }
};
// one shared load of the account list, however many tabs ask for it at once
let WAD_P=null;
function wadPrep(){ if(WAD) return Promise.resolve(); if(!WAD_P) WAD_P=wadLoad().finally(function(){ WAD_P=null; }); return WAD_P; }

/* THE POPUP (17 Nov 2026, Ayush, second version: "like the one before when it was on the right - the green top with
   the project name, status and then its level, then the look, and in the bottom left the Id - the bigger the better").
   A WhatsApp chat as large as the screen allows: green bar (project, status, number / stage and day), the message in its
   bubble with its picture, video or PDF and its reply buttons, and the template ID under it on the left. The whole popup
   grows with the message - nothing scrolls inside it. On Deliveries its figures follow under the chat. */
window.watPop=function(i){
  const o=(window._watRows||[])[i]; if(!o) return;
  const p=o.p, st=o.st, s=o.s, mt=(o.meta&&o.meta[0])||null;
  // the WhatsApp number of the account this template lives in (Meta's copy of it)
  const accs=(((typeof WAD!=='undefined'&&WAD&&WAD.acc)||(typeof KN!=='undefined'&&KN&&KN.acc))||[]).filter(function(a){ return mt?a.id===mt.waba_id:false; });
  const nums=[]; accs.forEach(function(a){ (a.phones||[]).forEach(function(ph){ if(ph.display_phone_number) nums.push(ph.display_phone_number); }); });
  const cap=function(x){ x=String(x||''); return x.charAt(0).toUpperCase()+x.slice(1).toLowerCase(); };
  const status=[s.status?cap(s.status):'', mt&&mt.status?'Meta '+cap(mt.status):''].filter(Boolean).join(' · ');
  const col=WAT_STAGE_COL[String(st.name||'').toLowerCase()]||'#25d366';
  let stats='';
  if(o.m){ const m=o.m, c=function(l,v,pc,cl){ return '<div class="wpp-s"><div style="color:'+cl+'">'+l+'</div><b>'+v+'</b><small>'+(pc||'&nbsp;')+'</small></div>'; };
    stats='<div class="wpp-foot"><div class="wpp-lbl">'+esc(fmtDate(o.range.s))+(o.range.s!==o.range.e?' – '+esc(fmtDate(o.range.e)):'')+'</div><div class="wpp-stats">'
      +c('Sent',wadN(m.sent),'','#64748b')+c('Delivered',wadN(m.delivered),wadPct(m.delivered,m.sent),'#2563eb')+c('Read',wadN(m.read),wadPct(m.read,m.delivered),'#16a34a')
      +c('Clicked',wadN(m.clicked),wadPct(m.clicked,m.read),'#7c3aed')+c('Replied',WAD_REP&&m.replied!=null?wadN(m.replied):'NA',WAD_REP&&m.replied!=null?wadPct(m.replied,m.read):'','#0891b2')+c(o.failLabel||'Failed',o.tracksFail?wadN(m.failed):'NA',o.failLabel?wadPct(m.failed,m.sent):'','#dc2626')+'</div>'
      +(o.btns&&o.btns.length?'<div class="wpp-lbl" style="margin-top:14px">Button clicks</div><div class="kn-b" style="display:flex;flex-wrap:wrap;gap:6px">'+o.btns.map(function(b){ return /PHONE/i.test(b.type)?'<span style="border:1px solid var(--line);background:#f8fafc;color:#94a3b8;border-radius:999px;padding:4px 11px;font-size:12.5px">'+esc(b.text)+' · not counted by Meta</span>':'<span style="border:1px solid #bfdbfe;background:#eff6ff;color:#1d4ed8;border-radius:999px;padding:4px 11px;font-size:12.5px;font-weight:600">'+esc(b.text)+' · '+wadN((o.btnCount||{})[b.text]||0)+'</span>'; }).join('')+'</div>':'')
      +(Object.keys(m.reasons).length?'<div class="wpp-lbl" style="margin-top:14px">Why it failed</div>'+Object.keys(m.reasons).sort(function(a,b){ return m.reasons[b]-m.reasons[a]; }).map(function(w){ return '<div class="wpp-r"><span>'+esc(w)+'</span><b>'+m.reasons[w]+'</b></div>'; }).join(''):'')+'</div>'; }
  openModal('<style>'
    +'.overlay:has(.wpp-m){overflow:hidden;align-items:center;padding:12px}'
    +'.modal.wpp-m{max-width:min(720px,96vw)!important;width:min(720px,96vw)!important;max-height:none;overflow:hidden;border-radius:20px;margin:auto}'
    +'.wpph{background:#075e54;color:#fff;padding:16px 18px;display:flex;align-items:center;gap:13px}'
    +'.wpph .av{width:46px;height:46px;border-radius:50%;background:#25d366;display:flex;align-items:center;justify-content:center;font-size:26px;flex-shrink:0}'
    +'.wpph .nm{font-size:18px;font-weight:700;line-height:1.2}.wpph .su{font-size:13px;opacity:.85;margin-top:3px}'
    +'.wpph .lv{margin-left:auto;text-align:right;flex-shrink:0}.wpph .lv b{display:inline-block;background:rgba(255,255,255,.16);border-left:4px solid '+col+';border-radius:8px;padding:6px 11px;font-size:14px;font-weight:700;white-space:nowrap}'
    +'.wpph .x{font-size:28px;line-height:1;cursor:pointer;opacity:.85;margin-left:4px;flex-shrink:0}.wpph .x:hover{opacity:1}'
    +'.wppc{background:#efeae2;padding:24px 22px 16px}'
    +'.wppc .wat-look{background:transparent;padding:0;width:100%;border-radius:0}'
    +'.wppc .wat-bub{border-radius:0 14px 14px 14px;box-shadow:0 1px 2px rgba(0,0,0,.13)}'
    +'.wppc .wat-bub .mm{padding:5px 5px 0}.wppc .wat-bub img,.wppc .wat-bub video{border-radius:10px}'
    +'.wppc .wat-txt{font-size:16px;line-height:1.5;padding:12px 14px 4px}.wppc .wat-tm{font-size:12px}.wppc .wat-btn{font-size:16px;padding:13px}'
    +'.wppid{display:flex;align-items:center;gap:8px;margin-top:14px;flex-wrap:wrap}'
    +'.wppid code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:15px;font-weight:700;color:#111b21;background:rgba(255,255,255,.75);border-radius:8px;padding:6px 10px;word-break:break-all}'
    +'.wppid button{border:0;background:rgba(255,255,255,.75);border-radius:8px;padding:7px 10px;cursor:pointer;color:#54656f}'
    +'.wppid .no{color:#667781;font-size:13px}'
    +'.wpp-foot{padding:16px 20px 20px;background:#fff}'
    +'.wpp-lbl{font-size:11px;font-weight:600;color:var(--slate);text-transform:uppercase;letter-spacing:.05em;margin:0 0 8px}'
    +'.wpp-stats{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}'
    +'.wpp-s{background:#f8fafc;border:1px solid var(--line);border-radius:10px;padding:9px 10px;font-size:11.5px;font-weight:600}.wpp-s b{display:block;font-size:18px;color:#0f172a;margin-top:2px}.wpp-s small{color:var(--slate);font-weight:500}'
    +'.wpp-r{display:flex;justify-content:space-between;gap:10px;padding:7px 0;border-top:1px solid #f1f5f9;font-size:13.5px}'
    +'@media(max-width:600px){.wpph{padding:13px 14px;gap:10px}.wpph .av{width:38px;height:38px;font-size:21px}.wpph .nm{font-size:16px}.wpph .lv b{font-size:12.5px;padding:5px 8px}'
    +'.wppc{padding:16px 12px 12px}.wpp-stats{grid-template-columns:repeat(3,minmax(0,1fr))}}'
    +'</style>'
    +'<div class="wpph"><div class="av"><i class="fa-brands fa-whatsapp"></i></div>'
    +'<div style="min-width:0"><div class="nm">'+esc(p.label)+'</div><div class="su">'+esc([status,nums.join(', ')].filter(Boolean).join(' · ')||'Template')+'</div></div>'
    +'<div class="lv"><b>'+esc(st.name)+(s.day!=null?' · Day '+s.day:'')+'</b></div><span class="x" onclick="closeModal()" title="Close">&times;</span></div>'
    +'<div class="wppc">'+watLook(s,p.label)
    +'<div class="wppid">'+(s.name?'<code>'+esc(s.name)+'</code><button title="Copy the template ID" onclick="watCopy(\''+esc(s.name)+'\')"><i class="fa-regular fa-copy"></i></button>':'<span class="no">No template ID in the sheet</span>')+'</div></div>'
    +stats,'wpp-m');
  const fit=function(){ watFit();
    document.querySelectorAll('.modal.wpp-m .wat-bub img,.modal.wpp-m .wat-bub video').forEach(function(x){ x.addEventListener(x.tagName==='IMG'?'load':'loadedmetadata',watFit); }); };
  fit();
  // Meta's pictures not read yet: read them now, and put this one in once they are here
  if(s.name&&!s.mm&&!WAT_MM){ const host=document.querySelector('.modal.wpp-m .wat-look');
    watMMLoad().then(function(){ if(host&&document.body.contains(host)&&watMM(s,p.label)){ host.outerHTML=watLook(s,p.label); fit(); } }); }
};
/* NO SCROLL, AS BIG AS IT FITS (17 Nov 2026, Ayush: "the WhatsApp popup should not have scroll at all - the biggest it can get,
   not so big it becomes scrollable"). The popup is drawn at its full size (up to 720 px wide); if it is taller than the
   window, the picture / video is made shorter first (never below 200 px, shown whole), and if it still does not fit, the
   whole popup is scaled down to the window. Done again when the picture arrives and when the window changes size. */
function watFit(){
  const m=document.querySelector('.modal.wpp-m'); if(!m) return;
  m.style.zoom='';
  const med=m.querySelectorAll('.wat-bub img,.wat-bub video');
  med.forEach(function(x){ x.style.maxHeight=''; });
  const avail=window.innerHeight-24;
  let over=m.scrollHeight-avail;
  if(over>0&&med.length){ const h=med[0].getBoundingClientRect().height;
    med.forEach(function(x){ x.style.maxHeight=Math.max(200,h-over)+'px'; x.style.objectFit='contain'; x.style.background='#f0f2f5'; }); }
  over=m.scrollHeight-avail;
  if(over>0) m.style.zoom=String(Math.max(0.4,avail/m.scrollHeight));
}
if(!window._watFitWired){ window._watFitWired=true; window.addEventListener('resize',function(){ watFit(); }); }

/* ---------------- DELIVERIES + KNOCKING (17-18 Nov 2026) ----------------
   18 Nov 2026, Ayush: Deliveries "takes too much time to open"; "why is Failed NA"; range buttons Yesterday / Last 7 / 14 /
   30 days / Custom, no loose date picker, Custom opens a calendar like Accountability's task date picker (without the
   frequency); "the bar graph more detailed, not such thin bars"; the green date chip after clicking a bar removed;
   "Ananta's graph - why negative space if there is no data for most of the period" (the chart now starts at the first
   day with data); Knocking "not segregated, row-wise one by one".
   SPEED: only the open project's WhatsApp account is read (its templates' daily rows and contents), every page at once,
   and kept for the visit - before, all 8,000+ rows of every account were read one page after another (~5 s).
   NOT DELIVERED: Meta's template analytics have no "failed" figure; failures with their reason reach only the number's
   webhook, which is the sending tool's, not JainE's. "Not delivered" = sent - delivered (failed, or not delivered yet).
   Figures: camp.wa_template_daily (Meta template analytics, UTC days, read nightly by wa-deliveries-sync). */
let WAD=null, WAD_STAGE=-1, KN=null;
const WAD_Y0=new Date().getFullYear()+'-01-01';
const WAD_R={q:'30',from:null,to:null,day:null};
const WCAL={open:false,y:0,m:0,a:null,b:null};
const WAD_CSS='<style>'
+'.wad-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 14px;position:relative}'
+'.wad-q{display:inline-flex;background:#f1f5f9;border-radius:10px;padding:3px;gap:2px;max-width:100%;overflow-x:auto;scrollbar-width:none}.wad-q::-webkit-scrollbar{display:none}'
+'.wad-q button{border:0;background:transparent;border-radius:8px;padding:7px 13px;font-size:12.5px;font-weight:600;color:#475569;cursor:pointer;font-family:inherit;white-space:nowrap;display:inline-flex;align-items:center;gap:6px}'
+'.wad-q button.on{background:#fff;color:#0f172a;box-shadow:0 1px 3px rgba(15,23,42,.12)}'
+'.wad-rng{font-size:12.5px;color:var(--slate)}'
+'.wcal{position:absolute;top:44px;left:0;z-index:40;width:300px;max-width:94vw;background:#fff;border:1px solid var(--line);border-radius:12px;box-shadow:0 10px 30px rgba(16,24,40,.16);overflow:hidden}'
+'.wcal-main{padding:10px 12px 12px}'
+'.wcal-head{display:flex;align-items:center;gap:2px;margin-bottom:4px}.wcal-title{flex:1;text-align:center;font-size:12.5px;font-weight:700}'
+'.wcal-nav{width:25px;height:25px;display:flex;align-items:center;justify-content:center;border:0;border-radius:7px;background:transparent;color:var(--slate);cursor:pointer;font-size:11px}.wcal-nav:hover{background:#eef2ff;color:#1d4ed8}'
+'.wcal-dow{display:grid;grid-template-columns:repeat(7,1fr)}.wcal-dow span{text-align:center;font-size:10px;font-weight:700;color:#94a3b8;padding-bottom:2px}'
+'.wcal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:1px}'
+'.wcal-day{height:30px;border:0;border-radius:7px;background:transparent;font:inherit;font-size:12.5px;font-variant-numeric:tabular-nums;color:var(--ink,#0f172a);cursor:pointer;padding:0;position:relative}'
+'.wcal-day:hover:not([disabled]):not(.on){background:#eef2ff}.wcal-day.pad{visibility:hidden}.wcal-day[disabled]{color:#94a3b8;opacity:.35;cursor:default}'
+'.wcal-day.in{background:#eff4ff;color:#1e40af;border-radius:0}.wcal-day.on{background:#1d4ed8;color:#fff;font-weight:700}'
+'.wcal-day.today:not(.on)::after{content:"";position:absolute;left:50%;bottom:4px;width:3px;height:3px;margin-left:-1.5px;border-radius:50%;background:#1d4ed8}'
+'.wcal-says{border-top:1px solid var(--line);background:#f8fafc;padding:9px 12px;font-size:11.5px;color:var(--slate);min-height:20px}.wcal-says b{color:#0f172a}'
+'.wcal-foot{display:flex;align-items:center;gap:10px;border-top:1px solid var(--line);padding:9px 12px}'
+'.wcal-foot .clr{border:0;background:transparent;padding:0;font:inherit;font-size:12px;color:var(--slate);cursor:pointer}.wcal-foot .clr:hover{color:#dc2626}'
+'.wcal-foot .done{margin-left:auto;height:31px;padding:0 17px;border:0;border-radius:8px;background:#1d4ed8;color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer}.wcal-foot .done[disabled]{opacity:.45;cursor:not-allowed}'
+'.war-row{display:grid;grid-template-columns:120px 200px minmax(0,1fr);gap:14px;padding:11px 16px;border-top:1px solid #f1f5f9;font-size:13px;align-items:start}.war-row .w{color:var(--slate);font-size:12px}.war-row .p{display:flex;flex-direction:column}.war-row .p span{color:var(--slate);font-size:12px}.war-row .t{white-space:pre-wrap;word-break:break-word}@media(max-width:720px){.war-row{grid-template-columns:1fr}}'
+'.wad-cards{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin:0 0 14px}.wad-cards.c4{grid-template-columns:repeat(5,minmax(0,1fr))}'
+'.wad-card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:13px 15px}'
+'.wad-card .l{font-size:12px;color:var(--slate);font-weight:600;display:flex;align-items:center;gap:6px}.wad-card .l i{width:8px;height:8px;border-radius:50%}'
+'.wad-card .v{font-size:24px;font-weight:700;color:#0f172a;margin-top:5px;line-height:1.1}.wad-card .p{font-size:12px;color:var(--slate);margin-top:2px}'
+'.wad-chart{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px 16px 10px;margin:0 0 14px}'
+'.wad-chart .hd{display:flex;align-items:center;gap:10px;font-size:12px;color:var(--slate);margin:0 0 6px}.wad-chart .hd b{color:#0f172a;font-size:13px}'
+'.wad-chart .cv{position:relative;height:280px}'
+'.wad-stg{display:flex;gap:6px;overflow-x:auto;margin:0 0 10px;scrollbar-width:none}.wad-stg::-webkit-scrollbar{display:none}'
+'.wad-stg button{border:1px solid var(--line);background:#fff;border-radius:999px;padding:7px 14px;font-size:13px;font-weight:600;color:#475569;cursor:pointer;white-space:nowrap;font-family:inherit}'
+'.wad-stg button.on{background:#0f172a;border-color:#0f172a;color:#fff}'
+'.wad-row{display:grid;grid-template-columns:54px 40px minmax(0,1fr) repeat(6,88px) 16px;gap:12px;align-items:center;padding:10px 16px;border-top:1px solid #f1f5f9;cursor:pointer}'
+'.wad-row.kn{grid-template-columns:118px minmax(0,1fr) repeat(5,88px) 16px}'
+'.wad-row:hover{background:#f8fafc}'
+'.wad-row.h{cursor:default;background:#f8fafc;font-size:11px;font-weight:600;color:var(--slate);text-transform:uppercase;letter-spacing:.03em;padding:9px 16px;border-top:0}'
+'.wad-row .th{width:40px;height:40px;border-radius:8px;background:#f1f5f9;display:flex;align-items:center;justify-content:center;color:#94a3b8;overflow:hidden}.wad-row .th img{width:100%;height:100%;object-fit:cover}'
+'.wad-row .n{text-align:right;font-variant-numeric:tabular-nums;font-size:13px;color:#0f172a}.wad-row .n small{display:block;font-size:10.5px;color:var(--slate)}.wad-row .n.bad{color:#b91c1c}'
+'.wad-row .t{font-size:13.5px;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
+'.wad-row .id{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;color:#475569;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
+'.wad-row .cv{color:#94a3b8;font-size:12px}'
+'.wad-path{font-size:11px;font-weight:700;display:inline-flex;align-items:center;gap:6px;text-transform:uppercase;letter-spacing:.03em;white-space:nowrap}.wad-path i{width:8px;height:8px;border-radius:50%}'
+'.wad-btns{display:flex;flex-wrap:wrap;gap:5px;margin-top:5px}.wad-btns span{border:1px solid #bfdbfe;background:#eff6ff;color:#1d4ed8;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:600;white-space:nowrap}.wad-btns span.off{border-color:var(--line);background:#f8fafc;color:#94a3b8;font-weight:500}'
+'.wad-empty{background:#fff;border:1px solid var(--line);border-radius:14px;padding:22px;color:#475569;font-size:13.5px;display:flex;gap:12px;align-items:flex-start}'
+'@media(max-width:900px){.wad-cards{grid-template-columns:repeat(3,minmax(0,1fr))}}'
+'@media(max-width:720px){'
+'.wad-cards,.wad-cards.c4{grid-template-columns:repeat(2,minmax(0,1fr))}.wad-card .v{font-size:20px}.wad-chart .cv{height:220px}'
+'.wad-row,.wad-row.kn{grid-template-columns:40px minmax(0,1fr) 16px;grid-template-areas:"th t cv" "th nums cv";gap:4px 10px;padding:10px 12px}'
+'.wad-row .th,.wad-row .pth{grid-area:th}.wad-row .d{display:none}.wad-row>div.tt{grid-area:t;min-width:0}.wad-row .cv{grid-area:cv}'
+'.wad-row .nums{grid-area:nums;display:flex;gap:12px;flex-wrap:wrap}.wad-row .n{text-align:left;font-size:12px}.wad-row .n::before{content:attr(data-l) " ";color:var(--slate)}.wad-row .n small{display:inline;margin-left:3px}.wad-row.h{display:none}'
+'.wad-row.kn .pth .wad-path span{display:none}'
+'}'
+'@media(min-width:721px){.wad-row .nums{display:contents}}'
+'</style>';

function wadIso(d){ return new Date(d.getTime()-d.getTimezoneOffset()*6e4).toISOString().slice(0,10); }
function wadAdd(iso,n){ return wadIso(new Date(new Date(iso+'T00:00:00').getTime()+n*864e5)); }
function wadN(n){ return n==null?'NA':Number(n).toLocaleString('en-IN'); }
function wadPct(a,b){ return b?Math.round(a/b*1000)/10+'%':''; }
/* TODAY (19 Nov 2026, Ayush: "every day a scheduler starts at 14:00 and pulls present day WhatsApp Template data - as it's
   pulled a Today tab will appear, and at 00:00 the Today tab will disappear"). The cron 'wa-deliveries-today' (14:00 IST)
   reads today's figures so far; the Today button shows from that read until the date changes at midnight. Meta's days are
   UTC days, so "today" here runs from 05:30 IST to the 14:00 read. */
function wadTodayOk(){
  const t=WAD&&WAD.state&&WAD.state.last_sync_at; if(!t) return false;
  const now=new Date(), today=wadIso(now), at14=new Date(today+'T14:00:00+05:30');
  return now>=at14&&new Date(t)>=at14&&wadIso(new Date(t))===today;
}
// the chosen range: Today (after the 14:00 read) / Yesterday / last 7, 14, 30 days (up to yesterday) / custom
function wadRange0(){
  const today=wadIso(new Date()), y=wadAdd(today,-1);
  if(WAD_R.q==='today'&&!wadTodayOk()) WAD_R.q='y';   // past midnight the Today button is gone - show yesterday instead
  if(WAD_R.q==='today') return {s:today,e:today};
  if(WAD_R.q==='y') return {s:y,e:y};
  if(WAD_R.q==='custom'&&WAD_R.from) return {s:WAD_R.from,e:WAD_R.to||WAD_R.from};
  const n=+WAD_R.q||30; return {s:wadAdd(today,-n),e:y};
}
function wadRange(){ return WAD_R.day?{s:WAD_R.day,e:WAD_R.day}:wadRange0(); }
function wadShort(iso){ return new Date(iso+'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'}); }
function wadBar(){
  const r=wadRange0();
  let h='<div class="wad-bar"><div class="wad-q">'+(wadTodayOk()?[['today','Today']]:[]).concat([['y','Yesterday'],['7','Last 7 days'],['14','Last 14 days'],['30','Last 30 days']]).map(function(o){ return '<button class="'+(WAD_R.q===o[0]?'on':'')+'" onclick="wadQ(\''+o[0]+'\')">'+o[1]+'</button>'; }).join('')
    +'<button class="'+(WAD_R.q==='custom'?'on':'')+'" onclick="event.stopPropagation();wcalOpen()"><i class="fa-regular fa-calendar"></i>'+(WAD_R.q==='custom'&&WAD_R.from?esc(wadShort(r.s))+(r.s!==r.e?' – '+esc(wadShort(r.e)):''):'Custom')+'</button></div>'
    +'<span class="wad-rng">'+esc(fmtDate(r.s))+(r.s!==r.e?' – '+esc(fmtDate(r.e)):'')+'</span>';
  if(WCAL.open) h+=wcalHtml();
  return h+'</div>';
}
/* THE CUSTOM CALENDAR - Accountability's task date picker look (month, arrows, Mon-Sun grid, today's dot, Clear / Done),
   without the frequency rail: first click = from, second click = to. */
const WCAL_MON=['January','February','March','April','May','June','July','August','September','October','November','December'];
function wcalHtml(){
  const y=WCAL.y, m=WCAL.m, first=(new Date(y,m,1).getDay()+6)%7, n=new Date(y,m+1,0).getDate(), today=wadIso(new Date());
  const a=WCAL.a, b=WCAL.b||WCAL.a;
  let g='';
  for(let i=0;i<first;i++) g+='<button type="button" class="wcal-day pad" disabled></button>';
  for(let d=1;d<=n;d++){ const iso=y+'-'+String(m+1).padStart(2,'0')+'-'+String(d).padStart(2,'0'), off=iso>today||iso<WAD_Y0;
    const on=iso===a||iso===b, inr=a&&b&&iso>a&&iso<b;
    g+='<button type="button" class="wcal-day'+(on?' on':inr?' in':'')+(iso===today?' today':'')+'"'+(off?' disabled':' onclick="event.stopPropagation();wcalPick(\''+iso+'\')"')+'>'+d+'</button>'; }
  const says=a?(WCAL.b?'<b>'+esc(fmtDate(a))+'</b> to <b>'+esc(fmtDate(WCAL.b))+'</b>':'From <b>'+esc(fmtDate(a))+'</b> - now pick the last day (or Done for this one day)'):'Pick the first day';
  return '<div class="wcal" onclick="event.stopPropagation()"><div class="wcal-main"><div class="wcal-head"><button type="button" class="wcal-nav" onclick="wcalMv(-1)"><i class="fa-solid fa-chevron-left"></i></button><div class="wcal-title">'+WCAL_MON[m]+' '+y+'</div><button type="button" class="wcal-nav" onclick="wcalMv(1)"><i class="fa-solid fa-chevron-right"></i></button></div>'
    +'<div class="wcal-dow">'+['Mo','Tu','We','Th','Fr','Sa','Su'].map(function(x){ return '<span>'+x+'</span>'; }).join('')+'</div><div class="wcal-grid">'+g+'</div></div>'
    +'<div class="wcal-says">'+says+'</div><div class="wcal-foot"><button type="button" class="clr" onclick="wcalClear()">Clear</button><button type="button" class="done"'+(a?'':' disabled')+' onclick="wcalDone()">Done</button></div></div>';
}
window.wcalOpen=function(){ const r=wadRange0(), d=new Date((WAD_R.q==='custom'?r.e:wadIso(new Date()))+'T00:00:00');
  WCAL.open=!WCAL.open; WCAL.y=d.getFullYear(); WCAL.m=d.getMonth(); WCAL.a=WAD_R.q==='custom'?WAD_R.from:null; WCAL.b=WAD_R.q==='custom'?WAD_R.to:null; renderPage(); };
window.wcalMv=function(n){ const d=new Date(WCAL.y,WCAL.m+n,1); WCAL.y=d.getFullYear(); WCAL.m=d.getMonth(); renderPage(); };
window.wcalPick=function(iso){ if(!WCAL.a||WCAL.b){ WCAL.a=iso; WCAL.b=null; } else if(iso<WCAL.a){ WCAL.b=WCAL.a; WCAL.a=iso; } else WCAL.b=iso; renderPage(); };
window.wcalClear=function(){ WCAL.a=null; WCAL.b=null; renderPage(); };
window.wcalDone=function(){ if(!WCAL.a) return; WAD_R.q='custom'; WAD_R.from=WCAL.a; WAD_R.to=WCAL.b||WCAL.a; WAD_R.day=null; WCAL.open=false; renderPage(); };
if(!window._wcalWired){ window._wcalWired=true; document.addEventListener('click',function(){ if(WCAL.open){ WCAL.open=false; if(PAGE==='wa_templates') renderPage(); } }); }
window.wadQ=function(q){ WAD_R.q=q; WAD_R.day=null; WCAL.open=false; renderPage(); };
window.wadStage=function(i){ WAD_STAGE=i; renderPage(); };

// ---- loading: the accounts and template list once; a project's own account's figures when it is first opened ----
async function wadPages(q){   // four pages at a time until one comes back short
  let out=[]; for(let f=0;;f+=4000){ const got=await Promise.all([0,1,2,3].map(function(i){ return q().range(f+i*1000,f+i*1000+999); }));
    for(const g of got){ out=out.concat(g.data||[]); if(g.error||!g.data||g.data.length<1000) return out; } }
}
/* REPLIED (25 Nov 2026, Ayush: "how many Replies were given can be extracted?? Try again"): Meta's template_analytics gives
   'replied' per template per day - customers who answered the template with a message of their own. Meta gives the count
   only, not what they wrote. Column camp.wa_template_daily.replied (added 25 Nov 20:05 IST); before that it is left out. */
let WAD_REP=true;
async function wadDailyPart(C,p){
  const q=function(cols){ return function(){ return C.from('wa_template_daily').select(cols).in('template_id',p).gte('day',WAD_Y0).order('day').order('template_id'); }; };
  if(WAD_REP){ const t=await C.from('wa_template_daily').select('replied').limit(1); if(t.error) WAD_REP=false; }
  return wadPages(q('template_id,day,sent,delivered,read,clicked,clicks'+(WAD_REP?',replied':'')));
}
async function wadLoad(){
  const C=sb.schema('camp');
  const got=await Promise.all([
    C.from('wa_sync_state').select('last_sync_at').eq('id',1).maybeSingle().then(function(r){ return r.error?{missing:true}:(r.data||{}); },function(){ return {missing:true}; }),
    C.from('wa_accounts').select('id,name,phones').then(function(r){ return r.data||[]; },function(){ return []; }),
    C.from('wa_templates').select('id,waba_id,name,language,status,category,quality,rejected_reason').order('id').range(0,1999).then(function(r){ return r.data||[]; },function(){ return []; })
  ]);
  WAD={state:got[0],acc:got[1],tpl:got[2],byAcc:{}};
}
const WAD_ACC_P={};
function wadLoadAcc(accId){   // one load per account, even when the background load and a click ask together
  if(!WAD||!accId||WAD.byAcc[accId]) return Promise.resolve();
  if(!WAD_ACC_P[accId]) WAD_ACC_P[accId]=wadLoadAcc0(accId).finally(function(){ delete WAD_ACC_P[accId]; });
  return WAD_ACC_P[accId];
}
async function wadLoadAcc0(accId){
  if(!WAD||!accId||WAD.byAcc[accId]) return;
  const C=sb.schema('camp'), ids=WAD.tpl.filter(function(t){ return t.waba_id===accId; }).map(function(t){ return t.id; });
  const parts=[]; for(let i=0;i<ids.length;i+=60) parts.push(ids.slice(i,i+60));
  const res=await Promise.all([
    C.from('wa_templates').select('id,components').eq('waba_id',accId).then(function(r){ return r.data||[]; },function(){ return []; })
  ].concat(parts.map(function(p){ return wadDailyPart(C,p); })));
  const comp={}; (res[0]||[]).forEach(function(x){ comp[x.id]=x.components; });
  WAD.tpl.forEach(function(t){ if(t.waba_id===accId) t.components=comp[t.id]||null; });
  WAD.byAcc[accId]={daily:[].concat.apply([],res.slice(1))};
  // 25 Nov 2026: the number's daily cost (camp.wa_cost_daily) and the customers' messages (camp.wa_inbound) - empty until those
  // tables exist (25 Nov 20:03 IST) and, for messages, until the number is subscribed to JAIN-E's app at Meta
  const ex=await Promise.all([null,
    C.from('wa_inbound').select('id,ts,from_phone,from_name,kind,body,business_number').eq('waba_id',accId).gte('ts',WAD_Y0+'T00:00:00+05:30').order('ts',{ascending:false}).range(0,4999).then(function(r){ return r.error?null:(r.data||[]); },function(){ return null; })]);
  WAD.byAcc[accId].inbound=ex[1];
}
function wadAccFor(label){ const pn=function(x){ return String(x||'').toLowerCase().replace(/dream|by jain group/g,'').replace(/[^a-z0-9]/g,''); };
  return ((WAD&&WAD.acc)||[]).filter(function(a){ return pn(a.name)===pn(label); })[0]||null; }
/* EVERY PROJECT IN DELIVERIES (30 Nov 2026, Ayush: "I wanted the WhatsApp Template Deliveries data for all Projects").
   The drip sheet has only Gurukul, World City and Ananta (they keep its stages and days). Every other WhatsApp account with
   templates is added after them - Dream Eco City, Dream Valley, Dream Exotica, Dream One, Dream Diamond ... - its templates
   that sent anything this year in one "All templates" list, most sent first. Hotels and customer care are left out, and (30 Nov, Ayush) Dream Diamond, Dream Diamond Bungalow (Old) and The Jain Group. */
let WAD_PROJ=null;
function wadProjects(){ const sheet=WAT_DATA.projects; if(!WAD||!WAD.acc) return sheet;
  const used={}; sheet.forEach(function(p){ const a=wadAccFor(p.label); if(a) used[a.id]=1; });
  const extra=(WAD.acc||[]).filter(function(a){ return !used[a.id]&&!/holiday|golpo|durbaar|care|diamond|^the jain group$/i.test(a.name.trim())&&(WAD.tpl||[]).some(function(t){ return t.waba_id===a.id; }); })
    .sort(function(a,b){ return a.name.localeCompare(b.name); })
    .map(function(a){ return {key:'acc'+a.id,label:a.name,acc:a,extra:true}; });
  return sheet.concat(extra); }
function wadProj(){ const P=wadProjects(), k=WAD_PROJ||WAT_PROJ; return P.filter(function(x){ return x.key===k; })[0]||P[0]; }
function wadAccOf(p){ return p.acc||wadAccFor(p.label); }
function wadStagesOf(p,acc){
  if(!p.extra) return p.stages.map(function(st){ return {name:st.name,steps:st.steps.filter(function(s){ return s.name; })}; }).filter(function(st){ return st.steps.length; });
  const D=(WAD.byAcc[acc.id]||{}).daily||[], sent={}; D.forEach(function(x){ sent[x.template_id]=(sent[x.template_id]||0)+(+x.sent||0); });
  const steps=(WAD.tpl||[]).filter(function(t){ return t.waba_id===acc.id&&!KN_RE.test(t.name)&&sent[t.id]>0; })
    .sort(function(a,b){ return sent[b.id]-sent[a.id]; })
    .map(function(t){ const c=t.components||[], b=c.filter(function(x){ return x.type==='BODY'; })[0], hd=c.filter(function(x){ return x.type==='HEADER'; })[0];
      return {name:t.name,text:(b&&b.text)||'',type:String((hd&&hd.format)||'text').toLowerCase(),status:t.status||''}; });
  return steps.length?[{name:'All templates',steps:steps}]:[]; }
window.wadPick=function(k){ WAD_PROJ=k; WAD_STAGE=-1; if(WAT_DATA.projects.some(function(x){ return x.key===k; })){ WAT_PROJ=k; WAT_STAGE=0; } renderPage(); };
function wadNoData(){ return '<div class="wad-empty"><i class="fa-brands fa-whatsapp" style="font-size:22px;color:#16a34a"></i><div><b style="color:#0f172a">No WhatsApp figures here yet.</b><br>They are read from Meta every morning at 06:15 IST, and today so far at 14:00 IST.</div></div>'; }
function knBranch(n){ n=String(n).toLowerCase(); return /_yes_/.test(n)?1:/_no_/.test(n)?2:/_silent_/.test(n)?3:0; }
function knStep(n){ const m=String(n).match(/q(\d+)/i); return m?+m[1]:0; }
function knLabel(n){ const b=['First knock','Said Yes','Said No','No reply'][knBranch(n)], q=knStep(n); return knBranch(n)===0?'First knock':b+(q?' · Q'+q:''); }
function knBody(t){ const c=(t.components||[]).filter(function(x){ return x.type==='BODY'; })[0]; return String((c&&c.text)||''); }
function knButtons(t){ const c=(t.components||[]).filter(function(x){ return x.type==='BUTTONS'; })[0]; return ((c&&c.buttons)||[]).map(function(b){ return {text:b.text,type:b.type}; }); }
function wadChips(btns,cnt){ return btns.length?'<div class="wad-btns">'+btns.map(function(b){ return /PHONE/i.test(b.type)?'<span class="off" title="Meta does not count clicks on call buttons">'+esc(b.text)+' · not counted</span>':'<span>'+esc(b.text)+' · '+wadN((cnt||{})[b.text]||0)+'</span>'; }).join('')+'</div>':''; }
function wadCard(col,l,v,pc,ttl){ return '<div class="wad-card"'+(ttl?' title="'+esc(ttl)+'"':'')+'><div class="l"><i style="background:'+col+'"></i>'+l+'</div><div class="v">'+v+'</div><div class="p">'+(pc||'&nbsp;')+'</div></div>'; }
const WAD_RP='Customers who answered this message by typing a reply (Meta counts them; it does not give what they wrote)';
const WAD_RD='Read % = read out of delivered. Meta counts a read on the day it is read, so in a short period read can be a little above delivered (reads of messages delivered just before the period)';
const WAD_ND='Meta does not report failed messages - this is sent minus delivered (failed, or not delivered yet)';
// sums per template (in the range) and per day (for the chart) of the chosen templates
function wadSum(daily,ids,r){
  const per={}, perDay={}, tot={sent:0,delivered:0,read:0,clicked:0,replied:0}, r0=wadRange0();
  daily.forEach(function(x){ if(!ids[x.template_id]) return;
    if(x.day>=r0.s&&x.day<=r0.e){ const dd=perDay[x.day]=perDay[x.day]||{sent:0,delivered:0,read:0}; dd.sent+=+x.sent||0; dd.delivered+=+x.delivered||0; dd.read+=+x.read||0; }
    if(x.day<r.s||x.day>r.e) return;
    const m=per[x.template_id]=per[x.template_id]||{sent:0,delivered:0,read:0,clicked:0,replied:0,btn:{}};
    ['sent','delivered','read','clicked','replied'].forEach(function(k){ m[k]+=+x[k]||0; tot[k]+=+x[k]||0; });
    (x.clicks||[]).forEach(function(c){ const b=c.button_content||c.type||'Button'; m.btn[b]=(m.btn[b]||0)+(+c.count||0); }); });
  return {per:per,perDay:perDay,tot:tot};
}

function watDeliveries(){
  if(!WAD) return '<div class="loader"><div class="spin"></div></div>';
  const P=wadProjects(), p=wadProj();
  const acc=wadAccOf(p), canRep=!!(acc&&WAD.byAcc[acc.id]&&!WAD.state.missing);
  let h=WAD_CSS+'<div class="wat-top"><div class="wat-seg">'+P.map(function(x){ return '<button class="'+(x.key===p.key?'on':'')+'" onclick="wadPick(\''+x.key+'\')">'+esc(x.label)+'</button>'; }).join('')+'</div>'
    +'<button class="btn" style="margin-left:auto;height:36px" id="wadRepBtn"'+(canRep?'':' disabled title="No figures for this project yet"')+' onclick="wadReport()"><i class="fa-solid fa-file-arrow-down"></i> Download report</button></div>';
  if(WAD.state.missing||!acc||!WAD.byAcc[acc.id]) return h+wadNoData();
  h+=wadBar();
  const r=wadRange(), D=WAD.byAcc[acc.id].daily;
  // the sheet's templates of this project, matched by name to its own account's templates
  const byName={}; WAD.tpl.forEach(function(t){ if(t.waba_id===acc.id) byName[t.name]=t; });
  const stages=wadStagesOf(p,acc);
  if(!stages.length) return h+wadNoData();
  if(WAD_STAGE>=stages.length) WAD_STAGE=-1;
  const shown=WAD_STAGE===-1?stages:[stages[WAD_STAGE]];
  const ids={}; shown.forEach(function(st){ st.steps.forEach(function(s){ const t=byName[s.name]; if(t) ids[t.id]=1; }); });
  const S=wadSum(D,ids,r), tot=S.tot, nd=Math.max(0,tot.sent-tot.delivered);
  h+='<div class="wad-cards">'+wadCard('#64748b','Sent',wadN(tot.sent))+wadCard('#2563eb','Delivered',wadN(tot.delivered),wadPct(tot.delivered,tot.sent)+(tot.sent?' of sent':''))
    +wadCard('#16a34a','Read',wadN(tot.read),wadPct(tot.read,tot.delivered)+(tot.delivered?' of delivered':''),WAD_RD)
    +wadCard('#dc2626','Not delivered',wadN(nd),wadPct(nd,tot.sent)+(tot.sent?' of sent':''),WAD_ND)
    +wadCard('#0891b2','Replied',WAD_REP?wadN(tot.replied):'NA',WAD_REP?wadPct(tot.replied,tot.read)+(tot.read?' of read':''):'from tonight',WAD_RP)
    +wadCard('#7c3aed','Clicked',wadN(tot.clicked),wadPct(tot.clicked,tot.read)+(tot.read?' of read':''),'Clicks on all the buttons together')+'</div>';
  h+=wadChartBox(S.perDay);
  h+='<div class="wad-stg"><button class="'+(WAD_STAGE===-1?'on':'')+'" onclick="wadStage(-1)">All stages</button>'+stages.map(function(st,i){ return '<button class="'+(WAD_STAGE===i?'on':'')+'" onclick="wadStage('+i+')">'+esc(st.name)+'</button>'; }).join('')+'</div>';
  window._watRows=[];
  let rows='<div class="wad-row h"><div>Day</div><div></div><div>Template</div><div style="text-align:right">Sent</div><div style="text-align:right">Delivered</div><div style="text-align:right">Read</div><div style="text-align:right">Clicked</div><div style="text-align:right" title="'+esc(WAD_RP)+'">Replied</div><div style="text-align:right" title="'+esc(WAD_ND)+'">Not delivered</div><div></div></div>';
  shown.forEach(function(st){
    if(WAD_STAGE===-1) rows+='<div class="wad-row h" style="display:block;background:#fff;color:#0f172a;font-size:12px;border-top:1px solid var(--line)">'+esc(st.name)+'</div>';
    st.steps.forEach(function(s){ const t=byName[s.name], m=(t&&S.per[t.id])||{sent:0,delivered:0,read:0,clicked:0,replied:0,btn:{}}, btns=t?knButtons(t):[], nd1=Math.max(0,m.sent-m.delivered);
      const pic=watLinks(s.attach).reverse().concat(s.preview||[]).filter(function(u){ return u&&/\.(jpe?g|png|webp|gif)(\?|$)/i.test(u); })[0]||(function(){ const x=((t&&t.components)||[]).map(watHead).filter(Boolean)[0]; return x&&x.fmt==='IMAGE'?x.url:''; })(), k=watKind(s.type);
      const pi=window._watRows.push({p:p,st:st,s:s,m:{sent:m.sent,delivered:m.delivered,read:m.read,clicked:m.clicked,replied:m.replied,failed:nd1,reasons:{}},meta:t?[t]:[],tracksFail:true,failLabel:'Not delivered',range:r,btns:btns,btnCount:m.btn})-1;
      rows+='<div class="wad-row" onclick="watPop('+pi+')"><div class="d" style="font-size:12px;color:var(--slate);font-weight:600">'+(s.day==null?'':'Day <b style="color:#0f172a;font-size:15px">'+s.day+'</b>')+'</div>'
        +'<div class="th">'+(pic?'<img src="'+esc(pic)+'" alt="" loading="lazy">':'<i class="'+k[0]+'"></i>')+'</div>'
        +'<div class="tt"><div class="t">'+esc(watTitle(s))+'</div><div class="id">'+esc(s.name)+(t?'':' · not found on this number')+'</div>'+wadChips(btns,m.btn)+'</div>'
        +'<div class="nums"><div class="n" data-l="Sent">'+wadN(m.sent)+'</div><div class="n" data-l="Delivered">'+wadN(m.delivered)+'<small>'+wadPct(m.delivered,m.sent)+'</small></div><div class="n" data-l="Read">'+wadN(m.read)+'<small>'+wadPct(m.read,m.delivered)+'</small></div>'
        +'<div class="n" data-l="Clicked">'+wadN(m.clicked)+'<small>'+wadPct(m.clicked,m.read)+'</small></div><div class="n" data-l="Replied">'+(WAD_REP?wadN(m.replied)+'<small>'+wadPct(m.replied,m.read)+'</small>':'NA')+'</div><div class="n'+(nd1?' bad':'')+'" data-l="Not delivered">'+wadN(nd1)+'</div></div>'
        +'<i class="fa-solid fa-chevron-right cv"></i></div>';
    });
  });
  return h+'<div class="wat-list">'+rows+'</div>';
}

/* THE CHART (18 Nov 2026): Chart.js grouped bars - Sent, Delivered, Read per day (per week past 45 days), with axes, values
   on hover and wide bars; it starts at the first day that has figures, so a project that began sending late (Ananta, mid
   November) is not a long empty strip. A click on a bar shows that day; the range buttons go back. */
let WAD_CH=null;
function wadChartBox(perDay){
  const r0=wadRange0(), days=[]; for(let d=r0.s; d<=r0.e; d=wadAdd(d,1)) days.push(d);
  const firstData=days.findIndex(function(d){ const x=perDay[d]; return x&&(x.sent||x.delivered||x.read); });
  if(firstData<0){ window._wadChart=null; return '<div class="wad-chart"><div class="hd"><b>By day</b></div><div style="padding:30px 0;text-align:center;color:var(--slate);font-size:13px">Nothing sent in this period</div></div>'; }
  const use=days.slice(firstData), wk=use.length>45, B=[];
  use.forEach(function(d,i){ if(!wk||i%7===0) B.push({k:d,days:[],sent:0,delivered:0,read:0}); const b=B[B.length-1]; b.days.push(d); const x=perDay[d]; if(x){ b.sent+=x.sent; b.delivered+=x.delivered; b.read+=x.read; } });
  window._wadChart={B:B,wk:wk};
  return '<div class="wad-chart"><div class="hd"><b>'+(wk?'By week':'By day')+'</b><span>'+esc(fmtDate(use[0]))+' – '+esc(fmtDate(use[use.length-1]))+(firstData>0?' · from the first day with messages':'')+'</span><span style="margin-left:auto">Click a bar for that day</span></div><div class="cv"><canvas id="wadCanvas"></canvas></div></div>';
}
function wadDrawChart(){
  const cv=document.getElementById('wadCanvas'); if(WAD_CH){ try{ WAD_CH.destroy(); }catch(_e){} WAD_CH=null; }
  if(!cv||!window._wadChart||typeof Chart==='undefined') return;
  const B=window._wadChart.B, wk=window._wadChart.wk;
  const lab=B.map(function(b){ return wk?'Wk of '+wadShort(b.k):wadShort(b.k); });
  const sel=function(c){ return B.map(function(b){ return WAD_R.day&&b.days.indexOf(WAD_R.day)>-1?c[0]:(WAD_R.day?c[1]:c[0]); }); };
  WAD_CH=new Chart(cv,{type:'bar',data:{labels:lab,datasets:[
      {label:'Sent',data:B.map(function(b){ return b.sent; }),backgroundColor:sel(['#94a3b8','#cbd5e1']),borderRadius:4,maxBarThickness:28},
      {label:'Delivered',data:B.map(function(b){ return b.delivered; }),backgroundColor:sel(['#2563eb','#bfdbfe']),borderRadius:4,maxBarThickness:28},
      {label:'Read',data:B.map(function(b){ return b.read; }),backgroundColor:sel(['#16a34a','#bbf7d0']),borderRadius:4,maxBarThickness:28}]},
    options:{responsive:true,maintainAspectRatio:false,animation:false,interaction:{mode:'index',intersect:false},
      plugins:{legend:{position:'top',align:'end',labels:{boxWidth:10,boxHeight:10,font:{size:11.5}}},
        tooltip:{callbacks:{title:function(it){ const b=B[it[0].dataIndex]; return wk?fmtDate(b.days[0])+' – '+fmtDate(b.days[b.days.length-1]):fmtDate(b.k); },
          label:function(c){ return ' '+c.dataset.label+': '+Number(c.raw).toLocaleString('en-IN'); }}}},
      scales:{x:{grid:{display:false},ticks:{font:{size:11},maxRotation:0,autoSkip:true,autoSkipPadding:10}},y:{beginAtZero:true,grid:{color:'#f1f5f9'},ticks:{font:{size:11},precision:0}}},
      categoryPercentage:.82,barPercentage:.92,
      onClick:function(_e,els){ if(!els.length||wk) return; const b=B[els[0].index]; WAD_R.day=WAD_R.day===b.k?null:b.k; renderPage(); }}});
}

/* ---------------- KNOCKING (17 Nov 2026; rows 18 Nov 2026 - Ayush: "not segregated on any basis, row-wise one by one") ----
   Ananta's ask_question* templates ("knocking messages") only - not in Deliveries. One full-width row each, in the order
   they run (first knock, then said Yes, said No, no reply), its path as a small tag: Sent, Delivered, Not delivered, Read
   and the clicks on every button (Meta does not count phone-call buttons). */
const KN_RE=/^ask_question/i;
function watKnocking(){
  if(!WAD) return '<div class="loader"><div class="spin"></div></div>';
  let h=WAD_CSS;
  const acc=((WAD.acc)||[]).filter(function(a){ return /ananta/i.test(a.name); })[0];
  if(WAD.state.missing||!acc||!WAD.byAcc[acc.id]) return h+wadNoData();
  h+='<div class="wat-top"><div style="font-size:15px;font-weight:700;color:#0f172a"><i class="fa-brands fa-whatsapp" style="color:#16a34a"></i> '+esc(acc.name)+' <span style="font-weight:500;color:var(--slate);font-size:13px">· knocking messages</span></div></div>';
  h+=wadBar();
  const r=wadRange(), tpl=WAD.tpl.filter(function(t){ return t.waba_id===acc.id&&KN_RE.test(t.name); });
  const ids={}; tpl.forEach(function(t){ ids[t.id]=1; });
  const S=wadSum(WAD.byAcc[acc.id].daily,ids,r), tot=S.tot, nd=Math.max(0,tot.sent-tot.delivered);
  h+='<div class="wad-cards c4">'+wadCard('#64748b','Sent',wadN(tot.sent))+wadCard('#2563eb','Delivered',wadN(tot.delivered),wadPct(tot.delivered,tot.sent)+(tot.sent?' of sent':''))
    +wadCard('#dc2626','Not delivered',wadN(nd),wadPct(nd,tot.sent)+(tot.sent?' of sent':''),WAD_ND)
    +wadCard('#16a34a','Read',wadN(tot.read),wadPct(tot.read,tot.delivered)+(tot.delivered?' of delivered':''))
    +wadCard('#0891b2','Replied',WAD_REP?wadN(tot.replied):'NA',WAD_REP?wadPct(tot.replied,tot.read)+(tot.read?' of read':''):'from tonight',WAD_RP)+'</div>';
  const cols=[['First knock','#0f172a'],['Said Yes','#16a34a'],['Said No','#dc2626'],['No reply','#d97706']];
  const ordered=tpl.slice().sort(function(a,b){ return knBranch(a.name)-knBranch(b.name)||knStep(a.name)-knStep(b.name)||a.name.localeCompare(b.name); });
  window._watRows=[];
  let rows='<div class="wad-row kn h"><div>Path</div><div>Template</div><div style="text-align:right">Sent</div><div style="text-align:right">Delivered</div><div style="text-align:right" title="'+esc(WAD_ND)+'">Not delivered</div><div style="text-align:right">Read</div><div style="text-align:right" title="'+esc(WAD_RP)+'">Replied</div><div></div></div>';
  ordered.forEach(function(t){
    const c=cols[knBranch(t.name)], m=S.per[t.id]||{sent:0,delivered:0,read:0,clicked:0,replied:0,btn:{}}, btns=knButtons(t), body=knBody(t), nd1=Math.max(0,m.sent-m.delivered);
    const s={text:body+(btns.length?'\nCTA - '+btns.map(function(b){ return b.text; }).join(' & '):''),name:t.name,day:null,status:'',type:'text'};
    const pi=window._watRows.push({p:{label:acc.name},st:{name:knLabel(t.name)},s:s,meta:[t],m:{sent:m.sent,delivered:m.delivered,read:m.read,clicked:m.clicked,replied:m.replied,failed:nd1,reasons:{}},tracksFail:true,failLabel:'Not delivered',btns:btns,btnCount:m.btn,range:r})-1;
    rows+='<div class="wad-row kn" onclick="watPop('+pi+')"><div class="pth"><span class="wad-path" style="color:'+c[1]+'"><i style="background:'+c[1]+'"></i><span>'+esc(knLabel(t.name))+'</span></span></div>'
      +'<div class="tt"><div class="t">'+esc(watTitle({text:body}))+'</div><div class="id">'+esc(t.name)+'</div>'+(btns.length?wadChips(btns,m.btn):'<div class="wad-btns"><span class="off">No buttons</span></div>')+'</div>'
      +'<div class="nums"><div class="n" data-l="Sent">'+wadN(m.sent)+'</div><div class="n" data-l="Delivered">'+wadN(m.delivered)+'<small>'+wadPct(m.delivered,m.sent)+'</small></div>'
      +'<div class="n'+(nd1?' bad':'')+'" data-l="Not delivered">'+wadN(nd1)+'<small>'+wadPct(nd1,m.sent)+'</small></div><div class="n" data-l="Read">'+wadN(m.read)+'<small>'+wadPct(m.read,m.delivered)+'</small></div><div class="n" data-l="Replied">'+(WAD_REP?wadN(m.replied)+'<small>'+wadPct(m.replied,m.read)+'</small>':'NA')+'</div></div>'
      +'<i class="fa-solid fa-chevron-right cv"></i></div>';
  });
  return h+'<div class="wat-list">'+(ordered.length?rows:'<div style="padding:16px;color:var(--slate)">No knocking templates on this number.</div>')+'</div>';
}

/* DOWNLOAD REPORT (21 Nov 2026, Ayush: "whichever Project and Date Range is chosen ... a Button to download ... in the same
   strip as the Project but at the right side, which downloads everything like this format" - his
   Ananta_WhatsApp_Report_19_Nov_2026_All_Templates.pdf). One PDF for the project and range on screen (a clicked chart day
   counts as the range): the four totals, a By stage table, then one table per stage - each template with its day, Sent,
   Delivered, Read and Not delivered, as Meta's template analytics give them. Built in the page; nothing is sent anywhere. */
window.wadReport=async function(){
  const p=wadProj(), acc=wadAccOf(p); if(!acc||!WAD||!WAD.byAcc[acc.id]) return;
  const btn=$('wadRepBtn'); if(btn){ btn.disabled=true; btn.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i> Preparing…'; }
  try{
    const L=await loadPdfLib(); if(!L) throw new Error('The PDF library could not be loaded');
    /* EACH STAGE ITS OWN PERIOD (4 Dec 2026, Ayush: "by default not based on frequency whenever the Report is generated"):
       the report no longer follows the range on screen. Every period ends 2 days before today (Meta's late reads are in):
       Enquiry and Miss OV (Ananta) = the last 7 days, Qualified / OV / Site Visit = the last 30 days. A project with no drip
       sheet ("All templates") uses 30 days too. Today 4 Dec -> Enquiry 26 Nov - 2 Dec, Qualified 3 Nov - 2 Dec. */
    const today=wadIso(new Date()), E=wadAdd(today,-2);
    const stR=function(name){ const n=/^\s*(enquiry|miss\s*ov)\s*$/i.test(String(name||''))?7:30; return {s:wadAdd(E,-(n-1)),e:E,n:n}; };
    const D=WAD.byAcc[acc.id].daily;
    const byName={}; WAD.tpl.forEach(function(t){ if(t.waba_id===acc.id) byName[t.name]=t; });
    const stages=wadStagesOf(p,acc);
    const sum=function(steps,rr){ const ids={}; steps.forEach(function(s){ const t=byName[s.name]; if(t) ids[t.id]=1; }); return wadSum(D,ids,rr); };
    // totals = each stage over its own period, added up
    const T={sent:0,delivered:0,read:0,clicked:0,replied:0};
    stages.forEach(function(st){ const x=sum(st.steps,stR(st.name)).tot; Object.keys(T).forEach(function(k){ T[k]+=x[k]; }); });
    const N=function(n){ return Number(n||0).toLocaleString('en-IN'); }, P=function(a,b){ return b?Math.round(a/b*100)+'%':'–'; };
    const dl=function(iso){ return new Date(iso+'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}); };
    const ds=function(iso){ return new Date(iso+'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'}); };
    const perTxt=function(name){ const q=stR(name); return 'last '+q.n+' days, '+ds(q.s)+' - '+ds(q.e); };
    const rangeTxt=dl(today);
    const doc=await L.PDFDocument.create(); doc.setTitle(p.label+' WhatsApp report '+rangeTxt);
    const reg=await doc.embedFont(L.StandardFonts.Helvetica), bold=await doc.embedFont(L.StandardFonts.HelveticaBold);
    const W=595, H=842, M=40, INK=L.rgb(.06,.09,.16), SL=L.rgb(.39,.45,.55), LINE=L.rgb(.89,.91,.94), HEAD=L.rgb(.95,.96,.98), RED=L.rgb(.73,.11,.11), GRN=L.rgb(.09,.5,.24), BLU=L.rgb(.15,.39,.92);
    const clean=function(t){ return String(t==null?'':t).replace(/[–—]/g,'-').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[^ -ÿ]/g,''); };
    let pg=doc.addPage([W,H]), y=H-M;
    const txt=function(t,x,yy,o){ o=o||{}; const f=o.bold?bold:reg, s=o.size||9, c=clean(t), tw=f.widthOfTextAtSize(c,s);
      pg.drawText(c,{x:o.align==='right'?x-tw:o.align==='center'?x-tw/2:x,y:yy,size:s,font:f,color:o.color||INK}); return tw; };
    const wrap=function(t,w,f,s){ const out=[]; let ln='';
      clean(t).split(/\s+/).filter(Boolean).forEach(function(wd){
        // 30 Nov 2026: a word wider than the column (template names such as dgn_madhushree_location_enq) is cut by characters
        while(f.widthOfTextAtSize(wd,s)>w&&wd.length>1){ let k=wd.length-1; while(k>1&&f.widthOfTextAtSize(wd.slice(0,k),s)>w) k--; const u=wd.lastIndexOf('_',k-1); if(u>=k/2) k=u+1; if(ln){ out.push(ln); ln=''; } out.push(wd.slice(0,k)); wd=wd.slice(k); }
        const x=ln?ln+' '+wd:wd; if(f.widthOfTextAtSize(x,s)>w&&ln){ out.push(ln); ln=wd; } else ln=x; });
      if(ln) out.push(ln); return out; };
    const need=function(h){ if(y-h<M+20){ pg=doc.addPage([W,H]); y=H-M; } };
    // title
    txt(p.label+': WhatsApp templates report, '+rangeTxt,M,y-14,{bold:true,size:15}); y-=26;
    wrap('Each stage over its own period, ending 2 days before today: '+stages.map(function(st){ return st.name+' - '+perTxt(st.name); }).join('; ')+'. Totals add up the stages. Meta\'s days (05:30-05:29 IST) - Source: Meta WhatsApp template analytics, account '+acc.name+' - Prepared '+dl(today),W-2*M,reg,8.5)
      .forEach(function(l){ txt(l,M,y-9,{size:8.5,color:SL}); y-=12; });
    y-=8;
    // the six totals: Sent, Delivered, Read, Not delivered, Replied, Clicked
    const nd=Math.max(0,T.sent-T.delivered), bw=(W-2*M-25)/6, PUR=L.rgb(.49,.23,.93), CYA=L.rgb(.03,.57,.7);
    [['Sent',N(T.sent),'',INK],['Delivered',N(T.delivered),P(T.delivered,T.sent)+' of sent',BLU],['Read',N(T.read),P(T.read,T.delivered)+' of delivered',GRN],
     ['Not delivered',N(nd),P(nd,T.sent)+' of sent',RED],['Replied',N(T.replied),P(T.replied,T.read)+' of read',CYA],['Clicked',N(T.clicked),P(T.clicked,T.read)+' of read',PUR]].forEach(function(k,i){
      const x=M+i*(bw+5); pg.drawRectangle({x:x,y:y-58,width:bw,height:58,borderColor:LINE,borderWidth:1,color:L.rgb(1,1,1)});
      txt(k[0],x+8,y-14,{size:8,color:SL}); txt(k[1],x+8,y-35,{bold:true,size:15,color:k[3]}); if(k[2]) txt(k[2],x+8,y-49,{size:7.5,color:SL}); });
    y-=76;
    // a table
    const table=function(title,cols,rows,foot){
      need(60); txt(title,M,y-12,{bold:true,size:11.5}); y-=20;
      const widths=cols.map(function(c){ return c[1]; }), x0=M;
      let hdrOn=false;
      const drawRow=function(cells,o){ o=o||{}; const f=o.bold?bold:reg, s=o.hdr?7.6:8;
        const lines=cells.map(function(c,i){ return cols[i][2]&&!o.hdr?[clean(c)]:wrap(c,widths[i]-8,f,s); }), h=Math.max(1,Math.max.apply(null,lines.map(function(l){ return l.length; })))*11+7;
        // a new page in the middle of a table starts with the table's header row again
        if(!o.hdr&&hdrOn&&y-h<M+20){ pg=doc.addPage([W,H]); y=H-M; drawRow(cols.map(function(c){ return c[0]; }),{bold:true,fill:HEAD,color:SL,hdr:true}); }
        need(h); let x=x0;
        if(o.fill) pg.drawRectangle({x:x0,y:y-h,width:widths.reduce(function(a,b){ return a+b; },0),height:h,color:o.fill});
        lines.forEach(function(ls,i){ ls.forEach(function(ln,j){ const tw=f.widthOfTextAtSize(ln,s); pg.drawText(ln,{x:cols[i][2]?x+widths[i]-4-tw:x+4,y:y-11-j*11,size:s,font:f,color:o.color||INK}); }); x+=widths[i]; });
        pg.drawLine({start:{x:x0,y:y-h},end:{x:x0+widths.reduce(function(a,b){ return a+b; },0),y:y-h},thickness:.5,color:LINE}); y-=h; };
      drawRow(cols.map(function(c){ return c[0]; }),{bold:true,fill:HEAD,color:SL,hdr:true}); hdrOn=true;
      rows.forEach(function(rw){ drawRow(rw); });
      if(foot) drawRow(foot,{bold:true,fill:HEAD});
      y-=16; };
    // by stage
    const st=stages.map(function(s){ return {name:s.name,S:sum(s.steps,stR(s.name)).tot}; });
    const row=function(a,m){ const n=Math.max(0,m.sent-m.delivered); return a.concat([N(m.sent),N(m.delivered),P(m.delivered,m.sent),N(m.read),P(m.read,m.delivered),N(n),P(n,m.sent),N(m.replied),N(m.clicked)]); };
    // widths add up to the page's 515 pt (30 Nov 2026: names no longer run into the next column)
    const numCols=[['Sent',32,1],['Delivered',46,1],['Deliv. %',36,1],['Read',32,1],['Read %',36,1],['Not delivered',44,1],['Not del. %',38,1],['Replied',38,1],['Clicked',38,1]];
    table('By stage',[['Stage',175]].concat(numCols),st.map(function(x){ return row([x.name+' ('+perTxt(x.name)+')'],x.S); }),row(['Total'],T));
    // one table per stage, each template
    stages.forEach(function(s){
      const S=sum(s.steps,stR(s.name)), tt=S.tot, n0=Math.max(0,tt.sent-tt.delivered);
      table(s.name+' - '+perTxt(s.name),[['Template',139],['When',36]].concat(numCols),
        s.steps.map(function(x){ const t=byName[x.name], m=(t&&S.per[t.id])||{sent:0,delivered:0,read:0,replied:0,clicked:0};
          return row([x.name+(t?'':' (not on this number)'),x.day==null?'':'Day '+x.day],m); }),
        row(['Total '+s.name,''],tt));
      // clicks on all the buttons of the stage together, and per button
      const bt={}; Object.keys(S.per).forEach(function(id){ const b=S.per[id].btn||{}; Object.keys(b).forEach(function(k){ bt[k]=(bt[k]||0)+b[k]; }); });
      const bl=Object.keys(bt).sort(function(a,b){ return bt[b]-bt[a]; });
      y+=8; need(14); wrap('Clicked in '+s.name+', all buttons together: '+N(tt.clicked)+(bl.length?' ('+bl.map(function(k){ return k+' '+N(bt[k]); }).join(', ')+')':''),W-2*M,bold,8.2).forEach(function(l){ txt(l,M,y-9,{bold:true,size:8.2}); y-=11; }); y-=14;
    });
    need(30); wrap('Delivered % and Not delivered % are of sent; Read % is of delivered; Replied and Clicked are counts (Meta gives replies as a count, not the text). Not delivered = sent minus delivered: Meta does not report failed messages separately, so this counts failed ones and any not delivered yet. Meta counts a read on the day it is read, so a template can show slightly more reads than deliveries in a period (reads of messages delivered just before it).',W-2*M,reg,7.8).forEach(function(l){ txt(l,M,y-9,{size:7.8,color:SL}); y-=11; });
    const pages=doc.getPages(); pages.forEach(function(pp,i){ const t='Page '+(i+1)+' of '+pages.length; pp.drawText(t,{x:W-M-reg.widthOfTextAtSize(t,7.5),y:22,size:7.5,font:reg,color:SL}); pp.drawText(clean(p.label+' - WhatsApp templates - '+rangeTxt),{x:M,y:22,size:7.5,font:reg,color:SL}); });
    const bytes=await doc.save();
    const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
    a.download=(p.label+'_WhatsApp_Report_'+rangeTxt).replace(/[^\w\-]+/g,'_')+'.pdf'; window._wadLastPdf={name:a.download,bytes:bytes}; document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); },2000);
  }catch(e){ toast('Could not make the report: '+e.message,'err'); }
  if(btn){ btn.disabled=false; btn.innerHTML='<i class="fa-solid fa-file-arrow-down"></i> Download report'; }
};

/* WhatsApp cost line removed 27 Nov 2026 (Ayush: "Remove Cost"). camp.wa_cost_daily is still filled nightly. */
/* REPLIES TAB (25 Nov 2026, Ayush: "I want ... 3"): what customers wrote back to each WhatsApp number, newest first, with
   their name and number. Filled by the wa-replies webhook once the numbers are subscribed to JAIN-E's app at Meta. */
let WAR_ACC=null;
window.warPick=function(id){ WAR_ACC=id; renderPage(); };
function warAcc(){ const L=(WAD&&WAD.acc)||[]; return L.filter(function(a){ return a.id===WAR_ACC; })[0]||L.filter(function(a){ return /ananta/i.test(a.name); })[0]||L[0]||null; }
function watReplies(){
  if(!WAD) return '<div class="loader"><div class="spin"></div></div>';
  const acc=warAcc(); let h=WAD_CSS;
  if(!acc) return h+wadNoData();
  const L=(WAD.acc||[]).slice().sort(function(a,b){ return a.name.localeCompare(b.name); });
  h+='<div class="wat-top"><select class="sel" style="height:36px" onchange="warPick(this.value)">'+L.map(function(a){ return '<option value="'+esc(a.id)+'"'+(a.id===acc.id?' selected':'')+'>'+esc(a.name)+'</option>'; }).join('')+'</select></div>';
  h+=wadBar();
  const rows=WAD.byAcc[acc.id]&&WAD.byAcc[acc.id].inbound, r=wadRange();
  if(rows==null||!rows.length&&!(WAD.byAcc[acc.id]||{}).anyIn){
    return h+'<div class="wad-empty"><i class="fa-brands fa-whatsapp" style="font-size:22px;color:#16a34a"></i><div><b style="color:#0f172a">No replies received yet.</b><br>Customers’ messages appear here once this WhatsApp number is connected to JAIN-E at Meta. Until then, the number of replies per template is in Deliveries and Knocking.</div></div>';
  }
  const day=function(ts){ return new Date(new Date(ts).getTime()+330*60000).toISOString().slice(0,10); };
  const shown=rows.filter(function(x){ const d=day(x.ts); return d>=r.s&&d<=r.e; });
  const who={}; shown.forEach(function(x){ who[x.from_phone]=1; });
  h+='<div class="wad-cards c4" style="grid-template-columns:repeat(2,minmax(0,1fr))">'+wadCard('#0891b2','Messages received',wadN(shown.length))+wadCard('#16a34a','People who wrote',wadN(Object.keys(who).length))+'</div>';
  const tm=function(ts){ const d=new Date(ts); return d.toLocaleString('en-IN',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hour12:true}); };
  h+='<div class="wat-list">'+(shown.length?shown.map(function(x){ return '<div class="war-row"><div class="w">'+esc(tm(x.ts))+'</div><div class="p"><b>'+esc(x.from_name||'Unknown')+'</b><span>+'+esc(x.from_phone)+'</span></div><div class="t">'+esc(x.body||'')+'</div></div>'; }).join('')
    :'<div style="padding:24px;text-align:center;color:var(--slate);font-size:13px">No messages in this period.</div>')+'</div>';
  return h;
}

/* =============================================================================================
   MASTER EDIT (8 Dec 2026, Ayush: "a new Tab named Master Edit ... for all Templates of all Projects ... we can edit like
   Templates can be made and edited in CP WhatsApp Monitoring. I want Edit only, not adding Templates" - projects = "All that
   we consider in WhatsApp Templates in Deliveries"). Lists every template on each Deliveries project's WhatsApp number
   (camp.wa_templates) and edits it AT META through the edge function wat-edit: the picture / video / PDF on top, the
   message, the footer and the buttons. Name, language and category are locked (Meta does not allow changing them). No new
   templates, no deleting. Meta checks every edit again (usually minutes); a drip keeps sending the template by its name, so
   once approved the new version goes out by itself. Every edit is logged (camp.wa_template_edits, from 20:15 IST 8 Dec).
   Who: super admins and the 'wat_edit' permission (Security > WhatsApp Templates: Master Edit).
   ============================================================================================= */
function watEditOk(){ if(state.super) return true; const m=(state.roles&&state.roles.modules)||[]; return m.indexOf('wat_edit')!==-1; }
function watTabs(){ return watEditOk()?WAT_TABS:WAT_TABS.slice(0,4); }
let WME={newStage:null,proj:null,q:'',st:'all',t:null,edits:null,media:null,mediaUrl:null,busy:false};
const WME_ST={APPROVED:['Approved','#15803d','#f0fdf4'],PENDING:['Waiting for Meta','#b45309','#fffbeb'],IN_APPEAL:['Waiting for Meta','#b45309','#fffbeb'],REJECTED:['Rejected','#b91c1c','#fef2f2'],PAUSED:['Paused by Meta','#b45309','#fffbeb'],DISABLED:['Disabled','#64748b','#f1f5f9']};
function wmeChip(s){ const x=WME_ST[String(s||'').toUpperCase()]||[s||'-','#64748b','#f1f5f9']; return '<span class="wme-chip" style="color:'+x[1]+';background:'+x[2]+'">'+esc(x[0])+'</span>'; }
async function wmeCall(body){ const {data:{session}}=await sb.auth.getSession(); let r;
  try{ r=await fetch(SUPABASE_URL+'/functions/v1/wat-edit',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+((session&&session.access_token)||''),'apikey':SUPABASE_KEY},body:JSON.stringify(body)}); }catch(e){ throw new Error('Master Edit could not reach its server function (wat-edit). If this stays, the function is not deployed yet.'); }
  const o=await r.json().catch(function(){ return {error:'No answer from the server ('+r.status+')'}; });
  if(!r.ok||o.error) throw new Error(o.error||('Failed ('+r.status+')')); return o; }
function wmeComp(t,type){ return (t.components||[]).filter(function(c){ return c.type===type; })[0]||null; }
function wmeFmt(text,ex){ let i=0; return esc(text||'').replace(/\{\{\s*([\w]+)\s*\}\}/g,function(m,k){ const v=(ex||[])[/^\d+$/.test(k)?(+k-1):i]; i++; return '<b class="wme-var">'+esc(v||('{{'+k+'}}'))+'</b>'; })
  .replace(/\*([^*\n]+)\*/g,'<b>$1</b>').replace(/(^|\s)_([^_\n]+)_/g,'$1<i>$2</i>').replace(/~([^~\n]+)~/g,'<s>$1</s>').replace(/\n/g,'<br>'); }
function wmeBodyEx(c){ const e=c&&c.example; if(!e) return []; if(e.body_text&&e.body_text[0]) return e.body_text[0]; if(e.body_text_named_params) return e.body_text_named_params.map(function(p){ return p.example; }); return []; }
// the WhatsApp look of Meta's components (cards and the editor preview)
function wmeBubble(t,img){ const h=wmeComp(t,'HEADER'), b=wmeComp(t,'BODY'), f=wmeComp(t,'FOOTER'), bt=wmeComp(t,'BUTTONS');
  const url=img!==undefined?img:(h&&h.example&&h.example.header_handle&&h.example.header_handle[0]);
  const head=!h?'':h.format==='TEXT'?'<div class="wme-ht">'+esc(h.text||'')+'</div>':h.format==='IMAGE'?(url?'<img src="'+esc(url)+'" alt="" loading="lazy">':'<div class="wme-media"><i class="fa-regular fa-image"></i></div>')
    :h.format==='VIDEO'?(url?'<video src="'+esc(url)+'#t=0.5" preload="metadata" muted playsinline></video>':'<div class="wme-media"><i class="fa-solid fa-play"></i></div>'):h.format==='DOCUMENT'?'<div class="wme-doc"><i class="fa-solid fa-file-pdf"></i> Document</div>':'';
  return '<div class="wme-b">'+head+'<div class="wme-tx">'+(b&&b.text?wmeFmt(b.text,wmeBodyEx(b)):'<span style="color:#94a3b8">Message…</span>')+'</div>'+(f&&f.text?'<div class="wme-ft">'+esc(f.text)+'</div>':'')+'<div class="wme-tm">10:30</div></div>'
    +((bt&&bt.buttons)||[]).map(function(x){ return '<div class="wme-btn"><i class="fa-solid fa-'+(x.type==='URL'?'arrow-up-right-from-square':x.type==='PHONE_NUMBER'?'phone':'reply')+'"></i> '+esc(x.text||'Button')+'</div>'; }).join(''); }
function wmeAccs(){ return wadProjects().map(function(p){ return {key:p.key,label:p.label,acc:wadAccOf(p),p:p}; }).filter(function(x){ return x.acc; }); }
async function watMaster(v,seg){
  setCrumb(['Growth & Strategy','WhatsApp Templates','Master Edit']);
  const head=WAT_CSS+WME_CSS+mHead('fa-comments','#16a34a','WhatsApp Templates')+mTabs('wa_templates',watTabs(),4);
  if(!watEditOk()){ v.innerHTML=head+'<div class="card card-pad">Master Edit is open only to people given "WhatsApp Templates: Master Edit" in Security.</div>'; return; }
  try{
    if(!WAT_DATA){ v.innerHTML=head+'<div class="loader"><div class="spin"></div></div>'; await watLoad(); if(PAGE!=='wa_templates') return; }
    if(!WAD){ v.innerHTML=head+'<div class="loader"><div class="spin"></div></div>'; await wadPrep(); if(PAGE!=='wa_templates') return; }
    const A=wmeAccs(); if(!A.length){ v.innerHTML=head+'<div class="card card-pad">No project WhatsApp numbers found.</div>'; return; }
    if(seg[1]&&seg[1]!=='new'){ const t=WAD.tpl.filter(function(x){ return x.id===String(seg[1]); })[0]; const a=t&&A.filter(function(x){ return x.acc.id===t.waba_id; })[0]; if(a) WME.proj=a.key; }
    const cur=A.filter(function(x){ return x.key===WME.proj; })[0]||A[0]; WME.proj=cur.key;
    if(!WAD.byAcc[cur.acc.id]){ v.innerHTML=head+'<div class="loader"><div class="spin"></div></div>'; await wadLoadAcc(cur.acc.id); if(PAGE!=='wa_templates') return; }
    v.innerHTML=head+'<div id="wmeBody"></div>';
    if(seg[1]==='new') return wmeEditor('new',cur);
    if(seg[1]) return wmeEditor(String(seg[1]));
    wmeList(A,cur);
  }catch(e){ v.innerHTML=head+'<div class="card card-pad" style="color:#b91c1c">Could not load: '+esc(String((e&&e.message)||e))+'</div>'; }
}
// sections (8 Dec 2026, Ayush): Enquiry, Qualified, OV, Site Visit, Miss OV (only if there). A template's stage comes from the
// templates sheet (its name in a stage's steps); if the sheet does not list it, from its name's ending (_enq, _ql, _ov, _sv/_isv, _mov).
// The rest (brochures, ask_question_*, hello_world...) go under 'Other templates' at the end.
const WME_SECS=['Enquiry','Qualified','OV','Site Visit','Miss OV'];
function wmeStageOf(p,name){ const n=String(name).toLowerCase(), base=function(x){ return x.replace(/(_v?d+)+$/,''); };
  let hit=null; ((p&&p.stages)||[]).forEach(function(s){ (s.steps||[]).forEach(function(st){ const m=String(st.name||'').toLowerCase(); if(m&&!hit&&(m===n)) hit=s.name; }); });
  if(!hit) ((p&&p.stages)||[]).forEach(function(s){ (s.steps||[]).forEach(function(st){ const m=String(st.name||'').toLowerCase(); if(m&&!hit&&base(m)===base(n)) hit=s.name; }); });
  if(hit){ const k=WME_SECS.filter(function(x){ return x.toLowerCase()===String(hit).toLowerCase(); })[0]; if(k) return k; }
  const b=base(n); return /_(mov|missov|miss_ov)$/.test(b)?'Miss OV':/_i?sv$/.test(b)?'Site Visit':/_ov$/.test(b)?'OV':/_(ql|qual|qualified)$/.test(b)?'Qualified':/_(enq|enquiry)$/.test(b)?'Enquiry':hit||'Other templates'; }
const WME_F=[['all','All'],['APPROVED','Approved'],['PENDING','Waiting for Meta'],['REJECTED','Rejected'],['PAUSED','Paused']];
function wmeList(A,cur){
  const B=$('wmeBody'); if(!B) return; const q=WME.q.toLowerCase();
  const all=WAD.tpl.filter(function(t){ return t.waba_id===cur.acc.id&&String(t.status).toUpperCase()!=='DELETED'; });
  const L=all.filter(function(t){ const s=String(t.status).toUpperCase(); return (WME.st==='all'||s===WME.st||(WME.st==='PENDING'&&s==='IN_APPEAL'))&&(!q||(t.name+' '+(((wmeComp(t,'BODY')||{}).text)||'')).toLowerCase().includes(q)); })
    .sort(function(a,b){ return a.name.localeCompare(b.name); });
  B.innerHTML='<div class="wat-top"><div class="wat-seg wat-seg-all">'+A.map(function(x){ return '<button class="'+(x.key===cur.key?'on':'')+'" onclick="WME.proj=\''+x.key+'\';navTo(\'wa_templates/4\')">'+esc(x.label)+'</button>'; }).join('')+'</div></div>'
    +'<div class="wme-bar"><div class="wme-search"><i class="fa-solid fa-magnifying-glass"></i><input placeholder="Search templates" value="'+esc(WME.q)+'" oninput="WME.q=this.value;wmeRe(this)"></div>'
    +'<button class="wme-new" onclick="WME.newStage=null;navTo(\'wa_templates/4/new\')"><i class="fa-solid fa-plus"></i> New template</button>'
    +'<div class="wme-chips">'+WME_F.map(function(x){ const n=x[0]==='all'?all.length:all.filter(function(t){ const s=String(t.status).toUpperCase(); return s===x[0]||(x[0]==='PENDING'&&s==='IN_APPEAL'); }).length;
      return '<button class="'+(WME.st===x[0]?'on':'')+'" onclick="WME.st=\''+x[0]+'\';wmeRe()">'+x[1]+' <b>'+n+'</b></button>'; }).join('')+'</div></div>'
    +'<div class="wme-help"><i class="fa-solid fa-circle-info"></i> Click a template to change its picture, message or buttons. The change goes to Meta for checking; once approved, every new send - drips included - uses it. <b>New template</b> makes one for this project (Meta checks it first); <b>Delete</b> is inside each template.</div>'
    +(setTimeout(function(){ wmeRefreshPending(all); },0),'')
    +(L.length?(function(){ const G={}; L.forEach(function(t){ const k=wmeStageOf(cur.p,t.name); (G[k]=G[k]||[]).push(t); });
      return WME_SECS.concat(Object.keys(G).filter(function(k){ return WME_SECS.indexOf(k)===-1&&k!=='Other templates'; }),['Other templates']).filter(function(k){ return G[k]; }).map(function(k){ const c=WAT_STAGE_COL[k.toLowerCase()]||'#64748b';
        return '<div class="wme-sec"><span style="background:'+c+'"></span>'+esc(k)+' <b>'+G[k].length+'</b>'+(k!=='Other templates'?'<button class="wme-secnew" onclick="WME.newStage=\''+k+'\';navTo(\'wa_templates/4/new\')"><i class="fa-solid fa-plus"></i> New '+esc(k)+' template</button>':'')+'</div><div class="wme-grid">'+G[k].map(wmeCard).join('')+'</div>'; }).join(''); })()
      :'<div class="card card-pad" style="text-align:center;color:var(--slate)">No template here</div>');
}
// templates waiting for Meta: ask Meta again each time the list opens, so an approval shows without waiting for the nightly sync (8 Dec 2026)
let WME_ASKED={};
function wmeRefreshPending(L){ const P=L.filter(function(t){ const s=String(t.status).toUpperCase(); return (s==='PENDING'||s==='IN_APPEAL')&&!WME_ASKED[t.id]; }).slice(0,15); if(!P.length) return;
  P.forEach(function(t){ WME_ASKED[t.id]=1; setTimeout(function(){ delete WME_ASKED[t.id]; },60000); });
  Promise.all(P.map(function(t){ return wmeCall({action:'get',template_id:t.id,status_only:true}).then(function(o){ const n=o.template; if(String(n.status)!==String(t.status)){ t.status=n.status; t.rejected_reason=n.rejected_reason&&n.rejected_reason!=='NONE'?n.rejected_reason:null; t.components=n.components||t.components; t.category=n.category||t.category; return 1; } }).catch(function(){}); }))
    .then(function(r){ if(r.some(Boolean)&&$('wmeBody')&&!document.querySelector('.wme-wrap')) wmeRe(); }); }
function wmeCard(t){ return '<div class="wme-card" onclick="navTo(\'wa_templates/4/'+t.id+'\')"><div class="wme-cp">'+wmeBubble(t)+'</div><div class="wme-cb"><b title="'+esc(t.name)+'">'+esc(t.name)+'</b>'+wmeChip(t.status)+'</div>'
      +'<div class="wme-cm">'+esc(t.category==='UTILITY'?'Information':t.category==='MARKETING'?'Promotional':(t.category||''))+' · '+esc(t.language||'')+(t.rejected_reason&&t.rejected_reason!=='NONE'?'<span style="color:#b91c1c"> · '+esc(t.rejected_reason)+'</span>':'')+'</div></div>'; }
window.wmeRe=function(inp){ const A=wmeAccs(), cur=A.filter(function(x){ return x.key===WME.proj; })[0]||A[0]; wmeList(A,cur);
  if(inp){ const i=document.querySelector('.wme-search input'); if(i){ i.focus(); i.setSelectionRange(i.value.length,i.value.length); } } };

/* ---- the editor: the CP WhatsApp Monitoring steps, on Meta's own components ---- */
async function wmeEditor(id,cur){
  const B=$('wmeBody'); B.innerHTML='<div class="loader"><div class="spin"></div></div>';
  const isNew=id==='new';
  let o; try{ o=isNew?{template:{name:'',status:'NEW',category:'MARKETING',language:'en',components:[{type:'BODY',text:''}]},account:cur.label,edits:[]}:await wmeCall({action:'get',template_id:id}); }catch(e){ B.innerHTML='<div class="card card-pad" style="color:#b91c1c">'+esc(e.message)+' <a href="javascript:void(0)" onclick="navTo(\'wa_templates/4\')">Back</a></div>'; return; }
  const t=o.template, h=wmeComp(t,'HEADER'), b=wmeComp(t,'BODY'), f=wmeComp(t,'FOOTER'), bt=wmeComp(t,'BUTTONS');
  const named=!!(b&&b.example&&b.example.body_text_named_params);
  WME.edits=o.edits; WME.media=null; WME.mediaUrl=null;
  WME.t={isNew:isNew,waba:isNew?cur.acc.id:null,proj:isNew?cur.label:null,stage:isNew?(WME.newStage||'Enquiry'):null,id:isNew?null:id,name:t.name,status:t.status,category:t.category,language:t.language,account:o.account,named:named,rejected:t.rejected_reason,
    other:(t.components||[]).filter(function(c){ return ['HEADER','BODY','FOOTER','BUTTONS'].indexOf(c.type)===-1; }),
    hType:h?String(h.format).toLowerCase():'none', hText:h&&h.format==='TEXT'?h.text||'':'', hTextEx:h&&h.example&&h.example.header_text?h.example.header_text[0]:'',
    hUrl:h&&h.example&&h.example.header_handle?h.example.header_handle[0]:null, hFormat0:h?h.format:null,
    body:b?b.text||'':'', ex:wmeBodyEx(b).slice(), exNames:named?b.example.body_text_named_params.map(function(p){ return p.param_name; }):null,
    footer:f?f.text||'':'', buttons:bt?JSON.parse(JSON.stringify(bt.buttons||[])):[]};
  const T=WME.t, ro=['CAROUSEL','LIMITED_TIME_OFFER'].some(function(k){ return T.other.some(function(c){ return c.type===k; }); });
  const pend=String(T.status).toUpperCase()==='PENDING';
  const n30=(o.edits||[]).filter(function(x){ return x.result!=='refused'; }).length, last=(o.edits||[]).filter(function(x){ return x.result!=='refused'; })[0];
  const step=function(n,a,s){ return '<div class="wme-step"><i>'+n+'</i><div><b>'+a+'</b>'+(s?'<span>'+s+'</span>':'')+'</div></div>'; };
  B.innerHTML='<div class="wme-bar"><button class="wme-back" onclick="navTo(\'wa_templates/4\')"><i class="fa-solid fa-arrow-left"></i> All templates</button><b style="font-size:15px">'+(T.isNew?'New template':esc(T.name))+'</b>'+(T.isNew?'':wmeChip(T.status))+'<span class="wme-sub">'+esc(T.account)+'</span>'+(T.isNew?'':'<button class="wme-del" onclick="wmeDelete()"><i class="fa-regular fa-trash-can"></i> Delete</button>')+'</div>'
    
    +(T.rejected&&T.rejected!=='NONE'?'<div class="wme-help warn"><i class="fa-solid fa-triangle-exclamation"></i> Meta said: '+esc(T.rejected)+' - change it and save again.</div>':'')
    +(pend?'<div class="wme-help warn"><i class="fa-regular fa-clock"></i> Meta is checking this template. It can be changed again once Meta has decided.</div>':'')
    +(ro?'<div class="wme-help warn"><i class="fa-solid fa-lock"></i> Carousel and offer templates cannot be changed here.</div>':'')
    +'<div class="wme-wrap"><div class="wme-form'+(ro||pend?' ro':'')+'">'
    +(T.isNew?step(1,'Template','Name, type and language cannot be changed after it is made')+wmeNewHead():step(1,'Template','Fixed at Meta - cannot be changed')
    +'<div class="wme-fb"><div class="wme-kv"><div><span>Name</span><b>'+esc(T.name)+'</b></div><div><span>Type</span><b>'+esc(T.category==='UTILITY'?'Information':T.category==='MARKETING'?'Promotional':T.category)+'</b></div><div><span>Language</span><b>'+esc(T.language)+'</b></div>'
    +'<div><span>Edits in 30 days</span><b>'+(o.edits==null?'—':n30+' of 10')+'</b></div></div>'
    +(last?'<div class="wme-sub" style="margin-top:6px">Last changed '+esc(fmtDate(last.edited_at))+' by '+esc(String(last.edited_by).split('@')[0])+'</div>':'')+'</div>')
    +step(2,'Picture on top','Photo, video, PDF, a title or nothing')
    +'<div class="wme-fb"><div class="wme-ht2" id="wmeHseg">'+[['none','fa-solid fa-ban','None'],['image','fa-regular fa-image','Photo'],['video','fa-solid fa-video','Video'],['document','fa-solid fa-file-pdf','PDF'],['text','fa-solid fa-heading','Title']]
      .map(function(x){ return '<button data-h="'+x[0]+'" onclick="WME.t.hType=\''+x[0]+'\';wmeHead()"><i class="'+x[1]+'"></i><b>'+x[2]+'</b></button>'; }).join('')+'</div><div id="wmeHead"></div></div>'
    +step(3,'Message')
    +'<div class="wme-fb"><div class="wme-tb"><button title="Bold" onclick="wmeWrap(\'*\')"><b>B</b></button><button title="Italic" onclick="wmeWrap(\'_\')"><i>I</i></button><button title="Strike" onclick="wmeWrap(\'~\')"><s>S</s></button>'
    +(T.named?'':'<span></span><button class="wme-fld" onclick="wmeVar()"><i class="fa-solid fa-plus"></i> Detail that changes per person</button>')+'</div>'
    +'<textarea id="wmeTxt" class="wme-in wme-ta" rows="8" maxlength="1024" oninput="WME.t.body=this.value;wmePrev()">'+esc(T.body)+'</textarea><div class="wme-cnt" id="wmeCnt"></div><div id="wmeVars"></div>'
    +'<label class="wme-l">Small grey line at the bottom <span>optional, 60 characters</span></label><input class="wme-in" maxlength="60" value="'+esc(T.footer)+'" oninput="WME.t.footer=this.value;wmePrev()"></div>'
    +step(4,'Buttons','What the customer can tap')
    +'<div class="wme-fb"><div id="wmeBtns"></div><div class="wme-addb"><button onclick="wmeBtnAdd(\'URL\')"><i class="fa-solid fa-arrow-up-right-from-square"></i> Website</button><button onclick="wmeBtnAdd(\'PHONE_NUMBER\')"><i class="fa-solid fa-phone"></i> Call</button><button onclick="wmeBtnAdd(\'QUICK_REPLY\')"><i class="fa-solid fa-reply"></i> Quick reply</button></div></div>'
    +'</div><div class="wme-side"><div class="wme-pt">How the customer sees it</div><div class="wme-phone"><div class="wme-phh"><i class="fa-solid fa-arrow-left"></i><b>'+esc(T.account)+'</b></div><div id="wmePrev"></div></div><div class="wme-chk" id="wmeChk"></div>'
    +(ro?'':'<button class="wme-save" id="wmeSave" onclick="wmeSave()"'+(pend?' disabled':'')+'><i class="fa-solid fa-paper-plane"></i> Save and send to Meta</button>')
    +((o.edits||[]).length?'<div class="wme-log"><b>Changes in the last 30 days</b>'+o.edits.map(function(x){ return '<div><span>'+esc(fmtDate(x.edited_at))+'</span> '+esc(String(x.edited_by).split('@')[0])+' · '+esc(x.result||'')+(x.error?'<em>'+esc(x.error)+'</em>':'')+'</div>'; }).join('')+'</div>':'')
    +'</div></div>';
  wmeHead();
}
// new template: name (stage ending added, as the drips are named), type, language
const WME_SUF={'Enquiry':'_enq','Qualified':'_ql','OV':'_ov','Site Visit':'_sv','Miss OV':'_mov'};
function wmeNewHead(){ const T=WME.t;
  return '<div class="wme-fb"><div class="wme-kv wme-kv-new"><div><span>Stage</span><select class="wme-in" onchange="wmeNewStage(this.value)">'+WME_SECS.concat(['Other templates']).map(function(k){ return '<option'+(k===T.stage?' selected':'')+'>'+esc(k)+'</option>'; }).join('')+'</select></div>'
    +'<div style="grid-column:span 2"><span>Name <em style="font-style:normal;color:#94a3b8">small letters, numbers, _</em></span><input id="wmeName" class="wme-in" maxlength="80" placeholder="e.g. dgn_site_photos'+esc(WME_SUF[T.stage]||'')+'" value="'+esc(T.name)+'" oninput="wmeNameIn(this)"></div>'
    +'<div><span>Type</span><select class="wme-in" onchange="WME.t.category=this.value"><option value="MARKETING"'+(T.category==='MARKETING'?' selected':'')+'>Promotional</option><option value="UTILITY"'+(T.category==='UTILITY'?' selected':'')+'>Information</option></select></div>'
    +'<div><span>Language</span><select class="wme-in" onchange="WME.t.language=this.value">'+[['en','English'],['en_US','English (US)'],['hi','Hindi'],['bn','Bengali']].map(function(x){ return '<option value="'+x[0]+'"'+(T.language===x[0]?' selected':'')+'>'+x[1]+'</option>'; }).join('')+'</select></div></div>'
    +'<div class="wme-sub" style="margin-top:6px">The name decides the section: it ends with '+Object.keys(WME_SUF).map(function(k){ return '<b>'+WME_SUF[k]+'</b> ('+k+')'; }).join(', ')+'. A deleted name cannot be used again for 30 days.</div></div>'; }
window.wmeNameIn=function(i){ const v=i.value.toLowerCase().replace(/[\s-]+/g,'_').replace(/[^a-z0-9_]/g,''); if(v!==i.value){ const p=i.selectionStart; i.value=v; i.setSelectionRange(p,p); } WME.t.name=v; wmeCheck(); };
window.wmeNewStage=function(k){ const T=WME.t, old=WME_SUF[T.stage]||'', nw=WME_SUF[k]||''; T.stage=k;
  let n=T.name; if(old&&n.slice(-old.length)===old) n=n.slice(0,-old.length); if(n&&nw) n=n+nw; T.name=n; const i=$('wmeName'); if(i){ i.value=n; i.placeholder='e.g. dgn_site_photos'+nw; } wmeCheck(); };
// delete at Meta (8 Dec 2026): type the name to confirm; warns when the templates sheet (the drips) uses it
window.wmeDelete=async function(){ const T=WME.t; if(WME.busy) return;
  const inFlow=(WAT_DATA&&WAT_DATA.projects||[]).some(function(p){ return (p.stages||[]).some(function(s){ return (s.steps||[]).some(function(st){ return String(st.name||'').toLowerCase()===String(T.name).toLowerCase(); }); }); });
  const typed=prompt((inFlow?'WARNING: the drips in the templates sheet use this template. After deleting, those messages will fail.\n\n':'')+'Delete "'+T.name+'" at Meta for good? It cannot be undone, and the name cannot be used again for 30 days.\n\nType the template name to confirm:');
  if(typed==null) return; if(typed.trim()!==T.name) return toast('The name did not match - nothing deleted','warn');
  WME.busy=true; try{ await wmeCall({action:'delete',template_id:T.id,confirm_name:T.name});
    const x=WAD.tpl.filter(function(y){ return y.id===T.id; })[0]; if(x) x.status='DELETED';
    toast('Deleted at Meta','ok'); WME.busy=false; navTo('wa_templates/4'); }
  catch(e){ WME.busy=false; toast(String(e.message||e),'err'); } };
window.wmeHead=function(){ const T=WME.t, H=$('wmeHead'); if(!H) return;
  document.querySelectorAll('#wmeHseg button').forEach(function(x){ x.classList.toggle('on',x.dataset.h===T.hType); });
  const same=T.hFormat0&&T.hFormat0.toLowerCase()===T.hType;
  H.innerHTML=T.hType==='none'?'':T.hType==='text'?'<input class="wme-in" style="margin-top:10px" maxlength="60" placeholder="Title (60 characters)" value="'+esc(T.hText)+'" oninput="WME.t.hText=this.value;wmePrev()">'
    :'<label class="wme-drop"><input type="file" hidden accept="'+(T.hType==='image'?'image/jpeg,image/png':T.hType==='video'?'video/mp4':'application/pdf')+'" onchange="wmeMedia(this)">'
      +(WME.media&&WME.media.kind===T.hType?'<i class="fa-solid fa-circle-check" style="color:#16a34a"></i><b>'+esc(WME.media.name)+'</b><span>New file - click to choose another</span>'
        :same&&T.hUrl?'<i class="fa-solid fa-circle-check" style="color:#16a34a"></i><b>Current '+(T.hType==='document'?'PDF':T.hType)+' is kept</b><span>Click to replace it</span>'
        :'<i class="fa-solid fa-cloud-arrow-up"></i><b>Click to upload the '+(T.hType==='document'?'PDF':T.hType==='image'?'photo':'video')+'</b><span>'+(T.hType==='image'?'JPG or PNG, up to 5 MB':T.hType==='video'?'MP4, up to 16 MB':'PDF, up to 30 MB')+'</span>')+'</label>';
  wmeBtns(); };
window.wmeMedia=function(inp){ const f=inp.files[0]; if(!f) return; const T=WME.t, lim=T.hType==='image'?5:T.hType==='video'?16:30;
  if(f.size>lim*1048576){ toast('Too large - the limit is '+lim+' MB','warn'); return; }
  const r=new FileReader(); r.onload=function(){ WME.media={name:f.name,mime:f.type||'application/octet-stream',b64:String(r.result).split(',')[1],kind:T.hType}; WME.mediaUrl=URL.createObjectURL(f); wmeHead(); }; r.readAsDataURL(f); };
window.wmeWrap=function(ch){ const ta=$('wmeTxt'); const a=ta.selectionStart, z=ta.selectionEnd, s=ta.value.slice(a,z)||'text';
  ta.value=ta.value.slice(0,a)+ch+s+ch+ta.value.slice(z); WME.t.body=ta.value; ta.focus(); ta.setSelectionRange(a+1,a+1+s.length); wmePrev(); };
window.wmeVar=function(){ const ta=$('wmeTxt'); const used=(ta.value.match(/\{\{(\d+)\}\}/g)||[]).map(function(x){ return +x.replace(/\D/g,''); }); const n=(used.length?Math.max.apply(null,used):0)+1;
  const p=ta.selectionStart||ta.value.length; ta.value=ta.value.slice(0,p)+'{{'+n+'}}'+ta.value.slice(p); WME.t.body=ta.value; ta.focus(); wmePrev(); };
function wmeVarsIn(){ const T=WME.t; if(T.named) return (T.body.match(/\{\{\s*(\w+)\s*\}\}/g)||[]).map(function(x){ return x.replace(/[{}\s]/g,''); }).filter(function(k,i,a){ return a.indexOf(k)===i; });
  const ns=(T.body.match(/\{\{(\d+)\}\}/g)||[]).map(function(x){ return +x.replace(/\D/g,''); }); return ns.filter(function(n,i){ return ns.indexOf(n)===i; }).sort(function(a,b){ return a-b; }); }
function wmeImg(){ const T=WME.t; return (WME.media&&WME.media.kind===T.hType&&WME.mediaUrl)||((T.hFormat0||'').toLowerCase()===T.hType?T.hUrl:''); }
window.wmePrev=function(){ const T=WME.t, P=$('wmePrev'); if(!P) return;
  const vs=wmeVarsIn(), V=$('wmeVars');
  if(V) V.innerHTML=vs.length?'<div class="wme-vars"><div class="h">Example Meta sees for each detail</div>'+vs.map(function(k,i){ const idx=T.named?(T.exNames||[]).indexOf(k):k-1; return '<div><b>{{'+esc(String(k))+'}}</b><input class="wme-in" placeholder="e.g. Rahul" value="'+esc((T.ex||[])[idx<0?i:idx]||'')+'" oninput="wmeEx('+(T.named?'\''+esc(String(k))+'\'':k)+',this.value)"></div>'; }).join('')+'</div>':'';
  const C=$('wmeCnt'); if(C) C.textContent=T.body.length+' / 1024';
  P.innerHTML=wmeBubble({components:wmeBuild()},wmeImg());
  wmeCheck(); };
window.wmeEx=function(k,val){ const T=WME.t; if(T.named){ let i=(T.exNames||[]).indexOf(k); if(i<0){ T.exNames=(T.exNames||[]).concat([k]); i=T.exNames.length-1; } T.ex[i]=val; } else T.ex[k-1]=val; wmeCheck(); const P=$('wmePrev'); if(P) P.innerHTML=wmeBubble({components:wmeBuild()},wmeImg()); };
function wmeBtns(){ const E=$('wmeBtns'); if(!E) return; const T=WME.t, ed={QUICK_REPLY:1,URL:1,PHONE_NUMBER:1};
  E.innerHTML=T.buttons.map(function(x,i){ if(!ed[x.type]) return '<div class="wme-btnr lock"><span class="k"><i class="fa-solid fa-lock"></i> '+esc(String(x.type).replace(/_/g,' ').toLowerCase())+'</span><span>'+esc(x.text||'')+'</span><span class="wme-sub">kept as it is</span><span></span></div>';
    const dyn=x.type==='URL'&&/\{\{1\}\}/.test(x.url||'');
    return '<div class="wme-btnr"><span class="k"><i class="fa-solid fa-'+(x.type==='URL'?'arrow-up-right-from-square':x.type==='PHONE_NUMBER'?'phone':'reply')+'"></i> '+(x.type==='URL'?'Website':x.type==='PHONE_NUMBER'?'Call':'Quick reply')+'</span>'
      +'<input class="wme-in" maxlength="25" placeholder="Button text" value="'+esc(x.text||'')+'" oninput="WME.t.buttons['+i+'].text=this.value;wmePrev()">'
      +(x.type==='URL'?'<input class="wme-in" placeholder="https://…"'+(dyn?' title="Ends with {{1}}: the end of the link is added for each person"':'')+' value="'+esc(x.url||'')+'" oninput="WME.t.buttons['+i+'].url=this.value;wmeCheck()">'
        :x.type==='PHONE_NUMBER'?'<input class="wme-in" placeholder="+91 …" value="'+esc(x.phone_number||'')+'" oninput="WME.t.buttons['+i+'].phone_number=this.value;wmeCheck()">':'<span></span>')
      +'<button class="wme-x" title="Remove" onclick="WME.t.buttons.splice('+i+',1);wmeBtns()"><i class="fa-solid fa-xmark"></i></button></div>'; }).join('');
  wmePrev(); }
window.wmeBtnAdd=function(type){ const L=WME.t.buttons; if(L.length>=10) return toast('Up to 10 buttons','warn');
  if(type==='URL'&&L.filter(function(x){ return x.type==='URL'; }).length>=2) return toast('At most 2 website buttons','warn');
  if(type==='PHONE_NUMBER'&&L.some(function(x){ return x.type==='PHONE_NUMBER'; })) return toast('Only 1 call button','warn');
  L.push(type==='URL'?{type:type,text:'',url:''}:type==='PHONE_NUMBER'?{type:type,text:'',phone_number:''}:{type:type,text:''}); wmeBtns(); };
// Meta's components from the form (the server adds the upload handle for a picture / video / PDF on top)
function wmeBuild(){ const T=WME.t, out=[];
  if(T.hType==='text') out.push(Object.assign({type:'HEADER',format:'TEXT',text:T.hText},/\{\{1\}\}/.test(T.hText)&&T.hTextEx?{example:{header_text:[T.hTextEx]}}:{}));
  else if(T.hType!=='none') out.push({type:'HEADER',format:T.hType.toUpperCase()});
  const vs=wmeVarsIn(), body={type:'BODY',text:T.body};
  if(vs.length){ if(T.named) body.example={body_text_named_params:vs.map(function(k){ const i=(T.exNames||[]).indexOf(k); return {param_name:k,example:(T.ex||[])[i]||''}; })};
    else body.example={body_text:[vs.map(function(n){ return (T.ex||[])[n-1]||''; })]}; }
  out.push(body);
  if(String(T.footer||'').trim()) out.push({type:'FOOTER',text:T.footer});
  if(T.buttons.length) out.push({type:'BUTTONS',buttons:T.buttons.map(function(x){ const y=JSON.parse(JSON.stringify(x)); if(y.type==='PHONE_NUMBER') y.phone_number=String(y.phone_number||'').replace(/[\s-]/g,''); return y; })});
  return out.concat(T.other); }
function wmeChecks(){ const T=WME.t, L=[], vs=wmeVarsIn();
  if(T.isNew) L.push(['Name given',/^[a-z0-9_]{3,}$/.test(T.name||''),'Give the template a name (small letters, numbers and _)']);
  if(['image','video','document'].indexOf(T.hType)!==-1) L.push(['File on top',!!(WME.media&&WME.media.kind===T.hType)||((T.hFormat0||'').toLowerCase()===T.hType&&!!T.hUrl),'Upload the file for the top of the message']);
  if(T.hType==='text') L.push(['Title written',!!String(T.hText).trim(),'Write the title']);
  L.push(['Message written',!!String(T.body).trim(),'Write the message']);
  if(vs.length) L.push(['Example for every detail',vs.every(function(k,i){ const idx=T.named?(T.exNames||[]).indexOf(k):k-1; return String((T.ex||[])[idx<0?i:idx]||'').trim(); }),'Give an example for every detail ({{…}})']);
  if(T.buttons.length) L.push(['Buttons complete',T.buttons.every(function(x){ if(['QUICK_REPLY','URL','PHONE_NUMBER'].indexOf(x.type)===-1) return true; return String(x.text||'').trim()&&(x.type!=='URL'||/^https?:\/\/\S+\.\S+/.test(x.url||''))&&(x.type!=='PHONE_NUMBER'||/^\+?\d{10,15}$/.test(String(x.phone_number||'').replace(/[\s-]/g,''))); }),'Every button needs its text, and a full link or phone number']);
  return L; }
window.wmeCheck=function(){ const C=$('wmeChk'); if(!C) return; const L=wmeChecks();
  C.innerHTML='<b>'+(L.every(function(x){ return x[1]; })?'<i class="fa-solid fa-circle-check" style="color:#16a34a"></i> Ready to send to Meta':'Before you save')+'</b>'+L.map(function(x){ return '<div class="'+(x[1]?'ok':'')+'"><i class="fa-'+(x[1]?'solid fa-check':'regular fa-circle')+'"></i> '+esc(x[0])+'</div>'; }).join(''); };
window.wmeSave=async function(){ if(WME.busy) return; const bad=wmeChecks().filter(function(x){ return !x[1]; })[0]; if(bad) return toast(bad[2],'warn');
  const T=WME.t;
  if(T.isNew){ if(!/^[a-z0-9_]{3,}$/.test(T.name)) return toast('Name: small letters, numbers and _ only','warn');
    if(WAD.tpl.some(function(y){ return y.waba_id===T.waba&&y.name===T.name&&y.language===T.language&&String(y.status).toUpperCase()!=='DELETED'; })) return toast('This project already has a template called '+T.name,'warn');
    if(!confirm('Make the new template "'+T.name+'" on '+T.proj+' and send it to Meta?\n\nMeta checks it first (usually minutes, sometimes a day). It can be sent once approved.')) return; }
  else if(!confirm('Send the changed "'+T.name+'" to Meta?\n\nMeta checks it again (usually minutes). Once approved, every new send uses the new version. Meta allows about 1 change a day and 10 in 30 days for an approved template.')) return;
  WME.busy=true; const btn=$('wmeSave'); if(btn){ btn.disabled=true; btn.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i> Sending to Meta…'; }
  try{ const o=await wmeCall(Object.assign(T.isNew?{action:'create',waba_id:T.waba,name:T.name,language:T.language,category:T.category}:{action:'edit',template_id:T.id},{components:wmeBuild(),media:WME.media&&WME.media.kind===T.hType?{name:WME.media.name,mime:WME.media.mime,b64:WME.media.b64}:null}));
    if(T.isNew){ const nt=o.template; WAD.tpl.push({id:String(nt.id),waba_id:T.waba,name:nt.name||T.name,language:nt.language||T.language,status:nt.status||'PENDING',category:nt.category||T.category,components:nt.components||wmeBuild(),rejected_reason:null});
      toast('Made - Meta is checking it','ok'); WME.busy=false; WME.st='all'; navTo('wa_templates/4'); return; }
    const x=WAD.tpl.filter(function(y){ return y.id===T.id; })[0]; if(x){ x.status=o.template.status; x.components=o.template.components; x.rejected_reason=o.template.rejected_reason||null; }
    toast(String(o.template.status).toUpperCase()==='APPROVED'?'Saved - approved by Meta':'Saved - Meta is checking it','ok'); WME.busy=false; navTo('wa_templates/4'); }
  catch(e){ WME.busy=false; toast(String(e.message||e),'err'); if(btn){ btn.disabled=false; btn.innerHTML='<i class="fa-solid fa-paper-plane"></i> Save and send to Meta'; } } };
const WME_CSS='<style>'
+'.wme-bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:0 0 12px}.wme-sub{font-size:12px;color:var(--slate)}'
+'.wme-search{display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:10px;padding:0 12px;background:#fff;flex:1 1 220px;max-width:300px;height:38px}.wme-search input{border:0;outline:0;font:inherit;font-size:13px;flex:1;background:transparent}.wme-search i{color:#94a3b8}'
+'.wme-chips{display:flex;flex-wrap:wrap;gap:6px}.wme-chips button{border:1px solid var(--line);background:#fff;font:inherit;font-size:12.5px;font-weight:600;color:#334155;padding:6px 13px;border-radius:999px;cursor:pointer}.wme-chips button b{color:#94a3b8;margin-left:2px}.wme-chips button.on{background:#0f172a;color:#fff;border-color:#0f172a}.wme-chips button.on b{color:#cbd5e1}'
+'.wme-help{display:flex;gap:9px;align-items:flex-start;background:#f0f9ff;border:1px solid #e0f2fe;color:#075985;border-radius:10px;padding:9px 13px;font-size:12.5px;line-height:1.5;margin:0 0 12px}.wme-help.warn{background:#fffbeb;border-color:#fde68a;color:#92400e}.wme-help>i{margin-top:3px}'
+'.wme-sec{display:flex;align-items:center;gap:9px;font-size:15px;font-weight:700;color:#0f172a;margin:20px 0 10px}.wme-sec:first-of-type{margin-top:4px}.wme-sec span{width:10px;height:10px;border-radius:50%}.wme-sec b{font-size:12px;color:#64748b;background:#f1f5f9;border-radius:999px;padding:1px 9px}'
+'.wme-new{border:0;background:#0f766e;color:#fff;font:inherit;font-size:13px;font-weight:700;padding:0 16px;height:38px;border-radius:10px;cursor:pointer}.wme-secnew{margin-left:auto;border:1px dashed #cbd5e1;background:#fff;font:inherit;font-size:12px;font-weight:600;color:#475569;padding:5px 12px;border-radius:999px;cursor:pointer}.wme-secnew:hover{border-color:#0f766e;color:#0f766e}'
+'.wme-del{margin-left:auto;border:1px solid #fecaca;background:#fff;color:#b91c1c;font:inherit;font-size:12.5px;font-weight:600;padding:7px 13px;border-radius:9px;cursor:pointer}.wme-del:hover{background:#fef2f2}.wme-kv-new{grid-template-columns:repeat(5,minmax(0,1fr))}.wme-kv-new>div{background:transparent;padding:0}.wme-kv-new select.wme-in{margin-top:3px}.wme-kv-new input.wme-in{margin-top:3px}'
+'.wme-chip{display:inline-block;font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:999px;white-space:nowrap}'
+'.wme-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px}.wme-card{background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden;cursor:pointer;transition:box-shadow .12s,transform .12s}.wme-card:hover{box-shadow:0 8px 22px rgba(15,23,42,.1);transform:translateY(-1px)}'
+'.wme-cp{background:#efeae2;padding:14px;height:250px;overflow:hidden;position:relative}.wme-cp:after{content:"";position:absolute;left:0;right:0;bottom:0;height:36px;background:linear-gradient(transparent,#efeae2)}.wme-cp .wme-b{max-width:none;font-size:12px}.wme-cp .wme-tx{font-size:12px;line-height:1.35}.wme-cp img,.wme-cp video{max-height:120px;object-fit:cover}.wme-cp .wme-btn{max-width:none;font-size:12px;padding:6px}'
+'.wme-cb{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:11px 13px 0}.wme-cb b{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.wme-cm{font-size:11.5px;color:#64748b;padding:4px 13px 11px}'
+'.wme-b{background:#fff;border-radius:0 9px 9px 9px;padding:4px;box-shadow:0 1px 1px rgba(0,0,0,.08);max-width:300px}.wme-b img,.wme-b video{width:100%;border-radius:7px;display:block}.wme-media{height:140px;border-radius:7px;background:linear-gradient(135deg,#cbd5e1,#94a3b8);display:flex;align-items:center;justify-content:center;font-size:28px;color:#fff}'
+'.wme-doc{background:#f1f5f9;border-radius:7px;padding:12px;font-size:12.5px;font-weight:600}.wme-doc i{color:#dc2626}.wme-ht{font-weight:700;padding:6px 6px 0;font-size:14px}.wme-tx{padding:6px;font-size:13.5px;line-height:1.4;word-wrap:break-word}.wme-ft{padding:0 6px;font-size:11.5px;color:#8696a0}.wme-tm{text-align:right;font-size:10.5px;color:#8696a0;padding:0 6px 2px}'
+'.wme-btn{background:#fff;border-radius:9px;margin-top:3px;max-width:300px;text-align:center;padding:9px;color:#0284c7;font-size:13.5px;box-shadow:0 1px 1px rgba(0,0,0,.08)}.wme-var{background:#e0e7ff;color:#3730a3;border-radius:4px;padding:0 3px;font-weight:600}'
+'.wme-back{border:1px solid var(--line);background:#fff;border-radius:9px;padding:7px 12px;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer}'
+'.wme-wrap{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:20px}.wme-form{background:#fff;border:1px solid var(--line);border-radius:14px;padding:6px 0 10px}.wme-form.ro{pointer-events:none;opacity:.7}'
+'.wme-step{display:flex;gap:11px;align-items:center;padding:16px 20px 4px}.wme-step>i{font-style:normal;width:26px;height:26px;flex:none;border-radius:50%;background:#0f766e;color:#fff;font-size:12.5px;font-weight:700;display:flex;align-items:center;justify-content:center}.wme-step b{display:block;font-size:14.5px}.wme-step span{display:block;font-size:12px;color:#64748b}'
+'.wme-fb{padding:6px 20px 16px 57px;border-bottom:1px solid #f1f5f9}.wme-fb:last-child{border-bottom:0}'
+'.wme-kv{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.wme-kv>div{background:#f8fafc;border-radius:10px;padding:8px 10px}.wme-kv span{display:block;font-size:11px;color:#64748b}.wme-kv b{font-size:13px;word-break:break-all}'
+'.wme-ht2{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}.wme-ht2 button{border:1.5px solid var(--line);background:#fff;border-radius:11px;padding:11px 6px;cursor:pointer;font:inherit;display:flex;flex-direction:column;align-items:center;gap:4px}.wme-ht2 i{font-size:16px;color:#64748b}.wme-ht2 b{font-size:12.5px}.wme-ht2 button.on{border-color:#0f766e;background:#f0fdfa}.wme-ht2 button.on i{color:#0f766e}'
+'.wme-drop{display:flex;flex-direction:column;align-items:center;gap:3px;border:2px dashed #cbd5e1;border-radius:12px;padding:16px;margin-top:10px;cursor:pointer;text-align:center}.wme-drop:hover{border-color:#0f766e;background:#f0fdfa}.wme-drop i{font-size:20px;color:#0f766e}.wme-drop b{font-size:13px}.wme-drop span{font-size:11.5px;color:#64748b}'
+'.wme-tb{display:flex;flex-wrap:wrap;align-items:center;gap:5px;border:1px solid var(--line);border-bottom:0;border-radius:10px 10px 0 0;padding:6px 8px;background:#f8fafc}.wme-tb>button{border:0;background:transparent;width:30px;height:28px;border-radius:6px;cursor:pointer;font-size:13px}.wme-tb>button:hover{background:#e2e8f0}.wme-tb>span{width:1px;height:18px;background:#cbd5e1;margin:0 4px}'
+'.wme-tb .wme-fld{width:auto!important;border:1px solid #c7d2fe!important;background:#eef2ff!important;color:#4338ca;font-size:11.5px!important;font-weight:600;padding:0 10px;border-radius:999px!important;height:26px!important}'
+'.wme-in{width:100%;box-sizing:border-box;min-height:38px;border:1px solid var(--line);border-radius:9px;padding:8px 10px;font:inherit;font-size:13px;background:#fff}.wme-in:focus{outline:none;border-color:#0f766e;box-shadow:0 0 0 3px rgba(15,118,110,.13)}.wme-ta{border-radius:0 0 10px 10px;line-height:1.5;resize:vertical}'
+'.wme-cnt{text-align:right;font-size:11px;color:#94a3b8;margin-top:3px}.wme-l{display:block;font-size:12px;font-weight:600;color:#475569;margin:12px 0 5px}.wme-l span{font-weight:400;color:#94a3b8}'
+'.wme-vars{border:1px solid #e0e7ff;background:#f8faff;border-radius:10px;padding:8px 10px;margin-top:6px}.wme-vars .h{font-size:11.5px;color:#64748b;font-weight:600}.wme-vars>div:not(.h){display:grid;grid-template-columns:70px 1fr;gap:8px;align-items:center;margin-top:6px}.wme-vars b{color:#4338ca;font-size:12.5px}'
+'.wme-btnr{display:grid;grid-template-columns:110px 1fr 1fr 36px;gap:8px;align-items:center;margin-bottom:8px;background:#f8fafc;border:1px solid var(--line);border-radius:10px;padding:8px}.wme-btnr .k{font-size:12px;font-weight:700;color:#0f766e;text-transform:capitalize}.wme-btnr.lock{opacity:.75;font-size:12.5px}'
+'.wme-x{width:34px;height:34px;border:1px solid var(--line);background:#fff;border-radius:9px;cursor:pointer;color:#475569}'
+'.wme-addb{display:flex;gap:8px;flex-wrap:wrap}.wme-addb button{border:1.5px dashed #cbd5e1;background:#fff;border-radius:10px;padding:8px 14px;font:inherit;font-size:12.5px;font-weight:600;color:#334155;cursor:pointer}.wme-addb button:hover{border-color:#0f766e;color:#0f766e}'
+'.wme-side{position:sticky;top:76px;align-self:start}.wme-pt{font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px;text-align:center}'
+'.wme-phone{background:#efeae2;border-radius:26px;padding:0 12px 18px;min-height:340px;border:9px solid #111827;overflow:hidden}.wme-phh{display:flex;gap:10px;align-items:center;background:#075e54;color:#fff;margin:0 -12px 14px;padding:11px 14px;font-size:13px}'
+'.wme-chk{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-top:12px;font-size:12.5px}.wme-chk>b{display:block;margin-bottom:6px;font-size:13px}.wme-chk div{color:#94a3b8;padding:2px 0}.wme-chk div.ok{color:#15803d}.wme-chk div i{width:16px}'
+'.wme-save{width:100%;margin-top:12px;height:44px;border:0;border-radius:11px;background:#0f766e;color:#fff;font:inherit;font-size:14px;font-weight:700;cursor:pointer}.wme-save:disabled{opacity:.55;cursor:default}'
+'.wme-log{background:#fff;border:1px solid var(--line);border-radius:12px;padding:10px 14px;margin-top:12px;font-size:12px}.wme-log b{display:block;margin-bottom:4px}.wme-log div{padding:3px 0;border-top:1px solid #f1f5f9}.wme-log span{color:#64748b}.wme-log em{display:block;color:#b91c1c;font-style:normal}'
+'@media(max-width:900px){.wme-wrap{grid-template-columns:1fr}.wme-side{position:static}.wme-fb{padding-left:20px}.wme-kv{grid-template-columns:1fr 1fr}.wme-ht2{grid-template-columns:repeat(3,1fr)}.wme-btnr{grid-template-columns:1fr 1fr}}'
+'</style>';
