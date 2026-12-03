// 2 Dec 2026 (Ayush): CP Monitoring - open ONLY the Booking Form + Cost Sheet pages of a booking, never the KYC / ID cards
// or the payment proofs. The Booking Form flow upload is one PDF holding everything; its AI reader noted each part and its
// page count in order (booking_audits.result.read.documents_seen, returned by cpm.booking_form as `docs`).
// The browser cannot read the S3 file itself (the bucket allows no cross-site reads - "Failed to fetch"), so the pages are
// cut out here and the small PDF is sent back.
// POST {id: <cpm.bookings.id>} with the user's token. cpm.booking_form runs AS THE CALLER (it refuses anyone not in CP
// Monitoring). Deployed WITHOUT gateway JWT check (--no-verify-jwt) so the warm-up can be called by the cron: the normal
// path still needs the person's own token (cpm.booking_form refuses anyone else), the warm-up needs the job secret.
//
// 2 Dec 2026 later (Ayush: "Booking Form + Cost Sheet not added" for new customers): when the reader did NOT split the upload
// (one entry like "Booking Form, Cost Sheets, Payment Receipts, ID Cards" for all 22 pages - 8 of 50 bookings), or its page
// count does not match the file, the file is shown ONCE to Gemini, which names each page; only the pages it calls Booking /
// Application Form or Cost Sheet are kept. The answer is remembered next to the file in S3 (portal/cp-form-pages/...json), so
// the next open is instant. KYC / ID / payment pages are still never opened.
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import { PDFDocument } from "https://esm.sh/pdf-lib@1.17.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const KEEP = /booking form|cost sheet|application form/i;
const DROP = /kyc|identity|id card|aadhaar|aadhar|\bpan\b|voter|passport|payment|receipt|cheque|screenshot|bank/i;
const GKEY = Deno.env.get("GEMINI_API_KEY") || Deno.env.get("GEMINI_KEY") || "";
const GMODEL = Deno.env.get("CP_FORM_PAGES_MODEL") || "gemini-flash-latest";

async function geminiUpload(bytes: Uint8Array, name: string) {
  const start = await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files", {
    method: "POST",
    headers: { "x-goog-api-key": GKEY, "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(bytes.byteLength), "X-Goog-Upload-Header-Content-Type": "application/pdf",
      "Content-Type": "application/json" },
    body: JSON.stringify({ file: { display_name: name } }) });
  if (!start.ok) throw new Error(`upload start ${start.status}`);
  const url = start.headers.get("x-goog-upload-url"); if (!url) throw new Error("no upload url");
  const put = await fetch(url, { method: "POST", headers: { "Content-Length": String(bytes.byteLength), "X-Goog-Upload-Offset": "0",
    "X-Goog-Upload-Command": "upload, finalize" }, body: bytes });
  if (!put.ok) throw new Error(`upload ${put.status}`);
  const info = await put.json().catch(() => ({}));
  const uri = info?.file?.uri, fname = info?.file?.name; if (!uri) throw new Error("no file uri");
  let state = info?.file?.state || "PROCESSING";
  for (let i = 0; i < 30 && state === "PROCESSING"; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const st = await fetch(`https://generativelanguage.googleapis.com/v1beta/${fname}`, { headers: { "x-goog-api-key": GKEY } });
    state = (await st.json().catch(() => ({})))?.state || state;
  }
  if (state !== "ACTIVE") throw new Error(`file not readable (${state})`);
  return uri as string;
}

// which pages (0-based) are the Booking / Application Form or the Cost Sheet - asked page by page, kept only when named so
async function findPages(bytes: Uint8Array, total: number, name: string): Promise<number[]> {
  if (!GKEY) return [];
  const uri = await geminiUpload(bytes, name);
  const prompt = `This PDF (${total} pages) is a property booking file. It usually holds the Booking / Application Form, the Cost Sheet,
and also KYC documents (Aadhaar, PAN, passport, voter ID, photos), payment receipts, cheques, bank / UPI screenshots and other papers.
Look at EVERY page and say what it is. Answer JSON only: {"pages":[{"page":1,"kind":"booking_form"},...]} with one entry per page,
page numbers from 1 to ${total}, kind one of: booking_form (any page of the booking or application form, including its terms and
signature pages), cost_sheet (the price / cost breakup sheet), kyc, payment, other.`;
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GMODEL}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { file_data: { mime_type: "application/pdf", file_uri: uri } }] }],
      generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 16000 } }) });
  if (!r.ok) throw new Error(`gemini ${r.status}`);
  const gj = await r.json().catch(() => ({}));
  const raw = String(gj?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || "").join("") || "");
  let o: any = null; try { o = JSON.parse(raw); } catch (_) { const m = raw.match(/\{[\s\S]*\}/); if (m) o = JSON.parse(m[0]); }
  const list: any[] = Array.isArray(o) ? o : (o?.pages || []);
  const keep = new Set<number>();
  for (const p of list) {
    const n = Math.round(+p?.page), k = String(p?.kind || "");
    if (n >= 1 && n <= total && /^(booking_form|cost_sheet)$/.test(k)) keep.add(n - 1);
  }
  return [...keep].sort((a, b) => a - b);
}

// one uploaded file -> its PDF and the pages to keep (0-based); how = "reader" | "memo" | "gemini" | "none"
async function pagesOf(aws: AwsClient, s3url: (k: string) => string, path: string,
                       docs: { file?: string; pages?: number; what_it_is?: string }[]) {
  const nm = String(path).split("/").pop()!.replace(/^\d+_[a-z0-9]+_/i, "");
  const parts = docs.filter((x) => x && x.file === nm);
  let pick: number[] = []; let at = 0;
  for (const p of parts) {
    const n = +(p.pages || 0), w = String(p.what_it_is || "");
    if (KEEP.test(w) && !DROP.test(w)) for (let i = 0; i < n; i++) pick.push(at + i);
    at += n;
  }
  let key = String(path).slice(3).replace(/^\/+/, "");
  if (!["portal/", "legal/"].some((p) => key.startsWith(p))) key = "portal/" + key;
  const u = new URL(s3url(key)); u.searchParams.set("X-Amz-Expires", "120");
  const res = await fetch((await aws.sign(u.toString(), { method: "GET", aws: { signQuery: true } })).url);
  if (!res.ok) return { src: null, pick: [] as number[], how: "file " + res.status, total: 0 };
  const bytes = new Uint8Array(await res.arrayBuffer());
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = src.getPageCount();
  let how = "reader";
  if (!pick.length || total !== at) {
    // the reader did not split this file (or its count is off): the remembered page list, else ask Gemini once
    const memo = "portal/cp-form-pages/" + key.replace(/[^A-Za-z0-9._-]+/g, "_") + ".json";
    pick = []; how = "none";
    const got = await aws.fetch(s3url(memo)).catch(() => null);
    const m = got && got.ok ? await got.json().catch(() => null) : null;
    if (m && Array.isArray(m.pages) && m.total === total) { pick = m.pages; how = "memo"; }
    else {
      let err = "";
      pick = await findPages(bytes, total, nm).catch((e) => { err = String(e); return []; });
      how = pick.length ? "gemini" : "gemini found none " + err;
      if (pick.length) {
        const w = await aws.fetch(s3url(memo), { method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pages: pick, total, model: GMODEL, at: new Date().toISOString() }) }).catch(() => null);
        if (!w || !w.ok) how += " (not remembered: " + (w ? w.status : "error") + ")";
      }
    }
    pick = pick.filter((i) => Number.isInteger(i) && i >= 0 && i < total);
  }
  return { src, pick, how, total };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const auth = req.headers.get("Authorization") || "";
    const sbUrl = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const body = await req.json();
    const bucket = Deno.env.get("S3_BUCKET")!, region = Deno.env.get("S3_REGION")!;
    const aws = new AwsClient({ accessKeyId: Deno.env.get("AWS_ACCESS_KEY_ID")!, secretAccessKey: Deno.env.get("AWS_SECRET_ACCESS_KEY")!, region, service: "s3" });
    const s3url = (key: string) => `https://${bucket}.s3.${region}.amazonaws.com/${key.split("/").map(encodeURIComponent).join("/")}`;

    // WARM-UP (cron / admin only, x-ads-secret = acc.job_secrets 'ads_daily'): {warm_cases:[56,...]} finds and remembers the
    // pages of those Booking Form flow cases. Answers page NUMBERS only - never a file.
    if (Array.isArray(body?.warm_cases)) {
      const srv = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const H = { apikey: srv, Authorization: "Bearer " + srv, "Accept-Profile": "acc" };
      const sec = await fetch(`${sbUrl}/rest/v1/job_secrets?name=eq.ads_daily&select=value`, { headers: H }).then((x) => x.json()).catch(() => []);
      if (!sec?.[0]?.value || req.headers.get("x-ads-secret") !== sec[0].value) return j({ error: "not allowed" }, 401);
      const out: unknown[] = [];
      for (const cn of body.warm_cases.slice(0, 10)) {
        const c = await fetch(`${sbUrl}/rest/v1/flow_cases?case_no=eq.${+cn}&title=ilike.*booking%20form*&select=id,trigger_details,booking_audits(result)`, { headers: H })
          .then((x) => x.json()).catch(() => []);
        const row = c?.[0]; if (!row) { out.push({ case: cn, error: "no case" }); continue; }
        const au = Array.isArray(row.booking_audits) ? row.booking_audits[0] : row.booking_audits;
        const docs = au?.result?.read?.documents_seen || [];
        const files = (Array.isArray(row.trigger_details) ? row.trigger_details : []).map((e: any) => e?.value).filter((v: any) => typeof v === "string" && v.startsWith("s3:"));
        for (const path of files) {
          const r = await pagesOf(aws, s3url, path, docs).catch((e) => ({ pick: [], how: "error " + e, total: 0 }));
          out.push({ case: cn, total: r.total, pages: r.pick.map((i: number) => i + 1), how: r.how });
        }
      }
      return j({ ok: true, out });
    }

    const id = body?.id;
    const r = await fetch(`${sbUrl}/rest/v1/rpc/booking_form`, {
      method: "POST",
      headers: { Authorization: auth, apikey: anon, "Content-Type": "application/json", "Content-Profile": "cpm", "Accept-Profile": "cpm" },
      body: JSON.stringify({ p_id: id }),
    });
    if (!r.ok) return j({ error: (await r.text()).slice(0, 300) }, r.status === 401 ? 401 : 400);
    const d = await r.json();
    const files: string[] = d?.files || [];
    if (!d?.found || !files.length) return j({ error: "none" }, 404);
    const docs: { file?: string; pages?: number; what_it_is?: string }[] = Array.isArray(d.docs) ? d.docs : [];
    const out = await PDFDocument.create();
    let kept = 0;
    for (const path of files) {
      const { src, pick } = await pagesOf(aws, s3url, path, docs);
      if (!src || !pick.length) continue;
      (await out.copyPages(src, pick)).forEach((pg) => { out.addPage(pg); kept++; });
    }
    if (!kept) return j({ error: "unsplit" }, 422);
    return new Response(await out.save(), { headers: { ...cors, "Content-Type": "application/pdf" } });
  } catch (e) {
    return j({ error: String(e) }, 500);
  }
});
