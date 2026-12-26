// EMERGENCY EMAIL WHEN SOMETHING IN JAINE FAILS. pg_cron calls this every 10 minutes ('failure-alert').
// What counts as a failure, and when it is worth an email, is decided in the database: acc.failure_alert_due()
// (migration 20261222201000). This only writes the email. Nothing due = no email.
//
// Auth: x-job-token = acc.job_secrets 'failure_alert'. Deployed with --no-verify-jwt because pg_cron has no JWT.
// {"dry":true} gives back the email without sending it or marking anything as sent.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

const j = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const when = (iso: string) => iso
  ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" })
  : "-";
// An error message can quote the address that was called, keys and all. None of that belongs in an email.
const clean = (s: string) => String(s || "")
  .replace(/((?:api[_-]?key|access[_-]?token|token|secret|password|signature)["']?\s*[=:]\s*["']?)[^&\s"',}]+/gi, "$1***")
  .replace(/Bearer\s+\S+/gi, "Bearer ***");

// denomailer packs html/text as quoted-printable itself and gets it wrong, so it is handed base64 parts (see hr-notify).
function b64Part(mimeType: string, s: string) {
  let bin = "";
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return { mimeType: `${mimeType}; charset="utf-8"`, content: btoa(bin).replace(/.{76}(?=.)/g, "$&\r\n"), transferEncoding: "base64" };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const acc = db.schema("acc");

  const { data: sec } = await acc.from("job_secrets").select("value").eq("name", "failure_alert").maybeSingle();
  if (!sec?.value || req.headers.get("x-job-token") !== sec.value) return j({ error: "unauthorized" }, 401);

  const body = await req.json().catch(() => ({}));
  const to = String(body.to || "").trim();
  if (!/^[^\s@,;]+@thejaingroup\.com$/i.test(to)) return j({ error: "no recipient" }, 400);

  const { data, error } = await acc.rpc("failure_alert_due");
  if (error) return j({ error: "scan: " + error.message }, 500);
  const items = (data || []) as any[];
  if (!items.length) return j({ sent: 0 });

  const fresh = items.filter((x) => !x.reminder);
  const n = items.length;
  const subject = fresh.length
    ? "EMERGENCY: JainE failure - " + (fresh.length === 1 ? fresh[0].title : fresh.length + " things failed")
    : "Reminder: JainE is still failing - " + (n === 1 ? items[0].title : n + " things");

  const line = (x: any) => ({
    title: x.title + (x.reminder ? " - still failing" : ""),
    detail: clean(x.detail),
    seen: (x.times > 1 ? `Failed ${x.times} times. First seen ${when(x.first_at)}, last ${when(x.last_at)}` : `Last seen ${when(x.last_at)}`),
  });
  const rows = items.map(line);
  const foot = "You get one email when something fails and one reminder a day until it is fixed. Times are India time.";
  const text = rows.map((r) => `${r.title}\n${r.seen}\nError: ${r.detail}`).join("\n\n") + "\n\n" + foot;
  const html = "<div style='margin:0;padding:24px;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif'>"
    + "<div style='max-width:640px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden'>"
    + `<div style='background:#e0121c;color:#fff;padding:16px 24px;font-size:17px;font-weight:700'>${fresh.length ? "Something in JainE has failed" : "Still failing in JainE"}</div>`
    + "<div style='padding:20px 24px'>"
    + rows.map((r) => "<div style='margin:0 0 14px;padding:12px 14px;border:1px solid #e2e8f0;border-left:4px solid #e0121c;border-radius:8px'>"
      + `<div style='font-size:14.5px;font-weight:600;color:#0f172a'>${esc(r.title)}</div>`
      + `<div style='font-size:12.5px;color:#64748b;margin:3px 0 8px'>${esc(r.seen)}</div>`
      + `<div style='font-size:12.5px;color:#334155;font-family:Consolas,monospace;word-break:break-word'>${esc(r.detail)}</div></div>`).join("")
    + `<p style='margin:6px 0 0;font-size:12px;color:#94a3b8'>${foot}</p></div></div></div>`;

  if (body.dry === true) return j({ dry: true, to, subject, text });

  const GU = Deno.env.get("GMAIL_USER"), GP = Deno.env.get("GMAIL_APP_PASSWORD");
  if (!GU || !GP) return j({ error: "Gmail is not set up" }, 500);
  const client = new SMTPClient({ connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: GU, password: GP } } });
  try {
    await client.send({
      from: `JainE Alerts <${GU}>`, to, subject: subject.replace(/[^\x20-\x7E]/g, "-"), priority: "high",
      mimeContent: [b64Part("text/plain", text), b64Part("text/html", html)],
    });
  } catch (e) {
    return j({ error: "send failed: " + String(e) }, 500);
  } finally {
    try { await client.close(); } catch { /* already closed */ }
  }
  // Marked only after it has gone, so an email that could not be sent is tried again in 10 minutes.
  const { error: me } = await acc.rpc("failure_alert_sent", { p_keys: items.map((x) => x.key) });
  if (me) return j({ error: "sent, but not marked: " + me.message }, 500);
  return j({ sent: 1, items: n });
});
