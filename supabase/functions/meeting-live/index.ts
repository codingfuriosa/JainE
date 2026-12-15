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

/* 15 Dec: tasks spotted DURING the meeting. The recording device posts {action:"spot", today, lines: the newest
   live lines (English, with seconds), context: a few lines before them, people: staff names, existing: what the
   meeting already has [{id, text, label}], spotted: tasks already shown this meeting}. Gemini returns each task
   given in the NEW lines - who it is for, by when, the words said - and whether it is the same work as one
   existing entry. The page shows each as a pop-up to add, replace or dismiss. Nothing is saved here. */
const cut = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
async function spot(b: any) {
  const ln = (a: any[]) => (Array.isArray(a) ? a : []).slice(-40).map((l: any) => `[${Math.floor((Number(l?.s) || 0) / 60)}:${String(Math.floor((Number(l?.s) || 0) % 60)).padStart(2, "0")}] ${cut(l?.en || l?.text, 400)}`).join("\n");
  const lines = ln(b?.lines);
  if (!lines) return { tasks: [] };
  const people = (Array.isArray(b?.people) ? b.people : []).slice(0, 400).map((p: unknown) => cut(p, 60)).filter(Boolean);
  const existing = (Array.isArray(b?.existing) ? b.existing : []).slice(0, 150).map((e: any) => `${cut(e?.id, 20)}: ${cut(e?.text, 200)}${e?.label ? " (" + cut(e.label, 60) + ")" : ""}`).join("\n");
  const spotted = (Array.isArray(b?.spotted) ? b.spotted : []).slice(-40).map((t: unknown) => "- " + cut(t, 200)).join("\n");
  const prompt = `You listen to an office meeting of the Jain Group, a real-estate company in Kolkata, while it happens. Today is ${cut(b?.today, 10)}.
Below are the NEWEST lines of the live transcript (in English, with the time said), after a few lines of context.
Find every TASK given in the NEW lines: a clear piece of work someone is asked to do, or says they will do. Not: ideas only discussed,
questions, things already done, general talk, or what a company did. Only from the NEW lines - the context is there to understand them.
For each task give:
- "title": what is to be done, short plain English, starting with a verb (e.g. "Send the Tower B price list to brokers"),
- "person": the one it is given to, written EXACTLY as one name in the staff list, or "" if no one is named or you are not sure,
- "due": the date it is due as YYYY-MM-DD if a day or date was said (resolve "Friday", "tomorrow" from today), else "",
- "quote": the words said, from the line,
- "at": the time of that line as written, e.g. "12:34",
- "same": the id of ONE existing entry that is the SAME piece of work (doing one would finish the other), else "",
- "why": when "same" is set, a few words on why.
Do not list a task that is already in the list of tasks shown before. When nothing new was given, return no tasks.
STAFF: ${people.join(", ") || "(none given)"}
EXISTING ENTRIES IN THIS MEETING:
${existing || "(none)"}
TASKS ALREADY SHOWN:
${spotted || "(none)"}
CONTEXT (said just before):
${ln(b?.context) || "(none)"}
NEW LINES:
${lines}
Answer only with JSON: {"tasks":[{"title":"","person":"","due":"","quote":"","at":"","same":"","why":""}]}`;
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${SPOT_MODEL}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], safetySettings: SAFETY_OFF,
      generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 4096, thinkingConfig: { thinkingBudget: 1024 } } }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${String(body?.error?.message || "").slice(0, 200)}`);
  const out = (body?.candidates?.[0]?.content?.parts || []).map((p: any) => p?.text || "").join("");
  let o: any = {}; try { o = JSON.parse(out || "{}"); } catch (_) { o = {}; }
  const ids = new Set((Array.isArray(b?.existing) ? b.existing : []).map((e: any) => String(e?.id)));
  const tasks = (Array.isArray(o?.tasks) ? o.tasks : []).map((t: any) => ({
    title: cut(t?.title, 300), person: people.includes(cut(t?.person, 60)) ? cut(t?.person, 60) : "",
    due: /^\d{4}-\d{2}-\d{2}$/.test(cut(t?.due, 10)) ? cut(t?.due, 10) : "", quote: cut(t?.quote, 300), at: cut(t?.at, 10),
    same: ids.has(cut(t?.same, 20)) ? cut(t?.same, 20) : "", why: cut(t?.why, 200),
  })).filter((t: any) => t.title).slice(0, 8);
  return { tasks };
}
const SPOT_MODEL = Deno.env.get("MEETING_SPOT_MODEL") || MODEL;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "POST only" }, 405);
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return j({ error: "Sign in first" }, 401);
  if (!GKEY) return j({ error: "No Gemini key" }, 500);
  let b: any; try { b = await req.json(); } catch (_) { return j({ error: "Bad request" }, 400); }
  if (b?.action === "spot") {
    // a signed-in person only (the site's public key alone is not enough)
    const u = await fetch(`${SB}/auth/v1/user`, { headers: { apikey: ANON, Authorization: auth } }).catch(() => null);
    if (!u || !u.ok) return j({ error: "Sign in first" }, 401);
    try { return j(await spot(b)); } catch (e: any) { return j({ error: String(e?.message || e) }, 502); }
  }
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
