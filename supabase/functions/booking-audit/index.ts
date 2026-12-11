/* Reads every file attached to a Booking Form instance and fills the Booking Form Check List.

   Modes: {work:true} the cron takes the next booking off acc.booking_audits and stores the result;
   {case_id, store} reads one now; {case_id, probe} reports the attachment sizes only.

   WHO DOES WHAT.
     Gemini READS - it sees scans and photographs of cards and reports what is printed, plus an
       explicit "not found". Told never to calculate and never to compare (see prompts.ts).
     ChatGPT JUDGES - whether two names mean the same person, whether two documents describe the
       same flat, whether a page was meant to be signed, whether a parking row is the kind that was
       ticked. It never sees the files, only what Gemini read.
     CODE DECIDES anything with a right answer: every sum, the base rate against the approved list,
       whether two names are the same string, and the formats - ten digits beginning 6-9, an email
       that is an email, five letters four digits a letter, and the PAN on the form against the PAN
       on the card. Asked "is this a valid mobile number", a model says yes to nine digits often
       enough to matter. Code also overrides both models on the cost sheet: four times during this
       build a model stated with confidence that a correct sheet was wrong.

   NOTHING IS REPORTED AS "UNKNOWN". A check that could not be settled is not a pass, and on a sheet
   of OKs anything other than NOT OK is read as one. So a doubt costs a NOT OK and the reason says
   what was missing.

   Every guard in here was put there by a wrong answer that looked plausible - a correct cost
   sheet declared wrong four separate ways, a good file failed on a relative's ID card, a reading
   that came back completely empty and stored as done. Each one is explained beside the code that
   prevents it; do not simplify those away.

   ADDING A FIELD TO THE PROMPT IS NOT FREE. Three were added at once - the allottees' particulars,
   the areas and the payment schedule - and the reader stopped filling the shape in and handed it
   back empty, twice, on a file it had read correctly an hour before. Add them ONE AT A TIME and
   read a real booking after each. The three form fields added since are plain top-level entries of
   the ordinary shape, not more keys nested inside allottees, which is what broke it.

   Files go to Gemini through its Files API, not inline base64: inlining a 10MB scan cost about four
   copies of it in memory and the worker was killed before reading anything.

   Nothing is approved here. The output is a filled check list for a person to read. */
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import { PROMPT, CHECK_SYSTEM, canonicalProject, PROJECT_PLACE,
         PROJECT_BASE_RATE, rateKeyFor } from "./prompts.ts";
import { crmFetch } from "../_shared/crm-key.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-audit-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o, null, 2), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const SB  = Deno.env.get("SUPABASE_URL")!;
const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const H   = { apikey: SRV, Authorization: "Bearer " + SRV, "Content-Type": "application/json" };
const HA  = { ...H, "Accept-Profile": "acc" };
const HC  = { ...H, "Content-Profile": "acc" };
const GKEY = Deno.env.get("GEMINI_API_KEY") || Deno.env.get("GEMINI_KEY") || "";
const DEFAULT_MODEL = Deno.env.get("BOOKING_AUDIT_MODEL") || "gemini-pro-latest";
// CHATGPT_API_KEY is the name this project's secret carries; the conventional name is a fallback.
const OKEY = Deno.env.get("CHATGPT_API_KEY") || Deno.env.get("OPENAI_API_KEY") || "";
const OURL = Deno.env.get("OPENAI_BASE_URL") || "https://api.openai.com/v1";
const OMODEL = Deno.env.get("BOOKING_CHECK_MODEL") || Deno.env.get("CHATGPT_QA_MODEL") || "gpt-4.1";
// Realty Bucket, the CRM this business already runs leads through. No key, no login - the same
// unauthenticated GET the lost-call feed already uses (see crm-snapshot-qa / transcription-sync).
const CRM_LOOKUP_URL = Deno.env.get("REALTY_BUCKET_LOOKUP") || "https://www.realtybucket.com/report/lead_booking_detailedresponse";

const valuePaths = (v: unknown) =>
  String(v ?? "").split(/[|,;]/).map((x) => x.trim()).filter((x) => x.startsWith("s3:"));
const fileName = (p: string) => p.split("/").pop()!.replace(/^\d+_[a-z0-9]+_/i, "");
function mimeOf(name: string) {
  const e = (name.split(".").pop() || "").toLowerCase();
  if (e === "pdf") return "application/pdf";
  if (e === "png") return "image/png";
  if (e === "webp") return "image/webp";
  if (e === "gif") return "image/gif";
  if (e === "jpg" || e === "jpeg") return "image/jpeg";
  return "";
}
const normLabel = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const num = (x: unknown) => (typeof x === "number" && isFinite(x) ? x : null);
// The same for an area the reader returns as text ("650.0", "650 sq ft") - num() alone dropped those
// and booking 39's built-up area was stored blank (6 Nov 2026).
const numText = (x: unknown) => { const v0 = num(x); if (v0 !== null) return v0;
  const v = Number(String(x ?? "").replace(/[^0-9.]/g, "")); return String(x ?? "").trim() && isFinite(v) && v > 0 ? v : null; };
const money = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
// Commercial rounding, half UP. Math.round does this for positives; do not "fix" it to banker's.
const r0 = (n: number) => Math.round(n);
const isCharge = (it: any) => String(it?.kind || "CHARGE").toUpperCase() === "CHARGE";
// A PAN never leaves here in full: only whether it matched, and its last four.
const mask = (s: unknown) => {
  const t = String(s ?? "").replace(/\s+/g, "");
  return t.length > 4 ? ("•".repeat(Math.max(0, t.length - 4)) + t.slice(-4)) : (t || null);
};

/* ---- the checks with a right answer -------------------------------------------------------- */

const PAN_RE   = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const normPan  = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/* An Indian mobile is ten digits beginning 6, 7, 8 or 9. People write it with +91, with a leading
   0, with spaces and dashes; all of that is stripped before judging, and none of it is a fault. */
function tidyMobile(raw: unknown) {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  else if (d.length === 13 && d.startsWith("091")) d = d.slice(3);
  return d;
}
function checkMobiles(list: unknown[]) {
  const seen = list.map((m) => ({ printed: String(m ?? ""), digits: tidyMobile(m) }))
                   .filter((m) => m.printed.trim());
  if (!seen.length) return { verdict: "Not Ok", reason: "No mobile number appears anywhere in the file.", numbers: [] };
  const good = seen.filter((m) => /^[6-9]\d{9}$/.test(m.digits));
  const bad  = seen.filter((m) => !/^[6-9]\d{9}$/.test(m.digits));
  const numbers = seen.map((m) => ({ printed: m.printed, valid: /^[6-9]\d{9}$/.test(m.digits) }));
  if (!good.length) {
    return { verdict: "Not Ok", numbers,
      reason: `Not a valid mobile number: ${bad.map((m) => m.printed).join(", ")}`
        + ` (needs ten digits starting 6-9).` };
  }
  if (bad.length) {
    return { verdict: "Ok", numbers,
      reason: `${good[0].digits} is valid; also in the file and not a mobile number: `
        + bad.map((m) => m.printed).join(", ") + "." };
  }
  return { verdict: "Ok", numbers, reason: `${good[0].digits} - ten digits, valid.` };
}
function checkEmails(list: unknown[]) {
  const seen = list.map((e) => String(e ?? "").trim()).filter(Boolean);
  if (!seen.length) return { verdict: "Not Ok", reason: "No email address appears anywhere in the file.", addresses: [] };
  const addresses = seen.map((e) => ({ printed: e, valid: EMAIL_RE.test(e) }));
  const good = addresses.filter((e) => e.valid), bad = addresses.filter((e) => !e.valid);
  if (!good.length) {
    return { verdict: "Not Ok", addresses,
      reason: `Not a usable email address: ${bad.map((e) => e.printed).join(", ")}.` };
  }
  if (bad.length) {
    return { verdict: "Ok", addresses,
      reason: `${good[0].printed} is valid; malformed as well: ${bad.map((e) => e.printed).join(", ")}.` };
  }
  return { verdict: "Ok", addresses, reason: `${good[0].printed} - well formed.` };
}

/* THE CHECK LIST'S "Booked in CRM" LINE, filled from Realty Bucket instead of left saying
   "awaiting the CRM API" forever.

   Realty Bucket's own lookup takes whichever of name/email/mobile you give it and matches
   loosely - a bare name returns every lead that happens to share it (asking for "Saptarshi" once
   turned up somebody else's 2017 enquiry alongside the actual customer), and email is usually
   blank on their side even when a mobile number is on file. So MOBILE IS TRIED FIRST, and only
   the properly-formatted ones this file already validated for the Mobile Number check - not the
   raw scan of whatever the form printed, which occasionally includes a landline or a second
   person's number that finds nothing or (worse) finds somebody else's lead. Email is tried next,
   then a bare name only as a last resort, since name is the one most likely to return the wrong
   person.

   GIVING MORE THAN ONE FIELD AT ONCE IS NOT SAFER, IT IS STRICTER - the API ANDs them together
   against whatever it actually has on file, and a lead stored as just "Saptarshi" with no surname
   matches nothing once mobile is paired with the full name from the booking form. So these are
   tried ONE FIELD AT A TIME, never combined.

   MORE THAN ONE ROW CAN COME BACK for a single field - a returning lead, a common first name - and
   nothing here guesses among them. Where this booking's own date is known, the row whose
   booked_on sits closest to it is taken; otherwise, or if that still leaves more than one row
   equally close, it is reported as ambiguous rather than picked at random. */
// A SLOW OR HUNG VENDOR MUST NEVER COST THE WHOLE READING. Gemini and ChatGPT already spend most
// of this function's time budget; a CRM call with no timeout of its own that stalls even once
// risks the platform's own request limit and losing everything - the cost sheet, the KYC, the
// Aadhaar - not just this one line. Each try therefore gets a short clock of its own and is
// abandoned, not waited out, if Realty Bucket does not answer in time.
/* BOTH NAMES ON THE FORM, ANY CASE, NEAR SPELLINGS (8 Dec 2026: "booking form a 2to name thake then 2to nam diye
   CRM theke khuje Lead Id tule anbe"). What a dry run over 37 forms with no Lead ID showed:
   - Realty Bucket's name search is CASE-SENSITIVE: "SABITA GHOSH" as printed on the form finds nothing where the
     CRM holds "Sabita Ghosh". Each name is now asked as printed, in Title Case, lower and upper case.
   - The lead is often in the CO-APPLICANT's name (Sabita Ghosh's booking is Gaurav Kumar Ghosh's lead), so the
     co-applicants the form names are tried too, after the applicant.
   - The CRM spelling is often a letter out ("Gourav" on the form, "Gaurav" in the CRM; "Uddipta"/"Uddipto"). When
     no row carries the same name, the surname is searched and a row whose name is within TWO letters (titles like
     Mr./Mrs./Dr. ignored) is taken.
   A name row is taken only when its booked_on is near this booking (180 days for the same name, 120 for a near
   spelling; within the last year when the form's date was not read), and two equally near rows are reported as
   ambiguous, never guessed between. Mobile and email still go first, exactly as before. 23 of the 37 found a lead. */
const CRM_TITLES = /^\s*(MRS|MR|MS|MISS|DR|SMT|SHRI|SRI)\b\.?\s*/;
const crmNorm = (s: unknown) => String(s ?? "").toUpperCase().replace(CRM_TITLES, "").replace(/[^A-Z]/g, "");
const crmTitleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
async function crmByName(name: string, deadline: number): Promise<any[]> {
  const seen = new Set<string>(), out: any[] = [];
  for (const v of [...new Set([name, crmTitleCase(name), name.toLowerCase(), name.toUpperCase()])]) {
    if (Date.now() > deadline) break;
    try {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 6000);
      let r: Response;
      try {
        r = await crmFetch(`${CRM_LOOKUP_URL}?name=${encodeURIComponent(v)}`, { headers: { Accept: "application/json" }, signal: ctrl.signal });
      } finally { clearTimeout(to); }
      if (!r.ok) continue;
      const body = await r.json().catch(() => null);
      if (!Array.isArray(body)) continue;
      for (const row of body) { const k = String(row?.lead_id ?? ""); if (k && !seen.has(k)) { seen.add(k); out.push(row); } }
    } catch (_e) { continue; }
  }
  return out;
}
function crmPickByDate(rows: any[], target: number, maxDays: number) {
  const DAY = 864e5;
  let c = rows.map((row: any) => ({ row, t: new Date(row?.booked_on).getTime() })).filter((x: any) => isFinite(x.t))
    .map((x: any) => ({ row: x.row, d: Math.abs(x.t - target), age: Date.now() - x.t }));
  if (isFinite(target)) c = c.filter((x: any) => x.d <= maxDays * DAY).sort((a: any, b: any) => a.d - b.d);
  else c = c.filter((x: any) => x.age <= 365 * DAY).sort((a: any, b: any) => a.age - b.age);
  if (!c.length) return null;
  if (c.length > 1 && (!isFinite(target) || c[1].d === c[0].d)) return { ambiguous: true, candidates: c.length };
  return { row: c[0].row, candidates: c.length };
}
/* ONE NAME OF SEVERAL IS ENOUGH (8 Dec 2026, Nirmal Ghosh's booking: "1ta millei seta niye nebe"). The CRM often
   holds a lead as two people, "Pooja ghosh/ Sikha Ghosh", while the form prints "SHIKHA GHOSH". So the CRM's
   lead_name is split on / & , and "and", and each part is compared with the form's name on its own: the same
   name, or one within a letter or two (two for a name of 8+ letters, one for a shorter one). */
const crmParts = (leadName: unknown) => [crmNorm(leadName),
  ...String(leadName ?? "").split(/\s*(?:\/|&|,|\band\b)\s*/i).map(crmNorm)].filter((p) => p.length >= 4);
const crmSameName = (leadName: unknown, want: string) =>
  crmParts(leadName).some((g, i) => g === want || (i === 0 && g.includes(want)));
const crmNearName = (leadName: unknown, want: string) =>
  want.length >= 6 && crmParts(leadName).some((g) => g.length >= 6 && editDistance(g, want) <= (Math.min(g.length, want.length) >= 8 ? 2 : 1));
async function crmLeadByNames(names: string[], target: number) {
  const deadline = Date.now() + 18000;
  let amb: any = null;
  for (const nm of names) {                       // 1. the same name, as the CRM spells it in any case
    if (Date.now() > deadline) break;
    const want = crmNorm(nm);
    const rows = (await crmByName(nm, deadline)).filter((r: any) => crmSameName(r?.lead_name, want));
    const p = rows.length ? crmPickByDate(rows, target, 180) : null;
    if (p && !(p as any).ambiguous) return { ...(p as any).row, matched_by: `name ${nm}`, ambiguous: false, candidates: rows.length };
    if (p && !amb) amb = { ambiguous: true, matched_by: `name ${nm}`, candidates: (p as any).candidates };
  }
  for (const nm of names) {                       // 2. a near spelling, found through the surname
    if (Date.now() > deadline) break;
    const parts = nm.trim().split(/\s+/), sur = parts[parts.length - 1], want = crmNorm(nm);
    if (parts.length < 2 || crmNorm(sur).length < 3 || want.length < 6) continue;
    const rows = (await crmByName(sur, deadline)).filter((r: any) => crmNearName(r?.lead_name, want));
    const p = rows.length ? crmPickByDate(rows, target, 120) : null;
    if (p && !(p as any).ambiguous) return { ...(p as any).row, matched_by: `name ${nm} (CRM spells it "${String((p as any).row?.lead_name || "").trim()}")`, ambiguous: false, candidates: rows.length };
    if (p && !amb) amb = { ambiguous: true, matched_by: `name ${nm} (near spelling)`, candidates: (p as any).candidates };
  }
  return amb;
}
async function crmLeadLookup(mobiles: string[], email: string, name: string, bookingDateIso: string | null, coNames: string[] = []) {
  const tries: Array<{ label: string; qs: string }> = [];
  for (const m of mobiles) tries.push({ label: `mobile ${m}`, qs: `mobile=${encodeURIComponent(m)}` });
  if (email) tries.push({ label: `email ${email}`, qs: `email=${encodeURIComponent(email)}` });
  // the applicant (a form may print two names as "A / B" or "A & B"), then every co-applicant
  const names = [...new Set([...String(name || "").split(/\s*(?:\/|&|,|\bAND\b)\s*/i), ...coNames.map((c) => String(c ?? ""))]
    .map((s) => s.trim()).filter((s) => s && s.toUpperCase() !== "NIL" && crmNorm(s).length >= 4))];
  if (!tries.length && !names.length) return null;

  const target = bookingDateIso ? new Date(bookingDateIso).getTime() : NaN;
  for (const t of tries) {
    let rows: any[] = [];
    try {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 6000);
      let r: Response;
      try {
        r = await crmFetch(`${CRM_LOOKUP_URL}?${t.qs}`, { headers: { Accept: "application/json" }, signal: ctrl.signal });
      } finally { clearTimeout(to); }
      if (!r.ok) continue;
      const body = await r.json().catch(() => null);
      if (!Array.isArray(body) || !body.length) continue;
      rows = body;
    } catch (_e) { continue; }

    if (rows.length === 1) return { ...rows[0], matched_by: t.label, ambiguous: false, candidates: 1 };
    if (isFinite(target)) {
      const dated = rows.map((row: any) => ({ row, d: Math.abs(new Date(row?.booked_on).getTime() - target) }))
        .filter((x: any) => isFinite(x.d))
        .sort((a: any, b: any) => a.d - b.d);
      if (dated.length) {
        const tie = dated.length > 1 && dated[1].d === dated[0].d;
        return { ...dated[0].row, matched_by: t.label, ambiguous: tie, candidates: rows.length };
      }
    }
    // Several rows and no booking date to break the tie with - a guess here is exactly the kind
    // of plausible wrong answer this file goes out of its way elsewhere not to give.
    return { ambiguous: true, matched_by: t.label, candidates: rows.length };
  }
  return names.length ? await crmLeadByNames(names, target) : null;
}

/* The PAN printed on the booking form must be a real PAN, and where the file also carries a PAN
   card it must be the same number. A file with no PAN card at all is not a failure of THIS line -
   Aadhaar alone satisfies KYC - but it is said plainly rather than passed over. */
function checkPan(formPan: unknown, ids: any[]) {
  const form = normPan(formPan);
  const cards = ids.filter((d) => String(d?.doc_type || "").toUpperCase() === "PAN")
                   .map((d) => ({ name: d?.name_on_card ?? null, num: normPan(d?.id_number) }))
                   .filter((c) => c.num);
  if (!form || form === "NIL") {
    return { verdict: "Not Ok", reason: "The booking form does not state a PAN.", form_pan: null, cards: cards.length };
  }
  if (!PAN_RE.test(form)) {
    return { verdict: "Not Ok", form_pan: mask(form), cards: cards.length,
      reason: `${form} is not a valid PAN - it must be five letters, four digits and a letter.` };
  }
  if (!cards.length) {
    return { verdict: "Ok", form_pan: mask(form), cards: 0,
      reason: `${form} is a valid PAN; no PAN card in the file to check it against.` };
  }
  const hit = cards.find((c) => c.num === form);
  if (hit) {
    return { verdict: "Ok", form_pan: mask(form), cards: cards.length,
      reason: `${form} on the booking form matches the PAN card`
        + (hit.name ? ` of ${hit.name}` : "") + `, character for character.` };
  }
  return { verdict: "Not Ok", form_pan: mask(form), cards: cards.length,
    reason: `${form} on the booking form is on none of the ${cards.length} PAN card(s) in the file`
      + ` (${cards.map((c) => mask(c.num)).join(", ")}).` };
}

/* A NAME THAT IS NEARLY RIGHT IS WRONG.

   Arup Bhawal's own Aadhaar reads "Arup Bhowal" - one letter out. It would have been easy to call
   that the same person and move on, and for a while it did: the reader matched loosely and quietly
   printed the number. That is the wrong way round. The name on the card and the name on the
   booking form both end up on a deed, and a deed that says Bhowal where the register says Bhawal
   is a defect somebody has to sort out - later, and at more cost, if nobody says so now.

   So MATCHING IS STRICT: the same letters, ignoring only case, spacing and punctuation. The near
   miss is not waved through, it is REPORTED - a card whose name is within a letter or two of the
   applicant's is plainly meant to be theirs, and its being spelt differently is exactly the
   finding worth making. Further away than that and it is simply somebody else's card, which a
   booking file carries all the time and which is nobody's fault.

   Both rules use the same measurement and draw opposite conclusions from it:
     the same letters      -> the applicant's card
     a letter or two out   -> the applicant's card, MISSPELT: say so, and fail KYC
     further out           -> another person's card, of no concern here */
const normName = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z]/g, "");
function editDistance(x: string, y: string) {
  const row = new Array(y.length + 1);
  for (let i = 0; i <= y.length; i++) row[i] = i;
  for (let i = 1; i <= x.length; i++) {
    let diag = row[0]; row[0] = i;
    for (let k = 1; k <= y.length; k++) {
      const above = row[k];
      row[k] = Math.min(row[k] + 1, row[k - 1] + 1, diag + (x[i - 1] === y[k - 1] ? 0 : 1));
      diag = above;
    }
  }
  return row[y.length];
}
/* The same person, spelt the same way. A card printed with the name run together or with a title
   in front of it still contains the same letters; a CHANGED letter never does. */
function sameName(a1: unknown, b1: unknown) {
  const x = normName(a1), y = normName(b1);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
}
/* NEARLY the applicant: the same name, spelt differently. This is the applicant's own card with a
   letter wrong on it, not somebody else's - KAKANSAHA is nine letters away from ARUPBHAWAL, and
   ANILBHAWAL, the father, is three. Two is close enough to be the same person and far enough from
   anybody else in a booking file. */
function nearName(a1: unknown, b1: unknown) {
  const x = normName(a1), y = normName(b1);
  if (x.length < 6 || y.length < 6) return false;
  if (sameName(x, y)) return false;
  return editDistance(x, y) <= 2;
}
/* Every card in the file whose name is nearly, but not exactly, the applicant's. Each one is a
   finding: which document, how it is spelt there, and what the booking form says. */
function nameFaultsOn(formName: unknown, ids: any[]) {
  const form = normName(formName);
  if (form.length < 6) return [];
  const out: string[] = [];
  for (const d of ids) {
    if (!nearName(d?.name_on_card, formName)) continue;
    out.push("The " + String(d?.doc_type || "ID").toUpperCase() + " card"
      + (d?.found_in ? " (" + d.found_in + ")" : "")
      + " is in the name \"" + String(d?.name_on_card || "").trim()
      + "\", but the booking form says \"" + String(formName || "").trim()
      + "\". Those are not the same spelling, and the deed will carry one of them, so it has to "
      + "be put right before the papers are drawn.");
  }
  return out;
}

/* ---- cost sheet arithmetic ------------------------------------------------------------------ */

const KEYS = ["customer_name","customer_dob","customer_pan","booking_date","booking_agent",
              "project_name","block","flat","floor","bhk","area_sqft","base_rate","plc","flc",
              "covered_parking","discount","discount_approved_by","payment_plan","source",
              "lead_id_on_form",
              // the agreement's own three: which of S/O, D/O, W/O, C/O is ticked, whose name is
              // against it, and Salaried or Business
              "relation_type","relation_name","occupation"];

function istToday() {
  const d = new Date(Date.now() + 5.5 * 3600 * 1000);
  return `${String(d.getUTCDate()).padStart(2,"0")}/${String(d.getUTCMonth()+1).padStart(2,"0")}/${d.getUTCFullYear()}`;
}

async function rpc(fn: string, args: Record<string, unknown>) {
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, { method: "POST", headers: HC, body: JSON.stringify(args) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${fn} ${r.status} ${t.slice(0,200)}`);
  try { return JSON.parse(t); } catch (_) { return t; }
}

async function geminiUpload(bytes: Uint8Array, mime: string, name: string) {
  const start = await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files", {
    method: "POST",
    headers: { "x-goog-api-key": GKEY, "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(bytes.byteLength),
      "X-Goog-Upload-Header-Content-Type": mime, "Content-Type": "application/json" },
    body: JSON.stringify({ file: { display_name: name } }) });
  if (!start.ok) throw new Error(`upload start ${start.status}: ${(await start.text()).slice(0,200)}`);
  const url = start.headers.get("x-goog-upload-url");
  if (!url) throw new Error("no upload url returned");
  const put = await fetch(url, { method: "POST",
    headers: { "Content-Length": String(bytes.byteLength), "X-Goog-Upload-Offset": "0",
               "X-Goog-Upload-Command": "upload, finalize" }, body: bytes });
  if (!put.ok) throw new Error(`upload ${put.status}: ${(await put.text()).slice(0,200)}`);
  const info = await put.json().catch(() => ({}));
  const uri = info?.file?.uri, fname = info?.file?.name;
  if (!uri) throw new Error("no file uri returned");
  let state = info?.file?.state || "PROCESSING";
  for (let i = 0; i < 20 && state === "PROCESSING"; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const st = await fetch(`https://generativelanguage.googleapis.com/v1beta/${fname}`,
      { headers: { "x-goog-api-key": GKEY } });
    state = (await st.json().catch(() => ({})))?.state || state;
  }
  if (state !== "ACTIVE") throw new Error(`file never became readable (state ${state})`);
  return { uri, mime };
}

/* One sheet against itself: each subtotal against the charges it covers, then the grand total
   against every charge on the sheet. claimedByOther holds the grand totals printed for the OTHER
   basis - a two-column sheet prints one grand total, it lands on both entries when read as two,
   and the column it does not belong to then appears short by exactly the GST. Not a discrepancy.

   A SUBTOTAL DOES NOT ALWAYS COVER "EVERYTHING SINCE THE LAST ONE", which is all this used to
   allow, and Arup Bhawal's perfectly correct sheet was failed three times over for it. That sheet
   runs Unit Charges Details, then Parking Details closing with its own TOTAL of 5,00,000, then
   TOTAL FLAT VALUE of 62,95,000 covering both. Read the old way, the parking's TOTAL was compared
   against unit-plus-parking and came out 57,95,000 short; TOTAL FLAT VALUE was compared against
   nothing at all, because the row above it was a subtotal; and the grand total, taken as the sum
   of the subtotals, counted the parking twice and came out 5,25,000 over.

   So a subtotal is now allowed to be any of the shapes a cost sheet actually uses, and the check
   says WHICH one it turned out to be, so a person reading the sheet can see what was compared:

     the charges since the previous subtotal   an ordinary section total
     every charge above it                     a section total that has a smaller one nested in it
     the car parking charges                   a Parking Details total
     the subtotals above it                    a total of totals, where nothing was itemised

   The grand total is checked against every CHARGE row on the sheet rather than against the
   subtotals. On a correct sheet those come to the same figure whatever the layout, and charges
   cannot be double-counted the way nested subtotals can. */
function checkSheet(sheet: any, claimedByOther?: Set<number>) {
  const items: any[] = Array.isArray(sheet?.line_items) ? sheet.line_items : [];
  const out: any[] = [];
  let sinceSub = 0, above = 0, parkAbove = 0, subsAbove = 0, charges = 0;
  let subCount = 0;
  // A sheet read as totals only has nothing for a subtotal to be added up against. That is not a
  // discrepancy, so those checks are left undecided rather than failed.
  const itemised = items.some((it: any) => isCharge(it) && num(it?.amount) !== null);
  for (const it of items) {
    const amt = num(it?.amount) ?? 0;
    const k = String(it?.kind || "CHARGE").toUpperCase();
    if (k === "CHARGE") {
      sinceSub += amt; above += amt; charges += amt;
      if (/PARKING|GARAGE/.test(normLabel(it?.label))) parkAbove += amt;
      continue;
    }
    if (k === "SUBTOTAL") {
      const ways = [
        { how: "the charges since the previous subtotal", sum: sinceSub },
        { how: "every charge above it", sum: above },
        { how: "the car parking charges", sum: parkAbove },
        { how: "the subtotals above it", sum: subsAbove },
      ];
      const hit = ways.find((w) => Math.abs(w.sum - amt) <= 1);
      const base = hit ? hit.sum : sinceSub;
      const nothingToCheck = !hit && (!itemised || (above === 0 && subsAbove === 0));
      out.push({ kind: "sheet", check: `Charges above "${it?.label}" add up to it`,
        pass: hit ? true : (nothingToCheck ? null : false),
        expected: money(base), printed: money(amt),
        difference: nothingToCheck ? undefined : money(r0((base - amt) * 100) / 100),
        detail: hit ? `against ${hit.how}`
          : (nothingToCheck ? "the sheet itemises no charges above this row, so there is nothing "
             + "to add up against it" : undefined) });
      subsAbove += amt; subCount++; sinceSub = 0;
    }
  }
  const grand = num(sheet?.printed_total);
  if (grand !== null) {
    // Every charge on the sheet. Only a sheet that itemises nothing falls back to its subtotals.
    const base = charges > 0 ? charges : subsAbove;
    const diff = r0((base - grand) * 100) / 100;
    if (Math.abs(diff) > 1 && claimedByOther && claimedByOther.has(grand)) {
      out.push({ kind: "sheet", check: "The grand total is right", pass: null,
        expected: money(base), printed: money(grand),
        detail: `This column prints no grand total of its own - ${money(grand)} is the other `
          + `column's, and was checked there. Its own charges add up to ${money(base)}.` });
    } else {
      out.push({ kind: "sheet", check: "The grand total is right", pass: Math.abs(diff) <= 1,
        expected: money(base), printed: money(grand), difference: money(diff),
        detail: (charges > 0 ? "all charges" : "subtotals") + ` = ${money(base)}`
          + (subCount ? ` (${subCount} subtotal row(s) checked separately)` : "") });
    }
  }
  return out;
}

/* Net against gross, line by line, with the GST rate inferred rather than assumed. Only attempted
   when both sheets have the SAME charge rows and every one matches by label - they often do not,
   and matching across that mismatch once inferred 8.61% and failed a correct sheet. Informational;
   the verdict does not rest on it. */
function checkNetVsGross(net: any, gross: any) {
  const netCharges   = (net?.line_items   || []).filter(isCharge);
  const grossCharges = (gross?.line_items || []).filter(isCharge);
  const gi: Record<string, any> = {};
  for (const it of grossCharges) gi[normLabel(it?.label)] = it;

  const lines: any[] = [];
  for (const it of netCharges) {
    const g = gi[normLabel(it?.label)];
    const n = num(it?.amount), gv = g ? num(g?.amount) : null;
    if (n === null || gv === null || n === 0) continue;
    lines.push({ label: it?.label, section: String(it?.section || "").toUpperCase() || "OTHER",
                 net: n, gross: gv, implied_pct: Math.round((gv / n - 1) * 10000) / 100 });
  }

  if (!(netCharges.length && netCharges.length === grossCharges.length && lines.length === netCharges.length)) {
    return { rates: {}, lines: [], checks: [{ kind: "cross", pass: null,
      check: "Net against gross, line by line",
      detail: `Not comparable: the net sheet itemises ${netCharges.length} charge(s) and the gross `
        + `sheet ${grossCharges.length}, with ${lines.length} matching by name. Each sheet's own `
        + `subtotals and grand total were still checked.` }] };
  }

  const bySection: Record<string, number[]> = {};
  for (const l of lines) (bySection[l.section] = bySection[l.section] || []).push(l.implied_pct);
  const rateOf: Record<string, number> = {};
  for (const s of Object.keys(bySection)) {
    const tally: Record<string, number> = {};
    for (const p of bySection[s]) tally[String(p)] = (tally[String(p)] || 0) + 1;
    rateOf[s] = Number(Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0]);
  }
  for (const l of lines) {
    const expect = r0(l.net * (1 + rateOf[l.section] / 100));
    l.expected_gross = expect;
    l.ok = Math.abs(expect - l.gross) <= 1;
  }
  const bad = lines.filter((l) => !l.ok);
  const out: any[] = [{ kind: "cross",
    check: "Every line's gross equals its net plus the GST its section uses",
    pass: bad.length === 0,
    detail: Object.keys(rateOf).map((s) => `${s}: ${rateOf[s]}%`).join(", ") +
            (bad.length ? ` - ${bad.length} line(s) do not follow it` : ""),
    offending: bad.map((l) => ({ label: l.label, net: money(l.net), gross_printed: money(l.gross),
                                 gross_expected: money(l.expected_gross as number), implied_pct: l.implied_pct })) }];
  const gs = num(gross?.printed_total);
  if (gs !== null) {
    const sumG = lines.reduce((a, l) => a + (l.expected_gross as number), 0);
    const diff = sumG - gs;
    out.push({ kind: "cross", check: "Net plus GST, line by line, equals the gross grand total",
      pass: Math.abs(diff) <= 2, expected: money(sumG), printed: money(gs), difference: money(diff) });
  }
  return { rates: rateOf, checks: out, lines };
}

function unitPriceOf(sheet: any) {
  for (const it of (sheet?.line_items || []))
    if (isCharge(it) && String(it?.section || "").toUpperCase() === "FLAT")
      return { amount: num(it?.amount), label: it?.label };
  for (const it of (sheet?.line_items || []))
    if (isCharge(it) && /UNITPRICE|UNITCOST|BASIC/.test(normLabel(it?.label)))
      return { amount: num(it?.amount), label: it?.label };
  return { amount: null, label: null };
}

/* What the allotment letter quotes: the apartment on its own, the car parking on its own, and the
   sheet's own total of the two. Deliberately NOT the sheet's grand total - that carries the
   deposits, the club and the electricity too, and the letter is about the price of the apartment.

   THIS USED TO TAKE THE FIRST SUBTOTAL IN THE FLAT SECTION AS THE APARTMENT'S PRICE, and on a
   sheet laid out as "Unit Charges Details" then "Parking Details" that subtotal is the PARKING
   group's own TOTAL. Arup Bhawal's letter therefore quoted the apartment at 5,00,000 - the price
   of his car park - and then added the car park to it again. The figures were all read correctly;
   it was this that picked the wrong one.

   So the apartment is now ADDED UP from the charge rows, with the parking rows left out, and the
   two can no longer be confused however the sheet is laid out. A sheet that prints its own total
   of unit plus parking ("TOTAL FLAT VALUE") has that kept as well, and the letter prefers it -
   what the customer signed beats anything totted up here. */
function flatAndParking(sheet: any) {
  const items: any[] = Array.isArray(sheet?.line_items) ? sheet.line_items : [];
  const isPark = (it: any) => /PARKING|GARAGE/.test(normLabel(it?.label));
  let flat: number | null = null, parking: number | null = null, total: number | null = null;
  let flatSum = 0, flatAny = false, subFlat: number | null = null;
  for (const it of items) {
    const k = String(it?.kind || "CHARGE").toUpperCase();
    const sec = String(it?.section || "").toUpperCase();
    const amt = num(it?.amount);
    if (amt === null) continue;
    if (isCharge(it) && isPark(it)) { parking = (parking ?? 0) + amt; continue; }
    if (isCharge(it) && sec === "FLAT") { flatSum += amt; flatAny = true; continue; }
    // The sheet's own "TOTAL FLAT VALUE" - the unit and its parking together.
    if (k !== "CHARGE" && /FLATVALUE|TOTALFLAT/.test(normLabel(it?.label)) && total === null) total = amt;
    // Any other FLAT subtotal, kept only as a fallback for a sheet that itemises nothing.
    else if (k === "SUBTOTAL" && sec === "FLAT" && subFlat === null && !isPark(it)) subFlat = amt;
  }
  if (flatAny) flat = flatSum;
  else if (subFlat !== null) flat = subFlat - (parking ?? 0);   // a lump sum that includes parking
  return { flat, parking, total };
}

/* DREAM WORLD CITY'S OWN CARPET AND BUILT-UP AREA ARE LOOKED UP, NOT READ - its booking documents
   essentially never print either, unlike Dream Gurukul or Dream Ananta where the cost sheet
   usually does. So for this one project both figures come from acc.dwc_carpet_areas instead:
   block/floor/flat against Carpet Area (without balcony) and Built-Up Area (with balcony), loaded
   once from the sanctioned-plan area sheets rather than re-read off a document every time. Never
   overrides a value a document DID state - the caller only reaches for a figure here when Gemini's
   own reading of it came back null.

   The booking's own Block field is noisy - one real case read "1-2", because Paris-1's Block-1 and
   Block-2 are mirror images of each other and the form itself is ambiguous about which - so every
   digit the field mentions is tried as a candidate block, not just the first. That is safe rather
   than approximate: block_no is the GLOBAL numbering (1-6) used on the project's own car-parking
   calculation pages, Paris-1's two blocks and Paris-2's two blocks are confirmed identical layouts
   floor for floor, so any block number sharing the same floor and flat code settles the same
   figure. The flat field commonly carries the floor as a prefix ("8H" for floor 8, flat H) which is
   stripped before matching; a few flats are lettered differently between the sanctioned plan and
   the brochure (J vs I, C1 vs C2), so both spellings are tried. */
async function dwcAreaLookup(blockRaw: unknown, floorRaw: unknown, flatRaw: unknown):
    Promise<{ carpet_sqft: number | null; builtup_sqft: number | null }> {
  const miss = { carpet_sqft: null, builtup_sqft: null };
  const floor = parseInt(String(floorRaw ?? "").match(/\d+/)?.[0] || "", 10);
  if (!isFinite(floor)) return miss;
  const flatCode = String(flatRaw ?? "").trim().toUpperCase().replace(/^\d+/, "");
  if (!flatCode) return miss;
  const blocks = Array.from(new Set((String(blockRaw ?? "").match(/\d+/g) || []).map(Number)))
    .filter((n) => n >= 1 && n <= 6);
  if (!blocks.length) return miss;
  try {
    const r = await fetch(`${SB}/rest/v1/dwc_carpet_areas?select=carpet_sqft,builtup_sqft`
      + `&block_no=in.(${blocks.join(",")})&floor=eq.${floor}`
      + `&or=(flat_sanction.eq.${encodeURIComponent(flatCode)},flat_brochure.eq.${encodeURIComponent(flatCode)})`
      + `&limit=1`, { headers: HA });
    const rows = await r.json().catch(() => []);
    const row = Array.isArray(rows) ? rows[0] : null;
    const carpet = Number(row?.carpet_sqft), builtup = Number(row?.builtup_sqft);
    return { carpet_sqft: isFinite(carpet) ? carpet : null, builtup_sqft: isFinite(builtup) ? builtup : null };
  } catch (_e) { return miss; }
}

/* A SECOND, NARROWER LOOK AT ONE LINE, when the first pass found nothing there.

   Saroj Palai's booking form really did have a tick above "Open" - confirmed by hand, zoomed in -
   and Gemini missed it three times running, through three increasingly explicit versions of the
   same instruction bolted onto the one big prompt that also asks for thirty other fields across
   ten pages. Rewording that one instruction again was not going to fix it a fourth time.

   What actually made the mark easy to see was narrowing what was being looked for, not describing
   it more carefully - the same file, asked about nothing but this one line, with everything else
   this model would otherwise be extracting at the same time left out entirely. So when the first
   pass reports no mark AND the cost sheet charges for parking anyway (exactly the situation that
   makes the check list say NOT OK), the same uploaded file is sent back for exactly one question,
   nothing else - genuinely different from asking harder in the same breath as everything else,
   which is all three earlier attempts amounted to. Reuses the file already uploaded in this run,
   so it costs one extra short Gemini call, not a re-upload. */
async function geminiRecheckParking(fileParts: any[], model: string, charged: string | null = null,
                                    opts: { resolution?: string | null; stepwise?: boolean } = {}): Promise<any> {
  const hint = charged === "OPEN" || charged === "COVERED"
    ? `

The cost sheet in this file charges for ${charged} car parking, so examine the word "${charged === "OPEN" ? "Open" : "Covered"}" first and most closely - above it, below it and beside it. This is a place to look, not an answer: report the mark that is actually on the page, and if the mark is on the other word, say so.`
    : "";
  const prompt = `Look ONLY at the "Right to use Car Park" line on the booking form - the one that
prints "Covered / Open" (or similar wording) for the customer to mark. Ignore every other field on
every other page; this is the only thing you are being asked about.

Examine that one line very closely. Is there a tick, checkmark, circle, underline, arrow or any
other handwritten mark ON, ABOVE, BELOW or BESIDE the word "Covered"? Is there one ON, ABOVE, BELOW
or BESIDE the word "Open"? A small tick placed just above one of the two words - easy to miss at a
glance among everything else on the page - still counts as marking that word. Describe what is
actually there before deciding.

A CONFIRMED CASE THIS MISSED TWICE: the mark was an ARROW drawn WELL BELOW the "Covered / Open"
line - closer to the text below it than to the line itself - curving UP to point into "Open". It
is easy to mistake for belonging to the row underneath, or to miss entirely if you are only
scanning the line's immediate vicinity. Look BELOW the line generously, not just in the narrow
strip right under it, for exactly this kind of upward-pointing arrow - and if you can see any OTHER
checkbox on this same booking form (Occupation, Profession, Mailing Address, Permanent Address, or
similar) marked with a small arrow pointing into its option rather than a mark directly on it, that
applicant marks everything this way, so expect and look hard for the same shape here.

Return ONLY JSON:
{"value": "COVERED" or "OPEN" or null, "how_marked": "how it is marked, e.g. \\"a small tick above the word\\"",
 "found_in": "which page", "what_you_see": "plainly describe what is on, above, below and beside each of the two words"}
Give null only if you have looked closely at both words and there is truly nothing near either one.${hint}`;
  /* STEPWISE: find the line first and say what is printed on it, then go round each word in turn,
     before any answer is given - an answer given first gets explained afterwards, not checked. */
  const stepwise = `\n\nWork in this order and put each step in "steps" before "value":
1. Which page carries the Car Park line, and the exact printed text of that line.
2. Every handwritten mark within a finger's width of "Covered" - above, below, on, left, right.
3. The same for "Open".
4. The marks the applicant made on two other checkbox lines of the same form, and their style.
Only then give value. Add "steps": ["...","...","...","..."] to the JSON.`;
  const fileOnly = fileParts.filter((p) => p.file_data);
  const gen: any = { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 8000 };
  if (opts.resolution) gen.mediaResolution = opts.resolution;
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt + (opts.stepwise ? stepwise : "") }, ...fileOnly] }],
        generationConfig: gen }) });
  if (!r.ok) return { error: `${r.status} ${(await r.text()).slice(0, 300)}` };
  const gj = await r.json().catch(() => ({}));
  const raw = String(gj?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
  // An empty reply is reported as such - a thinking model that spent its whole output budget
  // thinking returns no text at all, which used to read exactly like "nothing is marked".
  if (!raw) return { value: null, empty: true, finish: gj?.candidates?.[0]?.finishReason || null };
  /* THE ANSWER COMES BACK WRAPPED IN A LIST more often than not - [{"value":"OPEN",...}] - and
     the caller reads .value off what it is given. A list has no .value, so every correct second
     look was thrown away as "nothing found": booking 717's tick through "Open" was seen and
     described on every run (15 Oct 2026) and still reported as unmarked. One object, always. */
  const one = (x: any) => Array.isArray(x) ? (x.find((y: any) => y && typeof y === "object") ?? null) : x;
  try { return one(JSON.parse(raw)); }
  catch (_) {
    const m = raw.match(/\{[\s\S]*\}/);
    return m ? one(JSON.parse(m[0])) : null;
  }
}

/* PARKING PROBE - for testing only, never stored. Uploads one booking's files and asks the Car Park
   question several ways side by side, so a change to how it is asked can be judged on real
   bookings before it is made to the reading itself. {case_id, parking_probe:true, variants?} */
/* THE BOOKING AMOUNT IS LOOKED FOR AGAIN, ON EVERY PAGE (27 Oct 2026, as asked). Samarendra
   Chakraborty's form left its payment section empty, so his Welcome Letter went out with a blank
   amount - yet the file carries two phone snaps of 50,000 each. Asked only when the first pass
   found nothing: ONE question, every payment listed separately, and the total added up here
   rather than taken from the model. A transfer seen twice (same reference) is counted once. */
async function geminiRecheckToken(fileParts: any[], model: string): Promise<any> {
  const prompt = `Look ONLY for MONEY PAID FOR THIS BOOKING. Ignore every other field.

Go through EVERY page and every image in these files: the booking form's Application Payment
Details / cheque details section, any money receipt, and any PHOTO OR SCREENSHOT OF A PAYMENT -
a phone snap of a UPI, NEFT, IMPS, RTGS or bank-app transfer, a cheque photo, a deposit slip.
List each payment separately. The booking may have been paid in several parts.

Count only money paid towards this booking / application to the developer company. Do NOT count
the flat's total price, an instalment that is only scheduled for later, or an amount printed in
the cost sheet's payment schedule - those are amounts DUE, not money PAID.

Return ONLY JSON:
{"steps": "which pages you looked at and what payment evidence each one has, if any",
 "payments": [{"amount": plain number, "how": "UPI / NEFT / cheque / ...", "date": "dd/mm/yyyy or null",
               "reference": "transaction id / UTR / cheque number, or null", "paid_to": "payee as shown, or null",
               "found_in": "which page or image"}]}
An empty list if no page shows any payment. Never invent one.`;
  const fileOnly = fileParts.filter((p) => p.file_data);
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, ...fileOnly] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 8000,
                            mediaResolution: "MEDIA_RESOLUTION_HIGH" } }) });
  if (!r.ok) return { error: `${r.status} ${(await r.text()).slice(0, 300)}` };
  const gj = await r.json().catch(() => ({}));
  const raw = String(gj?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
  let a: any = null;
  try { a = JSON.parse(raw); } catch (_) { const m = raw.match(/\{[\s\S]*\}/); try { a = m ? JSON.parse(m[0]) : null; } catch (_e) { a = null; } }
  if (Array.isArray(a)) a = a.find((x: any) => x && typeof x === "object") ?? null;
  if (!a) return { error: "unreadable answer" };
  const seen = new Set<string>();
  const payments = (Array.isArray(a.payments) ? a.payments : []).filter((p: any) => {
    if (!(typeof p?.amount === "number" && isFinite(p.amount) && p.amount > 0)) return false;
    const ref = String(p?.reference || "").replace(/\s+/g, "").toUpperCase();
    if (ref) { if (seen.has(ref)) return false; seen.add(ref); }
    return true;
  });
  const total = payments.reduce((s: number, p: any) => s + p.amount, 0);
  return { ok: true, total: total > 0 ? total : null, payments, steps: String(a.steps || "").slice(0, 1200) };
}

/* When no page shows money paid, the cost sheet's own "Booking Amount" row - the amount the
   booking asks for - stands in, so a letter never goes out blank or at 0. */
function bookingAmountDue(schedule: unknown): number | null {
  const rows = Array.isArray(schedule) ? schedule : [];
  const row = rows.find((r: any) => r && !r.less_booking
    && /^\s*(booking|application|token)\s*(amount|money)?\s*$|on\s+booking/i.test(String(r.milestone || ""))
    && typeof r.amount === "number" && r.amount > 0);
  return row ? row.amount : null;
}

/* {case_id, token_reread:true} - job only. Runs the recheck above on a stored booking and answers;
   nothing is saved. */
async function tokenReread(caseId: number, model: string): Promise<any> {
  const cr = await fetch(`${SB}/rest/v1/flow_cases?id=eq.${caseId}&select=id,trigger_details`, { headers: HA });
  const kase = (await cr.json().catch(() => []))?.[0];
  if (!kase) return { error: "instance not found" };
  let paths: string[] = [];
  for (const d of (Array.isArray(kase.trigger_details) ? kase.trigger_details : [])) paths = paths.concat(valuePaths(d?.value));
  const bucket = Deno.env.get("S3_BUCKET"), region = Deno.env.get("S3_REGION");
  const aws = new AwsClient({ accessKeyId: Deno.env.get("AWS_ACCESS_KEY_ID")!,
    secretAccessKey: Deno.env.get("AWS_SECRET_ACCESS_KEY")!, region: region!, service: "s3" });
  const s3url = (p: string) =>
    `https://${bucket}.s3.${region}.amazonaws.com/${p.replace(/^s3:/,"").split("/").map(encodeURIComponent).join("/")}`;
  const parts: any[] = [];
  for (const p of paths) {
    const name = fileName(p), mime = mimeOf(name);
    if (!mime) continue;
    const r = await aws.fetch(s3url(p)); if (!r.ok) continue;
    const up = await geminiUpload(new Uint8Array(await r.arrayBuffer()), mime, name);
    parts.push({ file_data: { mime_type: up.mime, file_uri: up.uri } });
  }
  if (!parts.length) return { error: "no readable files" };
  return await geminiRecheckToken(parts, model);
}

async function parkingProbe(caseId: number, variants: any[]): Promise<any> {
  const cr = await fetch(`${SB}/rest/v1/flow_cases?id=eq.${caseId}&select=id,trigger_details`, { headers: HA });
  const kase = (await cr.json().catch(() => []))?.[0];
  if (!kase) return { error: "instance not found" };
  let paths: string[] = [];
  for (const d of (Array.isArray(kase.trigger_details) ? kase.trigger_details : [])) paths = paths.concat(valuePaths(d?.value));
  const bucket = Deno.env.get("S3_BUCKET"), region = Deno.env.get("S3_REGION");
  const aws = new AwsClient({ accessKeyId: Deno.env.get("AWS_ACCESS_KEY_ID")!,
    secretAccessKey: Deno.env.get("AWS_SECRET_ACCESS_KEY")!, region: region!, service: "s3" });
  const s3url = (p: string) =>
    `https://${bucket}.s3.${region}.amazonaws.com/${p.replace(/^s3:/,"").split("/").map(encodeURIComponent).join("/")}`;
  const parts: any[] = [];
  for (const p of paths) {
    const name = fileName(p), mime = mimeOf(name);
    if (!mime) continue;
    const r = await aws.fetch(s3url(p)); if (!r.ok) continue;
    const up = await geminiUpload(new Uint8Array(await r.arrayBuffer()), mime, name);
    parts.push({ file_data: { mime_type: up.mime, file_uri: up.uri } });
  }
  if (!parts.length) return { error: "no readable files" };
  const out = await Promise.all(variants.map(async (v: any) => {
    const t = Date.now();
    try {
      const a = await geminiRecheckParking(parts, String(v.model || DEFAULT_MODEL), v.charged ?? null,
        { resolution: v.resolution ?? null, stepwise: v.stepwise === true });
      return { variant: v, ms: Date.now() - t, answer: a };
    } catch (e) { return { variant: v, error: String(e) }; }
  }));
  return { ok: true, case_id: caseId, files: parts.length, results: out };
}

/* EMAIL RE-READ AFTER A BOUNCE (27 Oct 2026). A Welcome Letter went to samirchak2@gmail.com, which
   does not exist: the form says SAMIRCHAX2 - a handwritten X read as a K. When Gmail returns a
   letter as "address not found", customer-invite asks this for the email again, the same way the
   parking line is re-checked: the booking's own files, ONE question, the bounced reading named so
   it is not simply repeated, and every character looked at in turn. It only answers; whether to
   re-send is decided by the caller. {case_id, email_reread:true, bounced:"x@y"} - job only. */
async function emailReread(caseId: number, bounced: string, model: string): Promise<any> {
  const cr = await fetch(`${SB}/rest/v1/flow_cases?id=eq.${caseId}&select=id,trigger_details`, { headers: HA });
  const kase = (await cr.json().catch(() => []))?.[0];
  if (!kase) return { error: "instance not found" };
  let paths: string[] = [];
  for (const d of (Array.isArray(kase.trigger_details) ? kase.trigger_details : [])) paths = paths.concat(valuePaths(d?.value));
  const bucket = Deno.env.get("S3_BUCKET"), region = Deno.env.get("S3_REGION");
  const aws = new AwsClient({ accessKeyId: Deno.env.get("AWS_ACCESS_KEY_ID")!,
    secretAccessKey: Deno.env.get("AWS_SECRET_ACCESS_KEY")!, region: region!, service: "s3" });
  const s3url = (p: string) =>
    `https://${bucket}.s3.${region}.amazonaws.com/${p.replace(/^s3:/,"").split("/").map(encodeURIComponent).join("/")}`;
  const parts: any[] = [];
  for (const p of paths) {
    const name = fileName(p), mime = mimeOf(name);
    if (!mime) continue;
    const r = await aws.fetch(s3url(p)); if (!r.ok) continue;
    const up = await geminiUpload(new Uint8Array(await r.arrayBuffer()), mime, name);
    parts.push({ file_data: { mime_type: up.mime, file_uri: up.uri } });
  }
  if (!parts.length) return { error: "no readable files" };
  const prompt = `Look ONLY at the applicant's EMAIL ADDRESS - the "(Email)" field in the CONTACT DETAILS
of the booking / application form. Ignore everything else in these files.

An email was sent to "${bounced}" - the address as it was first read from this form - and Gmail
returned it: that address DOES NOT EXIST. So at least one character was read wrongly. Read the
handwriting again, one character at a time, as if for the first time. Letters that are easily
confused in handwriting: K and X, 0 and O, 1 and l and I, 5 and S, 2 and Z, 8 and B, u and v,
rn and m, g and q, a missing or extra dot or underscore. Note: a K has a straight upright stroke on
its left; an X is two strokes crossing in the middle with no upright stroke.

Return ONLY JSON:
{"steps": "what is written, character by character, and any character you are unsure of",
 "email": "the address as written on the form, lower case",
 "alternatives": ["other readings that are genuinely possible, most likely first"],
 "sure": true or false}
If the form shows exactly "${bounced}" and nothing else is plausible, return that address with
"sure": true - do not invent a difference that is not on the page.`;
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, ...parts] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 8000 } }) });
  if (!r.ok) return { error: `${r.status} ${(await r.text()).slice(0, 300)}` };
  const gj = await r.json().catch(() => ({}));
  const raw = String(gj?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
  if (!raw) return { error: "empty answer" };
  let a: any = null;
  try { a = JSON.parse(raw); } catch (_) { const m = raw.match(/\{[\s\S]*\}/); a = m ? JSON.parse(m[0]) : null; }
  if (Array.isArray(a)) a = a.find((x: any) => x && typeof x === "object") ?? null;
  if (!a) return { error: "unreadable answer" };
  const clean = (e: unknown) => String(e ?? "").trim().toLowerCase().replace(/\s+/g, "");
  return { ok: true, email: clean(a.email), alternatives: (Array.isArray(a.alternatives) ? a.alternatives : []).map(clean),
           sure: a.sure === true, steps: String(a.steps || "").slice(0, 800) };
}

/* THE QUALITY GATE (6 Nov 2026, as asked: "we have to prevent bad quality, not moderate quality").

   WHY A SECOND LOOK. The reader grades its own legibility (uncertain_figures) and had passed every
   one of the 39 files read so far: a reader that cannot see a digit usually does not know it could
   not see it - it writes a confident, wrong number. So the gate does not ask the reader how it did.
   It asks Gemini again, separately and at high resolution, two things the reader was never asked:
   how legible each page is, and what the key figures are - and then CODE compares the two readings.
   Two independent reads that agree are trustworthy; two that disagree mean one of them guessed.

   ONLY CLEARLY BAD IS STOPPED. "Bad" holds the booking and sends it back to the salesperson:
     - a page that carries the booking - form, cost sheet, an ID card, payment proof - is unreadable;
     - a key figure the second look cannot see at all, though the first reading gave it a value
       (the first reading guessed);
     - the two readings disagree on a number - flat, area, rate, booking amount, PAN.
   Anything less - a page that is only usable, a figure partly visible, a name spelt differently -
   is "Needs check": the booking goes on, with the reasons on the check list.
   If the second look itself fails, that is "Needs check" with that reason - never a silent pass,
   and never a hold the salesperson could do nothing about. */
/* EVERY FIELD, NOT NINE (6 Nov 2026, as asked: "it should be error free"). Booking 39 was read with a
   readable scan and still stored three things wrong - Occupation "SALARIED" with neither box ticked,
   Payment Plan blank with Construction Linked ticked, Built-up area blank though the cost sheet
   prints 650 - none of them among the nine figures checked then. So the second look now reads every
   field the check list fills, tick boxes included, and each is compared by what kind of thing it is.
   [key, plain name, kind, Bad when it disagrees, what to look for]. A tick box is asked as a fixed
   choice so the two readings can be compared word for word. */
type QgKind = "name" | "id" | "num" | "date" | "floor" | "choice" | "text";
const QG_FIGURES: [string, string, QgKind, boolean, string][] = [
  ["customer_name", "first applicant's name", "name", true, "as printed"],
  ["relation_type", "S/O, D/O, W/O or C/O", "choice", false, 'which one is ticked: "S/O", "D/O", "W/O", "C/O" or "NONE_TICKED"'],
  ["relation_name", "father's / husband's name", "name", false, "the name written against it"],
  ["customer_dob", "first applicant's date of birth", "date", false, "dd/mm/yyyy"],
  ["customer_pan", "first applicant's PAN (on the form)", "id", true, "as written on the application form"],
  ["occupation", "Occupation box", "choice", false, 'the box ticked next to "Occupation": "SALARIED", "BUSINESS" or "NONE_TICKED" (the separate Profession line does not count)'],
  ["mobile", "first applicant's phone number", "id", false, "as written on the form"],
  ["booking_date", "booking date", "date", false, "the date of the application / payment details, dd/mm/yyyy"],
  ["booking_agent", "booking agent", "name", false, "as written against Booking Agent"],
  ["lead_id_on_form", "lead id written on the form", "id", false, "digits only"],
  ["block", "block / tower", "id", true, "on the booking form"],
  ["flat", "flat number", "id", true, "on the booking form"],
  ["floor", "floor", "floor", false, "on the booking form"],
  ["bhk", "bedrooms (BHK)", "text", false, 'like "2BHK"'],
  ["parking_choice", "car park tick", "choice", false, 'which is ticked against Right to use Car Park: "COVERED", "OPEN" or "NONE_TICKED"'],
  ["payment_plan", "payment plan tick", "choice", false, 'which is ticked: "DOWN PAYMENT", "CONSTRUCTION LINKED" or "NONE_TICKED"'],
  ["sba_sqft", "super built-up area (sq ft)", "num", true, "number"],
  ["carpet_sqft", "carpet area (sq ft)", "num", false, "number, from the cost sheet or form"],
  ["builtup_sqft", "built-up area (sq ft)", "num", false, "number, from the cost sheet"],
  ["base_rate", "basic rate per sq ft", "num", true, "number, the Unit Price rate on the cost sheet"],
  ["plc", "PLC rate", "num", false, "number, or null if none"],
  ["flc", "floor escalation / FLC rate", "num", false, "number, or null if none"],
  ["booking_amount", "booking amount paid (total of all payments)", "num", true, "number"],
];
/* THE SECOND LOOK RUNS BESIDE THE MAIN READ, NOT AFTER IT (6 Nov 2026). Run after it, the two together
   passed the 150 seconds a request is allowed - booking 39's re-read was cut off with a 504 and
   nothing was saved, and a new booking would have failed the same way. So the look is started the
   moment the files are uploaded, the main read runs at the same time, and only the comparison waits
   for both. The look is also cut off at QG_LIMIT_MS: an unfinished look is "Needs check" with that
   reason, never a failed booking. */
const QG_LIMIT_MS = 110_000;
/* SWITCHED OFF 10 Nov 2026, on the Administrator's word ("remove the Quality Checker, it is not correctly making decisions" -
   case 1043 was sent back to Sales and its Welcome Letter held after two reads of a figure differed). With this false there is no
   second look, no Good / Needs check / Bad verdict, nothing is held and nothing is sent back; a reading just finishes. The code
   below is kept only so it can be switched back on (true) - nothing else calls it. The reader's own doubts (uncertain_figures)
   still appear on the check list as notes; they no longer hold a booking. */
const QUALITY_GATE_ON = false;
function qualityLook(parts: any[], model: string): Promise<{ a: any; err: string }> {
  const prompt = `You are checking the QUALITY of the scans in a property booking file, not its content.

1. pages: go through EVERY page of EVERY file. For each page give
   file, page (number), kind ("booking form", "cost sheet", "aadhaar", "pan", "other id card",
   "payment proof", "other"), and legibility:
     "GOOD"   every word and digit on it can be read with certainty
     "USABLE" readable, but some part is faint, small, skewed or partly covered
     "BAD"    important parts cannot be read - blurred, out of focus, cut off at the edge, too dark,
              glare over the text, photographed at a steep angle, or a page of a document that is missing
   and for USABLE or BAD, why: say exactly what and where ("the right half of the cost sheet is cut off").
   Then judge the page against THE SCAN STANDARD - what a customer and the office should be able to
   receive as a proper document copy. A page meets it only if ALL of these hold:
     WHOLE_PAGE   the entire page or card is inside the image - no edge, corner or line of text cut off
     FLAT         the page lies flat - not curled, bent, folded or bowed
     STRAIGHT     the page is upright and square to the image, not photographed at an angle
     NO_BACKGROUND no table, floor, hand, fingers or other paper around or over the page
     EVEN_LIGHT   no shadow, glare or dark patch across it
     CLEAR_INK    the print and handwriting are dark and sharp - not faded, washed out, pale or blurred
   A screenshot of a payment app is judged as it is - a clean screenshot meets the standard.
   Give meets_standard (true or false) and fails: the list of the codes above it fails, each with
   where on the page ("CUT_OFF" is not a code - use the names above: "WHOLE_PAGE: top-left corner cut off").
   Be strict but fair: a slight tilt or a faint watermark that does not spoil the page is not a failure.
2. figures: read these yourself, from the page where each is printed - do not assume, do not calculate:
${QG_FIGURES.map(([k, n, , , how]) => `   ${k}: ${n} - ${how}`).join("\n")}
   For each give value (exactly as printed, or null), visible ("CLEAR", "PARTLY" or "NOT_VISIBLE")
   and found_in (file and page). "NOT_VISIBLE" means the place where it should be printed exists but
   cannot be read; if the file simply never states it, value null and visible "NOT_VISIBLE" too.
   Never fill a value you cannot actually see.

Return ONLY JSON: {"pages":[{"file":"","page":1,"kind":"","legibility":"","why":null,"meets_standard":true,"fails":[]}],
 "figures":{"customer_name":{"value":null,"visible":"","found_in":null}, ...}}`;
  const fileOnly = parts.filter((p) => p.file_data || (typeof p.text === "string" && p.text.startsWith("--- file:")));
  return (async () => {
    let a: any = null, err = "";
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY },
          signal: AbortSignal.timeout(QG_LIMIT_MS),
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, ...fileOnly] }],
            generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 16000,
                                mediaResolution: "MEDIA_RESOLUTION_HIGH" } }) });
      if (!r.ok) err = `${r.status} ${(await r.text()).slice(0, 200)}`;
      else {
        const gj = await r.json().catch(() => ({}));
        const raw = String(gj?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
        try { a = JSON.parse(raw); } catch (_) { const m = raw.match(/\{[\s\S]*\}/); try { a = m ? JSON.parse(m[0]) : null; } catch (_e) { a = null; } }
        if (!a || typeof a !== "object") { a = null; err = "the quality check's answer could not be read"; }
      }
    } catch (e) {
      const m = String((e as any)?.message || e);
      err = /abort|timeout/i.test(m) ? `it did not finish within ${QG_LIMIT_MS / 1000} seconds` : m;
    }
    return { a, err };
  })();
}
function qualityGate(look: { a: any; err: string }, fields: Record<string, any>, ex: any, enforceStandard = false): any {
  const a = look.a, err = look.err;
  if (!a) return { verdict: "Needs check", reasons: [`The quality check could not run (${err}) - check the scans by eye.`],
                   bad: [], pages: [], figures: {}, disagreements: [] };

  const pages: any[] = Array.isArray(a.pages) ? a.pages : [];
  const figs: any = a.figures && typeof a.figures === "object" ? a.figures : {};
  const bad: string[] = [], check: string[] = [];
  const where = (p: any) => `${p?.file || "a file"}${p?.page ? ", page " + p.page : ""}`;
  /* THE SCAN STANDARD (6 Nov 2026, as asked: "a standard of quality should at least be there" - booking
     39 could be read, but its pages were curled, cut at the corners, washed out and photographed on a
     table, and that is what the office and the customer receive). Every page of the file, extra pages
     included, has to meet it; one that does not sends the booking back for a proper scan, with each
     page and what is wrong with it. Unreadable is checked as before; this is the step above it. */
  const below: string[] = [];
  for (const p of pages) {
    const leg = String(p?.legibility || "").toUpperCase(), kind = String(p?.kind || "").toLowerCase();
    if (leg === "BAD" && kind !== "other") bad.push(`${where(p)} (${kind}) cannot be read: ${p?.why || "unreadable"}.`);
    else if (leg === "BAD" || leg === "USABLE") check.push(`${where(p)} (${kind || "page"}) is ${leg === "BAD" ? "unreadable" : "only partly clear"}: ${p?.why || ""}`.trim());
    const fails = Array.isArray(p?.fails) ? p.fails.filter((x: unknown) => String(x || "").trim()) : [];
    if (p?.meets_standard === false || (p?.meets_standard !== true && fails.length))
      below.push(`${where(p)} (${kind || "page"}): ${fails.length ? fails.join("; ") : (p?.why || "below the scan standard")}`);
  }
  /* acc.job_secrets booking_scan_standard: "enforce" sends such a booking back; anything else only reports
     it on the check list - the setting it started in, so its first verdicts on real files are seen
     before any booking is sent back on them. */
  if (below.length) (enforceStandard ? bad : check).push(`Below the scan standard - please rescan ${below.length === 1 ? "this page" : "these pages"} `
    + `flat, whole, straight, in even light (a scanner, or a scanning app such as Google Drive Scan or Adobe Scan): ${below.join(" | ")}.`);

  // What the first reading said for each field.
  const fv = (k: string) => fields[k]?.found ? fields[k].value : null;
  const first: Record<string, unknown> = {
    customer_name: fv("customer_name"), relation_type: fv("relation_type"), relation_name: fv("relation_name"),
    customer_dob: fv("customer_dob"), customer_pan: fv("customer_pan"), occupation: fv("occupation"),
    mobile: Array.isArray(ex?.mobile_numbers) && ex.mobile_numbers.length ? ex.mobile_numbers[0] : null,
    booking_date: fv("booking_date"), booking_agent: fv("booking_agent"), lead_id_on_form: fv("lead_id_on_form"),
    block: fv("block"), flat: fv("flat"), floor: fv("floor"), bhk: fv("bhk"),
    parking_choice: ex?.parking_choice?.value ?? null, payment_plan: fv("payment_plan"),
    sba_sqft: fv("area_sqft"), carpet_sqft: ex?.carpet_area?.value ?? null, builtup_sqft: ex?.unit_in_cost_sheet?.builtup_sqft ?? null,
    base_rate: fv("base_rate"), plc: fv("plc"), flc: fv("flc"), booking_amount: num(ex?.token_amount?.value),
  };
  const n = (v: unknown) => { const x = Number(String(v ?? "").replace(/[^0-9.]/g, "")); return isFinite(x) && x > 0 ? x : null; };
  const norm = (v: unknown) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === ""
    || /^(NIL|NULL|NONE|NONE_TICKED|-+)$/i.test(String(v).trim());
  const day = (v: unknown) => {
    const m = String(v ?? "").match(/(\d{1,2})\D+(\d{1,2})\D+(\d{2,4})/);
    return m ? `${+m[1]}/${+m[2]}/${m[3].length === 2 ? "20" + m[3] : m[3]}` : norm(v);
  };
  const flr = (v: unknown) => {
    const t = String(v ?? "").toUpperCase(), d = t.match(/\d+/);
    if (d) return d[0];
    const w = ["GROUND","FIRST","SECOND","THIRD","FOURTH","FIFTH","SIXTH","SEVENTH","EIGHTH","NINTH","TENTH"].findIndex((x) => t.includes(x));
    return w >= 0 ? String(w) : norm(v);
  };
  // A tick-box answer, by its key word, so "Construction Linked Payment" and "CONSTRUCTION LINKED" agree.
  const pick = (v: unknown) => {
    const t = norm(v);
    const words: [RegExp, string][] = [[/CONSTRUCTION|CLP/, "CLP"], [/DOWN/, "DOWN"], [/SALAR/, "SALARIED"], [/BUSINESS/, "BUSINESS"],
      [/COVER/, "COVERED"], [/OPEN/, "OPEN"], [/^SO$|^SONOF/, "S/O"], [/^DO$|^DAUGHTER/, "D/O"], [/^WO$|^WIFE/, "W/O"], [/^CO$|^CAREOF/, "C/O"]];
    for (const [re, k] of words) if (re.test(t)) return k;
    return t;
  };
  const disagreements: any[] = [];
  for (const [k, label, kind, isBad] of QG_FIGURES) {
    const f = figs?.[k] || {}, vis = String(f?.visible || "").toUpperCase();
    const had = !blank(first[k]), sees = !blank(f?.value);
    if (vis === "NOT_VISIBLE" && had && kind !== "choice") {
      (isBad ? bad : check).push(`${label}: the reading gave "${first[k]}", but on a second look it cannot be seen on ${f?.found_in || "the page"} - that value was guessed.`);
      continue;
    }
    // Only partly visible: on an important field the value cannot be trusted, so it goes back (6 Nov 2026,
    // as asked: send it back "only if Gemini can't confidently read something important").
    if (vis === "PARTLY" && had) (isBad ? bad : check).push(`${label} is only partly visible (${f?.found_in || "page unknown"}) - read as "${first[k]}".`);
    // Booking amount: the first reading may have fallen back to the cost sheet's due amount - only
    // a disagreement between two readings of money actually PAID counts.
    if (k === "booking_amount" && /cost sheet/i.test(String(ex?.token_amount?.as_printed ?? ""))) continue;
    if (!had && !sees) continue;
    let same: boolean;
    if (!had || !sees) same = false;
    else if (kind === "num") { const p = n(first[k]), q = n(f.value); same = p === null || q === null || Math.abs(p - q) < 0.5; }
    else if (kind === "name") same = sameName(first[k], f.value) || nearName(first[k], f.value);
    else if (kind === "date") same = day(first[k]) === day(f.value);
    else if (kind === "floor") same = flr(first[k]) === flr(f.value);
    else if (kind === "choice") same = pick(first[k]) === pick(f.value);
    else if (kind === "id") { const p = norm(first[k]), q = norm(f.value); same = p === q || (p.length > 3 && q.length > 3 && (p.endsWith(q) || q.endsWith(p))); }
    else same = norm(first[k]) === norm(f.value);
    if (same) continue;
    disagreements.push({ field: label, first_reading: had ? first[k] : null, second_look: sees ? f.value : null, found_in: f?.found_in ?? null });
    const msg = !had ? `${label}: left blank by the reading, but ${f?.found_in || "the file"} shows "${f.value}".`
      : !sees ? `${label}: read as "${first[k]}", but a second look finds ${kind === "choice" ? "nothing ticked" : "no such value"} (${f?.found_in || "page unknown"}).`
      : `${label}: read as "${first[k]}" the first time and "${f.value}" on a second look (${f?.found_in || "page unknown"}).`;
    // Bad only for the unit, the money and the PAN when two real readings clash; a blank one way or
    // the other is a field to fill in, not a reason to send the booking back.
    (isBad && had && sees ? bad : check).push(msg);
  }
  const verdict = bad.length ? "Bad" : check.length ? "Needs check" : "Good";
  return { verdict, reasons: bad.concat(check), bad, pages, figures: figs, disagreements };
}

/* A BAD FILE GOES BACK TO WHOEVER RAISED IT - the same move as a person pressing Send back on the
   first step (acc.wf_reject, the raiser branch), done here because the gate has no user session.
   Only while the first step is still open: once MIS has forwarded it, a person has already taken
   the file on, and the gate's reasons stay on the check list for them instead. Re-uploading the
   scans updates trigger_details, which re-reads the booking (trg_booking_audit_requeue) and runs the
   gate again; correcting hands step 1 back to its owner (wf_update_instance). */
async function sendBackForQuality(caseId: number, reasons: string[]): Promise<string> {
  const HH = { ...HC, Prefer: "return=minimal" };
  const kase = (await (await fetch(`${SB}/rest/v1/flow_cases?id=eq.${caseId}&select=id,status,created_by,returned_at`, { headers: HA })).json().catch(() => []))?.[0];
  if (!kase || kase.status !== "Pending") return "not sent back: the booking is not pending";
  const raiser = String(kase.created_by || "").trim().toLowerCase();
  if (!raiser) return "not sent back: nobody is recorded as having raised it";
  const steps: any[] = await (await fetch(`${SB}/rest/v1/flow_case_steps?case_id=eq.${caseId}&select=id,seq,title,person,candidates,forwarded_at,task_id,held_for_correction_from&order=seq.asc&limit=1`, { headers: HA })).json().catch(() => []);
  const s = steps?.[0];
  if (!s) return "not sent back: the booking has no steps yet";
  if (s.forwarded_at) return "not sent back: the first step was already completed";
  const why = "The scans are not clear enough to read reliably. Please upload clearer scans or photos: " + reasons.join(" ");
  const held = s.held_for_correction_from ?? ((s.candidates && s.candidates.length) ? s.candidates : (s.person ? [s.person] : null));
  const now = new Date().toISOString();
  await fetch(`${SB}/rest/v1/flow_case_steps?id=eq.${s.id}`, { method: "PATCH", headers: HH,
    body: JSON.stringify({ held_for_correction_from: held, person: raiser, candidates: [raiser], status: "pending",
                           appeared_at: now, received_at: null, claimed_by: null }) });
  if (s.task_id) {
    await fetch(`${SB}/rest/v1/ptask_assignees?task_id=eq.${s.task_id}`, { method: "DELETE", headers: HH });
    await fetch(`${SB}/rest/v1/ptask_assignees`, { method: "POST", headers: { ...HH, Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify({ task_id: s.task_id, email: raiser }) });
  }
  await fetch(`${SB}/rest/v1/flow_cases?id=eq.${caseId}`, { method: "PATCH", headers: HH,
    body: JSON.stringify({ current_step: s.seq, status: "Pending", returned_at: now, returned_reason: why.slice(0, 2000),
                           returned_by: "JainE quality check", returned_step: s.title || "a step", returned_to: raiser, updated_at: now }) });
  await fetch(`${SB}/rest/v1/flow_updates`, { method: "POST", headers: HH,
    body: JSON.stringify({ case_id: caseId, author: "JainE quality check", system: true,
      body: `sent "${s.title || "the first step"}" back to ${raiser} to correct - reason: ${why}`.slice(0, 4000) }) });
  return "sent back to " + raiser;
}

async function chatgptCheck(evidence: unknown) {
  if (!OKEY) throw new Error("CHATGPT_API_KEY is not set");
  const reasoning = /^(o\d|gpt-5)/i.test(OMODEL);
  const r = await fetch(`${OURL}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${OKEY}` },
    body: JSON.stringify({
      model: OMODEL,
      messages: [{ role: "system", content: CHECK_SYSTEM },
                 { role: "user", content: JSON.stringify(evidence) }],
      response_format: { type: "json_object" },
      ...(reasoning ? { max_completion_tokens: 8000 } : { temperature: 0, max_tokens: 8000 }),
    }),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`ChatGPT failed (${r.status}): ${String(out?.error?.message || "").slice(0,200)}`);
  const text = String(out?.choices?.[0]?.message?.content || "").trim();
  if (!text) throw new Error("ChatGPT returned nothing");
  try { return JSON.parse(text); }
  catch (_) {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch (_e) { /* fall through */ } }
    throw new Error("ChatGPT's reply was not JSON");
  }
}

async function audit(caseId: number, model: string, probe = false): Promise<any> {
  const cr = await fetch(`${SB}/rest/v1/flow_cases?id=eq.${caseId}&select=id,case_no,flow_id,trigger_details,created_by`,
    { headers: HA });
  const kase = (await cr.json().catch(() => []))?.[0];
  if (!kase) return { error: "instance not found" };

  const det: any[] = Array.isArray(kase.trigger_details) ? kase.trigger_details : [];
  let paths: string[] = [];
  for (const d of det) paths = paths.concat(valuePaths(d?.value));
  if (!paths.length) return { error: "this booking has no attachments to read" };

  const bucket = Deno.env.get("S3_BUCKET"), region = Deno.env.get("S3_REGION");
  const ak = Deno.env.get("AWS_ACCESS_KEY_ID"), sk = Deno.env.get("AWS_SECRET_ACCESS_KEY");
  if (!bucket || !region || !ak || !sk) return { error: "S3 secrets are not configured" };
  const aws = new AwsClient({ accessKeyId: ak, secretAccessKey: sk, region, service: "s3" });
  const s3url = (p: string) =>
    `https://${bucket}.s3.${region}.amazonaws.com/${p.replace(/^s3:/,"").split("/").map(encodeURIComponent).join("/")}`;

  if (probe) {
    const out: any[] = [];
    for (const p of paths) {
      const r = await aws.fetch(s3url(p), { method: "HEAD" });
      out.push({ file: fileName(p), mime: mimeOf(fileName(p)), http: r.status,
                 bytes: Number(r.headers.get("content-length") || 0) });
    }
    return { ok: true, case_id: caseId, attachments: out };
  }
  if (!GKEY) return { error: "GEMINI_API_KEY is not set" };

  const parts: any[] = [{ text: PROMPT }];
  const fetched: any[] = [];
  for (const p of paths) {
    const name = fileName(p), mime = mimeOf(name);
    if (!mime) { fetched.push({ file: name, skipped: "not a document Gemini can read" }); continue; }
    const r = await aws.fetch(s3url(p));
    if (!r.ok) { fetched.push({ file: name, skipped: `S3 returned ${r.status}` }); continue; }
    const bytes = new Uint8Array(await r.arrayBuffer());
    try {
      const up = await geminiUpload(bytes, mime, name);
      parts.push({ text: `--- file: ${name} ---` });
      parts.push({ file_data: { mime_type: up.mime, file_uri: up.uri } });
      fetched.push({ file: name, bytes: bytes.byteLength, mime, uploaded: true });
    } catch (e) {
      fetched.push({ file: name, bytes: bytes.byteLength, skipped: `upload failed: ${String((e as any)?.message || e)}` });
    }
  }
  if (parts.length === 1) return { error: "none of the attachments could be read", fetched };

  // The quality check's second look starts now and runs beside the main read (see qualityLook).
  const lookP = QUALITY_GATE_ON ? qualityLook(parts, model) : Promise.resolve({ a: null, err: "switched off" });
  /* 8 Dec 2026 (Id 60, a 16-page 8.6 MB booking form, failed three times with "Gemini's reply was not JSON"):
     - the reply's text is every text part joined, not only the first part - a long reply can come in pieces;
     - the read is given the most room the model allows (65536 output tokens, was 40000 - a thinking model
       spends part of it thinking); a reply that is still cut off or does not parse is asked for once more,
       if the first try took under 150 seconds (the function's time limit must not be hit);
     - when it still fails, the error says why (finish reason, length, tokens used), so the next one can be fixed. */
  const t0 = Date.now();
  /* 8 Dec 2026, second finding on Id 60: "finish MAX_TOKENS, out 2606 / thinking 62916" - the model spent nearly
     the whole budget THINKING and the answer was cut off. So when this booking's previous try ended that way, this
     try caps the thinking (thinkingBudget; thinkingLevel "low" if the model refuses a budget), leaving room for the
     answer. Every other booking is read exactly as before. */
  let capThinking = false;
  try {
    const pr = await fetch(`${SB}/rest/v1/booking_audits?case_id=eq.${caseId}&select=error`, { headers: HA });
    const pj = await pr.json().catch(() => []);
    capThinking = /MAX_TOKENS/.test(String(pj?.[0]?.error || ""));
  } catch (_) {}
  const askMain = async (maxTok: number) => {
    const ask = (thinkingConfig: any) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GKEY },
        body: JSON.stringify({ contents: [{ parts }],
          generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: maxTok,
                              ...(thinkingConfig ? { thinkingConfig } : {}) } }) });
    let gr = await ask(capThinking ? { thinkingBudget: 16384 } : null);
    if (capThinking && gr.status === 400) {
      console.warn(`booking-audit ${caseId}: thinkingBudget refused - trying thinkingLevel low`);
      gr = await ask({ thinkingLevel: "low" });
    }
    const gj: any = await gr.json().catch(() => ({}));
    if (!gr.ok) return { fail: `Gemini failed (${gr.status}): ${JSON.stringify(gj).slice(0,300)}` };
    const cand = gj?.candidates?.[0];
    const text = (Array.isArray(cand?.content?.parts) ? cand.content.parts : [])
      .filter((p: any) => p && typeof p.text === "string" && !p.thought).map((p: any) => p.text).join("").trim();
    const u = gj?.usageMetadata || {};
    const why = `${capThinking ? "thinking capped, " : ""}finish ${cand?.finishReason || "none"}, ${text.length} chars, out ${u.candidatesTokenCount ?? "?"}`
      + ` / thinking ${u.thoughtsTokenCount ?? "?"} / in ${u.promptTokenCount ?? "?"} tokens`;
    return { text, finish: String(cand?.finishReason || ""), why };
  };
  const parseMain = (t: string) => {
    try { return JSON.parse(t); } catch (_) {}
    const m = t.match(/\{[\s\S]*\}/);
    try { return JSON.parse(m ? m[0] : ""); } catch (_) { return undefined; }
  };
  let ex: any, lastWhy = "";
  try {
    for (const tryNo of [1, 2]) {
      const maxTok = 65536;
      if (tryNo === 2 && Date.now() - t0 > 150000) break;
      const a: any = await askMain(maxTok);
      if (a.fail) return { error: a.fail, fetched };
      lastWhy = a.why;
      if (!a.text) { console.warn(`booking-audit ${caseId}: main read empty (${a.why})`); continue; }
      ex = parseMain(a.text);
      if (ex !== undefined) break;
      console.warn(`booking-audit ${caseId}: main read unusable (${a.why}) - asking once more`);
      ex = undefined;
    }
  } catch (e) { return { error: `Gemini call threw: ${String(e)}`, fetched }; }
  if (ex === undefined) return { error: `Gemini's reply was not JSON (${lastWhy})`, fetched };
  const geminiMs = Date.now() - t0;

  /* See geminiRecheckParking above for why this exists. Only worth asking again when the first
     pass found nothing AND the cost sheet charges for parking anyway - a booking with no parking
     at all has nothing to look for a second time. Never makes things worse: kept only when it
     actually finds one of the two words marked, otherwise the first pass's null stands. */
  /* 15 Oct 2026: also when the first pass found a mark that DISAGREES with the one kind the cost
     sheet charges (booking 590: read as Covered, Open charged). A wrong mark is the same misreading
     as a missed one and was never looked at twice. The recheck is told which kind is charged, as
     the word to examine first - it still has to describe the mark it sees, and a recheck that
     finds the other word, or nothing, leaves the first pass standing. */
  const chargedKinds = Array.isArray(ex?.parking_rows_in_cost_sheets)
    ? [...new Set(ex.parking_rows_in_cost_sheets.map((r: any) => String(r?.says || "").toUpperCase())
        .filter((k: string) => k === "OPEN" || k === "COVERED"))] : [];
  const chargedKind = chargedKinds.length === 1 ? String(chargedKinds[0]) : null;
  const firstMark = String(ex?.parking_choice?.value || "").toUpperCase() || null;
  const parkingDoubt = Array.isArray(ex?.parking_rows_in_cost_sheets) && ex.parking_rows_in_cost_sheets.length
    && (!firstMark || (chargedKind && firstMark !== chargedKind));
  if (parkingDoubt) {
    try {
      /* STEPWISE, AT HIGH RESOLUTION, AND NOT TOLD WHAT IS CHARGED. Tried side by side on the four
         bookings that kept failing (parking_probe, 15 Oct 2026): this way found the tick on 717,
         431 and 590 - each one confirmed by the cost sheet, 431 also by hand - where the plain
         question found nothing on 431 and 590; and on 724, whose upload carries no booking form
         at all, it still found nothing, as it should. It needed no hint about the cost sheet to
         do it, so it is given none: nothing here can lean the answer towards what was charged. */
      const recheck = await geminiRecheckParking(parts, model, null,
        { resolution: "MEDIA_RESOLUTION_HIGH", stepwise: true });
      if ((recheck?.value === "COVERED" || recheck?.value === "OPEN")
          && (!firstMark || recheck.value !== firstMark)) {
        ex.parking_choice = recheck;
        ex.notes = String(ex?.notes || "").trim();
        if (recheck.what_you_see) ex.notes += (ex.notes ? " " : "")
          + `[Car Park recheck] ${recheck.what_you_see}`;
      }
    } catch (_e) { /* keep the first pass's null */ }
  }

  /* No booking amount on the form: look for payment proof on every page, then fall back to the
     cost sheet's Booking Amount row. tokenSource says which, for the check list. */
  let tokenSource: string | null = num(ex?.token_amount?.value) ? "booking form" : null;
  let tokenPayments: any[] = [];
  if (!num(ex?.token_amount?.value)) {
    try {
      const t = await geminiRecheckToken(parts, model);
      if (t?.total) {
        ex.token_amount = { value: t.total, in_words: null,
          as_printed: t.payments.map((p: any) => `${p.amount} (${p.how || "payment"}${p.date ? ", " + p.date : ""})`).join(" + ") };
        tokenSource = "payment proof";
        tokenPayments = t.payments;
      }
    } catch (_e) { /* fall through to the cost sheet */ }
  }
  if (!num(ex?.token_amount?.value)) {
    const due = bookingAmountDue(ex?.payment_schedule);
    if (due) {
      ex.token_amount = { value: due, in_words: null, as_printed: "Booking Amount on the cost sheet" };
      tokenSource = "cost sheet (no payment proof found)";
    }
  }

  const field = (k: string) => {
    const f = ex?.[k] || {};
    const v = f.value;
    const missing = v === null || v === undefined || String(v).trim() === "";
    return { value: missing ? "NIL" : v, as_printed: f.as_printed ?? null, found: !missing };
  };
  const fields: Record<string, any> = {};
  for (const k of KEYS) fields[k] = field(k);

  /* The project goes on the sheet and in the tracker under the name the business uses for it, not
     however the page happened to print it. What the document said is kept in as_printed. */
  const proj = canonicalProject(fields.project_name.value);
  if (proj) fields.project_name = { value: proj,
    as_printed: fields.project_name.as_printed || String(fields.project_name.value), found: true };

  /* The area is often printed only in the cost sheet's header. Taking it from the unit block keeps
     the Area blank filled and lets area x rate actually be checked. Same for the unit itself: the
     workflow form asks for nothing now, so these are what JAIN-E shows. */
  if (!fields.area_sqft.found) {
    const alt = ex?.unit_in_cost_sheet?.sba_sqft ?? ex?.unit_in_booking_form?.sba_sqft;
    const n = Number(String(alt ?? "").replace(/[^0-9.]/g, ""));
    if (alt !== null && alt !== undefined && isFinite(n) && n > 0)
      fields.area_sqft = { value: n, as_printed: String(alt), found: true };
  }
  /* THE BOOKING FORM IS THE AUTHORITY for the unit. What it says the flat is, is what the flat is -
     the cost sheet is the document being checked against it, not a second opinion to average with.
     So the booking form's own block/flat/floor/BHK win outright, and the cost sheet is only a
     fallback for a field the booking form leaves blank. */
  for (const k of ["block", "flat", "floor", "bhk"]) {
    const onForm = ex?.unit_in_booking_form?.[k];
    const alt = (onForm !== null && onForm !== undefined && String(onForm).trim() !== "")
      ? onForm : (fields[k].found ? fields[k].value : ex?.unit_in_cost_sheet?.[k]);
    if (alt !== null && alt !== undefined && String(alt).trim() !== "" && String(alt) !== "NIL")
      fields[k] = { value: alt, as_printed: String(alt), found: true };
  }
  /* A booking form always carries a date somewhere. When no field is labelled for it, the date
     written beside the applicant's signature IS the booking date - the reader is told to look
     there, and this is the same fallback applied to what it reported page by page. */
  const sigPages: any[] = Array.isArray(ex?.signature_pages) ? ex.signature_pages : [];
  let dateFrom = ex?.booking_date_found_in ?? null;
  if (!fields.booking_date.found) {
    const dated = sigPages.find((p) => p?.signed === true && String(p?.date_beside_signature || "").trim());
    if (dated) {
      fields.booking_date = { value: String(dated.date_beside_signature).trim(),
                              as_printed: String(dated.date_beside_signature).trim(), found: true };
      dateFrom = `date beside the signature on ${dated.document || "the form"} page ${dated.page}`;
    }
  }

  const sheets: any[] = Array.isArray(ex?.cost_sheets) ? ex.cost_sheets : [];

  /* AN EMPTY READING IS A FAILED READING, NOT A FINISHED ONE.

     Asked to fill in a shape, a model will occasionally hand the shape back - every field null,
     every list empty - and nothing downstream could tell that from a booking whose documents
     genuinely said nothing. It stored as "done", and the check list would have printed with every
     line blank and no sign that anything had gone wrong. That is the worst way for this to fail:
     silently, on a document a person is about to act on.

     A real booking file always yields at least one of these three. None of them means the read
     did not happen, whatever the model returned, so it is recorded as failed with a reason and
     the queue tries again rather than keeping the blank. */
  const gotName = fields.customer_name.found;
  const gotSheet = sheets.some((sh: any) => Array.isArray(sh?.line_items) && sh.line_items.length);
  const gotPages = sigPages.length > 0;
  if (!gotName && !gotSheet && !gotPages) {
    return { error: "the reader returned nothing at all - no customer name, no cost sheet and no "
      + "pages. The file was read but the answer was empty, so it has not been stored.", fetched };
  }

  const totalsByBasis: Record<string, Set<number>> = {};
  for (const s of sheets) {
    const t = num(s?.printed_total), b = String(s?.basis || "").toUpperCase();
    if (t !== null && b) (totalsByBasis[b] = totalsByBasis[b] || new Set<number>()).add(t);
  }
  const otherTotals = (basis: string) => {
    const set = new Set<number>();
    for (const b of Object.keys(totalsByBasis)) if (b !== basis) for (const t of totalsByBasis[b]) set.add(t);
    return set;
  };
  const perSheet = sheets.map((s) => ({
    which: s?.which ?? null, basis: String(s?.basis || "").toUpperCase() || null,
    signed: s?.signed_by_applicant === true, printed_total: s?.printed_total ?? null,
    line_items: Array.isArray(s?.line_items) ? s.line_items : [],
    checks: checkSheet(s, otherTotals(String(s?.basis || "").toUpperCase())) }));
  const netSheet   = sheets.find((s) => String(s?.basis || "").toUpperCase() === "NET");
  const grossSheet = sheets.find((s) => String(s?.basis || "").toUpperCase() === "GROSS");
  const gst = (netSheet && grossSheet) ? checkNetVsGross(netSheet, grossSheet) : null;

  const allChecks: any[] = [
    ...perSheet.flatMap((s) => s.checks.map((c: any) => ({ ...c, sheet: s.which || s.basis }))),
    ...(gst ? gst.checks : []),
  ];
  const a = num(fields.area_sqft.value), rate = num(fields.base_rate.value);
  const up = unitPriceOf(netSheet || sheets[0]);
  if (a !== null && rate !== null && up.amount !== null) {
    const calc = a * rate, diff = r0((calc - up.amount) * 100) / 100;
    /* A difference that divides evenly by the area is a different RATE, not a broken sum - a unit
       price row bundling an add-on pack does exactly this. Information, not a failure. */
    const perSqft = a ? Math.abs(diff) / a : 0;
    const cleanRate = a > 0 && Math.abs(perSqft - Math.round(perSqft)) < 0.005 && Math.abs(diff) > 1;
    if (cleanRate) {
      allChecks.push({ kind: "rate", check: `The "${up.label}" line is not area x base rate`, pass: null,
        detail: `${money(a)} sq.ft. x ${money(rate)}/sq.ft. = ${money(calc)}, the sheet says `
          + `${money(up.amount)} - a difference of exactly ${money(Math.round(perSqft))}/sq.ft., `
          + `so that row carries something beyond the base rate.` });
    } else {
      allChecks.push({ kind: "rate", check: `Area x base rate equals the "${up.label}" line`,
        pass: Math.abs(diff) <= 1, expected: money(calc), printed: money(up.amount),
        difference: money(diff), detail: `${money(a)} sq.ft. x ${money(rate)}/sq.ft. = ${money(calc)}` });
    }
  } else {
    allChecks.push({ kind: "rate", check: "Area x base rate equals the unit price line", pass: null,
      detail: "Needs the area, the rate and a unit-price row; at least one was not found." });
  }

  /* THE BASE RATE AGAINST THE APPROVED RATE for that project. This is the one check here that
     compares the paperwork against something OUTSIDE it - a rate the business sets - rather than
     against itself, so it is deliberately separate from the sums: a sheet can add up perfectly
     and still be drawn at a rate nobody approved, which is exactly what this is for.

     Reported, never corrected. A discount or a revision of the list is a legitimate reason for a
     difference, and the approved figure may itself be out of date, so the line says both numbers
     and leaves the judgement to the person reading it. A sheet that states no rate at all leaves
     the check undecided rather than failed.

     WHAT THE CHECK LIST SHOWS, on the Base Rate and Discount lines:
       document rate = approved rate   Base Rate is that rate, Discount is Nil - nothing to explain.
       document rate <  approved rate  Base Rate is the APPROVED (cross-check) rate, not the
                                        document's own lower figure, and Discount carries the
                                        shortfall - the per-sq.ft. difference times the area - as
                                        the money actually given away: 5,399 - 5,349 = 50 X 1,235 sq.
                                        ft. = 61,750/-.
       document rate >  approved rate  Base Rate is the document's own (higher) figure - there is
                                        no approved figure above it to cross-check against - and
                                        Discount is Nil.
     display_rate and discount are read directly by the check list printer rather than parsed back
     out of a sentence, so the two can never disagree about which figure is which. */
  const rateKey = rateKeyFor(proj, JSON.stringify(ex?.project_name ?? "") + " "
    + String(fields.bhk.value ?? "") + " " + JSON.stringify(ex?.documents_seen ?? []));
  const approvedRate = rateKey ? PROJECT_BASE_RATE[rateKey] : undefined;
  let baseRateCheck: any;
  if (rate === null || approvedRate === undefined) {
    baseRateCheck = { kind: "baserate", pass: null,
      check: "The base rate is the approved rate for the project",
      display_rate: rate !== null ? money(rate) : null, discount: null,
      detail: rate === null
        ? "The cost sheet states no base rate, so there is nothing to compare."
        : `No approved rate is on file for ${rateKey || "this project"}.` };
  } else {
    // A rate below the approved one is a discount, not a fault - and a rate at or above it needs
    // no explaining either. This check is informational only now: it never fails the cost sheet,
    // it just says what it found.
    const lower = rate < approvedRate;
    const shortfallNum = r0((approvedRate - rate) * 100) / 100;
    const shortfall = money(shortfallNum);
    const discountAmt = (lower && a !== null) ? r0(shortfallNum * a * 100) / 100 : null;
    baseRateCheck = { kind: "baserate", pass: true,
      check: "The base rate is the approved rate for the project",
      expected: money(approvedRate), printed: money(rate),
      difference: lower ? shortfall : money(rate),
      // the cross-check (approved) rate when the document's own is lower, otherwise the document's
      // own (higher) rate - see the block comment above
      display_rate: lower ? money(approvedRate) : money(rate),
      discount: (lower && discountAmt !== null)
        ? { amount: money(discountAmt),
            detail: `${money(approvedRate)} - ${money(rate)} = ${shortfall} X ${money(a as number)} = ${money(discountAmt)}/-` }
        : null,
      detail: lower
        ? `${money(approvedRate)} - ${money(rate)} = ${shortfall}/-`
        : `${money(rate)}/sq.ft.` };
  }
  allChecks.push(baseRateCheck);

  /* The arithmetic rests on the checks that came out the same on every run of the same file - each
     sheet's own subtotals, its grand total, and area x rate. Net-against-gross is shown but not
     counted: it depends on the two sheets itemising the same way, which they do not always do.
     The base rate is counted separately too - it is not arithmetic, it is a comparison against a
     list, and it gets its own line on the cost sheet verdict. */
  const deciding = allChecks.filter((c) => c.kind !== "cross" && c.kind !== "baserate"
    && c.pass !== null);
  const sumsOk = sheets.length > 0 && deciding.length > 0 && deciding.every((c) => c.pass);

  const ids: any[] = Array.isArray(ex?.identity_documents) ? ex.identity_documents : [];
  const mobiles = Array.isArray(ex?.mobile_numbers) ? ex.mobile_numbers : [];
  const emails  = Array.isArray(ex?.emails) ? ex.emails : [];
  const parkRows = Array.isArray(ex?.parking_rows_in_cost_sheets) ? ex.parking_rows_in_cost_sheets : [];

  const mobCheck = checkMobiles(mobiles);
  const emlCheck = checkEmails(emails);
  const panCheck = checkPan(fields.customer_pan.value, ids);
  // Whether two spellings are the same string is not a judgement call, so the checker does not get
  // to decide it. A near miss overrules whatever ChatGPT concluded about KYC.
  const nameFaults = nameFaultsOn(fields.customer_name.value, ids);

  /* Realty Bucket's own record of this lead - see crmLeadLookup above for why mobile goes first
     and a bare name last, and why several rows come back ambiguous rather than guessed at.
     Independent of ChatGPT's own check below; needs only what Gemini already read. Only the
     mobile numbers this file already validated are tried, not whatever else the form printed. */
  const crmMobiles = Array.from(new Set(
    mobiles.map((m: any) => tidyMobile(m)).filter((d: string) => /^[6-9]\d{9}$/.test(d))
  ));
  const crmEmail = String(emails[0] || "").trim();
  const crmName = fields.customer_name.found ? String(fields.customer_name.value) : "";
  let crmBookingDateIso: string | null = null;
  {
    const m = fields.booking_date.found ? String(fields.booking_date.value).match(/^(\d{2})[\/-](\d{2})[\/-](\d{4})$/) : null;
    if (m) crmBookingDateIso = `${m[3]}-${m[2]}-${m[1]}`;
  }
  // Belt and braces on top of each try's own 6s clock: whatever crmLeadLookup ends up doing,
  // the whole check list is not going to wait past 10s to find out whether this line has an answer.
  let crmLead: any = null;
  try {
    crmLead = await Promise.race([
      crmLeadLookup(crmMobiles, crmEmail, crmName, crmBookingDateIso,
                    Array.isArray(ex?.co_applicants) ? ex.co_applicants : []),
      // 25s (was 10s): the names, each in four cases and then by surname, take more asks than mobile alone
      new Promise((resolve) => setTimeout(() => resolve(null), 25000)),
    ]);
  } catch (_e) { crmLead = null; }

  const evidence = {
    booking_form: {
      applicant_name: ex?.customer_name?.value ?? null,
      applicant_dob: ex?.customer_dob?.value ?? null,
      applicant_pan: ex?.customer_pan?.value ?? null,
      co_applicants_named_on_the_form: Array.isArray(ex?.co_applicants) ? ex.co_applicants : [],
      booking_date: fields.booking_date.found ? fields.booking_date.value : null,
      booking_date_found_in: dateFrom,
      booking_agent: ex?.booking_agent?.value ?? null,
    },
    // Asked for twice on purpose, so the two can be compared rather than assumed to agree.
    unit_in_booking_form: ex?.unit_in_booking_form ?? null,
    unit_in_cost_sheet:   ex?.unit_in_cost_sheet ?? null,
    parking_marked_on_booking_form: ex?.parking_choice ?? null,
    parking_rows_in_cost_sheets: parkRows,
    signature_pages: sigPages,
    cost_sheets_signed: perSheet.map((s) => ({ which: s.which, basis: s.basis, signed: s.signed })),
    identity_documents: ids,
    mobile_numbers: mobiles,
    emails,
    documents_seen: ex?.documents_seen ?? [],
    unreadable: ex?.unreadable ?? [],
    reader_notes: ex?.notes ?? "",
  };
  let gpt: any = null, gptErr = "";
  const t1 = Date.now();
  try { gpt = await chatgptCheck(evidence); } catch (e) { gptErr = String((e as any)?.message || e); }
  const gptMs = Date.now() - t1;

  const gptItem = (name: string) => {
    const it = (Array.isArray(gpt?.items) ? gpt.items : []).find((x: any) => normLabel(x?.item) === normLabel(name));
    if (!it) return null;
    const v = String(it.verdict || "").toUpperCase();
    return { verdict: v === "OK" ? "Ok" : (v === "NOT OK" ? "Not Ok" : "Unknown"),
             reason: (v === "OK" || v === "NOT OK") ? String(it.reason || "")
                   : ("could not be settled from the documents - " + String(it.reason || "")) };
  };
  // Anything code decided stands; ChatGPT is not consulted on it and cannot overrule it.
  const CODE: Record<string, any> = { "Mobile Number": mobCheck, "Email ID": emlCheck, "Pan Card No.": panCheck };
  /* NOTHING LEAVES HERE AS "Unknown". A check that could not be settled is not a pass, and printed
     beside a column of OKs anything other than NOT OK gets read as one. So a doubt costs a NOT OK
     and the reason says why - which is also what happens when the checker could not be reached at
     all. The distinction is kept in the reason, not in the verdict. */
  const item = (name: string) => {
    if (name === "KYC of Customer" && nameFaults.length) return "Not Ok";
    if (CODE[name]) return CODE[name].verdict === "Ok" ? "Ok" : "Not Ok";
    const g = gptItem(name);
    if (g) return g.verdict === "Ok" ? "Ok" : "Not Ok";
    return "Not Ok";
  };
  const why = (name: string) => {
    if (name === "KYC of Customer" && nameFaults.length) return nameFaults.join(" ");
    if (CODE[name]) return CODE[name].reason;
    return (gptItem(name)?.reason) || (gptErr ? ("the checker could not be reached: " + gptErr) : "");
  };

  const kycPeople = (Array.isArray(gpt?.kyc_people) ? gpt.kyc_people : []).map((p: any) => ({
    person: String(p?.person || "Unnamed"), relation: p?.relation ?? null,
    is_applicant: p?.is_applicant === true,
    aadhaar: p?.aadhaar === true, pan: p?.pan === true,
    name_matches: p?.name_matches ?? null, dob_matches: p?.dob_matches ?? null,
    pan_matches: p?.pan_matches ?? null, ok: p?.ok === true, reason: String(p?.reason || "") }));

  const itemChecks = ["KYC of Customer","Mobile Number","Email ID","Pan Card No.",
                      "Unit details","Signatures","Car Parking"]
    .map((n) => ({ item: n, verdict: item(n), reason: why(n),
                   checked_by: (CODE[n] || (n === "KYC of Customer" && nameFaults.length))
                     ? "JAIN-E" : (gptErr ? null : OMODEL) }));

  /* THE COST SHEET LINE COVERS THE COST SHEET. Its sums must add up, the parking it charges must be
     the parking the customer ticked, the flat it is drawn for must be the flat on the booking
     form, and the rate must be the approved one. All four are faults IN THE COST SHEET, so they
     belong on its line rather than each getting a row of its own on a form that has no room for
     them. Whichever failed is named. */
  const costParts = [
    { what: "the sums", ok: sumsOk,
      why: sheets.length ? "a subtotal, the grand total or area x rate does not come out"
                         : "no cost sheet was found in the file" },
    { what: "the car parking", ok: item("Car Parking") === "Ok", why: why("Car Parking") },
    { what: "the unit", ok: item("Unit details") === "Ok", why: why("Unit details") },
    { what: "the base rate", ok: baseRateCheck.pass !== false, why: baseRateCheck.detail },
  ];
  const costBad = costParts.filter((p) => !p.ok);
  const costVerdict = costBad.length ? "Not Ok" : "Ok";
  const costReason = costBad.length
    ? costBad.map((p) => `${p.what}: ${p.why}`).join(" ")
    : "Every subtotal, both grand totals and area x rate come out; the parking and the unit agree "
      + "with the booking form.";
  itemChecks.unshift({ item: "Cost Sheet", verdict: costVerdict, reason: costReason,
                       checked_by: "JAIN-E" });

  // Left blank for now, per request - showing the booking agent's name here read as wrong.
  const sourceValue = "";

  /* DOCUMENT QUALITY - a figure Gemini read but flagged as uncertain because of the scan itself
     (blur, low resolution, a fold, glare), not a figure it simply got wrong. A bad scan produces
     a confident-looking WRONG number just as easily as an obviously blank one, so this cannot be
     caught by any arithmetic or format check downstream - it has to be caught at the reading step,
     which is the only place that ever saw the original image. Reported the same way every other
     doubt on this sheet is: NOT OK, never a silent pass, so a person re-checks the original instead
     of trusting a number the reader itself was not sure of. */
  const uncertainFigures: any[] = Array.isArray(ex?.uncertain_figures) ? ex.uncertain_figures : [];
  // The independent second look - see qualityGate. Its verdict overrides the reader's own.
  const stdMode = await fetch(`${SB}/rest/v1/job_secrets?name=eq.booking_scan_standard&select=value`, { headers: HA })
    .then((r) => r.json()).then((r: any) => String(r?.[0]?.value || "report")).catch(() => "report");
  const gate = QUALITY_GATE_ON ? qualityGate(await lookP, fields, ex, stdMode === "enforce")
    : { verdict: "Good", reasons: [] as string[], bad: [] as string[], pages: [] as any[], figures: null, disagreements: [] as any[], off: true };
  /* The reader's own doubts count too: a figure it transcribed but was unsure of, when it is one of the
     important ones - name, unit, area, rate, money, PAN - sends the booking back like the second look's. */
  const IMPORTANT = /name|flat|block|tower|area|sba|carpet|built|rate|amount|total|price|consideration|pan/i;
  if (QUALITY_GATE_ON) for (const u of uncertainFigures) if (IMPORTANT.test(String(u?.field || ""))) {
    const why = `${u?.field} could not be read with confidence (${u?.found_in || "page unknown"}): ${u?.why || "scan unclear"} - read as "${u?.value ?? "?"}".`;
    gate.bad.push(why); gate.reasons.unshift(why); gate.verdict = "Bad";
  }
  const qualityVerdict = (uncertainFigures.length || gate.verdict !== "Good") ? "Not Ok" : "Ok";
  const qualityReason = [
    gate.verdict === "Bad" ? "BAD QUALITY - the booking is held and sent back for clearer scans." : "",
    ...gate.reasons,
    ...uncertainFigures.map((u: any) =>
      `${u?.field ?? "a figure"} (read as ${u?.value ?? "?"}, ${u?.found_in ?? "unknown page"}): ${u?.why ?? "the scan made it unclear"}`),
  ].filter(Boolean).join(" ") || (QUALITY_GATE_ON ? "Every page and every key figure was checked a second time and read clearly." : "The reader found no figure it was unsure of.");

  const concerns = Array.isArray(gpt?.concerns) ? gpt.concerns.slice() : [];
  if (!fields.booking_date.found)
    concerns.unshift("No booking date anywhere in the file - not in a dated field and not beside any signature.");
  for (const f of nameFaults) concerns.unshift(f);
  for (const u of uncertainFigures) concerns.unshift(
    `Document quality: ${u?.field ?? "a figure"} was hard to read (${u?.why ?? "scan quality"}) - `
    + `verify ${u?.value ?? "the transcribed value"} against the original before relying on it.`);
  for (const r of [...gate.reasons].reverse()) concerns.unshift(`Quality check: ${r}`);

  /* THE PARKING VALUE on the check list says which kind as well as how much, because the form's own
     label is now just "PARKING" - it no longer presumes covered.

     THIS IS DISPLAY ONLY - it does not touch the Car Parking verdict below, which still compares
     what the booking form itself shows against what the cost sheet charges and can still say NOT
     OK. But when the booking form's own tick cannot be read, the cost sheet itself is not silent -
     it names a kind and an amount, and a person reading the check list is better served seeing
     what is actually being charged than a blank "NIL" that reads as nothing having been charged at
     all. Only used when exactly one cost sheet row charges for parking and its wording says which
     kind - two rows, or a row that just says "car parking" with no kind, is genuinely ambiguous and
     stays blank rather than guessed at. */
  let parkKind = String(ex?.parking_choice?.value || "").toUpperCase();
  let parkAmt = num(fields.covered_parking.value);
  if (parkAmt === null) {
    if (parkKind === "COVERED" || parkKind === "OPEN") {
      /* Indrasish Deb's booking form ticked Covered plainly, but left the form's OWN money field
         for it blank - the Rs.5,00,000 lives only on the cost sheet's "1-Covered Car Parking"
         row. The kind was already settled, so the old condition below (which only fires when the
         kind is STILL unclear) never ran, and the checklist printed a bare "COVERED" with no
         figure - which the client then shows as "COVERED Parking : NIL", reading as though
         nothing had been charged. Once the kind is known, take the amount from whichever cost
         sheet row charges for that SAME kind - never a mismatched one - so a clear tick with a
         blank form field still shows what was actually charged. */
      const match = parkRows.find((r: any) => r?.says === parkKind);
      if (match) parkAmt = num(match.amount);
    } else if (parkRows.length === 1 && (parkRows[0]?.says === "COVERED" || parkRows[0]?.says === "OPEN")) {
      // The booking form's own tick is unclear, but exactly one cost sheet row names a kind -
      // take both the kind and the amount from it.
      parkKind = parkRows[0].says;
      parkAmt = num(parkRows[0].amount);
    }
  }
  const parkingValue = parkAmt !== null
    ? ((parkKind === "COVERED" || parkKind === "OPEN") ? `${parkKind} ${money(parkAmt)}` : money(parkAmt))
    : (parkKind === "COVERED" || parkKind === "OPEN" ? parkKind : "NIL");

  /* THE APPLICANT'S AADHAAR, IN FULL, because the agreement states it and a deed cannot carry a
     masked number. Everywhere else in this file an id number is compared and then thrown away,
     and that still holds for everyone else's cards: only the card that belongs to the APPLICANT
     is kept, matched on the name, and only the Aadhaar. A relative's or a co-applicant's card is
     masked as before.

     A MISSPELT CARD STILL GIVES UP ITS NUMBER, but it does not pass. Arup Bhawal's own Aadhaar
     reads "Arup Bhowal", and holding the number back left the draft with a blank for somebody to
     copy in by hand - which is how a number gets mistyped, and it fixed nothing, because the
     spelling still had to be sorted out either way. So the number is taken and the fault is
     reported: KYC reads NOT OK, the check list names both spellings, and whoever settles the deed
     sees the difference. Reporting and withholding are not the same lever, and only one of them
     has to be pulled.

     A DIFFERENT PERSON'S CARD IS STILL NEVER TAKEN. Only the applicant's own name counts, exactly
     or within a letter or two of it - a co-applicant's or a relative's is nowhere near that close
     and stays masked, as Kakan Saha's and Aditi Pashari's both do.

     This is a deliberate change of posture, asked for so the agreement can be produced without
     someone copying the number across by hand. It means a booking record now holds one Aadhaar
     number; that is worth knowing rather than discovering.

     THE NUMBER STILL HAS TO BE TWELVE CLEAN DIGITS, OR A CARD THAT IS DELIBERATELY MASKED, to be
     taken. Aadhaar has no other shape than twelve digits - a stray character is the scan, not the
     number, and that failure still goes to the same concern it always did. But a great many cards
     (any e-Aadhaar download, the mAadhaar app) are printed by UIDAI itself showing only the last
     four digits, with the first eight replaced by X's - "XXXX XXXX 1234" - and that is not a bad
     scan, it is the number the card actually carries. Refusing it the same way as a genuinely
     unreadable one left a masked card's holder worse off than someone whose Aadhaar just failed to
     transcribe, so a masked card is recognised and its printed form - X's and all - is taken as the
     applicant's Aadhaar number exactly as it would be taken for the agreement by hand. */
  const maskedAadhaar = (raw: unknown): string | null => {
    const m = String(raw ?? "").toUpperCase().replace(/\s+/g, "").match(/^[X*]{8}(\d{4})$/);
    return m ? `XXXX XXXX ${m[1]}` : null;
  };
  const applicantAadhaarCards = ids
    .filter((d: any) => String(d?.doc_type || "").toUpperCase() === "AADHAAR")
    .filter((d: any) => sameName(d?.name_on_card, fields.customer_name.value)
                     || nearName(d?.name_on_card, fields.customer_name.value));
  const applicantAadhaar = applicantAadhaarCards
    .map((d: any) => {
      // stripped to digits only, not just whitespace - printed Aadhaar numbers are grouped with
      // spaces, sometimes with a hyphen instead, and either has to come off before the length counts
      const digits = String(d?.id_number ?? "").replace(/[^0-9]/g, "");
      if (/^\d{12}$/.test(digits)) return digits;
      return maskedAadhaar(d?.id_number);
    })
    .filter((v: string | null): v is string => !!v)[0] || null;
  if (!applicantAadhaar && applicantAadhaarCards.length)
    concerns.push("An Aadhaar card in the applicant's name was found" +
      (applicantAadhaarCards[0]?.found_in ? " (" + applicantAadhaarCards[0].found_in + ")" : "") +
      ", but the number on it did not read as twelve clean digits - check the scan and enter it on the agreement by hand.");

  // The apartment's own price, net and gross, for the allotment letter.
  const netFP = flatAndParking(netSheet || sheets[0] || null);
  const grossFP = flatAndParking(grossSheet || null);

  // Dream World City's booking documents essentially never state a Carpet Area or a Built-Up
  // Area - see dwcAreaLookup above - so each is only reached for when Gemini's own reading of it
  // came back null; a document that DOES state one (the exception, not the rule) still wins.
  let dwcArea = { carpet_sqft: null as number | null, builtup_sqft: null as number | null };
  if (proj === "Dream World City" && (ex?.carpet_area?.value == null || ex?.unit_in_cost_sheet?.builtup_sqft == null))
    dwcArea = await dwcAreaLookup(fields.block.value, fields.floor.value, fields.flat.value);

  /* What the check list's "Booked in CRM" line actually says. Ambiguous is reported as exactly
     that, never as one of the candidates picked at random - see crmLeadLookup. */
  const crmLine = !crmLead
    ? (fields.lead_id_on_form.found ? String(fields.lead_id_on_form.value) : "-- not found in CRM --")
    : crmLead.ambiguous ? `-- ${crmLead.candidates} leads match (by ${crmLead.matched_by}); check manually --`
    : String(crmLead.lead_id ?? "--") + (crmLead.source ? ` (${crmLead.source})` : "");

  return {
    ok: true,
    instance: { case_id: kase.id, case_no: kase.case_no, raised_by: kase.created_by },
    read: { model, gemini_ms: geminiMs, checker: gptErr ? null : OMODEL, checker_ms: gptMs,
            checker_error: gptErr || null, files: fetched,
            documents_seen: ex?.documents_seen ?? [], unreadable: ex?.unreadable ?? [] },
    header: { date: istToday(), post_sales_incharge: "MS. PALLABITA GHOSH" },
    fields,
    parking_value: parkingValue,
    booking_date_found_in: dateFrom,
    co_applicants: Array.isArray(ex?.co_applicants) ? ex.co_applicants : [],
    // every card whose name is nearly, but not exactly, the applicant's - see nameFaultsOn
    name_faults: nameFaults,
    /* Everything the two customer letters need that the check list has no use for. Kept in one
       place so they read from the same stored reading as the check list and the three can never
       disagree about who bought what. */
    letter: {
      allottees: (Array.isArray(ex?.allottees) ? ex.allottees : [])
        .map((p: any) => ({ salutation: p?.salutation ?? null, name: p?.name ?? null }))
        .filter((p: any) => String(p.name ?? "").trim()),
      /* The place comes from the business's own list first. A booking form writes it loosely or
         leaves it out entirely - Anindita's did - and this goes on a letter to a customer. */
      locality: (proj && PROJECT_PLACE[proj]) || ex?.project_locality?.value || null,
      locality_on_the_form: ex?.project_locality?.value ?? null,
      address: (Array.isArray(ex?.customer_address?.lines) ? ex.customer_address.lines : [])
        .map((l: any) => String(l ?? "").trim()).filter(Boolean),
      pin: ex?.customer_address?.pin ?? null,
      addressed_to: ex?.addressed_to?.company ?? null,
      token: { value: num(ex?.token_amount?.value), in_words: ex?.token_amount?.in_words ?? null,
               as_printed: ex?.token_amount?.as_printed ?? null,
               source: tokenSource, payments: tokenPayments },
      // net and gross for the apartment and its parking, which is what the allotment letter quotes
      price: { flat_net: netFP.flat, flat_gross: grossFP.flat,
               parking_net: netFP.parking, parking_gross: grossFP.parking,
               // the sheet's own total of the two, when it prints one
               total_net: netFP.total, total_gross: grossFP.total },
    },
    /* The agreement quotes the cost sheet's Built-Up area, which nothing else here uses. Carried
       as its own field rather than left inside `unit` so the document does not have to know how
       the unit comparison is shaped. Carpet area is read from wherever in the file it actually
       turned up - see carpet_area in the prompt - not scoped to the cost sheet the way builtup_sqft
       is, since most files print it somewhere else instead; for Dream World City, whose documents
       essentially never state either figure, dwcArea (see above) fills whichever gap is open from
       the sanctioned-plan lookup instead. Purely informational either way: never checked against
       anything, just carried through to the agreement when it is there. */
    unit_areas: { builtup_sqft: numText(ex?.unit_in_cost_sheet?.builtup_sqft) ?? dwcArea.builtup_sqft,
                  carpet_sqft: numText(ex?.carpet_area?.value) ?? dwcArea.carpet_sqft },
    // The cost sheet's own Unit Price row - area x base rate, on its own, before PLC/FLC/parking.
    // Kept as a plain number, not a money string, because the Market Valuation Sheet check reads
    // this back at print time - long after this reading was stored - to judge a figure Cowork
    // writes into the booking_audits row separately (see wfBookingReading in accountability.js).
    unit_price: up.amount,
    // the applicant's own Aadhaar, for the agreement; null when no card of theirs is in the file,
    // or when one was found but its number would not read as twelve clean digits (see concerns)
    applicant_aadhaar: applicantAadhaar,
    // Realty Bucket's own record of this lead, or null when none of mobile/email/name found one -
    // see crmLeadLookup. The check list's own line is in checklist["Booked in CRM - Lead ID"].
    crm_lead: crmLead,
    /* The cost sheet's payment schedule, for the agreement's Part II. Kept as printed - the
       percentages and the gross amounts are the sheet's own, not worked out here. */
    payment_schedule: (Array.isArray(ex?.payment_schedule) ? ex.payment_schedule : [])
      .map((r: any) => ({ milestone: r?.milestone ?? null, percent: num(r?.percent),
                          less_booking: r?.less_booking === true, amount: num(r?.amount) }))
      .filter((r: any) => String(r.milestone ?? "").trim()),
    unit: { booking_form: ex?.unit_in_booking_form ?? null, cost_sheet: ex?.unit_in_cost_sheet ?? null,
            comparison: Array.isArray(gpt?.unit_check) ? gpt.unit_check : [] },
    signatures: { pages: sigPages, summary: gpt?.signature_summary ?? null,
                  verdict: item("Signatures"), reason: why("Signatures") },
    parking: { marked: ex?.parking_choice ?? null, rows: parkRows, check: gpt?.parking_check ?? null,
               verdict: item("Car Parking"), reason: why("Car Parking") },
    validation: { mobile: mobCheck, email: emlCheck, pan: panCheck },
    cost_sheet_verdict: { verdict: costVerdict, reason: costReason, parts: costParts },
    cost_sheets: perSheet,
    gst: gst ? { rates_found: gst.rates, lines: gst.lines } : null,
    arithmetic: allChecks,
    item_checks: itemChecks,
    concerns,
    uncertain_figures: uncertainFigures,
    document_quality: { verdict: qualityVerdict, reason: qualityReason },
    // Good / Needs check / Bad - "Bad" holds the booking (see qualityGate, sendBackForQuality).
    quality_gate: { verdict: gate.verdict, reasons: gate.reasons, bad: gate.bad, disagreements: gate.disagreements,
                    pages: gate.pages, checked_at: new Date().toISOString(), off: !QUALITY_GATE_ON },
    kyc: {
      people: kycPeople, mobile_numbers: mobiles, emails,
      documents: ids.map((d: any) => ({ doc_type: d?.doc_type ?? null, name_on_card: d?.name_on_card ?? null,
        dob_on_card: d?.dob_on_card ?? null, number: mask(d?.id_number),
        relation: d?.relation_to_customer ?? null, found_in: d?.found_in ?? null })),
    },
    checklist: {
      // Car parking and the unit are not lines of their own; they are part of this one.
      "Cost Sheet": costVerdict,
      "Market valuation Sheet": "-- skipped --",
      "KYC of Customer": item("KYC of Customer"),
      "Mobile Number": item("Mobile Number"),
      "Email ID": item("Email ID"),
      "Pan Card No.": item("Pan Card No."),
      "Source": sourceValue,
      "Booked in CRM - Lead ID": crmLine,
      "Booking Date": fields.booking_date.found ? String(fields.booking_date.value) : "--",
      "Payment Plan": fields.payment_plan.found ? String(fields.payment_plan.value) : "AS PER COST SHEET",
      // Left blank for now, per request - same reasoning as Source above.
      "Discount Approved": "",
      "Signatures": item("Signatures"),
      "Document Quality": qualityVerdict,
    },
    notes: ex?.notes ?? "",
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);

  let body: any = {};
  try { body = await req.json(); } catch (_) { /* validated below */ }

  const secret = req.headers.get("x-audit-secret") || "";
  let ok = false, viaSecret = false;
  if (secret) {
    const r = await fetch(`${SB}/rest/v1/job_secrets?name=eq.booking_audit&select=value`, { headers: HA });
    const rows = await r.json().catch(() => []);
    ok = viaSecret = Array.isArray(rows) && rows[0]?.value === secret;
  }
  if (!ok) {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (token) {
      const who = await fetch(`${SB}/auth/v1/user`,
        { headers: { Authorization: `Bearer ${token}`, apikey: Deno.env.get("SUPABASE_ANON_KEY")! } });
      ok = who.ok;
    }
  }
  if (!ok) return j({ error: "unauthorized" }, 401);

  const model = String(body?.model || DEFAULT_MODEL);

  if (body?.work) {
    if (!viaSecret) return j({ error: "the queue is only worked by the job" }, 403);
    let id: number | null = null;
    try { id = await rpc("booking_audit_claim", {}); }
    catch (e) { return j({ error: "could not claim a booking", detail: String(e) }, 500); }
    if (!id) return j({ ok: true, idle: true, message: "nothing waiting to be read" });
    /* IN THE BACKGROUND (6 Nov 2026). A big file's reading with its second look takes 80-150 seconds -
       right at the 150 a request may stay open, and three test reads were cut off there with a 504.
       So the job answers at once and the reading, the save and any send-back carry on behind it
       (EdgeRuntime.waitUntil), as legal-ocr-batch already does. */
    const job = async () => {
      let res: any;
      try { res = await audit(Number(id), model); }
      catch (e) { res = { error: `the reader threw: ${String((e as any)?.message || e)}` }; }
      try {
        await rpc("booking_audit_finish", { p_case_id: Number(id),
          p_result: res?.ok ? res : null, p_model: model, p_error: res?.ok ? null : String(res?.error || "failed") });
      } catch (e) { console.error("[booking-audit] could not store " + id + ": " + String(e)); return; }
      if (res?.ok && res?.quality_gate?.verdict === "Bad") {
        try { console.log("[booking-audit] " + id + ": " + await sendBackForQuality(Number(id), res.quality_gate.bad ?? res.quality_gate.reasons ?? [])); }
        catch (e) { console.error("[booking-audit] send-back failed for " + id + ": " + String((e as any)?.message || e)); }
      }
    };
    const wu = (globalThis as any).EdgeRuntime?.waitUntil;
    if (wu) { (globalThis as any).EdgeRuntime.waitUntil(job()); return j({ ok: true, case_id: id, background: true }); }
    await job();
    return j({ ok: true, case_id: id, stored: true });
  }

  /* LOOK AGAIN LATER (8 Dec 2026). Nirmal Ghosh's form was read on 7 Dec; his lead was booked in the CRM on
     8 Dec - so at reading time there was nothing to find, though the form's phone and email match it exactly.
     The job asks again for every form read in the last 45 days that still has no Lead ID, using only what the
     reading already stored (every valid phone, every email, applicant and co-applicant names, booking date).
     Only a single clear match is written, through acc.booking_audit_set_crm_lead, which touches crm_lead and
     the check-list line alone and fires no trigger (no Welcome Letter, no webhook). Nothing is read again by
     Gemini, nothing is removed. */
  if (body?.crm_recheck) {
    if (!viaSecret) return j({ error: "the CRM re-check is only run by the job" }, 403);
    const days = Math.min(Math.max(Number(body?.days || 45), 1), 120);
    const r = await fetch(`${SB}/rest/v1/booking_audits?status=eq.done&finished_at=gte.${new Date(Date.now() - days * 864e5).toISOString()}&select=case_id,result`, { headers: HA });
    const rows = await r.json().catch(() => []);
    const out: any[] = [];
    // A dry run answers in the request (2 min at most); the real run carries on in the background (5 min).
    const cap = body?.dry ? 120000 : 300000;
    const recheck = async () => {
    const t0 = Date.now();
    for (const row of Array.isArray(rows) ? rows : []) {
      if (Date.now() - t0 > cap) { out.push({ stopped: "time" }); break; }
      const res = row?.result || {};
      if (!res?.ok || res?.crm_lead?.lead_id) continue;
      const v = res?.validation || {};
      const mobs = Array.from(new Set((v?.mobile?.numbers || []).filter((n: any) => n?.valid)
        .map((n: any) => tidyMobile(n?.printed)).filter((d: string) => /^[6-9]\d{9}$/.test(d)))) as string[];
      const email = String((v?.email?.addresses || []).find((a: any) => a?.valid)?.printed || "").trim().toLowerCase();
      const name = String(res?.fields?.customer_name?.value || "");
      const m = String(res?.fields?.booking_date?.value || "").match(/^(\d{2})[\/-](\d{2})[\/-](\d{4})$/);
      let lead: any = null;
      try {
        lead = await Promise.race([crmLeadLookup(mobs, email, name, m ? `${m[3]}-${m[2]}-${m[1]}` : null,
          Array.isArray(res?.co_applicants) ? res.co_applicants : []), new Promise((ok) => setTimeout(() => ok(null), 25000))]);
      } catch (_e) { lead = null; }
      if (!lead?.lead_id || lead.ambiguous) { out.push({ case_id: row.case_id, found: false, why: lead?.ambiguous ? lead.matched_by : null }); continue; }
      const stored = { ...lead, rechecked: new Date().toISOString() };
      const line = String(lead.lead_id) + (lead.source ? ` (${lead.source})` : "");
      if (!body?.dry) {
        try { await rpc("booking_audit_set_crm_lead", { p_case_id: Number(row.case_id), p_lead: stored, p_line: line }); }
        catch (e) { out.push({ case_id: row.case_id, error: String(e) }); continue; }
      }
      out.push({ case_id: row.case_id, found: true, lead_id: lead.lead_id, matched_by: lead.matched_by, written: !body?.dry });
    }
    console.log("[booking-audit] crm_recheck " + JSON.stringify(out.filter((o) => o.found || o.error || o.stopped)));
    };
    const wu = (globalThis as any).EdgeRuntime?.waitUntil;
    if (!body?.dry && wu) { (globalThis as any).EdgeRuntime.waitUntil(recheck()); return j({ ok: true, days, background: true }); }
    await recheck();
    return j({ ok: true, days, results: out });
  }

  const caseId = Number(body?.case_id || 0);
  if (!caseId) return j({ error: "case_id is required" }, 400);
  if (body?.email_reread) {
    if (!viaSecret) return j({ error: "the email re-read is only run by the job" }, 403);
    const bounced = String(body?.bounced || "").trim().toLowerCase();
    if (!bounced) return j({ error: "bounced is required" }, 400);
    try { return j(await emailReread(caseId, bounced, model)); }
    catch (e) { return j({ error: String((e as any)?.message || e) }, 500); }
  }
  if (body?.token_reread) {
    if (!viaSecret) return j({ error: "the booking amount re-read is only run by the job" }, 403);
    try { return j(await tokenReread(caseId, model)); }
    catch (e) { return j({ error: String((e as any)?.message || e) }, 500); }
  }
  if (body?.parking_probe) {
    const variants = Array.isArray(body?.variants) && body.variants.length ? body.variants.slice(0, 6)
      : [{ resolution: null }];
    return j(await parkingProbe(caseId, variants));
  }

  // A re-read that is stored runs in the background too - see the job above.
  if (body?.store && body?.probe !== true && (globalThis as any).EdgeRuntime?.waitUntil) {
    (globalThis as any).EdgeRuntime.waitUntil((async () => {
      let r: any;
      try { r = await audit(caseId, model); } catch (e) { r = { error: `the reader threw: ${String((e as any)?.message || e)}` }; }
      try { await rpc("booking_audit_finish", { p_case_id: caseId, p_result: r?.ok ? r : null, p_model: model,
                                                p_error: r?.ok ? null : String(r?.error || "failed") }); }
      catch (e) { console.error("[booking-audit] could not store " + caseId + ": " + String(e)); }
    })());
    return j({ ok: true, case_id: caseId, background: true });
  }

  let res: any;
  try { res = await audit(caseId, model, body?.probe === true); }
  catch (e) { res = { error: `the reader threw: ${String((e as any)?.message || e)}` }; }

  if (body?.store) {
    try {
      await rpc("booking_audit_finish", { p_case_id: caseId,
        p_result: res?.ok ? res : null, p_model: model, p_error: res?.ok ? null : String(res?.error || "failed") });
    } catch (_e) { /* the reading still goes back to the caller */ }
  }
  return res?.ok ? j(res) : j(res, 502);
});
