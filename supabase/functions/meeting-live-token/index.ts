// meeting-live-token (4 Dec 2026): a short-lived Gemini Live pass for the JainE-Meetings live transcript.
// The recording device streams the microphone straight to Gemini Live (translate) and gets the English about a
// second after the words. It may not hold the real Gemini key, so it asks here for a pass: one use, to be
// opened within 2 minutes, good for 30 minutes. Only the person recording that meeting gets one
// (ops_rec_live_ok, asked AS THE CALLER with their own login). The page asks again for each new connection.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const GKEY = Deno.env.get("GEMINI_API_KEY") || Deno.env.get("GEMINI_KEY") || "";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "POST only" }, 405);
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return j({ error: "Sign in first" }, 401);
  if (!GKEY) return j({ error: "No Gemini key" }, 500);
  const b = await req.json().catch(() => ({}));
  const id = Number(b?.id); if (!id) return j({ error: "Which recording?" }, 400);

  const ok = await fetch(`${SB}/rest/v1/rpc/ops_rec_live_ok`, {
    method: "POST", headers: { apikey: ANON, Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify({ p_id: id }),
  });
  if (!ok.ok || (await ok.json()) !== true) return j({ error: "Only the person recording this meeting can stream it" }, 403);

  const now = Date.now();
  const r = await fetch("https://generativelanguage.googleapis.com/v1alpha/auth_tokens", {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY },
    body: JSON.stringify({ uses: 1, expireTime: new Date(now + 30 * 60e3).toISOString(), newSessionExpireTime: new Date(now + 2 * 60e3).toISOString() }),
  });
  const o = await r.json().catch(() => ({}));
  if (!r.ok || !o?.name) return j({ error: o?.error?.message || `Gemini ${r.status}` }, 502);
  return j({ token: o.name });
});
