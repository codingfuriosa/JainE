// meeting-transcribe - JainE-Meetings recordings, step 2 of 3 (27 Nov 2026).
// 28 Nov 2026: speakers are no longer guessed. With all staff names in the prompt the model labelled a voice
// "Rishi Jain" though no one said that name. Now every turn is "Speaker N" unless the recording itself proves
// the name (said by that speaker, or called and answered); the staff list is only for spelling and task owners.
// The starter or an editor names the speakers afterwards in the transcript window (ops_rec_speakers).
// 1 Dec 2026: every line starts with its time in the recording ("[12:40] Speaker 1: ..."), so the page can
// split the transcript into sessions - one per agenda step, from the agenda timer's log (agenda_run.log).
//
// 2 Dec 2026: a recording that marked its sessions (segs) is written session by session, one per run (bySession).
//
// Takes ONE saved recording (ops_rec_claim), joins its parts from S3 (portal/meetings/recordings/
// <meeting>/<recording>/part-00001.<ext>, part-00002...; the first part holds the file header, so the
// parts joined in order are the whole file), uploads it to Gemini's Files API with the meeting's people,
// and stores what comes back (ops_rec_done): the transcript as spoken, an English version, a summary and
// suggestions (tasks with who and by when, Trying / Future to-dos, obstacles / opportunities, decisions).
// Nothing is added to the meeting here - that is step 3, where the starter or an editor reviews each one.
//
// Who may call it:
//   - pg_cron every two minutes, with x-job-secret = acc.job_secrets 'meeting_transcribe';
//   - any signed-in user (the page pokes it right after a recording is saved, so it starts at once).
// Either way it only works the queue; nobody can point it at a recording or change what it stores.
// The work runs in the background (EdgeRuntime.waitUntil) and the call answers at once. A run that is
// cut off leaves the row 'transcribing'; ops_rec_claim takes it again after 15 minutes, three tries in all.
//
// Deployed with JWT verification OFF (--no-verify-jwt): the cron call carries the secret, not a user token;
// a user's token is checked here against /auth/v1/user.
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";

const SB = Deno.env.get("SUPABASE_URL")!;
const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const H = { apikey: SRV, Authorization: "Bearer " + SRV, "Content-Type": "application/json" };
const GKEY = Deno.env.get("GEMINI_API_KEY") || Deno.env.get("GEMINI_KEY") || "";
// The same default as the call transcriptions (transcription-sync): an alias Google repoints; a secret
// MEETING_TRANSCRIBE_MODEL overrides it without a redeploy.
const MODEL = Deno.env.get("MEETING_TRANSCRIBE_MODEL") || Deno.env.get("GEMINI_MODEL") || "gemini-flash-latest";
// 1 Dec 2026: Gemini only writes down what was said (the transcript and its English copy). The summary,
// decisions, tasks, to-dos and obstacles / opportunities are written by ChatGPT from that transcript text.
// The key is the project's CHATGPT_API_KEY (the same one the CRM call checks use); MEETING_ANALYSIS_MODEL
// overrides the model. If ChatGPT fails or has no key, Gemini writes them as before, so a meeting is never
// left without suggestions; the recording's model column then says so.
const OKEY = Deno.env.get("CHATGPT_API_KEY") || Deno.env.get("OPENAI_API_KEY") || "";
const OURL = Deno.env.get("OPENAI_BASE_URL") || "https://api.openai.com/v1";
const GPT = Deno.env.get("MEETING_ANALYSIS_MODEL") || "gpt-4.1";
const MAX_BYTES = 150 * 1024 * 1024; // what one run can hold in memory; the page refuses bigger uploads
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-job-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function rpc(fn: string, args: Record<string, unknown>) {
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, { method: "POST", headers: H, body: JSON.stringify(args) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${fn} ${r.status} ${t.slice(0, 200)}`);
  try { return JSON.parse(t); } catch (_) { return t; }
}

// The file's kind for Gemini, from the recording's own type or the part's extension.
function mimeFor(rec: any, ext: string): string {
  const m = String(rec.mime || "").split(";")[0].trim().toLowerCase();
  const byExt: Record<string, string> = {
    webm: "audio/webm", ogg: "audio/ogg", opus: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac", mp3: "audio/mp3",
    wav: "audio/wav", flac: "audio/flac", mp4: "video/mp4", "3gp": "video/3gpp", amr: "audio/amr",
  };
  if (m === "audio/mpeg") return "audio/mp3";
  if (m === "audio/x-m4a" || m === "audio/m4a") return "audio/mp4";
  if (/^(audio|video)\//.test(m)) return m;
  return byExt[ext] || "audio/webm";
}

// The same rule as the page's wmRecExt(mime, name): a file name's own extension first, else from the type.
function extFor(rec: any): string {
  const n = String(rec.file_name || "").match(/\.([a-z0-9]{2,5})$/i);
  if (n) return n[1].toLowerCase();
  const m = String(rec.mime || "");
  return /mp4|m4a|aac/.test(m) ? "m4a" : /ogg/.test(m) ? "ogg" : /mpeg|mp3/.test(m) ? "mp3" : /wav/.test(m) ? "wav" : "webm";
}

async function joinParts(rec: any, p0 = 1, p1 = 0): Promise<{ bytes: Uint8Array; ext: string }> {
  const bucket = Deno.env.get("S3_BUCKET"), region = Deno.env.get("S3_REGION");
  const ak = Deno.env.get("AWS_ACCESS_KEY_ID"), sk = Deno.env.get("AWS_SECRET_ACCESS_KEY");
  if (!bucket || !region || !ak || !sk) throw new Error("S3 secrets are not set");
  const aws = new AwsClient({ accessKeyId: ak, secretAccessKey: sk, region, service: "s3" });
  // The uploader (jaine-s3-uploader) may not list the bucket, so the parts are fetched by number:
  // 1..parts, with the extension worked out exactly as the page did (wmRecExt in 15-weekly-status.js).
  const ext = extFor(rec);
  const n = Number(rec.parts) || 0;
  if (!n) throw new Error("no parts of this recording reached the server");
  const last = p1 > 0 ? Math.min(p1, n) : n;   // a session's file: its own parts only (2 Dec)
  if (last < p0) throw new Error("no parts of this session reached the server");
  const keys = Array.from({ length: last - p0 + 1 }, (_, i) => `${rec.s3_prefix}part-${String(p0 + i).padStart(5, "0")}.${ext}`);
  const chunks: Uint8Array[] = []; let total = 0;
  for (const k of keys) {
    const r = await aws.fetch(`https://${bucket}.s3.${region}.amazonaws.com/${k.split("/").map(encodeURIComponent).join("/")}`);
    if (!r.ok) throw new Error(`could not read ${k.split("/").pop()} (S3 ${r.status})`);
    const b = new Uint8Array(await r.arrayBuffer());
    total += b.byteLength;
    if (total > MAX_BYTES) throw new Error("the recording is over 150 MB - upload a smaller copy (sound only)");
    chunks.push(b);
  }
  const out = new Uint8Array(total); let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.byteLength; }
  return { bytes: out, ext };
}

async function geminiUpload(bytes: Uint8Array, mime: string, name: string) {
  const start = await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files", {
    method: "POST",
    headers: { "x-goog-api-key": GKEY, "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(bytes.byteLength), "X-Goog-Upload-Header-Content-Type": mime,
      "Content-Type": "application/json" },
    body: JSON.stringify({ file: { display_name: name } }),
  });
  if (!start.ok) throw new Error(`Gemini upload start ${start.status}: ${(await start.text()).slice(0, 200)}`);
  const url = start.headers.get("x-goog-upload-url");
  if (!url) throw new Error("Gemini gave no upload link");
  const put = await fetch(url, { method: "POST",
    headers: { "Content-Length": String(bytes.byteLength), "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" },
    body: bytes });
  if (!put.ok) throw new Error(`Gemini upload ${put.status}: ${(await put.text()).slice(0, 200)}`);
  const info = await put.json().catch(() => ({}));
  const uri = info?.file?.uri, fname = info?.file?.name;
  if (!uri) throw new Error("Gemini returned no file");
  let state = info?.file?.state || "PROCESSING";
  for (let i = 0; i < 60 && state === "PROCESSING"; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const st = await fetch(`https://generativelanguage.googleapis.com/v1beta/${fname}`, { headers: { "x-goog-api-key": GKEY } });
    state = (await st.json().catch(() => ({})))?.state || state;
  }
  if (state !== "ACTIVE") throw new Error(`Gemini could not read the file (state ${state})`);
  return { uri, name: fname as string };
}

// The meeting, its people and the words used in it - the start of every prompt (audio = Gemini hears the sound).
function context(rec: any, audio: boolean): string {
  const d = new Date(String(rec.meeting_date) + "T00:00:00Z");
  const day = d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const staff = (rec.staff || []).map((p: any) => `- ${p.name}${p.dept ? " (" + p.dept + (p.title ? ", " + p.title : "") + ")" : ""}`).join("\n");
  const att = (rec.attendees || []).join(", ") || "not recorded";
  return `This is the ${audio ? "sound" : "transcript"} of a "${rec.kind || "team"}" meeting of the Jain Group (a real estate developer in Kolkata),
held in a room on ${day}${rec.start_time ? " at " + String(rec.start_time).slice(0, 5) : ""}. People speak English, Hindi and Bengali,
often mixed in one sentence. Words you will hear: JainE / JAIN-E (the company's own software), FarVision (a software; never
"Fire Vision"), CRM, RERA, site, flat, booking, possession, Dream Gurukul, Dream Pailan, Jain Group.

People marked present in JainE (they may not all speak, and others may speak): ${att}
Everyone in the company - ONLY to spell correctly a name that is actually said aloud, and to fill "person" on a task.
Never use this list to guess who is speaking:
${staff}`;
}

const WHO = `WHO IS SPEAKING. You cannot know who a voice belongs to, so do not guess. Label every turn "Speaker 1:", "Speaker 2:"...
(the same number for the same voice all the way through, numbered in the order they first speak). Use a person's name
instead ONLY when the recording itself proves it: that speaker says their own name ("Pallabi Deb here"), or is called
by name and answers in the very next turn. The name must be one you heard in the recording, never one taken from the
lists above. When in doubt, keep "Speaker N".`;

// What was said - Gemini, from the sound.
const TX_FIELDS = `  "languages": "the languages spoken, e.g. English, Hindi",
  "transcript": "everything said, in order, one line per turn. Each line starts with the time the turn begins, counted from the start of this recording, in square brackets ('[0:05]', '[12:40]', '[1:02:13]'), then its label and a colon ('[12:40] Speaker 1: ...', or a proven name as above). A turn longer than about a minute is split into lines of up to a minute, each with its own time. Write each turn in the language it was spoken (Hindi in Devanagari, Bengali in Bengali script). Leave out only silence and noise.",
  "transcript_en": "the same transcript in English, turn by turn, with exactly the same times and labels on the same lines. If everything was in English, repeat it."`;

// What it means - ChatGPT, from the transcript text.
const AN_FIELDS = `  "summary": "ONE string (not a list): 5 to 10 short lines in plain English separated by new lines, each starting with '- ': what was discussed and agreed.",
  "decisions": ["each decision taken, one short English sentence"],
  "tasks": [{"title": "what is to be done, a short English imperative ('Send the revised price sheet to sales')",
             "person": "who will do it - EXACTLY a name from the company list above, or '' when no one is named or the name is not in the list",
             "person_said": "the name as it was said, or ''",
             "due": "the deadline as a date YYYY-MM-DD worked out from the meeting date (e.g. 'by Friday' = the coming Friday), or ''",
             "due_said": "the deadline as said ('by Friday', 'next week'), or ''",
             "list": "target (to be done by the next meeting), trying (something the team will try) or future (later)",
             "quote": "the few words where it was given, as spoken, under 20 words"}],
  "todos": [{"text": "an idea to try or work for later that no one was given, short English", "list": "trying or future"}],
  "notes": [{"text": "an obstacle in the way, or an opportunity, short English", "kind": "obstacle or opportunity"}]`;
const AN_RULES = `Only list what was really said. A task needs something to be done; a person only when one was named or clearly answered
"I will do it" - a "Speaker N" label is not a name. When a day or time is said ("on Monday", "by Friday", "next week"),
work out its date from the meeting date above and put it in "due"; when none is said, leave "due" empty - never invent one. If the transcript is empty, return empty strings and empty lists.`;

// Gemini's prompt: only what was said (the English copy left out of a long recording - see LONG_SECS).
function prompt(rec: any, long = false): string {
  const fields = long ? TX_FIELDS.replace(/,\n\s*"transcript_en": "[^\n]*/, "") : TX_FIELDS;
  return `${context(rec, true)}

${WHO}

Reply with ONE JSON object, nothing else:
{
${fields}
}
Write down only what was said. If the sound has no speech, return empty strings.`;
}

// The analysis prompt, for a transcript already written (ChatGPT, or Gemini when ChatGPT cannot).
function analysisPrompt(rec: any): string {
  return `${context(rec, false)}

Each transcript line starts with its time in the recording in square brackets and the speaker's label ("Speaker 1",
or a name the recording itself proved). Lines may be in English, Hindi (Devanagari) or Bengali (Bengali script).

Reply with ONE JSON object, nothing else:
{
${AN_FIELDS}
}
${AN_RULES}`;
}

function clean(s: unknown, n = 400): string { return String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n); }
function shape(o: any) {
  return {
    languages: clean(o?.languages, 120),
    transcript: String(o?.transcript ?? "").trim(),
    transcript_en: String(o?.transcript_en ?? "").trim(),
    // ChatGPT may send the summary as a list of lines
    summary: (Array.isArray(o?.summary) ? o.summary.map((x: unknown) => { const t = clean(x); return t && !t.startsWith("- ") ? "- " + t : t; }).filter(Boolean).join("\n") : String(o?.summary ?? "")).trim().slice(0, 4000),
    decisions: (Array.isArray(o?.decisions) ? o.decisions : []).map((x: unknown) => clean(x)).filter(Boolean).slice(0, 40),
    tasks: (Array.isArray(o?.tasks) ? o.tasks : []).map((t: any) => ({
      title: clean(t?.title, 300), person: clean(t?.person, 120), person_said: clean(t?.person_said, 120),
      due: /^\d{4}-\d{2}-\d{2}$/.test(String(t?.due || "")) ? String(t.due) : "", due_said: clean(t?.due_said, 80),
      list: ["target", "trying", "future"].includes(String(t?.list)) ? String(t.list) : "target", quote: clean(t?.quote, 200),
    })).filter((t: any) => t.title).slice(0, 80),
    todos: (Array.isArray(o?.todos) ? o.todos : []).map((t: any) => ({ text: clean(t?.text, 300), list: t?.list === "future" ? "future" : "trying" }))
      .filter((t: any) => t.text).slice(0, 40),
    notes: (Array.isArray(o?.notes) ? o.notes : []).map((t: any) => ({ text: clean(t?.text, 300), kind: t?.kind === "opportunity" ? "opportunity" : "obstacle" }))
      .filter((t: any) => t.text).slice(0, 40),
  };
}

// A text-only Gemini reply (no sound): its JSON, shaped.
async function geminiText(text: string) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text }] }],
      generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 65536 },
    }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${String(body?.error?.message || "").slice(0, 200)}`);
  const cand = body?.candidates?.[0];
  const out = (cand?.content?.parts || []).map((p: any) => p?.text || "").join("");
  if (!out) throw new Error(`Gemini returned nothing (${cand?.finishReason || "no reason given"})`);
  return shape(JSON.parse(out));
}

// The English copy of a transcript already written (Gemini, text only).
async function englishCopy(rec: any, transcript: string) {
  const head = `${context(rec, false)}\nKeep the times in square brackets and the speaker labels exactly as they are in the transcript.`;
  const ask = `Reply with ONE JSON object, nothing else: {"transcript_en": "the transcript in English, one line for each line above, with exactly the same [time] and label at the start of the same lines"}`;
  return (await geminiText(`${head}\n\nTRANSCRIPT:\n${transcript}\n\n${ask}`)).transcript_en;
}

// The summary, decisions, tasks, to-dos and obstacles / opportunities - by ChatGPT from the transcript text.
async function chatgptAnalysis(rec: any, transcript: string) {
  if (!OKEY) throw new Error("CHATGPT_API_KEY is not set");
  const reasoning = /^(o\d|gpt-5)/i.test(GPT);
  const r = await fetch(`${OURL}/chat/completions`, {
    method: "POST", signal: AbortSignal.timeout(180000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${OKEY}` },
    body: JSON.stringify({
      model: GPT,
      messages: [{ role: "system", content: analysisPrompt(rec) }, { role: "user", content: `TRANSCRIPT:\n${transcript}` }],
      response_format: { type: "json_object" },
      ...(reasoning ? { max_completion_tokens: 32000 } : { temperature: 0, max_tokens: 16000 }),
    }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`ChatGPT ${r.status}: ${String(body?.error?.message || "").slice(0, 200)}`);
  const ch = body?.choices?.[0];
  const out = String(ch?.message?.content || "").trim();
  if (!out || ch?.finish_reason === "length") throw new Error(`ChatGPT gave no full reply (${ch?.finish_reason || "nothing"})`);
  return shape(JSON.parse(out));
}

// ChatGPT first; Gemini (text only) when ChatGPT cannot, so a meeting is never left without suggestions.
async function analyse(rec: any, transcript: string): Promise<{ a: ReturnType<typeof shape>; by: string }> {
  try { return { a: await chatgptAnalysis(rec, transcript), by: GPT }; }
  catch (e) {
    console.error(`[meeting-transcribe] recording ${rec.id}: ChatGPT analysis failed, Gemini writes it: ${String((e as any)?.message || e)}`);
    return { a: await geminiText(`${analysisPrompt(rec)}\n\nTRANSCRIPT:\n${transcript}`), by: `${MODEL} (ChatGPT failed)` };
  }
}

// 1 Dec 2026: a recording longer than this is transcribed without the English copy, which is written in a
// later run of its own (ops_rec_en_queue / ops_rec_claim_en / ops_rec_set_en): one run has a few minutes, and
// a 74-minute meeting with times on every line plus a full English copy did not fit.
const LONG_SECS = 25 * 60;
const englishOnly = (langs: string) => /^\s*english\s*$/i.test(langs || "");

// Gemini hears one sound file (the whole recording, or one session's file) and writes down what was said.
async function hear(rec: any, p0: number, p1: number, long: boolean, part = "") {
  if (!GKEY) throw new Error("GEMINI_API_KEY is not set");
  const { bytes, ext } = await joinParts(rec, p0, p1);
  const mime = mimeFor(rec, ext);
  const up = await geminiUpload(bytes, mime, `meeting-${rec.meeting_id}-rec-${rec.id}${part ? "-" + part : ""}.${ext}`);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ file_data: { mime_type: mime, file_uri: up.uri } }, { text: prompt(rec, long) }] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 65536 },
      }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Gemini ${r.status}: ${String(body?.error?.message || "").slice(0, 200)}`);
    const cand = body?.candidates?.[0];
    const text = (cand?.content?.parts || []).map((p: any) => p?.text || "").join("");
    if (!text) throw new Error(`Gemini returned nothing (${cand?.finishReason || body?.promptFeedback?.blockReason || "no reason given"})`);
    try { return shape(JSON.parse(text)); } catch (_) {
      throw new Error(cand?.finishReason === "MAX_TOKENS" ? "the meeting is too long for one reply - upload it in shorter pieces" : "Gemini's reply was not readable");
    }
  } finally {
    // the sound is not left with Google once it is read
    fetch(`https://generativelanguage.googleapis.com/v1beta/${up.name}`, { method: "DELETE", headers: { "x-goog-api-key": GKEY } }).catch(() => {});
  }
}

// The summary and suggestions by ChatGPT, and the English copy when it can be written in this run.
async function finish(rec: any, s: any, long: boolean) {
  let by = MODEL;
  if (s.transcript) {
    try {
      const { a, by: who } = await analyse(rec, s.transcript);
      Object.assign(s, { summary: a.summary, decisions: a.decisions, tasks: a.tasks, todos: a.todos, notes: a.notes });
      by = `${MODEL} + ${who}`;
    } catch (e) { console.error(`[meeting-transcribe] recording ${rec.id}: suggestions failed: ${String((e as any)?.message || e)}`); }
  }
  if (long) s.transcript_en = s.transcript_en || "";   // else written in a run of its own (work -> ops_rec_en_queue)
  else if (s.transcript && !s.transcript_en && !englishOnly(s.languages)) {
    try { s.transcript_en = await englishCopy(rec, s.transcript); }
    catch (e) { console.error(`[meeting-transcribe] recording ${rec.id}: English copy failed: ${String((e as any)?.message || e)}`); }
  }
  return { ...s, by };
}

async function transcribe(rec: any) {
  // an uploaded file's length may be unknown (0): then its size decides (about 25 minutes of a phone recording)
  const long = Number(rec.duration_seconds) > LONG_SECS || (!Number(rec.duration_seconds) && Number(rec.bytes) > 15e6);
  const s: any = await hear(rec, 1, 0, long);
  if (long) s.transcript_en = "";
  return await finish(rec, s, long);
}

/* 2 Dec 2026: sessions as they really happened. A recording made in the meeting starts a new sound file each
   time the agenda moves on and keeps where each begins (segs: {k, part, s}). Each session is then written from
   its own file - one session per run, kept in seg_tx (ops_rec_seg_save) - with its times moved on by the
   moment it began (and never past its end), so every line is in the session it was said in. When the last one
   is written they are put together and ChatGPT writes the analysis of the whole meeting. */
function sessions(rec: any) {
  const g = Array.isArray(rec.segs) ? rec.segs : [], n = Number(rec.parts) || 0, dur = Number(rec.duration_seconds) || 0;
  if (g.length < 2) return null;
  const out = g.map((x: any, i: number) => ({ i, k: String(x?.k || ""), s: i ? Number(x?.s) || 0 : 0, p0: Number(x?.part) || 1,
    p1: i + 1 < g.length ? (Number(g[i + 1]?.part) || 1) - 1 : n, e: 0 }));
  out.forEach((x: any, i: number) => { x.e = i + 1 < out.length ? out[i + 1].s : Math.max(dur, x.s); });
  return out.filter((x: any) => x.p1 >= x.p0);   // a session nothing reached the server in
}
const clock = (t: number) => { t = Math.max(0, Math.round(t)); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`; };
// "[2:05] ..." in a session's own file -> its time in the whole recording; never past the session's end.
function shiftTimes(text: string, from: number, len: number) {
  return String(text || "").split("\n").map((l) => l.replace(/^(\s*)\[(?:(\d{1,2}):)?(\d{1,3}):(\d{2})\]/, (_m, sp, h, mm, ss) => {
    let t = Number(h || 0) * 3600 + Number(mm) * 60 + Number(ss);
    if (len > 0) t = Math.min(t, Math.max(0, Math.floor(len) - 1));
    return `${sp}[${clock(from + t)}]`;
  })).join("\n");
}
async function bySession(rec: any, segs: any[]) {
  const done: any[] = Array.isArray(rec.seg_tx) ? rec.seg_tx : [];
  const left = segs.filter((x) => !done.some((d) => d?.i === x.i));
  let all = done;
  if (left.length) {
    const x = left[0], len = x.e - x.s, long = len > LONG_SECS;
    const h: any = await hear(rec, x.p0, x.p1, long, `s${x.i + 1}`);
    const tx = { i: x.i, k: x.k, languages: h.languages, transcript: shiftTimes(h.transcript, x.s, len),
                 transcript_en: long ? "" : shiftTimes(h.transcript_en, x.s, len) };
    if (left.length > 1) {   // more to write: keep this one, the next run takes the next session
      await rpc("ops_rec_seg_save", { p_id: rec.id, p_tx: tx });
      console.log(`[meeting-transcribe] recording ${rec.id}: session ${x.i + 1} of ${segs.length} written`);
      return null;
    }
    all = [...done, tx];
  }
  all = all.slice().sort((a, b) => a.i - b.i);
  const said = all.filter((t) => String(t.transcript || "").trim());
  const langs = [...new Set(said.flatMap((t) => String(t.languages || "").split(/\s*,\s*/)).filter(Boolean))].join(", ");
  const en = said.every((t) => String(t.transcript_en || "").trim() || englishOnly(t.languages))
    ? said.map((t) => String(t.transcript_en || "").trim() || String(t.transcript).trim()).join("\n") : "";
  const s: any = shape({ languages: langs, transcript: said.map((t) => String(t.transcript).trim()).join("\n"), transcript_en: en });
  // the English copy, when a session's is missing, is written in a run of its own (from the whole text)
  return await finish(rec, s, true);
}
// The next session is written at once rather than at the next two-minute round.
async function pokeSelf() {
  try {
    const r = await fetch(`${SB}/rest/v1/job_secrets?name=eq.meeting_transcribe&select=value`, { headers: { ...H, "Accept-Profile": "acc" } });
    const v = (await r.json().catch(() => []))?.[0]?.value;
    if (v) await fetch(`${SB}/functions/v1/meeting-transcribe`, { method: "POST", headers: { "Content-Type": "application/json", "x-job-secret": v }, body: "{}" });
  } catch (_) { /* the cron round takes it */ }
}

// A run with no recording to transcribe writes the English copy of one that is waiting for it.
async function workEnglish() {
  const rec = await rpc("ops_rec_claim_en", {});
  if (!rec || !rec.id) return { idle: true };
  const job = async () => {
    let en: string | null = null;
    try { en = (await englishCopy(rec, String(rec.transcript || ""))) || null; }
    catch (e) { console.error(`[meeting-transcribe] recording ${rec.id} English copy (try ${rec.attempt}): ${String((e as any)?.message || e)}`); }
    try { await rpc("ops_rec_set_en", { p_id: rec.id, p_en: en }); } catch (e2) { console.error(String(e2)); }
    if (en) console.log(`[meeting-transcribe] recording ${rec.id}: English copy written`);
  };
  const wu = (globalThis as any).EdgeRuntime?.waitUntil;
  if (wu) { (globalThis as any).EdgeRuntime.waitUntil(job()); return { english: rec.id, background: true }; }
  await job();
  return { english: rec.id };
}

async function work() {
  const rec = await rpc("ops_rec_claim", {});
  if (!rec || !rec.id) return await workEnglish();
  const job = async () => {
    try {
      const segs = rec.source === "recorded" ? sessions(rec) : null;
      const s = segs ? await bySession(rec, segs) : await transcribe(rec);
      if (!s) { await pokeSelf(); return; }   // a session written; the next run takes the next one
      const { transcript, transcript_en, summary, by, ...sugg } = s;
      await rpc("ops_rec_done", { p_id: rec.id, p_transcript: transcript, p_transcript_en: transcript_en, p_summary: summary,
        p_suggestions: sugg, p_model: by, p_error: null });
      // the English copy, when it is still missing, comes in a later run
      await rpc("ops_rec_en_queue", { p_id: rec.id, p_need: !!(transcript && !transcript_en && !englishOnly(s.languages)) });
      console.log(`[meeting-transcribe] recording ${rec.id}: ready, ${sugg.tasks.length} tasks`);
    } catch (e) {
      const msg = String((e as any)?.message || e);
      console.error(`[meeting-transcribe] recording ${rec.id} (try ${rec.attempt}): ${msg}`);
      try { await rpc("ops_rec_done", { p_id: rec.id, p_transcript: null, p_transcript_en: null, p_summary: null,
        p_suggestions: null, p_model: MODEL, p_error: msg }); } catch (e2) { console.error(String(e2)); }
    }
  };
  const wu = (globalThis as any).EdgeRuntime?.waitUntil;
  if (wu) { (globalThis as any).EdgeRuntime.waitUntil(job()); return { started: rec.id, background: true }; }
  await job();
  return { done: rec.id };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);
  let ok = false;
  const secret = req.headers.get("x-job-secret") || "";
  if (secret) {
    const r = await fetch(`${SB}/rest/v1/job_secrets?name=eq.meeting_transcribe&select=value`, { headers: { ...H, "Accept-Profile": "acc" } });
    const rows = await r.json().catch(() => []);
    ok = Array.isArray(rows) && rows[0]?.value === secret;
  }
  if (!ok) {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (token && token !== ANON) {
      const who = await fetch(`${SB}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: ANON || SRV } });
      ok = who.ok;
    }
  }
  if (!ok) return j({ error: "unauthorized" }, 401);
  try { return j({ ok: true, ...(await work()) }); }
  catch (e) { return j({ error: String((e as any)?.message || e) }, 500); }
});
