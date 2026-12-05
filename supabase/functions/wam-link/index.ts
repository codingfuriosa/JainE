// WHATSAPP MONITORING - tracked website buttons (4 Dec 2026). A template's website button points at
// .../functions/v1/wam-link/<code>; each CP gets their own code (wam.links). Opening it notes the click (wam.clicks,
// and the message's clicked_at the first time) and sends the CP on to the real link. Public: CPs have no JainE login.
import { createClient } from "jsr:@supabase/supabase-js@2";

Deno.serve(async (req) => {
  const code = new URL(req.url).pathname.split("/").filter(Boolean).pop() || "";
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!), W = db.schema("wam");
  if (!/^[a-z0-9]{6,20}$/.test(code)) return new Response("Link not found", { status: 404 });
  const { data: l } = await W.from("links").select("code,url,message_id").eq("code", code).maybeSingle();
  if (!l) return new Response("Link not found", { status: 404 });
  try {
    await W.from("clicks").insert({ code, agent: (req.headers.get("user-agent") || "").slice(0, 200) });
    if (l.message_id) await W.from("messages").update({ clicked_at: new Date().toISOString() }).eq("id", l.message_id).is("clicked_at", null);
  } catch (_) { /* never block the CP */ }
  return new Response(null, { status: 302, headers: { Location: l.url } });
});
