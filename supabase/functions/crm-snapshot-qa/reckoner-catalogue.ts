// THE JUDGE'S PROJECT FACTS COME FROM THE JAINE RECKONER (schema rk) - the one approved, reviewed
// source of project information (10 Dec 2026: "use JainE Reckoner to check the agent pitched project
// details properly; Reckoner has everything regarding project details"). Every record there has been
// through rk.review, so what it says is what the sales team is meant to pitch.
//
// Loaded once per worker and kept for CACHE_MS, so a run that judges many calls reads Reckoner once and
// every call in that run sees the same facts (which also keeps the system prompt identical, so the
// model's prompt cache still applies). If Reckoner cannot be read, the caller falls back to the static
// CATALOGUE in qa-prompt.ts rather than judging with no facts at all.

type DB = any;

const CACHE_MS = 10 * 60 * 1000;
let cached: { at: number; text: string; source: string } | null = null;

const live = (r: any, today: string) =>
  !r.archived && !["rejected", "outdated", "na"].includes(String(r.vstatus || "")) &&
  (!r.valid_until || String(r.valid_until) >= today);

function rupees(n: unknown): string | null {
  if (n === null || n === undefined || n === "") return null;
  const v = Number(n);
  if (!isFinite(v)) return null;
  const trim = (x: number) => String(Math.round(x * 100) / 100);
  if (v >= 1e7) return trim(v / 1e7) + " crore";
  if (v >= 1e5) return trim(v / 1e5) + " lakh";
  return Math.round(v).toLocaleString("en-IN");
}

function area(min: unknown, max: unknown): string | null {
  const a = min === null || min === undefined ? null : Math.round(Number(min));
  const b = max === null || max === undefined ? null : Math.round(Number(max));
  if (a && b && a !== b) return `${a}-${b} sqft`;
  if (a || b) return `${a || b} sqft`;
  return null;
}

const join = (parts: (string | null | undefined | false)[], sep = ", ") =>
  parts.filter((p) => p !== null && p !== undefined && p !== false && String(p).trim() !== "").join(sep);

const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

function chargeLine(c: any, cfgName: string | null): string {
  const amt = c.unit === "per_sqft" ? (c.amount != null ? `${Math.round(Number(c.amount))}/sqft` : null)
    : c.unit === "percent" ? (c.amount != null ? `${c.amount}%` : null)
    : rupees(c.amount);
  const flags = join([
    c.gst_included === true && "incl. GST", c.gst_included === false && "excl. GST",
    c.edc_included === true && "incl. EDC", c.edc_included === false && "excl. EDC",
    c.parking_included === true && "incl. parking", c.parking_included === false && "excl. parking",
  ]);
  const label = cfgName && !clean(c.name).toLowerCase().includes(cfgName.toLowerCase().replace(/\s+/g, " "))
    ? `${cfgName} - ${clean(c.name)}` : clean(c.name);
  return join([`${label}: ${amt ?? "(no figure)"}`, flags, c.note && clean(c.note)], "; ")
    + (c.internal ? "  [INTERNAL - agent guidance, not to be pitched to the customer]" : "");
}

export async function loadReckonerCatalogue(db: DB): Promise<{ text: string; source: string } | null> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached;
  const rk = db.schema("rk");
  const read = async (t: string) => {
    const { data, error } = await rk.from(t).select("*");
    if (error) throw new Error(`rk.${t}: ${error.message}`);
    return (data || []) as any[];
  };
  const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const [projects, locations, configs, charges, plans, offers, amenities, landmarks, notes, banks] =
    await Promise.all(["projects", "locations", "configurations", "charges", "payment_plans", "offers",
      "amenities", "landmarks", "sales_notes", "bank_approvals"].map(read));

  const byProject = (rows: any[], pid: string) =>
    rows.filter((r) => r.project_id === pid && live(r, today))
      .sort((a, b) => (Number(a.sort ?? 0) - Number(b.sort ?? 0)));

  const ps = projects.filter((p) => live(p, today)).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  if (!ps.length) return null;

  const blocks: string[] = [];
  for (const p of ps) {
    const L: string[] = [];
    L.push(`- ${clean(p.name)}${p.code ? ` (${p.code})` : ""}`);
    const head = join([
      p.status && `Status: ${clean(p.status)}`, p.category && clean(p.category),
      p.stage && `Stage: ${clean(p.stage)}`,
      (p.possession_date || p.possession_note) && `Possession: ${join([p.possession_date, p.possession_note && clean(p.possession_note)], " - ")}`,
      p.rera_no && `RERA ${clean(p.rera_no)}`,
    ], " | ");
    if (head) L.push("  " + head);
    const size = join([
      p.land_area && `Land ${clean(p.land_area)}`, p.towers && `Towers ${clean(p.towers)}`,
      p.height && clean(p.height), p.total_units && `${p.total_units} units`,
      p.open_space && `Open space ${clean(p.open_space)}`,
    ]);
    if (size) L.push("  " + size);
    const locs = byProject(locations, p.id);
    const where = join([p.locality && clean(p.locality), p.city && clean(p.city)]);
    if (where || locs.length) {
      L.push("  Location: " + join([where, ...locs.map((l) => join([l.address && clean(l.address), l.pin && `PIN ${l.pin}`, l.directions && clean(l.directions)], "; "))], " | "));
    }
    if (p.description) L.push("  " + clean(p.description));

    const cfgs = byProject(configs, p.id);
    const cfgName = new Map(cfgs.map((c) => [c.id, clean(c.name)]));
    if (cfgs.length) {
      L.push("  Configurations:");
      for (const c of cfgs) {
        L.push("    * " + join([
          clean(c.name), c.kind && clean(c.kind), area(c.sba_min, c.sba_max),
          c.carpet && `carpet ${Math.round(Number(c.carpet))} sqft`, c.built_up && `built-up ${Math.round(Number(c.built_up))} sqft`,
          c.bathrooms != null && `${c.bathrooms} bath`, c.balconies != null && `${c.balconies} balcony`,
          c.floors && `floors: ${clean(c.floors)}`, c.room_sizes && `rooms ${clean(c.room_sizes)}`, c.facing && `facing ${clean(c.facing)}`,
          c.area_note && clean(c.area_note), c.features && clean(c.features),
        ], "; "));
      }
    }
    const ch = byProject(charges, p.id);
    if (ch.length) {
      L.push("  Prices and charges:");
      for (const c of ch) L.push("    * " + chargeLine(c, c.configuration_id ? cfgName.get(c.configuration_id) ?? null : null));
    }
    const pp = byProject(plans, p.id);
    if (pp.length) L.push("  Payment plan: " + pp.map((x) => join([clean(x.stage), x.percent != null && `${x.percent}%`, rupees(x.amount), x.note && clean(x.note)], " ")).join("; "));
    const of = byProject(offers, p.id);
    if (of.length) {
      L.push("  Offers (approved - an agent pitching these is CORRECT):");
      for (const o of of) L.push("    * " + join([clean(o.title), o.details && clean(o.details)], " - ") + (o.internal ? "  [INTERNAL]" : ""));
    }
    const nt = byProject(notes, p.id);
    if (nt.length) {
      L.push("  Sales notes:");
      for (const n of nt) L.push("    * " + `[${n.kind}] ` + join([n.title && clean(n.title), clean(n.body)], ": ") + (n.internal ? "  [INTERNAL]" : ""));
    }
    const am = byProject(amenities, p.id);
    if (am.length) L.push("  Amenities: " + am.map((a) => clean(a.name)).join(", "));
    const bk = byProject(banks, p.id);
    if (bk.length) L.push("  Bank approvals: " + bk.map((b) => clean(b.bank)).join(", "));
    const lm = byProject(landmarks, p.id);
    if (lm.length) {
      L.push("  Nearby: " + lm.map((l) => join([clean(l.name),
        join([l.distance_km != null && `${l.distance_km} km`, l.travel_min != null && `${l.travel_min} min`, l.travel_note && clean(l.travel_note)], " / ")], " ")).join("; "));
    }
    if (L.length === 1) L.push("  (No details entered in Reckoner yet - every claim about this project is unverifiable, never an error.)");
    blocks.push(L.join("\n"));
  }

  const stamp = new Date().toISOString();
  const text = `CATALOGUE - APPROVED PROJECT INFORMATION (Jain Group), read LIVE from the JainE Reckoner (${today}).
The Reckoner is the sales team's approved, reviewed source of truth for project details. Judge every
project claim the agent makes against it. Where anything else you may recall, or an example elsewhere
in these instructions, disagrees with a figure here, THE RECKONER WINS. Anything the Reckoner does not
cover is unverifiable, never false. Prices are "onwards" unless stated; check the notes on each price
for what it includes (GST, EDC, parking). Items marked [INTERNAL] are guidance for the agent: quoting
them is not a factual error, but where the Reckoner says "pitch the box price, not this rate", the
box price is what should have been pitched.

${blocks.join("\n\n")}`;
  cached = { at: Date.now(), text, source: `reckoner ${stamp}` };
  return cached;
}
