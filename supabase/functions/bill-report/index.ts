// bill-report - Invoice Processing's "Generate Excel" (16 Dec 2026, Ayush).
//
//   {source:'jaine'|'wheredoc', kind:'vendor'|'cp'}  ->  {ok, rows:[{month, name, amount, bill_date, jaine_id, paid_on}]}
//
// Who may run it: an Administrator (adm.user_permissions.super_admin) or anyone given the "bill_report"
// access (adm.users.modules) - Sandip Das. Whose bills: those first handed in (step 1, Dept Check) by
// the people given "bill_report" - Sandip, who hands in ~99% of CP / marketing bills. No login is
// written in this file: both come from JainE's own user table. READ-ONLY: nothing is written anywhere.
//
// JainE: every Invoice Processing bill whose first step (Dept Check) is Sandip's. Month = the month the
// bill was entered in JainE, so a past month's sheet does not change later. "Payment Done" = the date
// the paying step was forwarded, by the bill's route (Administrator, 16 Dec 2026):
//   Cheque -> Handover Cheque (11)   No Cheque -> RTP / Schedule Payment (5)
//   Payment / Payment · Cheque / Payment · No Cheque -> Cheque Preparation (7): on these routes the money
//   goes before Bill Checking and Audit, so Cheque Signing (9) comes too late to be the payment date
// CP or Vendor: CP when CP Monitoring has the bill (cpm.payouts.doc_id = JainE Id) or its vendor is a
// known CP name (cpm.partners name/firm, cpm.cp_alias, or the vendor on any CP-linked bill).
//
// Wheredoc: 1 Feb 2026 to today, read live from Wheredoc's read-only GET /api/jaine/bills_report.
// Sandip's = bills he originated or that passed through him. Bills JainE itself filed there
// (JAINE-<id>) are left out - they are in the JainE report. Payment Done = cheque disbursed date.
const SB = Deno.env.get("SUPABASE_URL")!, SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const WD = { url: (Deno.env.get("WHEREDOC_URL") || "").replace(/\/+$/, ""), token: Deno.env.get("WHEREDOC_API_TOKEN") || "" };
const WD_FROM = "2026-02-01";
const FLOW = 26;
const PAY_SEQ: Record<string, number> = { cheque: 11, payment_cheque: 7, no_cheque: 5, payment: 7, payment_no_cheque: 7 };

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

// adm (JainE's user table) is not open to the service key, so it is read as the signed-in person
let CALLER = "";
async function rest(schema: string, path: string) {
  const auth = schema === "adm" ? { apikey: ANON, Authorization: CALLER } : { apikey: SRV, Authorization: "Bearer " + SRV };
  const r = await fetch(`${SB}/rest/v1/${path}`, { headers: { ...auth, "Accept-Profile": schema } });
  const t = await r.text(); let b: any = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; }
  if (!r.ok) throw new Error((b && (b.message || b.error)) || `HTTP ${r.status}`);
  return b as any[];
}
// PostgREST hands back at most 1000 rows a call, so read in pages
async function all(schema: string, path: string) {
  const out: any[] = [];
  for (let off = 0; ; off += 1000) {
    const page = await rest(schema, `${path}${path.includes("?") ? "&" : "?"}limit=1000&offset=${off}`);
    out.push(...page); if (page.length < 1000) return out;
  }
}
const norm = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const field = (td: any[], name: string) => String(((td || []).find((d) => norm(d?.label) === norm(name)) || {}).value ?? "").trim();
const num = (v: unknown) => { const n = Number(String(v ?? "").replace(/[^0-9.\-]/g, "")); return isFinite(n) && String(v ?? "").trim() !== "" ? n : null; };
// a timestamp's date and month in India time
const ist = (ts: string | null) => ts ? new Date(new Date(ts).getTime() + 330 * 60000).toISOString().slice(0, 10) : "";

// the people whose bills the report is about: everyone given "bill_report"
async function owners() {
  const us = await all("adm", "users?select=email&modules=cs.%7Bbill_report%7D");
  return us.map((u) => String(u.email || "").toLowerCase()).filter(Boolean);
}
async function mayRun(email: string) {
  const p = await rest("adm", `user_permissions?select=super_admin&email=eq.${encodeURIComponent(email)}`);
  if (p?.[0]?.super_admin) return true;
  return (await owners()).includes(email);
}
async function cpKnowledge() {
  const pays = await all("cpm", "payouts?select=doc_id&doc_id=not.is.null");
  const docs = new Set(pays.map((p) => String(p.doc_id).trim()).filter(Boolean));
  const names = new Set<string>();
  for (const p of await all("cpm", "partners?select=name,firm")) { if (norm(p.name)) names.add(norm(p.name)); if (norm(p.firm)) names.add(norm(p.firm)); }
  for (const a of await all("cpm", "cp_alias?select=rb_name")) if (norm(a.rb_name)) names.add(norm(a.rb_name));
  return { docs, names };
}

async function jaineRows(kind: string) {
  const cp = await cpKnowledge();
  // Sandip's bills: their first step is his
  const who = await owners(); if (!who.length) return [];
  const first = await all("acc", `flow_case_steps?select=case_id,flow_cases!inner(flow_id)&seq=eq.1&person=in.(${who.map(encodeURIComponent).join(",")})&flow_cases.flow_id=eq.${FLOW}`);
  const ids = [...new Set(first.map((s) => s.case_id))];
  const cases: any[] = [], steps: any[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150).join(",");
    cases.push(...await all("acc", `flow_cases?select=id,jaine_id,route,created_at,trigger_details&id=in.(${chunk})`));
    steps.push(...await all("acc", `flow_case_steps?select=case_id,seq,forwarded_at&case_id=in.(${chunk})`));
  }
  // vendors on CP-linked bills also count as CP names
  for (const c of cases) if (c.jaine_id != null && cp.docs.has(String(c.jaine_id))) { const v = norm(field(c.trigger_details, "Vendor")); if (v) cp.names.add(v); }
  const fwd = new Map<string, string | null>(); for (const s of steps) fwd.set(s.case_id + ":" + s.seq, s.forwarded_at);
  const rows = [];
  for (const c of cases) {
    const vendor = field(c.trigger_details, "Vendor");
    const isCp = (c.jaine_id != null && cp.docs.has(String(c.jaine_id))) || cp.names.has(norm(vendor));
    if ((kind === "cp") !== isCp) continue;
    const seq = PAY_SEQ[String(c.route || "")];
    rows.push({ month: ist(c.created_at).slice(0, 7), name: vendor, amount: num(field(c.trigger_details, "Amount")),
      bill_date: field(c.trigger_details, "Bill Date").slice(0, 10), jaine_id: c.jaine_id, paid_on: seq ? ist(fwd.get(c.id + ":" + seq) || null) : "",
      entered: c.created_at });
  }
  return rows;
}

async function wheredocRows(kind: string) {
  if (!WD.url || !WD.token) throw new Error("Wheredoc is not connected (WHEREDOC_URL / WHEREDOC_API_TOKEN).");
  const cp = await cpKnowledge();
  // vendors on CP-linked JainE bills count as CP names here too
  const linked = [...cp.docs].filter((d) => /^\d+$/.test(d));
  for (let i = 0; i < linked.length; i += 150)
    for (const c of await all("acc", `flow_cases?select=trigger_details&flow_id=eq.${FLOW}&jaine_id=in.(${linked.slice(i, i + 150).join(",")})`)) {
      const v = norm(field(c.trigger_details, "Vendor")); if (v) cp.names.add(v);
    }
  const to = ist(new Date().toISOString());
  // read as whoever last filed a bill into Wheredoc from JainE - a Wheredoc user; it only picks the organisation
  const filer = (await rest("acc", "wheredoc_filings?select=filed_by&order=filed_at.desc&limit=1"))?.[0]?.filed_by;
  if (!filer) throw new Error("No Wheredoc user known yet (no bill has been filed from JainE).");
  const WD_READ_AS = String(filer).toLowerCase();
  const who = await owners();
  const u = `${WD.url}/api/jaine/bills_report?email=${encodeURIComponent(WD_READ_AS)}&from=${WD_FROM}&to=${to}`;
  const r = await fetch(u, { headers: { Authorization: "Bearer " + WD.token, Accept: "application/json" } });
  const t = await r.text(); let b: any = null; try { b = JSON.parse(t); } catch { /* not JSON */ }
  if (r.status === 404) throw new Error("Wheredoc does not have the bills report yet - deploy the new Wheredoc commit first.");
  if (!r.ok || !b?.ok) throw new Error("Wheredoc: " + ((b && b.error) || `HTTP ${r.status}`));
  const sandip = (x: any) => x && who.includes(String(x.email || "").toLowerCase());
  const rows = [];
  for (const x of b.bills || []) {
    if (x.jaine) continue;
    if (!sandip(x.originator) && !(x.people || []).some(sandip)) continue;
    const isCp = cp.names.has(norm(x.vendor));
    if ((kind === "cp") !== isCp) continue;
    rows.push({ month: ist(x.entered_at).slice(0, 7), name: x.vendor || "", amount: num(x.amount), bill_date: String(x.bill_date || "").slice(0, 10),
      jaine_id: x.docid, paid_on: ist(x.disbursed_at || null), entered: x.entered_at });
  }
  return rows;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const bearer = req.headers.get("Authorization") || ""; CALLER = bearer;
    const who = await fetch(`${SB}/auth/v1/user`, { headers: { apikey: ANON, Authorization: bearer } });
    if (!who.ok) return j({ ok: false, error: "Please sign in again." }, 401);
    const email = String((await who.json()).email || "").toLowerCase();
    if (!email || !(await mayRun(email))) return j({ ok: false, error: "This report is for Sandip Das and the Administrator only." }, 403);
    const body = await req.json().catch(() => ({}));
    const kind = body.kind === "cp" ? "cp" : "vendor";
    const rows = body.source === "wheredoc" ? await wheredocRows(kind) : await jaineRows(kind);
    rows.sort((a: any, b: any) => String(a.entered).localeCompare(String(b.entered)));
    return j({ ok: true, source: body.source === "wheredoc" ? "wheredoc" : "jaine", kind, rows });
  } catch (e) {
    return j({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
