# VibeGate deployment — judge-ready runbook

VibeGate is submitted through **two deployments of the same codebase**, each
doing what it is actually good at:

| Deployment | Role | Why |
|---|---|---|
| **Fly.io** (Node + SQLite on a volume) | The authoritative judge deployment | The exact architecture tested locally: one long-running Node process, `node:sqlite` file at `/data/ticketing.db`. Accounts, events, bookings, QR state all persist between judge visits. |
| **Vercel** (static UI + rewrites) | The required public submission link | Serves the `public/` UI and proxies `/api/*`, `/health`, `/openapi.json` to the Fly backend. Same-origin API calls mean zero frontend changes and no CORS. |

```text
Judge ──► Vercel URL ──► static UI (public/) ──► /api/* ──rewrite──► Fly Machine ──► SQLite on Fly Volume (/data)
Judge ──► Fly URL directly (same app, same data) ────────────────────────────────────► Fly Machine ──► SQLite
```

> **Why not SQLite directly on Vercel?** Vercel Functions have a read-only
> filesystem except ephemeral, instance-local `/tmp`; Vercel's own docs warn
> that a file-based database such as SQLite cannot persist data there. A
> serverless in-memory deployment would lose judge accounts/bookings on cold
> starts. The proxy pattern above keeps Vercel in the submission while the
> data lives where file persistence actually works.
>
> **Why not Render free + a keep-awake ping?** A cron ping only prevents
> spin-down; Render's free web tier still has an ephemeral filesystem (and
> cannot attach persistent disks), so the SQLite file would still vanish on
> restart/redeploy. Fly's one-Machine/one-Volume model matches SQLite
> exactly, with no ping hacks.

## Judge accounts (no signup needed)

Seeded by `npm run seed:judges` (`scripts/seed-judges.js`, idempotent —
safe to re-run). These are **public demo credentials for assessment only**;
change/disable them after grading. Do not reuse elsewhere.

| Role | Email | Password | Seeded state |
|---|---|---|---|
| Organizer | `organizer@vibegate.demo` | `VibeGateOrganizer26!` | Owns the 5-event published catalogue; can create/publish more. |
| Attendee | `attendee@vibegate.demo` | `VibeGateAttendee26!` | Holds a paid Lagos Tech Meetup booking (General ×2) — QR ready in My Tickets. |
| Attendee 2 | `attendee2@vibegate.demo` | `VibeGateAttendee26!` | Holds the only Kano Design Workshop seat (paid) — that tier is sold out, waitlist open. |
| Staff | `staff@vibegate.demo` | `VibeGateStaff26!` | Door check-in for any event. |

Suggested judge walkthroughs:

- **Organizer:** log in → Organizer Dashboard → create an event, add a tier, publish → it appears on Home for everyone.
- **Attendee:** log in → browse/search (try pagination) → book + pay with `4242 4242 4242 4242` → My Tickets shows the signed QR.
- **Staff:** log in → Door Check-in → select the event → paste/scan the attendee's QR token → admitted once; a second scan is refused with the first check-in time.
- **Waitlist/refund:** attendee joins the Kano waitlist; attendee 2 cancels in My Tickets (refund quote first) → seat offered to the waitlist head → accept → pay.

## 1. Deploy to Fly.io (persistent backend)

Prerequisites: a Fly.io account (a payment method is required even for tiny
usage), the Fly CLI (`fly`), Node ≥ 22.13 locally if seeding outside Fly.

```bash
# 1. Create the app (name is GLOBALLY unique — if taken, choose another and
#    update `app = ...` in fly.toml AND the host in vercel.json to match).
fly apps create vibegate-events-app

# 2. Create the persistent volume for SQLite (once).
fly volumes create vibegate_data --size 1 --region lhr

# 3. Set stable signing secrets (generate each fresh; never commit them).
fly secrets set AUTH_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
fly secrets set TICKET_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"

# 4. Deploy the single machine (volume mounted at /data per fly.toml).
fly deploy
```

`fly.toml` already sets `DATABASE_PATH=/data/ticketing.db`, `PORT=8080`, the
volume mount, one always-running machine (`auto_stop_machines = "off"`,
`min_machines_running = 1` — keep **one** machine: SQLite volumes attach to a
single machine, so never scale this app horizontally), and a `/health` check.

### Seed the judge accounts + catalogue

```bash
fly ssh console -C "npm run seed:judges"
```

Idempotent: re-running creates nothing twice. Dates in the seeded catalogue
are computed relative to seeding day, so they stay in the future.

### Verify the Fly deployment

```bash
curl https://vibegate-events-app.fly.dev/health        # {"status":"ok"}
curl https://vibegate-events-app.fly.dev/api/events    # the 5 seeded published events
```

Then open the Fly URL in a browser and run the judge walkthrough above.

## 2. Deploy to Vercel (public front door)

1. Replace the placeholder host in `vercel.json` with your actual Fly app
   host (`https://<your-app>.fly.dev`) in all three rewrites — or keep the
   default `vibegate-events-app` if that name was available.
2. In the Vercel dashboard: **Add New → Project → import this repository**.
   Framework preset: **Other**. Root directory: `./`. No build command, no
   environment variables (the UI is static; the API is proxied).
3. Deploy. Vercel serves `public/` at the site root (zero-config static)
   and applies the rewrites: `/api/*`, `/health`, `/openapi.json` →
   Fly backend; everything else is the static UI.

Verify the Vercel URL: home page loads styled, the catalogue lists the
seeded events (proves the proxy), and each judge login above works.

## Plan B — if Fly.io gives any trouble (no card / no account needed)

`api/index.js` runs the identical app as a single Vercel Function over the
in-memory repository, seeding the judge accounts + catalogue **on cold
start** (`scripts/seed-judges.js`). It works with a free Vercel account
only — no Fly account, no payment method, no database to manage. It is
already in the repo and test-verified (`test/planb-vercel.test.js`); in
primary mode it stays dormant because `vercel.json`'s rewrites to Fly win.

To flip to Plan B (under a minute):

1. Empty the `rewrites` array in `vercel.json` (keep the `$schema` line) —
   `/api/*` then routes to the `api/index.js` Function instead of Fly.
2. (Optional) In Vercel → Settings → Environment Variables, set
   `AUTH_SECRET` and `TICKET_SECRET` (long random values) so tokens stay
   valid for the life of each instance; unset means per-instance random.
3. Redeploy on Vercel. Judge logins + seeded catalogue are live immediately.

**Known Plan B limits (why Fly stays primary):** state is in-memory per
function instance — data created during judging (a judge-published event, a
new booking) can disappear when an instance cold-starts or requests land on
a fresh instance, and logins/QRs only verify within the instance that
issued them. The seeded judge accounts and catalogue *do* come back on every
cold start, so a judge can always log in and demo the full journey within
one sitting. If Fly is merely delayed (not abandoned), restore the rewrites
and redeploy to return to the persistent setup.

## 3. Smoke checklist (run on BOTH URLs before submitting)

- [ ] `/health` returns `{"status":"ok"}`
- [ ] Home lists the 5 seeded events; search + pagination work
- [ ] Login as organizer → create event → add tier → publish → visible on Home
- [ ] Login as attendee → book → pay `4242…` → My Tickets shows booking + QR
- [ ] Login as staff → Door Check-in → scan attendee QR → admitted; rescan refused
- [ ] Attendee 2's Kano booking exists; attendee 1 can join the Kano waitlist
- [ ] `/docs.html` renders the API docs; `/openapi.json` returns the contract
- [ ] Wrong password shows the uniform `INVALID_CREDENTIALS` error (no crash)

## Reset / operations

- **Fresh demo data:** `fly ssh console -C "rm /data/ticketing.db"`, restart
  the machine (`fly machine list` → `fly machine restart <id>`), then re-run
  `npm run seed:judges` over SSH. All judge-created data is wiped.
- **Backups:** Fly Volumes support snapshots (`fly volumes snapshots list`)
  — take one before grading week.
- **Stop costs after assessment:** `fly apps stop vibegate-events-app`
  (keeps the volume/data) or `fly apps destroy` to remove everything.
- **Local equivalent:** `npm run seed:judges && npm start` gives the same
  judge experience on `http://localhost:3000` with `data/ticketing.db`.

## Configuration reference

| Variable | Where | Purpose |
|---|---|---|
| `PORT` | fly.toml `[env]` = 8080 | Fly internal port the server listens on. |
| `DATABASE_PATH` | fly.toml `[env]` = `/data/ticketing.db` | SQLite file on the persistent volume. |
| `AUTH_SECRET` | `fly secrets set` (≥16 chars) | Signs login tokens; stable so sessions survive restarts. |
| `TICKET_SECRET` | `fly secrets set` (≥16 chars, different) | Signs QR ticket tokens; stable so printed/held QRs survive restarts. |

Never commit real secret values — `.env.example` is the contract, and the
local `data/` directory is git-ignored.
