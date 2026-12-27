/* ---------- Customer 360 > Queries: one query, one ticket (24 Dec 2026) ----------
   WhatsApp, calls, Zoho Desk and portal tickets sorted into one list: one line per customer per issue. OpenAI does the sorting
   (edge function customer-queries); the rows come from postsales.query_rows(), which answers only the people who may hear the
   recordings. Raising a ticket, joining and separating are for the two people of Call Intelligence, and the database checks that.
   A ticket is raised by a person from here or, when that switch is on, by JAIN-E itself; never when the
   query already has one. The customer's other contacts are written on the open Zoho ticket as a private note. */

const C3Q = { rows:null, st:null, err:'', tab:'need', busy:false, since:null, open:{} };
const C3Q_CH = { call:['Call','fa-solid fa-phone','#1d4ed8'], whatsapp:['WhatsApp','fa-brands fa-whatsapp','#15803d'], zoho:['Zoho Desk','fa-solid fa-ticket','#b45309'], portal:['Portal','fa-solid fa-globe','#7c3aed'] };
/* What to do about a query - the first that applies. */
const c3qState = r => r.open_tickets > 1 ? 'dup' : r.hidden ? 'hidden' : r.came_back && !r.open_tickets ? 'back' : r.open_tickets ? 'open' : (r.tickets||[]).length || r.settled ? 'done' : 'need';
const C3Q_TABS = [['need','Needs a ticket'],['dup','More than one ticket'],['back','Came back after closing'],['open','Has its ticket'],['done','Settled or closed'],['hidden','No ticket needed']];

async function c3qLoad(){
  C3Q.since = C360.days ? new Date(Date.now() - C360.days*86400e3).toISOString() : '2000-01-01T00:00:00Z';
  const [st, rows] = await Promise.all([ sb.schema('postsales').rpc('query_status'),
    c360Read('Queries', ()=>sb.schema('postsales').rpc('query_rows',{ p_since:C3Q.since })) ]);
  const e = st.error || rows.error;
  C3Q.err = !e ? '' : (e.code==='PGRST202' || e.code==='42883') ? 'setup' : e.message;
  C3Q.st = st.data || {}; C3Q.rows = rows.rows || [];
}
function c3qFiltered(){
  const q = C360.q.trim().toLowerCase(), pk = c360Key(C360.proj);
  return C3Q.rows.filter(r => (!pk || c360Key(r.flats).indexOf(pk)!==-1)
    && (!q || [r.id, r.person_name, r.person_phone, r.person_email, r.flats, r.subject, r.summary, r.category].concat((r.tickets||[]).map(t=>t.number)).join(' ').toLowerCase().indexOf(q)!==-1));
}
window.c3qShow = async function(force){
  const body = $('c360Body'); if (!body) return;
  $('c360Tiles').innerHTML = '';
  if (force || !C3Q.rows || C3Q.days !== C360.days){
    if (!C3Q.rows || C3Q.days !== C360.days) body.innerHTML = '<div class="loader"><div class="spin"></div></div>';
    C3Q.days = C360.days; await c3qLoad();
    if (C360.view !== 'query') return;
  }
  c3qPaint();
};
function c3qPaint(){
  const body = $('c360Body'); if (!body) return;
  if (C3Q.err === 'setup'){ body.innerHTML = '<div class="card card-pad empty">Queries is not set up in the database yet.</div>'; return; }
  if (C3Q.err){ body.innerHTML = '<div class="card card-pad" style="color:#b91c1c">Could not load the queries: '+esc(C3Q.err)+'</div>'; return; }
  const st = C3Q.st, list = c3qFiltered(), by = {}; list.forEach(r => { const s = c3qState(r); (by[s] = by[s] || []).push(r); });
  const on = st.auto === 'on', mine = by[C3Q.tab] || [], rank = { high:0, normal:1, low:2 };
  if (C3Q.tab === 'need') mine.sort((a,b) => rank[a.urgency]-rank[b.urgency] || new Date(b.last_at)-new Date(a.last_at));
  body.innerHTML = '<div class="card card-pad" style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:12px;font-size:12.5px">'
      +'<div style="flex:1 1 320px"><b>One query, one ticket.</b> <span style="color:var(--slate)">The same issue raised on WhatsApp, on a call, by email or in the portal is kept as one query. The other contacts are written on the open Zoho ticket as a private note.</span></div>'
      +'<span class="tag '+(on?'t-green':'t-gray')+'">Sorting is '+(on?'on':'off')+'</span>'
      +(st.last_sorted?'<span style="color:var(--slate)">Last sorted '+esc(c360When(st.last_sorted))+'</span>':'')
      +(st.failed?'<span style="color:#b91c1c">'+Number(st.failed)+' could not be read</span>':'')
      +(on&&st.last_run&&st.last_run.ok===false?'<span style="color:#b91c1c;flex-basis:100%">The last run stopped: '+esc(st.last_run.error||'')+'. It tries again in 5 minutes.</span>':'')
      +(st.can_act?'<button class="btn btn-sm" onclick="c3qAuto('+(!on)+')">'+(on?'Turn off':'Turn on')+'</button>':'')
      +(on?'<div style="flex-basis:100%;display:flex;gap:10px;flex-wrap:wrap;align-items:center;border-top:1px solid var(--line,#e5e7eb);padding-top:10px"><span style="flex:1 1 320px"><b>New tickets:</b> '
        +(st.tickets==='auto'?'raised by JAIN-E itself, 30 minutes after the last message. Somebody not on record gets it in Zoho Desk only.':'raised when you press the button.')+'</span>'
        +(st.can_act?'<button class="btn btn-sm" onclick="c3qAutoTickets('+(st.tickets!=='auto')+')">'+(st.tickets==='auto'?'Go back to asking me':'Raise them automatically')+'</button>':'')+'</div>':'')+'</div>'
    +'<div class="c360-seg" style="flex-wrap:wrap;margin-bottom:12px">'
      +C3Q_TABS.map(t=>'<button class="'+(C3Q.tab===t[0]?'on':'')+'" onclick="c3qTab(\''+t[0]+'\')">'+t[1]+' ('+(by[t[0]]||[]).length+')</button>').join('')+'</div>'
    +(mine.slice(0, C360.shown).map(c3qCard).join('') || '<div class="card card-pad empty">'+(C3Q.rows.length?'Nothing here.':'Nothing has been sorted yet.')+'</div>')
    +c360MoreBtn(mine.length);
}
function c3qCard(r){
  const act = C3Q.st.can_act, state = c3qState(r), chans = [...new Set((r.links||[]).map(l=>l.channel))], n = (r.links||[]).length;
  const like = r.maybe_same_as && C3Q.rows.find(x=>x.id===r.maybe_same_as);
  const others = C3Q.rows.some(x => c3qSame(x, r));
  const open = (r.tickets||[]).filter(t=>!t.closed);
  const btn = (label, js, cls) => '<button class="btn btn-sm '+(cls||'')+'" onclick="'+js+'">'+label+'</button>';
  return '<div class="card card-pad" style="margin-bottom:10px">'
    +'<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><b style="font-size:14.5px;overflow-wrap:anywhere">'+esc(r.subject)+'</b>'
      +(r.urgency==='high'?'<span class="tag t-red">Urgent</span>':'')+'<span class="tag t-gray">'+esc(r.category||'Other')+'</span>'
      +'<span style="margin-left:auto;font-size:11.5px;color:var(--slate)">Query '+Number(r.id)+' · last contact '+esc(c360When(r.last_at))+'</span></div>'
    +'<div style="font-size:12.5px;color:var(--slate);margin-top:2px"><b>'+esc(r.person_name||r.person_phone||r.person_email||'Unknown')+'</b>'+(/^[cu]:/.test(r.person_key)?'':' <span class="tag t-amber">Not on record</span>')
      +' '+esc([r.flats, r.person_phone, r.person_email].filter(Boolean).join(' · '))+'</div>'
    +'<div style="font-size:13px;line-height:1.55;margin-top:6px;overflow-wrap:anywhere">'+esc(r.summary)+(r.next_step?'<div style="color:var(--slate)">Next: '+esc(r.next_step)+'</div>':'')+'</div>'
    +(state==='dup'?'<div style="font-size:12.5px;color:#b45309;margin-top:6px"><i class="fa-solid fa-clone"></i> '+open.length+' tickets are open for this one issue. Keep #'+esc(open[0].number)+' and close the rest in Zoho Desk.</div>':'')
    +(state==='back'?'<div style="font-size:12.5px;color:#b45309;margin-top:6px"><i class="fa-solid fa-rotate-left"></i> The customer contacted us again after the ticket was closed. Reopen it in Zoho Desk rather than raising another.</div>':'')
    +(like?'<div style="font-size:12.5px;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:7px 10px;margin-top:6px">This may be the same as query '+Number(like.id)+': <b>'+esc(like.subject)+'</b> '
        +(act?btn('Same, join them','c3qJoin('+r.id+','+like.id+')')+' '+btn('Different','c3qDifferent('+r.id+')'):'')+'</div>':'')
    +((r.tickets||[]).length?'<div style="margin-top:7px">'+r.tickets.map(t=>'<span class="tag '+(t.closed?'t-gray':'t-green')+'" style="margin:0 6px 4px 0">'+(/^https:\/\//.test(t.url||'')?'<a href="'+esc(t.url)+'" target="_blank" rel="noopener" style="color:inherit">#'+esc(t.number)+'</a>':'#'+esc(t.number))+' '+esc(t.status||'')+'</span>').join('')+'</div>':'')
    +'<details style="margin-top:6px"'+(C3Q.open[r.id]?' open':'')+' ontoggle="C3Q.open['+Number(r.id)+']=this.open"><summary style="font-size:12px;cursor:pointer;color:var(--slate)">'
      +n+(n===1?' contact':' contacts')+' &nbsp;'+chans.map(c=>'<i class="'+C3Q_CH[c][1]+'" style="color:'+C3Q_CH[c][2]+'" title="'+C3Q_CH[c][0]+'"></i>').join(' ')+'</summary>'
      +(r.links||[]).map(l=>'<div style="display:flex;gap:8px;font-size:12.5px;padding:6px 0;border-top:1px solid var(--line,#e5e7eb)"><i class="'+C3Q_CH[l.channel][1]+'" style="color:'+C3Q_CH[l.channel][2]+';margin-top:3px"></i>'
        +'<div style="flex:1;min-width:0;overflow-wrap:anywhere">'+esc(l.said||'')+'<div style="font-size:11.5px;color:var(--slate)">'+esc([C3Q_CH[l.channel][0], l.label, c360When(l.at), l.noted?'noted on the Zoho ticket':''].filter(Boolean).join(' · '))+'</div></div>'
        +(act&&n>1?btn('Not this query','c3qSplit('+r.id+',\''+escJs(l.channel)+'\',\''+escJs(l.source_id)+'\')'):'')+'</div>').join('')+'</details>'
    +(act?'<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:9px">'
      +(!r.open_tickets&&!r.hidden?btn('<i class="fa-solid fa-ticket"></i> Raise ticket','c3qRaise('+r.id+')',state==='need'?'btn-primary':''):'')
      +(others?btn('Join with another query','c3qPickJoin('+r.id+')'):'')
      +(state==='need'?btn('No ticket needed','c3qHide('+r.id+',true)'):r.hidden?btn('Put back','c3qHide('+r.id+',false)'):'')+'</div>':'')
  +'</div>';
}
/* Queries that could be the same person's: the same key, phone or email - never two different customers on record. */
function c3qSame(x, r){
  if (x.id === r.id || (x.customer_id && r.customer_id && x.customer_id !== r.customer_id)) return false;
  return x.person_key === r.person_key || !!(x.person_phone && x.person_phone === r.person_phone) || !!(x.person_email && x.person_email === r.person_email);
}
window.c3qTab = function(t){ C3Q.tab = t; C360.shown = 150; c3qPaint(); };

async function c3qRun(name, args, done){
  if (C3Q.busy) return false; C3Q.busy = true;
  try {
    const { error } = await sb.schema('postsales').rpc(name, args);
    if (error){ toast(error.message, 'err'); return false; }
    if (done) toast(done, 'ok');
    await c3qShow(true); return true;
  } finally { C3Q.busy = false; }
}
window.c3qAuto = async function(on){
  if (on && !await confirmDialog('Every 5 minutes, new WhatsApp messages, customer calls and tickets are read by OpenAI and sorted into queries. It starts with the last two months. Calls and WhatsApp messages on the same issue are written on the open Zoho Desk ticket as a private note, which the customer cannot see.', { title:'Turn on sorting?', okLabel:'Turn on' })) return;
  await c3qRun('query_set_auto', { p_on:on }, on ? 'Sorting is on. The first queries appear in a few minutes.' : 'Sorting is off.');
};
window.c3qAutoTickets = async function(on){
  if (on && !await confirmDialog('From now on JAIN-E raises the ticket itself when somebody needs something and has no ticket for it: in Zoho Desk and in the portal for a customer on record, who can see it, and in Zoho Desk only for anybody else. Queries already waiting stay for you.', { title:'Raise tickets automatically?', okLabel:'Raise automatically' })) return;
  await c3qRun('query_set_tickets', { p_auto:on }, on ? 'New tickets are now raised automatically.' : 'New tickets wait for you again.');
};
window.c3qHide = (id, h) => c3qRun('query_hide', { p_id:id, p_hide:h }, h ? 'Moved to No ticket needed.' : 'Put back.');
window.c3qDifferent = id => c3qRun('query_not_same', { p_id:id }, 'Kept as two queries.');
window.c3qSplit = (id, ch, src) => c3qRun('query_split', { p_id:id, p_channel:ch, p_source_id:src }, 'That contact now has its own query.');
window.c3qJoin = function(from, into){
  closeModal();
  const a = C3Q.rows.find(r=>r.id===from), b = C3Q.rows.find(r=>r.id===into);
  return c3qRun('query_merge', { p_from:from, p_into:into, p_across: !!(a && b && a.person_key !== b.person_key) }, 'Joined into query '+into+'.');
};
window.c3qPickJoin = function(id){
  const r = C3Q.rows.find(x=>x.id===id), list = C3Q.rows.filter(x=>c3qSame(x, r));
  openModal('<div class="card-pad"><h3 style="margin:0 0 4px">Join with which query?</h3><div style="font-size:12.5px;color:var(--slate);margin-bottom:10px">'+esc(r.subject)+' will become part of the one you choose. Its contacts and tickets move with it.</div>'
    +list.map(x=>'<button class="btn" style="display:block;width:100%;text-align:left;white-space:normal;margin-bottom:6px" onclick="c3qJoin('+id+','+Number(x.id)+')"><b>'+esc(x.subject)+'</b><br><span style="font-size:12px;color:var(--slate)">Query '+Number(x.id)+' · '+esc([(x.tickets||[]).map(t=>'#'+t.number).join(', '), c360When(x.last_at)].filter(Boolean).join(' · '))+'</span></button>').join('')
    +'<div style="text-align:right;margin-top:8px"><button class="btn btn-sm" onclick="closeModal()">Cancel</button></div></div>');
};
window.c3qRaise = function(id){
  const r = C3Q.rows.find(x=>x.id===id); if (!r) return;
  const ways = [...new Set((r.links||[]).map(l=>C3Q_CH[l.channel][0]))].join(', ');
  openModal('<div class="card-pad"><h3 style="margin:0 0 4px">Raise the ticket for this query</h3>'
    +'<div style="font-size:12.5px;color:var(--slate);margin-bottom:10px">'+esc(r.person_name||r.person_phone||r.person_email||'')+(r.customer_id?' will see this ticket in their portal. It is also made in Zoho Desk.':' has no portal account, so it is made in Zoho Desk only.')+'</div>'
    +'<div class="frm"><label>Subject</label><input id="c3qS" maxlength="250" value="'+esc(r.subject)+'"></div>'
    +'<div class="frm" style="margin-top:8px"><label>Description</label><textarea id="c3qD" rows="7">'+esc(r.summary+(r.next_step?'\n\nNext step discussed: '+r.next_step:'')+'\n\nContacted us by: '+ways+'.')+'</textarea></div>'
    +'<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" id="c3qGo" onclick="c3qRaiseGo('+id+')">Raise ticket</button></div></div>');
};
window.c3qRaiseGo = async function(id){
  const subject = $('c3qS').value.trim(), description = $('c3qD').value.trim();
  if (!subject || !description) return toast('A ticket needs a subject and a description.', 'err');
  if (C3Q.busy) return; C3Q.busy = true;
  const go = $('c3qGo'); go.disabled = true; go.textContent = 'Raising…';
  try {
    const { data:{ session } } = await sb.auth.getSession();
    const res = await fetch(SUPABASE_URL+'/functions/v1/customer-queries', { method:'POST',
      headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+(session&&session.access_token), 'apikey':SUPABASE_KEY },
      body: JSON.stringify({ action:'raise', id, subject, description }) });
    const out = await res.json().catch(()=>({}));
    if (!res.ok || out.error) toast(out.error || ('The server answered '+res.status), 'err');
    else { toast('Zoho Desk ticket #'+out.number+' raised.', 'ok'); closeModal(); }
  } catch(e){ toast('No answer. Reload before trying again: the ticket may have been made.', 'err'); }
  C3Q.busy = false;
  if ($('c3qGo')){ $('c3qGo').disabled = false; $('c3qGo').textContent = 'Raise ticket'; }
  await c3qShow(true);
};
