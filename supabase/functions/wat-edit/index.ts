// WHATSAPP TEMPLATES > MASTER EDIT (8 Dec 2026, Ayush: "a new Tab named Master Edit ... for all Templates of all Projects
// ... we can edit like Templates can be made and edited in CP WhatsApp Monitoring. I want Edit only, not adding Templates"
// and "All that we consider in WhatsApp Templates in Deliveries").
// Later the same day: "Add the Adding and Deleting as well" - actions 'create' {waba_id,name,language,category,components,media?}
// and 'delete' {template_id, confirm_name} below.
// Edits an existing template at Meta (POST /{template_id}). Name, language and category stay
// as they are (Meta does not allow changing them on an approved template). Every edit is logged in camp.wa_template_edits
// (who, when, before, after, Meta's answer) BEFORE it is sent; with no log table, nothing is sent.
// Who: super admins and anyone with the 'wat_edit' module. Key: META_WA_TOKEN (RJ Admin system user, app JainE Wa2,
// whatsapp_business_management) - it never leaves the server.
// Actions: {action:'get', template_id} -> Meta's current copy + this template's edits in the last 30 days
//          {action:'edit', template_id, components, media?: {name, mime, b64}} -> edits it, re-reads it, returns it
// deno-lint-ignore-file no-explicit-any
import { createClient } from "npm:@supabase/supabase-js@2";
const G = "https://graph.facebook.com/v21.0";
const APP_ID = "1668341828331253";                       // JainE Wa2 (template header uploads)
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const tok = () => Deno.env.get("META_WA_TOKEN") || Deno.env.get("META_WHATSAPP_TOKEN") || "";
// numbers that are not projects (as in Deliveries): hotels, customer care, the group numbers
const NOT_PROJECT = /holiday|golpo|durbaar|care|diamond|^the jain group$/i;

async function graph(path: string, init: RequestInit = {}): Promise<any> {
  const r = await fetch(path.startsWith("http") ? path : G + "/" + path, { ...init, headers: { Authorization: "Bearer " + tok(), ...(init.headers || {}) } });
  const t = await r.text(); let o: any; try { o = JSON.parse(t); } catch (_) { o = { raw: t }; }
  if (!r.ok || o.error) { const e = o.error || {}; throw new Error((e.error_user_msg || e.error_user_title || e.message || ("HTTP " + r.status)) + (e.code ? " (#" + e.code + (e.error_subcode ? "/" + e.error_subcode : "") + ")" : "")); }
  return o;
}
async function handle(bytes: Uint8Array, mime: string, name: string) {
  const s = await graph(APP_ID + "/uploads?file_name=" + encodeURIComponent(name) + "&file_length=" + bytes.length + "&file_type=" + encodeURIComponent(mime), { method: "POST" });
  const r = await fetch(G + "/" + s.id, { method: "POST", headers: { Authorization: "OAuth " + tok(), file_offset: "0" }, body: bytes });
  const o = await r.json(); if (!o.h) throw new Error("Meta did not accept the file: " + JSON.stringify(o.error || o).slice(0, 200));
  return o.h as string;
}
const FIELDS = "name,status,category,language,components,quality_score,rejected_reason,previous_category";
const b64bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const trow = (t: any, waba: string) => ({ id: String(t.id), waba_id: waba, name: t.name, language: t.language, status: t.status, category: t.category,
  quality: t.quality_score?.score || null, rejected_reason: t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : null,
  components: t.components || null, synced_at: new Date().toISOString() });
const masked = (comps: any[]) => comps.map((c) => c.type === "HEADER" && c.example?.header_handle ? { ...c, example: { header_handle: ["(new upload)"] } } : c);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);
  const URL_ = Deno.env.get("SUPABASE_URL")!;
  const user = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: u } = await user.auth.getUser();
  const email = (u?.user?.email || "").toLowerCase();
  if (!email) return j({ error: "Please sign in again" }, 401);
  const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!), C = db.schema("camp");
  const { data: me } = await user.schema("adm").from("users").select("*").ilike("email", email).maybeSingle();
  const { data: perm } = await user.schema("adm").from("user_permissions").select("super_admin").ilike("email", email).maybeSingle();
  const sup = !!(perm?.super_admin || me?.super_admin);
  if (!sup && (!me || me.active === false || !(me.modules || []).includes("wat_edit"))) return j({ error: "You do not have Master Edit access" }, 403);
  if (!tok()) return j({ error: "The Meta key is not saved" }, 500);
  const b: any = await req.json().catch(() => ({}));

  // the log: camp.wa_template_edits (from 20:15 IST 8 Dec); before that, the function log
  const tableOk = !(await C.from("wa_template_edits").select("id").limit(1)).error;
  async function logStart(r: any) {
    if (!tableOk) { console.log("WAT_EDIT " + JSON.stringify(r)); return null; }
    const ins = await C.from("wa_template_edits").insert({ ...r, result: "sending" }).select("id").single();
    if (ins.error) throw new Error("Could not log the change, so it was not sent: " + ins.error.message);
    return ins.data.id as number;
  }
  async function logEnd(lid: number | null, patch: any) {
    if (lid == null) { console.log("WAT_EDIT_RESULT " + JSON.stringify(patch)); return; }
    await C.from("wa_template_edits").update(patch).eq("id", lid);
  }
  async function projectAcc(waba: string) {
    const { data: acc } = await C.from("wa_accounts").select("id,name").eq("id", waba).maybeSingle();
    if (!acc || NOT_PROJECT.test(String(acc.name || "").trim())) throw new Error("This number is not one of the projects in Deliveries");
    return acc;
  }
  // header picture / video / PDF: a new file, or (edit only) the one Meta already has, re-sent for a fresh upload handle
  async function header(comps: any[], before: any) {
    const hd = comps.find((c) => c.type === "HEADER" && c.format && c.format !== "TEXT" && c.format !== "LOCATION");
    if (!hd) return;
    let bytes: Uint8Array, mime: string, name: string;
    if (b.media && b.media.b64) { bytes = b64bytes(b.media.b64); mime = b.media.mime || "image/jpeg"; name = String(b.media.name || "header").replace(/[^\w.\-]+/g, "_"); }
    else {
      const old = (before?.components || []).find((c: any) => c.type === "HEADER");
      const url = old?.example?.header_handle?.[0];
      if (!url || old.format !== hd.format) throw new Error("Upload the " + String(hd.format).toLowerCase() + " for the top of the message");
      const r = await fetch(url); if (!r.ok) throw new Error("Could not re-read the current " + String(hd.format).toLowerCase() + " from Meta - please upload it again");
      bytes = new Uint8Array(await r.arrayBuffer()); mime = (r.headers.get("content-type") || "").split(";")[0] || (hd.format === "VIDEO" ? "video/mp4" : hd.format === "DOCUMENT" ? "application/pdf" : "image/jpeg");
      name = hd.format === "VIDEO" ? "header.mp4" : hd.format === "DOCUMENT" ? "document.pdf" : (/png/.test(mime) ? "header.png" : "header.jpg");
    }
    const lim = hd.format === "IMAGE" ? 5 : hd.format === "VIDEO" ? 16 : 100;
    if (bytes.length > lim * 1048576) throw new Error("The file is too large - the limit is " + lim + " MB");
    hd.example = { header_handle: [await handle(bytes, mime, name)] };
  }
  function checkComps(): any[] {
    const comps: any[] = Array.isArray(b.components) ? JSON.parse(JSON.stringify(b.components)) : [];
    if (!comps.some((c) => c.type === "BODY" && String(c.text || "").trim())) throw new Error("The message cannot be empty");
    if (comps.some((c) => c.type === "CAROUSEL" || c.type === "LIMITED_TIME_OFFER")) throw new Error("Carousel and offer templates cannot be made or changed here");
    return comps;
  }

  try {
    // ---- DIAG (super admins only, read-only): who the key is, its scopes, its tasks on a WhatsApp account ----
    if (b.action === "diag" && sup) {
      const out: any = {};
      const safe = async (k: string, p: string) => { try { out[k] = await graph(p); } catch (e) { out[k] = { error: String((e as Error).message || e) }; } };
      await safe("me", "me?fields=id,name");
      await safe("token", "debug_token?input_token=" + encodeURIComponent(tok()));
      if (out.token?.data) out.token = { app_id: out.token.data.app_id, type: out.token.data.type, scopes: out.token.data.scopes, granular: out.token.data.granular_scopes, expires: out.token.data.expires_at };
      const waba = String(b.waba_id || "").replace(/\D/g, "");
      if (waba) { await safe("waba", waba + "?fields=id,name,owner_business_info"); await safe("assigned", waba + "/assigned_users?limit=200&business=" + (out.waba?.owner_business_info?.id || "2741857182713458")); }
      await safe("sysusers", "2741857182713458/system_users?fields=id,name,role&limit=100");
      await safe("mywabas", "me/assigned_whatsapp_business_accounts?fields=id,name&limit=100");
      if (out.me?.id) await safe("mywabas2", out.me.id + "/assigned_whatsapp_business_accounts?business=2741857182713458&limit=100");
      return j(out);
    }
    // ---- ASSIGN (8 Dec 2026, Ayush: "Yes, assign them"): give the key's own system user Full control (MANAGE) on the project
    // WhatsApp accounts - Meta refuses template DELETE without a direct assignment. Super admins only.
    if (b.action === "assign_self" && sup) {
      const me = await graph("me?fields=id,name");
      const { data: accs } = await C.from("wa_accounts").select("id,name,business_id");
      const res: any[] = [];
      for (const a of (accs || []).filter((x: any) => !NOT_PROJECT.test(String(x.name || "").trim()))) {
        try { const r = await graph(a.id + "/assigned_users?user=" + me.id + "&tasks=" + encodeURIComponent(JSON.stringify(["MANAGE"])) + "&business=" + (a.business_id || "2741857182713458"), { method: "POST" }); res.push({ name: a.name, ok: !!r.success }); }
        catch (e) { res.push({ name: a.name, error: String((e as Error).message || e) }); }
      }
      return j({ user: me, results: res });
    }
    // ---- NEW TEMPLATE (8 Dec 2026, Ayush: "Add the Adding and Deleting as well") ----
    if (b.action === "create") {
      const waba = String(b.waba_id || "").replace(/\D/g, "");
      await projectAcc(waba);
      const name = String(b.name || "").trim().toLowerCase();
      if (!/^[a-z0-9_]{3,512}$/.test(name)) return j({ error: "Name: small letters, numbers and _ only (at least 3)" }, 400);
      const category = String(b.category || "MARKETING").toUpperCase();
      if (["MARKETING", "UTILITY"].indexOf(category) === -1) return j({ error: "Type must be Promotional or Information" }, 400);
      const language = String(b.language || "en").trim() || "en";
      const comps = checkComps();
      await header(comps, null);
      const lid = await logStart({ template_id: "new", waba_id: waba, name, edited_by: email, before: null, after: { action: "create", category, language, components: masked(comps) } });
      let made: any;
      try { made = await graph(waba + "/message_templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, language, category, components: comps }) }); }
      catch (e) { await logEnd(lid, { result: "refused", error: String((e as Error).message || e).slice(0, 1000) }); throw e; }
      let t: any; try { t = await graph(made.id + "?fields=" + FIELDS); } catch (_) { t = { name, language, category: made.category || category, status: made.status || "PENDING", components: comps }; }
      t.id = made.id;
      await C.from("wa_templates").upsert(trow(t, waba), { onConflict: "id" });
      await logEnd(lid, { template_id: String(made.id), result: "created " + String(t.status || "").toLowerCase() });
      return j({ template: t });
    }

    const id = String(b.template_id || "").replace(/\D/g, "");
    if (!id) return j({ error: "No template chosen" }, 400);
    const { data: row } = await C.from("wa_templates").select("id,waba_id,name").eq("id", id).maybeSingle();
    if (!row) return j({ error: "Template not found in JainE" }, 404);
    const acc = await projectAcc(row.waba_id);

    if (b.action === "get") {
      const t = await graph(id + "?fields=" + FIELDS);
      await C.from("wa_templates").update(trow({ ...t, id }, row.waba_id)).eq("id", id);   // keep JainE in step with Meta (status, after approval)
      if (b.status_only) return j({ template: { id, status: t.status, rejected_reason: t.rejected_reason, components: t.components, category: t.category } });
      const since = new Date(Date.now() - 30 * 864e5).toISOString();
      const log = tableOk ? await C.from("wa_template_edits").select("edited_at,edited_by,result,error").eq("template_id", id).gte("edited_at", since).order("edited_at", { ascending: false }) : null;
      return j({ template: t, account: acc.name, edits: log && !log.error ? log.data : null });
    }

    // ---- DELETE (Meta deletes it for good; the same name cannot be used again for 30 days) ----
    if (b.action === "delete") {
      if (String(b.confirm_name || "") !== row.name) return j({ error: "Type the template name to confirm" }, 400);
      let before: any = null; try { before = await graph(id + "?fields=" + FIELDS); } catch (_) { /* already gone at Meta */ }
      const lid = await logStart({ template_id: id, waba_id: row.waba_id, name: row.name, edited_by: email, before: before ? { status: before.status, components: before.components } : null, after: { action: "delete" } });
      try { await graph(row.waba_id + "/message_templates?name=" + encodeURIComponent(row.name) + "&hsm_id=" + id, { method: "DELETE" }); }
      catch (e) { await logEnd(lid, { result: "refused", error: String((e as Error).message || e).slice(0, 1000) }); throw e; }
      await C.from("wa_templates").update({ status: "DELETED", synced_at: new Date().toISOString() }).eq("id", id);
      await logEnd(lid, { result: "deleted" });
      return j({ deleted: true });
    }

    if (b.action !== "edit") return j({ error: "unknown action" }, 400);
    const before = await graph(id + "?fields=" + FIELDS);
    const comps = checkComps();
    await header(comps, before);
    const lid = await logStart({ template_id: id, waba_id: row.waba_id, name: before.name, edited_by: email, before: { status: before.status, components: before.components }, after: { components: masked(comps) } });
    try { await graph(id, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ components: comps }) }); }
    catch (e) { await logEnd(lid, { result: "refused", error: String((e as Error).message || e).slice(0, 1000) }); throw e; }
    const after = await graph(id + "?fields=" + FIELDS);
    await logEnd(lid, { result: String(after.status || "sent").toLowerCase() });
    await C.from("wa_templates").update(trow({ ...after, id }, row.waba_id)).eq("id", id);
    return j({ template: after });
  } catch (e) { return j({ error: String((e as Error).message || e) }, 400); }
});
