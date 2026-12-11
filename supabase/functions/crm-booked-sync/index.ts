/* CRM BOOKED LEADS, ONE BY ONE (8 Dec 2026: "sept oct nov er booking data CRM theke nao and next month gulor data o
   CRM theke nite"). The CRM's booking lookup answers name=% with every booked lead it holds (lead_id, name, mobile,
   email, booked_on, source, project) - the same leads the Source Wise report counts as Booked. Kept in
   camp.crm_booked_leads; the Monthly Report lists a month's bookings from it by booked_on (IST) and attaches each
   lead's Booking Form by Lead ID. A lead the CRM no longer lists as booked is kept and marked in_crm=false, never
   deleted. A short or failed answer from the CRM changes nothing. Cron only (x-ads-secret). Read-only on the CRM. */
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { crmFetch } from "../_shared/crm-key.ts";

const SB = Deno.env.get('SUPABASE_URL')!;
const SRV = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const API = 'https://www.realtybucket.com/report/lead_booking_detailedresponse?name=%25';
const json = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });
const istDay = (t: number) => new Date(t + 330 * 60000).toISOString().slice(0, 10);

Deno.serve(async (req) => {
  const acc = createClient(SB, SRV, { db: { schema: 'acc' } });
  const sec = req.headers.get('x-ads-secret');
  const { data: s } = await acc.from('job_secrets').select('value').eq('name', 'ads_daily').maybeSingle();
  if (!sec || !s || s.value !== sec) return json({ ok: false, error: 'not allowed' }, 401);

  const camp = createClient(SB, SRV, { db: { schema: 'camp' } });
  const ctrl = new AbortController(); const to = setTimeout(() => ctrl.abort(), 90000);
  let list: any[] = [];
  try {
    const r = await crmFetch(API, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
    const body = await r.json().catch(() => null);
    if (!r.ok || !Array.isArray(body)) return json({ ok: false, error: 'CRM answered ' + r.status }, 502);
    list = body;
  } catch (e) { return json({ ok: false, error: String((e as Error).message || e) }, 502); }
  finally { clearTimeout(to); }

  const { count: have } = await camp.from('crm_booked_leads').select('lead_id', { count: 'exact', head: true }).eq('in_crm', true);
  // a sudden short list is far more likely a CRM hiccup than hundreds of cancellations - change nothing
  if (have && list.length < have * 0.9) return json({ ok: false, error: `CRM sent ${list.length} booked leads, ${have} held - not applied` }, 502);

  const now = new Date().toISOString(), seen = new Set<number>(), rows: any[] = [];
  for (const x of list) {
    const id = Number(x?.lead_id); if (!id || seen.has(id)) continue; seen.add(id);
    const t = new Date(x?.booked_on).getTime();
    rows.push({ lead_id: id, lead_name: String(x?.lead_name ?? '').trim(), mobile: x?.mobile ?? null, email: x?.email ?? null,
      booked_on: isFinite(t) ? new Date(t).toISOString() : null, booked_day: isFinite(t) ? istDay(t) : null,
      source: x?.source ?? null, bu_id: Number(x?.business_unit_id) || null, business_unit: x?.business_unit_name ?? null,
      in_crm: true, fetched_at: now });
  }
  for (let i = 0; i < rows.length; i += 500) {
    const up = await camp.from('crm_booked_leads').upsert(rows.slice(i, i + 500), { onConflict: 'lead_id' });
    if (up.error) return json({ ok: false, error: up.error.message, at: i }, 500);
  }
  // leads not in this answer: no longer booked in the CRM - kept, marked
  const gone = await camp.from('crm_booked_leads').update({ in_crm: false }).eq('in_crm', true).lt('fetched_at', now).select('lead_id');
  return json({ ok: true, booked: rows.length, no_longer_booked: (gone.data || []).map((g: any) => g.lead_id), error: gone.error?.message ?? null });
});
