// cp-invoice-reminder - 2 Dec 2026 (Ayush): "when an Invoice is Raised, 3 days after the day it is submitted a reminder goes to
// Sanhita Mukherjee and Sandip Das that it has been 3 days since the invoice was raised - please give attention". Bills = the CP
// brokerage bill (Bill Raised) AND the executive bills (Executive 50% / Executive full Invoice Date = the day the executive
// submitted the claim form). Only bills NOT paid yet. Once per bill (cpm.emails kind 'invoice_reminder', event_key).
// One email per run listing every bill that has reached 3 days. Sent from Avishek Das's mailbox (his JainE "Connect Google")
// or, until he connects, from the JainE ai@ mailbox (GMAIL_USER / GMAIL_APP_PASSWORD).
//   {}               -> send (the daily cron, 10:00 IST)
//   {"dry": true}    -> only list what would go, nothing sent or written
// Who may call: the cron (x-ads-secret = acc.job_secrets 'ads_daily').
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const SB = Deno.env.get("SUPABASE_URL")!, SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(SB, SRV);
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const TO = ["pr1@thejaingroup.com", "marketing@thejaingroup.com"];   // Sanhita Mukherjee, Sandip Das
const CP_MAILBOX = "sm.sales4@thejaingroup.com";                   // Avishek Das
const START = "2026-11-29";   // bills raised before the reminder went live are not reminded about
const KIND: Record<string, string> = { brokerage: "CP brokerage bill", exec50: "Executive incentive - 50%", execfull: "Executive incentive - full" };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dt = (s: string) => { const p = String(s).slice(0, 10).split("-"); return `${+p[2]} ${MON[+p[1] - 1]} ${p[0]}`; };
const inr = (n: number | null) => n == null || !isFinite(n) ? "-" : "₹" + Math.round(n).toLocaleString("en-IN");
const h = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

Deno.serve(async (req) => {
  if (req.method !== "POST") return j({ error: "POST only" }, 405);
  const { data: s } = await db.schema("acc").from("job_secrets").select("value").eq("name", "ads_daily").maybeSingle();
  const given = req.headers.get("x-ads-secret") || "";
  if (!given || !s?.value || given !== s.value) return j({ error: "unauthorized" }, 401);
  const body = await req.json().catch(() => ({}));
  const C = db.schema("cpm");
  const due = addDays(istToday(), -3);

  const { data: po, error: e1 } = await C.from("payouts").select("booking_id,kind,amount,bill_date,doc_id,paid_date")
    .in("kind", ["brokerage", "exec50", "execfull"]).is("paid_date", null).not("bill_date", "is", null)
    .gte("bill_date", START).lte("bill_date", due);
  if (e1) return j({ ok: false, error: e1.message }, 500);
  if (!po?.length) return j({ ok: true, bills: 0 });
  const key = (p: any) => `inv3:${p.booking_id}:${p.kind}:${p.bill_date}`;
  const { data: done } = await C.from("emails").select("event_key").eq("kind", "invoice_reminder").in("event_key", po.map(key));
  const sent = new Set((done || []).map((x: any) => x.event_key));
  const todo = po.filter((p: any) => !sent.has(key(p)));
  if (!todo.length) return j({ ok: true, bills: 0 });

  const ids = [...new Set(todo.map((p: any) => p.booking_id))];
  const [{ data: bk }, { data: pt }] = await Promise.all([
    C.from("bookings").select("id,client_name,project,flat,partner_id,cp_executive,unit_status").in("id", ids),
    C.from("partners").select("id,name"),
  ]);
  const B: Record<string, any> = {}; (bk || []).forEach((b: any) => B[b.id] = b);
  const P: Record<string, string> = {}; (pt || []).forEach((p: any) => P[p.id] = p.name);
  const today = istToday();
  const rows = todo.filter((p: any) => B[p.booking_id] && B[p.booking_id].unit_status !== "Cancelled").map((p: any) => {
    const b = B[p.booking_id];
    return { p, b, bill: KIND[p.kind], who: p.kind === "brokerage" ? (P[b.partner_id] || "-") : (b.cp_executive || "-"),
      days: Math.round((Date.parse(today) - Date.parse(p.bill_date)) / 864e5) };
  }).sort((a: any, b: any) => a.p.bill_date.localeCompare(b.p.bill_date));
  if (!rows.length) return j({ ok: true, bills: 0 });
  if (body.dry) return j({ ok: true, dry: true, to: TO, bills: rows.map((r: any) => ({ bill: r.bill, client: r.b.client_name, project: r.b.project, flat: r.b.flat, who: r.who, amount: r.p.amount, raised: r.p.bill_date, days: r.days, doc_id: r.p.doc_id })) });

  // the email
  const one = rows.length === 1 ? rows[0] : null;
  const subject = one ? `Invoice pending 3 days · ${one.b.project} ${one.b.flat}` : `Invoices pending 3 days · ${rows.length} bills`;
  const td = "padding:9px 12px;border-bottom:1px solid #e2e8f0;font-size:13px;vertical-align:top";
  const th = "padding:9px 12px;background:#f1f5f9;color:#475569;font-size:11px;font-weight:700;letter-spacing:.04em;text-align:left;border-bottom:1px solid #e2e8f0";
  const html = `<div style="background:#eef2f6;padding:24px 12px;font-family:Inter,Arial,Helvetica,sans-serif;color:#1e293b">`
    + `<table role="presentation" cellpadding="0" cellspacing="0" style="max-width:820px;width:100%;margin:0 auto;background:#ffffff;border:1px solid #dfe5ec;border-radius:10px;border-collapse:separate;overflow:hidden">`
    + `<tr><td style="padding:28px 36px 26px;font-size:14.5px;line-height:1.65">`
    + `<p style="margin:0 0 14px">Dear Sanhita and Sandip,</p>`
    + `<p style="margin:0 0 16px">It has been <b>3 days since ${one ? "the invoice below was" : "the invoices below were"} raised</b> and ${one ? "it is" : "they are"} not paid yet. Please give ${one ? "it" : "them"} your attention.</p>`
    + `<table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;margin:0 0 18px">`
    + `<tr><th style="${th}">Bill</th><th style="${th}">Client</th><th style="${th}">Project · Flat</th><th style="${th}">CP / Executive</th><th style="${th};text-align:right">Amount</th><th style="${th}">Invoice raised</th><th style="${th};text-align:right">Days</th></tr>`
    + rows.map((r: any) => `<tr><td style="${td};font-weight:600">${h(r.bill)}${r.p.doc_id ? `<div style="color:#64748b;font-weight:400;font-size:11.5px">Doc ID ${h(r.p.doc_id)}</div>` : ""}</td>`
      + `<td style="${td}">${h(r.b.client_name)}</td><td style="${td}">${h(r.b.project)} · ${h(r.b.flat)}</td><td style="${td}">${h(r.who)}</td>`
      + `<td style="${td};text-align:right;font-weight:700">${inr(r.p.amount == null ? null : Number(r.p.amount))}</td><td style="${td}">${dt(r.p.bill_date)}</td>`
      + `<td style="${td};text-align:right"><span style="display:inline-block;background:#fff7ed;color:#9a3412;font-weight:700;border-radius:999px;padding:1px 9px">${r.days}</span></td></tr>`).join("")
    + `</table>`
    + `<p style="margin:0 0 14px;color:#475569;font-size:13px">You can see each bill's Invoice Processing step in JainE &gt; CP Monitoring &gt; Booking Monitoring.</p>`
    + `<p style="margin:0">Regards,<br><b>CP Team</b>, The Jain Group</p></td></tr></table></div>`;
  const text = `Dear Sanhita and Sandip,\n\nIt has been 3 days since the invoice(s) below were raised and not paid yet. Please give them your attention.\n\n`
    + rows.map((r: any) => `- ${r.bill}: ${r.b.client_name}, ${r.b.project} ${r.b.flat}, ${r.who}, ${inr(r.p.amount == null ? null : Number(r.p.amount))}, raised ${dt(r.p.bill_date)} (${r.days} days)${r.p.doc_id ? ", Doc ID " + r.p.doc_id : ""}`).join("\n")
    + `\n\nRegards,\nCP Team, The Jain Group`;

  // record first (once per bill), then send
  const ins = rows.map((r: any) => ({ booking_id: r.p.booking_id, partner_id: r.b.partner_id, kind: "invoice_reminder", recipient: TO.join(", "),
    subject, body: text, status: "queued", event_key: key(r.p) }));
  const { data: made, error: e2 } = await C.from("emails").insert(ins).select("id");
  if (e2) return j({ ok: false, error: "could not record the reminder: " + e2.message }, 500);
  const madeIds = (made || []).map((x: any) => x.id);
  try {
    const gTok = await googleToken(CP_MAILBOX);
    const from = gTok ? `Avishek Das - The Jain Group <${CP_MAILBOX}>` : `The Jain Group <${Deno.env.get("GMAIL_USER")}>`;
    const raw = rawMime({ from, to: TO, subject, text, html });
    if (gTok) await gmailSendRaw(gTok, raw);
    else {
      const GU = Deno.env.get("GMAIL_USER"), GP = Deno.env.get("GMAIL_APP_PASSWORD");
      if (!GU || !GP) throw new Error("no mailbox to send from");
      await smtpSendRaw(GU, GP, TO, raw);
    }
    await C.from("emails").update({ status: "sent", sent_at: new Date().toISOString() }).in("id", madeIds);
    return j({ ok: true, bills: rows.length, via: gTok ? "avishek-google" : "ai-mailbox" });
  } catch (e) {
    const msg = String((e as Error).message || e).slice(0, 300);
    await C.from("emails").update({ status: "failed", error: msg }).in("id", madeIds);
    return j({ ok: false, error: msg }, 502);
  }
});

async function googleToken(email: string): Promise<string | null> {
  const { data } = await db.schema("acc").from("google_tokens").select("refresh_token,scope").eq("email", email).maybeSingle();
  if (!data?.refresh_token || !String(data.scope || "").includes("gmail.send")) return null;
  const t = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: data.refresh_token, grant_type: "refresh_token" }).toString() }).then((x) => x.json()).catch(() => ({}));
  return t?.access_token || null;
}
async function gmailSendRaw(token: string, raw: Uint8Array) {
  const r = await fetch("https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media", {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "message/rfc822" }, body: raw });
  if (!r.ok) throw new Error("Gmail " + r.status + " " + (await r.text()).slice(0, 160));
}
function encSubject(s: string) { return /^[\x00-\x7f]*$/.test(s) ? s : "=?UTF-8?B?" + encodeBase64(new TextEncoder().encode(s)) + "?="; }
function rawMime(o: { from: string; to: string[]; subject: string; text: string; html: string }): Uint8Array {
  const id = () => crypto.randomUUID().split("-").join("");
  const alt = "=_a" + id(), wrap = (s: string) => s.replace(/.{76}/g, "$&\r\n"), enc = (s: string) => encodeBase64(new TextEncoder().encode(s));
  const head = ["From: " + o.from, "To: " + o.to.join(", "), "Subject: " + encSubject(o.subject), "MIME-Version: 1.0",
    "Date: " + new Date().toUTCString().replace("GMT", "+0000"), "Message-ID: <" + id() + "@thejaingroup.com>", 'Content-Type: multipart/alternative; boundary="' + alt + '"'].join("\r\n");
  const bodyS = "--" + alt + "\r\nContent-Type: text/plain; charset=\"utf-8\"\r\nContent-Transfer-Encoding: base64\r\n\r\n" + wrap(enc(o.text)) + "\r\n"
    + "--" + alt + "\r\nContent-Type: text/html; charset=\"utf-8\"\r\nContent-Transfer-Encoding: base64\r\n\r\n" + wrap(enc(o.html)) + "\r\n--" + alt + "--\r\n";
  return new TextEncoder().encode(head + "\r\n\r\n" + bodyS);
}
async function smtpSendRaw(user: string, pass: string, rcpts: string[], raw: Uint8Array) {
  const conn = await (Deno as any).connectTls({ hostname: "smtp.gmail.com", port: 465 });
  const te = new TextEncoder(), td = new TextDecoder(); let buf = "";
  const writeAll = async (u: Uint8Array) => { let off = 0; while (off < u.length) off += await conn.write(u.subarray(off)); };
  const readResp = async (): Promise<{ code: number; text: string }> => { for (;;) {
    const lines = buf.split("\r\n");
    for (let i = 0; i < lines.length - 1; i++) if (/^\d{3} /.test(lines[i]) || /^\d{3}$/.test(lines[i])) { const text = lines.slice(0, i + 1).join(" | "); buf = lines.slice(i + 1).join("\r\n"); return { code: Number(lines[i].slice(0, 3)), text }; }
    const chunk = new Uint8Array(8192), n = await conn.read(chunk); if (n === null) throw new Error("SMTP connection closed"); buf += td.decode(chunk.subarray(0, n)); } };
  const cmd = async (c: string, ok: number[]) => { await writeAll(te.encode(c + "\r\n")); const r = await readResp(); if (!ok.includes(r.code)) throw new Error("SMTP " + r.text.slice(0, 160)); return r; };
  try {
    const hello = await readResp(); if (hello.code !== 220) throw new Error("SMTP " + hello.text.slice(0, 160));
    await cmd("EHLO jaine.thejaingroup.com", [250]);
    await cmd("AUTH PLAIN " + btoa(String.fromCharCode(0) + user + String.fromCharCode(0) + pass), [235]);
    await cmd("MAIL FROM:<" + user + ">", [250]);
    for (const r of rcpts) await cmd("RCPT TO:<" + r + ">", [250, 251]);
    await cmd("DATA", [354]); await writeAll(raw); await writeAll(te.encode("\r\n.\r\n"));
    const done = await readResp(); if (done.code !== 250) throw new Error("SMTP " + done.text.slice(0, 160));
    try { await cmd("QUIT", [221]); } catch (_) { /* accepted */ }
  } finally { try { conn.close(); } catch (_) { /* ignore */ } }
}
