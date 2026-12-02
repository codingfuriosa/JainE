/* ---------- Customer Portal Admin, tab 14: Call Recordings ----------
   The Post Sales team's calls, as FasterQ saw them, with the audio served from OUR bucket rather
   than theirs. postsales-calls-sync fetches every three hours and copies each recording into S3;
   FasterQ keeps a month at most, so by the time anybody wants a call from six weeks ago, ours is
   the only copy left.

   PLAYED THROUGH s3-sign, NOT FROM A LINK. FasterQ's own recording URLs need no login - anyone
   holding one can listen to a customer conversation. Ours are signed for five minutes, for a
   person the database has already agreed may hear them (postsales.can_see_calls).

   WHO IS SHOWN WHAT: everything, to everyone who reaches this tab. The team is four people and
   their manager; a per-agent wall would be ceremony, not privacy. The wall that matters is the one
   on the tab itself - the photo-only roles (site engineers, the photo backup) never see it. */

const CPA_CALL = { rows:null, cust:{}, agent:'', kind:'', q:'', days:7, busy:false, status:null,
                   deep:new Set(), deepFor:'', deepTimer:null };

/* A week of calls is around 1,500 rows and PostgREST stops at 1,000 without a word about it, so
   the pages are asked for explicitly. (The same silent ceiling that FasterQ's own API has; the
   lesson was learned there first.) */
async function cpaCallLoad(days){
  const since = new Date(Date.now() - days*86400e3).toISOString();
  const out = [];
  for (let from = 0; from < 20000; from += 1000){
    const { data, error } = await sb.schema('postsales').from('agent_calls')
      /* has_transcript is a generated column and transcript_summary is a line or two; the
          transcript ITSELF is fetched only when somebody opens one. A page of 1,500 calls that
          carried every transcript would be megabytes to show a table. */
      .select('call_id,start_time,answered,inbound,duration_sec,number,phone_e164,phonebook_name,'
             +'agent_name,agent_email,storage_path,rec_bytes,mirror_error,customer_id,'
             +'has_transcript,transcript_summary,transcript_lang')
      .gte('start_time', since)
      .order('start_time', { ascending:false })
      .range(from, from+999);
    if (error) throw new Error(error.message);
    out.push(...(data||[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

function cpaCallDur(s){
  s = Number(s)||0;
  const m = Math.floor(s/60), r = s%60;
  return m ? m+'m '+String(r).padStart(2,'0')+'s' : r+'s';
}
function cpaCallWhen(t){
  const d = new Date(t);
  return d.toLocaleString('en-IN', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit', hour12:true });
}

async function cpaRenderCalls(host){
  let rows;
  try { rows = await cpaCallLoad(CPA_CALL.days); }
  catch(e){
    host.innerHTML = '<div class="card card-pad empty"><i class="fa-solid fa-triangle-exclamation"></i>'
      + '<div>Could not load the calls: '+esc(String(e.message||e))+'</div></div>';
    return;
  }
  CPA_CALL.rows = rows;

  /* The customer behind a number, where there is one. Only about one call in five is to somebody
     we hold - the rest are prospects, vendors and wrong numbers - so this decorates the list and
     never filters it. */
  const ids = [...new Set(rows.map(r=>r.customer_id).filter(Boolean))];
  CPA_CALL.cust = {};
  for (let i=0; i<ids.length; i+=500){
    const { data } = await sb.schema('cust').from('customers')
      .select('id,full_name').in('id', ids.slice(i, i+500));
    (data||[]).forEach(c => { CPA_CALL.cust[c.id] = c.full_name; });
  }

  const agents = {};
  rows.forEach(r => { const k = r.agent_name||'—'; agents[k] = (agents[k]||0)+1; });
  const opt = (v,l,cur) => '<option value="'+esc(v)+'"'+(v===cur?' selected':'')+'>'+esc(l)+'</option>';

  host.innerHTML =
     '<div class="cph-filters" style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px">'
      +'<div class="frm" style="min-width:140px"><label>Period</label><select onchange="cpaCallDays(this.value)">'
        + [1,3,7,14,30].map(d=>opt(String(d), d===1?'Today and yesterday':'Last '+d+' days', String(CPA_CALL.days))).join('')
      +'</select></div>'
      +'<div class="frm" style="min-width:160px"><label>Caller</label><select onchange="CPA_CALL.agent=this.value;cpaCallPaint()">'
        + opt('','All callers ('+rows.length+')',CPA_CALL.agent)
        + Object.keys(agents).sort((a,b)=>agents[b]-agents[a]).map(k=>opt(k,k+' ('+agents[k]+')',CPA_CALL.agent)).join('')
      +'</select></div>'
      +'<div class="frm" style="min-width:170px"><label>Show</label><select onchange="CPA_CALL.kind=this.value;cpaCallPaint()">'
        + opt('','Every call',CPA_CALL.kind) + opt('rec','With a recording',CPA_CALL.kind)
        + opt('txt','With a transcript',CPA_CALL.kind)
        + opt('ans','Answered only',CPA_CALL.kind) + opt('miss','Not answered',CPA_CALL.kind)
      +'</select></div>'
      +'<div class="frm" style="flex:1 1 200px"><label>Search</label>'
        +'<input placeholder="Number, customer, or a word that was said" value="'+esc(CPA_CALL.q)+'" oninput="cpaCallSearch(this.value)"></div>'
      +'<button class="btn btn-sm" onclick="cpaCallSync()" id="cpaCallSyncBtn"><i class="fa-solid fa-rotate"></i> Fetch now</button>'
     +'</div>'
    +'<div id="cpaCallSummary"></div>'
    +'<div id="cpaCallList"></div>'
    +'<div style="font-size:12px;color:var(--slate);margin-top:10px">Answered calls over fifteen seconds are written down automatically, in whichever of Bengali, Hindi and English was spoken, with a summary in English. '
      +'Searching looks in the numbers, the customer names and the words of the call itself. '
      +'Calls arrive from FasterQ every three hours and the recording is copied into our own storage within fifteen minutes of that. '
      +'FasterQ deletes each month\'s recordings when the next begins, so for anything older than that the copy here is the only one. '
      +'Play opens a link that works for five minutes and for you alone.</div>';
  cpaCallPaint();
}

window.cpaCallDays = async function(v){
  CPA_CALL.days = Number(v)||7;
  const host = $('cpaBody'); if(!host) return;
  host.innerHTML = '<div class="loader"><div class="spin"></div></div>';
  await cpaRenderCalls(host);
};

window.cpaCallPaint = function(){
  const host = $('cpaCallList'); if(!host || !CPA_CALL.rows) return;
  const q = CPA_CALL.q.trim().toLowerCase();
  const list = CPA_CALL.rows.filter(r =>
       (!CPA_CALL.agent || (r.agent_name||'—') === CPA_CALL.agent)
    && (CPA_CALL.kind !== 'rec'  || !!r.storage_path)
    && (CPA_CALL.kind !== 'txt'  || !!r.has_transcript)
    && (CPA_CALL.kind !== 'ans'  || r.answered)
    && (CPA_CALL.kind !== 'miss' || !r.answered)
    /* what is on the row, matched here and at once; what is only in the transcript, matched by
       the database and arriving a moment later as CPA_CALL.deep. */
    && (!q || CPA_CALL.deep.has(r.call_id)
           || [r.number, r.phone_e164, r.phonebook_name, r.transcript_summary, CPA_CALL.cust[r.customer_id]]
                .some(x => String(x||'').toLowerCase().indexOf(q) !== -1)));

  const mins = Math.round(list.reduce((s,r)=>s+(r.duration_sec||0),0)/60);
  const recs = list.filter(r=>r.storage_path).length;
  const sum = $('cpaCallSummary');
  if (sum) sum.innerHTML =
     '<div style="display:flex;gap:18px;flex-wrap:wrap;font-size:12.5px;color:var(--slate);margin-bottom:10px">'
    +'<span><b style="color:var(--ink,#111)">'+list.length+'</b> calls</span>'
    +'<span><b style="color:var(--ink,#111)">'+list.filter(r=>r.answered).length+'</b> answered</span>'
    +'<span><b style="color:var(--ink,#111)">'+recs+'</b> recorded</span>'
    +'<span><b style="color:var(--ink,#111)">'+mins+'</b> minutes</span>'
    +(CPA_CALL.status?'<span style="margin-left:auto">'+esc(CPA_CALL.status)+'</span>':'')
    +'</div>';

  const rows = list.map(r => {
    const who = CPA_CALL.cust[r.customer_id];
    const num = r.number || r.phone_e164 || '—';
    /* escJs, not esc, for the handler argument: esc leaves a single quote alone, and the id goes
       inside onclick="cpaCallPlay('...')". FasterQ's ids are call_<hex> today, but the row is
       their data, not ours, and the day it is not hex is not the day to find this out. */
    const play = r.storage_path
      ? '<button class="btn btn-sm" id="cpaPlay_'+esc(r.call_id)+'" onclick="cpaCallPlay(\''+escJs(r.call_id)+'\')">'
          +'<i class="fa-solid fa-play"></i> Play</button>'
      : (r.mirror_error
          ? '<span title="'+esc(r.mirror_error)+'" style="color:var(--slate);font-size:11.5px">not saved</span>'
          : (r.answered ? '<span style="color:var(--slate);font-size:11.5px">no recording</span>' : '—'));
    return [
      cpaCallWhen(r.start_time),
      esc(r.agent_name||'—'),
      esc(num) + (who ? '<div style="font-size:11.5px;color:var(--slate)">'+esc(who)+'</div>' : '')
        + (r.transcript_summary
            ? '<div style="font-size:11.5px;color:var(--slate);max-width:420px;margin-top:2px">'+esc(r.transcript_summary)+'</div>'
            : ''),
      r.inbound ? 'Incoming' : 'Outgoing',
      r.answered ? cpaCallDur(r.duration_sec)
                 : '<span style="color:var(--slate)">not answered</span>',
      play + (r.has_transcript
        ? ' <button class="btn btn-sm" title="Read the call" onclick="cpaCallText(\''+escJs(r.call_id)+'\')"><i class="fa-solid fa-align-left"></i></button>'
        : '')
    ];
  });

  host.innerHTML = rows.length
    ? cpaTable(['When','Caller','Number','Direction','Length','Recording'], rows)
      + '<div id="cpaCallAudio"></div>'
    : '<div class="card card-pad empty">No calls match.</div><div id="cpaCallAudio"></div>';
};

/* The audio element is built when Play is pressed, not with the row: a signed link lasts five
   minutes, and a page of 200 of them would be 200 expired links by the time anybody used one. */
window.cpaCallPlay = async function(callId){
  const row = (CPA_CALL.rows||[]).find(r => r.call_id === callId);
  if (!row || !row.storage_path) return;
  const btn = $('cpaPlay_'+callId);
  if (btn){ btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>'; }
  const key = String(row.storage_path).replace(/^s3:/,'');
  const { data, error } = await s3Sign('get', key);
  if (btn){ btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-play"></i> Play'; }
  if (error || !data || !data.url){
    toast((error && error.message) || 'That recording could not be opened just now.', 'err');
    return;
  }
  const host = $('cpaCallAudio'); if (!host) return;
  host.innerHTML = '<div class="card card-pad" style="margin-top:12px;display:flex;gap:14px;align-items:center;flex-wrap:wrap">'
    +'<div style="font-size:13px"><b>'+esc(row.agent_name||'—')+'</b> &middot; '+esc(row.number||row.phone_e164||'')
      +'<div style="font-size:11.5px;color:var(--slate)">'+esc(cpaCallWhen(row.start_time))+' &middot; '+esc(cpaCallDur(row.duration_sec))+'</div></div>'
    +'<audio controls autoplay style="flex:1 1 320px" src="'+esc(data.url)+'"></audio>'
    +'<button class="btn btn-sm" onclick="document.getElementById(\'cpaCallAudio\').innerHTML=\'\'">Close</button></div>';
  try { host.scrollIntoView({ behavior:'smooth', block:'nearest' }); } catch(_e){}
};

/* "Fetch now" asks the same function the cron asks, with the person's own token - the function
   checks postsales.can_see_calls() before it does anything. */
window.cpaCallSync = async function(){
  if (CPA_CALL.busy) return;
  CPA_CALL.busy = true;
  const btn = $('cpaCallSyncBtn');
  if (btn){ btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Fetching'; }
  try {
    const { data:{ session } } = await sb.auth.getSession();
    const res = await fetch(SUPABASE_URL+'/functions/v1/postsales-calls-sync', {
      method:'POST',
      headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+(session&&session.access_token), 'apikey':SUPABASE_KEY },
      body: JSON.stringify({ action:'sync' })
    });
    const out = await res.json().catch(()=>({}));
    if (!res.ok || out.error) throw new Error(out.error || ('sync '+res.status));
    CPA_CALL.status = out.created
      ? out.created+' new call'+(out.created===1?'':'s')+', '+out.mirrored+' recording'+(out.mirrored===1?'':'s')+' saved'
      : 'Nothing new';
    toast(CPA_CALL.status, 'ok');
    const host = $('cpaBody'); if (host) await cpaRenderCalls(host);
  } catch(e){
    toast(String(e.message||e), 'err');
  } finally {
    CPA_CALL.busy = false;
    const b = $('cpaCallSyncBtn');
    if (b){ b.disabled = false; b.innerHTML = '<i class="fa-solid fa-rotate"></i> Fetch now'; }
  }
};

/* Typing searches the rows at once and the TRANSCRIPTS a moment later. The words of a call are not
   on the row - carrying 1,500 transcripts into the page to search them there would cost megabytes
   to find one sentence - so the database is asked instead, and what it finds joins the filter when
   it arrives. A reply for a search the person has already typed past is dropped. */
window.cpaCallSearch = function(v){
  CPA_CALL.q = v;
  cpaCallPaint();
  if (CPA_CALL.deepTimer) clearTimeout(CPA_CALL.deepTimer);
  const q = String(v||'').trim();
  if (q.length < 3){
    if (CPA_CALL.deep.size){ CPA_CALL.deep = new Set(); CPA_CALL.deepFor=''; cpaCallPaint(); }
    return;
  }
  if (q === CPA_CALL.deepFor) return;
  CPA_CALL.deepTimer = setTimeout(async function(){
    const since = new Date(Date.now() - CPA_CALL.days*86400e3).toISOString();
    // % and _ are wildcards to ilike; a person searching for "50%" means the characters.
    const safe = q.replace(/[\\%_]/g, function(m){ return '\\' + m; });
    const { data, error } = await sb.schema('postsales').from('agent_calls')
      .select('call_id').gte('start_time', since).ilike('transcript', '%'+safe+'%').limit(1000);
    if (error) return;                       // the row search still stands; no need to shout
    if (String(CPA_CALL.q||'').trim() !== q) return;   // they have typed on since
    CPA_CALL.deep = new Set((data||[]).map(r => r.call_id));
    CPA_CALL.deepFor = q;
    cpaCallPaint();
  }, 400);
};

/* The call itself: what was said, and the recording beside it. The transcript is fetched for this
   one call only - see the select in cpaCallLoad for why it is not already here. */
window.cpaCallText = async function(callId){
  const row = (CPA_CALL.rows||[]).find(r => r.call_id === callId);
  const host = $('cpaCallAudio'); if (!host) return;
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
      +'<button class="btn btn-sm" onclick="document.getElementById(\'cpaCallAudio\').innerHTML=\'\'">Close</button></div>'
    +(data.transcript_summary?'<div style="font-size:12.5px;color:var(--slate);margin-bottom:8px">'+esc(data.transcript_summary)+'</div>':'')
    +audio
    +'<div style="max-height:46vh;overflow:auto;border-top:1px solid var(--line,#e5e7eb);padding-top:10px">'+body+'</div>'
    +'<div style="font-size:11px;color:var(--slate);margin-top:8px">Written down automatically from the recording. Worth checking against the audio before it is relied on.</div>'
    +'</div>';
};
