/* ============================ NAV ============================ */
const NAV=[
  {group:'Feedback',items:[
    {id:'feedback_hub',label:'Feedback Hub',icon:'fa-qrcode'},
  ]},
  {group:'Overview',items:[
    {id:'dashboard',label:'Home / Dashboards',icon:'fa-gauge-high'},
    {id:'tasks',label:'Accountability',icon:'fa-clipboard-check'},
    {id:'scoreboard',label:'Scoreboard',icon:'fa-ranking-star'},
    /* Sits under Overview rather than Operations because it is read by the people who chair the
       meeting, not only by the people doing the work it creates. */
    {id:'weekly_status',label:'JainE-Meetings',icon:'fa-people-group'},
  ]},
  {group:'Sales',items:[
    {id:'gtd',label:'GTD',icon:'fa-brain'},
    {id:'crm',label:'CRM & Sales',icon:'fa-handshake'},
    {id:'postsales',label:'Post Sales',icon:'fa-headset'},
    // Site Visit / Booked customers by PIN code on a map, month by month - src/core/41-lead-map.js
    {id:'lead_map',label:'Lead Map',icon:'fa-map-location-dot'},
    // project information for Pre-Sales and Sales calls (21 Nov 2026, rebuilt 23 Nov) - 60/62-reckoner
    {id:'reckoner',label:'Reckoner',icon:'fa-book-bookmark'},
    // Channel Partner bookings, brokerage, payouts (26 Nov 2026, replaces the Channel Sales Excel tracker) - 63-cp-monitor
    {id:'cp_monitor',label:'CP Monitoring',icon:'fa-handshake-angle'},
  ]},
  {group:'Operations',items:[
    {id:'projects',label:'Projects',icon:'fa-building'},
    {id:'scheduling',label:'Project Scheduling',icon:'fa-diagram-project'},
    {id:'construction',label:'Construction',icon:'fa-helmet-safety'},
    {id:'engineering',label:'Engineering',icon:'fa-compass-drafting'},
    {id:'inventory',label:'Inventory',icon:'fa-boxes-stacked'},
    {id:'procurement',label:'Procurement',icon:'fa-cart-shopping'},
    {id:'maintenance',label:'Assets & Maintenance',icon:'fa-screwdriver-wrench'},
    {id:'inspection',label:'Inspection',icon:'fa-clipboard-list'},
  ]},
  {group:'People',items:[
    {id:'recruitment_new',label:'Recruitment',icon:'fa-user-plus'},
    {id:'hr_new',label:'Human Resources',icon:'fa-users'},
  ]},
  {group:'Governance',items:[
    {id:'finance',label:'Finance',icon:'fa-indian-rupee-sign'},   // was Finance Vault (renamed 23 Dec 2026)
    {id:'accounts',label:'Accounts',icon:'fa-calculator'},
    {id:'legal2',label:'Legal',icon:'fa-scale-balanced'},
    {id:'compliance',label:'Renewals & Compliance',icon:'fa-calendar-check'},
  ]},
  {group:'Growth & Strategy',items:[
    /* Grouped by WHOSE data it is (16 Oct 2026) - see src/core/40-marketing-modules.js. 'campaigns'
       and 'competitors' keep their ids (were Campaign Analytics and Competitor Ads) so the access
       people already hold in adm.users.modules carries over; only the labels changed. Digital
       Metrics no longer has a page: its tabs live in Our Brand and Competitor Data. */
    {id:'campaigns',label:'Campaign Analytics',icon:'fa-bullhorn'},   // named Our Brand 16 Oct - 6 Nov 2026
    {id:'competitors',label:'Competitor Data',icon:'fa-magnifying-glass-chart'},
    {id:'market_watch',label:'Market Watch',icon:'fa-binoculars'},   // rebuilt 17 Nov 2026 (Competitor Launches + Trends) - 44-market-watch.js
    {id:'channel_partners',label:'Channel Partners',icon:'fa-people-arrows'},
    {id:'organic',label:'Posts & Reels',icon:'fa-photo-film'},   // back 6 Nov 2026 - 43-posts-and-reels.js
    {id:'wa_templates',label:'WhatsApp Templates',icon:'fa-comments'},   // 17 Nov 2026 - 53-whatsapp-templates.js
    {id:'transcription',label:'Transcription',icon:'fa-microphone-lines'},
    {id:'scaling',label:'Scaling Up',icon:'fa-arrow-trend-up'},
    {id:'playbook',label:'Playbook',icon:'fa-book-open'},
  ]},
  {group:'Knowledge',items:[
    {id:'documents',label:'Document Library',icon:'fa-folder-open'},
    {id:'video',label:'Video Library',icon:'fa-clapperboard'},
    {id:'reports',label:'Reports',icon:'fa-chart-pie'},
  ]},
  {group:'Stakeholder Portals',items:[
    // Deliberately no 'customer' entry here — customer.html is a real customer-only login
    // (customer-login.html), never reached by clicking through the staff sidebar. Staff manage
    // and preview it from Customer Portal Admin ("View portal" per customer needs no password).
    {id:'custportal_admin',label:'Customer Portal Admin',icon:'fa-address-card'},
    {id:'supplier',label:'Supplier Portal',icon:'fa-truck'},
    {id:'whatsapp',label:'WhatsApp Bot',icon:'fa-comment-dots'},
    {id:'mail',label:"Naren's Mail",icon:'fa-envelope'},
  ]},
  {group:'System',items:[
    {id:'settings',label:'Settings',icon:'fa-gear'},
  ]},
  // Last on purpose. Internet Speed is a thing you go and look at when something feels slow, not
  // something you work in, so it sat oddly as the second group in the sidebar — above Sales,
  // Operations and everything people actually open all day. It keeps its own group rather than
  // being folded into System, so the sidebar still says what it is.
  {group:'IT & Support',items:[
    {id:'network',label:'Internet Speed',icon:'fa-wifi'},
  ]},
];
const LABELS={};const ICONS={};NAV.forEach(g=>g.items.forEach(i=>{LABELS[i.id]=i.label;ICONS[i.id]=i.icon;}));LABELS.security='Control Panel';ICONS.security='fa-sliders';LABELS.daily_checks='Daily Checks';ICONS.daily_checks='fa-list-check';LABELS.usability='Usability';ICONS.usability='fa-chart-simple';LABELS.number_health='Number Health';ICONS.number_health='fa-phone-volume';LABELS.monitoring='Monitoring';ICONS.monitoring='fa-wave-square';LABELS.desk='Desk';ICONS.desk='fa-gauge-high';
const MODLIST=[];NAV.forEach(g=>g.items.forEach(i=>MODLIST.push([i.id,i.label])));
const MODSET=new Set(MODLIST.map(m=>m[0]));
const LEVELS=['Manager','Employee','New','Intern'];
const DEFAULT_MODULES=['dashboard','tasks','projects','settings','network','scheduling'];
/* Modules nobody needs to be granted — they are part of the furniture, and were previously spelled
   out three separate times inside allowedSet() plus once more in pageAllowed(), which is how a new
   one gets added to some of them and not others.

   The Scoreboard is here because it is meant to be seen by everyone: it is a company-wide
   leaderboard, and a leaderboard half the company cannot open is not a leaderboard. This replaces
   the narrower "holding tasks grants scoreboard" rule it shipped with a few commits ago.

   This decides only whether a menu entry is drawn and a page will open. It is not a grant of
   anything else: the figures come from acc.scoreboard(), which is SECURITY DEFINER, reads only
   already-approved task counts, and is unchanged. Customers never reach any of this — pageAllowed()
   sends a customer session to the customer page before it gets here. */
const ALWAYS_ON=['dashboard','settings','network','scoreboard'];
function navIcon(id){return ICONS[id]||'fa-square';}
/* THE PAGES WERE RENAMED AND NOBODY'S PERMISSIONS FOLLOWED.

   Recruitment and Human Resources became recruitment_new and hr_new. The menu is filtered by the
   ids in a person's modules, nothing mapped the old names onto the new ones, and not one of the 84
   accounts carries the new ids - so the two entries were invisible to everybody except the two
   super admins, who bypass the filter. 71 people hold 'recruitment' and 10 hold 'hr', and all of
   them had silently lost pages they used to be able to open.

   Rather than rewrite 71 rows, the old id grants the page it was renamed to. That restores what
   people had before the rename and nothing more.

   THIS GRANTS NO EDITING RIGHTS. modules decides only whether a menu entry is drawn. What anybody
   may change once inside is decided separately and is untouched - recCanWrite() by department,
   app.can_write('hr') by role, recruit.can_manage_tests() by its own list, each re-checked in the
   database on every write. Somebody who could only look before can still only look. */
const MODULE_RENAMES={recruitment:'recruitment_new', hr:'hr_new'};
function expandModules(ss){
  Object.keys(MODULE_RENAMES).forEach(function(oldId){
    if(ss.has(oldId)) ss.add(MODULE_RENAMES[oldId]);
  });
  if(ss.has('custportal_photos')||ss.has('custportal_photo_approver')||ss.has('custportal_photo_backup')) ss.add('custportal_admin');
  if(ss.has('campaigns')) ss.add('wa_templates');   // WhatsApp Templates: everyone with Campaign Analytics (17 Nov 2026)
  if(watTplDept()) ss.add('wa_templates');
  if(ss.has('wa_tpl')) ss.add('wa_templates');   // WhatsApp Templates, Templates tab only, for one person (1 Dec 2026) - see watTplOnly()   // ...and its Templates tab for the whole Sales and Pre Sales departments (27 Nov 2026) - see watTplOnly()
  if(ss.has('competitors_jg')) ss.add('competitors');   // Competitor Data, Jain Group tabs only (18 Nov 2026) - see cdJgOnly()
  if(ss.has('crm_perf')) ss.add('crm');   // CRM & Sales, Performance Report tab only (25 Nov 2026) - see crmPerfOnly()
  if(ss.has('crm_ql')) ss.add('crm');   // CRM & Sales, Qualified Leads tab only (30 Nov 2026) - see crmQlOnly()
  if(ss.has('crm_view')) ss.add('crm');   // CRM & Sales, Performance Report + Monthly Report, view only (17 Dec 2026) - see crmViewOnly()
  if(ss.has('fin_ia')) ss.add('finance');   // Finance > Interest and Aging Report (23 Dec 2026) - see finIa()
  if(ss.has('ps_tat')) ss.add('postsales');   // Post Sales, Agreement TAT Report only (10 Dec 2026) - see psTatOnly()
  if(ss.has('cp_whatsapp')) ss.add('cp_monitor');   // CP Monitoring > WhatsApp Monitoring (4 Dec 2026) - alone it opens only that part, see wamOnly() in 65-wa-monitor.js
  ALWAYS_ON.forEach(function(id){ ss.add(id); });
  return ss;
}
/* 'competitors_jg' = Competitor Data limited to its Jain Group Fb Ads and Jain Group Google Ads tabs (18 Nov 2026). Someone who
   also holds 'competitors' sees all four. */
/* TEMPORARILY (20 Nov 2026, the user: "for Administrator remove the Competitor Facebook and Google data temporarily in Competitor Data"): the Administrator (super admin) sees only the two Jain Group
   tabs, like the Jain Group-only accounts - the Meta Ads and Google Ads Transparency (competitor) tabs are hidden for them. Nothing is deleted; set CD_ADMIN_NO_COMPETITORS to false to bring them back. */
const CD_ADMIN_NO_COMPETITORS=false;
/* 'crm_perf' = CRM & Sales limited to its Performance Report tab (25 Nov 2026, Ayush: "Give Campaign Analytics and
   Performance Report to Riya Dey" - Performance Report only). Someone who also holds 'crm' sees every tab. The database lets
   'crm_perf' type the Spent amounts (acc.crm_perf_spend write policy). */
/* WhatsApp Templates for the Sales and Pre Sales departments (27 Nov 2026, Ayush: "Template Tab will be given access to full Pre Sales
   and Sales Dept"). By department, so new joiners get it too. Someone with only this sees the Templates tab alone; holding
   'campaigns' or 'wa_templates' still gives every tab. */
function watTplDept(){ return typeof fhMyDepts==='function'&&fhMyDepts().some(function(d){ return d==='Sales'||d==='Pre Sales'; }); }
/* 1 Dec 2026 (Ayush: "To Sales and Pre Sales ... only the Templates tab, the others will be disabled"): most of Sales also hold
   Campaign Analytics, which used to give them every tab. Now the department decides: Sales and Pre Sales see Templates alone even with
   'campaigns'. Only a direct 'wa_templates' grant in the Control Panel (or an administrator) still opens every tab. */
function watTplOnly(){ if(state.super) return false; const m=(state.roles&&state.roles.modules)||[]; return (watTplDept()||m.indexOf('wa_tpl')!==-1)&&m.indexOf('wa_templates')===-1; }
/* 'wa_tpl' (1 Dec 2026, Ayush: "Abhisek Shaw will see Templates only") = WhatsApp Templates with only its Templates tab, for someone outside
   Sales / Pre Sales. */
function crmPerfOnly(){ if(state.super) return false; const m=state.roles&&state.roles.modules; return Array.isArray(m)&&m.indexOf('crm_perf')!==-1&&m.indexOf('crm')===-1; }
/* 'crm_ql' = CRM & Sales limited to its Qualified Leads tab (30 Nov 2026, Ayush: "give CRM & Sales Module with only Qualified Leads tab
   to Suchandra Das"). Someone who also holds 'crm' sees every tab; with 'crm_perf' as well, those two tabs. acc.crm_qualified_report
   is readable by every signed-in person, so the database needs nothing more. */
/* 4 Dec 2026: crm_ql also opens the Site Visit Leads tab (Ayush: give both tabs to Shuchandra Das, Gokul Saha, Tanushree Chatterjee). */
/* 'ps_tat' = Post Sales limited to Reports > Agreement TAT Report (10 Dec 2026, Ayush: give auditcaller2 "Post Sales but only
   Agreement TAT will be visible"). Someone who also holds 'postsales' sees everything. The Farvision tables behind the report are
   staff-only in the database, so a ps_tat-only account reads the report through postsales.agreement_tat_rows() instead. */
/* 'fin_ia' = Finance > Interest and Aging Report (23 Dec 2026, Ayush: "give the same report in Finance ... access to me and
   Sridip Chattopadhyay"). The Farvision tables are Post Sales staff only, so a fin_ia account that is not staff reads the
   report through cust.ia_report_data() - see iaLoad() in 70-interest-aging.js. */
function finIa(){ if(state.super) return true; const m=state.roles&&state.roles.modules; return Array.isArray(m)&&m.indexOf('fin_ia')!==-1; }
window.finIa=finIa;
function psTatOnly(){ if(state.super) return false; const m=state.roles&&state.roles.modules; return Array.isArray(m)&&m.indexOf('ps_tat')!==-1&&m.indexOf('postsales')===-1; }
function crmQlOnly(){ if(state.super) return false; const m=state.roles&&state.roles.modules; return Array.isArray(m)&&m.indexOf('crm_ql')!==-1&&m.indexOf('crm')===-1; }
/* 'crm_view' (17 Dec 2026, Ayush: "give view only access to both of them for monthly report and performance report" - Shuchandra Das and
   Tanushree Chatterjee) = CRM & Sales with its Performance Report and Monthly Report tabs, to LOOK at. On its own it opens just those two; held
   beside 'crm_ql' as well, Qualified Leads and Site Visit Leads come with them. Someone who also holds 'crm' sees every tab.
   View only: both reports are read from the database by any signed-in person, and the one thing a Performance Report page can write - the
   Spent amounts - needs 'crm' or 'crm_perf' there (acc.crm_perf_spend_write), which 'crm_view' is not. So no database change was needed. */
function crmViewOnly(){ if(state.super) return false; const m=state.roles&&state.roles.modules; return Array.isArray(m)&&m.indexOf('crm_view')!==-1&&m.indexOf('crm')===-1; }
/* May this person type the Performance Report's Spent amounts? The database says the same (acc.crm_perf_spend_write); this only keeps the buttons away. */
function crmCanType(){ if(state.super) return true; const m=state.roles&&state.roles.modules; return Array.isArray(m)&&(m.indexOf('crm')!==-1||m.indexOf('crm_perf')!==-1); }
function cdJgOnly(){ if(state.super)return CD_ADMIN_NO_COMPETITORS; const m=state.roles&&state.roles.modules; return Array.isArray(m)&&m.indexOf('competitors_jg')!==-1&&m.indexOf('competitors')===-1; }
/* 'custportal_photos' = Customer Portal Admin limited to its Photos & Videos tab. The database
   enforces the same boundary (app.is_custportal_media_editor): such an account can write the four
   photo tables and read project names and a bare flat list, and nothing else in cust.*. */
function cpaPhotosOnly(){ if(state.super)return false; const m=state.roles&&state.roles.modules;
  // A photo approver without Customer Portal Admin of their own gets the same single Photos tab.
  return Array.isArray(m)&&(m.indexOf('custportal_photos')!==-1||((m.indexOf('custportal_photo_approver')!==-1||m.indexOf('custportal_photo_backup')!==-1)&&m.indexOf('custportal_admin')===-1)); }
/* 'custportal_photo_approver' = may publish or reject construction photos and videos (Photos & Videos
   > Review). The database holds the same rule - app.is_photo_approver() in cust.review_media() - and
   also refuses an approver's own uploads; this only decides whether to show the Review screen. */
/* 'custportal_photo_backup' = a backup approver: may do everything an approver does, but the
   database only tells them about photos that have waited more than 2 days (cust.media_daily_digest),
   so they are not woken for what the approver is about to deal with anyway. */
function cpaIsPhotoApprover(){ if(state.super)return true; const m=state.roles&&state.roles.modules; return Array.isArray(m)&&(m.indexOf('custportal_photo_approver')!==-1||m.indexOf('custportal_photo_backup')!==-1); }
function allowedSet(){if(state.super)return null;const m=state.roles&&state.roles.modules;if(m===null||m===undefined)return expandModules(new Set(DEFAULT_MODULES));if(Array.isArray(m)&&m.length)return expandModules(new Set(m));return expandModules(new Set());}
/* Usability sits under Control Panel in Administration, but unlike Control Panel it is NOT
   superadmin-only: the Systems department are the people who actually read it, and they are not
   superadmins. So it is granted the ordinary way — 'usability' in a person's modules — and the
   Administration group appears for anyone holding either of the two. The database enforces the same
   rule inside erp_usability_report(), which is what actually protects the numbers; this only decides
   whether the menu entry is worth drawing. */
function hasUsability(){ if(state.super)return true; const m=state.roles&&state.roles.modules; return Array.isArray(m)&&m.indexOf('usability')!==-1; }
/* WORKFLOW HEALTH, AND NOTHING ELSE ON THAT PAGE.
   Daily Checks arrives with the 'usability' module, and that same module opens the Usability page,
   the daily feature checks and transcription health along with it - so there was no way to hand
   somebody the health of two workflows and none of the rest. This names who gets that narrow view;
   the workflows themselves are not listed here, because the page draws whichever rows the database
   hands back and adm.workflow_health_scope decides what those are. Same arrangement as
   FEEDBACK_HUB_PEOPLE below: this only decides whether the page is offered at all, and the table is
   what actually keeps the other workflows' figures out of reach. Keep the two in step. */
const WORKFLOW_HEALTH_ONLY=['mgr.hr@thejaingroup.com'];
function wfHealthOnly(){ return !hasUsability() && WORKFLOW_HEALTH_ONLY.indexOf(String(state.email||'').trim().toLowerCase())!==-1; }
/* FEEDBACK HUB IS FOR THREE PEOPLE, BY NAME.

   Not "granted the ordinary way" like every other module, and deliberately not open to every
   superadmin either: the instruction was the Administrator and Shuchandra Das (and, from 26 Oct
   2026, Prerna Gupta - businessanalyst@), and there is a
   second superadmin account (system1@) that would otherwise pick it up silently. So the test
   runs BEFORE the state.super shortcut in pageAllowed, and the list is one constant here
   rather than a condition spread across the two places that ask.

   To change who can see it, add an address to this list - nothing else needs touching. */
/* 2026-11-03: Prerna Gupta (businessanalyst@) taken off again - she is in Systems, and Systems people do not get
   the QR forms (only System Feedbacks); the Administrator is the one exception.
   2026-11-06: put back on the user's own request, so Design and Records show again beside System Feedbacks. */
const FEEDBACK_HUB_PEOPLE=['ayushruia1@gmail.com','mgr.hr@thejaingroup.com','businessanalyst@thejaingroup.com'];
/* 2026-11-03: SYSTEM FEEDBACKS. A second kind of feedback inside the same page, with its own people:
   the Systems department (department "Systems" in acc.user_profile) posts what it built or fixed, and
   Sales and Pre Sales rate it. The QR forms above stay with FEEDBACK_HUB_PEOPLE; Systems people do not
   get them unless they are on that list, and Suchandra Das (on the list, not Systems) does not get
   System Feedbacks. The Administrator gets both. feedback.is_systems() / feedback.is_system_rater()
   hold the same rule in the database, which is what actually protects the ratings. */
const FEEDBACK_HUB_ADMIN='ayushruia1@gmail.com';
/* People outside Sales / Pre Sales who rate System Feedbacks anyway (Give Feedback only - not the Systems
   side, not the QR forms).
   2026-11-03: Manash Choudhury (digitalmarketing@), TEMPORARILY, on the Administrator's word - take him
   off again when asked. Keep this list and the one in feedback.is_system_rater() the same people.
   2026-12-19: the database list (feedback.is_system_rater / item_for_me) had been given Sourish Podder
   (channelsales@), Avishek Das (sm.sales4@) and Sandip Das (marketing@) - all CP Sales / Marketing, so not "Sales"
   to the department check below - but this list had not, so the page hid Feedback from them although the
   database would have let them in. The page and the database now name the same four people. */
const SYSTEM_FEEDBACK_EXTRA=['digitalmarketing@thejaingroup.com','sm.sales4@thejaingroup.com','channelsales@thejaingroup.com','marketing@thejaingroup.com'];
// the profile's departments, else the JainE user record's (25 Nov 2026: jaingroupcaller11 has no profile row)
function fhMyDepts(){ let d=state.profile&&state.profile.department; if(!d||(Array.isArray(d)&&!d.length)) d=state.roles&&state.roles.department; return Array.isArray(d)?d:(d?[d]:[]); }
function fhMe(){ return String(state.email||'').trim().toLowerCase(); }
function fhCanQrForms(){ return FEEDBACK_HUB_PEOPLE.indexOf(fhMe())!==-1; }
function fhIsSystems(){ return fhMe()===FEEDBACK_HUB_ADMIN||fhMyDepts().indexOf('Systems')!==-1; }
// Systems people (the Administrator included) post and read System Feedbacks; they never rate them -
// not even system.admin@, who is also listed under Sales and Pre Sales.
// 25 Nov 2026: Post Sales rate too - only the feedbacks addressed to Post Sales (the database decides: feedback.item_for_me)
// 4 Dec 2026: Accounts rate the feedbacks addressed to Accounts, and anyone on a JainE-Meetings meeting (state.wsParticipant,
// or someone who can run meetings) rates the JainE-Meetings one - the database again decides which feedbacks each person gets.
function fhIsRater(){ if(fhIsSystems()) return false; return SYSTEM_FEEDBACK_EXTRA.indexOf(fhMe())!==-1||fhMyDepts().some(function(d){ return d==='Sales'||d==='Pre Sales'||d==='Post Sales'||d==='Accounts'; })||state.wsParticipant===true||canEditWeeklyStatus(); }
/* ACCOUNTS FILL THE FORMS IN; THEY DO NOT BUILD THEM (18 Nov 2026).
   The whole Accounts department, by department rather than by name - there are eight of them and
   the list would go stale the first time somebody joined. They get the forms and the answers given:
   enough to open any form and submit it, and to read what came back. Designing - editing a form,
   closing it, deleting it - stays with FEEDBACK_HUB_PEOPLE above.
   The answers people gave are NOT theirs: six of the seven forms carry the respondent's name and
   phone, so reading the records stays with the three as well.
   feedback.can_design_forms() and feedback.can_use_forms() hold the same rules in the database, and
   those are what actually enforce them; this only decides what the page offers. */
function fhCanFillForms(){ return fhMyDepts().indexOf('Accounts')!==-1; }
function fhCanSeeForms(){ return fhCanQrForms()||fhCanFillForms(); }
function canFeedbackHub(){
  if(state.isCustomer||state.impersonating) return false;
  return fhCanSeeForms()||fhIsSystems()||fhIsRater();
}
/* INVENTORY (PURCHASE & STORES) IS FOR THREE PEOPLE, BY NAME, WHILE IT IS BEING BUILT AND REVIEWED.

   Same arrangement as the Feedback Hub above: not granted through modules, and not open to every
   superadmin either, so the test runs BEFORE the state.super shortcut in pageAllowed. The three are
   the module's own administrators (Administrator, Prerna, Vivky) - the same people listed in
   purchase.module_admins.

   This decides only whether the menu entry is drawn and the page opens. It is not a database rule:
   the purchase tables stay readable by signed-in staff through the API, and what anybody may change is
   enforced by the database separately (roles, approvers and module administrators in the purchase schema).

   To open it up later, delete this block, the two checks for 'inventory' below, and let it be granted
   through modules like any other page. To add someone for now, add an address here. */
/* 2026-10-06: the Systems team (department "Systems" in adm.users) was added to the three administrators, and made
   Purchase administrators too: system.admin@ (Ayush Ruia's other login), system1@, system2.thejaingroup@,
   system6thejaingroup@, ai@. Keep this list and purchase.module_admins the same people. */
const INVENTORY_PEOPLE=['ayushruia1@gmail.com','businessanalyst@thejaingroup.com','system3.thejaingroup@gmail.com',
  'system.admin@thejaingroup.com','system1@thejaingroup.com','system2.thejaingroup@gmail.com','system6thejaingroup@gmail.com','ai@thejaingroup.com'];
function canInventory(){
  if(state.isCustomer||state.impersonating) return false;
  const me=String(state.email||'').trim().toLowerCase();
  return INVENTORY_PEOPLE.indexOf(me)!==-1;
}
/* ACCOUNTS IS FOR NAMED PEOPLE ONLY, BY NAME.
   Administrator, Prerna and Vicky - the same people who hold the module's own administrator role in
   accounts.access. Same arrangement as Inventory above: the test runs BEFORE the state.super shortcut
   in pageAllowed, so the other super admins do not get the menu entry and cannot open the page.

   This decides only whether the menu entry is drawn and the page opens. It is not a database rule:
   accounts.can_read() still lets any super admin (or anyone granted 'accounts') read the accounts
   tables through the API, and what anybody may post or change is enforced by the database separately
   (accounts.access roles, posted vouchers are immutable).

   2026-11-02: the Systems team (department "Systems" in adm.users) was added as Accountants: system.admin@
   (Ayush Ruia's other login), system1@, system2.thejaingroup@, system6thejaingroup@. Left out on purpose: ai@
   (an automation-looking login) and system5thejaingroup@ (department Marketing). Keep this list and the
   accountant rows in accounts.access the same people.

   To add someone for now, add an address here AND a row in accounts.access.
   To open it up later, delete this block and the two checks for 'accounts' below. */
const ACCOUNTS_PEOPLE=['ayushruia1@gmail.com','businessanalyst@thejaingroup.com','system3.thejaingroup@gmail.com',
  'system.admin@thejaingroup.com','system1@thejaingroup.com','system2.thejaingroup@gmail.com','system6thejaingroup@gmail.com'];
function canAccounts(){
  if(state.isCustomer||state.impersonating) return false;
  const me=String(state.email||'').trim().toLowerCase();
  return ACCOUNTS_PEOPLE.indexOf(me)!==-1;
}
/* WEEKLY STATUS IS FOR PRERNA ALONE, BY NAME.
   Same arrangement as the Feedback Hub and Inventory above: not granted through modules and not
   open to every superadmin, so the test runs BEFORE the state.super shortcut in pageAllowed.
   The database half of this is app.has_module('weekly_status'), which for this one module ignores
   the superadmin bypass and needs the id in the person's own adm.users.modules - so the ops.*
   tables and RPCs refuse anyone else even if they reach the page some other way.
   To add someone: add the address here AND put 'weekly_status' in their adm.users.modules. */
/* 2026-11-09: coordinator.vc@ (Shafat) given the whole tab, on the user's word - start, schedule and edit
   like the first address. His adm.users.modules carries 'weekly_status' as well, which is the database half. */
const WEEKLY_STATUS_PEOPLE=['businessanalyst@thejaingroup.com','coordinator.vc@thejaingroup.com'];
/* 2026-11-09: PEOPLE ON A MEETING CAN READ IT. The list above is who can start, schedule and edit
   (canEditWeeklyStatus); anyone with a login who is on a meeting - picked when it was started or
   scheduled, so people added later are covered - also sees the tab, with only the meetings they are
   on and no way to change anything. The database decides that (ops_ws_is_participant, app.ws_participant);
   this only asks it once and remembers the answer for ten minutes. The write functions still ask
   has_module('weekly_status'), so a participant cannot change anything even by calling them directly. */
/* 2026-11-16: giving someone Weekly Status in the Control Panel (adm.users.modules) now makes them an
   editor straight away - they can start and schedule meetings - with no address to add here. The list
   above stays as well. Which meetings each person sees and may change is decided by the database
   (app.ws_can_see / app.ws_can_edit): the owner all of them; everyone else sees the meetings they were
   in and changes only the ones they started or were made an editor of. */
function canEditWeeklyStatus(){
  if(state.isCustomer||state.impersonating) return false;
  const me=String(state.email||'').trim().toLowerCase();
  const mods=state.roles&&state.roles.modules;
  return WEEKLY_STATUS_PEOPLE.indexOf(me)!==-1||(Array.isArray(mods)&&mods.indexOf('weekly_status')!==-1);
}
function canWeeklyStatus(){
  if(state.isCustomer||state.impersonating) return false;
  return canEditWeeklyStatus()||state.wsParticipant===true;
}
function wsPartKey(){ return 'ws_part_'+String(state.email||'').trim().toLowerCase(); }
function wsPeekParticipant(){
  try{ const c=JSON.parse(localStorage.getItem(wsPartKey())||'null'); if(c&&Date.now()-c.t<600000) state.wsParticipant=!!c.v; }catch(e){}
}
async function wsCheckParticipant(){
  if(state.wsParticipant!==undefined) return state.wsParticipant;
  try{
    const r=await sb.rpc('ops_ws_is_participant');
    if(r.error) return false;
    state.wsParticipant=r.data===true;
    try{ localStorage.setItem(wsPartKey(),JSON.stringify({t:Date.now(),v:state.wsParticipant})); }catch(e){}
  }catch(e){ return false; }
  return state.wsParticipant;
}
// The sidebar was drawn before the answer came back: draw it again, keeping what the first draw set up.
function wsRefreshNav(){
  if(!$('sbNav')) return;
  buildSidebarNav(); setActive(PAGE);
  document.querySelectorAll('.sb-item').forEach(function(a){ a.addEventListener('click',function(){ document.body.classList.remove('nav-open'); }); });
  if(state.super) secPendingBadge();
}
/* LEGAL 2 (5 Nov 2026): the reshaped Legal MIS (10b-legal-mis-pages.js) runs on a page of its own,
   legal2.html, beside the original Legal, for named people only while it is tried out: the
   Administrator, Dhruti Patel (legal@) and Ankita Bhandari (legal5@). Same arrangement as Inventory:
   checked before the state.super shortcut, so other super admins do not get it. Both pages read and
   write the same live cases. To add someone, add an address here. */
/* LEGAL REMOVED, LEGAL 2 FOR EVERYONE WHO HAD LEGAL (17 Nov 2026, Ayush: "remove Legal Module, though Legal 2 will still be
   there" - and Legal 2 for "everyone who has Legal"). The original Legal page is gone; anyone allowed into Legal (their
   'legal' module, or a super admin) now opens Legal 2, plus the three named people above. Every Legal link opens Legal 2. */
const LEGAL2_PEOPLE=['ayushruia1@gmail.com','legal@thejaingroup.com','legal5@thejaingroup.com'];
function canLegal2(){
  if(state.isCustomer||state.impersonating) return false;
  if(LEGAL2_PEOPLE.indexOf(String(state.email||'').trim().toLowerCase())!==-1||pageAllowed('legal')) return true;
  // or granted "Legal 2" in Control Panel (the module list there now shows Legal 2 only)
  const m=state.roles&&state.roles.modules; return Array.isArray(m)&&m.length>0&&expandModules(new Set(m)).has('legal2');
}
// Number Health (23 Dec 2026): super admins, plus the people named here. To add someone, add an address here and in acc.number_health_people.
const NUMBER_HEALTH_PEOPLE=['system6thejaingroup@gmail.com'];
function canNumberHealth(){ return !state.isCustomer&&!state.impersonating&&(!!state.super||NUMBER_HEALTH_PEOPLE.indexOf(String(state.email||'').trim().toLowerCase())!==-1); }
function effectiveNav(){const allow=allowedSet();let groups=NAV.map(g=>({group:g.group,items:g.items.filter(it=>(it.id==='legal2')?canLegal2():(it.id==='feedback_hub')?canFeedbackHub():(it.id==='inventory')?canInventory():(it.id==='accounts')?canAccounts():(it.id==='weekly_status')?canWeeklyStatus():(!allow||allow.has(it.id)))})).filter(g=>g.items.length);
  const admItems=[];
  if(state.super) admItems.push({id:'security',label:'Control Panel',icon:'fa-sliders'});
  if(hasUsability()) admItems.push({id:'usability',label:'Usability',icon:'fa-chart-simple'});
  if(hasUsability()||wfHealthOnly()) admItems.push({id:'daily_checks',label:'Daily Checks',icon:'fa-list-check'});
  // Build Trap (26 Nov 2026): the Administrator only - not other super admins (see 64-build-trap.js)
  // Monitoring (30 Nov 2026) replaced Build Trap - the Administrator (Ayush) only, not the other super admins
  if(canNumberHealth()) admItems.push({id:'number_health',label:'Number Health',icon:'fa-phone-volume'});   // 23 Dec 2026 - 69-number-health.js
  if(typeof canMonitor==='function'&&canMonitor()) admItems.push({id:'monitoring',label:'Monitoring',icon:'fa-wave-square'});
  if(admItems.length) groups=[{group:'Administration',items:admItems}].concat(groups);
  return groups;}
function pageAllowed(id){if(state.isCustomer||state.impersonating)return id==='customer';if(id==='legal2')return canLegal2();if(id==='feedback_hub')return canFeedbackHub();if(id==='inventory')return canInventory();if(id==='accounts')return canAccounts();if(id==='weekly_status')return canWeeklyStatus();if(id==='monitoring')return typeof canMonitor==='function'&&canMonitor();if(id==='desk')return typeof canDesk==='function'&&canDesk();if(id==='number_health')return canNumberHealth();if(state.super)return true;if(id==='security')return false;if(id==='usability')return hasUsability();if(id==='daily_checks')return hasUsability()||wfHealthOnly();if(id==='placeholder'||ALWAYS_ON.includes(id))return true;const m=state.roles&&state.roles.modules;if(m===null||m===undefined)return DEFAULT_MODULES.includes(id);if(Array.isArray(m)&&m.length)return expandModules(new Set(m)).has(id);return false;}

function buildSidebarNav(){
  const nav=$('sbNav');nav.innerHTML='';
  effectiveNav().forEach(g=>{
    nav.appendChild(el('div','sb-group',g.group));
    g.items.forEach(it=>{
      const a=el('a','sb-item','<i class="fa-solid '+it.icon+'"></i> '+it.label);
      // href stays a real URL — Ctrl/Cmd/middle-click still opens a genuine new tab, which should
      // do its own real boot() rather than inherit this tab's SPA state. A plain left-click is
      // intercepted below to swap in place instead, which is what actually removes the reload.
      a.href=fileFor(it.id);a.dataset.id=it.id;
      a.onclick=function(e){
        if(e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
        e.preventDefault();
        navTo(it.id);
      };
      nav.appendChild(a);
    });
  });
}
function renderShell(){
  buildSidebarNav();
  // The logo/"back to home" link is static markup in each .html shell (not built by effectiveNav()
  // above), but it's the exact same kind of cross-module link, so it gets the exact same treatment.
  const brand=document.querySelector('.sb-brand');
  if(brand&&!brand.dataset.spaBound){
    brand.dataset.spaBound='1';
    brand.addEventListener('click',function(e){
      if(e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
      e.preventDefault();
      navTo('dashboard');
    });
  }
  if(state.super)secPendingBadge();
  // profile avatar + dropdown
  const nm=(state.profile&&state.profile.full_name)||(state.roles&&state.roles.full_name)||state.email.split('@')[0];
  $('profileBtn').style.background=colorFor(state.email);
  $('profileBtn').textContent=initials(nm).toUpperCase();
  $('profileDd').innerHTML=
    '<div class="dd-head"><span class="avatar-sm" style="background:'+colorFor(state.email)+'" title="'+esc(state.email)+'">'+esc(initials(nm).toUpperCase())+'</span>'+
    '<div class="dd-head-txt" title="'+esc(state.email)+'"><div class="nm">'+esc(nm)+'</div><div class="em">'+esc(state.email)+'</div></div></div>'+
    '<div class="dd-item" onclick="navTo(\'tasks/profile\')"><i class="fa-regular fa-user"></i> My Profile</div>'+
    '<div class="dd-item" onclick="navTo(\'settings\')"><i class="fa-solid fa-gear"></i> Settings</div>'+
    (state.super?'<div class="dd-item"><i class="fa-solid fa-shield-halved"></i> Super Admin <span class="tag t-purple" style="margin-left:auto">ON</span></div>':'')+
    '<div style="height:1px;background:var(--line-2);margin:6px 0"></div>'+
    '<div class="dd-item" style="color:var(--err)" onclick="doSignOut()"><i class="fa-solid fa-arrow-right-from-bracket"></i> Sign Out</div>';
  $('profileBtn').onclick=e=>{e.stopPropagation();$('notifDd').classList.remove('show');$('profileDd').classList.toggle('show');};
  $('notifBtn').onclick=e=>{e.stopPropagation();$('profileDd').classList.remove('show');toggleNotif();};
  refreshNotifState();
  document.addEventListener('click',()=>{$('profileDd').classList.remove('show');$('notifDd').classList.remove('show');});
  const _gs=$('globalSearch');
  let _gsTimer=null;
  const _gsDrop=document.createElement('div');
  _gsDrop.id='gsDrop';_gsDrop.style.cssText='position:absolute;top:100%;left:0;right:0;background:#fff;border:1px solid var(--line);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.12);z-index:9999;max-height:340px;overflow-y:auto;display:none';
  _gs.parentElement.style.position='relative';_gs.parentElement.appendChild(_gsDrop);
  _gs.addEventListener('keydown',async e=>{
    if(e.key!=='Enter')return;
    const q=e.target.value.trim();_gsDrop.style.display='none';
    if(!q)return;
    // Same exact-id lookup gsLiveSearch does for the dropdown, so pressing Enter before the debounced
    // dropdown appears (or with it dismissed) still lands on the lead instead of a text search for it.
    if(/^\d+$/.test(q)){
      try{
        const route=await trcResolveLeadRoute(q);
        if(route){navTo(route);return;}
        if(PAGE==='transcription'){_gsDrop.innerHTML='<div style="padding:12px 14px;color:var(--slate);font-size:13px;text-align:center">No lead found with ID '+esc(q)+'</div>';_gsDrop.style.display='block';return;}
      }catch(e){}
    }
    navTo('documents/search/'+encodeURIComponent(q));
  });
  /* On the Transcription page the search box doubles as a lead-id jump: a bare number opens that
     lead's detail page as soon as the lookup finds it (no Enter needed), changing the number opens
     the new lead, and clearing the box returns to the default Transcription list. Only a lead
     detail route is left on clear - a tab the user chose themselves is not theirs to be pulled off.
     _gsSeq discards a lookup that finished after the box had already changed again. */
  let _gsSeq=0;
  const _trLeadRoute=()=>/^#\/(lead|auto|r\d+)\/./i.test(location.hash);
  /* Leaving a lead page by any other route (its Back button, the browser's back, a tab) empties the
     box: the id in it described the page that is now gone. */
  window.addEventListener('hashchange',()=>{
    if(PAGE!=='transcription'||_trLeadRoute()||!_gs.value)return;
    clearTimeout(_gsTimer);_gsSeq++;_gs.value='';_gsDrop.style.display='none';
  });
  _gs.addEventListener('input',e=>{
    clearTimeout(_gsTimer);const q=e.target.value.trim();const seq=++_gsSeq;
    if(!q){
      _gsDrop.style.display='none';
      if(PAGE==='transcription'&&_trLeadRoute())navTo('transcription/0');
      return;
    }
    if(PAGE==='transcription'&&/^\d+$/.test(q)){
      _gsTimer=setTimeout(async()=>{
        try{
          const route=await trcResolveLeadRoute(q);
          if(seq!==_gsSeq)return;
          if(route){
            _gsDrop.style.display='none';
            if(location.hash!=='#/'+route.split('/').slice(1).join('/'))navTo(route);
            return;
          }
          _gsDrop.innerHTML='<div style="padding:12px 14px;color:var(--slate);font-size:13px;text-align:center">No lead found with ID '+esc(q)+'</div>';
          _gsDrop.style.display='block';
          return;
        }catch(err){
          if(seq===_gsSeq){_gsDrop.innerHTML='<div style="padding:12px 14px;color:var(--err);font-size:13px;text-align:center">Could not search leads: '+esc((err&&err.message)||String(err))+'</div>';_gsDrop.style.display='block';}
          return;
        }
      },350);
      return;
    }
    _gsTimer=setTimeout(()=>gsLiveSearch(q),250);
  });
  document.addEventListener('click',e=>{if(!_gs.parentElement.contains(e.target))_gsDrop.style.display='none';});
  // hamburger / responsive sidebar
  if(window.innerWidth>1024 && localStorage.getItem('nav_closed')==='1') document.body.classList.add('nav-closed');
  var hb=$('hamburger'); if(hb) hb.onclick=function(e){ e.stopPropagation(); var mobile=window.innerWidth<=1024; document.body.classList.toggle(mobile?'nav-open':'nav-closed'); if(!mobile){ try{ localStorage.setItem('nav_closed', document.body.classList.contains('nav-closed')?'1':'0'); }catch(_){} } };
  var bd=$('sbBackdrop'); if(bd) bd.onclick=function(){ document.body.classList.remove('nav-open'); };
  document.querySelectorAll('.sb-item').forEach(function(a){ a.addEventListener('click',function(){ document.body.classList.remove('nav-open'); }); });
}
async function doSignOut(){ bgForget(); try{ await sb.auth.signOut({scope:'local'}); }catch(e){} try{ Object.keys(localStorage).forEach(function(k){ if(/sb-.*-auth-token/.test(k)||k.indexOf('supabase')>=0) localStorage.removeItem(k); }); }catch(e){} try{ sessionStorage.removeItem(BOOT_CACHE_KEY); }catch(e){} location.replace(LOGIN_PAGE); }
window.doSignOut=doSignOut;

/* Where a typed lead id lives. crm_lead_detail answers every id asked for, so an unknown id still
   comes back as a row with a null lead and no follow-ups - only a lead row or a history counts as
   found. A lead can also exist ONLY as a transcribed call (acc.transcriptions, e.g. the lost-call sync
   saw it before the CRM export did); that call's own page is the best thing to open for it. Returns
   a navTo path, or null when the id is nowhere in Supabase. Throws on a failed query. */
async function trcResolveLeadRoute(q){
  const {data,error}=await sb.schema('acc').rpc('crm_lead_detail',{p_lead_ids:[Number(q)]});
  if(error)throw error;
  const hit=(data||[])[0];
  if(hit&&(hit.lead||(Array.isArray(hit.followups)&&hit.followups.length)))return 'transcription/lead/'+Number(q);
  const {data:tr,error:e2}=await sb.schema('acc').from('transcriptions').select('id').eq('lead_id',Number(q)).is('deleted_at',null).order('created_at',{ascending:false}).limit(1);
  if(e2)throw e2;
  if(tr&&tr.length)return 'transcription/auto/'+tr[0].id;
  return null;
}
// Universal live document search (top nav)
async function gsLiveSearch(q){
  const drop=document.getElementById('gsDrop');if(!drop)return;
  drop.style.display='block';
  drop.innerHTML='<div style="padding:10px 14px;color:var(--slate);font-size:13px">Searching…</div>';
  const ql=q.toLowerCase();
  // A bare number is treated as a lead id lookup rather than a text search: acc.crm_lead_detail takes
  // a bigint id and does an EXACT match, so this is "find this one lead", not "find leads like this".
  // It returns the lead row plus its whole follow-up history (recordings included) in one round trip,
  // the same RPC the Transcription lead page itself uses (see trcLeadFetchByIds) - so a hit here always
  // opens straight into that same detail page, never a partial or reconstructed view of it.
  let leadRow='';
  if(/^\d+$/.test(q)){
    try{
      const {data,error}=await sb.schema('acc').rpc('crm_lead_detail',{p_lead_ids:[Number(q)]});
      if(error)throw error;
      const hit=(data||[])[0];
      if(hit&&hit.lead){
        const lead=hit.lead;
        const followups=Array.isArray(hit.followups)?hit.followups:[];
        const calls=followups.filter(f=>f&&(f.has_recording||f.recording_url)).length;
        const sub='Lead · '+followups.length+' follow-up'+(followups.length===1?'':'s')
          +(calls?' · '+calls+' call recording'+(calls===1?'':'s'):'')
          +(lead.status?' · '+lead.status:'');
        leadRow='<div style="display:flex;align-items:center;gap:10px;padding:9px 14px;cursor:pointer;border-bottom:1px solid var(--line-2);background:#f0fdfa" '
          +'onmousedown="event.preventDefault();navTo(\'transcription/lead/'+esc(String(lead.lead_id))+'\');document.getElementById(\'gsDrop\').style.display=\'none\'">'
          +'<i class="fa-solid fa-user-clock" style="color:#0d9488;width:14px;font-size:13px"></i>'
          +'<div><div style="font-size:13px;font-weight:500">'+esc(lead.lead_name||('Lead '+lead.lead_id))+'</div>'
          +'<div style="font-size:11px;color:var(--slate)">'+esc(sub)+'</div></div></div>';
      }
    }catch(e){}
  }
  // Search documents
  let docs=[];
  try{const {data}=await sb.schema('doc').from('documents').select('id,title,file_name,category,department,storage_path').or('file_name.ilike.%'+q+'%,title.ilike.%'+q+'%,doc_no.ilike.%'+q+'%').limit(6);docs=data||[];}catch(e){}
  // Search JDs
  let jds=[];
  try{const {data}=await sb.schema('recruit').from('job_descriptions').select('id,name,storage_path').limit(6);jds=(data||[]).filter(j=>j.name.toLowerCase().includes(ql));}catch(e){}
  const defJds=(typeof DEFAULT_JDS!=='undefined'?DEFAULT_JDS:[]).filter(j=>j.name.toLowerCase().includes(ql));
  if(!leadRow&&!docs.length&&!jds.length&&!defJds.length){drop.innerHTML='<div style="padding:12px 14px;color:var(--slate);font-size:13px;text-align:center">No results found</div>';return;}
  const row=(icon,name,sub,url)=>`<div style="display:flex;align-items:center;gap:10px;padding:9px 14px;cursor:pointer;border-bottom:1px solid var(--line-2)" onmousedown="event.preventDefault();window.open('${url}','_blank');document.getElementById('gsDrop').style.display='none'">
    <i class="fa-solid ${icon}" style="color:#64748b;width:14px;font-size:13px"></i>
    <div><div style="font-size:13px;font-weight:500">${esc(name)}</div><div style="font-size:11px;color:var(--slate)">${esc(sub)}</div></div>
  </div>`;
  const docRows=docs.map(r=>{const url=r.storage_path?SUPABASE_URL+'/storage/v1/object/public/documents/'+encodeURIComponent(r.storage_path).replace(/%2F/g,'/'):'#';const sub=[r.department,r.category].filter(Boolean).join(' · ')||'Document Library';return row('fa-file',r.title||r.file_name,sub,url);});
  const jdDbRows=jds.map(j=>{const url=j.storage_path?SUPABASE_URL+'/storage/v1/object/public/recruitment/'+encodeURIComponent(j.storage_path).replace(/%2F/g,'/'):'#';return row('fa-file-pdf',j.name,'Job Description · Recruitment',url);});
  const jdDefRows=defJds.map(j=>row('fa-file-pdf',j.name,'Job Description · Recruitment',j.url));
  drop.innerHTML=leadRow+docRows.join('')+jdDbRows.join('')+jdDefRows.join('')+
    `<div style="padding:8px 14px;font-size:12px;color:var(--brand);font-weight:600;cursor:pointer;text-align:center" onmousedown="event.preventDefault();navTo('documents/search/'+encodeURIComponent('${q}'));document.getElementById('gsDrop').style.display='none'">See all results →</div>`;
}

function todayStr(){return new Date().toISOString().slice(0,10);}
function tomorrowStr(){const d=new Date();d.setDate(d.getDate()+1);return d.toISOString().slice(0,10);}
async function fetchNotifTasks(){
  // Urgent window: due today or tomorrow (and anything still overdue).
  // Only for whoever is actually holding the task right now (owner/assignee/member) —
  // NOT the creator/delegator, since delegating it away means it's no longer your responsibility.
  let items=[];
  try{
    const [{data:memRows},{data:dismissedRows}]=await Promise.all([
      sb.schema('acc').from('task_members').select('task_id').eq('email',state.email),
      sb.schema('acc').from('notif_dismissed_tasks').select('task_id').eq('email',state.email)
    ]);
    const memIds=(memRows||[]).map(r=>r.task_id);
    const dismissed=new Set((dismissedRows||[]).map(r=>r.task_id));
    const orParts=['owner.eq.'+state.email,'assigned_to.eq.'+state.email];
    if(memIds.length)orParts.push('id.in.('+memIds.join(',')+')');
    const {data}=await sb.schema('acc').from('tasks').select('id,title,due_date,status,owner,assigned_to,created_by').neq('status','Completed').lte('due_date',tomorrowStr()).or(orParts.join(',')).order('due_date',{ascending:true}).limit(20);
    items=(data||[]).filter(t=>t.due_date&&!dismissed.has(t.id));
  }catch(e){}
  return items;
}
// "Mark all read" for the Due/Urgent bucket — there's no stored read-state for these (they're computed
// live from due_date), so dismissal is tracked per-user in notif_dismissed_tasks instead. Re-appears on
// its own once the due date moves again, since a new due_date effectively makes it a fresh reminder.
window.notifDismissAllDue=async function(){
  const items=await fetchNotifTasks();
  if(!items.length)return;
  let ok=false;
  try{const {error}=await sb.schema('acc').from('notif_dismissed_tasks').upsert(items.map(t=>({email:state.email,task_id:t.id})));ok=!error;}catch(e){}
  // Logged here rather than through USAGE_MAP so both "Mark all read" links - this one and the
  // Updates one below - record the same feature with the same verb, and so a click that saved
  // nothing is not counted. How many were cleared is the only detail worth keeping.
  if(ok){ try{ usageQueue('tasks.tasks.mark_all_notifications_as_read','update',{title:items.length+' due reminder'+(items.length>1?'s':'')}); }catch(_e){} }
  await renderNotifDropdown();refreshNotifState();
};
// "Mark all read" for the Updates bucket (project-added / task-delegated) — Approvals are deliberately
// excluded, since those need an actual Approve/Decline action, not just dismissal.
window.notifMarkAllGeneralRead=async function(){
  // This is the "Mark all read" people actually press - the Updates bucket - and it was the one
  // the usage catalog never watched: only notifDismissAllDue (the Due bucket) was mapped, and
  // acc.notif_dismissed_tasks shows that link has never been clicked once, so the feature read 0
  // uses while thousands of notifications were being cleared here. .select() is what makes the
  // count knowable; with nothing unread the click is a no-op and is not counted.
  // Counted BEFORE the update, with a plain select, rather than from what the update returns:
  // an update's returning rows depend on the row-level policy still matching the row after the
  // change, and read:true is exactly what changed. A count taken first cannot be caught by that.
  let n=0;
  try{const {data:un}=await sb.schema('acc').from('notifications').select('id').eq('recipient',state.email).eq('read',false);n=(un||[]).length;}catch(e){}
  let ok=false;
  try{const {error}=await sb.schema('acc').from('notifications').update({read:true}).eq('recipient',state.email).eq('read',false);ok=!error;}catch(e){}
  if(n&&ok){ try{ usageQueue('tasks.tasks.mark_all_notifications_as_read','update',{title:n+' notification'+(n>1?'s':'')}); }catch(_e){} }
  await renderNotifDropdown();refreshNotifState();
};
function notifIsHighlight(t){
  // Due today or already overdue — tomorrow is listed but not highlighted
  return t.due_date<=todayStr();
}
async function fetchNotifApprovals(){
  try{
    const {data}=await sb.schema('acc').rpc('my_pending_approvals');
    return data||[];
  }catch(e){return [];}
}
function approvalIsOld(a){
  if(!a.approval_requested_at)return false;
  return (Date.now()-new Date(a.approval_requested_at).getTime())>2*24*60*60*1000;
}
async function fetchNotifGeneral(){
  try{
    const {data}=await sb.schema('acc').from('notifications').select('*').eq('recipient',state.email).eq('read',false).order('created_at',{ascending:false}).limit(20);
    return data||[];
  }catch(e){return [];}
}
window.notifMarkRead=async function(nid){
  try{await sb.schema('acc').from('notifications').update({read:true}).eq('id',nid);}catch(e){}
};
function notifGeneralMeta(n){
  // The old per-project Projects/Goals pages are retired (Accountability now runs entirely on the
  // new ptasks-based system in accountability.js), so any project-only link has nowhere left to go.
  // Task links route through goToTask() (page-aware — see its definition near navTo above).
  if(n.kind==='project_member_added')return {icon:'fa-user-plus',cls:'t-blue',text:'Added you as a member',taskId:null};
  if(n.kind==='project_owner_added')return {icon:'fa-user-shield',cls:'t-blue',text:'Added you as an owner',taskId:null};
  if(n.kind==='task_delegated')return {icon:'fa-share-nodes',cls:'t-amber',text:'Delegated a task to you',taskId:n.task_id||null};
  if(n.kind==='comment')return {icon:'fa-comment-dots',cls:'t-blue',text:'Commented on a task',taskId:n.task_id||null};
  // Construction photo approval (cust.review_media / cust.notify_media_uploaded).
  if(n.kind==='media_pending')return {icon:'fa-stamp',cls:'t-amber',text:'Photos to approve',taskId:null,go:"notifOpenMedia('review')"};
  if(n.kind==='media_digest')return {icon:'fa-stamp',cls:'t-amber',text:n.body||'Photos waiting for approval',taskId:null,go:"notifOpenMedia('review')"};
  if(n.kind==='media_rejected')return {icon:'fa-circle-xmark',cls:'t-red',text:n.body||'Photos rejected',taskId:null,go:"notifOpenMedia('upload')"};
  if(n.kind==='media_published')return {icon:'fa-circle-check',cls:'t-green',text:'Photos published',taskId:null,go:"notifOpenMedia('upload')"};
  // Every 15 days: Dream Gurukul flats, blocks and project whose progress photos are 15+ days old (cust.photo_update_reminder_tick).
  if(n.kind==='media_update_due')return {icon:'fa-camera',cls:'t-amber',text:'Progress photos due for an update',taskId:null,go:"notifOpenMedia('upload')"};
  // 28 Nov 2026: a rater's later comment on a System Feedback, to the people who executed it (feedback.sf_comment_notify; project_id = item id)
  if(n.kind==='sf_comment')return {icon:'fa-comment-dots',cls:'t-blue',text:'Comment on a System Feedback',taskId:null,go:"$('notifDd').classList.remove('show');navTo('feedback_hub/sys/"+(Number(n.project_id)||0)+"')"};
  // Number Health (24 Dec 2026): the morning list, and numbers marked spam. Only people with the page are taken to it.
  if(n.kind==='number_check'||n.kind==='number_spam')return {icon:'fa-phone-volume',cls:n.kind==='number_spam'?'t-red':'t-blue',text:esc(n.body||''),taskId:null,go:canNumberHealth()?"$('notifDd').classList.remove('show');navTo('number_health')":null};
  return {icon:'fa-bell',cls:'t-gray',text:n.body||'Notification',taskId:n.task_id||null};
}
// Opens Customer Portal Admin > Photos & Videos: Review for an approver's "to approve", the upload
// list (with each item's status and any rejection reason) for the uploader.
window.notifOpenMedia=function(mode){
  const dd=$('notifDd'); if(dd) dd.classList.remove('show');
  CPA_PH.mode=(mode==='review'&&cpaIsPhotoApprover())?'review':'upload';
  if(CPA_PH.mode==='review'){ CPA_RV.status='pending'; CPA_RV.sel.clear(); CPA_RV.picked=false; }
  navTo('custportal_admin/'+(cpaPhotosOnly()?0:3));
};
async function toggleNotif(){
  const dd=$('notifDd');dd.className='dropdown notif';
  dd.classList.toggle('show');if(!dd.classList.contains('show'))return;
  await renderNotifDropdown();
}
async function renderNotifDropdown(){
  const dd=$('notifDd');if(!dd||!dd.classList.contains('show'))return;
  const head='<div class="dd-head"><div><div class="nm">Notifications</div><div class="em">Approvals, delegations and tasks due soon</div></div></div>';
  dd.innerHTML=head+'<div class="loader"><div class="spin"></div></div>';
  const [items,approvals,general]=await Promise.all([fetchNotifTasks(),fetchNotifApprovals(),fetchNotifGeneral()]);
  if(!items.length&&!approvals.length&&!general.length){dd.innerHTML=head+'<div class="n-it"><div class="n-ic t-green"><i class="fa-solid fa-circle-check"></i></div><div><div style="font-weight:600;font-size:13px">You\'re all caught up</div><div style="color:var(--slate);font-size:12px">No tasks need your attention</div></div></div>';return;}
  const ts=todayStr();
  // Approvals never get a bulk "Mark all read" — each one needs an actual Approve/Decline, not just
  // dismissal. Due (urgent) and Updates (project/task) both get one, since those are pure FYI items.
  const subhead=(txt,markFn)=>`<div style="padding:9px 14px 3px;display:flex;align-items:center;justify-content:space-between;gap:8px"><span style="font-size:10.5px;font-weight:700;color:var(--slate);text-transform:uppercase;letter-spacing:.4px">${txt}</span>${markFn?`<span style="font-size:11px;font-weight:600;color:var(--brand);cursor:pointer" onclick="event.stopPropagation();${markFn}">Mark all read</span>`:''}</div>`;
  let html='';
  if(approvals.length){
    html+=subhead('Approvals')+approvals.map(a=>{
      const old=approvalIsOld(a);
      return `<div class="n-it ${old?'hl':''}" onclick="goToTask(${a.id})"><div class="n-ic ${old?'t-red':'t-amber'}"><i class="fa-solid fa-stamp"></i></div><div style="flex:1;min-width:0"><div style="font-weight:600;font-size:13px">${esc(a.title)}</div><div style="color:var(--slate);font-size:12px">Awaiting your approval · ${relTime(a.approval_requested_at)}</div></div><button class="btn btn-sm btn-primary" style="flex:none" onclick="notifApprove(event,${a.approval_id},${a.id})"><i class="fa-solid fa-check"></i> Approve</button></div>`;
    }).join('');
  }
  if(general.length){
    html+=subhead('Updates','notifMarkAllGeneralRead()')+general.map(n=>{
      const meta=notifGeneralMeta(n);
      return `<div class="n-it" onclick="notifMarkRead(${n.id});${meta.go?meta.go:meta.taskId?`goToTask(${meta.taskId})`:`$('notifDd').classList.remove('show')`}"><div class="n-ic ${meta.cls}"><i class="fa-solid ${meta.icon}"></i></div><div><div style="font-weight:600;font-size:13px">${esc(n.title||meta.text)}</div><div style="color:var(--slate);font-size:12px">${meta.text} · ${relTime(n.created_at)}</div></div></div>`;
    }).join('');
  }
  if(items.length){
    html+=subhead('Due','notifDismissAllDue()');
    html+=items.map(t=>{
      const hl=notifIsHighlight(t);const overdue=t.due_date<ts;const tomorrow=t.due_date===tomorrowStr();
      return `<div class="n-it ${hl?'hl':''}" onclick="goToTask(${t.id})"><div class="n-ic ${hl?'t-red':'t-blue'}"><i class="fa-solid ${overdue?'fa-triangle-exclamation':'fa-list-check'}"></i></div><div><div style="font-weight:600;font-size:13px">${esc(t.title)}</div><div style="color:var(--slate);font-size:12px">${overdue?'Overdue':tomorrow?'Due tomorrow':'Due today'}</div></div></div>`;
    }).join('');
  }
  dd.innerHTML=head+html;
}
// Tiered count so the badge never grows unreadably wide: exact up to 10, then rounds down to the last
// clean milestone (10+, 50+, 100+, 500+, 1000+) instead of showing every exact number past that.
function fmtBadgeCount(n){
  if(n<=0)return '';
  if(n<=10)return String(n);
  if(n<=50)return '10+';
  if(n<=100)return '50+';
  if(n<=500)return '100+';
  if(n<=1000)return '500+';
  return '1000+';
}
async function refreshNotifState(){
  const btn=$('notifBtn');if(!btn)return;
  if(window.DESKAPP)return;   // JainE Desk hides the bell - its 6-7 task/approval/notification reads only slowed the report down
  const dot=btn.querySelector('.dot');
  try{
    const [items,approvals,general]=await Promise.all([fetchNotifTasks(),fetchNotifApprovals(),fetchNotifGeneral()]);
    const total=items.length+approvals.length+general.length;
    btn.classList.toggle('ringing',total>0);
    if(dot){dot.textContent=fmtBadgeCount(total);dot.style.display=total>0?'flex':'none';}
  }catch(e){}
}

