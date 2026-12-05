# WhatsApp Monitoring (CP Monitoring) - Implementation Blueprint

Prepared 4 Dec 2026, from the live JainE code and database. Nothing has been built yet.

---

## 1. What JainE has today (checked, not assumed)

| Area | What exists | What does NOT exist |
|---|---|---|
| **CP Monitoring** | `cp_monitor` page with 2 landing cards: Booking Monitoring and Page Monitoring (`src/core/63-cp-monitor.js`, `64-cp-pages.js`), schema `cpm`, access via module `cp_monitor`, row audit trigger `cpm.audit_row()` | Any WhatsApp part |
| **CP master** | `cpm.partners`: **22 CPs**, columns name, firm, phone, email, RERA, active | **Not one CP has a phone number.** No groups or categories, no project tag on the partner (only through bookings), **no WhatsApp opt-in or opt-out field anywhere** |
| **CP mobiles** | `cpm.rb_intimations.broker_mobile` (CRM broker data): **49 distinct mobiles**. `cpm.cp_alias` links 23 CRM brokers to partners | A confirmed "WhatsApp number" per CP |
| **WhatsApp numbers** | 14 connected numbers under Jain Group's Meta business, including **"Jain Group" (...0724)** and **"The Jain Group" (...3180)**, all read by the system user RJ Admin (app JainE Wa2) | A number set up for CP messaging |
| **WhatsApp code** | Read-only syncs: templates, delivery/read/click counts per template per day (`wa-deliveries-sync`), a reply webhook `wa-replies` (table `camp.wa_inbound`, **0 messages so far**), the Post Sales coexistence webhook | **No function that sends a WhatsApp message.** No conversation, campaign or per-message tables. The "WhatsApp Bot" page is a static mock-up |
| **AI** | Claude (`ANTHROPIC_API_KEY`, used by resume-ai), Gemini (used widely), OpenAI keys | **No vector search (pgvector not installed), no embeddings, no knowledge base** |
| **Project knowledge** | Reckoner (`rk.*`): 15 projects, 60 sales notes/FAQs, charges, payment plans, offers; `cpm.cp_projects` (published CP project pages, brochure links); brokerage slabs `cpm.slab_config`; Farvision units `cust.units` | Reckoner has **1 unit and 0 documents** loaded, so live inventory and price lists are not in JainE in a form the AI can trust yet. **There is no project called "Lake Life"** in JainE |
| **Scheduling** | pg_cron + pg_net calling edge functions with secrets in `acc.job_secrets`; a working daily/weekly/fortnightly/monthly queue pattern (Post Sales reminders) | Quarterly recurrence; a generic campaign scheduler |
| **Live updates** | Supabase Realtime is on, but no JainE screen uses it | Live chat updates |
| **Click tracking** | None | Redirect and click-log function |
| **Employee identity** | Every screen knows the signed-in person (`state.email`, name from `adm.users`) | - |

**What this means:**
- the module can be built inside JainE with no new app or service;
- the CP phone numbers and consent are the first real gap;
- the AI's inventory and pricing answers depend on data that is not yet in JainE.

---

## 2. Architecture

```
CP's WhatsApp  <──>  Meta WhatsApp Cloud API  <──>  Supabase Edge Functions  <──>  Supabase DB (schema wam)  <──>  JainE screens
                          │ webhooks (messages, statuses)          │                       │ Realtime (live inbox)
                          └────────────────────────────────────────┘                       │
                                         pg_cron (every minute): scheduler, sender, AI hours, 10:00 handover
```

- **One new schema `wam`** (WhatsApp Monitoring). It links to `cpm.partners`; there is no second CP list.
- **The token stays on the server**, in a Supabase secret. The browser never sees it.
- **Durable work:** every outgoing message is a queue row first. A cron sender every minute picks rows with `for update skip locked`, so it doesn't need JainE or any computer to be open.
  - Retries back off over 1, 5 and 30 minutes, then the row is marked failed.
  - Meta's message id is unique, so nothing is sent or recorded twice.

### Edge functions
| Function | Job |
|---|---|
| `wam-webhook` | Receives every incoming message, button tap and sent/delivered/read/failed status from Meta.<br>Checks Meta's signature, matches the number to the CP and saves the message.<br>Wakes the AI if it is AI hours. Safe to receive the same event twice. |
| `wam-send` | Employee reply from the inbox: text, image, PDF, video or document.<br>Inside 24 h of the CP's last message it sends free text. After that it allows **approved templates only** (Meta's rule). |
| `wam-dispatch` | The every-minute sender for campaign messages. Throttled to stay inside Meta's limits; retries; records the Meta id. |
| `wam-scheduler` | Every minute, turns due scheduled and recurring campaigns into a run plus one queued send per CP. |
| `wam-templates` | Creates a template at Meta (with media sample), syncs its approval status, and deletes it. |
| `wam-ai` | Answers a CP during AI hours using Claude with **tools that read JainE live**: project facts, configurations, units free, charges and payment plans, brokerage slabs (if allowed), the CP's history, and document search.<br>It escalates instead of guessing. |
| `wam-click` | Tracking links: `…/wam-click?c=<code>` logs CP, campaign, template, button and time, then redirects. |
| `wam-handover` | 10:00 IST (time is a setting): overnight summary per conversation. |

### Database (schema `wam`, every table audited with the existing `cpm.audit_row()` pattern)
| Table | Holds |
|---|---|
| `settings` | Chosen number's phone_number_id / WABA id (ids only), AI hours (21:00-10:00), handover time, send rate, AI on/off |
| `contacts` | One row per WhatsApp number: `partner_id` (CP), person name, role, E.164 number, `opt_in` + source + time, `opted_out_at` |
| `groups`, `group_members` | Saved CP groups |
| `templates` | Draft and submitted templates, components, variable mapping (e.g. {{1}} = CP name), Meta status, rejection reason |
| `campaigns` | Adhoc / scheduled / recurring, template, audience rule, start, time, frequency (daily, weekly, fortnightly, monthly, quarterly), end date, status (active, paused, cancelled), skip-next |
| `campaign_runs` | Each execution with its counts |
| `outbox` | Queue: one row per CP per run or per reply, idempotency key, attempts, error |
| `conversations` | One per CP contact: status (AI Enabled, Human Assigned, Human Active, AI Paused, Escalation Pending), assigned employee, last CP message time (24 h window), unread count |
| `messages` | Every message in or out: direction, **sender kind (campaign, human, AI, system)**, employee email, type, text, media, campaign/template, Meta id, sent/delivered/read/failed times |
| `notes` | Internal notes on a conversation |
| `links`, `clicks` | Tracking codes per CP, campaign and button; each click |
| `ai_runs` | What the AI was asked, which data it looked up, what it answered, confidence, escalated yes/no |
| `handovers` | The 10:00 summaries |
| `kb_docs`, `kb_chunks` | Brochures and FAQs split into searchable pieces (vector column; needs pgvector) |

Realtime is switched on for `messages` and `conversations` so the inbox updates live.

---

## 3. Screens (CP Monitoring → third card "WhatsApp Monitoring")

| Tab | Contents |
|---|---|
| **Dashboard** | Registered CPs with a WhatsApp number; sent, delivered, read and failed; CTA clicks; replies; unique CPs who replied; human and AI replies; pending conversations. Date filter |
| **Inbox** | WhatsApp-Web style. List on the left (CP name, CP ID, unread, status chip, search); chat on the right (bubbles, media, time, ticks).<br>Reply box shows "24 h window open / closed - template only". Assign, notes, AI on/off per chat. Every bubble shows who sent it |
| **Campaigns** | New campaign: template, audience (all eligible / pick CPs / group / by project / filters), then Send now, Schedule or Repeat. List with Pause, Resume, Edit next, Skip next, Cancel, past runs and their report |
| **Templates** | Builder: header media, body with variable picker, footer, buttons (website / call / quick reply). Live WhatsApp preview. Submit to Meta; status; only approved ones are offered in Campaigns |
| **AI Assistant** | AI hours switch, what the AI may and may not say, knowledge sources and documents, unanswered questions list, the 10:00 handover summaries |
| **Reports** | Campaign / template, Employee, AI, CP engagement. Each figure is labelled **"Meta"** (Meta's own counts, e.g. template analytics) or **"JainE"** (our own tracking) |
| **Settings** | Number, AI hours, handover time, send speed, consent and opt-out words ("STOP") |

Access: module `cp_whatsapp`, given person by person in Security, like the other CP Monitoring grants.

---

## 4. Rules built in from day one
- **Consent:**
  - only CPs with `opt_in` and no opt-out are offered in campaigns;
  - "STOP" (and words set in Settings) opts the CP out automatically;
  - adding a number needs its consent source (form, portal, onboarding, verbal-recorded).
- **24-hour window:** free text only within 24 h of the CP's last message; otherwise an approved template.
- **AI never invents:**
  - it answers only from what its tools return;
  - if a tool returns nothing, it says so and books a human follow-up;
  - discounts, special brokerage, disputes and complaints are escalated, never answered;
  - Reckoner items marked `internal` are never shown to the AI.
- **No clash with humans:**
  - when an employee replies or takes over, the chat becomes Human Active and the AI is silenced until the employee hands it back;
  - the AI checks the status again right before sending.
- **Audit:** every change to templates, campaigns, assignments and settings is logged with who and when.

---

## 5. Phases

| Phase | Delivers | Needs first |
|---|---|---|
| **0. Setup (you / Meta)** | Number chosen and branded; token permission; webhook pointed at JainE; CP mobiles confirmed with consent | See section 6 |
| **1. Inbox** | Schema, CP number mapping, webhook, two-way chat with live updates, attribution, assignment, notes, statuses, media | Phase 0 number + token |
| **2. Templates + Send now** | Template builder and Meta approval sync, adhoc campaigns, outbox sender, delivery and read tracking, click-tracking links, quick-reply capture | Phase 1 |
| **3. Scheduled + Recurring** | Scheduler incl. quarterly, pause, resume, skip, edit next, cancel, run history | Phase 2 |
| **4. AI after hours** | Claude with live tools, document search, hours, escalation, human takeover, 10:00 handover | Phase 1 + knowledge data (section 6) + pgvector |
| **5. Dashboard + Reports** | All metrics and the four reports | Phases 1-3 data |

Each phase ships on its own; database changes run after 20:00 IST.

---

## 6. What can start now vs what is blocked

**Can be built now, without anything from outside:**
- the `wam` schema, screens, template builder and preview, campaign and recurrence logic, outbox, click tracking, reports and the AI flow;
- tested against a test number or with sending switched off.

**Blocked until you or Meta act:**
1. **Which number.** Reuse "Jain Group" (...0724) or "The Jain Group" (...3180), or a new number. If a vendor tool runs one of them today, it has to be moved off.
2. **Token permission.** The RJ Admin system user needs `whatsapp_business_messaging` and `whatsapp_business_management` on that WABA. I can't see from JainE whether it already has them.
3. **Webhook.** That WABA's webhook pointed to `wam-webhook`, with a verify token and app secret. I'd set the secrets; the Meta screen needs you.
4. **CP numbers and consent.** 22 CPs in `cpm.partners` have no phone. 49 broker mobiles exist in the CRM feed but aren't confirmed as WhatsApp numbers or consented. Someone has to confirm them (I can pre-fill a checklist from the CRM data).
5. **AI knowledge.**
   - **Inventory and prices:** Reckoner has 1 unit and 0 documents. Live unit and price data must be loaded into Reckoner, or the AI must read Farvision units (`cust.units`) and an approved price list. Until then the AI can only say "a colleague will confirm".
   - **Brochures:** these are links in CP Pages and need to be loaded as documents.
   - **Commission policy:** you decide whether the AI may quote brokerage slabs to CPs.
   - **"Lake Life"** isn't a project in JainE. If it's a new or upcoming project, it needs to be added.
6. **pgvector** for document search: one database change after 20:00 IST.
7. **Meta Verified (green tick)** is optional and paid, applied for in WhatsApp Manager.

---

## 7. Decisions needed from you
1. Number: reuse ...0724 / ...3180, or a new one?
2. Who gets access to WhatsApp Monitoring, and who may send campaigns versus only reply?
3. Can the AI share brokerage or commission figures with CPs, or only general terms?
4. Where do live inventory and prices come from: Reckoner (to be filled) or Farvision?
5. One contact per CP firm, or several people per firm (owner plus executives)?
