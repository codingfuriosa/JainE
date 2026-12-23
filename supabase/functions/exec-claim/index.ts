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
//
// 1 Dec 2026 (Ayush) - ONE LINK PER BOOKING (exec-claim.html?t=<token>, cpm.exec_links, made when the booking enters the Booking Log):
//   JSON {action:"load", t}            -> the booking (read-only), its incentive, the stages claimed already, the saved answers and documents
//   JSON {action:"save", t, draft}     -> every answer is saved as it is typed (the same form comes back for the 2nd 50%)
//   multipart action=upload, t, kind, file -> PAN / Aadhaar / cheque saved to the link as soon as picked (never asked for again)
//   multipart with t                   -> submit for that booking only; the stages allowed follow what was claimed
// After EVERY submit (link or general form): an invoice PDF (one page per booking, then the executive's documents) is made and
// stored, and emailed from Avishek Das's mailbox (EXEC_MAIL_USER / EXEC_MAIL_APP_PASSWORD) to Sandip Das, Sourish Podder and
// Sanhita Mukherjee. No mailbox yet -> the claim is saved and the email waits (exec_claim_items.mail.error).
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { invoicePdf, STAGE, type InvDoc } from "./invoice.ts";

const SB = Deno.env.get("SUPABASE_URL")!, SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SITE = (Deno.env.get("PORTAL_URL") || "https://jaingroupe.netlify.app").replace(/\/$/, "");
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, x-client-info, apikey, authorization", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const H = { apikey: SRV, Authorization: "Bearer " + SRV, "Content-Type": "application/json", "Accept-Profile": "cpm", "Content-Profile": "cpm" };
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/, AADHAAR = /^[0-9]{12}$/, EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, PHONE = /^[6-9][0-9]{9}$/, IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/, DATE = /^\d{4}-\d{2}-\d{2}$/;
const OK_TYPES = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/, MAX_FILE = 8 * 1024 * 1024;
const STAGES = ["first50", "second50", "full"], DOCS = ["pan", "aadhaar", "cheque"];
const TOKEN = /^[A-Za-z0-9_-]{24,64}$/;
const MAIL_TO = ["marketing@thejaingroup.com", "channelsales@thejaingroup.com", "pr1@thejaingroup.com", "sm.sales4@thejaingroup.com"];   // Sandip Das, Sourish Podder, Sanhita Mukherjee, + Avishek Das (the sender) from 10 Dec 2026 (Ayush)
const clean = (v: unknown, max = 300) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const safeName = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80) || "file";
const hE = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const inr = (n: number) => "Rs. " + Math.round(n).toLocaleString("en-IN");

async function rpc(fn: string, args: unknown) {
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, { method: "POST", headers: H, body: JSON.stringify(args) });
  const t = await r.text(); if (!r.ok) throw new Error(`${fn} ${r.status} ${t.slice(0, 300)}`); return t ? JSON.parse(t) : null;
}
async function rest(path: string) {
  const r = await fetch(`${SB}/rest/v1/${path}`, { headers: H }); const t = await r.text(); if (!r.ok) throw new Error(`${path.split("?")[0]} ${r.status}`); return JSON.parse(t);
}
async function patch(path: string, body: unknown) {
  const r = await fetch(`${SB}/rest/v1/${path}`, { method: "PATCH", headers: H, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`${path.split("?")[0]} ${r.status}`);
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

// ---- one link per booking
async function linkRow(t: string) {
  if (!TOKEN.test(t)) return null;
  const r = await rest(`exec_links?select=token,booking_id,docs&token=eq.${encodeURIComponent(t)}`); return r[0] || null;
}
// what the booking has reached (cpm.milestones, from Farvision / the Booking Log): p20 + agreement open the 2nd 50% and Full 100%
async function readiness(t: string) {
  const l = await linkRow(t); if (!l) return { p10: false, p20: false, agreement: false };
  const m = (await rest(`milestones?select=p10,p20,agreement&booking_id=eq.${l.booking_id}`))[0] || {};
  return { p10: !!m.p10, p20: !!m.p20, agreement: !!m.agreement };
}
function stagesOpen(claimed: string[], r: { p20: boolean; agreement: boolean }) {
  const late = r.p20 && r.agreement;
  if (claimed.includes("full") || claimed.includes("second50")) return [];
  if (claimed.includes("first50")) return late ? ["second50"] : [];
  return late ? ["first50", "full"] : ["first50"];
}
async function load(t: string) {
  if (!TOKEN.test(t)) return j({ error: "This link is not complete. Please open the exact link you were sent." }, 400);
  const d = await rpc("exec_link_load", { p_token: t });
  if (!d) return j({ error: "This link is not valid. Please ask the CP team for your booking's link." }, 404);
  d.docs = (d.docs || []).map((x: any) => ({ kind: x.kind, name: x.name, size: x.size }));   // never the storage paths
  d.ready = await readiness(t);   // 1 Dec 2026: the 2nd 50% / Full only once 20% is received AND the agreement is signed
  return j({ ok: true, ...d });
}
async function save(t: string, draft: unknown) {
  const s = JSON.stringify(draft || {}); if (s.length > 30000) return j({ error: "too long" }, 400);
  const ok = await rpc("exec_link_save", { p_token: t, p_draft: draft || {}, p_docs: null });
  return ok ? j({ ok: true }) : j({ error: "This link is not valid." }, 404);
}
async function upload(form: FormData) {
  const t = clean(form.get("t"), 80), kind = clean(form.get("kind"), 10), f = form.get("file");
  const l = await linkRow(t); if (!l) return j({ error: "This link is not valid." }, 404);
  if (!DOCS.includes(kind) || !(f instanceof File) || !f.size) return j({ error: "Please choose a file." }, 400);
  if (!OK_TYPES.test(f.type || "")) return j({ error: "Please choose a photo or a PDF." }, 400);
  if (f.size > MAX_FILE) return j({ error: "This file is bigger than 8 MB." }, 400);
  const c = awsClient(); if (!c) return j({ error: "We could not save your document just now. Please try again in a few minutes." }, 500);
  const ext = (f.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin", key = `portal/exec-claims/links/${l.booking_id}/${kind}-${Date.now()}.${ext}`;
  const put = await c.aws.fetch(s3url(c, key), { method: "PUT", body: new Uint8Array(await f.arrayBuffer()), headers: { "Content-Type": f.type || "application/octet-stream" } });
  if (!put.ok) return j({ error: "We could not save your document just now. Please try again in a few minutes." }, 500);
  const docs = (l.docs || []).filter((x: any) => x.kind !== kind).concat([{ kind, path: "s3:" + key, name: safeName(f.name), size: f.size, type: f.type }]);
  await rpc("exec_link_save", { p_token: t, p_draft: null, p_docs: docs });
  return j({ ok: true, kind, name: safeName(f.name), size: f.size });
}

async function submit(form: FormData, ip: string) {
  if (clean(form.get("website"), 50)) return j({ ok: true, ref: "EIC-0" });   // the field only bots fill
  const since = new Date(Date.now() - 3600_000).toISOString();
  const recent = await rest(`exec_claims?select=id&ip=eq.${encodeURIComponent(ip)}&submitted_at=gte.${since}`);
  if (recent.length >= 5) return j({ error: "Too many claims from this connection in the last hour. Please try again later." }, 429);
  let d: any; try { d = JSON.parse(String(form.get("data") || "")); } catch (_) { return j({ error: "The form did not arrive complete. Please try again." }, 400); }
  // a booking's own link: the booking, its stages and its saved documents come from JainE, not from the page
  const t = clean(form.get("t"), 80); let link: any = null, lk: any = null;
  if (t) { link = await linkRow(t); if (!link) return j({ error: "This link is not valid. Please ask the CP team for your booking's link." }, 404); lk = await rpc("exec_link_load", { p_token: t }); }
  const p: any = {
    exec_name: clean(d.exec_name, 120), company: clean(d.company, 160), address: clean(d.address, 500), phone: clean(d.phone, 15).replace(/\D/g, "").slice(-10),
    email: clean(d.email, 160).toLowerCase(), pan: clean(d.pan, 12).toUpperCase(), aadhaar: clean(d.aadhaar, 14).replace(/\D/g, ""),
    bank_name: clean(d.bank_name, 160), account_no: clean(d.account_no, 30).replace(/\s/g, ""), ifsc: clean(d.ifsc, 11).toUpperCase(), declared: d.declared === true, ip };
  const bad: string[] = [];
  if (p.exec_name.length < 2) bad.push("your name"); if (p.address.length < 8) bad.push("address"); if (!PHONE.test(p.phone)) bad.push("10-digit contact number");
  if (!EMAIL.test(p.email)) bad.push("email"); if (!PAN.test(p.pan)) bad.push("PAN (like ABCDE1234F)"); if (!AADHAAR.test(p.aadhaar)) bad.push("12-digit Aadhaar");
  if (p.bank_name.length < 3) bad.push("bank name & branch"); if (!/^[0-9]{6,20}$/.test(p.account_no)) bad.push("account number"); if (!IFSC.test(p.ifsc)) bad.push("IFSC code");
  if (!p.declared) bad.push("the declaration");
  let items = Array.isArray(d.items) ? d.items.slice(0, 10) : [];
  if (link) {
    const b = lk.booking || {}, claimed: string[] = lk.claimed || [], x = items[0] || {}, stage = clean(x.stage, 10);
    const ready = await readiness(t), allowed = stagesOpen(claimed, ready);
    if (!allowed.length) return j({ error: claimed.includes("full") || claimed.includes("second50") ? "The full incentive for this booking has already been claimed." : "The balance 50% can be claimed once 20% of the consideration is received from the client and the agreement is signed." }, 400);
    if (!allowed.includes(stage)) bad.push("claim stage (" + allowed.map((s) => ({ first50: "1st 50%", second50: "2nd 50%", full: "Full 100%" } as any)[s]).join(" or ") + ")");
    const blk = String(b.flat || "").includes("-") ? String(b.flat).split("-")[0] : "";
    items = [{ ...x, stage, project: b.project, unit_type: b.unit_type || x.unit_type, flat: String(b.flat || x.flat || "").replace(/^.*?-/, "") || x.flat, block: blk || x.block,
               booking_date: b.booking_date, client_name: x.client_name || b.client_name }];
    p.booking_id = link.booking_id; p.link_token = t;
  }
  if (!items.length) bad.push("at least one booking");
  p.items = items.map((x: any, i: number) => {
    const it = { stage: clean(x.stage, 10), project: clean(x.project, 60), unit_type: clean(x.unit_type, 30), flat: clean(x.flat, 30), block: clean(x.block, 30),
      booking_date: clean(x.booking_date, 10), cheque_utr: clean(x.cheque_utr, 40), cheque_clear_date: clean(x.cheque_clear_date, 10), agreement_date: clean(x.agreement_date, 10),
      client_name: clean(x.client_name, 160), client_phone: clean(x.client_phone, 15).replace(/\D/g, "").slice(-10), client_email: clean(x.client_email, 160).toLowerCase() };
    const n = link ? "" : "booking " + (i + 1) + ": ";
    if (!STAGES.includes(it.stage) && !link) bad.push(n + "claim stage"); if (!it.project) bad.push(n + "project"); if (!it.flat) bad.push(n + "unit / flat no");
    if (!DATE.test(it.booking_date)) bad.push(n + "booking date"); if (it.client_name.length < 2) bad.push(n + "client name"); if (!PHONE.test(it.client_phone)) bad.push(n + "client contact no");
    if (it.client_email && !EMAIL.test(it.client_email)) bad.push(n + "client email");
    for (const k of ["cheque_clear_date", "agreement_date"]) if ((it as any)[k] && !DATE.test((it as any)[k])) (it as any)[k] = "";
    return it; });
  // documents: sent now, or (a booking's link) saved on the link earlier
  const files: { kind: string; file: File }[] = [], saved: any[] = link ? (link.docs || []) : [];
  for (const k of DOCS) { const f = form.get(k);
    if (f instanceof File && f.size) { if (!OK_TYPES.test(f.type || "")) bad.push(k + " must be a photo or PDF"); else if (f.size > MAX_FILE) bad.push(k + " is bigger than 8 MB"); else files.push({ kind: k, file: f }); continue; }
    if (!saved.some((x) => x.kind === k)) bad.push({ pan: "PAN card", aadhaar: "Aadhaar card", cheque: "cancelled cheque / passbook" }[k] + " document"); }
  if (bad.length) return j({ error: "Please check: " + bad.join(", ") + "." }, 400);
  const c = awsClient(); if (!c) return j({ error: "We could not save your documents just now. Please try again in a few minutes." }, 500);
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10), dir = `portal/exec-claims/${day}/${crypto.randomUUID()}`;
  p.files = saved.filter((x) => !files.some((f) => f.kind === x.kind));
  for (const f of files) {
    const ext = (f.file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin", key = `${dir}/${f.kind}.${ext}`;
    const put = await c.aws.fetch(s3url(c, key), { method: "PUT", body: new Uint8Array(await f.file.arrayBuffer()), headers: { "Content-Type": f.file.type || "application/octet-stream" } });
    if (!put.ok) return j({ error: "We could not save your documents just now. Please try again in a few minutes." }, 500);
    p.files.push({ kind: f.kind, path: "s3:" + key, name: safeName(f.file.name), size: f.file.size, type: f.file.type });
  }
  const out = await rpc("exec_claim_submit", { p });
  // the answers stay on the link for the next claim (2nd 50%); newly sent documents are kept there too
  if (link) { try { await rpc("exec_link_save", { p_token: t, p_draft: { ...d, items: [{ ...(d.items || [])[0], stage: "" }] }, p_docs: p.files }); } catch (_) { /* the claim itself is saved */ } }
  // invoice + email: never block the executive's confirmation
  try { await invoiceAndMail(out.id, c, p.files); } catch (e) { console.error("invoice/mail", e); }
  return j({ ok: true, ref: out.ref, total: out.total, items: out.items });
}

// ---- the invoice PDF and the email to the CP team
// the email to the CP team (Sandip Das, Sourish Podder, Sanhita Mukherjee) - also used by the test send
function mailParts(claim: any, items: any[]) {
  const it0 = items[0], stages = [...new Set(items.map((x: any) => STAGE[x.stage] || x.stage))].join(" + ");
  const total = items.reduce((s: number, x: any) => s + (Number(x.amount) || 0), 0);
  const unit = (x: any) => [x.block, x.flat].filter(Boolean).join("-");
  // 1 Dec 2026 (Ayush): a short subject - the details are in the body
  const subject = `Executive Incentive Claim - ${claim.exec_name} - ${claim.ref}`;
  // 1 Dec 2026 (Ayush): a short formal note and ONE small table with only what matters - no "next steps", no second table
  const SHORTS: Record<string, string> = { first50: "1st 50%", second50: "Balance 50%", full: "Full 100%" };
  const td = "padding:8px 14px;border:1px solid #e5e7eb;font-size:13.5px;vertical-align:top";
  const tr = (k: string, v: string, strong = false) => `<tr><td style="${td};background:#f9fafb;color:#4b5563;width:150px">${hE(k)}</td><td style="${td};color:#111827${strong ? ";font-weight:700" : ""}">${v}</td></tr>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#111827;max-width:600px">
<p style="margin:0 0 14px">Dear Team,</p>
<p style="margin:0 0 14px">Please find attached the incentive invoice of <b>${hE(claim.exec_name)}</b>, with the executive's PAN, Aadhaar and cancelled cheque, for your verification and processing.</p>
<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:600px;margin:0 0 16px">
${items.map((x: any) => tr("Booking", hE(x.client_name) + " &middot; " + hE(x.project) + " " + hE(unit(x)))
    + tr("Claim", hE(SHORTS[x.stage] || x.stage) + " &middot; " + (x.amount != null ? hE(inr(Number(x.amount))) : "amount to be confirmed"), true)).join("")}
${tr("Invoice no.", hE(items.map((x: any) => x.invoice_no).join(", ")))}</table>
<p style="margin:22px 0 0">Regards,<br><b>Avishek Das</b><br>CP Sales, The Jain Group</p></div>`;
  const text = `Dear Team,\n\nPlease find attached the incentive invoice of ${claim.exec_name}, with the executive's PAN, Aadhaar and cancelled cheque, for your verification and processing.\n\n`
    + items.map((x: any) => `Booking: ${x.client_name} - ${x.project} ${unit(x)}\nClaim: ${SHORTS[x.stage] || x.stage} - ${x.amount != null ? inr(Number(x.amount)) : "amount to be confirmed"}`).join("\n")
    + `\nInvoice no.: ${items.map((x: any) => x.invoice_no).join(", ")}\n\nRegards,\nAvishek Das\nCP Sales, The Jain Group`;
  return { subject, html, text };
}
// 23 Dec 2026 (Ayush): the invoice names the booking's Channel Partner (small, plain) - the partner on the Booking Log row, else what the executive typed
async function cpNames(items: any[]) {
  try {
    const ids = [...new Set(items.map((x: any) => x.booking_id).filter(Boolean))]; if (!ids.length) return;
    const b = await rest(`bookings?select=id,partner_id&id=in.(${ids.join(",")})`);
    const pids = [...new Set(b.map((x: any) => x.partner_id).filter(Boolean))]; if (!pids.length) return;
    const p = await rest(`partners?select=id,name,firm&id=in.(${pids.join(",")})`);
    const nm = new Map(p.map((x: any) => [x.id, x.firm || x.name])), bp = new Map(b.map((x: any) => [x.id, nm.get(x.partner_id)]));
    for (const it of items) it.cp_name = bp.get(it.booking_id) || "";
  } catch (_) { /* the executive's own company field is the fallback */ }
}
// the invoice PDF again for a claim already saved (new design): same documents, same S3 key, nothing emailed
async function rebuildInvoice(claimId: string, c: NonNullable<ReturnType<typeof awsClient>>, files: any[]) {
  const claim = (await rest(`exec_claims?select=*&id=eq.${claimId}`))[0];
  const items = await rest(`exec_claim_items?select=*&claim_id=eq.${claimId}&order=seq`);
  const docs: InvDoc[] = [];
  const NM: Record<string, string> = { pan: "PAN card", aadhaar: "Aadhaar card", cheque: "Cancelled cheque / passbook" };
  for (const k of DOCS) { const f = files.find((x) => x.kind === k); if (!f) continue;
    try { const r = await c.aws.fetch(s3url(c, String(f.path).replace(/^s3:/, "")), { method: "GET" }); if (r.ok) docs.push({ label: NM[k], bytes: new Uint8Array(await r.arrayBuffer()) }); } catch (_) { /* left out */ } }
  await cpNames(items);
  const pdf = await invoicePdf(claim, items, docs, null);
  const key = `portal/exec-claims/invoices/${claim.ref}.pdf`;
  const put = await c.aws.fetch(s3url(c, key), { method: "PUT", body: pdf, headers: { "Content-Type": "application/pdf" } });
  if (!put.ok) throw new Error("could not store the invoice");
  await patch(`exec_claim_items?claim_id=eq.${claimId}`, { invoice_pdf: "s3:" + key });
}
async function invoiceAndMail(claimId: string, c: NonNullable<ReturnType<typeof awsClient>>, files: any[]) {
  const claim = (await rest(`exec_claims?select=*&id=eq.${claimId}`))[0];
  const items = await rest(`exec_claim_items?select=*&claim_id=eq.${claimId}&order=seq`);
  const docs: InvDoc[] = [];
  const NM: Record<string, string> = { pan: "PAN card", aadhaar: "Aadhaar card", cheque: "Cancelled cheque / passbook" };
  for (const k of DOCS) { const f = files.find((x) => x.kind === k); if (!f) continue;
    try { const r = await c.aws.fetch(s3url(c, String(f.path).replace(/^s3:/, "")), { method: "GET" }); if (r.ok) docs.push({ label: NM[k], bytes: new Uint8Array(await r.arrayBuffer()) }); } catch (_) { /* left out */ } }
  let logo: Uint8Array | null = null; try { const r = await fetch(SITE + "/assets/brand/jaingroup-logo.png"); if (r.ok) logo = new Uint8Array(await r.arrayBuffer()); } catch (_) { /* no logo */ }
  await cpNames(items);
  const pdf = await invoicePdf(claim, items, docs, logo);
  const key = `portal/exec-claims/invoices/${claim.ref}.pdf`;
  const put = await c.aws.fetch(s3url(c, key), { method: "PUT", body: pdf, headers: { "Content-Type": "application/pdf" } });
  if (put.ok) await patch(`exec_claim_items?claim_id=eq.${claimId}`, { invoice_pdf: "s3:" + key });
  // the email
  const at = new Date().toISOString();
  // A TEST booking (created_by 'TEST', made for Ayush 1 Dec 2026): the email NEVER goes to the team - only to the Administrator,
  // from the ai@ mailbox, marked [TEST]
  const bids = items.map((x: any) => x.booking_id).filter(Boolean);
  const isTest = bids.length ? (await rest(`bookings?select=id&created_by=eq.TEST&id=in.(${bids.join(",")})`)).length > 0 : false;
  if (isTest) {
    const GU = Deno.env.get("GMAIL_USER"), GP = Deno.env.get("GMAIL_APP_PASSWORD"), TO = ["ayushruia1@gmail.com"];
    const m = mailParts(claim, items);
    try {
      if (!GU || !GP) throw new Error("ai@ mailbox not connected");
      await smtpSendRaw(GU, GP, TO, rawMime({ from: `The Jain Group (TEST) <${GU}>`, to: TO, subject: "[TEST] " + m.subject,
        text: "[TEST booking - in real use this goes to " + MAIL_TO.join(", ") + " from Avishek Das]\n\n" + m.text,
        html: `<div style="font-family:Arial,sans-serif;font-size:13px;background:#fef3c7;border:1px solid #f59e0b;padding:10px 14px;margin:0 0 18px;border-radius:6px"><b>TEST booking</b> - in real use this email goes to ${MAIL_TO.join(", ")} from Avishek Das. It was sent only to you.</div>` + m.html,
        attachments: [{ filename: `Invoice ${claim.ref} - ${claim.exec_name}.pdf`.replace(/[\\/:*?"<>|]/g, "-"), content: encodeBase64(pdf), contentType: "application/pdf" }] }));
      await patch(`exec_claim_items?claim_id=eq.${claimId}`, { mail: { at, ok: true, to: TO, test: true } });
    } catch (e) { await patch(`exec_claim_items?claim_id=eq.${claimId}`, { mail: { at, ok: false, to: TO, test: true, error: String((e as Error).message || e).slice(0, 200) } }); }
    return;
  }
  // 2 Dec 2026: Avishek's mailbox is reached through his one-time JainE "Connect Google" (acc.google_tokens, gmail.send) -
  // no App Password needed. The App Password (EXEC_MAIL_USER / EXEC_MAIL_APP_PASSWORD) still works if it is ever set.
  const U = Deno.env.get("EXEC_MAIL_USER") || CP_MAILBOX, P = Deno.env.get("EXEC_MAIL_APP_PASSWORD");
  const gTok = P ? null : await googleToken(CP_MAILBOX, "gmail.send");
  if (!P && !gTok) { await patch(`exec_claim_items?claim_id=eq.${claimId}`, { mail: { at, ok: false, to: MAIL_TO, error: "Avishek Das's mailbox is not connected yet (he connects Google once from CP Monitoring)" } }); return; }
  const { subject, html, text } = mailParts(claim, items);
  try {
    const raw = rawMime({ from: `Avishek Das - The Jain Group <${U}>`, to: MAIL_TO, subject, text, html,
      attachments: [{ filename: `Invoice ${claim.ref} - ${claim.exec_name}.pdf`.replace(/[\\/:*?"<>|]/g, "-"), content: encodeBase64(pdf), contentType: "application/pdf" }] });
    if (P) await smtpSendRaw(U, P, MAIL_TO, raw); else await gmailSendRaw(gTok!, raw);
    await patch(`exec_claim_items?claim_id=eq.${claimId}`, { mail: { at, ok: true, to: MAIL_TO } });
  } catch (e) { await patch(`exec_claim_items?claim_id=eq.${claimId}`, { mail: { at, ok: false, to: MAIL_TO, error: String((e as Error).message || e).slice(0, 200) } }); }
}

// ---- the CP team mailbox through its JainE "Connect Google" (acc.google_tokens) - 2 Dec 2026
const CP_MAILBOX = "sm.sales4@thejaingroup.com";   // Avishek Das
async function googleToken(email: string, need: string): Promise<string | null> {
  const r = await fetch(`${SB}/rest/v1/google_tokens?select=refresh_token,scope&email=eq.${encodeURIComponent(email)}`, { headers: { ...H, "Accept-Profile": "acc" } }).then((x) => x.json()).catch(() => []);
  if (!r?.[0]?.refresh_token || !String(r[0].scope || "").includes(need)) return null;
  const t = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: r[0].refresh_token, grant_type: "refresh_token" }).toString() }).then((x) => x.json()).catch(() => ({}));
  return t?.access_token || null;
}
async function gmailSendRaw(token: string, raw: Uint8Array) {
  const r = await fetch("https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media", {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "message/rfc822" }, body: raw });
  if (!r.ok) throw new Error("Gmail " + r.status + " " + (await r.text()).slice(0, 160));
}

// ---- plain MIME over Gmail SMTP (the same light sender the booking form uses for big attachments)
function asciiSubject(s: string) {
  const M: Record<string, string> = { "—": "-", "–": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "…": "...", "₹": "Rs.", "·": "-", "→": "->" };
  return String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x00-\x7f]/g, (c) => M[c] ?? "").replace(/[\r\n]+/g, " ").replace(/\s{2,}/g, " ").trim();
}
function rawMime(o: { from: string; to: string[]; subject: string; text: string; html: string; attachments: any[] }): Uint8Array {
  const id = () => crypto.randomUUID().split("-").join("");
  const bnd = "=_m" + id(), alt = "=_a" + id(), wrap = (s: string) => s.replace(/.{76}/g, "$&\r\n"), enc = (s: string) => encodeBase64(new TextEncoder().encode(s));
  const q = (s: string) => String(s).split('"').join("'").split("\r").join(" ").split("\n").join(" ");
  const head = ["From: " + o.from, "To: " + o.to.join(", "), "Subject: " + asciiSubject(o.subject), "MIME-Version: 1.0", "Date: " + new Date().toUTCString().replace("GMT", "+0000"),
    "Message-ID: <" + id() + "@thejaingroup.com>", 'Content-Type: multipart/mixed; boundary="' + bnd + '"'].join("\r\n");
  let body = "--" + bnd + "\r\nContent-Type: multipart/alternative; boundary=\"" + alt + "\"\r\n\r\n"
    + "--" + alt + "\r\nContent-Type: text/plain; charset=\"utf-8\"\r\nContent-Transfer-Encoding: base64\r\n\r\n" + wrap(enc(o.text)) + "\r\n"
    + "--" + alt + "\r\nContent-Type: text/html; charset=\"utf-8\"\r\nContent-Transfer-Encoding: base64\r\n\r\n" + wrap(enc(o.html)) + "\r\n--" + alt + "--\r\n";
  for (const a of o.attachments || []) { const fn = q(a.filename || "file");
    body += "--" + bnd + "\r\nContent-Type: " + (a.contentType || "application/octet-stream") + '; name="' + fn + '"\r\nContent-Disposition: attachment; filename="' + fn + '"\r\nContent-Transfer-Encoding: base64\r\n\r\n' + wrap(String(a.content || "")) + "\r\n"; }
  body += "--" + bnd + "--\r\n";
  return new TextEncoder().encode(head + "\r\n\r\n" + body);
}
async function smtpSendRaw(user: string, pass: string, rcpts: string[], raw: Uint8Array) {
  const conn = await (Deno as any).connectTls({ hostname: "smtp.gmail.com", port: 465 });
  const te = new TextEncoder(), td = new TextDecoder(); let buf = "";
  const writeAll = async (u: Uint8Array) => { let off = 0; while (off < u.length) off += await conn.write(u.subarray(off)); };
  const readResp = async (): Promise<{ code: number; text: string }> => { for (;;) {
    const lines = buf.split("\r\n");
    for (let i = 0; i < lines.length - 1; i++) if (/^\d{3} /.test(lines[i]) || /^\d{3}$/.test(lines[i])) { const text = lines.slice(0, i + 1).join(" | "); buf = lines.slice(i + 1).join("\r\n"); return { code: Number(lines[i].slice(0, 3)), text }; }
    const chunk = new Uint8Array(8192), n = await conn.read(chunk); if (n === null) throw new Error("SMTP connection closed"); buf += td.decode(chunk.subarray(0, n)); } };
  const cmd = async (c: string, ok: number[]) => { await writeAll(te.encode(c + "\r\n")); const r = await readResp(); if (!ok.includes(r.code)) throw new Error("SMTP " + r.text.slice(0, 160)); return r; };
  try {
    const hello = await readResp(); if (hello.code !== 220) throw new Error("SMTP " + hello.text.slice(0, 160));
    await cmd("EHLO jaine.thejaingroup.com", [250]);
    await cmd("AUTH PLAIN " + btoa(String.fromCharCode(0) + user + String.fromCharCode(0) + pass), [235]);
    await cmd("MAIL FROM:<" + user + ">", [250]);
    for (const r of rcpts) await cmd("RCPT TO:<" + r + ">", [250, 251]);
    await cmd("DATA", [354]); await writeAll(raw); await writeAll(te.encode("\r\n.\r\n"));
    const done = await readResp(); if (done.code !== 250) throw new Error("SMTP " + done.text.slice(0, 160));
    try { await cmd("QUIT", [221]); } catch (_) { /* accepted */ }
  } finally { try { conn.close(); } catch (_) { /* ignore */ } }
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
      if (b.action === "load") return await load(clean(b.t, 80));
      // a sample invoice to check its look (no claim, no email); needs the secret in acc.job_secrets 'exec_claim_test'
      // TEST SEND (1 Dec 2026, Ayush: "send me a test email through ai email"): the team email with a sample invoice, from ai@ (GMAIL_USER), to b.to only
      if (b.action === "test_mail") {
        const sec = await fetch(`${SB}/rest/v1/job_secrets?select=value&name=eq.exec_claim_test`, { headers: { ...H, "Accept-Profile": "acc" } }).then((r) => r.json()).catch(() => []);
        if (!sec[0]?.value || req.headers.get("x-sync-secret") !== sec[0].value) return j({ error: "not allowed" }, 401);
        const GU = Deno.env.get("GMAIL_USER"), GP = Deno.env.get("GMAIL_APP_PASSWORD"), to = String(b.to || "");
        if (!GU || !GP || !EMAIL.test(to)) return j({ error: "no mailbox or bad address" }, 400);
        let logo: Uint8Array | null = null; try { const r = await fetch(SITE + "/assets/brand/jaingroup-logo.png"); if (r.ok) logo = new Uint8Array(await r.arrayBuffer()); } catch (_) { /* none */ }
        const pdf = await invoicePdf(b.claim, b.items, [], logo);
        const m = mailParts(b.claim, b.items);
        await smtpSendRaw(GU, GP, [to], rawMime({ from: `The Jain Group (TEST) <${GU}>`, to: [to], subject: "[TEST] " + m.subject, text: "[TEST - in live use this goes to " + MAIL_TO.join(", ") + " from Avishek Das]\n\n" + m.text,
          html: `<div style="font-family:Arial,sans-serif;font-size:13px;background:#fef3c7;border:1px solid #f59e0b;padding:10px 14px;margin:0 0 18px;border-radius:6px"><b>TEST</b> - in live use this email goes to ${MAIL_TO.join(", ")} from Avishek Das (sm.sales4@). Sample executive and booking details.</div>` + m.html,
          attachments: [{ filename: `Invoice ${b.claim.ref} - ${b.claim.exec_name}.pdf`, content: encodeBase64(pdf), contentType: "application/pdf" }] }));
        return j({ ok: true, sent_to: to, from: GU });
      }
      // 10 Dec 2026 (Ayush: "change the Invoice which came from the Link"): rebuild one claim's stored invoice PDF with the current design
      // (the same S3 key, no email). Needs the secret in acc.job_secrets 'exec_claim_test'.
      if (b.action === "regen") {
        const sec = await fetch(`${SB}/rest/v1/job_secrets?select=value&name=eq.exec_claim_test`, { headers: { ...H, "Accept-Profile": "acc" } }).then((r) => r.json()).catch(() => []);
        if (!sec[0]?.value || req.headers.get("x-sync-secret") !== sec[0].value) return j({ error: "not allowed" }, 401);
        const cl = (await rest(`exec_claims?select=id,ref,files&ref=eq.${encodeURIComponent(String(b.ref || ""))}`))[0];
        const c = awsClient(); if (!cl || !c) return j({ error: "claim or storage not found" }, 404);
        await rebuildInvoice(cl.id, c, cl.files || []);
        return j({ ok: true, ref: cl.ref });
      }
      if (b.action === "preview") {
        const sec = await fetch(`${SB}/rest/v1/job_secrets?select=value&name=eq.exec_claim_test`, { headers: { ...H, "Accept-Profile": "acc" } }).then((r) => r.json()).catch(() => []);
        if (!sec[0]?.value || req.headers.get("x-sync-secret") !== sec[0].value) return j({ error: "not allowed" }, 401);
        let logo: Uint8Array | null = null; try { const r = await fetch(SITE + "/assets/brand/jaingroup-logo.png"); if (r.ok) logo = new Uint8Array(await r.arrayBuffer()); } catch (_) { /* none */ }
        const pdf = await invoicePdf(b.claim, b.items, [], logo);
        return j({ ok: true, pdf: encodeBase64(pdf) });
      }
      if (b.action === "save") { const t = clean(b.t, 80); if (!TOKEN.test(t)) return j({ error: "bad link" }, 400); return await save(t, b.draft); }
      return j({ error: "unknown action" }, 400);
    }
    let form: FormData; try { form = await req.formData(); } catch (_) { return j({ error: "The form did not arrive complete. Please try again." }, 400); }
    if (clean(form.get("action"), 20) === "upload") return await upload(form);
    return await submit(form, ip);
  } catch (e) { console.error(e); return j({ error: "Something went wrong on our side. Please try again in a minute." }, 500); }
});
