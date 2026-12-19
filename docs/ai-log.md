# AI log — VibeGate

Every time an AI tool is given a significant prompt, add an entry: what was
asked, what came back, and what was wrong (or "nothing" — rarely true).
Read the code, run the checks in the Build's "Done when" list, and write
what you found. Your instructor will read this.

> Note on this file's history: the template shipped in `docs/` contained
> worked example entries for later Builds. Those were replaced in Build 1
> with this student's own log (see the `build-1` commit), so that every
> entry below describes code in *this* repository.

## Build 1

### Prompt 1: Build 1 prompt (docs/build-1.md) + VibeGate brand decision
- **What I asked:** Build the terminal domain core in plain JavaScript
  (ES modules, Node ≥ 22.13, no packages): `DomainError` with a machine
  code; `newId()`/`newReference()` from `node:crypto` (never
  `Math.random`); a linked-list FIFO `Queue` with private fields and O(1)
  enqueue/dequeue/peek/size (no `array.shift()`); `inventory.js` with
  `createStore`, `createEvent`, `addTier`, `bookTickets` (1–10 tickets;
  `SOLD_OUT` changes nothing; cancel releases seats exactly once; O(1)
  reference lookup via `Map`); a demo telling the sell-out/waitlist/cancel
  story; and a Map-vs-`Array.find` benchmark. The VibeGate branding and
  the demo story (Chiamaka/Tunde/Ngozi/Ibrahim/Efua/Segun, "Afrobeats on
  the Waterfront") were my own choices; so was deferring a GitHub push
  until the remote URL is shared — Build 1 is committed locally on
  the `build-1` branch and merged to `main`.
- **What came back:** `src/domain/errors.js`, `src/domain/ids.js`,
  `src/domain/waitlistQueue.js`, `src/domain/inventory.js`,
  `scripts/demo.js`, `scripts/benchmark-lookup.js`, plus my additions:
  `test/inventory.test.js` + `test/waitlistQueue.test.js` (18 tests),
  `package.json`, this README, and the `.gitignore` from the initial commit.
- **What was wrong (or "nothing"):** Three things I caught on review and
  fixed before committing. (1) My first draft of the date validator relied
  on `&&`/`||` precedence (`a && b || c`) — correct by accident, unreadable
  by intention; rewritten as an explicit `isDateInput` check. (2) The demo's
  final-summary line contained a leftover nonsense ternary
  (`cancelBooking === undefined ? '' : 'cancelled'`) from drafting; replaced
  with the booking's real status. (3) A test assertion hid its expected code
  behind `'VALIDATION'.length ? 'NOT_SOLD_OUT' : ''` — simplified to the
  literal code. I also verified the rules the brief cares about are *proven*,
  not just claimed: the demo shows `SOLD_OUT` leaving `sold`/`seatsLeft`
  unchanged and a second cancel refused with `INVALID_STATE`; `npm test`
  covers quantity 0/negative/fractional/>10, whole-cent pricing, unknown
  event/tier/reference, join-waitlist-when-seats-exist (`NOT_SOLD_OUT`), and
  queue drain-then-reuse (the tail-pointer reset bug class). Benchmark on
  this machine: 500 lookups among 100,000 bookings — `Array.find` 997 ms vs
  `Map.get` 2.19 ms (~455×), matching the O(n) vs O(1) prediction.
- **Rules I was unsure about:** whether `venue` is required on `createEvent`
  (Build 2's criteria only reject missing title/city or a bad date, so I
  kept `venue` optional and recorded the choice here); whether
  `joinWaitlist` should refuse duplicates (the brief's duplicate rule,
  `ALREADY_ON_WAITLIST`, is a Build 8 API concern, so the Build 1 domain
  queue simply records entries in order — Build 8 revisits this); and the
  exact reference format (8 chars, no 0/O or 1/I, no grouping hyphen, so
  the code can be typed into the later API exactly as printed).

### Prompt 2: line-by-line commenting standard (applies to every Build)
- **What I asked:** Ensure that, as we build, we add comments to each line of
  the code — what the line is doing, what it will do, or what it represents —
  because line-level commenting is part of the assessment and must never be
  missed in any Build.
- **What came back:** Every Build 1 file (`src/domain/*.js`,
  `scripts/demo.js`, `scripts/benchmark-lookup.js`, `test/*.test.js`)
  rewritten with a comment on every meaningful line: what the line does,
  what it represents, and why it is written that way. No executable logic
  changed — this was a comments-only pass, verified by re-running
  `npm test` (18/18), `npm run demo`, and `npm run benchmark` unchanged.
  The standard is recorded in the header of `src/domain/errors.js` and
  applies from the first line of every file in Builds 2–9.
- **What was wrong (or "nothing"):** "Every line" cannot literally include
  blank lines and lone closing braces — commenting those would bury the code
  and hurt readability, the opposite of the assessment's intent. The agreed
  standard, stated in each file header: every *meaningful* line commented;
  blank lines and lone `}`/`});` closers are the only uncommented lines.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md) + renderable showcase
- **What I asked:** Build 2 in plain JavaScript (no packages): hand-written
  stable `mergeSort` (no built-in sort anywhere in `src/`); pure
  `filterEvents`/`sortEvents`/`searchEvents` over event summaries (text in
  title/venue, exact city, inclusive date range with whole-day date-only
  `to`, cheapest-tier price cap, availability); `publishEvent` +
  `listEventSummaries` (no tiers → `INVALID_STATE`, drafts hidden); extract
  Build 1's validators into `validation.js` unchanged; tests for every
  S02–S06/S16 criterion. The student additionally required (a) the
  line-by-line commenting standard on every new/changed line, and (b) a
  runnable showcase they can render and test themselves each Build —
  delivered as `npm run demo:build2` (`scripts/demo-build2.js`), with the
  Build 1 demo untouched.
- **What came back:** `src/domain/validation.js`, `src/domain/sorting.js`,
  `src/domain/eventSearch.js`; `publishEvent`/`unpublishEvent`/
  `listEventSummaries` added to `inventory.js` (validators now imported
  from `validation.js` and `MAX_TICKETS_PER_BOOKING`/`seatsLeft`
  re-exported, so Build 1 imports/tests keep working verbatim);
  `test/sorting.test.js`, `test/eventSearch.test.js`, `test/publish.test.js`
  (50 tests total with Build 1's); `scripts/demo-build2.js` + the
  `demo:build2` script; S04 acceptance criteria authored into
  `docs/build-2.md` (the brief asks the students to write them — the
  student must review/own this wording); README Build 2 section.
- **What was wrong (or "nothing"):** Issues caught on review before
  committing. (1) Prototype trap: a sorter lookup via truthiness/`in` would
  accept `sortBy: 'constructor'` through `Object.prototype` — guarded with
  `Object.hasOwn`, with a regression test. (2) Fictional calendar dates:
  `new Date('2026-02-30')` rolls over to March instead of failing — the
  date-only parser round-trips y/m/d components and rejects mismatches
  (tested). (3) `null` price vs free: a tierless event's `minPriceCents`
  is `null`, and the price sorter must send it LAST via `?? Infinity`
  (a real `0` free tier must not be dragged down with it) while price
  FILTERS must exclude it — both covered by hand-built-summary tests the
  store fixture cannot publish into existence. (4) Publish/unpublish
  semantics were unspecified for repeats — chose idempotent toggles
  (double-publish is a no-op, not an error) and stated it in code + tests
  rather than leaving it accidental. (5) The built-in sort appears nowhere
  in `src/` or `test/` (verified by grep): even test oracles avoid it, so
  no naive checker can mistake a test helper for the implementation.
  Verified: `npm test` 50/50, `npm run demo` (Build 1 story unchanged),
  `npm run demo:build2` (full showcase), benchmark untouched.
- **Rules I was unsure about:** whether sorting by `startsAt` should compare
  ISO strings or epoch ms (summaries always carry normalised ISO-Z from
  `requireDate`, so text compare is chronological — but `filterEvents`
  compares epoch ms, which is format-proof; noted in code); whether a blank
  `q`/`city` should filter to nothing or everything (chose everything —
  an empty search box means "no constraint" — tests pin that choice);
  whether `listEventSummaries` summaries should embed per-tier detail
  (included copied `tiers[]` for Build 4's event view; summaries are copies,
  so the store cannot be mutated through them).

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md) + browser-renderable showcase
- **What I asked:** Build 3 in plain JavaScript (no packages):
  `docs/architecture.md` with the three Mermaid diagrams (layers with
  may/may-not sentences, data model, booking life cycle);
  `src/domain/bookingStateMachine.js` as frozen data with
  `canTransition`/`assertTransition` (`INVALID_TRANSITION` on illegal
  moves); a `node:http` router (`src/http/router.js`, `:params`) and shell
  (`src/http/app.js`: `GET /health`, JSON 404 for unknown `/api`, JSON 400
  for bad JSON, one `{"error":{"code","message"}}` shape, static files from
  `public/` that can never escape it, no stack traces to clients);
  `src/server.js` + `src/config.js` (`PORT` env, default 3000) and a
  `start` script; tests for every legal/illegal move, the router, and a
  real HTTP `/health` request. Standing requirements carried over: every
  meaningful line commented, and a showcase the student can render/test
  themselves — here `npm run demo:build3` (10-check self-test) plus
  `npm start` serving a real page in the browser.
- **What came back:** all of the above, plus `Router` shorthand verbs and a
  `createRouter()` factory; `parsePort()` as a pure, testable helper;
  `public/index.html` + `public/css/styles.css` seeding the VibeGate design
  tokens (plum/coral/amber, Fraunces/Inter) so static serving has something
  real to serve and Build 6 inherits the shell; `scripts/demo-build3.js`
  (self-check mode + `--serve` stay-up mode); tests
  `bookingStateMachine.test.js` (exhaustive 5×5 matrix),
  `router.test.js`, `httpApp.test.js` (real HTTP incl. leak-free 500,
  oversized-body cap, HEAD, traversal + symlink containment),
  `config.test.js` — 81 tests total, all passing. `npm start` smoke-verified
  live (`/health` → `{"status":"ok"}`, `/` → 200), process stopped after.
- **What was wrong (or "nothing"):** Traps designed-for and tested rather
  than discovered in production: (1) HEAD requests — an implicit
  `request.method === 'HEAD'` check buried in static serving (and none for
  routed handlers) would send bodies on HEAD responses; the shell now has
  one explicit `headOnly` path (GET-route fallback, headers incl.
  content-length, zero body bytes) with a wire-level test. (2) UTF-8 split
  across body chunks — concatenating chunk *strings* corrupts a multi-byte
  character straddling a chunk boundary; bodies are buffered as Buffers and
  decoded once. (3) `fetch` normalises `/../` client-side, so a naive test
  would "prove" traversal safety without ever sending a traversal — the
  tests send encoded dot-segments VERBATIM via raw `node:http`, against a
  temp public/ with a secret beside it, plus a real symlink-escape case.
  (4) `Number('') === 0` would silently turn an empty `PORT=` into port 0;
  `parsePort` treats '' as unset (→3000) and rejects `3000x`/fractions
  (where `parseInt` would silently accept). (5) `'constructor'` as a state
  or sort key must not pass via `Object.prototype` — `Object.hasOwn`
  guards in the state machine (and Build 2's sorter) with regression tests.
  Deliberately NOT done yet (later Builds, noted in architecture.md):
  API routes/services/repository (Build 4), database path + auth secrets
  in config (Builds 5/7), security headers/rate limiting (Build 9).
- **Rules I was unsure about:** whether `assertTransition` on an *unknown*
  state should say INVALID_TRANSITION or VALIDATION (chose
  INVALID_TRANSITION with `allowed: []` — the move is illegal; unknown
  states are the caller's bug, and one code keeps the API mapping simple);
  whether HEAD should fall back to GET routes or 404 (chose fallback —
  HEAD /health succeeding is what health tooling expects); whether bad
  JSON to an *unmatched* route should be 400 or 404 (body is parsed before
  dispatch, so 400 wins — consistent with "bad JSON is always a 400");
  whether double `Content-Length` on HEAD errors needed special handling
  (sendJson computes one length for both modes — tested).

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md) + renderable showcase
- **What I asked:** Build 4 in plain JavaScript (no packages): an async
  in-memory repository (`src/repositories/memory.js`, same interface
  SQLite will mirror in Build 5); `eventService`/`bookingService` holding
  ALL business rules over an injected repository (domain rules reused via
  `validation.js`/`eventSearch.js`/`bookingStateMachine.js`, never copied);
  a mock payment gateway (`tok_success` pays, anything else declines,
  token-only, idempotent per booking reference); REST routes for
  create/tier/publish/unpublish/search/book/pay/cancel-unpaid with the
  `x-user-id` identity contract until Build 7; API tests against a real
  listening server for S02–S07. Standing requirements: line-by-line
  comments, and a showcase I can render/test myself (`demo:build4` +
  `npm start` with curl per `docs/api-examples.md`).
- **What came back:** `src/repositories/memory.js` (structuredClone
  copy-in/copy-out), `src/lib/mockPaymentGateway.js` (decline-as-result,
  idempotency ledger, `chargeCount` for tests),
  `src/services/eventService.js` + `bookingService.js` (factory-injected
  repo/gateway/clock; public booking view strips id/userId/chargeId),
  `src/http/routes.js` (translation only), `server.js` composition-root
  wiring, `401/402/403` added to the shell's one status map,
  `test/api.test.js` (15 tests, real HTTP), `scripts/demo-build4.js`
  (11-step walkthrough), `docs/api-examples.md` persistence note corrected
  to Build 4 reality (in-memory; SQLite sentence returns in Build 5).
  Also added beyond the prompt's route list, because S04/api-examples need
  them: `POST .../unpublish`, `GET /api/events/:id`,
  `GET /api/bookings/:reference`, and `GET /api/bookings` (own list).
- **What was wrong (or "nothing"):** Decisions/tricks caught on review:
  (1) Mass assignment — services read ONLY named fields from bodies
  (`title/city/venue/startsAt`, `tierId/quantity`, `paymentToken`), so a
  client-sent `id`/`status`/`userId`/`amountCents` is ignored; the tier's
  price and the actor's identity are server-derived. (2) Paid-cancel code:
  the state machine ALLOWS paid→cancelled (Build 8's refund path), so
  Build 4's "unpaid only" policy is layered AFTER `assertTransition` as
  INVALID_STATE — while already-cancelled fails the machine itself as
  INVALID_TRANSITION. The distinction is commented at the exact lines.
  (3) Booking on a draft event's tier: INVALID_STATE ("not open for
  booking") rather than NOT_FOUND — the tier exists; the event isn't open.
  (4) Draft-event reads: owner 200, everyone else 404 (drafts leak
  nothing), while booking reads by a non-owner are 403 in Build 4 —
  Build 7 tightens those to 404; flagged in code + tests as a deliberate
  evolution, not an inconsistency. (5) Double-pay: refused by the state
  machine BEFORE the gateway is touched, and the gateway's
  reference-keyed idempotency is the second lock — tested at the API
  level (409) with `chargeCount` available to prove single-charge.
  (6) References are case-normalised on lookup (humans type lowercase).
  (7) The shipped `api-examples.md` claimed SQLite persistence (Build 5
  text) — corrected for this Build so the docs never promise what the
  code doesn't do yet. Known gap left on purpose, documented in
  `bookingService.js` header: read-check-write booking can oversell
  under concurrency until Build 5's atomic `reserveSeats`.
- **Rules I was unsure about:** whether `GET /api/bookings` (list mine)
  belonged in Build 4 (included — S13's list behaviour is cheapest to
  prove now over the same repository method Build 7 needs; noted as
  ahead-of-schedule); whether unknown payment tokens should decline or
  400 (decline-as-result for any token ≠ tok_success — a gateway declines
  cards, it doesn't validate spellings; missing/blank token is VALIDATION
  at the service); whether no-tier publish vs draft-booking codes should
  match (both INVALID_STATE — same "event not sellable yet" family).

## Build 5

### Prompt 1: move to SQLite and reproduce the problem (docs/build-5.md)
- **What I asked:** `src/db/schema.sql` + `src/db/connection.js` on
  `node:sqlite` (users/events/ticket_tiers/bookings with PK/FK/UNIQUE/CHECK
  incl. `CHECK (sold >= 0 AND sold <= capacity)`); `src/repositories/sqlite.js`
  with the same async methods as `memory.js` (services unchanged, every
  query parameterised); `scripts/seed.js` + `seed` script (server data
  survives restart via `DATABASE_PATH`); `scripts/oversell-demo.js` + 
  `oversell` script firing 50 simultaneous bookings at a 1-seat tier with
  `Promise.all`, printing successes + seats sold. Explicitly: reproduce
  first, do NOT fix yet — this stage is committed separately (`7049b87`) so
  the red state is in git history.
- **What came back:** schema with FK enforcement (bare `INSERT OR IGNORE`
  user rows for pre-login `x-user-id` actors, so organizer/attendee FKs
  resolve before Build 7 signup exists), integer-type CHECKs (SQLite is
  dynamically typed — `typeof(price_cents)='integer'` rejects 10.5/'500'),
  indexes on the hot FK columns; connection with per-connection
  `PRAGMA foreign_keys=ON`, WAL + busy_timeout for files; SQLite repository
  (prepared-once statements, snake↔camel mappers, NULL optionals omitted to
  match memory shapes, newest-first by rowid); server default swapped to the
  SQLite file in ONE line (`server.js`), tests/demos injecting hermetic
  repos; idempotent seed (3 published shows via the real eventService).
  **Reproduction result (before fix): 50 succeeded, 0 SOLD_OUT,
  `tier.sold = 1` of capacity 1, but 50 booking ROWS in the database.**
- **What was wrong (or "nothing"):** The race is a lost update, and the
  schema CHECK does NOT catch it: every racer read sold=0 (all suspended at
  their first `await` before any write), passed the seats check, then wrote
  `sold = 0 + 1 = 1` — the column looks perfect while 50 rows exist. The
  demo therefore counts booking ROWS from the file (cold re-read), not the
  `sold` column — counting only `sold` would have declared the bug fixed.
  Two more traps handled: SQLite ignores FKs unless `PRAGMA foreign_keys=ON`
  runs on *every* connection (set in `openDatabase`, tested via ghost-event
  FK rejection); and pre-Build-7 `x-user-id` actors have no users rows, so
  the repo ensures a bare user per actor id (`INSERT OR IGNORE`) — exactly
  the rows later signup (Build 7) will fill in. `test/oversell.test.js` was
  written at this stage and verified FAILING (actual 50 winners, expected 1,
  both repositories) before being held for the fix commit.

### Prompt 2: fix it (docs/build-5.md)
- **What I asked:** fix the oversell IN THE DATABASE: reserve seats with one
  atomic `UPDATE ... SET sold = sold + ? WHERE id = ? AND sold + ? <=
  capacity`, judged by changed-row count (0 = lose = SOLD_OUT), no lock
  variable, no second check; mirror `reserveSeats`/`releaseSeats` in the
  memory repository; add `test/oversell.test.js` (50 racers → 1 success,
  49 SOLD_OUT; must fail if the fix is removed); re-run the demo for the
  before/after numbers.
- **What came back:** `reserveSeats`/`releaseSeats` in both repositories
  (SQLite: single atomic UPDATEs, `.changes === 1` verdict; memory:
  check+set in one await-free synchronous block — same contract, honest
  mechanism); `bookingService.book` now decides seats ONLY via
  `reserveSeats` (the earlier tier read supplies event/price facts, never
  availability; on loss it re-reads solely to report the true remainder in
  the SOLD_OUT message) with `releaseSeats` give-back if the booking insert
  then fails; `cancel` releases via `releaseSeats`. **After-fix demo (same
  command, same script): 1 succeeded, 49 SOLD_OUT, 0 other errors,
  sold = 1, booking ROWS = 1 → SAFE.** `test/oversell.test.js` green on
  both repositories (103 tests total); seed persistence verified across a
  real server restart (3 seeded events served after relaunch).
- **Why a lock variable or a second check does not work:** Checking twice
  reads the same stale number twice — every racer can read "1 left" before
  any of them writes, and a second read usually happens before the first
  write lands too; double-checking only shrinks the race window, never
  closes it. A lock variable lives inside ONE Node process: a second
  server process (or a script) writing the same database never sees it,
  and a forgotten unlock after an error would block every later booking
  forever. The atomic UPDATE has neither flaw — the check and the take are
  a single statement the database executes indivisibly, whoever connects.
- **What was wrong (or "nothing"):** (1) The insert-failure path needed
  rework under the new mechanism: seats are reserved BEFORE the booking
  row exists, so a failed insert must `releaseSeats` or the seat leaks —
  handled in the catch (and counted in the demo's other-errors = 0).
  (2) `cancel`'s old manual `sold -= quantity` + `updateTier` had the same
  lost-update shape (two concurrent cancels could both read sold=2 and
  both write sold=1, releasing once while cancelling twice) — replaced by
  atomic `releaseSeats`; the exactly-once status guarantee (Build 8's
  compare-and-set) still belongs to Build 8, noted here so it isn't
  mistaken for done. (3) Verified the regression test's teeth empirically:
  it failed on BOTH repositories pre-fix (50 winners) and passes post-fix —
  S08's second criterion demonstrated, not asserted.

## Build 6

### Prompt 1: Build 6 prompt (docs/build-6.md) + visual verification
- **What I asked:** Build 6 in plain HTML/CSS/JS (ES modules, no framework,
  no build step): `public/index.html` (search, city filter, max price, sort)
  and `public/event.html` (tiers, quantity picker, checkout with hold
  countdown, mock-card payment); `public/js/ui.js` `el()` helper building
  DOM with `textContent` only (never innerHTML for data);
  `public/js/mockData.js` + `public/js/api.js` exposing
  `listEvents/getEvent/createBooking/pay` (plus `getBooking/cancelBooking`)
  returning real-API-shaped promises from mock data — pages must never
  fetch directly; whole-cents prices formatted in ONE function
  (250000 → ₦2,500); quantity capped at 10 and seats-left; sold-out tier
  marked + unbookable (disabled); declined card shows an error and allows
  retry with the hold still ticking; every control labelled, buttons for
  actions / links for navigation. Standing requirements: line comments on
  every meaningful line (CSS/HTML sections included), and a showcase the
  student renders themselves (`npm start` in the browser +
  `npm run demo:build6` self-check).
- **What came back:** a full VibeGate frontend — plum/coral/amber tokens
  grown from the Build 3 seed CSS into a component system (hero, filter
  card, gradient event cards with date badges + sold-out/low-seat stamps,
  tier radio-cards with selection tick, quantity stepper, sticky booking
  rail, checkout with 10-minute hold countdown, test-card form, success
  ticket); mock catalogue of 6 published shows incl. a deliberately
  sold-out tier and a 4-seats-left tier; mock api with the real API's
  shapes/codes (discounting: derive-don't-store seatsLeft, crypto
  references, `holdUntil`, `PAYMENT_DECLINED` leaving the booking pending,
  machine-style guards on pay/cancel); `test/mockApi.test.js` proving the
  mock contract in Node; `scripts/demo-build6.js` (served-asset + seam
  checks). **Visually verified in the side browser, end to end:** home
  render → Lagos Tech Meetup → VIP ×2 = ₦30,000 → Book (ref issued,
  countdown 10:00) → declined card …0002 → “declined… seats still held
  07:07” → valid card …4242 → “You're booked!” confirmation; sold-out
  event's tier button `disabled` with “Sold out” Book label.
- **What was wrong (or "nothing"):** Reviewed-and-fixed before commit:
  (1) My first `refreshTierCards()` matched cards by aria-label prefix —
  fragile nonsense; replaced with a `data-tier-id` hook (identity is never
  parsed from labels). (2) The demo script's source checks initially
  false-failed on the words `fetch(`/`innerHTML` inside *comments that
  explain the rules* — checks now strip `//` comments before matching
  (documentation naming a banned API is not using it). (3) Duplicated
  artwork badges on cards (gradient stamp + footer text) would double-
  announce to screen readers — the art stamp sits inside an
  `aria-hidden` art region; the footer badge is the AT-visible one.
  (4) Countdown correctness: ticking decrements drift (sleeping tabs);
  the timer computes remaining from the fixed `holdUntil` instant every
  tick (ceil), so a slept tab still shows the true remaining hold —
  and expiry releases seats via `cancelBooking` instead of stranding them.
  (5) Mock/real parity choices made explicit: unknown or draft tier →
  mock 404 (documented simplification vs real API's INVALID_STATE for
  drafts), double-pay → INVALID_TRANSITION (real-API parity over the
  looser instructor mock), real card-shaped form mapping …0002→decline /
  else→success against the hint printed on the form. Field errors set
  `aria-invalid`-style messaging through the alert box; expiry is
  validated as a real future MM/YY, never trusted from the picker.
  Verified: `node --check` clean on all modules; `npm test` 109/109;
  `npm run demo:build6` all PASS; full browser flow above incl. declined
  retry succeeding on the SAME hold/reference.
- **Rules I was unsure about:** whether the home sort/menu should include
  date-range + availability (brief lists search/city/max-price/sort —
  date bounds are supported by the mock api for parity but not exposed as
  home controls yet; `onlyAvailable` toggle added beyond the brief as a
  cheap, honest filter); whether mock references should look like the
  instructor's `BK-0001` (chose real-API-shaped 8-symbol crypto codes so
  Build 7's swap is invisible to pages); whether expiry at 10 minutes is
  demo-friendly (yes — long enough to read the form, short enough to
  plausibly expire in class; the countdown makes the value visible).

## Build 7

### Prompt 1: Build 7 prompt (docs/build-7.md) + connected frontend
- **What I asked:** Build 7 in plain JavaScript (no packages): scrypt
  password hashing + HS256 tokens in `src/lib/` (`node:crypto`, random
  salt, constant-time compares, alg pinned, expiring, secret from env);
  `authService` (signup ≥8-char passwords + role whitelist, uniform
  INVALID_CREDENTIALS login with dummy-hash timing, EMAIL_TAKEN,
  `/api/auth/me`); `src/http/guards.js` (`requireUser`/`requireRole`/
  `optionalUser`) replacing `x-user-id` EVERYWHERE with Bearer tokens;
  organizer ownership → FORBIDDEN, attendee booking privacy → NOT_FOUND
  (S13); frontend: `js/api.js` swapped mock→fetch (same exports/shapes),
  `js/session.js`, new `login.html` (login+signup), `tickets.html`
  (My Tickets), `organizer.html` (create/tier/publish dashboard), header
  session nav; tests for signup/login/bad+expired+tampered tokens,
  wrong-role, and cross-attendee reads. Standing rules: line comments
  everywhere, renderable showcase (`npm start` browser flow).
- **What came back:** all of it — `lib/password.js` (`scrypt$salt$hash`),
  `lib/token.js` (verify returns null on ANY fault: shape/alg/signature/
  expiry), `services/authService.js` (publicUser whitelist — hash can
  never serialise), users in BOTH repositories (+ `password_hash` schema
  column with a `connection.js` ALTER-TABLE migration for pre-Build-7 DB
  files), services refactored from string actors to verified token actors
  (`{id, role}` — seed/oversell/tests updated to match), routes role-gated
  (organizer write verbs, attendee booking verbs, optionalUser only for
  event reads), `listOwnEvents` + `GET /api/my/events`, `401/403/409`
  auth codes in the shell map, frontend pages above with loading/error/
  empty states and role-based landing. `mockData.js` + `mockApi.test.js`
  deleted (retired with the mock); `frontendApi.test.js` proves the seam
  against the real server; `demo-build4` updated to signup+tokens;
  `demo-build6` seam checks updated (fetch present, no innerHTML).
  **Browser-verified end to end:** organizer signup → dashboard → create
  draft → add ₦5,000×50 tier → Publish → logout → attendee signup →
  book ×2 (₦10,000) → pay 4242… → “You're booked!” → My Tickets shows
  the paid ticket (and the earlier pending attempt, correctly labelled
  after a copy fix — see below).
- **What was wrong (or "nothing"):** Real bug caught ONLY by the visual
  E2E: checkout failed `paymentToken is required` because `event.js`
  reads `api.SUCCESS_TOKEN`, which the new fetch `api.js` didn't export
  (the Build 6 mock did) — Node tests used literal token strings and
  sailed past it. Fixed by exporting the constants from `api.js` +
  regression assertions in `frontendApi.test.js`; re-ran the browser flow
  to green. Also caught in screenshots: My Tickets labelled a *pending*
  booking “Paid ₦…” — amount line is now status-aware. Design decisions
  worth the assessor's attention: (1) booking privacy tightened
  FORBIDDEN→NOT_FOUND (Build 4 answered 403; existence itself is now
  hidden — tests updated in `api.test.js` + demo); (2) login failures are
  byte-identical for unknown-email vs wrong-password, with a dummy scrypt
  verification on the unknown path so timing doesn't oracle either;
  (3) role gates live in routes (HTTP edge) while ownership lives in
  services — both enforced, neither duplicated; (4) `AUTH_SECRET` unset →
  random per-boot secret + startup warning (class-demo friendly, honest
  about logins dying on restart); (5) real bookings carry no `holdUntil`
  (expiry is Build 8), so the checkout countdown degrades to a static
  “seats held” message instead of inventing a deadline; (6) schema
  migration via PRAGMA table_info + ALTER (CREATE IF NOT EXISTS never
  adds columns to existing files — the seeded DB upgrades in place).
  Verified: `npm test` 111/111; `demo:build4` + `demo:build6` green on
  tokens; full browser flow above (server stopped after).
- **Rules I was unsure about:** whether signup should require a name
  (kept required via the shared text rule — identifiers in tickets/
  dashboard read better with one; login needs none); whether staff should
  be selectable at signup (yes — the prompt's role list includes staff,
  and Build 9's check-in needs staff accounts to exist; tickets page
  routes staff to an honest “arrives in Build 9” notice meanwhile);
  whether `GET /api/auth/me` should return the user bare or enveloped
  (chose `{user}` envelope, consistent with signup/login responses).

## Build 8

### Prompt 1: Build 8 prompt (docs/build-8.md) + browser E2E
- **What I asked:** Build 8 in plain JavaScript (no packages):
  `src/lib/clock.js` (controllable time, production = system clock);
  `src/domain/refundPolicy.js` pure `calculateRefund` (≥7d 100%, ≥2d 50%,
  <2d 0%, boundaries to the better tier, floored cents, EVENT_STARTED);
  paid-cancel via state machine + gateway refund + compare-and-set seat
  release exactly once; `seatService` + `waitlistService` (FIFO timed
  offers that really hold seats, `POST /api/waitlist` with
  NOT_SOLD_OUT/ALREADY_ON_WAITLIST, accept route with OFFER_EXPIRED);
  `src/jobs/maintenance.js` expiring stale pendings + lapsed offers
  (server interval, tests call `runOnce()`); UI: refund amount before
  confirm, Join-waitlist on sold-out tiers, offer countdown + Accept on
  My Tickets; boundary tests for every rule. Standing rules (line
  comments, renderable showcase) carried over. NOTE: the instructor's
  example repo contains no Build 8 API implementation to align with (it
  stops at the domain queue), so the design follows the brief's AI prompt
  literally, including the two named service files.
- **What came back:** all of it — clock factory + systemClock threaded
  through booking/seat/waitlist services and the maintenance job;
  refund policy with quote endpoint (`GET .../refund-quote`, same pure
  function so preview ≡ outcome); gateway `refund()` idempotent per
  booking (refundCount test-observable); CAS transitions in BOTH repos
  (`transitionBooking`/`transitionWaitlistEntry`: SQL predicate inside
  the UPDATE / await-free check+set in memory — exactly one winner);
  `waitlist_entries` table + repository parity; seat model where offers
  reserve seats in `sold` at offer time (direct bookings can't steal
  held seats; acceptance mints the pending booking with no re-reserve);
  maintenance job (offers swept first, then pendings; `runOnce` report;
  60s interval started in `startServer`, stopped on close, `unref`ed);
  lazy expiry on pay (`BOOKING_EXPIRED` distinct from INVALID_TRANSITION);
  frontend: quote-confirm cancel on My Tickets (status-aware amounts),
  Join-waitlist panel on sold-out tiers (position feedback, already-
  queued marking), offer cards with live countdowns + Accept/Decline,
  and a "Pay now" deep-link (`?pay=REF`) completing pay-after-accept.
  **Browser-verified end to end:** organizer publishes 1-seat show → Ada
  pays ₦1,000 → Bayo joins (#1) → Ada cancels with **100% quote** →
  Bayo's offer counts down (14:43…) → Accept → Pay now → paid ticket.
  Suite: 128 tests (17 new: policy boundaries unit + HTTP refund tiers,
  double-cancel CAS, lazy+swept expiry, waitlist FIFO/hold/expiry/decline).
- **What was wrong (or "nothing"):** Reviewed-and-fixed before commit:
  (1) UI gap found while wiring accept: an accepted offer mints a
  *pending* booking, but My Tickets had no way to pay it (checkout lives
  on the event page) — added the `?pay=` deep-link so Pay-now re-enters
  that exact booking's checkout (and degrades silently if it's resolved).
  (2) Real bookings have no `holdUntil` (expiry is server-side), so the
  Build 6 countdown would have computed NaN deadlines against the real
  API — checkout now shows a static held message when no deadline exists
  instead of inventing one. (3) My Tickets labelled a *pending* ticket
  "Paid ₦…" (Build 7 screenshot) — amount lines are status-aware since.
  (4) Refund ordering: CAS claims before the gateway refund (exactly-once
  guard first; gateway is idempotent per booking-reference key, so even a
  crash-retry can't double-pay-out) — the alternative order (refund then
  claim) could pay out for a race-lost cancel. (5) `docs/debugging-
  exercise.md` handout was absent from the pack — wrote our own from the
  real Build 7 SUCCESS_TOKEN bug (reproduce/isolate/fix/regression) and
  flagged it in README for swap-in when the handout is issued.
  (6) Existing Build 4-era expectations updated deliberately, not
  silently: paid-cancel is now a 200 `refunded` (api.test + demo-build4
  rewritten to a far-future event so the ≥7-day tier is exercised);
  stranger booking reads stay 404 (Build 7) — re-verified in demo.
- **Rules I was unsure about:** whether a 0% refund should still land in
  `refunded` status (chose yes — the booking closes as a refund-case
  with ₦0, seats release identically; the alternative `cancelled` would
  erase the distinction the ticket UI shows); offer TTL = hold TTL = 15
  minutes (one memorable number for both, matching the mock's hold);
  whether `listMyWaitlistEntries` should lazy-sweep ALL tiers on read
  (yes — offers must never display as live past their deadline; sweeps
  are CAS-guarded so concurrent readers are safe); whether decline of a
  *waiting* (never-offered) entry should be an error (no — idempotent
  leave-the-line, same endpoint as offer-decline).

## Build 9

### Prompt 1: Build 9 prompt (docs/build-9.md) + browser door E2E
- **What I asked:** Build 9 in plain JavaScript (no packages):
  `src/lib/ticketToken.js` HMAC-SHA256 sign/verify (constant-time, payload
  only booking reference + issued-at, separate `TICKET_SECRET` with no
  production default); QR encoding in `public/js/qr.js` treated strictly
  as a black box, rendered for every paid booking on My Tickets;
  `checkinService` + `POST /api/checkin` + `public/checkin.html` (paste or
  camera) for staff only — forged codes INVALID, cancelled/refunded
  rejected, duplicates rejected naming first use, simultaneous scans
  admitting exactly one via a single atomic transition; security headers
  (CSP with no inline scripts) + per-IP rate limiting on login/check-in;
  `.github/workflows/ci.yml` (Node 22, `npm test` on push/PR);
  `docs/security-checklist.md` + `.env.example`; tests for forged,
  duplicate, cancelled-code, wrong-role and simultaneous scans. Standing
  rules carried over (line comments, renderable showcase). NOTE: the
  browser tooling was briefly unavailable mid-build (server restart);
  door verification completed via the demo script + tests first, then a
  full browser E2E once it returned.
- **What came back:** all of it — ticket tokens (alg pinned, 5-min future-
  skew guard, verify=null on any fault); `checked_in_at` schema column +
  generalized migration loop (users.password_hash, bookings.checked_in_at)
  so the seeded DB upgrades in place; CAS check-in claim
  (`transitionBooking paid→checked_in`) making simultaneous scans safe by
  construction; distinct refusal codes (INVALID_TICKET 401, WRONG_EVENT /
  ALREADY_CHECKED_IN / INVALID_STATE 409, RATE_LIMITED 429); vendored
  Kazuhiko Arase qrcode-generator ESM build (MIT, header attributions
  intact, ~52KB, called only via its documented API; SVG mounted via
  DOMParser — still zero innerHTML); My Tickets QR slots with reference-
  text fallback; staff check-in page (event picker, paste always works,
  BarcodeDetector camera where supported with graceful unsupported copy,
  admission/duplicate verdicts with first-scan time); headers on EVERY
  response path (set once at dispatch); sliding-window limiters
  (login 10/min, checkin 120/min, socket-IP keyed — XFF deliberately
  untrusted); CI workflow; env example; security checklist mapping every
  protection to its file. **Browser-verified:** Ada's paid ticket renders
  a real scannable QR (163px SVG); staff signup lands on Door Check-in;
  pasting that ticket's token admits 2 tickets with timestamp; immediate
  re-scan refused naming the first admission time. Suite: 141 tests.
- **What was wrong (or "nothing"):** Reviewed-and-fixed before commit:
  (1) My first QR download URL 404'd (`javascript/` vs the repo's actual
  `js/dist/qrcode.mjs` layout — resolved via the GitHub contents API;
  vendored file head/tail verified, encoder smoke-tested in Node:
  version-1 module count + SVG output before any page depended on it).
  (2) The ticket payload design was pressure-tested for the door's
  failure modes BEFORE coding the service: event mismatch needs the
  door's eventId compared against the booking (payload intentionally
  carries no event — the booking row is the truth), and duplicates must
  name the FIRST scan time (kept in the CAS patch `checkedInAt`).
  (3) Rate-limit refusal must not extend its own lockout (refused
  attempts aren't recorded — only successes consume budget), and
  X-Forwarded-For is ignored (spoofable without a trusted proxy).
  (4) CSP was audited against the real frontend (zero inline script/style
  anywhere; QR SVG is DOMParser-mounted, not loaded as img/script) so
  `script-src 'self'` breaks nothing — header test asserts no
  'unsafe-inline' on API *and* static responses. (5) Two secrets, two
  fallbacks, two boot warnings — a missing TICKET_SECRET must never
  silently share the login key. Known honest limits (documented in the
  checklist): in-memory limiter per process, no TLS termination in-app,
  mock payments by design. The “AI got this wrong” demo story remains
  the Build 7 SUCCESS_TOKEN bug (`docs/debugging-exercise.md`).
- **Rules I was unsure about:** whether check-in should demand an expiry
  on ticket tokens (decided no exp claim: revocation lives in booking
  status, and a door token that expires mid-event punishes the guest for
  our clock; iat future-skew guard kept); whether INVALID_TICKET should
  be 400 or 401 (chose 401 — semantically an authentication failure of
  the credential presented, consistent with token guards); whether the
  camera path is worth it (BarcodeDetector where available, graceful
  paste fallback everywhere — door staff in class have phones/browsers
  of mixed support, so paste is the guaranteed path and camera the bonus).

### Prompt 2: post-Build-9 OpenAPI + README alignment (compare with instructor main)
- **What I asked:** Compare VibeGate with the instructor's current `main`
  repository, identify what was missing or different in ours, explain the
  OpenAPI/README gaps and the earlier no-output check, then update the
  documentation surface to match the completed Builds 1–9 implementation.
- **What came back:** a live, drift-guarded OpenAPI contract for the actual
  final API (`src/http/openapi.js`, served at `GET /openapi.json`), an
  offline exporter (`npm run export:openapi` → `docs/openapi.json`), and a
  Scalar documentation page at `/docs.html`. The document covers health,
  accounts, events, bookings, refund quote/cancel, ticket tokens, waitlist
  join/list/accept/decline, and staff check-in with Bearer authentication
  and Build 7–9 error codes. A new test suite proves every documented
  operation resolves to a real route, the documented inventory exactly
  matches the registered route inventory, and every `$ref` resolves.
  The Scalar CDN allowance is scoped only to the `/docs.html` response;
  application pages retain the strict same-origin CSP. The README was
  rewritten as a current final-state guide covering setup, the complete
  user flow, all nine builds, architecture/data invariants, roles/security,
  configuration, commands, version-control history, layout, documentation
  links, troubleshooting, and honest limitations.
- **What was wrong (or "nothing"):** The shipped `docs/openapi.json` was a
  stale Build 4/5 document and our server returned 404 for
  `/openapi.json`, so the instructor collection's OpenAPI request failed.
  The fix was deliberately not copied from the instructor's OpenAPI file:
  VibeGate documents its additional Build 7–9 endpoints and stricter
  privacy/refund/waitlist/check-in semantics from its own routes.
  Documentation-only CSP widening was initially considered with an inline
  Scalar bootstrap; that was rejected in favour of an external module
  (`public/js/pages/docs.js`) plus a docs-response-only CSP override in
  `app.js`, preserving the no-inline-script rule elsewhere. The earlier
  red `README` historical sections also conflicted with later builds
  (for example, mock/in-memory wording surviving after real API/SQLite
  builds); the rewrite removes those contradictions while preserving the
  per-build history in Git tags, branches, PRs, and this log.
  Verified: OpenAPI + Build 9 HTTP suites pass; full suite now 145/145;
  live smoke checks return the VibeGate 3.1 document, serve `/docs.html`
  with CDN allowance, and serve `/` without that allowance.

## Build 10

### Prompt 1: Build 10 alignment/scale (bulk, pagination, hardening) — no React, no copied instructor code
- **What I asked:** After comparing VibeGate with the instructor's current
  `main`/`build-10`/`event-ui` branches (read-only), implement a VibeGate-owned
  Build 10: deterministic bulk seeding (`seed:bulk`), paginated event search
  (`limit`/`offset`/`total`, default 20/max 100) in the API + plain-JS home
  pager, draft-event waitlist-join refusal, concurrent-join uniqueness in both
  repositories, and refund-failure rollback — on a `build-10` branch via PR,
  merged and tagged. Explicitly do NOT add React/Vite, the instructor's
  `async.mjs` demo, his exact route names, or a replacement refund/waitlist
  implementation (ours shipped as Build 8).
- **What came back:** exactly that scope. Pagination lives in
  `eventService.searchPublishedEventsPage` (validates whole-number limit>=1
  capped at 100 / offset>=0 via the shared rules, slices after the proven
  domain filter+sort, returns pre-slice `total`); `GET /api/events` now
  returns the paginated envelope and the OpenAPI contract + exporter were
  regenerated to match (drift suite guards it). The home page keeps a
  generation-guarded loader (`loadSequence` drops stale responses), renders
  Previous/Next only when more than one page exists, and handles
  offset-past-end truthfully. Bulk seeding is deterministic (fixed-seed
  generator, `#n` titles, one transaction with rollback, count guard
  1..1,000,000, throughput + published-total reporting, numbering continues
  across runs). Hardening: waitlist join now refuses draft/unpublished
  parents (`INVALID_STATE`, same vocabulary as booking); active-entry
  uniqueness is enforced by SQLite partial unique index
  (`waitlist_one_active_per_person`) mirrored in memory, with the service
  translating store refusals to `ALREADY_ON_WAITLIST`; paid-cancel now
  rolls the CAS claim back to `paid` and surfaces `REFUND_FAILED` (502)
  if the gateway throws/refuses, so a booking can never strand as
  refunded-but-unpaid with seats unreleased. Route precedence for
  `/api/my/events` and `/api/waitlist/me` is regression-tested at the
  router level. Verified: full suite 153/153; `demo:build10` (pagination
  defaults/cap/invalid, draft refusal, 1-of-5 concurrent joins) PASS;
  bulk smoke against a temp DATABASE_PATH (25 → 30 events across runs).
- **What was wrong (or "nothing"):** Three harness issues in the new test
  file were caught and fixed before commit (a missing gateway/check-in
  import, and an HTTP paging case initially placed outside the server
  fixture's scope — restructured into the hardening suite). One design
  correction during implementation: the first schema draft put a
  table-level `UNIQUE(tier_id,user_id,status)` constraint, which would
  wrongly allow one waiting + one offered row for the same person; the
  shipped partial unique index (`WHERE status IN ('waiting','offered')`)
  expresses the real rule and upgrades existing DB files in place.
  Also corrected during review: the memory repository's waitlist insert
  now mirrors the SQLite index failure message so both stores translate
  to the identical friendly code; and the cancel rollback restores
  `paid` with `cancelledAt: null` only via the `refunded`-expected CAS,
  so a concurrent check-in cannot be clobbered.
- **Rules I was unsure about:** whether over-large `limit` should clamp or
  error (chose clamp to 100, matching the instructor API behaviour and
  keeping the home pager forgiving); whether Build 10 should adopt his
  route names (`/api/tiers/:tierId/waitlist`, `/api/my/waitlist`,
  `/refund-preview`) — decided no: VibeGate's names shipped in Build 8 and
  its OpenAPI/tests are self-consistent; only behaviour was aligned.
  Whether to add `refundCents` persistence (his Build 10 stores it; we
  deliberately keep re-deriving it via the pure policy + quote endpoint,
  which cannot drift).

## Post-Build-10 deployment prep (branch `deploy/judge-mode`)

### Prompt: judge-proof public deployment — fixed logins for every role
- **What I asked:** judges must not sign up. Provide ready logins for
  organizer (publish events), attendee (see/book/pay), and staff (verify
  attendee claims), persisting on a public deployment — Fly.io volume for
  the existing Node+SQLite server, with Vercel as the public front door;
  one account per role plus a second attendee.
- **What came back:** `scripts/seed-judges.js` (`npm run seed:judges`) —
  idempotent, seeds through the real auth/event/booking services: four
  judge accounts, a five-event future-dated catalogue owned by the judge
  organizer, a paid attendee-one booking (door-ready QR), and attendee
  two holding the only Kano workshop seat (sold-out waitlist demo).
  Deployment config: `Dockerfile`, `.dockerignore`, `fly.toml` (one
  machine, volume at `/data`, `DATABASE_PATH` + `/health` check),
  `vercel.json` (static UI + `/api`/`/health`/`/openapi.json` rewrites to
  Fly), and `docs/deployment.md` (runbook + judge walkthrough + smoke
  checklist). README gained the judge-accounts table; noted my first
  instinct (Render free + keep-awake ping) was rejected because a ping
  stops spin-down but not ephemeral-filesystem data loss.
- **What was wrong (or "nothing"):** One latent trap caught anew: the
  Build 5 curated seed dates (Dec 2026) are now in the past relative to
  seeding day, so the judge catalogue computes dates relative to `now`
  (tested: every seeded event starts after the frozen seed instant).
  Verified before commit: new `test/judge-seed.test.js` (5 tests — all
  four logins authenticate with the published passwords, catalogue
  published + future-dated, both sample bookings paid, second seed run a
  byte-identical no-op) and a temporary HTTP smoke over a real SQLite
  file: 4/4 logins 200, catalogue total=5, attendee ticket paid, staff
  check-in 200 then duplicate scan 409 `ALREADY_CHECKED_IN`, `/health`
  and `/` 200 (smoke script deleted after use). Full suite re-run below.
- **Rules I was unsure about:** whether the Vercel deployment should be a
  serverless in-memory app — rejected: Vercel Functions can't persist a
  file database (instance-local `/tmp` only), so judge data would vanish
  on cold starts; rewriting `/api/*` to the Fly backend keeps one
  database and one consistent judge experience on both URLs.

### Follow-up (same branch, pre-merge): seed dates rot + oversell demo fix + Plan B
- **What I asked:** adjust the stale Build 5 fixture dates (and anything
  similar), explain Fly's "card" requirement, and prepare an alternative
  ASAP in case Fly gives issues.
- **What came back:** (1) `scripts/seed.js` dates are now relative to
  seeding day (same `futureIso` pattern as the judge seed) — verified on a
  temp DB: 33 seeded events, 0 in the past. `scripts/lib/bulkEvents.js`
  gained a `baseDate` option (default today UTC) so the 18-month spread
  never rots; titles/tiers stay deterministic. Demo/benchmark/oversell
  fixture dates bumped 2026-12 → 2027-12 (demos are frozen-clock
  artefacts — Build 8/9 demos intentionally untouched). (2) **Latent bug
  caught:** `npm run oversell` crashed with UNAUTHENTICATED — it still
  passed bare-string actors, rejected since Build 7; fixed to
  `{id, role}` actors, now prints the expected SAFE verdict
  (1 succeeded / 49 SOLD_OUT). `demo`, `demo:build2`, `demo:build4`, and
  `benchmark` re-run clean. (3) **Plan B:** `api/index.js` — the identical
  composition root as a Vercel Function over the memory repository with
  judge-seed-on-cold-start; dormant while `vercel.json` rewrites point at
  Fly, flippable by emptying the rewrites (documented, with honest
  per-instance-state limits). Proven by `test/planb-vercel.test.js`
  (handler wrapped in a loopback server: catalogue, all-role logins,
  QR mint, staff check-in + duplicate refusal, /health).
- **What was wrong (or "nothing"):** the oversell crash above was already
  broken before this session's date change (verified: the failure is the
  actor shape, not the date); my first Plan B draft comment contained a
  stray non-English word, caught on re-read and fixed before commit.
- **Rules I was unsure about:** whether to make the historical Build 1/2
  demos relative-dated too — decided no: they are frozen teaching
  artefacts with interlocking filter examples; a one-year bump keeps them
  truthful through the assessment window with zero logic churn, while
  anything a judge *seeds* (curated + bulk + judges) is now relative and
  can never rot.

### Decision: revert Fly primary → Plan B (Vercel serverless) as THE deployment
- **What I asked:** "lets revert and work with plan b pls — lets get done
  with it." The Fly.io + Vercel-proxy topology (PR #12) is retired in
  favour of the serverless Plan B built in PR #13, now promoted to primary.
- **What changed:** `api/index.js` → `api/[...path].js` (catch-all is
  load-bearing: a plain index function only matches bare `/api`, while the
  catch-all receives every `/api/*` with its original path; handler also
  normalises the `/api/health` + `/api/openapi.json` aliases that
  `vercel.json` rewrites the public root routes onto). `vercel.json` now
  carries only those two rewrites (no Fly destinations). `fly.toml`,
  `Dockerfile`, `.dockerignore` deleted (recoverable from PR #12 history);
  `docs/deployment.md` rewritten around Plan B (deploy steps = import repo,
  preset Other, no build command; ephemeral-state limits stated plainly);
  README deployment section updated. Tests: `test/planb-vercel.test.js`
  import updated + alias-normalisation case (health payload + live
  OpenAPI paths through the aliases).
- **What was wrong (or "nothing"):** my first `vercel.json` rewrite via
  PowerShell `Out-File` left a UTF-8 BOM that strict JSON.parse rejects —
  caught by the parse check, rewritten BOM-free before commit. Also
  verified every frontend page link uses explicit `.html` URLs, so Vercel
  static serving needs no clean-URL rewrites.
- **Rules I was unsure about:** whether "revert" meant deleting the Fly
  files from the repo — decided yes for the deployment config (keeping
  dead config invites judges to follow the wrong runbook), while the
  decision + recovery path are documented in deployment.md/ai-log here.
  Application code (SQLite server for local runs) is untouched either way.

### Decision: keep Plan B as-is (no shared DB, no polling) — option 3 of 3
- **What I asked:** whether the in-memory deployment forces judges into
  simultaneous tabs with instant cross-role reflection, whether that was
  why the instructor later used React, and confirmation that all judge
  passwords will be captured in the submission. Offered three closings:
  (1) shared hosted DB + polling, (2) polling only, (3) leave Plan B as-is.
- **What came back:** honest split of the concern — simultaneous roles
  need separate incognito windows because sessions live in per-profile
  `localStorage` (true in every deployment, Fly included); cross-tab
  "instant" reflection works on next fetch within a warm instance but
  there is no live push anywhere in the app. The React hypothesis was
  checked against his `event-ui` source: zero hits for polling/websockets/
  intervals, his `useEvents` hook fetches on filter change only, same
  Node+SQLite backend, commits about moving the UI in + surfacing load
  errors — React was an architecture step, not a realtime/persistence fix,
  and that branch has no auth pages at all. **Decision: option 3.** Plan B
  stays as-is; this entry + one guidance paragraph in `docs/deployment.md`
  and `README.md` (separate incognito window per role; refresh after
  another role's change) record why. All four judge passwords remain in
  the README table, deployment doc, and will be repeated in the final
  submission text.
- **What was wrong (or "nothing"):** my framing initially blurred two
  distinct issues (per-profile sessions vs instance-ephemeral state);
  separated above. Nothing in the app changed for this decision.

### Prompt: Vercel deploy fails (500s + "taking forever") — diagnose + fix
- **What I asked:** the first Vercel deployment failed; after (apparently)
  deploying, pages take forever to open. Screenshot showed the Vercel
  dashboard itself still skeleton-loading.
- **What I found:** live probes of the production URL returned HTTP 500 on
  BOTH `/` and `/health` — the function crashes at cold start (the dashboard
  slowness was a separate display symptom). Locally the identical handler
  works perfectly on Node 26 with no flags (health 200, seeded catalogue,
  all-role logins, event creation), so the defect is Vercel-bundling-specific:
  `api/[...path].js` statically imports `src/server.js`, which statically
  imported the SQLite repository → `src/db/connection.js` runs
  `readFileSync(schema.sql)` at module-evaluation time. Vercel's tracer does
  not reliably include files loaded via `readFileSync`, and the experimental
  `node:sqlite` driver should never be evaluated by a function that uses an
  in-memory store. (Dashboard logs were unreachable from here — the in-app
  browser kept crashing on Vercel dashboard pages — so the fix targets the
  proven local-vs-deployed divergence directly.)
- **What came back:** lazy-loading restructure, behaviour-preserving
  everywhere else. `src/server.js`: static sqlite import replaced with
  `createMemoryRepository` (eager, dependency-free) + `defaultRepository()`
  (async, dynamically imports sqlite ONLY on the entry-point branch) +
  `peekDefaultRepository()` (sync default for the factory signature, so
  `createVibeGateServer` stays synchronous for all existing callers);
  `startServer` is now async (resolves the default repo, then builds);
  the bottom entry guard still calls it when run directly.
  `scripts/seed-judges.js`: same treatment — sqlite dynamically imported
  inside `main()` only. Verified: 162/162 tests; `npm start` still creates
  and serves the persistent SQLite file; `seed:judges` CLI unchanged;
  `demo:build3 --serve` path unaffected (no-arg factory now defaults to
  memory, the documented import behaviour); importing `src/server.js`
  loads ZERO sqlite modules; handler journey (health/events/logins)
  passes with no env vars and no warning-suppression flag.
- **What was wrong (or "nothing"):** my first attempt this session made
  `createVibeGateServer` async and destructured defaults in a way that
  would have IGNORED caller-passed options — caught on re-read before any
  test ran, reverted via git checkout, and redone with the sync-peek design
  above. An earlier hypothesis (Node version/`node:sqlite` import alone)
  was tested and disproven (import works fine locally on Node 26) — the
  schema.sql trace gap is the load-bearing difference.

### Prompt: still FUNCTION_INVOCATION_FAILED after the lazy-sqlite fix
- **What I asked:** user screenshot showed the Vercel dashboard itself
  skeleton-loading ("taking forever to open page since after the deploy").
  Live probes then showed the truth: static assets 200, but `/`, `/health`
  and `/api/*` all return `X-Vercel-Error: FUNCTION_INVOCATION_FAILED` —
  even though GitHub reported the lazy-sqlite merge's deployment
  "completed" successfully.
- **What I found:** exhaustive local reproduction attempts ALL pass: the
  handler imported from a tree with `src/db/` and `sqlite.js` deleted; the
  full pristine repo archive (exactly what Vercel clones) imported and run
  from a foreign cwd; no other `readFileSync` hazards exist in the chain;
  `config.js` throws only on a garbage `PORT` (Vercel doesn't set one).
  The one structural difference left between local and Vercel execution:
  the old entry dispatched via `server.emit('request', req, res)` —
  fire-and-forget. Our exported handler then resolved immediately, and
  Vercel may freeze the sandbox the moment that promise resolves, killing
  the still-running async response handler mid-flight. A local loopback
  server never freezes anything, which is why every local probe passed.
- **What came back:** `api/[...path].js` now captures the app listener
  (`server.listeners('request')[0]`) and AWAITS it, keeping the invocation
  alive until the response completes. Verified locally: full journey
  (health 200, catalogue total=5, attendee login 200, wrong-password 401
  INVALID_CREDENTIALS, static `/` 200 text/html) + 162/162 tests.
- **What was wrong (or "nothing"):** the lazy-sqlite fix was necessary
  hygiene but evidently not sufficient — the emit/freeze pattern was the
  load-bearing defect. If the redeploy STILL fails, the next step is a
  temporary diagnostic (echo the caught error in the response body for one
  deploy, read Vercel's runtime log line, remove it).

### Prompt (follow-up): diagnostic proves project-config root cause; restore clean entry
- **What I asked:** continue until the Vercel deployment actually works.
- **What I found:** the diagnostic deploy (PR #19, error-echo entry) still
  returned bare `FUNCTION_INVOCATION_FAILED` — handler code never executed.
  Isolation test (PR #20): a zero-import `api/ping.js` also failed identically.
  Conclusion: project-level Vercel configuration (dashboard framework preset /
  output mismatch), not app code. Fix (PR #21): pin `framework:null`,
  `buildCommand/installCommand:null`, `outputDirectory:"public"` in
  `vercel.json`. Result: ping 200 `{"ok":true,"node":"v26.15.0"}`, catalogue
  serves the seeded 5 events, static home 200. But segment probing then showed
  one-segment API paths worked while two-segment paths (`/api/auth/login`,
  `/api/events/:id`) returned Vercel 404s — the catch-all was matching a single
  segment with the diagnostic `api/ping.js` present as a sibling file.
- **What came back:** this branch removes the diagnostic entry + ping,
  restores the clean awaited-listener entry byte-for-byte from the PR #18
  commit, keeps the vercel.json pins. Local verification: syntax OK, full
  suite green on this tree. Production verification (all path shapes, full
  judge journey) runs immediately after merge.
- **What was wrong (or "nothing"):** restoring the entry by piping
  `git show` through PowerShell corrupted UTF-8 (mojibake) — caught on read,
  redone with `git checkout <commit> -- <path>`. Also learned the hard way
  that `Get-Content`/shell wildcards treat `[...path]` as a bracket pattern;
  literal-path handling (or git checkout) is required for this filename.

### Prompt (follow-up 2): two-segment API paths still 404 — splat rewrite fix
- **What I asked:** continue until production actually works end-to-end.
- **What I found:** after the clean-entry restore (#22), live probing showed
  one-segment paths fine but ALL two-segment paths (`/api/auth/login`,
  `/api/events/:id`) returning Vercel-edge 404s — ping's presence was not
  the cause. Research confirmed a known platform behaviour: the filesystem
  catch-all matches only a single segment on this stack (replicated in
  multiple public reports); the accepted workaround is a plain
  `api/index.js` plus an explicit splat rewrite.
- **What came back:** `api/[...path].js` renamed to `api/index.js` (git mv);
  `vercel.json` rewrites are now `/health → /api/index`,
  `/openapi.json → /api/index`, and `/api/(.*) → /api/index` (order matters:
  splat last). Handler alias normalisation comment updated (original path
  preserved through the rewrite; router matches `/api/*` directly). Test
  import, README, deployment doc, and seed-judges comment updated to the new
  filename/mechanism. Local: syntax + vercel.json parse OK, handler journey
  (health/catalogue/detail/login) green, full suite green before merge.
  Production segment + judge-journey probe runs immediately after merge —
  that probe, not local tests, is the acceptance gate for this fix.
- **What was wrong (or "nothing"):** my earlier claim that the catch-all
  filename was "load-bearing" was exactly backwards on this platform —
  documented in the entry header so the next reader doesn't reintroduce it.

### Outcome: production verified end-to-end (16 Dec 2026)
- **What I asked:** confirm the splat-rewrite fix on the live deployment
  across every path shape and the full judge journey.
- **What came back:** ALL PASS against
  `https://i-yomi-events-booking-manager.vercel.app` — `/health` 200,
  catalogue total=5, two-segment event detail 200, all four judge logins
  200 with correct roles, seeded paid ticket present, QR mint 200,
  staff check-in 200 `checked_in` then duplicate 409
  `ALREADY_CHECKED_IN`, organizer event creation 201, static home 200
  text/html, `/openapi.json` 200 with 22 paths. The three-layer defect
  is closed: (1) dashboard project config pinned in `vercel.json`
  (was breaking function loading entirely), (2) lazy-sqlite + awaited
  listener hygiene in the entry, (3) splat rewrite routing. Temporary
  probe scripts were deleted after use; nothing diagnostic remains on
  `main` (ping + error-echo entry removed in #22).
- **What was wrong (or "nothing"):** the long detour (two code-side
  "fixes" that deployed cleanly yet changed nothing live) is the lesson:
  when the deployed artifact disagrees with every local reproduction,
  bisect with isolation deploys (ping → segment probes) instead of
  reasoning harder about the code.

### Follow-up: production domain renamed to vgevents.vercel.app (16 Dec 2026)
- **What I asked:** continue after the user reported the old domain 404ing
  (`DEPLOYMENT_NOT_FOUND`) with screenshots of the Vercel dashboard.
- **What I found:** the user had replaced the production domain in the
  dashboard — `i-yomi-events-booking-manager.vercel.app` no longer had a
  deployment assigned (hence the 404), while the project itself was healthy:
  both merge deployments reported "Deployment has completed".
- **What came back:** the canonical URL is now
  **<https://vgevents.vercel.app/>**. The full acceptance probe was re-run
  against the new domain — **14/14 PASS** (health, catalogue total=5,
  two-segment detail, all four judge logins, seeded paid ticket, QR mint,
  staff check-in + duplicate 409, organizer create 201, static home,
  OpenAPI 22 paths). README and `docs/deployment.md` now cite the live URL
  so judges cannot land on the dead alias; this entry records the rename
  so the old URL in the outcome entry above reads as history, not a typo.
- **What was wrong (or "nothing"):** nothing in the app — a dashboard
  domain swap. Verification always has to be re-run against the URL that
  is actually published, not the one recorded in earlier docs.

### Prompt (follow-up 3): external review findings — pay race + 4 hardening items
- **What I asked:** work through every finding from an independent review
  (must-fix: pay() overwrites instead of CAS; worth-fixing: open staff
  signup, bookings after start, README "edit" claim without an endpoint,
  unpaged search load, a rambling comment).
- **What I found:** the pay race was real and reproducible: pay() charged
  the gateway, then persisted with a plain updateBooking overwrite. If a
  cancel or the expiry sweep won the CAS meanwhile (releasing the seat),
  the overwrite resurrected the booking as paid -> two paid bookings for
  one seat. Every other status change already used transitionBooking.
- **What came back:** (1) pay() now CASes pending -> paid, and on a lost
  CAS re-reads: a concurrent pay (same idempotent charge) returns the paid
  booking; a cancel/expiry reverses the charge (idempotent refund key) and
  answers BOOKING_EXPIRED/INVALID_TRANSITION (REFUND_FAILED if even the
  reversal fails). New test/paymentRace.test.js reproduces all of it with a
  delayed mock gateway: 3 of its 4 cases fail on the pre-fix code, all
  pass after. (2) staff self-signup documented in the security checklist
  limitations. (3) book() refuses started events (EVENT_STARTED, matching
  refunds); stale past-dated test fixtures moved to 2029/2030. (4) a real
  PATCH /api/events/:id endpoint added (service + route + OpenAPI + tests)
  so the README's create/edit/publish claim is true; OpenAPI snapshot
  regenerated; docs/api-examples.md documents it. (5) the rambling
  toPublicBooking comment rewritten. (6) search's load-all-then-page
  behaviour documented in README known scope.
- **What was wrong (or "nothing"):** the review was right on every point;
  the suite is 169/169 after the changes.

### Prompt (follow-up 4): clean developer language out of the UI (video-ready)
- **What I asked:** the app still showed "Build 7 · Connected app" pills and
  build-numbered footers; remove placeholders/technical language so the demo
  video shows a finished product.
- **What came back:** header pills removed from all six pages; footers
  rewritten as user-facing one-liners (no build numbers, no "real API",
  no "kobo/decimals"); the checkout's "Payment is mocked with test cards"
  and "Test cards: ... pays ... declines" notes became "No real payment is
  taken..." and "Demo checkout - use 4242 4242 4242 4242..."; the login
  privacy note no longer says scrypt/session token; the in-app privacy page
  says "Session: a signed login token..." instead of HS256 jargon. Code
  comments keep every build reference (the commenting standard is an
  assessment requirement - only the rendered UI was cleaned).
- **What was wrong (or "nothing"):** nothing functional - purely
  presentation copy. 169/169 tests still pass; verified visually on the
  home page (clean header, footer with policy links).
