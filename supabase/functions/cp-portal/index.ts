// cp-portal - the Channel Partner public portal's only door (cp.html), 27 Nov 2026.
// PUBLIC (verify_jwt off): CPs have no login. The page sends the token from its link (kept in the URL fragment, so it is
// never in a server log as a URL); this function hashes it and asks the database, which checks on EVERY request that the
// portal exists and is Enabled, works out the CP itself and returns only allowlisted fields (cpm.portal_data).
//   {action:"data", t}        -> the CP's portal data, or 404 if the link is wrong or switched off
//   {action:"file", t, ref}   -> a 5-minute signed link to one file that belongs to this CP (or a published project file)
// No Supabase key or service key ever reaches the browser.
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";

const SB = Deno.env.get("SUPABASE_URL")!, SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const H = { apikey: SRV, Authorization: "Bearer " + SRV, "Content-Type": "application/json", "Content-Profile": "cpm", "Accept-Profile": "cpm" };
const TOKEN = /^[A-Za-z0-9_-]{40,60}$/;

async function sha256(s: string) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
async function rpc(fn: string, args: unknown) {
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, { method: "POST", headers: H, body: JSON.stringify(args) });
  const t = await r.text();
  if (!r.ok) { if (/rate/.test(t)) throw new Error("rate"); throw new Error(fn + " " + r.status + " " + t.slice(0, 200)); }
  return t ? JSON.parse(t) : null;
}
const aws = () => {
  const bucket = Deno.env.get("S3_BUCKET"), region = Deno.env.get("S3_REGION"), ak = Deno.env.get("AWS_ACCESS_KEY_ID"), sk = Deno.env.get("AWS_SECRET_ACCESS_KEY");
  return bucket && region && ak && sk ? { bucket, region, c: new AwsClient({ accessKeyId: ak, secretAccessKey: sk, region, service: "s3" }) } : null;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "method not allowed" }, 405);
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown", agent = (req.headers.get("user-agent") || "").slice(0, 120);
  try {
    const b = await req.json().catch(() => ({}));
    const t = String(b.t || "");
    if (!TOKEN.test(t)) return j({ error: "This link is not valid." }, 404);
    const h = await sha256(t);
    if (b.action === "data") {
      const d = await rpc("portal_data", { p_hash: h, p_ip: ip, p_agent: agent });
      if (!d) return j({ error: "This link is not active. Please contact the Jain Group CP Team." }, 404);
      return j({ ok: true, ...d });
    }
    if (b.action === "file") {
      const path = await rpc("portal_file", { p_hash: h, p_ref: String(b.ref || "").slice(0, 80), p_ip: ip });
      if (!path || !/^s3:/.test(path)) return j({ error: "File not available." }, 404);
      const a = aws(); if (!a) return j({ error: "File not available." }, 500);
      const key = path.slice(3);
      const u = new URL(`https://${a.bucket}.s3.${a.region}.amazonaws.com/${key.split("/").map(encodeURIComponent).join("/")}`);
      u.searchParams.set("X-Amz-Expires", "300");
      const signed = await a.c.sign(u.toString(), { method: "GET", aws: { signQuery: true } });
      return j({ ok: true, url: signed.url });
    }
    return j({ error: "unknown action" }, 400);
  } catch (e) {
    if (String((e as Error).message) === "rate") return j({ error: "Too many requests. Please wait a minute." }, 429);
    console.error(e); return j({ error: "Something went wrong. Please try again." }, 500);
  }
});
