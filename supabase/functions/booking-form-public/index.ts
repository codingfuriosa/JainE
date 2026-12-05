// booking-form-public - receives the Digital Booking Form (booking-form.html) from customers.
//
// PUBLIC on purpose (verify_jwt off): customers have no JainE login. So everything is checked here, never trusted
// from the page. Two ways in:
//
//  1. THE OPEN LINK (booking-form.html?p=ananta): one multipart POST with the whole form at the end (as before).
//
//  2. A GENERATED LINK (booking-form.html?t=<token>, made by Sales / the Administrator with "Generate Form"; 7 Nov 2026):
//     the same page for everybody - never a new page per form. The token is 64 random hex characters (two random UUIDs),
//     so it cannot be guessed; the page is public for whoever holds it. The row in acc.digital_booking_links holds
//       - prefill: what Sales filled in (name, title, nationality, date of birth, mobile, email, contact person, block,
//         floor, flat, flat number, car park, bedrooms, built-up area, total sale price) and `locked`, the list of those
//         answers - the customer sees them but can never change them: they are put back here on every save and on submit
//       - the customer's draft: every answer so far, the step they are on, the signature, the PAN / Aadhaar files
//         (uploaded as soon as they are attached). Closing the tab and opening the link again lands on the same step.
//     JSON actions:  load | save | remove_file      multipart actions:  upload | (no action) = submit
//     When submitted, the full answers go to acc.digital_booking_forms exactly like the open link does and the link is
//     closed. Nothing here starts a Booking Form Flow case.
//
// 13 Nov 2026: ONE form for every project (PROJECTS below; the project comes from the link). Sales attaches a cost sheet PDF (compulsory) when making the link; after the terms the
// customer sees it as pictures and agrees. There is no signature. Submitting a link that has a cost sheet needs a 6-digit code emailed to the customer (otp_send), and then the
// customer gets a confirmation email (with the cost sheet) from Pallabita Ghosh's mailbox, copied to agm.sales@ and the project's Sales team - TEST MODE (everything to the
// Administrator's inbox only) until acc.job_secrets digital_form_mail_mode = 'live'.
// Checks on submit: known project; 1-6 applicants; names, mobile, email, PAN / Aadhaar formats; the first applicant has
// signed; no two applicants share a PAN or Aadhaar; Indian nationals have attached PAN and Aadhaar; files are images or
// PDFs, at most 10 MB each and 45 MB together; a hidden field bots fill, and at most 5 submissions an hour per address.
// Files go to the private S3 bucket under portal/digital-booking/<id>/ - the same s3: paths staff open everywhere else
// in JainE. The page gets back only a reference number.
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { bookingPdf, termsPdf } from "./pdf.ts";
import { TERMS_VERSION } from "./terms.ts";

const SB = Deno.env.get("SUPABASE_URL")!, SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, x-client-info, apikey, authorization", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const H = { apikey: SRV, Authorization: "Bearer " + SRV, "Content-Type": "application/json" };

// ---- Projects (13 Nov 2026: ONE form for every project). code = the reference-number prefix; blocks / floors / bhk fill the Unit page; company + address
// are the addressee on the form and in the cheques line; logo is a file in assets/brand (a missing file simply shows the project's name in its place).
// team = the Sales Manager / executives of the project who are copied on every booking (together with SALES_HEAD, always). Edit here, then redeploy.
// NOT YET CONFIRMED BY THE USER (13 Nov 2026): floors and bedroom lists of every project except Ananta, the company / address of the others, and the team lists.
type Proj = { code: string; name: string; company: string; address: string; terms: string; blocks: string[]; floors: number; bhk: string[]; bhkDefault: string; logo: string; team: string[] };
const GATEWAY = { company: "Dream Gateway Hotels Ltd.", address: "44/2A Hazra Road, Kolkata – 700 019" };
const BHK_ALL = ["1 BHK", "2 BHK", "3 BHK", "4 BHK"];
const SALES_HEAD = "agm.sales@thejaingroup.com", SALES_MANAGER = "sm.sales2@thejaingroup.com";
// 3 Dec 2026 (Ayush, from the Sales team sheet): ONE team is common to Dream One, Exotica, Gurukul and Ananta; World City has its own; Eco City and Valley one executive each.
// Not in JainE yet (so not here): Mithun Ghosh (Exotica Asst. Manager) and Reetabrata Moitra (World City). Sadique Shamim is leaving - left out on purpose.
const TEAM_COMMON = [SALES_MANAGER, "sales.dreamone1@thejaingroup.com", "sales.dreamgurukul2@thejaingroup.com", "sales.dreamgurukul4@thejaingroup.com", "sales.dreamgurukul5@thejaingroup.com", "sales.exotica1@thejaingroup.com"];
const TEAM_DWC = ["mgr.sales@thejaingroup.com", "sales.dwc5@thejaingroup.com", "sales.dwc6@thejaingroup.com"];
// The Google Drive folder of EACH project (RERA certificate + brochure), mentioned in the Thank You email. 3 Dec 2026 (Ayush): "add the ones fully done... links are project based, a wrong link should not go".
// Keyed by the project's own code, so a customer can only ever get the folder of the project on their own booking link. A project with no entry here (Dream Eco City and Dream Valley: brochure still to come)
// has the paragraph left out of real customer emails; a test send shows a visible placeholder instead.
const DRIVE_LINKS: Record<string, string> = {
  ANA: "https://drive.google.com/drive/folders/1r-IEamBReq1U2WxMw3gARPqM43tiFmhX",   // Dream Ananta Gurukul
  DG: "https://drive.google.com/drive/folders/1YfHsa5gDal4AFniN4PTjIkz_8X7raI-t",    // Dream Gurukul
  DO: "https://drive.google.com/drive/folders/1asHO_HWqk2CfWwuZMM0g8AoJovkamhD2",    // Dream One
  DEX: "https://drive.google.com/drive/folders/1oAO1R0h9aZFXiihVcozuIXvRkClnT5ov",   // Dream Exotica
  DWC: "https://drive.google.com/drive/folders/1NTt9geBdjh_sc2q0IqAwMtll_KE-l0wu",   // Dream World City
  DV: "https://drive.google.com/drive/folders/1UrkhK9uQ0kPBf2r_TI-wBd9DyzlXnGVV",    // Dream Valley
  DEC: "https://drive.google.com/drive/folders/1WPsR8ri7Bnt6ag6wYXmnFNkougFgWerR",   // Dream Eco City
};
const mkProj = (code: string, name: string, blocks: string[], extra: Partial<Proj> = {}): Proj => ({ code, name, ...GATEWAY, terms: TERMS_VERSION, blocks, floors: 20, bhk: BHK_ALL, bhkDefault: "3 BHK", logo: "", team: [], ...extra });
const PROJECTS: Record<string, Proj> = {
  ananta: mkProj("ANA", "Dream Ananta Gurukul", ["Block D", "Block E"], { floors: 8, bhk: ["2 BHK", "3 BHK", "4 BHK"], logo: "assets/brand/dream-ananta-logo.png" , team: TEAM_COMMON }),
  dreamgurukul: mkProj("DG", "Dream Gurukul", ["Block A1", "Block A2", "Block B", "Block C1", "Block C2"], { logo: "assets/brand/dream-gurukul-logo.png", team: TEAM_COMMON }),
  dreamworldcity: mkProj("DWC", "Dream World City", ["Block A", "Block B", "Block C", "Block D"], { logo: "assets/brand/dream-world-city-logo.png", team: TEAM_DWC }),
  dreamvalley: mkProj("DV", "Dream Valley", ["Western [I]", "Starwood [II]", "Grand [III]", "Ritz [IV]"], { logo: "assets/brand/dream-valley-logo.png", team: ["sales.dreamvalley1@thejaingroup.com"] }),
  dreamone: mkProj("DO", "Dream One", ["Block-1", "Block-2", "Block-3", "Block-4"], { logo: "assets/brand/dream-one-logo.png", team: TEAM_COMMON }),
  dreamecocity: mkProj("DEC", "Dream Eco City", ["Block-I", "Block-II", "Block-IX", "Durgapur Bungalow"], { logo: "assets/brand/dream-eco-city-logo.png", team: ["sales.dreamecocity2@thejaingroup.com"] }),
  dreamexotica: mkProj("DEX", "Dream Exotica", ["Block-I", "Block-II", "Block-III", "Block-IV", "Block-V", "Block-VI", "Block-VII"], { logo: "assets/brand/dream-exotica-logo.png", team: TEAM_COMMON }),
};
// What the page may know about a project (never the team's email addresses).
const projectInfo = (key: string) => { const p = PROJECTS[key]; return p ? { key, name: p.name, code: p.code, company: p.company, address: p.address, blocks: p.blocks, floors: p.floors, bhk: p.bhk, bhkDefault: p.bhkDefault, logo: p.logo } : null; };
const MAX_APPLICANTS = 6, MAX_FILE = 10 * 1024 * 1024, MAX_TOTAL = 45 * 1024 * 1024, MAX_DRAFT_FILES = 24, MAX_DRAFT_JSON = 150_000, MAX_SIG = 400_000;
const OK_TYPES = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/;
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/, AADHAAR = /^[0-9]{12}$/, EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TOKEN = /^[a-f0-9]{64}$/;
const NOT_VALID = "This booking link is not valid. Please use the exact link our team sent you.";

const clean = (v: unknown, max = 300) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : "");
const safeName = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80) || "file";

async function db(path: string, init: RequestInit = {}, schema = "acc") {
  const r = await fetch(`${SB}/rest/v1/${path}`, { ...init, headers: { ...H, "Accept-Profile": schema, "Content-Profile": schema, ...(init.headers || {}) } });
  const t = await r.text();
  if (!r.ok) throw new Error(`db ${path.split("?")[0]} ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

// ---- generated links
function getPath(o: any, path: string) { return path.split(".").reduce((x: any, k) => (x == null ? x : x[k]), o); }
function setPath(o: any, path: string, v: unknown) {
  const ks = path.split("."); let c = o;
  for (let i = 0; i < ks.length - 1; i++) {
    const k = ks[i];
    if (c[k] == null || typeof c[k] !== "object") c[k] = /^\d+$/.test(ks[i + 1]) ? [] : {};
    c = c[k];
  }
  c[ks[ks.length - 1]] = v;
}
// 13 Nov 2026, on the Administrator's word: what Sales fills in is only pre-filled - the customer CAN change it. Nothing is put back any more
// (links made earlier carry a `locked` list; it is ignored). To lock answers again, restore the loop below:
//   for (const p of (Array.isArray(pf?.locked) ? pf.locked : [])) { const v = getPath(pf.values || {}, p); setPath(d, p, v == null ? "" : v); }
/* 19 Nov 2026 (Ayush: "the FLAT & SIZE & PRICE section ... Customer won't be able to alter it"; "the Amount can't be touched, it's the Booking Amount"):
   links made from now on list the unit, size and price answers in `locked` again - those, and only those, are put back here, and the booking
   amount the customer pays is the booking price Sales wrote. Name, mobile, email and the rest stay the customer's to change. */
const LOCKABLE = /^(flat\.(block|floor|flat_no|bhk|parking|parkings)|price\.(sba|carpet|total|booking)|pay\.amount|cp|heard|sales|sales_name)$/;   // 3 Dec 2026: a CP booking also locks the customer's Source and Booked through (Channel Partners)
function applyLocked(d: any, pf: any) {
  const vals = pf?.values || {};
  for (const p of (Array.isArray(pf?.locked) ? pf.locked : [])) {
    if (!LOCKABLE.test(String(p))) continue;
    const v = getPath(vals, p); setPath(d, p, v == null ? "" : v);
  }
  const bk = getPath(vals, "price.booking");
  if (bk != null && String(bk) !== "") { d.pay = d.pay && typeof d.pay === "object" ? d.pay : {}; d.pay.amount = String(bk); }
  return d;
}
async function getLink(token: string) {
  if (!TOKEN.test(token || "")) return null;
  const rows = await db(`digital_booking_links?select=*&token=eq.${token}&limit=1`);
  return rows && rows[0] ? rows[0] : null;
}
const awsClient = () => {
  const bucket = Deno.env.get("S3_BUCKET"), region = Deno.env.get("S3_REGION");
  const ak = Deno.env.get("AWS_ACCESS_KEY_ID"), sk = Deno.env.get("AWS_SECRET_ACCESS_KEY");
  if (!bucket || !region || !ak || !sk) return null;
  return { bucket, region, aws: new AwsClient({ accessKeyId: ak, secretAccessKey: sk, region, service: "s3" }) };
};
const s3url = (c: { bucket: string; region: string }, key: string) => `https://${c.bucket}.s3.${c.region}.amazonaws.com/${key.split("/").map(encodeURIComponent).join("/")}`;
const extOf = (name: string) => (name.split(".").pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
const KINDS = ["pan", "aadhaar", "passport", "photo", "payment"];   // 19 Nov 2026: passport (foreign nationals), photograph (optional), payment proof
const draftFileView = (f: any) => ({ id: f.id, applicant: f.applicant, kind: f.kind, name: f.name, ext: extOf(f.name || "") });

// Customer's list of files (id, applicant, kind) wins; a file nobody lists any more is dropped - but not in its first
// 20 seconds, so a save that crosses an upload on the way cannot throw the new file away.
async function reconcileFiles(link: any, listed: any) {
  const keep = new Map<string, any>();
  if (Array.isArray(listed)) for (const x of listed) if (x && typeof x.id === "string") keep.set(x.id, x);
  const cur: any[] = Array.isArray(link.draft_files) ? link.draft_files : [];
  const out: any[] = [], drop: any[] = [];
  for (const f of cur) {
    const x = keep.get(f.id);
    if (x) {
      const a = Number(x.applicant), kind = KINDS.includes(x.kind) ? x.kind : f.kind;
      out.push({ ...f, applicant: Number.isInteger(a) && a >= 0 && a < MAX_APPLICANTS ? a : f.applicant, kind });
    } else if (Date.now() - (f.at || 0) < 20_000) out.push(f);
    else drop.push(f);
  }
  if (drop.length) {
    const c = awsClient();
    if (c) for (const f of drop) { try { await c.aws.fetch(s3url(c, String(f.path).replace(/^s3:/, "")), { method: "DELETE" }); } catch (_) { /* best effort */ } }
  }
  return out;
}

// A submitted form opened again through its link is shown read-only. The link is the only credential, so identity numbers are masked
// (PAN and Aadhaar show their last four characters only, passport and bank details just say they were given) and no file is returned.
const maskTail = (v: unknown, keep = 4, ch = "X") => { const t = String(v ?? "").replace(/\s/g, ""); return t ? ch.repeat(Math.max(0, t.length - keep)) + t.slice(-keep) : ""; };
async function submittedView(link: any) {
  if (!link.form_id) return null;
  const rows = await db(`digital_booking_forms?select=data,files,submitted_at&id=eq.${link.form_id}&limit=1`);
  const r = rows && rows[0]; if (!r || !r.data) return null;
  const d = JSON.parse(JSON.stringify(r.data));
  delete d.website; delete d.submitted_on_device;
  (Array.isArray(d.applicants) ? d.applicants : []).forEach((a: any) => {
    a.pan = maskTail(a.pan); a.aadhaar = maskTail(a.aadhaar);
    a.passport = a.passport ? "Provided" : ""; a.bank_details = a.bank_details ? "Provided" : "";
  });
  const files: any[] = Array.isArray(r.files) ? r.files : [];
  return { data: d, submitted_at: r.submitted_at, project: projectInfo(link.project), cost: costMeta(link),
           docs: files.filter((f) => f.kind !== "signature").map((f) => ({ applicant: Number(f.applicant) - 1, kind: f.kind })) };
}

// STAFF VIEW of a submitted form (the same page the customer gets, with everything they gave): only for a signed-in JainE user who may generate
// forms (the Administrator and the Sales department). The page sends the user's own session token; it is checked here with Supabase Auth.
async function staffUser(req: Request): Promise<string | null> {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") || "");
  if (!m) return null;
  const r = await fetch(SB + "/auth/v1/user", { headers: { apikey: SRV, Authorization: "Bearer " + m[1] } });
  if (!r.ok) return null;
  const u: any = await r.json().catch(() => null);
  const email = String(u?.email || "").toLowerCase();
  if (!u?.id || !email) return null;
  if (email === "ayushruia1@gmail.com") return email;
  // (Sales lookup, kept for when it is given back: const rows = await db("user_profile?select=department&email=eq." + encodeURIComponent(email) + "&limit=1"); const dep = rows && rows[0] && rows[0].department;)
  // 13 Nov 2026, on the Administrator's word: Sales is switched off for now (only the Administrator). To give Sales back, restore:
  //   return Array.isArray(dep) && dep.includes("Sales") ? email : null;
  return null;
}
async function signedGet(c: { bucket: string; region: string; aws: any }, key: string) {
  const u = new URL(s3url(c, key)); u.searchParams.set("X-Amz-Expires", "600");
  const signed = await c.aws.sign(u.toString(), { method: "GET", aws: { signQuery: true } });
  return signed.url as string;
}

// ---- Cost sheet (13 Nov 2026): Sales attaches a PDF when making the link (compulsory); the customer sees it after the terms as pictures.
// It is kept in the private S3 bucket; the page never gets its path - it asks for the bytes with the link's token (cost_pdf).
const costType = (c: any) => { const t = String(c?.type || ""); if (t) return t; const e = extOf(String(c?.path || c?.name || "")); return e === "png" ? "image/png" : e === "webp" ? "image/webp" : /^(jpe?g)$/.test(e) ? "image/jpeg" : "application/pdf"; };
const costMeta = (link: any) => { const c = link?.prefill?.cost_sheet; return c && c.path ? { name: String(c.name || "Cost sheet.pdf"), size: Number(c.size) || 0, type: costType(c) } : null; };
// The prefill as the customer's page may see it: the cost sheet is shown by name and size only.
const publicPrefill = (link: any) => { const p = JSON.parse(JSON.stringify(link?.prefill || {})); if (p.cost_sheet) p.cost_sheet = { name: p.cost_sheet.name, size: p.cost_sheet.size }; return p; };
async function handleCostUpload(form: FormData, req: Request) {
  const who = await staffUser(req);
  if (!who) return j({ error: "Not allowed." }, 403);
  const file = form.get("file");
  if (!(file instanceof File)) return j({ error: "Please choose the cost sheet (PDF or picture)." }, 400);
  if (file.size > MAX_FILE) return j({ error: "The cost sheet is over 10 MB. Please attach a smaller file." }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  // 19 Nov 2026 (Ayush: "add the flexibility for Image File types"): a PDF, or a JPG / PNG / WEBP picture - told apart by their first bytes, never by the name
  const b = bytes;
  const kind = new TextDecoder().decode(b.subarray(0, 5)) === "%PDF-" ? { ext: "pdf", type: "application/pdf" }
    : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? { ext: "jpg", type: "image/jpeg" }
    : b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? { ext: "png", type: "image/png" }
    : b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 ? { ext: "webp", type: "image/webp" } : null;
  if (!kind) return j({ error: "The cost sheet must be a PDF or a picture (JPG, PNG)." }, 400);
  const c = awsClient();
  if (!c) return j({ error: "The file store is not connected." }, 500);
  const key = `portal/digital-booking/cost-sheets/${crypto.randomUUID()}.${kind.ext}`;
  const put = await c.aws.fetch(s3url(c, key), { method: "PUT", body: bytes, headers: { "Content-Type": kind.type } });
  if (!put.ok) return j({ error: "The cost sheet did not upload. Please try again." }, 502);
  return j({ ok: true, cost: { path: "s3:" + key, name: safeName(file.name || ("Cost sheet." + kind.ext)).slice(-100), size: file.size, type: kind.type } });
}
async function costBytes(link: any): Promise<Uint8Array | null> {
  const p = link?.prefill?.cost_sheet?.path; if (!p) return null;
  const c = awsClient(); if (!c) return null;
  const r = await c.aws.fetch(s3url(c, String(p).replace(/^s3:/, "")), { method: "GET" });
  return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
}

// ---- Email (13 Nov 2026): the OTP and the confirmation go from Pallabita Ghosh's mailbox (customercare1@, the same one as the booking letters).
// Until the Administrator says "live" (acc.job_secrets digital_form_mail_mode = 'live') everything goes ONLY to the test inbox, with a banner saying who it would have gone to.
const MAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const SITE = (Deno.env.get("PORTAL_URL") || "https://jaingroupe.netlify.app").replace(/\/$/, "");
const hE = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
function b64Part(mimeType: string, s: string) {
  const bytes = new TextEncoder().encode(s); let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { mimeType: `${mimeType}; charset="utf-8"`, content: btoa(bin).replace(/.{76}(?=.)/g, "$&\r\n"), transferEncoding: "base64" };
}
// 14 Nov 2026: denomailer 1.6.0 writes a non-ASCII subject as =?utf-8?Q?...?= WITHOUT escaping spaces or "?" and folds it with "=" line breaks. That is an invalid header, so some
// mail apps then show the WHOLE message as raw source (headers, boundaries, base64). A subject that is plain ASCII is passed through untouched, so make every subject ASCII first.
function asciiSubject(s: string) {
  const M: Record<string, string> = { "—": "-", "–": "-", "‒": "-", "−": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "…": "...", "₹": "Rs.", [String.fromCharCode(160)]: " ", "•": "-", "·": "-", "×": "x" };
  return String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x00-\x7f]/g, (c) => M[c] ?? "").replace(/[\r\n]+/g, " ").replace(/\s{2,}/g, " ").trim().replace(/^=\?/, "= ?");
}
const maskEmail = (e: string) => { const [u, d] = e.split("@"); return (u.length <= 2 ? u[0] + "*" : u.slice(0, 2) + "*".repeat(Math.min(6, Math.max(2, u.length - 2)))) + "@" + d; };
async function mailConf() {
  let rows: any[] = [];
  try { rows = (await db("job_secrets?select=name,value&name=in.(digital_form_mail_mode,digital_form_mail_test_to,digital_form_mail_from)")) || []; } catch (_) { /* default: test */ }
  const v: Record<string, string> = {}; for (const r of rows) v[r.name] = String(r.value || "");
  const test = (v.digital_form_mail_test_to || "").trim();
  // fromUser: in test mode the email is sent AS this person through their own connected Gmail (the same "Connect Google" tokens the recruitment Share uses); 'smtp' switches that off.
  const from = (v.digital_form_mail_from || "ayushruia1@gmail.com").trim().toLowerCase();
  return { live: v.digital_form_mail_mode === "live", testTo: MAIL_RE.test(test) ? test : "ayushruia1@gmail.com", fromUser: MAIL_RE.test(from) ? from : "" };
}
const wrap76 = (b: string) => b.replace(/.{76}(?=.)/g, "$&\r\n");
const b64Text = (t: string) => { const by = new TextEncoder().encode(t); let bin = ""; for (let i = 0; i < by.length; i += 0x8000) bin += String.fromCharCode(...by.subarray(i, i + 0x8000)); return btoa(bin); };
// Sends AS a JainE user through the Gmail API with their own stored Google token (acc.google_tokens, scope gmail.send). Returns false if they have not connected Google.
async function sendViaGmail(user: string, name: string, m: { to: string[]; cc: string[]; subject: string; html: string; text: string; attachments?: any[] }): Promise<boolean> {
  const CID = Deno.env.get("GOOGLE_CLIENT_ID"), CSEC = Deno.env.get("GOOGLE_CLIENT_SECRET");
  if (!CID || !CSEC) return false;
  const rows = await db("google_tokens?select=refresh_token,scope&email=eq." + encodeURIComponent(user) + "&limit=1");
  const tok = rows && rows[0];
  if (!tok || !tok.refresh_token || String(tok.scope || "").indexOf("gmail.send") === -1) return false;
  const rt = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: CID, client_secret: CSEC, refresh_token: tok.refresh_token, grant_type: "refresh_token" }) });
  const access = String((await rt.json().catch(() => ({}))).access_token || "");
  if (!access) return false;
  const B1 = "jg_mixed_" + crypto.randomUUID().split("-").join(""), B2 = "jg_alt_" + crypto.randomUUID().split("-").join("");
  const L: string[] = ["From: " + name.replace(/[\r\n"]/g, " ") + " <" + user + ">", "To: " + m.to.join(", "), ...(m.cc.length ? ["Cc: " + m.cc.join(", ")] : []),
    "Subject: =?UTF-8?B?" + b64Text(m.subject) + "?=", "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="' + B1 + '"', "",
    "--" + B1, 'Content-Type: multipart/alternative; boundary="' + B2 + '"', "",
    "--" + B2, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap76(b64Text(m.text)),
    "--" + B2, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap76(b64Text(m.html)), "--" + B2 + "--"];
  for (const a of (m.attachments || [])) {
    const fn = String(a.filename || "file").replace(/[\r\n"]/g, " ");
    L.push("--" + B1, "Content-Type: " + (a.contentType || "application/octet-stream") + '; name="' + fn + '"', "Content-Transfer-Encoding: base64", 'Content-Disposition: attachment; filename="' + fn + '"', "", wrap76(String(a.content || "")));
  }
  L.push("--" + B1 + "--", "");
  const raw = btoa(L.join("\r\n")).split("+").join("-").split("/").join("_").split("=").join("");
  const gr = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", headers: { Authorization: "Bearer " + access, "Content-Type": "application/json" }, body: JSON.stringify({ raw }) });
  if (!gr.ok) throw new Error("Gmail " + gr.status + " " + (await gr.text()).slice(0, 160));
  return true;
}
/* A BIG ATTACHMENT BY OUR OWN LIGHT SMTP (20 Nov 2026): the Responses PDF with every document of the customer is several MB, and the mail library's own MIME handling of such an attachment ran
   past the CPU limit (the same email with 1.6 MB went; 4.4 MB died in the send step). So when the attachments are big the message is written here as plain MIME (the attachments are
   base64 already; lines are wrapped with one regex pass) and handed to Gmail's SMTP over TLS in large chunks - almost no CPU per MB. Small emails still go through the library. */
function rawMime(o: { from: string; to: string[]; cc?: string[]; subject: string; text: string; html: string; attachments: any[] }): Uint8Array {
  const id = () => crypto.randomUUID().split("-").join("");
  const bnd = "=_m" + id(), alt = "=_a" + id();
  const wrap = (s: string) => s.replace(/.{76}/g, "$&\r\n");
  const enc = (s: string) => encodeBase64(new TextEncoder().encode(s));
  const q = (s: string) => String(s).split('"').join("'").split("\r").join(" ").split("\n").join(" ");
  const head = ["From: " + o.from, "To: " + o.to.join(", "), ...((o.cc || []).length ? ["Cc: " + (o.cc || []).join(", ")] : []), "Subject: " + asciiSubject(o.subject), "MIME-Version: 1.0",
    "Date: " + new Date().toUTCString().replace("GMT", "+0000"), "Message-ID: <" + id() + "@thejaingroup.com>", 'Content-Type: multipart/mixed; boundary="' + bnd + '"'].join("\r\n");
  let body = "--" + bnd + "\r\nContent-Type: multipart/alternative; boundary=\"" + alt + "\"\r\n\r\n"
    + "--" + alt + "\r\nContent-Type: text/plain; charset=\"utf-8\"\r\nContent-Transfer-Encoding: base64\r\n\r\n" + wrap(enc(o.text)) + "\r\n"
    + "--" + alt + "\r\nContent-Type: text/html; charset=\"utf-8\"\r\nContent-Transfer-Encoding: base64\r\n\r\n" + wrap(enc(o.html)) + "\r\n--" + alt + "--\r\n";
  for (const a of o.attachments || []) {
    const fn = q(a.filename || "file");
    body += "--" + bnd + "\r\nContent-Type: " + (a.contentType || "application/octet-stream") + '; name="' + fn + '"\r\nContent-Disposition: attachment; filename="' + fn + '"\r\nContent-Transfer-Encoding: base64\r\n\r\n' + wrap(String(a.content || "")) + "\r\n";
  }
  body += "--" + bnd + "--\r\n";
  return new TextEncoder().encode(head + "\r\n\r\n" + body);
}
async function smtpSendRaw(user: string, pass: string, rcpts: string[], raw: Uint8Array) {
  const conn = await (Deno as any).connectTls({ hostname: "smtp.gmail.com", port: 465 });
  const te = new TextEncoder(), td = new TextDecoder();
  let buf = "";
  const writeAll = async (u: Uint8Array) => { let off = 0; while (off < u.length) off += await conn.write(u.subarray(off)); };
  const readResp = async (): Promise<{ code: number; text: string }> => {
    for (;;) {
      const lines = buf.split("\r\n");
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3} /.test(lines[i]) || /^\d{3}$/.test(lines[i])) { const text = lines.slice(0, i + 1).join(" | "); buf = lines.slice(i + 1).join("\r\n"); return { code: Number(lines[i].slice(0, 3)), text }; }
      }
      const chunk = new Uint8Array(8192), n = await conn.read(chunk);
      if (n === null) throw new Error("SMTP connection closed");
      buf += td.decode(chunk.subarray(0, n));
    }
  };
  const cmd = async (c: string, ok: number[]) => { await writeAll(te.encode(c + "\r\n")); const r = await readResp(); if (!ok.includes(r.code)) throw new Error("SMTP " + r.text.slice(0, 160)); return r; };
  try {
    const hello = await readResp(); if (hello.code !== 220) throw new Error("SMTP " + hello.text.slice(0, 160));
    await cmd("EHLO jaine.thejaingroup.com", [250]);
    await cmd("AUTH PLAIN " + btoa(String.fromCharCode(0) + user + String.fromCharCode(0) + pass), [235]);
    await cmd("MAIL FROM:<" + user + ">", [250]);
    for (const r of rcpts) await cmd("RCPT TO:<" + r + ">", [250, 251]);
    await cmd("DATA", [354]);
    await writeAll(raw);
    await writeAll(te.encode("\r\n.\r\n"));
    const done = await readResp(); if (done.code !== 250) throw new Error("SMTP " + done.text.slice(0, 160));
    try { await cmd("QUIT", [221]); } catch (_) { /* the message is accepted */ }
  } finally { try { conn.close(); } catch (_) { /* ignore */ } }
}
// Sends one email. to / cc are the REAL recipients; in test mode they are replaced by the test inbox and named in a banner.
// test_mail (20 Nov 2026): while set, every email goes ONLY here, from customercare1, marked [TEST]
let FORCE_TO: string | null = null;
// test_mail kind "preview" (3 Dec 2026): nothing is sent - each email is built exactly as it would go (real To / Bcc, body, attachments) and handed back, so it can be looked at.
let CAPTURE: any[] | null = null;
async function sendMail(o: { to: string[]; cc?: string[]; bcc?: string[]; subject: string; html: string; text: string; attachments?: any[]; kind: string }) {
  if (CAPTURE) { CAPTURE.push({ kind: o.kind, to: o.to, cc: o.cc || [], bcc: o.bcc || [], subject: o.subject, html: o.html, text: o.text, attachments: (o.attachments || []).map((a: any) => ({ filename: a.filename, contentType: a.contentType, content: a.content })) }); return { live: false, captured: true }; }
  const CU = Deno.env.get("CUSTOMER_MAIL_USER"), CP = Deno.env.get("CUSTOMER_MAIL_APP_PASSWORD");
  if (!CU || !CP) throw new Error("Pallabita Ghosh's mailbox is not connected");
  const conf = await mailConf();
  let { subject, html, text } = o, to = o.to, cc = (o.cc || []).filter((x) => !to.includes(x)), bcc = (o.bcc || []).filter((x) => !to.includes(x));
  if (FORCE_TO) {
    subject = "[TEST] " + subject;
    html = `<div style="font-family:Arial,sans-serif;font-size:13px;background:#fef3c7;border:1px solid #f59e0b;padding:10px 14px;margin:0 0 18px;border-radius:6px"><b>TEST</b> - a copy of this ${o.kind}; for the customer it goes to: ${o.to.join(", ")}${cc.length ? " | CC: " + cc.join(", ") : ""}</div>` + html;
    text = `[TEST - a copy of this ${o.kind}]\n\n` + text;
    to = [FORCE_TO]; cc = []; bcc = [];
    conf.live = true;   // the shared mailbox (customercare1), never a personal Gmail
  } else if (!conf.live) {
    const would = `To: ${o.to.join(", ")}${cc.length ? " | CC: " + cc.join(", ") : ""}`;
    subject = "[TEST] " + subject;
    html = `<div style="font-family:Arial,sans-serif;font-size:13px;background:#fef3c7;border:1px solid #f59e0b;padding:10px 14px;margin:0 0 18px;border-radius:6px"><b>TEST MODE</b> - in live mode this ${hE(o.kind)} would have gone to: ${hE(would)}</div>` + html;
    text = `[TEST MODE - in live mode this ${o.kind} would have gone to: ${would}]\n\n` + text;
    to = [conf.testTo]; cc = []; bcc = [];
  }
  // Test mode: send AS the Administrator through their own Gmail when they have connected Google; otherwise fall through to the shared mailbox below.
  if (!conf.live && conf.fromUser) {
    try { if (await sendViaGmail(conf.fromUser, "Ayush Ruia - The Jain Group", { to, cc, subject, html, text, attachments: o.attachments })) return { live: false, via: "gmail:" + conf.fromUser }; }
    catch (e) { console.error("gmail send failed, using the shared mailbox", e); }
  }
  // big attachments: our own light SMTP (see rawMime)
  if ((o.attachments || []).reduce((t: number, x: any) => t + String(x.content || "").length, 0) > 1_000_000) {
    await smtpSendRaw(CU, CP, [...to, ...cc, ...bcc], rawMime({ from: `The Jain Group <${CU}>`, to, cc, subject, text, html, attachments: o.attachments || [] }));
    return { live: conf.live, via: "smtp-raw" };
  }
  const client = new SMTPClient({ connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: CU, password: CP } } });
  try {
    // The mailbox that logs in to send is always customercare1@ (Gmail will not let it send "as" another account); in test mode the name shown and the reply-to are the Administrator's.
    await client.send({ from: `The Jain Group <${CU}>`, ...(conf.live ? {} : { replyTo: conf.testTo }), to, ...(cc.length ? { cc } : {}), ...(bcc.length ? { bcc } : {}), subject: asciiSubject(subject),
      mimeContent: [b64Part("text/plain", text), b64Part("text/html", html)], ...(o.attachments && o.attachments.length ? { attachments: o.attachments } : {}) });
  } finally { try { await client.close(); } catch (_) { /* ignore */ } }
  return { live: conf.live, via: "smtp" };
}
const logoUrl = (rel: string) => `${SITE}/${rel.split("/").filter(Boolean).join("/")}`;
/* The email header is ONE picture per project (assets/brand/email/header-<key>.png: white ground, Jain Group logo on the left, the project's logo or name on the right). A mail app that
   darkens an email changes backgrounds and text but leaves pictures alone, so loose transparent logos (the black Jain Group lettering) vanished on a dark background (19 Nov 2026). */
// wide = the Thank You email (3 Dec 2026, Ayush: "make the Thank You message way wider because so much text makes it long"): 780 px instead of 600 (the header pictures are 1200 px wide, so they stay sharp)
const shell = (inner: string, proj?: Proj, wide = false) => {
  const W = wide ? 780 : 600;
  const key = proj ? Object.keys(PROJECTS).find((k) => PROJECTS[k] === proj) || "" : "";
  const head = key
    ? `<div style="background:#ffffff;border-bottom:3px solid #b3171d"><img src="${hE(logoUrl("assets/brand/email/header-" + key + ".png"))}" alt="${hE(proj!.name)} - The Jain Group" width="${W}" style="display:block;width:100%;max-width:${W}px;height:auto;border:0"></div>`
    : `<div style="background:#ffffff;border-bottom:3px solid #b3171d;padding:16px 28px"><img src="${hE(logoUrl("assets/brand/jaingroup-logo.png"))}" alt="The Jain Group" height="46" style="display:block;height:46px;width:auto;border:0"></div>`;
  return `<div style="background:#f3f4f6;padding:24px 0;font-family:Arial,Helvetica,sans-serif"><div style="max-width:${W}px;margin:0 auto;background:#fff;border-radius:10px;overflow:hidden;border:1px solid #e5e7eb">`
    + head
    + `<div style="padding:26px 28px 8px;font-size:15px;line-height:1.7;color:#111827">${inner}</div>`
    + `<div style="padding:14px 28px 22px;font-size:12px;color:#6b7280;border-top:1px solid #f0f1f3">The Jain Group &middot; 44/2A Hazra Road, Kolkata &ndash; 700 019</div></div></div>`;
};
async function sendOtpMail(proj: Proj, email: string, code: string) {
  const html = shell(`<p style="margin:0 0 14px">Your verification code for the <b>${hE(proj.name)}</b> booking form is</p>`
    + `<p style="margin:0 0 16px;font-size:34px;letter-spacing:.32em;font-weight:700;color:#b3171d">${hE(code)}</p>`
    + `<p style="margin:0 0 14px;color:#4b5563">It is valid for 10 minutes. Please do not share it with anyone. If you did not ask for this, you can ignore this email.</p>`, proj);
  const text = `Your verification code for the ${proj.name} booking form is ${code}\n\nIt is valid for 10 minutes. Please do not share it with anyone. If you did not ask for this, you can ignore this email.`;
  return await sendMail({ to: [email], subject: `${code} is your verification code`, html, text, kind: "verification code" });
}
const rupee = (v: unknown) => { const n = Number(String(v ?? "").replace(/[^\d.]/g, "")); return n ? "₹" + n.toLocaleString("en-IN") : ""; };
/* THE THANK YOU MUST GO NO MATTER WHAT, AS ONE EMAIL, AND A CUSTOMER'S DOCUMENTS ARE NEVER SENT IN PART (20 Nov 2026, Ayush: "the email has to go no matter what", "I want it as
   one", "no matter how long the PDF is it is fine - we can't send only a part of confidential information"). One email with two attachments: the Responses document (the answers,
   then EVERY page of EVERY document the customer uploaded - KYC, payment proof - then Terms, Declaration, Special Conditions) and the Cost Sheet. A try that dies (CPU limit) or
   fails to send sends nothing, so the customer still gets exactly one email. The sweeper (cron booking-confirm-sweep, every minute) makes the next try; tries 1-3 are all complete
   (lvl 0 - a failure can be a one-off). Only if the third also fails (lvl 3) the customer gets the Thank You with the link and no attachment, and agm.sales and the
   Administrator are told to send the documents by hand - never a PDF with pages missing. */
async function sendConfirmation(proj: Proj, link: any, d: any, ref: string, saved: any[] = [], lvl = 0, dry = false, mode: "all" | "build" | "send" = "all", pre: Uint8Array | null = null) {
  const first = d.applicants?.[0] || {}, email = clean(d.contact?.email, 200).toLowerCase();
  const names = (d.applicants || []).map((a: any) => [a.title, clean(a.full_name)].filter(Boolean).join(" ")).filter(Boolean);
  const unit = [d.flat?.block, d.flat?.floor ? "Floor " + d.flat.floor : "", d.flat?.flat_no ? "Flat " + String(d.flat.flat_no).toUpperCase() : ""].filter(Boolean).join(", ");
  const viewUrl = `${SITE}/booking-form.html?t=${link.token}`;
  const rowsHtml = [["Reference number", ref], ["Project", proj.name], ["Unit", unit], ["Applicant" + (names.length > 1 ? "s" : ""), names.join(", ")], ["Booking amount", rupee(d.pay?.amount)]]
    .filter((r) => r[1]).map((r) => `<tr><td style="padding:8px 0;color:#6b7280;width:38%;border-bottom:1px solid #f0f1f3">${hE(r[0])}</td><td style="padding:8px 0;font-weight:600;border-bottom:1px solid #f0f1f3">${hE(r[1])}</td></tr>`).join("");
  const conf = await mailConf();
  const who = [first.title, clean(first.full_name)].filter(Boolean).join(" ") || "Sir / Madam";
  // 3 Dec 2026: the time the customer really submitted (not the time of this try), shown on both PDFs
  let submittedAt = new Date().toISOString();
  try { if (link.form_id) { const sr = await db(`digital_booking_forms?select=submitted_at&id=eq.${link.form_id}&limit=1`); if (sr && sr[0] && sr[0].submitted_at) submittedAt = new Date(sr[0].submitted_at).toISOString(); } } catch (_) { /* now */ }
  // 3 Dec 2026 (Ayush): the new Thank You wording, signed by the Priority Customer Relationship Executive.
  // 3 Dec 2026 (Ayush): the person who signs depends on the project - World City Precinct 1 (the Gateway Pailan blocks) Riya Roy, Precinct 2 (the Jain Pailan blocks) Rima Mondal,
  // Gurukul and Ananta Pallabita Ghosh, every other project Jiya Das. Each has their own number (Ayush, 3 Dec 2026).
  const blockTxt = String(d.flat?.block ?? "").toLowerCase();
  const signer = proj.code === "DWC"
    ? (/gateway/.test(blockTxt) ? { name: "Riya Roy", mail: "customercare2@thejaingroup.com", tel: "90075 76657" } : { name: "Rima Mondal", mail: "wecare@thejaingroup.com", tel: "92309 92788" })   // an unrecognised block falls back to Precinct 2's contact
    : (proj.code === "DG" || proj.code === "ANA") ? { name: "Pallabita Ghosh", mail: "customercare1@thejaingroup.com", tel: "99032 89639" } : { name: "Jiya Das", mail: "customercare3@thejaingroup.com", tel: "70441 11333" };
  const sign = { html: `<p style="margin:0"><b>${hE(signer.name)}</b></p><p style="margin:0;color:#4b5563">Priority Customer Relationship Executive</p><p style="margin:0;color:#4b5563">The Jain Group</p><p style="margin:0 0 14px;color:#4b5563">${signer.tel} | ${hE(signer.mail)}</p>`, text: `${signer.name}
Priority Customer Relationship Executive
The Jain Group
${signer.tel} | ${signer.mail}` };
  const dateLong = new Date(submittedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
  const tower = clean(String(d.flat?.block ?? ""), 60).replace(/^block[\s-]*/i, "");
  const flatNo = clean(String(d.flat?.flat_no ?? ""), 20).toUpperCase(), floorNo = clean(String(d.flat?.floor ?? ""), 10), area = clean(String(d.price?.carpet ?? ""), 20);   // the CARPET area (3 Dec 2026); an older link without one leaves the area out
  const unitLine = [flatNo ? `Flat No. ${flatNo}` : "", tower ? `Tower ${tower}` : "", floorNo ? `Floor ${floorNo}` : ""].filter(Boolean).join(", ") + (area ? `, admeasuring ${area} sq. ft.` : "");
  const DRIVE_LINK = DRIVE_LINKS[proj.code] || "";   // this project's own folder; never another project's
  const driveShow = !!DRIVE_LINK || !!FORCE_TO;   // real customers get the paragraph only when their project has a link; test sends show a placeholder
  const driveHtml = DRIVE_LINK ? `<a href="${hE(DRIVE_LINK)}" style="color:#b3171d;font-weight:700">our shared drive</a>` : "<b>[link of our drive - to be added]</b>";
  const driveText = DRIVE_LINK || "[link of our drive - to be added]";
  const P = (t: string) => `<p style="margin:0 0 14px">${t}</p>`;
  const html = shell(P(`<b>Dear ${hE(who)},</b>`)
    + P(`<b>A warm welcome to the ${hE(proj.name)} family!</b>`)
    + P(`Thank you for choosing ${hE(proj.name)} as your future home. We are delighted to be a part of this special milestone in your life. Your trust in us means a great deal, and everyone at <b>The Jain Group</b> looks forward to welcoming you and being a part of your home-buying journey.`)
    + P(`We are pleased to acknowledge receipt of your Booking Application dated ${hE(dateLong)}${unitLine ? ` in respect of <b>${hE(unitLine)}</b>` : ""}${unitLine.endsWith(".") ? "" : "."} We have also successfully verified your registered email address.`)
    + P(`For your convenience and records, you may access the details submitted by you through the following link: <a href="${hE(viewUrl)}" style="color:#b3171d;font-weight:700">View your submitted form</a>.${lvl < 3 ? " A copy of your submitted application is also attached herewith for your reference." : ""}`)
    + (driveShow ? P(`Further, the project-related documents as made available for your review prior to booking can also be accessed through ${driveHtml}.`) : "")
    + P("Your booking is presently provisional and shall be subject to confirmation of the payment or realisation of the cheque, as applicable, and completion of the necessary formalities, including execution of the Agreement for Sale.")
    + P("At The Jain Group, we believe that a home is much more than just a space; it is where life's most cherished moments begin. We value the confidence you have placed in us and look forward to making your experience with us a pleasant and memorable one.")
    + P("<b>Thank you once again for choosing The Jain Group. Here's to new beginnings and a wonderful journey ahead!</b>")
    + `<p style="margin:0 0 4px">Warm regards,</p>` + sign.html, proj, true);
  const text = `Dear ${who},\n\nA warm welcome to the ${proj.name} family!\n\nThank you for choosing ${proj.name} as your future home. We are delighted to be a part of this special milestone in your life. Your trust in us means a great deal, and everyone at The Jain Group looks forward to welcoming you and being a part of your home-buying journey.\n\n`
    + `We are pleased to acknowledge receipt of your Booking Application dated ${dateLong}${unitLine ? " in respect of " + unitLine : ""}${unitLine.endsWith(".") ? "" : "."} We have also successfully verified your registered email address.\n\n`
    + `For your convenience and records, you may access the details submitted by you through the following link: ${viewUrl}${lvl < 3 ? "\nA copy of your submitted application is also attached herewith for your reference." : ""}\n\n`
    + (driveShow ? `Further, the project-related documents as made available for your review prior to booking can also be accessed through ${driveText}.\n\n` : "")
    + "Your booking is presently provisional and shall be subject to confirmation of the payment or realisation of the cheque, as applicable, and completion of the necessary formalities, including execution of the Agreement for Sale.\n\n"
    + "At The Jain Group, we believe that a home is much more than just a space; it is where life's most cherished moments begin. We value the confidence you have placed in us and look forward to making your experience with us a pleasant and memorable one.\n\n"
    + "Thank you once again for choosing The Jain Group. Here's to new beginnings and a wonderful journey ahead!\n\nWarm regards,\n" + sign.text;
  const getLogos = async () => {
    const out: Uint8Array[] = [];
    for (const rel of ["assets/brand/jaingroup-logo.png", proj.logo].filter(Boolean)) { try { const r = await fetch(logoUrl(rel)); if (r.ok) out.push(new Uint8Array(await r.arrayBuffer())); } catch (_) { /* no logo */ } }
    return out;
  };
  const attachments: any[] = [];
  const b64 = (u: Uint8Array) => encodeBase64(u);   // the library routine - the old String.fromCharCode loop cost a lot of CPU on a multi-MB PDF
  // 19 Nov 2026: the submitted form as a PDF (with the Terms, Declaration and Special Conditions), first; then the cost sheet (a PDF or a picture)
  if (lvl < 3 && mode !== "send") try {
    const logos = await getLogos();
    // 19 Nov 2026 (Ayush: "the Thank You PDF will have the images uploaded as well"): every document the customer attached goes into the PDF
    /* Only pictures that cost little to draw go INTO the PDF (a JPEG is copied in as it is; a PNG must be decoded, so only a small one). An attached PDF, a
       large PNG or an iPhone HEIC is attached to the email as its own file and listed in the PDF - merging or decoding those ran past the CPU limit. */
    const docs: { label: string; type: string; bytes: Uint8Array }[] = [];
    const separate: string[] = [];
    let pdfBytes = 0;
    const c3 = awsClient();
    const NM: Record<string, string> = { pan: "PAN card", aadhaar: "Aadhaar card", passport: "Passport", photo: "Photograph", payment: "Payment proof" };
    if (c3) for (const f of saved) {
      if (!f || f.kind === "signature" || typeof f.path !== "string") continue;
      try {
        const r = await c3.aws.fetch(s3url(c3, f.path.replace(/^s3:/, "")), { method: "GET" });
        if (!r.ok) continue;
        const who = (d.applicants || [])[Number(f.applicant) - 1] || {};
        const label = `${NM[f.kind] || f.kind}${f.kind === "payment" ? "" : " - " + ([who.title, clean(who.full_name)].filter(Boolean).join(" ") || "Applicant " + f.applicant)}`;
        const bytes = new Uint8Array(await r.arrayBuffer()), type = String(r.headers.get("content-type") || "");
        const jpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff, png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
        const pdfF = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
        if (jpg || png) { docs.push({ label, type, bytes }); continue; }
        if (pdfF) { pdfBytes += bytes.length; docs.push({ label, type: type || "application/pdf", bytes }); continue; }
        separate.push(label + " (kept with the booking form - open it with the link)");
      } catch (_) { /* a document that cannot be read is left out of the PDF (it is still kept with the form) */ }
    }
    const form = await bookingPdf({ projectName: proj.name, company: proj.company, ref, submittedAt, d, files: saved, logos, docs, separate });
    if (mode === "build") return { built: form } as any;
    attachments.push({ filename: `${proj.name} - Booking application.pdf`, content: b64(form), encoding: "base64", contentType: "application/pdf" });
  } catch (e) { console.error("form pdf", e); }
  if (mode === "send" && pre && lvl < 3) attachments.push({ filename: `${proj.name} - Booking application.pdf`, content: b64(pre), encoding: "base64", contentType: "application/pdf" });
  /* 3 Dec 2026 (Ayush): the Terms and Conditions, Declaration and Special Conditions are a PDF of their own, sent beside the Responses sheet and the Cost Sheet. Text only, so it is light to build.
     No try/catch: if it cannot be built this try fails and is retried (never an email that silently lacks the legal terms). */
  if (lvl < 3 && mode !== "build") {
    const tp = await termsPdf({ projectName: proj.name, company: proj.company, ref, submittedAt, d, logos: await getLogos() });
    attachments.push({ filename: `${proj.name} - Terms and Conditions.pdf`, content: b64(tp), encoding: "base64", contentType: "application/pdf" });
  }
  if (lvl < 3) {
    const cost = await costBytes(link);
    if (cost) attachments.push({ filename: String(link.prefill?.cost_sheet?.name || "Cost Sheet.pdf"), content: b64(cost), encoding: "base64", contentType: costType(link.prefill?.cost_sheet) });
  }
  // 19 Nov 2026: the Sales Head is copied, as a BLIND copy (the customer should not see other addresses beside their own).
  // 3 Dec 2026 (Ayush): and so are THIS project's Sales Manager and executives (proj.team, by their JainE registered emails) - only this project's, never another's.
  // 3 Dec 2026 (Ayush): Tapan Samanta (mis@) and Pallabita Ghosh (customercare1@) are blind-copied on every project's Thank You, by their JainE registered emails.
  const bcc = [...new Set([SALES_HEAD, "mis@thejaingroup.com", "customercare1@thejaingroup.com", ...proj.team].map((x) => x.toLowerCase()))];
  if (dry) return { live: false, dry: true, attachments: attachments.map((a: any) => [a.filename, Math.round(a.content.length * 3 / 4)]) };
  return await sendMail({ to: [email], bcc, subject: `Thank you for choosing ${proj.name}`, html, text, attachments, kind: "confirmation" });
}

// ---- OTP (13 Nov 2026): before a generated link is submitted, the customer proves the email address with a 6-digit code. The code is kept only as a hash (acc.digital_booking_links.otp).
const sha256hex = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map((x) => x.toString(16).padStart(2, "0")).join("");
const jobKey = (token: string) => sha256hex(`job:${token}:${SRV.slice(0, 32)}`);
const otpHash = (code: string, link: any, email: string) => sha256hex(`${code}:${link.id}:${email}:${SRV.slice(0, 24)}`);
const OTP_TTL = 10 * 60_000, OTP_GAP = 30_000, OTP_PER_HOUR = 5, OTP_TRIES = 5;
const needsOtp = (link: any) => !!(link && link.prefill && link.prefill.cost_sheet && link.prefill.cost_sheet.path);
async function otpSend(link: any) {
  const d = link.draft && typeof link.draft === "object" ? link.draft : {};
  const email = clean(d.contact?.email, 200).toLowerCase();
  if (!MAIL_RE.test(email)) return j({ error: "Please check your email address on the Contact page.", code: "bad_email" }, 422);
  // an address whose domain cannot receive email (a typo such as gmial.con) is turned back at once
  const domain = email.split("@")[1];
  try { const mx = await (Deno as any).resolveDns(domain, "MX"); if (!mx || !mx.length) throw new Error("nomx"); }
  catch (e) { const m = String((e as Error)?.name || "") + String((e as Error)?.message || ""); if (/NotFound|NoData|nomx|NXDOMAIN|no records/i.test(m)) return j({ error: `We could not find a mailbox for ${email} - the part after @ (${domain}) cannot receive email. Please check the address.`, code: "bad_domain" }, 422); }
  const now = Date.now(), prev = link.otp && typeof link.otp === "object" ? link.otp : {};
  const sent: number[] = (Array.isArray(prev.sent) ? prev.sent : []).filter((t: number) => now - t < 3600_000);
  if (sent.length && now - sent[sent.length - 1] < OTP_GAP) return j({ error: "Please wait a few seconds before asking for another code.", code: "too_soon", wait: Math.ceil((OTP_GAP - (now - sent[sent.length - 1])) / 1000) }, 429);
  if (sent.length >= OTP_PER_HOUR) return j({ error: "Too many codes were asked for in the last hour. Please try again later or call us.", code: "too_many" }, 429);
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
  const otp = { hash: await otpHash(code, link, email), email, exp: now + OTP_TTL, sent: [...sent, now], tries: 0 };
  await db(`digital_booking_links?id=eq.${link.id}&status=eq.open`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ otp }) });
  try { await sendOtpMail(PROJECTS[link.project], email, code); }
  catch (e) {
    console.error("otp mail", e);
    await db(`digital_booking_links?id=eq.${link.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ otp: { ...otp, hash: "", sent } }) }).catch(() => {});
    return j({ error: `We could not send the code to ${email}. Please check that the address is right (Contact page) and try again.`, code: "mail_failed" }, 502);
  }
  return j({ ok: true, to: email, email, resend_after: OTP_GAP / 1000, expires_in: OTP_TTL / 1000 });
}
// null = the code is right; otherwise the response to give back.
async function otpCheck(link: any, email: string, code: string): Promise<Response | null> {
  const o = link.otp && typeof link.otp === "object" ? link.otp : null;
  if (!code) return j({ error: "Please enter the 6-digit code we emailed you.", code: "otp_required" }, 400);
  if (!o || !o.hash) return j({ error: "Please ask for a new code.", code: "otp_required" }, 400);
  if (Date.now() > Number(o.exp || 0)) return j({ error: "That code has expired. Please ask for a new one.", code: "otp_expired" }, 400);
  if (Number(o.tries || 0) >= OTP_TRIES) return j({ error: "Too many wrong codes. Please ask for a new code.", code: "otp_locked" }, 400);
  if (o.email !== email) return j({ error: "The email address was changed after the code was sent. Please ask for a new code.", code: "otp_email_changed" }, 400);
  if ((await otpHash(String(code).replace(/\s/g, ""), link, email)) !== o.hash) {
    const tries = Number(o.tries || 0) + 1;
    await db(`digital_booking_links?id=eq.${link.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ otp: { ...o, tries } }) }).catch(() => {});
    return j({ error: `That code is not correct.${tries < OTP_TRIES ? ` ${OTP_TRIES - tries} tries left.` : " Please ask for a new code."}`, code: "otp_wrong", left: Math.max(0, OTP_TRIES - tries) }, 400);
  }
  return null;
}

async function handleJson(req: Request) {
  let b: any;
  try { b = await req.json(); } catch (_) { return j({ error: "The request did not arrive complete." }, 400); }
  if (b.action === "projects") return j({ ok: true, projects: Object.keys(PROJECTS).map(projectInfo) });
  const link = await getLink(String(b.token || ""));
  if (!link) return j({ error: NOT_VALID }, 404);
  const proj = PROJECTS[link.project];
  if (!proj) return j({ error: NOT_VALID }, 404);

  if (b.action === "staff_load" || b.action === "staff_set") {
    const who = await staffUser(req);
    if (!who) return j({ error: "Not allowed." }, 403);
    if (link.status !== "completed" || !link.form_id) return j({ error: "This form has not been submitted yet." }, 409);
    const rows = await db("digital_booking_forms?select=id,data,files,submitted_at,status,note,seen_by,seen_at&id=eq." + link.form_id + "&limit=1");
    const f = rows && rows[0]; if (!f) return j({ error: "Form not found." }, 404);
    if (b.action === "staff_set") {
      const patch: any = {};
      if (typeof b.status === "string" && ["new", "seen", "used", "rejected"].includes(b.status)) patch.status = b.status;
      if (typeof b.note === "string") patch.note = b.note.slice(0, 2000);
      if (Object.keys(patch).length) await db("digital_booking_forms?id=eq." + f.id, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch) });
      return j({ ok: true });
    }
    if (f.status === "new") {
      const at = new Date().toISOString();
      await db("digital_booking_forms?id=eq." + f.id + "&status=eq.new", { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "seen", seen_by: who, seen_at: at }) });
      f.status = "seen"; f.seen_by = who; f.seen_at = at;
    }
    const c = awsClient();
    const files: any[] = [];
    for (const x of (Array.isArray(f.files) ? f.files : [])) {
      let url = "";
      try { if (c && typeof x.path === "string") url = await signedGet(c, x.path.replace(/^s3:/, "")); } catch (_) { /* leave empty */ }
      files.push({ applicant: Number(x.applicant) - 1, kind: x.kind, name: x.name, url });
    }
    const data = JSON.parse(JSON.stringify(f.data || {})); delete data.website;
    return j({ ok: true, staff: true, status: "completed", ref_no: link.ref_no || "", project: projectInfo(link.project), cost: costMeta(link), form: { data, files, submitted_at: f.submitted_at, status: f.status, note: f.note || "", seen_by: f.seen_by || "", seen_at: f.seen_at || null } });
  }

  // The thank-you email, sent in its own run after a submit (see handleSubmit). Only this function can start it: the key is derived from the server's own secret.
  if (b.action === "send_confirmation") {
    // started by the submit itself (its own key), or - to send a Thank You again - by the server's jobs (the ads job secret, as the other functions' crons)
    let okRun = String(b.key || "") === await jobKey(link.token);
    const sec = req.headers.get("x-ads-secret") || "";
    if (!okRun && sec) { const sr = await db("job_secrets?select=value&name=eq.ads_daily&limit=1").catch(() => null); okRun = !!(sr && sr[0] && sr[0].value === sec); }
    if (!okRun) return j({ error: "Not allowed." }, 403);
    if (!link.form_id) return j({ error: "This form has not been submitted yet." }, 409);
    const rows = await db(`digital_booking_forms?select=id,ref_no,data,files,confirm_mail&id=eq.${link.form_id}&limit=1`);
    const f = rows && rows[0]; if (!f) return j({ error: "Form not found." }, 404);
    /* ONE email (see sendConfirmation): confirm_mail = {attempts, sent, lvl, busy, error, at}. A form sent before this change has {sent:true}. Each try is claimed and counted BEFORE it
       starts, so one that dies (CPU) leaves the count behind and the next try - the sweeper's, a minute or two later - attaches less. */
    const cm: any = f.confirm_mail && typeof f.confirm_mail === "object" ? f.confirm_mail : {};
    if (b.dry) { const t0 = Date.now(), dl = Math.max(0, Math.min(3, Number(b.lvl || 0))); try { const r: any = await sendConfirmation(proj, link, f.data || {}, f.ref_no || "", Array.isArray(f.files) ? f.files : [], dl, true); return j({ ok: true, dry: true, lvl: dl, ms: Date.now() - t0, attachments: r.attachments }); } catch (e) { return j({ ok: false, dry: true, lvl: dl, ms: Date.now() - t0, error: String((e as Error)?.message || e).slice(0, 200) }); } }
    if (cm.sent === true && !b.again) return j({ ok: true, already: true });
    if (cm.busy && Date.now() - Date.parse(cm.busy) < 100_000 && !b.again) return j({ ok: true, busy: true });
    /* THREE STEPS, EACH IN A RUN OF ITS OWN (20 Nov 2026: building a 4 MB Responses PDF and sending it in ONE run hit the CPU limit - no part of a customer's documents is ever dropped, so the
       work is split): 1 build - the Responses PDF with every uploaded document, stored in the file store (confirm_mail.pdf); 2 send - that PDF + the Cost Sheet in one email; the build starts the
       send at once in a new run, and the sweeper does it if that did not happen. After 3 failed tries of either step: the Thank You with the link only + an alert to staff (lvl 3). */
    if (b.again) { delete cm.pdf; cm.buildTries = 0; cm.sendTries = 0; cm.attempts = 0; cm.sent = false; }
    const stage = cm.pdf && cm.pdf.path ? "send" : "build";
    const giveUp = Number(cm.buildTries || 0) >= 3 || Number(cm.sendTries || 0) >= 3;
    const out: any = { ...cm, attempts: Number(cm.attempts || 0) + 1, busy: new Date().toISOString(), sent: false };
    const save = () => db(`digital_booking_forms?id=eq.${f.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ confirm_mail: out }) });
    const files = Array.isArray(f.files) ? f.files : [];
    if (giveUp) {
      await save();
      try {
        const r = await sendConfirmation(proj, link, f.data || {}, f.ref_no || "", files, 3); out.sent = true; out.live = r.live; out.lvl = 3; out.docsNotSent = true; out.at = new Date().toISOString();
        try { await sendMail({ to: ["ayushruia1@gmail.com", SALES_HEAD.toLowerCase()], subject: `ACTION NEEDED: documents not emailed - ${f.ref_no || ""}`, html: `<p>The Thank You for booking <b>${hE(f.ref_no || "")}</b> went to the customer WITHOUT the Responses document and Cost Sheet - the tries to build / send them failed (${hE(String(cm.error || "see the logs"))}). The customer's documents are safe with the form: <a href="${hE(SITE + "/booking-form.html?t=" + link.token)}">open the form</a>. Please send the documents to the customer by hand.</p>`, text: `The Thank You for booking ${f.ref_no || ""} went to the customer WITHOUT the Responses document and Cost Sheet - the tries failed. The documents are safe with the form: ${SITE}/booking-form.html?t=${link.token}\nPlease send them to the customer by hand.`, kind: "alert" }); } catch (_) { /* best effort; the form row says docsNotSent */ }
      } catch (e) { console.error("thank-you only", e); out.error = String((e as Error)?.message || e).slice(0, 200); }
      delete out.busy; await save();
      return j({ ok: true, mail: { sent: out.sent === true, stage: "words", attempts: out.attempts, error: out.error || null } });
    }
    if (stage === "build") {
      out.buildTries = Number(cm.buildTries || 0) + 1; await save();   // counted first: if this run dies, the next one knows
      try {
        const r: any = await sendConfirmation(proj, link, f.data || {}, f.ref_no || "", files, 0, false, "build");
        const bytes: Uint8Array = r.built, c3 = awsClient(); if (!c3) throw new Error("The file store is not connected.");
        const key = `portal/digital-booking/${link.id}/responses-${String(f.ref_no || "form").replace(/[^A-Za-z0-9_-]/g, "")}-${Date.now()}.pdf`;
        const put = await c3.aws.fetch(s3url(c3, key), { method: "PUT", body: bytes, headers: { "Content-Type": "application/pdf" } });
        if (!put.ok) throw new Error("The Responses PDF did not store (" + put.status + ").");
        out.pdf = { path: "s3:" + key, size: bytes.length, at: new Date().toISOString() }; delete out.error; delete out.busy; await save();
        // the send step in a run of its own, started now and not waited for
        const job = fetch(`${SB}/functions/v1/booking-form-public`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "send_confirmation", token: link.token, key: await jobKey(link.token) }) }).catch((e2) => console.error("send job", e2));
        try { (globalThis as any).EdgeRuntime?.waitUntil?.(job); } catch (_) { /* best effort */ }
        return j({ ok: true, mail: { sent: false, stage: "built", size: bytes.length, attempts: out.attempts, error: null } });
      } catch (e) { console.error("build responses pdf", e); out.error = String((e as Error)?.message || e).slice(0, 200); delete out.busy; await save(); return j({ ok: true, mail: { sent: false, stage: "build", attempts: out.attempts, error: out.error } }); }
    }
    // stage "send"
    out.sendTries = Number(cm.sendTries || 0) + 1; await save();
    try {
      const c3 = awsClient(); if (!c3) throw new Error("The file store is not connected.");
      const gr = await c3.aws.fetch(s3url(c3, String(cm.pdf.path).replace(/^s3:/, "")), { method: "GET" });
      if (!gr.ok) throw new Error("The stored Responses PDF could not be read (" + gr.status + ").");
      const pdfBytes = new Uint8Array(await gr.arrayBuffer());
      const r = await sendConfirmation(proj, link, f.data || {}, f.ref_no || "", files, 0, false, "send", pdfBytes); out.sent = true; out.live = r.live; out.lvl = 0; out.at = new Date().toISOString(); delete out.error;
    } catch (e) { console.error("send confirmation", e); out.sent = false; out.error = String((e as Error)?.message || e).slice(0, 200); }
    delete out.busy; await save();
    return j({ ok: true, mail: { sent: out.sent === true, stage: "send", attempts: out.attempts, error: out.error || null } });
  }
  /* test_mail (20 Nov 2026, Ayush: "Send a Welcome Letter, OTP, Thank You msg to ayushruia1@gmail.com through that email"):
     the OTP email and/or this form's Thank You (its stored Responses PDF + Cost Sheet), sent from customercare1 ONLY to test_to.
     The job secret only. Nothing on the link or the form is changed. */
  if (b.action === "test_mail") {
    const sec = req.headers.get("x-ads-secret") || "";
    const sr = sec ? await db("job_secrets?select=value&name=eq.ads_daily&limit=1").catch(() => null) : null;
    if (!(sr && sr[0] && sr[0].value === sec)) return j({ error: "Not allowed." }, 403);
    const to = String(b.test_to || "").trim().toLowerCase();
    if (!MAIL_RE.test(to)) return j({ error: "test_to is required" }, 400);
    const out: any = {};
    const preview = b.kind === "preview";
    if (preview) CAPTURE = []; else FORCE_TO = to;
    try {
      if (b.kind === "otp" || b.kind === "all" || preview) { await sendOtpMail(proj, to, "123456"); out.otp = "sent"; }
      if (b.kind === "thankyou" || b.kind === "all" || preview) {
        const rows = link.form_id ? await db(`digital_booking_forms?select=id,ref_no,data,files,confirm_mail&id=eq.${link.form_id}&limit=1`) : null;
        const f = rows && rows[0]; if (!f) return j({ ...out, error: "This link has no submitted form." }, 409);
        if (b.carpet) f.data = { ...(f.data || {}), price: { ...((f.data || {}).price || {}), carpet: clean(String(b.carpet), 20) } };   // test only: a carpet area for this send (nothing is saved)
        const cm: any = f.confirm_mail || {};
        let pdf: Uint8Array | null = null;
        const freshBuild = !!b.fresh;   // 3 Dec 2026: build the Responses sheet again with the current code (the stored one may be from older code)
        if (freshBuild) { const r0: any = await sendConfirmation(proj, link, f.data || {}, f.ref_no || "", Array.isArray(f.files) ? f.files : [], 0, false, "build"); pdf = r0.built as Uint8Array; }
        else if (cm.pdf && cm.pdf.path) { const c3 = awsClient(); const gr = c3 ? await c3.aws.fetch(s3url(c3, String(cm.pdf.path).replace(/^s3:/, "")), { method: "GET" }) : null;
          if (gr && gr.ok) pdf = new Uint8Array(await gr.arrayBuffer()); }
        await sendConfirmation(proj, link, f.data || {}, f.ref_no || "", Array.isArray(f.files) ? f.files : [], pdf ? 0 : 3, false, pdf ? "send" : "all", pdf);
        out.thankyou = pdf ? "sent with the stored Responses PDF" : "sent (link only - no stored PDF)";
      }
    } finally { FORCE_TO = null; if (preview) { out.captured = CAPTURE; CAPTURE = null; } }
    return j({ ok: true, ...out });
  }
  if (b.action === "cost_pdf") {
    if (link.status === "cancelled") return j({ error: NOT_VALID }, 404);
    const bytes = await costBytes(link);
    if (!bytes) return j({ error: "There is no cost sheet on this link." }, 404);
    return new Response(bytes, { status: 200, headers: { ...cors, "Content-Type": costType(link.prefill?.cost_sheet), "Cache-Control": "no-store" } });
  }
  if (b.action === "otp_send") {
    if (link.status !== "open") return j({ error: link.status === "completed" ? "This form has already been submitted." : NOT_VALID }, 409);
    if (!needsOtp(link)) return j({ error: "This link does not use a code." }, 400);
    return await otpSend(link);
  }
  if (b.action === "load") {
    if (link.status === "cancelled") return j({ ok: true, status: "cancelled" });
    if (link.status === "completed") return j({ ok: true, status: "completed", ref_no: link.ref_no || "", submitted: await submittedView(link).catch(() => null) });
    if (!link.opened_at) await db(`digital_booking_links?id=eq.${link.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ opened_at: new Date().toISOString() }) });
    return j({
      ok: true, status: "open", project: link.project, projectInfo: projectInfo(link.project), prefill: publicPrefill(link), cost: costMeta(link), otp_required: needsOtp(link),
      draft: link.draft || null, step: link.draft_step || 0,
      files: (Array.isArray(link.draft_files) ? link.draft_files : []).map(draftFileView),
    });
  }
  if (link.status !== "open") return j({ error: link.status === "completed" ? "This form has already been submitted." : NOT_VALID }, 409);

  if (b.action === "save") {
    const d = b.data;
    if (!d || typeof d !== "object" || Array.isArray(d)) return j({ error: "Nothing to save." }, 400);
    delete d.website;
    if (Array.isArray(d.applicants)) d.applicants = d.applicants.slice(0, MAX_APPLICANTS);
    applyLocked(d, link.prefill);
    d.project = link.project;
    if (JSON.stringify(d).length > MAX_DRAFT_JSON) return j({ error: "Too much text to save." }, 413);
    const step = Math.max(0, Math.min(7, parseInt(String(b.step ?? d.step ?? 0), 10) || 0));
    const patch: any = { draft: d, draft_step: step, draft_saved_at: new Date().toISOString() };
    if (Object.prototype.hasOwnProperty.call(b, "sig")) {
      if (b.sig === null) patch.draft_sig = null;
      else if (typeof b.sig === "string" && b.sig.startsWith("data:image/png;base64,") && b.sig.length < MAX_SIG) patch.draft_sig = b.sig;
    }
    if (Array.isArray(b.files)) patch.draft_files = await reconcileFiles(link, b.files);
    await db(`digital_booking_links?id=eq.${link.id}&status=eq.open`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch) });
    return j({ ok: true, saved_at: patch.draft_saved_at });
  }
  if (b.action === "remove_file") {
    const cur: any[] = Array.isArray(link.draft_files) ? link.draft_files : [];
    const gone = cur.filter((f: any) => f.id === String(b.id)), files = cur.filter((f: any) => f.id !== String(b.id));
    const c = awsClient();
    if (c) for (const f of gone) { try { await c.aws.fetch(s3url(c, String(f.path).replace(/^s3:/, "")), { method: "DELETE" }); } catch (_) { /* best effort */ } }
    await db(`digital_booking_links?id=eq.${link.id}&status=eq.open`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ draft_files: files }) });
    return j({ ok: true });
  }
  return j({ error: "Unknown request." }, 400);
}

// A KYC photo attached on a generated link: kept at once, so it is still there when the customer comes back.
async function handleUpload(form: FormData) {
  const link = await getLink(clean(form.get("token"), 80));
  if (!link || link.status !== "open") return j({ error: NOT_VALID }, 404);
  const file = form.get("file");
  const ai = Number(clean(form.get("applicant"), 2)), kind = clean(form.get("kind"), 10);
  if (!(file instanceof File) || !Number.isInteger(ai) || ai < 0 || ai >= MAX_APPLICANTS || !KINDS.includes(kind)) return j({ error: "That file could not be read." }, 400);
  if (file.size > MAX_FILE) return j({ error: "That file is over 10 MB. Please attach a smaller photo or PDF." }, 400);
  if (!OK_TYPES.test(file.type || "")) return j({ error: "Please attach a photo (JPG, PNG) or a PDF." }, 400);
  const cur: any[] = Array.isArray(link.draft_files) ? link.draft_files : [];
  if (cur.length >= MAX_DRAFT_FILES) return j({ error: "Too many files attached." }, 400);
  if (cur.reduce((s, f) => s + (f.size || 0), 0) + file.size > MAX_TOTAL) return j({ error: "The attached files are too large together. Please attach smaller photos." }, 400);
  const c = awsClient();
  if (!c) return j({ error: "We could not save your file just now. Please try again in a few minutes." }, 500);
  const id = crypto.randomUUID();
  const key = `portal/digital-booking/${link.id}/applicant${ai + 1}_${kind}_${id.slice(0, 8)}.${extOf(file.name)}`;
  const put = await c.aws.fetch(s3url(c, key), { method: "PUT", body: new Uint8Array(await file.arrayBuffer()), headers: { "Content-Type": file.type || "application/octet-stream" } });
  if (!put.ok) return j({ error: "That file did not upload. Please try again." }, 502);
  const rec = { id, applicant: ai, kind, name: safeName(file.name), path: "s3:" + key, size: file.size, at: Date.now() };
  // Read again just before writing, so two quick uploads do not overwrite each other.
  const fresh = await getLink(String(link.token));
  const list = [...(Array.isArray(fresh?.draft_files) ? fresh.draft_files : cur), rec];
  await db(`digital_booking_links?id=eq.${link.id}&status=eq.open`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ draft_files: list }) });
  return j({ ok: true, file: draftFileView(rec) });
}

async function handleSubmit(form: FormData, ip: string, req: Request) {
  let d: any;
  try { d = JSON.parse(String(form.get("data") || "")); } catch (_) { return j({ error: "The form did not arrive complete. Please try again." }, 400); }
  if (clean(d.website)) return j({ ok: true, ref_no: "RECEIVED" });            // honeypot: bots only

  // A generated link: its project, Sales' locked answers and the files already kept all come from the link, not the page.
  const tok = clean(form.get("token"), 80);
  let link: any = null;
  if (tok) {
    link = await getLink(tok);
    if (!link) return j({ error: NOT_VALID }, 404);
    if (link.status === "completed") return j({ ok: true, ref_no: link.ref_no || "RECEIVED", already: true });
    if (link.status !== "open") return j({ error: NOT_VALID }, 409);
    d.project = link.project;
    applyLocked(d, link.prefill);
  }
  const proj = PROJECTS[clean(d.project, 30)];
  if (!proj) return j({ error: "This booking link is not valid." }, 400);

  // ---- answers
  const apps = Array.isArray(d.applicants) ? d.applicants.slice(0, MAX_APPLICANTS) : [];
  if (!apps.length) return j({ error: "Please add at least one applicant." }, 400);
  const problems: string[] = [];
  // 19 Nov 2026: the stricter checks (Aadhaar number, date of birth, passport for a foreign national, payment proof) apply to links made by the new
  // Generate Form (prefill.version 2), so a customer already half-way through an older link is not stopped by questions their page never asked.
  const v2 = !!(link && Number(link.prefill?.version) >= 2);
  const seenPan: Record<string, number> = {}, seenAad: Record<string, number> = {};
  apps.forEach((a: any, i: number) => {
    const who = i ? `Applicant ${i + 1}` : "First applicant";
    if (!clean(a.full_name)) problems.push(`${who}: name is missing`);
    const ind = !clean(a.nationality) || /^india$/i.test(clean(a.nationality));
    // 19 Nov 2026: the Aadhaar number is compulsory for an Indian national; the first applicant's date of birth too
    if (v2 && ind && !clean(a.aadhaar, 14).replace(/\s/g, "")) problems.push(`${who}: Aadhaar number is missing`);
    if (v2 && i === 0 && !clean(a.dob, 12)) problems.push(`${who}: date of birth is missing`);
    // 3 Dec 2026: a date of birth cannot be in the future (one day of slack for time zones)
    if (clean(a.dob, 12) && clean(a.dob, 12) > new Date(Date.now() + 86400000).toISOString().slice(0, 10)) problems.push(`${who}: date of birth cannot be in the future`);
    if (v2 && !ind && !clean(a.passport, 30)) problems.push(`${who}: passport number is missing`);
    if (v2 && !clean(a.pan, 10)) problems.push(`${who}: PAN number is missing`);   // 19 Nov 2026: PAN is compulsory for everybody
    const pan = clean(a.pan, 10).toUpperCase(), aad = clean(a.aadhaar, 14).replace(/\s/g, "");
    if (pan && !PAN.test(pan)) problems.push(`${who}: PAN should look like ABCDE1234F`);
    if (aad && !AADHAAR.test(aad)) problems.push(`${who}: Aadhaar number should be 12 digits`);
    // Each applicant is a different person: the same PAN or Aadhaar twice is a mistake.
    if (pan && seenPan[pan] != null) problems.push(`${who}: same PAN as applicant ${seenPan[pan] + 1}`); else if (pan) seenPan[pan] = i;
    if (aad && seenAad[aad] != null) problems.push(`${who}: same Aadhaar as applicant ${seenAad[aad] + 1}`); else if (aad) seenAad[aad] = i;
  });
  const c = d.contact || {};
  if (!/^[0-9+\-\s]{8,18}$/.test(clean(c.mobile, 20))) problems.push("Mobile number is missing or incomplete");
  if (!EMAIL.test(clean(c.email, 200))) problems.push("Email address is missing or incomplete");
  if (!d.terms_accepted) problems.push("Please read and accept the terms");

  // ---- files: kept earlier (generated link) or sent now as f_<applicant>_<pan|aadhaar>_<n>, sig_<applicant>
  const listed = form.get("files") ? safeJson(form.get("files"), null) : link?.draft_files;
  const kept: any[] = link ? await reconcileFiles(link, listed) : [];
  const files: { applicant: number; kind: string; file: File }[] = [];
  let total = kept.reduce((s, f) => s + (f.size || 0), 0);
  for (const [k, v] of form.entries()) {
    if (!(v instanceof File)) continue;
    const m = /^f_(\d)_(pan|aadhaar|passport|photo|payment)_\d+$/.exec(k) || /^sig_(\d)$/.exec(k);
    if (!m) continue;
    const ai = Number(m[1]); if (ai >= apps.length) continue;
    if (k.startsWith("sig_")) continue;   // a signature is no longer kept
    const kind = m[2];
    if (v.size > MAX_FILE) return j({ error: `A file for applicant ${ai + 1} is larger than 10 MB. Please attach a smaller photo or PDF.` }, 400);
    if (kind !== "signature" && !OK_TYPES.test(v.type || "")) return j({ error: `Please attach documents as a photo (JPG, PNG) or PDF.` }, 400);
    if (kind === "signature" && v.type !== "image/png") continue;
    total += v.size; files.push({ applicant: ai, kind, file: v });
  }
  if (total > MAX_TOTAL) return j({ error: "The attached files are too large together (over 45 MB). Please attach smaller photos." }, 400);
  const has = (ai: number, kind: string) => files.some((f) => f.applicant === ai && f.kind === kind) || kept.some((f) => f.applicant === ai && f.kind === kind);
  apps.forEach((a: any, i: number) => {
    const who = i ? `Applicant ${i + 1}` : "First applicant";
    // 13 Nov 2026: no signature is asked for or kept any more.
    const indian = !clean(a.nationality) || /^india$/i.test(clean(a.nationality));
    if ((indian || v2) && !has(i, "pan")) problems.push(`${who}: please attach the PAN card`);
    if (indian && !has(i, "aadhaar")) problems.push(`${who}: please attach the Aadhaar card`);
    if (v2 && !indian && !has(i, "passport")) problems.push(`${who}: please attach the passport`);   // 19 Nov 2026: for a foreign national the passport takes the Aadhaar's place
  });
  if (v2 && !has(0, "payment")) problems.push("Please attach the proof of the booking amount payment");
  if (problems.length) return j({ error: "Please check: " + problems.join("; ") + ".", problems }, 400);
  // A link made with a cost sheet is submitted only with the 6-digit code emailed to the customer (13 Nov 2026).
  if (link && needsOtp(link)) { const bad = await otpCheck(link, clean(c.email, 200).toLowerCase(), clean(form.get("otp"), 12)); if (bad) return bad; }

  try {
    // ---- at most 5 an hour from one address
    const since = new Date(Date.now() - 3600_000).toISOString();
    const recent = await db(`digital_booking_forms?select=id&ip=eq.${encodeURIComponent(ip)}&submitted_at=gte.${since}`);
    if ((recent || []).length >= 5) return j({ error: "Too many forms from this connection in the last hour. Please try again later or call us." }, 429);

    const id = crypto.randomUUID();
    const ref = await db("rpc/digital_booking_next_ref", { method: "POST", body: JSON.stringify({ p_project: clean(d.project, 30), p_code: proj.code }) });

    // ---- files to S3
    const s3 = awsClient();
    if (!s3) return j({ error: "We could not save your files just now. Please try again in a few minutes." }, 500);
    const saved: any[] = kept.map((f) => ({ applicant: f.applicant + 1, kind: f.kind, path: f.path, name: f.name }));
    let n = saved.length;
    for (const f of files) {
      const ext = f.kind === "signature" ? "png" : extOf(f.file.name);
      const key = `portal/digital-booking/${id}/applicant${f.applicant + 1}_${f.kind}_${++n}.${ext}`;
      const put = await s3.aws.fetch(s3url(s3, key), { method: "PUT", body: new Uint8Array(await f.file.arrayBuffer()), headers: { "Content-Type": f.file.type || "application/octet-stream" } });
      if (!put.ok) return j({ error: "One of your files did not upload. Please try again." }, 502);
      saved.push({ applicant: f.applicant + 1, kind: f.kind, path: "s3:" + key, name: f.kind === "signature" ? "signature.png" : safeName(f.file.name) });
    }

    // ---- the row. Everything the customer typed is kept as given (trimmed), nothing is derived.
    delete d.website;
    await db("digital_booking_forms", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({
      id, ref_no: ref, project: clean(d.project, 30), applicants: apps.length,
      first_name: clean(apps[0].full_name, 200), mobile: clean(c.mobile, 20), email: clean(c.email, 200).toLowerCase(),
      data: d, files: saved, terms_version: proj.terms, ip, user_agent: clean(req.headers.get("user-agent") || "", 300),
      link_id: link ? link.id : null,
    }) });
    if (link) {
      // The link is used up; the answers now live in the form row, so the draft copies are cleared.
      await db(`digital_booking_links?id=eq.${link.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({
        status: "completed", completed_at: new Date().toISOString(), form_id: id, ref_no: ref, draft: null, draft_sig: null, draft_files: [],
      }) });
    }
    let mail: any = null;
    /* 19 Nov 2026: the thank-you email (with the form PDF and the documents) is built in a SEPARATE run of this function, started here and not waited for.
       Building it inside this request ran past Supabase's CPU limit ("CPU Time exceeded", error 546) - the booking was saved but the customer saw an error
       and no email went. Now the customer gets their Thank You at once, and the email follows a few seconds later (confirm_mail records how it went). */
    if (link && needsOtp(link)) {
      mail = { queued: true, at: new Date().toISOString() };
      const job = fetch(`${SB}/functions/v1/booking-form-public`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_confirmation", token: link.token, key: await jobKey(link.token) }) }).catch((e) => console.error("confirmation job", e));
      try { (globalThis as any).EdgeRuntime?.waitUntil?.(job); } catch (_) { /* best effort */ }
    }
    return j({ ok: true, ref_no: ref, email: mail ? clean(c.email, 200).toLowerCase() : "" });
  } catch (e) {
    console.error(e);
    return j({ error: "We could not save your form just now. Nothing was lost on your phone - please press Submit again in a minute." }, 500);
  }
}
function safeJson(v: unknown, fallback: unknown) { try { return JSON.parse(String(v)); } catch (_) { return fallback; } }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  try {
    if ((req.headers.get("content-type") || "").includes("application/json")) return await handleJson(req);
    let form: FormData;
    try { form = await req.formData(); } catch (_) { return j({ error: "The form did not arrive complete. Please try again." }, 400); }
    if (clean(form.get("action"), 20) === "staff_cost_upload") return await handleCostUpload(form, req);
    if (clean(form.get("action"), 20) === "upload") return await handleUpload(form);
    return await handleSubmit(form, ip, req);
  } catch (e) {
    console.error(e);
    return j({ error: "Something went wrong on our side. Please try again in a minute." }, 500);
  }
});
