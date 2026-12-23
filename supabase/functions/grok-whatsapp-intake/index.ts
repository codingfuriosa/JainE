// WHATSAPP CHATS COMING IN FROM THE GROK BOT (23 Dec 2026). Customer Portal Admin > Customer 360 shows them.
//
//   POST  { "messages": [ { message_id, direction: "in"|"out", sent_at, chat_phone, chat_name?, sender_name?,
//                           text?, type?, media_name?, whatsapp_profile? } ] }      up to 500 at a time
//   header Authorization: Bearer <GROK_WEBHOOK_SECRET>   (or X-Webhook-Secret) - the secret the bot already holds for
//   the reminder reports.
//   reply  { ok, received, stored, already_stored, rejected: [ { index, error } ] }
//
// It only ever ADDS messages: nothing can be read, changed or deleted through this address. A message_id that is already
// there is left as it was, so sending the same batch again is safe.
// verify_jwt is off (the bot has no JAIN-E sign-in); the secret is the check.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const MAX = 500;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

function sameText(a: string, b: string) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b); let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}
const str = (v: unknown, n: number) => { const s = String(v ?? "").replace(/\u0000/g, "").trim(); return s ? s.slice(0, n) : null; };

function phoneOf(v: unknown): string | null {
  let d = String(v ?? "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) d = "91" + d;
  return d.length >= 8 && d.length <= 15 ? "+" + d : null;
}
// ISO text, or a unix time in seconds or milliseconds. A text time with no zone is taken as India time.
function timeOf(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  let d: Date;
  if (typeof v === "number" || /^\d{9,13}$/.test(String(v))) { const n = Number(v); d = new Date(n < 1e12 ? n * 1000 : n); }
  else {
    let s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) s = s.replace(" ", "T") + "+05:30";
    d = new Date(s);
  }
  if (isNaN(d.getTime()) || d.getTime() < Date.parse("2015-01-01") || d.getTime() > Date.now() + 86400e3) return null;
  return d.toISOString();
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Send a POST request." }, 405);
  const SECRET = Deno.env.get("GROK_WEBHOOK_SECRET") || "";
  const given = [req.headers.get("x-webhook-secret"), (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "")]
    .map((x) => String(x ?? "").trim()).filter(Boolean);
  if (!SECRET || !given.some((g) => sameText(g, SECRET))) return json({ error: "unauthorized" }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "The body is not JSON." }, 400); }
  const list = Array.isArray(body?.messages) ? body.messages : null;
  if (!list) return json({ error: 'Send { "messages": [ ... ] }.' }, 400);
  if (list.length > MAX) return json({ error: `At most ${MAX} messages in one request.` }, 413);

  const rows: any[] = [], rejected: { index: number; error: string }[] = [], seen = new Set<string>();
  list.forEach((m: any, index: number) => {
    const id = str(m?.message_id, 200), dir = String(m?.direction ?? "").toLowerCase(), at = timeOf(m?.sent_at);
    const phone = phoneOf(m?.chat_phone), name = str(m?.chat_name, 200), text = str(m?.text, 8000), media = str(m?.media_name, 300);
    const why = !id ? "message_id is missing" : (dir !== "in" && dir !== "out") ? 'direction must be "in" or "out"'
      : !at ? "sent_at is missing or not a date" : (!phone && !name) ? "chat_phone or chat_name is needed"
      : (!text && !media && !str(m?.type, 40)) ? "the message is empty" : null;
    if (why) { rejected.push({ index, error: why }); return; }
    if (seen.has(id!)) return;
    seen.add(id!);
    rows.push({ message_id: id, wa_profile: str(m?.whatsapp_profile, 60), chat_phone: phone, chat_name: name, direction: dir,
      sender_name: str(m?.sender_name, 200), body: text, kind: str(m?.type, 40) || "text", media_name: media, sent_at: at });
  });

  let stored = 0;
  if (rows.length) {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data, error } = await db.schema("postsales").from("wa_chat_messages")
      .upsert(rows, { onConflict: "message_id", ignoreDuplicates: true }).select("id");
    if (error) {
      console.log("intake failed", error.code, error.message);
      return json({ error: "The messages could not be stored just now. Send them again later." }, 503);
    }
    stored = (data || []).length;
  }
  return json({ ok: true, received: list.length, stored, already_stored: rows.length - stored, rejected });
});
