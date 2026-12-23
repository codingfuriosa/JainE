// Customer Portal: sign in with a one-time code sent by email. No passwords.
//
//   { action: "send",   email }        -> emails a 6-digit code (valid 10 minutes)
//   { action: "verify", email, code }  -> checks it and returns a token_hash; the login page turns
//                                         that into a session with sb.auth.verifyOtp()
//   { action: "invite", customerIds, resend?, helpLine? }   STAFF ONLY (caller's JWT is checked)
//                                      -> emails each customer the "your portal is open" invitation
//   { action: "invite_test", helpLine? }  STAFF ONLY -> the same invitation, to the caller's own email
//   { action: "booking_doc_mail" | "booking_welcome_auto", ... }  Booking Form documents (Welcome
//                                      Letter, Allotment Letter, Agreement Draft) - see booking-mail.ts
//
// Customer mail (invitations and sign-in codes) goes out from customercare1@thejaingroup.com:
// CUSTOMER_MAIL_USER / CUSTOMER_MAIL_APP_PASSWORD. Invitations need them; codes fall back to the
// GMAIL_USER account until they are set.
//
// Why it is called customer-invite: this slot used to hold the staff-set-password function of that
// name. The project is at its plan's limit on edge functions, so the email-code sign-in replaced it
// in place rather than being added as a new one. Nobody has to create or hand over a login any more.
// The auth account is created on the customer's first correct code - but only for an email that
// cust.login_customer_for_email() accepts: an active customer holding a live flat in a project with
// sign-in on for that flat's project and block (Customer Features). Checked on send AND again on verify.
//
// Mail goes out through Gmail SMTP (see CUSTOMER_MAIL_* above), not Supabase's built-in mailer,
// which allows only a handful of emails an hour.
//
// Deployed with --no-verify-jwt: whoever calls this is, by definition, not signed in yet.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";
import { handleBookingMail } from "./booking-mail.ts";
import { bounceCheck } from "./booking-bounce.ts";
import { postsalesMailSync, postsalesMailHistory } from "./postsales-mail.ts";
import { reminderSend, reminderSendCustomers } from "./postsales-reminder.ts";
import { reminderSentCheck } from "./reminder-check.ts";
import { reminderLogSync, reminderLogRefill } from "./reminder-log-sync.ts";
import { reminderScheduleRun, reminderLetterCheck } from "./reminder-schedule.ts";
import { legalHearingOverdue } from "./legal-overdue.ts";
import { waReminderSend, waReminderResult } from "./wa-reminder.ts";

// 13 Nov 2026: denomailer 1.6.0 packs html/text as quoted-printable itself and gets it wrong (lower-case =3d, broken wrapping), so some mail apps show raw code.
// Hand it base64 parts instead; every mail app reads them.
function b64Part(mimeType: string, s: string) {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const b64 = btoa(bin).replace(/.{76}(?=.)/g, "$&\r\n");
  return { mimeType: `${mimeType}; charset="utf-8"`, content: b64, transferEncoding: "base64" };
}
function htmlToText(html: string) {
  return html.replace(/<(br|\/p|\/div|\/tr|\/li|\/h[1-6])\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/\n{3,}/g, "\n\n").trim();
}
function mailBody(text: string | undefined, html?: string) {
  const t = text && text.trim() ? text : html ? htmlToText(html) : "";
  return { mimeContent: html ? [b64Part("text/plain", t), b64Part("text/html", html)] : [b64Part("text/plain", t)] };
}
// 14 Nov 2026: denomailer 1.6.0 writes a non-ASCII subject as =?utf-8?Q?...?= WITHOUT escaping spaces or "?" and folds it with "=" line breaks. That is an invalid header, so some
// mail apps then show the WHOLE message as raw source (headers, boundaries, base64). A subject that is plain ASCII is passed through untouched, so make every subject ASCII first.
function asciiSubject(s: string) {
  const M: Record<string, string> = { "—": "-", "–": "-", "‒": "-", "−": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "…": "...", "₹": "Rs.", " ": " ", "•": "-", "·": "-", "×": "x" };
  return String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x00-\x7f]/g, (c) => M[c] ?? "").replace(/[\r\n]+/g, " ").replace(/\s{2,}/g, " ").trim().replace(/^=\?/, "= ?");
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", ...CORS } });

const CODE_MINUTES = 10;
const MAX_TRIES = 5;         // wrong guesses allowed on one code
const RESEND_SECONDS = 60;   // gap between two codes for the same email
const MAX_PER_HOUR = 5;      // codes per email per hour

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d)).map(b => b.toString(16).padStart(2, "0")).join("");
}
function sixDigits() {
  // Rejection sampling, so every code from 000000 to 999999 is equally likely.
  const buf = new Uint32Array(1);
  let n: number;
  do { crypto.getRandomValues(buf); n = buf[0]; } while (n >= 4294000000);
  return String(n % 1000000).padStart(6, "0");
}
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
// "Mr. PROJJAL MUKHERJEE" -> "Projjal Mukherjee" for the greeting.
function niceName(full: string) {
  const n = (full || "").replace(/^(mr|mrs|ms|miss|dr|shri|smt)\.?\s+/i, "").trim().replace(/\.$/, "");
  return n.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
}

function codeEmail(name: string, code: string) {
  const hello = name ? `Dear ${esc(name)},` : "Hello,";
  const text = `${name ? "Dear " + name + "," : "Hello,"}\n\nYour Jain Group Customer Portal sign-in code is ${code}\n\n` +
    `It works for ${CODE_MINUTES} minutes and only once. If you did not try to sign in, you can ignore this email.\n\n` +
    `Jain Group (automated message, please do not reply)`;
  const html = `<div style="margin:0;padding:24px;background:#f4f6fb;font-family:'Segoe UI',Arial,sans-serif">
  <div style="max-width:440px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e9f0">
    <div style="background:#0f1e3d;padding:20px 26px">
      <div style="color:#ffffff;font-size:16px;font-weight:700;letter-spacing:.3px">Jain Group</div>
      <div style="color:#9db2d6;font-size:12px;margin-top:2px">Customer Portal</div>
    </div>
    <div style="padding:26px">
      <p style="margin:0 0 10px;color:#0b1220;font-size:15px">${hello}</p>
      <p style="margin:0 0 18px;color:#475569;font-size:14px;line-height:1.6">Use this code to sign in to your Customer Portal:</p>
      <div style="font-size:34px;font-weight:700;letter-spacing:10px;color:#0f1e3d;background:#f1f5fb;border:1px solid #dbe4f3;border-radius:10px;padding:16px 0;text-align:center">${code}</div>
      <p style="margin:18px 0 0;color:#64748b;font-size:13px;line-height:1.6">It works for ${CODE_MINUTES} minutes and can be used only once. Never share this code with anyone &mdash; Jain Group staff will never ask you for it.</p>
      <p style="margin:12px 0 0;color:#94a3b8;font-size:12.5px;line-height:1.6">If you did not try to sign in, you can safely ignore this email.</p>
    </div>
    <div style="padding:14px 26px;background:#f8fafc;border-top:1px solid #e5e9f0">
      <p style="margin:0;color:#94a3b8;font-size:12px">Automated message from Jain Group. Please do not reply to this email.</p>
    </div>
  </div>
</div>`;
  return { text, html };
}

const PORTAL_URL = (Deno.env.get("PORTAL_URL") || "https://jaingroupe.netlify.app").replace(/\/$/, "");
const LOGIN_URL = PORTAL_URL + "/customer-login.html";

// The invitation names the customer's own project (7 Dec 2026: it said "Dream Gurukul" to everyone, so
// Dream Ananta could not be invited). Farvision names -> readable: "DREAM GURUKUL(DOLTALA MADHYAMGRAM)"
// -> "Dream Gurukul", "DREAM ONE BLK 1 \ 2" -> "Dream One", "DREAM JAIN-PAILAN" -> "Dream Jain-Pailan".
function projectTitle(name: string) {
  const s = String(name || "").split("(")[0].replace(/\s+BLK\b.*$/i, "").replace(/[\s-]+PROJECTS?\s*$/i, "")
    .replace(/[.\s]+$/, "").trim();
  return s.replace(/[A-Za-z]+/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
}
function projectsLabel(names: string[]) {
  const u = [...new Set(names.map(projectTitle).filter(Boolean))];
  return u.length <= 1 ? (u[0] || "") : u.slice(0, -1).join(", ") + " & " + u[u.length - 1];
}

function inviteEmail(name: string, email: string, helpLine: string, project = "") {
  const proj = project || "Jain Group", many = project.includes(" & ");
  const subject = `Your ${proj} ${many ? "homes are" : "home is"} now online – Jain Group Customer Portal`;
  const hello = name ? `Dear ${esc(name)},` : "Dear Homeowner,";
  const help = helpLine ? esc(helpLine) : "simply reply to this email";
  const text = `${name ? "Dear " + name + "," : "Dear Homeowner,"}\n\n` +
    `We're happy to share that the Jain Group Customer Portal is now open for ${proj} homeowners.\n\n` +
    `In one place, on your phone or computer, you can now see:\n` +
    `- Construction progress: latest photos of your block and your own flat\n` +
    `- Your statement: total cost, amount paid and balance\n- Ledger: every demand and receipt\n` +
    `- Cost sheet: the full price breakup of your flat\n\n` +
    `How to sign in (no password needed):\n1. Open ${LOGIN_URL}\n2. Enter your email address: ${email}\n` +
    `3. We'll email you a 6-digit code. Enter it and you're in.\n\n` +
    `Please use the same email address you gave us at booking. If you ever sign out, just ask for a new code the same way.\n\n` +
    `If you have any trouble signing in, ${helpLine || "simply reply to this email"}.\n\nWarm regards,\nTeam Jain Group\nCustomer Relations`;
  const li = (b: string, t: string) => `<tr><td style="padding:5px 0;vertical-align:top;color:#b8902f;font-size:15px;width:22px">&#10003;</td><td style="padding:5px 0;color:#334155;font-size:14px;line-height:1.5"><b style="color:#0f1e3d">${b}</b> &ndash; ${t}</td></tr>`;
  const step = (n: string, t: string) => `<tr><td style="padding:6px 0;vertical-align:top;width:34px"><div style="width:24px;height:24px;border-radius:50%;background:#0f1e3d;color:#fff;font-size:12px;font-weight:700;text-align:center;line-height:24px">${n}</div></td><td style="padding:6px 0;color:#334155;font-size:14px;line-height:1.55">${t}</td></tr>`;
  const html = `<div style="margin:0;padding:24px 12px;background:#f4f6fb;font-family:'Segoe UI',Arial,sans-serif">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e5e9f0">
    <div style="background:#0f1e3d;padding:22px 28px">
      <div style="color:#ffffff;font-size:17px;font-weight:700;letter-spacing:.3px">Jain Group</div>
      <div style="color:#dcb451;font-size:12.5px;margin-top:3px;letter-spacing:.4px">CUSTOMER PORTAL${project ? " &middot; " + esc(project.toUpperCase()) : ""}</div>
    </div>
    <div style="padding:28px">
      <p style="margin:0 0 12px;color:#0b1220;font-size:15.5px">${hello}</p>
      <p style="margin:0 0 18px;color:#334155;font-size:14.5px;line-height:1.6">We're happy to share that the <b>Jain Group Customer Portal</b> is now open for ${esc(proj)} homeowners. In one place, on your phone or computer, you can now see:</p>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px">
        ${li("Construction progress", "latest photos of your block and your own flat")}
        ${li("Your statement", "total cost, amount paid and balance")}
        ${li("Ledger", "every demand and receipt")}
        ${li("Cost sheet", "the full price breakup of your flat")}
      </table>
      <div style="background:#f6f8fc;border:1px solid #dbe4f3;border-radius:12px;padding:18px 20px;margin:0 0 20px">
        <div style="color:#0f1e3d;font-size:14.5px;font-weight:700;margin-bottom:8px">How to sign in &ndash; no password needed</div>
        <table role="presentation" cellpadding="0" cellspacing="0" border="0">
          ${step("1", `Open the portal using the button below`)}
          ${step("2", `Enter your email address: <b style="color:#0f1e3d;word-break:break-all">${esc(email)}</b>`)}
          ${step("3", `We'll email you a 6-digit code. Enter it and you're in.`)}
        </table>
      </div>
      <div style="text-align:center;margin:0 0 20px">
        <a href="${LOGIN_URL}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;padding:13px 30px;border-radius:9px;font-size:15px;font-weight:600">Open my Customer Portal</a>
      </div>
      <p style="margin:0 0 10px;color:#64748b;font-size:13px;line-height:1.6">Please use the same email address you gave us at booking. If you ever sign out, just ask for a new code the same way.</p>
      <p style="margin:0 0 22px;color:#64748b;font-size:13px;line-height:1.6">If you have any trouble signing in, ${help}.</p>
      <p style="margin:0;color:#0b1220;font-size:14px;line-height:1.6">Warm regards,<br><b>Team Jain Group</b><br><span style="color:#64748b">Customer Relations</span></p>
    </div>
    <div style="padding:14px 28px;background:#f8fafc;border-top:1px solid #e5e9f0">
      <p style="margin:0;color:#94a3b8;font-size:12px;line-height:1.5">If the button does not work, copy this link into your browser: ${LOGIN_URL}</p>
    </div>
  </div>
</div>`;
  return { subject, text, html };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return j({ error: "POST only" }, 405);

  const SB = Deno.env.get("SUPABASE_URL")!;
  const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  // Customer mail comes from customercare1@thejaingroup.com once its secrets are set; until then the
  // sign-in codes keep using the account they always have.
  const CU = Deno.env.get("CUSTOMER_MAIL_USER"), CP = Deno.env.get("CUSTOMER_MAIL_APP_PASSWORD");
  const GU = CU && CP ? CU : Deno.env.get("GMAIL_USER");
  const GP = CU && CP ? CP : Deno.env.get("GMAIL_APP_PASSWORD");
  const db = createClient(SB, SRV);
  const cust = db.schema("cust");

  let body: any = {};
  try { body = await req.json(); } catch { /* empty body */ }
  const action = String(body.action || "");

  // ------------------------------------------------- booking documents (staff, or the job)
  if (action === "booking_doc_mail" || action === "booking_doc_test" || action === "booking_welcome_auto" || action === "booking_welcome2_reminders"
      || action === "booking_read_failed") {
    try { return await handleBookingMail(req, body, db, j, SB, SRV, createClient); }
    catch (e) { return j({ error: "Could not email the document: " + String((e as Error).message || e).slice(0, 300) }, 500); }
  }

  // ------------------------------------- bounced booking emails (the job, every 15 minutes)
  if (action === "booking_bounce_check") {
    try { return await bounceCheck(req, db.schema("acc"), j, SB); }
    catch (e) { return j({ error: "Bounce check failed: " + String((e as Error).message || e).slice(0, 300) }, 500); }
  }

  // ------------------------------------- outstanding reminder: test customers only, from Ayush's account
  if (action === "reminder_send") {
    try { return await reminderSend(req, body, db, j, SB, createClient); }
    catch (e) { return j({ error: "Sending failed: " + String((e as Error).message || e).slice(0, 300) }, 500); }
  }
  // ------------------------------------- Legal MIS: hearing dates 7+ days behind, emailed daily (the job only)
  if (action === "legal_hearing_overdue") {
    try { return await legalHearingOverdue(req, db, j); }
    catch (e) { return j({ error: "Legal reminder failed: " + String((e as Error).message || e).slice(0, 300) }, 500); }
  }
  // ------------------------------------- outstanding reminders to customers (Post Sales module, switched)
  // read-only: sent reminder emails in customercare1 / customercare2 (20 Nov 2026)
  // reminder emails Farvision sent through the mailboxes, into the log (weekly job or a Post Sales person) - 20 Nov 2026
  // scheduled reminders, 15 min after the day's import (the job only) - 20 Nov 2026
  if (action === "reminder_letter_check") {
    try { return await reminderLetterCheck(req, body, db, j); }
    catch (e) { return j({ error: String((e as Error).message || e).slice(0, 300) }, 500); }
  }
  if (action === "reminder_schedule_run") {
    try { return await reminderScheduleRun(req, db, j); }
    catch (e) { return j({ error: "Schedule run failed: " + String((e as Error).message || e).slice(0, 300) }, 500); }
  }
  if (action === "reminder_log_refill") {
    try { return await reminderLogRefill(req, body, db, j); }
    catch (e) { return j({ error: String((e as Error).message || e).slice(0, 300) }, 500); }
  }
  if (action === "reminder_log_sync") {
    try { return await reminderLogSync(req, body, db, j, SB, createClient); }
    catch (e) { return j({ error: "Log sync failed: " + String((e as Error).message || e).slice(0, 300) }, 500); }
  }
  if (action === "reminder_sent_check") {
    try { return await reminderSentCheck(req, body, j, SB, createClient); }
    catch (e) { return j({ error: "Check failed: " + String((e as Error).message || e).slice(0, 300) }, 500); }
  }
  // WhatsApp reminders through the Grok bot (23 Dec 2026): Post Sales people send / test; the bot reports back
  if (action === "wa_reminder_send") {
    try { return await waReminderSend(req, body, db, j, SB, createClient); }
    catch (e) { return j({ error: "WhatsApp sending failed: " + String((e as Error).message || e).slice(0, 300) }, 500); }
  }
  if (action === "wa_reminder_result") {
    try { return await waReminderResult(req, body, db, j); }
    catch (e) { return j({ error: String((e as Error).message || e).slice(0, 300) }, 500); }
  }
  if (action === "reminder_send_customers") {
    try { return await reminderSendCustomers(req, body, db, j, SB, createClient); }
    catch (e) { return j({ error: "Sending failed: " + String((e as Error).message || e).slice(0, 300) }, 500); }
  }

  // ------------------------------------- Post Sales customer tickets from Gmail (the job, every 10 minutes)
  // older customer emails, before the live feed began (13 Nov 2026) - mode "count" (read-only) or "run"
  if (action === "postsales_mail_history") {
    try { return await postsalesMailHistory(req, db, j, body); }
    catch (e) { return j({ error: "Ticket history failed: " + String((e as Error).message || e).slice(0, 300) }, 500); }
  }
  if (action === "postsales_mail_sync") {
    try { return await postsalesMailSync(req, db, j); }
    catch (e) { return j({ error: "Ticket sync failed: " + String((e as Error).message || e).slice(0, 300) }, 500); }
  }

  // ------------------------------------------------------ invite (staff)
  if (action === "invite" || action === "invite_test") {
    // The caller's own token decides whether this is staff - never the page's word for it.
    const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const ANON = Deno.env.get("SUPABASE_ANON_KEY") || SRV;
    const asUser = createClient(SB, ANON, { global: { headers: { Authorization: "Bearer " + bearer } } });
    const { data: who } = await asUser.auth.getUser();
    if (!who?.user) return j({ error: "Please sign in again." }, 401);
    const { data: isStaff } = await asUser.schema("app").rpc("is_custportal_staff");
    if (!isStaff) return j({ error: "Only Customer Portal staff can send invitations." }, 403);
    if (!CU || !CP) {
      return j({ error: "The customercare1@thejaingroup.com mailbox is not connected yet (CUSTOMER_MAIL_USER / CUSTOMER_MAIL_APP_PASSWORD)." }, 500);
    }
    const helpLine = String(body.helpLine || "").trim().slice(0, 200);
    const from = `Jain Group Customer Care <${CU}>`;
    const staffEmail = who.user.email || "";

    let client: any = null;
    const open = () => client || (client = new SMTPClient({ connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: CU, password: CP } } }));
    try {
      if (action === "invite_test") {
        // 7 Dec 2026: staff may send the test to another address of theirs (e.g. a shared team mailbox).
        const testTo = String(body.testTo || "").trim().toLowerCase();
        if (testTo && !/^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i.test(testTo)) return j({ error: "That test address does not look like an email address." }, 400);
        const toAddr = testTo || staffEmail;
        // the test names the project the staff member has filtered to (or the ones the send would cover)
        const m = inviteEmail("Homeowner", toAddr, helpLine, projectsLabel(
          (Array.isArray(body.projects) ? body.projects : []).map((x: any) => String(x || "")).slice(0, 5)));
        await open().send({ from, to: toAddr, subject: asciiSubject("[TEST] " + m.subject), ...mailBody(m.text, m.html) });
        return j({ ok: true, to: toAddr });
      }
      const ids = [...new Set((Array.isArray(body.customerIds) ? body.customerIds : []).map(Number).filter(Boolean))].slice(0, 25);
      if (!ids.length) return j({ error: "No customers to invite." }, 400);
      const { data: people } = await cust.from("customers").select("id,email,full_name").in("id", ids).is("deleted_at", null);
      const { data: before } = await cust.from("portal_invites").select("customer_id").in("customer_id", ids).eq("status", "sent");
      const invited = new Set((before || []).map((r: any) => r.customer_id));
      const { data: projRows } = await cust.from("projects").select("id,name");
      const projName = new Map((projRows || []).map((r: any) => [r.id, r.name]));
      const { data: unitRows } = await cust.from("units").select("customer_id,project_id,tower")
        .in("customer_id", ids).is("deleted_at", null).neq("status", "cancelled");
      // The projects each customer can sign in for - the ones their invitation names.
      const projectsOf = async (cid: number) => {
        const names: string[] = [];
        for (const u of (unitRows || []).filter((r: any) => r.customer_id === cid)) {
          const { data: on } = await cust.rpc("feature_on", { p_feature: "login", p_project: u.project_id, p_tower: u.tower });
          if (on) names.push(String(projName.get(u.project_id) || ""));
        }
        return projectsLabel(names);
      };
      const results: any[] = [];
      for (const p of (people || []) as any[]) {
        const email = String(p.email || "").trim().toLowerCase();
        // Only people who can actually sign in: live flat, sign-in on for its project and block.
        const { data: ok } = await cust.rpc("login_customer_for_email", { p_email: email });
        if (!ok || !ok.length) { results.push({ id: p.id, status: "skipped", reason: "sign-in is off for their flat" }); continue; }
        if (invited.has(p.id) && !body.resend) { results.push({ id: p.id, status: "skipped", reason: "already invited" }); continue; }
        const m = inviteEmail(niceName(p.full_name), email, helpLine, await projectsOf(p.id));
        try {
          await open().send({ from, to: email, subject: asciiSubject(m.subject), ...mailBody(m.text, m.html) });
          await cust.from("portal_invites").insert({ customer_id: p.id, email, status: "sent", sent_by: staffEmail });
          results.push({ id: p.id, status: "sent" });
        } catch (e) {
          const msg = String((e as Error).message || e).slice(0, 300);
          await cust.from("portal_invites").insert({ customer_id: p.id, email, status: "failed", error: msg, sent_by: staffEmail });
          results.push({ id: p.id, status: "failed", reason: msg });
          // A refused login or a Gmail sending limit fails every email after it too - stop here.
          if (/auth|535|534|limit|quota|550 5\.4\.5/i.test(msg)) { client = null; break; }
        }
      }
      return j({ ok: true, results });
    } catch (e) {
      return j({ error: "Could not send: " + String((e as Error).message || e).slice(0, 300) }, 502);
    } finally { try { if (client) await client.close(); } catch { /* ignore */ } }
  }

  const email = String(body.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return j({ error: "Please enter a valid email address." }, 400);

  const { data: rows, error: lookErr } = await cust.rpc("login_customer_for_email", { p_email: email });
  if (lookErr) return j({ error: "Sign-in is unavailable right now. Please try again shortly." }, 500);
  const customer = (rows || [])[0] as { id: number; email: string; full_name: string; auth_user_id: string | null } | undefined;

  // ---------------------------------------------------------------- send
  if (action === "send") {
    // The page says the same thing whether or not the email is ours, so this cannot be used to find
    // out who is a customer.
    if (!customer) return j({ ok: true });
    if (!GU || !GP) return j({ error: "Sign-in email is not configured. Please contact us." }, 500);

    const hourAgo = new Date(Date.now() - 3600_000).toISOString();
    const { data: recent } = await cust.from("login_codes").select("created_at")
      .eq("customer_id", customer.id).gte("created_at", hourAgo).order("created_at", { ascending: false });
    const last = recent && recent[0] ? new Date(recent[0].created_at).getTime() : 0;
    const wait = Math.ceil((last + RESEND_SECONDS * 1000 - Date.now()) / 1000);
    if (wait > 0) return j({ ok: true, wait });
    if ((recent || []).length >= MAX_PER_HOUR) {
      return j({ error: "Too many codes requested. Please wait an hour and try again, or contact us." }, 429);
    }

    const code = sixDigits();
    // Only one code is live at a time: asking for a new one retires the old.
    await cust.from("login_codes").update({ used_at: new Date().toISOString() })
      .eq("customer_id", customer.id).is("used_at", null);
    const { error: insErr } = await cust.from("login_codes").insert({
      email, customer_id: customer.id, code_hash: await sha256(`${customer.id}:${code}:${SRV}`),
      expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString(),
    });
    if (insErr) return j({ error: "Could not create a code. Please try again." }, 500);

    const { text, html } = codeEmail(niceName(customer.full_name), code);
    let client: any = null;
    try {
      client = new SMTPClient({ connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: GU, password: GP } } });
      await client.send({ from: `Jain Group Customer Portal <${GU}>`, to: email,
        subject: asciiSubject(`${code} is your Jain Group sign-in code`), ...mailBody(text, html) });
    } catch (_e) {
      return j({ error: "We could not send the email just now. Please try again in a minute." }, 502);
    } finally { try { if (client) await client.close(); } catch { /* ignore */ } }
    return j({ ok: true });
  }

  // -------------------------------------------------------------- verify
  if (action === "verify") {
    const code = String(body.code || "").replace(/\D/g, "");
    if (code.length !== 6) return j({ error: "Enter the 6-digit code from the email." }, 400);
    // Same message as a wrong code: nothing here reveals whether the email is a customer's.
    if (!customer) return j({ error: "That code is not right, or it has expired. Please request a new one." }, 400);

    const { data: live } = await cust.from("login_codes").select("id,code_hash,attempts,expires_at")
      .eq("customer_id", customer.id).is("used_at", null).gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false }).limit(1);
    const row = live && live[0];
    if (!row) return j({ error: "That code has expired. Please request a new one." }, 400);
    if (row.attempts >= MAX_TRIES) return j({ error: "Too many wrong tries. Please request a new code." }, 400);

    if ((await sha256(`${customer.id}:${code}:${SRV}`)) !== row.code_hash) {
      const tries = row.attempts + 1;
      await cust.from("login_codes").update({ attempts: tries, ...(tries >= MAX_TRIES ? { used_at: new Date().toISOString() } : {}) }).eq("id", row.id);
      const left = MAX_TRIES - tries;
      return j({ error: left > 0 ? `That code is not right. ${left} ${left === 1 ? "try" : "tries"} left.` : "Too many wrong tries. Please request a new code." }, 400);
    }
    // Spent before anything else, so the same code can never be used twice.
    const { data: spent } = await cust.from("login_codes").update({ used_at: new Date().toISOString() })
      .eq("id", row.id).is("used_at", null).select("id");
    if (!spent || !spent.length) return j({ error: "That code has already been used. Please request a new one." }, 400);

    // The auth account: the linked one, or a new one on the first sign-in.
    let authEmail = email;
    let authId = customer.auth_user_id;
    if (authId) {
      const { data: u, error } = await db.auth.admin.getUserById(authId);
      if (error || !u?.user) return j({ error: "Your account could not be opened. Please contact us." }, 500);
      authEmail = u.user.email || email;
    } else {
      const { data: existing } = await cust.rpc("login_auth_user_for_email", { p_email: email });
      const ex = (existing || [])[0] as { id: string; is_staff: boolean; linked_customer_id: number | null } | undefined;
      if (ex) {
        // Never turn a staff account, or another customer's, into this customer's login.
        if (ex.is_staff || (ex.linked_customer_id && ex.linked_customer_id !== customer.id)) {
          return j({ error: "This email cannot be used to sign in here. Please contact us." }, 409);
        }
        authId = ex.id;
      } else {
        const { data: created, error } = await db.auth.admin.createUser({
          email, email_confirm: true, app_metadata: { portal: "customer" },
        });
        if (error || !created?.user) return j({ error: "Your account could not be created. Please contact us." }, 500);
        authId = created.user.id;
      }
      const { error: linkErr } = await cust.from("customers").update({ auth_user_id: authId })
        .eq("id", customer.id).is("auth_user_id", null);
      if (linkErr) return j({ error: "Your account could not be linked. Please contact us." }, 500);
    }

    // A magic-link token, used straight away by the page to open the session. Nothing is emailed.
    const { data: link, error: linkGenErr } = await db.auth.admin.generateLink({ type: "magiclink", email: authEmail });
    const tokenHash = link?.properties?.hashed_token;
    if (linkGenErr || !tokenHash) return j({ error: "Could not sign you in. Please try again." }, 500);
    return j({ ok: true, token_hash: tokenHash });
  }

  return j({ error: "Unknown action" }, 400);
});
