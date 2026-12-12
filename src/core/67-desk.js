/* =============================================================================================
   JAINE DESK (8 Dec 2026, Ayush: "in Mobile for Ayush Ruia only ... a sidebar system, on clicking one he will be able to see
   the data he wants ... if you make new HTML pages that's not clever, if the page is dynamic it would be better ... it should
   be mobile responsive" / "Separate App like CpChat" / "Everything in one go").
   ONE page (desk.html, an installable app like cpchat.html) for the Administrator (Ayush) only - canDesk(). The menu on the
   left is a drawer on a phone (always open on a wide screen); tapping an item swaps the content in the same page
   (#/desk/<item>), nothing reloads. It only READS tables the ERP already keeps; nothing is written.
     crm     Daily CRM Updates      acc.crm_daily_updates (the CRM & Sales -> Daily Updates tab)
     mkt     Marketing              camp.ads_daily / ads_entities / ads_accounts (spend, budget) + camp.crm_source_daily (leads, QL)
     funnel  Sales Report           camp.crm_source_daily (site visits, bookings by Digital / Agent / Others)
     avail   Flat Availability      postsales.flats -> floors -> towers, project names from cust.projects
     rate    Booking Rate / sq ft   postsales.bookings, last 2 years
     mis     Collection Report           Farvision outstanding file + receipts (same rules as Post Sales -> Reports -> MIS)
     tat     Agreement TAT          Farvision booking / agreement dates (same rules as Post Sales -> Reports)
     reck    Reckoner               rk.projects / configurations / charges
     exc     Exception Report       the Transcription Dashboard (34-crm-snapshot-qa.js trcDash*: TRC_ROWS, QA verdicts)
     sysfb   Systems Feedbacks      feedback.system_modules / system_items / system_responses / system_response_comments
   ============================================================================================= */
const DESK_ADMIN='ayushruia1@gmail.com';
/* 11 Dec 2026 (Ayush: "in JainE Desk give Sandip Das and Akashnil Basu access of Social Media Report only"): 'desk_social' in a
   person's modules opens JainE Desk with the Social Media Report alone. Everything else in the Desk stays the Administrator's. */
function dkAdmin(){ return String((state&&state.email)||'').toLowerCase()===DESK_ADMIN; }
function dkSocialOnly(){ const m=state&&state.roles&&state.roles.modules; return !dkAdmin()&&Array.isArray(m)&&m.indexOf('desk_social')!==-1; }
function canDesk(){ return dkAdmin()||dkSocialOnly(); }
function dkSecs(){ return dkSocialOnly()?DK_SECS.filter(s=>s.id==='social'):DK_SECS; }

const DK={seq:0,range:null,cache:{},crm:{date:null,max:null},avail:{p:''},rate:{p:''},mis:{asOf:null},tat:{st:'all',p:'',q:'',n:50},reck:{p:''},social:{tab:'instagram'},sysfb:{m:'',k:'',st:'all',q:''}};
const DK_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const dkToday=()=>new Date(Date.now()+330*6e4).toISOString().slice(0,10);
const dkAdd=(d,n)=>{ const t=new Date(d+'T00:00:00Z'); t.setUTCDate(t.getUTCDate()+n); return t.toISOString().slice(0,10); };
const dkNum=v=>Number(v)||0;
const dkN=n=>dkNum(n).toLocaleString('en-IN');
const dkR=n=>Math.round(dkNum(n)).toLocaleString('en-IN');
const dkInr=n=>'₹'+Math.round(dkNum(n)).toLocaleString('en-IN');
const dkDash='–';
const dkPct=(a,b)=>b>0?(Math.round(a/b*1000)/10)+'%':dkDash;
function dkShort(n){ n=dkNum(n); const f=x=>x.toFixed(2).replace(/\.?0+$/,''); if(n>=1e7) return '₹'+f(n/1e7)+' Cr'; if(n>=1e5) return '₹'+f(n/1e5)+' L'; return dkInr(n); }
function dkD(s){ if(!s) return dkDash; const p=String(s).slice(0,10).split('-'); return (+p[2])+' '+DK_MON[+p[1]-1]+" '"+p[0].slice(2); }
function dkMonthLbl(s){ const p=String(s).split('-'); return DK_MON[+p[1]-1]+" '"+p[0].slice(2); }
// the CRM and the ad accounts name projects a little differently (Durbaar Banquets, Ananta): matched without "Dream" / "Banquets"
const dkPn=x=>String(x||'').toLowerCase().replace(/dream|banquets?/g,'').replace(/[^a-z0-9]/g,'');
const dkPretty=n=>String(n||'').replace(/\s*\(.*?\)\s*/g,' ').replace(/\s+/g,' ').trim().toLowerCase().replace(/\b\w/g,c=>c.toUpperCase());
/* PROJECT ORDER IN EVERY REPORT (8 Dec 2026, Ayush): DA, DWC, DG, DE, DEC, DO, DV, DEB = Dream Ananta, Dream World City (the Pailan
   blocks too), Dream Gurukul, Dream Exotica, Dream Eco City, Dream One, Dream Valley, Dream Eco City Bungalows. Any other project
   comes after these, by name. Works on every spelling the tables use ("Eco City", "DREAM ECOCITY", "World City", "One"). */
function dkOrd(n){ const s=String(n||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if(/ananta/.test(s)) return 0; if(/worldcity|pailan/.test(s)) return 1; if(/gurukul/.test(s)) return 2; if(/exotica/.test(s)) return 3;
  if(/bungalow/.test(s)) return 7; if(/ecocity/.test(s)) return 4; if(/^(dream)?one/.test(s)) return 5; if(/valley/.test(s)) return 6; return 9; }
const dkBy=f=>(a,b)=>dkOrd(f(a))-dkOrd(f(b))||String(f(a)).localeCompare(String(f(b)));
async function dkPaged(mk){ const out=[]; for(let f=0;;f+=1000){ const q=await mk().range(f,f+999); if(q.error) throw q.error; out.push.apply(out,q.data||[]); if(!q.data||q.data.length<1000) return out; } }
// a silent refresh (the automatic update) keeps what is open (BHK / month / "every booking" boxes) and the scroll position
const dkBody=h=>{ const b=$('dkBody'); if(!b) return; const m=$('dkMain'), op=DK.silent?[].map.call(b.querySelectorAll('details'),d=>d.open):null, st=m?m.scrollTop:0;
  b.innerHTML=h; if(op){ b.querySelectorAll('details').forEach((d,i)=>{ if(op[i]) d.open=true; }); if(m) m.scrollTop=st; } };
function dkDm(s){ if(!s) return dkDash; const p=String(s).slice(0,10).split('-'); return (+p[2])+' '+DK_MON[+p[1]-1]+(p[0]===dkToday().slice(0,4)?'':" '"+p[0].slice(2)); }
const dkLoading=()=>dkBody('<div class="dk-load"><div class="spin"></div></div>');
const dkEmpty=t=>'<div class="dk-c dk-empty">'+esc(t)+'</div>';
const dkTbl=(head,rows,cls)=>'<table class="dk-t'+(cls?' '+cls:'')+'"><thead><tr>'+head.map((h,i)=>'<th'+(i?'':' class="l"')+'>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table>';
const dkTr=(cells,cls)=>'<tr'+(cls?' class="'+cls+'"':'')+'>'+cells.map((c,i)=>'<td'+(i?'':' class="l"')+'>'+c+'</td>').join('')+'</tr>';

const DK_SECS=[
  {id:'crm',label:'Daily CRM Updates',icon:'fa-chart-column',fn:()=>dkCrm()},
  {id:'mkt',label:'Marketing',icon:'fa-bullhorn',fn:()=>dkMkt(),range:true},
  {id:'funnel',label:'Sales Report',icon:'fa-filter',fn:()=>dkFunnel(),range:true},
  {id:'avail',label:'Flat Availability',icon:'fa-building',fn:()=>dkAvail()},
  {id:'rate',label:'Booking Rate / sq ft',icon:'fa-indian-rupee-sign',fn:()=>dkRate()},
  {id:'mis',label:'Collection Report',icon:'fa-table-list',fn:()=>dkMis()},
  {id:'tat',label:'Agreement TAT',icon:'fa-stopwatch',fn:()=>dkTat()},
  {id:'reck',label:'Reckoner',icon:'fa-calculator',fn:()=>dkReck()},
  {id:'social',label:'Social Media Report',icon:'fa-share-nodes',fn:()=>dkSocial()},
  {id:'sysfb',label:'Systems Feedbacks',icon:'fa-star-half-stroke',fn:()=>dkSysFb()},
  {id:'exc',label:'Exception Report',icon:'fa-triangle-exclamation',fn:()=>dkExc()}];

/* ------------------------------------------------------------------ shell */
const DK_CSS=`
.dk{position:fixed;inset:0;z-index:40;display:flex;flex-direction:column;background:#f1f5f9;color:#0f172a;font-size:14px;-webkit-text-size-adjust:100%}
.dk *{box-sizing:border-box}
.dk-top{flex:none;display:flex;align-items:center;gap:6px;background:#1e3a8a;color:#fff;padding:env(safe-area-inset-top) 8px 0 6px;min-height:calc(54px + env(safe-area-inset-top))}
.dk-top b{flex:1;font-size:17px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dk-ib{width:44px;height:44px;border:0;background:transparent;color:#fff;font-size:18px;border-radius:12px;cursor:pointer;display:flex;align-items:center;justify-content:center}
.dk-ib:hover,.dk-ib:active{background:rgba(255,255,255,.16)}
.dk-wrap{flex:1;min-height:0;display:flex}
.dk-nav{position:fixed;z-index:60;top:0;bottom:0;left:0;width:290px;max-width:84vw;background:#fff;transform:translateX(-104%);transition:transform .2s ease;box-shadow:2px 0 18px rgba(15,23,42,.22);display:flex;flex-direction:column;padding-top:env(safe-area-inset-top)}
.dk.open .dk-nav{transform:none}
.dk-back{position:fixed;inset:0;z-index:55;background:rgba(15,23,42,.45);display:none}
.dk.open .dk-back{display:block}
.dk-nh{padding:18px 18px 12px;border-bottom:1px solid #e2e8f0}
.dk-nh b{display:block;font-size:18px;color:#1e3a8a}
.dk-nh span{font-size:12px;color:#64748b}
.dk-nl{flex:1;overflow-y:auto;padding:8px}
.dk-ni{display:flex;align-items:center;gap:12px;padding:13px 12px;border-radius:12px;color:#0f172a;text-decoration:none;font-size:15px;font-weight:500}
.dk-ni i{width:22px;text-align:center;color:#64748b}
.dk-ni:hover{background:#f1f5f9}
.dk-ni.on{background:#e0e7ff;color:#1e3a8a;font-weight:700}
.dk-ni.on i{color:#1e3a8a}
.dk-main{flex:1;min-width:0;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:0 0 calc(70px + env(safe-area-inset-bottom))}
.dk-in{max-width:960px;margin:0 auto;padding:0 12px}
.dk-bar{position:sticky;top:0;z-index:5;background:#f1f5f9;padding:10px 12px 8px;border-bottom:1px solid #e2e8f0}
.dk-dates{display:flex;align-items:center;gap:6px}
.dk-dates input,.dk-sel{height:40px;border:1px solid #cbd5e1;border-radius:10px;padding:0 8px;font-size:14px;background:#fff;color:#0f172a;min-width:0;flex:1}
.dk-sel{width:100%;flex:none}
.dk-btn{flex:none;height:40px;border:0;border-radius:10px;background:#1e3a8a;color:#fff;font-weight:600;padding:0 14px;font-size:14px;cursor:pointer}
.dk-btn:hover{background:#1e40af}
.dk-btn.ghost{background:#fff;color:#1e3a8a;border:1px solid #cbd5e1}
.dk-btn.ghost:hover{background:#eef2ff}
.dk-btn:disabled{opacity:.4;cursor:default}
.dk-ctl{display:flex;gap:8px;align-items:center;margin:12px 0 4px}
.dk-tabs{display:flex;border-bottom:2px solid #cbd5e1;margin:8px 0 2px}
.dk-tabs button{flex:1;height:44px;border:0;border-bottom:3px solid transparent;margin-bottom:-2px;background:transparent;font-size:15px;font-weight:600;color:#64748b;cursor:pointer}
.dk-tabs button:hover{background:transparent}
.dk-tabs button.on{color:#1e3a8a;border-bottom-color:#1e3a8a}
.dk-sub{display:block;font-size:11.5px;font-weight:400;color:#64748b;margin-top:1px}
.dk-ctl input{flex:1}
.dk-c{background:#fff;border-radius:14px;box-shadow:0 1px 2px rgba(15,23,42,.08);padding:12px 14px;margin:10px 0}
.dk-c.hi{background:#1e3a8a;color:#fff}
.dk-c.hi .dk-t th,.dk-c.hi .dk-t td{color:#fff;border-color:rgba(255,255,255,.22)}
.dk-c.hi .dk-m small{color:#c7d2fe}
.dk-h{font-size:16px;font-weight:700;margin:0 0 8px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dk-h em{font-style:normal;font-size:12px;font-weight:500;color:#64748b}
.dk-st{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#64748b;margin:12px 0 4px}
.dk-c.hi .dk-st{color:#c7d2fe}
.dk-g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.dk-g3{grid-template-columns:repeat(3,minmax(0,1fr))}
.dk-m{background:#f8fafc;border-radius:10px;padding:9px 10px;min-width:0}
.dk-c.hi .dk-m{background:rgba(255,255,255,.12)}
.dk-m small{display:block;color:#64748b;font-size:11.5px;margin-bottom:2px}
.dk-m b{font-size:17px;word-break:break-word}
.dk-t{width:100%;border-collapse:collapse;font-size:13.5px}
.dk-t th{font-size:11.5px;font-weight:600;color:#64748b;text-align:right;padding:5px 4px;border-bottom:1px solid #e2e8f0;white-space:nowrap;background:transparent!important;text-transform:none;letter-spacing:0;position:static}
.dk-c.hi .dk-t th{color:#c7d2fe}
.dk-t td{text-align:right;padding:7px 4px;border-bottom:1px solid #f1f5f9;font-variant-numeric:tabular-nums}
.dk-t th.l,.dk-t td.l{text-align:left}
.dk-t tr:last-child td{border-bottom:0}
.dk-t tr.tot td{font-weight:700;background:#f8fafc}
.dk-c.hi .dk-t tr.tot td{background:rgba(255,255,255,.12)}
/* the ERP's own "tbody tr:hover" paints a row near-white - on the blue cards that made the white text vanish */
.dk .dk-t tbody tr:hover{background:transparent}
.dk .dk-c.hi .dk-t tbody tr:hover{background:rgba(255,255,255,.08)}
.dk .dk-c:not(.hi) .dk-t tbody tr:hover{background:#f8fafc}
/* Social Media Report: fixed columns, abbreviated figures, this month tinted */
.dk .dk-socc{padding:0;overflow:hidden}
@media (min-width:760px){ .dk .dk-soc th{font-size:15px;padding:16px 22px} .dk .dk-soc td{font-size:17px;padding:15px 22px} .dk .dk-soc td.l{font-size:12.5px} .dk .dk-soc th.l,.dk .dk-soc td.l{width:28%} }
.dk .dk-soc{width:100%;table-layout:fixed;border-collapse:collapse}
.dk .dk-soc th{background:#fff!important;color:#0f172a;font-size:13px;font-weight:700;text-align:right;padding:12px 10px;border-bottom:2px solid #cbd5e1;text-transform:none;letter-spacing:0;position:static}
.dk .dk-soc th.l,.dk .dk-soc td.l{text-align:left;width:34%}
.dk .dk-soc td{text-align:right;padding:11px 10px;font-size:15px;font-weight:600;color:#0f172a;border-bottom:1px solid #eef2f7;font-variant-numeric:tabular-nums;white-space:nowrap}
.dk .dk-soc td.l{font-size:11.5px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:.03em;white-space:normal}
.dk .dk-soc td.na{color:#cbd5e1;font-weight:400}
.dk .dk-soc tr.dk-socpub{cursor:pointer}
.dk .dk-soc tr.dk-socpub td.l i{font-size:10px;width:12px;color:#64748b}
.dk .dk-soc tr.dk-socsub td{background:#f8fafc;font-size:14px;font-weight:500}
.dk .dk-soc tr.dk-socsub td.l{padding-left:28px;text-transform:none;font-weight:600}
.dk .dk-soc th.cur,.dk .dk-soc td.cur{background:#eef2ff}
.dk .dk-soc th.cur{color:#1e3a8a;box-shadow:inset 0 3px 0 #1e3a8a}
.dk .dk-soc tr.sep td{border-top:2px solid #cbd5e1}
.dk .dk-soc tbody tr:last-child td{border-bottom:0}
.dk .dk-soc tbody tr:hover{background:transparent}
.dk summary:hover{background:#f8fafc}
.dk .dk-c.hi summary:hover{background:transparent}
.dk-sc{overflow-x:auto;-webkit-overflow-scrolling:touch}
.dk-empty{text-align:center;color:#64748b;padding:28px 14px}
.dk-err{color:#b91c1c}
.dk-hint{font-size:12px;color:#64748b;margin:10px 2px 0;line-height:1.45}
.dk-load{display:flex;justify-content:center;padding:60px 0}
.dk-tag{display:inline-block;border-radius:999px;padding:2px 9px;font-size:11.5px;font-weight:600}
.dk-tag.g{background:#dcfce7;color:#166534}.dk-tag.a{background:#fef3c7;color:#92400e}.dk-tag.r{background:#fee2e2;color:#991b1b}.dk-tag.s{background:#e2e8f0;color:#334155}
.dk-det{border-top:1px solid #e2e8f0;margin-top:8px}
.dk-det summary{cursor:pointer;padding:11px 2px;font-weight:600;list-style:none;display:flex;align-items:center;gap:8px}
.dk-det summary::-webkit-details-marker{display:none}
.dk-det summary:before{content:'\\25B8';color:#64748b;font-size:12px;transition:transform .15s}
.dk-det[open]>summary:before{transform:rotate(90deg)}
.dk-det summary span{margin-left:auto;font-weight:500;font-size:12.5px;color:#64748b}
.dk-fl{display:flex;gap:8px;align-items:flex-start;padding:6px 0;border-bottom:1px solid #f1f5f9}
.dk-fl:last-child{border-bottom:0}
.dk-fl>b{flex:none;width:58px;font-size:12.5px;color:#475569;padding-top:5px}
.dk-fc{display:flex;flex-wrap:wrap;gap:5px}
.dk-f{border-radius:8px;padding:4px 8px;font-size:12px;font-weight:600;line-height:1.2}
.dk-f.a{background:#dcfce7;color:#166534;border:1px solid #86efac}
.dk-f.b{background:#e2e8f0;color:#64748b;text-decoration:line-through}
.dk-lg{display:flex;gap:12px;font-size:12px;color:#475569;margin:4px 2px 0;flex-wrap:wrap}
.dk-sm{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px;text-align:center}
.dk-sm div{padding:4px 0}
.dk-sm small{display:block;font-size:10.5px;color:#c7d2fe}
.dk-sm b{font-size:16px}
.dk-tl{padding:2px 10px}
.dk-lh,.dk-li{display:grid;grid-template-columns:minmax(0,1fr) 56px 72px 34px;gap:6px;align-items:center}
.dk-lh{padding:8px 0 5px;font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.03em;border-bottom:1px solid #e2e8f0}
.dk-lh span:nth-child(n+2),.dk-li>span{text-align:center}
.dk-li{padding:7px 0;border-bottom:1px solid #f1f5f9;font-size:12.5px;font-variant-numeric:tabular-nums}
.dk-li:last-child{border-bottom:0}
.dk-li .gr{min-width:0}
.dk-li .gr b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dk-li .gr small{display:block;font-size:11.5px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dk-li .dy{font-size:15px;font-weight:800}
.dk-li .pn{color:#b45309;font-weight:700}
/* Exception Report */
.dk-btn.ghost.on{background:#1e3a8a;color:#fff;border-color:#1e3a8a}
.dk-xr{font-size:12px;color:#c7d2fe;margin:0 2px 8px}
.dk-xq{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.dk-xt{background:rgba(255,255,255,.12);border-radius:10px;padding:8px 6px;text-align:center;min-width:0}
.dk-xt small{display:block;font-size:10.5px;color:#c7d2fe}
.dk-xt b{display:block;font-size:20px;margin-top:2px}
.dk-xt em{display:block;font-style:normal;font-size:10.5px;color:#c7d2fe}
.dk-xh{font-weight:700;font-size:14px;display:flex;gap:8px;align-items:center}
.dk-xh i{color:#0d9488}
.dk-xs{font-size:11.5px;color:#64748b;margin:3px 0 0}
.dk-xg{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:9px}
.dk-xn{border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px}
.dk-xn.off{opacity:.55}
.dk-xn small{display:block;font-size:12px;font-weight:600}
.dk-xn b{display:block;font-size:24px;line-height:1.15;margin-top:2px}
.dk-xn em{display:block;font-style:normal;font-size:11px;color:#64748b}
/* Systems Feedbacks */
.dk-fbm>summary{font-size:14.5px}
.dk-fbl{display:grid;grid-template-columns:minmax(0,1fr) auto 14px;gap:8px;align-items:center;padding:10px 0;border-top:1px solid #f1f5f9;color:inherit;text-decoration:none}
.dk-fbl .gr{min-width:0}
.dk-fbl .gr b{display:block;font-size:13.5px;line-height:1.35}
.dk-fbl .gr small{display:block;font-size:11.5px;color:#64748b;margin-top:3px}
.dk-fbl .nr{font-size:12px;font-weight:600;text-align:right;white-space:nowrap}
.dk-fbl .nr em{display:block;font-style:normal;font-weight:800;font-size:13px}
.dk-fbl .nr.z{color:#94a3b8;font-weight:500}
.dk-fbl i{color:#94a3b8;font-size:12px}
a.dk-fbl:hover{background:#f8fafc}
.dk-fbb{display:inline-flex;gap:8px;align-items:center;height:40px;padding:0 16px;margin:6px 0 10px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#1e3a8a;font-weight:600;font-size:14px;text-decoration:none;box-shadow:0 1px 2px rgba(15,23,42,.06)}
.dk-fbb:hover{background:#eef2ff}
.dk-fbh{display:flex;gap:10px;align-items:flex-start;justify-content:space-between}
.dk-fbh span{flex:none;font-weight:800;font-size:15px}
.dk-fbs{font-size:12px;color:#64748b;margin-top:3px}
.dk-fbk{font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.03em;margin:10px 0 3px}
.dk-fbc{margin-top:8px;padding-left:9px;border-left:2px solid #cbd5e1}
.dk-cl{position:relative;font-size:13px;line-height:1.5;color:#0f172a}
.dk-cl .tx{white-space:pre-wrap}
.dk-cl .rmore{display:none;position:absolute;right:0;bottom:0;border:0;background:linear-gradient(to right,rgba(255,255,255,0),#fff 28%);padding:0 0 0 26px;font:inherit;font-weight:700;color:#1e3a8a;cursor:pointer}
@media (max-width:760px){ .dk-cl .tx{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden} .dk-cl.open .tx{display:block} .dk-cl.long:not(.open) .rmore{display:inline} }
.dk-fr{display:flex;gap:8px;margin:12px 0 4px}
.dk-fr .dk-sel{flex:1;min-width:0}
@media (min-width:1000px){
  .dk-nav{position:static;transform:none;box-shadow:none;border-right:1px solid #e2e8f0;flex:none;width:270px;padding-top:0;max-width:none}
  .dk.open .dk-back,.dk-back{display:none}
  #dkMenu{display:none}
  .dk-g3{grid-template-columns:repeat(3,minmax(0,1fr))}
}
`;
function dkShellHtml(){
  return '<style>'+DK_CSS+'</style><div class="dk" id="dk">'
    +'<div class="dk-top"><button class="dk-ib" id="dkMenu" onclick="dkDrawer(true)" aria-label="Menu"><i class="fa-solid fa-bars"></i></button><b id="dkTitle">JainE Desk</b></div>'
    +'<div class="dk-wrap"><nav class="dk-nav" id="dkNav"><div class="dk-nh"><b>JainE Desk</b><span>'+esc((state&&state.email)||'')+'</span></div><div class="dk-nl">'
    +dkSecs().map(s=>'<a class="dk-ni" data-id="'+s.id+'" href="#/desk/'+s.id+'" onclick="dkDrawer(false)"><i class="fa-solid '+s.icon+'"></i>'+esc(s.label)+'</a>').join('')
    +'</div></nav><div class="dk-back" onclick="dkDrawer(false)"></div>'
    +'<main class="dk-main" id="dkMain"><div id="dkBar"></div><div class="dk-in" id="dkBody"></div></main></div></div>';
}
window.dkDrawer=function(on){ const d=$('dk'); if(d) d.classList.toggle('open',!!on); };
/* NO REFRESH BUTTON (8 Dec 2026, Ayush): the open screen reloads its data by itself - every 2 minutes while the app is showing,
   and at once when the app is brought back to the front after a minute or more away. The screen is not blanked: the new figures
   replace the old ones in place and whatever was opened stays open. A failed automatic reload leaves the old figures on screen. */
const DK_EVERY=120000;
function dkAuto(){
  if(DK.auto) return; DK.auto=true;
  const go=function(){ if(document.hidden||!$('dkBody')||!DK.cur) return; const a=document.activeElement;
    if(a&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)&&$('dkMain')&&$('dkMain').contains(a)) return;   // not while something is being typed or chosen
    dkOpen(DK.cur,true,true); };
  setInterval(go,DK_EVERY);
  document.addEventListener('visibilitychange',function(){ if(!document.hidden&&Date.now()-(DK.at||0)>60000) go(); });
  window.addEventListener('focus',function(){ if(Date.now()-(DK.at||0)>60000) go(); });
}
VIEWS.desk=function(v,seg){
  if(!canDesk()) return noAccess(v);
  const id=(dkSecs().find(s=>s.id===seg[0])||dkSecs()[0]).id;
  DK.sysfb.item=id==='sysfb'&&seg[1]?String(seg[1]):null;   // #/desk/sysfb/<id> = one feedback's own page
  if(!v.querySelector('#dkBody')) v.innerHTML=dkShellHtml();
  dkAuto(); dkOpen(id);
};
async function dkOpen(id,force,silent){
  const s=dkSecs().find(x=>x.id===id)||dkSecs()[0];
  DK.cur=s.id; const seq=++DK.seq; DK.silent=!!silent; DK.at=Date.now();
  if(silent) DK.cache={};
  document.querySelectorAll('.dk-ni').forEach(a=>a.classList.toggle('on',a.dataset.id===s.id));
  $('dkTitle').textContent=s.label;
  if(!DK.range) dkSetRange('month');
  if(silent){ if(s.range&&DK.range.p==='month'){ dkSetRange('month'); const f=$('dkF'),t=$('dkT'); if(f) f.value=DK.range.from; if(t) t.value=DK.range.to; } }
  else{ dkDrawer(false); const m=$('dkMain'); if(m&&!force) m.scrollTop=0; $('dkBar').innerHTML=s.range?dkBarHtml():''; dkLoading(); }
  try{ await s.fn(); }catch(e){ if(!silent&&seq===DK.seq) dkBody('<div class="dk-c dk-err"><b>Could not load</b><br>'+esc((e&&e.message)||String(e))+'</div>'); }
}
const dkStale=seq=>seq!==DK.seq;

/* ------------------------------------------------------------------ date range (Marketing, Funnel) */
function dkSetRange(p){
  const t=dkToday(); let f=t,e=t;
  if(p==='yest'){ f=e=dkAdd(t,-1); } else if(p==='7'){ f=dkAdd(t,-6); }
  else if(p==='month'){ f=t.slice(0,8)+'01'; }
  else if(p==='prev'){ const l=dkAdd(t.slice(0,8)+'01',-1); f=l.slice(0,8)+'01'; e=l; }
  DK.range={from:f,to:e,p:p};
}
// the period is just the two dates (it opens on this month); changing either one reloads at once
function dkBarHtml(){
  const r=DK.range;
  return '<div class="dk-bar"><div class="dk-dates"><input type="date" id="dkF" value="'+r.from+'" onchange="dkApply()"><span>to</span><input type="date" id="dkT" value="'+r.to+'" onchange="dkApply()"></div></div>';
}
window.dkApply=function(){ const f=$('dkF').value,t=$('dkT').value; if(!f||!t) return; if(f>t){ toast('The From date is after the To date','warn'); return; } DK.range={from:f,to:t,p:'custom'}; dkOpen(DK.cur,true); };

/* ================================================================== 1. DAILY CRM UPDATES */
async function dkCrm(){
  const seq=DK.seq, A=sb.schema('acc').from('crm_daily_updates');
  if(!DK.crm.max||DK.silent){ const old=DK.crm.max; const {data,error}=await A.select('report_date').order('report_date',{ascending:false}).limit(1).maybeSingle(); if(error) throw error; DK.crm.max=data&&data.report_date;
    if(!DK.crm.date||DK.crm.date===old) DK.crm.date=DK.crm.max; }   // a newer day arriving moves a screen that was on the latest day
  const d=DK.crm.date; if(dkStale(seq)) return;
  if(!d){ dkBody(dkEmpty('No CRM updates recorded yet')); return; }
  const {data,error}=await sb.schema('acc').from('crm_daily_updates').select('*').eq('report_date',d).order('sort_order');
  if(error) throw error; if(dkStale(seq)) return;
  const ctl='<div class="dk-ctl"><button class="dk-btn ghost" onclick="dkCrmStep(-1)" aria-label="Previous day"><i class="fa-solid fa-chevron-left"></i></button><input type="date" class="dk-sel" value="'+d+'" max="'+DK.crm.max+'" onchange="dkCrmSet(this.value)"><button class="dk-btn ghost" onclick="dkCrmStep(1)" aria-label="Next day"'+(d>=DK.crm.max?' disabled':'')+'><i class="fa-solid fa-chevron-right"></i></button></div>';
  const rows=data||[], tot=rows.find(r=>r.is_total), props=rows.filter(r=>!r.is_total).sort(dkBy(r=>r.property_label));
  const nn=v=>v==null?dkDash:dkN(v);
  /* OTHER VISITS (12 Dec 2026, Ayush): one "Other visits" row = every source in neither Site visits nor Agent visits (crmOtherVisits,
     shared with CRM & Sales -> Daily Updates), one row only, no per-source lines. */
  const oth={}; props.forEach(r=>{ oth[r.id]=crmOtherVisits(r); }); if(tot) oth[tot.id]=crmOtherVisitsTotal(props);
  // 12 Dec 2026, Ayush: just the one Other visits row, no per-source lines under it
  const othRows=r=>{ const o=oth[r.id]; return [dkTr(['Other visits',o?dkN(o.month):dkDash,o?dkN(o.yesterday):dkDash])]; };
  const tbl=r=>dkTbl(['','Month','Yesterday'],[dkTr(['Leads',nn(r.month_leads),nn(r.yesterday_leads)]),dkTr(['Qualified',nn(r.month_qualified),nn(r.yesterday_qualified)]),dkTr(['Site visits',nn(r.month_visits),nn(r.yesterday_visits)]),dkTr(['Agent visits',nn(r.agent_month_visits),nn(r.agent_yesterday_visits)])].concat(othRows(r)));
  if(!rows.length){ dkBody(ctl+dkEmpty('No rows for '+dkD(d))); return; }
  dkBody(ctl+(tot?'<div class="dk-c hi"><div class="dk-h">All projects</div>'+tbl(tot)+'</div>':'')
    +props.map(r=>'<div class="dk-c"><div class="dk-h">'+esc(r.property_label)+'</div>'+tbl(r)+'</div>').join('')
    +'<div class="dk-hint">Yesterday = '+dkD(d)+' only. Month = 1 '+DK_MON[+d.slice(5,7)-1]+' to '+dkD(d)+'. Last extracted '+esc(props[0]&&props[0].run_at?fmtDate(props[0].run_at):dkDash)+'.</div>');
}
window.dkCrmSet=function(v){ if(v){ DK.crm.date=v; dkOpen('crm',true); } };
window.dkCrmStep=function(n){ const d=dkAdd(DK.crm.date||DK.crm.max,n); if(DK.crm.max&&d>DK.crm.max) return; DK.crm.date=d; dkOpen('crm',true); };

/* ================================================================== 2. MARKETING (project wise) */
async function dkMkt(){
  const seq=DK.seq, r=DK.range, t=dkToday(), y=dkAdd(t,-1), lo=r.from<y?r.from:y, hi=r.to>y?r.to:y, C=()=>sb.schema('camp');
  const [acc,ads,sp3,ents,crm]=await Promise.all([
    C().from('ads_accounts').select('platform,account_id,project').eq('include',true),
    dkPaged(()=>C().from('ads_daily').select('platform,account_id,campaign_id,day,spend').gte('day',lo).lte('day',hi).order('day').order('platform').order('account_id').order('campaign_id')),
    // campaigns that spent in the last 3 days - only their budgets count (same rule as Campaign Analytics)
    C().from('ads_daily').select('campaign_id').gte('day',dkAdd(t,-2)).or('spend.gt.0,impressions.gt.0,clicks.gt.0').limit(20000),
    dkPaged(()=>C().from('ads_entities').select('platform,id,account_id,status,daily_budget').eq('kind','campaign').order('platform').order('id')),
    dkPaged(()=>C().from('crm_source_daily').select('day,bu_id,business_unit,source,tot_leads,tot_q').eq('level',1).eq('top_source','Online').in('source',['FACEBOOK','Google']).gte('day',lo).lte('day',hi).order('day').order('bu_id').order('node_id'))]);
  if(acc.error) throw acc.error; if(dkStale(seq)) return;
  const A={}, P={}; (acc.data||[]).forEach(a=>{ A[a.platform+':'+a.account_id]=a.project; });
  const mk=()=>({b:0,sp:0,spY:0,l:0,lY:0,q:0});
  const row=name=>{ const k=dkPn(name); return P[k]||(P[k]={name:name,meta:mk(),google:mk()}); };
  (acc.data||[]).forEach(a=>row(a.project));
  ads.forEach(x=>{ const pj=A[x.platform+':'+x.account_id]; if(!pj) return; const o=row(pj)[x.platform]; if(!o) return; const s=dkNum(x.spend);
    if(x.day>=r.from&&x.day<=r.to) o.sp+=s; if(x.day===y) o.spY+=s; });
  const spent={}; ((sp3&&sp3.data)||[]).forEach(x=>{ spent[x.campaign_id]=1; });
  ents.forEach(e=>{ const pj=A[e.platform+':'+e.account_id]; if(!pj||!(e.status==='ACTIVE'||e.status==='ENABLED')||e.daily_budget==null||(!sp3.error&&!spent[e.id])) return; const o=row(pj)[e.platform]; if(o) o.b+=dkNum(e.daily_budget); });
  crm.forEach(c=>{ const p=P[dkPn(c.business_unit)]; if(!p) return; const o=c.source==='FACEBOOK'?p.meta:p.google;
    if(c.day>=r.from&&c.day<=r.to){ o.l+=dkNum(c.tot_leads); o.q+=dkNum(c.tot_q); } if(c.day===y) o.lY+=dkNum(c.tot_leads); });
  const list=Object.values(P).sort(dkBy(p=>p.name));
  const T={meta:mk(),google:mk()}; list.forEach(p=>['meta','google'].forEach(k=>{ for(const f in T[k]) T[k][f]+=p[k][f]; }));
  const card=(name,p,cls)=>{
    const rng=dkTbl(['',  'Meta','Google'],[dkTr(['Leads',dkN(p.meta.l),dkN(p.google.l)]),dkTr(['Spend',dkInr(p.meta.sp),dkInr(p.google.sp)]),dkTr(['Qualified (QL)',dkN(p.meta.q),dkN(p.google.q)])]);
    const yes=dkTbl(['','Meta','Google'],[dkTr(['Leads',dkN(p.meta.lY),dkN(p.google.lY)]),dkTr(['Spend',dkInr(p.meta.spY),dkInr(p.google.spY)])]);
    return '<div class="dk-c'+(cls?' '+cls:'')+'"><div class="dk-h">'+esc(name)+'</div>'
      +'<div class="dk-st">Budget today (daily)</div><div class="dk-g"><div class="dk-m"><small>Meta</small><b>'+(p.meta.b?dkInr(p.meta.b):dkDash)+'</b></div><div class="dk-m"><small>Google</small><b>'+(p.google.b?dkInr(p.google.b):dkDash)+'</b></div></div>'
      +'<div class="dk-st">'+esc(r.from===r.to?dkD(r.from):dkD(r.from)+' – '+dkD(r.to))+'</div>'+rng
      +'<div class="dk-st">Yesterday · '+dkD(y)+'</div>'+yes+'</div>'; };
  dkBody(card('All projects',T,'hi')+list.map(p=>card(p.name,p)).join('')
    +'<div class="dk-hint">Budget = the daily budgets of campaigns that are switched on and spent in the last 3 days. Leads and QL are the CRM\'s Facebook / Google sources for the project (QL = qualified leads). Spend is from the ad accounts. Today ('+dkD(t)+') is not complete yet; yesterday is.</div>');
}

/* ================================================================== 3. FUNNEL REPORT (project wise) */
async function dkFunnel(){
  const seq=DK.seq, r=DK.range;
  const rows=await dkPaged(()=>sb.schema('camp').from('crm_source_daily').select('day,bu_id,business_unit,source,tot_sv,tot_bk').eq('level',0).gte('day',r.from).lte('day',r.to).order('day').order('bu_id').order('node_id'));
  if(dkStale(seq)) return;
  const DIG={'online':1,'chatgpt':1,'social media':1,'other project campaign':1,'sms':1};
  const mk=()=>({d:{sv:0,bk:0},a:{sv:0,bk:0},o:{sv:0,bk:0}});
  const P={}, T=mk();
  rows.forEach(x=>{ const s=String(x.source||'').trim().toLowerCase(), g=DIG[s]?'d':(/^agent/.test(s)?'a':'o');
    // Dream Ananta (CRM unit 171) and Dream Gurukul (70) are one line in the Sales Report (8 Dec 2026, Ayush)
    const k=(x.bu_id===171||x.bu_id===70)?'AG':x.bu_id, p=P[k]||(P[k]={name:k==='AG'?'Dream Ananta + Gurukul':x.business_unit,v:mk()});
    const sv=dkNum(x.tot_sv), bk=dkNum(x.tot_bk); p.v[g].sv+=sv; p.v[g].bk+=bk; T[g].sv+=sv; T[g].bk+=bk; });
  const sum=v=>({sv:v.d.sv+v.a.sv+v.o.sv,bk:v.d.bk+v.a.bk+v.o.bk});
  const card=(name,v,cls)=>{ const t=sum(v), L=(lbl,o,c)=>dkTr([lbl,dkN(o.sv),dkN(o.bk),dkPct(o.bk,o.sv)],c);
    return '<div class="dk-c'+(cls?' '+cls:'')+'"><div class="dk-h">'+esc(name)+'</div>'+dkTbl(['','Site visits','Bookings','Conv.'],[L('Online / Digital',v.d),L('Agent',v.a),L('Others',v.o),L('Total',t,'tot')])+'</div>'; };
  // the eight main projects always show (Dream One had no site visit yet this month and vanished); any other unit only when it has a visit or booking
  const list=Object.values(P).filter(p=>{ const t=sum(p.v); return t.sv||t.bk||(dkOrd(p.name)<9&&!/hotel/i.test(p.name)); }).sort(dkBy(p=>p.name));
  dkBody(card('All projects',T,'hi')+(list.length?list.map(p=>card(p.name,p.v)).join(''):dkEmpty('No site visits or bookings in this period'))
    +'<div class="dk-hint">'+esc(dkD(r.from)+(r.from===r.to?'':' – '+dkD(r.to)))+'. Conv. = bookings ÷ site visits. Online / Digital = Online, ChatGPT, Social Media, Other Project Campaign and SMS; Others = Hoarding, Walk In, Newspaper and every other source. From the CRM\'s source report.</div>');
}

/* ================================================================== 4. FLAT AVAILABILITY (project > BHK > floor > flat) */
const dkBhk=b=>{ const s=String(b||'').replace(/\s+/g,'').replace(/\.00/,'').toUpperCase(); const m=s.match(/^(\d+(?:\.\d+)?)BHK$/); return m?m[1]+' BHK':(s||'Other'); };
async function dkAvailData(){
  if(DK.cache.avail) return DK.cache.avail;
  const live='archived.is.null,archived.eq.false', rkn=x=>dkPn(x).replace(/s$/,'');
  const [fl,fo,tw,pj,rp,rc,fv]=await Promise.all([
    dkPaged(()=>sb.schema('postsales').from('flats').select('id,tower_id,floor_id,flat_code,bhk,sba_sqft,status').is('deleted_at',null).order('id')),
    dkPaged(()=>sb.schema('postsales').from('floors').select('id,tower_id,floor_no,label').order('id')),
    dkPaged(()=>sb.schema('postsales').from('towers').select('id,project_id,name,portal_tower,sort_order').is('deleted_at',null).order('id')),
    sb.schema('cust').from('projects').select('id,name').is('deleted_at',null),
    sb.schema('rk').from('projects').select('id,name').or(live),
    sb.schema('rk').from('configurations').select('project_id,name,sba_min,sba_max').or(live),
    // Farvision's own list of booked units (project + block + flat number) - Post Sales misses some of them, see below
    dkPaged(()=>sb.schema('cust').from('units').select('id,project_id,tower,unit_code,floor_no,super_built_up_area_sqft').is('deleted_at',null).eq('status','booked').order('id'))]);
  if(pj.error) throw pj.error;
  const PN={}, PK={}; (pj.data||[]).forEach(p=>{ PN[p.id]=dkPretty(p.name); PK[p.id]=rkn(p.name); });
  // a flat with no BHK entered but an area inside a Reckoner configuration's area range gets that configuration's BHK
  const RK={}; ((rp&&rp.data)||[]).forEach(p=>{ RK[p.id]=rkn(p.name); });
  const CFall=(rc&&rc.data)||[], CF=CFall.filter(c=>dkNum(c.sba_min)||dkNum(c.sba_max));
  const guess=(pid,sba)=>{ if(!sba) return null; const k=PK[pid]; const c=CF.find(x=>RK[x.project_id]===k&&sba>=dkNum(x.sba_min)&&sba<=(dkNum(x.sba_max)||dkNum(x.sba_min))); return c&&/bhk/i.test(c.name)?dkBhk(c.name):null; };
  // the BHK types a project sells according to the Reckoner (Residency Manor: only 2 BHK; Eco City Bungalows: only 3 BHK)
  const RKS={}; CFall.forEach(c=>{ const m=String(c.name||'').match(/(\d+(?:\.\d+)?)\s*BHK/i); if(m){ const k=RK[c.project_id]; (RKS[k]||(RKS[k]=new Set())).add(dkBhk(m[1]+'BHK')); } });
  const TW={}; tw.forEach(t=>TW[t.id]=t); const FO={}; fo.forEach(f=>FO[f.id]=f);
  /* A FLAT WITH NO BHK IN POST SALES (the BHK column is empty for 345 of 1,056 flats; Farvision's unit type is empty for the same
     ones, so there is no other table to copy it from) is read in this order, the first that gives ONE answer:
       1. the BHK of the other flats of the same project with exactly the same area (SBA);
       2. the Reckoner: the BHK whose area range holds the flat's area (Ananta, Gurukul);
       3. the other flats on the same stack - same block and same letter on other floors (10A, 4A ...) - when they all agree;
       4. the same letter in the OTHER blocks of the same project (Eco City's blocks share one layout) - when they all agree;
       5. a project the Reckoner sells in ONE BHK type only (Residency Manor 2 BHK, Eco City Bungalows 3 BHK) gets that type.
     What is still empty is shown as "BHK not on file": flats of the older projects whose BHK and area were never entered in Post Sales
     (all of them booked). */
  const norm=b=>String(b||'').trim()?dkBhk(b):null, suf=c=>String(c||'').replace(/^[0-9-]+/,'');
  const bySba={}, bySuf={}, byPs={}, add=(m,k,v)=>{ (m[k]||(m[k]=new Set())).add(v); }, one=s=>s&&s.size===1?[...s][0]:null;
  fl.forEach(f=>{ const b=norm(f.bhk), t=TW[f.tower_id]; if(!b||!t) return; if(dkNum(f.sba_sqft)) add(bySba,t.project_id+'|'+dkNum(f.sba_sqft),b); add(bySuf,f.tower_id+'|'+suf(f.flat_code),b); add(byPs,t.project_id+'|'+suf(f.flat_code),b); });
  const bhkOf=(f,pid)=>norm(f.bhk)||one(bySba[pid+'|'+dkNum(f.sba_sqft)])||guess(pid,dkNum(f.sba_sqft))||one(bySuf[f.tower_id+'|'+suf(f.flat_code)])||one(byPs[pid+'|'+suf(f.flat_code)])||one(RKS[PK[pid]])||'BHK not on file';
  /* A FLAT POST SALES STILL CALLS "AVAILABLE" THAT FARVISION HAS BOOKED (8 Dec 2026, Ayush: "check everything A-Z"): Post Sales marks a
     flat booked only when it has a booking of its own, and some Farvision bookings - old ones (Pailan 2015-2023) and new ones (Pailan
     4 Dec) - never reached it. 88 flats were counted available that Farvision shows booked. Farvision's booked units (project + block +
     flat number) are matched to the flats and those flats are counted as booked here. Post Sales itself is not changed. */
  const tn=x=>String(x||'').toUpperCase().replace(/[^A-Z0-9]/g,''), FVB=new Set();
  (fv||[]).forEach(u=>FVB.add(u.project_id+'|'+tn(u.tower)+'|'+String(u.unit_code||'').trim().toUpperCase()));
  const P={};
  fl.forEach(f=>{ const t=TW[f.tower_id]; if(!t) return; const pid=t.project_id, p=P[pid]||(P[pid]={id:pid,name:PN[pid]||'Project',towers:{},bhk:{},av:0,n:0,fvb:0});
    const fr=FO[f.floor_id]||{}, bh=bhkOf(f,pid), fvHit=f.status==='available'&&FVB.has(pid+'|'+tn(t.portal_tower||t.name)+'|'+String(f.flat_code||'').trim().toUpperCase()), ok=f.status==='available'&&!fvHit;
    p.n++; if(ok) p.av++; if(fvHit) p.fvb++;
    const b=p.bhk[bh]||(p.bhk[bh]={name:bh,av:0,n:0,towers:{}}); b.n++; if(ok) b.av++;
    const tt=b.towers[t.id]||(b.towers[t.id]={name:t.name,order:t.sort_order||0,floors:{}});
    const fk=fr.floor_no==null?'-':fr.floor_no, fx=tt.floors[fk]||(tt.floors[fk]={label:fr.label||('Floor '+fk),no:fr.floor_no,flats:[]});
    fx.flats.push({code:f.flat_code,ok:ok,sba:f.sba_sqft,st:fvHit?'booked in Farvision':f.status}); p.towers[t.id]=1; });
  /* FARVISION UNITS POST SALES DOES NOT HAVE AT ALL (8 Dec 2026, Ayush: "get it from Farvision, check the flats of Ananta"): Farvision has
     booked Ananta Block E 4L, 8L (20 Nov) and 6A (3 Dec), flats that are not in Post Sales' Block E list (its columns stop at D, E, F, H, J, N
     and 5A). Every Farvision-booked unit with no matching flat is added here as a booked flat, so the booked count is Farvision's.
     Farvision only lists units that are sold, so unsold flats missing from Post Sales (and the whole of Ananta Block C) cannot be found. */
  const HAVE=new Set(); fl.forEach(f=>{ const t=TW[f.tower_id]; if(t) HAVE.add(t.project_id+'|'+tn(t.portal_tower||t.name)+'|'+String(f.flat_code||'').trim().toUpperCase()); });
  (fv||[]).forEach(u=>{ const code=String(u.unit_code||'').trim().toUpperCase(), key=u.project_id+'|'+tn(u.tower)+'|'+code; if(!code||HAVE.has(key)||!/ananta/i.test(PN[u.project_id]||'')) return;   // Ananta only: for the older projects ~85 Farvision units have no matching flat, but their codes are written differently (10B1 / 11-12B ...) and are not checked yet
    const t=tw.find(x=>x.project_id===u.project_id&&tn(x.portal_tower||x.name)===tn(u.tower)); if(!t) return;
    HAVE.add(key); const sba=dkNum(u.super_built_up_area_sqft), pid=u.project_id;
    const p=P[pid]||(P[pid]={id:pid,name:PN[pid]||'Project',towers:{},bhk:{},av:0,n:0,fvb:0});
    const bh=one(bySba[pid+'|'+sba])||guess(pid,sba)||one(bySuf[t.id+'|'+suf(code)])||one(byPs[pid+'|'+suf(code)])||one(RKS[PK[pid]])||'BHK not on file';
    const fno=parseInt(code,10), b=p.bhk[bh]||(p.bhk[bh]={name:bh,av:0,n:0,towers:{}}); b.n++; p.n++; p.fvx=(p.fvx||0)+1;
    const tt=b.towers[t.id]||(b.towers[t.id]={name:t.name,order:t.sort_order||0,floors:{}}), fk=isNaN(fno)?'-':fno, fx=tt.floors[fk]||(tt.floors[fk]={label:isNaN(fno)?'Floor -':'Floor '+fno,no:isNaN(fno)?null:fno,flats:[]});
    fx.flats.push({code:code,ok:false,sba:sba||null,st:'booked in Farvision (not in the Post Sales flat list)'}); p.towers[t.id]=1; });
  return (DK.cache.avail=Object.values(P).sort(dkBy(p=>p.name)));
}
async function dkAvail(){
  const seq=DK.seq, list=await dkAvailData(); if(dkStale(seq)) return;
  const sel=DK.avail.p, pick=list.filter(p=>!sel||String(p.id)===sel);
  const bnum=s=>parseFloat(s)||99;
  const card=p=>{
    const multi=Object.keys(p.towers).length>1;
    const bh=Object.values(p.bhk).sort((a,b)=>bnum(a.name)-bnum(b.name));
    return '<div class="dk-c"><div class="dk-h">'+esc(p.name)+'<em>'+p.av+' available of '+p.n+'</em></div>'
      +bh.map(b=>'<details class="dk-det"'+(sel?' open':'')+'><summary>'+esc(b.name)+'<span>'+b.av+' available / '+b.n+'</span></summary>'
        +Object.values(b.towers).sort((x,y)=>x.order-y.order||String(x.name).localeCompare(y.name)).map(t=>
          (multi?'<div class="dk-st">'+esc(t.name)+'</div>':'')
          +Object.values(t.floors).sort((x,y)=>(x.no==null)-(y.no==null)||dkNum(x.no)-dkNum(y.no)).map(f=>'<div class="dk-fl"><b>'+esc(f.label)+'</b><div class="dk-fc">'
            +f.flats.sort((x,y)=>String(x.code).localeCompare(String(y.code),undefined,{numeric:true})).map(x=>'<span class="dk-f '+(x.ok?'a':'b')+'" title="'+esc((x.sba?x.sba+' sq ft · ':'')+x.st)+'">'+esc(x.code)+'</span>').join('')+'</div></div>').join('')).join('')+'</details>').join('')+'</div>'; };
  const ctl='<div class="dk-ctl"><select class="dk-sel" onchange="DK.avail.p=this.value;dkOpen(\'avail\',true)"><option value="">All projects</option>'+list.map(p=>'<option value="'+p.id+'"'+(String(p.id)===sel?' selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select></div>';
  const tot=pick.reduce((a,p)=>({av:a.av+p.av,n:a.n+p.n}),{av:0,n:0}), fvb=pick.reduce((a,p)=>a+p.fvb,0), fvx=pick.reduce((a,p)=>a+(p.fvx||0),0);
  dkBody(ctl+'<div class="dk-c hi"><div class="dk-g"><div class="dk-m"><small>Available</small><b>'+dkN(tot.av)+'</b></div><div class="dk-m"><small>Booked</small><b>'+dkN(tot.n-tot.av)+'</b></div></div></div>'
    +'<div class="dk-lg"><span><span class="dk-f a">101</span> available</span><span><span class="dk-f b">101</span> booked</span><span>Tap a BHK to open its floors</span></div>'+pick.map(card).join('')
    +'<div class="dk-hint">From Post Sales, checked against Farvision'+(fvb?': '+fvb+' flat'+(fvb===1?'':'s')+' Post Sales still shows as available but Farvision has booked '+(fvb===1?'is':'are')+' counted as booked here':'')+(fvx?(fvb?'; ':': ')+fvx+' flat'+(fvx===1?'':'s')+' Farvision has booked '+(fvx===1?'is':'are')+' not in the Post Sales flat list at all and '+(fvx===1?'is':'are')+' added as booked':'')+'. Post Sales has no BHK for some flats, so it is read from flats of the same project with the same area, then from the Reckoner\'s area ranges, then from the same stack on other floors or in the other blocks. "BHK not on file" = flats whose BHK and area were never entered in Post Sales; none of them is available.</div>');
}

/* ================================================================== 5. BOOKING RATE PER SQ FT (last 2 years; lowest - highest = last 3 months) */
async function dkRateData(){
  if(DK.cache.rate) return DK.cache.rate;
  const t=dkToday(), from=(+t.slice(0,4)-2)+t.slice(4);
  const [bk,pj]=await Promise.all([
    dkPaged(()=>sb.schema('postsales').from('bookings').select('id,project_id,booking_no,booking_date,status,sba_sqft,rate,flats(flat_code,bhk),towers(name)').gte('booking_date',from).not('status','ilike','%cancel%').order('booking_date',{ascending:false}).order('id')),
    sb.schema('cust').from('projects').select('id,name').is('deleted_at',null)]);
  if(pj.error) throw pj.error;
  const PN={}; (pj.data||[]).forEach(p=>PN[p.id]=dkPretty(p.name));
  return (DK.cache.rate={bk:bk,PN:PN,from:from});
}
// bookings with a rate, area-weighted average and the lowest / highest rate
const dkRateStat=rows=>{ const w=rows.filter(b=>dkNum(b.rate)>0); let a=0,s=0,mn=null,mx=null; w.forEach(b=>{ const r=dkNum(b.rate),q=dkNum(b.sba_sqft); a+=r*(q||1); s+=(q||1); mn=mn==null?r:Math.min(mn,r); mx=mx==null?r:Math.max(mx,r); });
  return {n:rows.length,w:w.length,avg:s?a/s:null,mn:mn,mx:mx}; };
const dkMonthsAgo=(d,n)=>{ const t=new Date(d+'T00:00:00Z'); t.setUTCMonth(t.getUTCMonth()-n); return t.toISOString().slice(0,10); };
async function dkRate(){
  const seq=DK.seq, t=dkToday(), r3=dkMonthsAgo(t,3), D=await dkRateData(); if(dkStale(seq)) return;
  const {bk,PN,from}=D, P={};
  bk.forEach(b=>{ const p=P[b.project_id]||(P[b.project_id]={id:b.project_id,name:PN[b.project_id]||'Project',rows:[]}); p.rows.push(b); });
  const stat=dkRateStat, last3=rows=>stat(rows.filter(b=>String(b.booking_date)>=r3));
  const list=Object.values(P).sort(dkBy(p=>p.name));
  const sel=DK.rate.p, pick=list.filter(p=>!sel||String(p.id)===sel);
  // Lowest - highest is for the last 3 months only (Ayush, 8 Dec 2026); the average and the month table stay on the 2 years
  const tiles=(s,s3)=>'<div class="dk-g dk-g3"><div class="dk-m"><small>Bookings</small><b>'+s.n+'</b></div><div class="dk-m"><small>Avg ₹ / sq ft</small><b>'+(s.avg?dkR(s.avg):dkDash)+'</b></div><div class="dk-m"><small>Lowest – highest · 3 months</small><b style="font-size:14px">'+(s3.mn!=null?dkR(s3.mn)+' – '+dkR(s3.mx):dkDash)+'</b></div></div>'
    +(s.w<s.n?'<div class="dk-hint" style="margin-top:6px">Rate entered for '+s.w+' of '+s.n+' bookings</div>':'');
  const card=p=>{ const s=stat(p.rows), M={};
    p.rows.forEach(b=>{ const k=String(b.booking_date).slice(0,7); (M[k]||(M[k]=[])).push(b); });
    const months=Object.keys(M).sort().reverse().map(k=>{ const q=stat(M[k]); return dkTr([dkMonthLbl(k),String(q.n),q.avg?dkR(q.avg):dkDash,q.mn!=null?dkR(q.mn)+' – '+dkR(q.mx):dkDash]); });
    const all=p.rows.map(b=>dkTr([dkD(b.booking_date),esc([b.towers&&b.towers.name,b.flats&&b.flats.flat_code].filter(Boolean).join(' - ')||b.booking_no||''),b.sba_sqft?dkR(b.sba_sqft):dkDash,dkNum(b.rate)>0?dkR(b.rate):'<span style="color:#b45309">not entered</span>']));
    return '<div class="dk-c"><div class="dk-h">'+esc(p.name)+'</div>'+tiles(s,last3(p.rows))
      +'<details class="dk-det"><summary>Month by month<span>'+months.length+' months</span></summary><div class="dk-sc">'+dkTbl(['Month','Bookings','Avg ₹/sq ft','Lowest – highest'],months)+'</div></details>'
      +'<details class="dk-det"><summary>Every booking<span>'+p.rows.length+'</span></summary><div class="dk-sc">'+dkTbl(['Date','Flat','Sq ft','₹ / sq ft'],all)+'</div></details></div>'; };
  const ctl='<div class="dk-ctl"><select class="dk-sel" onchange="DK.rate.p=this.value;dkOpen(\'rate\',true)"><option value="">All projects</option>'+list.map(p=>'<option value="'+p.id+'"'+(String(p.id)===sel?' selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select></div>';
  const allRows=[].concat.apply([],pick.map(p=>p.rows));
  dkBody(ctl+'<div class="dk-c hi"><div class="dk-h">'+(sel?esc((pick[0]||{}).name||''):'All projects')+'<em>since '+dkD(from)+'</em></div>'+tiles(stat(allRows),last3(allRows))+'</div>'+pick.map(card).join('')
    +'<div class="dk-hint">Bookings of the last 2 years (cancelled ones left out), from Post Sales. Average = rate weighted by flat area, over the 2 years. Lowest – highest = only the bookings from '+dkD(r3)+' on (last 3 months). A booking without a rate in Post Sales is counted but has no rate.</div>');
}

/* ================================================================== 6. COLLECTION REPORT = the MIS (Post Sales -> Reports -> MIS, same rules) + REMINDERS tab */
const DK_MIS=[['DREAM GURUKUL','DREAM GURUKUL(DOLTALA MADHYAMGRAM)'],['DREAM WORLD CITY','DREAM JAIN-PAILAN'],['DREAM WORLD CITY','DREAM GATEWAY PAILAN PROJECTS'],['DREAM ONE','DREAM ONE BLK 3 \\ 4'],['DREAM VALLEY','DREAM VALLEY'],['DREAM ECOCITY','DREAM ECOCITY'],['DREAM ONE','DREAM ONE BLK 1 \\ 2'],['DREAM RESIDENCY MANOR','DREAM RESIDENCY MANOR'],['DREAM EXOTICA','DREAM EXOTICA'],['DREAM ECOCITY','DREAM ECOCITY BUNGALOW'],['DREAM ANANTA','DREAM ANANTA'],['DREAM DIAMOND','DREAM DIAMOND.']];
const dkMisKey=s=>String(s||'').toUpperCase().replace(/[\\\/]/g,' ').replace(/[^A-Z0-9 ]/g,'').replace(/\s+/g,' ').trim();
// two tabs (8 Dec 2026, Ayush): Collection = outstanding vs collection per business unit; Reminders = when a reminder last went out per business unit
const dkMisTabs=()=>'<div class="dk-tabs"><button class="'+(DK.mis.tab==='rem'?'':'on')+'" onclick="dkMisTab(\'col\')">Collection</button><button class="'+(DK.mis.tab==='rem'?'on':'')+'" onclick="dkMisTab(\'rem\')">Reminders</button></div>';
window.dkMisTab=function(t){ DK.mis.tab=t; dkOpen('mis',true); };
async function dkMis(){ return DK.mis.tab==='rem'?dkMisRem():dkMisCol(); }
async function dkMisCol(){
  const seq=DK.seq; if(!DK.mis.asOf||DK.mis.auto!==false){ DK.mis.asOf=dkToday(); DK.mis.auto=true; } const asOf=DK.mis.asOf;   // follows today until a date is picked
  const y=+asOf.slice(0,4), m=+asOf.slice(5,7)-1, iso=(yy,mm,dd)=>new Date(Date.UTC(yy,mm,dd)).toISOString().slice(0,10);
  const curFrom=iso(y,m,1), prevFrom=iso(y,m-1,1), prevTo=iso(y,m,0), curL=DK_MON[m]+"'"+String(y).slice(2), pd=new Date(Date.UTC(y,m-1,1)), prevL=DK_MON[pd.getUTCMonth()]+"'"+String(pd.getUTCFullYear()).slice(2);
  const dd=asOf.slice(8)+'.'+asOf.slice(5,7)+'.'+y, C=()=>sb.schema('cust');
  const [ob,pj,rcs]=await Promise.all([
    C().from('import_batches').select('id,imported_at,raw_rows').eq('import_type','outstanding').eq('status','completed').lt('imported_at',asOf+'T23:59:59+05:30').order('imported_at',{ascending:false}).limit(1).maybeSingle(),
    C().from('projects').select('id,name,farvision_project_code').is('deleted_at',null),
    dkPaged(()=>C().from('money_receipts').select('id,receipt_date,total_amount,units!inner(project_id)').eq('is_current',true).is('deleted_at',null).or('is_reversed.is.null,is_reversed.eq.false').eq('unit_status_at_receipt','Active').gte('receipt_date',prevFrom).lte('receipt_date',asOf).order('id'))]);
  if(dkStale(seq)) return; if(ob.error) throw ob.error; if(pj.error) throw pj.error;
  const buOf={}; (pj.data||[]).forEach(p=>buOf[p.id]=dkMisKey(p.farvision_project_code||p.name));
  const acc={}; DK_MIS.forEach(o=>acc[dkMisKey(o[1])]={o:0,c:0,p:0,n:0});
  ((ob.data&&ob.data.raw_rows)||[]).forEach(r=>{ const a=acc[dkMisKey(r.businessUnit)]; if(!a||r.status!=='Active') return; const net=dkNum(r.netOutstanding); if(net>=5000){ a.o+=net; a.n++; } });
  rcs.forEach(r=>{ const a=acc[buOf[r.units&&r.units.project_id]]; if(!a) return; if(r.receipt_date>=curFrom) a.c+=dkNum(r.total_amount); else if(r.receipt_date<=prevTo) a.p+=dkNum(r.total_amount); });
  const rows=DK_MIS.map(o=>{ const a=acc[dkMisKey(o[1])]; return {project:o[0],bu:o[1],o:Math.round(a.o),c:Math.round(a.c),p:Math.round(a.p),n:a.n}; }).sort(dkBy(r=>r.bu));
  const T=k=>rows.reduce((s,r)=>s+r[k],0), cnt=rows.reduce((s,r)=>s+r.n,0);
  const tiles=r=>'<div class="dk-g"><div class="dk-m" style="grid-column:1/-1"><small>Outstanding till '+dd+(r.n?' · '+r.n+' customers':'')+'</small><b>'+(r.o?dkInr(r.o):dkDash)+'</b></div><div class="dk-m"><small>Collection '+curL+'</small><b>'+(r.c?dkInr(r.c):dkDash)+'</b></div><div class="dk-m"><small>Collection '+prevL+'</small><b>'+(r.p?dkInr(r.p):dkDash)+'</b></div></div>';
  const ctl='<div class="dk-ctl"><span style="font-size:13px;color:#475569">As on</span><input type="date" class="dk-sel" value="'+asOf+'" max="'+dkToday()+'" onchange="dkMisSet(this.value)"></div>';
  const file=ob.data?dkD(String(ob.data.imported_at).slice(0,10)):null;
  dkBody(dkMisTabs()+ctl+(file?'':'<div class="dk-c dk-err">No Farvision outstanding file was imported on or before '+dd+'.</div>')
    +'<div class="dk-c hi"><div class="dk-h">Total</div>'+tiles({o:T('o'),c:T('c'),p:T('p'),n:cnt})+'</div>'
    +rows.map(r=>'<div class="dk-c"><div class="dk-h">'+esc(r.project)+'<em>'+esc(r.bu)+'</em></div>'+tiles(r)+'</div>').join('')
    +'<div class="dk-hint">Project Wise Outstanding Status vs Collection Status as per ERP. Outstanding: active customers owing ₹5,000 or more, from Farvision\'s Customer Outstanding Summary'+(file?' imported '+file:'')+'. Collection: receipts on active units, not reversed, '+dkD(curFrom)+' to '+dkD(asOf)+' (current month) and '+dkD(prevFrom)+' to '+dkD(prevTo)+' (previous month). Flat transfers are not counted as collection.</div>');
}
/* REMINDERS TAB: for each business unit, when a reminder email last went to ANY customer (however many went out). postsales.reminder_send_log
   = the Post Sales sent log: JainE's own sends and Farvision's reminders read back from the mailboxes' Sent folders; test sends and failed
   sends left out. A log line with no project (Farvision's) is placed through its booking number. */
async function dkMisRem(){
  const seq=DK.seq, P=()=>sb.schema('postsales');
  const [rows,pj]=await Promise.all([
    dkPaged(()=>P().from('reminder_send_log').select('id,sent_at,customer_name,booking_no,project,source').eq('test',false).eq('ok',true).order('sent_at',{ascending:false}).order('id')),
    sb.schema('cust').from('projects').select('id,name').is('deleted_at',null)]);
  if(dkStale(seq)) return; if(pj.error) throw pj.error;
  const PN={}; (pj.data||[]).forEach(p=>PN[p.id]=p.name);
  const need=[...new Set(rows.filter(r=>!r.project&&r.booking_no).map(r=>r.booking_no))], BP={};
  for(let k=0;k<need.length;k+=200){ const {data}=await P().from('bookings').select('booking_no,project_id').in('booking_no',need.slice(k,k+200)); (data||[]).forEach(b=>{ BP[b.booking_no]=PN[b.project_id]; }); }
  if(dkStale(seq)) return;
  const BU=DK_MIS.map(o=>({project:o[0],bu:o[1],k:dkPn(o[1])})).sort(dkBy(b=>b.bu)), last={};
  const place=n=>{ const k=dkPn(n); if(!k) return null; return BU.find(b=>b.k===k)||(k.length>3?BU.find(b=>b.k.indexOf(k)===0):null); };
  let lost=0;
  rows.forEach(r=>{ const b=place(r.project||BP[r.booking_no]); if(!b){ lost++; return; } if(!last[b.bu]) last[b.bu]=r; });   // newest first
  const day=r=>new Date(new Date(r.sent_at).getTime()+330*6e4).toISOString().slice(0,10), td=dkToday();
  const src=r=>/farvision/i.test(r.source||'')?'Farvision':'JainE';
  const body=BU.map(b=>{ const r=last[b.bu]; const nm='<b>'+esc(dkPretty(b.bu))+'</b>';
    if(!r) return dkTr([nm,'<span style="color:#94a3b8">No reminder sent</span>',dkDash]);
    const d=day(r), ago=dkDays(d,td);
    return dkTr([nm+'<small class="dk-sub">'+esc((r.customer_name?r.customer_name+' · ':'')+src(r))+'</small>',dkD(d),ago===0?'Today':String(ago)+' d']); });
  dkBody(dkMisTabs()+'<div class="dk-c" style="padding:6px 10px">'+dkTbl(['Business unit','Last reminder','Ago'],body,'dk-rem')+'</div>'
    +'<div class="dk-hint">The last reminder email sent to any customer of the unit, however many went out. From the Post Sales sent log: reminders sent from JainE and the reminders Farvision sends, read from the mailboxes (that read runs on Mondays, so a Farvision reminder can show a few days late). Test sends and failed sends are left out.'+(lost?' '+lost+' logged reminder'+(lost===1?'':'s')+' could not be matched to a business unit.':'')+'</div>');
}
window.dkMisSet=function(v){ if(v){ DK.mis.asOf=v; DK.mis.auto=false; dkOpen('mis',true); } };

/* ================================================================== 7. AGREEMENT TAT (Post Sales -> Reports, same rules) */
/* 11 Dec 2026, Ayush: "Make Agreement TAT Last 3 Months" - bookings dated in the last 3 months only; moves with today (same as Post Sales agrFrom) */
const dkAgrFrom=()=>{ const d=new Date(dkToday()+'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth()-3); return d.toISOString().slice(0,10); };
const dkDays=(a,b)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/864e5);
async function dkTatData(){
  if(DK.cache.tat) return DK.cache.tat;
  const C=()=>sb.schema('cust'), td=dkToday();
  const fc=await dkPaged(()=>C().from('farvision_contacts').select('id,booking_no,booking_date,agreement_date,unit_id,unit_code,contact_name,co_applicant_name').eq('is_current',true).is('deleted_at',null).gte('booking_date',dkAgrFrom()).order('booking_date',{ascending:false}).order('id'));
  const uids=[...new Set(fc.map(r=>r.unit_id).filter(Boolean))]; let units=[];
  for(let k=0;k<uids.length;k+=300){ const {data}=await C().from('units').select('id,project_id,tower').in('id',uids.slice(k,k+300)); units=units.concat(data||[]); }
  const {data:projs}=await C().from('projects').select('id,name');
  const bnos=fc.map(r=>r.booking_no).filter(Boolean); let psb=[];
  for(let k=0;k<bnos.length;k+=200){ const {data}=await sb.schema('postsales').from('bookings').select('booking_no,status').in('booking_no',bnos.slice(k,k+200)); psb=psb.concat(data||[]); }
  const U={}; units.forEach(u=>U[u.id]=u); const PN={}; (projs||[]).forEach(p=>PN[p.id]=p.name); const PSS={}; psb.forEach(b=>PSS[b.booking_no]=b.status);
  return (DK.cache.tat=fc.filter(r=>r.booking_date&&!/cancel/i.test(PSS[r.booking_no]||'')).map(r=>{ const u=U[r.unit_id]||{}, done=!!r.agreement_date;
    return {no:r.booking_no||'',project:dkPretty(PN[u.project_id]),flat:[u.tower,r.unit_code].filter(Boolean).join(' - '),cust:[r.contact_name,r.co_applicant_name].filter(Boolean).join(' & '),bdate:r.booking_date,adate:r.agreement_date,days:dkDays(r.booking_date,done?r.agreement_date:td),done:done}; }));
}
async function dkTat(){
  const seq=DK.seq, all=await dkTatData(); if(dkStale(seq)) return;
  const S=DK.tat, q=(S.q||'').toLowerCase();
  const scope=all.filter(r=>!S.p||r.project===S.p), dn=scope.filter(r=>r.done), pd=scope.filter(r=>!r.done);
  const med=a=>{ if(!a.length) return null; const s=a.slice().sort((x,y)=>x-y), m=Math.floor(s.length/2); return s.length%2?s[m]:Math.round((s[m-1]+s[m])/2); };
  const avg=a=>a.length?Math.round(a.reduce((x,y)=>x+y,0)/a.length):null, dd=dn.map(r=>r.days), in30=dn.filter(r=>r.days<=30).length;
  const rows=scope.filter(r=>(S.st==='all'||(S.st==='done')===r.done)&&(!q||[r.no,r.flat,r.cust].join(' ').toLowerCase().includes(q)))
    // 12 Dec 2026, Ayush: "the Rows show according to booking date sorted from Latest to Oldest Bookings" (was pending first, then by days)
    .sort((a,b)=>String(b.bdate).localeCompare(String(a.bdate))||String(b.no).localeCompare(String(a.no)));
  const byP={}; all.forEach(r=>{ const o=byP[r.project]||(byP[r.project]={project:r.project,n:0,done:0,pend:0,d:[]}); o.n++; if(r.done){ o.done++; o.d.push(r.days); } else o.pend++; });
  const prow=Object.values(byP).sort(dkBy(o=>o.project)).map(o=>dkTr([esc(o.project),String(o.n),String(o.done),String(o.pend),avg(o.d)==null?dkDash:String(avg(o.d))]));
  /* COMPACT (8 Dec 2026, Ayush: "too much text, hard to spot the Booking Date and Agreement Date ... not long in height"): one line per
     booking in a small table - customer (flat under it), Booked, Agreement, Days - the two dates each in their own column. */
  const m=(l,v)=>'<div><small>'+l+'</small><b>'+v+'</b></div>';
  const pl=[...new Set(all.map(r=>r.project))].sort(dkBy(x=>x)), sel=(on,v,t)=>'<option value="'+esc(v)+'"'+(on?' selected':'')+'>'+esc(t)+'</option>';
  const item=r=>'<div class="dk-li"><div class="gr"><b>'+esc(r.cust||r.no)+'</b><small>'+esc([r.project,r.flat].filter(Boolean).join(' · '))+'</small></div>'
    +'<span>'+dkDm(r.bdate)+'</span><span'+(r.adate?'':' class="pn"')+'>'+(r.adate?dkDm(r.adate):'Pending')+'</span>'
    +'<span class="dy" style="color:'+(r.done?(r.days===0?'#b45309':'#0f172a'):(r.days>60?'#b91c1c':r.days>30?'#b45309':'#0f172a'))+'"'+(r.done&&r.days===0?' title="Same date as the booking in Farvision"':'')+'>'+r.days+'</span></div>';
  dkBody('<div class="dk-c hi" style="padding:8px 10px"><div class="dk-sm">'+m('Bookings',scope.length)+m('Done',dn.length)+m('Pending',pd.length)+m('Avg days',avg(dd)==null?dkDash:avg(dd))+m('Median',med(dd)==null?dkDash:med(dd))+m('≤ 30 d',dn.length?Math.round(in30/dn.length*100)+'%':dkDash)+'</div></div>'
    +'<div class="dk-fr"><select class="dk-sel" onchange="DK.tat.st=this.value;DK.tat.n=50;dkOpen(\'tat\',true)">'+sel(S.st==='all','all','All ('+scope.length+')')+sel(S.st==='pending','pending','Pending ('+pd.length+')')+sel(S.st==='done','done','Done ('+dn.length+')')+'</select>'
    +'<select class="dk-sel" onchange="DK.tat.p=this.value;DK.tat.n=50;dkOpen(\'tat\',true)"><option value="">All projects</option>'+pl.map(p=>sel(p===S.p,p,p)).join('')+'</select></div>'
    +'<div class="dk-fr" style="margin-top:0"><input class="dk-sel" type="search" placeholder="Search booking no, flat or customer" value="'+esc(S.q||'')+'" onchange="DK.tat.q=this.value;DK.tat.n=50;dkOpen(\'tat\',true)"></div>'
    +'<div class="dk-c dk-tl"><div class="dk-lh"><span>Customer</span><span>Booked</span><span>Agreement</span><span>Days</span></div>'
      +(rows.length?rows.slice(0,S.n).map(item).join('')+(rows.length>S.n?'<div style="text-align:center;padding:8px 0 4px"><button class="dk-btn ghost" onclick="DK.tat.n+=50;dkOpen(\'tat\',true)">Show more ('+(rows.length-S.n)+' left)</button></div>':''):'<div class="dk-empty">No bookings for these filters</div>')+'</div>'
    +'<div class="dk-c" style="padding:4px 14px"><details class="dk-det" style="border:0;margin:0"><summary>By project<span>'+prow.length+'</span></summary><div class="dk-sc">'+dkTbl(['Project','Bkgs','Done','Pend.','Avg d'],prow)+'</div></details></div>'
    +'<div class="dk-hint">'+(dn.filter(r=>r.days===0).length?'<b>'+dn.filter(r=>r.days===0).length+' of '+dn.length+' done bookings show 0 days</b> (amber) - Farvision itself holds the same date in Booking date and Agreement date for them, and every agreement date first reached JainE on 4-7 Dec. Worth checking in Farvision whether those were typed as the booking date by default. '+'':'')+'Days = Agreement date − Booked date; a pending booking counts up daily (amber over 30, red over 60). Only bookings from '+dkD(dkAgrFrom())+' (the last 3 months) are listed; cancelled ones are left out.</div>');
}

/* ================================================================== 8. RECKONER (project > BHK > sq ft and price) */
async function dkReck(){
  const seq=DK.seq;
  if(!DK.cache.reck){
    const R=()=>sb.schema('rk'), live='archived.is.null,archived.eq.false';
    const [pj,cf,ch]=await Promise.all([
      R().from('projects').select('id,name').or(live).order('name'),
      R().from('configurations').select('id,project_id,name,sba_min,sba_max,sort').or(live).order('sort'),
      dkPaged(()=>R().from('charges').select('id,project_id,configuration_id,name,kind,amount,unit,sort').in('kind',['unit_price','base_rate']).or(live).order('sort').order('id'))]);
    if(pj.error) throw pj.error; if(cf.error) throw cf.error;
    DK.cache.reck={pj:pj.data||[],cf:cf.data||[],ch:ch};
  }
  if(dkStale(seq)) return;
  /* RATE / SQ FT in the Reckoner (8 Dec 2026, Ayush: "is Rate / sq ft mentioned? if there add it or check some other source"):
     1. the Reckoner's own Base rate (per sq ft) - entered for 8 of its 11 projects;
     2. each unit size's quoted price is a lump sum (all-in, the notes say what it includes): price / area is shown beside it when the area is
        known (in the unit's name, or the configuration has one area);
     3. a project with no base rate (Ananta, Eco City Bungalows, Diamond) shows the average booking rate of the last 3 months from Post Sales. */
  const D=await dkRateData(); if(dkStale(seq)) return;
  const {pj,cf,ch}=DK.cache.reck, sel=DK.reck.p, r3=dkMonthsAgo(dkToday(),3), rkKey=x=>dkPn(x).replace(/s$/,''), PSR={};
  D.bk.forEach(b=>{ if(String(b.booking_date)<r3||!(dkNum(b.rate)>0)) return; (PSR[rkKey(D.PN[b.project_id])]||(PSR[rkKey(D.PN[b.project_id])]=[])).push(b); });
  const rg=c=>{ const a=dkNum(c.sba_min), b=dkNum(c.sba_max); return !a&&!b?'':(a===b||!b?dkN(a):dkN(a)+' – '+dkN(b))+' sq ft'; };
  const areaOf=(x,c)=>{ const m=String(x.name||'').match(/(\d[\d,]{2,5})\s*sq\.?\s*ft/i); if(m) return +m[1].replace(/,/g,''); const a=dkNum(c.sba_min), b=dkNum(c.sba_max); return a&&(!b||a===b)?a:0; };
  const cards=pj.filter(p=>!sel||p.id===sel).sort(dkBy(p=>p.name)).map(p=>{
    const cs=cf.filter(c=>c.project_id===p.id), base=ch.filter(c=>c.project_id===p.id&&c.kind==='base_rate'&&!c.configuration_id);
    if(!cs.length&&!base.length) return '';
    const ps=!base.length&&PSR[rkKey(p.name)], pst=ps&&ps.length?dkRateStat(ps):null;
    return '<div class="dk-c"><div class="dk-h">'+esc(p.name)+'</div>'
      +(base.length?'<div class="dk-g">'+base.map(b=>'<div class="dk-m"><small>'+esc(b.name||'Base rate')+'</small><b>'+dkInr(b.amount)+(b.unit==='per_sqft'?' / sq ft':'')+'</b></div>').join('')+'</div>'
        :(pst&&pst.avg?'<div class="dk-g"><div class="dk-m"><small>Rate / sq ft (Post Sales bookings, last 3 months)</small><b>'+dkInr(pst.avg)+' / sq ft</b></div></div><div class="dk-hint" style="margin:4px 0 0">Not in the Reckoner - average of '+pst.w+' booking'+(pst.w===1?'':'s')+', '+dkInr(pst.mn)+' – '+dkInr(pst.mx)+'</div>'
          :'<div class="dk-hint" style="margin:0">No rate per sq ft in the Reckoner and no recent booking rate in Post Sales</div>'))
      +cs.map(c=>{ const pr=ch.filter(x=>x.configuration_id===c.id&&x.kind==='unit_price'), any=pr.some(x=>areaOf(x,c));
        return '<div class="dk-st">'+esc(c.name)+(rg(c)?' · '+rg(c):'')+'</div>'+(pr.length?dkTbl(any?['Unit','Price','₹ / sq ft']:['Unit','Price'],pr.map(x=>{ const ar=areaOf(x,c); return dkTr([esc(x.name),'<b>'+dkShort(x.amount)+'</b> <span style="color:#94a3b8;font-size:12px">'+dkInr(x.amount)+'</span>']
          .concat(any?[ar?dkR(dkNum(x.amount)/ar):dkDash]:[])); })):'<div class="dk-hint" style="margin:0">No price entered</div>'); }).join('')+'</div>'; }).join('');
  const ctl='<div class="dk-ctl"><select class="dk-sel" onchange="DK.reck.p=this.value;dkOpen(\'reck\',true)"><option value="">All projects</option>'+pj.slice().sort(dkBy(p=>p.name)).map(p=>'<option value="'+p.id+'"'+(p.id===sel?' selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select></div>';
  dkBody(ctl+(cards||dkEmpty('Nothing entered in the Reckoner for this project'))+'<div class="dk-hint">From the Reckoner (Pre-Sales): each BHK with its area and the price of each unit size. Base rates are per sq ft. The ₹ / sq ft beside a price is that all-in quoted price divided by the area, so it is higher than the base rate.</div>');
}

/* ================================================================== 9. SOCIAL MEDIA REPORT (Posts & Reels -> month by month; Facebook / Instagram tabs) */
/* Asked 8 Dec 2026 (Ayush): 4 columns = the last 3 months and this month, 2 tabs (Instagram, Facebook), 11 rows. Same figures and rules as
   Posts & Reels (src/core/43-posts-and-reels.js, camp.social_page_daily / camp.social_posts): Reach = Meta's daily Page Viewers added up,
   Net follows = new follows minus unfollows, Plays / Watch time / Follows = reels only, Published = posts + reels created that month.
   Instagram has no Page-level daily table (only posts are collected), so its Page figures show a dash and Reach / Views / Engagement
   are added up from the posts and reels themselves. */
/* 9 Dec 2026 (Ayush): order Engagement, Net Follows, Reach, Page Views, Views, Video Views, Plays, Watch Time, Shares, Published;
   Published opens (closed by default) into Videos / Posts / Carousels; Follows from reels on Facebook only. */
const DK_SOC_ROWS=[['eng','Engagement'],['nf','Net follows'],['reach','Reach'],['pv','Page views'],['views','Views'],['vv','Video views'],
  ['plays','Plays'],['watch','Watch time'],['shares','Shares'],['fol','Follows from reels'],['pub','Published']];
const DK_SOC_PUB=[['pubv','Videos'],['pubp','Posts'],['pubc','Carousels']];
// abbreviated the way Posts & Reels shows numbers: 12.3k, 7.24 L, 1.2 Cr (orgN there)
function dkAbbr(v){ const n=dkNum(v), a=Math.abs(n), sg=n<0?'-':''; if(a>=1e7) return sg+(a/1e7).toFixed(2).replace(/\.?0+$/,'')+' Cr'; if(a>=1e5) return sg+(a/1e5).toFixed(2).replace(/\.?0+$/,'')+' L'; if(a>=1000) return sg+(a/1000).toFixed(1).replace(/\.0$/,'')+'k'; return sg+String(a); }
function dkWatch(ms){ const s=dkNum(ms)/1000; if(s>=3600) return dkAbbr(Math.round(s/3600))+' h'; if(s>=60) return Math.round(s/60)+' m'; return s>0?Math.round(s)+' s':null; }
async function dkSocial(){
  const seq=DK.seq, t=dkToday(), y=+t.slice(0,4), m=+t.slice(5,7)-1, C=()=>sb.schema('camp');
  const mons=[]; for(let i=3;i>=0;i--){ const d=new Date(Date.UTC(y,m-i,1)); mons.push({k:d.toISOString().slice(0,7),y:d.getUTCFullYear(),m:d.getUTCMonth()}); }
  const from=mons[0].k+'-01', multi=mons[0].y!==mons[3].y;
  const boostP=dkSocBoostCached(from);   // asked at the same time as the tables, not after them
  const [pages,daily,posts]=await Promise.all([
    C().from('social_pages').select('id,network'),
    dkPaged(()=>C().from('social_page_daily').select('page_id,day,viewers,views,new_follows,unfollows,engagements,page_visits,video_views').gte('day',from).order('day').order('page_id')),
    dkPaged(()=>C().from('social_posts').select('id,network,kind,created_time,views,plays,video_views,reach,interactions,shares,video_total_time_ms,follows').gte('created_time',from).order('created_time').order('id'))]);
  if(pages.error) throw pages.error; if(dkStale(seq)) return;
  const boost=await boostP; if(dkStale(seq)) return;
  const net={}; (pages.data||[]).forEach(p=>{ net[p.id]=p.network; });
  const blank=()=>({days:0,reach:0,views:0,nf:0,uf:0,eng:0,pv:0,vv:0,pub:0,pubv:0,pubp:0,pubc:0,plays:0,watch:0,shares:0,fol:0,preach:0,pviews:0,pinter:0});
  const A={facebook:{},instagram:{}}; mons.forEach(o=>{ A.facebook[o.k]=blank(); A.instagram[o.k]=blank(); });
  daily.forEach(d=>{ const n=net[d.page_id], o=A[n]&&A[n][String(d.day).slice(0,7)]; if(!o) return;
    o.days++; o.reach+=dkNum(d.viewers); o.views+=dkNum(d.views); o.nf+=dkNum(d.new_follows); o.uf+=dkNum(d.unfollows); o.eng+=dkNum(d.engagements); o.pv+=dkNum(d.page_visits); o.vv+=dkNum(d.video_views); });
  posts.forEach(r=>{ const o=A[r.network]&&A[r.network][String(r.created_time).slice(0,7)]; if(!o) return;
    o.pub++; if(r.kind==='carousel') o.pubc++; else if(r.kind==='reel'||r.kind==='video') o.pubv++; else o.pubp++;
    o.shares+=dkNum(r.shares); o.preach+=dkNum(r.reach); o.pviews+=dkNum(r.views)||dkNum(r.plays)||dkNum(r.video_views); o.pinter+=dkNum(r.interactions);
    if(r.kind==='reel'){ o.plays+=dkNum(r.views)||dkNum(r.plays)||dkNum(r.video_views); o.watch+=dkNum(r.video_total_time_ms); o.fol+=dkNum(r.follows); } });
  const tab=DK.social.tab==='instagram'?'instagram':'facebook', fb=tab==='facebook';
  // value (null = not collected), shown abbreviated like Posts & Reels, exact figure on hover
  const val=(o,k)=>{ const pg=o.days>0;
    // both networks now have account-level daily figures (Instagram since 8 Dec 2026, social-ig-extra); posts only fill in where a month has none
    return ({ reach:pg?o.reach:(fb?null:o.preach), views:pg?o.views:(fb?null:o.pviews), nf:pg?o.nf-o.uf:null, eng:pg?o.eng:(fb?null:o.pinter),
      pv:pg?o.pv:null, vv:pg?o.vv:null, pub:o.pub, pubv:o.pubv, pubp:o.pubp, pubc:o.pubc, plays:o.plays, watch:o.watch, shares:o.shares, fol:o.fol })[k]; };
  const head=['']; mons.forEach(o=>head.push(DK_MON[o.m]+(multi?" '"+String(o.y).slice(2):'')));
  const cells=k=>mons.map((o,j)=>{ const v=k==='boost'?(boost?(boost[tab][o.k]||0):null):val(A[tab][o.k],k), cur=j===3?' cur':'';
    if(v==null||(k==='watch'&&!(v>0))) return '<td class="na'+cur+'">'+dkDash+'</td>';
    if(k==='boost') return '<td class="'+cur.trim()+'" title="₹'+dkN(Math.round(v))+'">₹'+dkAbbr(Math.round(v))+'</td>';
    return '<td class="'+cur.trim()+'" title="'+(k==='watch'?dkWatch(v):dkN(v))+'">'+(k==='watch'?dkWatch(v):dkAbbr(v))+'</td>'; }).join('');
  const open=!!DK.social.pubOpen;
  const rows=DK_SOC_ROWS.filter(r=>fb||r[0]!=='fol').map(([k,nm])=>k==='pub'
    ? '<tr class="sep dk-socpub" onclick="dkSocPub(this)"><td class="l"><i class="fa-solid fa-chevron-'+(open?'down':'right')+'"></i> '+esc(nm)+'</td>'+cells(k)+'</tr>'
      +DK_SOC_PUB.map(([s,sn])=>'<tr class="dk-socsub"'+(open?'':' hidden')+'><td class="l">'+esc(sn)+'</td>'+cells(s)+'</tr>').join('')
    : '<tr><td class="l">'+esc(nm)+'</td>'+cells(k)+'</tr>')
    .concat('<tr class="sep"><td class="l">Boost spend</td>'+cells('boost')+'</tr>');
  const tabs='<div class="dk-tabs"><button class="'+(fb?'':'on')+'" onclick="dkSocTab(\'instagram\')">Instagram</button><button class="'+(fb?'on':'')+'" onclick="dkSocTab(\'facebook\')">Facebook</button></div>';
  dkBody(tabs+'<div class="dk-c dk-socc"><table class="dk-soc"><thead><tr>'+head.map((h,i)=>'<th'+(i?(i===4?' class="cur"':''):' class="l"')+'>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>'+dkBoostPosts(boost,mons));
}
/* BOOST SPEND (9 Dec 2026, Ayush: "for Instagram and Facebook the Amount in Total paid for Boost is required ... pulled from Meta";
   11 Dec 2026: "Not ads, the organic posts" - only the money paid to boost the Jain Group page's own posts).
   A boost = a Meta ad that promotes a Jain Group page post (camp.ads_entities.post_id starts with the Page id) in a campaign that is
   not lead generation (the Dream Exotica lead ads also run under the Jain Group page and are left out). Those boosts run from the
   Durbaar Banquets account on Facebook and Instagram at once, so Meta splits the spend by where each was shown (edge function
   ad-reach, boost mode, publisher_platform), month by month. null (dashes) when it cannot be read. */
const DK_JG_PAGE='126182354123789';
// campaign name -> the post it boosts: "Oct'26 - PropNex CP Testimonial - Engagement campaign" -> "PropNex CP Testimonial"
const dkBoostName=n=>String(n||'').replace(/[\s\-–]*engagement\s*(campaign|camp\w*)?\s*$/i,'').replace(/^(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\s*'?\s*\d{0,4}\s*[\-–]*\s*/i,'').replace(/^[\s\-–]+|[\s\-–]+$/g,'').trim()||String(n||'');
// Meta is asked at most once every 15 minutes (the screen reloads itself every 2 minutes); a failed answer is not kept
function dkSocBoostCached(from){ const c=DK.boostC; if(c&&c.from===from&&Date.now()-c.at<9e5) return c.p;
  const p=dkSocBoost(from).then(v=>{ if(v==null&&DK.boostC&&DK.boostC.p===p) DK.boostC=null; return v; }); DK.boostC={from:from,at:Date.now(),p:p}; return p; }
async function dkSocBoost(from){
  try{
    const C=()=>sb.schema('camp');
    const ads=await dkPaged(()=>C().from('ads_entities').select('id,account_id,campaign_id').eq('platform','meta').eq('kind','ad').like('post_id',DK_JG_PAGE+'_%').order('id'));
    const cids=[...new Set(ads.map(a=>a.campaign_id).filter(Boolean))], lead={}, cname={};
    for(let i=0;i<cids.length;i+=150){ const r=await C().from('ads_entities').select('id,objective,name').eq('kind','campaign').in('id',cids.slice(i,i+150)); if(r.error) throw r.error; (r.data||[]).forEach(c=>{ if(/LEAD/i.test(c.objective||'')) lead[c.id]=1; cname[c.id]=c.name||''; }); }
    const keep=ads.filter(a=>!lead[a.campaign_id]), spent={}, camp={}, adC={}; keep.forEach(a=>{ adC[a.id]=a.campaign_id; });
    const ids=keep.map(a=>a.id);
    for(let i=0;i<ids.length;i+=150){ const rows=await dkPaged(()=>C().from('ads_ad_daily').select('ad_id,day,spend').eq('platform','meta').in('ad_id',ids.slice(i,i+150)).gte('day',from).gt('spend',0).order('day').order('ad_id'));
      rows.forEach(r=>{ spent[r.ad_id]=1; const cid=adC[r.ad_id], d=String(r.day).slice(0,10), k=cid+'|'+d.slice(0,7), o=camp[k]=camp[k]||{mon:d.slice(0,7),name:dkBoostName(cname[cid]),first:d,last:d,spend:0};
        o.spend+=dkNum(r.spend); if(d<o.first) o.first=d; if(d>o.last) o.last=d; }); }
    const byAcc={}; keep.forEach(a=>{ if(spent[a.id]) (byAcc[a.account_id]=byAcc[a.account_id]||[]).push(a.id); });
    // one boost campaign = one post; spend per post per month (the month a day's spend falls in), biggest first
    const out={facebook:{},instagram:{},posts:Object.values(camp).sort((a,b)=>b.mon.localeCompare(a.mon)||b.spend-a.spend)};
    if(!Object.keys(byAcc).length) return out;
    const {data:{session}}=await sb.auth.getSession();
    const res=await fetch(SUPABASE_URL+'/functions/v1/ad-reach',{method:'POST',headers:{'Content-Type':'application/json','apikey':SUPABASE_KEY,'Authorization':'Bearer '+((session&&session.access_token)||'')},body:JSON.stringify({from:from,to:dkToday(),boost:byAcc})});
    const t=await res.json().catch(()=>({}));
    if(!res.ok||!t.ok||(t.errors&&t.errors.length)) return null;
    Object.keys(t.boost||{}).forEach(m=>{ out.facebook[m]=dkNum(t.boost[m].facebook); out.instagram[m]=dkNum(t.boost[m].instagram); });
    return out;
  }catch(_e){ return null; }
}
/* BOOST SPEND BY POST (11 Dec 2026, Ayush: "give a breakdown in which Post how much was spent ... add this data in Social Media Report").
   One box per month (newest open): every boosted Jain Group post, its boost dates in that month and the money spent - Facebook and
   Instagram together, since one boost runs on both. Same ads and same days as the Boost spend row. */
function dkBoostPosts(boost,mons){
  if(!boost||!boost.posts) return '';
  const by={}; boost.posts.forEach(p=>{ (by[p.mon]=by[p.mon]||[]).push(p); });
  const ks=mons.map(o=>o.k).reverse().filter(k=>by[k]&&by[k].length); if(!ks.length) return '';
  const dd=s=>{ const p=s.split('-'); return (+p[2])+' '+DK_MON[+p[1]-1]; };
  return '<div class="dk-c"><b>Boost spend by post</b><div class="dk-hint" style="margin:2px 0 8px">Each boost promotes one Jain Group post; Facebook and Instagram together.</div>'
    +ks.map((k,i)=>{ const L=by[k], tot=L.reduce((a,p)=>a+p.spend,0);
      return '<details'+(i?'':' open')+' style="margin-top:6px"><summary><b>'+esc(dkMonthLbl(k))+'</b> · '+L.length+' post'+(L.length===1?'':'s')+' · '+dkInr(tot)+'</summary>'
        +dkTbl(['Post','Dates','Spent'],L.map(p=>dkTr([esc(p.name),esc(p.first===p.last?dd(p.first):dd(p.first)+' – '+dd(p.last)),dkInr(p.spend)]))) +'</details>'; }).join('')+'</div>';
}
window.dkSocTab=function(t){ DK.social.tab=t; dkOpen('social',true); };
window.dkSocPub=function(tr){ const on=!DK.social.pubOpen; DK.social.pubOpen=on;
  const i=tr.querySelector('i'); if(i) i.className='fa-solid fa-chevron-'+(on?'down':'right');
  let n=tr.nextElementSibling; while(n&&n.classList.contains('dk-socsub')){ n.hidden=!on; n=n.nextElementSibling; } };

/* ================================================================== 10. SYSTEMS FEEDBACKS
   (9 Dec 2026, Ayush: "a new Report named Systems Feedbacks where all the Feedbacks Made, their responses, feedback, all in an
   overview"). Every feedback the Systems department posted (Feedback Hub -> System Feedbacks), module by module, with each rating
   (who, department, out of 10, remarks, date) and the rater's later comments under it. Read only; the Administrator is a Systems
   reader (feedback.is_systems), so every rating is visible. */
async function dkSysFbData(){
  if(DK.cache.sysfb) return DK.cache.sysfb;
  const F=()=>sb.schema('feedback');
  await getPeople();
  const [mods,items,resp]=await Promise.all([
    dkPaged(()=>F().from('system_modules').select('id,name').order('id')),
    dkPaged(()=>F().from('system_items').select('id,kind,title,description,executed_by,is_active,created_by,created_at,module_id').order('created_at',{ascending:false}).order('id',{ascending:false})),
    dkPaged(()=>F().from('system_responses').select('id,item_id,rater_email,rating,remarks,submitted_at,updated_at').order('submitted_at',{ascending:false}).order('id',{ascending:false}))]);
  let com=[]; try{ com=await dkPaged(()=>F().from('system_response_comments').select('id,response_id,author_email,body,created_at').order('created_at').order('id')); }catch(_e){ com=[]; }
  const MN={}; mods.forEach(m=>MN[m.id]=m.name);
  const C={}; com.forEach(c=>(C[c.response_id]=C[c.response_id]||[]).push(c));
  const R={}; resp.forEach(r=>{ r.comments=C[r.id]||[]; (R[r.item_id]=R[r.item_id]||[]).push(r); });
  return (DK.cache.sysfb=items.map(i=>{ const rs=R[i.id]||[];
    return {i:i,mod:MN[i.module_id]||'No module',rs:rs,avg:rs.length?rs.reduce((s,r)=>s+dkNum(r.rating),0)/rs.length:null}; }));
}
const dkFbCol=v=>v==null?'#94a3b8':v>=8?'#15803d':v>=5?'#b45309':'#b91c1c';
const dkFbAvg=v=>v==null?dkDash:(Math.round(v*10)/10)+'/10';
async function dkSysFb(){
  const seq=DK.seq, all=await dkSysFbData(); if(dkStale(seq)) return;
  if(DK.sysfb.item){ const x=all.find(z=>String(z.i.id)===String(DK.sysfb.item)); if(x&&x.rs.length) return dkSysFbItem(x); DK.sysfb.item=null; }
  const S=DK.sysfb, q=(S.q||'').toLowerCase();
  const rows=all.filter(x=>(!S.m||x.mod===S.m)&&(!S.k||x.i.kind===S.k)&&(S.st==='all'||(S.st==='rated')===(x.rs.length>0))
    &&(!q||[x.i.title,x.i.description,x.mod].concat(x.rs.map(r=>r.remarks+' '+dkFbWho(r.rater_email))).join(' ').toLowerCase().includes(q)));
  const rs=[].concat.apply([],rows.map(x=>x.rs)), avg=rs.length?rs.reduce((s,r)=>s+dkNum(r.rating),0)/rs.length:null;
  const unr=rows.filter(x=>!x.rs.length).length;
  const m=(l,v)=>'<div><small>'+l+'</small><b>'+v+'</b></div>';
  const sel=(on,v,t)=>'<option value="'+esc(v)+'"'+(on?' selected':'')+'>'+esc(t)+'</option>';
  const ml=[...new Set(all.map(x=>x.mod))].sort();
  // by module, newest module first
  const bm={}; rows.forEach(x=>{ const o=bm[x.mod]||(bm[x.mod]={mod:x.mod,list:[],nr:0,sum:0,first:x.i.created_at}); o.list.push(x); o.nr+=x.rs.length; x.rs.forEach(r=>o.sum+=dkNum(r.rating)); if(String(x.i.created_at)>String(o.first)) o.first=x.i.created_at; });
  const mods=Object.values(bm).sort((a,b)=>String(b.first).localeCompare(String(a.first)));
  const mrow=mods.map(o=>dkTr([esc(o.mod),String(o.list.length),String(o.nr),'<b style="color:'+dkFbCol(o.nr?o.sum/o.nr:null)+'">'+dkFbAvg(o.nr?o.sum/o.nr:null)+'</b>']));
  // who gave feedback
  const bp={}; rs.forEach(r=>{ const k=String(r.rater_email||'').toLowerCase(), o=bp[k]||(bp[k]={e:r.rater_email,n:0,sum:0,last:''}); o.n++; o.sum+=dkNum(r.rating); const d=r.updated_at||r.submitted_at; if(String(d)>o.last) o.last=d; });
  const prow=Object.values(bp).sort((a,b)=>b.n-a.n||String(b.last).localeCompare(String(a.last))).map(o=>dkTr([esc(dkFbWho(o.e))+(dkFbDept(o.e)?'<span class="dk-sub">'+esc(dkFbDept(o.e))+'</span>':''),String(o.n),'<b style="color:'+dkFbCol(o.sum/o.n)+'">'+dkFbAvg(o.sum/o.n)+'</b>',dkDm(o.last)]));
  /* 9 Dec 2026 (Ayush): every module starts closed; inside, one line per feedback - name, Feature or Bug, who made it, how many
     ratings. A feedback with ratings opens its own page (#/desk/sysfb/<id>). */
  const row=x=>{ const i=x.i, n=x.rs.length, by=dkFbExec(i.executed_by);
    const inner='<div class="gr"><b>'+esc(i.title)+'</b><small><span class="dk-tag '+(i.kind==='Bug Fixed'?'r':'g')+'">'+(i.kind==='Bug Fixed'?'Bug':'Feature')+'</span>'+(by?' '+esc(by):'')+'</small></div>'
      +'<span class="nr'+(n?'':' z')+'">'+n+' rating'+(n===1?'':'s')+(n?'<em style="color:'+dkFbCol(x.avg)+'">'+dkFbAvg(x.avg)+'</em>':'')+'</span>'+(n?'<i class="fa-solid fa-chevron-right"></i>':'<i></i>');
    return n?'<a class="dk-fbl" href="#/desk/sysfb/'+i.id+'">'+inner+'</a>':'<div class="dk-fbl">'+inner+'</div>'; };
  const list=mods.map(o=>'<div class="dk-c" style="padding:2px 14px"><details class="dk-det dk-fbm" style="border:0;margin:0" data-mod="'+esc(o.mod)+'"'+((S.open||{})[o.mod]?' open':'')+' ontoggle="dkFbTog(this)"><summary>'+esc(o.mod)
      +'<span>'+o.list.length+' · '+o.nr+' rated · <b style="color:'+dkFbCol(o.nr?o.sum/o.nr:null)+'">'+dkFbAvg(o.nr?o.sum/o.nr:null)+'</b></span></summary>'+o.list.map(row).join('')+'</details></div>').join('');
  dkBody('<div class="dk-c hi" style="padding:8px 10px"><div class="dk-sm">'+m('Feedbacks',rows.length)+m('Features',rows.filter(x=>x.i.kind==='New Feature').length)+m('Bugs fixed',rows.filter(x=>x.i.kind==='Bug Fixed').length)
      +m('Ratings',rs.length)+m('Average',avg==null?dkDash:(Math.round(avg*10)/10))+m('Not rated',unr)+'</div></div>'
    +'<div class="dk-fr"><select class="dk-sel" onchange="DK.sysfb.m=this.value;dkOpen(\'sysfb\',true)"><option value="">All modules</option>'+ml.map(x=>sel(x===S.m,x,x)).join('')+'</select>'
    +'<select class="dk-sel" onchange="DK.sysfb.k=this.value;dkOpen(\'sysfb\',true)">'+sel(!S.k,'','All types')+sel(S.k==='New Feature','New Feature','New Features')+sel(S.k==='Bug Fixed','Bug Fixed','Bugs Fixed')+'</select>'
    +'<select class="dk-sel" onchange="DK.sysfb.st=this.value;dkOpen(\'sysfb\',true)">'+sel(S.st==='all','all','Rated or not')+sel(S.st==='rated','rated','Rated')+sel(S.st==='none','none','Not rated')+'</select></div>'
    +'<div class="dk-fr" style="margin-top:0"><input class="dk-sel" type="search" placeholder="Search feedback, remarks or person" value="'+esc(S.q||'')+'" onchange="DK.sysfb.q=this.value;dkOpen(\'sysfb\',true)"></div>'
    +(rows.length?'<div class="dk-c"><div class="dk-h">By module <em>'+mods.length+'</em></div><div class="dk-sc">'+dkTbl(['Module','Feedbacks','Ratings','Average'],mrow)+'</div></div>'
      +(prow.length?'<div class="dk-c"><div class="dk-h">Who gave feedback <em>'+prow.length+'</em></div><div class="dk-sc">'+dkTbl(['Person','Ratings','Average','Last'],prow)+'</div></div>':'')
      +list:dkEmpty('No System Feedbacks for these filters')));
}
// one module open at a time (9 Dec 2026, Ayush): opening one closes the others
window.dkFbTog=function(d){
  if(d.open){ DK.sysfb.open={[d.dataset.mod]:true}; document.querySelectorAll('#dkBody .dk-fbm[open]').forEach(x=>{ if(x!==d) x.open=false; }); }
  else if(DK.sysfb.open&&DK.sysfb.open[d.dataset.mod]) DK.sysfb.open={};
};
const dkFbWho=e=>{ try{ return nameOf(e); }catch(_e){ return String(e||'').split('@')[0]; } };
const dkFbDept=e=>{ try{ return sfRaterDept(e); }catch(_e){ return ''; } };
const dkFbExec=l=>{ try{ return sfExecNames(l).join(', '); }catch(_e){ return (l||[]).join(', '); } };
// a long description or remark shows 3 lines on a phone, with "read more" at the end of the 3rd
const dkFbClamp=t=>'<div class="dk-cl"><div class="tx">'+esc(t)+'</div><button class="rmore" onclick="this.parentNode.classList.add(\'open\')">read more</button></div>';
function dkFbClampCheck(){ document.querySelectorAll('#dkBody .dk-cl').forEach(c=>{ const t=c.querySelector('.tx'); c.classList.toggle('long',!!t&&t.scrollHeight>t.clientHeight+2); }); }
function dkSysFbItem(x){
  const i=x.i;
  const rate=r=>'<div class="dk-c"><div class="dk-fbh"><b>'+esc(dkFbWho(r.rater_email))+'</b><span style="color:'+dkFbCol(r.rating)+'">'+esc(String(r.rating))+'/10</span></div>'
    +'<div class="dk-fbs">'+(dkFbDept(r.rater_email)?esc(dkFbDept(r.rater_email))+' · ':'')+dkD(r.updated_at||r.submitted_at)+'</div>'
    +(String(r.remarks||'').trim()?'<div class="dk-fbk">Remarks</div>'+dkFbClamp(String(r.remarks).trim()):'')
    +r.comments.map(c=>'<div class="dk-fbc"><div class="dk-fbs">'+dkD(c.created_at)+'</div>'+dkFbClamp(c.body)+'</div>').join('')+'</div>';
  dkBody('<a class="dk-fbb" href="#/desk/sysfb"><i class="fa-solid fa-chevron-left"></i> Systems Feedbacks</a>'
    +'<div class="dk-c"><div class="dk-fbh"><b style="font-size:16px">'+esc(i.title)+'</b><span style="color:'+dkFbCol(x.avg)+'">'+dkFbAvg(x.avg)+'</span></div>'
      +'<div class="dk-fbs"><span class="dk-tag '+(i.kind==='Bug Fixed'?'r':'g')+'">'+(i.kind==='Bug Fixed'?'Bug':'Feature')+'</span> '+esc(x.mod)+(i.is_active?'':' · Archived')+'</div>'
      +'<div class="dk-g" style="margin-top:10px"><div class="dk-m"><small>Made by</small><b style="font-size:14px">'+esc(dkFbExec(i.executed_by)||dkDash)+'</b></div><div class="dk-m"><small>Date</small><b style="font-size:14px">'+dkD(i.created_at)+'</b></div>'
      +'<div class="dk-m"><small>Ratings</small><b style="font-size:14px">'+x.rs.length+'</b></div><div class="dk-m"><small>Average</small><b style="font-size:14px;color:'+dkFbCol(x.avg)+'">'+dkFbAvg(x.avg)+'</b></div></div>'
      +(String(i.description||'').trim()?'<div style="margin-top:10px">'+dkFbClamp(String(i.description).trim())+'</div>':'')+'</div>'
    +'<div class="dk-st">Feedback given</div>'+x.rs.map(rate).join(''));
  dkFbClampCheck();
}

/* ================================================================== 11. EXCEPTION REPORT
   (9 Dec 2026, Ayush: "a new Report named Exception Report which is the Transcription Dashboard ... where the user can properly
   see the Dashboard"). The Transcription page's Dashboard tab (34-crm-snapshot-qa.js, trcDash*) laid out for the phone: the same
   fetches and the same counting (trcDashCount runs trcApply with one filter set, so every number matches the list it opens), only
   drawn in Desk cards. Date range, personnel and business unit are the Dashboard's own (TRC_F, kept in this tab's session).
   An overview only: no number opens Transcription. */
async function dkExcLoad(force){
  if(force){ trcLeadCacheClearAll(); TRC_LO_MAP=null; TRC_LO_RANGE=null; TRC_SB_MAP=null; TRC_SB_RANGE=null;
    await Promise.all([trcFetch(true),trcKpiFastFetch(true)]); }
  // launch-offer and spot-booking verdicts need only the date range, so they load alongside the calls, not after them
  const side=Promise.all([trcEnsureLaunchOffer(force),trcEnsureSpotBooking(force)]);
  if(!force) await trcFetchBoth();
  if(!trcDashFast()) await trcEnsureFullEnrichment(); else await trcEnsureQaFieldsMerged();
  await side;
  trcSaveFilterState();
}
/* 9 Dec 2026 (Ayush): opens on the last 7 days ending yesterday (on 9 Dec: 2 - 8 Dec).
   Set once per Desk visit; a range picked after that stays while the app is open. */
// changed the same day (Ayush): "just Last 7 days no gap" - the 7 days ending yesterday (on 9 Dec: 2 - 8 Dec)
function dkExcDefault(){ const to=trcAddDays(dkToday(),-1); return {from:trcAddDays(to,-6),to:to}; }
async function dkExc(){
  if(!DK.excInit){ DK.excInit=true; const d=dkExcDefault(); TRC_F.from=d.from; TRC_F.to=d.to; }
  const seq=DK.seq; await dkExcLoad(!!DK.excForce); DK.excForce=false; if(dkStale(seq)) return;
  const F=TRC_F, fast=trcDashFast(), all=trcDashCount(null,null), one=(k,v)=>trcDashCount(k,v);
  const tr=fast?{calls:fast.transcribed,leads:fast.completed_leads}:one('proc','completed');
  const ma=fast?{calls:fast.status_match,leads:fast.status_match_leads}:one('match','MATCH');
  const mm=fast?{calls:fast.status_mismatch,leads:fast.status_mismatch_leads}:one('match','MISMATCH');
  const el=fast?{calls:fast.eligible,leads:fast.eligible_leads}:all;
  // an overview only (9 Dec 2026, Ayush: "the buttons won't click at all ... I want the Overview") - nothing opens Transcription
  const top=(l,n,k,v,c)=>'<div class="dk-xt"><small>'+l+'</small><b'+(c?' style="color:'+c+'"':'')+'>'+dkN(n.calls)+'</b><em>'+dkN(n.leads)+' lead'+(n.leads===1?'':'s')+'</em></div>';
  const tile=(k,v,c,l)=>{ const n=one(k,v), on=n.calls>0;
    return '<div class="dk-xn'+(on?'':' off')+'"><small style="color:'+c+'">'+esc(l)+'</small><b>'+n.calls+'</b><em>call'+(n.calls===1?'':'s')+' · '+n.leads+' lead'+(n.leads===1?'':'s')+'</em></div>'; };
  const card=c=>'<div class="dk-c"><div class="dk-xh"><i class="fa-solid '+c.icon+'"></i>'+esc(c.label)+'</div>'+(c.note?'<div class="dk-xs">'+esc(c.note)+'</div>':'')
    +'<div class="dk-xg">'+c.vals.map(v=>tile(c.key,v[0],v[2],v[1])).join('')+'</div></div>';
  const opt=(v,t,cur)=>'<option value="'+esc(v)+'"'+(cur===v?' selected':'')+'>'+esc(t)+'</option>';
  const pers=trcPersonnelOptionsList(TRC_ROWS);
  const bus=[...new Set((TRC_ROWS||[]).map(r=>r.business_unit_name).filter(k=>k&&!/^durbaar banquet/i.test(k)))].sort(dkBy(x=>x));
  const y=traYesterday(), rng=F.from===F.to?dkD(F.from):dkD(F.from)+' – '+dkD(F.to);
  // 9 Dec 2026 (Ayush): only the date range - no Go, no Yesterday / Last 7 days / Refresh; a picked date applies at once
  const pick='onchange="dkExcRange($(\'dkxFrom\').value,$(\'dkxTo\').value)"';
  dkBody('<div class="dk-fr"><input class="dk-sel" type="date" id="dkxFrom" value="'+esc(F.from||'')+'" '+pick+'><input class="dk-sel" type="date" id="dkxTo" value="'+esc(F.to||'')+'" '+pick+'></div>'
    +'<div class="dk-fr" style="margin-top:0"><select class="dk-sel" onchange="dkExcSet(\'personnel\',this.value)">'+opt('all','All personnel',F.personnel)+pers.map(p=>opt(p.email,p.name,F.personnel)).join('')+'</select>'
      +'<select class="dk-sel" onchange="dkExcSet(\'bu\',this.value)">'+opt('all','All projects',F.bu)+bus.map(b=>opt(b,b,F.bu)).join('')+'</select></div>'
    +'<div class="dk-c hi"><div class="dk-xr">'+esc(rng)+' · '+dkN(el.leads)+' leads</div><div class="dk-xq">'
      +top('Eligible',el,'','',null)+top('Transcribed',tr,'proc','completed','#86efac')+top('CRM match',ma,'match','MATCH','#86efac')+top('CRM status mismatch',mm,'match','MISMATCH','#fca5a5')+'</div></div>'
    +'<div class="dk-st">Call quality checks · calls the QA did not pass</div>'+TRC_DASH_CHECKS.map(card).join('')
    +'<div class="dk-st">Exceptional cases</div>'+TRC_DASH_SPECIAL.map(card).join(''));
}
window.dkExcRange=function(f,t){ if(!f&&!t){ const d=dkExcDefault(); f=d.from; t=d.to; } if(f&&t&&f>t){ const x=f; f=t; t=x; } TRC_F.from=f||t; TRC_F.to=t||f; dkOpen('exc',true); };
window.dkExcSet=function(k,v){ TRC_F[k]=v; dkOpen('exc',true); };
