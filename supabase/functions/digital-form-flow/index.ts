/* digital-form-flow (4 Dec 2026, Ayush): every submitted Digital Booking Form registers itself as a case of the Booking Form Flow (flow 41,
   "Receiving Booking Form"), raised by "Digital Booking Form" - not by a Sales Executive. There is no Send back on the first step of such a case
   (hidden in accountability.js, refused by acc.wf_reject).

   WHY A FUNCTION OF ITS OWN, AND A SWEEPER. booking-form-public is the live customer form and the Thank You email; nothing here may ever slow or
   break it. So it knows nothing of this. A cron job (digital-booking-register-flow, every minute) calls register_all here with the ads job secret;
   a form is picked up when its Responses PDF has been built (confirm_mail.pdf) - or after 10 minutes without one, with its documents alone.

   WHAT THE CASE HOLDS. One "Attachment" detail, files as comma-separated s3: paths exactly like a form Sales uploads, so the booking check list
   (which reads every file of the case: cost sheet, PAN, Aadhaar, proof of payment) works on it unchanged. The Responses PDF goes first and is COPIED,
   inside the file store, to a name carrying the customer, block and flat - the task is named from the first file's name (acc.wf_task_desc_booking).
   acc.wf_create_digital_booking_case makes the case and is idempotent: one case per form, however often this runs.

   Secret only (x-ads-secret = acc.job_secrets ads_daily). Actions: register_all | register {form_id}. */
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";

const SB = Deno.env.get("SUPABASE_URL")!, SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const H = { apikey: SRV, Authorization: "Bearer " + SRV, "Content-Type": "application/json" };
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const FROM = "2026-12-04T00:00:00+05:30";   // forms submitted before this are never registered here
const WAIT_PDF_MS = 10 * 60_000;

async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB}/rest/v1/${path}`, { ...init, headers: { ...H, "Accept-Profile": "acc", "Content-Profile": "acc", ...(init.headers || {}) } });
  const t = await r.text();
  if (!r.ok) throw new Error(`db ${path.split("?")[0]} ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
const clean = (v: unknown, max = 300) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : "");
const awsClient = () => {
  const bucket = Deno.env.get("S3_BUCKET"), region = Deno.env.get("S3_REGION");
  const ak = Deno.env.get("AWS_ACCESS_KEY_ID"), sk = Deno.env.get("AWS_SECRET_ACCESS_KEY");
  if (!bucket || !region || !ak || !sk) return null;
  return { bucket, region, aws: new AwsClient({ accessKeyId: ak, secretAccessKey: sk, region, service: "s3" }) };
};
const s3url = (c: { bucket: string; region: string }, key: string) => `https://${c.bucket}.s3.${c.region}.amazonaws.com/${key.split("/").map(encodeURIComponent).join("/")}`;

async function registerFlowCase(link: any, f: any, pdfPath: string | null) {
  const c3 = awsClient(); if (!c3) throw new Error("The file store is not connected.");
  const d = f.data || {};
  const apps = Array.isArray(d.applicants) ? d.applicants : [];
  const nm = apps.map((a: any) => clean(a?.full_name, 60)).filter(Boolean).join(" ") || String(f.ref_no || "form");
  const unit = [d.flat?.block, d.flat?.flat_no].map((x: unknown) => clean(String(x ?? ""), 20)).filter(Boolean).join(" ");
  const paths: string[] = [];
  if (pdfPath) {
    const src = String(pdfPath).replace(/^s3:/, "");
    const dst = `portal/accountability/flow-events/41/${Date.now()}_dbf_${(nm + " " + unit).replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 90)}.pdf`;
    const cp = await c3.aws.fetch(s3url(c3, dst), { method: "PUT", headers: { "x-amz-copy-source": `/${c3.bucket}/${src.split("/").map(encodeURIComponent).join("/")}` } });
    const body = await cp.text();
    if (cp.ok && body.includes("CopyObjectResult")) paths.push("s3:" + dst);
    else { console.error("copy responses pdf", cp.status, body.slice(0, 200)); paths.push("s3:" + src); }   // still attached, under its stored name
  }
  const cost = link?.prefill?.cost_sheet?.path; if (cost) paths.push(String(cost));
  for (const x of (Array.isArray(f.files) ? f.files : [])) if (x && x.path && String(x.path).startsWith("s3:")) paths.push(String(x.path));
  if (!paths.length) throw new Error("There is nothing to attach to the case.");
  const id = await db("rpc/wf_create_digital_booking_case", { method: "POST", body: JSON.stringify({ p_form_id: f.id, p_attachment: paths.join(",") }) });
  return { form: f.ref_no, case_id: id, files: paths.length, pdf: !!pdfPath };
}

async function registerOne(f: any) {
  const lk = f.link_id ? await db(`digital_booking_links?select=id,prefill&id=eq.${f.link_id}&limit=1`) : null;
  return await registerFlowCase(lk && lk[0] ? lk[0] : null, f, f.confirm_mail?.pdf?.path || null);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);
  const sec = req.headers.get("x-ads-secret") || "";
  const sr = sec ? await db("job_secrets?select=value&name=eq.ads_daily&limit=1").catch(() => null) : null;
  if (!(sr && sr[0] && sr[0].value === sec)) return j({ error: "Not allowed." }, 403);
  const b: any = await req.json().catch(() => ({}));
  const cols = "id,ref_no,data,files,confirm_mail,submitted_at,link_id";
  try {
    if (b.action === "register") {
      const rows = await db(`digital_booking_forms?select=${cols}&id=eq.${encodeURIComponent(String(b.form_id || ""))}&limit=1`);
      if (!rows || !rows[0]) return j({ error: "Form not found." }, 404);
      return j({ ok: true, ...(await registerOne(rows[0])) });
    }
    if (b.action === "register_all") {
      const rows = await db(`digital_booking_forms?select=${cols}&flow_case_id=is.null&submitted_at=gt.${encodeURIComponent(FROM)}&order=submitted_at.asc&limit=5`);
      const out: any[] = [];
      for (const f of rows || []) {
        const ready = !!f.confirm_mail?.pdf?.path || Date.now() - Date.parse(f.submitted_at) > WAIT_PDF_MS;
        if (!ready) { out.push({ form: f.ref_no, waiting: true }); continue; }
        try { out.push(await registerOne(f)); } catch (e) { console.error("register", f.ref_no, e); out.push({ form: f.ref_no, error: String((e as Error)?.message || e).slice(0, 200) }); }
      }
      return j({ ok: true, checked: (rows || []).length, out });
    }
    return j({ error: "unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return j({ ok: false, error: String((e as Error)?.message || e).slice(0, 200) }, 500);
  }
});
