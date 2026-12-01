// CP BROKER INTIMATIONS FROM THE CRM (26 Nov 2026, Ayush: "The API will be run every day at 01:00 to pull daily data and
// find if any new booking has happened yesterday and if yes then fill data"). RealtyBucket's broker_intimations API tells
// which channel partner (and CP executive) brought which client to which project. The token is the Supabase secret
// CRM_API and never leaves this function.
//   {"probe": true}  -> the first page, to see the shape (nothing written)
//   {} / {"from","to"} -> every page; raw records kept in cpm.rb_intimations (upsert on the CRM id); then
//                        cpm.rb_match() links them to Farvision bookings and fills the Booking Log
// Who may call: the cron (x-ads-secret = acc.job_secrets 'ads_daily').
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";

const SB = Deno.env.get("SUPABASE_URL")!, SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TOKEN = Deno.env.get("CRM_API") || "";
const db = createClient(SB, SRV);
const API = "https://www.realtybucket.com/api/v1/broker_intimations";
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
async function secret(name: string) { const { data } = await db.schema("acc").from("job_secrets").select("value").eq("name", name).maybeSingle(); return (data && data.value) || ""; }

// RealtyBucket's own API style: token as a Bearer header; tries the other usual forms once if that is refused
const AUTHS: Array<(u: URL) => RequestInit> = [
  () => ({ headers: { Authorization: `Bearer ${TOKEN}`, Accept: "application/json" } }),
  () => ({ headers: { Authorization: `Token ${TOKEN}`, Accept: "application/json" } }),
  () => ({ headers: { "X-API-KEY": TOKEN, Accept: "application/json" } }),
  (u) => { u.searchParams.set("token", TOKEN); return { headers: { Accept: "application/json" } }; },
  (u) => { u.searchParams.set("api_key", TOKEN); return { headers: { Accept: "application/json" } }; },
];
let authIx = -1;
async function get(params: Record<string, string>) {
  const tries = authIx >= 0 ? [authIx] : AUTHS.map((_, i) => i);
  let last = "";
  for (const i of tries) {
    const u = new URL(API); for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    const init = AUTHS[i](u);
    for (let a = 0; a < 3; a++) {
      try {
        const r = await fetch(u.toString(), init); const t = await r.text();
        if (r.status === 401 || r.status === 403) { last = `auth ${i}: HTTP ${r.status} ${t.slice(0, 160)}`; break; }
        if (!r.ok) { last = `HTTP ${r.status} ${t.slice(0, 200)}`; await new Promise((res) => setTimeout(res, 3000)); continue; }
        authIx = i; return JSON.parse(t);
      } catch (e) { last = String((e as Error).message || e); await new Promise((res) => setTimeout(res, 3000)); }
    }
  }
  throw new Error("CRM broker API: " + last);
}
const listOf = (b: any): any[] => Array.isArray(b) ? b : (b?.data && Array.isArray(b.data) ? b.data : b?.broker_intimations || b?.results || b?.records || b?.items || []);

const C = db.schema("cpm");
const istToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const addD = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400_000).toISOString().slice(0, 10);
const istDate = (t: string | null) => t ? new Date(Date.parse(t) + 5.5 * 3600_000).toISOString().slice(0, 10) : null;

// every page (cursor = the last id), all records upserted; then the window's bookings matched to Farvision
async function sync(body: any) {
  const all: any[] = []; let cursor: string | null = null;
  for (let p = 0; p < 200; p++) {
    const b = await get({ limit: "100", ...(cursor ? { cursor } : {}) });
    const list = listOf(b); all.push(...list);
    const m = b?.meta || {};
    if (!m.has_more || m.next_cursor == null || String(m.next_cursor) === cursor) break;
    cursor = String(m.next_cursor);
  }
  const rows = all.filter((r) => r && r.id != null).map((r) => ({
    id: r.id, booked_on: r.booked_on || null, booked_date: istDate(r.booked_on), site_visited_on: r.site_visited_on || null, intimated_at: r.intimated_at || null,
    rb_updated_at: r.updated_at || null, first_claim: r.first_claim ?? null, customer: r.customer?.name || null, customer_email: r.customer?.email || null,
    project_id: r.project?.id ?? null, project: r.project?.name || null, broker_id: r.broker?.id ?? null, broker: r.broker?.name ? String(r.broker.name).trim() : null,
    broker_mobile: r.broker?.mobile || null, broker_email: r.broker?.email ? String(r.broker.email).trim().toLowerCase() : null,
    company_id: r.broker_company?.id ?? null, company: r.broker_company?.name ? String(r.broker_company.name).trim() : null,
    lead_id: r.lead_id ?? null, sales_executive: r.sales_executive || null, remarks: r.remarks || null, raw: r, fetched_at: new Date().toISOString() }));
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await C.from("rb_intimations").upsert(rows.slice(i, i + 200), { onConflict: "id" });
    if (error) throw new Error("rb_intimations: " + error.message);
  }
  // the window: given, else every day after the last good run up to yesterday (first run: yesterday)
  const yesterday = addD(istToday(), -1);
  let from = body.from ? String(body.from) : null; const to = body.to ? String(body.to) : yesterday;
  if (!from) {
    const { data } = await C.from("rb_runs").select("window_to").eq("ok", true).not("window_to", "is", null).order("window_to", { ascending: false }).limit(1);
    from = data && data[0] ? addD(String(data[0].window_to), 1) : yesterday;
    if (from > to) from = to;
  }
  // a booking can reach Farvision some days after the CRM marks it booked (24 Nov: 4 CRM bookings not in Farvision yet), so
  // anything still unmatched from the last 30 days is tried again every night
  const mFrom = from < addD(to, -30) ? from : addD(to, -30);
  const { data: res, error } = await C.rpc("rb_match", { p_from: mFrom, p_to: to });
  if (error) throw new Error("rb_match: " + error.message);
  const inWindow = rows.filter((r) => r.booked_date && r.booked_date >= from! && r.booked_date <= to).length;
  const out = { ok: true, fetched: rows.length, window_from: from, window_to: to, in_window: inWindow, result: res };
  await C.from("rb_runs").insert({ ok: true, fetched: rows.length, window_from: from, window_to: to, result: { in_window: inWindow, matches: res } });
  return out;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return j({ error: "POST only" }, 405);
  const sec = req.headers.get("x-ads-secret") || "";
  if (!sec || sec !== await secret("ads_daily")) return j({ error: "not allowed" }, 401);
  if (!TOKEN) return j({ ok: false, error: "CRM_API secret is not set" });
  let body: any = {}; try { body = await req.json(); } catch { /* empty */ }
  try {
    if (body.probe) {
      const b = await get({ limit: String(body.limit || 5), ...(body.params || {}) });
      const list = listOf(b);
      return j({ ok: true, auth: authIx, top_keys: Array.isArray(b) ? "array" : Object.keys(b || {}), meta: Array.isArray(b) ? null : Object.fromEntries(Object.entries(b || {}).filter(([, v]) => !Array.isArray(v))), count: list.length, sample: list.slice(0, 5) });
    }
    return j(await sync(body));
  } catch (e) {
    const error = String((e as Error).message || e);
    await C.from("rb_runs").insert({ ok: false, error: error.slice(0, 800) });
    return j({ ok: false, error });
  }
});
