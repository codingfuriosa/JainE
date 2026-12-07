// POST SALES CALLS - WHO WAS ON THE LINE (step 3 of the identity logic; steps 1 and 2 are in the database).
//
// Pure functions only, no network and no Deno APIs, so the logic can be tested without either. index.ts
// does the calling.
//
// WHAT THE AI IS ASKED, AND WHAT IT IS NOT. It reads a written-down call and says (a) what kind of caller
// this was and (b) what the caller said about themselves: a name, a project, a flat. It is NEVER asked
// "which customer is this" - it has no list of customers to choose from and would invent one. The choosing
// is done afterwards by postsales.match_buyer() in the database, which scores those spoken details against
// the real buyer records, and by decide() below, which links a call only when the score is strong and
// the runner-up is clearly weaker. Everything weaker is kept as a SUGGESTION for a person to confirm.
// The one place the AI picks from a list is a shared phone number (a few known people on one number), and
// even there the pick is only believed if the call actually contains that person's name or flat.

export const PARTIES = ["customer", "staff", "vendor", "prospect", "other"] as const;
export type Party = typeof PARTIES[number];

export type CallFacts = {
  direction: string;            // "Incoming" | "Outgoing"
  agent: string;
  seconds: number;
  savedName: string;            // the name the agent saved this number under in their phone
  summary: string;
  transcript: string;
  candidates: { name: string; project?: string; tower?: string; unit?: string }[];   // a shared number's known people
};

export function buildIdentityPrompt(c: CallFacts): string {
  const cands = c.candidates.length
    ? "\nTHIS NUMBER IS ON RECORD FOR " + c.candidates.length + " PEOPLE:\n" +
      c.candidates.map((x, i) => "  " + (i + 1) + ". " + x.name + " - " + [x.project, x.tower, x.unit].filter(Boolean).join(" ")).join("\n") +
      "\nIf the call makes clear WHICH of them is speaking, put its number in \"pick\". If it does not, or it is somebody else, use null.\n"
    : "";
  return `You are helping the customer care team of an Indian real estate developer, The Jain Group (Kolkata), work out
who was on the other end of a recorded telephone call. The call is already written down below (it may be in
Bengali, Hindi, English or a mix). Answer in English.

THE CALL: ${c.direction}, ${Math.round(c.seconds)} seconds, Jain Group agent: ${c.agent || "unknown"}
THE AGENT'S SAVED NAME FOR THIS NUMBER: ${c.savedName ? '"' + c.savedName + '"' : "none (number only)"}
SUMMARY: ${c.summary || "none"}
${cands}
TRANSCRIPT (the label "Customer" only means "the other person" - it is not a finding):
${c.transcript.slice(0, 12000)}

1. party - what kind of caller is the other person? Exactly one of:
   "customer": somebody who has bought or booked a flat with Jain Group - or their spouse, parent, child or
      representative - calling about THEIR flat or account: payments, demand letters, documents, agreement,
      registration, possession, maintenance, repairs, loans for their flat, cancellation, a complaint.
   "staff": a Jain Group employee or an internal team (sales, legal, accounts, site, registration, HR, another
      customer-care colleague). The talk is internal coordination - asking a colleague to prepare a document,
      check a payment, follow up a customer. A call about a customer between two employees is "staff".
   "vendor": an outside party acting for their own business: a bank or loan officer, a lawyer or advocate, a
      contractor, a supplier, a broker or channel partner, a government or utility office.
   "prospect": someone who has NOT bought, asking about projects, prices, availability or a site visit.
   "other": a personal call, wrong number, telemarketing, delivery, or no real conversation.
   The saved name is a clue, not proof: "banker", "PNB", "Advocate" point to vendor; "Sales", "JG", "ERP", "Di"
   or "Ji" after a colleague's name point to staff; "MR./MRS. + full name" often a customer.
2. party_reason - one short sentence, for the person reviewing, saying why.
3. What the OTHER person said about themselves or the customer concerned. Only what was actually said:
   "name": the caller's own name, written in English letters, or "".
   "about_name": the name of the customer the call is ABOUT, if that is someone other than the caller, in English
      letters, or "".
   "project": the project or building name if one was mentioned, or "".
   "flat": the flat or unit number if one was mentioned (just the number/letters, e.g. "9A"), or "".
   NEVER invent or guess a name, project or flat. Empty is the right answer when it was not said.

Return JSON and nothing else:
{"party": "...", "party_reason": "...", "name": "", "about_name": "", "project": "", "flat": "", "pick": null}`;
}

export type Identity = {
  party: Party; party_reason: string; name: string; about_name: string; project: string; flat: string; pick: number | null;
};

export function parseJsonLoosely(raw: string): any {
  const t = String(raw || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* give up */ } }
  return null;
}

export function parseIdentity(raw: string, nCandidates: number): { ok: true; v: Identity } | { ok: false; why: string } {
  const p = parseJsonLoosely(raw);
  if (!p || typeof p !== "object") return { ok: false, why: "reply was not valid JSON" };
  const party = String(p.party || "").toLowerCase().trim();
  if (!(PARTIES as readonly string[]).includes(party)) return { ok: false, why: "unknown party: " + party };
  const s = (x: unknown, n: number) => String(x == null ? "" : x).replace(/\s+/g, " ").trim().slice(0, n);
  let pick: number | null = null;
  if (p.pick != null && p.pick !== "") {
    const k = Number(p.pick);
    if (Number.isInteger(k) && k >= 1 && k <= nCandidates) pick = k;
  }
  return { ok: true, v: {
    party: party as Party, party_reason: s(p.party_reason, 300),
    name: s(p.name, 80), about_name: s(p.about_name, 80), project: s(p.project, 80), flat: s(p.flat, 20), pick,
  } };
}

// a spoken name is only believed as evidence if the call really contains it
export function appearsIn(text: string, name: string): boolean {
  const t = " " + String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
  const toks = String(name || "").toLowerCase().replace(/[^a-z ]+/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !["mr", "mrs", "smt", "shri", "late"].includes(w));
  return toks.length > 0 && toks.some((w) => t.includes(" " + w + " "));
}

export type Match = { unit_id: number | null; customer_id: number | null; contact_name: string; project: string | null; tower: string | null; unit_code: string | null; score: number; why: string; ns?: number };
export type Decision = {
  link: boolean; confidence: "high" | "medium" | "low" | null; match: Match | null; suggestions: Match[]; reason: string;
};

// the same normalising the database does (postsales.norm_name): "MR. SANTOSH KUMAR MISRA" -> "santosh kumar misra"
const TITLES = ["mr", "mrs", "ms", "miss", "dr", "smt", "shri", "sri", "shrimati", "late", "md", "mohd", "mohammad", "mohammed"];
export function personKey(n: string): string {
  return String(n || "").toLowerCase().replace(/[^a-z ]/g, " ").split(" ").filter((w) => w && !TITLES.includes(w)).join(" ");
}

/* WHEN A CALL IS LINKED. Score = 0.6 x name similarity + 0.25 if the flat matches + 0.15 if the project
   matches. A name alone can reach 0.6; a name and a project 0.75; name, flat and project 1.0.
   Several flats under one name are ONE person: the runner-up is the best score belonging to somebody else.
     high   - score >= 0.80 and at least 0.10 clear of the next different person; OR an exact full name
              (two words or more) that no one else on record shares, at least 0.20 clear. Linked automatically.
     medium - score >= 0.60. Shown as a suggestion; a person confirms.
     low    - score >= 0.50. Shown, weaker.
   Below 0.50 nothing is offered: a bad suggestion is worse than none.
   When the person is certain but their flat is not (they own several and the call did not say which), the
   call is linked to the person and the flat is left empty rather than guessed. */
export function decide(matches: Match[], spoken: { name: string; project: string; flat: string }): Decision {
  const said = [spoken.name && "name '" + spoken.name + "'", spoken.project && "project '" + spoken.project + "'", spoken.flat && "flat '" + spoken.flat + "'"]
    .filter(Boolean).join(", ");
  if (!matches.length) return { link: false, confidence: null, match: null, suggestions: [], reason: said ? "Caller gave " + said + " - no buyer record matches." : "Nothing identifying was said." };
  const sorted = matches.slice().sort((a, b) => b.score - a.score);
  const top = sorted[0];
  const topKey = personKey(top.contact_name);
  const others = sorted.filter((m) => personKey(m.contact_name) !== topKey);
  const second = others[0];
  const gap = second ? top.score - second.score : 1;
  // this person's flats that scored as well as the top one: the flat is known only if there is exactly one
  const tied = sorted.filter((m) => personKey(m.contact_name) === topKey && m.score >= top.score - 0.001);
  const units = [...new Set(tied.map((m) => m.unit_id).filter((x) => x != null))];
  const custs = [...new Set(sorted.filter((m) => personKey(m.contact_name) === topKey).map((m) => m.customer_id).filter((x) => x != null))];
  const resolved: Match = { ...top, unit_id: units.length === 1 ? units[0] : null, customer_id: custs.length === 1 ? custs[0] : null };
  const where = [top.project, top.tower, top.unit_code].filter(Boolean).join(" ");
  const base = "Caller gave " + said + ". Best match: " + top.contact_name + (units.length === 1 && where ? " (" + where + ")" : units.length > 1 ? " (" + units.length + " flats on record)" : "") + ", score " + top.score.toFixed(2) + " (" + top.why + ")";
  const sugg = sorted.filter((m) => m.score >= 0.5).slice(0, 3);
  const exactName = (top.ns ?? 0) >= 0.99 && personKey(top.contact_name).split(" ").length >= 2;
  // the same name on two different portal customers is two people: never linked by name
  const oneCustomer = custs.length <= 1;
  if (oneCustomer && top.score >= 0.8 && gap >= 0.1) return { link: true, confidence: "high", match: resolved, suggestions: sugg, reason: base + "." };
  if (oneCustomer && exactName && gap >= 0.2) return { link: true, confidence: "high", match: resolved, suggestions: sugg, reason: base + "; an exact full-name match that nobody else on record shares." };
  if (top.score >= 0.6) return { link: false, confidence: "medium", match: top, suggestions: sugg, reason: base + (gap < 0.1 && second ? "; the runner-up is close" : "; not certain enough to link by itself") + "." };
  if (top.score >= 0.5) return { link: false, confidence: "low", match: top, suggestions: sugg, reason: base + "; a weak match." };
  return { link: false, confidence: null, match: null, suggestions: [], reason: said ? "Caller gave " + said + " - nothing matched well enough." : "Nothing identifying was said." };
}

// the shared-number case: the AI's pick is believed only if the call contains that person's name or flat
export function decidePick(pick: number, cands: any[], text: string): Decision {
  const c: any = cands[pick - 1];
  if (!c) return { link: false, confidence: null, match: null, suggestions: [], reason: "The pick was not one of the listed people." };
  const evidence = appearsIn(text, c.name) || (c.unit && new RegExp("\\b" + String(c.unit).replace(/[^a-z0-9]/gi, "") + "\\b", "i").test(String(text).replace(/[^a-z0-9 ]/gi, "")));
  const m: Match = { unit_id: c.unit_id ?? null, customer_id: c.customer_id ?? null, contact_name: c.name, project: c.project ?? null, tower: c.tower ?? null, unit_code: c.unit ?? null, score: evidence ? 0.9 : 0.55, why: evidence ? "named on the call" : "picked from the shared number's people" };
  return evidence
    ? { link: true, confidence: "high", match: m, suggestions: [m], reason: "The number is shared by several people; the call names " + c.name + "." }
    : { link: false, confidence: "low", match: m, suggestions: [m], reason: "The number is shared by several people; nothing on the call confirms " + c.name + "." };
}
