// WHATSAPP MONITORING - shared helpers (4 Dec 2026). Used by wam-send, wam-dispatch, wam-link and wa-replies.
// Everything talks to Meta's WhatsApp Cloud API with the secret WAM_TOKEN (RJ Admin system user, app JainE Wa2) and
// sends ONLY from the number saved in wam.settings (The Jain Group +91 93302 93180). The token never leaves the server.
// deno-lint-ignore-file no-explicit-any
export const G = "https://graph.facebook.com/v21.0";
export const APP_ID = "1668341828331253";                       // JainE Wa2 (needed for template media uploads)
export const LINK_BASE = (Deno.env.get("SUPABASE_URL") || "https://rkxsgtauigjrpcjkmccu.supabase.co") + "/functions/v1/wam-link/";
export const tok = () => Deno.env.get("WAM_TOKEN") || "";

export async function graph(path: string, init: RequestInit = {}): Promise<any> {
  const r = await fetch(path.startsWith("http") ? path : G + "/" + path, { ...init, headers: { Authorization: "Bearer " + tok(), ...(init.headers || {}) } });
  const t = await r.text(); let o: any; try { o = JSON.parse(t); } catch (_) { o = { raw: t }; }
  if (!r.ok || o.error) { const e = o.error || {}; throw new Error((e.error_user_msg || e.message || ("HTTP " + r.status)) + (e.code ? " (#" + e.code + ")" : "")); }
  return o;
}
export async function settings(db: any) {
  const { data } = await db.schema("wam").from("settings").select("*").eq("id", 1).maybeSingle();
  return data || {};
}

/* ---- media ---- */
export function kindOf(mime: string, name = "") {
  const m = (mime || "").toLowerCase();
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("audio/")) return "audio";
  if (!m && /\.(jpe?g|png)$/i.test(name)) return "image";
  return "document";
}
export function mimeOf(name: string) {
  const e = (name.split(".").pop() || "").toLowerCase();
  return ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", mp4: "video/mp4", pdf: "application/pdf", mp3: "audio/mpeg", ogg: "audio/ogg",
    doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ppt: "application/vnd.ms-powerpoint", txt: "text/plain" } as any)[e] || "application/octet-stream";
}
export async function storageBytes(db: any, path: string) {
  const { data, error } = await db.storage.from("wam-media").download(path);
  if (error || !data) throw new Error("File not found in JainE storage");
  return new Uint8Array(await data.arrayBuffer());
}
/** upload a file to Meta for sending; returns the media id */
export async function metaUpload(phoneId: string, bytes: Uint8Array, mime: string, name: string) {
  const f = new FormData();
  f.append("messaging_product", "whatsapp"); f.append("type", mime);
  f.append("file", new Blob([bytes], { type: mime }), name);
  return (await graph(phoneId + "/media", { method: "POST", body: f })).id as string;
}
/** template header sample: resumable upload -> header handle */
export async function metaHandle(bytes: Uint8Array, mime: string, name: string) {
  const s = await graph(APP_ID + "/uploads?file_name=" + encodeURIComponent(name) + "&file_length=" + bytes.length + "&file_type=" + encodeURIComponent(mime), { method: "POST" });
  const r = await fetch(G + "/" + s.id, { method: "POST", headers: { Authorization: "OAuth " + tok(), file_offset: "0" }, body: bytes });
  const o = await r.json(); if (!o.h) throw new Error("Meta did not accept the header file: " + JSON.stringify(o.error || o).slice(0, 200));
  return o.h as string;
}
/** download a CP's incoming media from Meta into storage; returns {path, name} */
export async function saveIncoming(db: any, mediaId: string, fallbackName: string) {
  const m = await graph(mediaId);
  const r = await fetch(m.url, { headers: { Authorization: "Bearer " + tok() } });
  if (!r.ok) throw new Error("media download " + r.status);
  const bytes = new Uint8Array(await r.arrayBuffer());
  const ext = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "application/pdf": "pdf", "audio/ogg": "ogg", "audio/mpeg": "mp3" } as any)[String(m.mime_type || "").split(";")[0]] || "bin";
  const name = fallbackName || (mediaId + "." + ext);
  const path = "in/" + new Date().toISOString().slice(0, 10) + "/" + mediaId + "-" + name.replace(/[^\w.\-]+/g, "_");
  const up = await db.storage.from("wam-media").upload(path, bytes, { contentType: String(m.mime_type || "application/octet-stream").split(";")[0], upsert: true });
  if (up.error) throw new Error(up.error.message);
  return { path, name };
}

/* ---- people ---- */
export async function partnerInfo(db: any, ids: number[]) {
  const out: Record<number, any> = {}; const u = [...new Set(ids.filter(Boolean))]; if (!u.length) return out;
  const { data: p } = await db.schema("cpm").from("partners").select("id,name,firm").in("id", u);
  const { data: b } = await db.schema("cpm").from("bookings").select("partner_id,project").in("partner_id", u);
  for (const x of p || []) out[x.id] = { ...x, projects: [] as string[] };
  for (const x of b || []) if (out[x.partner_id] && x.project && !out[x.partner_id].projects.includes(x.project)) out[x.partner_id].projects.push(x.project);
  return out;
}
export function fieldValue(field: string, n: number, contact: any, partner: any, vals: any, project?: string) {
  const v = field === "cp_name" ? (partner?.name || contact.person)
    : field === "cp_firm" ? (partner?.firm || partner?.name)
    : field === "person" ? (contact.person || partner?.name)
    : field === "project" ? (project || partner?.projects?.[0])
    : (vals || {})[String(n)];
  return String(v || "").trim() || "-";     // Meta refuses an empty parameter
}

/* ---- templates ---- */
/** components for Meta's template create call */
export async function templateComponents(db: any, t: any) {
  const comps: any[] = [];
  if (t.header_type === "text" && t.header_text) comps.push({ type: "HEADER", format: "TEXT", text: t.header_text });
  if (["image", "video", "document"].includes(t.header_type)) {
    if (!t.header_media) throw new Error("Upload the header file first");
    const bytes = await storageBytes(db, t.header_media), name = t.header_media_name || t.header_media.split("/").pop();
    comps.push({ type: "HEADER", format: t.header_type.toUpperCase(), example: { header_handle: [await metaHandle(bytes, mimeOf(name), name)] } });
  }
  const vars = (t.variables || []).slice().sort((a: any, b: any) => a.n - b.n);
  const body: any = { type: "BODY", text: t.body };
  if (vars.length) body.example = { body_text: [vars.map((v: any) => String(v.sample || "-"))] };
  comps.push(body);
  if (t.footer) comps.push({ type: "FOOTER", text: t.footer });
  // 8 Dec 2026 (Ayush): b.static = a plain link straight to the website (WhatsApp then shows the website's own address under the picture, not our tracking address). No click tracking.
  const btn = (t.buttons || []).map((b: any) => b.type === "url" ? (b.static ? { type: "URL", text: b.text, url: b.url } : { type: "URL", text: b.text, url: LINK_BASE + "{{1}}", example: [LINK_BASE + "sample1"] })
    : b.type === "phone" ? { type: "PHONE_NUMBER", text: b.text, phone_number: "+" + String(b.phone).replace(/\D/g, "") }
    : { type: "QUICK_REPLY", text: b.text });
  if (btn.length) comps.push({ type: "BUTTONS", buttons: btn });
  return comps;
}
const META_ST: Record<string, string> = { APPROVED: "approved", REJECTED: "rejected", PENDING: "submitted", IN_APPEAL: "submitted", PAUSED: "paused", DISABLED: "disabled", PENDING_DELETION: "disabled", DELETED: "disabled", ARCHIVED: "disabled", LIMIT_EXCEEDED: "paused", FLAGGED: "approved" };
export const metaStatus = (s: string) => META_ST[String(s || "").toUpperCase()] || "submitted";

function rndCode() { const a = "abcdefghijkmnpqrstuvwxyz23456789"; let s = ""; const b = crypto.getRandomValues(new Uint8Array(10)); for (const x of b) s += a[x % a.length]; return s; }

/** 7 Dec 2026 (Ayush): sending is switched OFF for every CP - only the test number may be messaged. Set TEST_ONLY = false (and WAM_TEST_ONLY in the page) to open it up again. */
export const TEST_ONLY = true, TEST_NUMBER = "918617258705";
export const sendOff = (ct: any) => TEST_ONLY && String(ct?.wa_number || "") !== TEST_NUMBER;
export const SEND_OFF_MSG = "Sending is switched off for now - only the test number can be messaged";

/** Send one approved template to one contact. Creates the conversation, the message row and tracked links. */
export async function sendTemplate(db: any, o: { st: any; t: any; contact: any; partner?: any; vals?: any; project?: string; sentBy?: string | null;
  campaignId?: number | null; runId?: number | null; messageId?: number | null; headerMediaId?: string | null }) {
  const W = db.schema("wam"), { st, t, contact } = o;
  if (sendOff(contact)) throw new Error(SEND_OFF_MSG);
  if (t.status !== "approved") throw new Error("Template is not approved by Meta yet");
  const conv = await conversationFor(db, contact.id);
  // the message row first (so links can point at it)
  let mid = o.messageId || null;
  const base = { conversation_id: conv.id, contact_id: contact.id, direction: "out", sender_kind: o.campaignId ? "campaign" : "human", sent_by: o.sentBy || null,
    campaign_id: o.campaignId || null, run_id: o.runId || null, template_id: t.id, kind: "template" };
  if (!mid) { const r = await W.from("messages").insert({ ...base, status: "queued" }).select("id").single(); if (r.error) throw new Error(r.error.message); mid = r.data.id; }
  else await W.from("messages").update({ conversation_id: conv.id }).eq("id", mid);
  try {
    const comps: any[] = [];
    if (["image", "video", "document"].includes(t.header_type)) {
      let id = o.headerMediaId;
      if (!id) { const name = t.header_media_name || String(t.header_media).split("/").pop(); id = await metaUpload(st.phone_number_id, await storageBytes(db, t.header_media), mimeOf(name), name); }
      const h: any = { id }; if (t.header_type === "document") h.filename = t.header_media_name || "Document.pdf";
      comps.push({ type: "header", parameters: [{ type: t.header_type, [t.header_type]: h }] });
    }
    const vars = (t.variables || []).slice().sort((a: any, b: any) => a.n - b.n);
    let text = String(t.body || "");
    if (vars.length) {
      const ps = vars.map((v: any) => ({ type: "text", text: fieldValue(v.field, v.n, contact, o.partner, o.vals, o.project) }));
      vars.forEach((v: any, i: number) => { text = text.split("{{" + v.n + "}}").join(ps[i].text); });
      comps.push({ type: "body", parameters: ps });
    }
    const links: any[] = [];
    (t.buttons || []).forEach((b: any, i: number) => { if (b.type !== "url" || b.static) return;   // a static link has no code to send
      const code = rndCode(); links.push({ code, message_id: mid, contact_id: contact.id, campaign_id: o.campaignId || null, template_id: t.id, button: i, url: b.url });
      comps.push({ type: "button", sub_type: "url", index: String(i), parameters: [{ type: "text", text: code }] }); });
    if (links.length) { const l = await W.from("links").insert(links); if (l.error) throw new Error(l.error.message); }
    const r = await graph(st.phone_number_id + "/messages", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: contact.wa_number, type: "template", template: { name: t.name, language: { code: t.language || "en" }, components: comps } }) });
    const now = new Date().toISOString();
    await W.from("messages").update({ status: "sent", meta_id: r.messages?.[0]?.id || null, sent_at: now, body: text, media_path: t.header_media || null, media_name: t.header_media_name || null }).eq("id", mid);
    await W.from("conversations").update({ last_at: now, last_text: (o.campaignId ? "Campaign: " : "") + text.slice(0, 120) }).eq("id", conv.id);
    return { ok: true, message_id: mid, meta_id: r.messages?.[0]?.id };
  } catch (e) {
    await W.from("messages").update({ status: "failed", error: String((e as Error).message || e).slice(0, 400), failed_at: new Date().toISOString() }).eq("id", mid);
    throw e;
  }
}
export async function conversationFor(db: any, contactId: number) {
  const W = db.schema("wam");
  const { data } = await W.from("conversations").select("*").eq("contact_id", contactId).maybeSingle();
  if (data) return data;
  const r = await W.from("conversations").insert({ contact_id: contactId, status: "human_assigned" }).select("*").single();
  if (r.error) { const again = await W.from("conversations").select("*").eq("contact_id", contactId).maybeSingle(); if (again.data) return again.data; throw new Error(r.error.message); }
  return r.data;
}

/* ---- schedules (India time) ---- */
export function nextRun(c: any, from: Date): Date | null {
  if (!c.start_date || !c.send_time) return null;
  const [Y, M, D] = String(c.start_date).split("-").map(Number), [h, mi] = String(c.send_time).split(":").map(Number);
  const at = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d, h, mi) - 330 * 60000);   // IST wall time -> UTC
  const months = ({ monthly: 1, quarterly: 3 } as any)[c.frequency] || 0, days = ({ daily: 1, weekly: 7, fortnightly: 14 } as any)[c.frequency] || 1;
  const end = c.end_date ? Date.UTC(+c.end_date.slice(0, 4), +c.end_date.slice(5, 7) - 1, +c.end_date.slice(8, 10), 23, 59) - 330 * 60000 : Infinity;
  for (let n = 0; n < 5000; n++) {
    let t: Date;
    if (months) { const mm = M - 1 + months * n, y = Y + Math.floor(mm / 12), m = ((mm % 12) + 12) % 12; t = at(y, m, Math.min(D, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())); }
    else t = new Date(at(Y, M - 1, D).getTime() + days * n * 864e5);
    if (t.getTime() > end) return null;
    if (t > from) return t;
  }
  return null;
}
