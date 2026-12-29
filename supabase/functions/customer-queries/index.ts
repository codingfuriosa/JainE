// ONE QUERY, ONE TICKET (24 Dec 2026). Joins what a customer says on WhatsApp (Grok bot), on the phone (FasterQ, written down by
// Gemini), in Zoho Desk and in the customer portal into one list of queries, so each issue ends up with ONE ticket.
//
//   work     (cron)  take the contacts not sorted yet, find whose they are, let OpenAI file each one under a query
//   preview  (job)   the same on the last N days for a few people, SAVING NOTHING - how the rules are checked on real data
//   raise    (staff) make the one ticket for a query: portal (portal customers) + Zoho Desk.
//
// After sorting, 'work' also (26 Dec 2026)
//   - raises the ticket by itself, also for somebody not on record (Zoho Desk only), only while the switch 'queries_tickets' is 'auto' (rules: query_auto_due);
//   - writes a PRIVATE note on the open Zoho ticket naming the customer's calls, WhatsApp and other tickets on the same issue.
//
//   - keeps ONE private note on each open Zoho ticket with the customer's whole history, oldest first (27 Dec 2026), while the switch
//     'queries_history' is 'on'. See history.ts.
//   - marks an open Zoho ticket Resolved when the customer's calls or WhatsApp show the matter is finished (27 Dec 2026), only while
//     the switch 'queries_resolve' is 'on'. A ticket nobody owns is first assigned to the agent who spoke to the customer, and marked Resolved in a later run. The rules are in resolve.ts. A ticket that is not clearly finished is left as it is.
//   - marks an Open or Allocated ticket Under Process when a call or WhatsApp chat shows our team has begun on it (29 Dec 2026), only
//     while the switch 'queries_started' is 'on'. A new ticket made with an owner starts as Allocated.
//
// The rules and the prompt are in merge.ts; who may do what is in the database (20261224201000_customer_queries.sql).
// It never merges or reopens a ticket in Zoho Desk, and never writes anything there that the customer can see except the ticket itself.
// verify_jwt is off: the cron sends acc.job_secrets 'postsales_calls'; staff send their own sign-in. Both are checked below.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { buildPrompt, citedTickets, type Finding, isOurs, type KnownQuery, last10, parseFindings, pickCited, personKey, plainText } from "./merge.ts";
import { type Agent, doubtPrompt, parseDoubt, parseStarted, parseVerdict, pickAgent, resolvePrompt, startedPrompt, type Talk, type TicketFacts } from "./resolve.ts";
import { type Entry, HISTORY_START, historyText, mark } from "./history.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
const OKEY = Deno.env.get("CHATGPT_API_KEY") || Deno.env.get("OPENAI_API_KEY") || "";
const OURL = Deno.env.get("OPENAI_BASE_URL") || "https://api.openai.com/v1";
const MODEL = Deno.env.get("CUSTOMER_QUERY_MODEL") || "gpt-4.1";
const DAY = 864e5;
const WINDOW_DAYS = 10;        // how far back the cron looks for contacts it has not sorted
const CLOSED_DAYS = 45;        // a query closed longer ago than this is not offered as a match
const MAX_TRIES = 3;
const BUDGET_MS = 100_000;     // stop taking new contacts after this, so the run always finishes and saves
const WA_QUIET_MS = 20 * 60e3; // a WhatsApp conversation is read once it has been quiet this long

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-job-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const ist = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
const istDay = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });

type Item = {
  channel: "call" | "whatsapp" | "zoho" | "portal"; source_id: string; all_ids: string[]; at: string; text: string;
  phone: string; email: string; name: string; customer_id: number | null; unit_id: number | null; label: string; cited: string[];
  zoho?: { id: string; number: string; status: string; closed: boolean; closed_at: string | null; subject: string; created: string; url: string };
};
type Person = { key: string; customer_id: number | null; unit_id: number | null; name: string; flats: string; phone: string; email: string };
type Query = KnownQuery & {
  id: number | null; person_key: string; next_step: string; urgency: string; maybe: number | null; came_back: boolean; settled: boolean;
  links: { channel: string; source_id: string; at: string; said: string; label: string }[];
  tix: NonNullable<Item["zoho"]>[]; cited: string[]; dirty: boolean;
};

class ServiceDown extends Error { constructor(m: string, public status = 0) { super(m); } }   // OpenAI or Zoho being down says nothing about the contact, so it uses up no try

async function openai(prompt: string): Promise<string> {
  const reasoning = /^(o\d|gpt-5)/i.test(MODEL);
  let res: Response;
  try {
    res = await fetch(`${OURL}/chat/completions`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${OKEY}` }, signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({ model: MODEL, messages: [{ role: "user", content: prompt }], response_format: { type: "json_object" },
        ...(reasoning ? { max_completion_tokens: 8192 } : { temperature: 0, max_tokens: 3000 }) }),
    });
  } catch (e) { throw new ServiceDown("OpenAI unreachable: " + String((e as Error)?.message || e)); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    const why = `OpenAI ${res.status}: ${JSON.stringify(out).slice(0, 250)}`;
    if ([401, 403, 404, 429].includes(res.status) || res.status >= 500) throw new ServiceDown(why);
    throw new Error(why);
  }
  return String(out?.choices?.[0]?.message?.content || "");
}

/* ------------------------------------------------------------------ Zoho Desk */
type Zoho = { base: string; headers: Record<string, string>; dept?: string };
async function zohoOpen(db: any): Promise<Zoho> {
  const { data: s, error } = await db.schema("app").rpc("get_zoho_secrets");
  if (error || !s?.ZOHO_REFRESH_TOKEN) throw new ServiceDown("Zoho Desk is not configured");
  const dc = s.ZOHO_DC || "com";
  const body = new URLSearchParams({ refresh_token: s.ZOHO_REFRESH_TOKEN, client_id: s.ZOHO_CLIENT_ID, client_secret: s.ZOHO_CLIENT_SECRET, grant_type: "refresh_token" });
  const r = await fetch(`https://accounts.zoho.${dc}/oauth/v2/token`, { method: "POST", body });
  const o = await r.json().catch(() => ({}));
  if (!o.access_token) throw new ServiceDown("Zoho sign-in failed: " + (o.error || r.status));
  return { base: `https://desk.zoho.${dc}/api/v1`, dept: s.ZOHO_DEPARTMENT_ID,
    headers: { Authorization: "Zoho-oauthtoken " + o.access_token, orgId: s.ZOHO_ORG_ID, "Content-Type": "application/json" } };
}
async function zget(z: Zoho, path: string): Promise<any> {
  let r = await fetch(z.base + path, { headers: z.headers, signal: AbortSignal.timeout(20_000) });
  for (let n = 1; r.status === 429 && n < 4; n++) {              // too many at the same moment: wait a little and ask again
    await r.body?.cancel(); await new Promise((ok) => setTimeout(ok, n * 1500 + Math.random() * 500));
    r = await fetch(z.base + path, { headers: z.headers, signal: AbortSignal.timeout(20_000) });
  }
  if (r.status === 204) return { data: [] };
  const o = await r.json().catch(() => ({}));
  if (!r.ok) throw new ServiceDown(`Zoho ${r.status}: ${o?.message || ""}`, r.status);
  return o;
}
const zClosed = (s: string) => /closed|resolved/i.test(s || "");
const notTicket = (s: string) => /not\s*a\s*ticket/i.test(s || "");
const zMeta = (t: any) => ({ id: String(t.id), number: String(t.ticketNumber || ""), status: String(t.status || "Open"), closed: zClosed(t.status), closed_at: t.closedTime || null, subject: String(t.subject || "(no subject)").slice(0, 300), created: t.createdTime, url: String(t.webUrl || "") });

/* ------------------------------------------------------------------ the contacts */
async function pages(make: () => any): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await make().range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function readZoho(db: any, z: Zoho, since: string): Promise<Item[]> {
  const list: any[] = [];
  for (let p = 0; p < 30; p++) {
    const o = await zget(z, `/tickets?include=contacts&sortBy=-createdTime&limit=100&from=${p * 100}`);
    const d = o.data || [];
    list.push(...d);
    if (d.length < 100 || d[d.length - 1].createdTime < since) break;
  }
  const mirror = await pages(() => db.schema("cust").from("support_tickets").select("id,zoho_ticket_id,source,customer_id,description,created_at,subject")
    .is("deleted_at", null).gte("created_at", since).order("id"));
  const byZoho = new Map(mirror.filter((m) => m.zoho_ticket_id).map((m) => [String(m.zoho_ticket_id), m]));
  const seen = new Set<string>(), items: Item[] = [];
  for (const t of list) {
    if (!t.id || seen.has(String(t.id)) || t.isSpam || notTicket(t.status) || t.createdTime < since) continue;
    seen.add(String(t.id));
    const m = byZoho.get(String(t.id)), c = t.contact || {};
    items.push({ channel: m?.source === "portal" ? "portal" : "zoho", source_id: String(t.id), all_ids: [String(t.id)], at: t.createdTime, text: "",
      phone: last10(t.phone) || last10(c.mobile) || last10(c.phone), email: String(t.email || c.email || "").toLowerCase().trim(),
      name: [c.firstName, c.lastName].filter(Boolean).join(" "), customer_id: m?.customer_id || null, unit_id: null,
      label: "#" + t.ticketNumber + (t.channel ? " · " + t.channel : ""), cited: [], zoho: zMeta(t) });
  }
  // raised in the portal but not (yet) in Zoho Desk
  for (const m of mirror) if (!m.zoho_ticket_id && m.source === "portal" && Date.now() - Date.parse(m.created_at) > 10 * 60e3) {
    items.push({ channel: "portal", source_id: "p" + m.id, all_ids: ["p" + m.id], at: m.created_at, text: `Subject: ${m.subject}\n${m.description || ""}`,
      phone: "", email: "", name: "", customer_id: m.customer_id, unit_id: null, label: "Portal, not yet in Zoho Desk", cited: [] });
  }
  return items;
}

async function readCalls(db: any, since: string): Promise<Item[]> {
  const rows = await pages(() => db.schema("postsales").from("agent_calls")
    .select("call_id,start_time,inbound,agent_name,phonebook_name,contact_name,phone_e164,number,customer_id,unit_id,duration_sec,transcript_summary")
    .eq("party", "customer").eq("has_transcript", true).not("is_internal", "is", true).gte("start_time", since).order("start_time").order("call_id"));
  return rows.map((c) => ({ channel: "call", source_id: c.call_id, all_ids: [c.call_id], at: c.start_time, text: "", phone: last10(c.phone_e164 || c.number), email: "",
    name: c.contact_name || "", customer_id: c.customer_id, unit_id: c.unit_id, cited: [],
    label: (c.inbound ? "Incoming" : "Outgoing") + (c.agent_name ? " · " + c.agent_name : "") }));
}

async function readWhatsApp(db: any, since: string, done: Set<string>): Promise<Item[]> {
  const rows = (await pages(() => db.schema("postsales").from("wa_chat_messages")
    .select("id,wa_profile,chat_phone,chat_name,direction,body,kind,media_name,sent_at,received_at,customer_id,unit_id").gte("received_at", since).order("sent_at").order("id")))
    .filter((m) => !done.has("whatsapp:" + m.id));
  const items: Item[] = [], chats = new Map<string, any[]>();
  const base = (m: any) => ({ channel: "whatsapp" as const, phone: last10(m.chat_phone), email: "", name: String(m.chat_name || ""), customer_id: m.customer_id, unit_id: m.unit_id, label: m.wa_profile || "" });
  for (const m of rows) {
    // the bot's own review note about a chat is a whole contact; single messages are read together as one conversation
    if (m.kind === "query_summary") items.push({ ...base(m), source_id: String(m.id), all_ids: [String(m.id)], at: m.sent_at, text: m.body || "", cited: citedTickets(m.body) });
    else { const k = last10(m.chat_phone) || m.chat_name || "?"; chats.set(k, [...(chats.get(k) || []), m]); }
  }
  for (const ms of chats.values()) {
    const last = ms[ms.length - 1];
    if (Math.max(...ms.map((m) => Date.parse(m.received_at))) > Date.now() - WA_QUIET_MS) continue;
    items.push({ ...base(ms.find((m) => m.customer_id) || last), source_id: String(last.id), all_ids: ms.map((m) => String(m.id)), at: last.sent_at, cited: [],
      text: ms.map((m) => `[${ist(m.sent_at)}] ${m.direction === "out" ? "Company" : "Customer"}: ${m.body || "(" + (m.media_name || m.kind) + ")"}`).join("\n") });
  }
  return items;
}

// The words themselves, fetched only for a contact that is about to be read.
async function fillText(db: any, z: Zoho | null, it: Item) {
  if (it.text) return;
  if (it.channel === "call") {
    const { data } = await db.schema("postsales").from("agent_calls").select("transcript,transcript_summary").eq("call_id", it.source_id).maybeSingle();
    it.text = `Summary: ${data?.transcript_summary || ""}\n\nWhat was said ("Agent" is the company):\n${data?.transcript || ""}`;
  } else if (it.zoho && z) {
    const t = await zget(z, "/tickets/" + it.zoho.id);
    let words = plainText(t.description || "");
    // Zoho Desk often answers without the text of the email. The subject alone reads as "no issue", which dropped real
    // complaints (26 Dec 2026), so the first message itself is read instead. If that cannot be had, this fails and is tried again.
    if (words.length < 40) {
      const o = await zget(z, `/tickets/${it.zoho.id}/threads?limit=200`);
      const all = (o.data || []).slice().sort((x: any, y: any) => String(x.createdTime) < String(y.createdTime) ? -1 : 1);
      const m = all.find((x: any) => x.direction === "in") || all[0];
      if (m) {
        const d = await zget(z, `/tickets/${it.zoho.id}/threads/${m.id}?include=plainText`);
        const more = plainText(d.plainText || d.content || d.summary || m.summary || "");
        if (more.length > words.length) words = more;
      }
    }
    it.text = `Subject: ${it.zoho.subject}\nFrom: ${it.name} ${it.email}\n${words.slice(0, 8000)}`;
    it.zoho = zMeta(t);
  }
}

/* ------------------------------------------------------------------ whose contact it is
   What the call / WhatsApp step already settled is kept. Otherwise the phone number, then the email, against the buyer records.
   Nobody on record: the phone or the email itself is the person, so their own contacts still come together. */
class People {
  private cust = new Map<number, any>(); private units = new Map<number, any>(); private proj = new Map<number, string>();
  private byEmail = new Map<string, { customer_id: number | null; unit_id: number | null; name: string }[]>();
  private phones = new Map<string, any>(); private ours = new Set<string>();
  constructor(private db: any) {}
  async load() {
    const [c, u, p, f, n] = await Promise.all([
      pages(() => this.db.schema("cust").from("customers").select("id,full_name,email,phone").is("deleted_at", null).order("id")),
      pages(() => this.db.schema("cust").from("units").select("id,customer_id,tower,unit_code,project_id").is("deleted_at", null).order("id")),
      pages(() => this.db.schema("cust").from("projects").select("id,name").order("id")),
      pages(() => this.db.schema("cust").from("farvision_contacts").select("unit_id,contact_name,contact_email").is("deleted_at", null).eq("is_current", true).ilike("contact_email", "%@%").order("id")),
      pages(() => this.db.schema("postsales").from("internal_numbers").select("*")),
    ]);
    n.forEach((x) => { const l = last10(x.last10); if (l) this.ours.add(l); });
    p.forEach((x) => this.proj.set(x.id, x.name)); c.forEach((x) => this.cust.set(x.id, x)); u.forEach((x) => this.units.set(x.id, x));
    const add = (e: string, v: any) => String(e || "").toLowerCase().split(/[\s,;/]+/).filter((x) => x.includes("@")).forEach((x) => this.byEmail.set(x, [...(this.byEmail.get(x) || []), v]));
    c.forEach((x) => add(x.email, { customer_id: x.id, unit_id: null, name: x.full_name }));
    f.forEach((x) => { if (this.units.has(x.unit_id)) add(x.contact_email, { customer_id: this.units.get(x.unit_id).customer_id, unit_id: x.unit_id, name: x.contact_name }); });
  }
  private flat(u: any) { return u ? [this.proj.get(u.project_id), u.tower, u.unit_code].filter(Boolean).join(" ") : ""; }
  private make(o: { customer_id?: number | null; unit_id?: number | null; name?: string; phone: string; email: string }): Person | null {
    const cid = o.customer_id || (o.unit_id ? this.units.get(o.unit_id)?.customer_id : null) || null;
    const key = personKey({ ...o, customer_id: cid }); if (!key) return null;
    const c = cid ? this.cust.get(cid) : null;
    const flats = cid ? [...this.units.values()].filter((u) => u.customer_id === cid).map((u) => this.flat(u)).slice(0, 6).join("; ") : this.flat(this.units.get(o.unit_id || 0));
    return { key, customer_id: cid, unit_id: o.unit_id || null, name: c?.full_name || o.name || "", flats, phone: o.phone || last10(c?.phone), email: o.email || c?.email || "" };
  }
  // Our own mailboxes and numbers are nobody's: customercare3@ writes about many customers, and taking it for one person joined two
  // customers' deeds under one query (26 Dec 2026).
  company(it: Item) { return isOurs(it.email) || this.ours.has(it.phone); }
  async of(it: Item): Promise<Person | null> {
    if (isOurs(it.email)) return null;
    if (it.customer_id || it.unit_id) return this.make(it);
    if (it.phone) {
      if (!this.phones.has(it.phone)) {
        const { data, error } = await this.db.schema("postsales").rpc("identify_by_phone", { p_l10: it.phone });
        if (error) throw new Error("identify_by_phone: " + error.message);
        this.phones.set(it.phone, (data || [])[0] || {});
      }
      const m = this.phones.get(it.phone);
      if (m.outcome === "single") return this.make({ ...it, customer_id: m.customer_id, unit_id: m.unit_id, name: m.contact_name || it.name });
    }
    if (this.ours.has(it.phone)) return null;            // after the buyer records: a colleague can be a buyer too
    const hits = this.byEmail.get(it.email) || [];
    const custs = [...new Set(hits.map((h) => h.customer_id).filter(Boolean))], units = [...new Set(hits.map((h) => h.unit_id).filter(Boolean))];
    if (custs.length === 1) return this.make({ ...it, customer_id: custs[0], name: hits[0].name });
    if (!custs.length && units.length === 1) return this.make({ ...it, unit_id: units[0], name: hits[0].name });
    return this.make(it);
  }
}

/* ------------------------------------------------------------------ filing one contact under its query */
const isOpen = (q: Query) => !q.closed;
function refresh(q: Query) {
  q.closed = q.tix.length > 0 && q.tix.every((t) => t.closed);
  q.tickets = q.tix.map((t) => `ticket #${t.number} (${t.status})`).join(", ");
}
function newQuery(f: Finding, it: Item, p: Person, ref: number): Query {
  return { id: null, ref, person_key: p.key, subject: f.subject, summary: f.summary, category: f.category, urgency: f.urgency, next_step: f.next_step,
    first_at: it.at, last_at: it.at, tickets: "", closed: false, maybe: f.maybe, came_back: false, settled: !f.pending, links: [], tix: [], cited: it.cited, dirty: true };
}
// every ticket of the query was already closed when the customer contacted us again, and there is something left to do
function cameBack(q: Query, it: Item, f: Finding) {
  return q.closed && f.pending && !it.zoho && q.tix.every((t) => t.closed_at && Date.parse(it.at) > Date.parse(t.closed_at));
}
type Filed = { verdict: "query" | "none"; reason: string };

async function fileItem(it: Item, p: Person, qs: Query[], ref: () => number): Promise<Filed> {
  const offered = qs.filter((q) => isOpen(q) || Date.parse(it.at) - Date.parse(q.last_at) < CLOSED_DAYS * DAY).sort((a, b) => a.last_at < b.last_at ? 1 : -1).slice(0, 15);
  const res = parseFindings(await openai(buildPrompt({ channel: it.channel, when: ist(it.at), who: p.name, flats: p.flats, text: it.text }, offered, istDay)), offered);
  if (!res.ok) throw new Error(res.why);
  // our own bot wrote which ticket its note is about: that settles it, whatever the wording
  // (the note can reach us before or after the ticket itself)
  const issues = it.zoho ? res.issues.slice(0, 1) : res.issues;
  const cited = pickCited(issues, (it.zoho ? qs.filter((q) => q.cited.includes(it.zoho!.number)) : qs.filter((q) => q.tix.some((t) => it.cited.includes(t.number)))).map((q) => q.ref));
  let main: Query | null = null;
  for (const [i, f] of issues.entries()) {
    if (i === 0 && cited && !cited.sure && f.same_as == null) f.maybe = cited.ref;
    let q = i === 0 && cited?.sure ? qs.find((x) => x.ref === cited.ref) : f.same_as != null ? qs.find((x) => x.ref === f.same_as) : undefined;
    if (!q) {
      if (!f.pending && !it.zoho) continue;                       // finished on the spot and never seen before: nothing to hold
      q = newQuery(f, it, p, ref()); qs.push(q);
    } else {
      if (cameBack(q, it, f)) q.came_back = true;
      if (it.at >= q.last_at) { q.settled = !f.pending; q.summary = f.summary; q.last_at = it.at; if (f.next_step) q.next_step = f.next_step; if (f.urgency === "high") q.urgency = "high"; }
      if (it.at < q.first_at) q.first_at = it.at;
      q.cited = [...new Set([...q.cited, ...it.cited])]; q.dirty = true;
    }
    if (!q.links.some((l) => l.channel === it.channel && l.source_id === it.source_id)) q.links.push({ channel: it.channel, source_id: it.source_id, at: it.at, said: f.said, label: it.label });
    main ||= q;
  }
  // A ticket belongs to ONE query: the first issue in it.
  if (it.zoho && main) { main.tix.push(it.zoho); refresh(main); main.dirty = true; }
  return { verdict: main ? "query" : "none", reason: main ? "" : res.why || "nothing left to do" };
}

async function inBatches<T>(list: T[], n: number, f: (x: T) => Promise<void>) {
  const q = list.slice(); await Promise.all(Array.from({ length: n }, async () => { for (let x = q.shift(); x !== undefined; x = q.shift()) await f(x); }));
}

/* ------------------------------------------------------------------ preview: real data, nothing saved */
async function preview(db: any, body: any) {
  const t0 = Date.now(), since = new Date(Date.now() - Math.min(Number(body.days) || 30, 60) * DAY).toISOString();
  const z = await zohoOpen(db), people = new People(db);
  const [zo, ca, wa] = await Promise.all([readZoho(db, z, since), readCalls(db, since), readWhatsApp(db, since, new Set()), people.load()]);
  const all = [...zo, ...ca, ...wa], groups = new Map<string, { p: Person; items: Item[] }>(); let nobody = 0;
  await inBatches(all, 8, async (it) => {
    const p = await people.of(it); if (!p) { nobody++; return; }
    const g = groups.get(p.key) || { p, items: [] }; g.items.push(it); groups.set(p.key, g);
  });
  const chan = (g: any) => new Set(g.items.map((i: Item) => i.channel)).size;
  const only: string[] = Array.isArray(body.only) ? body.only.map(String) : [];      // just these people, by key
  const list = [...groups.values()].filter((g) => !only.length || only.includes(g.p.key)).sort((a, b) => chan(b) - chan(a) || b.items.length - a.items.length);
  const count = { items: all.length, zoho: zo.length, portal: zo.filter((i) => i.channel === "portal").length, calls: ca.length, whatsapp: wa.length, nobody, people: list.length,
    on_record: list.filter((g) => /^[cu]:/.test(g.p.key)).length, more_than_one_channel: list.filter((g) => chan(g) > 1).length,
    with_two_open_tickets: list.filter((g) => g.items.filter((i) => i.zoho && !i.zoho.closed).length > 1).length, ms: 0 };
  const pick = list.slice(Number(body.skip) || 0, (Number(body.skip) || 0) + Math.min(Number(body.people) || 0, 30)), out: any[] = [];
  await inBatches(pick, 6, async (g) => {
    const qs: Query[] = [], none: any[] = []; let n = 0; const errors: string[] = [];
    for (const it of g.items.sort((a, b) => a.at < b.at ? -1 : 1).slice(-(Number(body.per) || 14))) {
      if (Date.now() - t0 > BUDGET_MS) { errors.push("out of time"); break; }
      try { await fillText(db, z, it); const r = await fileItem(it, g.p, qs, () => ++n); if (r.verdict === "none") none.push([it.channel, istDay(it.at), it.label, r.reason]); }
      catch (e) { errors.push(it.channel + " " + it.label + ": " + String((e as Error).message)); }
    }
    out.push({ who: g.p.name, key: g.p.key[0], channels: chan(g), items: g.items.length, none, errors,
      queries: qs.map((q) => ({ ref: q.ref, cat: q.category, urg: q.urgency, subject: q.subject, summary: q.summary, tickets: q.tickets, maybe: q.maybe, came_back: q.came_back, links: q.links.map((l) => [l.channel, istDay(l.at), l.label, l.said]) })) });
  });
  count.ms = Date.now() - t0;
  return { ok: true, model: MODEL, count, out };
}

/* ------------------------------------------------------------------ the cron's run */
const post = (db: any) => db.schema("postsales");
const must = (r: any, what: string) => { if (r.error) throw new Error(what + ": " + r.error.message); return r.data; };

// what we already hold for one person, as fileItem wants it; the id is the number OpenAI sees
async function loadQueries(db: any, key: string): Promise<Query[]> {
  const rows = must(await post(db).from("customer_queries").select("*, query_links(*), query_tickets(*)").eq("person_key", key).order("last_at", { ascending: false }).limit(60), "queries");
  return (rows || []).map((r: any) => {
    const q: Query = { id: r.id, ref: r.id, person_key: r.person_key, subject: r.subject, summary: r.summary, category: r.category || "Other", urgency: r.urgency, next_step: r.next_step || "",
      first_at: r.first_at, last_at: r.last_at, tickets: "", closed: false, maybe: r.maybe_same_as, came_back: r.came_back, settled: r.settled, cited: r.cited || [], dirty: false,
      links: (r.query_links || []).map((l: any) => ({ channel: l.channel, source_id: l.source_id, at: l.at, said: l.said || "", label: l.label || "" })),
      tix: (r.query_tickets || []).map((t: any) => ({ id: t.zoho_ticket_id, number: t.number || "", status: t.status || "", closed: t.closed, closed_at: t.closed_time, subject: t.subject || "", created: t.created_time, url: t.url || "" })) };
    refresh(q); return q;
  });
}

// Zoho's own status of the tickets we hold: from the list just read, and a few of the rest, longest unchecked first.
async function refreshTickets(db: any, z: Zoho, zo: Item[]) {
  const have = await pages(() => post(db).from("query_tickets").select("zoho_ticket_id,status,closed,checked_at").order("zoho_ticket_id"));
  const now = new Map(zo.filter((i) => i.zoho).map((i) => [i.zoho!.id, i.zoho!])); let changed = 0;
  const save = async (id: string, status: string, closed: boolean, closed_time: string | null) => {
    must(await post(db).from("query_tickets").update({ status, closed, closed_time, checked_at: new Date().toISOString() }).eq("zoho_ticket_id", id), "ticket status");
  };
  for (const t of have) { const n = now.get(t.zoho_ticket_id); if (n && n.status !== t.status) { await save(n.id, n.status, n.closed, n.closed_at); changed++; } }
  const rest = have.filter((t) => !t.closed && !now.has(t.zoho_ticket_id)).sort((a, b) => a.checked_at < b.checked_at ? -1 : 1).slice(0, 15);
  await inBatches(rest, 5, async (t) => {
    try { const m = await zget(z, "/tickets/" + t.zoho_ticket_id); const n = zMeta(m); if (n.status !== t.status) changed++; await save(n.id, n.status, n.closed || notTicket(n.status), n.closed_at); }
    catch (e) { if ((e as ServiceDown).status === 404) await save(t.zoho_ticket_id, "Removed in Zoho Desk", true, null); }
  });
  return changed;
}

async function work(db: any) {
  const t0 = Date.now();
  if (must(await post(db).rpc("query_work_claim"), "claim") !== true) return { ok: true, skipped: "another run is still going" };
  try {
    const { data: bf } = await post(db).from("call_intel_settings").select("value").eq("key", "queries_backfill").maybeSingle();
    const first = bf?.value !== "done";       // the first runs reach back two months, so tickets already open are known
    const since = new Date(t0 - (first ? 60 : WINDOW_DAYS) * DAY).toISOString();
    const led = await pages(() => post(db).from("query_intake").select("channel,source_id,verdict,tries").gte("updated_at", since).order("channel").order("source_id"));
    const done = new Set<string>(led.filter((l) => l.verdict || l.tries >= MAX_TRIES).map((l) => (l.channel === "portal" ? "zoho" : l.channel) + ":" + l.source_id));
    const z = await zohoOpen(db), people = new People(db);
    const [zo, ca, wa] = await Promise.all([readZoho(db, z, since), readCalls(db, first ? new Date(t0 - 30 * DAY).toISOString() : since), readWhatsApp(db, since, done), people.load()]);
    const changed = await refreshTickets(db, z, zo);
    const todo = [...zo, ...ca, ...wa].filter((i) => !done.has((i.channel === "portal" ? "zoho" : i.channel) + ":" + i.source_id)).sort((a, b) => a.at < b.at ? -1 : 1);
    const groups = new Map<string, { p: Person | null; items: Item[] }>();
    await inBatches(todo.slice(0, 120), 8, async (it) => {
      const p = await people.of(it), k = p?.key || "none";
      const g = groups.get(k) || { p, items: [] }; g.items.push(it); groups.set(k, g);
    });
    let filed = 0, none = 0, failed = 0, down = "", zohoLeft = todo.filter((i) => i.zoho).length;
    await inBatches([...groups.values()], 6, async (g) => {
      const qs = g.p ? await loadQueries(db, g.p.key) : [];
      let tmp = 0;
      for (const it of g.items.sort((a, b) => a.at < b.at ? -1 : 1)) {
        if (down || Date.now() - t0 > BUDGET_MS) return;
        try {
          let r: Filed = { verdict: "none", reason: people.company(it) ? "sent from one of our own addresses or numbers" : "no phone or email to tell whose it is" };
          if (g.p) { await fillText(db, z, it); r = await fileItem(it, g.p, qs, () => --tmp); }
          const dirty = qs.filter((q) => q.dirty);
          const ids = must(await post(db).rpc("query_save", { p: { person: g.p || {}, item: { channel: it.channel, at: it.at }, intake: it.all_ids, verdict: r.verdict, reason: r.reason,
            queries: dirty.map((q) => ({ id: q.id, ref: q.ref, maybe_id: q.maybe, subject: q.subject, summary: q.summary, next_step: q.next_step, category: q.category, urgency: q.urgency,
              came_back: q.came_back, settled: q.settled, cited: q.cited, first_at: q.first_at, last_at: q.last_at, links: q.links, tix: q.tix })) } }), "save");
          for (const q of dirty) { q.id = q.ref = Number(ids[String(q.ref)]); q.dirty = false; }
          if (r.verdict === "query") filed++; else none++;
          if (it.zoho) zohoLeft--;
        } catch (e) {
          const why = String((e as Error)?.message || e);
          if (e instanceof ServiceDown) { down = why; return; }
          failed++; await post(db).rpc("query_failed", { p_channel: it.channel, p_ids: it.all_ids, p_at: it.at, p_error: why });
          return;     // what is in memory may be half changed: this person's later contacts wait for the next run
        }
      }
    });
    if (first && !down && !todo.length) await post(db).from("call_intel_settings").upsert({ key: "queries_backfill", value: "done", changed_at: new Date().toISOString() });
    // A ticket the customer's own email made must be sorted first, or we could raise a second one beside it.
    let raised = 0, noted = 0, history = 0, fin = { resolved: [] as string[], assigned: [] as string[] }, begun = { started: [] as string[], assigned: [] as string[] }; const trouble: string[] = [], spam: string[] = [];
    try {
      if (!down && !zohoLeft) for (const id of must(await post(db).rpc("query_auto_due"), "tickets due") || []) {
        if (Date.now() - t0 > BUDGET_MS) break;
        const c = must(await post(db).rpc("query_claim_auto", { p_id: id }), "ticket " + id);
        if (!c) continue;
        const r = await makeTicket(db, z, Number(id), c, c.subject, c.description);
        if (r.error) trouble.push(r.error); else raised++;
      }
      if (!down) noted = await writeNotes(db, z, t0, trouble, spam);
      // only when every contact is sorted, so a complaint that has just come in is not missed
      if (!down && !failed && filed + none >= todo.length) { fin = await checkResolved(db, z, t0, trouble, { apply: true }); begun = await checkStarted(db, z, t0, trouble, { apply: true }); }
      if (!down) history = await writeHistory(db, z, t0, trouble, { apply: true });
    } catch (e) { trouble.push(String((e as Error)?.message || e)); }
    const out = { ok: !down && !trouble.length, raised, noted, history, resolved: fin.resolved.length ? fin.resolved : undefined, under_process: begun.started.length ? begun.started : undefined, assigned: fin.assigned.length + begun.assigned.length ? [...fin.assigned, ...begun.assigned] : undefined, waiting: todo.length, filed, none, failed, statuses_changed: changed, first, in_zoho_spam: spam.length ? spam : undefined, error: down || trouble.slice(0, 3).join("; ") || undefined, ms: Date.now() - t0 };
    console.log(JSON.stringify(out)); return out;
  } finally { await post(db).rpc("query_work_release"); }
}

/* ------------------------------------------------------------------ the private note on the Zoho Desk ticket */
const WAY: Record<string, string> = { call: "Phone call", whatsapp: "WhatsApp", zoho: "Zoho ticket", portal: "Portal ticket" };
async function writeNotes(db: any, z: Zoho, t0: number, trouble: string[], spam: string[]) {
  let n = 0;
  for (const d of must(await post(db).rpc("query_notes_due"), "notes due") || []) {
    if (Date.now() - t0 > BUDGET_MS + 15_000) break;
    const links = d.links.slice(-15), more = d.links.length - links.length;
    const content = ["JAIN-E: this customer has also contacted us about this same issue.", "",
      ...links.map((l: any) => `- ${WAY[l.channel] || l.channel}, ${ist(l.at)}${l.label ? " (" + l.label + ")" : ""}: ${l.said || ""}`),
      ...(more > 0 ? [`- and ${more} earlier`] : []), "", "Matched by phone or email, and by subject. The full conversation is in JAIN-E, Customer 360."].join("\n");
    must(await post(db).rpc("query_noted", { p_ticket: d.zoho_ticket_id, p_links: d.links, p_ok: true }), "note");
    let why = "";
    try {
      const r = await fetch(`${z.base}/tickets/${d.zoho_ticket_id}/comments`, { method: "POST", headers: z.headers, signal: AbortSignal.timeout(20_000), body: JSON.stringify({ content, contentType: "plainText", isPublic: false }) });
      if (!r.ok) why = `Zoho ${r.status} ${JSON.stringify(await r.json().catch(() => ({}))).slice(0, 150)}`;
    } catch (e) { why = String((e as Error)?.message || e); }
    // Zoho takes no note on a ticket it holds as spam. Not a fault of the run: tried again quietly until someone marks it "not spam".
    if (/marked as spam/i.test(why)) { await post(db).rpc("query_noted", { p_ticket: d.zoho_ticket_id, p_links: d.links, p_ok: false }); spam.push("#" + d.number); continue; }
    if (why) { await post(db).rpc("query_noted", { p_ticket: d.zoho_ticket_id, p_links: d.links, p_ok: false }); trouble.push(`Note on #${d.number}: ${why}`); if (trouble.length > 2) break; }
    else n++;
  }
  return n;
}

/* ------------------------------------------------------------------ the customer's whole history on the ticket
   'queries_history_notes' keeps, for each ticket, the id of its note and a fingerprint of the words, so an unchanged history costs no call. */
const NOTES_A_RUN = 25;
async function writeHistory(db: any, z: Zoho, t0: number, trouble: string[], o: { apply: boolean; only?: string[]; seen?: any[] }): Promise<number> {
  const cfg = must(await post(db).from("call_intel_settings").select("key,value").in("key", ["queries_history", "queries_history_notes"]), "settings") || [];
  const val = (k: string) => cfg.find((c: any) => c.key === k)?.value;
  if (!o.only?.length && o.apply && val("queries_history") !== "on") return 0;
  let kept: Record<string, string> = {}; try { kept = JSON.parse(val("queries_history_notes") || "{}"); } catch { /* the notes are found again in Zoho */ }
  const tickets = await pages(() => post(db).from("query_tickets").select("zoho_ticket_id,number,subject,status,closed,created_time,customer_queries(person_key,hidden)").order("zoho_ticket_id"));
  const open = tickets.filter((t) => !t.closed && t.customer_queries && !t.customer_queries.hidden && (!o.only?.length || o.only.includes(t.number)));
  const keys = [...new Set(open.map((t) => t.customer_queries.person_key))], intake: any[] = [];
  for (let i = 0; i < keys.length; i += 50) intake.push(...await pages(() => post(db).from("query_intake").select("channel,source_id,person_key")
    .in("person_key", keys.slice(i, i + 50)).in("channel", ["call", "whatsapp"]).not("verdict", "is", null).order("channel").order("source_id")));
  const read = async (channel: string, table: string, cols: string, id: string) => {
    const ids = intake.filter((i) => i.channel === channel).map((i) => i.source_id), out = new Map<string, any>();
    for (let i = 0; i < ids.length; i += 100) for (const r of must(await post(db).from(table).select(cols).in(id, ids.slice(i, i + 100)), table) || []) out.set(String(r[id]), r);
    return out;
  };
  const [calls, chats] = await Promise.all([read("call", "agent_calls", "call_id,start_time,inbound,agent_name,duration_sec,transcript_summary", "call_id"),
    read("whatsapp", "wa_chat_messages", "id,direction,body,kind,media_name,sent_at,wa_profile", "id")]);
  const words = new Map<string, string>();
  for (const k of keys) {
    const es: Entry[] = [], days = new Map<string, any[]>();
    for (const i of intake.filter((x) => x.person_key === k)) {
      if (i.channel === "call") {
        const c = calls.get(i.source_id); if (!c) continue;
        const s = Number(c.duration_sec) || 0;
        es.push({ at: c.start_time, kind: "call", text: c.transcript_summary || "(no summary)",
          head: [c.inbound ? "customer called" : "we called", c.agent_name, s ? (s < 60 ? s + " sec" : Math.round(s / 60) + " min") : ""].filter(Boolean).join(" | ") });
      } else {
        const m = chats.get(i.source_id); if (!m) continue;
        if (m.kind === "query_summary") es.push({ at: m.sent_at, kind: "whatsapp", head: "note by the WhatsApp bot", text: m.body || "" });
        else { const d = istDay(m.sent_at) + m.sent_at.slice(0, 4); days.set(d, [...(days.get(d) || []), m]); }
      }
    }
    if (!es.length && !days.size) continue;       // only e-mails: they are in Zoho Desk already
    for (const ms of days.values()) {
      ms.sort((a, b) => a.sent_at < b.sent_at ? -1 : 1);
      es.push({ at: ms[0].sent_at, kind: "whatsapp", head: ms[0].wa_profile || "", text: ms.map((m) => `${m.direction === "out" ? "We" : "Customer"}: ${String(m.body || "(" + (m.media_name || m.kind) + ")").slice(0, 500)}`).join("\n") });
    }
    for (const t of tickets) if (t.customer_queries?.person_key === k) es.push({ at: t.created_time, kind: "ticket", head: `#${t.number} | ${t.closed ? "closed" : "open"}`, text: t.subject || "" });
    words.set(k, historyText(es, ist));
  }
  const due = open.map((t) => ({ t, text: words.get(t.customer_queries.person_key) || "" })).filter((d) => d.text && (kept[d.t.zoho_ticket_id] || "").split("|")[1] !== mark(d.text));
  if (o.seen) o.seen.push(...due.map((d) => ({ number: d.t.number, length: d.text.length, text: o.only?.length ? d.text : undefined })));
  if (!o.apply || !due.length) return 0;
  let n = 0, bad = 0;
  try {
    await inBatches(due.slice(0, NOTES_A_RUN), 2, async ({ t, text }) => {
      if (Date.now() - t0 > BUDGET_MS + 15_000 || bad > 2) return;
      const id = t.zoho_ticket_id, url = `${z.base}/tickets/${id}/comments`, body = JSON.stringify({ content: text, contentType: "plainText", isPublic: false });
      try {
        // not known here (new, or the list was lost): it may still be on the ticket, and there must never be two
        let note = (kept[id] || "").split("|")[0] || String(((await zget(z, `/tickets/${id}/comments?limit=50`)).data || []).find((c: any) => plainText(c.content || "").startsWith(HISTORY_START))?.id || "");
        const send = (u: string, method: string) => fetch(u, { method, headers: z.headers, signal: AbortSignal.timeout(20_000), body });
        let r = await send(note ? url + "/" + note : url, note ? "PATCH" : "POST");
        if (note && r.status === 404) { await r.body?.cancel(); note = ""; r = await send(url, "POST"); }       // somebody deleted it
        const out = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(`Zoho ${r.status} ${JSON.stringify(out).slice(0, 150)}`);
        kept[id] = (note || String(out.id || "")) + "|" + mark(text); n++;
      } catch (e) {
        const why = String((e as Error)?.message || e);
        if (!/marked as spam/i.test(why)) { bad++; trouble.push(`History on #${t.number}: ${why}`); }
      }
    });
  } finally {
    const here = new Set(tickets.map((t) => t.zoho_ticket_id));
    kept = Object.fromEntries(Object.entries(kept).filter(([id]) => here.has(id)));
    must(await post(db).from("call_intel_settings").upsert({ key: "queries_history_notes", value: JSON.stringify(kept), changed_at: new Date().toISOString() }), "history notes");
  }
  return n;
}

/* ------------------------------------------------------------------ marking a finished ticket Resolved
   Looked at again only when a new call or chat of that customer has been sorted since the last look ('queries_resolve_seen'). */
const CHECKS_A_RUN = 6;
const WAIT_MS = 2 * DAY;          // after a document was sent: time for the customer to say it is not the right one
// 'looked at up to', and for a ticket still in those two days '|' and when to look again
const again = (seen: string | undefined, upto: string) => { const [s, until] = (seen || "").split("|"); return upto > s || (!!until && Date.now() > Date.parse(until)); };
const mailOf = (m: any) => (/[^\s<>"]+@[^\s<>"]+/.exec(String(m.fromEmailAddress || "")) || [""])[0];
async function zohoAgents(z: Zoho): Promise<Agent[]> {
  return ((await zget(z, "/agents?limit=200")).data || []).map((a: any) => ({ id: String(a.id), name: String(a.name || [a.firstName, a.lastName].filter(Boolean).join(" ")), email: String(a.emailId || ""), active: a.status === "ACTIVE" }));
}
async function zset(z: Zoho, id: string, what: Record<string, string>): Promise<any> {
  const r = await fetch(`${z.base}/tickets/${id}`, { method: "PATCH", headers: z.headers, signal: AbortSignal.timeout(20_000), body: JSON.stringify(what) });
  const o = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`Zoho ${r.status} ${JSON.stringify(o).slice(0, 200)}`); return o;
}
// Owner in one run, Resolved in a later one. Zoho mails the new owner, that mail comes back into the ticket some 15 seconds later, and
// Zoho takes it for a reply: a ticket already Resolved is then REOPENED and the customer is told so (seen on 27 Dec 2026). For the
// same reason an owner is never set on a ticket that is already closed.
const OWNER_REST_MS = 8 * 60e3;
// one ticket as it stands in Zoho Desk now, with its e-mails and staff notes
async function readTicket(z: Zoho, t: any, open: any[]) {
  const q = t.customer_queries;
  // one after the other: Zoho Desk allows only a few requests at the same moment
  const now = await zget(z, "/tickets/" + t.zoho_ticket_id), th = await zget(z, `/tickets/${t.zoho_ticket_id}/threads?limit=100`), co = await zget(z, `/tickets/${t.zoho_ticket_id}/comments?limit=50`);
  // "in" is not always the customer: Zoho's own mails to staff come in too, and so does the text of a ticket JAIN-E raised
  const who = (m: any) => m.direction === "out" ? "Company" : isOurs(mailOf(m)) || /@([a-z0-9-]+\.)*zohodesk\.[a-z.]+$/i.test(mailOf(m)) ? "Office mail"
    : q.raised_at && Math.abs(Date.parse(m.createdTime) - Date.parse(t.created_time)) < 10 * 60e3 ? "Ticket text" : "Customer";
  const mail = [...(th.data || []).map((m: any) => ({ at: m.createdTime, who: who(m), text: plainText(m.summary || "") })),
    ...(co.data || []).map((m: any) => ({ at: m.commentedTime, who: "Staff note", text: plainText(m.content || "") })).filter((m: any) => !/^JAIN-E:/.test(m.text))]
    .sort((a, b) => a.at < b.at ? -1 : 1);
  const f: TicketFacts = { number: t.number, subject: t.subject, status: now.status, made: ist(t.created_time), summary: `${q.subject}. ${q.summary}`,
    mail: mail.slice(-12).map((m) => `[${ist(m.at)}] ${m.who}: ${m.text.slice(0, 700)}`).join("\n"),
    others: open.filter((x) => x.customer_queries.person_key === q.person_key && x.query_id !== t.query_id).map((x) => x.customer_queries.subject) };
  const told = (co.data || []).filter((m: any) => plainText(m.content || "").startsWith(STARTED_NOTE)).map((m: any) => Date.parse(m.commentedTime)).sort((a: number, b: number) => b - a)[0] || 0;
  return { now, mail, f, told };
}
async function checkResolved(db: any, z: Zoho, t0: number, trouble: string[], o: { apply: boolean; only?: string[]; seen?: any[]; closed?: boolean; all?: boolean }): Promise<{ resolved: string[]; assigned: string[] }> {
  const cfg = must(await post(db).from("call_intel_settings").select("key,value").in("key", ["queries_resolve", "queries_resolve_seen"]), "settings") || [];
  const val = (k: string) => cfg.find((c: any) => c.key === k)?.value;
  if (o.apply && val("queries_resolve") !== "on") return { resolved: [], assigned: [] };
  let looked: Record<string, string> = {}; try { looked = JSON.parse(val("queries_resolve_seen") || "{}"); } catch { /* start again */ }
  const open = (await pages(() => post(db).from("query_tickets").select("zoho_ticket_id,number,subject,status,created_time,query_id,customer_queries(person_key,subject,summary,first_at,hidden,raised_at)").eq("closed", !o.apply && o.closed === true).order("zoho_ticket_id")))
    .filter((t) => t.customer_queries && !t.customer_queries.hidden && (!o.only?.length || o.only.includes(t.number)));
  const keys = [...new Set(open.map((t) => t.customer_queries.person_key))], intake: any[] = [];
  for (let i = 0; i < keys.length; i += 50) intake.push(...await pages(() => post(db).from("query_intake").select("channel,source_id,at,person_key,updated_at")
    .in("person_key", keys.slice(i, i + 50)).in("channel", ["call", "whatsapp"]).not("verdict", "is", null).order("at").order("source_id")));
  const due = open.map((t) => {
    const q = t.customer_queries, mine = intake.filter((i) => i.person_key === q.person_key && Date.parse(i.at) >= Date.parse(q.first_at));
    return { t, q, mine, upto: mine.reduce((m, i) => i.updated_at > m ? i.updated_at : m, "") };
  }).filter((d) => (o.all && d.mine.length || d.mine.some((i) => Date.parse(i.at) > Date.parse(d.q.first_at))) && (!o.apply || again(looked[d.t.zoho_ticket_id], d.upto)))
    .sort((a, b) => a.upto < b.upto ? -1 : 1).slice(0, o.apply ? CHECKS_A_RUN : 25);
  const done: string[] = [], assigned: string[] = []; let agents: Promise<Agent[]> | null = null;
  await inBatches(due, 4, async ({ t, q, mine, upto }) => {
    if (Date.now() - t0 > BUDGET_MS) return;
    try {
      const talks = await readTalks(db, mine);
      const { now, mail, f } = await readTicket(z, t, open);
      const v = parseVerdict(await openai(resolvePrompt(f, talks)), talks);
      if (!v) throw new Error("the reply was not the JSON asked for");
      let why = v.left || v.reason;
      if (v.resolved) { const d = parseDoubt(await openai(doubtPrompt(f, talks, v))); if (d.keep) { v.resolved = false; why = "second reading: " + d.why; } }
      const src = talks.find((x) => x.n === v.source);
      // the customer wrote on the ticket itself after the words that show it was finished
      if (v.resolved && mail.some((m) => m.who === "Customer" && Date.parse(m.at) > Date.parse(src!.at))) { v.resolved = false; why = "the customer e-mailed again afterwards"; }
      let until = "";
      if (v.resolved && v.wait && Date.now() - Date.parse(src!.at) < WAIT_MS) { v.resolved = false; until = new Date(Date.parse(src!.at) + WAIT_MS).toISOString(); why = "document sent; looked at again after two days"; }
      const team = v.resolved && !now.assigneeId ? await (agents ||= zohoAgents(z)) : [];
      const spoke = team.length ? await ownerFor(db, z, t.query_id, team) || pickAgent(src!.by, team) : null;
      if (v.resolved && !now.assigneeId && !spoke) throw new Error("it is finished, but it has no owner and it is not clear who to assign it to. Assign it in Zoho Desk");
      if (o.seen) o.seen.push({ owner: now.assigneeId ? "has one" : spoke?.name || "", number: t.number, status: now.status, subject: q.subject, contacts: talks.length, resolved: v.resolved, why, reason: v.reason, quote: v.quote, from: src ? `${src.kind} ${src.when}` : "" });
      if (!o.apply) return;
      if (v.resolved && spoke && !zClosed(now.status) && !notTicket(now.status)) {
        await zset(z, t.zoho_ticket_id, { assigneeId: spoke.id });
        assigned.push(`#${t.number} to ${spoke.name}`); until = new Date(Date.now() + OWNER_REST_MS).toISOString();
      } else if (v.resolved && !zClosed(now.status) && !notTicket(now.status)) {
        const out = await zset(z, t.zoho_ticket_id, { status: "Resolved" });
        done.push("#" + t.number);
        must(await post(db).from("query_tickets").update({ status: "Resolved", closed: true, closed_time: out.closedTime || new Date().toISOString(), checked_at: new Date().toISOString() }).eq("zoho_ticket_id", t.zoho_ticket_id), "ticket status");
        const content = `JAIN-E: marked Resolved automatically.\n\nWhy: ${v.reason}\nFrom the ${src!.kind === "call" ? "phone call" : "WhatsApp chat"} of ${src!.when}: "${v.quote}"\n\nIf this is wrong, please reopen the ticket. JAIN-E will not close it again unless the customer contacts us again.`;
        const c = await fetch(`${z.base}/tickets/${t.zoho_ticket_id}/comments`, { method: "POST", headers: z.headers, signal: AbortSignal.timeout(20_000), body: JSON.stringify({ content, contentType: "plainText", isPublic: false }) });
        if (!c.ok) trouble.push(`#${t.number} was marked Resolved but the note was refused: Zoho ${c.status}`);
      }
      looked[t.zoho_ticket_id] = until ? upto + "|" + until : upto;
    } catch (e) {
      const why = String((e as Error)?.message || e);
      looked[t.zoho_ticket_id] = upto + "|" + new Date(Date.now() + 36e5).toISOString();     // again in an hour, not in every run
      if (!/marked as spam/i.test(why)) trouble.push(`Resolved check on #${t.number}: ${why}`);
    }
  });
  if (o.apply && due.length) {
    // kept for closed tickets too: one that staff reopen is not closed again on the same old call
    const keep = Object.fromEntries(Object.entries(looked).sort((a, b) => a[1] < b[1] ? 1 : -1).slice(0, 2000));
    must(await post(db).from("call_intel_settings").upsert({ key: "queries_resolve_seen", value: JSON.stringify(keep), changed_at: new Date().toISOString() }), "looked at");
  }
  return { resolved: done, assigned };
}

/* ------------------------------------------------------------------ marking a ticket Under Process
   Only from Open or Allocated, and only on words in a call or chat (resolve.ts). Never backwards, and never twice on the same proof: when
   staff set it back, something newer than our note has to be said. A ticket nobody owns gets its owner first, because Zoho Desk itself turns
   a ticket to Allocated a moment after an owner is set and would undo a status set together with it. */
const STARTED_NOTE = "JAIN-E: marked Under Process automatically.";
const notStarted = (s: string) => /^(open|allocated)$/i.test(String(s || "").trim());
async function checkStarted(db: any, z: Zoho, t0: number, trouble: string[], o: { apply: boolean; only?: string[]; seen?: any[] }): Promise<{ started: string[]; assigned: string[] }> {
  const cfg = must(await post(db).from("call_intel_settings").select("key,value").in("key", ["queries_started", "queries_started_seen", "queries_resolve_seen"]), "settings") || [];
  const val = (k: string) => cfg.find((c: any) => c.key === k)?.value, list = (k: string): Record<string, string> => { try { return JSON.parse(val(k) || "{}"); } catch { return {}; } };
  if (o.apply && val("queries_started") !== "on") return { started: [], assigned: [] };
  const looked = list("queries_started_seen"), closing = list("queries_resolve_seen");
  // given an owner a moment ago because it is finished: the next run marks it Resolved
  const soon = (id: string) => { const until = Date.parse((closing[id] || "").split("|")[1] || ""); return until > Date.now() - OWNER_REST_MS && until < Date.now() + OWNER_REST_MS; };
  const open = (await pages(() => post(db).from("query_tickets").select("zoho_ticket_id,number,subject,status,created_time,query_id,customer_queries(person_key,subject,summary,first_at,hidden,raised_at)").eq("closed", false).order("zoho_ticket_id")))
    .filter((t) => t.customer_queries && !t.customer_queries.hidden);
  const mayBe = open.filter((t) => notStarted(t.status) && (!o.only?.length || o.only.includes(t.number)) && !(o.apply && soon(t.zoho_ticket_id)));
  const keys = [...new Set(mayBe.map((t) => t.customer_queries.person_key))], intake: any[] = [];
  for (let i = 0; i < keys.length; i += 50) intake.push(...await pages(() => post(db).from("query_intake").select("channel,source_id,at,person_key,updated_at")
    .in("person_key", keys.slice(i, i + 50)).in("channel", ["call", "whatsapp"]).not("verdict", "is", null).order("at").order("source_id")));
  const due = mayBe.map((t) => {
    const q = t.customer_queries, mine = intake.filter((i) => i.person_key === q.person_key && Date.parse(i.at) >= Date.parse(q.first_at));
    return { t, mine, upto: mine.reduce((m, i) => i.updated_at > m ? i.updated_at : m, "") };
  }).filter((d) => d.mine.length && (!o.apply || again(looked[d.t.zoho_ticket_id], d.upto))).sort((a, b) => a.upto < b.upto ? -1 : 1).slice(0, o.apply ? CHECKS_A_RUN : 25);
  const done: string[] = [], assigned: string[] = []; let agents: Promise<Agent[]> | null = null;
  await inBatches(due, 4, async ({ t, mine, upto }) => {
    if (Date.now() - t0 > BUDGET_MS) return;
    const id = t.zoho_ticket_id;
    try {
      const talks = await readTalks(db, mine), { now, f, told } = await readTicket(z, t, open);
      if (o.apply && now.isSpam) { looked[id] = upto + "|" + new Date(Date.now() + 36e5).toISOString(); return; }     // Zoho Desk refuses any change to it
      const v = parseStarted(await openai(startedPrompt(f, talks)), talks);
      if (!v) throw new Error("the reply was not the JSON asked for");
      const src = talks.find((x) => x.n === v.source);
      if (v.started && Date.parse(src!.at) <= told) { v.started = false; v.reason = "already marked once on this proof, and set back by staff"; }
      const owner = v.started && !now.assigneeId ? await ownerFor(db, z, t.query_id, await (agents ||= zohoAgents(z))) : null;
      if (v.started && !now.assigneeId && !owner) { v.started = false; v.reason = "work has started, but it has no owner and it is not clear who to assign it to"; }
      if (o.seen) o.seen.push({ number: t.number, status: now.status, subject: t.customer_queries.subject, contacts: talks.length, started: v.started, reason: v.reason, quote: v.quote, from: src ? `${src.kind} ${src.when}` : "", owner: now.assigneeId ? "has one" : owner?.name || "" });
      if (!o.apply) return;
      let until = "";
      // asked again just before writing: staff may have changed it while OpenAI was reading
      if (v.started && notStarted((await zget(z, "/tickets/" + id)).status)) {
        if (owner) {
          await zset(z, id, { assigneeId: owner.id });
          assigned.push(`#${t.number} to ${owner.name}`); until = new Date(Date.now() + OWNER_REST_MS).toISOString();
        } else {
          await zset(z, id, { status: "Under Process" });
          done.push("#" + t.number);
          must(await post(db).from("query_tickets").update({ status: "Under Process", checked_at: new Date().toISOString() }).eq("zoho_ticket_id", id), "ticket status");
          const content = `${STARTED_NOTE}\n\nWhy: ${v.reason}\nFrom the ${src!.kind === "call" ? "phone call" : "WhatsApp chat"} of ${src!.when}: "${v.quote}"\n\nIf this is wrong, please set the status back. JAIN-E will not change it again unless something new is said.`;
          const c = await fetch(`${z.base}/tickets/${id}/comments`, { method: "POST", headers: z.headers, signal: AbortSignal.timeout(20_000), body: JSON.stringify({ content, contentType: "plainText", isPublic: false }) });
          if (!c.ok) trouble.push(`#${t.number} was marked Under Process but the note was refused: Zoho ${c.status}`);
        }
      }
      looked[id] = until ? upto + "|" + until : upto;
    } catch (e) {
      const why = String((e as Error)?.message || e);
      looked[id] = upto + "|" + new Date(Date.now() + 36e5).toISOString();     // again in an hour, not in every run
      if (!/marked as spam/i.test(why)) trouble.push(`Under Process check on #${t.number}: ${why}`);
    }
  });
  if (o.apply && due.length) {
    const keep = Object.fromEntries(Object.entries(looked).sort((a, b) => a[1] < b[1] ? 1 : -1).slice(0, 2000));
    must(await post(db).from("call_intel_settings").upsert({ key: "queries_started_seen", value: JSON.stringify(keep), changed_at: new Date().toISOString() }), "looked at");
  }
  return { started: done, assigned };
}

// the calls and chats themselves, oldest first; the chat of one day is one contact
async function readTalks(db: any, mine: any[]): Promise<(Talk & { at: string; by: { name: string; email: string } })[]> {
  const ids = (c: string) => mine.filter((i) => i.channel === c).map((i) => i.source_id).slice(-80);
  const [ca, wa] = await Promise.all([
    ids("call").length ? post(db).from("agent_calls").select("call_id,start_time,inbound,transcript,transcript_summary,agent_name,agent_email").in("call_id", ids("call")) : { data: [] },
    ids("whatsapp").length ? post(db).from("wa_chat_messages").select("id,direction,body,kind,media_name,sent_at,wa_profile").in("id", ids("whatsapp")).order("sent_at").order("id") : { data: [] },
  ]);
  const out: { kind: Talk["kind"]; at: string; text: string; by: { name: string; email: string } }[] = must(ca, "calls").map((c: any) => ({ kind: "call", at: c.start_time, by: { name: c.agent_name || "", email: c.agent_email || "" }, text: c.transcript || "Summary only: " + (c.transcript_summary || "") }));
  const days = new Map<string, any[]>();
  for (const m of must(wa, "chats")) {
    if (m.kind === "query_summary") out.push({ kind: "note", at: m.sent_at, by: { name: "", email: "" }, text: m.body || "" });
    else days.set(istDay(m.sent_at), [...(days.get(istDay(m.sent_at)) || []), m]);
  }
  for (const ms of days.values()) out.push({ kind: "whatsapp", at: ms[ms.length - 1].sent_at, by: { name: ms[ms.length - 1].wa_profile || "", email: "" },
    text: ms.map((m) => `[${ist(m.sent_at)}] ${m.direction === "out" ? "Company" : "Customer"}: ${m.body || "(" + (m.media_name || m.kind) + ")"}`).join("\n") });
  return out.sort((a, b) => a.at < b.at ? -1 : 1).map((t, i) => ({ ...t, n: i + 1, when: ist(t.at) }));
}

/* ------------------------------------------------------------------ the one ticket, when a person presses the button */
async function raise(db: any, asUser: any, body: any) {
  const id = Number(body.id); if (!id) return j({ error: "Which query?" }, 400);
  const st = await post(asUser).rpc("query_status");
  if (st.error || st.data?.can_act !== true) return j({ error: "You can view this list but not raise tickets from it." }, 403);
  const { data: q } = await post(db).from("customer_queries").select("person_key").eq("id", id).maybeSingle();
  if (!q) return j({ error: "That query is no longer there. Reload the page." }, 404);
  const z = await zohoOpen(db);
  // A ticket for this customer that arrived in the last minutes and is not sorted yet may well be this very issue.
  const people = new People(db);
  const [fresh] = await Promise.all([readZoho(db, z, new Date(Date.now() - DAY).toISOString()), people.load()]);
  const { data: known } = await post(db).from("query_intake").select("source_id").in("source_id", fresh.map((i) => i.source_id)).not("verdict", "is", null);
  const seen = new Set((known || []).map((k: any) => k.source_id));
  for (const i of fresh.filter((x) => !seen.has(x.source_id))) {
    if ((await people.of(i))?.key === q.person_key) return j({ error: `A new Zoho Desk ticket ${i.label} for this customer has just arrived and is being sorted. Look again in 5 minutes, so there are not two tickets.` }, 409);
  }
  const c = await post(asUser).rpc("query_claim_raise", { p_id: id, p_subject: body.subject, p_description: body.description });
  if (c.error) return j({ error: c.error.message }, 400);
  const r = await makeTicket(db, z, id, c.data, body.subject, body.description);
  return r.error ? j({ error: r.error }, 502) : j({ ok: true, ...r });
}

// Who a ticket belongs to: the agent who dealt with the matter most often, in calls and chats; on a tie, the one of the newest contact.
// Not knowing never stops a ticket, it is then made without an owner.
async function ownerFor(db: any, z: Zoho, id: number, known?: Agent[]): Promise<Agent | null> {
  try {
    const links = must(await post(db).from("query_links").select("channel,source_id,at").eq("query_id", id).in("channel", ["call", "whatsapp"]).order("at", { ascending: false }).limit(60), "contacts") || [];
    if (!links.length) return null;
    const ids = (c: string) => links.filter((l: any) => l.channel === c).map((l: any) => l.source_id), calls = ids("call"), chats = ids("whatsapp");
    const who = new Map<string, { name: string; email: string }>();
    if (calls.length) for (const c of must(await post(db).from("agent_calls").select("call_id,agent_name,agent_email").in("call_id", calls), "calls") || []) who.set("call:" + c.call_id, { name: c.agent_name || "", email: c.agent_email || "" });
    if (chats.length) for (const m of must(await post(db).from("wa_chat_messages").select("id,wa_profile").in("id", chats), "chats") || []) who.set("whatsapp:" + m.id, { name: m.wa_profile || "", email: "" });
    const agents = known || await zohoAgents(z), tally = new Map<string, { a: Agent; n: number }>();
    for (const l of links) {                                       // newest first, and the sort keeps that order on a tie
      const w = who.get(l.channel + ":" + l.source_id), a = w && pickAgent(w, agents); if (!a) continue;
      const t = tally.get(a.id) || { a, n: 0 }; t.n++; tally.set(a.id, t);
    }
    return [...tally.values()].sort((x, y) => y.n - x.n)[0]?.a || null;
  } catch (e) { console.error("owner of query " + id + ": " + String((e as Error)?.message || e)); }
  return null;
}

// The Zoho Desk half of a ticket that query_claim has already reserved.
async function makeTicket(db: any, z: Zoho, id: number, who: any, subject: string, description: string): Promise<{ error?: string; number?: string; url?: string; portal?: boolean }> {
  const parts = String(who.name || "Customer").trim().split(/\s+/);
  const payload: any = { subject: String(subject).trim().slice(0, 250), description: String(description).trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>"), channel: who.channel, departmentId: z.dept,
    contact: { firstName: parts.length > 1 ? parts.slice(0, -1).join(" ") : undefined, lastName: parts[parts.length - 1], email: who.email || undefined, phone: who.phone || undefined } };
  // Zoho Desk turns a ticket to Allocated when an owner is set later, but not when it is made with one
  const owner = await ownerFor(db, z, id); if (owner) { payload.assigneeId = owner.id; payload.status = "Allocated"; }
  const send = async () => { const r = await fetch(z.base + "/tickets", { method: "POST", headers: z.headers, body: JSON.stringify(payload) }); return { ok: r.ok, out: await r.json().catch(() => ({})) }; };
  let res;
  try {
    res = await send();
    if (!res.ok && /channel/i.test(JSON.stringify(res.out))) { payload.channel = "Web"; res = await send(); }
    if (!res.ok && payload.status && /status/i.test(JSON.stringify(res.out))) { delete payload.status; res = await send(); }
    if (!res.ok && payload.assigneeId && /assignee/i.test(JSON.stringify(res.out))) { delete payload.assigneeId; delete payload.status; res = await send(); }
  } catch { return { error: "Zoho Desk did not answer, so it is not certain whether the ticket was made. Check Zoho Desk before trying again." }; }   // stays claimed for 3 minutes
  if (!res.ok || !res.out?.id) {
    await post(db).rpc("query_raised", { p_id: id, p_ticket: null });
    return { error: "Zoho Desk refused the ticket: " + [res.out?.message, ...(res.out?.errors || []).map((e: any) => e.fieldName + " " + (e.errorMessage || e.errorType))].filter(Boolean).join("; ") };
  }
  const t = { ...zMeta(res.out), channel: res.out.channel || payload.channel };
  const s = await post(db).rpc("query_raised", { p_id: id, p_ticket: t });
  if (s.error) return { error: `Zoho Desk ticket #${t.number} was made, but it could not be noted here: ${s.error.message}. Do not raise it again.` };
  return { number: t.number, url: t.url, portal: !!who.support_ticket_id };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);
  const SB = Deno.env.get("SUPABASE_URL")!, db = createClient(SB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  try {
    const body = await req.json().catch(() => ({})), action = String(body.action || "work");
    const { data: sec } = await db.schema("acc").from("job_secrets").select("value").eq("name", "postsales_calls").maybeSingle();
    const job = !!sec?.value && req.headers.get("x-job-token") === sec.value;
    if (!OKEY) return j({ error: "The OpenAI key is not configured" }, 500);
    if (action === "preview") return job ? j(await preview(db, body)) : j({ error: "unauthorized" }, 401);
    if (action === "assign_owners") {                             // open tickets raised from JAIN-E that nobody owns yet; without 'apply' it only lists them; 'only' + 'change' also moves tickets that have another owner
      if (!job) return j({ error: "unauthorized" }, 401);
      const z = await zohoOpen(db), agents = await zohoAgents(z), out: any[] = [];
      const list = must(await post(db).from("query_tickets").select("zoho_ticket_id,number,query_id,customer_queries!inner(raised_at)").eq("closed", false).not("customer_queries.raised_at", "is", null).order("number").limit(300), "tickets") || [];
      const only: string[] = Array.isArray(body.only) ? body.only.map(String) : [], change = only.length > 0 && body.change === true;
      await inBatches(list.filter((t: any) => !only.length || only.includes(t.number)), 3, async (t: any) => {
        try {
          const now = await zget(z, "/tickets/" + t.zoho_ticket_id), has = agents.find((a) => a.id === String(now.assigneeId));
          // never on a closed ticket: that would reopen it (see OWNER_REST_MS)
          if (now.assigneeId && !change || zClosed(now.status) || notTicket(now.status)) { out.push({ number: t.number, status: now.status, owner: has?.name || now.assigneeId || "", already: true }); return; }
          const a = await ownerFor(db, z, t.query_id, agents);
          if (a && a.id === String(now.assigneeId)) { out.push({ number: t.number, status: now.status, owner: a.name, already: true }); return; }
          if (a && body.apply === true) await zset(z, t.zoho_ticket_id, { assigneeId: a.id });
          out.push({ number: t.number, status: now.status, was: has?.name || "", owner: a?.name || "", set: !!a && body.apply === true });
        } catch (e) { out.push({ number: t.number, error: String((e as Error)?.message || e) }); }
      });
      return j({ ok: true, owners: out.sort((a, b) => a.number < b.number ? -1 : 1) });
    }
    if (action === "raise_claimed") {                             // Zoho half for queries already reserved by query_claim in the database
      if (!job) return j({ error: "unauthorized" }, 401);
      const z = await zohoOpen(db), out: any[] = [], items = (Array.isArray(body.items) ? body.items : []).filter((c: any) => Number(c?.id) && c.subject && c.description).slice(0, 30);
      const has = must(await post(db).from("query_tickets").select("query_id").in("query_id", items.map((c: any) => Number(c.id))), "tickets") || [];
      await inBatches(items.filter((c: any) => !has.some((t: any) => Number(t.query_id) === Number(c.id))), 2, async (c: any) => {
        try { const r = await makeTicket(db, z, Number(c.id), c, c.subject, c.description); out.push({ id: c.id, number: r.number, error: r.error }); }
        catch (e) { out.push({ id: c.id, error: String((e as Error)?.message || e) }); }
      });
      return j({ ok: true, raised: out, had_ticket: has.map((t: any) => t.query_id) });
    }
    if (action === "older_check") {                               // queries without a ticket: finished or not? Says so, changes nothing
      if (!job) return j({ error: "unauthorized" }, 401);
      const z = await zohoOpen(db), agents = await zohoAgents(z), out: any[] = [], t0 = Date.now();
      const qs = must(await post(db).from("customer_queries").select("id,person_key,subject,summary,first_at,last_at").in("id", (body.only || []).map(Number).slice(0, 30)), "queries") || [];
      await inBatches(qs, 5, async (q: any) => {
        if (Date.now() - t0 > BUDGET_MS) { out.push({ id: q.id, error: "no time left" }); return; }
        try {
          const mine = await pages(() => post(db).from("query_intake").select("channel,source_id,at,person_key").eq("person_key", q.person_key).in("channel", ["call", "whatsapp"]).not("verdict", "is", null).gte("at", q.first_at).order("at").order("source_id"));
          const talks = await readTalks(db, mine), others = must(await post(db).from("customer_queries").select("id,subject").eq("person_key", q.person_key).neq("id", q.id).eq("hidden", false), "others") || [];
          const f: TicketFacts = { number: "(none yet)", subject: q.subject, status: "Open", made: ist(q.first_at), summary: `${q.subject}. ${q.summary}`, mail: "", others: others.map((x: any) => x.subject) };
          const v = parseVerdict(await openai(resolvePrompt(f, talks)), talks); if (!v) throw new Error("the reply was not the JSON asked for");
          let why = v.left || v.reason;
          if (v.resolved) { const d = parseDoubt(await openai(doubtPrompt(f, talks, v))); if (d.keep) { v.resolved = false; why = "second reading: " + d.why; } }
          out.push({ id: q.id, finished: v.resolved, why, reason: v.reason, quote: v.quote, contacts: talks.length, owner: (await ownerFor(db, z, q.id, agents))?.name || "" });
        } catch (e) { out.push({ id: q.id, error: String((e as Error)?.message || e) }); }
      });
      return j({ ok: true, older: out });
    }
    if (action === "history") {                                   // the history notes; without 'apply' it only shows them. 'only' = ticket numbers
      if (!job) return j({ error: "unauthorized" }, 401);
      const only = (Array.isArray(body.only) ? body.only : []).map(String), seen: any[] = [], trouble: string[] = [];
      if (body.apply === true && !only.length) return j({ error: "name the tickets" }, 400);
      const written = await writeHistory(db, await zohoOpen(db), Date.now(), trouble, { apply: body.apply === true, only, seen });
      return j({ written, trouble, due: seen.length, seen });
    }
    if (action === "started_trial") {                             // says which tickets it would mark Under Process, changes nothing
      if (!job) return j({ error: "unauthorized" }, 401);
      const seen: any[] = [], trouble: string[] = [];
      await checkStarted(db, await zohoOpen(db), Date.now(), trouble, { apply: false, only: Array.isArray(body.only) ? body.only.map(String) : [], seen });
      return j({ ok: !trouble.length, model: MODEL, trouble, seen });
    }
    if (action === "resolve_trial") {                             // says what it would do, changes nothing
      if (!job) return j({ error: "unauthorized" }, 401);
      const seen: any[] = [], trouble: string[] = [];
      await checkResolved(db, await zohoOpen(db), Date.now(), trouble, { apply: false, only: Array.isArray(body.only) ? body.only.map(String) : [], seen, closed: body.closed === true, all: body.all === true });
      return j({ ok: !trouble.length, model: MODEL, trouble, seen });
    }
    if (action === "raise") {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      if (!token) return j({ error: "unauthorized" }, 401);
      return await raise(db, createClient(SB, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: "Bearer " + token } } }), body);
    }
    if (action === "work") {
      if (!job) return j({ error: "unauthorized" }, 401);
      const { data: on } = await post(db).from("call_intel_settings").select("value").eq("key", "queries_auto").maybeSingle();
      if (on?.value !== "on") return j({ ok: true, skipped: "switched off" });
      // Answered at once and done in the background: the database sends its web requests in batches, and a slow answer here
      // would hold up every other job in the batch. How the run went is kept in 'queries_last' and shown on the screen.
      const note = (r: any) => post(db).from("call_intel_settings").upsert({ key: "queries_last", value: JSON.stringify(r).slice(0, 1000), changed_at: new Date().toISOString() });
      EdgeRuntime.waitUntil(work(db).then((r: any) => r.skipped ? null : note(r), (e) => { console.error(e); return note({ ok: false, error: String((e as Error)?.message || e) }); }));
      return j({ ok: true, started: true }, 202);
    }
    return j({ error: "unknown action" }, 400);
  } catch (e) { return j({ error: String((e as Error)?.message || e) }, 500); }
});
