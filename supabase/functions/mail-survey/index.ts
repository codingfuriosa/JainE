// MAILBOX REMINDER SURVEY (1 Dec 2026, Ayush: "check Riya Roy and Pallabita Ghosh's email like we do in Customer Tickets
// through App Password ... is there any other kind of reminders which go besides Outstanding Reminders" -> "Yes, count them").
//
// READ-ONLY. Opens customercare1 (Pallabita Ghosh) and customercare2 (Riya Roy) with their app passwords (the same edge
// secrets Customer Tickets and the reminder checks use), EXAMINE (read-only) on All Mail, and for each kind of reminder
// counts the emails SENT since `since`, by month: originals (not replies / forwards), replies, distinct recipients, and
// the attachments they carried (names read from BODYSTRUCTURE - nothing is downloaded). Nothing is marked, moved or sent.
// Only the Administrator (ayushruia1@) may call it.
//
//   { since?: "2026-06-01" }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";

class Imap {
  private conn!: Deno.TlsConn; private buf = new Uint8Array(0); private n = 0; private dec = new TextDecoder();
  async open(user: string, pass: string) {
    this.conn = await Deno.connectTls({ hostname: "imap.gmail.com", port: 993 });
    await this.readLine();
    const q = (s: string) => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
    await this.cmd(`LOGIN ${q(user)} ${q(pass)}`);
  }
  private async fill() { const c = new Uint8Array(65536); const r = await this.conn.read(c); if (r === null) throw new Error("IMAP connection closed");
    const nx = new Uint8Array(this.buf.length + r); nx.set(this.buf); nx.set(c.subarray(0, r), this.buf.length); this.buf = nx; }
  private async readLine(): Promise<string> { for (;;) { const i = this.buf.indexOf(10); if (i >= 0) { const l = this.dec.decode(this.buf.subarray(0, i + 1)); this.buf = this.buf.slice(i + 1); return l; } await this.fill(); } }
  private async readBytes(len: number): Promise<string> { while (this.buf.length < len) await this.fill(); const s = this.dec.decode(this.buf.subarray(0, len)); this.buf = this.buf.slice(len); return s; }
  async cmd(c: string): Promise<string> {
    const tag = "a" + (++this.n); await this.conn.write(new TextEncoder().encode(`${tag} ${c}\r\n`)); let out = "";
    for (;;) { const line = await this.readLine(); const lit = line.match(/\{(\d+)\}\r?\n$/); out += line;
      if (lit) { out += await this.readBytes(Number(lit[1])); continue; }
      if (line.startsWith(tag + " ")) { if (!/^\S+ OK/i.test(line)) throw new Error("IMAP " + c.split(" ")[0] + ": " + line.trim().slice(0, 200)); return out; } }
  }
  async close() { try { await this.cmd("LOGOUT"); } catch { /**/ } try { this.conn.close(); } catch { /**/ } }
}

// the kinds of reminder seen in the Sent folders (1 Dec 2026 search), matched on the subject
const KINDS: [string, string, RegExp][] = [
  ["Outstanding Reminder (A Kind Request To Clear Your Dues)", 'subject:"A Kind Request To Clear Your Dues"', /kind request to clear your dues/i],
  ["Payment reminder (per flat)", 'subject:"Payment reminder"', /payment reminder/i],
  ["Demand notice (construction stage / allotment)", 'subject:"Demand notice"', /demand notice/i],
  ["Final demand - building maintenance charges", 'subject:"Final demand for payment"', /final\s*d\s*emand for payment/i],
  ["Maintenance bill", 'subject:"Maintenance Bill"', /maintenance\s+bill/i],
  ["Pending dues", 'subject:"Pending Dues"', /pending dues/i],
  ["Notice on outstanding dues before handover", 'subject:"Notice Regarding Outstanding Dues"', /notice regarding outstanding dues/i],
  ["Reminder to execute the sale agreement", 'subject:"execution of the sale agreement"', /execution of the sale agreement/i],
  ["2nd Welcome Letter not sent (JAIN-E's own note to Post Sales)", 'subject:"2nd Welcome Letter not sent"', /2nd welcome letter not sent/i],
  ["Other emails with 'reminder' in the subject", "subject:reminder", /reminder/i],
];
const isReply = (s: string) => /^\s*(re|fw|fwd)\s*:/i.test(s);
function decodeWords(s: string) {
  return s.replace(/=\?([^?]+)\?([BQbq])\?([^?]*)\?=/g, (_m, _cs, enc, t) => { try {
    const bin = enc.toUpperCase() === "B" ? atob(t) : t.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_x: string, h: string) => String.fromCharCode(parseInt(h, 16)));
    return new TextDecoder().decode(Uint8Array.from(bin, (c: string) => c.charCodeAt(0) & 255)); } catch { return t; } }).replace(/\?=\s+=\?/g, "").replace(/\s+/g, " ").trim();
}

async function survey(user: string, pass: string, since: string, deadline: number) {
  const imap = new Imap(); const out: any = { mailbox: user, kinds: [] as any[] };
  try {
    await imap.open(user, pass);
    const list = await imap.cmd('LIST "" "*"');
    const allLine = list.split("\n").find((l: string) => /\\All\b/.test(l)) || "";
    const allBox = (allLine.match(/"([^"]+)"\s*$/) || allLine.match(/ (\S+)\s*$/) || [])[1] || "[Gmail]/All Mail";
    await imap.cmd(`EXAMINE "${allBox.replace(/"/g, '\\"')}"`);                 // read-only
    const seen = new Set<number>();                                                // a message counts under its first kind only
    for (const [label, q, re] of KINDS) {
      if (Date.now() > deadline) { out.kinds.push({ kind: label, error: "stopped - time limit" }); continue; }
      const raw = `in:sent after:${since.replace(/-/g, "/")} ${q}`;
      const f = await imap.cmd(`UID SEARCH X-GM-RAW "${raw.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`);
      const uids = ((f.match(/\* SEARCH([\d ]*)/) || [])[1] || "").trim().split(/\s+/).filter(Boolean).map(Number).filter((u) => !seen.has(u));
      const k: any = { kind: label, matched: uids.length, originals: 0, replies: 0, byMonth: {} as Record<string, number>, recipients: 0, withAttachment: 0, attachments: {} as Record<string, number>, samples: [] as string[] };
      const rcpt = new Set<string>();
      for (let i = 0; i < uids.length; i += 150) {
        if (Date.now() > deadline) { k.partial = true; break; }
        const set = uids.slice(i, i + 150).join(",");
        const r = await imap.cmd(`UID FETCH ${set} (UID INTERNALDATE BODYSTRUCTURE BODY.PEEK[HEADER.FIELDS (SUBJECT TO)])`);
        for (const m of r.split(/\r?\n(?=\* \d+ FETCH )/)) {
          const uid = Number((m.match(/UID (\d+)/) || [])[1]); if (!uid) continue;
          const get = (h: string) => ((m.match(new RegExp("^" + h + ":\\s*([^\\r\\n]*(?:\\r?\\n[ \\t][^\\r\\n]*)*)", "mi")) || [])[1] || "").replace(/\r?\n[ \t]+/g, " ").trim();
          const subj = decodeWords(get("Subject"));
          if (!re.test(subj.replace(/\s+/g, " "))) continue;                     // Gmail's word match is looser than the kind
          seen.add(uid);
          if (isReply(subj)) { k.replies++; continue; }
          k.originals++;
          const d = (m.match(/INTERNALDATE "([^"]+)"/) || [])[1] || "";
          const dt = d ? new Date(d) : null; const mon = dt && !isNaN(+dt) ? new Date(+dt + 330 * 6e4).toISOString().slice(0, 7) : "unknown";
          k.byMonth[mon] = (k.byMonth[mon] || 0) + 1;
          get("To").split(",").forEach((t) => { const e = (t.match(/[^\s<>"]+@[^\s<>"]+/) || [])[0]; if (e) rcpt.add(e.toLowerCase()); });
          const names = [...m.matchAll(/"(?:file)?name" "([^"]+)"/gi)].map((x) => decodeWords(x[1]));
          if (names.length) { k.withAttachment++; new Set(names.map((n) => n.replace(/\d+/g, "#").replace(/\s+/g, " ").slice(0, 70))).forEach((n) => { k.attachments[n] = (k.attachments[n] || 0) + 1; }); }
          if (k.samples.length < 4 && !k.samples.includes(subj.slice(0, 110))) k.samples.push(subj.slice(0, 110));
        }
      }
      k.recipients = rcpt.size;
      k.attachments = Object.fromEntries(Object.entries(k.attachments).sort((a: any, b: any) => b[1] - a[1]).slice(0, 6));
      out.kinds.push(k);
    }
  } catch (e) { out.error = String((e as Error)?.message || e).slice(0, 200); }
  finally { await imap.close(); }
  return out;
}

Deno.serve(async (req) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: who } = await sb.auth.getUser();
  if (String(who?.user?.email || "").toLowerCase() !== "ayushruia1@gmail.com") return j({ error: "Administrator only" }, 403);
  let body: any = {}; try { body = await req.json(); } catch { /**/ }
  const since = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.since || "")) ? body.since : "2026-06-01";
  const which = String(body?.mailbox || "both");
  const boxes: [string, string | undefined, string | undefined][] = [
    ["customercare1 (Pallabita Ghosh)", Deno.env.get("CUSTOMER_MAIL_USER"), Deno.env.get("CUSTOMER_MAIL_APP_PASSWORD")],
    ["customercare2 (Riya Roy)", Deno.env.get("REMINDER_MAIL_USER"), Deno.env.get("REMINDER_MAIL_APP_PASSWORD")]];
  const deadline = Date.now() + 130000, res: any[] = [];
  for (const [label, u, p] of boxes) {
    if (which !== "both" && !label.startsWith(which)) continue;
    if (!u || !p) { res.push({ label, error: "not connected" }); continue; }
    res.push({ label, ...(await survey(u, p, since, deadline)) });
  }
  return j({ ok: true, since, mailboxes: res });
});
