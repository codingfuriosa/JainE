/* CRM SOURCE-WISE, WHOLE MONTHS (7 Dec 2026: "take the booking numbers from the Source Wise Leads Expandable report
   and show them in the Monthly Report"). Calls the CRM's source_wise_absolute_api once per month with from = 1st and
   to = last day - the same figures the Source Wise Leads Expandable report shows for that month - and keeps per project
   leads / qualified / site visited / booked in camp.crm_source_monthly (each month replaced whole). Re-reading whole
   months every night picks up bookings whose status or date the CRM changes later, which the day-by-day copy misses.

   8 Dec 2026 ("performance report a j booking count ache seta crm er source wise expendble report theke data niye koro"):
   the same call's source tree (levels 0 and 1: Online > FACEBOOK / Google ..., Agent, Walk In ...) is kept too, in
   camp.crm_source_monthly_src, and afterwards acc.crm_perf_refresh rebuilds the Performance Report for these months -
   its Booking column now comes from this whole-month tree.

   Body: {months:N} (default 4: this month and the 3 before) or {from:'YYYY-MM', to:'YYYY-MM'}. Cron only (x-ads-secret). */
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { crmFetch } from "../_shared/crm-key.ts";

const SB = Deno.env.get('SUPABASE_URL')!;
const SRV = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const API = 'https://www.realtybucket.com/report/source_wise_absolute_api';
const num = (x: any) => Number(x) || 0;
const json = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });

function istToday() { return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); }
function monthEnd(m: string) { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); }
function shift(m: string, k: number) { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + k, 1)).toISOString().slice(0, 7); }

Deno.serve(async (req) => {
  const acc = createClient(SB, SRV, { db: { schema: 'acc' } });
  const sec = req.headers.get('x-ads-secret');
  const { data: s } = await acc.from('job_secrets').select('value').eq('name', 'ads_daily').maybeSingle();
  if (!sec || !s || s.value !== sec) return json({ ok: false, error: 'not allowed' }, 401);

  const b = await req.json().catch(() => ({}));
  const today = istToday(), cur = today.slice(0, 7);
  let to = String(b.to || cur).slice(0, 7), from = String(b.from || shift(to, -(Math.max(1, Math.min(24, Number(b.months) || 4)) - 1))).slice(0, 7);
  if (from > to) [from, to] = [to, from];

  const camp = createClient(SB, SRV, { db: { schema: 'camp' } });
  const done: any[] = [], notes: string[] = [];
  for (let m = to; m >= from; m = shift(m, -1)) {
    const d0 = m + '-01', e = monthEnd(m), d1 = e < today ? e : today;
    try {
      const r = await crmFetch(`${API}?from=${d0}&to=${d1}`);
      const t = await r.json().catch(() => null);
      if (!r.ok || !t || !Array.isArray(t.projects)) { notes.push(m + ': HTTP ' + r.status); continue; }
      const rows: Record<number, any> = {}, now = new Date().toISOString();
      const tree: any[] = [];
      const tr = (id: number, bu: string, level: number, top: string, x: any) => {
        const tt = x.total || {}, sf = x.self || {};
        tree.push({ month: d0, bu_id: id, business_unit: bu, level, top_source: top, source: String(x.source ?? ''),
          tot_leads: num(tt.leads), tot_q: num(tt.qualified), tot_sv: num(tt.site_visited), tot_bk: num(tt.booked),
          self_leads: num(sf.leads), self_q: num(sf.qualified), self_sv: num(sf.site_visited), self_bk: num(sf.booked), fetched_at: now });
      };
      for (const p of t.projects) {
        const id = Number(p.business_unit_id) || 0, bu = String(p.business_unit || '');
        const o = rows[id] = rows[id] || { month: d0, bu_id: id, business_unit: bu, leads: 0, qualified: 0, site_visited: 0, booked: 0, fetched_at: now };
        for (const x of (p.sources || [])) {
          const tt = x.total || {}; o.leads += num(tt.leads); o.qualified += num(tt.qualified); o.site_visited += num(tt.site_visited); o.booked += num(tt.booked);
          const top = String(x.source ?? '');
          tr(id, bu, 0, top, x);
          for (const y of (x.children || [])) tr(id, bu, 1, top, y);
        }
      }
      const del = await camp.from('crm_source_monthly').delete().eq('month', d0);
      if (del.error) { notes.push(m + ': ' + del.error.message); continue; }
      const v = Object.values(rows);
      if (v.length) { const ins = await camp.from('crm_source_monthly').insert(v); if (ins.error) { notes.push(m + ': ' + ins.error.message); continue; } }
      const del2 = await camp.from('crm_source_monthly_src').delete().eq('month', d0);
      if (del2.error) notes.push(m + ' sources: ' + del2.error.message);
      else if (tree.length) { const ins2 = await camp.from('crm_source_monthly_src').insert(tree); if (ins2.error) notes.push(m + ' sources: ' + ins2.error.message); }
      done.push({ month: m, booked: v.reduce((a: number, x: any) => a + x.booked, 0), source_rows: tree.length });
    } catch (err) { notes.push(m + ': ' + String((err as Error).message || err)); }
  }
  // the Performance Report for the same months, so its Booking column follows tonight's figures
  let perf: any = null;
  try {
    const pr = await acc.rpc('crm_perf_refresh', { p_from: from + '-01', p_to: to + '-01' });
    perf = pr.error ? { error: pr.error.message } : { rows: pr.data };
  } catch (err) { perf = { error: String((err as Error).message || err) }; }
  return json({ ok: true, from, to, months: done, perf, notes });
});
