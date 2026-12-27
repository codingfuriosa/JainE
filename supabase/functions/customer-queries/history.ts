// THE CUSTOMER'S FULL HISTORY ON THE ZOHO TICKET (27 Dec 2026). One PRIVATE note per open ticket with every call, WhatsApp chat and
// ticket of that customer, oldest first, whatever they were about. The note is rewritten when something new comes in, so there is
// never a second one. Staff only: private notes are not copied to the customer portal. It starts with "JAIN-E:", which is how the
// 'is it resolved' check knows to skip it.
export type Entry = { at: string; kind: "call" | "whatsapp" | "ticket"; head: string; text: string };

export const HISTORY_START = "JAIN-E: full contact history of this customer";
const LIMIT = 15_000;        // characters: a longer note is hard to read, and Zoho Desk refuses very long ones
const NAME = { call: "Phone call", whatsapp: "WhatsApp", ticket: "Zoho ticket" };
const cut = (s: string, n: number) => { const t = s.trim(); return t.length > n ? t.slice(0, n).trimEnd() + "..." : t; };

/** The words of the note, without when it was written: the same history gives the same words, which is how 'nothing new' is seen. */
export function historyText(all: Entry[], when: (iso: string) => string): string {
  const list = all.slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.head < b.head ? -1 : 1));
  const n = (k: Entry["kind"]) => list.filter((e) => e.kind === k).length, many = (c: number, one: string) => `${c} ${one}${c === 1 ? "" : "s"}`;
  const blocks = list.map((e) => `${when(e.at)} | ${NAME[e.kind]}${e.head ? " | " + e.head : ""}\n${cut(e.text, e.kind === "whatsapp" ? 2500 : 700)}`);
  let from = 0, size = blocks.reduce((s, b) => s + b.length + 2, 0);
  while (size > LIMIT && from < blocks.length - 1) size -= blocks[from++].length + 2;       // the newest are kept
  return [`${HISTORY_START}, oldest first.`,
    `${many(n("call"), "phone call")}, ${many(n("whatsapp"), "WhatsApp chat")}, ${many(n("ticket"), "Zoho ticket")}. Matched by phone or email.`,
    ...(from ? [`The ${from === 1 ? "oldest one is" : `oldest ${from} are`} left out here. See JAIN-E, Customer 360.`] : []), "", blocks.slice(from).join("\n\n")].join("\n");
}

/** Short fingerprint of the words, kept beside the note's id. */
export function mark(s: string): string {
  let a = 5381, b = 52711;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = (a * 33) ^ c; b = (b * 31) ^ c; }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
