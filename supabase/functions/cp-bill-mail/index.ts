// CP BROKERAGE BILL RAISED = THE DAY THE CP EMAILED THE INVOICE (2 Dec 2026, Ayush: "Bill raised should be taken from the
// email reply"). Avishek Das's mailbox (the CP team mailbox, the same Google App Password the executive claim emails use:
// EXEC_MAIL_USER / EXEC_MAIL_APP_PASSWORD) is read over IMAP, READ-ONLY (EXAMINE + BODY.PEEK - nothing is marked read,
// moved or deleted). Only mails FROM a channel partner's saved email (partner primary/extra emails, a booking's CP email)
// that carry an attachment are looked at. cpm.bill_mail_apply() then works out which booking the invoice is for and sets
// that booking's brokerage Bill Raised to the mail's date. JainE Bill Recording keeps giving only the Doc ID.
//   {}                -> the last 30 days (mails already handled are skipped by Message-ID)
//   {"days": 120}     -> a longer look back (first run)
//   {"probe": true}   -> log in and count the matching mails, nothing written
// Who may call: the cron (x-ads-secret = acc.job_secrets 'ads_daily').
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";

const SB = Deno.env.get("SUPABASE_URL")!, SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(SB, SRV);
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

/* ---------------- a small IMAP reader (same as customer-invite/booking-bounce.ts) ---------------- */
class Imap {
  private conn!: Deno.TlsConn;
  private buf = new Uint8Array(0);
  private n = 0;
  private dec = new TextDecoder();
  async open(user: string, pass: string) {
    this.conn = await Deno.connectTls({ hostname: "imap.gmail.com", port: 993 });
    await this.readLine();
    const q = (s: string) => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
    await this.cmd(`LOGIN ${q(user)} ${q(pass)}`);
  }
  private async fill() {
    const chunk = new Uint8Array(65536);
    const r = await this.conn.read(chunk);
    if (r === null) throw new Error("IMAP connection closed");
    const next = new Uint8Array(this.buf.length + r);
    next.set(this.buf); next.set(chunk.subarray(0, r), this.buf.length);
    this.buf = next;
  }
  private async readLine(): Promise<string> {
    for (;;) {
      const i = this.buf.indexOf(10);
      if (i >= 0) { const line = this.dec.decode(this.buf.subarray(0, i + 1)); this.buf = this.buf.slice(i + 1); return line; }
      await this.fill();
    }
  }
  private async readBytes(len: number): Promise<string> {
    while (this.buf.length < len) await this.fill();
    const s = this.dec.decode(this.buf.subarray(0, len)); this.buf = this.buf.slice(len); return s;
  }
  async cmd(c: string): Promise<string> {
    const tag = "a" + (++this.n);
    await this.conn.write(new TextEncoder().encode(`${tag} ${c}\r\n`));
    let out = "";
    for (;;) {
      const line = await this.readLine();
      const lit = line.match(/\{(\d+)\}\r?\n$/);
      out += line;
      if (lit) { out += await this.readBytes(Number(lit[1])); continue; }
      if (line.startsWith(tag + " ")) {
        if (!/^\S+ OK/i.test(line)) throw new Error("IMAP " + c.split(" ")[0] + ": " + line.trim().slice(0, 200));
        return out;
      }
    }
  }
  async close() { try { await this.cmd("LOGOUT"); } catch { /* ignore */ } try { this.conn.close(); } catch { /* ignore */ } }
}

// =?utf-8?B?...?= / =?utf-8?Q?...?= header words
function decodeWords(s: string) {
  return String(s || "").replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_m, cs, enc, txt) => {
    try {
      const bytes = enc.toUpperCase() === "B"
        ? Uint8Array.from(atob(txt), (c) => c.charCodeAt(0))
        : Uint8Array.from(txt.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_x: string, h: string) => String.fromCharCode(parseInt(h, 16))), (c: string) => c.charCodeAt(0));
      return new TextDecoder(/utf-?8/i.test(cs) ? "utf-8" : "latin1").decode(bytes);
    } catch { return txt; }
  }).replace(/\?=\s+=\?/g, "?==?");
}
const qp = (s: string) => s.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const gDate = (d: Date) => `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`;

// one FETCH reply -> the mail's sender, subject, date, attachment names and a little of its text
function parseFetch(chunk: string) {
  const idate = (chunk.match(/INTERNALDATE "([^"]+)"/) || [])[1] || "";
  const m = idate.match(/^\s*(\d+)-(\w{3})-(\d{4}) (\d\d:\d\d:\d\d) ([+-]\d{4})/);
  const at = m ? new Date(`${m[3]}-${String(MON.indexOf(m[2]) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}T${m[4]}${m[5].slice(0, 3)}:${m[5].slice(3)}`).toISOString() : null;
  const hdrAt = chunk.search(/BODY\[HEADER\.FIELDS/i);
  const hdr = hdrAt >= 0 ? chunk.slice(hdrAt).replace(/^[^\n]*\n/, "").split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, " ") : "";
  const h = (k: string) => ((hdr.match(new RegExp("^" + k + ":\\s*(.*)$", "im")) || [])[1] || "").trim();
  const fromRaw = decodeWords(h("From"));
  const from = ((fromRaw.match(/<([^>]+)>/) || [])[1] || fromRaw).trim().toLowerCase();
  const files = [...chunk.matchAll(/"(?:name|filename)" "([^"]+)"/gi)].map((x) => decodeWords(x[1]));
  const txtAt = chunk.search(/BODY\[TEXT\]/i);
  const text = txtAt >= 0 ? qp(chunk.slice(txtAt)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 4000) : "";
  return { msg_id: h("Message-ID") || null, from, subject: decodeWords(h("Subject")).slice(0, 300), at, files, text };
}

/* ---------------- the same mailbox through its JainE "Connect Google" (2 Dec 2026) ---------------- */
const CP_MAILBOX = "sm.sales4@thejaingroup.com";   // Avishek Das
async function googleToken(email: string): Promise<string | null> {
  const { data } = await db.schema("acc").from("google_tokens").select("refresh_token,scope").eq("email", email).maybeSingle();
  if (!data?.refresh_token || !String(data.scope || "").includes("gmail.readonly")) return null;
  const t = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: data.refresh_token, grant_type: "refresh_token" }).toString() }).then((x) => x.json()).catch(() => ({}));
  return t?.access_token || null;
}
async function gapi(token: string, path: string) {
  const r = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/" + path, { headers: { Authorization: "Bearer " + token } });
  if (!r.ok) throw new Error("Gmail " + r.status + " " + (await r.text()).slice(0, 200));
  return await r.json();
}
const b64url = (s: string) => { try { return new TextDecoder().decode(Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))); } catch { return ""; } };
// one Gmail API message -> the same shape parseFetch gives
function gmailMail(msg: any) {
  const hs: any[] = msg?.payload?.headers || [];
  const h = (k: string) => String((hs.find((x) => String(x.name).toLowerCase() === k.toLowerCase()) || {}).value || "").trim();
  const fromRaw = h("From");
  const from = ((fromRaw.match(/<([^>]+)>/) || [])[1] || fromRaw).trim().toLowerCase();
  const files: string[] = []; let plain = "", html = "";
  const walk = (p: any) => {
    if (!p) return;
    if (p.filename) files.push(p.filename);
    else if (p.body?.data && /^text\/plain/i.test(p.mimeType || "") && !plain) plain = b64url(p.body.data);
    else if (p.body?.data && /^text\/html/i.test(p.mimeType || "") && !html) html = b64url(p.body.data);
    for (const c of p.parts || []) walk(c);
  };
  walk(msg?.payload);
  const text = (plain || html).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 4000);
  const at = msg?.internalDate ? new Date(Number(msg.internalDate)).toISOString() : null;
  return { msg_id: h("Message-ID") || null, from, subject: h("Subject").slice(0, 300), at, files, text };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return j({ error: "POST only" }, 405);
  const { data: s } = await db.schema("acc").from("job_secrets").select("value").eq("name", "ads_daily").maybeSingle();
  const given = req.headers.get("x-ads-secret") || "";
  if (!given || !s?.value || given !== s.value) return j({ error: "unauthorized" }, 401);
  const body = await req.json().catch(() => ({}));
  const U = Deno.env.get("EXEC_MAIL_USER"), P = Deno.env.get("EXEC_MAIL_APP_PASSWORD");
  const gTok = U && P ? null : await googleToken(CP_MAILBOX);
  if (!(U && P) && !gTok) return j({ ok: false, error: "Avishek Das's mailbox is not connected yet (he connects Google once from CP Monitoring)." });

  // the channel partners' saved email addresses
  const C = db.schema("cpm");
  const [{ data: pt }, { data: bk }] = await Promise.all([
    C.from("partners").select("primary_email,extra_emails"),
    C.from("bookings").select("cp_email").not("cp_email", "is", null),
  ]);
  const senders = new Set<string>();
  for (const p of pt || []) for (const e of [p.primary_email, ...(p.extra_emails || [])]) if (e) senders.add(String(e).trim().toLowerCase());
  for (const b of bk || []) if (b.cp_email) senders.add(String(b.cp_email).trim().toLowerCase());
  const list = [...senders].filter((e) => EMAIL_RE.test(e));
  if (!list.length) return j({ ok: true, mails: 0, note: "No channel partner has an email saved" });

  const days = Math.min(400, Math.max(1, Number(body.days) || 30));
  const since = new Date(Date.now() - days * 86400e3);
  const mails: any[] = [];
  if (gTok) {   // 2 Dec 2026: through his JainE "Connect Google" (gmail.readonly) - read-only, nothing marked or moved
    try {
      const ids: string[] = [];
      for (let i = 0; i < list.length; i += 20) {
        const q = `has:attachment after:${gDate(since)} from:(${list.slice(i, i + 20).join(" OR ")})`;
        let page = "";
        do {
          const r = await gapi(gTok, "messages?maxResults=200&q=" + encodeURIComponent(q) + (page ? "&pageToken=" + page : ""));
          for (const m of r.messages || []) ids.push(m.id);
          page = r.nextPageToken || "";
        } while (page && ids.length < 400);
      }
      const all = [...new Set(ids)].slice(0, 200);
      if (body.probe) return j({ ok: true, probe: true, via: "google", senders: list.length, mails: all.length });
      for (const id of all) {
        const m = gmailMail(await gapi(gTok, "messages/" + id + "?format=full"));
        if (m.msg_id && m.at && list.includes(m.from)) mails.push({ ...m, files: m.files.join(" ") });
      }
    } catch (e) {
      return j({ ok: false, error: "Could not read Avishek Das's mailbox: " + String((e as Error).message || e).slice(0, 300) }, 502);
    }
  } else {
  const imap = new Imap();
  try {
    await imap.open(U, P);
    try { await imap.cmd('EXAMINE "[Gmail]/All Mail"'); } catch { await imap.cmd("EXAMINE INBOX"); }
    const uids: string[] = [];
    for (let i = 0; i < list.length; i += 20) {   // Gmail's own search: from a CP, with an attachment, in the window
      const q = `has:attachment after:${gDate(since)} from:(${list.slice(i, i + 20).join(" OR ")})`;
      const found = await imap.cmd(`UID SEARCH X-GM-RAW "${q.replace(/"/g, "")}"`);
      uids.push(...((found.match(/^\* SEARCH([^\r\n]*)/m) || [])[1] || "").trim().split(/\s+/).filter(Boolean));
    }
    const all = [...new Set(uids)].map(Number).sort((a, b) => a - b).slice(-200);
    if (body.probe) { await imap.close(); return j({ ok: true, probe: true, senders: list.length, mails: all.length }); }
    for (let i = 0; i < all.length; i += 25) {
      const got = await imap.cmd(`UID FETCH ${all.slice(i, i + 25).join(",")} (UID INTERNALDATE BODYSTRUCTURE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT MESSAGE-ID)] BODY.PEEK[TEXT]<0.6000>)`);
      for (const chunk of got.split(/\r?\n(?=\* \d+ FETCH )/)) {
        if (!/^\* \d+ FETCH /.test(chunk.trimStart())) continue;
        const m = parseFetch(chunk);
        if (m.msg_id && m.at && list.includes(m.from)) mails.push({ ...m, files: m.files.join(" ") });
      }
    }
  } catch (e) {
    await imap.close();
    return j({ ok: false, error: "Could not read Avishek Das's mailbox: " + String((e as Error).message || e).slice(0, 300) }, 502);
  }
  await imap.close();
  }

  const { data, error } = await C.rpc("bill_mail_apply", { p_mails: mails });
  if (error) return j({ ok: false, mails: mails.length, error: error.message }, 500);
  return j({ ok: true, mails: mails.length, result: data });
});
