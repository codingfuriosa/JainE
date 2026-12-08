// S3 RECOVER (8 Dec 2026). Booking Form Flow cases 58 and 60 were deleted (their PDFs were purged from S3 by
// wfPurgeCaseFiles) and the database was then restored from the morning backup, so the cases point at files that are gone.
// If the bucket keeps versions, a deleted file is only hidden behind a "delete marker" and its last version can be copied back.
// Super admins only.
//   {action:'check', keys:[...]}   -> bucket versioning state + the versions / delete markers of each key (read-only)
//   {action:'restore', keys:[...]} -> copies each key's newest real version back as the current file
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import { createClient } from "npm:@supabase/supabase-js@2";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const tags = (xml: string, tag: string) => [...xml.matchAll(new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "g"))].map((m) => m[1]);
const val = (xml: string, tag: string) => (xml.match(new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">")) || [])[1] || null;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const URL_ = Deno.env.get("SUPABASE_URL")!;
  const user = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: u } = await user.auth.getUser();
  const email = (u?.user?.email || "").toLowerCase();
  if (!email) return j({ error: "Please sign in again" }, 401);
  const { data: perm } = await user.schema("adm").from("user_permissions").select("super_admin").ilike("email", email).maybeSingle();
  if (!perm?.super_admin) return j({ error: "Super admins only" }, 403);
  const bucket = Deno.env.get("S3_BUCKET")!, region = Deno.env.get("S3_REGION")!;
  const aws = new AwsClient({ accessKeyId: Deno.env.get("AWS_ACCESS_KEY_ID")!, secretAccessKey: Deno.env.get("AWS_SECRET_ACCESS_KEY")!, region, service: "s3" });
  const base = `https://${bucket}.s3.${region}.amazonaws.com`;
  const b: any = await req.json().catch(() => ({}));
  const keys: string[] = (Array.isArray(b.keys) ? b.keys : []).slice(0, 20).map((k: string) => String(k).replace(/^s3:/, "").replace(/^\/+/, ""));
  try {
    const vr = await aws.fetch(base + "/?versioning");
    const vxml = await vr.text();
    const versioning = vr.ok ? (val(vxml, "Status") || "Never enabled") : ("cannot read (" + vr.status + ")");
    const out: any[] = [];
    for (const k of keys) {
      const lr = await aws.fetch(base + "/?versions&prefix=" + encodeURIComponent(k));
      const x = await lr.text();
      if (!lr.ok) { out.push({ key: k, error: "list versions " + lr.status + " " + x.slice(0, 200) }); continue; }
      const vers = tags(x, "Version").map((v) => ({ id: val(v, "VersionId"), latest: val(v, "IsLatest") === "true", at: val(v, "LastModified"), size: Number(val(v, "Size") || 0), key: val(v, "Key") })).filter((v) => v.key === k);
      const marks = tags(x, "DeleteMarker").map((v) => ({ id: val(v, "VersionId"), latest: val(v, "IsLatest") === "true", at: val(v, "LastModified"), key: val(v, "Key") })).filter((v) => v.key === k);
      const row: any = { key: k, versions: vers, delete_markers: marks };
      if (b.action === "restore" && vers.length) {
        const best = vers.sort((a, z) => String(z.at).localeCompare(String(a.at)))[0];
        const enc = k.split("/").map(encodeURIComponent).join("/");
        const cr = await aws.fetch(base + "/" + enc, { method: "PUT", headers: { "x-amz-copy-source": "/" + bucket + "/" + enc + "?versionId=" + encodeURIComponent(best.id || "") } });
        row.restored = cr.ok ? best : { error: cr.status + " " + (await cr.text()).slice(0, 200) };
      }
      out.push(row);
    }
    return j({ versioning, files: out });
  } catch (e) { return j({ error: String((e as Error).message || e) }, 500); }
});
