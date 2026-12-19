# VibeGate — Capstone Submission

**Event Ticketing & Booking System** — organizers publish events, attendees book tickets
and pay (mocked), staff admit attendees with signed QR codes. Plain HTML/CSS/JavaScript,
Node ≥ 22.13, zero npm runtime dependencies, SQLite locally / seeded serverless demo on
Vercel. Nine builds plus a Build-10 alignment build, each on its own branch and tag.

---

## 1. Deployed project + login details

| | |
|---|---|
| **Live site** | <https://vgevents.vercel.app/> |
| **GitHub repository** | <https://github.com/MelekhYomi/iYomi-Events-Booking-Manager> |
| **Submission branch** | `main` (tags `build-1` … `build-10`, one per build) |

**Judge logins — no signup needed.** These four accounts (plus a five-event catalogue and
sample tickets) are seeded automatically on every cold start of the live site:

| Role | Email | Password |
|---|---|---|
| Organizer | `organizer@vibegate.demo` | `VibeGateOrganizer26!` |
| Attendee | `attendee@vibegate.demo` | `VibeGateAttendee26!` |
| Attendee 2 | `attendee2@vibegate.demo` | `VibeGateAttendee26!` |
| Staff | `staff@vibegate.demo` | `VibeGateStaff26!` |

> Use a separate incognito/private window per role (sessions are per browser profile),
> and refresh a tab after another role changes something — updates appear on the next
> fetch; there is no live push.

## 2. Guidelines for instructors (run it yourself)

### Option A — live site (zero setup)

Open <https://vgevents.vercel.app/>, log in with any row from the table above, follow
the walkthroughs in [`docs/deployment.md`](docs/deployment.md).

### Option B — local (persistent SQLite)

```bash
git clone https://github.com/MelekhYomi/iYomi-Events-Booking-Manager.git
cd iYomi-Events-Booking-Manager
npm install          # no runtime dependencies; only tooling, safe to skip too
npm run seed:judges  # judge accounts + 5-event catalogue (idempotent)
npm start            # http://localhost:3000
npm test             # full suite: 162/162 pass
```

- **Node version: 22.13.0 or newer** (enforced via `engines` in `package.json`).
- Ports: app `3000`; override with `PORT=3100 npm start` (PowerShell: `$env:PORT=3100`).
- Demo scripts per build: `npm run demo`, `demo:build2` … `demo:build10`, `seed:bulk`,
  `oversell`, `benchmark` (see README → *Useful commands*).
- Never commit `.env`, secrets, databases, or `node_modules` — `.gitignore` enforces it;
  the repo contains only `.env.example` with placeholder names.

## 3. Repository structure for assessment

- **Build branches:** `build-1` … `build-10` all exist on the remote; each build went
  branch → detailed commit → pull request → merge to `main` → tag → push (PRs #1–#25).
- **AI engineering log:** [`docs/ai-log.md`](docs/ai-log.md) — every prompt cycle, what was
  found, what changed, including the live Vercel incident diagnosis.
- **API documentation:** live contract at <https://vgevents.vercel.app/openapi.json>,
  interactive docs at <https://vgevents.vercel.app/docs.html>, examples in
  [`docs/api-examples.md`](docs/api-examples.md), snapshot in [`docs/openapi.json`](docs/openapi.json).
- **This file:** [`SUBMISSION.md`](SUBMISSION.md) (attach this to the LMS).

## 4. What works (the experience)

- **Organizer:** log in → dashboard → create event, add tiers with capacities, publish /
  unpublish → events appear on Home for everyone; sees own bookings.
- **Attendee:** browse/search/sort/filter with pagination → event detail → choose tier and
  quantity → 15-minute hold → mock card payment (`4242 4242 4242 4242`) → My Tickets with
  **signed QR** → cancel with a live refund quote → join a sold-out tier's FIFO waitlist.
- **Staff:** Door Check-in → scan or paste a QR token → admitted exactly once; duplicate
  scans refused (`ALREADY_CHECKED_IN`), forged/foreign tokens refused.
- **Waitlist:** strict FIFO; a free seat offers the head of line for 15 minutes, reserved
  so it cannot be stolen; decline/expiry passes it on.
- **Refunds:** pure time-to-event policy enforced by a compare-and-set transition
  (no double refunds) — see [`docs/refund-policy.md`](docs/refund-policy.md).
- **Scale:** `npm run seed:bulk -- 2000` + paginated search; `npm run oversell`
  demonstrates last-seat integrity under concurrency.
- **Security:** scrypt password hashing, HS256 session tokens, signed QR payloads,
  role-based authorization, rate limiting, security headers/CSP —
  see [`docs/security-checklist.md`](docs/security-checklist.md).
- **Mobile:** responsive layout (fluid `max-width` columns; single-column stacking at
  900 px and 560 px; `viewport` meta on every page; reduced-motion honoured).

## 5. What does not work / known limits (honest)

- **Ephemeral demo state:** the live Vercel deployment is serverless with in-memory
  storage — accounts/bookings reset on a cold start. Judge accounts and the catalogue are
  re-seeded automatically, so every visit starts in a working state. Local `npm start`
  uses SQLite and persists.
- **No live push:** no websockets/polling — refresh (or re-search) after another role's
  change; same fetch-on-navigation model as the course reference UI.
- **Payments are mocked:** no payment provider, no real money, and card numbers never
  reach the API (token-only mock gateway).
- **No email/SMS notifications** (out of scope for the capstone).
- **Camera QR scanning** depends on browser `BarcodeDetector` support; paste-token entry
  works everywhere as the fallback.
- **Rate limiting is in-process** (resets on restart); TLS is terminated by the host.
- **`/docs.html` loads the Scalar renderer from a CDN** — that allowance is scoped to the
  docs response only; application pages keep a strict same-origin CSP.

## 6. Tests and verification

- `npm test` → **162/162 passing** (domain, search, API, auth, frontend seams, refunds,
  waitlists, expiry, QR/check-in security, serverless-entry journey, judge seed).
- **GitHub Actions CI** runs the suite on every push/PR.
- **Production acceptance probe (16 Dec 2026): 14/14 PASS** against
  `https://vgevents.vercel.app` — health, seeded catalogue (5 events), two-segment routes,
  all four role logins, seeded paid ticket, QR mint, staff check-in + duplicate refused
  (409), organizer event creation, static home, OpenAPI (22 paths).
- Re-run locally: `npm test`. The probe script is intentionally not committed (temporary);
  its results are recorded in [`docs/ai-log.md`](docs/ai-log.md).

## 7. Security

Scrypt password hashing with per-user salts · HS256 session tokens signed with
`AUTH_SECRET` · QR tickets signed with a separate `TICKET_SECRET` · role-based
authorization on every protected route · rate limiting · security headers and CSP ·
idempotent payment/booking transitions (CAS) · no secrets in git (`.env.example` only).
Full inventory: [`docs/security-checklist.md`](docs/security-checklist.md).

## 8. Privacy policy

What is collected (account + booking data), what is not (cookies, analytics, trackers,
card data), where it is stored, and retention: [`docs/privacy-policy.md`](docs/privacy-policy.md).

## 9. Refund policy

| Time until event start | Refund |
|---|---:|
| 7 days or more | 100% |
| 2 days or more | 50% |
| Under 2 days | 0% |
| Event already started | Refused (`EVENT_STARTED`) |

Full rules (holds, waitlist offers, double-refund protection):
[`docs/refund-policy.md`](docs/refund-policy.md).

## 10. Data protection

Storage and transport, secrets handling, access control, retention and deletion:
[`docs/data-protection.md`](docs/data-protection.md).

## 11. Terms and conditions

Educational-demo terms, acceptable use of the public judge credentials, availability:
[`docs/terms-and-conditions.md`](docs/terms-and-conditions.md).

## 12. Video demo (4–8 minutes)

**Demo video:** <https://drive.google.com/file/d/1UkMOTpK3V0CJhdk3WILCI36f14gvwAcw/view?usp=sharing>
(Google Drive · "Event Ticketing and Booking System.mp4" · shared anyone-with-the-link, verified publicly downloadable)

Suggested shot list (≈6 minutes):

| Time | Scene |
|---|---|
| 0:00–0:30 | Title: VibeGate + live URL; open the site on desktop **and** phone-width (responsive proof). |
| 0:30–1:30 | **Organizer** (incognito): log in → create event → add tier → publish → it appears on Home. |
| 1:30–3:00 | **Attendee:** log in → search/filter/paginate → book → pay `4242 4242 4242 4242` → My Tickets shows the signed QR. |
| 3:00–4:00 | **Staff:** Door Check-in → paste/scan the QR → admitted; scan again → refused with the first check-in time. |
| 4:00–5:00 | **Waitlist/refund:** sold-out Kano tier → join waitlist → attendee 2 cancels (refund quote) → seat offered → accept → pay. |
| 5:00–6:00 | **Repo tour:** build branches/tags, PR history, AI log, `npm test` (162/162), close on the live URL + this file. |

## 13. Quick index of every link

- Live site: <https://vgevents.vercel.app/> · API docs: `/docs.html` ·
  Contract: `/openapi.json` · Health: `/health`
- Repository: <https://github.com/MelekhYomi/iYomi-Events-Booking-Manager>
- This file: [`SUBMISSION.md`](SUBMISSION.md) · README: [`README.md`](README.md) ·
  AI log: [`docs/ai-log.md`](docs/ai-log.md) · Deployment runbook: [`docs/deployment.md`](docs/deployment.md)
- Policies: [privacy](docs/privacy-policy.md) · [refunds](docs/refund-policy.md) ·
  [data protection](docs/data-protection.md) · [terms](docs/terms-and-conditions.md) ·
  [security checklist](docs/security-checklist.md)
