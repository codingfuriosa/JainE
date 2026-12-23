// POST SALES CALL RECORDINGS — transcription.
//
// Takes the calls postsales-calls-sync has already copied into our bucket and writes down what was
// said. One call per Gemini request, a few per invocation, driven by a cron every minute: nothing
// runs in parallel and nothing is held between invocations, the same shape transcription-sync uses
// next door.
//
// THE CALLS ARE BENGALI, HINDI AND ENGLISH, OFTEN INSIDE ONE SENTENCE. Each turn is written in the
// language actually spoken, in that language's own script, because transliterating Bengali into
// Latin makes it harder to read for the very people who would read it. The SUMMARY is always in
// English, so a manager can skim a day without reading three scripts.
//
// WHICH CALLS. Answered, fifteen seconds or longer, and already mirrored to S3 - sir's rule. Below
// fifteen seconds there is no conversation to write down, only a greeting and a hang-up, and
// paying Gemini to be told so is waste. The audio is read from OUR copy, not FasterQ's: their link
// dies with the month, and a transcription pipeline that depends on it would quietly stop working
// four weeks after anybody last checked.
//
// WHY THE GUARDS ARE NOT OPTIONAL. transcription-sync learned this the expensive way: asked to
// listen and judge at once, an earlier version stopped transcribing and started COMPOSING - across
// 175 calls the name it claimed to hear matched the CRM zero times out of the 20 it offered one.
// Every shape check passed, because every shape check tested the shape. So the content is tested
// too: a transcript far too thin for the seconds of audio it claims to cover, or one word repeated
// past all sense, is recorded as a failure and retried - never saved as a confident transcript of
// a call nobody listened to. Do not remove them.
//
// TWO VENDORS. Gemini listens (transcription, and the ticket drafts). OpenAI works out WHO WAS ON THE
// LINE, from the written transcript only - no audio is sent to it.
//
// Actions: work (default: transcribe a few, then work out who was on the line for a few, then - only while
// the switch in Call Intelligence is on - draft a few tickets) | identify | tickets | status.
// Auth: the `postsales_calls` token in acc.job_secrets, or a user who passes can_see_calls().
// Deployed with --no-verify-jwt; both paths are checked below.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import { encodeBase64 } from "https://deno.land/std@0.224.0/encoding/base64.ts";
import { buildIdentityPrompt, parseIdentity, decide, decidePick } from "./identify.ts";
import type { Match } from "./identify.ts";
import { buildTicketPrompt, parseAssessment, ticketDescription, istWhen } from "./assess.ts";

const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-flash-latest";
// who was on the line - same key and default model as the meeting functions
const OKEY = Deno.env.get("CHATGPT_API_KEY") || Deno.env.get("OPENAI_API_KEY") || "";
const OURL = Deno.env.get("OPENAI_BASE_URL") || "https://api.openai.com/v1";
const IDENTIFY_MODEL = Deno.env.get("CALL_IDENTIFY_MODEL") || "gpt-4.1";
const BATCH = 3;                  // per invocation; the cron comes back every minute
const MIN_SECONDS = 15;            // sir's rule: answered calls over ~15 seconds
const MAX_TRIES = 3;
const MIN_CHARS = 40;              // a 15-second exchange still clears this
const MIN_CHARS_PER_SECOND = 1.0;  // transcription-sync measured 6-16 on real calls; failures sit far below
const DENSITY_FROM_SECONDS = 25;   // only judge density once there is enough audio to judge

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-job-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

/* ------------------------------------------------------------- TEXT REPAIR
   Lifted from transcription-sync, because it is the same switchboard, the same city and the same
   accents. The IVR is the recording, not the conversation, and it was being written down as the
   agent's opening words. */
const IVR_PATTERNS: RegExp[] = [
  /welcome\s+to\s+ja[iy]n\s+group[.,!]?/gi,
  /this\s+call\s+(?:will\s+be|is\s+being)\s+recorded\s+for\s+(?:monitoring\s+and\s+)?(?:training|quality)\s*(?:and\s+training\s*)?purposes?[.,!]?/gi,
  /please\s+wait\s+while\s+we\s+connect\s+your\s+call[.,!]?/gi,
  /please\s+hold\s+while\s+we\s+connect\s+you[.,!]?/gi,
];
const stripIvr = (t: string) => {
  let out = String(t || "");
  for (const re of IVR_PATTERNS) out = out.replace(re, " ");
  return out.replace(/[ \t]{2,}/g, " ").trim();
};

/* Kolkata place names as a Bengali speaker says them, which is not how they are written. Pailan
   comes back as "Poylan" every time. The prompt is primed with the right spellings AND they are
   corrected afterwards: priming raises the odds, it does not guarantee them. */
const SPELLINGS: [RegExp, string][] = [
  [/\bpoylan\b/gi, "Pailan"], [/\bpoilan\b/gi, "Pailan"], [/\bpailaan\b/gi, "Pailan"],
  [/\bjhoka\b/gi, "Joka"], [/\bjokha\b/gi, "Joka"],
  [/\bmodhyomgram\b/gi, "Madhyamgram"], [/\bmadhyamgra?am\b/gi, "Madhyamgram"],
  [/\bdoltola\b/gi, "Doltala"], [/\bdoltalla\b/gi, "Doltala"],
  [/\brajarhaat\b/gi, "Rajarhat"], [/\brajarhut\b/gi, "Rajarhat"],
  [/\bbarasaat\b/gi, "Barasat"], [/\bbarashat\b/gi, "Barasat"],
  [/\bnarendrapore\b/gi, "Narendrapur"],
  [/\bgems?\s+group\b/gi, "Jain Group"], [/\bjems?\s+group\b/gi, "Jain Group"],
  [/\bdream\s+gurukool\b/gi, "Dream Gurukul"], [/\bdream\s+exotika\b/gi, "Dream Exotica"],
];
const fixSpellings = (t: string) => {
  let out = String(t || "");
  for (const [re, right] of SPELLINGS) out = out.replace(re, right);
  return out;
};

/* One word repeated is a recogniser stuck in a loop, not a listen. Needs 8+ words before it will
   call anything a loop, so a genuine "haan haan haan" is left alone. Latin, Devanagari and Bengali
   letters all count - this is the whole point here. */
function degenerateRepeat(text: string) {
  const words = String(text || "").toLowerCase().replace(/[^a-zऀ-ॿঀ-৿ ]/g, " ")
    .split(/\s+/).filter(Boolean);
  if (words.length < 8) return null;
  const freq: Record<string, number> = {};
  for (const w of words) freq[w] = (freq[w] || 0) + 1;
  let top = "", n = 0;
  for (const w of Object.keys(freq)) if (freq[w] > n) { n = freq[w]; top = w; }
  return n / words.length > 0.6 ? { word: top, count: n, total: words.length } : null;
}

const PROMPT = `You are writing down a recorded telephone call for an Indian real estate developer,
The Jain Group, in Kolkata. One speaker is a Jain Group customer care agent (a woman, calling from
the company). The other is a customer or prospective customer who has bought or is asking about a
flat.

THE LANGUAGE IS MIXED. These calls move between Bengali, Hindi and English, often inside a single
sentence. Write each turn in the language ACTUALLY SPOKEN, in that language's own script: Bengali in
Bengali script, Hindi in Devanagari, English in Latin. When a sentence mixes them, keep the mix
exactly as spoken - do not translate it into one language and do not transliterate Bengali or Hindi
into Latin letters.

WRITE ONLY WHAT YOU HEAR. If a stretch is unclear, write [unclear] rather than a guess. If you
cannot make out the call at all, say so in the "problem" field and leave "turns" empty. Never invent
a name, a flat number, a project, a price or a date that was not said. An empty answer is correct
when the recording is empty; an invented one never is.

The recording may open with a switchboard message ("Welcome to Jain Group... this call is being
recorded..."). That is not part of the conversation - leave it out.

PROJECT AND PLACE NAMES you may hear, spelt correctly: Dream Gurukul, Dream Exotica, Dream Ananta,
Dream Jain Pailan, Dream Valley; Pailan, Joka, Madhyamgram, Doltala, Rajarhat, Barasat,
Narendrapur, Behala, Thakurpukur. These are a spelling guide ONLY. Do not mention any of them
unless it was actually said.

Return JSON, and nothing else:
{
  "turns": [ { "speaker": "Agent" or "Customer", "text": "what they said" } ],
  "languages": ["Bengali"],            // the ones actually used, from Bengali / Hindi / English
  "summary": "One or two sentences IN ENGLISH saying what the call was about and how it ended.",
  "topic": "a short English label, e.g. Possession, Maintenance bill, Documents, Payment, Complaint, Site visit, No answer",
  "problem": ""                        // non-empty only if the recording could not be transcribed, saying why
}`;

/* ------------------------------------------------------------------ S3 */
function s3Client() {
  const bucket = Deno.env.get("S3_BUCKET");
  const region = Deno.env.get("S3_REGION");
  const ak = Deno.env.get("AWS_ACCESS_KEY_ID");
  const sk = Deno.env.get("AWS_SECRET_ACCESS_KEY");
  if (!bucket || !region || !ak || !sk) throw new Error("S3 secrets not configured");
  return { bucket, region, aws: new AwsClient({ accessKeyId: ak, secretAccessKey: sk, region, service: "s3" }) };
}
async function readAudio(storagePath: string) {
  const { bucket, region, aws } = s3Client();
  const key = String(storagePath).replace(/^s3:/, "");
  const url = `https://${bucket}.s3.${region}.amazonaws.com/${key.split("/").map(encodeURIComponent).join("/")}`;
  const r = await aws.fetch(url, { method: "GET" });
  if (!r.ok) throw new Error(`S3 GET ${r.status}`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (!bytes.length) throw new Error("the stored recording is empty");
  return bytes;
}

function parseJsonLoosely(raw: string) {
  const t = String(raw || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* give up */ } }
  return null;
}

/* ------------------------------------------------------------------ one call */
async function transcribeOne(db: any, row: any, geminiKey: string) {
  const fail = async (why: string) => {
    await db.schema("postsales").from("agent_calls").update({
      transcript_error: why.slice(0, 400),
      transcript_tries: (row.transcript_tries || 0) + 1,
      updated_at: new Date().toISOString(),
    }).eq("call_id", row.call_id);
    return { call_id: row.call_id, ok: false, why };
  };

  let audio: Uint8Array;
  try { audio = await readAudio(row.storage_path); }
  catch (e) { return await fail(`Could not read the stored recording: ${String((e as any)?.message || e)}`); }

  let raw = "";
  try {
    const gr = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      { method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey },
        body: JSON.stringify({
          contents: [{ parts: [
            { text: PROMPT },
            { inline_data: { mime_type: "audio/mpeg", data: encodeBase64(audio) } },
          ] }],
          generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 65536 },
        }) });
    const gj = await gr.json().catch(() => ({}));
    if (!gr.ok) throw new Error(`Gemini ${gr.status}: ${JSON.stringify(gj).slice(0, 250)}`);
    raw = String(gj?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
    if (!raw) {
      const why = gj?.candidates?.[0]?.finishReason;
      throw new Error(why ? `Gemini returned no text (finishReason: ${why})` : "Gemini returned nothing");
    }
  } catch (e) { return await fail(String((e as any)?.message || e)); }
  // the audio goes out of scope here; only the text is kept

  const parsed = parseJsonLoosely(raw);
  if (!parsed) return await fail("Gemini's reply was not valid JSON");
  if (parsed.problem && String(parsed.problem).trim())
    return await fail(`Gemini could not transcribe it: ${String(parsed.problem).slice(0, 200)}`);

  const turns = Array.isArray(parsed.turns) ? parsed.turns : [];
  const clean = turns
    .map((t: any) => ({
      speaker: String(t?.speaker || "").toLowerCase().indexOf("cust") !== -1 ? "Customer" : "Agent",
      text: fixSpellings(stripIvr(String(t?.text || ""))).trim(),
    }))
    .filter((t: any) => t.text);
  const text = clean.map((t: any) => t.speaker + ": " + t.text).join("\n");

  /* ---- the content checks, before any of this is called a transcript ---- */
  if (text.length < MIN_CHARS)
    return await fail(`Too thin to be a transcript: ${text.length} characters for ${row.duration_sec}s of audio`);
  const density = text.length / Math.max(1, row.duration_sec);
  if (row.duration_sec >= DENSITY_FROM_SECONDS && density < MIN_CHARS_PER_SECOND)
    return await fail(`Too thin for the length: ${density.toFixed(2)} characters a second over ${row.duration_sec}s`);
  const loop = degenerateRepeat(text);
  if (loop)
    return await fail(`The recogniser looped: "${loop.word}" ${loop.count} times in ${loop.total} words`);

  const langs = Array.isArray(parsed.languages)
    ? parsed.languages.map((s: any) => String(s)).filter(Boolean).join(", ")
    : null;
  const summary = [String(parsed.topic || "").trim(), String(parsed.summary || "").trim()]
    .filter(Boolean).join(" — ") || null;

  const { error } = await db.schema("postsales").from("agent_calls").update({
    transcript: text,
    transcript_turns: clean,
    transcript_lang: langs,
    transcript_summary: summary,
    transcribed_at: new Date().toISOString(),
    transcript_error: null,
    updated_at: new Date().toISOString(),
  }).eq("call_id", row.call_id);
  if (error) return await fail(`Could not save it: ${error.message}`);

  return { call_id: row.call_id, ok: true, chars: text.length, turns: clean.length, langs };
}

/* ------------------------------------------------------------------ who was on the line
   Step 3 of the identity logic (steps 1 and 2 - the organisation's own numbers, and the phone number against
   the buyer records - are in the database trigger; see 20261207110000_postsales_call_identity.sql). Runs
   after the transcription pass, a few calls at a time, on transcribed calls that are not internal and that
   nobody - the phone, the AI or a person - has settled yet. The thinking is in identify.ts. */
const IDENTIFY_BATCH = 4;
const IDENTIFY_IN_WORK = true;    // the every-minute pass runs the identity step only when this is true

// The service being down, out of credit or refusing the key says nothing about the CALL, so it must not use
// up one of the call's three tries - otherwise one bad afternoon leaves calls unidentified for good.
class ServiceDown extends Error {}

async function openaiText(prompt: string): Promise<string> {
  const reasoning = /^(o\d|gpt-5)/i.test(IDENTIFY_MODEL);
  let res: Response;
  try {
    res = await fetch(`${OURL}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${OKEY}` },
      body: JSON.stringify({
        model: IDENTIFY_MODEL,
        messages: [{ role: "user", content: prompt }],
        response_format: { type: "json_object" },
        ...(reasoning ? { max_completion_tokens: 8192 } : { temperature: 0, max_tokens: 2000 }),
      }),
    });
  } catch (e) { throw new ServiceDown(`OpenAI unreachable: ${String((e as any)?.message || e)}`); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    const why = `OpenAI ${res.status}: ${JSON.stringify(out).slice(0, 250)}`;
    if ([401, 403, 404, 429].includes(res.status) || res.status >= 500) throw new ServiceDown(why);
    throw new Error(why);
  }
  const raw = String(out?.choices?.[0]?.message?.content || "").trim();
  if (!raw) throw new Error("OpenAI returned nothing");
  return raw;
}

async function geminiText(prompt: string, geminiKey: string): Promise<string> {
  const gr = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    { method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 8192 },
      }) });
  const gj = await gr.json().catch(() => ({}));
  if (!gr.ok) throw new Error(`Gemini ${gr.status}: ${JSON.stringify(gj).slice(0, 250)}`);
  const raw = String(gj?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
  if (!raw) throw new Error("Gemini returned nothing");
  return raw;
}

// the name the agent saved a number under, if it reads as a person's name and not a number
function savedPersonName(s: string): string {
  const t = String(s || "").trim();
  return /[A-Za-z]{3}/.test(t) && !/^[0-9+ ]+$/.test(t) ? t : "";
}

async function identifyOne(db: any, row: any, dry: boolean) {
  const fail = async (why: string) => {
    if (!dry) await db.schema("postsales").from("agent_calls").update({
      identity_error: why.slice(0, 400), identity_tries: (row.identity_tries || 0) + 1, updated_at: new Date().toISOString(),
    }).eq("call_id", row.call_id);
    return { call_id: row.call_id, ok: false, why };
  };
  const cands = Array.isArray(row.identity_candidates) ? row.identity_candidates : [];
  const text = String(row.transcript || "") + "\n" + String(row.transcript_summary || "");
  let parsed;
  try {
    const raw = await openaiText(buildIdentityPrompt({
      direction: row.inbound ? "Incoming" : "Outgoing", agent: row.agent_name || "", seconds: row.duration_sec || 0,
      savedName: String(row.phonebook_name || "").trim(), summary: String(row.transcript_summary || ""),
      transcript: String(row.transcript || ""),
      candidates: cands.map((c: any) => ({ name: c.name, project: c.project, tower: c.tower, unit: c.unit })),
    }));
    parsed = parseIdentity(raw, cands.length);
  } catch (e) {
    const why = String((e as any)?.message || e);
    return e instanceof ServiceDown ? { call_id: row.call_id, ok: false, why } : await fail(why);
  }
  if (!parsed.ok) return await fail(parsed.why);
  const id = parsed.v;

  let decision: any = null;
  if (id.party === "customer") {
    if (cands.length && id.pick) {
      decision = decidePick(id.pick, cands, text);
    } else {
      // Every name we have for this person is tried - the customer named on the call, the caller, and the
      // name the agent saved the number under - and each buyer keeps the best score any of them gave it.
      const hints: { name: string; from: string }[] = [];
      const add = (n: string, from: string) => {
        const k = String(n || "").trim();
        if (k && !hints.some((h) => h.name.toLowerCase() === k.toLowerCase())) hints.push({ name: k, from });
      };
      add(id.about_name, "the customer named on the call"); add(id.name, "the caller");
      add(savedPersonName(row.phonebook_name), "the agent's saved name for the number");
      const best = new Map<string, { m: Match; from: string }>();
      for (const h of hints.length ? hints : [{ name: "", from: "" }]) {
        const { data: ms, error } = await db.schema("postsales").rpc("match_buyer",
          { p_name: h.name, p_project: id.project || "", p_unit: id.flat || "" });
        if (error) return await fail("match_buyer: " + error.message);
        for (const x of ms || []) {
          const m: Match = { unit_id: x.unit_id, customer_id: x.customer_id, contact_name: x.contact_name, project: x.project,
            tower: x.tower, unit_code: x.unit_code, score: Number(x.score), why: x.why, ns: Number(x.ns) };
          const k = String(m.unit_id);
          const prev = best.get(k);
          if (!prev || m.score > prev.m.score) best.set(k, { m, from: h.from });
        }
      }
      const merged = [...best.values()];
      decision = decide(merged.map((x) => x.m), { name: hints.map((h) => h.name).join(" / "), project: id.project, flat: id.flat });
      const won = decision.match
        ? merged.find((x) => x.m.contact_name === decision.match.contact_name && x.m.score === decision.match.score) : undefined;
      if (won && won.from && won.from !== "the caller") decision.reason += " (Matched on the name from " + won.from + ".)";
    }
  }

  const out: any = { call_id: row.call_id, ok: true, party: id.party, party_reason: id.party_reason,
    said: { name: id.name, about: id.about_name, project: id.project, flat: id.flat },
    decision: decision ? { link: decision.link, confidence: decision.confidence, reason: decision.reason,
      best: decision.match ? { name: decision.match.contact_name, project: decision.match.project, unit: decision.match.unit_code, score: decision.match.score } : null } : null };
  if (dry) return out;

  const now = new Date().toISOString();
  const upd: any = { party: id.party, party_reason: id.party_reason || null, identity_error: null, updated_at: now };
  if (id.party === "customer" && decision) {
    upd.identity_reason = decision.reason;
    upd.identity_confidence = decision.confidence;
    upd.identity_candidates = decision.suggestions.length
      ? decision.suggestions.map((m: Match) => ({ unit_id: m.unit_id, customer_id: m.customer_id, name: m.contact_name,
          project: m.project, tower: m.tower, unit: m.unit_code, score: m.score, why: m.why }))
      : null;
    if (decision.link && decision.match) {
      const m: Match = decision.match;
      upd.unit_id = m.unit_id; if (m.customer_id) upd.customer_id = m.customer_id;
      upd.contact_name = m.contact_name; upd.identity_method = "conversation"; upd.identity_confidence = "high"; upd.identified_at = now;
    }
  } else {
    upd.identity_reason = id.party_reason || null;
  }
  const { error } = await db.schema("postsales").from("agent_calls").update(upd).eq("call_id", row.call_id);
  if (error) return await fail("save: " + error.message);
  return out;
}

async function identifyPending(db: any, opts: { limit: number; dry?: boolean; callId?: string }) {
  if (!OKEY) return { ok: false, error: "CHATGPT_API_KEY is not configured in Secrets" };
  let q = db.schema("postsales").from("agent_calls")
    .select("call_id,inbound,duration_sec,agent_name,phonebook_name,transcript,transcript_summary,identity_candidates,identity_tries");
  if (opts.callId) q = q.eq("call_id", opts.callId);
  else q = q.not("transcript", "is", null).eq("is_internal", false).is("identity_method", null).is("party", null)
    .lt("identity_tries", MAX_TRIES).order("start_time", { ascending: false }).limit(opts.limit);
  const { data: todo, error } = await q;
  if (error) return { ok: false, error: `identify queue: ${error.message}` };
  const results = [];
  for (const row of todo || []) results.push(await identifyOne(db, row, !!opts.dry));
  return { ok: true, identified: results.filter((r: any) => r.ok).length, failed: results.filter((r: any) => !r.ok).length, results };
}

/* ------------------------------------------------------------------ tickets from calls
   The AI half (the rules are in assess.ts). For a call that is a real customer's - identified as a PORTAL
   customer, not internal - read the transcript and, if it is a real issue or request, write a DRAFT ticket into
   postsales.call_tickets. A draft is all it ever writes: nothing reaches the customer's portal or Zoho Desk until
   a person presses Publish in Call Intelligence. The every-minute pass does this only while the switch
   postsales.call_intel_settings 'tickets_auto' is 'on' (it starts 'off'), and only for calls from the last
   TICKET_WINDOW_DAYS - an old call is not a ticket worth raising now. */
const TICKET_BATCH = 3;
const TICKET_WINDOW_DAYS = 4;

async function ticketsAutoOn(db: any): Promise<boolean> {
  const { data } = await db.schema("postsales").from("call_intel_settings").select("value").eq("key", "tickets_auto").maybeSingle();
  return String(data?.value || "off") === "on";
}

async function assessOne(db: any, row: any, geminiKey: string, dry: boolean) {
  const fail = async (why: string) => {
    if (!dry) await db.schema("postsales").from("agent_calls").update({
      ticket_error: why.slice(0, 400), ticket_tries: (row.ticket_tries || 0) + 1, updated_at: new Date().toISOString(),
    }).eq("call_id", row.call_id);
    return { call_id: row.call_id, ok: false, why };
  };
  const { data: cust } = await db.schema("cust").from("customers").select("full_name").eq("id", row.customer_id).maybeSingle();
  const { data: units } = await db.schema("cust").from("units").select("tower,unit_code,project_id")
    .eq("customer_id", row.customer_id).is("deleted_at", null).limit(5);
  let flats = "";
  if (units && units.length) {
    const pids = [...new Set(units.map((u: any) => u.project_id).filter(Boolean))];
    const { data: ps } = pids.length ? await db.schema("cust").from("projects").select("id,name").in("id", pids) : { data: [] };
    const pn = new Map((ps || []).map((p: any) => [p.id, p.name]));
    flats = units.map((u: any) => [pn.get(u.project_id), u.tower, u.unit_code].filter(Boolean).join(" ")).join("; ");
  }
  const whenText = istWhen(row.start_time);
  let parsed;
  try {
    const raw = await geminiText(buildTicketPrompt({
      customerName: cust?.full_name || "", flats, direction: row.inbound ? "Incoming" : "Outgoing", when: whenText,
      seconds: row.duration_sec || 0, agent: row.agent_name || "", summary: String(row.transcript_summary || ""),
      transcript: String(row.transcript || ""),
    }), geminiKey);
    parsed = parseAssessment(raw);
  } catch (e) { return await fail(String((e as any)?.message || e)); }
  if (!parsed.ok) return await fail(parsed.why);
  const v = parsed.v;
  const description = v.is_ticket ? ticketDescription(v, whenText) : "";
  if (dry) return { call_id: row.call_id, ok: true, is_ticket: v.is_ticket, reason: v.reason, subject: v.subject, description, category: v.category, urgency: v.urgency };

  if (v.is_ticket) {
    const { error } = await db.schema("postsales").from("call_tickets").upsert({
      call_id: row.call_id, customer_id: row.customer_id, unit_id: row.unit_id || null, state: "pending",
      subject: v.subject, description, category: v.category, urgency: v.urgency, reason: v.reason || null,
    }, { onConflict: "call_id", ignoreDuplicates: true });
    if (error) return await fail("draft: " + error.message);
  }
  const { error } = await db.schema("postsales").from("agent_calls").update({
    ticket_assessed_at: new Date().toISOString(), ticket_verdict: v.is_ticket ? "ticket" : "skip",
    ticket_reason: v.reason || null, ticket_error: null, updated_at: new Date().toISOString(),
  }).eq("call_id", row.call_id);
  if (error) return await fail("save: " + error.message);
  return { call_id: row.call_id, ok: true, is_ticket: v.is_ticket, reason: v.reason };
}

async function assessPending(db: any, geminiKey: string, opts: { limit: number; dry?: boolean; callId?: string }) {
  let q = db.schema("postsales").from("agent_calls")
    .select("call_id,start_time,inbound,duration_sec,agent_name,customer_id,unit_id,transcript,transcript_summary,ticket_tries");
  if (opts.callId) q = q.eq("call_id", opts.callId).not("customer_id", "is", null).not("transcript", "is", null);
  else q = q.eq("party", "customer").eq("is_internal", false).not("customer_id", "is", null).not("transcript", "is", null)
    .is("ticket_assessed_at", null).lt("ticket_tries", MAX_TRIES)
    .gte("start_time", new Date(Date.now() - TICKET_WINDOW_DAYS * 864e5).toISOString())
    .order("start_time", { ascending: false }).limit(opts.limit);
  const { data: todo, error } = await q;
  if (error) return { ok: false, error: `ticket queue: ${error.message}` };
  const results = [];
  for (const row of todo || []) results.push(await assessOne(db, row, geminiKey, !!opts.dry));
  return { ok: true, assessed: results.filter((r: any) => r.ok).length, failed: results.filter((r: any) => !r.ok).length, results };
}

/* ------------------------------------------------------------------ entry */
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);

  const SB = Deno.env.get("SUPABASE_URL")!;
  const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(SB, SRV);

  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "work");

    const { data: secrets } = await db.schema("acc").from("job_secrets")
      .select("name,value").eq("name", "postsales_calls");
    const jobToken = (secrets || [])[0]?.value || "";

    const sent = req.headers.get("x-job-token") || "";
    if (!(jobToken && sent && sent === jobToken)) {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      if (!token) return j({ error: "unauthorized" }, 401);
      const asUser = createClient(SB, Deno.env.get("SUPABASE_ANON_KEY") || SRV, {
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
      const { data: ok, error } = await asUser.schema("postsales").rpc("can_see_calls");
      if (error || ok !== true) return j({ error: "You do not have access to call recordings." }, 403);
    }

    if (action === "status") {
      const { count: waiting } = await db.schema("postsales").from("agent_calls")
        .select("call_id", { count: "exact", head: true })
        .is("transcript", null).not("storage_path", "is", null)
        .eq("answered", true).gte("duration_sec", MIN_SECONDS).lt("transcript_tries", MAX_TRIES);
      const { count: done } = await db.schema("postsales").from("agent_calls")
        .select("call_id", { count: "exact", head: true }).not("transcript", "is", null);
      const { count: givenUp } = await db.schema("postsales").from("agent_calls")
        .select("call_id", { count: "exact", head: true })
        .is("transcript", null).gte("transcript_tries", MAX_TRIES);
      const { count: toIdentify } = await db.schema("postsales").from("agent_calls")
        .select("call_id", { count: "exact", head: true })
        .not("transcript", "is", null).eq("is_internal", false).is("identity_method", null).is("party", null)
        .lt("identity_tries", MAX_TRIES);
      const { count: toAssess } = await db.schema("postsales").from("agent_calls")
        .select("call_id", { count: "exact", head: true })
        .eq("party", "customer").eq("is_internal", false).not("customer_id", "is", null).not("transcript", "is", null)
        .is("ticket_assessed_at", null).lt("ticket_tries", MAX_TRIES)
        .gte("start_time", new Date(Date.now() - TICKET_WINDOW_DAYS * 864e5).toISOString());
      return j({ ok: true, model: GEMINI_MODEL, identify_model: IDENTIFY_MODEL, openai_key: !!OKEY, transcribed: done ?? 0, waiting: waiting ?? 0, given_up: givenUp ?? 0,
        to_identify: toIdentify ?? 0, tickets_auto: await ticketsAutoOn(db), tickets_to_assess: toAssess ?? 0 });
    }

    const geminiKey = Deno.env.get("GEMINI_API_KEY") || "";
    if (!geminiKey) return j({ error: "GEMINI_API_KEY is not configured in Secrets" }, 500);

    // identify: work out who was on the line (see identifyPending). {dry:true, call_id:"..."} tries one
    // call and saves nothing - how the prompt is tuned against real calls.
    if (action === "identify") {
      return j(await identifyPending(db, {
        limit: Math.min(Number(body.limit) || IDENTIFY_BATCH, 20), dry: body.dry === true,
        callId: body.call_id ? String(body.call_id) : undefined }));
    }
    // tickets: the AI half of tickets from calls. {dry:true} reads the calls and returns what it WOULD draft, saving
    // nothing; without dry it writes drafts (never tickets). Works whether or not the automatic switch is on.
    if (action === "tickets") {
      return j(await assessPending(db, geminiKey, {
        limit: Math.min(Number(body.limit) || TICKET_BATCH, 20), dry: body.dry === true,
        callId: body.call_id ? String(body.call_id) : undefined }));
    }

    const { data: todo, error } = await db.schema("postsales").from("agent_calls")
      .select("call_id,duration_sec,storage_path,transcript_tries")
      .is("transcript", null).not("storage_path", "is", null)
      .eq("answered", true).gte("duration_sec", MIN_SECONDS)
      .lt("transcript_tries", MAX_TRIES)
      .order("start_time", { ascending: false })
      .limit(Math.min(Number(body.limit) || BATCH, 10));
    if (error) return j({ error: `queue: ${error.message}` }, 500);
    const results = [];
    for (const row of todo || []) results.push(await transcribeOne(db, row, geminiKey));
    // then, with whatever time is left, a few calls' worth of "who was on the line"
    const identified = IDENTIFY_IN_WORK ? await identifyPending(db, { limit: IDENTIFY_BATCH }) : undefined;
    // and, only while the switch in Call Intelligence is on, a few DRAFT tickets
    const drafted = (await ticketsAutoOn(db)) ? await assessPending(db, geminiKey, { limit: TICKET_BATCH }) : undefined;
    return j({ ok: true, done: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length,
      note: todo?.length ? undefined : "nothing waiting to transcribe", results, identified, drafted });
  } catch (e) {
    console.error("postsales-calls-transcribe", e);
    return j({ error: String(e) }, 500);
  }
});
