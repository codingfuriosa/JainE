// WHATSAPP MONITORING - what Meta tells us about the CP number (4 Dec 2026). Called by wa-replies (the one webhook of
// app JainE Wa2) after its own work, for every webhook body. Only changes for the number / account in wam.settings
// are used: CP messages -> wam.messages + conversation, sent / delivered / read / failed ticks, template approvals.
// Never sends anything.
// deno-lint-ignore-file no-explicit-any
import { settings, saveIncoming, metaStatus } from "./wam.ts";

const RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3, failed: 4 };
function textOf(m: any) {
  const t = m.type;
  if (t === "text") return String(m.text?.body || "");
  if (t === "button") return String(m.button?.text || m.button?.payload || "");
  if (t === "interactive") return String(m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || "");
  if (["image", "video", "document"].includes(t)) return String(m[t]?.caption || "");
  if (t === "location") return "[Location] " + [m.location?.name, m.location?.address, m.location?.latitude + "," + m.location?.longitude].filter(Boolean).join(" ");
  if (t === "reaction") return "[Reaction " + (m.reaction?.emoji || "") + "]";
  if (t === "contacts") return "[Contact] " + (m.contacts?.[0]?.name?.formatted_name || "");
  if (t === "sticker") return "[Sticker]";
  if (t === "audio") return "";
  return "[" + (t || "message") + "]";
}

export async function wamHook(db: any, body: any) {
  const st = await settings(db); if (!st.phone_number_id) return;
  const W = db.schema("wam");
  for (const e of body.entry || []) for (const ch of e.changes || []) {
    const v = ch.value || {};
    // template approved / rejected / paused
    if (ch.field === "message_template_status_update" && String(e.id) === String(st.waba_id)) {
      const s = metaStatus(v.event), patch: any = { status: s, meta_id: String(v.message_template_id || "") || undefined };
      patch.rejected_reason = s === "rejected" ? (v.reason && v.reason !== "NONE" ? String(v.reason) : "Rejected by Meta") : null;
      let r = await W.from("templates").update(patch).eq("meta_id", String(v.message_template_id)).select("id");
      if (!r.data?.length && v.message_template_name) r = await W.from("templates").update(patch).eq("name", v.message_template_name).select("id");
      continue;
    }
    if (ch.field !== "messages" || String(v.metadata?.phone_number_id || "") !== String(st.phone_number_id)) continue;
    // ticks
    for (const s of v.statuses || []) {
      const { data: m } = await W.from("messages").select("id,status").eq("meta_id", String(s.id)).maybeSingle(); if (!m) continue;
      const at = new Date(Number(s.timestamp) * 1000 || Date.now()).toISOString(), patch: any = {};
      if (s.status === "sent") patch.sent_at = at; if (s.status === "delivered") patch.delivered_at = at; if (s.status === "read") patch.read_at = at;
      if (s.status === "failed") { patch.failed_at = at; patch.error = String(s.errors?.[0]?.error_data?.details || s.errors?.[0]?.title || s.errors?.[0]?.message || "Failed").slice(0, 400); }
      if (s.status === "read" && !patch.delivered_at) patch.delivered_at = at;
      if ((RANK[s.status] ?? -1) > (RANK[m.status] ?? -1) || s.status === "failed") patch.status = s.status;
      await W.from("messages").update(patch).eq("id", m.id);
      if (s.status === "read") await W.from("messages").update({ delivered_at: at }).eq("id", m.id).is("delivered_at", null);
    }
    // CP messages
    const names: Record<string, string> = {}; for (const c of v.contacts || []) names[String(c.wa_id || "")] = c.profile?.name || "";
    for (const m of v.messages || []) {
      const from = String(m.from || "").replace(/\D/g, ""); if (!from) continue;
      // 7 Dec 2026: a CP's reaction (thumbs up on one of our messages) sits on that message, like in WhatsApp - it is not a message of its own
      if (m.type === "reaction") {
        const target = String(m.reaction?.message_id || ""), emoji = String(m.reaction?.emoji || "");
        if (target) {
          const { data: tm } = await W.from("messages").select("id,reactions").eq("meta_id", target).maybeSingle();
          if (tm) {
            const rest = (Array.isArray(tm.reactions) ? tm.reactions : []).filter((x: any) => x.by !== "cp");
            if (emoji) rest.push({ by: "cp", emoji, at: new Date(Number(m.timestamp) * 1000 || Date.now()).toISOString() });
            await W.from("messages").update({ reactions: rest }).eq("id", tm.id);
          }
        }
        continue;
      }
      const dup = await W.from("messages").select("id").eq("meta_id", String(m.id)).maybeSingle(); if (dup.data) continue;
      let { data: ct } = await W.from("contacts").select("*").eq("wa_number", from).maybeSingle();
      if (!ct) {   // someone not on the CP list yet: kept, no consent (cannot get campaigns until someone confirms)
        const r = await W.from("contacts").insert({ wa_number: from, person: names[from] || null, consent: false, notes: "Wrote to the number first", created_by: "WhatsApp" }).select("*").single();
        ct = r.data || (await W.from("contacts").select("*").eq("wa_number", from).maybeSingle()).data;
      }
      if (!ct) continue;
      let { data: conv } = await W.from("conversations").select("*").eq("contact_id", ct.id).maybeSingle();
      if (!conv) conv = (await W.from("conversations").insert({ contact_id: ct.id, status: "human_assigned" }).select("*").single()).data
        || (await W.from("conversations").select("*").eq("contact_id", ct.id).maybeSingle()).data;
      const at = new Date(Number(m.timestamp) * 1000 || Date.now()).toISOString(), kind = String(m.type || "text");
      let media: any = null;
      if (["image", "video", "document", "audio", "sticker"].includes(kind) && m[kind]?.id) {
        try { media = await saveIncoming(db, m[kind].id, m.document?.filename || ""); } catch (err) { media = { path: null, name: "(file could not be saved: " + String((err as Error).message).slice(0, 80) + ")" }; }
      }
      const text = textOf(m);
      const ctxId = m.context?.id ? String(m.context.id) : null;
      const row: any = { conversation_id: conv.id, contact_id: ct.id, direction: "in", sender_kind: "cp", kind, body: text || null,
        media_path: media?.path || null, media_name: media?.name || null, meta_id: String(m.id), status: "received", created_at: at };
      if (ctxId) { const q = await W.from("messages").select("id").eq("conversation_id", conv.id).eq("meta_id", ctxId).maybeSingle(); if (q.data) row.reply_to = q.data.id; }   // the message the CP quoted (shown as a quote in the Inbox)
      const ins = await W.from("messages").insert(row);
      if (ins.error && row.reply_to && /reply_to/.test(ins.error.message)) { delete row.reply_to; await W.from("messages").insert(row); }   // column not added yet
      await W.from("conversations").update({ last_in_at: at, last_at: at, last_text: (text || "[" + kind + "]").slice(0, 120), unread: (conv.unread || 0) + 1 }).eq("id", conv.id);
      // reply to which message? the quoted one, else the latest campaign / template message in the last 7 days
      if (ctxId) await W.from("messages").update({ replied_at: at }).eq("meta_id", ctxId).is("replied_at", null);
      else { const { data: last } = await W.from("messages").select("id").eq("contact_id", ct.id).eq("direction", "out").eq("kind", "template").is("replied_at", null)
          .gte("created_at", new Date(Date.now() - 7 * 864e5).toISOString()).order("id", { ascending: false }).limit(1);
        if (last?.length) await W.from("messages").update({ replied_at: at }).eq("id", last[0].id); }
      // opt out
      const words = (st.optout_words || []).map((x: string) => String(x).trim().toUpperCase());
      if (text && words.includes(text.trim().toUpperCase()) && !ct.opted_out_at)
        await W.from("contacts").update({ opted_out_at: at, notes: [ct.notes, "Opted out by sending " + text.trim()].filter(Boolean).join(" · ") }).eq("id", ct.id);
    }
  }
}
