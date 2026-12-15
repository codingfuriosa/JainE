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
// (3 Dec 2026: with the job secret only, { reanalyse: id } returns ChatGPT's analysis of a kept transcript,
// saving nothing; and every suggestion now carries "at", the time of the line it came from, and a quote.)
// The work runs in the background (EdgeRuntime.waitUntil) and the call answers at once. A run that is
// cut off leaves the row 'transcribing'; ops_rec_claim takes it again after 15 minutes, three tries in all.
//
// Deployed with JWT verification OFF (--no-verify-jwt): the cron call carries the secret, not a user token;
// a user's token is checked here against /auth/v1/user.
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";

// 15 Dec: a meeting is people at work talking - Gemini's safety filter blocked a 42-minute Systems session
// ("returned nothing (SAFETY)") three times, so the filter is switched off for these calls.
const SAFETY_OFF = ["HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT", "HARM_CATEGORY_CIVIC_INTEGRITY"]
  .map((category) => ({ category, threshold: "OFF" }));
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

/* 3 Dec 2026: which letters. Gemini wrote Hindi in Bengali letters ("ঠিক হে", "কাহা পর") in these Kolkata meetings,
   which the owner could not read or search. The script follows the LANGUAGE of each sentence, never the city. */
const SCRIPT_SHORT = "write every language in its own letters: Hindi ONLY in Devanagari (ठीक है, कहाँ पर, हम लोग), Bengali ONLY in Bengali script (ঠিক আছে, আমরা), English and English words in English letters (video, shoot, CRM). Never write Hindi in Bengali letters, even when the speaker is Bengali or the sentence mixes languages; switch letters mid-sentence when the language switches.";
const SCRIPT_RULE = `LETTERS. Decide the letters by the language of each sentence or phrase, not by the city or the speaker:
- Hindi in Devanagari only: "ठीक है", "कहाँ पर क्या opportunity है", "हम लोग discuss करते हैं". WRONG: "ঠিক হে", "কাহা পর", "হাম লোগ".
- Bengali in Bengali script only: "ঠিক আছে", "আমরা করছি".
- English words in English letters: "video", "shoot", "CRM", "opportunity".
A sentence that mixes Hindi and Bengali switches letters where the language switches.`;

const WHO = `WHO IS SPEAKING. You cannot know who a voice belongs to, so do not guess. Label every turn "Speaker 1:", "Speaker 2:"...
(the same number for the same voice all the way through, numbered in the order they first speak). Use a person's name
instead ONLY when the recording itself proves it: that speaker says their own name ("Pallabi Deb here"), or is called
by name and answers in the very next turn. The name must be one you heard in the recording, never one taken from the
lists above. When in doubt, keep "Speaker N".

${SCRIPT_RULE}`;

// What was said - Gemini, from the sound.
const TX_FIELDS = `  "languages": "the languages spoken, e.g. English, Hindi",
  "transcript": "everything said, in order, one line per turn. Each line starts with the time the turn begins, counted from the start of this recording, in square brackets ('[0:05]', '[12:40]', '[1:02:13]'), then its label and a colon ('[12:40] Speaker 1: ...', or a proven name as above). A turn longer than about a minute is split into lines of up to a minute, each with its own time. Write each turn in the language it was spoken, and ${SCRIPT_SHORT} Leave out only silence and noise.",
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
             "quote": "the few words where it was given, as spoken, under 20 words",
             "quote_en": "the same words in English (the page shows a task's quote in English)",
             "at": "the time in square brackets at the start of the transcript line where it was given, without the brackets ('12:40')"}],
  "todos": [{"text": "an idea to try or work for later that no one was given, short English", "list": "trying or future",
             "quote": "the few words where it came up, as spoken, under 20 words", "at": "the time of that transcript line ('12:40')"}],
  "notes": [{"text": "an obstacle in the way, or an opportunity, short English", "kind": "obstacle or opportunity",
             "quote": "the few words where it came up, as spoken, under 20 words", "at": "the time of that transcript line ('12:40')"}]`;
/* 3 Dec 2026: the owner found nonsense in the suggestions - a task pinned on "hmm" at 15:02, work said TO Shreyansh given
   to Manash (who was only to brief him), a question line as the place a task was given, the same work listed twice.
   These rules say how to pick the person and the line, and what is not an item at all. */
const AN_RULES = `Only list what was really said. A task needs something to be done; a person only when one was named or clearly answered
"I will do it" - a "Speaker N" label is not a name. When a day or time is said ("on Monday", "by Friday", "next week"),
work out its date from the meeting date above and put it in "due"; when none is said, leave "due" empty - never invent one. If the transcript is empty, return empty strings and empty lists.
WHO DOES IT ("person"). The person is the one the work was GIVEN to: the one addressed by name when it was said
("Shreyansh, you have to do this with ..."), the one who answered "I will do it", or the one who was asked "what are your
to-dos, Riya?" and then listed them. A name only MENTIONED in the line is not the doer: in "Shreyansh, do this; Manas da will
brief you" the doer is Shreyansh, not Manas. Names are said short or as nicknames ("Manas da", "Shreyansh") - put the matching
full name from the company list in "person" (match by sound: Shreyansh = Sriyans), and the name as said in "person_said".
When two people share it, name the one it was given to and say the other in the title ("... with Manas").
WHICH LINE ("at" and "quote"). The line where the work itself was given or promised - the line that says WHAT is to be done
or WHO will do it. Never a reply or filler ("hmm", "ok", "yes", "ঠিক আছে", "हाँ"), never a question ("which one?", "is this
for both of you?"), never a line that is only about something else. When it was given over a few lines, take the first line
that says what is to be done; the quote must be words from that same line.
WHAT IS NOT AN ITEM. Acknowledgements, questions, jokes, chit-chat, calling someone into the room, examples of other
companies' ads told as inspiration, and anything that only describes what someone did in the past. The same piece of work
once only - not as two tasks, and not as both a task and a to-do; an obstacle or opportunity may still be a note.`;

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
// 3 Dec: where a suggestion was said - a transcript line's time, "12:40" or "1:02:13"; "" when not given.
function atOf(s: unknown): string { const x = String(s ?? "").trim().replace(/^\[|\]$/g, ""); return /^(\d{1,2}:)?\d{1,3}:\d{2}$/.test(x) ? x : ""; }
// 3 Dec: which AI found a suggestion when both analysed the meeting - "both", "gemini" or "chatgpt".
function byOf(s: unknown): string | undefined { const x = String(s ?? ""); return ["both", "gemini", "chatgpt"].includes(x) ? x : undefined; }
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
      list: ["target", "trying", "future"].includes(String(t?.list)) ? String(t.list) : "target", quote: clean(t?.quote, 200), quote_en: clean(t?.quote_en, 300), at: atOf(t?.at), by: byOf(t?.by),
    })).filter((t: any) => t.title).slice(0, 120),
    todos: (Array.isArray(o?.todos) ? o.todos : []).map((t: any) => ({ text: clean(t?.text, 300), list: t?.list === "future" ? "future" : "trying",
      quote: clean(t?.quote, 200), at: atOf(t?.at), by: byOf(t?.by) })).filter((t: any) => t.text).slice(0, 80),
    notes: (Array.isArray(o?.notes) ? o.notes : []).map((t: any) => ({ text: clean(t?.text, 300), kind: t?.kind === "opportunity" ? "opportunity" : "obstacle",
      quote: clean(t?.quote, 200), at: atOf(t?.at), by: byOf(t?.by) })).filter((t: any) => t.text).slice(0, 80),
  };
}

// A text-only Gemini reply (no sound): its JSON as it came (geminiRaw), or shaped (geminiText).
async function geminiText(text: string) { return shape(await geminiRaw(text)); }
async function geminiRaw(text: string): Promise<any> {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text }] }],
      safetySettings: SAFETY_OFF,
      generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 65536 },
    }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${String(body?.error?.message || "").slice(0, 200)}`);
  const cand = body?.candidates?.[0];
  const out = (cand?.content?.parts || []).map((p: any) => p?.text || "").join("");
  if (!out) throw new Error(`Gemini returned nothing (${cand?.finishReason || "no reason given"})`);
  return JSON.parse(out);
}

// 3 Dec: put a kept transcript's Hindi into Devanagari, 60 lines at a time, 5 at once. A block whose answer does
// not keep the same number of lines with the same "[time] label:" starts is left as it was.
async function rescript(t: string, from = 0, to = Infinity) {
  const lines = t.split("\n"), N = 60, blocks: string[][] = [];
  for (let i = 0; i < lines.length; i += N) blocks.push(lines.slice(i, i + N));
  const head = (l: string) => (l.match(/^\[[^\]]*\]\s*[^:]{0,60}:/) || [""])[0];
  const ask = (b: string[]) => `Below are lines of a meeting transcript in English, Hindi and Bengali. Some Hindi was wrongly written in
Bengali letters. Rewrite each line so that every language is in its own letters:
${SCRIPT_RULE}
Change ONLY the letters: do not translate, correct, shorten, add or drop any word. Keep the "[time] label:" at the start of
each line exactly as it is. A line that is already right is returned unchanged.
Reply with ONE JSON object, nothing else: {"lines": [${b.length} strings, one for each line below, in the same order]}

LINES:
${JSON.stringify(b)}`;
  let fixed = 0, kept = 0;
  const errors: string[] = [];
  const out: string[][] = new Array(blocks.length);
  // 3 Dec: only blocks from..to-1 are rewritten (the rest kept as they are), so a long meeting goes in a few calls
  const lo = Math.max(0, from), hi = Math.min(blocks.length, to);
  for (let i = 0; i < blocks.length; i++) if (i < lo || i >= hi) out[i] = blocks[i];
  for (let i = lo; i < hi; i += 5) {
    await Promise.all(blocks.slice(i, Math.min(i + 5, hi)).map(async (b, k) => {
      const at = i + k;
      try {
        const r = await geminiRaw(ask(b));
        const L = Array.isArray(r?.lines) ? r.lines.map((x: any) => String(x ?? "")) : [];
        if (L.length === b.length && L.every((x: string, n: number) => head(x) === head(b[n]))) { out[at] = L; fixed++; return; }
        const bad = L.findIndex((x: string, n: number) => head(x) !== head(b[n]));
        errors.push(`block ${at + 1}: ${L.length} lines back for ${b.length}${bad >= 0 ? ", line " + (bad + 1) + " start changed: " + JSON.stringify(head(L[bad])) + " for " + JSON.stringify(head(b[bad])) : ""}`);
      } catch (e) { errors.push(`block ${at + 1}: ${String((e as any)?.message || e).slice(0, 150)}`); }
      out[at] = b; kept++;
    }));
  }
  return { transcript: out.flat().join("\n"), blocks: blocks.length, fixed, kept, errors };
}

// The English copy of a transcript already written (Gemini, text only).
async function englishCopy(rec: any, transcript: string) {
  const head = `${context(rec, false)}\nKeep the times in square brackets and the speaker labels exactly as they are in the transcript.`;
  const ask = `Reply with ONE JSON object, nothing else: {"transcript_en": "the transcript in English, one line for each line above, with exactly the same [time] and label at the start of the same lines"}`;
  return (await geminiText(`${head}\n\nTRANSCRIPT:\n${transcript}\n\n${ask}`)).transcript_en;
}

// ChatGPT, one JSON reply.
async function chatgptJson(system: string, user: string, ms = 180000) {
  if (!OKEY) throw new Error("CHATGPT_API_KEY is not set");
  const reasoning = /^(o\d|gpt-5)/i.test(GPT);
  const r = await fetch(`${OURL}/chat/completions`, {
    method: "POST", signal: AbortSignal.timeout(ms),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${OKEY}` },
    body: JSON.stringify({
      model: GPT,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      response_format: { type: "json_object" },
      ...(reasoning ? { max_completion_tokens: 32000 } : { temperature: 0, max_tokens: 16000 }),
    }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`ChatGPT ${r.status}: ${String(body?.error?.message || "").slice(0, 200)}`);
  const ch = body?.choices?.[0];
  const out = String(ch?.message?.content || "").trim();
  if (!out || ch?.finish_reason === "length") throw new Error(`ChatGPT gave no full reply (${ch?.finish_reason || "nothing"})`);
  return JSON.parse(out);
}
// The summary, decisions, tasks, to-dos and obstacles / opportunities - by ChatGPT from the transcript text.
async function chatgptAnalysis(rec: any, transcript: string) {
  return shape(await chatgptJson(analysisPrompt(rec), `TRANSCRIPT:\n${transcript}`));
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
        safetySettings: SAFETY_OFF,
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

/* 3 Dec 2026: both AIs (the owner: "nothing shall be missed or dropped"). After Gemini's transcript is saved
   (and ChatGPT's first suggestions, kept only as a fall-back), the recording is queued (ops_rec_an_queue) for:
     hearing   - ChatGPT hears the same sound itself (OpenAI speech-to-text, gpt-4o-transcribe). whisper-1 was tried
                 first and gave junk on these mixed Bengali/Hindi/English meetings (one number "heard" for half an
                 hour), and speech models drift on long sound - so the sound is cut into pieces of about 3 minutes
                 (a WebM at its clusters, each piece given the file's header; an MP3 anywhere), heard 4 at a time,
                 each piece's text starting with its time in the meeting. A piece whose text only repeats itself is
                 left out (noted). A recording kept in sessions is heard file by file, as Gemini's is.
     analysing - Gemini and ChatGPT each write the analysis from BOTH transcripts, at the same time; ChatGPT then
                 puts the two together (the same piece of work once, with every detail of both), and every item
                 either found is checked to be in the result - any that is not is added back as it was. Each
                 suggestion says who found it (both / gemini / chatgpt). */
const HEAR_MODEL = Deno.env.get("MEETING_HEAR_MODEL") || "gpt-4o-transcribe";
const HEAR_MAX = 24 * 1024 * 1024;
const HEAR_PIECE = 180;   // seconds of sound per piece

// WebM (what the page records): the header is everything before the first Cluster; each Cluster starts with
// its ID 1F 43 B6 75, a size, then its Timecode (E7, milliseconds at the default timescale).
function readVint(b: Uint8Array, o: number): { len: number; val: number } | null {
  const f = b[o]; if (f === undefined || f === 0) return null;
  let len = 1; while (len <= 8 && !(f & (0x80 >> (len - 1)))) len++;
  if (len > 8 || o + len > b.length) return null;
  let v = f & (0xff >> len); for (let i = 1; i < len; i++) v = v * 256 + b[o + i];
  return { len, val: v };
}
function webmClusters(b: Uint8Array): { at: number; ms: number }[] {
  const out: { at: number; ms: number }[] = [];
  for (let i = 0; i + 8 < b.length; i++) {
    if (b[i] !== 0x1f || b[i + 1] !== 0x43 || b[i + 2] !== 0xb6 || b[i + 3] !== 0x75) continue;
    const sz = readVint(b, i + 4); if (!sz) continue;
    const t = i + 4 + sz.len; if (b[t] !== 0xe7) continue;          // a real Cluster has its Timecode first
    const tl = readVint(b, t + 1); if (!tl || tl.val < 1 || tl.val > 8) continue;
    let ms = 0; for (let k = 0; k < tl.val; k++) ms = ms * 256 + b[t + 1 + tl.len + k];
    out.push({ at: i, ms });
  }
  return out;
}
const isWebm = (b: Uint8Array) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;

// The sound in pieces of about HEAR_PIECE seconds: { bytes, from (seconds into this file) }.
function pieces(bytes: Uint8Array, ext: string, len: number, head: Uint8Array | null): { bytes: Uint8Array; from: number }[] {
  if (ext === "webm" || isWebm(bytes)) {
    const cl = webmClusters(bytes);
    const hd = isWebm(bytes) && cl.length ? bytes.subarray(0, cl[0].at) : head;
    if (!cl.length || !hd) return [{ bytes, from: 0 }];
    const t0 = cl[0].ms, out: { bytes: Uint8Array; from: number }[] = [];
    let s = 0;
    for (let i = 1; i <= cl.length; i++) {
      if (i < cl.length && (cl[i].ms - cl[s].ms) / 1000 < HEAR_PIECE) continue;
      const end = i < cl.length ? cl[i].at : bytes.length, body = bytes.subarray(cl[s].at, end);
      const p = new Uint8Array(hd.byteLength + body.byteLength); p.set(hd, 0); p.set(body, hd.byteLength);
      out.push({ bytes: p, from: Math.max(0, (cl[s].ms - t0) / 1000) }); s = i;
    }
    return out;
  }
  if (ext === "mp3" && len > HEAR_PIECE * 1.5) {      // MP3 frames find their own start: cut anywhere
    const n = Math.ceil(len / HEAR_PIECE), step = Math.ceil(bytes.length / n);
    return Array.from({ length: n }, (_, i) => ({ bytes: bytes.subarray(i * step, Math.min(bytes.length, (i + 1) * step)), from: i * (len / n) }));
  }
  return [{ bytes, from: 0 }];
}
// Text that is mostly the same few words over and over (what a speech model writes when it is lost).
function junk(t: string): boolean {
  const w = t.toLowerCase().split(/[\s,.!?।]+/).filter(Boolean);
  if (w.length < 12) return false;
  const grams = new Map<string, number>();
  for (let i = 0; i + 3 <= w.length; i++) { const g = w.slice(i, i + 3).join(" "); grams.set(g, (grams.get(g) || 0) + 1); }
  const top = Math.max(...grams.values());
  return new Set(w).size / w.length < 0.15 || top / Math.max(1, w.length - 2) > 0.3;
}
async function gptHearPiece(rec: any, bytes: Uint8Array, ext: string): Promise<string> {
  if (bytes.byteLength > HEAR_MAX) throw new Error("a piece is too big for ChatGPT to hear (over 24 MB)");
  const prompt = `A ${rec.kind || "team"} meeting of the Jain Group, a real estate developer in Kolkata, spoken in English, Hindi and Bengali. Words used: JainE, FarVision, CRM, RERA, Dream Gurukul, Dream Pailan, Dream Ananta. People: ${(rec.attendees || []).join(", ")}`.slice(0, 800);
  let last = "";
  for (let a = 0; a < 2; a++) {
    const fd = new FormData();
    fd.append("file", new Blob([bytes], { type: mimeFor(rec, ext) }), `meeting-${rec.id}.${ext}`);
    fd.append("model", HEAR_MODEL);
    fd.append("response_format", "json");
    fd.append("prompt", prompt);
    const r = await fetch(`${OURL}/audio/transcriptions`, { method: "POST", signal: AbortSignal.timeout(150000),
      headers: { Authorization: `Bearer ${OKEY}` }, body: fd });
    const body = await r.json().catch(() => ({}));
    if (r.ok) return clean(body?.text, 20000);
    last = `ChatGPT hearing ${r.status}: ${String(body?.error?.message || "").slice(0, 200)}`;
    if (r.status < 500 && r.status !== 429) break;
    await new Promise((x) => setTimeout(x, 3000));
  }
  throw new Error(last);
}
async function gptHear(rec: any): Promise<{ text: string; note: string | null }> {
  if (!OKEY) return { text: "", note: "ChatGPT could not hear it: no key" };
  const segs = rec.source === "recorded" ? sessions(rec) : null;
  const files = segs ? segs.map((x: any) => ({ p0: x.p0, p1: x.p1, from: x.s, len: x.e - x.s }))
                     : [{ p0: 1, p1: 0, from: 0, len: Number(rec.duration_seconds) || 0 }];
  let head: Uint8Array | null = null;   // part 1's WebM header, for a session file that has none of its own
  const jobs: { bytes: Uint8Array; at: number; ext: string }[] = [], bad: string[] = [];
  for (const [i, f] of files.entries()) {
    try {
      const { bytes, ext } = await joinParts(rec, f.p0, f.p1);
      if (ext === "webm" && !isWebm(bytes) && !head) {
        const one = (await joinParts(rec, 1, 1)).bytes, c = webmClusters(one);
        if (isWebm(one) && c.length) head = one.slice(0, c[0].at);
      }
      for (const p of pieces(bytes, ext, f.len, head)) jobs.push({ bytes: p.bytes, at: f.from + p.from, ext });
    } catch (e) { bad.push((files.length > 1 ? `session ${i + 1}: ` : "") + String((e as any)?.message || e)); }
  }
  const got: string[] = new Array(jobs.length).fill(""), errs: string[] = [];
  let lost = 0, rep = 0, next = 0;
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, async () => {
    while (next < jobs.length) {
      const k = next++, j = jobs[k];
      try { const t = await gptHearPiece(rec, j.bytes, j.ext);
        if (t && junk(t)) rep++; else if (t) got[k] = `[${clock(j.at)}] ${t}`; }
      catch (e) { lost++; if (errs.length < 2) errs.push(String((e as any)?.message || e).slice(0, 150)); }
    }
  }));
  const text = got.filter(Boolean).join("\n");
  if (lost) bad.push(`${lost} of ${jobs.length} pieces could not be heard (${errs.join("; ")})`);
  if (rep) bad.push(`${rep} of ${jobs.length} pieces were left out: ChatGPT only repeated itself there`);
  console.log(`[meeting-transcribe] recording ${rec.id}: ChatGPT heard ${jobs.length} piece(s), ${lost} failed, ${rep} junk`);
  if (!text && bad.length) throw new Error(bad.join("; "));
  return { text, note: bad.length ? "ChatGPT did not hear all of it - " + bad.join("; ") : null };
}

const BOTH_RULES = `Be thorough - the team does not want to miss any work. List EVERY piece of work that was asked for, agreed or
promised (even small ones, even said in passing), every idea to try or keep for later, every obstacle and every
opportunity, and every decision - but only real ones, by the rules above (no filler, questions or chit-chat, and the
same work only once). Keep the specifics that were said: names, numbers, amounts, places, projects, dates.
Two transcripts of the same meeting are given: TRANSCRIPT 1 (Gemini, with speakers) and TRANSCRIPT 2 (heard separately
by ChatGPT, no speakers, may be in another script or translated). Use both - something missing or unclear in one may
be in the other. "at" and "quote" are always from TRANSCRIPT 1 (the nearest line when it was only in TRANSCRIPT 2).`;
function bothText(rec: any) {
  const t2 = String(rec.transcript_gpt || "").trim();
  return `TRANSCRIPT 1 (Gemini):\n${rec.transcript}` + (t2 ? `\n\nTRANSCRIPT 2 (ChatGPT's own hearing):\n${t2}` : "\n\n(TRANSCRIPT 2 is not available.)");
}

// Two analyses -> one. Every item of each gets an id (g-t1, c-d3 ...); the merged items say which ids they hold.
async function mergeBoth(rec: any, g: any, c: any) {
  const lab = (p: string, a: any) => ({
    decisions: (a.decisions || []).map((x: string, i: number) => ({ id: `${p}-x${i + 1}`, text: x })),
    tasks: (a.tasks || []).map((x: any, i: number) => ({ id: `${p}-t${i + 1}`, ...x })),
    todos: (a.todos || []).map((x: any, i: number) => ({ id: `${p}-d${i + 1}`, ...x })),
    notes: (a.notes || []).map((x: any, i: number) => ({ id: `${p}-n${i + 1}`, ...x })),
  });
  const G = lab("g", g), C = lab("c", c);
  const all = new Map<string, any>(); [G, C].forEach((s) => Object.entries(s).forEach(([k, list]) => (list as any[]).forEach((x) => all.set(x.id, { k, x }))));
  const sys = `${context(rec, false)}

Two AIs analysed the same meeting. Put their two lists together into ONE. Rules:
- NEVER drop an item. Every id from both lists must appear in "from" of exactly one item of your reply.
- Join two items only when they are clearly the same piece of work / idea / obstacle / decision. When in doubt, keep both.
- A joined item keeps every specific detail of both (names, numbers, amounts, places, dates, who, by when); pick the
  clearer title and add what the other had. Keep a person and a due date when either had one. When the two name DIFFERENT
  people for the same work, keep the one the work was given to - the one addressed by name, or who said "I will do it" -
  never one only mentioned (e.g. the one who will brief); when you cannot tell, keep the person_said of both and leave
  "person" empty. When the two give different "at" for it, keep the line that says what is to be done, never a reply
  like "hmm"/"ok" or a question.
- An item may move to the right list (e.g. a to-do that someone was clearly given becomes a task).
- The summary: 6 to 12 short lines, each starting with '- ', covering everything important from both summaries.
Reply with ONE JSON object, nothing else:
{
  "summary": "one string, lines separated by new lines",
  "decisions": [{"text": "...", "from": ["ids"]}],
  "tasks": [{"title": "", "person": "", "person_said": "", "due": "YYYY-MM-DD or ''", "due_said": "", "list": "target|trying|future", "quote": "", "quote_en": "", "at": "", "from": ["ids"]}],
  "todos": [{"text": "", "list": "trying|future", "quote": "", "at": "", "from": ["ids"]}],
  "notes": [{"text": "", "kind": "obstacle|opportunity", "quote": "", "at": "", "from": ["ids"]}]
}`;
  const user = `SUMMARY A (Gemini):\n${g.summary}\n\nSUMMARY B (ChatGPT):\n${c.summary}\n\nLIST A (Gemini):\n${JSON.stringify(G)}\n\nLIST B (ChatGPT):\n${JSON.stringify(C)}`;
  const m = await chatgptJson(sys, user, 240000);
  const used = new Set<string>();
  const byFrom = (f: any) => { const ids = (Array.isArray(f) ? f : []).map(String).filter((id: string) => all.has(id) && !used.has(id));
    ids.forEach((id: string) => used.add(id)); const gg = ids.some((id: string) => id[0] === "g"), cc = ids.some((id: string) => id[0] === "c");
    return { n: ids.length, by: gg && cc ? "both" : gg ? "gemini" : cc ? "chatgpt" : undefined }; };
  const out: any = { summary: m?.summary, decisions: [], tasks: [], todos: [], notes: [] };
  for (const k of ["decisions", "tasks", "todos", "notes"]) {
    for (const x of (Array.isArray(m?.[k]) ? m[k] : [])) { const b = byFrom(x?.from); out[k].push(k === "decisions" ? x?.text : { ...x, by: b.by }); }
  }
  // anything the merge left out goes back in as it was
  let back = 0;
  for (const [id, { k, x }] of all) {
    if (used.has(id)) continue; back++;
    const { id: _i, ...item } = x; out[k].push(k === "decisions" ? x.text : { ...item, by: id[0] === "g" ? "gemini" : "chatgpt" });
  }
  if (back) console.log(`[meeting-transcribe] recording ${rec.id}: ${back} item(s) the merge left out were added back`);
  return shape(out);
}
// Nothing joined: both lists one after the other (when the merge itself failed).
function unionBoth(g: any, c: any) {
  const tag = (a: any[], by: string) => (a || []).map((x) => ({ ...x, by }));
  return shape({ summary: c.summary || g.summary, decisions: [...new Set([...(c.decisions || []), ...(g.decisions || [])])],
    tasks: [...tag(c.tasks, "chatgpt"), ...tag(g.tasks, "gemini")], todos: [...tag(c.todos, "chatgpt"), ...tag(g.todos, "gemini")],
    notes: [...tag(c.notes, "chatgpt"), ...tag(g.notes, "gemini")] });
}
async function analyseBoth(rec: any) {
  const sys = `${analysisPrompt(rec)}\n${BOTH_RULES}`, user = bothText(rec);
  const [cr, gr] = await Promise.allSettled([chatgptJson(sys, user, 240000).then(shape), GKEY ? geminiText(`${sys}\n\n${user}`) : Promise.reject(new Error("no Gemini key"))]);
  const c = cr.status === "fulfilled" ? cr.value : null, g = gr.status === "fulfilled" ? gr.value : null;
  const notes: string[] = [];
  if (!c) notes.push("ChatGPT's analysis failed: " + String((cr as any).reason?.message || (cr as any).reason).slice(0, 150));
  if (!g) notes.push("Gemini's analysis failed: " + String((gr as any).reason?.message || (gr as any).reason).slice(0, 150));
  if (!c && !g) throw new Error(notes.join("; "));
  if (!c || !g) { const one = (c || g)!, by = c ? "chatgpt" : "gemini";
    return { a: shape({ ...one, tasks: one.tasks.map((x: any) => ({ ...x, by })), todos: one.todos.map((x: any) => ({ ...x, by })), notes: one.notes.map((x: any) => ({ ...x, by })) }), notes }; }
  try { return { a: await mergeBoth(rec, g, c), notes }; }
  catch (e) { notes.push("joining the two failed, both lists are kept: " + String((e as any)?.message || e).slice(0, 150)); return { a: unionBoth(g, c), notes }; }
}

/* 3 Dec 2026: is a suggestion work the meeting already has? ChatGPT compares every suggestion with the meeting's
   tasks, lines, to-dos, obstacles and opportunities (and the open ones of earlier meetings of the same kind,
   ops_rec_existing) and says which are the SAME piece of work, and why. Each such suggestion keeps
   same: {what: 'item'|'note', id, text, label, from, this_meeting, why}; the page shows it before Add. */
async function matchExisting(rec: any, sugg: any): Promise<number> {
  const ex = await rpc("ops_rec_existing", { p_id: rec.id });
  const items = (ex?.items || []).map((x: any) => ({ id: "i" + x.id, text: x.text, owner: x.owner || "", due: x.due || "",
    status: x.status || "", from: x.from, this_meeting: !!x.this_meeting }));
  const notes = (ex?.notes || []).map((x: any) => ({ id: "n" + x.id, kind: x.section, text: x.text, from: x.from, this_meeting: !!x.this_meeting }));
  if (!items.length && !notes.length) return 0;
  const S: Record<string, any> = {};
  const NEW = [
    ...sugg.tasks.map((x: any, i: number) => { S["t" + i] = x; return { id: "t" + i, kind: "task", text: x.title, person: x.person || x.person_said, due: x.due || x.due_said }; }),
    ...sugg.todos.map((x: any, i: number) => { S["d" + i] = x; return { id: "d" + i, kind: "to-do (" + x.list + ")", text: x.text }; }),
    ...sugg.notes.map((x: any, i: number) => { S["n" + i] = x; return { id: "n" + i, kind: x.kind, text: x.text }; }),
  ];
  if (!NEW.length) return 0;
  const E: Record<string, any> = {}; items.forEach((x: any) => E[x.id] = { ...x, what: "item" }); notes.forEach((x: any) => E[x.id] = { ...x, what: "note" });
  const sys = `${context(rec, false)}

NEW is what an AI suggested from this meeting's recording. EXISTING is what the meeting already has (tasks and lines, to-dos,
obstacles and opportunities), including still-open ones from earlier meetings of the same kind. For each NEW suggestion decide
whether it is the SAME piece of work as one EXISTING entry: doing one would finish the other - the same action on the same thing -
even when worded differently or in another language. Not the same: a related but different action, a different project, property,
campaign, document, person or period, or only a step of a bigger piece of work. When unsure, it is NOT the same.
Reply with ONE JSON object, nothing else: {"matches": [{"s": "NEW id", "e": "EXISTING id", "why": "one short English sentence"}]}
- list only the suggestions that ARE the same as something existing; each NEW id at most once.`;
  const m = await chatgptJson(sys, JSON.stringify({ NEW, EXISTING: { tasks_and_lines: items, notes } }), 180000);
  let n = 0;
  for (const x of (Array.isArray(m?.matches) ? m.matches : [])) {
    const s = S[String(x?.s)], e = E[String(x?.e)];
    if (!s || !e || s.same) continue;
    const label = e.what === "item" ? (e.owner ? "Task for " + e.owner : "Unassigned line") + (e.status ? " · " + e.status : "")
      : ({ target: "Target", trying: "Trying", future: "Future", obstacle: "Obstacle", opportunity: "Opportunity" } as any)[e.kind] || "Note";
    s.same = { what: e.what, id: Number(String(e.id).slice(1)), text: clean(e.text, 300), label, from: e.from || null,
      this_meeting: !!e.this_meeting, why: clean(x?.why, 300) };
    n++;
  }
  return n;
}

async function workAnalysis(): Promise<any> {
  const rec = await rpc("ops_rec_claim_an", {});
  if (!rec || !rec.id) return null;
  const job = async () => {
    if (rec.step === "hearing") {
      let text = "", note: string | null = null;
      try { ({ text, note } = await gptHear(rec)); }
      catch (e) { note = "ChatGPT could not hear it - " + String((e as any)?.message || e).slice(0, 300); }
      try { await rpc("ops_rec_set_hear2", { p_id: rec.id, p_text: text || null, p_note: note }); } catch (e2) { console.error(String(e2)); }
      console.log(`[meeting-transcribe] recording ${rec.id}: ChatGPT heard it (${text.length} chars)${note ? " - " + note : ""}`);
    } else {
      try {
        const { a, notes } = await analyseBoth(rec);
        const { summary, transcript: _t, transcript_en: _e, languages: _l, ...sugg } = a as any;
        try { const n = await matchExisting(rec, sugg); if (n) console.log(`[meeting-transcribe] recording ${rec.id}: ${n} suggestion(s) are work the meeting already has`); }
        catch (e) { notes.push("could not compare with the meeting's tasks: " + String((e as any)?.message || e).slice(0, 150)); }
        await rpc("ops_rec_set_an", { p_id: rec.id, p_summary: summary, p_suggestions: sugg,
          p_model: `${MODEL} + ${GPT} (both heard, both analysed)`, p_note: notes.length ? notes.join("; ") : null, p_error: null });
        console.log(`[meeting-transcribe] recording ${rec.id}: both-AI analysis: ${sugg.tasks.length} tasks, ${sugg.todos.length} to-dos, ${sugg.notes.length} notes`);
      } catch (e) {
        const msg = String((e as any)?.message || e);
        console.error(`[meeting-transcribe] recording ${rec.id} analysis (try ${rec.attempt}): ${msg}`);
        try { await rpc("ops_rec_set_an", { p_id: rec.id, p_summary: null, p_suggestions: null, p_model: null, p_note: null, p_error: msg }); } catch (e2) { console.error(String(e2)); }
      }
    }
    await pokeSelf();   // the next step, or the next recording, at once
  };
  const wu = (globalThis as any).EdgeRuntime?.waitUntil;
  if (wu) { (globalThis as any).EdgeRuntime.waitUntil(job()); return { analysis: rec.id, step: rec.step, background: true }; }
  await job();
  return { analysis: rec.id, step: rec.step };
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
  if (!rec || !rec.id) return (await workAnalysis()) || await workEnglish();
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
      // 3 Dec: then ChatGPT hears it too and both AIs write the analysis together (workAnalysis)
      if (transcript) { await rpc("ops_rec_an_queue", { p_id: rec.id, p_hear: true }); await pokeSelf(); }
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
  const bySecret = ok;
  if (!ok) {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (token && token !== ANON) {
      const who = await fetch(`${SB}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: ANON || SRV } });
      ok = who.ok;
    }
  }
  if (!ok) return j({ error: "unauthorized" }, 401);
  // 3 Dec: ChatGPT's analysis of a recording already written, returned and NOT saved - to compare it with
  // the one kept (job secret only).
  const body = await req.json().catch(() => ({}));
  // 3 Dec: { rescript: id } - the kept transcript with only its letters fixed (Hindi written in Bengali letters
  // put into Devanagari), line for line, every [time] and label unchanged; saved by ops_rec_set_script, which
  // keeps the old text in ops.rec_tx_backup. Runs in the background (job secret only); the log says how it went.
  if (body?.rescript) {
    if (!bySecret) return j({ error: "job secret needed" }, 401);
    const id = Number(body.rescript);
    const job = async (): Promise<any> => {
      try {
        const rec = await rpc("ops_rec_context", { p_id: id });
        const t = String(rec?.transcript || "");
        if (!rec?.id || !t.trim()) { console.log(`[meeting-transcribe] rescript ${id}: no transcript`); return { error: "no transcript" }; }
        const r = await rescript(t, Number(body.from) || 0, body.to != null ? Number(body.to) : Infinity);
        const saved = r.fixed ? await rpc("ops_rec_set_script", { p_id: id, p_old: t, p_new: r.transcript }) : false;
        console.log(`[meeting-transcribe] rescript ${id}: ${r.fixed} of ${r.blocks} blocks rewritten, ${r.kept} kept as they were, saved ${saved}`);
        return { blocks: r.blocks, fixed: r.fixed, kept: r.kept, errors: r.errors, saved };
      } catch (e) { const m = String((e as any)?.message || e); console.error(`[meeting-transcribe] rescript ${id}: ${m}`); return { error: m }; }
    };
    // sync: wait and answer with the result (one recording, under the time a call may take)
    if (body?.sync) return j({ ok: true, rescript: id, ...(await job()) });
    const wu = (globalThis as any).EdgeRuntime?.waitUntil;
    if (wu) { (globalThis as any).EdgeRuntime.waitUntil(job()); return j({ ok: true, rescript: id, background: true }); }
    return j({ ok: true, rescript: id, ...(await job()) });
  }
  if (body?.reanalyse) {
    if (!bySecret) return j({ error: "job secret needed" }, 401);
    try {
      const rec = await rpc("ops_rec_context", { p_id: Number(body.reanalyse) });
      if (!rec?.id || !String(rec.transcript || "").trim()) return j({ error: "no transcript for that recording" }, 404);
      return j({ ok: true, id: rec.id, model: GPT, a: await chatgptAnalysis(rec, String(rec.transcript)) });
    } catch (e) { return j({ error: String((e as any)?.message || e) }, 500); }
  }
  try { return j({ ok: true, ...(await work()) }); }
  catch (e) { return j({ error: String((e as any)?.message || e) }, 500); }
});
