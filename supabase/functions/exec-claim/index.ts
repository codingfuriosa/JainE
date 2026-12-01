// exec-claim - the Executive Incentive Claim form (exec-claim.html), 26 Nov 2026. Replaces the Google Apps Script form.
// PUBLIC on purpose (verify_jwt off): executives have no JainE login, so everything is checked here, never trusted from
// the page.
//   JSON {action:"options"}            -> projects, unit types and incentive amounts (cpm.exec_claim_options)
//   JSON {action:"file", path}         -> STAFF ONLY (their JainE login; cpm module): a 10-minute link to one document
//   multipart (fields "data" + files pan / aadhaar / cheque) -> submit: checked, files to the private S3 bucket under
//        portal/exec-claims/<date>/<random>/, then cpm.exec_claim_submit saves it, gives every booking its invoice number
//        and fills the Booking Log's executive invoice date. The page gets back the reference and invoice numbers only.
// Checks: name, address, 10-digit mobile, email, PAN, 12-digit Aadhaar, bank, account, IFSC, 1-10 bookings each complete,
// all 3 documents (images / PDF, 8 MB each), the declaration, a hidden field bots fill, 5 submissions an hour per address.
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";

const SB = Deno.env.get("SUPABASE_URL")!, SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, x-client-info, apikey, authorization", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const H = { apikey: SRV, Authorization: "Bearer " + SRV, "Content-Type": "application/json", "Accept-Profile": "cpm", "Content-Profile": "cpm" };
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/, AADHAAR = /^[0-9]{12}$/, EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, PHONE = /^[6-9][0-9]{9}$/, IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/, DATE = /^\d{4}-\d{2}-\d{2}$/;
const OK_TYPES = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/, MAX_FILE = 8 * 1024 * 1024;
const STAGES = ["first50", "second50", "full"], DOCS = ["pan", "aadhaar", "cheque"];
const clean = (v: unknown, max = 300) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const safeName = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80) || "file";

async function rpc(fn: string, args: unknown) {
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, { method: "POST", headers: H, body: JSON.stringify(args) });
  const t = await r.text(); if (!r.ok) throw new Error(`${fn} ${r.status} ${t.slice(0, 300)}`); return t ? JSON.parse(t) : null;
}
async function rest(path: string) {
  const r = await fetch(`${SB}/rest/v1/${path}`, { headers: H }); const t = await r.text(); if (!r.ok) throw new Error(`${path.split("?")[0]} ${r.status}`); return JSON.parse(t);
}
const awsClient = () => {
  const bucket = Deno.env.get("S3_BUCKET"), region = Deno.env.get("S3_REGION"), ak = Deno.env.get("AWS_ACCESS_KEY_ID"), sk = Deno.env.get("AWS_SECRET_ACCESS_KEY");
  if (!bucket || !region || !ak || !sk) return null;
  return { bucket, region, aws: new AwsClient({ accessKeyId: ak, secretAccessKey: sk, region, service: "s3" }) };
};
const s3url = (c: { bucket: string; region: string }, key: string) => `https://${c.bucket}.s3.${c.region}.amazonaws.com/${key.split("/").map(encodeURIComponent).join("/")}`;

async function staffFile(req: Request, path: string) {
  // the caller's own JainE login must have the CP module (cpm.can() through their token)
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return j({ error: "not allowed" }, 401);
  const r = await fetch(`${SB}/rest/v1/rpc/can`, { method: "POST", headers: { apikey: ANON, Authorization: auth, "Content-Type": "application/json", "Content-Profile": "cpm" }, body: "{}" });
  if (!r.ok || (await r.json()) !== true) return j({ error: "not allowed" }, 403);
  if (!/^s3:portal\/exec-claims\/[A-Za-z0-9._\/-]+$/.test(path)) return j({ error: "bad path" }, 400);
  const c = awsClient(); if (!c) return j({ error: "storage not set up" }, 500);
  const u = new URL(s3url(c, path.slice(3))); u.searchParams.set("X-Amz-Expires", "600");
  const signed = await c.aws.sign(u.toString(), { method: "GET", aws: { signQuery: true } });
  return j({ ok: true, url: signed.url });
}

async function submit(form: FormData, ip: string) {
  if (clean(form.get("website"), 50)) return j({ ok: true, ref: "EIC-0" });   // the field only bots fill
  const since = new Date(Date.now() - 3600_000).toISOString();
  const recent = await rest(`exec_claims?select=id&ip=eq.${encodeURIComponent(ip)}&submitted_at=gte.${since}`);
  if (recent.length >= 5) return j({ error: "Too many claims from this connection in the last hour. Please try again later." }, 429);
  let d: any; try { d = JSON.parse(String(form.get("data") || "")); } catch (_) { return j({ error: "The form did not arrive complete. Please try again." }, 400); }
  const p: any = {
    exec_name: clean(d.exec_name, 120), company: clean(d.company, 160), address: clean(d.address, 500), phone: clean(d.phone, 15).replace(/\D/g, "").slice(-10),
    email: clean(d.email, 160).toLowerCase(), pan: clean(d.pan, 12).toUpperCase(), aadhaar: clean(d.aadhaar, 14).replace(/\D/g, ""),
    bank_name: clean(d.bank_name, 160), account_no: clean(d.account_no, 30).replace(/\s/g, ""), ifsc: clean(d.ifsc, 11).toUpperCase(), declared: d.declared === true, ip };
  const bad: string[] = [];
  if (p.exec_name.length < 2) bad.push("your name"); if (p.address.length < 8) bad.push("address"); if (!PHONE.test(p.phone)) bad.push("10-digit contact number");
  if (!EMAIL.test(p.email)) bad.push("email"); if (!PAN.test(p.pan)) bad.push("PAN (like ABCDE1234F)"); if (!AADHAAR.test(p.aadhaar)) bad.push("12-digit Aadhaar");
  if (p.bank_name.length < 3) bad.push("bank name & branch"); if (!/^[0-9]{6,20}$/.test(p.account_no)) bad.push("account number"); if (!IFSC.test(p.ifsc)) bad.push("IFSC code");
  if (!p.declared) bad.push("the declaration");
  const items = Array.isArray(d.items) ? d.items.slice(0, 10) : [];
  if (!items.length) bad.push("at least one booking");
  p.items = items.map((x: any, i: number) => {
    const it = { stage: clean(x.stage, 10), project: clean(x.project, 60), unit_type: clean(x.unit_type, 30), flat: clean(x.flat, 30), block: clean(x.block, 30),
      booking_date: clean(x.booking_date, 10), cheque_utr: clean(x.cheque_utr, 40), cheque_clear_date: clean(x.cheque_clear_date, 10), agreement_date: clean(x.agreement_date, 10),
      client_name: clean(x.client_name, 160), client_phone: clean(x.client_phone, 15).replace(/\D/g, "").slice(-10), client_email: clean(x.client_email, 160).toLowerCase() };
    const n = "booking " + (i + 1) + ": ";
    if (!STAGES.includes(it.stage)) bad.push(n + "claim stage"); if (!it.project) bad.push(n + "project"); if (!it.flat) bad.push(n + "unit / flat no");
    if (!DATE.test(it.booking_date)) bad.push(n + "booking date"); if (it.client_name.length < 2) bad.push(n + "client name"); if (!PHONE.test(it.client_phone)) bad.push(n + "client contact no");
    if (it.client_email && !EMAIL.test(it.client_email)) bad.push(n + "client email");
    for (const k of ["cheque_clear_date", "agreement_date"]) if ((it as any)[k] && !DATE.test((it as any)[k])) (it as any)[k] = "";
    return it; });
  const files: { kind: string; file: File }[] = [];
  for (const k of DOCS) { const f = form.get(k);
    if (!(f instanceof File) || !f.size) { bad.push({ pan: "PAN card", aadhaar: "Aadhaar card", cheque: "cancelled cheque / passbook" }[k] + " document"); continue; }
    if (!OK_TYPES.test(f.type || "")) bad.push(k + " must be a photo or PDF"); else if (f.size > MAX_FILE) bad.push(k + " is bigger than 8 MB"); else files.push({ kind: k, file: f }); }
  if (bad.length) return j({ error: "Please check: " + bad.join(", ") + "." }, 400);
  const c = awsClient(); if (!c) return j({ error: "We could not save your documents just now. Please try again in a few minutes." }, 500);
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10), dir = `portal/exec-claims/${day}/${crypto.randomUUID()}`;
  p.files = [];
  for (const f of files) {
    const ext = (f.file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin", key = `${dir}/${f.kind}.${ext}`;
    const put = await c.aws.fetch(s3url(c, key), { method: "PUT", body: new Uint8Array(await f.file.arrayBuffer()), headers: { "Content-Type": f.file.type || "application/octet-stream" } });
    if (!put.ok) return j({ error: "We could not save your documents just now. Please try again in a few minutes." }, 500);
    p.files.push({ kind: f.kind, path: "s3:" + key, name: safeName(f.file.name), size: f.file.size, type: f.file.type });
  }
  const out = await rpc("exec_claim_submit", { p });
  return j({ ok: true, ...out });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  try {
    if ((req.headers.get("content-type") || "").includes("application/json")) {
      const b = await req.json().catch(() => ({}));
      if (b.action === "options") return j({ ok: true, ...(await rpc("exec_claim_options", {})) });
      if (b.action === "file") return await staffFile(req, String(b.path || ""));
      return j({ error: "unknown action" }, 400);
    }
    let form: FormData; try { form = await req.formData(); } catch (_) { return j({ error: "The form did not arrive complete. Please try again." }, 400); }
    return await submit(form, ip);
  } catch (e) { console.error(e); return j({ error: "Something went wrong on our side. Please try again in a minute." }, 500); }
});
