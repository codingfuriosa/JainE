# Monitoring — requirement, tailored for Ayush (30 Nov 2026)

Your full brief, checked against what JainE already has, and cut to what is useful for **one person (you)** watching **~85 users**.

---

## 1. What already exists, and how Monitoring is different

| | **Usability** (exists) | **Build Trap** (built 26 Nov) | **Monitoring** (new) |
|---|---|---|---|
| Who sees it | Systems dept + you | You only | **You only** (ayushruia1@ — not other super admins) |
| Purpose | Who is active / inactive (bands per person), feature counts | Is every element of Reckoner used | Deep effort + impact intelligence for chosen modules |
| Data | `erp_usage_events` (since Oct; event ids stop duplicates; screen time on some views) | `acc.bt_events` (Reckoner clicks only, since 26 Nov) | Builds on both — **no third recorder** |

**Proposal:** Usability stays as it is for the Systems team. **Build Trap is folded into Monitoring** (same idea, Monitoring replaces it — its Reckoner data is kept). Monitoring reads the one recorder (`erp_usage_events`), which gets the missing tracking added.

## 2. What the seven modules really look like today (checked 30 Nov)

| Module | Real structure | Tracked today (last 30 days) |
|---|---|---|
| **Campaign Analytics** | Tabs: Overview, Campaigns, By Project, Ads, Trend, Ad Fatigue (+ filters, period, source switch, Download) | 218 events, 19 people — **tab opens only** (with time spent); clicks hardly counted |
| **Posts & Reels** | Tabs: Overview, Facebook, Instagram, Top performers | 121 events, **2 people**, 6 features |
| **Legal** | = **Legal 2** (Legal page removed 17 Nov): MIS, Cause list, Advocates, Actions, Documents, folders | 456 events, 7 people, 18 features — **no time spent** |
| **WhatsApp Templates** | Tabs: Templates, Deliveries, Knocking, Replies (+ project switch, range, Download report) | **Nothing** |
| **Lead Map** | No tabs — one page: month, project, Site Visit/Booked filters, map pins | **Nothing** |
| **Reckoner** | No tabs — project strip, search/budget finder, map, Download PDF, Print, edit | Build Trap only (since 26 Nov) |
| **Outstanding Reminders** | A **tab of Post Sales** — views: Customers, Log, Schedules; send, schedule, stop | **Nothing** |

So for four of the seven there is **no history** — Monitoring will start counting from the day tracking goes live and say so on screen. Nothing will be back-filled or made up.

## 3. What Monitoring will have (kept from your brief)

**Access** — only you; checked in the database on every read (RLS + server function), menu item hidden for everyone else, page refuses anyone else.

**Effort Monitoring (default tab)**
- **Picker:** Module → Tab → Sub-tab → Feature, from a **registry table** (not hardcoded). Modules without tabs (Lead Map, Reckoner) selectable directly; a tab selectable on its own; tick several to compare. Outstanding Reminders appears as its own module (parent: Post Sales).
- **Dates:** Today, Yesterday, 7 / 30 / 90 days, This month, Last month, This quarter, Custom; **compare with previous period**. IST everywhere.
- **Your own use left out by default** (switch to include it) — otherwise your testing inflates every number.
- **Cards:** interactions, people, sessions, avg session time, most / least used module, most used feature, growth %.
- **Trends:** daily / weekly / monthly lines — interactions, people, time spent; switch metric.
- **Ranking:** modules by uses, people, time, frequency (sortable).
- **Feature table:** every registered feature — uses, people, per person, avg time, last used, trend, and **Never used / Rarely used** flags.
- **Heatmaps (separate views):** Module, Tab, Feature, **Day × Hour**, **Person × Module**. Click a cell → the events behind it.
- **People:** who uses what, first-time vs returning, DAU / WAU / MAU.
- **Behaviour:** top paths between modules, entry and exit points, features used together, abandoned workflows, **funnels** for set workflows (e.g. Reminders: open → choose customers → send; WhatsApp: open → Deliveries → Download report; Reckoner: open → project → budget search → PDF).
- **Coverage:** for each module / tab / feature — tracked or **not tracked yet**, so a zero never hides missing tracking.
- **Insights:** rising / falling modules, unused features, big drop-offs — each marked **Measured** or **Suggestion**, and held back when there are too few events.
- **Analysis Studio (simplified):** pick modules / tabs / features + metric + group-by (day, week, person, department, tab, feature) + chart (line, bar, stacked bar, table, heatmap, funnel) → **save** the view, **export** to Excel / CSV.

**Time spent** — counted from active time on a screen (pauses after 2 minutes idle or when the tab is hidden), not page-open timestamps.

**Impact Monitoring (optional per module)** — goals with name, module (+ tab / feature), metric, baseline, target, period, start, deadline, status (active / paused / done / archived), progress bar, trend, gap. **Data source shown on every goal.** What JainE can measure on its own today:

| Module | Real outcome data JainE already has |
|---|---|
| Outstanding Reminders | Payments received after a reminder vs not (the Build Trap Impact work — reminders → collections, with comparison group) |
| WhatsApp Templates | Meta's delivered / read / replied / clicked per template |
| Campaign Analytics | Spend, leads, CRM qualified leads, CPL |
| Lead Map | Site visits / bookings per PIN code (CRM) |
| Reckoner, Legal, Posts & Reels | No direct outcome yet → **manual** values, clearly marked |

## 4. What I suggest leaving out (or later), because it doesn't pay off for one viewer and ~85 users

- **Cohort analysis, scatter plots, pie / donut, area charts** — little to read at this size; tables + lines + heatmaps say the same.
- **"True" page heatmap** (hot spots drawn over the actual screen) — needs click positions recorded on every page and a picture of each layout; a big separate job. **Later, if you want it** — start with Reckoner.
- **Per-user-group comparison** beyond department — departments are enough here.
- **Retention / archival rules** — not needed yet (the table is small); add when it passes ~1 million rows.

## 5. How it gets built

1. Page, your-only access, registry tables, Build Trap folded in.
2. Tracking added to the 7 modules on the existing recorder (tabs, filters, buttons, downloads, sends, saves) — module, tab, feature, action, person, time, session, record id, result, duration. **No form text, passwords or tokens.**
3. Nightly summary table (so the page never scans raw events), Effort dashboard, heatmaps, coverage.
4. Behaviour, funnels, Analysis Studio, insights.
5. Impact goals (Reminders → collections first).

Database changes run **after 20:00 IST**. Your pages go live only when you say **push**.

## 6. Decisions I need from you

1. **Build Trap** — fold into Monitoring (recommended) or keep both?
2. **Legal** — track **Legal 2** (the live Legal page)?
3. **Page hot-spot heatmap** — later (recommended) or now?
4. Anything in section 4 you **do** want kept?
