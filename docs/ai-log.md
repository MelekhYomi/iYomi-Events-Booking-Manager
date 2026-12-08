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

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 5

### Prompt 1: move to SQLite and reproduce the problem (docs/build-5.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

### Prompt 2: fix it (docs/build-5.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 6

### Prompt 1: Build 6 prompt (docs/build-6.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 7

### Prompt 1: Build 7 prompt (docs/build-7.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 8

### Prompt 1: Build 8 prompt (docs/build-8.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 9

### Prompt 1: Build 9 prompt (docs/build-9.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**
