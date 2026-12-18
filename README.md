# VibeGate — Event Ticketing & Booking

**Organizers publish events. Attendees book tickets. Staff check people in with QR codes.**

VibeGate is a complete nine-build capstone implementation of the Event Ticketing and Booking system — plus a post-Build-9 **Build 10 alignment/scale build** (bulk seeding, paginated search, refund/waitlist hardening). It includes a terminal domain core, search and sorting, a REST API, SQLite persistence, a browser frontend, authentication and roles, refunds, waitlists, expiry handling, signed QR check-in, security hardening, automated tests, and GitHub Actions CI.

## Live deployment

**<https://vgevents.vercel.app/>** — the submission running on Vercel (serverless Plan B: static UI + one function, judge accounts and a five-event catalogue seeded on every cold start). **No signup needed** — log in with the role credentials in [Judge accounts](#judge-accounts-no-signup-needed) below (also in `docs/deployment.md`, including the known ephemeral-state limit and the full judge walkthrough). The complete submission index — login details, instructor run guidelines, what works/limits, tests, and links to every policy — lives in **[SUBMISSION.md](SUBMISSION.md)** (attach that file to the LMS).

The repository is organized around the course workflow: each build was developed on a `build-N` branch, merged into `main` through a pull request, and tagged (`build-1` … `build-10`). Later builds deliberately supersede earlier mechanisms where the brief requires it—for example, Build 5 replaced Build 4's in-memory storage with SQLite, and Build 7 replaced Build 6's mock browser API with the real API. Build 10 deliberately does **not** adopt the instructor example's later renumbering or its React frontend: refunds/waitlists already shipped here as Build 8 and QR/CI as Build 9, and the brief's frontend is plain HTML/CSS/JavaScript.

## Quick start

### 1. Check Node

```bash
node --version
```

Node **22.13.0 or newer** is required.

### 2. Get the code

```bash
git clone https://github.com/MelekhYomi/iYomi-Events-Booking-Manager.git
cd iYomi-Events-Booking-Manager
```

There are **no npm runtime dependencies**, so `npm install` is not required. Optionally seed three published sample events into the local SQLite database:

```bash
npm run seed
# Optional: thousands of deterministic bulk events for pagination/scale checks
npm run seed:bulk -- 2000
```

### 3. Run the application

```bash
npm start
```

Then open:

- Application: <http://localhost:3000/>
- API documentation: <http://localhost:3000/docs.html>
- Live OpenAPI document: <http://localhost:3000/openapi.json>
- Health: <http://localhost:3000/health>

Stop the server with `Ctrl+C`.

### 4. Run the automated tests

```bash
npm test
```

The suite uses Node's built-in test runner. GitHub Actions runs the same command on every push and pull request.

## Try the complete flow

1. **Sign up as an organizer** from **Log in**.
2. Open the **Organizer Dashboard**, create an event, add at least one ticket tier, and publish it.
3. Log out and **sign up as an attendee** (or use a private browser window).
4. Browse/search events, open the published event, choose a tier and quantity, and book tickets.
5. Pay with a mock test card:
   - `4242 4242 4242 4242` succeeds.
   - `4000 0000 0000 0002` declines and leaves the booking pending for retry.
6. Open **My Tickets** to see the booking and, after payment, its signed QR code.
7. Sign up/login as **staff**, open **Door Check-in**, select the same event, and paste or scan the QR token. The first scan admits the ticket; a second scan is refused with the first check-in time.

A fresh clone contains no user accounts by default — `npm run seed` creates sample events only, and regular users sign up through the application. For assessment/demo deployments, `npm run seed:judges` additionally creates ready-made judge accounts for every role (see next section), so nobody has to sign up to see the full experience.

### Judge accounts (no signup needed)

Run once against any fresh database (locally or on the deployed host):

```bash
npm run seed:judges
```

| Role | Email | Password |
|---|---|---|
| Organizer | `organizer@vibegate.demo` | `VibeGateOrganizer26!` |
| Attendee | `attendee@vibegate.demo` | `VibeGateAttendee26!` |
| Attendee 2 | `attendee2@vibegate.demo` | `VibeGateAttendee26!` |
| Staff | `staff@vibegate.demo` | `VibeGateStaff26!` |

The seed is idempotent and also publishes a five-event catalogue owned by the judge organizer (with future dates), a paid Lagos Tech Meetup booking for attendee one (QR ready for a staff check-in demo), and the single sold-out Kano Design Workshop seat held by attendee two (waitlist demo). These are public demo credentials for assessment only — see `docs/deployment.md`. Judging tip: run each role from a separate incognito/private window (sessions are per browser profile), and refresh a tab after another role makes a change — updates appear on the next fetch, there is no live push.

### Refund and waitlist scenario

Use an organizer account to publish a one-seat tier. One attendee can book and pay for it; another attendee can then join the waitlist. When the paid attendee cancels:

1. My Tickets first shows a refund quote based on time until the event.
2. Confirming the cancel refunds by policy and releases the seat exactly once.
3. The waitlist head receives a 15-minute offer in **Seat offers**.
4. Accepting creates a pending booking that can then be paid through **Pay now**.

Unpaid bookings also expire after 15 minutes. A periodic maintenance job and lazy expiry checks release seats and pass offers onward.

## Deployment (Vercel serverless)

The submission deploys to **Vercel** as one serverless deployment of this repository (full runbook in [`docs/deployment.md`](docs/deployment.md)):

- **Static UI:** Vercel serves `public/` directly (all page links use explicit `.html` URLs).
- **API:** `api/index.js` is a catch-all Vercel Function wiring the identical composition root (`createVibeGateServer`) over the in-memory repository; it seeds the judge accounts and catalogue on cold start, so every judge login above works with zero infrastructure and no payment method. `vercel.json` adds only the `/health` and `/openapi.json` rewrites onto the Function.
- **Honest limit:** Function state is per-instance ephemeral — seeded logins/catalogue always return on a fresh instance, but data created mid-assessment can reset between visits. The persistent equivalent is local: `npm run seed:judges && npm start` runs the same app on SQLite (`data/ticketing.db`).

## The three hard problems and how VibeGate solves them

### 1. Overselling

One ticket remains and fifty buyers request it simultaneously. VibeGate uses one atomic SQLite reservation:

```sql
UPDATE ticket_tiers
SET sold = sold + ?
WHERE id = ? AND sold + ? <= capacity;
```

Only the request that changes a row wins. The memory repository implements the same contract with an uninterruptible check-and-set. Run:

```bash
npm run oversell
```

Expected result: **1 succeeds, 49 receive `SOLD_OUT`, and exactly 1 booking row exists**.

### 2. Refunds

Paid cancellations use a pure time-to-event policy:

| Time until event start | Refund |
|---|---:|
| 7 days or more | 100% |
| 2 days or more | 50% |
| Under 2 days | 0% |
| Event already started | Refused with `EVENT_STARTED` |

Exact boundaries belong to the better tier, and money is floored to whole cents. A compare-and-set (CAS) booking transition ensures only one caller can refund/release a booking.

### 3. Waitlists

Sold-out tiers use a strict FIFO queue. When seats free up, the head is offered them for 15 minutes. Offered seats are reserved in the tier's `sold` count immediately, so direct bookings cannot steal them. Declining or expiring passes the offer to the next person in line.

## Builds delivered

| Build | Final outcome | How to run / verify |
|---|---|---|
| 1 | Terminal domain core: events, tiers, bookings, capacity rule, linked-list FIFO waitlist, O(1) reference lookup | `npm run demo`; `npm run benchmark` |
| 2 | Pure search/filter/sort with a hand-written stable merge sort; publish/unpublish; first full domain test suites | `npm run demo:build2` |
| 3 | Layered architecture, booking state machine, `node:http` router/shell, `/health`, contained static serving | `npm run demo:build3` |
| 4 | REST API initially in memory: events, tiers, search, bookings, mock payment, cancellation | `npm run demo:build4`; see `docs/api-examples.md` |
| 5 | SQLite persistence and atomic oversell fix | `npm run seed`; `npm run oversell` |
| 6 | Browser frontend initially on mock data: browse/filter/sort, tiers, quantity picker, checkout and hold countdown | Historical state is at tag `build-6`; current UI is API-connected |
| 7 | Signup/login, scrypt passwords, HS256 tokens, roles, privacy, organizer dashboard, My Tickets; frontend switched to real API | `npm start` |
| 8 | Refund policy/quotes, pending expiry, FIFO waitlist offers, maintenance sweeps | `npm run demo:build8` |
| 9 | Signed QR tickets, staff check-in, duplicate/forgery protection, security headers, rate limiting, CI | `npm run demo:build9` |
| 10 | Bulk seeding, paginated event search (API + home pager), draft-join refusal, concurrent-join uniqueness, refund-failure rollback | `npm run seed:bulk`; `npm run demo:build10` |

The complete endpoint contract is documented in the live OpenAPI document. Generate the offline snapshot with:

```bash
npm run export:openapi
```

That writes `docs/openapi.json` from `src/http/openapi.js`, the same object served at `/openapi.json`.

## Architecture

VibeGate uses a layered architecture. Nothing calls upward.

```text
HTTP routes
  -> services
     -> domain rules
     -> repositories
        -> SQLite / in-memory store
```

| Layer | Location | Responsibility |
|---|---|---|
| HTTP shell | `src/http/app.js`, `src/http/router.js` | Routing, JSON parsing, static files, uniform errors, security headers |
| Routes/guards | `src/http/routes.js`, `src/http/guards.js` | HTTP translation, Bearer-token authentication, role gates |
| Services | `src/services/` | Event, booking, auth, seat, waitlist, and check-in rules |
| Domain | `src/domain/` | Validation, search/sorting, inventory rules, state machine, refund policy |
| Repositories | `src/repositories/` | Data access only; memory and SQLite implement the same async interface |
| Database | `src/db/` | SQLite schema and connection/migrations |
| Jobs | `src/jobs/maintenance.js` | Offer and pending-booking expiry sweeps |
| Browser | `public/` | Home, event checkout, login, tickets/QR, organizer dashboard, staff door |
| Scripts/tests | `scripts/`, `test/` | Runnable demonstrations and automated verification |

See [`docs/architecture.md`](docs/architecture.md) for diagrams, the data model, and the booking lifecycle.

### Data and lifecycle invariants

- Money is always whole cents/kobo, never floating-point currency.
- Booking states are `pending`, `paid`, `cancelled`, `refunded`, and `checked_in`.
- Legal booking moves are:
  - `pending → paid`
  - `pending → cancelled`
  - `paid → checked_in`
  - `paid → refunded`
  - `paid → cancelled`
- `cancelled`, `refunded`, and `checked_in` are final.
- Repository CAS transitions prevent double refunds, double seat releases, and double check-ins.
- Waitlist offers reserve seats in `sold` at offer time, preserving strict FIFO without special capacity cases.

## Authentication, roles, and security

| Role | Can do |
|---|---|
| `organizer` | Create/edit/publish their own events and tiers |
| `attendee` | Book, pay, cancel/refund, join waitlists, and view only their own tickets |
| `staff` | Admit signed QR tickets at an event door |

Security controls include:

- Passwords hashed with scrypt; hashes are never returned by the API.
- HS256 bearer tokens with algorithm pinning and expiry.
- Uniform login failures for unknown email and wrong password.
- Server-side role checks; hiding UI controls is never treated as security.
- Booking privacy: another attendee receives `404`, not confirmation that the booking exists.
- Separate secrets for login tokens and QR ticket tokens.
- Content Security Policy with no inline application scripts, `nosniff`, referrer restrictions, and framing protections.
- Per-IP sliding-window limits: login 10/minute and check-in 120/minute.
- Parameterized SQL and text-only DOM rendering (`textContent`, no data `innerHTML`).

See [`docs/security-checklist.md`](docs/security-checklist.md) for the threat-to-control map and honest limitations.

## Configuration

Copy the contract in [`.env.example`](.env.example) if you need custom settings. Do not commit a real `.env`.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP listen port |
| `DATABASE_PATH` | `data/ticketing.db` | SQLite file path |
| `AUTH_SECRET` | Random per boot if unset | Signs login tokens; set a long random value for real deployments |
| `TICKET_SECRET` | Random per boot if unset | Signs QR ticket tokens; must be separate from `AUTH_SECRET` |

If either secret is unset, startup prints a warning and issued tokens/QRs stop validating after restart.

## Useful commands

```bash
npm start                 # Run the full application
npm test                  # Run all automated tests
npm run seed              # Seed sample published events locally
npm run seed:bulk         # Add deterministic bulk events (default 2,000; -- N up to 1,000,000)
npm run oversell          # Demonstrate the last-seat race result
npm run export:openapi    # Regenerate docs/openapi.json from src/http/openapi.js

npm run demo              # Build 1 terminal story
npm run benchmark         # Build 1 Map vs Array.find benchmark
npm run demo:build2       # Build 2 search/publish showcase
npm run demo:build3       # Build 3 HTTP self-check
npm run demo:build4       # API walkthrough (now auth-aware)
npm run demo:build6       # Frontend serving and seam regression check
npm run demo:build8       # Refund/waitlist/expiry walkthrough on a fake clock
npm run demo:build9       # QR door/security walkthrough
npm run demo:build10      # Pagination + waitlist hardening walkthrough
```

There is no `demo:build5` or `demo:build7` script because Build 5 is demonstrated by `seed`/`oversell`, and Build 7 is demonstrated through the connected browser flow and automated auth/frontend tests.

## Version-control history

The course workflow is preserved in GitHub history:

- Branches: `build-1` … `build-10`
- Pull requests: #1–#10 (Build 10 alignment), all merged into `main`
- Tags: `build-1` … `build-10`
- Main currently represents the completed Builds 1–9 application, the post-Build-9 OpenAPI/README alignment, and Build 10 (bulk data + pagination + hardening).

Rules of the road:

- Work on `build-N`, open a pull request into `main`, and merge it.
- Never commit secrets, passwords, `.env` files, or local database files.
- Money remains whole cents/kobo.
- Every meaningful line of project code carries a comment explaining what it does, what it represents, and why it is written that way. Blank lines and lone closing braces are the only exceptions.
- Significant AI-assisted work is documented in [`docs/ai-log.md`](docs/ai-log.md).

## Project layout

```text
.github/workflows/      GitHub Actions CI
docs/                   Build briefs, stories, architecture, API and security docs
public/                 Browser HTML, CSS, API seam, session, pages, vendored QR encoder
scripts/                Demos, seed/oversell tools, OpenAPI exporter
src/config.js           Validated environment configuration
src/db/                 SQLite schema and connection/migrations
src/domain/             Pure rules: validation, search/sort, inventory, state machine, refunds
src/http/               Router, shell, routes, guards, OpenAPI, security headers
src/jobs/               Maintenance/expiry sweeps
src/lib/                Clock, password/token helpers, mock gateway, rate limiting
src/repositories/       Memory and SQLite repositories
src/services/           Auth, events, bookings, seats/waitlist, check-in
src/server.js           Composition root and server startup
test/                   Node test suites
```

## Documentation

- [Milestones](docs/milestones.md)
- **[Submission package](SUBMISSION.md)** — deploy links, judge logins, instructor run guidelines, what works / what doesn't, verification evidence, policies
- [Build 1](docs/build-1.md) · [Build 2](docs/build-2.md) · [Build 3](docs/build-3.md) · [Build 4](docs/build-4.md) · [Build 5](docs/build-5.md) · [Build 6](docs/build-6.md) · [Build 7](docs/build-7.md) · [Build 8](docs/build-8.md) · [Build 9](docs/build-9.md) · [Build 10](docs/build-10.md)
- [User stories and acceptance criteria](docs/user-stories.md)
- [Architecture](docs/architecture.md)
- [API examples](docs/api-examples.md)
- [Security checklist](docs/security-checklist.md)
- Policies: [Privacy policy](docs/privacy-policy.md) · [Refund policy](docs/refund-policy.md) · [Data protection](docs/data-protection.md) · [Terms and conditions](docs/terms-and-conditions.md) — also linked in every app page footer (`/privacy.html`, `/refunds.html`, `/terms.html`)
- [Debugging exercise](docs/debugging-exercise.md)
- [AI log](docs/ai-log.md)

## Troubleshooting

| Problem | Action |
|---|---|
| `command not found: node` | Install Node 22.13 or newer and open a new terminal. |
| `SyntaxError: Cannot use import statement` or unknown-option errors | Upgrade Node to 22.13 or newer. |
| `Cannot find module` | Run commands from the repository root, where `package.json` is. |
| `EADDRINUSE` / port already in use | Stop the other server or run with another port, for example `$env:PORT=3100; npm start` in PowerShell. |
| Login is rejected after restart | That is expected when `AUTH_SECRET` is unset because a random per-boot secret is used. Log in again or set stable secrets. |
| QR stops validating after restart | Set a stable `TICKET_SECRET`; unset means a random per-boot QR secret. |
| Seeded events are missing | Run `npm run seed`; note it intentionally does not duplicate into a non-empty database. Delete the local `data/` folder only if you want a fresh local database. |
| Camera scan unavailable | Use paste instead. Camera scanning requires browser `BarcodeDetector` support and permission; paste works everywhere. |

## Known scope and limitations

- Payments are simulated with mock tokens; no real money moves and card numbers never reach the API.
- Rate limiting is in-memory per process and resets on restart.
- The app does not terminate TLS itself; use HTTPS at the hosting layer for real deployment.
- The documentation page at `/docs.html` loads Scalar from a CDN. That allowance is scoped only to the docs response; application pages retain the stricter same-origin CSP.
- QR encoding uses a vendored MIT-licensed encoder in `public/js/qr.js`; VibeGate has no npm dependencies.
- Event search loads every published event (with tiers) on each request and then pages in memory. That is instant at class scale and keeps the domain rules pure, but a deployment with very large catalogues would need repository-level paging (`LIMIT`/`OFFSET` pushed into SQLite) before the seeder's 1,000,000-event ceiling becomes searchable at speed.
