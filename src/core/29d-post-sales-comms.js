/* ---------- Customer Portal Admin, tab 15: Customer 360 (23 Dec 2026) ----------
   WhatsApp, FasterQ calls and Zoho Desk tickets for the same customer, in one place. Staff only: it sits behind the same
   line as Call Recordings, and every table it reads keeps its own row security.

   WHERE IT COMES FROM
     WhatsApp  postsales.wa_chat_messages  chats the Grok bot sends in (edge function grok-whatsapp-intake)
               postsales.reminder_send_log reminders JAIN-E sent through the Grok bot
               acc.wa_group_bookings       booking announcements from the WhatsApp booking group
     Calls     postsales.agent_calls       FasterQ - customer calls only (no colleagues, banks, vendors or our own numbers)
     Zoho      cust.support_tickets        Zoho Desk (mirror); "Conversation" reads it live, as on the Support tab
               cust.support_ticket_threads   the emails inside each ticket (and _comments, the public comments), brought
                                             down by the scheduled Zoho import

   WHO A ROW BELONGS TO. Calls, tickets and chats carry customer_id. A reminder is matched by booking number. A group
   booking message has only names and a flat number typed by hand, so it is matched only when BOTH the name and the flat
   agree; otherwise it stays under "Not matched" rather than being put on the wrong customer.

   TWO VIEWS of the same rows: by customer (one timeline) and by source (three lists). The third, Queries, is
   src/core/29e-post-sales-queries.js: one line per customer per issue, whichever way it reached us. */

const C360 = { days:30, view:'cust', src:'all', srcTab:'wa', q:'', proj:'', cust:null, items:null, cmap:null,
               units:null, chatReady:true, errors:[], shown:150 };
const C360_NONE = 0;   // the "Not matched to a customer" entry

const c360Key = s => String(s||'').toLowerCase().replace(/\b(mr|mrs|ms|miss|dr|smt|shri|sri)\b\.?/g,'').replace(/[^a-z]/g,'');
const c360Flat = s => String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const c360When = t => t ? new Date(t).toLocaleString('en-IN',{ day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit', hour12:true }) : '—';
const c360Day = t => new Date(t).toLocaleDateString('en-IN',{ weekday:'short', day:'2-digit', month:'short', year:'numeric' });
const c360Money = n => n ? '₹'+Math.round(Number(n)).toLocaleString('en-IN') : '';
const c360Open = t => String(t.status||'').toLowerCase() !== 'closed';

const C360_SRC = {
  wa:   { label:'WhatsApp',     icon:'fa-brands fa-whatsapp', color:'#15803d', bg:'#f0fdf4' },
  call: { label:'Call',         icon:'fa-solid fa-phone',     color:'#1d4ed8', bg:'#eff6ff' },
  zoho: { label:'Zoho ticket',  icon:'fa-solid fa-ticket',    color:'#b45309', bg:'#fffbeb' }
};
const C360_MAIL = { label:'Email', icon:'fa-solid fa-envelope', color:'#7c3aed', bg:'#f5f3ff' };
const C360_LONG = 500;

/* One failed source must not blank the other two, so each is read on its own and says so if it could not be. */
async function c360Read(label, make){
  const out = [];
  for (let from = 0; from < 20000; from += 1000){
    const { data, error } = await make().range(from, from+999);
    if (error) return { rows:out, error, label };
    out.push(...(data||[]));
    if (!data || data.length < 1000) break;
  }
  return { rows:out, error:null, label };
}

/* CUSTOMER CALLS ONLY. postsales.customer_calls() returns the calls confirmed as a customer's - never a colleague, a bank,
   a vendor or a call nobody has worked out yet. Until that function exists, the calls tied to a customer on record are
   shown: fewer, but every one of them is a customer. */
async function c360CustomerCalls(since){
  const r = await c360Read('Calls', ()=>sb.schema('postsales').rpc('customer_calls',{ p_since:since })
    .order('start_time',{ascending:false}).order('call_id'));
  if (!r.error || !(r.error.code==='PGRST202' || r.error.code==='42883')) return r;
  return c360Read('Calls', ()=>sb.schema('postsales').from('agent_calls')
    .select('call_id,start_time,answered,inbound,duration_sec,number,phone_e164,phonebook_name,agent_name,storage_path,customer_id,has_transcript,transcript_summary')
    .gte('start_time', since).not('customer_id','is',null).order('start_time',{ascending:false}).order('call_id'));
}

async function c360Load(){
  const since = C360.days ? new Date(Date.now() - C360.days*86400e3).toISOString() : '2000-01-01T00:00:00Z';
  const [customers, units] = await Promise.all([cpaCustomers(true), cpaUnits(true)]);
  const [calls, tickets, reminders, group, chats, mails, comments] = await Promise.all([
    c360CustomerCalls(since),
    c360Read('Zoho tickets', ()=>sb.schema('cust').from('support_tickets')
      .select('id,customer_id,unit_id,subject,description,status,zoho_status,zoho_ticket_id,zoho_ticket_number,zoho_channel,zoho_contact_email,zoho_created_time,created_at,source')
      .is('deleted_at',null).order('id',{ascending:false})),
    c360Read('WhatsApp reminders', ()=>sb.schema('postsales').from('reminder_send_log')
      .select('id,sent_at,sent_by,customer_name,booking_no,project,unit,amount,status,error,test,recipient_phone,wa_profile,attachment')
      .eq('channel','whatsapp').gte('sent_at', since).order('id',{ascending:false})),
    c360Read('WhatsApp booking group', ()=>sb.schema('acc').from('wa_group_bookings')
      .select('id,msg_at,sender,raw,client,co_applicant,phone,project,flat,agreement_value,booking_amount,site_exec,source')
      .gte('msg_at', since).order('id',{ascending:false})),
    c360Read('WhatsApp chats', ()=>sb.schema('postsales').from('wa_chat_messages')
      .select('id,sent_at,wa_profile,chat_phone,chat_name,direction,sender_name,body,kind,media_name,customer_id,unit_id')
      .gte('sent_at', since).order('id',{ascending:false})),
    c360Read('Zoho emails', ()=>sb.schema('cust').from('support_ticket_threads')
      .select('id,ticket_id,direction,author_name,content,zoho_created_time,created_at')
      .gte('zoho_created_time', since).order('id',{ascending:false})),
    c360Read('Zoho comments', ()=>sb.schema('cust').from('support_ticket_comments')
      .select('id,ticket_id,commenter_name,content,posted_by_customer,zoho_commented_time,created_at')
      .gte('zoho_commented_time', since).order('id',{ascending:false}))
  ]);

  /* The chats table is made after office hours and filled by the bot, so "not there" is not a fault. */
  const missing = e => e && (e.code==='PGRST205' || e.code==='42P01' || /wa_chat_messages/i.test(e.message||'') && /find|exist/i.test(e.message||''));
  C360.chatReady = !missing(chats.error);
  C360.errors = [calls, tickets, reminders, group, chats, mails, comments].filter(r=>r.error && !(r===chats && !C360.chatReady))
    .map(r=>r.label+': '+r.error.message);

  const cmap = {}; (customers||[]).forEach(c => { cmap[c.id] = { id:c.id, name:c.full_name||c.email||('Customer '+c.id), phone:c.phone||'', email:c.email||'', units:[] }; });
  const byBooking = {}, byFlat = {};
  (units||[]).forEach(u => {
    const c = cmap[u.customer_id]; if (!c) return;
    const project = (u.projects && u.projects.name) || '';
    c.units.push({ id:u.id, project, tower:u.tower||'', code:u.unit_code||'', booking:u.booking_no||'' });
    if (u.booking_no) byBooking[u.booking_no] = c.id;
    const f = c360Flat(u.unit_code); if (f) (byFlat[f] = byFlat[f] || []).push(c.id);
  });
  const groupOwner = g => {
    const names = [g.client, g.co_applicant].map(c360Key).filter(n=>n.length>=6);
    const hit = [...new Set(byFlat[c360Flat(g.flat)]||[])].filter(id => {
      const k = c360Key(cmap[id].name);
      return k.length>=6 && names.some(n => n===k || (Math.min(n.length,k.length)>=8 && (n.indexOf(k)!==-1 || k.indexOf(n)!==-1)));
    });
    return hit.length===1 ? hit[0] : null;
  };

  const items = [];
  chats.rows.forEach(m => items.push({ src:'wa', kind:'chat', at:m.sent_at, cust:m.customer_id, r:m,
    dir:m.direction==='out'?'Sent':'Received', phone:m.chat_phone||'', name:m.chat_name||m.sender_name||'',
    text:m.body || (m.media_name ? 'Attachment: '+m.media_name : (m.kind||'')) }));
  reminders.rows.forEach(m => items.push({ src:'wa', kind:'reminder', at:m.sent_at, cust:byBooking[m.booking_no]||null, r:m,
    dir:'Sent', phone:m.recipient_phone||'', name:m.customer_name||'',
    text:(m.test?'[Test] ':'')+'Payment reminder'+(m.amount?' for '+c360Money(m.amount):'')+' · '+(m.project||'')+' '+(m.unit||'') }));
  group.rows.forEach(m => items.push({ src:'wa', kind:'booking', at:m.msg_at, cust:groupOwner(m), r:m,
    dir:'Booking group', phone:m.phone||'', name:m.client||'',
    text:'Booking: '+(m.client||'—')+' · '+(m.project||'')+' '+(m.flat||'') }));
  calls.rows.forEach(m => items.push({ src:'call', kind:'call', at:m.start_time, cust:m.customer_id, r:m,
    dir:m.inbound?'Incoming':'Outgoing', phone:m.number||m.phone_e164||'', name:m.phonebook_name||'',
    text:m.transcript_summary || (m.answered ? 'Answered call' : 'Not answered') }));
  const byTicket = {}; tickets.rows.forEach(t => { byTicket[t.id] = t; });
  const talked = new Set();
  const mail = (m, at, dir, author, key) => {
    const t = byTicket[m.ticket_id]; if (!t) return;   // a removed ticket takes its messages with it
    talked.add(t.id);
    items.push({ src:'zoho', kind:'mail', at, cust:t.customer_id, dir, phone:'', name:author||'',
      r:{ id:t.id, key, subject:t.subject, zoho_ticket_number:t.zoho_ticket_number, zoho_ticket_id:t.zoho_ticket_id },
      text:String(m.content||'').trim() || '(no text)' });
  };
  mails.rows.forEach(m => mail(m, m.zoho_created_time||m.created_at, m.direction==='in'?'Received':'Sent', m.author_name, 't'+m.id));
  comments.rows.forEach(m => mail(m, m.zoho_commented_time||m.created_at, m.posted_by_customer?'Received':'Comment', m.commenter_name, 'c'+m.id));
  /* Tickets still open stay in view however old; closed ones when raised, or written on, inside the period. */
  tickets.rows.forEach(m => {
    const at = m.zoho_created_time || m.created_at;
    if (!c360Open(m) && at < since && !talked.has(m.id)) return;
    items.push({ src:'zoho', kind:'ticket', at, cust:m.customer_id, r:m, dir:m.zoho_channel||m.source||'', phone:'', name:m.zoho_contact_email||'',
      text:m.subject || '(no subject)' });
  });
  items.forEach(i => { if (!i.cust || !cmap[i.cust]) i.cust = C360_NONE; });
  items.sort((a,b) => new Date(b.at||0) - new Date(a.at||0));

  C360.items = items; C360.cmap = cmap;
  /* The Call Recordings tab's Play and Read buttons are reused; they look the call up here. */
  CPA_CALL.rows = calls.rows;
}

const c360Flats = c => (c ? c.units : []).map(u => (u.project+' '+u.tower+' '+u.code).replace(/\s+/g,' ').trim());
function c360Text(i){
  const c = C360.cmap[i.cust];
  return [i.text, i.name, i.phone, c && c.name, c && c.phone, c && c.email, c360Flats(c).join(' '),
          i.r.agent_name, i.r.zoho_ticket_number, i.r.booking_no, i.r.raw, i.r.chat_name].join(' ').toLowerCase();
}
function c360Filtered(){
  const q = C360.q.trim().toLowerCase();
  return C360.items.filter(i => {
    if (C360.proj){
      const c = C360.cmap[i.cust];
      const mine = c ? c.units.some(u=>u.project===C360.proj) : false;
      const said = c360Key(i.r.project) && c360Key(C360.proj).indexOf(c360Key(i.r.project)) !== -1;
      if (!mine && !said) return false;
    }
    return !q || c360Text(i).indexOf(q) !== -1;
  });
}

async function cpaRenderComms(host){
  if (!document.getElementById('c360Css')){
    const st = document.createElement('style'); st.id = 'c360Css';
    st.textContent = '.c360-grid{display:grid;grid-template-columns:320px minmax(0,1fr);gap:14px;align-items:start}'
      +'.c360-list{max-height:72vh;overflow:auto;padding:0}'
      +'.c360-row{padding:10px 12px;border-bottom:1px solid var(--line,#e5e7eb);cursor:pointer}'
      +'.c360-row:hover{background:#f8fafc}.c360-row.on{background:#ecfdf5;box-shadow:inset 3px 0 0 #0f766e}'
      +'.c360-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px}'
      +'.c360-chip{display:inline-flex;gap:5px;align-items:center;font-size:11.5px;color:var(--slate);margin-right:9px}'
      +'.c360-item{display:flex;gap:10px;padding:10px 12px;border:1px solid var(--line,#e5e7eb);border-radius:10px;margin-bottom:8px;background:var(--card,#fff)}'
      +'.c360-ic{flex:0 0 32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center}'
      +'.c360-seg{display:inline-flex;border:1px solid var(--line,#e5e7eb);border-radius:9px;overflow:hidden}'
      +'.c360-seg button{border:0;background:transparent;padding:7px 13px;cursor:pointer;font:inherit;font-size:13px}'
      +'.c360-seg button.on{background:#0f766e;color:#fff}'
      +'@media(max-width:860px){.c360-grid{grid-template-columns:1fr}.c360-list{max-height:38vh}}';
    document.head.appendChild(st);
  }
  try { await c360Load(); }
  catch(e){
    host.innerHTML = '<div class="card card-pad empty"><i class="fa-solid fa-triangle-exclamation"></i><div>Could not load: '+esc(String(e.message||e))+'</div></div>';
    return;
  }
  const projects = [...new Set(Object.values(C360.cmap).flatMap(c=>c.units.map(u=>u.project)).filter(Boolean))].sort();
  const opt = (v,l,cur) => '<option value="'+esc(v)+'"'+(String(v)===String(cur)?' selected':'')+'>'+esc(l)+'</option>';
  host.innerHTML =
     '<div class="cph-filters" style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px">'
      +'<div class="c360-seg" id="c360View"></div>'
      +'<div class="frm" style="min-width:140px"><label>Period</label><select onchange="c360Days(this.value)">'
        +opt(7,'Last 7 days',C360.days)+opt(30,'Last 30 days',C360.days)+opt(90,'Last 90 days',C360.days)+opt(0,'All time',C360.days)+'</select></div>'
      +'<div class="frm" style="min-width:180px"><label>Project</label><select onchange="C360.proj=this.value;C360.shown=150;c360Paint()">'
        +opt('','All projects',C360.proj)+projects.map(p=>opt(p,p,C360.proj)).join('')+'</select></div>'
      +'<div class="frm" style="flex:1 1 220px"><label>Search</label><input placeholder="Name, phone, flat, ticket # or words" value="'+esc(C360.q)+'" oninput="C360.q=this.value;C360.shown=150;c360Paint()"></div>'
      +'<button class="btn btn-sm" onclick="c360Days(C360.days)"><i class="fa-solid fa-rotate"></i> Reload</button>'
     +'</div>'
    +(C360.errors.length?'<div class="card card-pad" style="color:#b91c1c;font-size:13px;margin-bottom:12px"><i class="fa-solid fa-triangle-exclamation"></i> Some data could not be read, so the figures are incomplete. '+esc(C360.errors.join(' | '))+'</div>':'')
    +(C360.chatReady && C360.items.some(i=>i.kind==='chat')?'':
       '<div class="card card-pad" style="font-size:12.5px;color:var(--slate);margin-bottom:12px"><i class="fa-brands fa-whatsapp" style="color:#15803d"></i> No WhatsApp chats from Grok in this period yet. Reminders sent on WhatsApp and booking-group messages are shown; chats appear here once Grok starts sending them.</div>')
    +'<div style="font-size:12px;color:var(--slate);margin:0 0 8px"><i class="fa-solid fa-filter"></i> Calls shown are customer calls only. Calls with colleagues, banks, vendors and others, and calls not yet identified, are left out.</div>'
    +'<div id="c360Tiles" class="c360-tiles"></div><div id="c360Body"></div><div id="cpaCallAudio"></div>';
  c360Paint();
}

window.c360Days = async function(v){
  C360.days = Number(v); C360.shown = 150;
  const host = $('cpaBody'); if (!host) return;
  host.innerHTML = '<div class="loader"><div class="spin"></div></div>';
  await cpaRenderComms(host);
};
window.c360View = function(v){ C360.view = v; C360.shown = 150; c360Paint(); };
window.c360Pick = function(id){ C360.cust = id; C360.shown = 150; C360.view = 'cust'; c360Paint(); };
window.c360Src = function(v){ C360.src = v; C360.shown = 150; c360Paint(); };
window.c360SrcTab = function(v){ C360.srcTab = v; C360.shown = 150; c360Paint(); };
window.c360More = function(){ C360.shown += 150; c360Paint(); };

window.c360Paint = function(){
  const body = $('c360Body'); if (!body || !C360.items) return;
  const view = $('c360View');
  if (view) view.innerHTML = [['cust','By customer'],['source','By source'],['query','Queries']]
    .map(v=>'<button class="'+(C360.view===v[0]?'on':'')+'" onclick="c360View(\''+v[0]+'\')">'+v[1]+'</button>').join('');

  if (C360.view === 'query') return c3qShow();

  const list = c360Filtered();
  const of = s => list.filter(i=>i.src===s);
  const calls = of('call'), tickets = list.filter(i=>i.kind==='ticket'), mails = list.filter(i=>i.kind==='mail'), wa = of('wa');
  const matched = new Set(list.map(i=>i.cust).filter(Boolean)).size;
  const tile = (n,l,sub,color) => '<div class="card card-pad" style="margin:0"><div style="font-size:22px;font-weight:700;color:'+color+'">'+n+'</div>'
    +'<div style="font-size:12.5px;font-weight:600">'+l+'</div><div style="font-size:11.5px;color:var(--slate)">'+sub+'</div></div>';
  $('c360Tiles').innerHTML =
      tile(matched,'Customers','with any activity','#0f766e')
     +tile(wa.length,'WhatsApp',wa.filter(i=>i.kind==='chat').length+' chat · '+wa.filter(i=>i.kind==='reminder').length+' reminder · '+wa.filter(i=>i.kind==='booking').length+' booking','#15803d')
     +tile(calls.length,'Customer calls',calls.filter(i=>i.r.answered).length+' answered · '+Math.round(calls.reduce((s,i)=>s+(i.r.duration_sec||0),0)/60)+' minutes','#1d4ed8')
     +tile(tickets.length,'Zoho tickets',tickets.filter(i=>c360Open(i.r)).length+' still open','#b45309')
     +tile(mails.length,'Emails in tickets',mails.filter(i=>i.dir==='Received').length+' received · '+mails.filter(i=>i.dir!=='Received').length+' from us','#7c3aed');

  body.innerHTML = C360.view === 'cust' ? c360ByCustomer(list) : c360BySource(list);
};

function c360ByCustomer(list){
  const g = {};
  list.forEach(i => {
    const x = g[i.cust] || (g[i.cust] = { id:i.cust, wa:0, call:0, zoho:0, open:0, last:i.at });
    x[i.src]++; if (i.kind==='ticket' && c360Open(i.r)) x.open++;
  });
  const rows = Object.values(g).sort((a,b) => (a.id===C360_NONE) - (b.id===C360_NONE) || new Date(b.last||0) - new Date(a.last||0));
  if (!rows.length) return '<div class="card card-pad empty">Nothing matches.</div>';
  const pick = rows.some(r=>r.id===C360.cust) ? C360.cust : rows[0].id;
  C360.cust = pick;
  const chip = (s,n) => n ? '<span class="c360-chip"><i class="'+C360_SRC[s].icon+'" style="color:'+C360_SRC[s].color+'"></i>'+n+'</span>' : '';
  const left = rows.map(x => {
    const c = C360.cmap[x.id];
    return '<div class="c360-row'+(x.id===pick?' on':'')+'" onclick="c360Pick('+Number(x.id)+')">'
      +'<div style="display:flex;justify-content:space-between;gap:8px"><b style="font-size:13px">'+esc(c?c.name:'Not matched to a customer')+'</b>'
      +'<span style="font-size:11px;color:var(--slate);white-space:nowrap">'+esc(fmtDateShort(x.last))+'</span></div>'
      +'<div style="font-size:11.5px;color:var(--slate)">'+esc(c ? (c360Flats(c)[0]||c.phone||'') + (c.units.length>1?' +'+(c.units.length-1)+' more':'') : 'Unknown numbers and names')+'</div>'
      +'<div style="margin-top:3px">'+chip('wa',x.wa)+chip('call',x.call)+chip('zoho',x.zoho)
      +(x.open?'<span class="tag t-amber">'+x.open+' open</span>':'')+'</div></div>';
  }).join('');

  const mine = list.filter(i=>i.cust===pick);
  const c = C360.cmap[pick];
  const last = s => { const i = mine.find(m=>m.src===s); return i ? c360When(i.at) : 'none in this period'; };
  const head = '<div class="card card-pad" style="margin-bottom:10px">'
    +'<div style="font-size:17px;font-weight:700">'+esc(c?c.name:'Not matched to a customer')+'</div>'
    +(c ? '<div style="font-size:12.5px;color:var(--slate);margin-top:2px">'
            +[c.phone?'<i class="fa-solid fa-phone"></i> '+esc(c.phone):'', c.email?'<i class="fa-solid fa-envelope"></i> '+esc(c.email):''].filter(Boolean).join(' &nbsp; ')+'</div>'
          +'<div style="margin-top:6px">'+c.units.map(u=>'<span class="tag t-gray" style="margin:0 5px 4px 0">'+esc((u.project+' · '+u.tower+' '+u.code).replace(/\s+/g,' '))+'</span>').join('')+'</div>'
        : '<div style="font-size:12.5px;color:var(--slate);margin-top:2px">These could not be tied to a customer on record. Each one shows the number or name it came with.</div>')
    +'<div style="display:flex;gap:18px;flex-wrap:wrap;font-size:12px;color:var(--slate);margin-top:8px">'
      +'<span><b>Last WhatsApp:</b> '+esc(last('wa'))+'</span><span><b>Last call:</b> '+esc(last('call'))+'</span><span><b>Last on Zoho:</b> '+esc(last('zoho'))+'</span></div>'
    +'<div class="c360-seg" style="margin-top:10px">'
      +[['all','All ('+mine.length+')'],['wa','WhatsApp ('+mine.filter(i=>i.src==='wa').length+')'],['call','Calls ('+mine.filter(i=>i.src==='call').length+')'],['zoho','Zoho ('+mine.filter(i=>i.src==='zoho').length+')']]
        .map(v=>'<button class="'+(C360.src===v[0]?'on':'')+'" onclick="c360Src(\''+v[0]+'\')">'+v[1]+'</button>').join('')
    +'</div></div>';

  const vis = mine.filter(i => C360.src==='all' || i.src===C360.src);
  let day = '';
  const tl = vis.slice(0, C360.shown).map(i => {
    const d = c360Day(i.at), h = d!==day ? '<div style="font-size:11.5px;font-weight:700;color:var(--slate);margin:10px 2px 6px;text-transform:uppercase">'+esc(d)+'</div>' : '';
    day = d;
    return h + c360Card(i, !c);
  }).join('') || '<div class="card card-pad empty">Nothing of this kind in this period.</div>';

  return '<div class="c360-grid"><div class="card c360-list">'+left+'</div><div>'+head+tl+c360MoreBtn(vis.length)+'</div></div>';
}

const c360MoreBtn = n => n > C360.shown ? '<div style="text-align:center;margin:8px 0"><button class="btn btn-sm" onclick="c360More()">Show more ('+(n-C360.shown)+' left)</button></div>' : '';

function c360Status(i){
  const r = i.r;
  if (i.kind==='reminder'){
    const cls = r.status==='sent'?'t-green':r.status==='queued'?'t-amber':'t-gray';
    const lbl = r.status==='sent'?'Sent':r.status==='queued'?'Queued':r.status==='not_on_whatsapp'?'Not on WhatsApp':'Failed';
    return '<span class="tag '+cls+'"'+(r.error?' title="'+esc(r.error)+'"':'')+'>'+lbl+'</span>';
  }
  if (i.kind==='call') return r.answered ? '<span class="tag t-green">'+esc(cpaCallDur(r.duration_sec))+'</span>' : '<span class="tag t-gray">Not answered</span>';
  if (i.kind==='ticket') return supportStatusTag(r);
  if (i.kind==='mail') return '<span class="tag '+(i.dir==='Received'?'t-blue':'t-gray')+'">'+esc(i.dir)+'</span>';
  return '';
}
function c360Actions(i){
  const r = i.r;
  if (i.kind==='call') return (r.storage_path?'<button class="btn btn-sm" id="cpaPlay_'+esc(r.call_id)+'" onclick="cpaCallPlay(\''+escJs(r.call_id)+'\')"><i class="fa-solid fa-play"></i> Play</button> ':'')
    +(r.has_transcript?'<button class="btn btn-sm" onclick="cpaCallText(\''+escJs(r.call_id)+'\')"><i class="fa-solid fa-align-left"></i> Transcript</button>':'');
  if ((i.kind==='ticket'||i.kind==='mail') && r.zoho_ticket_id) return '<button class="btn btn-sm" onclick="cpaTicketDetail('+Number(r.id)+')"><i class="fa-solid fa-comments"></i> Conversation</button>';
  return '';
}
function c360Detail(i){
  const r = i.r;
  if (i.kind==='chat') return [i.dir, r.wa_profile, r.sender_name || r.chat_name, i.phone].filter(Boolean).join(' · ');
  if (i.kind==='reminder') return ['Reminder', r.wa_profile, i.phone, r.booking_no, r.attachment?'letter attached':'', r.sent_by].filter(Boolean).join(' · ');
  if (i.kind==='booking') return ['Booking group', r.sender, r.agreement_value?'Agreement '+c360Money(r.agreement_value):'', r.booking_amount?'Booking '+c360Money(r.booking_amount):'', r.site_exec?'Site: '+r.site_exec:'', r.source].filter(Boolean).join(' · ');
  if (i.kind==='call') return [i.dir, r.agent_name, i.phone, i.name].filter(Boolean).join(' · ');
  if (i.kind==='mail') return [r.zoho_ticket_number?'#'+r.zoho_ticket_number:'', r.subject, i.name].filter(Boolean).join(' · ');
  return [r.zoho_ticket_number?'#'+r.zoho_ticket_number:'Not yet in Zoho', i.dir, r.zoho_contact_email].filter(Boolean).join(' · ');
}
function c360Body(text){
  if (text.length <= C360_LONG) return esc(text);
  return esc(text.slice(0, C360_LONG))+'…<details><summary style="font-size:11.5px;cursor:pointer;color:var(--slate)">Show all</summary>'+esc(text)+'</details>';
}
function c360Card(i, showWho){
  const s = i.kind==='mail' ? C360_MAIL : C360_SRC[i.src];
  const extra = i.kind==='booking' && i.r.raw ? i.r.raw : i.kind==='ticket' && i.r.description ? String(i.r.description).replace(/<[^>]*>/g,' ').trim() : '';
  return '<div class="c360-item"><div class="c360-ic" style="background:'+s.bg+';color:'+s.color+'"><i class="'+s.icon+'"></i></div>'
    +'<div style="flex:1 1 auto;min-width:0">'
      +'<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><b style="font-size:12px;color:'+s.color+'">'+s.label+'</b>'+c360Status(i)
        +'<span style="margin-left:auto;font-size:11.5px;color:var(--slate)">'+esc(c360When(i.at))+'</span></div>'
      +(showWho && (i.name||i.phone) ? '<div style="font-size:12.5px;font-weight:600">'+esc(i.name||i.phone)+'</div>' : '')
      +'<div style="font-size:13px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere">'+c360Body(i.text)+'</div>'
      +'<div style="font-size:11.5px;color:var(--slate);margin-top:2px;overflow-wrap:anywhere">'+esc(c360Detail(i))+'</div>'
      +(extra?'<details style="margin-top:4px"><summary style="font-size:11.5px;cursor:pointer;color:var(--slate)">'+(i.kind==='booking'?'Original message':'Description')+'</summary><div style="font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:3px">'+esc(extra)+'</div></details>':'')
      +(c360Actions(i)?'<div style="margin-top:6px">'+c360Actions(i)+'</div>':'')
    +'</div></div>';
}

function c360BySource(list){
  const tabs = [['wa','WhatsApp'],['call','Calls (FasterQ)'],['zoho','Zoho tickets and emails']];
  const mine = list.filter(i=>i.src===C360.srcTab);
  const who = i => {
    const c = C360.cmap[i.cust];
    return c ? '<a href="javascript:void(0)" onclick="c360Pick('+Number(c.id)+')" title="Open this customer\'s timeline"><b>'+esc(c.name)+'</b></a>'
                 +'<div style="font-size:11.5px;color:var(--slate)">'+esc(c360Flats(c)[0]||'')+'</div>'
             : esc(i.name||i.phone||'—')+'<div style="font-size:11.5px;color:var(--slate)">not matched</div>';
  };
  const wide = t => '<div style="max-width:460px;white-space:pre-wrap;overflow-wrap:anywhere">'+esc(t)+'</div>';
  const cols = C360.srcTab==='wa' ? ['When','Customer','Type','Message','Details','Status']
             : C360.srcTab==='call' ? ['When','Customer','Direction','Caller','Summary','Length','Open']
             : ['When','Customer','Zoho #','Subject or email','Came in by','Status','Open'];
  const rows = mine.slice(0, C360.shown).map(i => C360.srcTab==='wa'
      ? [c360When(i.at), who(i), esc(i.kind==='chat'?i.dir:i.kind==='reminder'?'Reminder':'Booking group'), wide(i.text), wide(c360Detail(i)), c360Status(i)||'—']
    : C360.srcTab==='call'
      ? [c360When(i.at), who(i), esc(i.dir), esc(i.r.agent_name||'—')+'<div style="font-size:11.5px;color:var(--slate)">'+esc(i.phone)+'</div>', wide(i.text), c360Status(i), c360Actions(i)||'—']
      : [c360When(i.at), who(i), esc(i.r.zoho_ticket_number||'—'),
         i.kind==='mail' ? '<div style="max-width:460px;white-space:pre-wrap;overflow-wrap:anywhere"><b>'+esc(i.r.subject||'')+'</b><br>'+c360Body(i.text)+'</div>' : wide(i.text),
         esc(i.kind==='mail' ? 'Email' : (i.dir||'—')), c360Status(i), c360Actions(i)||'—']);
  return '<div class="c360-seg" style="margin-bottom:10px">'
      +tabs.map(t=>'<button class="'+(C360.srcTab===t[0]?'on':'')+'" onclick="c360SrcTab(\''+t[0]+'\')">'+t[1]+' ('+list.filter(i=>i.src===t[0]).length+')</button>').join('')
    +'</div>'
    +(rows.length ? cpaTable(cols, rows) : '<div class="card card-pad empty">Nothing matches.</div>')
    +c360MoreBtn(mine.length);
}
