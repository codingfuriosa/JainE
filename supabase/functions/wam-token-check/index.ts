// 4 Dec 2026 (Ayush: "Check if the Token we have has the 3 permissions") - WhatsApp Monitoring.
// Reads each stored Meta token on the server and returns ONLY what it may do: permissions (scopes), which WhatsApp
// accounts it covers, expiry, and whether it can read the CP number (The Jain Group +91 93302 93180). Never the token.
// Caller: x-sync-secret = acc.job_secrets 'wa_deliveries' (same as wa-deliveries-sync). Deployed without JWT check.
import { createClient } from "npm:@supabase/supabase-js@2";
const G = "https://graph.facebook.com/v21.0";
const APP = "1668341828331253";                 // JainE Wa2
const WABA = "236304609556982", PHONE = "218627828000580";   // The Jain Group / +91 93302 93180
const NEED = ["whatsapp_business_messaging", "whatsapp_business_management", "business_management"];
const NAMES = ["WAM_TOKEN", "META_WA_TOKEN", "META_WHATSAPP_TOKEN", "META_SYSTEM_USER_TOKEN", "META_SYSTEM_TOKEN", "META_ACCESS_TOKEN"];
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o, null, 1), { status: s, headers: { "Content-Type": "application/json" } });
Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: sec } = await db.schema("acc").from("job_secrets").select("value").eq("name", "wa_deliveries").maybeSingle();
  if (!sec?.value || req.headers.get("x-sync-secret") !== sec.value) return j({ error: "unauthorized" }, 401);
  const { data: as } = await db.schema("acc").from("job_secrets").select("value").eq("name", "wa_replies_app_secret").maybeSingle();
  const appTok = as?.value ? APP + "|" + as.value : "";
  const seen = new Map<string, string>(); const out: any[] = [];
  for (const n of NAMES) {
    const t = Deno.env.get(n); if (!t) { out.push({ secret: n, present: false }); continue; }
    if (seen.has(t)) { out.push({ secret: n, present: true, same_as: seen.get(t) }); continue; }
    seen.set(t, n);
    const r: any = { secret: n, present: true };
    try {
      const d = await (await fetch(G + "/debug_token?input_token=" + encodeURIComponent(t) + "&access_token=" + encodeURIComponent(appTok || t))).json();
      const x = d.data || {};
      r.valid = x.is_valid; r.type = x.type; r.app_id = x.app_id; r.app = x.application;
      r.expires = x.expires_at ? (x.expires_at === 0 ? "never" : new Date(x.expires_at * 1000).toISOString()) : "never";
      r.scopes = x.scopes || []; r.missing = NEED.filter((s) => !(x.scopes || []).includes(s));
      r.waba_ids = ((x.granular_scopes || []).find((g: any) => g.scope === "whatsapp_business_messaging")?.target_ids) || null;
      if (d.error) r.debug_error = d.error.message;
    } catch (e) { r.debug_error = String(e); }
    try {
      const p = await (await fetch(G + "/" + PHONE + "?fields=verified_name,display_phone_number,status&access_token=" + encodeURIComponent(t))).json();
      r.reads_cp_number = p.error ? "no: " + p.error.message : p.verified_name + " " + p.display_phone_number;
      const w = await (await fetch(G + "/" + WABA + "/message_templates?limit=1&fields=name&access_token=" + encodeURIComponent(t))).json();
      r.reads_cp_templates = w.error ? "no: " + w.error.message : "yes";
    } catch (e) { r.reads_cp_number = "error: " + String(e); }
    out.push(r);
  }
  // is the CP number's WhatsApp account subscribed to an app (webhooks reach JainE only if JainE Wa2 is listed)?
  let subscribed: unknown = null;
  const wt = Deno.env.get("WAM_TOKEN");
  if (wt) { try { const s = await (await fetch(G + "/" + WABA + "/subscribed_apps?access_token=" + encodeURIComponent(wt))).json();
    subscribed = s.error ? "error: " + s.error.message : (s.data || []).map((a: any) => (a.whatsapp_business_api_data || a).name || (a.whatsapp_business_api_data || a).id); } catch (e) { subscribed = String(e); } }
  // the account's standing: review, business verification, payment (primary_funding_id), and the number's daily limit
  let account: unknown = null;
  if (wt) { try {
    const a = await (await fetch(G + "/" + WABA + "?fields=name,account_review_status,business_verification_status,primary_funding_id,currency,timezone_id&access_token=" + encodeURIComponent(wt))).json();
    const p = await (await fetch(G + "/" + PHONE + "?fields=verified_name,name_status,code_verification_status,messaging_limit_tier,throughput,quality_rating,platform_type,is_official_business_account&access_token=" + encodeURIComponent(wt))).json();
    account = { waba: a.error ? "error: " + a.error.message : a, phone: p.error ? "error: " + p.error.message : p };
  } catch (e) { account = String(e); } }
  // the CP account's templates as Meta has them (name, status, language, text)
  let templates: unknown = null;
  if (wt) { try { const t = await (await fetch(G + "/" + WABA + "/message_templates?fields=name,status,language,category,components&limit=100&access_token=" + encodeURIComponent(wt))).json();
    templates = t.error ? "error: " + t.error.message : (t.data || []).map((x: any) => ({ name: x.name, status: x.status, language: x.language, category: x.category,
      body: (x.components || []).find((c: any) => c.type === "BODY")?.text, header: (x.components || []).find((c: any) => c.type === "HEADER")?.format || null,
      buttons: ((x.components || []).find((c: any) => c.type === "BUTTONS")?.buttons || []).map((b: any) => b.type + ":" + b.text) })); } catch (e) { templates = String(e); } }
  return j({ needed: NEED, tokens: out, cp_account_subscribed_apps: subscribed, cp_account: account, cp_templates: templates });
});
