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
   existing entry. The page shows each as a pop-up to add, replace or dismiss. Nothing is saved here.
   16 Dec: Gemini AND ChatGPT each read the same lines, at the same time, and their tasks are put together: the
   same piece of work once, what only one of them heard kept. Where they heard a different person or date it is
   left for the person to choose, with a note. When one of them fails, the other's tasks still show.
   17 Dec: not only tasks - obstacles, opportunities and KPI figures too. Every item has a "kind"; a KPI has the
   measure as its title, the figure as "value" and whose it is as "person". b.kpis: the meeting's KPI columns.
   "items" is everything; "tasks" (only the tasks) is for pages opened before this. */
const cut = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
async function spot(b: any) {
  const ln = (a: any[]) => (Array.isArray(a) ? a : []).slice(-40).map((l: any) => `[${Math.floor((Number(l?.s) || 0) / 60)}:${String(Math.floor((Number(l?.s) || 0) % 60)).padStart(2, "0")}] ${cut(l?.en || l?.text, 400)}`).join("\n");
  const lines = ln(b?.lines);
  if (!lines) return { items: [], tasks: [] };
  const people = (Array.isArray(b?.people) ? b.people : []).slice(0, 400).map((p: unknown) => cut(p, 60)).filter(Boolean);
  const existing = (Array.isArray(b?.existing) ? b.existing : []).slice(0, 150).map((e: any) => `${cut(e?.id, 20)}: ${cut(e?.text, 200)}${e?.label ? " (" + cut(e.label, 60) + ")" : ""}`).join("\n");
  const spotted = (Array.isArray(b?.spotted) ? b.spotted : []).slice(-40).map((t: unknown) => "- " + cut(t, 200)).join("\n");
  const cols = (Array.isArray(b?.kpis) ? b.kpis : []).slice(0, 40).map((c: unknown) => cut(c, 60)).filter(Boolean);
  const prompt = `You listen to an office meeting of the Jain Group, a real-estate company in Kolkata, while it happens. Today is ${cut(b?.today, 10)}.
Below are the NEWEST lines of the live transcript (in English, with the time said), after a few lines of context.
Find, ONLY in the NEW lines (the context is there to understand them), every:
- "task": a clear piece of work someone is asked to do, or says they will do. Not ideas only discussed, questions, things already done, or general talk.
- "obstacle": a problem that is holding the team's work back now, or will (a delay, a shortage, an approval stuck, a system not working).
- "opportunity": a real chance for the company to gain (a new lead or partner, a demand noticed, a way to sell more or save money). Not a wish or praise.
- "kpi": a FIGURE reported for a measure of work: leads, site visits, bookings, sales, collections, calls, ads spend, followers, work completed %. Only a result or a number so far, with its number said aloud. Not a target still to be reached, a price, a flat size, a date, a time, a phone number or a number in passing.
One line can give more than one of these (a problem and the task to fix it are two items). The same thing once only: never one thing as two kinds.
For each give:
- "kind": "task", "obstacle", "opportunity" or "kpi",
- "title": short plain English. A task starts with a verb ("Send the Tower B price list to brokers"); an obstacle or opportunity says what it is; a kpi is ONLY the name of the measure, 1 to 4 words, without the number or the person ("Site visits this week")${cols.length ? " - use one of the KPI COLUMNS below, exactly as written, when it is that measure" : ""},
- "value": for a kpi the figure as it should be written ("45", "12%", "Rs 2.4 crore"); else "",
- "person": EXACTLY one name in the staff list, or "" if no one is named or you are not sure. For a task: the one it is given to. For a kpi: the one whose figure it is. Else "",
- "due": for a task, the date it is due as YYYY-MM-DD if a day or date was said (resolve "Friday", "tomorrow" from today), else "",
- "quote": the words said, from the line,
- "at": the time of that line as written, e.g. "12:34",
- "same": the id of ONE existing entry that is the SAME thing (for a task: doing one would finish the other), else "". Never for a kpi,
- "why": when "same" is set, a few words on why.
Do not list anything already in the list of what was shown before (a kpi with a NEW figure is new). When there is nothing, return no items.
${cols.length ? "KPI COLUMNS: " + cols.join(", ") + "\n" : ""}STAFF: ${people.join(", ") || "(none given)"}
EXISTING ENTRIES IN THIS MEETING:
${existing || "(none)"}
ALREADY SHOWN:
${spotted || "(none)"}
CONTEXT (said just before):
${ln(b?.context) || "(none)"}
NEW LINES:
${lines}
Answer only with JSON: {"items":[{"kind":"task","title":"","value":"","person":"","due":"","quote":"","at":"","same":"","why":""}]}`;
  const ids = new Set((Array.isArray(b?.existing) ? b.existing : []).map((e: any) => String(e?.id)));
  const shape = (o: any) => (Array.isArray(o?.items) ? o.items : []).map((t: any) => {
    const kind = KINDS.includes(String(t?.kind)) ? String(t.kind) : "", k = kind === "kpi", task = kind === "task";
    return {
      kind, title: cut(t?.title, k ? 60 : 300), value: k ? cut(t?.value, 40) : "",
      person: (task || k) && people.includes(cut(t?.person, 60)) ? cut(t?.person, 60) : "",
      due: task && /^\d{4}-\d{2}-\d{2}$/.test(cut(t?.due, 10)) ? cut(t?.due, 10) : "", quote: cut(t?.quote, 300), at: cut(t?.at, 10),
      same: !k && ids.has(cut(t?.same, 20)) ? cut(t?.same, 20) : "", why: cut(t?.why, 200), note: "",
    };
  }).filter((t: Spot) => t.kind && t.title && (t.kind !== "kpi" || /\p{N}/u.test(t.value))).slice(0, 14) as Spot[];
  const [g, c] = await Promise.allSettled([spotGemini(prompt, 1024, 25000).then(shape), spotGpt(prompt, 25000).then(shape)]);
  const failed: string[] = [];
  for (const [who, x] of [["gemini", g], ["chatgpt", c]] as const) {
    if (x.status === "rejected") { failed.push(who); console.error(`[meeting-live] spot: ${who} failed: ${String(x.reason?.message || x.reason)}`); }
  }
  if (g.status === "rejected" && c.status === "rejected") throw new Error(`${String(g.reason?.message || g.reason)}; ${String(c.reason?.message || c.reason)}`);
  const G = g.status === "fulfilled" ? g.value : [], C = c.status === "fulfilled" ? c.value : [];
  const items = await spotJoin(G, C);
  return { items, tasks: items.filter((t) => t.kind === "task"), heard: { gemini: G.length, chatgpt: C.length }, failed };
}
const KINDS = ["task", "obstacle", "opportunity", "kpi"];
type Spot = { kind: string; title: string; value: string; person: string; due: string; quote: string; at: string; same: string; why: string; note: string };

async function spotGemini(prompt: string, think: number, ms: number): Promise<any> {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${SPOT_MODEL}:generateContent`, {
    method: "POST", signal: AbortSignal.timeout(ms), headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], safetySettings: SAFETY_OFF,
      generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 4096, thinkingConfig: { thinkingBudget: think } } }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${String(body?.error?.message || "").slice(0, 200)}`);
  const out = (body?.candidates?.[0]?.content?.parts || []).map((p: any) => p?.text || "").join("");
  return JSON.parse(out || "{}");
}
async function spotGpt(prompt: string, ms: number): Promise<any> {
  if (!OKEY) throw new Error("CHATGPT_API_KEY is not set");
  const reasoning = /^(o\d|gpt-5)/i.test(SPOT_GPT);
  const r = await fetch(`${OURL}/chat/completions`, {
    method: "POST", signal: AbortSignal.timeout(ms), headers: { "Content-Type": "application/json", Authorization: `Bearer ${OKEY}` },
    body: JSON.stringify({ model: SPOT_GPT, messages: [{ role: "user", content: prompt }], response_format: { type: "json_object" },
      ...(reasoning ? { max_completion_tokens: 8000 } : { temperature: 0, max_tokens: 4096 }) }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`ChatGPT ${r.status}: ${String(body?.error?.message || "").slice(0, 200)}`);
  return JSON.parse(String(body?.choices?.[0]?.message?.content || "{}"));
}

// Two lists -> one. Which entries are the same thing is asked of Gemini (the two word the same task differently, and
// one line can give two tasks); when that cannot be had, tasks whose titles share most of their words are joined.
const words = (t: string) => new Set(t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !["the", "and", "for", "with", "from"].includes(w)));
function alike(a: string, b: string) {
  const A = words(a), B = words(b); if (!A.size || !B.size) return false;
  const n = [...A].filter((w) => B.has(w)).length;
  return (n === A.size && n === B.size) || (n >= 2 && n / Math.min(A.size, B.size) >= 0.7);
}
// "Rs. 2,40,000" and "240000" are one figure; "2.4 crore" and "2.4" are not.
const figure = (v: string) => v.toLowerCase().replace(/rs\.?|inr|₹|[,\s]/g, "").replace(/percent/g, "%").replace(/\.$/, "");
async function spotJoin(G: Spot[], C: Spot[]): Promise<Spot[]> {
  if (!G.length || !C.length) return G.length ? G : C;
  const pair = new Map<number, number>();   // ChatGPT's task -> Gemini's
  try {
    const row = (k: string, t: Spot, i: number) => `${k}${i} [${t.kind}]: ${t.title}${t.value ? " = " + t.value : ""}${t.person ? " - for " + t.person : ""} (said at ${t.at || "?"}: "${t.quote}")`;
    const o = await spotGemini(`Two assistants listened to the same few lines of a meeting and each listed the tasks, obstacles, opportunities and KPI figures in them. Say which entries of list A and list B are the SAME thing of the same kind, however they are worded: the same piece of work, the same problem, the same chance, or the same figure of the same measure and person (even if one heard the number or the name differently). Two different things said in one line are not the same.
LIST A:
${G.map((t, i) => row("a", t, i)).join("\n")}
LIST B:
${C.map((t, i) => row("b", t, i)).join("\n")}
Answer only with JSON: {"same":[["a0","b0"]]} - an empty list when none are.`, 256, 8000);
    if (!Array.isArray(o?.same)) throw new Error("no answer");
    const used = new Set<number>();
    for (const p of o.same) {
      const a = /^a(\d+)$/.exec(String(p?.[0])), b = /^b(\d+)$/.exec(String(p?.[1])); if (!a || !b) continue;
      const x = Number(a[1]), y = Number(b[1]);
      if (G[x] && C[y] && G[x].kind === C[y].kind && !pair.has(y) && !used.has(x)) { pair.set(y, x); used.add(x); }
    }
  } catch (e: any) {
    console.error(`[meeting-live] spot: joining by words: ${String(e?.message || e)}`);
    const used = new Set<number>();
    C.forEach((t, y) => { const x = G.findIndex((g, i) => !used.has(i) && g.kind === t.kind && (g.kind !== "kpi" || g.person === t.person) && alike(g.title, t.title)); if (x >= 0) { pair.set(y, x); used.add(x); } });
  }
  const out = G.map((t) => ({ ...t }));
  C.forEach((t, y) => {
    const x = pair.get(y); if (x === undefined) { out.push(t); return; }
    const m = out[x], notes: string[] = [];
    if (m.person && t.person && m.person !== t.person) { notes.push(`Heard for ${m.person} or ${t.person} - pick who`); m.person = ""; } else m.person ||= t.person;
    if (m.due && t.due && m.due !== t.due) { notes.push(`Heard for ${m.due.split("-").reverse().join("/")} or ${t.due.split("-").reverse().join("/")} - pick the date`); m.due = ""; } else m.due ||= t.due;
    if (m.value && t.value && figure(m.value) !== figure(t.value)) { notes.push(`Heard as ${m.value} or ${t.value} - type the right figure`); m.value = ""; }
    if (!m.same && t.same) { m.same = t.same; m.why = t.why; }
    m.quote ||= t.quote; m.at ||= t.at; m.note = notes.join(". ");
  });
  return out;
}
// ChatGPT: the same key and model family as the analysis after the meeting (meeting-transcribe).
const OKEY = Deno.env.get("CHATGPT_API_KEY") || Deno.env.get("OPENAI_API_KEY") || "";
const OURL = Deno.env.get("OPENAI_BASE_URL") || "https://api.openai.com/v1";
const SPOT_GPT = Deno.env.get("MEETING_SPOT_GPT_MODEL") || Deno.env.get("MEETING_ANALYSIS_MODEL") || "gpt-4.1";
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
