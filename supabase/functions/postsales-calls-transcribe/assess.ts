// POST SALES CALLS - IS THIS CALL A TICKET? (the AI half of "tickets from calls"; the review queue and the
// publishing are in the database and the Call Intelligence tab).
//
// Pure functions only - no network, no Deno APIs - so the rules can be tested without either. index.ts does
// the calling and the saving.
//
// WHAT THE AI DOES AND DOES NOT DO. It reads one written-down call from a customer we have already identified
// and says whether the customer reported a problem or asked for something the company still has to do, and if so
// writes the ticket text. It never creates a ticket: the result is a DRAFT that a person reads, edits and
// publishes. That is why the prompt leans towards "yes" when a call is borderline - a wrongly proposed draft costs
// a click to hide; a missed customer problem costs a customer.
//
// THE TEXT IS WRITTEN FOR THE CUSTOMER TO READ. It appears in their portal and in Zoho Desk, so it is plain,
// factual, names nobody but the customer, carries no opinion about staff, and never contains a detail the call
// did not contain.

export const CATEGORIES = [
  "Payment & Receipts", "Demand / Invoice", "Documents & Agreement", "Registration", "Possession & Handover",
  "Construction Progress", "Maintenance & Repairs", "Home Loan & Bank", "Cancellation & Refund", "Complaint",
  "General Enquiry", "Other",
];
export const URGENCIES = ["high", "normal", "low"] as const;

export type TicketFacts = {
  customerName: string;
  flats: string;          // "Dream Gurukul BLOCK B 3A; ..." or ""
  direction: string;      // "Incoming" | "Outgoing"
  when: string;           // "5 Dec 2026, 4:10 pm"
  seconds: number;
  agent: string;
  summary: string;
  transcript: string;
};

export function buildTicketPrompt(f: TicketFacts): string {
  return `You are helping the customer care team of an Indian real estate developer, The Jain Group (Kolkata), decide
which phone calls need a support TICKET. Below is the written-down transcript of one call between a Jain Group
customer care agent and a customer we hold on record. It may be in Bengali, Hindi, English or a mix. Answer in English.

CUSTOMER ON RECORD (matched by phone number or by what was said): ${f.customerName || "unknown"}${f.flats ? "\nTheir flat(s): " + f.flats : ""}
THE CALL: ${f.direction}, ${f.when}, ${Math.round(f.seconds)} seconds, Jain Group agent: ${f.agent || "unknown"}
SUMMARY: ${f.summary || "none"}

TRANSCRIPT (the label "Customer" only means "the other person"):
${f.transcript.slice(0, 12000)}

DECIDE: is this call a ticket?

It IS a ticket when the customer reports a problem or complaint, or asks for something the company still has to
do or answer: a document or agreement, registration, a demand letter or invoice question, a payment or receipt
problem, possession or handover, repairs, leakage or maintenance, bank or home-loan paperwork, cancellation or
refund, a change of flat - or the agent promised a follow-up ("I will check and call you back", "the team will
arrange it", "I will send it").

It is NOT a ticket when: the customer only wanted general information and got a complete answer on the call
(office hours, address, how to pay); it was a greeting, a thank-you or an acknowledgement; the customer only
confirmed something is done; the caller was not really the customer (a vendor, broker, colleague, wrong number);
there was no real conversation; or nothing at all is left for the company to do.

If you are unsure whether something is still pending, say it IS a ticket - a person reviews every draft before
the customer sees it.

HOW TO WRITE IT (only when it is a ticket). The customer will read this text, so:
- Plain, factual English in short sentences. Name nobody except, if needed, the customer. No remarks about staff,
  no opinions, no internal talk, no promises the agent did not make.
- "subject": at most 90 characters and specific ("Water leaking from ceiling of new flat", not "Complaint").
- "issue": one to three sentences saying what the customer reported or asked. Start with a verb ("Reported...",
  "Asked for...", "Followed up on..."). Do not use "I" or "you".
- "next_step": what the agent said would happen next, in one sentence, or "" if nothing was said.
- NEVER add a name, flat number, amount, date or project that was not said in the call. If the flat is not clear,
  do not mention one.
- "category": exactly one of: ${CATEGORIES.join("; ")}.
- "urgency": "high" if the customer threatens to cancel, go legal or escalate, reports damage or danger, has a
  payment or a deadline at stake, or has called repeatedly; "low" if it is routine paperwork with no deadline;
  otherwise "normal".
- "reason": one short sentence for the reviewing staff member saying why this is, or is not, a ticket.

Return JSON and nothing else:
{"is_ticket": true or false, "reason": "...", "subject": "...", "issue": "...", "next_step": "...", "category": "...", "urgency": "high|normal|low"}
When is_ticket is false, leave subject, issue, next_step and category empty.`;
}

export type Assessment = {
  is_ticket: boolean; reason: string; subject: string; issue: string; next_step: string; category: string; urgency: "high" | "normal" | "low";
};

function parseJsonLoosely(raw: string): any {
  const t = String(raw || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* give up */ } }
  return null;
}

// a draft is only made from a reply that is complete: a "ticket" with no subject or no issue is a failure, retried
export function parseAssessment(raw: string): { ok: true; v: Assessment } | { ok: false; why: string } {
  const p = parseJsonLoosely(raw);
  if (!p || typeof p !== "object") return { ok: false, why: "reply was not valid JSON" };
  const yes = p.is_ticket === true || String(p.is_ticket).toLowerCase() === "true";
  const no = p.is_ticket === false || String(p.is_ticket).toLowerCase() === "false";
  if (!yes && !no) return { ok: false, why: "is_ticket was neither true nor false" };
  const s = (x: unknown, n: number) => String(x == null ? "" : x).replace(/[ \t]+/g, " ").trim().slice(0, n);
  const reason = s(p.reason, 300);
  if (no) return { ok: true, v: { is_ticket: false, reason, subject: "", issue: "", next_step: "", category: "", urgency: "normal" } };
  const subject = s(p.subject, 120), issue = s(p.issue, 900);
  if (!subject) return { ok: false, why: "a ticket without a subject" };
  if (!issue) return { ok: false, why: "a ticket without an issue" };
  const cat = CATEGORIES.find((c) => c.toLowerCase() === s(p.category, 60).toLowerCase()) || "Other";
  const u = s(p.urgency, 10).toLowerCase();
  const urgency = (URGENCIES as readonly string[]).includes(u) ? (u as "high" | "normal" | "low") : "normal";
  return { ok: true, v: { is_ticket: true, reason, subject, issue, next_step: s(p.next_step, 400), category: cat, urgency } };
}

// "5 Dec 2026, 4:10 pm" in Kolkata time, whatever time zone the function runs in
export function istWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
  } catch { return String(iso || ""); }
}

// What goes in the ticket's description: where it came from, then what was reported and what was said would happen.
export function ticketDescription(a: Assessment, whenText: string): string {
  return "Logged from a phone call to customer care on " + whenText + ".\n\n" + a.issue + (a.next_step ? "\n\nNext step discussed: " + a.next_step : "");
}
