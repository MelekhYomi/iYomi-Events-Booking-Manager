// VibeGate Build 1 benchmark — Map.get vs Array.find, in Big O terms.
//
//   Array.find        O(n) per lookup   (worst case it compares every booking)
//   Map.get           O(1) average      (hash the reference, jump to the slot)
//
// That gap is why inventory.js keeps `bookingsByReference` beside the
// booking list: finding a booking at the door must not get slower as the
// show gets bigger. Look up m references among n bookings: find costs
// O(n·m), the Map costs O(m). Double BOOKINGS below and re-run — which
// number grows, and which stays flat?
//
// Run: npm run benchmark

import { performance } from 'node:perf_hooks';
import {
  addTier,
  bookTickets,
  createEvent,
  createStore,
} from '../src/domain/inventory.js';

const BOOKINGS = 100_000; // bookings to store
const LOOKUPS = 500; // references to look up, spread across the whole store

const store = createStore();
const event = createEvent(store, {
  title: 'Benchmark Stadium Show',
  city: 'Lagos',
  venue: 'Benchmark Arena',
  startsAt: '2026-12-05T17:00:00Z',
  organizerId: 'org-benchmark',
});
const tier = addTier(store, event.id, {
  name: 'Bench',
  priceCents: 100,
  capacity: BOOKINGS,
});

const buildStart = performance.now();
for (let i = 0; i < BOOKINGS; i += 1) {
  bookTickets(store, tier.id, 'bench-user', 1);
}
const buildMs = performance.now() - buildStart;

const bookings = [...store.bookings.values()]; // the Array.find world
const references = [];
for (let i = 0; i < LOOKUPS; i += 1) {
  // Spread samples from the start AND the far end of the store, so Array.find
  // cannot get lucky with early hits.
  const index = Math.floor((i / LOOKUPS) * BOOKINGS);
  references.push(bookings[index].reference);
}

// One warm-up pass (JIT, caches) so we time steady-state lookups, not startup.
for (const reference of references) {
  bookings.find((booking) => booking.reference === reference);
  store.bookingsByReference.get(reference);
}

function time(label, lookup) {
  const start = performance.now();
  let found = 0;
  for (const reference of references) {
    if (lookup(reference)) found += 1;
  }
  const ms = performance.now() - start;
  console.log(`  ${label.padEnd(28)} ${ms.toFixed(2)} ms  (${found}/${references.length} found)`);
  return ms;
}

console.log('🎟️  VibeGate — booking lookup benchmark');
console.log(`  Stored ${BOOKINGS.toLocaleString()} bookings in ${buildMs.toFixed(0)} ms; looking up ${LOOKUPS} references.\n`);

const findMs = time('Array.find (scan)', (ref) => bookings.find((b) => b.reference === ref));
const mapMs = time('Map.get (hash index)', (ref) => store.bookingsByReference.get(ref));

const speedup = findMs / Math.max(mapMs, 0.0001);
console.log(`\n  Map.get is ~${speedup.toLocaleString('en-NG', { maximumFractionDigits: 0 })}× faster here.`);
console.log('');
console.log('  Why: Array.find is O(n) — on average it inspects n/2 bookings per');
console.log('  lookup, so 500 lookups among 100,000 bookings means ~25 million');
console.log('  comparisons. Map.get is O(1) on average — hash the reference,');
console.log('  jump straight to its slot. Same answers, flat cost as n grows.');
