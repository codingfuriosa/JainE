/* ---------- Customer portal > Conversations: one thread of everything (26 Dec 2026) ----------
   The customer's emails, portal messages, WhatsApp and phone calls with us, newest first. The rows come from
   cust.my_conversations(), which answers a customer with their own only; the id is sent just for a staff preview.
   Switched on per project and block in Customer Features ('conversations'); it starts off.
   Four tabs (27 Dec 2026): everything, WhatsApp, Phone, Email. Portal messages are few and written like mail, so they are in Email. */

const CC = { cust:null, rows:[], tab:'all', more:false, open:{}, busy:false };
const CC_CH = { email:['Email','fa-solid fa-envelope','#b45309'], whatsapp:['WhatsApp','fa-brands fa-whatsapp','#15803d'], call:['Phone call','fa-solid fa-phone','#1d4ed8'], portal:['Portal','fa-solid fa-globe','#7c3aed'] };
const CC_TABS = [['all','All',null,'conversations'],['whatsapp','WhatsApp',['whatsapp'],'WhatsApp messages'],['call','Phone',['call'],'phone calls'],['email','Email',['email','portal'],'emails']];

function ccCss(){
  if(document.getElementById('ccCss')) return;
  const st=document.createElement('style'); st.id='ccCss';
  st.textContent=`
  .cc-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 14px}
  .cc-tabs button{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:7px 13px;font:inherit;font-size:12.5px;cursor:pointer}
  .cc-tabs button.on{background:var(--brand);border-color:var(--brand);color:#fff}
  .cc-m{display:flex;flex-direction:column;align-items:flex-start;margin-bottom:10px}
  .cc-m.me{align-items:flex-end}
  .cc-h{font-size:11.5px;color:var(--slate);margin-bottom:3px}
  .cc-b{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 13px;max-width:min(85%,640px);font-size:13.5px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ink)}
  .cc-m.me .cc-b{background:var(--brand-50)}
  .cc-call{width:min(100%,640px);max-width:100%;white-space:normal}
  .cc-call summary{cursor:pointer;font-size:12.5px;color:var(--brand)}
  .cc-turn{font-size:13px;margin-top:8px}
  .cc-turn b{font-size:11.5px;color:var(--slate)}
  .cc-tk{font-size:11.5px;color:var(--slate);margin-top:3px}`;
  document.head.appendChild(st);
}
async function ccFetch(before){
  const id=state.impersonating&&state.customer?state.customer.id:null;
  const {data,error}=await sb.schema('cust').rpc('my_conversations',{p_customer:id,p_before:before||null});
  if(error) throw error;
  return data||[];
}
async function custTabConversations(){
  ccCss();
  CC.cust=state.customer&&state.customer.id; CC.open={}; CC.tab='all';
  try{ CC.rows=await ccFetch(); CC.more=CC.rows.length>=150; }
  catch(e){ console.error(e); return '<div class="card card-pad empty">Your conversations could not be loaded just now. Please try again in a few minutes.</div>'; }
  return `<div class="csup-head" style="margin-bottom:12px"><h3 style="margin:0;font-size:17px">Conversations</h3>
    <p style="margin:4px 0 0;font-size:12.5px;color:var(--slate);max-width:64ch">Your emails, WhatsApp messages and phone calls with our customer care team, newest first. To write to us, use Support or reply to any of our emails.</p></div>
    <div id="ccHost">${ccBody()}</div>`;
}
function ccBody(){
  const has=(tab,r)=>!tab[2]||tab[2].includes(r.channel), cur=CC_TABS.find(x=>x[0]===CC.tab)||CC_TABS[0];
  const items=CC.rows.map((r,i)=>has(cur,r)?ccItem(r,i):'').join('');
  return '<div class="cc-tabs">'+CC_TABS.map(x=>`<button type="button" class="${cur===x?'on':''}" aria-pressed="${cur===x}" onclick="ccTab('${x[0]}')">${x[2]?`<i class="${CC_CH[x[0]][1]}"></i> `:''}${x[1]} (${CC.rows.filter(r=>has(x,r)).length}${CC.more?'+':''})</button>`).join('')+'</div>'
    +(items||`<div class="card card-pad empty">No ${cur[3]} to show yet.</div>`)
    +(CC.more?'<div style="text-align:center;margin-top:14px"><button type="button" class="btn" id="ccMore" onclick="ccOlder()">Show older</button></div>':'');
}
// The exact moment, India time. WhatsApp often reaches us with the minute only: no seconds are shown then.
function ccWhen(r){
  const d=new Date(r.at), sec=r.channel!=='whatsapp'||d.getUTCSeconds()!==0;
  return d.toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',...(sec?{second:'2-digit'}:{}),hour12:true,timeZone:'Asia/Kolkata'});
}
function ccItem(r,i){
  const ch=CC_CH[r.channel]||CC_CH.portal, call=r.channel==='call', s=r.seconds||0;
  const who=call?(r.mine?'You called us':'We called you'):r.mine?'You':((r.who?r.who+' · ':'')+'Customer care');
  const len=s?[s>=60?Math.floor(s/60)+' min':'',s%60?s%60+' sec':''].filter(Boolean).join(' '):'';
  // in the Phone tab the words are open from the start, in All they are one tap away
  const k=CC.tab+i, open=CC.open[k]===undefined?CC.tab==='call':CC.open[k];
  const body=call
    ?`<div class="cc-b cc-call"><div>${esc([r.who?'With '+r.who:'',len].filter(Boolean).join(' · ')||'Phone call')}</div>
        ${(r.turns||[]).length?`<details${open?' open':''} ontoggle="CC.open['${k}']=this.open"><summary>What was said</summary>
        <div class="cc-tk">Written down automatically, so some words may be wrong.</div>
        ${r.turns.map(t=>`<div class="cc-turn"><b>${t.speaker==='Agent'?esc(r.who||'Customer care'):'You'}</b><br>${esc(t.text||'')}</div>`).join('')}</details>`:''}</div>`
    :`<div class="cc-b">${r.media?'<i class="fa-solid fa-paperclip"></i> '+esc(ccMedia(r.media)):esc(r.body||'')}</div>`;
  return `<div class="cc-m${r.mine&&!call?' me':''}"><div class="cc-h"><i class="${ch[1]}" style="color:${ch[2]}" title="${ch[0]}"></i> ${esc(who)} · ${esc(ccWhen(r))}</div>${body}
    ${r.ticket?`<div class="cc-tk">Ticket #${esc(r.ticket)} · ${esc(r.ticket_subject||'')} · ${r.ticket_open?'Open':'Closed'}</div>`:''}</div>`;
}
function ccMedia(m){
  const k=String(m).split(':')[0], name=String(m).slice(k.length+1).trim();
  return ({image:'Photo',document:'Document',voice:'Voice message',audio:'Voice message',video:'Video'}[k]||'Attachment')+(name?': '+name:'');
}
window.ccTab=function(t){ CC.tab=t; const h=$('ccHost'); if(h) h.innerHTML=ccBody(); };
window.ccOlder=async function(){
  if(CC.busy||!CC.rows.length) return; CC.busy=true;
  const b=$('ccMore'); if(b){ b.disabled=true; b.textContent='Loading…'; }
  const cust=CC.cust;
  try{
    const old=await ccFetch(CC.rows[CC.rows.length-1].at);
    if(cust===CC.cust){ CC.rows=CC.rows.concat(old); CC.more=old.length>=150; }
  }catch(e){ toast('Could not load older messages. Please try again.','err'); }
  CC.busy=false; const h=$('ccHost'); if(h) h.innerHTML=ccBody();
};
