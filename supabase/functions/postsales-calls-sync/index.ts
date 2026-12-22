// POST SALES CALL RECORDINGS — FasterQ -> our database -> our S3.
//
// WHY THIS RUNS EVERY DAY AND NOT EVERY MONTH. FasterQ keeps a month at most; we pay them to track
// calls, not to store them. The plan when this was asked for was a monthly download, and that
// cannot work, because of what their API actually allows:
//
//   * a query may not span more than 7 days - longer is refused outright;
//   * at most 500 rows come back, and NOTHING IN THE RESPONSE SAYS SO. A week holding 505 calls
//     answers `"count": 500` with a straight face. (Found by splitting one week in two and getting
//     326 + 179 back.) Rows come oldest first, so what a truncated answer silently drops is the
//     NEWEST calls - the ones anybody would actually be looking for;
//   * `page` and `offset` are accepted and ignored. There is no paging;
//   * 30 requests a minute;
//   * `from` and `to` on the same date return nothing at all - the range has to cross midnight.
//
// So: one day at a time, and if a day comes back at exactly the cap, SPLIT IT AND ASK AGAIN rather
// than believe it (see fetchWindow). The busiest day seen so far is 174 calls, well under - but a
// cap that lies quietly is worth the twenty lines it takes to stop trusting it.
//
// THE AUDIO IS COPIED, deliberately, unlike transcription-sync next door, which never stores audio
// and re-fetches from Knowlarity instead. The difference is that Knowlarity still has last year's
// recording and FasterQ will not have last month's. About 45% of calls carry one, roughly 120
// minutes a working day: call it 300 MB a month, under 4 GB a year. Storage is not the constraint;
// the collection window is.
//
// AND IT IS COPIED SOMEWHERE PRIVATE. FasterQ's recording URLs are open to the whole internet - no
// token, no signature, no expiry on the link itself. Ours land in the same private bucket as every
// other document and are played through s3-sign like all of them.
//
// Actions: sync (fetch days, then mirror) | mirror (just the queue) | status.
// Auth: the `postsales_calls` token in acc.job_secrets (what pg_cron sends), or a signed-in user
// who passes postsales.can_see_calls() (the "Sync now" button on the page).
// Deployed with --no-verify-jwt because pg_cron has no JWT; both paths are checked below.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";

const FQ_URL = "https://api.fasterq.in/api/integrations/calls";
const PAGE_CAP = 500;          // their silent ceiling
const MIN_SPLIT_MS = 30 * 60e3; // stop splitting at half an hour; below that, record it and move on
const MIRROR_BATCH = 40;       // recordings copied per invocation - the cron comes back for the rest
const SAVE_BATCH = 10;         // calls saved per statement - see syncDays
const REQ_GAP_MS = 2200;       // 30/minute is the limit; ~27/minute is the pace

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-job-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const iso = (d: Date) => d.toISOString().replace(/\.\d+Z$/, "Z");

/* ------------------------------------------------------------------ FasterQ */

let lastCall = 0;
async function fqGet(key: string, from: Date, to: Date) {
  const u = new URL(FQ_URL);
  u.searchParams.set("from", iso(from));
  u.searchParams.set("to", iso(to));
  u.searchParams.set("limit", String(PAGE_CAP));

  /* THE PACE AND THE RECOVERY ARE TWO DIFFERENT THINGS. REQ_GAP_MS keeps this run under their 30 a
     minute; it cannot keep anything ELSE under it - a backfill started by hand, a second run, a
     window that split into eight. Their 429 is per minute and clears on its own, so being told to
     slow down is a reason to wait, not to abandon a backfill half-done and leave a day missing. */
  for (let attempt = 0; ; attempt++) {
    const wait = REQ_GAP_MS - (Date.now() - lastCall);
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();

    const r = await fetch(u.toString(), { headers: { Authorization: `Bearer ${key}` } });
    const text = await r.text();
    let body: any = null;
    try { body = JSON.parse(text); } catch { /* handled below */ }

    const throttled = r.status === 429 || /too many requests/i.test(String(body?.error || ""));
    if (throttled) {
      if (attempt >= 4) throw new Error("FasterQ kept refusing: 30 requests a minute, five times over");
      const pause = 20000 + attempt * 15000;   // 20s, 35s, 50s, 65s - their window is a minute
      console.log(`fasterq: throttled, waiting ${pause / 1000}s then trying again`);
      await sleep(pause);
      continue;
    }

    if (!r.ok) throw new Error(`FasterQ ${r.status}: ${text.slice(0, 200)}`);
    if (!body) throw new Error(`FasterQ sent no JSON: ${text.slice(0, 200)}`);
    if (body?.error) throw new Error(`FasterQ: ${body.error}`);
    return Array.isArray(body?.data) ? body.data : [];
  }
}

/* A window, and the halves of it if the answer came back at exactly the cap. Returns every row it
   could see, de-duplicated by callId (the halves overlap at their shared edge by a millisecond of
   rounding, and the same call must not be counted twice). `truncated` means we hit the floor of
   MIN_SPLIT_MS still at the cap - 500 calls inside half an hour, which would be new. */
async function fetchWindow(key: string, from: Date, to: Date, out: Map<string, any>, depth = 0): Promise<boolean> {
  const rows = await fqGet(key, from, to);
  for (const r of rows) if (r?.callId) out.set(String(r.callId), r);
  if (rows.length < PAGE_CAP) return false;

  const span = to.getTime() - from.getTime();
  if (span <= MIN_SPLIT_MS || depth > 6) {
    console.error(`fasterq: ${PAGE_CAP} rows in ${Math.round(span / 60e3)} min - cannot split further`);
    return true;
  }
  const mid = new Date(from.getTime() + Math.floor(span / 2));
  const a = await fetchWindow(key, from, mid, out, depth + 1);
  const b = await fetchWindow(key, mid, to, out, depth + 1);
  return a || b;
}

/* ------------------------------------------------------------------ S3 */

function s3Client() {
  const bucket = Deno.env.get("S3_BUCKET");
  const region = Deno.env.get("S3_REGION");
  const ak = Deno.env.get("AWS_ACCESS_KEY_ID");
  const sk = Deno.env.get("AWS_SECRET_ACCESS_KEY");
  if (!bucket || !region || !ak || !sk) throw new Error("S3 secrets not configured");
  return { bucket, region, aws: new AwsClient({ accessKeyId: ak, secretAccessKey: sk, region, service: "s3" }) };
}

// portal/... so it sits under the same root as every other file and s3-sign signs it unchanged.
function recordingKey(callId: string, startTime: string) {
  const d = new Date(startTime);
  const p = (n: number) => String(n).padStart(2, "0");
  const safe = callId.replace(/[^A-Za-z0-9_-]/g, "");
  return `portal/post-sales/call-recordings/${d.getUTCFullYear()}/${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())}/${safe}.mp3`;
}

/* ------------------------------------------------------------------ the work */

async function mirrorQueue(db: any, limit: number) {
  const { data: todo, error } = await db.schema("postsales").from("agent_calls")
    .select("call_id,start_time,rec_url,mirror_tries")
    .not("rec_url", "is", null).is("storage_path", null)
    .lt("mirror_tries", 5)
    .order("start_time", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`queue: ${error.message}`);
  if (!todo?.length) return 0;

  const { bucket, region, aws } = s3Client();
  let done = 0;
  for (const row of todo) {
    try {
      const got = await fetch(row.rec_url);
      if (!got.ok) throw new Error(`recording ${got.status}`);
      const bytes = new Uint8Array(await got.arrayBuffer());
      if (!bytes.length) throw new Error("recording was empty");

      const key = recordingKey(row.call_id, row.start_time);
      const url = `https://${bucket}.s3.${region}.amazonaws.com/${key.split("/").map(encodeURIComponent).join("/")}`;
      const put = await aws.fetch(url, {
        method: "PUT",
        body: bytes,
        headers: { "Content-Type": "audio/mpeg", "Content-Length": String(bytes.length) },
      });
      if (!put.ok) throw new Error(`S3 PUT ${put.status}: ${(await put.text().catch(() => "")).slice(0, 150)}`);

      await db.schema("postsales").from("agent_calls").update({
        storage_path: "s3:" + key,
        rec_bytes: bytes.length,
        mirrored_at: new Date().toISOString(),
        mirror_error: null,
        updated_at: new Date().toISOString(),
      }).eq("call_id", row.call_id);
      done++;
    } catch (e) {
      // A recording that has already been swept away at their end must not block the queue for
      // ever, so the attempt is counted and the row drops out after five.
      await db.schema("postsales").from("agent_calls").update({
        mirror_error: String(e).slice(0, 300),
        mirror_tries: (row.mirror_tries || 0) + 1,
        updated_at: new Date().toISOString(),
      }).eq("call_id", row.call_id);
    }
  }
  return done;
}

async function syncDays(db: any, key: string, from: Date, to: Date) {
  const seen = new Map<string, any>();
  let truncated = false;

  // day by day: comfortably inside the 7-day rule, and one bad day cannot spoil the rest
  for (let t = from.getTime(); t < to.getTime(); t += 86400e3) {
    const dayFrom = new Date(t);
    const dayTo = new Date(Math.min(t + 86400e3, to.getTime()));
    if (await fetchWindow(key, dayFrom, dayTo, seen)) truncated = true;
  }

  const rows = [...seen.values()].map((c) => ({
    call_id: String(c.callId),
    start_time: c.startTime,
    answered: !!c.answered,
    inbound: !!c.inbound,
    duration_sec: Number(c.duration) || 0,
    ring_duration_sec: c.ringDuration == null ? null : Number(c.ringDuration),
    number: c.number ?? null,
    phone_e164: c.phoneE164 ?? null,
    phonebook_name: c.phonebookName ?? null,
    agent_user_id: c.userId ?? null,
    agent_name: c.userName ?? null,
    agent_phone: c.userPhone ?? null,
    rec_url: c.recUrl ?? null,
    fq_created_at: c.createdAt ?? null,
    updated_at: new Date().toISOString(),
  }));

  let created = 0;
  if (rows.length) {
    // Which of these we had not seen before - asked before the upsert, for the run log.
    const ids = rows.map((r) => r.call_id);
    const { data: had } = await db.schema("postsales").from("agent_calls")
      .select("call_id").in("call_id", ids);
    const known = new Set((had || []).map((r: any) => r.call_id));
    created = ids.filter((i) => !known.has(i)).length;

    // A FEW at a time (22 Dec 2026; it was 500). A trigger on the table looks up who each number belongs to, about a
    // quarter of a second for a known customer, and PostgREST cancels any statement at 8 seconds - so one save of
    // 80-odd calls was cancelled whole, run after run, and nothing was stored. What is saved stays saved.
    for (let i = 0; i < rows.length; i += SAVE_BATCH) {
      const { error } = await db.schema("postsales").from("agent_calls")
        .upsert(rows.slice(i, i + SAVE_BATCH), { onConflict: "call_id" });
      if (error) throw new Error(`upsert: ${error.message}`);
    }
  }
  return { seen: rows.length, created, truncated };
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
    const action = String(body.action || "sync");

    /* ---- who is asking. Either the job token pg_cron holds, or a person the database agrees may
       see these calls. Nothing else gets in, and the token is never compared loosely. */
    const { data: secrets } = await db.schema("acc").from("job_secrets")
      .select("name,value").in("name", ["postsales_calls", "fasterq_api_key"]);
    const secret = (n: string) => (secrets || []).find((s: any) => s.name === n)?.value || "";
    const jobToken = secret("postsales_calls");
    const apiKey = secret("fasterq_api_key");
    if (!apiKey) return j({ error: "fasterq_api_key is not set in acc.job_secrets" }, 500);

    let who = "";
    const sent = req.headers.get("x-job-token") || "";
    if (jobToken && sent && sent === jobToken) {
      who = "cron";
    } else {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      if (!token) return j({ error: "unauthorized" }, 401);
      const asUser = createClient(SB, Deno.env.get("SUPABASE_ANON_KEY") || SRV, {
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
      const { data: ok, error } = await asUser.schema("postsales").rpc("can_see_calls");
      if (error || ok !== true) return j({ error: "You do not have access to call recordings." }, 403);
      who = "user";
    }

    if (action === "status") {
      const { data: runs } = await db.schema("postsales").from("call_sync_runs")
        .select("*").order("started_at", { ascending: false }).limit(5);
      const { count: total } = await db.schema("postsales").from("agent_calls")
        .select("call_id", { count: "exact", head: true });
      const { count: waiting } = await db.schema("postsales").from("agent_calls")
        .select("call_id", { count: "exact", head: true })
        .not("rec_url", "is", null).is("storage_path", null).lt("mirror_tries", 5);
      return j({ ok: true, who, calls: total ?? 0, recordings_waiting: waiting ?? 0, runs: runs || [] });
    }

    if (action === "mirror") {
      const done = await mirrorQueue(db, Number(body.limit) || MIRROR_BATCH);
      return j({ ok: true, who, mirrored: done });
    }

    /* ---- sync. Default is the last two days: today, and yesterday again in case the run that
       should have caught it did not, or a call landed after it went. Re-running is free - call_id
       is the key, so a day fetched twice updates rather than doubles. */
    const now = new Date();
    const to = body.to ? new Date(String(body.to)) : new Date(now.getTime() + 60e3);
    const from = body.from
      ? new Date(String(body.from))
      : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
    if (isNaN(+from) || isNaN(+to) || from >= to) return j({ error: "bad from/to" }, 400);
    if (to.getTime() - from.getTime() > 40 * 86400e3) return j({ error: "range too long - 40 days max" }, 400);

    const { data: runRow } = await db.schema("postsales").from("call_sync_runs")
      .insert({ day_from: iso(from).slice(0, 10), day_to: iso(to).slice(0, 10) })
      .select("id").single();
    const runId = runRow?.id;

    try {
      const r = await syncDays(db, apiKey, from, to);
      // Agent -> login and number -> customer are filled in by a trigger on the table, so they are
      // right however a row arrives, not only when it arrives through here.
      const mirrored = await mirrorQueue(db, Number(body.limit) || MIRROR_BATCH);

      if (runId) await db.schema("postsales").from("call_sync_runs").update({
        finished_at: new Date().toISOString(),
        calls_seen: r.seen, calls_new: r.created, recs_mirrored: mirrored,
        truncated: r.truncated, ok: true,
      }).eq("id", runId);

      return j({ ok: true, who, from: iso(from), to: iso(to), ...r, mirrored });
    } catch (e) {
      if (runId) await db.schema("postsales").from("call_sync_runs").update({
        finished_at: new Date().toISOString(), ok: false, error: String(e).slice(0, 500),
      }).eq("id", runId);
      throw e;
    }
  } catch (e) {
    console.error("postsales-calls-sync", e);
    return j({ error: String(e) }, 500);
  }
});
