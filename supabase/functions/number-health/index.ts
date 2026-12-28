// number-health - 24 Dec 2026. Called only by cron (acc.number_health_kick; x-ads-secret = acc.job_secrets 'ads_daily').
//   {action:'fetch'}   yesterday's Knowlarity numbers from the CRM into acc.number_health_calls, and a bell to those who check them
//   {action:'fetch_quiet'}  the same without the bell (the page's "Get numbers now" button)
//   {action:'notify'}  numbers a person marked Spam on the Number Health page: one bell each and one email to gets_notice people
//   dry:true           reads and builds everything, writes and sends nothing
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!).schema("acc");
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const h = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const istDay = (back: number) => new Date(Date.now() + 330 * 60000 - back * 864e5).toISOString().slice(0, 10);
const flip = (d: string) => d.split("-").reverse().join("-");
const n = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
const must = <T>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data; };
const secret = async (name: string) => must(await db.from("job_secrets").select("value").eq("name", name).maybeSingle())?.value as string | undefined;
const people = async (col: string) => (must(await db.from("number_health_people").select("email").eq(col, true)) as { email: string }[]).map((p) => p.email);

async function fetchDay(dry: boolean, quiet: boolean) {
  const day = istDay(1), key = await secret("crm_key_knowlarity_numbers");
  if (!key) throw new Error("CRM key is not set");
  const u = new URL("https://www.realtybucket.com/webhook/knowlarity_numbers");
  u.searchParams.set("apikey", key); u.searchParams.set("from", flip(day)); u.searchParams.set("to", flip(day));
  // The address holds the key, so a network error is reported without it.
  const r = await fetch(u, { signal: AbortSignal.timeout(90000) }).catch(() => { throw new Error("The CRM did not answer"); });
  if (!r.ok) throw new Error("The CRM answered with error " + r.status);
  const raw = await r.json().catch(() => null);
  if (!Array.isArray(raw?.numbers) || raw.from !== flip(day)) throw new Error("The CRM answer is not in the expected form");
  const rows = raw.numbers.filter((x: any) => /^\+?\d{8,15}$/.test(String(x.number))).map((x: any) => {
    const projects = (x.business_units || []).map((b: any) => ({ name: b.business_unit_name || null, incoming: n(b.incoming_calls), outgoing: n(b.outgoing_calls) }));
    const sum = (k: string) => projects.reduce((t: number, p: any) => t + p[k], 0);
    return { day, number: String(x.number), total_calls: n(x.total_calls), incoming: sum("incoming"), outgoing: sum("outgoing"), projects, fetched_at: new Date().toISOString() };
  });
  const out = { day, numbers: rows.length, skipped: raw.numbers.length - rows.length, calls: rows.reduce((t: number, x: any) => t + x.total_calls, 0) };
  if (dry || !rows.length) return { ...out, saved: false };
  must(await db.from("number_health_calls").upsert(rows));
  if (!quiet) must(await db.rpc("number_health_bell", { p_kind: "number_check", p_title: `Check ${rows.length} numbers on Truecaller`, p_body: "Yesterday's calling numbers are ready" }));
  return { ...out, saved: true };
}

async function notify(dry: boolean) {
  const to = await people("gets_notice"), from = istDay(2), ready = new Date(Date.now() - 180000).toISOString();
  if (!to.length) throw new Error("Nobody is set to get the notice");
  const pick = async (col: "bell_at" | "emailed_at") => {
    // Marking the rows first, in one update, means two runs at once cannot both send them.
    const q = dry ? db.from("number_health_checks").select("day,number,checked_by") : db.from("number_health_checks").update({ [col]: new Date().toISOString() });
    const f = (q as any).eq("result", "spam").is(col, null).lt("checked_at", ready).gte("day", from);
    return must(await (dry ? f : f.select("day,number,checked_by"))) as { day: string; number: string; checked_by: string }[];
  };
  const undo = async (col: string, rows: { day: string; number: string }[]) => {
    for (const x of rows) await db.from("number_health_checks").update({ [col]: null }).eq("day", x.day).eq("number", x.number);
  };
  const title = (k: number) => `${k} calling number${k === 1 ? "" : "s"} marked spam on Truecaller`;
  const bell = await pick("bell_at");
  if (bell.length && !dry) {
    const r = await db.rpc("number_health_bell", { p_kind: "number_spam", p_title: title(bell.length), p_body: "Please fix: " + bell.map((x) => x.number).join(", ") });
    if (r.error) { await undo("bell_at", bell); throw new Error(r.error.message); }
  }
  const mail = await pick("emailed_at");
  if (!mail.length) return { bell: bell.length, email: 0 };
  try {
    const calls = must(await db.from("number_health_calls").select("day,number,total_calls,outgoing,projects").in("day", [...new Set(mail.map((x) => x.day))])) as any[];
    const td = "padding:9px 12px;border-bottom:1px solid #e2e8f0;font-size:14px;text-align:left";
    const rows = mail.map((x) => { const c = calls.find((y) => y.day === x.day && y.number === x.number) || {};
      return { number: x.number, day: flip(x.day), total: c.total_calls ?? 0, outgoing: c.outgoing ?? 0, projects: (c.projects || []).map((p: any) => p.name).filter(Boolean).join(", ") || "-" }; });
    const one = rows.length === 1, lead = `${one ? "This calling number is" : "These calling numbers are"} detected as spam on Truecaller. Please fix ${one ? "it" : "them"}.`;
    const html = `<div style="font-family:Segoe UI,Arial,sans-serif;color:#0f172a;max-width:680px"><p>Hello,</p><p>${lead}</p><table style="border-collapse:collapse;width:100%;border:1px solid #e2e8f0"><tr>`
      + ["Number", "Project", "Calls", "Outgoing", "Date"].map((t) => `<th style="${td};background:#f1f5f9">${t}</th>`).join("") + "</tr>"
      + rows.map((r) => `<tr>${[r.number, r.projects, r.total, r.outgoing, r.day].map((v) => `<td style="${td}">${h(v)}</td>`).join("")}</tr>`).join("")
      + `</table><p style="color:#64748b;font-size:12px">Checked by ${h([...new Set(mail.map((x) => x.checked_by))].join(", "))}. Automatic message from JainE Number Health.</p></div>`;
    const text = `Hello,\n\n${lead}\n\n` + rows.map((r) => `${r.number} | ${r.projects} | ${r.total} calls, ${r.outgoing} outgoing | ${r.day}`).join("\n") + "\n\nJainE Number Health (automatic message)";
    if (dry) return { dry: true, to, bell: bell.length, email: mail.length, text };
    const GU = Deno.env.get("GMAIL_USER"), GP = Deno.env.get("GMAIL_APP_PASSWORD");
    if (!GU || !GP) throw new Error("The mail account is not set");
    const client = new SMTPClient({ connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: GU, password: GP } } });
    await client.send({ from: GU, to, subject: title(mail.length), content: text, html });
    try { await client.close(); } catch (_) { /* already sent */ }
    return { bell: bell.length, email: mail.length };
  } catch (e) { if (!dry) await undo("emailed_at", mail); throw e; }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return j({ error: "POST only" }, 405);
  try {
    const want = await secret("ads_daily");
    if (!want || req.headers.get("x-ads-secret") !== want) return j({ error: "unauthorized" }, 401);
    const b = await req.json().catch(() => ({}));
    if (b.action === "fetch" || b.action === "fetch_quiet") return j({ ok: true, ...(await fetchDay(!!b.dry, b.action === "fetch_quiet")) });
    if (b.action === "notify") return j({ ok: true, ...(await notify(!!b.dry)) });
    return j({ error: "Unknown action" }, 400);
  } catch (e) { console.error(e); return j({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500); }
});
