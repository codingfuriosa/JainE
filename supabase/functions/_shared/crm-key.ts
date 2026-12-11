/* REALTYBUCKET CRM ACCESS KEYS (11 Dec 2026: "i setup in our CRM i create access token . so if you need to fetch data
   then you have to pass that toke"). The CRM now wants every report call to carry its own key in an X-Api-Key header
   (or, failing that, &apikey=<key> in the link; where a link already has ?apikey=, the new key replaces the old value).

   The keys are NOT in code. Each one is a row in acc.job_secrets named crm_key_<report>, the last part of the link:
     crm_key_lost_call_recordings, crm_key_lead_booking_detailedresponse, crm_key_google_inorganic_count_api,
     crm_key_facebook_inorganic_count_api, crm_key_source_wise_absolute_api
   They are entered by hand in the SQL editor. A report with no key stored is called exactly as before, so nothing
   breaks while keys are being added. Keys are re-read at most once a minute, so a new or changed key takes effect
   without redeploying. */
const SB = Deno.env.get("SUPABASE_URL")!;
const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
let cache: { at: number; keys: Promise<Record<string, string>> } | null = null;

function crmKeys(): Promise<Record<string, string>> {
  if (cache && Date.now() - cache.at < 60_000) return cache.keys;
  const keys = fetch(`${SB}/rest/v1/job_secrets?select=name,value&name=like.crm_key_*`, {
    headers: { apikey: SRV, Authorization: `Bearer ${SRV}`, "Accept-Profile": "acc" },
  }).then((r) => (r.ok ? r.json() : []))
    .then((rows: any) => Object.fromEntries((Array.isArray(rows) ? rows : [])
      .map((x: any) => [String(x.name), String(x.value ?? "").trim()]).filter((x) => x[1])))
    .catch(() => ({} as Record<string, string>));
  cache = { at: Date.now(), keys };
  return keys;
}

/** The report a CRM link points at: the last part of its path, e.g. source_wise_absolute_api. */
export function crmReport(url: string): string {
  try { return new URL(url).pathname.split("/").filter(Boolean).pop() || ""; } catch { return ""; }
}

/** fetch() for a RealtyBucket report: adds X-Api-Key with that report's key (and replaces an apikey already in the link). */
export async function crmFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const key = (await crmKeys())["crm_key_" + crmReport(url)];
  if (!key) return fetch(url, init);
  let target = url;
  const u = new URL(url);
  if (u.searchParams.has("apikey")) { u.searchParams.set("apikey", key); target = u.toString(); }
  const headers = new Headers(init.headers);
  headers.set("X-Api-Key", key);
  return fetch(target, { ...init, headers });
}
