// Generates the interactive portfolio (artifact page) and the print document (for the PDF) from content.mjs.
// Run: node build-portfolio.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as C from "./content.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const GROUPS = {
  systems: { tab: "Systems", noun: "system", list: C.SYSTEMS, head: "Ten systems, one connected platform", lead: "Each one replaced a spreadsheet, a chat thread or a manual routine. They share one database, so a booking, a payment and a reminder all tell the same story. Open any card for the full detail." },
  web: { tab: "Web & Software", noun: "build", list: C.WEB, head: "Websites, landing pages and software", lead: "I have built many websites, landing pages and software products. These six show the techniques and the unique tech I like to use. Open any card for the full detail." },
  ai: { tab: "AI & Automation", noun: "area", list: C.AI, head: "Work that runs while I sleep", lead: "I automate the repeating parts of a business and use AI where it saves real hours. Open any card for the full detail." },
};

/* ---------- shared bits ---------- */
const chips = (arr) => `<div class="chips">${arr.map((c) => `<span class="chip">${esc(c)}</span>`).join("")}</div>`;
const flow = (arr) => `<div class="flow">${arr.map((s, i) => `${i ? "<i>&rarr;</i>" : ""}<span>${esc(s)}</span>`).join("")}</div>`;

/* ================= INTERACTIVE PAGE ================= */
const NAV = [
  ["home", "Home"], ["systems", "Systems"], ["web", "Web & Software"], ["ai", "AI & Automation"],
  ["process", "How I work"], ["tools", "Tools"], ["contact", "Contact"],
];

function card(item, grp) {
  return `<a class="card" href="#${item.id}"><span class="tag">${esc(item.cat)}</span><h3>${esc(item.title)}</h3><p>${esc(item.summary)}</p><span class="more">Read the full detail &rarr;</span></a>`;
}

function listPage(key) {
  const g = GROUPS[key];
  return `<section class="page" id="p-${key}" data-page="${key}">
  <div class="head"><span class="tag">${esc(g.tab)}</span><h1 class="h1s">${esc(g.head)}</h1><p>${esc(g.lead)}</p></div>
  <div class="grid2">${g.list.map((it) => card(it, key)).join("")}</div>
</section>`;
}

function detailPage(item, key, idx) {
  const g = GROUPS[key];
  const prev = g.list[idx - 1], next = g.list[idx + 1];
  const nav = (it, dir) => it
    ? `<a class="card nav" href="#${it.id}"><span class="tag">${dir === "p" ? "&larr; Previous" : "Next &rarr;"}</span><h3>${esc(it.title)}</h3></a>`
    : `<a class="card nav" href="#${key}"><span class="tag">${dir === "p" ? "&larr; Back" : "Back &rarr;"}</span><h3>All ${esc(g.tab.toLowerCase())}</h3></a>`;
  return `<section class="page detail" id="p-${item.id}" data-page="${item.id}" data-tab="${key}">
  <a class="back" href="#${key}">&larr; All ${esc(g.tab.toLowerCase())}</a>
  <header class="dhead"><span class="tag">${esc(item.cat)}</span><h1 class="h1s">${esc(item.title)}</h1><p class="dlead">${esc(item.lead)}</p>${chips(item.tools)}</header>
  <div class="dsec"><span class="tag lab">The problem</span><p>${esc(item.problem)}</p></div>
  <div class="dsec"><span class="tag lab">What I built</span><div class="grid2">${item.built.map(([h, p]) => `<div class="feat"><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`).join("")}</div></div>
  <div class="dsec"><span class="tag lab">How it works</span>${flow(item.flow)}</div>
  <div class="twocol"><div class="dsec"><span class="tag lab">Step by step</span><ol class="how">${item.how.map((h) => `<li>${esc(h)}</li>`).join("")}</ol></div>
  <div class="dsec"><span class="tag lab">Safeguards and checks</span><ul class="safe">${item.safeguards.map((h) => `<li>${esc(h)}</li>`).join("")}</ul></div></div>
  <div class="outcome"><span class="tag lab">What changed</span><p>${esc(item.outcome)}</p></div>
  <div class="grid2 navrow">${nav(prev, "p")}${nav(next, "n")}</div>
</section>`;
}

function processPage() {
  return `<section class="page" id="p-process" data-page="process">
  <div class="head"><span class="tag">How I work</span><h1 class="h1s">A small first version, then six steps of keeping it right</h1><p>The same six steps apply to a booking system and to a landing page. Each step has a clear output, so you always know where the project stands.</p></div>
  <div class="grid2">${C.PROCESS.map(([h, p, bullets], i) => `<div class="card step"><span class="num">${i + 1}</span><h3>${esc(h)}</h3><p>${esc(p)}</p><ul class="mini">${bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul></div>`).join("")}</div>
</section>`;
}

function toolsPage() {
  return `<section class="page" id="p-tools" data-page="tools">
  <div class="head"><span class="tag">Tools</span><h1 class="h1s">The tools and techniques I work with</h1><p>These are the tools behind the systems on the other pages, grouped by what they do.</p></div>
  <div class="grid2">${C.TOOLS.map(([h, list]) => `<div class="card"><h3>${esc(h)}</h3>${chips(list)}</div>`).join("")}</div>
</section>`;
}

function contactPage() {
  const k = C.CONTACT;
  const rows = (arr) => arr.map(([a, b]) => `<div class="card kv"><span class="tag">${esc(a)}</span><span class="ph">${esc(b)}</span></div>`).join("");
  return `<section class="page" id="p-contact" data-page="contact">
  <div class="contactbox"><span class="tag inv">Contact</span><h1 class="h1s">Let us build the system your team keeps wishing it had.</h1><p>${esc(k.intro)}</p><div class="sig">${esc(C.OWNER)}</div></div>
  <div class="dsec"><span class="tag lab">Ways to reach me</span><div class="grid2">${rows(k.channels)}</div></div>
  <div class="dsec"><span class="tag lab">Working details</span><div class="grid2">${rows(k.working)}</div></div>
  <div class="dsec"><span class="tag lab">What I can help with</span><div class="grid2">${k.services.map(([h, p]) => `<div class="feat"><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`).join("")}</div></div>
  <div class="dsec"><span class="tag lab">How to start</span><div class="steps3">${k.start.map(([h, p], i) => `<div class="s3"><span class="num">${i + 1}</span><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`).join("")}</div></div>
  <div class="dsec"><span class="tag lab">What to put in your brief</span><div class="grid2">${k.brief.map((b) => `<div class="feat brief"><p>${esc(b)}</p></div>`).join("")}</div></div>
</section>`;
}

function homePage() {
  const cards = [
    ["Systems", "Ten connected business systems, from bookings to legal to marketing.", "#systems"],
    ["Web & Software", "Websites, Lenis smooth-scroll pages, a 3D tour and the software behind them.", "#web"],
    ["AI & Automation", "Unattended reports, Claude workflows, image, document and video generation, and a presentation.", "#ai"],
    ["How I work", "A thin first version, then six steps of testing, going live and improving.", "#process"],
    ["Tools", "Everything I use, grouped by what it does.", "#tools"],
    ["Contact", "How to reach me, what I can help with and how a project starts.", "#contact"],
  ];
  return `<section class="page" id="p-home" data-page="home">
  <div class="hero">
    <div class="lead">
      <div class="pill tag"><i></i>Open to freelance work</div>
      <h1>${esc(C.TAGLINE)}</h1>
      <p class="sub">${esc(C.INTRO)}</p>
      <div class="btns"><a class="btn pri" href="#systems">See the systems</a><a class="btn" href="#contact">Get in touch</a></div>
    </div>
    <svg class="map" viewBox="0 0 520 420" role="img" aria-label="Diagram of business systems connected to one shared database">
      <g><line x1="260" y1="210" x2="96" y2="64"/><line x1="260" y1="210" x2="260" y2="40"/><line x1="260" y1="210" x2="424" y2="64"/><line x1="260" y1="210" x2="470" y2="210"/><line x1="260" y1="210" x2="424" y2="356"/><line x1="260" y1="210" x2="260" y2="380"/><line x1="260" y1="210" x2="96" y2="356"/><line x1="260" y1="210" x2="50" y2="210"/></g>
      <g class="node">
        <rect x="44" y="46" width="104" height="36" rx="10"/><text x="96" y="69" text-anchor="middle">Bookings</text>
        <rect x="208" y="22" width="104" height="36" rx="10"/><text x="260" y="45" text-anchor="middle">Reminders</text>
        <rect x="372" y="46" width="104" height="36" rx="10"/><text x="424" y="69" text-anchor="middle">Invoices</text>
        <rect x="418" y="192" width="92" height="36" rx="10"/><text x="464" y="215" text-anchor="middle">Legal</text>
        <rect x="372" y="338" width="104" height="36" rx="10"/><text x="424" y="361" text-anchor="middle">Ads data</text>
        <rect x="208" y="362" width="104" height="36" rx="10"/><text x="260" y="385" text-anchor="middle">Tasks</text>
        <rect x="44" y="338" width="104" height="36" rx="10"/><text x="96" y="361" text-anchor="middle">HR</text>
        <rect x="10" y="192" width="92" height="36" rx="10"/><text x="56" y="215" text-anchor="middle">Partners</text>
      </g>
      <g class="core"><circle cx="260" cy="210" r="46"/><text x="260" y="206" text-anchor="middle">One shared</text><text x="260" y="222" text-anchor="middle">database</text></g>
    </svg>
  </div>
  <div class="facts">${C.FACTS.map(([b, s]) => `<div class="fact"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join("")}</div>
  <div class="head" style="margin-top:44px"><span class="tag">Explore</span><h2>Open a page, then open any card for the full detail</h2></div>
  <div class="grid2">${cards.map(([h, p, href], i) => `<a class="card" href="${href}"><span class="tag">Page ${i + 1}</span><h3>${esc(h)}</h3><p>${esc(p)}</p><span class="more">Open &rarr;</span></a>`).join("")}</div>
</section>`;
}

const ROUTES = ["home", "systems", "web", "ai", "process", "tools", "contact"];
const DETAIL = [];
for (const key of Object.keys(GROUPS)) GROUPS[key].list.forEach((it, i) => DETAIL.push([it, key, i]));
const DETAIL_IDS = DETAIL.map(([it]) => it.id);

const CSS = `
/* Layout concept: blueprint-paper system language. Every card grid is exactly two columns at every width so rows never leave empty space; each card opens a full-detail page. */
:root{
  --bg:#EDF1F6; --surface:#FFFFFF; --ink:#0D1B2A; --muted:#55657A; --line:#D5DDE8;
  --accent:#2B4DFF; --on-accent:#FFFFFF; --accent-soft:#E3E8FF; --go:#12A150; --grid:rgba(13,27,42,.06);
  --f-display:"Bricolage Grotesque","Segoe UI",system-ui,sans-serif;
  --f-body:"Inter","Segoe UI",system-ui,sans-serif;
  --f-mono:"JetBrains Mono",ui-monospace,Consolas,monospace;
}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){
  --bg:#0B1320; --surface:#111C2E; --ink:#E8EEF7; --muted:#9BAABF; --line:#22314A;
  --accent:#8CA3FF; --on-accent:#0B1320; --accent-soft:#1A2748; --go:#3DD68C; --grid:rgba(232,238,247,.06); color-scheme:dark}}
:root[data-theme="dark"]{
  --bg:#0B1320; --surface:#111C2E; --ink:#E8EEF7; --muted:#9BAABF; --line:#22314A;
  --accent:#8CA3FF; --on-accent:#0B1320; --accent-soft:#1A2748; --go:#3DD68C; --grid:rgba(232,238,247,.06); color-scheme:dark}

*{box-sizing:border-box}
body{background:var(--bg);color:var(--ink);font-family:var(--f-body);font-size:16px;line-height:1.6;
  padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
body::before{content:"";position:fixed;inset:0 0 auto;height:env(safe-area-inset-top,0px);z-index:10;background:var(--bg)}
.wrap{max-width:1120px;margin:0 auto}
a{color:inherit}
h1,h2,h3{font-family:var(--f-display);line-height:1.1;margin:0;text-wrap:balance;letter-spacing:-.01em;overflow-wrap:anywhere}
h1{font-size:clamp(2.1rem,5.6vw,3.8rem);font-weight:800}
.h1s{font-size:clamp(1.7rem,4.6vw,3rem);font-weight:800}
h2{font-size:clamp(1.5rem,3.4vw,2.2rem);font-weight:800}
h3{font-size:clamp(.95rem,2.3vw,1.15rem);font-weight:600}
p{margin:0}
.tag{font-family:var(--f-mono);font-size:.7rem;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
:focus-visible{outline:2px solid var(--accent);outline-offset:3px;border-radius:6px}

.top{position:sticky;top:env(safe-area-inset-top,0px);z-index:9;background:var(--bg);border-bottom:1px solid var(--line);margin-inline:calc(-1 * max(16px,env(safe-area-inset-left,0px)));padding-inline:max(16px,env(safe-area-inset-left,0px))}
.bar{max-width:1120px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:16px;padding-block:12px}
.logo{font:800 1.1rem var(--f-display);text-decoration:none;white-space:nowrap}
.logo span{color:var(--accent)}
.tabs{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;min-width:0}
.tabs::-webkit-scrollbar{display:none}
.tabs a{font-size:.9rem;font-weight:500;text-decoration:none;padding:7px 13px;border-radius:999px;color:var(--muted);white-space:nowrap}
.tabs a:hover{background:var(--accent-soft);color:var(--ink)}
.tabs a[aria-current="page"]{background:var(--accent);color:var(--on-accent)}

.page{display:none;padding-block:clamp(24px,5vw,52px) 24px}
.page.on{display:block}
.head{display:flex;flex-direction:column;gap:10px;margin-bottom:26px;max-width:66ch}
.head p{color:var(--muted)}
.btns{display:flex;gap:10px;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;gap:8px;font:600 .95rem var(--f-body);text-decoration:none;padding:12px 20px;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:var(--ink)}
.btn.pri{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.btn:hover{transform:translateY(-1px)}

.hero{border:1px solid var(--line);border-radius:22px;background:
  linear-gradient(var(--grid) 1px,transparent 1px) 0 0/28px 28px,linear-gradient(90deg,var(--grid) 1px,transparent 1px) 0 0/28px 28px,var(--surface);
  display:grid;grid-template-columns:1.05fr .95fr;gap:24px;padding:clamp(20px,5vw,56px);align-items:center;overflow:hidden}
.hero .lead{display:flex;flex-direction:column;gap:20px;min-width:0}
.hero p.sub{font-size:1.05rem;color:var(--muted);max-width:54ch}
.pill{display:inline-flex;align-items:center;gap:8px;width:max-content;max-width:100%;border:1px solid var(--line);background:var(--bg);border-radius:999px;padding:6px 12px}
.pill i{width:8px;height:8px;border-radius:50%;background:var(--go);flex:none}
.map{width:100%;height:auto;max-width:480px;justify-self:center}
.map .node rect{fill:var(--surface);stroke:var(--line)}
.map .node text{fill:var(--ink);font:500 12px var(--f-mono)}
.map .core circle{fill:var(--accent)}
.map .core text{fill:var(--on-accent);font:700 13px var(--f-display)}
.map line{stroke:var(--accent);stroke-width:1.6;stroke-dasharray:4 5;opacity:.75}
@media (prefers-reduced-motion:no-preference){.map line{animation:flow 2.4s linear infinite}}
@keyframes flow{to{stroke-dashoffset:-18}}
.facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(8px,2vw,12px);margin-top:16px}
.fact{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:clamp(12px,2.4vw,18px) clamp(14px,2.4vw,20px)}
.fact b{display:block;font:800 clamp(1.3rem,3.4vw,1.9rem) var(--f-display);color:var(--accent)}
.fact span{color:var(--muted);font-size:clamp(.8rem,2vw,.92rem)}

/* two-column card grid at every width */
.grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(8px,2vw,14px)}
.card{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:clamp(12px,2.4vw,20px);display:flex;flex-direction:column;gap:8px;min-width:0;text-decoration:none;transition:border-color .15s,transform .15s}
a.card:hover{border-color:var(--accent);transform:translateY(-2px)}
.card p{color:var(--muted);font-size:clamp(.8rem,2vw,.95rem)}
.card .more{margin-top:auto;padding-top:6px;font:600 clamp(.75rem,1.9vw,.85rem) var(--f-body);color:var(--accent)}
.card.nav{justify-content:center}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}
.chip{font:500 .7rem var(--f-mono);background:var(--accent-soft);color:var(--ink);border-radius:6px;padding:3px 8px;overflow-wrap:anywhere}
.num{width:32px;height:32px;border-radius:50%;background:var(--accent);color:var(--on-accent);display:inline-grid;place-items:center;font:800 .95rem var(--f-display);flex:none}
.mini{margin:4px 0 0;padding-left:1.1em;color:var(--muted);font-size:clamp(.78rem,1.9vw,.9rem);display:flex;flex-direction:column;gap:3px}

/* detail pages */
.back{display:inline-block;margin-bottom:18px;font:600 .9rem var(--f-body);text-decoration:none;color:var(--accent)}
.back:hover{text-decoration:underline}
.dhead{display:flex;flex-direction:column;gap:12px;margin-bottom:30px;max-width:72ch}
.dlead{font-size:clamp(1rem,2.4vw,1.2rem);color:var(--muted)}
.dsec{display:flex;flex-direction:column;gap:12px;margin-bottom:32px}
.dsec>p{max-width:72ch;color:var(--ink)}
.lab{color:var(--accent);font-weight:500}
.feat{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:clamp(12px,2.4vw,18px);display:flex;flex-direction:column;gap:6px;min-width:0}
.feat p{color:var(--muted);font-size:clamp(.8rem,2vw,.95rem)}
.flow{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.flow span{font:500 .75rem var(--f-mono);border:1px solid var(--line);background:var(--surface);border-radius:8px;padding:5px 10px}
.flow i{font-style:normal;color:var(--accent)}
.how{margin:6px 0 0;padding:0;list-style:none;counter-reset:n;display:flex;flex-direction:column;gap:10px;max-width:72ch}
.how li{counter-increment:n;display:grid;grid-template-columns:32px 1fr;gap:12px;align-items:start;color:var(--ink)}
.how li::before{content:counter(n);width:28px;height:28px;border-radius:50%;background:var(--accent-soft);color:var(--ink);display:grid;place-items:center;font:700 .85rem var(--f-display)}
.safe{margin:0;padding-left:1.2em;display:flex;flex-direction:column;gap:6px;max-width:72ch;color:var(--ink)}
.outcome{background:var(--ink);color:var(--bg);border-radius:18px;padding:clamp(16px,3.4vw,28px);margin-bottom:28px;display:flex;flex-direction:column;gap:8px}
.outcome .lab{color:inherit;opacity:.7}
.outcome p{font-size:clamp(1rem,2.4vw,1.2rem);max-width:64ch}
.navrow{margin-top:8px}
.twocol{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(16px,3vw,36px);align-items:start}
.twocol .how,.twocol .safe{max-width:none}
@media (max-width:760px){.twocol{grid-template-columns:1fr;gap:0}}

.step .num{margin-bottom:2px}
.contactbox{background:var(--ink);color:var(--bg);border-radius:22px;padding:clamp(20px,5vw,52px);display:flex;flex-direction:column;gap:14px;margin-bottom:34px}
.contactbox p{opacity:.85;max-width:56ch}
.contactbox .inv{color:inherit;opacity:.7}
.sig{font:800 1.3rem var(--f-display)}
.kv .ph{font:500 clamp(.72rem,1.9vw,.88rem) var(--f-mono);color:var(--ink);border:1px dashed var(--line);border-radius:8px;padding:8px 10px;background:var(--bg);overflow-wrap:anywhere}
.steps3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(8px,2vw,14px)}
.s3{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:clamp(12px,2.4vw,18px);display:flex;flex-direction:column;gap:6px;min-width:0}
.s3 p{color:var(--muted);font-size:clamp(.78rem,1.9vw,.92rem)}
.brief p{color:var(--ink)}
footer{padding-block:24px 40px;color:var(--muted);font-size:.85rem;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;border-top:1px solid var(--line)}
@media (max-width:860px){.hero{grid-template-columns:1fr}}
@media (max-width:560px){.bar{flex-direction:column;align-items:flex-start;gap:8px}.tabs{width:100%}}
`;

const JS = `
(function(){
  var routes=${JSON.stringify(ROUTES)};
  var details=${JSON.stringify(DETAIL_IDS)};
  var all=routes.concat(details);
  function show(){
    var h=(location.hash||'').replace('#','');
    if(all.indexOf(h)<0) h='home';
    document.querySelectorAll('.page').forEach(function(s){ s.classList.toggle('on', s.getAttribute('data-page')===h); });
    var cur=document.querySelector('.page.on');
    var tab=(cur&&cur.getAttribute('data-tab'))||h;
    document.querySelectorAll('.tabs a').forEach(function(a){
      if(a.getAttribute('data-p')===tab) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current');
    });
    var t=document.querySelector('.tabs a[aria-current]'); if(t&&t.scrollIntoView){ try{ t.scrollIntoView({inline:'center',block:'nearest'}); }catch(e){} }
    window.scrollTo(0,0);
  }
  window.addEventListener('hashchange',show);
  show();
})();
`;

const interactive = `<title>Sriyans Ruia Portfolio</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500&display=swap">
<style>${CSS}</style>
<div class="wrap">
  <div class="top"><div class="bar">
    <a class="logo" href="#home">${esc(C.OWNER)}<span>.</span></a>
    <nav class="tabs" aria-label="Pages">${NAV.map(([k, l]) => `<a href="#${k}" data-p="${k}">${esc(l)}</a>`).join("")}</nav>
  </div></div>
  <main>
${homePage()}
${listPage("systems")}
${listPage("web")}
${listPage("ai")}
${processPage()}
${toolsPage()}
${contactPage()}
${DETAIL.map(([it, key, i]) => detailPage(it, key, i)).join("\n")}
  </main>
  <footer><span>${esc(C.OWNER)}</span><span>${esc(C.ROLE)}. Built with Claude as a coding partner.</span></footer>
</div>
<script>${JS}</script>
`;
fs.writeFileSync(path.join(here, "portfolio-multipage.html"), interactive);

/* ================= PRINT DOCUMENT (for the PDF) ================= */
const PCSS = `
@page{size:A4;margin:13mm 13mm 16mm;@bottom-left{content:"${esc(C.OWNER)} \\00B7 Portfolio";font:8pt "Inter",sans-serif;color:#55657A}@bottom-right{content:counter(page);font:8pt "Inter",sans-serif;color:#55657A}}
@page:first{margin:0;@bottom-left{content:none}@bottom-right{content:none}}
:root{--ink:#0D1B2A;--muted:#55657A;--line:#D5DDE8;--accent:#2B4DFF;--soft:#E3E8FF;--bg:#EDF1F6;
 --fd:"Bricolage Grotesque","Segoe UI",sans-serif;--fb:"Inter","Segoe UI",sans-serif;--fm:"JetBrains Mono",Consolas,monospace}
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font:9pt/1.45 var(--fb);color:var(--ink);background:#fff}
h1,h2,h3{font-family:var(--fd);margin:0;line-height:1.12;letter-spacing:-.01em}
p{margin:0}
.tag{font:7.5pt var(--fm);letter-spacing:.07em;text-transform:uppercase;color:var(--muted)}
.lab{color:var(--accent)}
.chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.chip{font:7.5pt var(--fm);background:var(--soft);border-radius:4px;padding:2px 6px}
.cover{height:297mm;width:210mm;padding:22mm 20mm;background:linear-gradient(#0D1B2A0D 1px,transparent 1px) 0 0/8mm 8mm,linear-gradient(90deg,#0D1B2A0D 1px,transparent 1px) 0 0/8mm 8mm,#EDF1F6;display:flex;flex-direction:column;justify-content:space-between;break-after:page}
.cover .big{font:800 44pt/1.02 var(--fd)}
.cover .big span{color:var(--accent)}
.cover .role{font:600 14pt var(--fd);margin-top:6mm}
.cover .intro{margin-top:8mm;font-size:11.5pt;color:var(--muted);max-width:140mm}
.facts{display:grid;grid-template-columns:repeat(4,1fr);gap:4mm}
.fact{background:#fff;border:1px solid var(--line);border-radius:3mm;padding:4mm}
.fact b{display:block;font:800 15pt var(--fd);color:var(--accent)}
.fact span{font-size:8pt;color:var(--muted)}
.toc{break-after:page}
.toc h1{font-size:26pt;margin-bottom:6mm}
.toc h2{font-size:12pt;margin:6mm 0 2mm;color:var(--accent)}
.toc ol{margin:0;padding:0;list-style:none;columns:2;column-gap:10mm}
.toc li{padding:1.2mm 0;border-bottom:1px solid var(--line);break-inside:avoid;font-size:9.5pt}
.sec{break-before:page}
.sechead{border-left:3px solid var(--accent);padding-left:4mm;margin-bottom:5mm}
.sechead h1{font-size:21pt;margin:2mm 0 2mm}
.sechead .lead{font-size:11pt;color:var(--muted)}
.blk{margin-top:4mm;break-inside:avoid-page}
.blk>.tag{display:block;margin-bottom:2mm}
.blk p{max-width:170mm}
.g2{display:grid;grid-template-columns:1fr 1fr;gap:3mm}
.feat{border:1px solid var(--line);border-radius:2.5mm;padding:2.6mm;break-inside:avoid;background:#fff}
.feat h3{font-size:10pt;margin-bottom:1mm}
.feat p{font-size:8.8pt;color:var(--muted)}
.flow{display:flex;flex-wrap:wrap;gap:2mm;align-items:center;margin-bottom:3mm}
.flow span{font:8pt var(--fm);border:1px solid var(--line);background:var(--bg);border-radius:2mm;padding:1mm 2.4mm}
.flow i{font-style:normal;color:var(--accent)}
ol.how{margin:0;padding-left:5mm}
ol.how li{margin-bottom:1.6mm}
ul.safe,ul.mini{margin:0;padding-left:5mm}
ul.safe li{margin-bottom:1.2mm}
.outcome{background:var(--ink);color:#fff;border-radius:3mm;padding:4mm 5mm;break-inside:avoid}
.g2.top{align-items:stretch;margin-top:4mm}.g2.top .blk{margin:0}.g2.hs{align-items:start;gap:6mm}.g2.hs ol.how{margin:0}
.outcome .tag{color:#fff;opacity:.7}
.outcome p{font-size:10pt;margin-top:1.5mm}
.card{border:1px solid var(--line);border-radius:3mm;padding:3.5mm;break-inside:avoid;background:#fff}
.card h3{font-size:11pt;margin:1mm 0}
.card p{font-size:8.8pt;color:var(--muted)}
.num{display:inline-block;width:6.5mm;height:6.5mm;border-radius:50%;background:var(--accent);color:#fff;text-align:center;font:800 9pt/6.5mm var(--fd);margin-bottom:1.5mm}
.s3{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm}
.kv .ph{display:block;margin-top:1.5mm;font:8.5pt var(--fm);border:1px dashed #9aa7b8;border-radius:1.5mm;padding:1.8mm 2.2mm;background:#f6f8fb}
.contactbox{background:var(--ink);color:#fff;border-radius:4mm;padding:8mm;margin-bottom:4mm}
.contactbox h1{font-size:22pt;margin:2mm 0 3mm}
.contactbox p{opacity:.85}
.contactbox .tag{color:#fff;opacity:.7}
.sig{margin-top:4mm;font:800 14pt var(--fd)}
`;

function pdfDetail(it, key) {
  return `<section class="sec"><div class="sechead"><span class="tag">${esc(GROUPS[key].tab)} &middot; ${esc(it.cat)}</span><h1>${esc(it.title)}</h1><p class="lead">${esc(it.lead)}</p>${chips(it.tools)}</div>
<div class="g2 top"><div class="blk"><span class="tag lab">The problem</span><p>${esc(it.problem)}</p></div>
<div class="outcome"><span class="tag">What changed</span><p>${esc(it.outcome)}</p></div></div>
<div class="blk"><span class="tag lab">What I built</span><div class="g2">${it.built.map(([h, p]) => `<div class="feat"><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`).join("")}</div></div>
<div class="blk"><span class="tag lab">How it works</span>${flow(it.flow)}<div class="g2 hs"><div><span class="tag lab">Step by step</span><ol class="how">${it.how.map((h) => `<li>${esc(h)}</li>`).join("")}</ol></div>
<div><span class="tag lab">Safeguards and checks</span><ul class="safe">${it.safeguards.map((h) => `<li>${esc(h)}</li>`).join("")}</ul></div></div></div></section>`;
}

const kvs = (arr) => arr.map(([a, b]) => `<div class="card kv"><span class="tag">${esc(a)}</span><span class="ph">${esc(b)}</span></div>`).join("");
const doc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(C.OWNER)} Portfolio</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500&display=swap">
<style>${PCSS}</style></head><body>
<section class="cover">
  <div><span class="tag">Portfolio</span></div>
  <div><div class="big">${esc(C.OWNER)}<span>.</span></div><div class="role">${esc(C.ROLE)}</div><p class="intro">${esc(C.TAGLINE)} ${esc(C.INTRO)}</p></div>
  <div class="facts">${C.FACTS.map(([b, s]) => `<div class="fact"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join("")}</div>
</section>
<section class="toc"><h1>Contents</h1>
  ${Object.keys(GROUPS).map((k) => `<h2>${esc(GROUPS[k].tab)}</h2><ol>${GROUPS[k].list.map((it) => `<li>${esc(it.title)}</li>`).join("")}</ol>`).join("")}
  <h2>More</h2><ol><li>How I work</li><li>Tools</li><li>Contact</li></ol>
</section>
${Object.keys(GROUPS).map((k) => GROUPS[k].list.map((it) => pdfDetail(it, k)).join("\n")).join("\n")}
<section class="sec"><div class="sechead"><span class="tag">How I work</span><h1>A small first version, then six steps</h1><p class="lead">Each step has a clear output, so you always know where the project stands.</p></div>
  <div class="g2">${C.PROCESS.map(([h, p, b], i) => `<div class="card"><span class="num">${i + 1}</span><h3>${esc(h)}</h3><p>${esc(p)}</p><ul class="mini">${b.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`).join("")}</div></section>
<section class="sec"><div class="sechead"><span class="tag">Tools</span><h1>Tools and techniques</h1><p class="lead">The tools behind the systems in this document, grouped by what they do.</p></div>
  <div class="g2">${C.TOOLS.map(([h, l]) => `<div class="card"><h3>${esc(h)}</h3>${chips(l)}</div>`).join("")}</div></section>
<section class="sec"><div class="contactbox"><span class="tag">Contact</span><h1>Let us build the system your team keeps wishing it had.</h1><p>${esc(C.CONTACT.intro)}</p><div class="sig">${esc(C.OWNER)}</div></div>
  <div class="blk"><span class="tag lab">Ways to reach me</span><div class="g2">${kvs(C.CONTACT.channels)}</div></div>
  <div class="blk"><span class="tag lab">Working details</span><div class="g2">${kvs(C.CONTACT.working)}</div></div>
  <div class="blk"><span class="tag lab">What I can help with</span><div class="g2">${C.CONTACT.services.map(([h, p]) => `<div class="feat"><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`).join("")}</div></div>
  <div class="blk"><span class="tag lab">How to start</span><div class="s3">${C.CONTACT.start.map(([h, p], i) => `<div class="card"><span class="num">${i + 1}</span><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`).join("")}</div></div>
  <div class="blk"><span class="tag lab">What to put in your brief</span><div class="g2">${C.CONTACT.brief.map((b) => `<div class="feat"><p>${esc(b)}</p></div>`).join("")}</div></div>
</section>
</body></html>`;
fs.writeFileSync(path.join(here, "portfolio-document.html"), doc);
console.log("written", interactive.length, doc.length);
