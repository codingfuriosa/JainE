/* kyc-read (4 Dec 2026, Ayush): reads the PAN, Aadhaar or passport NUMBER off a card a customer has just uploaded on the Digital Booking Form's KYC page.

   WHY A FUNCTION OF ITS OWN. booking-form-public is the live customer form; nothing here may slow or break it. The page calls this one after a KYC
   upload, and if it fails in ANY way the page just opens the number field for the customer to type - the document has already been uploaded and kept.
   Nothing here ever fails an upload.

   WHAT IT DOES. POST {token, file_id} (the booking link's token, the id the upload gave back). The file is read from the file store (it must be one of
   THIS link's uploaded files), shown once to Gemini (which only copies out the number), and the answer is checked in code: a PAN must look like a PAN,
   an Aadhaar must be 12 digits and pass the Verhoeff check (so a misread digit is caught, and a masked "XXXX XXXX 1234" card gives nothing), a passport number
   6-9 letters / digits. A number that does not check out is treated as not read.
   Answers {ok:true, status:"read", value} or {ok:true, status:"none"} - never an error text, never a reason: the customer is never shown a failure.

   THREE TRIES PER FILE, kept here (a small note in the file store beside the upload, no database change), so a page that is reloaded or a bot cannot
   make it read the same card again and again. After the third the answer is "none" without reading.

   The number itself is never logged and never stored by this function: it goes back to the customer's own page, which fills the field.
   Public (the link's token is the key, as for uploading), so deployed with verify_jwt off. */
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";

const SB = Deno.env.get("SUPABASE_URL")!, SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, x-client-info, apikey, authorization", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const H = { apikey: SRV, Authorization: "Bearer " + SRV, "Content-Type": "application/json" };
const TOKEN = /^[a-f0-9]{64}$/;
const GKEY = Deno.env.get("GEMINI_API_KEY") || Deno.env.get("GEMINI_KEY") || "";
const GMODEL = Deno.env.get("KYC_READ_MODEL") || "gemini-flash-latest";
const MAX_TRIES = 3, READ_MS = 30_000, MAX_BYTES = 10 * 1024 * 1024;
const NONE = { ok: true, status: "none" };

async function db(path: string) {
  const r = await fetch(`${SB}/rest/v1/${path}`, { headers: { ...H, "Accept-Profile": "acc" } });
  const t = await r.text();
  if (!r.ok) throw new Error(`db ${r.status}`);
  return t ? JSON.parse(t) : null;
}
const awsClient = () => {
  const bucket = Deno.env.get("S3_BUCKET"), region = Deno.env.get("S3_REGION");
  const ak = Deno.env.get("AWS_ACCESS_KEY_ID"), sk = Deno.env.get("AWS_SECRET_ACCESS_KEY");
  if (!bucket || !region || !ak || !sk) return null;
  return { bucket, region, aws: new AwsClient({ accessKeyId: ak, secretAccessKey: sk, region, service: "s3" }) };
};
const s3url = (c: { bucket: string; region: string }, key: string) => `https://${c.bucket}.s3.${c.region}.amazonaws.com/${key.split("/").map(encodeURIComponent).join("/")}`;

// ---- checks done in code, never trusted to the model
const D = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const P = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
function verhoeff(num: string) { let c = 0; const a = num.split("").reverse().map(Number); for (let i = 0; i < a.length; i++) c = D[c][P[i % 8][a[i]]]; return c === 0; }
const TO_DIGIT: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", L: "1", Z: "2", S: "5", B: "8", G: "6" };
const TO_LETTER: Record<string, string> = { "0": "O", "1": "I", "2": "Z", "5": "S", "8": "B", "6": "G" };
function cleanPan(raw: unknown): string {
  let s = String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (s.length !== 10) return "";
  // by position: five letters, four digits, one letter - a look-alike in the wrong kind of place is put right
  s = s.split("").map((ch, i) => (i < 5 || i === 9) ? (/[0-9]/.test(ch) ? (TO_LETTER[ch] || ch) : ch) : (/[A-Z]/.test(ch) ? (TO_DIGIT[ch] || ch) : ch)).join("");
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(s) && "ABCFGHLJPTK".includes(s[3]) ? s : "";   // 4th letter = kind of holder (P person, C company ...)
}
function cleanAadhaar(raw: unknown): string {
  const s = String(raw ?? "").replace(/\D/g, "");
  return /^[2-9][0-9]{11}$/.test(s) && verhoeff(s) ? s : "";
}
function cleanPassport(raw: unknown): string {
  const s = String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^[A-Z0-9]{6,9}$/.test(s) && /[0-9]/.test(s) ? s : "";
}
const sniff = (b: Uint8Array) => new TextDecoder().decode(b.subarray(0, 5)) === "%PDF-" ? "application/pdf"
  : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? "image/jpeg"
  : b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? "image/png"
  : b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 ? "image/webp"
  : new TextDecoder().decode(b.subarray(4, 8)) === "ftyp" ? "image/heic" : "";
function b64(bytes: Uint8Array) { let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(bin); }

const PROMPTS: Record<string, string> = {
  pan: `This is a photo or scan of an Indian PAN card (Permanent Account Number). Copy out the PAN: 10 characters, five capital letters, four digits, one capital letter (like ABCDE1234F). Read it exactly as printed; do not guess a character you cannot see. If this is not a PAN card, or the number is not clearly readable, answer null. Answer JSON only: {"is_pan_card":true|false,"pan":"ABCDE1234F"|null}`,
  aadhaar: `This is a photo or scan of an Indian Aadhaar card or e-Aadhaar letter (front and / or back). Copy out the 12-digit Aadhaar number (printed as three groups of four digits). Ignore the 16-digit Virtual ID, enrolment numbers, phone numbers and PIN codes. If the number is masked (shown as XXXX XXXX followed by four digits), or this is not an Aadhaar card, or the 12 digits are not all clearly readable, answer null. Do not guess a digit. Answer JSON only: {"is_aadhaar_card":true|false,"masked":true|false,"aadhaar":"123456789012"|null}`,
  passport: `This is a photo or scan of the photo page of a passport. Copy out the passport number (the document number: usually 6 to 9 letters and digits, printed at the top right of the page and repeated at the start of the second line of the two machine-readable lines at the bottom). Where both are visible they must agree: prefer the machine-readable line, without its < filler signs. If this is not a passport photo page, or the number is not clearly readable, answer null. Do not guess a character. Answer JSON only: {"is_passport":true|false,"passport_no":"A1234567"|null}`,
};

async function readCard(kind: string, bytes: Uint8Array, mime: string): Promise<string> {
  if (!GKEY) return "";
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), READ_MS);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GMODEL}:generateContent`, {
      method: "POST", signal: ac.signal, headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY },
      body: JSON.stringify({ contents: [{ parts: [{ text: PROMPTS[kind] }, { inline_data: { mime_type: mime, data: b64(bytes) } }] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 400 } }) });
    if (!r.ok) return "";
    const gj = await r.json().catch(() => ({}));
    const raw = String(gj?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || "").join("") || "");
    let o: any = null; try { o = JSON.parse(raw); } catch (_) { const m = raw.match(/\{[\s\S]*\}/); if (m) { try { o = JSON.parse(m[0]); } catch (_e) { /* not JSON */ } } }
    if (!o) return "";
    if (kind === "pan") return o.is_pan_card === false ? "" : cleanPan(o.pan);
    if (kind === "aadhaar") return o.is_aadhaar_card === false || o.masked === true ? "" : cleanAadhaar(o.aadhaar);
    return o.is_passport === false ? "" : cleanPassport(o.passport_no);
  } finally { clearTimeout(timer); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);
  try {
    const b: any = await req.json().catch(() => ({}));
    const token = String(b.token || ""), fileId = String(b.file_id || "").slice(0, 60);
    if (!TOKEN.test(token) || !fileId) return j(NONE);
    const rows = await db(`digital_booking_links?select=id,status,draft_files&token=eq.${token}&limit=1`);
    const link = rows && rows[0];
    if (!link || link.status !== "open") return j(NONE);
    const rec = (Array.isArray(link.draft_files) ? link.draft_files : []).find((f: any) => f && f.id === fileId);
    if (!rec || !PROMPTS[String(rec.kind)] || !String(rec.path || "").startsWith("s3:")) return j(NONE);
    const c = awsClient(); if (!c) return j(NONE);

    // the three tries, counted in the file store beside the upload
    const memoKey = `portal/digital-booking/${link.id}/kyc-read/${String(rec.id).replace(/[^A-Za-z0-9-]/g, "")}.json`;
    let tries = 0;
    const got = await c.aws.fetch(s3url(c, memoKey)).catch(() => null);
    if (got && got.ok) { const m = await got.json().catch(() => null); tries = Math.max(0, Number(m?.tries) || 0); if (m?.done) return j(NONE); }
    if (tries >= MAX_TRIES) return j(NONE);
    await c.aws.fetch(s3url(c, memoKey), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tries: tries + 1, at: new Date().toISOString() }) }).catch(() => null);

    const gr = await c.aws.fetch(s3url(c, String(rec.path).replace(/^s3:/, "")));
    if (!gr.ok) return j(NONE);
    const bytes = new Uint8Array(await gr.arrayBuffer());
    const mime = sniff(bytes);
    if (!mime || bytes.byteLength > MAX_BYTES) return j(NONE);
    const value = await readCard(String(rec.kind), bytes, mime);
    if (!value) return j(NONE);
    await c.aws.fetch(s3url(c, memoKey), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tries: tries + 1, done: true, at: new Date().toISOString() }) }).catch(() => null);
    return j({ ok: true, status: "read", value });
  } catch (e) {
    console.error("kyc-read", String((e as Error)?.message || e).slice(0, 120));   // never the number, never the file
    return j(NONE);
  }
});
