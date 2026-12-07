// WHATSAPP MONITORING - campaign sender (4 Dec 2026). Cron 'wam-dispatch' calls it every minute with
// x-sync-secret = acc.job_secrets 'wam_dispatch'.
//  1. Every active campaign whose next_run_at has come: a run is opened and one 'queued' message per eligible CP
//     (consent, not opted out, in the audience) is written; a skipped run is only logged. Then the next date is set
//     (repeating) or the campaign is marked completed (send now / scheduled, or past the end date).
//  2. Queued campaign messages are sent, at most wam.settings.send_per_minute per call; the rest wait for the next minute.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { settings, sendTemplate, partnerInfo, nextRun, metaUpload, storageBytes, mimeOf, tok, sendOff } from "../_shared/wam.ts";

const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });

async function audience(db: any, a: any) {
  const W = db.schema("wam");
  const { data: cs } = await W.from("contacts").select("*").eq("consent", true).is("opted_out_at", null);
  let L = (cs || []).filter((c: any) => !sendOff(c)); a = a || { mode: "all" };
  if (a.mode === "contacts") L = L.filter((c: any) => (a.ids || []).includes(c.id));
  else if (a.mode === "groups") { const { data: gm } = await W.from("group_members").select("contact_id").in("group_id", (a.ids || []).length ? a.ids : [-1]); const s = new Set((gm || []).map((x: any) => x.contact_id)); L = L.filter((c: any) => s.has(c.id)); }
  else if (a.mode === "project") { const P = await partnerInfo(db, L.map((c: any) => c.partner_id)); L = L.filter((c: any) => (P[c.partner_id]?.projects || []).includes(a.project)); }
  return L;
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!), W = db.schema("wam");
  const { data: sec } = await db.schema("acc").from("job_secrets").select("value").eq("name", "wam_dispatch").maybeSingle();
  if (!sec?.value || req.headers.get("x-sync-secret") !== sec.value) return j({ error: "unauthorized" }, 401);
  if (!tok()) return j({ error: "WAM_TOKEN missing" }, 500);
  const st = await settings(db); if (!st.phone_number_id) return j({ ok: true, note: "no number" });
  const rep: any = { started: [], skipped: [], sent: 0, failed: 0, errors: [] };
  const now = new Date();

  // 1. due campaigns -> runs + queue
  const { data: due } = await W.from("campaigns").select("*").eq("status", "active").lte("next_run_at", now.toISOString());
  for (const c of due || []) {
    // claim it first: move next_run_at on, so a second call in the same minute cannot queue it twice
    const nx = c.kind === "recurring" ? nextRun(c, now) : null;
    const claim = await W.from("campaigns").update({ next_run_at: nx ? nx.toISOString() : null, status: nx ? "active" : "completed", skip_next: false, updated_at: now.toISOString() })
      .eq("id", c.id).eq("next_run_at", c.next_run_at).select("id");
    if (!claim.data?.length) continue;
    if (c.skip_next) { await W.from("campaign_runs").insert({ campaign_id: c.id, run_at: now.toISOString(), status: "skipped", note: "Skipped once by the team" }); rep.skipped.push(c.id); continue; }
    const { data: t } = await W.from("templates").select("status").eq("id", c.template_id).maybeSingle();
    if (t?.status !== "approved") { await W.from("campaign_runs").insert({ campaign_id: c.id, status: "failed", note: "Template is not approved by Meta" }); continue; }
    const L = await audience(db, c.audience);
    const run = await W.from("campaign_runs").insert({ campaign_id: c.id, run_at: now.toISOString(), status: L.length ? "sending" : "done", total: L.length, note: L.length ? null : "No eligible CP" }).select("id").single();
    if (L.length) await W.from("messages").insert(L.map((ct: any) => ({ contact_id: ct.id, direction: "out", sender_kind: "campaign", campaign_id: c.id, run_id: run.data.id, template_id: c.template_id, kind: "template", status: "queued" })));
    rep.started.push({ campaign: c.id, cps: L.length });
  }

  // 2. send the queue
  const per = Math.max(1, Math.min(1000, Number(st.send_per_minute) || 60)), until = Date.now() + 50000;
  const { data: q } = await W.from("messages").select("id,contact_id,campaign_id,run_id,template_id").eq("status", "queued").eq("sender_kind", "campaign").order("id").limit(per);
  if (q?.length) {
    const camps: Record<number, any> = {}, tpls: Record<number, any> = {}, heads: Record<number, string> = {};
    const { data: cts } = await W.from("contacts").select("*").in("id", q.map((x: any) => x.contact_id));
    const C: Record<number, any> = {}; for (const x of cts || []) C[x.id] = x;
    const P = await partnerInfo(db, (cts || []).map((x: any) => x.partner_id));
    for (const m of q) {
      if (Date.now() > until) break;
      try {
        camps[m.campaign_id] ||= (await W.from("campaigns").select("*").eq("id", m.campaign_id).single()).data;
        tpls[m.template_id] ||= (await W.from("templates").select("*").eq("id", m.template_id).single()).data;
        const c = camps[m.campaign_id], t = tpls[m.template_id], ct = C[m.contact_id];
        if (!ct || sendOff(ct) || ct.opted_out_at || !ct.consent || c?.status === "cancelled") { await W.from("messages").update({ status: "failed", error: "Not sent: sending is off / CP opted out / no consent / campaign cancelled", failed_at: new Date().toISOString() }).eq("id", m.id); rep.failed++; continue; }
        if (["image", "video", "document"].includes(t.header_type) && !heads[t.id]) { const name = t.header_media_name || String(t.header_media).split("/").pop(); heads[t.id] = await metaUpload(st.phone_number_id, await storageBytes(db, t.header_media), mimeOf(name), name); }
        await sendTemplate(db, { st, t, contact: ct, partner: P[ct.partner_id], vals: c.var_values, project: c.audience?.mode === "project" ? c.audience.project : undefined,
          campaignId: c.id, runId: m.run_id, messageId: m.id, headerMediaId: heads[t.id] || null });
        rep.sent++;
      } catch (e) { rep.failed++; if (rep.errors.length < 5) rep.errors.push(String((e as Error).message).slice(0, 160)); }
    }
  }
  // runs with nothing left queued are done
  const { data: open } = await W.from("campaign_runs").select("id").eq("status", "sending");
  for (const r of open || []) { const { count } = await W.from("messages").select("id", { count: "exact", head: true }).eq("run_id", r.id).eq("status", "queued");
    if (!count) await W.from("campaign_runs").update({ status: "done" }).eq("id", r.id); }
  return j({ ok: true, ...rep });
});
