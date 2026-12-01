# CP Monitoring – Phase 1: Architecture & Implementation Plan
27 Nov 2026 · against the Master Development Prompt (Booking Monitoring + Page Monitoring)

## 1. What already exists (reused, not rebuilt)

| Area | Status in JainE today | Where |
|---|---|---|
| Booking Log, 39 columns in the prompt's order, 7 groups | Built, not pushed | `src/core/63-cp-monitor.js` |
| CP Pending, Excess Brokerage, Monthly Summary, Partner Summary | Built (no charts, no drilldowns yet) | same |
| Database: partners, bookings, snapshots (locked), milestones, payouts, emails, cancellations, settings, audit, RLS | Live | schema `cpm` |
| Excel history: 51 bookings, 21 CPs, payouts, Doc IDs (Gurukul D/E → Ananta) | Imported, reconciled to workbook totals | `Claude outputs/CP Booking Monitoring/import-report.json` |
| Slab + incentive configuration Oct–Dec 2026 (date-effective, Diamond left open) | Live | `cpm.slab_config`, `cpm.incentive_config` |
| Farvision sync: milestones, unit status, cancellation date, consideration, sq ft, rate | Live (cancel date column read after push) | `cpm.sync_one`, importer `cpaParseBookingRegister` |
| RealtyBucket broker intimations (actual response mapped, cursor paging, sync log, source IDs) | Live 01:00 IST | edge fn `cp-broker-sync`, `cpm.rb_intimations`, `cpm.rb_runs` |
| JainE Invoice Processing link (Bill Recording → Doc ID) | Live 01:30 IST (matching, see §4 gap) | `cpm.bill_match` |
| Executive Incentive Claim form (native, AWS uploads) | Built, not pushed | `exec-claim.html`, edge fn `exec-claim`, `cpm.exec_claims` |
| CP emails (invoice request, cancellation) | Queued only – incoming monitoring disabled, no auto-send | `cpm.emails` |
| Customer Portal + Rewards (reference for the CP portal) | Live | `30-customer-facing-portal.js`, `cust.*` |
| Public-link + edge-function pattern (no login, server checks everything) | Live | `booking-form-public`, `campaign-share` |

## 2. What the new prompt adds

1. **Rename / restructure:** top-level module **CP Monitoring** with two cards: Booking Monitoring (the existing 5 tabs) and Page Monitoring.
2. **Page Monitoring workspace:** tabs CP Pages, Project Data, Media & Documents.
3. **CP public portal:** About, Dashboard, Brokerage Calculator, Rewards, My Bookings, Project Wise, Brokerage & Payments, Help & Contact. No login; bearer token.
4. **Booking Monitoring additions:** drilldowns (CP Pending → Bills Not Raised filtered; Partner Summary → CP detail), Monthly Summary charts, booking detail drawer with audit history, pagination, date and FY filters, milestone change history, contractual 14-working-day setting beside the 7-day threshold, new cancellation email wording.
5. **Executive form:** 50% invoice date from the form; Full invoice date manual (see Q3).

## 3. New database objects (schema `cpm`, same RLS pattern)

| Entity | Table | Notes |
|---|---|---|
| CP Portal | `cp_portals` | 1 per partner, created by trigger on `partners` insert; status Enabled/Disabled; disabled when partner deactivated |
| Portal Token | `cp_portal_tokens` | 256-bit random token shown once in the link; only its SHA-256 hash stored; rotate = new token, old one dead |
| Portal Access Log | `cp_portal_access` | time, page, IP hash, user-agent class; "Last Accessed" = latest row (says "a visit", never "who") |
| CP-facing projection | SQL functions `cpm.portal_*()` | explicit field allowlist; called only by the portal edge function with the token hash; never a view over the internal table |
| Project Content | `cp_project_content` | structured fields (description, highlights, unit types, amenities, specs, location, connectivity), Draft/Published, version history |
| Project Media | `cp_media` | AWS key + metadata, kind (project image, gallery, document), linked to project / CP / reward / invoice |
| CP Rewards | `cp_rewards` | name, description, date, project, award, image, certificate; per CP; audited |
| Portal Content | `cp_portal_settings` | About Jain Group, Help & Contact, FAQs: editable, published |
| Milestone history | `milestone_history` | trigger on `milestones` |
| Settings | `settings` keys | `pay_target_days` = 7, `contract_pay_working_days` = 14 |

## 4. Portal security (bearer link)

- Link: `/cp.html#t=<43-char random token>`. The token sits in the fragment, so it is never sent to servers or written in logs as a URL.
- Edge function `cp-portal` (public): hashes the token, finds the portal, checks Enabled **on every request**, derives the CP itself (never from the browser), returns only allowlisted fields. Rate limit per IP + token. Disable = the next request fails, including open tabs.
- Documents: 5-minute signed AWS links, created only after the token check, only for that CP's files.
- Stated in Settings: anyone holding the link can open it; the system cannot know who is viewing.

## 5. Known gaps and risks

- **Invoice Processing link is matching, not a relationship.** Bill Recording has no Booking field, so CP bills are matched by CP name + amount and executive bills by name. Fix: add an optional "CP booking" field to the Bill Recording form; then the link is exact.
- **Brokerage locking vs quarter count.** Fixed 27 Nov: each booking keeps the slab for its own place in the quarter; the column "Qtr Bookings" shows the live total; Excess Brokerage shows the difference.
- **Farvision has no CP/Broker data** (Broker Name is empty for every booking), so "identify CP bookings from the Agent/CP field" is not possible; CP bookings come from the CRM feed + manual entry.
- **Outgoing email:** Avishek's mailbox is not connected; emails stay queued until it is.

## 6. Phases (each ends with a check on localhost before the next)

| Phase | Content |
|---|---|
| 2 | Database for portals, tokens, content, media, rewards, history + triggers (applied after 20:00 IST) |
| 3 | CP Monitoring landing with 2 cards; Booking Monitoring additions (drilldowns, charts, drawer, filters, settings) |
| 4 | Executive form change (Full date manual) + new cancellation email text |
| 5 | Page Monitoring: CP Pages, Project Data, Media & Documents, Rewards |
| 6 | CP public portal (8 sections) + `cp-portal` edge function |
| 7 | Tests: cross-CP isolation, token revoke, calculations, duplicate prevention; then push on your word |

## 7. Decisions (Ayush, 27 Nov)

1. **Higher Specification Charges:** included in Consideration Value, as in the tracker.
2. **Gurukul + Ananta:** counted together for a CP's quarter count, as in the tracker.
3. **Executive Full Invoice Date:** from the executive's form, like the 50% date.
4. **Clicks:** drilldowns (CP Pending, Partner Summary) and a booking detail drawer with audit history are allowed.
