# VibeGate deployment — Vercel serverless (primary)

**Live URL: <https://vgevents.vercel.app/>** (production domain set 16 Dec 2026;
the earlier `i-yomi-events-booking-manager.vercel.app` alias was replaced in the
Vercel dashboard — the old address now 404s by design).

The submission runs on **Vercel** as a single serverless deployment of this
repository — no database server, no payment method, no extra accounts:

| Piece | What it is |
|---|---|
| `public/` | The browser UI, served by Vercel as static files (all page links use explicit `.html` URLs). |
| `api/index.js` | One Vercel Function running the **identical** composition root as local development (`createVibeGateServer`), over the in-memory repository. It seeds the judge accounts + catalogue on cold start (`scripts/seed-judges.js`). |
| `vercel.json` | Project pins (`framework: null`, no build/install, `outputDirectory: "public"`) plus rewrites: every `/api/*` request is splat-rewritten to `/api/index` (a filesystem catch-all matched only one segment live — see the AI log), and `/health` + `/openapi.json` map onto the same function. The handler normalises the two root aliases back. |

> **Decision note (15 Dec 2026):** the earlier Fly.io + Vercel-proxy topology
> (PR #12) was retired by choice in favour of this simpler Plan B — it needs
> no Fly account or payment-method card, and the whole app is one Vercel
> deployment. The Fly configuration remains in git history (PR #12) if a
> persistent host is ever wanted again; nothing in the app code depends on
> either topology. Locally, `npm start` still runs the persistent
> Node + SQLite server exactly as in Builds 5–10.

## Judge accounts (no signup needed)

Seeded automatically on every cold start by `api/index.js` via
`npm run seed:judges` logic (`scripts/seed-judges.js`). These are **public
demo credentials for assessment only**; do not reuse elsewhere.

| Role | Email | Password | Seeded state |
|---|---|---|---|
| Organizer | `organizer@vibegate.demo` | `VibeGateOrganizer26!` | Owns the 5-event published catalogue; can create/publish more. |
| Attendee | `attendee@vibegate.demo` | `VibeGateAttendee26!` | Holds a paid Lagos Tech Meetup booking (General ×2) — QR ready in My Tickets. |
| Attendee 2 | `attendee2@vibegate.demo` | `VibeGateAttendee26!` | Holds the only Kano Design Workshop seat (paid) — that tier is sold out, waitlist open. |
| Staff | `staff@vibegate.demo` | `VibeGateStaff26!` | Door check-in for any event. |

**Using several roles at once:** sessions are stored per browser profile
(`localStorage`), so two tabs of the *same* window share one login — judge
each role from a **separate incognito/private window** (or log out/in
sequentially in one window). There is no live push: after the organizer
publishes or changes something, refresh (or re-search) the attendee tab to
see it — the same fetch-on-navigation behaviour as the instructor's own
UI. Within one sitting on a warm instance all tabs share the same state
instantly on their next fetch.

Suggested judge walkthroughs (all within one sitting):

- **Organizer:** log in → Organizer Dashboard → create an event, add a tier, publish → it appears on Home for everyone.
- **Attendee:** log in → browse/search (try pagination) → book + pay with `4242 4242 4242 4242` → My Tickets shows the signed QR.
- **Staff:** log in → Door Check-in → select the event → paste/scan the attendee's QR token → admitted once; a second scan is refused with the first check-in time.
- **Waitlist/refund:** attendee joins the Kano waitlist; attendee 2 cancels in My Tickets (refund quote first) → seat offered to the waitlist head → accept → pay.

### Known limit — ephemeral state (read this before judging data persistence)

Serverless Functions have no persistent disk, so Plan B state lives in one
instance's memory. Consequences, honestly:

- The **seeded** judge logins and catalogue always come back on a fresh
  instance (cold-start seeding), so judging can always *start* cleanly.
- Data **created during** judging (a judge-published event, a new booking,
  a check-in) survives while the instance stays warm, but can disappear on
  a cold start or if requests land on a fresh instance. Login/QR tokens
  verify within the issuing instance.
- Within a single judge session (the normal assessment flow) everything
  behaves identically to the local server; cross-visit persistence is the
  one thing traded away for zero-infrastructure deployment. The fully
  persistent equivalent is one command away locally: `npm run seed:judges
  && npm start` (SQLite file, survives restarts).

## Deploy to Vercel

1. Vercel dashboard → **Add New → Project → import this repository**
   (`MelekhYomi/iYomi-Events-Booking-Manager`, branch `main`).
2. Framework preset: **Other**. Root directory: `./`. **No build command**
   and no output-directory override needed — `vercel.json` pins all of this
   (`framework: null`, no build/install, `outputDirectory: "public"`) plus
   the `/api/(.*) → /api/index` splat rewrite and the `/health` +
   `/openapi.json` rewrites, so the deployment is correct regardless of
   dashboard preset drift (the original FUNCTION_INVOCATION_FAILED outage
   was exactly such a mismatch — see the AI log).
3. Optional but recommended — Environment Variables (Project → Settings):
   - `AUTH_SECRET` — long random string (≥16 chars). Without it, a random
     per-instance secret is used (fine for a demo sitting; sessions reset
     with the instance either way).
   - `TICKET_SECRET` — a *different* long random string, same note.
   Generate with:
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
   Never commit real values.
4. Deploy. First request cold-starts the Function and seeds the judge data.

No other configuration exists: no database to provision, no volume, no
secrets to mount, no seed command to run by hand.

## Smoke checklist (run on the Vercel URL before submitting)

- [ ] `/health` returns `{"status":"ok"}` (via the rewrite)
- [ ] Home lists the 5 seeded events; search + pagination work
- [ ] Login as organizer → create event → add tier → publish → visible on Home
- [ ] Login as attendee → book → pay `4242…` → My Tickets shows booking + QR
- [ ] Login as staff → Door Check-in → scan attendee QR → admitted; rescan refused
- [ ] Attendee 2's Kano booking exists; attendee 1 can join the Kano waitlist
- [ ] `/docs.html` renders the API docs; `/openapi.json` returns the contract
- [ ] Wrong password shows the uniform `INVALID_CREDENTIALS` error (no crash)

Automated proof of the same journey: `test/planb-vercel.test.js` (handler
wrapped in a loopback server = Vercel's invocation model) and
`test/judge-seed.test.js`.

## Operations

- **Reset to a clean demo:** nothing to reset — a cold start (new
  deployment, or enough idle time) reseeds everything. Redeploying also
  gives a pristine instance.
- **Logs:** Vercel → Project → Logs (Function `api/index.js`).
- **Costs:** free-tier friendly at assessment scale; monitor usage in the
  Vercel dashboard.
- **Local persistent run:** `npm run seed:judges && npm start` →
  `http://localhost:3000` with SQLite at `data/ticketing.db` (git-ignored).

## Configuration reference

| Variable | Where | Purpose |
|---|---|---|
| `AUTH_SECRET` | Vercel env (optional, ≥16 chars) | Signs login tokens; stable per instance when set. |
| `TICKET_SECRET` | Vercel env (optional, ≥16 chars, different) | Signs QR ticket tokens. |
| `DATABASE_PATH` | Local only | SQLite file for `npm start`; unused by the Function. |
| `PORT` | Local/host only | Listen port for `npm start`; irrelevant on Vercel. |

`.env.example` remains the local configuration contract; never commit real
secret values.
