// A NEW FEATURE HAS REACHED THE BUSINESS — tell Systems.
//
// "Given access to the users" is not a button anybody presses, so there is nothing to listen to.
// What there IS: the first moment somebody OUTSIDE the Systems department actually uses a feature.
// Until then it exists but is still ours. From that moment it is in the business's hands, and the
// people who build it should be told and should start watching whether it is really used, rather
// than finding out a month later that nobody touched it.
//
// WHO COUNTS AS SYSTEMS is read from the WHOLE department array, not from erp_usage_events. That
// column keeps department[1] only, and two of the seven Systems people (Abhay Mati, Sriyans Ruia)
// have their events recorded as "HR" - trusting it would have raised a false alarm for each of
// them on their own first click. public.erp_is_systems_person() checks both places properly.
//
// ONE DIGEST, NOT ONE MAIL PER FEATURE. A build usually lands several feature keys within minutes
// of each other; seven people do not need eleven emails about one afternoon's work. Everything
// unannounced goes in a single message, and the run marks them told.
//
// The 216 features already in use on 5 Dec 2026 were recorded and marked told in the same breath,
// so this never announced the history it inherited.
//
// Actions: run (default - scan, then mail) | scan (find only) | status.
// Auth: the `feature_release_alert` token in acc.job_secrets, or a signed-in Systems person.
// Deployed with --no-verify-jwt; both paths are checked below.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-job-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: unknown) =>
  String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const PORTAL = (Deno.env.get("PORTAL_URL") || "https://jaingroupe.netlify.app").replace(/\/$/, "");
const LOGO = PORTAL + "/assets/jaine-logo-full-white.png";
const HEADER =
  "<div style='background:#0a0a0c;background:linear-gradient(180deg,#0a0a0c,#171719);padding:16px 24px;border-bottom:2px solid #e0121c'>"
  + "<table role='presentation' cellpadding='0' cellspacing='0' border='0'><tr>"
  + "<td style='vertical-align:middle;padding-right:13px'><img src='" + LOGO + "' alt='JAIN-E' height='24' style='display:block;height:24px;width:auto;border:0'></td>"
  + "<td style='vertical-align:middle'><span style='color:#c7c7ca;font-size:12px;font-weight:600;letter-spacing:1.6px;text-transform:uppercase'>Usability</span></td>"
  + "</tr></table></div>";
const FOOT =
  "<div style='padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0'><p style='margin:0;color:#94a3b8;font-size:12px;line-height:1.5'>"
  + "Automated message from the JAIN-E Usability module. Please do not reply to this email.</p></div>";
const shell = (inner: string) =>
  "<div style='margin:0;padding:24px;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif'>"
  + "<div style='max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0'>"
  + HEADER + "<div style='padding:24px'>" + inner + "</div>" + FOOT + "</div></div>";

const whenIst = (iso: string) => {
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true,
    });
  } catch { return iso; }
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);

  const SB = Deno.env.get("SUPABASE_URL")!;
  const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(SB, SRV);

  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "run");

    /* ---- who is asking: the cron's token, or a Systems person pressing "Check now" ---- */
    const { data: secrets } = await db.schema("acc").from("job_secrets")
      .select("name,value").eq("name", "feature_release_alert");
    const jobToken = (secrets || [])[0]?.value || "";
    const sent = req.headers.get("x-job-token") || "";
    if (!(jobToken && sent && sent === jobToken)) {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      if (!token) return j({ error: "unauthorized" }, 401);
      const asUser = createClient(SB, Deno.env.get("SUPABASE_ANON_KEY") || SRV, {
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
      // the Usability report's own door: if it lets them in, they are Systems
      const { error } = await asUser.rpc("erp_new_features_report", { p_days: 1 });
      if (error) return j({ error: "This is for the Systems department." }, 403);
    }

    /* ---- find anything that has reached the business since the last look ---- */
    let found = 0;
    if (action === "run" || action === "scan") {
      const { data, error } = await db.rpc("erp_feature_release_scan");
      if (error) return j({ error: `scan: ${error.message}` }, 500);
      found = Number(data) || 0;
    }
    if (action === "scan") return j({ ok: true, found });

    const { data: pending, error: pErr } = await db
      .from("erp_feature_release")
      .select("feature_key,module_label,tab,feature,released_at,first_user,first_dept")
      .is("notified_at", null)
      .order("released_at", { ascending: true });
    if (pErr) return j({ error: `pending: ${pErr.message}` }, 500);

    if (action === "status") {
      const { count: total } = await db.from("erp_feature_release")
        .select("feature_key", { count: "exact", head: true });
      // whether the mail could go out at all, answered without sending one
      const ok = !!(Deno.env.get("GMAIL_USER") && Deno.env.get("GMAIL_APP_PASSWORD"));
      return j({ ok: true, recorded: total ?? 0, waiting_to_announce: pending?.length ?? 0, gmail_configured: ok });
    }
    if (!pending?.length) return j({ ok: true, found, sent: 0, note: "nothing new to announce" });

    /* ---- the Systems department, asked of the database ----
       This used to read adm.users directly and filter the department array here. The service role
       reaches acc and public through PostgREST but NOT adm, so it answered "permission denied for
       schema adm" - and because the path only runs when there is something to announce, it sat
       broken for two days and failed the first time it had real news. erp_systems_recipients()
       holds the one definition now, beside the one the detection uses. */
    const { data: people, error: uErr } = await db.rpc("erp_systems_recipients");
    if (uErr) return j({ error: `recipients: ${uErr.message}` }, 500);
    let recipients = (people || [])
      .map((u: any) => String(u.email || "").trim())
      .filter(Boolean);

    /* A DRY RUN THAT STILL PROVES THE POST GOES. test_to sends the real message to ONE address and
       marks nothing told, so the mail path can be checked without announcing anything to seven
       people, and the genuine announcement still goes out when it is due. */
    const testTo = String(body.test_to || "").trim();
    if (testTo) recipients = [testTo];
    if (!recipients.length) return j({ ok: true, sent: 0, note: "nobody is in the Systems department" });

    const GU = Deno.env.get("GMAIL_USER"), GP = Deno.env.get("GMAIL_APP_PASSWORD");
    if (!GU || !GP) return j({ error: "Gmail secrets (GMAIL_USER / GMAIL_APP_PASSWORD) are not set." }, 500);

    const n = pending.length;
    const subject = n === 1
      ? `New in JAIN-E: ${pending[0].feature || pending[0].feature_key} is now being used outside Systems`
      : `New in JAIN-E: ${n} features are now being used outside Systems`;

    const text = "Hello,\n\n"
      + (n === 1 ? "A feature has" : n + " features have")
      + " been used for the first time by somebody outside the Systems department, which means "
      + (n === 1 ? "it is" : "they are") + " now in the business's hands:\n\n"
      + pending.map((r: any) =>
          `- ${r.module_label || "—"} > ${r.tab || "—"} > ${r.feature || r.feature_key}\n`
          + `  first used by ${r.first_user || "someone"}${r.first_dept ? " (" + r.first_dept + ")" : ""} on ${whenIst(r.released_at)}`
        ).join("\n")
      + `\n\nWatch how ${n === 1 ? "it is" : "they are"} actually used on the New Features tab:\n`
      + PORTAL + "/usability.html#/1\n\nJAIN-E Usability (automated message, please do not reply).";

    const rowsHtml = pending.map((r: any) =>
      "<tr>"
      + "<td style='padding:9px 10px;border-top:1px solid #eef2f6;color:#0f172a;font-size:13px'><b>"
        + esc(r.feature || r.feature_key) + "</b><br><span style='color:#64748b;font-size:12px'>"
        + esc(r.module_label || "—") + " &rsaquo; " + esc(r.tab || "—") + "</span></td>"
      + "<td style='padding:9px 10px;border-top:1px solid #eef2f6;color:#334155;font-size:12.5px'>"
        + esc(r.first_user || "someone")
        + (r.first_dept ? "<br><span style='color:#64748b'>" + esc(r.first_dept) + "</span>" : "") + "</td>"
      + "<td style='padding:9px 10px;border-top:1px solid #eef2f6;color:#64748b;font-size:12.5px;white-space:nowrap'>"
        + esc(whenIst(r.released_at)) + "</td>"
      + "</tr>").join("");

    const html = shell(
      "<p style='margin:0 0 12px;color:#0f172a;font-size:15px'>Hello,</p>"
      + "<p style='margin:0 0 18px;color:#334155;font-size:14px;line-height:1.6'>"
      + (n === 1 ? "A feature has" : "<b>" + n + "</b> features have")
      + " been used for the first time by somebody <b style='color:#e0121c'>outside the Systems department</b> — "
      + (n === 1 ? "it is" : "they are") + " now in the business's hands.</p>"
      + "<table style='width:100%;border-collapse:collapse;margin:0 0 18px;border:1px solid #e2e8f0;border-radius:8px'><thead><tr>"
      + "<th style='padding:7px 10px;background:#f8fafc;border-bottom:1px solid #e2e8f0;color:#64748b;font-size:10.5px;text-transform:uppercase;letter-spacing:.5px;text-align:left'>Feature</th>"
      + "<th style='padding:7px 10px;background:#f8fafc;border-bottom:1px solid #e2e8f0;color:#64748b;font-size:10.5px;text-transform:uppercase;letter-spacing:.5px;text-align:left'>First used by</th>"
      + "<th style='padding:7px 10px;background:#f8fafc;border-bottom:1px solid #e2e8f0;color:#64748b;font-size:10.5px;text-transform:uppercase;letter-spacing:.5px;text-align:left'>When</th>"
      + "</tr></thead><tbody>" + rowsHtml + "</tbody></table>"
      + "<div style='margin:0 0 16px;padding:12px 14px;background:#f0f9ff;border:1px solid #bae6fd;border-radius:8px;color:#075985;font-size:13px;line-height:1.55'>"
      + "The first week always looks busy. What matters is whether anyone is still using it a fortnight later, and whether it reached more than one person.</div>"
      + "<div><a href='" + PORTAL + "/usability.html#/1' style='display:inline-block;background:#e0121c;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 18px;border-radius:8px'>Open the New Features tab &rarr;</a></div>"
    );

    let client: any = null;
    try {
      client = new SMTPClient({ connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: GU, password: GP } } });
    } catch (e) { return j({ error: "SMTP connect failed", detail: String(e) }, 500); }

    const errors: string[] = [];
    let mailed = 0;
    for (const to of recipients) {
      try {
        await client.send({ from: `JAIN-E Usability <${GU}>`, to, subject, content: text, html });
        mailed++;
      } catch (e) { errors.push(`${to}: ${String(e).slice(0, 160)}`); }
    }
    try { await client.close(); } catch { /* nothing to do */ }

    /* Marked told only if somebody actually received it. A run where every address failed leaves
       them unannounced, so the next run tries again rather than losing the news silently. */
    if (mailed > 0 && !testTo) {
      const keys = pending.map((r: any) => r.feature_key);
      await db.from("erp_feature_release")
        .update({ notified_at: new Date().toISOString(), notify_error: errors.length ? errors.join(" | ").slice(0, 400) : null })
        .in("feature_key", keys);
    }

    return j({ ok: true, found, test: !!testTo,
               announced: (mailed > 0 && !testTo) ? pending.length : 0,
               mailed, recipients: recipients.length, errors });
  } catch (e) {
    console.error("feature-release-alert", e);
    return j({ error: String(e) }, 500);
  }
});
