// CRM SNAPSHOT -> SEQUENTIAL TRANSCRIPTION -> CRM-vs-CONVERSATION QA.
//
// Deployed from supabase/functions/crm-snapshot-qa/. See TRANSCRIPTION-README.md.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { encodeBase64 } from "https://deno.land/std@0.224.0/encoding/base64.ts";
import { TRANSCRIBE_PROMPT } from "./transcribe-prompt.ts";
import { QA_SYSTEM_PROMPT, buildQaSystemPrompt, buildQaUserMessage } from "./qa-prompt.ts";
import { loadReckonerCatalogue } from "./reckoner-catalogue.ts";
import type { QaContext, PriorCall, PriorQualification } from "./qa-prompt.ts";
import { crmFetch } from "../_shared/crm-key.ts";

type DB = ReturnType<typeof createClient>;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", ...CORS } });

const FEED_URL = Deno.env.get("LOST_CALL_FEED") || "https://www.realtybucket.com/report/lost_call_recordings";
const FEED_ATTEMPTS = 3;
const FEED_BACKOFF_MS = [0, 2000, 6000];

const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-flash-latest";

/* TWO VENDORS, ONE EACH. GEMINI TRANSCRIBES; OPENAI JUDGES.
   Both halves ran on Gemini between 2026-08-31 and 2026-09-02. QA is back on OpenAI by requirement:
   the transcript half is a listening job and stays on Gemini, the judging half is a reading job and
   is wanted on OpenAI. NOTHING ABOUT THE SCHEDULE OR THE QUEUE CHANGES - same cron jobs, same FIFO,
   same one-recording-at-a-time, same phases. Only the vendor behind the QA phase moves.

   The failure mode this split had the first time round is handled and must stay handled: with no
   OpenAI key the function used to refuse `work` outright, so nothing was transcribed either. Now a
   missing CHATGPT_API_KEY only PAUSES THE JUDGE - see oneStep, which drops qa_pending out of the
   claimable set so transcription keeps draining and the assessments queue up until the key is set.
   No attempt is consumed and no row is failed for a key that simply is not there yet. */
const OPENAI_URL = Deno.env.get("OPENAI_BASE_URL") || "https://api.openai.com/v1";
/* CHATGPT_API_KEY is the name the secret actually carries in this project's Edge Function Secrets, so
   it is the name read first. OPENAI_API_KEY is accepted as a fallback for the conventional name, and
   the model override takes either spelling for the same reason - whichever is set wins, and setting
   neither leaves the documented default. */
const OPENAI_QA_MODEL = Deno.env.get("CHATGPT_QA_MODEL") || Deno.env.get("OPENAI_QA_MODEL")
  || Deno.env.get("QA_MODEL") || "gpt-4.1";
/* Generous, because on a reasoning model the thinking tokens come out of this same budget and a reply
   that runs out mid-string is not valid JSON. */
const QA_MAX_TOKENS = Number(Deno.env.get("QA_MAX_TOKENS") || 16000);
/* o-series and gpt-5 take `max_completion_tokens` and reject `temperature`; the 4.x chat models take
   `max_tokens` and accept it. Getting this wrong is a 400 on every single QA call, so it is decided
   from the model name rather than discovered in production. */
const isReasoningModel = (m: string) => /^(o\d|gpt-5)/i.test(m.trim());

const APP_TZ_OFFSET_MIN = Number(Deno.env.get("APP_TZ_OFFSET_MIN") || 330); // +05:30
const APP_TZ_NAME = Deno.env.get("APP_TZ") || "Asia/Kolkata";
const FORWARD_ONLY_EFFECTIVE_DATE = "2026-09-23";

const JOB_SECRET_NAME = "transcription_sync";

/* A call at or above this is transcribed; strictly under it is skipped. By requirement this is 60
   seconds - a call exactly one minute long transcribes, 59 seconds does not. A skipped call is never
   sent to a model: it lands as non_transcribable, with the CRM's own recording_url still stored and
   shown on the row, so the call is never hidden - just not transcribed. */
const MIN_DURATION_SECONDS = Number(Deno.env.get("MIN_DURATION_SECONDS") || 60);
const MAX_AUDIO_BYTES = 20 * 1024 * 1024;

const MAX_ATTEMPTS = Number(Deno.env.get("MAX_ATTEMPTS") || 3);
const RETRY_AFTER_MINUTES = Number(Deno.env.get("RETRY_AFTER_MINUTES") || 10);
/* A recording still "in flight" after this long was killed by the worker limit and is recovered. Measured
   on 10,300+ finished queue rows: a normal step takes ~10s (p99 26s, slowest success 49s, slowest failure
   126s), so 3 minutes is far past anything healthy. It must also stay ABOVE the external-call timeouts
   below (30s + 100s for transcribe, 90s for QA) - otherwise a call still legitimately waiting on a
   model could be recovered and started a second time. */
const STALE_MINUTES = 3;

/* HARD TIMEOUTS on every external call a recording step makes. Without them one hung request holds the
   worker until the platform kills it (WORKER_RESOURCE_LIMIT / idle timeout), and because the queue is
   strictly one at a time nothing behind that recording moves until stale recovery fires. With them the
   request is aborted, the step fails CLEANLY with a named reason, the row is released (failed, retried
   later, counted as an attempt) and the next recording goes on. */
const AUDIO_FETCH_TIMEOUT_MS = Number(Deno.env.get("AUDIO_FETCH_TIMEOUT_MS") || 30000);
const GEMINI_TIMEOUT_MS = Number(Deno.env.get("GEMINI_TIMEOUT_MS") || 100000);
const OPENAI_TIMEOUT_MS = Number(Deno.env.get("OPENAI_TIMEOUT_MS") || 90000);

/* Runs fn with an AbortSignal that fires after ms. The signal covers the WHOLE exchange, response body
   included - a server that sends headers and then stalls mid-body is exactly the hang this exists for -
   so the body must be read inside fn. An abort is rethrown as a plain, readable error. */
async function withTimeout<T>(what: string, ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const signal = AbortSignal.timeout(ms);
  try {
    return await fn(signal);
  } catch (e) {
    if (signal.aborted) throw new Error(`${what} timed out after ${Math.round(ms / 1000)}s`);
    throw e;
  }
}

const MAX_STEPS_PER_TICK = Number(Deno.env.get("MAX_STEPS_PER_TICK") || 2);
const SOFT_BUDGET_MS = Number(Deno.env.get("SOFT_BUDGET_MS") || 60000);

const IN_FLIGHT = ["transcribing", "qa_running"];
const CLAIMABLE = ["pending", "qa_pending"];

const MIN_TRANSCRIPT_CHARS = 120;
const MIN_CHARS_PER_SECOND = 1.5;

const IVR_PATTERNS: RegExp[] = [
  /welcome\s+to\s+ja[iy]n\s+group[.,!]?/gi,
  /this\s+call\s+(?:will\s+be|is\s+being)\s+recorded\s+for\s+(?:monitoring\s+and\s+)?(?:training|quality)\s*(?:and\s+training\s*)?purposes?[.,!]?/gi,
  /please\s+wait\s+while\s+we\s+connect\s+your\s+call[.,!]?/gi,
  /please\s+hold\s+while\s+we\s+connect\s+you[.,!]?/gi,
];
function stripIvr(t: string): string {
  let out = String(t || "");
  for (const re of IVR_PATTERNS) out = out.replace(re, " ");
  return out.replace(/\s{2,}/g, " ").trim();
}
/* Priming the transcriber with the right spellings raises the odds; it does not guarantee them, so
   the ones that come back wrong every time are corrected here as well. The list has to cover what is
   actually MISHEARD - a rule mapping a word to itself only normalises capitalisation. */
const SPELLINGS: [RegExp, string][] = [
  [/\bpoylan\b/gi, "Pailan"], [/\bpoilan\b/gi, "Pailan"], [/\bpailaan\b/gi, "Pailan"],
  [/\bjems?\s+group\b/gi, "Jain Group"], [/\bgems?\s+group\b/gi, "Jain Group"],
  [/\bjoka\b/gi, "Joka"], [/\bjhoka\b/gi, "Joka"], [/\bjokha\b/gi, "Joka"],
  [/\bmadhyamgra?am\b/gi, "Madhyamgram"], [/\bmodhyomgram\b/gi, "Madhyamgram"],
  [/\bdoltola\b/gi, "Doltala"], [/\bdoltalla\b/gi, "Doltala"],
  [/\brajarhaat\b/gi, "Rajarhat"], [/\brajarhut\b/gi, "Rajarhat"],
  [/\bbarasaat\b/gi, "Barasat"], [/\bbarashat\b/gi, "Barasat"],
  [/\bnarendrapore\b/gi, "Narendrapur"],
  [/\bdream\s+gurukoo?l\b/gi, "Dream Gurukul"],
  [/\bdream\s+exotika\b/gi, "Dream Exotica"],
  [/\bdream\s+[ao]n[oa]nt[oa]\b/gi, "Dream Ananta"],
  /* "the new project near the airport" IS Dream Ananta (Phase 2 of Gurukul); write the name. */
  [/\b(?:the\s+)?new\s+project\s+(?:which\s+is\s+)?(?:near|nearby|beside|next\s+to|close\s+to)\s+(?:the\s+)?air\s?port\b/gi, "Dream Ananta"],
  [/\bnaya\s+project\s+(?:near|nearby)\s+(?:the\s+)?air\s?port\b/gi, "Dream Ananta"],
  [/\bdream\s+diamon[dt]\b/gi, "Dream Diamond"],
  [/\bdurba+r\s+banquets?\b/gi, "Durbaar Banquets"],
];
/* PROJECT SHORT FORMS, WRITTEN OUT. Agents say "DWC" on the call far more often than they say
   "Dream World City", and the judge downstream cannot match a two-letter token to a business unit.
   Note what this is: NOT a spelling correction but a rewrite of what was said, and it lands in the
   stored transcript. That is a deliberate trade and it is why the list is short.

   CASE-SENSITIVE, deliberately - these are initialisms and lowercase matches are ordinary words.
   FOUR SHORT FORMS ARE ABSENT ON PURPOSE, because each is a real word in these calls and expanding
   it would corrupt the transcript rather than clarify it:
     DD - a demand draft, said constantly on payment calls, not Dream Diamond.
     DO - the English "do".
     DA - "da"/"dada", and dearness allowance.
     DEC/DG - kept, but only behind a guard: "DEC 2027" is a date and a "DG set" is a generator.
   These four are handled in the QA prompt's glossary instead, where the judge can resolve them from
   context without anything being rewritten. */
const ABBREVIATIONS: [RegExp, string][] = [
  [/\bDWC\b/g, "Dream World City"],
  [/\bDV\b/g, "Dream Valley"],
  [/\bDRM\b/g, "Dream Residency Manor"],
  [/\bDEC\b(?!\s*\d)/g, "Dream Eco City"],
  [/\bDG\b(?!\s+[Ss]ets?\b)/g, "Dream Gurukul"],
];
function fixSpellings(t: string): string {
  let out = String(t || "");
  for (const [re, to] of SPELLINGS) out = out.replace(re, to);
  for (const [re, to] of ABBREVIATIONS) out = out.replace(re, to);
  return out;
}
function degenerateRepeat(text: string): { word: string; count: number; total: number } | null {
  const words = String(text || "").toLowerCase().replace(/[^a-zऀ-ॿঀ-৿ ]/g, " ")
    .split(/\s+/).filter(Boolean);
  if (words.length < 40) return null;
  const freq = new Map<string, number>();
  for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
  let top = "", n = 0;
  for (const [w, c] of freq) if (c > n) { top = w; n = c; }
  return n / words.length > 0.6 ? { word: top, count: n, total: words.length } : null;
}

const nowIso = () => new Date().toISOString();
const appNow = () => new Date(Date.now() + APP_TZ_OFFSET_MIN * 60e3);
const appToday = () => appNow().toISOString().slice(0, 10);
const appYesterday = () => new Date(appNow().getTime() - 864e5).toISOString().slice(0, 10);
const isDate = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
/* call_start_time and next_follow_up_date arrive as IST WALL CLOCK wearing a Z, so the components are
   read straight out of the string and never put through a timezone conversion. */
function fmtWallClock(v: string | null | undefined, withWeekday = false): string | null {
  const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return null;
  const [, y, mo, d, hh, mi] = m;
  const h = Number(hh), suffix = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const label = `${Number(d)} ${MONTHS[Number(mo) - 1]} ${y}, ${h12}:${mi} ${suffix}`;
  if (!withWeekday) return label;
  const wd = DAYS[new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d))).getUTCDay()];
  return `${label} (${wd})`;
}
function fmtWallDate(v: string | null | undefined): string | null {
  const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const [, y, mo, d] = m;
  const wd = DAYS[new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d))).getUTCDay()];
  return `${Number(d)} ${MONTHS[Number(mo) - 1]} ${y} (${wd})`;
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const BR_V1 = [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320,0];
const BR_V2 = [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160,0];
const SAMPLE_RATES: Record<number, number[]> = { 3:[44100,48000,32000], 2:[22050,24000,16000], 0:[11025,12000,8000] };
function estimateDurationSeconds(b: Uint8Array): number | null {
  let i = 0;
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) {
    i = 10 + (((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f));
  }
  for (; i < b.length - 4; i++) {
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) continue;
    const verBits = (b[i + 1] >> 3) & 0x03;
    const layer = (b[i + 1] >> 1) & 0x03;
    if (layer !== 0x01) continue;
    const brIdx = (b[i + 2] >> 4) & 0x0f;
    const srIdx = (b[i + 2] >> 2) & 0x03;
    const rates = SAMPLE_RATES[verBits];
    if (!rates || srIdx > 2) continue;
    const bitrate = (verBits === 3 ? BR_V1 : BR_V2)[brIdx];
    if (!bitrate) continue;
    return Math.round((b.length - i) * 8 / (bitrate * 1000));
  }
  return null;
}

type Check = { check: string; status: "pass" | "fail" | "skip"; detail: string };
type Turn = { timestamp: string; speaker: string; text: string };

function parseModelJson(raw: string): any | null {
  let s = String(raw || "").trim();
  if (s.startsWith("```")) s = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch { /* fall through */ }
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch { /* give up */ } }
  return null;
}
/* CALLS ANSWERED BY AN AI AGENT ARE LEFT OUT (23 Dec 2026). The customer's phone assistant picks up and
   talks like a person ("main unki assistant hoon"), so the call used to be judged as if the customer had
   spoken. Such a call is now "no conversation": not transcribed when the caller's own remark already says
   so, never judged, in no count. A call the assistant screened and then PUT THROUGH to the customer is a
   real conversation and is still judged.
   Keep AI_AGENT_REMARK in step with TRC_AI_AGENT_REMARK in src/core/34-crm-snapshot-qa.js. */
const AI_AGENT_REMARK = /^\W*(?:(?:always|some)\s+)?(?:(?:ai|a\.i\.?)\s*(?:voice\w*|call|ivr|forward\w*|msg|message|record\w*|assistant|agent|bot)|voice\s+ai)\b/i;
const isAiAgentRemark = (remarks: unknown) => {
  const t = String(remarks ?? "").trim();
  return t.length <= 40 && AI_AGENT_REMARK.test(t);
};
const AI_AGENT_SPOKEN = /assistant|\bA\.?I\b|call screening|record your name|এআই|অ্যাসিস্ট্যান্ট|एआई|असिस्टेंट/i;
/* Only the assistant and our agent spoke: the transcriber labels the assistant's lines "AI Assistant". */
const onlyAiAnswered = (turns: Turn[]) =>
  turns.some((t) => /^ai assistant$/i.test(t.speaker)) && !turns.some((t) => t.speaker === "Customer");

function normaliseTurns(v: unknown): Turn[] {
  if (!Array.isArray(v)) return [];
  const out: Turn[] = [];
  for (const t of v as any[]) {
    if (!t || typeof t !== "object") continue;
    const text = fixSpellings(stripIvr(String(t.text ?? "")));
    if (!text) continue;
    const rawSpeaker = String(t.speaker ?? "").trim();
    const speaker = /agent/i.test(rawSpeaker) ? "Agent"
      : /customer/i.test(rawSpeaker) ? "Customer"
      : (rawSpeaker || "Speaker");
    const ts = String(t.timestamp ?? "").trim();
    out.push({ timestamp: /^\d{1,2}:\d{2}(:\d{2})?$/.test(ts) ? ts : "", speaker, text });
  }
  return out;
}
const flattenTurns = (turns: Turn[]) =>
  turns.map((t) => (t.timestamp ? `[${t.timestamp}] ` : "") + t.speaker + ": " + t.text).join("\n");
const plainText = (turns: Turn[]) => turns.map((t) => t.text).join(" ");

const LANG_MAP: Record<string, string> = { hindi:"hi", english:"en", bengali:"bn", bangla:"bn", hi:"hi", en:"en", bn:"bn" };
function languagesFrom(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const out = Array.from(new Set(v.map((x) => LANG_MAP[String(x).trim().toLowerCase()]).filter(Boolean)));
  return out.length ? out : null;
}
const LANG_LABEL: Record<string, string> = { hi:"Hindi", en:"English", bn:"Bengali" };

async function fetchFeed(from: string, to: string): Promise<{ leads: any[]; text: string }> {
  let lastErr = "";
  for (let i = 0; i < FEED_ATTEMPTS; i++) {
    if (FEED_BACKOFF_MS[i]) await new Promise((r) => setTimeout(r, FEED_BACKOFF_MS[i]));
    try {
      const res = await crmFetch(`${FEED_URL}?from=${from}&to=${to}`, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`feed returned ${res.status}`);
      const text = await res.text();
      const body = JSON.parse(text);
      if (!Array.isArray(body)) throw new Error("feed did not return a JSON array");
      return { leads: body, text };
    } catch (e) {
      lastErr = String((e as any)?.message || e);
    }
  }
  throw new Error(lastErr || "feed fetch failed");
}

async function doSnapshot(db: DB, from: string, to: string, trigger: string) {
  let leads: any[], text: string;
  try {
    const got = await fetchFeed(from, to);
    leads = got.leads; text = got.text;
  } catch (e) {
    const error_text = String((e as any)?.message || e).slice(0, 500);
    const { data: current } = await db.schema("acc").from("crm_snapshots")
      .select("id, raw_sha").eq("snapshot_date", from).is("superseded_at", null).maybeSingle();
    if (!current) {
      await db.schema("acc").from("crm_snapshots").insert({
        snapshot_date: from, from_date: from, to_date: to, trigger,
        status: "failed", error_text, revision: 1,
      });
    }
    return j({ error: `CRM fetch failed after ${FEED_ATTEMPTS} attempts: ${error_text}`,
               existing_snapshot: current?.id ?? null }, 502);
  }

  const sha = await sha256Hex(text);
  const { data: current } = await db.schema("acc").from("crm_snapshots")
    .select("id, revision, raw_sha, status").eq("snapshot_date", from).is("superseded_at", null).maybeSingle();

  if (current && current.raw_sha === sha) {
    const norm = await db.rpc("crm_normalise_snapshot", { p_snapshot_id: current.id, p_tz_offset_min: APP_TZ_OFFSET_MIN });
    const q = await db.rpc("crm_build_queue", { p_snapshot_id: current.id, p_tz_offset_min: APP_TZ_OFFSET_MIN });
    return { snapshot_id: current.id, snapshot_date: from, unchanged: true,
             leads: leads.length, normalise: norm.data ?? norm.error?.message,
             queue: q.data ?? q.error?.message };
  }

  let revision = 1;
  if (current) {
    revision = Number(current.revision || 1) + 1;
    const { error } = await db.schema("acc").from("crm_snapshots")
      .update({ superseded_at: nowIso(), updated_at: nowIso() }).eq("id", current.id);
    if (error) return j({ error: "could not supersede the previous snapshot: " + error.message }, 500);
  }

  const { data: snap, error: insErr } = await db.schema("acc").from("crm_snapshots").insert({
    snapshot_date: from, from_date: from, to_date: to, trigger, revision,
    status: "fetched", raw: leads as any, raw_sha: sha, raw_bytes: text.length,
    lead_count: leads.length,
  }).select("id").single();
  if (insErr || !snap) {
    if (current) {
      await db.schema("acc").from("crm_snapshots")
        .update({ superseded_at: null, updated_at: nowIso() }).eq("id", current.id);
    }
    return j({ error: "could not store the CRM response: " + (insErr?.message || "no row returned") }, 500);
  }
  if (current) {
    await db.schema("acc").from("crm_snapshots")
      .update({ superseded_by: snap.id }).eq("id", current.id);
  }

  const norm = await db.rpc("crm_normalise_snapshot", { p_snapshot_id: snap.id, p_tz_offset_min: APP_TZ_OFFSET_MIN });
  if (norm.error) {
    await db.schema("acc").from("crm_snapshots")
      .update({ status: "failed", error_text: norm.error.message.slice(0, 500), updated_at: nowIso() })
      .eq("id", snap.id);
    return j({ error: "the response was stored but could not be normalised: " + norm.error.message,
               snapshot_id: snap.id }, 500);
  }
  const q = await db.rpc("crm_build_queue", { p_snapshot_id: snap.id, p_tz_offset_min: APP_TZ_OFFSET_MIN });
  if (q.error) {
    return j({ error: "the response was stored and normalised but the queue could not be built: " + q.error.message,
               snapshot_id: snap.id }, 500);
  }

  return { snapshot_id: snap.id, snapshot_date: from, from, to, revision,
           superseded: current?.id ?? null, timezone: APP_TZ_NAME,
           leads: leads.length, bytes: text.length,
           normalise: norm.data, queue: q.data };
}

async function transcribePhase(db: DB, item: any, geminiKey: string, geminiModel: string) {
  const attempt = Number(item.attempt_count || 0) + 1;
  const checks: Check[] = [];

  const failQueue = async (msg: string) => {
    const retryable = attempt < MAX_ATTEMPTS;
    await db.schema("acc").from("transcription_queue").update({
      status: "failed", fail_phase: "transcribe", attempt_count: attempt,
      last_error: msg.slice(0, 460) + (retryable ? ` [try ${attempt}, will retry]` : ` [try ${attempt}]`),
      finished_at: retryable ? null : nowIso(), updated_at: nowIso(),
    }).eq("id", item.id);
    return { follow_up_id: item.follow_up_id, phase: "transcribe", status: "failed", attempt, error: msg };
  };

  // ---- 1. already transcribed? THE deduplication check.
  const { data: existing } = await db.schema("acc").from("call_transcripts")
    .select("id, status, non_transcribable_reason").eq("recording_url", item.recording_url).maybeSingle();

  const saveTranscript = async (patch: Record<string, unknown>) => {
    const { data, error } = await db.schema("acc").from("call_transcripts").upsert({
      recording_url: item.recording_url,
      callid: item.callid || null,
      attempt_count: attempt,
      updated_at: nowIso(),
      ...(existing ? {} : {
        first_follow_up_id: item.follow_up_id,
        first_seen_date: item.call_date || item.snapshot_date || null,
      }),
      ...patch,
    }, { onConflict: "recording_url" }).select("id").single();
    if (error) throw new Error("could not save the transcript: " + error.message);
    return data.id as number;
  };

  if (existing && existing.status === "completed") {
    await db.schema("acc").from("transcription_queue").update({
      status: "qa_pending", transcript_id: existing.id, reused_transcription: true,
      last_error: null, fail_phase: null, updated_at: nowIso(),
    }).eq("id", item.id);
    return { follow_up_id: item.follow_up_id, phase: "transcribe", status: "skipped_existing",
             transcript_id: existing.id, reused: true };
  }
  if (existing && existing.status === "non_transcribable") {
    await db.schema("acc").from("transcription_queue").update({
      status: "skipped_existing", transcript_id: existing.id, reused_transcription: true,
      fail_phase: null, last_error: null, finished_at: nowIso(), updated_at: nowIso(),
    }).eq("id", item.id);
    return { follow_up_id: item.follow_up_id, phase: "transcribe", status: "non_transcribable",
             reused: true, reason: existing.non_transcribable_reason };
  }

  // ---- 1b. the caller's own remark says an AI agent answered: nothing to transcribe or judge.
  const { data: fuRemark } = await db.schema("acc").from("crm_followups")
    .select("remarks").eq("follow_up_id", item.follow_up_id).maybeSingle();
  if (isAiAgentRemark(fuRemark?.remarks)) {
    const why = `AI agent answered, not the customer (caller's remark: "${String(fuRemark!.remarks).trim()}")`;
    checks.push({ check: "human_conversation", status: "fail", detail: why + "." });
    const tid = await saveTranscript({ status: "non_transcribable", non_transcribable_reason: why,
      verification: checks, completed_at: nowIso() });
    await db.schema("acc").from("transcription_queue").update({
      status: "completed", transcript_id: tid, attempt_count: attempt,
      fail_phase: null, last_error: null, finished_at: nowIso(), updated_at: nowIso(),
    }).eq("id", item.id);
    return { follow_up_id: item.follow_up_id, phase: "transcribe", status: "non_transcribable", reason: why };
  }

  // ---- 2. the CRM's own duration, checked before a single byte of audio is fetched.
  const crmDur = item.fu_duration === null || item.fu_duration === undefined ? null : Number(item.fu_duration);
  if (MIN_DURATION_SECONDS > 0 && crmDur !== null && crmDur < MIN_DURATION_SECONDS) {
    checks.push({ check: "duration_floor", status: "fail",
      detail: `The CRM records this call as ${crmDur}s, under the ${MIN_DURATION_SECONDS}s floor. Not sent to a model.` });
    const tid = await saveTranscript({
      status: "non_transcribable", crm_duration: crmDur, verification: checks,
      non_transcribable_reason: `Too short to transcribe: the CRM records this call as ${crmDur} seconds, under the ${MIN_DURATION_SECONDS}s floor.`,
      completed_at: nowIso(),
    });
    await db.schema("acc").from("transcription_queue").update({
      status: "completed", transcript_id: tid, fail_phase: null, last_error: null,
      attempt_count: attempt, finished_at: nowIso(), updated_at: nowIso(),
    }).eq("id", item.id);
    return { follow_up_id: item.follow_up_id, phase: "transcribe", status: "non_transcribable", crm_duration: crmDur };
  }

  // ---- 3. the audio, into memory only.
  let audio!: Uint8Array, mimeType = "audio/mpeg";
  try {
    await withTimeout("The recording download", AUDIO_FETCH_TIMEOUT_MS, async (signal) => {
      const res = await fetch(item.recording_url, { signal });
      if (!res.ok) throw new Error(`recording fetch failed (HTTP ${res.status})`);
      /* Knowlarity serves these as "binary/octet-stream". octet-stream needs REPLACING, not exempting. */
      const served = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      mimeType = /^(audio|video)\/[a-z0-9.+-]+$/.test(served) ? served : "audio/mpeg";
      audio = new Uint8Array(await res.arrayBuffer());
    });
    if (audio.length < 1024) throw new Error(`recording is empty (${audio.length} bytes)`);
    if (audio.length > MAX_AUDIO_BYTES) throw new Error(`recording too large (${Math.round(audio.length/1048576)} MB)`);
  } catch (e) {
    return failQueue(String((e as any)?.message || e));
  }
  checks.push({ check: "recording_fetched", status: "pass",
    detail: `Fetched ${Math.round(audio.length/1024)} KB of ${mimeType}. The audio is held in memory for this one call and is never stored.` });

  const headerSeconds = estimateDurationSeconds(audio);
  const seconds = crmDur ?? headerSeconds;
  if (MIN_DURATION_SECONDS > 0 && crmDur === null && headerSeconds !== null && headerSeconds < MIN_DURATION_SECONDS) {
    checks.push({ check: "duration_floor", status: "fail",
      detail: `The CRM sent no duration and the audio header reads ~${headerSeconds}s, under the ${MIN_DURATION_SECONDS}s floor.` });
    const tid = await saveTranscript({
      status: "non_transcribable", duration_seconds: headerSeconds, crm_duration: null, verification: checks,
      non_transcribable_reason: `Too short to transcribe: the recording is only ~${headerSeconds}s, under the ${MIN_DURATION_SECONDS}s floor.`,
      completed_at: nowIso(),
    });
    await db.schema("acc").from("transcription_queue").update({
      status: "completed", transcript_id: tid, attempt_count: attempt,
      fail_phase: null, last_error: null, finished_at: nowIso(), updated_at: nowIso(),
    }).eq("id", item.id);
    return { follow_up_id: item.follow_up_id, phase: "transcribe", status: "non_transcribable", header_seconds: headerSeconds };
  }
  checks.push({ check: "duration", status: "pass",
    detail: `CRM duration ${crmDur ?? "(none)"}s; audio header ~${headerSeconds ?? "?"}s (the file includes ringing and any silence after hang-up).` });

  // ---- 4. Gemini. Listening only: no CRM data and no project figures are in this prompt.
  let rawText = "";
  try {
    const body = JSON.stringify({
      contents: [{ parts: [
        { text: TRANSCRIBE_PROMPT },
        { inline_data: { mime_type: mimeType, data: encodeBase64(audio) } },
      ] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        maxOutputTokens: 65536,
      },
    });
    const { gr, gj } = await withTimeout("The Gemini transcription call", GEMINI_TIMEOUT_MS, async (signal) => {
      const gr = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent`,
        { method: "POST", signal,
          headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey }, body });
      const gj = await gr.json().catch((e) => { if (signal.aborted) throw e; return {}; });
      return { gr, gj };
    });
    if (!gr.ok) throw new Error(`Gemini failed (${gr.status}): ${JSON.stringify(gj).slice(0, 300)}`);
    rawText = String(gj?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
    if (!rawText) {
      const why = gj?.candidates?.[0]?.finishReason;
      throw new Error(why ? `Gemini returned no text (finishReason: ${why})` : "Gemini returned nothing");
    }
  } catch (e) {
    return failQueue(String((e as any)?.message || e));
  }

  // ---- 5. validate BEFORE anything is saved as a success.
  const parsed = parseModelJson(rawText);
  if (!parsed || typeof parsed !== "object") {
    await saveTranscript({ status: "failed", last_error: "reply was not valid JSON",
      raw_reply: rawText.slice(0, 20000), model: geminiModel, verification: checks });
    return failQueue("Gemini did not return valid JSON");
  }
  const st = String(parsed.status || "").trim().toLowerCase();

  if (st === "non-transcribable" || st === "non_transcribable") {
    const why = String(parsed.reason || "").trim() || "No conversation";
    checks.push({ check: "human_conversation", status: "fail",
      detail: `The pre-check found no Agent-Customer conversation: ${why}.` });
    const tid = await saveTranscript({
      status: "non_transcribable", non_transcribable_reason: why, model: geminiModel,
      duration_seconds: headerSeconds, crm_duration: crmDur, verification: checks,
      raw_reply: null, completed_at: nowIso(),
    });
    await db.schema("acc").from("transcription_queue").update({
      status: "completed", transcript_id: tid, attempt_count: attempt,
      fail_phase: null, last_error: null, finished_at: nowIso(), updated_at: nowIso(),
    }).eq("id", item.id);
    return { follow_up_id: item.follow_up_id, phase: "transcribe", status: "non_transcribable", reason: why };
  }
  if (st !== "completed") {
    await saveTranscript({ status: "failed", last_error: `unrecognised status "${parsed.status}"`,
      raw_reply: rawText.slice(0, 20000), model: geminiModel, verification: checks });
    return failQueue(`invalid reply: unrecognised status "${parsed.status}"`);
  }

  const turns = normaliseTurns(parsed.transcript);
  if (!turns.length) {
    await saveTranscript({ status: "failed", last_error: "status was Completed but the transcript was empty",
      raw_reply: rawText.slice(0, 20000), model: geminiModel, verification: checks });
    return failQueue('invalid reply: status was "Completed" but the transcript was empty');
  }

  if (onlyAiAnswered(turns)) {
    const why = "AI agent answered, not the customer";
    checks.push({ check: "human_conversation", status: "fail", detail: why + "." });
    const tid = await saveTranscript({
      status: "non_transcribable", non_transcribable_reason: why, model: geminiModel,
      transcript: turns as any, transcript_text: flattenTurns(turns), turn_count: turns.length,
      duration_seconds: headerSeconds, crm_duration: crmDur, verification: checks,
      raw_reply: null, completed_at: nowIso(),
    });
    await db.schema("acc").from("transcription_queue").update({
      status: "completed", transcript_id: tid, attempt_count: attempt,
      fail_phase: null, last_error: null, finished_at: nowIso(), updated_at: nowIso(),
    }).eq("id", item.id);
    return { follow_up_id: item.follow_up_id, phase: "transcribe", status: "non_transcribable", reason: why };
  }

  /* THE CONTENT GUARDS. Shape validation is necessary and not sufficient. Do not remove these. */
  const body = plainText(turns);
  const degen = degenerateRepeat(body);
  if (degen) {
    const msg = `stuck-loop transcription ("${degen.word}" repeated ${degen.count} of ${degen.total} words)`;
    checks.push({ check: "human_conversation", status: "fail",
      detail: `${degen.count} of ${degen.total} words are just "${degen.word}" repeated - the model got stuck in a loop rather than genuinely hearing this call.` });
    await saveTranscript({ status: "failed", last_error: msg, raw_reply: rawText.slice(0, 20000),
      model: geminiModel, verification: checks, duration_seconds: headerSeconds, crm_duration: crmDur });
    return failQueue(msg);
  }
  const density = seconds ? body.length / seconds : null;
  const tooThin = body.length < MIN_TRANSCRIPT_CHARS
    || (density !== null && seconds! > MIN_DURATION_SECONDS && density < MIN_CHARS_PER_SECOND);
  if (tooThin) {
    const msg = `transcript too thin: ${body.length} characters for ~${seconds}s of audio`;
    checks.push({ check: "enough_speech", status: "fail",
      detail: `Only ${body.length} characters came back for ~${seconds}s of audio`
        + (density !== null ? ` (${Math.round(density*10)/10} per second, against 6-16 on a real transcript)` : "")
        + ". Too little to be a transcript of this call." });
    await saveTranscript({ status: "failed", last_error: msg, raw_reply: rawText.slice(0, 20000),
      model: geminiModel, verification: checks, duration_seconds: headerSeconds, crm_duration: crmDur });
    return failQueue(msg);
  }
  checks.push({ check: "enough_speech", status: "pass",
    detail: `${turns.length} turns, ${body.length} characters for ~${seconds ?? "?"}s of audio`
      + (density !== null ? ` (${Math.round(density*10)/10} per second)` : "") + "." });

  /* The transcriber was never told the name, so this stays an honest check. Informational, not fatal.
     A RUN where it almost never agrees is the alarm. */
  const heardName = String(parsed.customer_name || "").trim();
  const knownName = String(item.fu_lead_name || "").trim();
  if (heardName && heardName.toLowerCase() !== "none" && knownName) {
    const firstOf = (x: string) => (x.toLowerCase().replace(/[^a-z ]/g, " ").trim().split(/ +/)[0] || "");
    const a = firstOf(knownName), b = firstOf(heardName);
    const agrees = !!a && !!b && (a === b || knownName.toLowerCase().includes(b) || heardName.toLowerCase().includes(a));
    checks.push({ check: "name_matches_crm", status: agrees ? "pass" : "fail",
      detail: agrees
        ? `The name heard on the call ("${heardName}") matches the CRM record ("${knownName}").`
        : `The CRM has this lead as "${knownName}" but the call was transcribed as being with "${heardName}". One of the two is wrong; if many calls in a run disagree like this, the transcripts are not reliable.` });
  } else {
    checks.push({ check: "name_matches_crm", status: "skip",
      detail: knownName
        ? "No name was spoken aloud on the call, so there was nothing to check the CRM name against."
        : "The CRM holds no name for this lead, so there was nothing to check against." });
  }

  const tid = await saveTranscript({
    status: "completed", transcript: turns as any, transcript_text: flattenTurns(turns),
    turn_count: turns.length, languages: languagesFrom(parsed.languages),
    duration_seconds: headerSeconds, crm_duration: crmDur,
    heard_customer_name: heardName && heardName.toLowerCase() !== "none" ? heardName : null,
    non_transcribable_reason: null, verification: checks, model: geminiModel,
    last_error: null, raw_reply: null, completed_at: nowIso(),
  });
  await db.schema("acc").from("transcription_queue").update({
    status: "qa_pending", transcript_id: tid, attempt_count: attempt,
    fail_phase: null, last_error: null, updated_at: nowIso(),
  }).eq("id", item.id);
  return { follow_up_id: item.follow_up_id, phase: "transcribe", status: "completed",
           transcript_id: tid, turns: turns.length, characters: body.length };
}

/* THE LEAD'S EARLIER CALLS, assembled from the two tables that already hold them: crm_followups is
   the full lead history (a repeated recording is never transcribed twice, but its follow-up still has
   a row there, so nothing drops out of the story) and followup_qa carries whatever this pipeline has
   already concluded about those same calls.

   EARLIER means earlier, not "lower id". Rows are ordered on communication_time where both rows have
   one and on follow_up_id otherwise, so a back-dated follow-up entered late cannot smuggle itself in
   as history for a call that happened before it. */
async function priorCallsFor(db: DB, leadId: number, current: {
  follow_up_id: number; communication_time?: string | null; call_date?: string | null;
}): Promise<PriorCall[]> {
  const { data: rows } = await db.schema("acc").from("crm_followups")
    .select("follow_up_id, communication_time, call_date, call_start_text, status, remarks")
    .eq("lead_id", leadId).limit(200);
  if (!rows || !rows.length) return [];

  /* THE SAME ORDER acc.lead_level_progress_v USES - communication_time with nulls FIRST, then
     follow_up_id. It has to be the same: that view is where prior_max_status comes from, and a
     history list ordered differently from the ladder it is quoted beside would contradict it. */
  const ms = (r: any) => {
    const t = r.communication_time || null;
    if (!t) return -Infinity;
    const n = Date.parse(String(t));
    return Number.isFinite(n) ? n : -Infinity;
  };
  const before = (r: any, cur: any) => {
    const a = ms(r), b = ms(cur);
    return a !== b ? a < b : Number(r.follow_up_id) < Number(cur.follow_up_id);
  };
  const earlier = (rows as any[])
    .filter((r) => Number(r.follow_up_id) !== Number(current.follow_up_id) && before(r, current))
    .sort((x, y) => ms(x) - ms(y) || Number(x.follow_up_id) - Number(y.follow_up_id));
  if (!earlier.length) return [];

  const ids = earlier.map((r) => Number(r.follow_up_id));
  const { data: qa } = await db.schema("acc").from("followup_qa")
    .select("follow_up_id, ai_assessed_status, mismatch_type").in("follow_up_id", ids);
  const byId = new Map<number, any>();
  for (const q of (qa || []) as any[]) byId.set(Number(q.follow_up_id), q);

  return earlier.map((r) => {
    const q = byId.get(Number(r.follow_up_id));
    return {
      follow_up_id: Number(r.follow_up_id),
      call_date_label: fmtWallDate(r.call_start_text)
        ?? (r.call_date ? fmtWallDate(String(r.call_date) + "T00:00") : null),
      crm_status: r.status ?? null,
      ai_assessed_status: q?.ai_assessed_status ?? null,
      mismatch_type: q?.mismatch_type ?? null,
      remarks: r.remarks ?? null,
    } as PriorCall;
  });
}

/* STATUSES THAT MEAN THE LEAD HAS ALREADY CLEARED THE QUALIFICATION BAR. The database ranks these
   for us - acc.crm_status_rank puts Fresh 1, In Follow Up 2, Qualified 3, Site Visited 4, OV 5,
   Booked 6 - and rank >= 3 is the bar. This function is the fallback for the handful of statuses the
   ranker returns null for because they are written per visit date ("Repeat Site Visited on 11/04/26")
   and so cannot be a fixed enum entry. A lead that has been to the site has plainly qualified. */
const QUALIFIED_RANK = 3;
function isQualifiedOnwards(status: string | null): boolean {
  const s = String(status || "").trim();
  if (!s) return false;
  return s === "Qualified" || s === "OV" || s === "Booked"
    || /^(repeat\s+)?site visit(ed)?\b/i.test(s);
}

/* THE RATCHET, READ OFF THE LEAD'S OWN HISTORY. Qualification only moves forward: once a lead has
   met the bar, a later call can carry it on as Qualified or close it as Lost, but it cannot put it
   back to In Follow Up. In real life the agent keeps working a qualified lead - a new callback date
   and fresh remarks are the correct way to do that - and the audit was reading that as the lead
   slipping back, which is what produced the false "qualified but should not have been qualified"
   flags this change exists to remove.

   WHETHER the lead was already qualified comes from acc.followup_timeline_v's prior_max_status: the
   highest rank this lead reached BEFORE this follow-up, computed by the same view the dashboard's
   own "Status regressed" tag is derived from, so the two cannot disagree. The per-call list is only
   consulted for the statuses that view ranks null.

   ONCE THE CRM HAS CALLED A LEAD QUALIFIED, THAT IS FINAL - there used to be an exception here for a
   qualification an earlier audit flagged unsupported, withholding the ratchet from that lead on every
   later call. In practice that made a large share of already-qualified leads read "In Follow Up"
   again on every subsequent call, which is exactly the downgrade this whole feature exists to stop.
   The flag on the ORIGINAL qualifying call still stands on its own row for a human to act on - it is
   only later calls that no longer re-litigate it. */
function priorQualificationFrom(prior: PriorCall[],
                                progress: { prior_max_rank?: number | null; prior_max_status?: string | null } | null):
  PriorQualification | null {
  const ladderRank = Number(progress?.prior_max_rank ?? NaN);
  const byLadder = Number.isFinite(ladderRank) && ladderRank >= QUALIFIED_RANK;

  /* Newest first: the most recent qualification is the one that governs this call. */
  for (let i = prior.length - 1; i >= 0; i--) {
    const p = prior[i];
    const byAudit = String(p.ai_assessed_status || "").trim() === "Qualified";
    const byCrm = isQualifiedOnwards(p.crm_status);
    if (!byAudit && !byCrm) continue;
    return { qualified: true, sound: true, follow_up_id: p.follow_up_id,
      call_date_label: p.call_date_label, source: byAudit ? "audit" : "crm",
      note: byAudit
        ? "the audit of that call read it as Qualified on the conversation's own evidence"
        : `the CRM logged that follow-up as "${p.crm_status}"` };
  }

  /* The ladder says the bar was cleared but no individual row matched - a status this function's
     fallback does not name, on a lead whose history rows were trimmed. Trust the ladder. */
  if (byLadder) {
    return { qualified: true, sound: true, follow_up_id: null, call_date_label: null,
      source: "ladder",
      note: `the CRM's own history has this lead reaching "${progress?.prior_max_status || "Qualified"}" before this call` };
  }
  return prior.length ? { qualified: false, sound: false, follow_up_id: null, call_date_label: null,
    source: null, note: "no earlier call took this lead past In Follow Up" } : null;
}

/* The five mismatch categories, derived HERE from the two statuses rather than trusted from the
   model's own field - and now with the ratchet applied to the model's verdict first. The prompt
   states the rule as well, but a prompt is a request and this is the guarantee: an "In Follow Up"
   verdict on a soundly qualified lead is lifted back to Qualified before anything is compared or
   counted, so the dashboard cannot show the downgrade the CRM is not allowed to make. Lost is
   untouched - a qualified lead CAN die, and closing the door is the one move that still counts. */
function deriveStatusMatch(crmStatus: string | null, ai: string | null,
                           prior: PriorQualification | null, visitPending: boolean):
  { status_match: boolean | null; mismatch_type: string | null; note: string;
    effective_status: string | null; ratcheted: boolean } {
  const crm = String(crmStatus || "").trim();
  const model = String(ai || "").trim();
  const ratcheted = model === "In Follow Up" && !!prior && prior.qualified && prior.sound;
  const a = ratcheted ? "Qualified" : model;
  const ratchetNote = ratcheted
    ? ` The call itself read as "In Follow Up", but this lead was already qualified on ${
        prior?.call_date_label || "an earlier call"} and a qualified lead is not put back into
follow-up - a next follow-up date and remarks are the normal way to work one - so the assessment is
carried forward as Qualified.`.replace(/\s+/g, " ")
    : "";
  const done = (r: { status_match: boolean | null; mismatch_type: string | null; note: string }) =>
    ({ ...r, note: r.note + ratchetNote, effective_status: a || null, ratcheted });

  if (!a) {
    return done({ status_match: null, mismatch_type: null,
      note: "The conversation did not establish an outcome, so it neither agrees nor disagrees with the CRM." });
  }
  /* By requirement (2026-10-02): an Unclear call is NOT a mismatch. When the AI cannot judge the real
     status from the call there is nothing to compare the CRM with, so it neither agrees nor disagrees
     (this reverses the 2026-09-23 rule that counted it as ai_status_unclear). */
  if (a === "Unclear") {
    return done({ status_match: null, mismatch_type: null,
      note: "The call did not establish a clear outcome, so it neither agrees nor disagrees with the CRM - not counted as a mismatch." });
  }
  if (!["Lost", "Qualified", "In Follow Up"].includes(crm)) {
    return done({ status_match: null, mismatch_type: null,
      note: `CRM status "${crm || "(none)"}" is outside the four mismatch categories, so no status verdict was counted.` });
  }
  if (crm === a) {
    return done({ status_match: true, mismatch_type: null,
      note: `The CRM has this follow-up as "${crm}" and the call agrees.` });
  }
  if (crm === "Lost") {
    return done({ status_match: false, mismatch_type: "lost_should_not_have_been_lost",
      note: `The CRM marked this follow-up Lost, but the call reads as "${a}" - the lead was written off while still live.` });
  }
  if (crm === "Qualified") {
    return done({ status_match: false, mismatch_type: "qualified_should_not_have_been_qualified",
      note: `The CRM marked this follow-up Qualified, but the call does not carry the evidence to qualify the lead (it reads as "${a}").` });
  }
  if (a === "Lost") {
    return done({ status_match: false, mismatch_type: "in_followup_should_have_been_lost",
      note: "The CRM still has this lead In Follow Up, but on the call the customer closed the door - the team is chasing a closed lead." });
  }
  /* By requirement (2026-09-18, narrowed 2026-09-21): a lead that qualifies and wants to buy, but
     simply has not been able to fix a site-visit date, is not a CRM ERROR to surface - "In Follow Up"
     is a reasonable working label for exactly that state, not a downgrade. But that carve-out only
     holds for a lead that has ALREADY cleared the qualification bar on some earlier call (the same
     ratchet history checked above) - a lead with no such history has not "gone back into follow-up",
     it has never reached Qualified at all, so this call would be its first qualification and the CRM
     genuinely needs to be told, not excused. Without this guard, a lead with zero Qualified history
     was showing "Qualified (visit pending)" as if it were a settled match. */
  const priorQualified = !!prior && prior.qualified && prior.sound;
  if (a === "Qualified" && visitPending && priorQualified) {
    return done({ status_match: true, mismatch_type: null,
      note: "The lead qualifies and wants to buy, but the site visit itself has not been fixed yet - the CRM's In Follow Up is a fair working label for that, not an error to flag." });
  }
  return done({ status_match: false, mismatch_type: "in_followup_should_have_been_qualified",
    note: ratcheted
      ? "The CRM logged this follow-up as In Follow Up on a lead that had already been qualified - a qualified lead is worked with a callback date, not put back into follow-up."
      : "The CRM has this lead In Follow Up, but the call meets the qualification test - it should be moved on." });
}

function qaScoreFor(qa: unknown): number | null {
  if (!Array.isArray(qa) || !qa.length) return null;
  let got = 0, counted = 0;
  for (const p of qa as any[]) {
    const s = String(p?.status || "").toLowerCase();
    if (s === "not applicable") continue;
    counted++;
    if (s === "pass") got += 1; else if (s === "partial") got += 0.5;
  }
  return counted ? Math.round((got / counted) * 100) : null;
}

/* Flattens one named point out of the six-point agent_qa array into its own scalar column, the same
   reason pitch_status/remarks_status/etc exist beside their own jsonb blobs: a plain column is what
   the transcription list's filter dropdowns can actually query, where a value buried inside a jsonb
   array cannot. */
function agentQaStatusFor(qa: unknown, point: string): string | null {
  if (!Array.isArray(qa)) return null;
  const hit = (qa as any[]).find((p) => String(p?.point || "").trim() === point);
  return hit ? String(hit.status || "").trim() || null : null;
}

/* THE JUDGE CALL - OPENAI. Text in, JSON out: no audio ever reaches this stage, and there is no
   transcript field in its output, which is why the project catalogue is safe in this prompt and was
   not safe in the old single-call design.

   `json_object` and not `json_schema`. Structured Outputs would have to restate the contract in
   strict JSON Schema, and this contract is nullable unions and a `null` member inside an enum -
   expressible only by relaxing it, which trades a real guarantee for a nominal one. So the shape is
   stated in the prompt (QA_OUTPUT_SHAPE) and enforced where it can be enforced honestly: qaPhase
   refuses and retries any reply missing one of the seven assessments, and nothing half-formed is saved.
   `json_object` still removes the failure this pipeline actually sees - prose or a code fence around
   the JSON.

   temperature 0 is what makes two runs over the same call comparable; a reasoning model does not
   take it, and does not need it. */
async function callOpenAiQa(key: string, model: string, system: string, user: string): Promise<string> {
  const reasoning = isReasoningModel(model);
  const { res, out } = await withTimeout("The OpenAI QA call", OPENAI_TIMEOUT_MS, async (signal) => {
    const res = await fetch(`${OPENAI_URL}/chat/completions`, {
      method: "POST", signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: { type: "json_object" },
        ...(reasoning
          ? { max_completion_tokens: QA_MAX_TOKENS }
          : { temperature: 0, max_tokens: QA_MAX_TOKENS }),
      }),
    });
    const out = await res.json().catch((e) => { if (signal.aborted) throw e; return {}; });
    return { res, out };
  });
  if (!res.ok) {
    throw new Error(`OpenAI QA failed (${res.status}): ${String((out as any)?.error?.message || JSON.stringify(out)).slice(0, 300)}`);
  }
  const choice = (out as any)?.choices?.[0];
  const text = String(choice?.message?.content || "").trim();
  if (!text) {
    const why = choice?.finish_reason;
    /* The output budget names itself rather than arriving as "invalid JSON", because the fix is
       QA_MAX_TOKENS and no number of retries will produce a different outcome. */
    if (why === "length") {
      throw new Error(`OpenAI QA ran out of output budget (${QA_MAX_TOKENS} tokens) before finishing the JSON - raise QA_MAX_TOKENS`);
    }
    if (why === "content_filter") throw new Error("OpenAI QA refused the transcript (content_filter)");
    throw new Error(why ? `OpenAI QA returned no text (finish_reason: ${why})` : "OpenAI QA returned nothing");
  }
  /* A reply cut off mid-JSON parses as nothing useful, so say why here rather than letting it look
     like a malformed model. */
  if (choice?.finish_reason === "length") {
    throw new Error(`OpenAI QA ran out of output budget (${QA_MAX_TOKENS} tokens) mid-reply - raise QA_MAX_TOKENS`);
  }
  return text;
}

/* ------------------------------------------------- OFFER PITCH CHECKS (rule of 10 Dec 2026)
   Three offers, one rule. The offer must be pitched on EVERY call made by a LEVEL 1 pre-sales caller
   on which a PROPER CONVERSATION happened - the agent reached the customer and actually talked the
   project through - whatever the CRM status of that call is. A proper conversation in which the agent
   never brought up the offer is a FAIL: that is the fault this check exists to catch. A call that was
   not a proper conversation (busy, call back later, wrong number, cut off, a one-line reminder) is
   Not Applicable, as is every call by a caller who is not Level 1, and every call on which the CRM marks
   the lead Lost (the offer is never checked for Lost leads).
   - Ananta LAUNCH OFFER: only leads whose CRM source is a "Launch Offer" ad. Every other Ananta lead
     shows the point as Not Applicable, saying which source it came in on.
   - Ananta EMI OFFER: only Ananta leads whose CRM source has "EMI" in its name ("EMI Video", "EMI
     Image"). Every other lead is left untouched (null) - the point exists only for EMI leads.
   - Dream World City SPOT BOOKING OFFER: every Dream World City lead, whatever its source (11 Dec 2026).
   WHEN THE OFFER IS DUE (11 Dec 2026):
   - Launch offer: the customer's preferred LOCATION and BUDGET both match the project, OR the customer
     directly agrees to a SITE VISIT.
   - EMI offer and spot booking: (1) the BUDGET has been properly discussed on the call - the offer is
     never pitched before the budget (an offer pitched before the budget is at best Partial); OR (2) the
     customer wants to go straight to a SITE VISIT without the other details - the offer must still be
     told. (3) If the offer was already pitched to this lead on an earlier call (an earlier call's verdict
     is Pass/Partial, or the customer says they were told already), it may be skipped: Not Applicable.
     (4) A conversation that covered every key point (location, budget, size, possession) must have
     pitched the offer - if not, Fail.
   When the offer is not due, the call is Not Applicable.
   Level 1 = anyone on acc.crm_presales_personnel except the Level 2 callers and mgr.presales (keep
   OFFER_LEVEL2_EMAILS in step with TRC_LEVEL2_EMAILS in src/core/35-transcription-lead-story.js).
   Each runs after the main QA is saved, so it can never fail or change the main assessment. */
const OFFER_LEVEL2_EMAILS = ["jaingroupcaller9@thejaingroup.com", "jaingroupcaller6@thejaingroup.com", "jaingroupcaller8@thejaingroup.com"];
const OFFER_EXCLUDED_EMAILS = ["mgr.presales@thejaingroup.com"];

const LAUNCH_OFFER_SOURCE_ID = "20741";
/* A Launch Offer lead = any CRM source whose NAME contains "launch offer" ("Launch Offer - Image",
   "Launch Offer - Motion Graphics", ...). The id is kept only as a fallback for a nameless source. */
const isLaunchOfferSource = (sourceId: unknown, sourceName: unknown) =>
  /launch\s*offer/i.test(String(sourceName ?? "")) || String(sourceId ?? "").trim() === LAUNCH_OFFER_SOURCE_ID;
const isAnanta = (bu: unknown) => String(bu ?? "").toLowerCase().includes("ananta");
const isAnantaEmiLead = (businessUnit: unknown, sourceName: unknown) =>
  isAnanta(businessUnit) && /\bemi\b/i.test(String(sourceName ?? ""));
const isDwc = (bu: unknown) => /world\s*city/i.test(String(bu ?? ""));

async function callerLevel(db: DB, personnelEmail: unknown): Promise<number> {
  const email = String(personnelEmail ?? "").trim().toLowerCase();
  if (!email || OFFER_EXCLUDED_EMAILS.includes(email)) return 0;
  if (OFFER_LEVEL2_EMAILS.includes(email)) return 2;
  const { data: pp } = await db.schema("acc").from("crm_presales_personnel")
    .select("email").ilike("email", email).maybeSingle();
  return pp ? 1 : 0;
}

/* The EMI offer's terms, from the JainE Reckoner (an Ananta offer or sales note mentioning EMI). Until
   they are entered there, the judge checks the pitch, not the numbers. */
async function anantaEmiTerms(db: DB): Promise<string | null> {
  try {
    const { data: proj } = await db.schema("rk").from("projects").select("id").eq("code", "ANANTA").eq("archived", false);
    const ids = (proj || []).map((p: any) => p.id);
    if (!ids.length) return null;
    const [{ data: offers }, { data: notes }] = await Promise.all([
      db.schema("rk").from("offers").select("title, details").in("project_id", ids).eq("archived", false),
      db.schema("rk").from("sales_notes").select("title, body").in("project_id", ids).eq("archived", false),
    ]);
    const lines = [
      ...(offers || []).filter((o: any) => /\bemi\b/i.test(`${o.title} ${o.details ?? ""}`))
        .map((o: any) => `- ${o.title}${o.details ? ": " + o.details : ""}`),
      ...(notes || []).filter((n: any) => /\bemi\b/i.test(`${n.title ?? ""} ${n.body}`))
        .map((n: any) => `- ${n.title ? n.title + ": " : ""}${n.body}`),
    ];
    return lines.length ? lines.join("\n") : null;
  } catch { return null; }
}

type OfferKind = "launch" | "emi" | "spot";
const OFFER_LABEL: Record<OfferKind, string> = {
  launch: "Dream Ananta launch offer", emi: "Dream Ananta EMI offer", spot: "Dream World City spot booking offer",
};

function offerPrompt(kind: OfferKind, emiTerms: string | null): string {
  // Every offer has a "due" step: launch = location + budget match or site visit; EMI / spot = budget
  // discussed or a direct site visit, and not already pitched on an earlier call.
  const budgetRule = kind !== "launch";
  const project = kind === "spot" ? "Dream World City" : "Dream Ananta";
  const what = kind === "launch"
    ? `THE OFFER: a LAUNCH OFFER is running on Dream Ananta, on a limited number of units. This lead enquired
through the Dream Ananta "Launch Offer" advertisement. Dream Ananta is Phase 2 of Dream Gurukul, so an
agent who calls it "Gurukul" or "Gurukul Phase 2" while pitching the offer still counts. The offer's
terms are not given to you, so do NOT treat a specific discount figure the agent quotes as verified or
as a failure: judge the pitch, not the number.
- Pass: the agent clearly told the customer a launch offer is running on Dream Ananta on limited units.
- Partial: only mentioned in passing, or without saying it is limited, or the customer was left unsure.
- Fail: never mentioned, or misrepresented (presented as running on another project, or as unlimited).`
    : kind === "emi"
    ? `THE OFFER: an EMI OFFER on Dream Ananta. This lead enquired through the Dream Ananta EMI offer
advertisement. Dream Ananta is Phase 2 of Dream Gurukul, so "Gurukul" / "Gurukul Phase 2" still counts.
${emiTerms
  ? `APPROVED EMI OFFER TERMS (JainE Reckoner - the source of truth):\n${emiTerms}\nAny EMI amount, tenure, bank or condition the agent states must agree with these terms.`
  : `The offer's exact terms are not given to you, so do NOT treat a specific EMI amount, tenure or
condition the agent quotes as verified or as a failure: judge the pitch, not the number.`}
- Pass: the agent clearly told the customer about the EMI offer on Dream Ananta${emiTerms ? ", and what was said agrees with the approved terms" : ""}.
- Partial: only mentioned in passing or vaguely, or the customer was left unsure what it is${emiTerms ? ", or one detail was off" : ""}.
- Fail: never mentioned, or misrepresented (presented as running on another project, or on terms ${emiTerms ? "that contradict the approved ones" : "that are plainly not an EMI offer"}).`
    : `THE OFFER: the Dream World City SPOT BOOKING OFFER (ready to move, Pailan / Joka) - a customer who books
on the spot (for example on the day of the site visit) gets an extra benefit (free open car parking),
and the offer is time-limited. It does NOT apply to 1BHK flats. Do NOT treat a specific figure the
agent quotes as verified or as a failure: judge the pitch, not the number.
- Pass: the agent clearly told the customer that booking on the spot / at the site visit gets the
  benefit (free parking or similar wording).
- Partial: only hinted at ("there is an offer" with no explanation, or no link to booking on the
  spot), or the customer was left unsure what it is.
- Fail: never mentioned, or misrepresented (offered on a 1BHK, or presented as a permanent benefit).
- The ONE extra Not Applicable: the customer wants a 1BHK and nothing else, where the offer does not apply.`;
  return `You review one sales call of Jain Group (real estate, Kolkata). The agent is a LEVEL 1 pre-sales caller.
Company rule: on every call where a PROPER CONVERSATION happens and the offer is due (STEP 2), a Level 1 agent MUST pitch the offer
below - whatever the outcome of the call or its CRM status.

STEP 1 - WAS THIS A PROPER CONVERSATION? true when the agent reached the customer and actually talked
the project through with them: the customer engaged, and the agent discussed their requirement or the
project's details (configuration, price, location, possession, amenities, a site visit). false when it
was not: wrong number, customer busy / driving / "call me later", call cut off, the customer refused to
talk, or only a one-line exchange (a quick reminder, a missed-call callback with no discussion). Decide
this on its own, before looking at the offer.
${budgetRule ? `
STEP 2 - ONLY IF IT WAS A PROPER CONVERSATION: WAS THE OFFER DUE ON THIS CALL?
  (a) budget_discussed: the customer's BUDGET was properly discussed on this call - the customer gave
      a budget, or the agent asked and got a clear answer, or the price was discussed against what the
      customer can spend. Only mentioning a price list with no word from the customer is not enough.
      The company rule: an offer is NEVER pitched before the budget has been discussed.
  (b) site_visit_agreed: the customer wants to go directly to a SITE VISIT (agreed to visit, fixed a
      day or time, "I will come and see"), even if other details were not discussed. Then the offer
      must still be told to them.
  (c) all_points_covered: the conversation covered all the key points - location, budget, preferred
      size (square feet / configuration) and possession timeline. When true, the offer was certainly due.
  (d) already_told_before: the transcript shows the customer was ALREADY told about this offer on an
      earlier call ("you told me about the offer last time", the agent says "as I told you, the offer...").
      Then it may be skipped on this call.
offer_due is true when (a) or (b) or (c) is true AND (d) is false; otherwise false.

STEP 3 - ONLY IF offer_due IS TRUE: did the agent pitch the offer, correctly?
If the agent brought up the offer BEFORE the budget was discussed (and the customer had not asked to go
straight to a site visit), the pitch is out of order: at best Partial.` : `
STEP 2 - ONLY IF IT WAS A PROPER CONVERSATION: WAS THE OFFER DUE ON THIS CALL? The offer is owed only
when at least one of these is true on this call:
  (a) location_budget_match: the customer's preferred location AND budget BOTH match ${project} - the
      customer said (or clearly accepted) that the location suits them and that the price / budget
      discussed fits. Only one of the two matching is not enough.
  (b) site_visit_agreed: the customer directly agreed to visit the site (fixed or accepted a visit,
      "yes I will come", a day or time for the visit).
offer_due is true when (a) or (b) is true, otherwise false. Decide this before judging the pitch.

STEP 3 - ONLY IF offer_due IS TRUE: did the agent pitch the offer, correctly?`}
${what}
A proper conversation in which the agent pitched the project but never brought up the offer is FAIL -
that is exactly the fault this check exists to catch. Base the status only on what the transcript shows
was said; give no credit for anything not said. Pitching other projects as well is fine.

Reply with JSON only:
{ "proper_conversation": true | false,${budgetRule ? `
  "budget_discussed": true | false,
  "site_visit_agreed": true | false,
  "all_points_covered": true | false,
  "already_told_before": true | false,
  "offer_due": true | false,` : `
  "location_budget_match": true | false,
  "site_visit_agreed": true | false,
  "offer_due": true | false,`}
  "status": "Pass" | "Partial" | "Fail" | "Not Applicable",
  "evidence": "<short quote from the transcript, or empty>",
  "notes": "<one or two sentences: was it a proper conversation, was the offer due (${budgetRule ? "budget discussed, direct site visit, or already told before" : "location + budget match, or site visit agreed"}), and was the offer pitched>" }
"status" is "Not Applicable" whenever proper_conversation is false or offer_due is false.`;
}

const OFFER_COLUMNS: Record<OfferKind, [string, string]> = {
  launch: ["launch_offer_check", "launch_offer_status"],
  emi: ["emi_offer_check", "emi_offer_status"],
  spot: ["spot_booking_check", "spot_booking_status"],
};

/* Rule 3 (11 Dec 2026): an EMI / spot-booking offer already pitched to the lead (Pass or Partial) on an
   EARLIER call need not be pitched again. Earlier = a lower follow_up_id of the same lead. */
async function earlierOfferPitch(db: DB, kind: OfferKind, leadId: unknown, followUpId: number) {
  if (leadId == null) return null;
  const statusCol = OFFER_COLUMNS[kind][1];
  const { data } = await db.schema("acc").from("followup_qa")
    .select(`follow_up_id, call_date, ${statusCol}`)
    .eq("lead_id", leadId as any).lt("follow_up_id", followUpId).in(statusCol, ["Pass", "Partial"])
    .order("follow_up_id", { ascending: false }).limit(1);
  const r: any = (data || [])[0];
  return r ? { follow_up_id: Number(r.follow_up_id), call_date: r.call_date ?? null, status: String(r[statusCol]) } : null;
}

/* Returns what was stored, or null when the call is outside the audience (or has no transcript yet).
   Throws only on a judge failure, which leaves the columns null so the backfill action can redo it. */
async function offerPitchCheck(kind: OfferKind, db: DB, followUpId: number, openaiKey: string, qaModel: string) {
  const { data: fu } = await db.schema("acc").from("crm_followups")
    .select("follow_up_id, lead_id, business_unit_name, personnel_email, personnel_name, recording_url, status")
    .eq("follow_up_id", followUpId).maybeSingle();
  if (!fu) return null;
  const { data: lead } = await db.schema("acc").from("crm_leads")
    .select("business_unit_name, source_id:raw->>source_id, source_name:raw->>source_name")
    .eq("lead_id", fu.lead_id).maybeSingle();
  const bu = fu.business_unit_name ?? (lead as any)?.business_unit_name;
  const sourceId = String((lead as any)?.source_id ?? "").trim() || null;
  const sourceName = (lead as any)?.source_name ?? null;

  if (kind === "launch" && !isAnanta(bu)) return null;
  if (kind === "emi" && !isAnantaEmiLead(bu, sourceName)) return null;
  if (kind === "spot" && !isDwc(bu)) return null;

  const email = String(fu.personnel_email ?? "").trim().toLowerCase();
  const level = await callerLevel(db, email);
  const who = fu.personnel_name || email || "no caller recorded";
  const base = { level: level || null, personnel_email: email || null, crm_status: fu.status ?? null,
                 source_id: sourceId, source_name: sourceName, rule: "level1_proper_conversation" };
  const label = OFFER_LABEL[kind];

  let check: Record<string, unknown>;
  let earlier: { follow_up_id: number; call_date: string | null; status: string } | null = null;
  if (kind === "launch" && !isLaunchOfferSource(sourceId, sourceName)) {
    check = { ...base, status: "Not Applicable",
      notes: sourceId
        ? `This lead came in on "${sourceName || "source " + sourceId}" (source ${sourceId}), not a Launch Offer source - the launch offer is only checked for Launch Offer leads.`
        : "The CRM sent no source for this lead, so it is not a Launch Offer lead - the launch offer is not checked." };
  } else if (String(fu.status ?? "").trim().toLowerCase() === "lost") {
    /* A lead closed as Lost on this call is never checked for the offer (10 Dec 2026). "Lost, then
       Reopened" is a live lead and is still checked. */
    check = { ...base, status: "Not Applicable",
      notes: `The lead is marked Lost on this call - the ${label} is not checked for Lost leads.` };
  } else if (level !== 1) {
    check = { ...base, status: "Not Applicable",
      notes: `This call was made by ${level === 2 ? "a Level 2 caller" : "someone who is not a Level 1 pre-sales caller"} (${who}) - the ${label} is only checked on Level 1 calls.` };
  } else if (kind !== "launch" && (earlier = await earlierOfferPitch(db, kind, fu.lead_id, followUpId))) {
    // Rule 3 (11 Dec 2026): already pitched to this lead on an earlier call - may be skipped now.
    check = { ...base, status: "Not Applicable", rule: "level1_proper_conversation_offer_due",
      already_pitched_on: earlier.follow_up_id, already_pitched_date: earlier.call_date ?? null,
      notes: `The ${label} was already pitched to this lead on an earlier call (${earlier.call_date || "call " + earlier.follow_up_id}, ${earlier.status}) - it may be skipped on later calls.` };
  } else {
    const { data: tr } = await db.schema("acc").from("call_transcripts")
      .select("status, transcript_text").eq("recording_url", fu.recording_url).maybeSingle();
    if (!tr || tr.status !== "completed" || !tr.transcript_text) return null; // judged once a transcript exists
    if (!openaiKey) throw new Error("CHATGPT_API_KEY is not set");
    const emiTerms = kind === "emi" ? await anantaEmiTerms(db) : null;
    const project = kind === "spot" ? "Dream World City" : "Ananta";
    const raw = await callOpenAiQa(openaiKey, qaModel, offerPrompt(kind, emiTerms),
      `Lead: ${fu.lead_id} - project ${project} - source "${sourceName ?? "(none)"}" - Level 1 caller ${who} - CRM status on this call: ${fu.status || "(none)"}\n\nTRANSCRIPT:\n${tr.transcript_text}`);
    const p = parseModelJson(raw);
    const yes = (v: unknown) => v === true || String(v).toLowerCase() === "true";
    const proper = yes(p?.proper_conversation);
    // Launch offer: owed when location + budget both match or a site visit is agreed. EMI / spot booking:
    // owed when the budget was discussed, the customer goes straight to a site visit, or every key point
    // was covered - unless the customer was already told about it on an earlier call.
    const budgetRule = kind !== "launch";
    const locBudget = budgetRule ? null : yes(p?.location_budget_match);
    const budget = budgetRule ? yes(p?.budget_discussed) : null;
    const allPoints = budgetRule ? yes(p?.all_points_covered) : null;
    const toldBefore = budgetRule ? yes(p?.already_told_before) : null;
    const siteVisit = yes(p?.site_visit_agreed);
    const due = budgetRule ? (!!budget || siteVisit || !!allPoints) && !toldBefore : (!!locBudget || siteVisit);
    const s = String(p?.status || "").trim().toLowerCase().replace(/[^a-z]/g, "");
    let status = s === "pass" ? "Pass" : s === "partial" ? "Partial" : s === "fail" ? "Fail"
      : s === "notapplicable" || s === "na" ? "Not Applicable" : null;
    if (!status) throw new Error(`the ${label} judge returned no Pass/Partial/Fail/Not Applicable`);
    // No proper conversation, no verdict. A proper conversation is never excused, except DWC's 1BHK-only case.
    // Not due (neither location + budget match nor a site visit agreed): no verdict either.
    if (!proper || !due) status = "Not Applicable";
    else if (status === "Not Applicable" && kind !== "spot") status = "Fail";
    check = { ...base, status, proper_conversation: proper,
              ...(budgetRule
                ? { budget_discussed: budget, site_visit_agreed: siteVisit, all_points_covered: allPoints,
                    already_told_before: toldBefore }
                : { location_budget_match: locBudget, site_visit_agreed: siteVisit }),
              offer_due: proper && due, rule: "level1_proper_conversation_offer_due",
              evidence: p?.evidence ? String(p.evidence).slice(0, 500) : "",
              // A proper conversation where the offer was not due says so in plain words first.
              notes: (proper && !due
                ? (budgetRule
                  ? (toldBefore
                    ? `Offer not due on this call - the customer had already been told about the ${label} on an earlier call, so it may be skipped. `
                    : `Offer not due on this call - the budget was not discussed and the customer did not ask to go straight to a site visit, so the ${label} is Not Applicable (an offer is never pitched before the budget). `)
                  : `Offer not due on this call - the customer's location and budget did not both match ${kind === "spot" ? "Dream World City" : "Dream Ananta"}, and no site visit was agreed, so the ${label} is Not Applicable. `)
                : "") + (p?.notes ? String(p.notes).slice(0, 600) : ""),
              ...(kind === "emi" ? { terms_from_reckoner: !!emiTerms } : {}), model: qaModel };
  }
  const [checkCol, statusCol] = OFFER_COLUMNS[kind];
  const { error } = await db.schema("acc").from("followup_qa")
    .update({ [checkCol]: check, [statusCol]: check.status, updated_at: nowIso() })
    .eq("follow_up_id", followUpId);
  if (error) throw new Error(`could not save the ${label} check: ` + error.message);
  return check;
}

const launchOfferCheck = (db: DB, id: number, key: string, model: string) => offerPitchCheck("launch", db, id, key, model);
const emiOfferCheck = (db: DB, id: number, key: string, model: string) => offerPitchCheck("emi", db, id, key, model);
const spotBookingCheck = (db: DB, id: number, key: string, model: string) => offerPitchCheck("spot", db, id, key, model);

/* ------------------------------------------------- QUALIFICATION PARAMETERS PITCHED (16 Dec 2026)
   On a Level 1 call where the CUSTOMER WAS WILLING TO LISTEN THROUGH THE CONVERSATION, did the agent take
   up all four qualification parameters: location, budget, size / configuration, possession? Whether the
   customer's answers FIT the project is a different question (qualification_check in the main QA).
   - Customer not willing (busy, call later, cut the call, not interested, wrong number): Not Applicable.
   - A parameter already settled on an earlier call of the lead (its qualification_check read Match or
     Mismatch) need not be asked again and counts as covered; all four settled = Not Applicable.
   - Pass = all four covered. Fail = none or one covered. Partial = anything between.
   The judge reads the call; the verdict is worked out here. Like the offer checks it runs after the main
   QA is saved, so it can never fail or change the main assessment. */
const QUAL_PARAMS: [string, string][] = [
  ["location", "location"], ["budget", "budget"], ["area_sqft", "size / configuration"], ["position", "possession"],
];
const QUAL_PITCH_PROMPT = `You review one sales call of Jain Group (real estate, Kolkata). The agent is a LEVEL 1 pre-sales caller,
whose job is to qualify the customer on four parameters. Judge only what the transcript shows.

STEP 1 - customer_willing: was the customer willing to listen through the whole conversation? true when the
customer stayed on the line and engaged - answered questions, asked their own, or let the agent explain -
so the agent had a fair chance to take up all four parameters, even if the customer said no at the end.
false when they were not: busy, driving or "call me later", asked only for details on WhatsApp and wanted
to end the call, not interested from the start, cut the call or it dropped, wrong number, a broker, or only
a short exchange such as a reminder or confirming a visit. Also false when the customer ruled the project
out on one point (usually the location) and no other Jain Group project suited them either, so the call
rightly ended there: there was nothing left to pitch. An agent who ends the call early although the
customer was still willing does NOT make this false. Decide this before looking at the parameters.

STEP 2 - for each parameter, did the agent take it up with the customer?
- location: asked which area the customer wants, or told them where the project is and checked that it suits.
- budget: asked the customer's budget, or told them the price and checked that it suits.
- area_sqft: asked which configuration (BHK) or size the customer wants, or told them the sizes on offer
  and checked that they suit.
- position: asked when they need the flat or ready-to-move versus under-construction, or told them the
  possession status or date of the project.
"Yes"    - the agent asked or explained it clearly, or the customer raised it and the agent dealt with it.
"Partly" - mentioned only in passing, or stated vaguely, with the customer left unclear.
"No"     - never came up, or the customer asked and the agent did not answer.
Pitching another Jain Group project is fine: judge the parameters on the project being pitched. Do not
judge whether the facts were correct or whether the customer's answer fits the project.

Reply with JSON only:
{ "customer_willing": true | false,
  "willing_reason": "<short reason>",
  "parameters": { "location": "Yes" | "Partly" | "No", "budget": "Yes" | "Partly" | "No",
                  "area_sqft": "Yes" | "Partly" | "No", "position": "Yes" | "Partly" | "No" },
  "evidence": "<short quote from the transcript, or empty>",
  "notes": "<one or two sentences on what the agent took up and what was missed>" }`;

async function qualPitchCheck(db: DB, followUpId: number, openaiKey: string, qaModel: string) {
  const { data: fu } = await db.schema("acc").from("crm_followups")
    .select("follow_up_id, lead_id, business_unit_name, personnel_email, personnel_name, recording_url, status")
    .eq("follow_up_id", followUpId).maybeSingle();
  if (!fu) return null;
  const level = await callerLevel(db, fu.personnel_email);
  const who = fu.personnel_name || fu.personnel_email || "no caller recorded";
  const base = { level: level || null, rule: "level1_customer_willing" };

  let check: Record<string, unknown>;
  if (level !== 1) {
    check = { ...base, status: "Not Applicable",
      notes: `This call was made by ${level === 2 ? "a Level 2 caller" : "someone who is not a Level 1 pre-sales caller"} (${who}) - the qualification parameters are only checked on Level 1 calls.` };
  } else {
    const { data: earlier, error: eErr } = await db.schema("acc").from("followup_qa")
      .select("gates:status_assessment->qualification_check")
      .eq("lead_id", fu.lead_id).lt("follow_up_id", followUpId);
    if (eErr) throw new Error("could not read the lead's earlier calls: " + eErr.message);
    const known = QUAL_PARAMS.map(([k]) => k).filter((k) =>
      (earlier || []).some((r: any) => /^(mis)?match$/i.test(String(r.gates?.[k] ?? "").trim())));
    if (known.length === QUAL_PARAMS.length) {
      check = { ...base, status: "Not Applicable", known_before: known,
        notes: "Location, budget, size and possession were all settled with this lead on earlier calls - nothing was left to pitch." };
    } else {
      const { data: tr } = await db.schema("acc").from("call_transcripts")
        .select("status, transcript_text").eq("recording_url", fu.recording_url).maybeSingle();
      if (!tr || tr.status !== "completed" || !tr.transcript_text) return null; // judged once a transcript exists
      if (!openaiKey) throw new Error("CHATGPT_API_KEY is not set");
      const p = parseModelJson(await callOpenAiQa(openaiKey, qaModel, QUAL_PITCH_PROMPT,
        `Project: ${fu.business_unit_name || "(none)"} - Level 1 caller ${who}\n\nTRANSCRIPT:\n${tr.transcript_text}`));
      if (!p || typeof p.customer_willing !== "boolean") throw new Error("the qualification pitch judge did not say whether the customer was willing");
      const params: Record<string, string> = {};
      for (const [k] of QUAL_PARAMS) {
        const v = String(p.parameters?.[k] ?? "").trim().toLowerCase();
        const read = v === "yes" ? "Yes" : v === "partly" ? "Partly" : v === "no" ? "No" : null;
        if (!read && p.customer_willing) throw new Error(`the qualification pitch judge gave no answer for ${k}`);
        params[k] = read === "Yes" ? "Yes" : known.includes(k) ? "Known earlier" : read ?? "No";
      }
      const list = (f: (v: string) => boolean) => QUAL_PARAMS.filter(([k]) => f(params[k])).map(([, label]) => label);
      const missed = list((v) => v === "No"), partly = list((v) => v === "Partly");
      const status = !p.customer_willing ? "Not Applicable"
        : !missed.length && !partly.length ? "Pass"
        : missed.length >= QUAL_PARAMS.length - 1 ? "Fail" : "Partial";
      const lead = !p.customer_willing
        ? `The customer was not willing to listen through the conversation${p.willing_reason ? " (" + String(p.willing_reason).slice(0, 200) + ")" : ""} - not checked. `
        : (missed.length ? `Not taken up: ${missed.join(", ")}. ` : "") + (partly.length ? `Only in passing: ${partly.join(", ")}. ` : "");
      check = { ...base, status, customer_willing: p.customer_willing, parameters: params, known_before: known,
        evidence: p.evidence ? String(p.evidence).slice(0, 500) : "",
        notes: (lead + (p.customer_willing && p.notes ? String(p.notes).slice(0, 600) : "")).trim(), model: qaModel };
    }
  }
  const { error } = await db.schema("acc").from("followup_qa")
    .update({ qual_pitch_check: check, qual_pitch_status: check.status, updated_at: nowIso() })
    .eq("follow_up_id", followUpId);
  if (error) throw new Error("could not save the qualification pitch check: " + error.message);
  return check;
}

/* THE FOLLOW-UP DATE, COMPARED HERE BY CALENDAR DAY (16 Dec 2026). The judge reads the dates out of the
   call; the comparison is done in code, because the judge kept failing dates on the time of day ("today
   after 7 PM" against 3 PM) and passing a follow-up set ON the site visit day.
     - Site visit agreed for a later day: any follow-up day before it is Accurate, however early; the visit
       day itself, any later day, or no follow-up at all is Inaccurate. A visit on the day of the call has
       no day before it to call on, so this rule leaves it alone.
     - LEVEL 2 callers only (23 Dec 2026): when the visit is the day after the call, a follow-up on the
       visit day itself is Accurate too. Level 1 calls keep the rule above.
     - No visit: an "Inaccurate" whose CRM day is inside the agreed day or window becomes Accurate.
   Times are never looked at. The judge's own answer is kept in model_*. */
const isoDay = (v: unknown): string | null => {
  const m = String(v ?? "").match(/^\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : null;
};
function settleFollowupDate(fdate: any, crmNext: unknown, callDate: unknown, level: number) {
  const crm = isoDay(crmNext), call = isoDay(callDate), visit = isoDay(fdate?.site_visit_date);
  const set = (status: string, score: number, reason: string) =>
    ({ ...fdate, status, score, reason, model_status: fdate.status ?? null, model_score: fdate.score ?? null,
       model_reason: fdate.reason ?? null, settled_by: "calendar_day" });
  if (visit && call && visit > call) {
    const v = fmtWallDate(visit + "T00:00") ?? visit;
    if (!crm) return set("Inaccurate", 0, `Site visit agreed for ${v}, but no follow-up date was set before it.`);
    const c = fmtWallDate(crm + "T00:00") ?? crm;
    if (crm < visit) return set("Accurate", 100, `Site visit agreed for ${v}; the follow-up on ${c} is before the visit day.`);
    const nextDay = new Date(Date.parse(call + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);
    if (level === 2 && crm === visit && visit === nextDay) {
      return set("Accurate", 100, `Site visit agreed for ${v}, the day after this call; for a Level 2 caller a follow-up on the visit day is right.`);
    }
    return set("Inaccurate", 0, crm === visit
      ? `Site visit agreed for ${v}, and the follow-up is on the visit day itself - it must be on a day before the visit.`
      : `Site visit agreed for ${v}, but the follow-up is on ${c}, after the visit - it must be on a day before the visit.`);
  }
  const from = isoDay(fdate?.agreed_from), to = isoDay(fdate?.agreed_to) ?? from;
  if (String(fdate?.status || "").trim() === "Inaccurate" && crm && from && to && crm >= from && crm <= to) {
    return set("Accurate", 100, `The follow-up is on the day agreed with the customer (${fmtWallDate(crm + "T00:00") ?? crm}). Only the date is checked, never the time.`);
  }
  return fdate;
}

/* A NUMBER THE CUSTOMER OFFERED IS NOT ONE THE AGENT ASKED FOR (16 Dec 2026): never flagged as "personal
   mobile asked". The number itself is kept. */
function settleMobileAsk(m: any) {
  if (String(m?.status || "").trim() !== "Yes" || String(m?.started_by || "").trim() !== "customer") return m;
  return { ...m, status: "No", model_status: m.status,
           reason: "The customer offered another number themselves - the agent did not ask for it." };
}

/* THE SWITCH TO ANOTHER PROJECT NEVER COSTS THE AGENT (16 Dec 2026). The prompt says so, but the judge
   still lists things like "gave no price for the lead's own project" after a justified switch. It labels
   every issue line (issue_kinds); when the call moved to another project for one of the three accepted
   reasons, the lines about the switch itself, about the project left behind, or about something that was
   correct are taken out here. If nothing else is left the pitch is Accurate. Wrong facts and points
   missing about the project pitched always stay, and then the judge's own score and status stand. The
   judge's untouched answer is kept beside it in model_*. Labels that do not line up change nothing. */
const SWITCH_TRIGGERS = new Set(["customer_asked", "customer_not_interested", "matched_requirement"]);
const SWITCH_EXCUSED = new Set(["own_project_not_covered", "switch", "not_a_problem"]);
function excuseProjectSwitch(pitch: any) {
  if (!SWITCH_TRIGGERS.has(String(pitch?.redirect?.trigger || ""))) return pitch;
  const issues = Array.isArray(pitch.issues) ? pitch.issues : [];
  const kinds = Array.isArray(pitch.issue_kinds) ? pitch.issue_kinds.map((k: unknown) => String(k).trim()) : [];
  if (!issues.length || kinds.length !== issues.length) return pitch;
  const keep = issues.map((_: unknown, i: number) => i).filter((i: number) => !SWITCH_EXCUSED.has(kinds[i]));
  if (keep.length === issues.length) return pitch;
  const out = { ...pitch, issues: keep.map((i: number) => issues[i]), issue_kinds: keep.map((i: number) => kinds[i]),
                model_issues: issues, switch_issues_excused: issues.length - keep.length };
  if (keep.length || String(pitch.status || "").trim() === "Not Applicable") return out;
  const score = Number(pitch.score);
  return { ...out, status: "Accurate", score: Number.isFinite(score) ? Math.max(95, score) : 95,
           reason: "The agent moved to another project to suit the customer, and nothing said about it was wrong.",
           model_status: pitch.status ?? null, model_score: pitch.score ?? null, model_reason: pitch.reason ?? null };
}

/* preview (16 Dec 2026): judge the call with the current rules and hand the verdict back WITHOUT saving
   anything - no followup_qa row, no queue change - so a rule change can be checked on real calls. */
async function qaPhase(db: DB, item: any, openaiKey: string, qaModel: string, preview = false) {
  const attempt = Number(item.qa_attempt_count || 0) + 1;
  const failQueue = async (msg: string) => {
    if (preview) return { follow_up_id: item.follow_up_id, phase: "qa", status: "failed", error: msg };
    const retryable = attempt < MAX_ATTEMPTS;
    await db.schema("acc").from("transcription_queue").update({
      status: "failed", fail_phase: "qa", qa_attempt_count: attempt,
      last_error: msg.slice(0, 460) + (retryable ? ` [QA try ${attempt}, will retry]` : ` [QA try ${attempt}]`),
      finished_at: retryable ? null : nowIso(), updated_at: nowIso(),
    }).eq("id", item.id);
    return { follow_up_id: item.follow_up_id, phase: "qa", status: "failed", attempt, error: msg };
  };
  const finish = async () => {
    await db.schema("acc").from("transcription_queue").update({
      status: item.reused_transcription ? "skipped_existing" : "completed",
      qa_attempt_count: attempt, fail_phase: null, last_error: null,
      finished_at: nowIso(), updated_at: nowIso(),
    }).eq("id", item.id);
  };

  // ---- 1. already assessed? One QA result per follow-up, ever.
  const { data: already } = await db.schema("acc").from("followup_qa")
    .select("id").eq("follow_up_id", item.follow_up_id).maybeSingle();
  if (already && !preview) {
    await finish();
    return { follow_up_id: item.follow_up_id, phase: "qa", status: "already_assessed", qa_id: already.id };
  }

  // ---- 2. the CRM record and the conversation, read separately and kept separate.
  const { data: fu } = await db.schema("acc").from("crm_followups")
    .select("*").eq("follow_up_id", item.follow_up_id).maybeSingle();
  if (!fu) return failQueue("the follow-up is no longer in the normalised history");

  const { data: lead } = await db.schema("acc").from("crm_leads")
    .select("status, lost_reason, lead_name, business_unit_name").eq("lead_id", fu.lead_id).maybeSingle();

  const { data: tr } = await db.schema("acc").from("call_transcripts")
    .select("id, status, transcript_text, transcript, languages, duration_seconds")
    .eq("recording_url", item.recording_url).maybeSingle();
  if (!tr || tr.status !== "completed" || !tr.transcript_text) {
    if (preview) return failQueue("there is no usable transcript for this call");
    if (tr && tr.status === "non_transcribable") {
      await finish();
      return { follow_up_id: item.follow_up_id, phase: "qa", status: "no_conversation" };
    }
    const n = Number(item.attempt_count || 0);
    if (n >= MAX_ATTEMPTS) {
      await db.schema("acc").from("transcription_queue").update({
        status: "failed", fail_phase: "transcribe", finished_at: nowIso(), updated_at: nowIso(),
        last_error: `There is no usable transcript for this recording (${tr?.status || "none stored"}) and the transcription retry cap is reached.`,
      }).eq("id", item.id);
      return { follow_up_id: item.follow_up_id, phase: "qa", status: "failed",
               error: "no usable transcript, transcription cap reached" };
    }
    await db.schema("acc").from("transcription_queue").update({
      status: "pending", fail_phase: "transcribe", transcript_id: null,
      reused_transcription: false, started_at: null, updated_at: nowIso(),
      last_error: `Sent back for transcription: the stored transcript for this recording is ${tr?.status || "missing"}.`,
    }).eq("id", item.id);
    return { follow_up_id: item.follow_up_id, phase: "qa", status: "returned_to_transcription",
             transcription_status: tr?.status || "missing" };
  }

  /* An AI agent answered: the transcript is kept, the call becomes "no conversation" and is not judged. */
  const leaveOutAiAgent = async (why: string) => {
    if (preview) return { follow_up_id: item.follow_up_id, status: "preview", ai_agent_call: true, reason: why };
    const { error } = await db.schema("acc").from("call_transcripts").update({
      status: "non_transcribable", non_transcribable_reason: why, updated_at: nowIso(),
    }).eq("id", tr.id);
    if (error) return failQueue("could not mark the call as answered by an AI agent: " + error.message);
    await finish();
    return { follow_up_id: item.follow_up_id, phase: "qa", status: "no_conversation", reason: why };
  };
  if (isAiAgentRemark(fu.remarks)) {
    return leaveOutAiAgent(`AI agent answered, not the customer (caller's remark: "${String(fu.remarks).trim()}")`);
  }
  const level = await callerLevel(db, fu.personnel_email);

  /* THE HISTORY, READ BEFORE THE JUDGE IS CALLED. It goes into the prompt as CRM FACT so the model
     can honour the ratchet in its own reasoning, and the same computed value is applied
     deterministically to whatever comes back - see deriveStatusMatch. */
  const priorCalls = await priorCallsFor(db, Number(fu.lead_id), {
    follow_up_id: Number(fu.follow_up_id),
    communication_time: fu.communication_time ?? null,
    call_date: fu.call_date ?? null,
  });
  /* prior_max_status is the highest rung this lead reached BEFORE this follow-up, straight from the
     view that already computes it for the dashboard's regression tag. Read separately from the call
     list so the two can be cross-checked rather than one being inferred from the other. */
  const { data: progress } = await db.schema("acc").from("followup_timeline_v")
    .select("prior_max_rank, prior_max_status, prev_status, level_regression_severity")
    .eq("follow_up_id", Number(fu.follow_up_id)).maybeSingle();
  const priorQual = priorQualificationFrom(priorCalls, progress as any);

  const ctx: QaContext = {
    lead_id: Number(fu.lead_id),
    lead_name: fu.lead_name ?? lead?.lead_name ?? null,
    business_unit_name: fu.business_unit_name ?? lead?.business_unit_name ?? null,
    lead_current_status: lead?.status ?? null,
    lead_current_lost_reason: lead?.lost_reason ?? null,
    follow_up_id: Number(fu.follow_up_id),
    crm_status: fu.status ?? null,
    crm_status_raw: fu.status_raw ?? null,
    crm_remarks: fu.remarks ?? null,
    crm_next_follow_up: fu.next_follow_up_text ?? null,
    crm_lost_reason: fu.lost_reason ?? null,
    call_started: fmtWallClock(fu.call_start_text, true),
    call_date_label: fmtWallDate(fu.call_start_text) ?? (fu.call_date ? fmtWallDate(fu.call_date + "T00:00") : null),
    call_date_iso: isoDay(fu.call_date) ?? isoDay(fu.call_start_text),
    next_follow_up_label: fmtWallClock(fu.next_follow_up_text, true),
    caller_level: level,
    call_duration: fu.call_duration === null || fu.call_duration === undefined ? null : Number(fu.call_duration),
    languages: Array.isArray(tr.languages) ? tr.languages.map((l: string) => LANG_LABEL[l] || l) : null,
    transcript: String(tr.transcript_text),
    prior_calls: priorCalls,
    prior_qualification: priorQual,
  };

  /* Project facts come live from the JainE Reckoner; the static catalogue is only the fallback for a
     moment Reckoner cannot be read, and which one judged this call is stored with the result. */
  let systemPrompt = QA_SYSTEM_PROMPT;
  let catalogueSource = "static fallback (qa-prompt.ts CATALOGUE)";
  try {
    const rk = await loadReckonerCatalogue(db);
    if (rk) { systemPrompt = buildQaSystemPrompt(rk.text); catalogueSource = rk.source; }
  } catch (e) {
    catalogueSource += " - Reckoner read failed: " + String((e as any)?.message || e).slice(0, 200);
  }

  let raw = "";
  try {
    raw = await callOpenAiQa(openaiKey, qaModel, systemPrompt, buildQaUserMessage(ctx));
  } catch (e) {
    return failQueue(String((e as any)?.message || e));
  }
  const p = parseModelJson(raw);
  if (!p || typeof p !== "object") {
    await db.schema("acc").from("transcription_queue")
      .update({ updated_at: nowIso() }).eq("id", item.id);
    return failQueue("the QA reply was not valid JSON");
  }

  /* The judge says only an AI agent was on the customer's side. Believed only when the transcript itself
     has an assistant's words in it, so a real customer is never dropped on the judge's word alone. */
  if (String(p.ai_agent_call?.status || "").trim() === "Yes" && AI_AGENT_SPOKEN.test(String(tr.transcript_text))) {
    const said = String(p.ai_agent_call?.evidence || "").trim().slice(0, 160);
    return leaveOutAiAgent("AI agent answered, not the customer" + (said ? ` ("${said}")` : ""));
  }

  const pitch = p.pitch_accuracy && typeof p.pitch_accuracy === "object" ? excuseProjectSwitch(p.pitch_accuracy) : null;
  const fdate = p.followup_date_accuracy && typeof p.followup_date_accuracy === "object"
    ? settleFollowupDate(p.followup_date_accuracy, fu.next_follow_up_text, fu.call_date ?? fu.call_start_text, level) : null;
  const lreason = p.lost_reason_accuracy && typeof p.lost_reason_accuracy === "object" ? p.lost_reason_accuracy : null;
  const retention = p.retention_effort && typeof p.retention_effort === "object" ? p.retention_effort : null;
  const rem = p.remarks_accuracy && typeof p.remarks_accuracy === "object" ? p.remarks_accuracy : null;
  const sa = p.status_assessment && typeof p.status_assessment === "object" ? p.status_assessment : null;
  const mobileAsk = p.personal_mobile_requested && typeof p.personal_mobile_requested === "object"
    ? settleMobileAsk(p.personal_mobile_requested) : null;
  if (!pitch || !fdate || !lreason || !retention || !rem || !sa || !mobileAsk) {
    return failQueue("the QA reply was missing one of the seven required assessments");
  }

  /* status_assessment.ai_assessed_status MUST be one of these four words - nothing else is a status.
     gpt-4.1 has been observed writing a mismatch_type value here instead ("qualified_should_not_have_
     been_qualified") on calls where the CRM says Qualified and its own verdict disagrees - the two
     fields sit right next to each other in the prompt and share vocabulary, and the model occasionally
     answers one with the other's word. Caught here, before it can reach deriveStatusMatch or the
     dashboard: a wrong ENUM VALUE corrupts every Qualified/Lost/In-Follow-Up count downstream, which
     is a worse failure than the retry this triggers. */
  const AI_STATUS_VALUES = new Set(["Lost", "Qualified", "In Follow Up", "Unclear"]);
  const rawAiStatus = String(sa.ai_assessed_status ?? "").trim();
  if (!AI_STATUS_VALUES.has(rawAiStatus)) {
    return failQueue(`the QA reply's ai_assessed_status was not one of the four allowed values (got ${JSON.stringify(sa.ai_assessed_status ?? null)})`);
  }

  const visitPending = sa.visit_pending === true;
  let derived = deriveStatusMatch(ctx.crm_status, String(sa.ai_assessed_status || ""), priorQual, visitPending);
  /* "In Follow Up that should have been Qualified" is a Level 1 check only (16 Dec 2026): qualifying a lead
     is the Level 1 caller's job. On anyone else's call it is neither a match nor a mismatch. */
  if (derived.mismatch_type === "in_followup_should_have_been_qualified"
      && level !== 1) {
    derived = { ...derived, status_match: null, mismatch_type: null,
      note: "The call reads as Qualified while the CRM has it In Follow Up, but this is only checked on Level 1 calls - not counted as a mismatch." };
  }
  /* A pitch that never happened has no score. Storing 0 would drag the day's average down as though
     the agent had pitched badly. */
  const modelStatus = String(sa.ai_assessed_status || "").trim() || null;
  const aiStatus = derived.effective_status ?? modelStatus;
  /* CRM and AI both closed the lead as Lost on this very call: there is no next follow-up to judge, so
     the follow-up date is not checked (10 Dec 2026). The prompt says the same; this makes it certain,
     and keeps the model's own answer beside it so the override is visible. "Lost, then Reopened" is a
     live lead and is not covered. */
  const bothLost = String(ctx.crm_status || "").trim() === "Lost" && aiStatus === "Lost";
  const fdateFinal = bothLost && String(fdate.status || "").trim() !== "Not Applicable"
    ? { ...fdate, status: "Not Applicable", score: null,
        reason: "Lead marked Lost by both the CRM and the AI on this call - follow-up date not checked.",
        model_status: fdate.status ?? null, model_score: fdate.score ?? null, model_reason: fdate.reason ?? null,
        skipped_both_lost: true }
    : fdate;
  const pitchStatus = String(pitch.status || "").trim() || null;
  const pitchScore = pitchStatus === "Not Applicable" || pitch.score === null || pitch.score === undefined
    ? null : Math.max(0, Math.min(100, Math.round(Number(pitch.score))));

  if (preview) {
    return { follow_up_id: item.follow_up_id, status: "preview", business_unit_name: ctx.business_unit_name,
             pitch_status: pitchStatus, pitch_score: pitchScore, pitch_accuracy: pitch,
             query_handling_status: agentQaStatusFor(p.agent_qa, "Query Handling"),
             followup_date: fdateFinal, crm_next_follow_up: fu.next_follow_up_text ?? null,
             personal_mobile: mobileAsk, crm_status: ctx.crm_status,
             status_match: derived.status_match, mismatch_type: derived.mismatch_type, status_note: derived.note,
             ai_assessed_status: aiStatus, catalogue_source: catalogueSource };
  }

  const { data: saved, error: saveErr } = await db.schema("acc").from("followup_qa").upsert({
    follow_up_id: Number(fu.follow_up_id),
    lead_id: Number(fu.lead_id),
    lead_name: ctx.lead_name,
    business_unit_name: ctx.business_unit_name,
    call_date: fu.call_date ?? null,
    snapshot_date: item.snapshot_date ?? null,
    recording_url: item.recording_url,
    transcript_id: tr.id,
    reused_transcription: !!item.reused_transcription,

    crm_status: fu.status ?? null,
    crm_status_raw: fu.status_raw ?? null,
    crm_remarks: fu.remarks ?? null,
    crm_next_follow_up: fu.next_follow_up_text ?? null,
    crm_lost_reason: fu.lost_reason ?? null,
    call_start_text: fu.call_start_text ?? null,
    call_duration: fu.call_duration ?? null,

    pitch_accuracy: { ...pitch, catalogue_source: catalogueSource }, followup_date_accuracy: fdateFinal,
    lost_reason_accuracy: lreason, retention_effort: retention, remarks_accuracy: rem,
    personal_mobile_requested: mobileAsk,
    /* The stored ai_assessed_status is the EFFECTIVE one - the model's verdict after the ratchet has
       been applied to it - because that is the verdict the dashboard's counters and the mismatch
       category are derived from, and a stored status that disagreed with them would read as a bug.
       The model's own untouched answer is kept beside it in model_assessed_status, with the history
       it was lifted against, so the lift is always auditable rather than silent. */
    status_assessment: { ...sa,
                         ai_assessed_status: aiStatus,
                         model_assessed_status: modelStatus,
                         qualification_ratcheted: derived.ratcheted,
                         prior_qualification: priorQual,
                         prior_calls_considered: priorCalls.length,
                         derived_status_match: derived.status_match,
                         derived_mismatch_type: derived.mismatch_type, derived_note: derived.note },
    pitch_score: pitchScore, pitch_status: pitchStatus,
    followup_date_status: String(fdateFinal.status || "").trim() || null,
    lost_reason_status: String(lreason.status || "").trim() || null,
    retention_status: String(retention.status || "").trim() || null,
    personal_mobile_status: String(mobileAsk.status || "").trim() || null,
    personal_mobile_number: mobileAsk.number_shared ? String(mobileAsk.number_shared).trim() || null : null,
    remarks_status: String(rem.status || "").trim() || null,
    ai_assessed_status: aiStatus,
    visit_pending: visitPending,
    status_match: derived.status_match,
    mismatch_type: derived.mismatch_type,
    agent_qa: Array.isArray(p.agent_qa) ? p.agent_qa : null,
    etiquette_status: agentQaStatusFor(p.agent_qa, "Etiquette"),
    query_handling_status: agentQaStatusFor(p.agent_qa, "Query Handling"),
    qa_score: qaScoreFor(p.agent_qa),
    summary_verdict: p.summary_verdict ? String(p.summary_verdict) : null,
    qa_model: qaModel, qa_raw: null, qa_error: null,
    updated_at: nowIso(),
  }, { onConflict: "follow_up_id" }).select("id").single();

  if (saveErr) return failQueue("could not save the QA result: " + saveErr.message);

  /* Started before the offer checks and awaited after them, so it adds little or no time to the step. A
     failure here is left for the `qual_pitch` action to redo. */
  const qualPitchRun = qualPitchCheck(db, Number(fu.follow_up_id), openaiKey, qaModel)
    .then((c: any) => c?.status ?? null, (e: any) => "error: " + String(e?.message || e).slice(0, 200));
  /* Ananta launch offer back on (11 Dec 2026), with the source + "offer due" rule above (it was switched
     off on 10 Dec 2026). Ananta launch-offer leads only; a failure is left for the `launch_offer` action. */
  let launchOffer: unknown = null;
  try { launchOffer = (await launchOfferCheck(db, Number(fu.follow_up_id), openaiKey, qaModel))?.status ?? null; }
  catch (e) { launchOffer = "error: " + String((e as any)?.message || e).slice(0, 200); }
  // Dream World City calls only; a failure here is left for the `spot_booking` action to redo.
  let spotBooking: unknown = null;
  try { spotBooking = (await spotBookingCheck(db, Number(fu.follow_up_id), openaiKey, qaModel))?.status ?? null; }
  catch (e) { spotBooking = "error: " + String((e as any)?.message || e).slice(0, 200); }
  // Ananta EMI-ad leads only; a failure here is left for the `emi_offer` action to redo.
  let emiOffer: unknown = null;
  try { emiOffer = (await emiOfferCheck(db, Number(fu.follow_up_id), openaiKey, qaModel))?.status ?? null; }
  catch (e) { emiOffer = "error: " + String((e as any)?.message || e).slice(0, 200); }
  const qualPitch = await qualPitchRun;

  await finish();
  return { follow_up_id: item.follow_up_id, phase: "qa", status: "completed", qa_id: saved.id,
           pitch: pitchStatus, pitch_score: pitchScore,
           followup_date: fdateFinal.status, lost_reason: lreason.status, retention_effort: retention.status,
           personal_mobile_requested: mobileAsk.status, remarks: rem.status,
           crm_status: ctx.crm_status, ai_assessed_status: aiStatus,
           model_assessed_status: modelStatus, qualification_ratcheted: derived.ratcheted,
           status_match: derived.status_match, mismatch_type: derived.mismatch_type,
           ...(qualPitch ? { qual_pitch: qualPitch } : {}),
           ...(launchOffer ? { launch_offer: launchOffer } : {}),
           ...(spotBooking ? { spot_booking: spotBooking } : {}),
           ...(emiOffer ? { emi_offer: emiOffer } : {}) };
}

async function promoteRetries(db: DB) {
  const cutoff = new Date(Date.now() - RETRY_AFTER_MINUTES * 60e3).toISOString();
  const stale = new Date(Date.now() - STALE_MINUTES * 60e3).toISOString();

  /* A failure resumes at the PHASE THAT FAILED. An OpenAI QA call that 429'd must not send the
     recording back through Gemini - the transcript is already stored and already paid for. That the
     two phases now sit with two different vendors is exactly why this distinction matters more, not
     less: a rate limit on one half must never re-bill the other. */
  const { data: reTranscribe } = await db.schema("acc").from("transcription_queue")
    .update({ status: "pending", updated_at: nowIso() })
    .eq("status", "failed").eq("fail_phase", "transcribe")
    .lt("attempt_count", MAX_ATTEMPTS).lt("updated_at", cutoff).select("id");
  const { data: reQa } = await db.schema("acc").from("transcription_queue")
    .update({ status: "qa_pending", updated_at: nowIso() })
    .eq("status", "failed").eq("fail_phase", "qa")
    .lt("qa_attempt_count", MAX_ATTEMPTS).lt("updated_at", cutoff).select("id");

  /* RECLAIMING A KILLED INVOCATION MUST COUNT AS AN ATTEMPT, or a recording whose model call always
     overruns the worker limit is reclaimed and re-billed for ever. */
  let reclaimed = 0;
  const { data: stuckT } = await db.schema("acc").from("transcription_queue")
    .select("id, attempt_count").eq("status", "transcribing").lt("started_at", stale);
  for (const s of stuckT || []) {
    const n = Number(s.attempt_count || 0) + 1;
    await db.schema("acc").from("transcription_queue").update({
      status: n >= MAX_ATTEMPTS ? "failed" : "pending",
      fail_phase: "transcribe", attempt_count: n, started_at: null, updated_at: nowIso(),
      finished_at: n >= MAX_ATTEMPTS ? nowIso() : null,
      last_error: n >= MAX_ATTEMPTS
        ? "The transcription was cut off before it finished (edge worker limit) and the retry cap is reached - listen to this recording by hand."
        : `Recovered: the previous transcription attempt was cut off before it finished [try ${n}].`,
    }).eq("id", s.id);
    reclaimed++;
  }
  const { data: stuckQ } = await db.schema("acc").from("transcription_queue")
    .select("id, qa_attempt_count").eq("status", "qa_running").lt("started_at", stale);
  for (const s of stuckQ || []) {
    const n = Number(s.qa_attempt_count || 0) + 1;
    await db.schema("acc").from("transcription_queue").update({
      status: n >= MAX_ATTEMPTS ? "failed" : "qa_pending",
      fail_phase: "qa", qa_attempt_count: n, started_at: null, updated_at: nowIso(),
      finished_at: n >= MAX_ATTEMPTS ? nowIso() : null,
      last_error: n >= MAX_ATTEMPTS
        ? "The QA call was cut off before it finished and the retry cap is reached - the transcript is stored, so retrying only re-runs the QA."
        : `Recovered: the previous QA attempt was cut off before it finished [try ${n}].`,
    }).eq("id", s.id);
    reclaimed++;
  }
  return { requeued_transcribe: (reTranscribe || []).length, requeued_qa: (reQa || []).length, reclaimed };
}

async function oneStep(db: DB, geminiKey: string, openaiKey: string, geminiModel: string, qaModel: string,
                       onlyFollowUpId?: number) {
  /* STRICTLY ONE AT A TIME - for the scheduled worker. A HAND RETRY names one exact recording and
     claims that single row atomically (the status predicate below is the lock), so it does not wait for,
     or get refused by, whatever the scheduled worker happens to be doing: previously a click that landed
     during a worker step was silently skipped and the call sat back in the queue unprocessed. */
  if (!onlyFollowUpId) {
    const { count: inFlight } = await db.schema("acc").from("transcription_queue")
      .select("id", { count: "exact", head: true }).in("status", IN_FLIGHT);
    if ((inFlight ?? 0) > 0) return { done: false, skipped: "a recording is already being processed" };
  }

  /* NO OPENAI KEY PAUSES THE JUDGE, NOT THE NIGHT. A row keeps its queue_seq across both phases, so
     a qa_pending row sits AHEAD of every recording still to be transcribed - leaving it claimable
     with no key would wedge the whole queue behind a call that cannot be judged. Dropping qa_pending
     from the claimable set instead lets transcription drain in order and the assessments bank up
     until the key is set, and no attempt is spent on a key that is simply absent. */
  const claimable = openaiKey ? CLAIMABLE : CLAIMABLE.filter((st) => st !== "qa_pending");

  /* ONE LEAD FULLY FINISHED BEFORE THE NEXT ONE STARTS (2026-09-19). public.next_claimable_follow_up
     prefers a lead that already has a completed/failed recording over the plain lowest queue_seq, so a
     retry requeued to the back of the queue or a new day's snapshot landing mid-backlog cannot pull the
     worker onto a different lead while the current one still has claimable recordings. See that
     function's own comment (20260919130000_transcription_queue_one_lead_at_a_time.sql) for why this
     could not just rely on crm_build_queue's own insertion order. */
  /* A hand retry names its recording, so that exact row is claimed rather than whatever the lead
     preference would pick - the person who clicked Retry is waiting on THIS call. */
  const { data: queue, error } = onlyFollowUpId
    ? await db.schema("acc").from("transcription_queue").select("id, status")
        .eq("follow_up_id", onlyFollowUpId).in("status", claimable).limit(1)
    : await db.rpc("next_claimable_follow_up", { p_claimable: claimable });
  if (error) throw new Error(error.message);
  if (!queue || !queue.length) {
    if (!openaiKey) {
      const { count: waiting } = await db.schema("acc").from("transcription_queue")
        .select("id", { count: "exact", head: true }).eq("status", "qa_pending");
      if ((waiting ?? 0) > 0) {
        return { done: false, skipped: `CHATGPT_API_KEY is not set - ${waiting} transcript(s) are ` +
                 "waiting to be assessed. Nothing is lost; set the secret and they are judged in order." };
      }
    }
    return { done: false, empty: true };
  }

  const head = queue[0];
  const wasPending = head.status === "pending";
  /* The status predicate IS the lock: two overlapping ticks cannot both win. */
  const { data: claimed } = await db.schema("acc").from("transcription_queue")
    .update({ status: wasPending ? "transcribing" : "qa_running", started_at: nowIso(), updated_at: nowIso() })
    .eq("id", head.id).eq("status", head.status)
    .select("id, follow_up_id, lead_id, recording_url, callid, snapshot_date, call_date, status, " +
            "attempt_count, qa_attempt_count, reused_transcription, transcript_id")
    .maybeSingle();
  if (!claimed) return { done: false, skipped: "another tick claimed it first" };

  const { data: fu } = await db.schema("acc").from("crm_followups")
    .select("call_duration, lead_name").eq("follow_up_id", claimed.follow_up_id).maybeSingle();
  const item = { ...claimed, fu_duration: fu?.call_duration ?? null, fu_lead_name: fu?.lead_name ?? null };

  try {
    const result = wasPending
      ? await transcribePhase(db, item, geminiKey, geminiModel)
      : await qaPhase(db, item, openaiKey, qaModel);
    return { done: true, result };
  } catch (e) {
    /* Never leave a claimed row mid-phase, or the queue stalls behind it for ever. */
    const msg = String((e as any)?.message || e);
    const phase = wasPending ? "transcribe" : "qa";
    const n = Number(wasPending ? claimed.attempt_count || 0 : claimed.qa_attempt_count || 0) + 1;
    await db.schema("acc").from("transcription_queue").update({
      status: "failed", fail_phase: phase,
      ...(wasPending ? { attempt_count: n } : { qa_attempt_count: n }),
      last_error: msg.slice(0, 460) + ` [${phase} try ${n}]`,
      finished_at: n >= MAX_ATTEMPTS ? nowIso() : null, updated_at: nowIso(),
    }).eq("id", claimed.id);
    return { done: true, result: { follow_up_id: claimed.follow_up_id, phase, status: "failed", error: msg } };
  }
}

async function doWork(db: DB, geminiKey: string, openaiKey: string, geminiModel: string, qaModel: string,
                      firstFollowUpId?: number) {
  const t0 = Date.now();
  const promoted = await promoteRetries(db);
  const steps: unknown[] = [];
  let note: string | undefined;

  for (let i = 0; i < Math.max(1, MAX_STEPS_PER_TICK); i++) {
    if (i > 0 && Date.now() - t0 > SOFT_BUDGET_MS) { note = "stopped early to stay inside the worker limit"; break; }
    /* A hand retry keeps working on ITS recording for both steps (transcribe, then QA): once it has no
       claimable status left the next step finds nothing and the loop ends, so it never wanders on to
       whatever else is in the queue. */
    const step = await oneStep(db, geminiKey, openaiKey, geminiModel, qaModel, firstFollowUpId);
    if (!step.done) { if (i === 0) note = step.skipped || (step.empty ? "the queue is empty" : undefined); break; }
    steps.push(step.result);
  }

  const { count: remaining } = await db.schema("acc").from("transcription_queue")
    .select("id", { count: "exact", head: true }).in("status", CLAIMABLE);

  /* Named in the reply rather than only in a log line, because a paused judge is the one state that
     looks like healthy progress from the outside: recordings keep being transcribed. */
  let qaWaiting: number | undefined;
  if (!openaiKey) {
    const { count } = await db.schema("acc").from("transcription_queue")
      .select("id", { count: "exact", head: true }).eq("status", "qa_pending");
    qaWaiting = count ?? 0;
  }

  return { processed: steps.length, remaining: remaining ?? 0, note,
           transcription_model: geminiModel, transcription_vendor: "gemini",
           qa_model: qaModel, qa_vendor: "openai",
           ...(openaiKey ? {} : { qa_paused: "CHATGPT_API_KEY is not set", qa_waiting: qaWaiting }),
           ...promoted, steps };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);

  const SB = Deno.env.get("SUPABASE_URL")!;
  const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const SECRET = Deno.env.get("SYNC_SECRET");
  const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY") || "";
  const OPENAI_KEY = Deno.env.get("CHATGPT_API_KEY") || Deno.env.get("OPENAI_API_KEY") || "";
  /* ONE KEY PER HALF. GEMINI_API_KEY transcribes, CHATGPT_API_KEY judges - that is the name this
     project's secret already carries, with OPENAI_API_KEY honoured as a fallback. Neither key is ever
     logged, returned or written to a row - only whether it is present. */

  const secretHeader = req.headers.get("x-sync-secret") || "";
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const db = createClient(SB, SRV);
  let authorized = false, viaCron = false;

  if (secretHeader) {
    // acc.job_secrets has RLS on with no policies, so only the service role can read it.
    try {
      const { data } = await db.schema("acc").from("job_secrets")
        .select("value").eq("name", JOB_SECRET_NAME).maybeSingle();
      if (data?.value && secretHeader === data.value) { authorized = true; viaCron = true; }
    } catch { /* fall through */ }
    if (!authorized && SECRET && secretHeader === SECRET) { authorized = true; viaCron = true; }
  }
  if (!authorized && bearer) {
    const asUser = createClient(SB, Deno.env.get("SUPABASE_ANON_KEY") || SRV, {
      global: { headers: { Authorization: "Bearer " + bearer } } });
    const { data } = await asUser.auth.getUser();
    authorized = !!data?.user;
  }
  if (!authorized) return j({ error: "unauthorized" }, 401);

  let body: any = {};
  try { body = await req.json(); } catch { /* an empty body is fine */ }

  const action = String(body.action || "run");
  const trigger = viaCron ? "cron" : "manual";
  const from = isDate(body.from) ? body.from : appYesterday();
  const to = isDate(body.to) ? body.to : (isDate(body.from) ? body.from : from);
  if (from > to) return j({ error: "`from` is after `to`" }, 400);
  if (to > appToday()) return j({ error: "`to` is in the future" }, 400);

  const modelOk = (m: string) => /^[a-zA-Z0-9._:-]{3,80}$/.test(m);
  const reqGemini = String(body.gemini_model || "").trim();
  /* `gemini_qa_model` is still accepted so that anything already calling the deployed function keeps
     working; it now names an OpenAI model, which is why `openai_qa_model` and plain `qa_model` are
     the names to use. */
  const reqQa = String(body.openai_qa_model || body.qa_model || body.gemini_qa_model || "").trim();
  if (reqGemini && !modelOk(reqGemini)) return j({ error: "that does not look like a Gemini model name" }, 400);
  if (reqQa && !modelOk(reqQa)) return j({ error: "that does not look like an OpenAI model name" }, 400);
  const geminiModel = reqGemini || GEMINI_MODEL;
  const qaModel = reqQa || OPENAI_QA_MODEL;

  /* ONLY THE TRANSCRIBER'S KEY BLOCKS THE RUN. A missing CHATGPT_API_KEY is reported and the judge is
     paused (oneStep), because refusing `work` over it is precisely the regression that left
     recordings transcribed and never assessed the last time these two halves were split. */
  const needsModels = action === "work" || action === "run" || action === "retry";
  if (needsModels && !GEMINI_KEY) return j({ error: "GEMINI_API_KEY is not set in Edge Function Secrets" }, 500);

  try {
    if (action === "status") {
      const queue: Record<string, number> = {};
      for (const st of ["pending","transcribing","qa_pending","qa_running","completed","skipped_existing","failed"]) {
        const { count } = await db.schema("acc").from("transcription_queue")
          .select("id", { count: "exact", head: true }).eq("status", st);
        queue[st] = count ?? 0;
      }
      /* `*`, not `id`: crm_followups is keyed on follow_up_id and crm_leads on lead_id, so selecting
         an `id` column errored and this reported 0 known follow-ups while the table held 1,267. */
      const one = async (table: string, filter?: (q: any) => any) => {
        let q = db.schema("acc").from(table).select("*", { count: "exact", head: true });
        if (filter) q = filter(q);
        const { count } = await q;
        return count ?? 0;
      };
      const { data: snap } = await db.schema("acc").from("crm_snapshots")
        .select("id, snapshot_date, revision, status, lead_count, followup_count, recording_count, new_recording_count, raw_bytes, error_text, fetched_at")
        .order("fetched_at", { ascending: false }).limit(1).maybeSingle();
      const { data: today } = await db.schema("acc").from("daily_qa_summary_v")
        .select("*").order("date", { ascending: false }).limit(3);
      return j({ ok: true, queue,
                 transcripts: { total: await one("call_transcripts"),
                                completed: await one("call_transcripts", (q) => q.eq("status", "completed")),
                                non_transcribable: await one("call_transcripts", (q) => q.eq("status", "non_transcribable")),
                                failed: await one("call_transcripts", (q) => q.eq("status", "failed")) },
                 qa_results: await one("followup_qa"),
                 followups_known: await one("crm_followups"),
                 leads_known: await one("crm_leads"),
                 last_snapshot: snap || null, recent_days: today || [],
                 transcription_model: geminiModel, transcription_vendor: "gemini",
                 qa_model: qaModel, qa_vendor: "openai",
                 timezone: APP_TZ_NAME, next_snapshot_for: appYesterday(),
                 gemini_key_present: !!GEMINI_KEY, chatgpt_key_present: !!OPENAI_KEY,
                 ...(OPENAI_KEY ? {} : { qa_paused: "CHATGPT_API_KEY is not set - transcripts are queued for QA, not lost" }) });
    }

    if (action === "retry") {
      /* LOOK BEFORE WRITING. A retry resumes at the phase that failed, so retrying a QA failure never
         re-transcribes and never re-bills the audio call. */
      const followUpId = Number(body.follow_up_id || body.id);
      if (!followUpId) return j({ error: "missing follow_up_id" }, 400);
      const { data: rowFound, error: readErr } = await db.schema("acc").from("transcription_queue")
        .select("id, status, fail_phase, transcript_id, attempt_count, qa_attempt_count, snapshot_date, call_date")
        .eq("follow_up_id", followUpId).maybeSingle();
      if (readErr) return j({ error: readErr.message }, 500);
      let row = rowFound;
      if (!row) {
        /* A WAITING CALL THAT WAS NEVER QUEUED (the CRM API flagged it recording_eligible but the nightly
           queue build did not pick it up) still has to be retryable by hand. It gets its own queue row
           here, built from the CRM follow-up itself, and from then on is exactly an ordinary waiting row. */
        const { data: fu, error: fuErr } = await db.schema("acc").from("crm_followups")
          .select("follow_up_id, lead_id, call_date, recording_url, callid, has_recording")
          .eq("follow_up_id", followUpId).maybeSingle();
        if (fuErr) return j({ error: fuErr.message }, 500);
        if (!fu) return j({ error: "no such follow-up" }, 404);
        if (!fu.has_recording || !fu.recording_url) {
          return j({ error: "this call has no recording to transcribe" }, 409);
        }
        const { data: seq0 } = await db.rpc("next_crm_queue_block", { n: 1 });
        const { data: latest0 } = await db.schema("acc").from("transcription_queue")
          .select("snapshot_date").order("snapshot_date", { ascending: false }).limit(1).maybeSingle();
        const { error: insErr } = await db.schema("acc").from("transcription_queue").insert({
          follow_up_id: fu.follow_up_id, lead_id: fu.lead_id, call_date: fu.call_date,
          snapshot_date: latest0?.snapshot_date || null, recording_url: fu.recording_url, callid: fu.callid,
          queue_seq: Number(seq0) || Date.now(), status: "pending",
        });
        if (insErr && !/duplicate key/i.test(insErr.message)) return j({ error: insErr.message }, 500);
        const { data: made, error: madeErr } = await db.schema("acc").from("transcription_queue")
          .select("id, status, fail_phase, transcript_id, attempt_count, qa_attempt_count, snapshot_date, call_date")
          .eq("follow_up_id", followUpId).maybeSingle();
        if (madeErr || !made) return j({ error: madeErr?.message || "could not queue that recording" }, 500);
        row = made;
      }
      /* WAITING OR STUCK, NOT ONLY FAILED. A recording that is still queued is started right now
         instead of waiting its turn; one "in flight" for longer than the stale window was killed by
         the worker limit and is reset. One genuinely running a moment ago is left alone. */
      const waiting = CLAIMABLE.includes(String(row.status));
      if (IN_FLIGHT.includes(String(row.status))) {
        const { data: fresh } = await db.schema("acc").from("transcription_queue").select("started_at, updated_at")
          .eq("id", row.id).maybeSingle();
        const since = new Date(String(fresh?.started_at || fresh?.updated_at || 0)).getTime();
        if (Date.now() - since < STALE_MINUTES * 60e3) {
          return j({ error: `that recording is already ${row.status} - wait for it to finish`, queue_status: row.status }, 409);
        }
      }
      const resumeQa = !body.force_transcribe && (row.fail_phase === "qa" || !!row.transcript_id
        || row.status === "qa_pending" || row.status === "qa_running");
      if (row.call_date && String(row.call_date) < FORWARD_ONLY_EFFECTIVE_DATE) {
        const { data: existingQa, error: qaReadErr } = await db.schema("acc").from("followup_qa")
          .select("id").eq("follow_up_id", followUpId).maybeSingle();
        if (qaReadErr) return j({ error: qaReadErr.message }, 500);
        if (existingQa) {
          return j({ error: "historical QA result is immutable and cannot be replaced by retry",
                     follow_up_id: followUpId, call_date: row.call_date }, 409);
        }
      }
      /* To the BACK of the queue, so a call retried by hand cannot starve the day's own work - it is
         then claimed by id below, so it still runs first. */
      const { data: seq } = await db.rpc("next_crm_queue_block", { n: 1 });
      /* next_claimable_follow_up (20260922110000) only claims leads in TODAY's decision-day response -
         a lead not in today's CRM feed is never picked up automatically. A hand-retried row must work
         regardless, so it is stamped into today's scope here rather than made a special case in the
         claim function: it becomes exactly as eligible as anything the day itself queued. */
      const { data: latestRow } = await db.schema("acc").from("transcription_queue")
        .select("snapshot_date").order("snapshot_date", { ascending: false }).limit(1).maybeSingle();
      const { data: updated, error } = await db.schema("acc").from("transcription_queue")
        .update({ status: resumeQa ? "qa_pending" : "pending",
                  queue_seq: Number(seq) || Date.now(),
                  snapshot_date: latestRow?.snapshot_date || row.snapshot_date,
                  started_at: null, finished_at: null, updated_at: nowIso() })
        .eq("id", row.id).eq("status", row.status).select("id, status").maybeSingle();
      if (error) return j({ error: error.message }, 500);
      if (!updated) return j({ error: "that recording changed state just now - try again" }, 409);
      /* A recording that never finished has no QA to replace; deleting only applies to a re-judge of
         one that failed or was reset, and never for a plain waiting row. */
      if (resumeQa && !waiting && body.replace_qa !== false) {
        await db.schema("acc").from("followup_qa").delete().eq("follow_up_id", followUpId);
      }
      return j({ ok: true, follow_up_id: followUpId, resumed_at: updated.status,
                 work: await doWork(db, GEMINI_KEY, OPENAI_KEY, geminiModel, qaModel, followUpId) });
    }

    // Read-only: the project facts the judge is given right now, straight from the JainE Reckoner.
    if (action === "reckoner_catalogue") {
      const rk = await loadReckonerCatalogue(db);
      return j({ ok: !!rk, source: rk?.source ?? null, chars: rk?.text.length ?? 0, text: rk?.text ?? null });
    }
    // Read-only: re-judge calls with the current rules and return the verdicts. Saves nothing.
    if (action === "qa_preview") {
      if (!OPENAI_KEY) return j({ error: "CHATGPT_API_KEY is not set in Edge Function Secrets" }, 500);
      const ids = (Array.isArray(body.follow_up_ids) ? body.follow_up_ids : [body.follow_up_id])
        .map(Number).filter(Boolean).slice(0, 5);
      const results = await Promise.all(ids.map(async (id: number) => {
        try {
          const { data: f } = await db.schema("acc").from("followup_qa")
            .select("recording_url").eq("follow_up_id", id).maybeSingle();
          if (!f?.recording_url) return { follow_up_id: id, status: "error", error: "no judged recording for this call" };
          return await qaPhase(db, { follow_up_id: id, recording_url: f.recording_url }, OPENAI_KEY, qaModel, true);
        } catch (e) { return { follow_up_id: id, status: "error", error: String((e as any)?.message || e).slice(0, 300) }; }
      }));
      return j({ ok: true, action, results });
    }
    if (action === "qual_pitch") {
      /* Backfill / redo of the qualification-parameters check on calls that already have a QA result.
         follow_up_id or follow_up_ids for named calls; otherwise every call in from/to (default yesterday)
         still missing a verdict (force: true re-judges ones already done). Never touches the main QA. */
      if (!OPENAI_KEY) return j({ error: "CHATGPT_API_KEY is not set in Edge Function Secrets" }, 500);
      let ids: number[] = (Array.isArray(body.follow_up_ids) ? body.follow_up_ids : [body.follow_up_id])
        .map(Number).filter(Boolean).slice(0, 60);
      if (!ids.length) {
        let q = db.schema("acc").from("followup_qa").select("follow_up_id").gte("call_date", from).lte("call_date", to);
        if (!body.force) q = q.is("qual_pitch_status", null);
        const { data: rows, error: qErr } = await q.order("follow_up_id", { ascending: true })
          .limit(Math.min(Number(body.limit) || 60, 60));
        if (qErr) return j({ error: qErr.message }, 500);
        ids = (rows || []).map((r: any) => Number(r.follow_up_id));
      }
      const results: any[] = [];
      for (let i = 0; i < ids.length; i += 6) {
        results.push(...await Promise.all(ids.slice(i, i + 6).map(async (id) => {
          try { const c: any = await qualPitchCheck(db, id, OPENAI_KEY, qaModel);
                return { follow_up_id: id, status: c?.status ?? "out_of_scope" }; }
          catch (e) { return { follow_up_id: id, status: "error", error: String((e as any)?.message || e).slice(0, 300) }; }
        })));
      }
      return j({ ok: true, action, checked: results.length, results });
    }
    if (action === "launch_offer") {
      /* Backfill / redo of the Ananta launch-offer check on calls that already have a QA result.
         Optional follow_up_id for one call; otherwise every in-scope call still missing a verdict
         (force: true re-judges ones already done). Never touches the main QA. */
      if (!OPENAI_KEY) return j({ error: "CHATGPT_API_KEY is not set in Edge Function Secrets" }, 500);
      const one = Number(body.follow_up_id || 0);
      let ids: number[] = [];
      if (one) ids = [one];
      else if (Array.isArray(body.follow_up_ids)) ids = body.follow_up_ids.map(Number).filter(Boolean).slice(0, 50);
      else {
        // Every Ananta call with a QA result: Launch Offer leads are judged, the rest marked Not Applicable.
        // Optionally limited to from/to call dates (11 Dec 2026, to redo one day under the offer-due rule).
        let q = db.schema("acc").from("followup_qa").select("follow_up_id").ilike("business_unit_name", "%ananta%");
        if (!body.force) q = q.is("launch_offer_status", null);
        if (body.from) q = q.gte("call_date", String(body.from));
        if (body.to) q = q.lte("call_date", String(body.to));
        const { data: rows, error: qErr } = await q.order("call_date", { ascending: true })
          .limit(Math.min(Number(body.limit) || 200, 500));
        if (qErr) return j({ error: qErr.message }, 500);
        ids = (rows || []).map((r: any) => Number(r.follow_up_id));
      }
      const results: any[] = [];
      for (const id of ids) {
        try { const c: any = await launchOfferCheck(db, id, OPENAI_KEY, qaModel);
              results.push({ follow_up_id: id, status: c?.status ?? "out_of_scope" }); }
        catch (e) { results.push({ follow_up_id: id, status: "error", error: String((e as any)?.message || e).slice(0, 300) }); }
      }
      return j({ ok: true, action, checked: results.length, results });
    }

    if (action === "emi_offer") {
      /* Backfill / redo of the Ananta EMI-offer check on calls that already have a QA result. Optional
         follow_up_id for one call; otherwise every Ananta call still missing a verdict (force: true
         re-judges ones already done) - calls not from an EMI source come back out_of_scope. */
      if (!OPENAI_KEY) return j({ error: "CHATGPT_API_KEY is not set in Edge Function Secrets" }, 500);
      const one = Number(body.follow_up_id || 0);
      let ids: number[] = [];
      if (one) ids = [one];
      else {
        const { data: leads, error: lErr } = await db.schema("acc").from("crm_leads")
          .select("lead_id, source_name:raw->>source_name").ilike("business_unit_name", "%ananta%");
        if (lErr) return j({ error: lErr.message }, 500);
        const emiLeads = (leads || []).filter((l: any) => /\bemi\b/i.test(String(l.source_name ?? ""))).map((l: any) => Number(l.lead_id));
        if (emiLeads.length) {
          let q = db.schema("acc").from("followup_qa").select("follow_up_id").in("lead_id", emiLeads);
          if (!body.force) q = q.is("emi_offer_status", null);
          const { data: rows, error: qErr } = await q.order("call_date", { ascending: true })
            .limit(Math.min(Number(body.limit) || 200, 500));
          if (qErr) return j({ error: qErr.message }, 500);
          ids = (rows || []).map((r: any) => Number(r.follow_up_id));
        }
      }
      const results: any[] = [];
      for (const id of ids) {
        try { const c: any = await emiOfferCheck(db, id, OPENAI_KEY, qaModel);
              results.push({ follow_up_id: id, status: c?.status ?? "out_of_scope" }); }
        catch (e) { results.push({ follow_up_id: id, status: "error", error: String((e as any)?.message || e).slice(0, 300) }); }
      }
      return j({ ok: true, action, checked: results.length, results });
    }

    if (action === "spot_booking") {
      /* Backfill / redo of the Dream World City spot-booking check on calls that already have a QA
         result. Optional follow_up_id for one call; otherwise every DWC call still missing a verdict
         (force: true re-judges ones already done), optionally limited to from/to call dates. */
      if (!OPENAI_KEY) return j({ error: "CHATGPT_API_KEY is not set in Edge Function Secrets" }, 500);
      const one = Number(body.follow_up_id || 0);
      let ids: number[] = [];
      if (one) ids = [one];
      else if (Array.isArray(body.follow_up_ids)) ids = body.follow_up_ids.map(Number).filter(Boolean).slice(0, 50);
      else {
        let q = db.schema("acc").from("followup_qa").select("follow_up_id").ilike("business_unit_name", "%world city%");
        if (!body.force) q = q.is("spot_booking_status", null);
        if (body.from) q = q.gte("call_date", String(body.from));
        if (body.to) q = q.lte("call_date", String(body.to));
        const { data: rows, error: qErr } = await q.order("call_date", { ascending: false })
          .limit(Math.min(Number(body.limit) || 200, 500));
        if (qErr) return j({ error: qErr.message }, 500);
        ids = (rows || []).map((r: any) => Number(r.follow_up_id));
      }
      const results: any[] = [];
      for (const id of ids) {
        try { const c: any = await spotBookingCheck(db, id, OPENAI_KEY, qaModel);
              results.push({ follow_up_id: id, status: c?.status ?? "out_of_scope" }); }
        catch (e) { results.push({ follow_up_id: id, status: "error", error: String((e as any)?.message || e).slice(0, 300) }); }
      }
      return j({ ok: true, action, checked: results.length, results });
    }

    if (action === "snapshot") {
      const out = await doSnapshot(db, from, to, trigger);
      return out instanceof Response ? out : j({ ok: true, action, ...out });
    }
    if (action === "work") {
      return j({ ok: true, action, ...(await doWork(db, GEMINI_KEY, OPENAI_KEY, geminiModel, qaModel)) });
    }
    if (action === "run") {
      const snap = await doSnapshot(db, from, to, trigger);
      if (snap instanceof Response) return snap;
      return j({ ok: true, action, snapshot: snap,
                 work: await doWork(db, GEMINI_KEY, OPENAI_KEY, geminiModel, qaModel) });
    }
    return j({ error: `unknown action "${action}"` }, 400);
  } catch (e) {
    return j({ error: String((e as any)?.message || e) }, 500);
  }
});
