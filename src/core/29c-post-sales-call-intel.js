/* ---------- Customer Portal Admin, tab 15: Call Intelligence (7 Dec 2026) ----------
   FOR TWO PEOPLE ONLY: Prerna Gupta and the Administrator (CALL_INTEL_PEOPLE below). It is a tab of its own, not
   part of Call Recordings, and the database holds the same line (postsales.can_see_call_intel()): the columns it
   shows - who each caller is, which numbers are ours - are not readable by anyone else, and its changes are
   refused to anyone else.

   WHAT IT IS. The Post Sales calls, sorted into real customer calls and everything else, with the customer
   behind each call identified and the reason for each identification on record:
     1. our own numbers (the organisation's directory + the staff records) - kept out of Customer calls;
     2. the phone number against every record of a buyer;
     3. what was said on the call, read by the AI and scored against the buyer records;
     4. a person, who always has the last word.
   The explanation is on the page itself (cciHow). A call leaves the default list ONLY when we are sure it is not
   a customer call; anything not worked out yet stays in.

   TICKETS FROM CALLS (second view, "Tickets from calls"): the AI drafts, a person publishes. Nothing here creates
   a ticket in the portal or Zoho Desk except the Publish button on a draft, after a confirmation. */
const CALL_INTEL_PEOPLE = ['businessanalyst@thejaingroup.com', 'ayushruia1@gmail.com'];
function cciCanSee(){ return CALL_INTEL_PEOPLE.indexOf(String((state && state.email) || '').trim().toLowerCase()) !== -1; }

const CCI = { rows:null, cust:{}, units:{}, agent:'', kind:'', who:'cust', q:'', days:7, status:null,
              deep:new Set(), deepFor:'', deepTimer:null,
              view:'calls', tstate:'pending', trows:[], tauto:false, tbusy:false };

/* A week of calls is around 1,500 rows and PostgREST stops at 1,000 without a word about it, so the pages are
   asked for explicitly. The rows come through postsales.call_intel_rows(), which answers only the two people
   above; the transcript itself is fetched only when somebody opens a call. */
async function cciLoad(days){
  const since = new Date(Date.now() - days*86400e3).toISOString();
  const out = [];
  for (let from = 0; from < 20000; from += 1000){
    const { data, error } = await sb.schema('postsales').rpc('call_intel_rows', { p_since: since }).range(from, from+999);
    if (error) throw new Error(error.message);
    out.push(...(data||[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function cciRender(host){
  if (CCI.view === 'tickets') return cciTickets(host);
  const pending = await cciPendingCount();
  let rows;
  try { rows = await cciLoad(CCI.days); }
  catch(e){
    host.innerHTML = '<div class="card card-pad empty"><i class="fa-solid fa-triangle-exclamation"></i>'
      + '<div>Could not load the calls: '+esc(String(e.message||e))+'</div></div>';
    return;
  }
  CCI.rows = rows;

  /* The customer behind a number, where there is one. Only about one call in five is to somebody
     we hold - the rest are prospects, vendors and wrong numbers - so this decorates the list and
     never filters it. */
  const ids = [...new Set(rows.map(r=>r.customer_id).filter(Boolean))];
  CCI.cust = {};
  for (let i=0; i<ids.length; i+=500){
    const { data } = await sb.schema('cust').from('customers')
      .select('id,full_name').in('id', ids.slice(i, i+500));
    (data||[]).forEach(c => { CCI.cust[c.id] = c.full_name; });
  }

  /* The flat behind an identified call, as "Project · Tower · Unit". */
  CCI.units = {};
  const uids = [...new Set(rows.map(r=>r.unit_id).filter(Boolean))];
  for (let i=0; i<uids.length; i+=500){
    const { data:us } = await sb.schema('cust').from('units').select('id,tower,unit_code,project_id').in('id', uids.slice(i, i+500));
    (us||[]).forEach(u => { CCI.units[u.id] = { tower:u.tower, code:u.unit_code, pid:u.project_id }; });
  }
  const pids = [...new Set(Object.values(CCI.units).map(u=>u.pid).filter(Boolean))];
  if (pids.length){
    const { data:ps } = await sb.schema('cust').from('projects').select('id,name').in('id', pids);
    const pn = {}; (ps||[]).forEach(p => { pn[p.id] = p.name; });
    Object.values(CCI.units).forEach(u => { u.project = pn[u.pid]||''; });
  }

  const agents = {};
  rows.forEach(r => { const k = r.agent_name||'—'; agents[k] = (agents[k]||0)+1; });
  const opt = (v,l,cur) => '<option value="'+esc(v)+'"'+(v===cur?' selected':'')+'>'+esc(l)+'</option>';
  const nOf = k => rows.filter(r => cciKind(r)===k).length;

  host.innerHTML =
     cciNav(pending)
    +cciHow(rows)
    +'<div class="cph-filters" style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px">'
      +'<div class="frm" style="min-width:230px"><label>Callers</label><select onchange="CCI.who=this.value;cciPaint()">'
        + opt('cust','Customer calls ('+nOf('cust')+')',CCI.who)
        + opt('other','Colleagues, banks, prospects ('+nOf('other')+')',CCI.who)
        + opt('own','Our own numbers ('+nOf('own')+')',CCI.who)
        + opt('all','Every call ('+rows.length+')',CCI.who)
      +'</select></div>'
      +'<div class="frm" style="min-width:140px"><label>Period</label><select onchange="cciDays(this.value)">'
        + [1,3,7,14,30].map(d=>opt(String(d), d===1?'Today and yesterday':'Last '+d+' days', String(CCI.days))).join('')
      +'</select></div>'
      +'<div class="frm" style="min-width:160px"><label>Caller</label><select onchange="CCI.agent=this.value;cciPaint()">'
        + opt('','All callers ('+rows.length+')',CCI.agent)
        + Object.keys(agents).sort((a,b)=>agents[b]-agents[a]).map(k=>opt(k,k+' ('+agents[k]+')',CCI.agent)).join('')
      +'</select></div>'
      +'<div class="frm" style="min-width:170px"><label>Show</label><select onchange="CCI.kind=this.value;cciPaint()">'
        + opt('','Every call',CCI.kind) + opt('rec','With a recording',CCI.kind)
        + opt('txt','With a transcript',CCI.kind)
        + opt('ans','Answered only',CCI.kind) + opt('miss','Not answered',CCI.kind)
      +'</select></div>'
      +'<div class="frm" style="flex:1 1 200px"><label>Search</label>'
        +'<input placeholder="Number, customer, or a word that was said" value="'+esc(CCI.q)+'" oninput="cciSearch(this.value)"></div>'
     +'</div>'
    +'<div id="cciSummary"></div>'
    +'<div id="cciList"></div>'
    +'<div style="font-size:12px;color:var(--slate);margin-top:10px">This tab is for you and the Administrator only. Calls come from the Call Recordings feed; hover a coloured tag to see why a call was identified the way it was, and use the <i class="fa-solid fa-user-check"></i> button to correct it. '
      +'Play opens a link that works for five minutes and for you alone.</div>';
  cciPaint();
}

window.cciDays = async function(v){
  CCI.days = Number(v)||7;
  const host = $('cpaBody'); if(!host) return;
  host.innerHTML = '<div class="loader"><div class="spin"></div></div>';
  await cciRender(host);
};

window.cciPaint = function(){
  const host = $('cciList'); if(!host || !CCI.rows) return;
  const q = CCI.q.trim().toLowerCase();
  const list = CCI.rows.filter(r =>
       (CCI.who === 'all' || cciKind(r) === CCI.who)
    && (!CCI.agent || (r.agent_name||'—') === CCI.agent)
    && (CCI.kind !== 'rec'  || !!r.storage_path)
    && (CCI.kind !== 'txt'  || !!r.has_transcript)
    && (CCI.kind !== 'ans'  || r.answered)
    && (CCI.kind !== 'miss' || !r.answered)
    /* what is on the row, matched here and at once; what is only in the transcript, matched by
       the database and arriving a moment later as CCI.deep. */
    && (!q || CCI.deep.has(r.call_id)
           || [r.number, r.phone_e164, r.phonebook_name, r.transcript_summary, CCI.cust[r.customer_id],
               r.contact_name, r.internal_label, cciUnitText(r)]
                .some(x => String(x||'').toLowerCase().indexOf(q) !== -1)));

  const mins = Math.round(list.reduce((s,r)=>s+(r.duration_sec||0),0)/60);
  const recs = list.filter(r=>r.storage_path).length;
  const sum = $('cciSummary');
  if (sum) sum.innerHTML =
     '<div style="display:flex;gap:18px;flex-wrap:wrap;font-size:12.5px;color:var(--slate);margin-bottom:10px">'
    +'<span><b style="color:var(--ink,#111)">'+list.length+'</b> calls</span>'
    +'<span><b style="color:var(--ink,#111)">'+list.filter(r=>r.answered).length+'</b> answered</span>'
    +'<span><b style="color:var(--ink,#111)">'+recs+'</b> recorded</span>'
    +'<span><b style="color:var(--ink,#111)">'+mins+'</b> minutes</span>'
    +(CCI.status?'<span style="margin-left:auto">'+esc(CCI.status)+'</span>':'')
    +'</div>';

  const rows = list.map(r => {
    const num = r.number || r.phone_e164 || '—';
    /* escJs, not esc, for the handler argument: esc leaves a single quote alone, and the id goes
       inside onclick="cciPlay('...')". FasterQ's ids are call_<hex> today, but the row is
       their data, not ours, and the day it is not hex is not the day to find this out. */
    const play = r.storage_path
      ? '<button class="btn btn-sm" id="cciPlay_'+esc(r.call_id)+'" onclick="cciPlay(\''+escJs(r.call_id)+'\')">'
          +'<i class="fa-solid fa-play"></i> Play</button>'
      : (r.mirror_error
          ? '<span title="'+esc(r.mirror_error)+'" style="color:var(--slate);font-size:11.5px">not saved</span>'
          : (r.answered ? '<span style="color:var(--slate);font-size:11.5px">no recording</span>' : '—'));
    return [
      cpaCallWhen(r.start_time),
      esc(r.agent_name||'—'),
      cciWho(r, num)
        + (r.transcript_summary
            ? '<div style="font-size:11.5px;color:var(--slate);max-width:420px;margin-top:2px">'+esc(r.transcript_summary)+'</div>'
            : ''),
      r.inbound ? 'Incoming' : 'Outgoing',
      r.answered ? cpaCallDur(r.duration_sec)
                 : '<span style="color:var(--slate)">not answered</span>',
      play + (r.has_transcript
        ? ' <button class="btn btn-sm" title="Read the call" onclick="cciText(\''+escJs(r.call_id)+'\')"><i class="fa-solid fa-align-left"></i></button>'
        : '')
        + ' <button class="btn btn-sm" title="Who is this?" onclick="cciWhoOpen(\''+escJs(r.call_id)+'\')"><i class="fa-solid fa-user-check"></i></button>'
    ];
  });

  host.innerHTML = rows.length
    ? cpaTable(['When','Caller','Number','Direction','Length','Recording'], rows)
      + '<div id="cciAudio"></div>'
    : '<div class="card card-pad empty">No calls match.</div><div id="cciAudio"></div>';
};

/* The audio element is built when Play is pressed, not with the row: a signed link lasts five
   minutes, and a page of 200 of them would be 200 expired links by the time anybody used one. */
window.cciPlay = async function(callId){
  const row = (CCI.rows||[]).find(r => r.call_id === callId);
  if (!row || !row.storage_path) return;
  const btn = $('cciPlay_'+callId);
  if (btn){ btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>'; }
  const key = String(row.storage_path).replace(/^s3:/,'');
  const { data, error } = await s3Sign('get', key);
  if (btn){ btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-play"></i> Play'; }
  if (error || !data || !data.url){
    toast((error && error.message) || 'That recording could not be opened just now.', 'err');
    return;
  }
  const host = $('cciAudio'); if (!host) return;
  host.innerHTML = '<div class="card card-pad" style="margin-top:12px;display:flex;gap:14px;align-items:center;flex-wrap:wrap">'
    +'<div style="font-size:13px"><b>'+esc(row.agent_name||'—')+'</b> &middot; '+esc(row.number||row.phone_e164||'')
      +'<div style="font-size:11.5px;color:var(--slate)">'+esc(cpaCallWhen(row.start_time))+' &middot; '+esc(cpaCallDur(row.duration_sec))+'</div></div>'
    +'<audio controls autoplay style="flex:1 1 320px" src="'+esc(data.url)+'"></audio>'
    +'<button class="btn btn-sm" onclick="document.getElementById(\'cciAudio\').innerHTML=\'\'">Close</button></div>';
  try { host.scrollIntoView({ behavior:'smooth', block:'nearest' }); } catch(_e){}
};

/* Typing searches the rows at once and the TRANSCRIPTS a moment later. The words of a call are not
   on the row - carrying 1,500 transcripts into the page to search them there would cost megabytes
   to find one sentence - so the database is asked instead, and what it finds joins the filter when
   it arrives. A reply for a search the person has already typed past is dropped. */
window.cciSearch = function(v){
  CCI.q = v;
  cciPaint();
  if (CCI.deepTimer) clearTimeout(CCI.deepTimer);
  const q = String(v||'').trim();
  if (q.length < 3){
    if (CCI.deep.size){ CCI.deep = new Set(); CCI.deepFor=''; cciPaint(); }
    return;
  }
  if (q === CCI.deepFor) return;
  CCI.deepTimer = setTimeout(async function(){
    const since = new Date(Date.now() - CCI.days*86400e3).toISOString();
    // % and _ are wildcards to ilike; a person searching for "50%" means the characters.
    const safe = q.replace(/[\\%_]/g, function(m){ return '\\' + m; });
    const { data, error } = await sb.schema('postsales').from('agent_calls')
      .select('call_id').gte('start_time', since).ilike('transcript', '%'+safe+'%').limit(1000);
    if (error) return;                       // the row search still stands; no need to shout
    if (String(CCI.q||'').trim() !== q) return;   // they have typed on since
    CCI.deep = new Set((data||[]).map(r => r.call_id));
    CCI.deepFor = q;
    cciPaint();
  }, 400);
};

/* The call itself: what was said, and the recording beside it. The transcript is fetched for this
   one call only - see the select in cciLoad for why it is not already here. */
window.cciText = async function(callId){
  const row = (CCI.rows||[]).find(r => r.call_id === callId);
  const host = $('cciAudio'); if (!host) return;
  host.innerHTML = '<div class="card card-pad" style="margin-top:12px"><div class="loader"><div class="spin"></div></div></div>';
  try { host.scrollIntoView({ behavior:'smooth', block:'nearest' }); } catch(_e){}

  const { data, error } = await sb.schema('postsales').from('agent_calls')
    .select('transcript,transcript_turns,transcript_lang,transcript_summary')
    .eq('call_id', callId).maybeSingle();
  if (error || !data){
    host.innerHTML = '<div class="card card-pad empty" style="margin-top:12px">That call could not be opened just now.</div>';
    return;
  }

  const turns = Array.isArray(data.transcript_turns) ? data.transcript_turns : [];
  const body = turns.length
    ? turns.map(t => {
        const mine = String(t && t.speaker) === 'Agent';
        return '<div style="margin:0 0 8px;display:flex;gap:8px">'
          +'<span style="flex:0 0 72px;font-size:11.5px;color:'+(mine?'#0f766e':'var(--slate)')+';font-weight:600">'
            +esc(mine?'Agent':'Customer')+'</span>'
          +'<span style="font-size:13px;line-height:1.55">'+esc(String((t&&t.text)||''))+'</span></div>';
      }).join('')
    : '<div style="font-size:13px;white-space:pre-wrap;line-height:1.55">'+esc(data.transcript||'')+'</div>';

  let audio = '';
  if (row && row.storage_path){
    const { data:sig } = await s3Sign('get', String(row.storage_path).replace(/^s3:/,''));
    if (sig && sig.url) audio = '<audio controls style="width:100%;margin:10px 0" src="'+esc(sig.url)+'"></audio>';
  }

  host.innerHTML = '<div class="card card-pad" style="margin-top:12px">'
    +'<div style="display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap;margin-bottom:6px">'
      +'<div style="flex:1 1 240px"><b>'+esc((row&&row.agent_name)||'—')+'</b> &middot; '+esc((row&&(row.number||row.phone_e164))||'')
        +'<div style="font-size:11.5px;color:var(--slate)">'+esc(row?cpaCallWhen(row.start_time):'')
          +(row?' &middot; '+esc(cpaCallDur(row.duration_sec)):'')
          +(data.transcript_lang?' &middot; '+esc(data.transcript_lang):'')+'</div></div>'
      +'<button class="btn btn-sm" onclick="document.getElementById(\'cciAudio\').innerHTML=\'\'">Close</button></div>'
    +(data.transcript_summary?'<div style="font-size:12.5px;color:var(--slate);margin-bottom:8px">'+esc(data.transcript_summary)+'</div>':'')
    +audio
    +'<div style="max-height:46vh;overflow:auto;border-top:1px solid var(--line,#e5e7eb);padding-top:10px">'+body+'</div>'
    +'<div style="font-size:11px;color:var(--slate);margin-top:8px">Written down automatically from the recording. Worth checking against the audio before it is relied on.</div>'
    +'</div>';
};

/* ===================== WHO IS ON THE LINE (7 Dec 2026) =====================
   Sir: filter out the organisation's own numbers so this tab holds real customer calls, and identify the
   customer behind each call, with the logic explained. The work is done in the database and the transcribe
   function; this is how it is shown and how a person corrects it. */

// which list a call belongs to: our own numbers / people we know are not customers / customer calls
function cciKind(r){
  if (r.is_internal) return 'own';
  if (r.party && r.party !== 'customer') return 'other';
  return 'cust';
}
function cciUnitText(r){
  const u = CCI.units[r.unit_id];
  return u ? [u.project, u.tower, u.code].filter(Boolean).join(' · ') : '';
}
const CCI_PARTY = { customer:'Customer', staff:'Colleague', vendor:'Bank / vendor', prospect:'Prospect', other:'Other' };
const cciDigitsOnly = s => /^[0-9+ ]*$/.test(String(s||''));

/* The caller cell: who it is and HOW we know, in one place. The coloured tag says how it was settled and
   its hover text is the sentence the system wrote down at the time. */
function cciWho(r, num){
  const sub = t => t ? '<div style="font-size:11.5px;color:var(--slate);margin-top:2px">'+t+'</div>' : '';
  const saved = (r.phonebook_name && !cciDigitsOnly(r.phonebook_name)) ? 'saved as '+esc(r.phonebook_name) : '';
  if (r.is_internal)
    return esc(num)+' <span class="tag t-gray" title="One of our own numbers - a call inside the organisation">Our number</span>'+sub(esc(r.internal_label||''));
  if (r.identity_method){
    const nm = r.contact_name || CCI.cust[r.customer_id] || 'Customer';
    const how = r.identity_method === 'phone' ? ['By phone number','t-green']
              : r.identity_method === 'conversation' ? ['From the call','t-blue'] : ['Confirmed','t-green'];
    return '<b>'+esc(nm)+'</b> <span class="tag '+how[1]+'" title="'+esc(r.identity_reason||'')+'">'+how[0]+'</span>'
      + sub(esc([cciUnitText(r), num].filter(Boolean).join(' · ')));
  }
  if (r.party && r.party !== 'customer')
    return esc(num)+' <span class="tag t-gray" title="'+esc(r.party_reason||'')+'">'+esc(CCI_PARTY[r.party]||r.party)+'</span>'+sub(saved);
  const cands = Array.isArray(r.identity_candidates) ? r.identity_candidates : [];
  const c = cands[0];
  const maybe = c ? 'Maybe '+esc(c.name)+(c.unit ? ' ('+esc([c.project, c.unit].filter(Boolean).join(' · '))+')' : '') : '';
  if (r.party === 'customer')
    return esc(num)+' <span class="tag t-amber" title="'+esc(r.identity_reason||'')+'">Customer - which one?</span>'+sub(maybe || saved);
  return esc(num)+(c ? ' <span class="tag t-amber" title="'+esc(r.identity_reason||'')+'">Shared number</span>' : '')+sub(saved);
}

/* The explanation, on the page, with this period's numbers. Closed by default. */
function cciHow(rows){
  const n = f => rows.filter(f).length;
  const own = n(r => r.is_internal), phone = n(r => !r.is_internal && r.identity_method === 'phone'),
        conv = n(r => !r.is_internal && r.identity_method === 'conversation'), man = n(r => !r.is_internal && r.identity_method === 'manual'),
        oth = n(r => !r.is_internal && r.party && r.party !== 'customer'),
        which = n(r => !r.is_internal && r.party === 'customer' && !r.identity_method),
        open = n(r => !r.is_internal && !r.party && !r.identity_method);
  const li = (a,b) => '<li style="margin:5px 0"><b>'+a+'</b> '+b+'</li>';
  return '<details style="margin:0 0 12px;border:1px solid var(--line,#e5e7eb);border-radius:10px;padding:9px 14px;background:var(--card,#fff)">'
    +'<summary style="cursor:pointer;font-size:13px;font-weight:600">How callers are identified'
      +'<span style="font-weight:400;color:var(--slate);margin-left:8px">'+own+' on our own numbers · '+(phone+conv+man)+' customer calls identified · '+which+' to match · '+oth+' colleagues, banks and others · '+open+' not worked out yet</span></summary>'
    +'<ol style="font-size:12.5px;line-height:1.55;margin:10px 0 4px 18px;padding:0">'
    + li('Our own numbers first.','The directory of staff, WhatsApp-marketing, OTP and spare SIMs is matched on the last ten digits of the number. A match is an internal call and is kept out of <i>Customer calls</i> ('+own+' here).')
    + li('Then the phone number against every record of a buyer.','Farvision contacts (the master list), portal customers and booking applicants. One person behind the number identifies the call and, where the number belongs to one flat, the flat too ('+phone+' here). If several different people share the number (a family, a broker) nothing is guessed.')
    + li('Then what was said.','Where the number settles nothing, the call is read: is the other person a customer, a colleague, a bank or vendor, a prospect, or someone else? And what name, project and flat did they give? Those are scored against the buyer records - 0.6 for the name, 0.25 for the flat, 0.15 for the project. Only a score of 0.80 or more, clearly ahead of the next, links the call by itself ('+conv+' here); anything weaker is offered as a suggestion for a person to confirm ('+which+' waiting).')
    + li('A person has the last word.','The <i class="fa-solid fa-user-check"></i> button on a call lets you pick the customer, change the type of caller, or mark a number as ours. What a person decides is never overwritten ('+man+' so far).')
    +'</ol>'
    +'<div style="font-size:12px;color:var(--slate);margin:6px 0 2px">A call is hidden from <i>Customer calls</i> only when we are sure it is not one. Anything not yet worked out stays in the list. Hover a coloured tag to see the reason recorded for that call.</div>'
    +'</details>';
}

/* ---- the "Who is this?" window ---- */
window.cciWhoOpen = function(callId){
  const r = (CCI.rows||[]).find(x => x.call_id === callId); if (!r) return;
  const num = r.number || r.phone_e164 || '';
  const cands = Array.isArray(r.identity_candidates) ? r.identity_candidates : [];
  const btn = (label, fn, cls) => '<button class="btn btn-sm '+(cls||'')+'" onclick="'+fn+'">'+label+'</button>';
  const pick = (c) => '<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-top:1px solid var(--line,#e5e7eb)">'
    +'<div style="flex:1;min-width:0"><b>'+esc(c.name||c.contact_name||'')+'</b>'
    +'<div style="font-size:11.5px;color:var(--slate)">'+esc([c.project, c.tower, c.unit||c.unit_code].filter(Boolean).join(' · '))
      +(c.phone_tail?' · phone ends '+esc(c.phone_tail):'')+(c.why?' · '+esc(c.why):'')+'</div></div>'
    +btn('This one','cciWhoLink(\''+escJs(callId)+'\','+(Number(c.unit_id)||'null')+','+(Number(c.customer_id)||'null')+',\''+escJs(c.name||c.contact_name||'')+'\')','btn-primary')+'</div>';
  let body = '';
  if (r.is_internal){
    body = '<div style="font-size:13px;margin-bottom:10px">This is one of our own numbers'+(r.internal_label?' - <b>'+esc(r.internal_label)+'</b>':'')+', so the call counts as internal.</div>'
      + btn('This is not one of our numbers','cciWhoUnmark(\''+escJs(callId)+'\')');
  } else {
    body = (r.identity_reason ? '<div style="font-size:12.5px;color:var(--slate);margin-bottom:10px"><b>How this was worked out:</b> '+esc(r.identity_reason)+'</div>' : '')
      + (cands.length ? '<div style="font-size:12px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;color:var(--slate);margin-top:6px">Suggestions</div>'+cands.map(pick).join('') : '')
      + '<div style="font-size:12px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;color:var(--slate);margin:12px 0 4px">Find the customer</div>'
      + '<input id="cciWhoQ" placeholder="Name, phone digits or flat number" oninput="cciWhoSearch(\''+escJs(callId)+'\',this.value)" style="width:100%;box-sizing:border-box">'
      + '<div id="cciWhoRes" style="margin-top:4px"></div>'
      + '<div style="font-size:12px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;color:var(--slate);margin:14px 0 6px">Or say what kind of caller this was</div>'
      + '<div style="display:flex;gap:6px;flex-wrap:wrap">'
        + Object.keys(CCI_PARTY).map(k => btn(esc(CCI_PARTY[k]),'cciWhoParty(\''+escJs(callId)+'\',\''+k+'\')', r.party===k?'btn-primary':'')).join('')
        + (r.party||r.identity_method ? btn('Work it out again','cciWhoParty(\''+escJs(callId)+'\',null)') : '')
      + '</div>'
      + '<div style="margin-top:14px;padding-top:10px;border-top:1px solid var(--line,#e5e7eb)">'
      +   '<div style="font-size:12.5px;margin-bottom:6px">Is <b>'+esc(num)+'</b> one of our own numbers (staff, a spare SIM)? Every call on it will be kept out of <i>Customer calls</i>.</div>'
      +   '<div style="display:flex;gap:6px"><input id="cciWhoLabel" placeholder="Whose number is it?" style="flex:1" value="'+esc(r.phonebook_name && !cciDigitsOnly(r.phonebook_name) ? r.phonebook_name : '')+'">'
      +   btn('Mark as our number','cciWhoInternal(\''+escJs(callId)+'\')')+'</div></div>';
  }
  openModal('<div class="modal-head"><h3><i class="fa-solid fa-user-check"></i> Who is this?</h3><span class="x" onclick="closeModal()">&times;</span></div>'
    +'<div class="modal-body">'
    +'<div style="margin-bottom:12px"><b>'+esc(num)+'</b>'+(r.phonebook_name && !cciDigitsOnly(r.phonebook_name) ? ' <span style="color:var(--slate)">saved as '+esc(r.phonebook_name)+'</span>' : '')
      +'<div style="font-size:11.5px;color:var(--slate)">'+esc(cpaCallWhen(r.start_time))+' · '+esc(r.agent_name||'—')+' · '+(r.inbound?'Incoming':'Outgoing')+' · '+esc(cpaCallDur(r.duration_sec))+'</div>'
      +(r.transcript_summary?'<div style="font-size:12.5px;margin-top:6px">'+esc(r.transcript_summary)+'</div>':'')+'</div>'
    +body+'</div>', 'lg');
};

let CCI_WHO_TIMER = null;
window.cciWhoSearch = function(callId, v){
  if (CCI_WHO_TIMER) clearTimeout(CCI_WHO_TIMER);
  const q = String(v||'').trim();
  const host = $('cciWhoRes'); if (!host) return;
  if (q.length < 3){ host.innerHTML = ''; return; }
  CCI_WHO_TIMER = setTimeout(async function(){
    const { data, error } = await sb.schema('postsales').rpc('search_buyers', { p_q: q });
    const h = $('cciWhoRes'); if (!h) return;
    if (error){ h.innerHTML = '<div style="color:var(--err)">'+esc(error.message)+'</div>'; return; }
    h.innerHTML = (data||[]).length
      ? data.map(c => '<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-top:1px solid var(--line,#e5e7eb)">'
          +'<div style="flex:1;min-width:0"><b>'+esc(c.contact_name)+'</b><div style="font-size:11.5px;color:var(--slate)">'
          +esc([c.project, c.tower, c.unit_code].filter(Boolean).join(' · '))+(c.phone_tail?' · phone ends '+esc(c.phone_tail):'')+'</div></div>'
          +'<button class="btn btn-sm btn-primary" onclick="cciWhoLink(\''+escJs(callId)+'\','+(Number(c.unit_id)||'null')+','+(Number(c.customer_id)||'null')+',\''+escJs(c.contact_name||'')+'\')">This one</button></div>').join('')
      : '<div style="font-size:12.5px;color:var(--slate);padding:8px 0">No buyer matches that.</div>';
  }, 300);
};

async function cciWhoDone(msg){
  closeModal(); toast(msg, 'ok');
  const host = $('cpaBody'); if (host) await cciRender(host);
}
window.cciWhoLink = async function(callId, unitId, customerId, name){
  const { error } = await sb.schema('postsales').rpc('link_call_buyer', { p_call_id: callId, p_unit_id: unitId, p_customer_id: customerId, p_name: name });
  if (error) return toast(error.message, 'err');
  cciWhoDone('Linked to '+name);
};
window.cciWhoParty = async function(callId, party){
  const { error } = await sb.schema('postsales').rpc('set_call_party', { p_call_id: callId, p_party: party });
  if (error) return toast(error.message, 'err');
  cciWhoDone(party ? 'Marked as '+CCI_PARTY[party].toLowerCase() : 'Will be worked out again');
};
window.cciWhoInternal = async function(callId){
  const r = (CCI.rows||[]).find(x => x.call_id === callId); if (!r) return;
  const lab = ($('cciWhoLabel')||{}).value || '';
  const { data, error } = await sb.schema('postsales').rpc('mark_internal', { p_number: r.number || r.phone_e164, p_label: lab });
  if (error) return toast(error.message, 'err');
  cciWhoDone('Marked as our number - '+(data||0)+' call'+(data===1?'':'s')+' moved out of Customer calls');
};
window.cciWhoUnmark = async function(callId){
  const r = (CCI.rows||[]).find(x => x.call_id === callId); if (!r) return;
  const { data, error } = await sb.schema('postsales').rpc('unmark_internal', { p_number: r.number || r.phone_e164 });
  if (error) return toast(error.message, 'err');
  cciWhoDone('No longer treated as our number - '+(data||0)+' call'+(data===1?'':'s')+' will be worked out afresh');
};

/* ===================== TICKETS FROM CALLS (7 Dec 2026) =====================
   The AI reads each new customer call (identified as a portal customer, from the last four days) and, if it is a
   real issue or request, writes a DRAFT here. A draft is not a ticket: nothing reaches the customer's portal or
   Zoho Desk until the person using this tab presses Publish on it - and Publish asks first. Publish makes the
   portal ticket (postsales.publish_call_ticket) and then asks the zoho-desk function to make the Zoho Desk one;
   if Zoho Desk refuses, the portal ticket stands and "Send to Zoho Desk" tries again. The switch at the top
   (starts OFF) decides whether new calls are read at all. */
function cciNav(pending){
  const b = (k, label, n) => '<button class="btn btn-sm '+(CCI.view===k?'btn-primary':'')+'" onclick="cciView(\''+k+'\')">'+label
    +(n ? ' <span class="tag t-amber" style="margin-left:4px">'+n+'</span>' : '')+'</button>';
  return '<div style="display:flex;gap:8px;margin:0 0 12px">'+b('calls','Calls')+b('tickets','Tickets from calls',pending)+'</div>';
}
window.cciView = function(v){
  CCI.view = v;
  const host = $('cpaBody'); if (host) cciRender(host);
};
async function cciPendingCount(){
  try {
    const { data } = await sb.schema('postsales').rpc('call_ticket_rows', { p_state:'pending' });
    return (data||[]).length;
  } catch(_e){ return 0; }
}

async function cciTickets(host){
  host.innerHTML = '<div class="loader"><div class="spin"></div></div>';
  let rows, auto = false, pend = 0;
  try {
    const [r, s, p] = await Promise.all([
      sb.schema('postsales').rpc('call_ticket_rows', { p_state: CCI.tstate }),
      sb.schema('postsales').from('call_intel_settings').select('value').eq('key','tickets_auto').maybeSingle(),
      CCI.tstate === 'pending' ? Promise.resolve(null) : sb.schema('postsales').rpc('call_ticket_rows', { p_state:'pending' })
    ]);
    if (r.error) throw new Error(r.error.message);
    rows = r.data || [];
    auto = !!(s.data && s.data.value === 'on');
    pend = CCI.tstate === 'pending' ? rows.length : ((p && p.data) || []).length;
  } catch(e){
    host.innerHTML = cciNav(0)+'<div class="card card-pad empty"><i class="fa-solid fa-triangle-exclamation"></i><div>Could not load the tickets: '+esc(String(e.message||e))+'</div></div>';
    return;
  }
  CCI.trows = rows; CCI.tauto = auto;
  const pill = (k, label) => '<button class="btn btn-sm '+(CCI.tstate===k?'btn-primary':'')+'" onclick="CCI.tstate=\''+k+'\';cciTickets($(\'cpaBody\'))">'+label+'</button>';
  host.innerHTML = cciNav(pend)
    +'<div class="card card-pad" style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin:0 0 12px">'
      +'<div style="flex:1 1 360px;font-size:12.5px;line-height:1.55"><b>'+(auto?'Drafting is ON':'Drafting is OFF')+'.</b> '
      + (auto ? 'Every few minutes the AI reads new customer calls from the last four days and writes a draft for each real issue or request.'
              : 'Nothing is being read or drafted. Turn it on and the AI reads new customer calls from the last four days and writes a draft for each real issue or request.')
      +' <b>A draft is not a ticket</b> - nothing reaches the customer or Zoho Desk until you press Publish on it.</div>'
      +'<button class="btn btn-sm '+(auto?'':'btn-primary')+'" onclick="cciTkAuto('+(auto?'false':'true')+')">'+(auto?'Turn drafting off':'Turn drafting on')+'</button></div>'
    +'<div style="display:flex;gap:8px;margin:0 0 12px">'+pill('pending','Waiting for you')+pill('published','Published')+pill('hidden','Hidden')+'</div>'
    +(rows.length ? rows.map(cciTkCard).join('')
      : '<div class="card card-pad empty">'+(CCI.tstate==='pending'
          ? 'No drafts waiting.'+(auto ? '' : ' Drafting is off, so none are being made.')
          : CCI.tstate==='published' ? 'Nothing published yet.' : 'Nothing hidden.')+'</div>');
}

function cciTkCard(t){
  const tag = (txt, cls, title) => '<span class="tag '+cls+'"'+(title?' title="'+esc(title)+'"':'')+'>'+esc(txt)+'</span>';
  const urg = { high:['High','t-red'], normal:['Normal','t-gray'], low:['Low','t-gray'] }[t.urgency] || ['Normal','t-gray'];
  const how = t.identity_method === 'phone' ? 'By phone number' : t.identity_method === 'conversation' ? 'From the call' : t.identity_method === 'manual' ? 'Confirmed' : '';
  const open = Array.isArray(t.open_tickets) ? t.open_tickets : [];
  const call = esc(cpaCallWhen(t.start_time))+' · '+(t.inbound?'Incoming':'Outgoing')+' · '+esc(t.agent_name||'—')+' · '+esc(cpaCallDur(t.duration_sec));
  const head = '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="font-size:14px">'+esc(t.customer_name||'Customer')+'</b>'
    +(t.flat ? '<span style="color:var(--slate);font-size:12.5px">'+esc(t.flat)+'</span>' : '')
    +(t.category ? tag(t.category,'t-blue') : '')+tag(urg[0]+' urgency',urg[1])
    +(how ? tag(how,'t-green','How the customer was identified') : '')+'</div>'
    +'<div style="font-size:11.5px;color:var(--slate);margin:3px 0 8px">'+call+'</div>';
  const readBtn = '<button class="btn btn-sm" onclick="cciTkRead(\''+escJs(t.call_id)+'\')"><i class="fa-solid fa-align-left"></i> Read the call</button>';
  let body = '';
  if (t.state === 'pending'){
    body = '<div class="frm"><label>Subject</label><input id="cciTkS_'+t.id+'" value="'+esc(t.subject)+'" style="width:100%;box-sizing:border-box"></div>'
      +'<div class="frm" style="margin-top:8px"><label>What the customer will see</label><textarea id="cciTkD_'+t.id+'" rows="6" style="width:100%;box-sizing:border-box">'+esc(t.description)+'</textarea></div>'
      +(t.reason ? '<div style="font-size:12px;color:var(--slate);margin-top:8px"><b>Why the AI proposed it</b> (for you only, never shown to the customer): '+esc(t.reason)+'</div>' : '')
      +(open.length ? '<div style="font-size:12px;margin-top:8px;padding:8px 10px;border-radius:8px;background:#fffbeb;border:1px solid #fde68a;color:#92400e"><b>Already open for this customer:</b> '
          +open.map(o => esc(o.subject)+' ('+esc(String(o.status||'').replace('_',' '))+')').join(' · ')+'</div>' : '')
      +'<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;align-items:center">'+readBtn
        +'<span style="flex:1"></span>'
        +'<button class="btn btn-sm" onclick="cciTkHide('+t.id+')">Not a ticket - hide</button>'
        +'<button class="btn btn-sm btn-primary" onclick="cciTkPublish('+t.id+')"><i class="fa-solid fa-paper-plane"></i> Publish to portal and Zoho Desk</button></div>';
  } else if (t.state === 'published'){
    const zoho = t.zoho_synced
      ? '<span class="tag t-green">Zoho Desk '+(t.zoho_ticket_number?'#'+esc(t.zoho_ticket_number):'created')+(t.zoho_status?' · '+esc(t.zoho_status):'')+'</span>'
      : '<span class="tag t-amber">In the portal, not in Zoho Desk yet</span> <button class="btn btn-sm" onclick="cciTkZoho('+t.id+')">Send to Zoho Desk</button>';
    body = '<div style="font-weight:600;margin-bottom:4px">'+esc(t.subject)+'</div><div style="white-space:pre-wrap;font-size:12.5px;color:var(--slate)">'+esc(t.description)+'</div>'
      +'<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center">'+zoho+'<span style="flex:1"></span>'
      +'<span style="font-size:11.5px;color:var(--slate)">Published by '+esc(t.decided_by||'')+' · '+esc(t.decided_at?cpaCallWhen(t.decided_at):'')+'</span>'+readBtn+'</div>';
  } else {
    body = '<div style="font-weight:600;margin-bottom:4px">'+esc(t.subject)+'</div><div style="white-space:pre-wrap;font-size:12.5px;color:var(--slate)">'+esc(t.description)+'</div>'
      +'<div style="display:flex;gap:8px;margin-top:10px;align-items:center"><span style="font-size:11.5px;color:var(--slate)">Hidden by '+esc(t.decided_by||'')+'</span><span style="flex:1"></span>'+readBtn
      +'<button class="btn btn-sm" onclick="cciTkRestore('+t.id+')">Put back in the queue</button></div>';
  }
  return '<div class="card card-pad" id="cciTk_'+t.id+'" style="margin:0 0 12px">'+head+body+'</div>';
}

async function cciTkRun(label, fn){
  if (CCI.tbusy) return;
  CCI.tbusy = true;
  try { await fn(); }
  catch(e){ toast(String((e && e.message) || e), 'err'); }
  CCI.tbusy = false;
  const host = $('cpaBody'); if (host) await cciTickets(host);
}
async function cciZohoCreate(ticketId){
  const { data:{ session } } = await sb.auth.getSession();
  const res = await fetch(SUPABASE_URL+'/functions/v1/zoho-desk', {
    method:'POST',
    headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+(session&&session.access_token), 'apikey':SUPABASE_KEY },
    body: JSON.stringify({ action:'create', ticketId: ticketId })
  });
  const out = await res.json().catch(()=>({}));
  if (!res.ok || out.error) return { ok:false, error: out.error || ('Zoho Desk answered '+res.status) };
  return { ok:true, number: out.zoho_ticket_number };
}
window.cciTkPublish = async function(id){
  const t = (CCI.trows||[]).find(x => x.id === id); if (!t || CCI.tbusy) return;
  const subject = ($('cciTkS_'+id)||{}).value || '', desc = ($('cciTkD_'+id)||{}).value || '';
  if (!subject.trim() || !desc.trim()) return toast('A ticket needs a subject and a description.', 'err');
  if (!await confirmDialog('This creates a ticket in '+(t.customer_name||'the customer')+'\'s portal and in Zoho Desk, and they will see it. It cannot be taken back from here.',
        { title:'Publish this ticket?', okLabel:'Publish' })) return;
  await cciTkRun('publish', async function(){
    const { data:tid, error } = await sb.schema('postsales').rpc('publish_call_ticket', { p_id:id, p_subject:subject, p_description:desc });
    if (error) throw new Error(error.message);
    const z = await cciZohoCreate(tid);
    if (z.ok) toast('Published. Zoho Desk ticket '+(z.number ? '#'+z.number : 'created')+'.', 'ok');
    else toast('Published in the portal, but Zoho Desk said: '+z.error+'. Use "Send to Zoho Desk" to try again.', 'warn');
  });
};
window.cciTkZoho = async function(id){
  const t = (CCI.trows||[]).find(x => x.id === id); if (!t || !t.ticket_id) return;
  await cciTkRun('zoho', async function(){
    const z = await cciZohoCreate(t.ticket_id);
    if (z.ok) toast('Zoho Desk ticket '+(z.number ? '#'+z.number : 'created')+'.', 'ok');
    else toast('Zoho Desk said: '+z.error, 'warn');
  });
};
window.cciTkHide = async function(id){
  await cciTkRun('hide', async function(){
    const { error } = await sb.schema('postsales').rpc('hide_call_ticket', { p_id:id });
    if (error) throw new Error(error.message);
    toast('Hidden - no ticket was made.', 'ok');
  });
};
window.cciTkRestore = async function(id){
  await cciTkRun('restore', async function(){
    const { error } = await sb.schema('postsales').rpc('restore_call_ticket', { p_id:id });
    if (error) throw new Error(error.message);
    toast('Back in the queue.', 'ok');
  });
};
window.cciTkAuto = async function(on){
  await cciTkRun('auto', async function(){
    const { error } = await sb.schema('postsales').rpc('set_tickets_auto', { p_on:!!on });
    if (error) throw new Error(error.message);
    toast(on ? 'Drafting is on. Nothing reaches a customer until you publish.' : 'Drafting is off.', 'ok');
  });
};
/* the call behind a draft: what was said, and the recording */
window.cciTkRead = async function(callId){
  const { data, error } = await sb.schema('postsales').from('agent_calls')
    .select('transcript,transcript_turns,transcript_lang,transcript_summary,storage_path,agent_name,start_time,duration_sec,number').eq('call_id', callId).maybeSingle();
  if (error || !data) return toast('That call could not be opened just now.', 'err');
  const turns = Array.isArray(data.transcript_turns) ? data.transcript_turns : [];
  const body = turns.length ? turns.map(t => {
      const mine = String(t && t.speaker) === 'Agent';
      return '<div style="margin:0 0 8px;display:flex;gap:8px"><span style="flex:0 0 72px;font-size:11.5px;color:'+(mine?'#0f766e':'var(--slate)')+';font-weight:600">'+esc(mine?'Agent':'Customer')+'</span>'
        +'<span style="font-size:13px;line-height:1.55">'+esc(String((t&&t.text)||''))+'</span></div>';
    }).join('') : '<div style="font-size:13px;white-space:pre-wrap;line-height:1.55">'+esc(data.transcript||'')+'</div>';
  let audio = '';
  if (data.storage_path){
    const { data:sig } = await s3Sign('get', String(data.storage_path).replace(/^s3:/,''));
    if (sig && sig.url) audio = '<audio controls style="width:100%;margin:10px 0" src="'+esc(sig.url)+'"></audio>';
  }
  openModal('<div class="modal-head"><h3><i class="fa-solid fa-align-left"></i> The call</h3><span class="x" onclick="closeModal()">&times;</span></div>'
    +'<div class="modal-body"><div style="font-size:12px;color:var(--slate);margin-bottom:6px">'+esc(data.agent_name||'—')+' · '+esc(data.number||'')+' · '+esc(cpaCallWhen(data.start_time))+' · '+esc(cpaCallDur(data.duration_sec))+(data.transcript_lang?' · '+esc(data.transcript_lang):'')+'</div>'
    +(data.transcript_summary?'<div style="font-size:12.5px;margin-bottom:8px">'+esc(data.transcript_summary)+'</div>':'')+audio
    +'<div style="max-height:46vh;overflow:auto;border-top:1px solid var(--line,#e5e7eb);padding-top:10px">'+body+'</div>'
    +'<div style="font-size:11px;color:var(--slate);margin-top:8px">Written down automatically from the recording. Check it against the audio before publishing.</div></div>', 'lg');
};
