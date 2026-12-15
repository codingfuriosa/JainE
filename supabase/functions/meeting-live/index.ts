// meeting-live (4 Dec 2026): the live transcript of a JainE-Meetings recording.
// While a meeting is recorded, the recording device posts a short clip (about 10 seconds, cut at a pause; a whole little
// sound file of its own) here: {id: recording, chunk: 1,2,..., s0: seconds into the recording where the clip
// starts, mime, audio: base64, prev: the last words before it}. Gemini writes its lines as spoken and in
// English; they are saved with ops_rec_live_add AS THE CALLER (their own login, so only the person recording
// that meeting can add lines) and everyone in the meeting reads them with ops_rec_live.
// The full transcript is still written from the whole recording after Stop by meeting-transcribe.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// 15 Dec: a meeting is people at work talking - Gemini's safety filter blocked a 42-minute Systems session
// ("returned nothing (SAFETY)") three times, so the filter is switched off for these calls.
const SAFETY_OFF = ["HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT", "HARM_CATEGORY_CIVIC_INTEGRITY"]
  .map((category) => ({ category, threshold: "OFF" }));
const SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const GKEY = Deno.env.get("GEMINI_API_KEY") || Deno.env.get("GEMINI_KEY") || "";
// gemini-3.8-flash: the best fast engine in the 4 Dec comparison of eight on our own recordings
// (stt-comparison-2026-12-04.html); gemini-flash-latest returned nothing for one of the four clips.
const MODEL = Deno.env.get("MEETING_LIVE_MODEL") || "gemini-3.8-flash";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

const PROMPT = (prev: string) => `This is a short clip (about 10 seconds) from an office meeting of the Jain Group, a real-estate company in Kolkata. People speak English, Hindi and Bengali, often mixed in one sentence.
Write down what is said in the clip, in order, as lines of a transcript. Start a new line when the speaker changes or after a full sentence.
For each line give:
- "s": seconds from the start of THIS clip where the line starts (a number),
- "text": the words exactly as spoken - Hindi in Hindi (Devanagari) letters, Bengali in Bengali letters, English in English; do not translate here,
- "en": the same line in plain English (the same words if it was already English).
Do not guess names of the speakers. Leave out coughs, noise and silence; if nobody speaks, return no lines. Do not add anything that was not said, and never make up lines: if you cannot hear clear speech, return {"lines":[]}.
${prev ? `For context only (said just before this clip, do not repeat it): "${prev.slice(-300)}"\n` : ""}First decide if a person is really speaking in the clip (not only hiss, hum, room noise or silence) and say so in "speech". Answer only with JSON: {"speech":true,"lines":[{"s":0,"text":"...","en":"..."}]} - or {"speech":false,"lines":[]}`;

async function gemini(mime: string, b64: string, prev: string, think: boolean) {
  const gen: Record<string, unknown> = { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 4096 };
  if (!think) gen.thinkingConfig = { thinkingBudget: 512 };
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: PROMPT(prev) }, { inlineData: { mimeType: mime, data: b64 } }] }], safetySettings: SAFETY_OFF, generationConfig: gen }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Gemini ${r.status}: ${String(body?.error?.message || "").slice(0, 200)}`), { status: r.status });
  const out = (body?.candidates?.[0]?.content?.parts || []).map((p: any) => p?.text || "").join("");
  if (!out) return [];
  const o = JSON.parse(out);
  if (o && o.speech === false) return [];
  return Array.isArray(o?.lines) ? o.lines : Array.isArray(o) ? o : [];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "POST only" }, 405);
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return j({ error: "Sign in first" }, 401);
  if (!GKEY) return j({ error: "No Gemini key" }, 500);
  let b: any; try { b = await req.json(); } catch (_) { return j({ error: "Bad request" }, 400); }
  const id = Number(b?.id), chunk = Number(b?.chunk), s0 = Number(b?.s0) || 0;
  const mime = String(b?.mime || "audio/webm").split(";")[0], audio = String(b?.audio || "");
  if (!id || !chunk || !audio) return j({ error: "id, chunk and audio are needed" }, 400);
  if (audio.length > 4_000_000) return j({ error: "The clip is too long" }, 413);

  let lines: any[] = [];
  try { lines = await gemini(mime, audio, String(b?.prev || ""), false); }
  catch (e: any) {
    if (e?.status === 400) { try { lines = await gemini(mime, audio, String(b?.prev || ""), true); } catch (e2: any) { return j({ error: String(e2?.message || e2) }, 502); } }
    else return j({ error: String(e?.message || e) }, 502);
  }
  const shaped = lines.map((l: any) => ({
    s: Math.round((s0 + Math.max(0, Number(l?.s) || 0)) * 10) / 10,
    text: String(l?.text || "").trim(), en: String(l?.en || "").trim(),
  })).filter((l) => l.text);

  const r = await fetch(`${SB}/rest/v1/rpc/ops_rec_live_add`, {
    method: "POST", headers: { apikey: ANON, Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({ p_id: id, p_chunk: chunk, p_lines: shaped }),
  });
  if (!r.ok) return j({ error: (await r.text()).slice(0, 200), lines: shaped }, r.status === 400 ? 403 : r.status);
  return j({ lines: shaped });
});
