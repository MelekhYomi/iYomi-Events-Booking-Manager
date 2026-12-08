# VibeGate — Event Ticketing & Booking

**Organizers publish events. Attendees book tickets. Staff check people in with QR codes.**

VibeGate is my capstone build of the Event Ticketing and Booking system,
built over nine weekly Builds (see [docs/milestones.md](docs/milestones.md)).
Each Build is a branch (`build-1` … `build-9`) merged into `main`, so the
Git history *is* the progress report — every commit describes exactly what
that Build delivered and how it was verified.

## Brand & design identity

VibeGate has its own identity throughout — deliberately distinct from any
reference implementation:

| Element | VibeGate choice |
|---|---|
| Name | **VibeGate** |
| Ink | Deep plum `#1B1230` |
| Primary accent | Coral `#FF5A5F` → amber `#FFB020` (used sparingly, for actions & highlights) |
| Paper | Warm off-white `#FBF7F0` |
| Headings | Fraunces (serif display, with Georgia/system fallback) |
| Body | Inter (with system-ui fallback) |

The design system lands with the frontend in Build 6
(`public/css/styles.css`); the terminal demo already speaks in the
VibeGate voice.

## Status: Builds 1–9 — complete capstone (demo-ready)

### Build 9 — try it (QR tickets + staff door + hardened shell)

```bash
npm run demo:build9   # door walkthrough: wrong-event/forged/attendee refusals, admit, duplicate, headers
npm start             # attendee: My Tickets shows a scannable QR on paid tickets · staff: Door Check-in page
npm test              # 141 tests incl. simultaneous-scan and rate-limit suites; CI runs the same on every push
```

The finished loop: organizer publishes → attendee books/pays → **signed
QR** on the ticket (payload is only `{ref, iat}` — no personal data) →
staff scan at the right door admits **exactly once** (CAS claim; duplicates
refused naming the first scan time, forged/wrong-event/cancelled refused
distinctly, attendees 403). Hardening: CSP (no inline scripts) +
nosniff/referrer on every response, per-IP rate limits on login (10/min)
and check-in (120/min) → 429, `.env.example` + `docs/security-checklist.md`,
and **GitHub Actions CI** (`.github/workflows/ci.yml`) running `npm test`
on every push and pull request. Our demo story for the assessor's
“the AI got this wrong” moment is the Build 7 checkout bug hunt in
[`docs/debugging-exercise.md`](docs/debugging-exercise.md).

### Build 8 — try it (refund quotes, waitlist offers, expiry)

```bash
npm run demo:build8   # deterministic walkthrough on a fake clock: pay→quote 100%→refund→offer→accept→pay→expiry sweep
npm start             # browser: cancel a paid ticket (quote first!), join a sold-out waitlist, accept an offer in My Tickets
npm test              # 128 tests incl. refund boundaries at exactly 7d/2d, CAS double-cancel, offer expiry pass-on
```

The rules, now enforced end-to-end: **refunds** by time-to-event (≥7d
100%, ≥2d 50%, <2d 0%, floored cents; started events refuse) — cancelling
always goes through a compare-and-set status transition, so seats release
**exactly once** even under racing cancel/pay/expire calls. **Pending
bookings expire** after 15 minutes (maintenance sweep every minute +
lazy expiry on pay → `BOOKING_EXPIRED`). **Waitlists** are FIFO with
15-minute offers that *reserve their seats in `sold`* (held seats can't be
stolen), passing to the next person on decline/expiry. All of it runs on
an injectable clock (`src/lib/clock.js`) — the tests move time instead of
waiting for it. One honest note: no instructor debugging-exercise handout
was in the docs pack, so `docs/debugging-exercise.md` documents our own
real Build 7 checkout bug hunt instead — swap in the handout when issued.

### Build 7 — try it (sign up → publish → book → My Tickets)

```bash
npm start                 # http://localhost:3000 — Log in (top right) to begin
npm test                  # 111 tests incl. auth (signup/login/tokens/roles/privacy) + frontend-api seam
```

The connected flow (all verified in the browser): **Sign up** as an
*organizer* → land on the **Dashboard** → create a draft → add tiers →
**Publish** (now on the public home list) → Log out → **Sign up** as an
*attendee* → open the event → book → pay with a test card (`4242…` pays,
`4000…0002` declines-and-retries) → **My Tickets** shows the paid booking
under your account — and only yours. Security shape: passwords scrypt-hashed
(never stored/returned), HS256 tokens (8h, alg-pinned, tamper/expiry
refused), role gates server-side (403 wrong role), booking privacy as 404s
(others' bookings don't exist to you), login failures uniform (no account
oracle). Set `AUTH_SECRET` in real deployments (boot warns when unset).
The frontend's one-file swap is done: `public/js/api.js` now `fetch`es the
real API with your Bearer token; pages never changed their contract.

### Build 6 — try it (the website, on mock data)

```bash
npm start                 # http://localhost:3000 — browse/filter/sort, open an event, book & pay (mock)
npm run demo:build6       # HTTP + seam checks (pages/assets served, no fetch in pages, no innerHTML)
npm test                  # 109 tests incl. test/mockApi.test.js (mock contract in Node)
```

What to see: plum hero with live catalogue stats → search/city/max-price/
sort (live filtering) → gradient event cards (date badges, Free/low-seats/
Sold-out states) → event page with selectable tier cards (General
pre-selected; sold-out tiers disabled) → quantity stepper with live total →
**Book tickets** holds seats with a **10:00 countdown** → checkout card form
(test cards on the form itself: `4242…` pays, `4000…0002` declines with
“seats still held” + retry) → confirmation ticket with the booking
reference. Architecture: pages call **only** `public/js/api.js` (the seam —
mock today, one-file `fetch` swap in Build 7); DOM built via `ui.js` `el()`
with `textContent` everywhere (no `innerHTML`); money formatted in one
place (`₦`, whole cents underneath). Design: VibeGate plum/coral/amber,
Fraunces display + Inter body, per-event gradient themes, sticky booking
rail, fully responsive + reduced-motion respected.

### Build 5 — try it (the last-seat race, before/after)

```bash
npm run seed      # once: 3 published sample events into data/ticketing.db (idempotent)
npm run oversell  # 50 buyers race for 1 seat -> 1 succeeds, 49 SOLD_OUT, 1 booking row (SAFE)
npm start         # data now survives restarts (delete data/ to start over)
npm test          # 103 tests, incl. test/oversell.test.js (S08 proof; fails if the fix is removed)
```

Build 5 in one paragraph: storage moved from memory to **SQLite**
(`node:sqlite`, `src/db/schema.sql` + `src/db/connection.js`, repository in
`src/repositories/sqlite.js` behind the *same* interface — services
unchanged; FKs on, WAL for files, every query parameterised, hard rules as
DB constraints incl. `CHECK (sold <= capacity)`). The last-seat race was
**reproduced first** (50 bookings succeeded into 1 seat; `sold` read 1 while
50 rows existed — see git history on `build-5`), then fixed in the database:
one atomic `UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ?
<= capacity`, whose changed-row count decides the winner (`reserveSeats` in
both repositories; memory edition is check+set with no `await` between).
No lock variable, no double-check — either still reads a stale number or
only exists inside one process (full reasoning in `docs/ai-log.md`).

### Build 4 — try it (the API, by hand or by script)

```bash
npm run demo:build4       # 11-step API walkthrough over real HTTP (create→tier→publish→search→book→decline→pay→sell-out→cancel→reuse)
npm start                 # then drive it yourself with curl — see docs/api-examples.md
npm test                  # 96 tests (API suite: S02–S07 through real HTTP)
```

End-to-end flow (all in memory for now — restarting clears it; Build 5
persists): create an event as organizer `org-1` (`x-user-id` header) → add
tiers → publish → anyone searches `GET /api/events?city=lagos&sort=price` →
attendee books (`pending`, reference issued) → pays `tok_success`
(`tok_declined` → 402, stays pending, retry freely) → cancelling unpaid
frees seats; paid cancels are refused until Build 8 refunds. Every error is
`{"error":{"code","message"}}` (401 no identity, 402 declined, 403 not
yours, 404 missing, 409 state clashes). Hoppscotch users can import
`docs/hoppscotch/build-4.collection.json` + the local environment and run
the folders in order. Architecture: routes (`src/http/routes.js`,
translation only) → services (`src/services/`, all rules, repository
injected) → domain (reused, not copied) + memory repository
(`src/repositories/memory.js`, async interface Build 5's SQLite mirrors)
+ mock gateway (`src/lib/mockPaymentGateway.js`, token-only, idempotent
per booking reference). Known Build 4 limit, fixed next build: booking
reads-checks-writes across `await`s, so simultaneous last-seat requests
can oversell — Build 5 makes it atomic in SQLite (S08).

Each Build ships a **runnable showcase you can render and test yourself**
(`npm run demo`, `npm run demo:build2`, `npm run demo:build3`, …).
Build 3 adds the web server — from here on, “render it” also means
opening your browser.

### Build 3 — try it (this one renders in your browser)

```bash
npm start                 # http://localhost:3000  — the VibeGate static site from public/
npm run demo:build3       # 10-check HTTP self-test (health, static, error shapes, traversal…)
npm run demo:build3 -- --serve   # same server, stays up for browsing (or just use npm start)
npm test                  # 81 tests: state machine (exhaustive), router, real-HTTP shell
```

Open http://localhost:3000 — you should see the VibeGate page served from
`public/index.html`; its “Check it yourself” links hit `/health` (JSON
`{"status":"ok"}`), `/css/styles.css`, and an unknown API route (the
standard JSON 404). Build 3 delivered: the layered architecture in
[docs/architecture.md](docs/architecture.md), the booking life cycle as
frozen data + `canTransition`/`assertTransition` in
`src/domain/bookingStateMachine.js` (e.g. paying a *cancelled* booking is
`INVALID_TRANSITION`), and the `node:http` shell in `src/http/` (tiny
`:param` router, one JSON error shape for everything, status mapping in
one place, static files that provably cannot escape `public/`). No API
routes yet — those are Build 4.

### Build 2 — try it

```bash
npm run demo:build2   # publish controls, public list, search/filter/sort story
npm test              # 50 tests: S02–S06 + S16 criteria, edge cases included
```

What to look for in the showcase: publishing the tierless “Empty Shopfront”
is refused `INVALID_STATE`; unpublishing hides Lagos Tech Meetup from the
public list (republishing restores it); `q="JAZZ"`, venue text, exact city,
the Dec-5-only date window (17:00 events included), the ₦3,000 price cap and
`onlyAvailable` each narrow the same list; the final section proves the
original list order is **identical** before and after searching/sorting.
Section 3 criteria are one line each in `scripts/demo-build2.js` — edit one
and re-run to experiment.

**You deliver (Build 1):** events, ticket tiers, bookings with a capacity
rule, a first-in-first-out waitlist, and fast lookup of a booking by its
reference code. It runs in the terminal. No server, no database.

Run it (Node ≥ 22.13, no packages to install — this project uses none):

```bash
npm run demo        # the whole story: sell-out, refusal, waitlist, cancel, next in line
npm run benchmark   # Map.get vs Array.find over 100,000 bookings
npm test            # Build 1 rule tests (node:test)
```

Expected demo beats: Tunde books 2 of 3 seats → Ngozi takes the last one →
Ibrahim is refused `SOLD_OUT` and nothing changes → Efua and Segun join the
waitlist → Tunde cancels (seats released exactly once) → **Efua is named
next in line**. Ids and booking references change on every run; that is
expected (they are generated with `node:crypto`).

The benchmark stores 100,000 bookings, then looks up 500 references by
`Array.find` (O(n) scan per lookup) and by `Map.get` (O(1) hash index).
On the machine this was built on: ~997 ms vs ~2 ms — roughly **450×
faster**, and the gap grows with the number of bookings. That is why the
store keeps a `bookingsByReference` Map beside the booking list.

### Build 1 code, in reading order

1. `src/domain/errors.js` — one `DomainError` type carrying a stable,
   machine-readable `code` (`VALIDATION`, `NOT_FOUND`, `SOLD_OUT`, …).
2. `src/domain/ids.js` — `newId()` / `newReference()` from `node:crypto`
   (never `Math.random`); references avoid 0/O and 1/I so they can be read aloud.
3. `src/domain/waitlistQueue.js` — FIFO queue as a linked list with private
   `#head`/`#tail`/`#size`; enqueue/dequeue/peek/size are all O(1).
4. `src/domain/inventory.js` — `createStore`, `createEvent`, `addTier`,
   `bookTickets`, `cancelBooking`, `findBookingByReference`, `joinWaitlist`
   (+ `seatsLeft`, `offerNextOnWaitlist`, `MAX_TICKETS_PER_BOOKING`).
   Money is whole cents; a failed booking changes nothing.
5. `scripts/demo.js` / `scripts/benchmark-lookup.js` — the story and the proof.

### Build 2 code, in reading order

1. `src/domain/validation.js` — the shared input rules, extracted unchanged
   from Build 1's `inventory.js` (`requireText`, `requireWholeNumber`,
   `requireDate`, `requireQuantity`, `seatsLeft`, `MAX_TICKETS_PER_BOOKING`,
   plus the `SOLD_OUT` guard). One home so domain, API and UI enforce one rule.
2. `src/domain/sorting.js` — hand-written **stable merge sort** (O(n log n)):
   new array out, input never touched, equal keys keep original order. The
   built-in array sort is not used anywhere in `src/`.
3. `src/domain/eventSearch.js` — pure S05 functions: `summarizeEvent`,
   `filterEvents` (text/city/date-range/price/availability),
   `sortEvents` (`date`/`price`/`availability`, ties by title then id),
   `searchEvents` (filter → sort).
4. `publishEvent` / `unpublishEvent` / `listEventSummaries` in
   `src/domain/inventory.js` — S04 visibility: drafts hidden by default,
   tierless events cannot publish (`INVALID_STATE`).
5. `scripts/demo-build2.js` (`npm run demo:build2`) — the renderable story;
   `test/sorting.test.js`, `test/eventSearch.test.js`, `test/publish.test.js`
   — one test per acceptance criterion (50 tests total, all passing).

## The nine Builds

| Build | Milestone | Status |
|---|---|---|
| 1 | Domain core in the terminal | ✅ done |
| 2 | Event search, sorting, backlog, first tests (S02–S06, S16) | ✅ done — `npm run demo:build2` |
| 3 | Architecture, state machine, server skeleton | ✅ done — `npm start` + `npm run demo:build3` |
| 4 | Working REST API (in memory) (S02–S07) | ✅ done — `npm run demo:build4` / `docs/api-examples.md` |
| 5 | SQLite and the overselling fix (S08) | ✅ done — `npm run oversell` (1 winner / 49 SOLD_OUT) |
| 6 | Frontend on mock data (S05–S07) | ✅ done — `npm start` (browse → book → mock pay in browser) |
| 7 | Login, roles and a connected app (S01, S13, S02–S04) | ✅ done — sign up → publish → book/pay → My Tickets (browser-verified) |
| 8 | Refunds, waitlist, expiry, real test suite (S09–S12) | ✅ done — `npm run demo:build8`; browser-verified refund + waitlist-offer flow |
| 9 | QR check-in, CI, security, demo-ready (S14–S16) | ✅ done — `npm run demo:build9`; browser-verified door flow |

Full criteria per Build: [docs/build-1.md](docs/build-1.md) …
[docs/build-9.md](docs/build-9.md). Backlog: [docs/user-stories.md](docs/user-stories.md).

## Rules of the road

- Work on `build-N`, merge to `main` through a pull request. Never push straight to `main`.
- Every Build ships something the student can **render and test directly** (`demo:build-N` script for terminal builds, later the running server/UI) — you should never have to trust that a Build works without seeing it.
- Never commit secrets, passwords, `.env` files, or local database files (`data/` is git-ignored).
- Money is whole cents/kobo, never decimals.
- **Every meaningful line of code carries a comment** — what the line does, what it represents, and why it is written that way. Blank lines and lone closing braces are the only exceptions. This applies to every file in every Build, and is stated in the header of `src/domain/errors.js`.
- Every significant AI prompt gets an entry in [docs/ai-log.md](docs/ai-log.md):
  what was asked, what came back, and what was wrong.
