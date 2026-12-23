// WHATSAPP OUTSTANDING REMINDERS THROUGH THE GROK BOT (23 Dec 2026, Ayush: "Grok webhook as planned").
//
//   { action: "wa_reminder_send", booking_nos: [...] }                 a Post Sales person: real customers (needs wa_reminder_mode = live)
//   { action: "wa_reminder_send", booking_nos: [...], test_to: [ids] }  a Post Sales person: the same message + letter, to test numbers only
//   { action: "wa_reminder_result", batch_id, results: [...] }         THE BOT, with header X-Webhook-Secret: what happened to each one
//
// JAIN-E does everything except the WhatsApp sending itself. For each customer it checks they can be reminded (on today's
// list, Active in Farvision, Rs 5,000 or more, not held, a usable mobile, not sent on WhatsApp today), builds their Reminder
// Letter here (./reminder-letter.ts - the same letter the email carries), keeps it in S3 under reminder-letters/ and makes a
// link that works for 2 hours. Customers are grouped by the WhatsApp account their project is set to (Post Sales > Setup >
// WhatsApp: Post Sales 1-4), and ONE request per account is posted to the bot (GROK_WEBHOOK_URL), signed with
// GROK_WEBHOOK_SECRET. The bot gets everything it needs in that request and has no access to JAIN-E's database.
// Every message is in postsales.reminder_send_log (channel 'whatsapp'): queued when the bot takes it, then sent /
// not_on_whatsapp / failed when the bot reports back.
//
// What the bot receives (POST, JSON):
//   headers  Content-Type: application/json
//            Authorization: Bearer <GROK_WEBHOOK_SECRET>
//            X-Webhook-Secret: <GROK_WEBHOOK_SECRET>
//            X-JainE-Timestamp: <unix seconds>
//            X-JainE-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<raw body>" with GROK_WEBHOOK_SECRET>
//   body     { trigger_type: "manual" | "scheduled" | "test", triggered_by, batch_id, whatsapp_profile, message_template,
//              callback_url, recipients: [{ log_id, booking_no, customer_name, phone (+91...), project, unit, net_outstanding,
//              net_outstanding_formatted, message (the template filled in), pdf_url (S3, 2 hours), pdf_filename }] }
// What the bot sends back (POST to callback_url, header X-Webhook-Secret):
//   { action: "wa_reminder_result", batch_id, results: [{ log_id, booking_no, phone, status: "sent"|"not_on_whatsapp"|"failed", error? }] }
// The bot may also answer the first request with the same { results: [...] } straight away.

import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import { letterData, letterPdf } from "./reminder-letter.ts";

type J = (o: unknown, status?: number) => Response;
const MIN_AMOUNT = 5000, MAX_REAL = 25, MAX_TEST = 5, LINK_SECONDS = 7200;
const PROFILES = ["Post Sales 1", "Post Sales 2", "Post Sales 3", "Post Sales 4"];
const STATUSES = ["sent", "not_on_whatsapp", "failed"];
const inr = (n: unknown) => Math.round(Number(n) || 0).toLocaleString("en-IN");
const projName = (s: unknown) => String(s || "").replace(/\(.*?\)/g, "").replace(/\s+/g, " ").trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const todayIst = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export const WA_DEFAULT_BODY = "Dear Sir/Madam,\n\nThis is a friendly reminder that the total amount of Rs. {Amount} is currently outstanding for your property. We kindly request you to clear this balance at your earliest convenience to avoid any applicable delay charges as per the agreed terms.\n\nIf you have any questions regarding your account or require any further information, our team is here to assist you.\n\nThis is a computer-generated message, and payments made in the last 48 hours may not be reflected in the amount above. Please send an email to pallabita@thejaingroup.com in case of any clarifications.\n\nRegards,\n\nAccounts & Post Sales Department\nJain Group";

// An Indian mobile as +91XXXXXXXXXX, or null. Farvision's field can hold "98300 12345", "+91-9830012345", "09830012345" or
// two numbers ("9830012345 / 9831112345") - the first usable one is taken.
export function waPhone(s: unknown): string | null {
  for (const part of String(s ?? "").split(/[\/,;&]| or /i)) {
    let d = part.replace(/\D/g, "");
    if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
    else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
    else if (d.length === 13 && d.startsWith("091")) d = d.slice(3);
    if (/^[6-9]\d{9}$/.test(d)) return "+91" + d;
  }
  return null;
}
export function waFill(t: string, r: any) {
  return String(t || "").replace(/\{Amount\}/g, inr(r.net_outstanding)).replace(/\{Net Outstanding\}/g, inr(r.net_outstanding))
    .replace(/\{Customer Name\}/g, String(r.customer_name || "").trim()).replace(/\{Project\}/g, r.project || "").replace(/\{Flat\}/g, r.unit || "");
}
async function hmacHex(secret: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function sameText(a: string, b: string) {   // compared in full every time, so the answer takes as long either way
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b); let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

// The letter into S3 (private) and a GET link that works for LINK_SECONDS.
async function letterLink(pdf: Uint8Array, bno: string) {
  const bucket = Deno.env.get("S3_BUCKET"), region = Deno.env.get("S3_REGION");
  if (!bucket || !region || !Deno.env.get("AWS_ACCESS_KEY_ID")) throw new Error("S3 is not set up for this function");
  const aws = new AwsClient({ accessKeyId: Deno.env.get("AWS_ACCESS_KEY_ID")!, secretAccessKey: Deno.env.get("AWS_SECRET_ACCESS_KEY")!, region, service: "s3" });
  const filename = "Reminder Letter - " + bno.replace(/[^\w\-]+/g, "_") + ".pdf";
  const key = "reminder-letters/" + todayIst() + "/" + bno.replace(/[^\w\-]+/g, "_") + "-" + crypto.randomUUID().slice(0, 8) + ".pdf";
  const url = `https://${bucket}.s3.${region}.amazonaws.com/${key.split("/").map(encodeURIComponent).join("/")}`;
  const put = await aws.fetch(url, { method: "PUT", body: pdf, headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${filename}"` } });
  if (!put.ok) throw new Error("S3 upload " + put.status + ": " + (await put.text()).slice(0, 200));
  const signed = await aws.sign(url + "?X-Amz-Expires=" + LINK_SECONDS, { method: "GET", aws: { signQuery: true } });
  return { pdf_url: signed.url, pdf_filename: filename, key };
}

// Writes what the bot reported into the log. Only rows of that call (batch_id) can be changed.
async function applyResults(PS: any, batchId: string, results: any[]) {
  let n = 0;
  for (const x of (Array.isArray(results) ? results : []).slice(0, 500)) {
    const st = String(x?.status || "").toLowerCase();
    if (!STATUSES.includes(st)) continue;
    let q = PS.from("reminder_send_log").update({ status: st, ok: st === "sent", error: st === "sent" ? null : String(x?.error || (st === "not_on_whatsapp" ? "not on WhatsApp" : "failed")).slice(0, 300) })
      .eq("batch_id", batchId).eq("channel", "whatsapp");
    if (Number(x?.log_id) > 0) q = q.eq("id", Number(x.log_id));
    else if (x?.booking_no) { q = q.eq("booking_no", String(x.booking_no)); if (x?.phone) q = q.eq("recipient_phone", String(x.phone)); }
    else continue;
    const { error } = await q; if (!error) n++;
  }
  return n;
}

/* THE SENDING ITSELF - used by the page (manual / test) and by the scheduled run.
   rows: the customers, as postsales.outstanding_reminder_list gives them (booking_no, customer_name, project, tower, unit_code,
   net_outstanding, phone, held, change). testTo: test recipients ({id, phone, customer_name}) - when given, each customer's
   message goes to those numbers only and is logged as a test. Returns one result per customer (and per test number). */
export async function waDispatch(db: any, rows: any[], o: { trigger: "manual" | "scheduled" | "test"; by: string; testTo?: any[]; status?: Record<string, string> }) {
  const PS = db.schema("postsales");
  const URL_ = Deno.env.get("GROK_WEBHOOK_URL"), SECRET = Deno.env.get("GROK_WEBHOOK_SECRET");
  if (!URL_ || !SECRET) return { error: "WhatsApp is not set up yet - the bot's address (GROK_WEBHOOK_URL) and secret (GROK_WEBHOOK_SECRET) have not been saved." };
  const isTest = !!o.testTo?.length;
  const [{ data: st }, { data: maps }] = await Promise.all([
    PS.from("reminder_settings").select("wa_body").eq("id", 1).maybeSingle(),
    PS.from("wa_profiles").select("project,profile")]);
  const template = String(st?.wa_body || WA_DEFAULT_BODY);
  const profileOf: Record<string, string> = {}; (maps || []).forEach((m: any) => { profileOf[m.project] = m.profile; });
  const bnos = rows.map((r) => r.booking_no);
  const dayStart = todayIst() + "T00:00:00+05:30";
  const { data: done } = isTest ? { data: [] } : await PS.from("reminder_send_log").select("booking_no").eq("channel", "whatsapp").eq("test", false)
    .in("status", ["queued", "sent"]).gte("sent_at", dayStart).in("booking_no", bnos.length ? bnos : ["-"]);
  const sentToday = new Set((done || []).map((x: any) => x.booking_no));

  const out: any[] = [];
  const groups: Record<string, any[]> = {};   // profile -> recipients
  for (const r of rows) {
    // 23 Dec 2026 (Ayush): Gurukul + Ananta -> Post Sales 1, Gateway Pailan -> 2, Jain Pailan -> 4, "any other will go from Post Sales 3"
    const bno = r.booking_no, phone = waPhone(r.phone), profile = profileOf[r.project] || "Post Sales 3";
    const fstat = o.status ? o.status[bno] : "Active";
    const why = r.change === "removed" ? "no longer outstanding" : fstat !== "Active" ? "booking not active in Farvision" : r.held ? "held back"
      : Number(r.net_outstanding || 0) < MIN_AMOUNT ? "under Rs 5,000" : (!isTest && !phone) ? "no usable mobile number on record"
      : !profile ? "no WhatsApp account chosen for " + projName(r.project) + " (Post Sales > Setup > WhatsApp)"
      : (!isTest && sentToday.has(bno)) ? "already sent on WhatsApp today" : null;
    if (why) { out.push({ booking_no: bno, ok: false, skipped: true, error: why }); continue; }
    let link: any;
    try {
      const d = await letterData(db, bno);
      if (d.net == null || Math.abs(d.total - Number(r.net_outstanding || 0)) > 1) { out.push({ booking_no: bno, ok: false, skipped: true, error: `letter total Rs ${inr(d.total)} does not match Net Outstanding Rs ${inr(r.net_outstanding)}` }); continue; }
      link = await letterLink(await letterPdf(d), bno);
    } catch (e) { out.push({ booking_no: bno, ok: false, error: "letter: " + String((e as Error)?.message || e).slice(0, 200) }); continue; }
    const base = { booking_no: bno, customer_name: String(r.customer_name || "").trim(), project: projName(r.project),
      unit: [r.tower, r.unit_code].filter(Boolean).join(" "), net_outstanding: Math.round(Number(r.net_outstanding || 0) * 100) / 100 };
    const message = waFill(template, base);
    const targets = isTest ? o.testTo!.map((t: any) => waPhone(t.phone)).filter(Boolean) as string[] : [phone!];
    for (const to of targets) (groups[profile] = groups[profile] || []).push({ ...base, phone: to, net_outstanding_formatted: "Rs. " + inr(base.net_outstanding), message, ...link });
  }

  for (const profile of Object.keys(groups)) {
    const recips = groups[profile], batch = crypto.randomUUID();
    // logged first (queued), so the bot can be given each row's id
    const logRows = recips.map((x) => ({ sent_by: o.by, from_email: "WhatsApp - " + profile, recipient_email: null, recipient_phone: x.phone, customer_name: x.customer_name,
      booking_no: x.booking_no, subject: (isTest ? "[TEST] " : "") + "WhatsApp reminder", ok: false, error: null, test: isTest, amount: x.net_outstanding, project: x.project,
      unit: x.unit, source: o.trigger === "scheduled" ? "Schedule" : "JAIN-E", attachment: x.pdf_filename, channel: "whatsapp", status: "queued", wa_profile: profile, batch_id: batch }));
    const { data: logged, error: le } = await PS.from("reminder_send_log").insert(logRows).select("id,booking_no,recipient_phone");
    if (le) { recips.forEach((x) => out.push({ booking_no: x.booking_no, to: x.phone, ok: false, error: "log: " + le.message })); continue; }
    const idOf: Record<string, number> = {}; (logged || []).forEach((l: any) => { idOf[l.booking_no + "|" + l.recipient_phone] = l.id; });
    const payload = { trigger_type: o.trigger, triggered_by: o.by, batch_id: batch, whatsapp_profile: profile, message_template: template,
      callback_url: Deno.env.get("SUPABASE_URL") + "/functions/v1/customer-invite",
      recipients: recips.map((x) => ({ log_id: idOf[x.booking_no + "|" + x.phone] || null, booking_no: x.booking_no, customer_name: x.customer_name, phone: x.phone,
        project: x.project, unit: x.unit, net_outstanding: x.net_outstanding, net_outstanding_formatted: x.net_outstanding_formatted, message: x.message,
        pdf_url: x.pdf_url, pdf_filename: x.pdf_filename })) };
    const body = JSON.stringify(payload), ts = String(Math.floor(Date.now() / 1000));
    let okCall = false, err: string | null = null, reply: any = null;
    for (let t = 1; t <= 2 && !okCall; t++) {
      try {
        // 23 Dec 2026: the bot's webhook checks Authorization: Bearer <secret>; the other headers stay as well
        const r = await fetch(URL_, { method: "POST", body, signal: AbortSignal.timeout(30_000), headers: { "Content-Type": "application/json",
          "Authorization": "Bearer " + SECRET, "X-Webhook-Secret": SECRET, "X-JainE-Timestamp": ts, "X-JainE-Signature": "sha256=" + await hmacHex(SECRET, ts + "." + body) } });
        const txt = await r.text();
        if (r.ok) { okCall = true; err = null; try { reply = JSON.parse(txt); } catch { /* not JSON - fine */ } }
        else err = ("bot answered " + r.status + ": " + txt).slice(0, 300);
      } catch (e) { err = "bot not reachable: " + String((e as Error)?.message || e).slice(0, 250); }
      if (!okCall && t < 2) await new Promise((z) => setTimeout(z, 3000));
    }
    if (!okCall) await PS.from("reminder_send_log").update({ status: "failed", error: err }).eq("batch_id", batch);
    else if (reply?.results) await applyResults(PS, batch, reply.results);
    recips.forEach((x) => out.push({ booking_no: x.booking_no, to: x.phone, profile, ok: okCall, queued: okCall, error: err }));
  }
  return { ok: true, test: isTest, queued: out.filter((x) => x.queued).length, failed: out.filter((x) => !x.ok && !x.skipped).length,
           skipped: out.filter((x) => x.skipped).length, results: out };
}

// { action: "wa_reminder_send", booking_nos, test_to? } - anyone with the Post Sales module.
export async function waReminderSend(req: Request, body: any, db: any, j: J, SB: string, createClient: any): Promise<Response> {
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const asUser = createClient(SB, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: "Bearer " + bearer } } });
  const { data: who } = await asUser.auth.getUser();
  const me = String(who?.user?.email || "").toLowerCase();
  if (!me) return j({ error: "Please sign in again." }, 401);
  const { data: allowed, error: ae } = await asUser.schema("app").rpc("has_module", { p_module: "postsales" });
  if (ae) return j({ error: "Could not check your Post Sales access: " + ae.message }, 500);
  if (allowed !== true) return j({ error: "Only people with the Post Sales module can send reminders." }, 403);

  const PS = db.schema("postsales");
  const testIds = (Array.isArray(body?.test_to) ? body.test_to : []).map(Number).filter((x: number) => x > 0).slice(0, MAX_TEST);
  const isTest = testIds.length > 0;
  const { data: mode } = await db.schema("acc").from("job_secrets").select("value").eq("name", "wa_reminder_mode").maybeSingle();
  if (!isTest && String(mode?.value || "off") !== "live") return j({ error: "WhatsApp reminders to customers are not switched on yet - only Test WhatsApp works for now." }, 409);
  let testTo: any[] = [];
  if (isTest) {
    const { data: tt } = await PS.from("reminder_test_recipients").select("id,phone,customer_name").in("id", testIds);
    testTo = (tt || []).filter((t: any) => waPhone(t.phone));
    if (!testTo.length) return j({ error: "Choose at least one test WhatsApp number." }, 400);
  }
  const want: string[] = [...new Set<string>((Array.isArray(body?.booking_nos) ? body.booking_nos : []).map((x: unknown) => String(x)))].slice(0, isTest ? MAX_TEST : MAX_REAL);
  if (!want.length) return j({ error: "Choose at least one customer." }, 400);

  const { data: list, error: le } = await asUser.schema("postsales").rpc("outstanding_reminder_list");
  if (le) return j({ error: "Could not read the reminder list: " + le.message }, 500);
  const byNo: Record<string, any> = {}; (list || []).forEach((r: any) => { byNo[r.booking_no] = r; });
  const { data: ob } = await db.schema("cust").from("import_batches").select("raw_rows").eq("import_type", "outstanding").eq("status", "completed")
    .order("imported_at", { ascending: false }).limit(1).maybeSingle();
  const status: Record<string, string> = {}; ((ob?.raw_rows) || []).forEach((x: any) => { if (x?.bookingNo) status[x.bookingNo] = String(x.status || ""); });
  const rows = want.map((b) => byNo[b]).filter(Boolean);
  const missing = want.filter((b) => !byNo[b]).map((b) => ({ booking_no: b, ok: false, skipped: true, error: "not on the reminder list" }));
  const r = await waDispatch(db, rows, { trigger: isTest ? "test" : "manual", by: me, testTo: isTest ? testTo : undefined, status });
  if ((r as any).error) return j({ error: (r as any).error }, 409);
  const res = r as any; res.results = missing.concat(res.results); res.skipped += missing.length;
  return j(res);
}

// { action: "wa_reminder_result", batch_id, results } - the bot only (X-Webhook-Secret).
export async function waReminderResult(req: Request, body: any, db: any, j: J): Promise<Response> {
  const SECRET = Deno.env.get("GROK_WEBHOOK_SECRET") || "";
  // 23 Dec 2026: the bot sent its reports with Authorization: Bearer (as its own webhook expects) and was refused - so the
  // secret is taken from X-Webhook-Secret, Authorization: Bearer, or a "secret" field in the body, whichever comes
  const cands = [req.headers.get("x-webhook-secret"), (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""), body?.secret]
    .map((x) => String(x ?? "").trim()).filter(Boolean);
  if (!SECRET || !cands.some((g) => sameText(g, SECRET))) {
    const xs = String(req.headers.get("x-webhook-secret") || "");
    console.log("wa_reminder_result refused - x-webhook-secret length", xs.length, "starts", JSON.stringify(xs.slice(0, 6)), "| expected length", SECRET.length, "starts", JSON.stringify(SECRET.slice(0, 6)), "| headers:", [...req.headers.keys()].join(","));
    return j({ error: "unauthorized - send the shared secret as Authorization: Bearer <secret> or X-Webhook-Secret" }, 401);
  }
  const batch = String(body?.batch_id || "");
  if (!/^[0-9a-f-]{36}$/i.test(batch)) return j({ error: "batch_id is missing" }, 400);
  const n = await applyResults(db.schema("postsales"), batch, body?.results);
  return j({ ok: true, updated: n });
}
