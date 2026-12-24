// Customer Portal: raise a support ticket in Zoho Desk, and pull its current status back.
//
// cust.support_tickets is a local MIRROR, not the system of record - Zoho Desk is. The flow is:
//   1. Customer raises a ticket normally (client-side insert into cust.support_tickets, allowed by
//      its own RLS insert policy) - this happens BEFORE this function is ever called.
//   2. Client calls this function with {action:'create', ticketId} - it creates the matching ticket
//      in Zoho Desk and writes zoho_ticket_id/zoho_ticket_number/zoho_status/status back onto that
//      same local row.
//   3. Later, {action:'sync', ticketId} re-fetches that ticket's current status (its literal Zoho
//      label, kept verbatim in zoho_status precisely because orgs add their own custom statuses a
//      fixed enum can't predict), pulls down the conversation (see 5 below), and re-attempts any
//      attachment that's still unsynced - a ticket with a zoho_ticket_id only ever shows a "Refresh"
//      button, so that one button covers all three.
//   4. Any rows the client already inserted into cust.support_ticket_attachments for this ticket
//      (uploaded to S3, then a metadata row - same pattern as every other upload in this app) get
//      pushed to the matching Zoho Desk ticket as real attachments at the end of step 2, one file at
//      a time via Zoho's own attachments endpoint - best-effort, so one bad file doesn't fail the
//      whole create.
//   5. {action:'reply', ticketId, message} lets the customer add to the conversation from the portal.
//      Zoho's public API has no way to post an inbound thread attributed to the contact (confirmed
//      against the live API - POST .../threads is flat-out rejected), so this posts a public comment
//      instead, with the customer's name spelled out in the text since Zoho's own commenter metadata
//      will show whichever agent identity this integration is connected as, not the customer.
//
//   6. Tickets that START in Zoho - a customer's email to customer care, a call an agent logged - are
//      mirrored too, so the customer sees them in the portal (6 Oct 2026). {action:'cron'} (pg_cron
//      'zoho-ticket-import', every 10 minutes, authenticated by the shared secret 'zoho_sync' in
//      acc.job_secrets) reads Zoho's newest tickets and matches each to a customer by its contact
//      email, or the last 10 digits of its phone - tickets from the last two months - then
//      refreshes the status of open ones. {action:
//      'pull'} does the same for the signed-in customer alone when they open Support (throttled).
//      Such a ticket has customer_id but no unit_id, and source 'zoho'.
//
//   7. The scheduled run also brings down the conversation (the emails) of a few tickets each time - see
//      syncConversations - so Customer 360 can show them without anybody opening the ticket (24 Dec 2026).
//
// Deployed with verify_jwt OFF: 'cron' has no user, and every other action checks the caller's
// token itself (auth.getUser below) before doing anything.
//
// Authorization is delegated to Postgres RLS wherever possible rather than reimplemented here: every
// lookup of the ticket row itself runs AS THE CALLER (their own JWT), so cust.support_tickets' own
// select policy (owning customer, or staff) is what decides whether they may act on that ticket at
// all. Only the actual Zoho API calls and the write-back of zoho_* columns use the service role -
// Zoho credentials, and writing a system-of-record status, are not something a customer's JWT does.
//
// Zoho credentials (ZOHO_DC/CLIENT_ID/CLIENT_SECRET/REFRESH_TOKEN/ORG_ID) live in Supabase Vault,
// read here via app.get_zoho_secrets() - a function grant()ed to service_role only - rather than as
// this function's own Secrets. Set them once via SQL:
//   select vault.create_secret('in', 'ZOHO_DC', '...');                 -- "com","in","eu","com.au","jp"
//   select vault.create_secret('<id>', 'ZOHO_CLIENT_ID', '...');
//   select vault.create_secret('<secret>', 'ZOHO_CLIENT_SECRET', '...');
//   select vault.create_secret('<token>', 'ZOHO_REFRESH_TOKEN', '...'); -- scope Desk.tickets.ALL,Desk.basic.READ
//   select vault.create_secret('<org id>', 'ZOHO_ORG_ID', '...');
//   select vault.create_secret('<dept id>', 'ZOHO_DEPARTMENT_ID', '...'); -- required by Zoho Desk to create a ticket;
//     find valid ids via GET https://desk.zoho.<dc>/api/v1/departments

import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", ...CORS } });

// Zoho's own labels vary by org configuration - map generously, default to in_progress for anything
// unrecognised rather than silently mis-marking an active ticket as closed.
function normaliseStatus(zohoStatus: string): string {
  const s = (zohoStatus || "").toLowerCase();
  if (s.includes("closed") || s.includes("resolved")) return "closed";
  if (s.includes("hold")) return "on_hold";
  if (s === "open" || s.includes("new")) return "open";
  return "in_progress";
}

// Zoho's top-level `message` is often a generic "data is invalid" - the actionable detail lives in
// `errors[].fieldName`/`errorMessage`, so surface that too rather than just the generic wrapper.
function zohoErrorText(out: any, fallback: string | number): string {
  const detail = Array.isArray(out?.errors)
    ? out.errors.map((e: any) => `${e.fieldName || "field"}: ${e.errorMessage || e.errorType || "invalid"}`).join("; ")
    : "";
  return [out?.message || fallback, detail].filter(Boolean).join(" - ");
}

// Zoho's contact record has separate firstName/lastName fields - handing the whole name to lastName
// alone (the old behaviour here) left the contact showing as just one blob with no first name, which
// is why "show the customer's name properly" was asked for. Split on the last space so a full name
// still reads naturally either way Zoho displays it (and a single-word name just becomes lastName).
function splitName(fullName: string): { firstName?: string; lastName: string } {
  const parts = (fullName || "Customer").trim().split(/\s+/);
  if (parts.length < 2) return { lastName: parts[0] || "Customer" };
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1] };
}

// Fetches a file via a presigned GET from the s3-sign function (same one the client uses, called
// here with the same caller bearer token) and re-posts it to Zoho Desk as a ticket attachment.
async function pushAttachmentToZoho(
  sb: string, anonKey: string, bearer: string, dc: string, accessToken: string,
  zohoTicketId: string, storagePath: string, fileName: string,
): Promise<{ ok: true; zohoAttachmentId: string } | { ok: false; error: string }> {
  const key = storagePath.replace(/^s3:/, "");
  const signRes = await fetch(`${sb}/functions/v1/s3-sign`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + bearer, apikey: anonKey },
    body: JSON.stringify({ action: "get", key }),
  });
  const signOut = await signRes.json().catch(() => ({}));
  if (!signRes.ok || !signOut?.url) return { ok: false, error: "Could not sign download URL: " + (signOut?.error || signRes.status) };

  const fileRes = await fetch(signOut.url);
  if (!fileRes.ok) return { ok: false, error: "Could not fetch the uploaded file (" + fileRes.status + ")" };
  const blob = await fileRes.blob();

  const form = new FormData();
  form.append("file", blob, fileName || "attachment");
  const upRes = await fetch(`https://desk.zoho.${dc}/api/v1/tickets/${zohoTicketId}/attachments`, {
    method: "POST",
    headers: { Authorization: "Zoho-oauthtoken " + accessToken },
    body: form,
  });
  const upOut = await upRes.json().catch(() => ({}));
  if (!upRes.ok) return { ok: false, error: zohoErrorText(upOut, upRes.status) };
  return { ok: true, zohoAttachmentId: upOut.id };
}

// Zoho's thread/comment content is HTML - strip it down to plain text for the portal's chat-style
// display rather than rendering raw HTML from an external system inside our own page.
function htmlToText(html: string): string {
  return (html || "")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n").trim();
}

// When an agent replies by email, Zoho's own compose window appends "---- on <date>, <name> wrote
// ----" followed by the entire quoted original message - useful in an email client, just noise in a
// chat-style view where the original is already its own bubble. Split on that separator and keep
// only what's before it. A message with no quote (the customer's original description thread, a
// reply with the quote manually cleared) just passes through unchanged - no match, no-op.
// Customers reply from their own mail apps, which quote differently: Gmail ("On Mon, 6 Oct 2026 at
// 10:12, Name <a@b.c> wrote:"), Outlook ("From: ... Sent: ..." or "-----Original Message-----").
// Each one is cut at the first quote marker found, so the thread shows only what was newly written.
function stripQuotedReply(text: string): string {
  let t = (text || "").split(/-{2,}\s*on\s+.+?\s+wrote\s*-{2,}/is)[0];
  const markers = [
    /\n[ \t>]*On\s[^\n]{4,200}?wrote:\s*(\n|$)/i,
    /\n[ \t]*-{2,}\s*Original Message\s*-{2,}/i,
    /\n[ \t]*From:\s[^\n]+\n[ \t]*(Sent|Date):\s/i,
  ];
  for (const m of markers) { const k = t.search(m); if (k > 0) t = t.slice(0, k); }
  return t.trim();
}

// Pulls both Zoho conversation surfaces down into their mirror tables. Threads always get their
// content re-fetched and upserted (not just inserted-if-missing) so a row synced before this quote
// -stripping existed self-corrects the next time someone clicks Refresh, rather than staying wrong
// forever. Comments are NOT re-inserted wholesale, because a portal-posted comment already has
// posted_by_customer=true set locally the moment it was created, and a blind upsert would need to
// know not to clobber that back to false - so those really are insert-if-missing.
// Returns false when any part could not be read, so the scheduled import tries that ticket again.
async function syncConversation(db: any, dc: string, accessToken: string, zohoTicketId: string, ticketId: number) {
  let complete = true;
  const zohoHeaders = { Authorization: "Zoho-oauthtoken " + accessToken };

  // Zoho lists only the first 10 unless asked: up to 200 threads and 100 comments is the whole
  // conversation for any real ticket.
  const threadsRes = await fetch(`https://desk.zoho.${dc}/api/v1/tickets/${zohoTicketId}/threads?limit=200`, { headers: zohoHeaders });
  if (!threadsRes.ok) return false;
  const threadsOut = await threadsRes.json().catch(() => ({}));
  const threads = (threadsOut?.data || []).filter((t: any) => t.visibility === "public");
  for (const t of threads) {
    // The list endpoint only gives a `summary` preview, not the real content - fetching each
    // thread's own detail (with include=plainText) is what actually lets the quote get stripped.
    const detailRes = await fetch(`https://desk.zoho.${dc}/api/v1/tickets/${zohoTicketId}/threads/${t.id}?include=plainText`, { headers: zohoHeaders });
    if (!detailRes.ok) complete = false;
    const detail = await detailRes.json().catch(() => ({}));
    const text = stripQuotedReply(detail.plainText || t.summary || "");
    await db.schema("cust").from("support_ticket_threads").upsert({
      ticket_id: ticketId, zoho_thread_id: t.id, direction: t.direction,
      author_name: (t.author && t.author.name) || null, author_type: (t.author && t.author.type) || null,
      content: text, zoho_created_time: t.createdTime || null,
    }, { onConflict: "ticket_id,zoho_thread_id" });
  }

  const commentsRes = await fetch(`https://desk.zoho.${dc}/api/v1/tickets/${zohoTicketId}/comments?limit=100`, { headers: zohoHeaders });
  if (!commentsRes.ok) return false;
  const commentsOut = await commentsRes.json().catch(() => ({}));
  const comments = (commentsOut?.data || []).filter((c: any) => c.isPublic);
  if (comments.length) {
    const { data: existing } = await db.schema("cust").from("support_ticket_comments").select("zoho_comment_id").eq("ticket_id", ticketId);
    const known = new Set((existing || []).map((r: any) => r.zoho_comment_id));
    const toInsert = comments.filter((c: any) => !known.has(c.id)).map((c: any) => ({
      ticket_id: ticketId, zoho_comment_id: c.id, commenter_name: (c.commenter && c.commenter.name) || null,
      content: htmlToText(c.content || ""), posted_by_customer: false, zoho_commented_time: c.commentedTime || null,
    }));
    if (toInsert.length) await db.schema("cust").from("support_ticket_comments").insert(toInsert);
  }
  return complete;
}

/* THE EMAILS INSIDE EACH TICKET (24 Dec 2026, for Customer Portal Admin > Customer 360). Until now a ticket's
   conversation came down only when somebody opened it. The scheduled import now brings it too, a few tickets a run:
     1. tickets the customer has written on since we last read them (this also catches a closed one they wrote on again);
     2. open tickets changed in Zoho since we last read them (an agent's reply);
     3. tickets never read yet, newest first.
   cust.support_tickets.conversation_synced_at says when; before that column exists this step does nothing. */
const CONV_PER_RUN = 10;
async function syncConversations(db: any, dc: string, accessToken: string, headers: Record<string, string>, changed: { id: number; zoho_ticket_id: string; at: string }[]) {
  const mirror = () => db.schema("cust").from("support_tickets").select("id,zoho_ticket_id,conversation_synced_at").is("deleted_at", null);
  const probe = await mirror().not("zoho_ticket_id", "is", null).is("conversation_synced_at", null)
    .order("zoho_created_time", { ascending: false, nullsFirst: false }).limit(CONV_PER_RUN);
  if (probe.error) return { skipped: probe.error.message };
  const queue = new Map<number, string>();
  const newer = (at: string, than: string | null) => !than || new Date(at).getTime() > new Date(than).getTime();

  const wrote = await zohoGet(`https://desk.zoho.${dc}/api/v1/tickets?sortBy=-customerResponseTime&limit=50`, headers);
  const list = wrote.ok ? (wrote.data?.data || []).filter((t: any) => t.customerResponseTime) : [];
  if (list.length) {
    const { data: rows } = await mirror().in("zoho_ticket_id", list.map((t: any) => String(t.id)));
    for (const t of list) {
      const row = (rows || []).find((r: any) => r.zoho_ticket_id === String(t.id));
      if (!row || !newer(t.customerResponseTime, row.conversation_synced_at) || isNotATicket(t.status)) continue;
      queue.set(row.id, row.zoho_ticket_id);
      if (t.status) await db.schema("cust").from("support_tickets").update({ zoho_status: t.status, status: normaliseStatus(t.status) }).eq("id", row.id);
    }
  }
  if (changed.length) {
    const { data: rows } = await mirror().in("id", changed.map((c) => c.id));
    for (const c of changed) {
      const row = (rows || []).find((r: any) => r.id === c.id);
      if (row && newer(c.at, row.conversation_synced_at)) queue.set(c.id, c.zoho_ticket_id);
    }
  }
  for (const r of probe.data || []) queue.set(r.id, r.zoho_ticket_id);

  let synced = 0, failed = 0;
  for (const [id, zohoId] of [...queue].slice(0, CONV_PER_RUN)) {
    const started = new Date().toISOString();
    let ok = false;
    try { ok = await syncConversation(db, dc, accessToken, zohoId, id); } catch (e) { console.log("conversation", id, String((e as Error)?.message || e)); }
    if (!ok) { failed++; continue; }
    await db.schema("cust").from("support_tickets").update({ conversation_synced_at: started }).eq("id", id);
    synced++;
  }
  return { synced, failed, waiting: Math.max(0, queue.size - CONV_PER_RUN), wrote_error: wrote.ok ? undefined : zohoErrorText(wrote.data, wrote.status) };
}

async function zohoAccessToken(dc: string, clientId: string, clientSecret: string, refreshToken: string) {
  const res = await fetch(`https://accounts.zoho.${dc}/oauth/v2/token?refresh_token=${encodeURIComponent(refreshToken)}&client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}&grant_type=refresh_token`, { method: "POST" });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.access_token) throw new Error("Zoho OAuth failed: " + (out.error || res.status));
  return out.access_token as string;
}

// ---------- Tickets that started in Zoho (an email to customer care, a call logged by an agent) ----------
// Zoho answers an empty list with 204 No Content - read that as "nothing", not as a failure.
async function zohoGet(url: string, headers: Record<string, string>): Promise<{ ok: boolean; status: number; data: any }> {
  const res = await fetch(url, { headers });
  if (res.status === 204) return { ok: true, status: 204, data: { data: [] } };
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

// How far back a ticket that started in Zoho is brought into the portal.
const IMPORT_DAYS = 61;

// Zoho's "Not a Ticket." status marks mail that is not a customer query (6 Oct 2026): such a ticket
// is not brought in, and one brought in earlier is removed once Zoho marks it so.
const isNotATicket = (status: any) => /not\s*a\s*ticket/i.test(String(status || ""));

const last10 = (s: any) => String(s || "").replace(/\D/g, "").slice(-10);

// Every customer we could match a Zoho ticket to: by email (an email field may hold more than one
// address) and by the last 10 digits of their phone - a phone shared by two customers is ambiguous
// and is not used for matching at all.
async function customerIndex(db: any) {
  const byEmail = new Map<string, number>(), byPhone = new Map<string, number>(), dupPhone = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data } = await db.schema("cust").from("customers").select("id,email,phone").is("deleted_at", null).range(from, from + 999);
    for (const c of data || []) {
      for (const e of String(c.email || "").toLowerCase().split(/[\s,;]+/)) if (e.includes("@")) byEmail.set(e, c.id);
      const p = last10(c.phone);
      if (p.length === 10) { if (byPhone.has(p) && byPhone.get(p) !== c.id) dupPhone.add(p); else byPhone.set(p, c.id); }
    }
    if (!data || data.length < 1000) break;
  }
  dupPhone.forEach((p) => byPhone.delete(p));
  return { byEmail, byPhone };
}

function matchCustomer(t: any, idx: { byEmail: Map<string, number>; byPhone: Map<string, number> }): number | null {
  const emails = [t.email, t.contact && t.contact.email].map((e) => String(e || "").toLowerCase().trim()).filter(Boolean);
  for (const e of emails) if (idx.byEmail.has(e)) return idx.byEmail.get(e)!;
  const phones = [t.phone, t.contact && t.contact.phone, t.contact && t.contact.mobile].map(last10).filter((p) => p.length === 10);
  for (const p of phones) if (idx.byPhone.has(p)) return idx.byPhone.get(p)!;
  return null;
}

// One Zoho ticket into the mirror: a new row (source 'zoho', no flat), or - for one already there,
// including tickets raised from the portal - just its current status.
async function upsertMirror(db: any, t: any, customerId: number): Promise<"new" | "updated" | "skipped"> {
  if (!t || !t.id || t.isSpam) return "skipped";
  const zohoStatus = t.status || "Open";
  const { data: existing } = await db.schema("cust").from("support_tickets").select("id,source").eq("zoho_ticket_id", String(t.id)).maybeSingle();
  if (isNotATicket(zohoStatus)) {
    if (existing && existing.source === "zoho") await dropMirror(db, existing.id);
    else if (existing) await db.schema("cust").from("support_tickets").update({ zoho_status: zohoStatus, last_synced_at: new Date().toISOString() }).eq("id", existing.id);
    return "skipped";
  }
  // Only the last two months are brought in (asked for on 6 Oct 2026); one already here is kept up to date.
  if (!existing && t.createdTime && new Date(t.createdTime).getTime() < Date.now() - IMPORT_DAYS * 864e5) return "skipped";
  if (existing) {
    await db.schema("cust").from("support_tickets").update({
      zoho_status: zohoStatus, status: normaliseStatus(zohoStatus),
      zoho_ticket_number: t.ticketNumber || undefined, zoho_channel: t.channel || undefined,
      last_synced_at: new Date().toISOString(),
    }).eq("id", existing.id);
    return "updated";
  }
  const { error } = await db.schema("cust").from("support_tickets").insert({
    customer_id: customerId, unit_id: null, source: "zoho",
    subject: String(t.subject || "(no subject)").slice(0, 500), description: null,
    status: normaliseStatus(zohoStatus), zoho_status: zohoStatus,
    zoho_ticket_id: String(t.id), zoho_ticket_number: t.ticketNumber || null, zoho_channel: t.channel || null,
    zoho_created_time: t.createdTime || null, created_at: t.createdTime || new Date().toISOString(),
    zoho_contact_email: (t.email || (t.contact && t.contact.email) || null),
    created_by: "zoho", last_synced_at: new Date().toISOString(),
  });
  // A unique-index clash means a parallel run got there first - that is fine.
  return error ? "skipped" : "new";
}

// Removes the portal's copy of a ticket that came in from Zoho (its messages with it). Zoho's own
// ticket is untouched.
async function dropMirror(db: any, id: number) {
  await db.schema("cust").from("support_ticket_threads").delete().eq("ticket_id", id);
  await db.schema("cust").from("support_ticket_comments").delete().eq("ticket_id", id);
  await db.schema("cust").from("support_tickets").delete().eq("id", id).eq("source", "zoho");
}

// One customer's tickets, for the pull when they open Support: their Zoho contact(s) by email and
// each contact's tickets; if this connection may not read contacts, Zoho's ticket search by email.
async function zohoTicketsForEmail(dc: string, headers: Record<string, string>, email: string): Promise<{ tickets: any[]; via: string; error?: string }> {
  const base = `https://desk.zoho.${dc}/api/v1`;
  const cs = await zohoGet(`${base}/contacts/search?email=${encodeURIComponent(email)}&limit=10`, headers);
  if (cs.ok) {
    const out: any[] = [];
    for (const c of cs.data?.data || []) {
      const ts = await zohoGet(`${base}/contacts/${c.id}/tickets?limit=100&include=contacts`, headers);
      if (ts.ok) for (const t of ts.data?.data || []) out.push({ ...t, email: t.email || c.email });
    }
    return { tickets: out, via: "contacts" };
  }
  const ts = await zohoGet(`${base}/tickets/search?email=${encodeURIComponent(email)}&limit=100`, headers);
  if (ts.ok) return { tickets: ts.data?.data || [], via: "search" };
  return { tickets: [], via: "none", error: `contacts ${cs.status}: ${zohoErrorText(cs.data, cs.status)}; search ${ts.status}: ${zohoErrorText(ts.data, ts.status)}` };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);

  const SB = Deno.env.get("SUPABASE_URL")!;
  const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const ANON = Deno.env.get("SUPABASE_ANON_KEY") || SRV;

  const db = createClient(SB, SRV);
  const { data: zohoSecrets, error: secretsErr } = await db.schema("app").rpc("get_zoho_secrets");
  if (secretsErr) return j({ error: "Could not read Zoho credentials from Vault: " + secretsErr.message }, 500);
  const ZOHO_DC = zohoSecrets?.ZOHO_DC || "com";
  const ZOHO_CLIENT_ID = zohoSecrets?.ZOHO_CLIENT_ID;
  const ZOHO_CLIENT_SECRET = zohoSecrets?.ZOHO_CLIENT_SECRET;
  const ZOHO_REFRESH_TOKEN = zohoSecrets?.ZOHO_REFRESH_TOKEN;
  const ZOHO_ORG_ID = zohoSecrets?.ZOHO_ORG_ID;
  const ZOHO_DEPARTMENT_ID = zohoSecrets?.ZOHO_DEPARTMENT_ID;

  if (!ZOHO_CLIENT_ID || !ZOHO_CLIENT_SECRET || !ZOHO_REFRESH_TOKEN || !ZOHO_ORG_ID) {
    return j({ error: "Zoho Desk is not configured yet - store ZOHO_CLIENT_ID/ZOHO_CLIENT_SECRET/ZOHO_REFRESH_TOKEN/ZOHO_ORG_ID in Vault (see the comment at the top of this file)" }, 500);
  }

  let body: any = {};
  try { body = await req.json(); } catch { /* empty body */ }
  const action = String(body.action || "");

  // ---------- the scheduled import (pg_cron 'zoho-ticket-import', every 10 minutes) ----------
  // Authenticated by the shared secret in acc.job_secrets, not a user: it runs for every customer.
  if (action === "cron") {
    const given = req.headers.get("x-sync-secret") || "";
    const { data: sec } = await db.schema("acc").from("job_secrets").select("value").eq("name", "zoho_sync").maybeSingle();
    if (!sec?.value || given !== sec.value) return j({ error: "unauthorized" }, 401);
    try {
      const accessToken = await zohoAccessToken(ZOHO_DC, ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REFRESH_TOKEN);
      const headers = { Authorization: "Zoho-oauthtoken " + accessToken, orgId: ZOHO_ORG_ID };
      const { data: state } = await db.schema("cust").from("zoho_sync_state").select("*").eq("id", 1).maybeSingle();
      const firstRun = !state?.last_created_time;
      // New tickets, newest first, down to where the last run got to (an hour's overlap, so one
      // created as the last run read its page is not missed). The first run reaches back two months.
      const stopAt = firstRun ? Date.now() - IMPORT_DAYS * 864e5 : new Date(state.last_created_time).getTime() - 3600e3;
      const idx = await customerIndex(db);
      let seen = 0, matched = 0, added = 0, newest = state?.last_created_time ? new Date(state.last_created_time).getTime() : 0, pageError = "";
      for (let page = 0; page < (firstRun ? 20 : 5); page++) {
        const r = await zohoGet(`https://desk.zoho.${ZOHO_DC}/api/v1/tickets?include=contacts&sortBy=-createdTime&limit=100&from=${page * 100}`, headers);
        if (!r.ok) { pageError = `tickets ${r.status}: ${zohoErrorText(r.data, r.status)}`; break; }
        const list = r.data?.data || [];
        let older = false;
        for (const t of list) {
          seen++;
          const ct = t.createdTime ? new Date(t.createdTime).getTime() : 0;
          if (ct > newest) newest = ct;
          if (ct && ct < stopAt) { older = true; continue; }
          const cid = matchCustomer(t, idx);
          if (!cid) continue;
          matched++;
          if ((await upsertMirror(db, t, cid)) === "new") added++;
        }
        if (older || list.length < 100) break;
      }
      // Status of tickets still open here: a handful each run, longest-unchecked first.
      const { data: open } = await db.schema("cust").from("support_tickets").select("id,zoho_ticket_id,source")
        .not("zoho_ticket_id", "is", null).neq("status", "closed").is("deleted_at", null)
        .order("last_synced_at", { ascending: true, nullsFirst: true }).limit(25);
      let refreshed = 0;
      const changed: { id: number; zoho_ticket_id: string; at: string }[] = [];
      for (const o of open || []) {
        const r = await zohoGet(`https://desk.zoho.${ZOHO_DC}/api/v1/tickets/${o.zoho_ticket_id}`, headers);
        if (!r.ok) continue;
        const zs = r.data.status || "Open";
        if (isNotATicket(zs) && o.source === "zoho") { await dropMirror(db, o.id); refreshed++; continue; }
        if (r.data.modifiedTime) changed.push({ id: o.id, zoho_ticket_id: o.zoho_ticket_id, at: r.data.modifiedTime });
        await db.schema("cust").from("support_tickets").update({ zoho_status: zs, status: normaliseStatus(zs), last_synced_at: new Date().toISOString() }).eq("id", o.id);
        refreshed++;
      }
      let conversations: unknown;
      try { conversations = await syncConversations(db, ZOHO_DC, accessToken, headers, changed); }
      catch (e) { conversations = { skipped: String((e as Error)?.message || e) }; }
      const result = { seen, matched, added, refreshed, firstRun, pageError: pageError || undefined, conversations };
      await db.schema("cust").from("zoho_sync_state").update({
        last_created_time: newest ? new Date(newest).toISOString() : state?.last_created_time || null,
        last_run_at: new Date().toISOString(), last_result: result,
      }).eq("id", 1);
      return j({ ok: !pageError, ...result });
    } catch (e) {
      return j({ error: String((e as Error).message || e) }, 500);
    }
  }

  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!bearer) return j({ error: "unauthorized" }, 401);
  const asUser = createClient(SB, ANON, { global: { headers: { Authorization: "Bearer " + bearer } } });
  const { data: userData, error: userErr } = await asUser.auth.getUser();
  if (userErr || !userData?.user) return j({ error: "unauthorized" }, 401);

  // ---------- a customer opened Support: fetch their tickets from Zoho now ----------
  // Throttled to once every 3 minutes per customer. Staff may pull for one customer (customerId).
  if (action === "pull") {
    let customer: any = null;
    const { data: me } = await db.schema("cust").from("customers").select("id,email,zoho_pulled_at")
      .eq("auth_user_id", userData.user.id).eq("status", "active").is("deleted_at", null).maybeSingle();
    customer = me;
    if (!customer && body.customerId) {
      const { data: isStaff } = await asUser.schema("app").rpc("is_custportal_staff");
      if (isStaff === true) {
        const { data: c } = await db.schema("cust").from("customers").select("id,email,zoho_pulled_at").eq("id", Number(body.customerId)).maybeSingle();
        customer = c;
      }
    }
    if (!customer) return j({ ok: true, skipped: "not a customer" });
    if (!body.force && customer.zoho_pulled_at && Date.now() - new Date(customer.zoho_pulled_at).getTime() < 3 * 60e3) {
      return j({ ok: true, skipped: "recently pulled" });
    }
    try {
      const accessToken = await zohoAccessToken(ZOHO_DC, ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REFRESH_TOKEN);
      const headers = { Authorization: "Zoho-oauthtoken " + accessToken, orgId: ZOHO_ORG_ID };
      let found = 0, added = 0, via = "", err = "";
      for (const email of String(customer.email || "").toLowerCase().split(/[\s,;]+/).filter((e) => e.includes("@"))) {
        const r = await zohoTicketsForEmail(ZOHO_DC, headers, email);
        via = r.via; if (r.error) err = r.error;
        for (const t of r.tickets) {
          // Only tickets whose contact really is this email - a search can be loose.
          const te = String(t.email || (t.contact && t.contact.email) || "").toLowerCase();
          if (te && te !== email) continue;
          found++;
          if ((await upsertMirror(db, t, customer.id)) === "new") added++;
        }
      }
      await db.schema("cust").from("customers").update({ zoho_pulled_at: new Date().toISOString() }).eq("id", customer.id);
      return j({ ok: !err, found, added, via, error: err || undefined });
    } catch (e) {
      return j({ error: String((e as Error).message || e) }, 500);
    }
  }

  const ticketId = Number(body.ticketId);
  if (!ticketId) return j({ error: "ticketId is required" }, 400);

  // RLS on cust.support_tickets decides whether this caller may see this ticket at all (their own
  // flat or, for one that came in by email, their own customer record - or staff) - if this comes
  // back empty, they aren't authorised, full stop.
  const { data: ticket, error: ticketErr } = await asUser.schema("cust").from("support_tickets")
    .select("id,unit_id,customer_id,subject,description,zoho_ticket_id,source").eq("id", ticketId).is("deleted_at", null).maybeSingle();
  if (ticketErr) return j({ error: ticketErr.message }, 500);
  if (!ticket) return j({ error: "Ticket not found or not accessible" }, 404);

  // The customer behind a ticket: through its flat, or directly for one that came in by email.
  async function ticketCustomer(fields: string) {
    let cid = ticket.customer_id;
    if (!cid && ticket.unit_id) {
      const { data: unit } = await db.schema("cust").from("units").select("customer_id").eq("id", ticket.unit_id).maybeSingle();
      cid = unit?.customer_id;
    }
    if (!cid) return null;
    const { data } = await db.schema("cust").from("customers").select(fields).eq("id", cid).maybeSingle();
    return data as any;
  }

  try {
    const accessToken = await zohoAccessToken(ZOHO_DC, ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REFRESH_TOKEN);
    const zohoHeaders = { Authorization: "Zoho-oauthtoken " + accessToken, orgId: ZOHO_ORG_ID, "Content-Type": "application/json" };

    if (action === "create") {
      if (ticket.zoho_ticket_id) return j({ error: "This ticket was already created in Zoho Desk" }, 400);

      const customer = await ticketCustomer("full_name,email,phone");

      const { firstName, lastName } = splitName(customer?.full_name || "Customer");
      // A ticket a person published from a phone call (source 'call', made by postsales.publish_call_ticket) goes
      // in with channel Phone; everything else is a Web ticket as before.
      const fromCall = ticket.source === "call";
      const payload: any = {
        subject: ticket.subject,
        description: ticket.description || "",
        channel: fromCall ? "Phone" : "Web",
        contact: { email: customer?.email, firstName, lastName, phone: customer?.phone || undefined },
      };
      if (ZOHO_DEPARTMENT_ID) payload.departmentId = ZOHO_DEPARTMENT_ID;

      let res = await fetch(`https://desk.zoho.${ZOHO_DC}/api/v1/tickets`, { method: "POST", headers: zohoHeaders, body: JSON.stringify(payload) });
      let out = await res.json().catch(() => ({}));
      // If this Zoho organisation does not accept the Phone channel, the ticket is made as Web rather than lost.
      if (!res.ok && fromCall && /channel/i.test(zohoErrorText(out, res.status))) {
        payload.channel = "Web";
        res = await fetch(`https://desk.zoho.${ZOHO_DC}/api/v1/tickets`, { method: "POST", headers: zohoHeaders, body: JSON.stringify(payload) });
        out = await res.json().catch(() => ({}));
      }
      if (!res.ok) return j({ error: "Zoho Desk create failed: " + zohoErrorText(out, res.status) }, 500);

      const zohoStatus = out.status || "Open";
      const { error: updErr } = await db.schema("cust").from("support_tickets").update({
        zoho_ticket_id: out.id, zoho_ticket_number: out.ticketNumber, zoho_status: zohoStatus,
        status: normaliseStatus(zohoStatus), last_synced_at: new Date().toISOString(),
        zoho_channel: out.channel || payload.channel, zoho_created_time: out.createdTime || null,
      }).eq("id", ticketId);
      if (updErr) return j({ error: updErr.message }, 500);

      // Push any attachments the customer added when raising the ticket (client inserts these rows
      // right after the ticket row, before ever calling this function) - best-effort per file, since
      // one bad file shouldn't block the ticket itself from having been created successfully.
      const { data: attachments } = await db.schema("cust").from("support_ticket_attachments")
        .select("id,storage_path,file_name").eq("ticket_id", ticketId).is("zoho_attachment_id", null).is("deleted_at", null);
      let attachmentsSynced = 0;
      const attachmentErrors: string[] = [];
      for (const a of attachments || []) {
        const pushed = await pushAttachmentToZoho(SB, ANON, bearer, ZOHO_DC, accessToken, out.id, a.storage_path, a.file_name || "attachment");
        if (pushed.ok) {
          await db.schema("cust").from("support_ticket_attachments")
            .update({ zoho_attachment_id: pushed.zohoAttachmentId, zoho_synced_at: new Date().toISOString() }).eq("id", a.id);
          attachmentsSynced++;
        } else {
          attachmentErrors.push((a.file_name || "attachment") + ": " + pushed.error);
        }
      }

      return j({ ok: true, zoho_ticket_number: out.ticketNumber, status: normaliseStatus(zohoStatus), attachmentsSynced, attachmentErrors });
    }

    if (action === "sync") {
      if (!ticket.zoho_ticket_id) return j({ error: "This ticket hasn't been created in Zoho Desk yet" }, 400);
      const res = await fetch(`https://desk.zoho.${ZOHO_DC}/api/v1/tickets/${ticket.zoho_ticket_id}`, { headers: zohoHeaders });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) return j({ error: "Zoho Desk fetch failed: " + zohoErrorText(out, res.status) }, 500);

      const zohoStatus = out.status || "Open";
      const { error: updErr } = await db.schema("cust").from("support_tickets").update({
        zoho_status: zohoStatus, status: normaliseStatus(zohoStatus), last_synced_at: new Date().toISOString(),
      }).eq("id", ticketId);
      if (updErr) return j({ error: updErr.message }, 500);

      // The ticket itself only ever gets created once, but an attachment can fail independently of
      // that (a flaky upload, a Zoho-side hiccup) - "Refresh" is the only button a ticket with a
      // zoho_ticket_id still shows, so it doubles as the retry path for any attachment left pending.
      const { data: attachments } = await db.schema("cust").from("support_ticket_attachments")
        .select("id,storage_path,file_name").eq("ticket_id", ticketId).is("zoho_attachment_id", null).is("deleted_at", null);
      let attachmentsSynced = 0;
      const attachmentErrors: string[] = [];
      for (const a of attachments || []) {
        const pushed = await pushAttachmentToZoho(SB, ANON, bearer, ZOHO_DC, accessToken, ticket.zoho_ticket_id, a.storage_path, a.file_name || "attachment");
        if (pushed.ok) {
          await db.schema("cust").from("support_ticket_attachments")
            .update({ zoho_attachment_id: pushed.zohoAttachmentId, zoho_synced_at: new Date().toISOString() }).eq("id", a.id);
          attachmentsSynced++;
        } else {
          attachmentErrors.push((a.file_name || "attachment") + ": " + pushed.error);
        }
      }

      await syncConversation(db, ZOHO_DC, accessToken, ticket.zoho_ticket_id, ticketId);

      return j({ ok: true, status: normaliseStatus(zohoStatus), zoho_status: zohoStatus, attachmentsSynced, attachmentErrors });
    }

    if (action === "reply") {
      if (!ticket.zoho_ticket_id) return j({ error: "This ticket hasn't been created in Zoho Desk yet" }, 400);
      const message = String(body.message || "").trim();
      if (!message) return j({ error: "message is required" }, 400);

      const customer = await ticketCustomer("full_name");
      const customerName = customer?.full_name || "Customer";

      // See the note at the top of this file: Zoho's API has no way to post this as the contact, so
      // it goes in as a public comment (visible in the ticket's Comments panel) with the customer's
      // name spelled out in the text itself, and the local mirror row is what actually carries "this
      // was the customer" for our own UI - Zoho's own commenter metadata will show our connected agent.
      const escaped = message.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
      const res = await fetch(`https://desk.zoho.${ZOHO_DC}/api/v1/tickets/${ticket.zoho_ticket_id}/comments`, {
        method: "POST", headers: zohoHeaders,
        body: JSON.stringify({ content: `Customer reply (${customerName}): ${escaped}`, isPublic: true }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) return j({ error: "Could not send reply to Zoho Desk: " + zohoErrorText(out, res.status) }, 500);

      const { error: insErr } = await db.schema("cust").from("support_ticket_comments").insert({
        ticket_id: ticketId, zoho_comment_id: out.id, commenter_name: customerName,
        content: message, posted_by_customer: true, zoho_commented_time: out.commentedTime || new Date().toISOString(),
      });
      if (insErr) return j({ error: insErr.message }, 500);

      return j({ ok: true });
    }

    return j({ error: "Unknown action - expected 'create', 'sync', 'reply', 'pull' or 'cron'" }, 400);
  } catch (e) {
    return j({ error: String((e as Error).message || e) }, 500);
  }
});
