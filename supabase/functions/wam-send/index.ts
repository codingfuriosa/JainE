// WHATSAPP MONITORING - everything a JainE user sends (4 Dec 2026). Called by the WhatsApp Monitoring page with the user's
// JainE login; refused unless the user holds 'cp_whatsapp' (or is super admin) - checked with wam.can() AS THAT USER.
//   {action:'reply', conversation_id, text?, media_path?, media_name?}  free reply inside the CP's 24-hour window; outside it the text goes in the approved template free_text_message
//   {action:'template', conversation_id | contact_id, template_id, var_values?}  an approved template to one CP
//   {action:'submit_template', template_id}  sends a draft / rejected template to Meta for approval
//   {action:'sync_templates'}  re-reads every submitted template's status from Meta
// Sends only from the number in wam.settings, with the secret WAM_TOKEN.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { graph, settings, storageBytes, metaUpload, mimeOf, kindOf, templateComponents, metaStatus, sendTemplate, partnerInfo, conversationFor, tok, sendOff, SEND_OFF_MSG } from "../_shared/wam.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);
  const auth = req.headers.get("Authorization") || "";
  const URL_ = Deno.env.get("SUPABASE_URL")!;
  const user = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await user.auth.getUser();
  const email = u?.user?.email || null;
  const ok = await user.schema("wam").rpc("can");
  if (!email || ok.error || ok.data !== true) return j({ error: "You do not have access to WhatsApp Monitoring" }, 403);
  const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!), W = db.schema("wam");
  if (!tok()) return j({ error: "WAM_TOKEN is not saved" }, 500);
  const st = await settings(db);
  if (!st.phone_number_id || !st.waba_id) return j({ error: "No WhatsApp number chosen in Settings" }, 400);
  const b: any = await req.json().catch(() => ({}));
  try {
    if (b.action === "reply") {
      const { data: c } = await W.from("conversations").select("*").eq("id", b.conversation_id).maybeSingle();
      if (!c) return j({ error: "Conversation not found" }, 404);
      const { data: ct } = await W.from("contacts").select("*").eq("id", c.contact_id).single();
      const text = String(b.text || "").trim();
      if (sendOff(ct)) return j({ error: SEND_OFF_MSG }, 400);
      if (!c.last_in_at || Date.now() - new Date(c.last_in_at).getTime() > 24 * 3600e3) {
        // 7 Dec 2026 (Ayush): WhatsApp allows only an approved template outside the CP's 24-hour window. So the typed text goes out inside the
        // approved template named "free_text_message" ("... {{1}}"), the way a normal reply would. No photos or files outside the window.
        if (b.media_path || b.location) return j({ error: "A photo, file or location cannot be sent until the CP has written to us in the last 24 hours" }, 400);
        if (!text) return j({ error: "Nothing to send" }, 400);
        if (ct.opted_out_at) return j({ error: "This CP has opted out" }, 400);
        const { data: ft } = await W.from("templates").select("*").eq("name", "free_text_message").maybeSingle();
        if (!ft || ft.status !== "approved") return j({ error: "The CP has not written in the last 24 hours, so the message has to go inside a template. The template free_text_message is not approved by Meta yet" }, 400);
        const val = text.replace(/\s*[\r\n\t]+\s*/g, " / ").replace(/ {4,}/g, "   ").slice(0, 900);   // Meta: no new lines, tabs or long runs of spaces inside a template value
        const pi = (await partnerInfo(db, [ct.partner_id]))[ct.partner_id];
        const r = await sendTemplate(db, { st, t: ft, contact: ct, partner: pi, vals: { "1": val }, sentBy: email });
        const { data: m } = await W.from("messages").select("*").eq("id", r.message_id).single();
        await W.from("conversations").update({ assigned_to: c.assigned_to || email }).eq("id", c.id);
        return j({ ok: true, message: m, as_template: true });
      }
      // 7 Dec 2026: reply to one particular message (quote) - WhatsApp context.message_id is the quoted message's WhatsApp id
      let replyTo: number | null = null, ctx: any = null;
      if (b.reply_to) {
        const { data: qm } = await W.from("messages").select("id,meta_id,conversation_id").eq("id", b.reply_to).maybeSingle();
        if (qm && qm.conversation_id === c.id) { replyTo = qm.id; if (qm.meta_id) ctx = { message_id: qm.meta_id }; }
      }
      let payload: any, kind = "text", locBody = "";
      const L = b.location, lat = L ? Number(L.lat) : NaN, lng = L ? Number(L.lng) : NaN;
      if (L && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {   // 8 Dec 2026: a map location
        const nm = String(L.name || "").trim().slice(0, 100), ad = String(L.address || "").trim().slice(0, 200);
        payload = { type: "location", location: { latitude: lat, longitude: lng, ...(nm ? { name: nm } : {}), ...(ad ? { address: ad } : {}) } };
        kind = "location"; locBody = "[Location] " + [nm, ad].filter(Boolean).join("  ") + " " + lat + "," + lng;
      } else if (b.media_path) {
        const name = String(b.media_name || b.media_path.split("/").pop()), mime = mimeOf(name); kind = kindOf(mime, name);
        const id = await metaUpload(st.phone_number_id, await storageBytes(db, b.media_path), mime, name);
        const m: any = { id }; if (text && kind !== "audio") m.caption = text; if (kind === "document") m.filename = name;
        payload = { type: kind, [kind]: m };
      } else {
        if (!text) return j({ error: "Nothing to send" }, 400);
        payload = { type: "text", text: { body: text, preview_url: true } };
      }
      const row: any = { conversation_id: c.id, contact_id: ct.id, direction: "out", sender_kind: "human", sent_by: email, kind,
        body: locBody || text || null, media_path: b.media_path || null, media_name: b.media_name || null, status: "queued" };
      if (replyTo) row.reply_to = replyTo;
      let ins = await W.from("messages").insert(row).select("*").single();
      if (ins.error && replyTo && /reply_to/.test(ins.error.message)) { delete row.reply_to; ins = await W.from("messages").insert(row).select("*").single(); }   // column not added yet: still send, just without the stored quote
      if (ins.error) throw new Error(ins.error.message);
      try {
        const r = await graph(st.phone_number_id + "/messages", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: ct.wa_number, ...(ctx ? { context: ctx } : {}), ...payload }) });
        const now = new Date().toISOString();
        const up = await W.from("messages").update({ status: "sent", meta_id: r.messages?.[0]?.id || null, sent_at: now }).eq("id", ins.data.id).select("*").single();
        await W.from("conversations").update({ last_at: now, last_text: locBody ? "[Location]" : text || ("[" + kind + "] " + (b.media_name || "")), unread: 0, status: c.status === "human_assigned" ? "human_active" : c.status,
          assigned_to: c.assigned_to || email }).eq("id", c.id);
        return j({ ok: true, message: up.data });
      } catch (e) {
        await W.from("messages").update({ status: "failed", error: String((e as Error).message).slice(0, 400), failed_at: new Date().toISOString() }).eq("id", ins.data.id);
        throw e;
      }
    }
    if (b.action === "react") {   // 7 Dec 2026: react to one message of the CP with an emoji (empty emoji takes the reaction back)
      const { data: m } = await W.from("messages").select("id,meta_id,reactions,contact_id,conversation_id").eq("id", b.message_id).maybeSingle();
      if (!m || !m.meta_id) return j({ error: "This message cannot be reacted to" }, 404);
      const { data: ct } = await W.from("contacts").select("*").eq("id", m.contact_id).single();
      if (sendOff(ct)) return j({ error: SEND_OFF_MSG }, 400);
      const emoji = String(b.emoji || "");
      await graph(st.phone_number_id + "/messages", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: ct.wa_number, type: "reaction", reaction: { message_id: m.meta_id, emoji } }) });
      const rest = (Array.isArray(m.reactions) ? m.reactions : []).filter((x: any) => x.by !== "team");
      if (emoji) rest.push({ by: "team", who: email, emoji, at: new Date().toISOString() });
      const up = await W.from("messages").update({ reactions: rest }).eq("id", m.id).select("*").single();
      if (up.error) throw new Error(up.error.message);
      return j({ ok: true, message: up.data });
    }
    if (b.action === "template") {
      let contactId = b.contact_id;
      if (b.conversation_id) { const { data: c } = await W.from("conversations").select("contact_id").eq("id", b.conversation_id).maybeSingle(); contactId = c?.contact_id; }
      const { data: ct } = await W.from("contacts").select("*").eq("id", contactId).maybeSingle();
      if (!ct) return j({ error: "Contact not found" }, 404);
      if (sendOff(ct)) return j({ error: SEND_OFF_MSG }, 400);
      if (ct.opted_out_at) return j({ error: "This CP has opted out" }, 400);
      const { data: t } = await W.from("templates").select("*").eq("id", b.template_id).maybeSingle();
      if (!t) return j({ error: "Template not found" }, 404);
      const p = (await partnerInfo(db, [ct.partner_id]))[ct.partner_id];
      const r = await sendTemplate(db, { st, t, contact: ct, partner: p, vals: b.var_values || {}, sentBy: email });
      const { data: m } = await W.from("messages").select("*").eq("id", r.message_id).single();
      await conversationFor(db, ct.id);
      return j({ ok: true, message: m });
    }
    if (b.action === "submit_template") {
      const { data: t } = await W.from("templates").select("*").eq("id", b.template_id).maybeSingle();
      if (!t) return j({ error: "Template not found" }, 404);
      if (!["draft", "rejected"].includes(t.status)) return j({ error: "Already with Meta" }, 400);
      const comps = await templateComponents(db, t);
      let r: any;
      if (t.meta_id && t.status === "rejected") r = await graph(t.meta_id, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ category: t.category, components: comps }) });
      else r = await graph(st.waba_id + "/message_templates", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: t.name, language: t.language || "en", category: t.category, components: comps }) });
      const up = await W.from("templates").update({ status: metaStatus(r.status || "PENDING"), meta_id: r.id || t.meta_id, rejected_reason: null, submitted_at: new Date().toISOString(),
        updated_by: email, updated_at: new Date().toISOString() }).eq("id", t.id).select("*").single();
      return j({ ok: true, template: up.data });
    }
    if (b.action === "delete_template") {   // 7 Dec 2026: removes a starter template here AND at Meta (only the ones made by "JainE (starter templates)")
      const { data: t } = await W.from("templates").select("*").eq("id", b.template_id).maybeSingle();
      if (!t) return j({ error: "Template not found" }, 404);
      if (t.created_by !== "JainE (starter templates)") return j({ error: "Only the starter templates can be removed this way" }, 400);
      if (t.status !== "draft") await graph(st.waba_id + "/message_templates?" + (t.meta_id ? "hsm_id=" + encodeURIComponent(t.meta_id) + "&" : "") + "name=" + encodeURIComponent(t.name), { method: "DELETE" });
      const del = await W.from("templates").delete().eq("id", t.id);
      if (del.error) throw new Error(del.error.message);
      return j({ ok: true, name: t.name });
    }
    if (b.action === "sync_templates") {
      const r = await graph(st.waba_id + "/message_templates?fields=id,name,status,rejected_reason,category&limit=200");
      const byName: Record<string, any> = {}; for (const x of r.data || []) byName[x.name] = x;
      const { data: ts } = await W.from("templates").select("id,name,status,meta_id,rejected_reason").neq("status", "draft");
      const out: any[] = [];
      for (const t of ts || []) { const m = byName[t.name]; if (!m) continue;
        if (t.status === "disabled" && String(t.rejected_reason || "").startsWith("Replaced by")) continue;   // 8 Dec 2026: switched off by the team in favour of a newer version - Meta still lists it as approved, do not switch it back on
        const s = metaStatus(m.status);
        const up = await W.from("templates").update({ status: s, meta_id: m.id, rejected_reason: s === "rejected" ? (m.rejected_reason || "Rejected") : null }).eq("id", t.id).select("*").single();
        out.push(up.data); }
      return j({ ok: true, templates: out });
    }
    return j({ error: "unknown action" }, 400);
  } catch (e) {
    return j({ error: String((e as Error).message || e) }, 502);
  }
});
