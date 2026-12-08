// =============================================================================
// VibeGate · scripts/benchmark-lookup.js · Build 1
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: PROVE, with timings, why bookings are indexed by
// reference in a Map instead of searched in an array.
//
//   Array.find   O(n) per lookup — worst case it compares every booking.
//   Map.get      O(1) average   — hash the reference, jump to its slot.
//
// Look up m references among n bookings: find costs O(n·m), the Map costs
// O(m). Double BOOKINGS below and re-run — which number grows, and which
// stays flat? Run it with: npm run benchmark
// =============================================================================

// performance — Node's high-resolution timer (sub-millisecond), so the
// timings below are measurements, not wall-clock guesses.
import { performance } from 'node:perf_hooks';

// The inventory rules used to build a REAL store of bookings (not toy data),
// so the benchmark measures the same Maps the demo uses.
import {
  addTier, // create the bench tier huge enough to hold every booking
  bookTickets, // mint BOOKINGS real bookings (each gets a unique reference)
  createEvent, // the bench event that owns the tier
  createStore, // a fresh store to fill
} from '../src/domain/inventory.js';

const BOOKINGS = 100_000; // n: how many bookings to store before looking any up (100k makes the O(n) scan hurt visibly).
const LOOKUPS = 500; // m: how many references to look up, spread across the whole store.

// --- Build a real store of BOOKINGS bookings ------------------------------------
const store = createStore(); // A fresh, empty world to fill.
const event = createEvent(store, { // One bench event (its details don't matter — only its tier's capacity does)...
  title: 'Benchmark Stadium Show', // ...title...
  city: 'Lagos', // ...city...
  venue: 'Benchmark Arena', // ...venue...
  startsAt: '2026-12-05T17:00:00Z', // ...and a future date (createEvent validates it like any real event).
  organizerId: 'org-benchmark', // Owner id, for completeness.
}); // End of createEvent — `event` is the saved draft.
const tier = addTier(store, event.id, { // One bench tier sized to hold EVERY booking (capacity = BOOKINGS, so nothing sells out mid-fill)...
  name: 'Bench', // Tier name (shows in any error message — there should be none).
  priceCents: 100, // ₦1.00 per ticket — price is irrelevant here; capacity is the point.
  capacity: BOOKINGS, // Exactly enough room: BOOKINGS single tickets, zero left over.
}); // End of addTier — `tier` is the saved tier, sold: 0.

const buildStart = performance.now(); // Timestamp BEFORE the fill loop (setup time is reported, but never confused with lookup time).
for (let i = 0; i < BOOKINGS; i += 1) { // Fill loop: create BOOKINGS bookings, one ticket each...
  bookTickets(store, tier.id, 'bench-user', 1); // ...each booking mints a unique reference and indexes itself in the Map (the thing being tested).
} // End of fill loop — the store now holds BOOKINGS bookings.
const buildMs = performance.now() - buildStart; // Setup cost, start→finish, for the report line only.

const bookings = [...store.bookings.values()]; // The Array world: a plain array snapshot of every booking (what Array.find would scan).
// (Spread of Map.values() — order is insertion order, i.e. booking order.)
const references = []; // The m references we will look up, collected next.
for (let i = 0; i < LOOKUPS; i += 1) { // Collect LOOKUPS sample references...
  const index = Math.floor((i / LOOKUPS) * BOOKINGS); // ...spread evenly across the WHOLE range (0 → 100k), so samples include the far end where find is slowest...
  references.push(bookings[index].reference); // ...so Array.find cannot get lucky with only early hits — the samples are honest.
} // End of sampling loop.

// One warm-up pass over BOTH strategies (JIT compilation, caches) so the
// timed runs measure steady-state lookup, not first-touch startup costs.
for (const reference of references) { // Warm-up visit for every sampled reference...
  bookings.find((booking) => booking.reference === reference); // ...once via the scan...
  store.bookingsByReference.get(reference); // ...and once via the hash index.
} // End of warm-up — engines are hot, caches are warm.

// time(label, lookup): run `lookup` once per sampled reference, timed.
// Returns milliseconds; prints the label, ms, and how many were found.
function time(label, lookup) {
  const start = performance.now(); // Clock starts...
  let found = 0; // Count of successful lookups (must equal LOOKUPS — a strategy that "wins" by not finding is cheating).
  for (const reference of references) { // Visit every sampled reference exactly once...
    if (lookup(reference)) found += 1; // ...count it found if the strategy returned a booking (truthy object).
  } // End of timed loop — all m lookups done.
  const ms = performance.now() - start; // Clock stops: elapsed milliseconds for m lookups.
  console.log(`  ${label.padEnd(28)} ${ms.toFixed(2)} ms  (${found}/${references.length} found)`); // Padded label + ms (2dp) + found-count proof, so both strategies are compared on identical work.
  return ms; // Hand the milliseconds back for the speedup maths below.
} // End of time().

// --- Run both strategies on identical work ---------------------------------------
console.log('🎟️  VibeGate — booking lookup benchmark'); // Brand line.
console.log(`  Stored ${BOOKINGS.toLocaleString()} bookings in ${buildMs.toFixed(0)} ms; looking up ${LOOKUPS} references.\n`); // Setup size + setup time, then a blank line before results.

const findMs = time('Array.find (scan)', (ref) => bookings.find((b) => b.reference === ref)); // Strategy A: linear scan — expected O(n) per lookup.
const mapMs = time('Map.get (hash index)', (ref) => store.bookingsByReference.get(ref)); // Strategy B: hash index — expected O(1) average per lookup.

const speedup = findMs / Math.max(mapMs, 0.0001); // Ratio (find ÷ map); the Math.max floor stops a near-zero map time from exploding the ratio to Infinity.
console.log(`\n  Map.get is ~${speedup.toLocaleString('en-NG', { maximumFractionDigits: 0 })}× faster here.`); // Headline result, whole-number ×, en-NG grouping.
console.log(''); // Blank line before the explanation.
console.log('  Why: Array.find is O(n) — on average it inspects n/2 bookings per'); // Explanation line 1: the scan's average cost.
console.log('  lookup, so 500 lookups among 100,000 bookings means ~25 million'); // Explanation line 2: n·m/2 comparisons, quantified for THIS run's numbers.
console.log('  comparisons. Map.get is O(1) on average — hash the reference,'); // Explanation line 3: the hash jump.
console.log('  jump straight to its slot. Same answers, flat cost as n grows.'); // Explanation line 4: the takeaway — same answers, cost independent of n.
