// =============================================================================
// VibeGate · test/inventory.test.js · Build 1
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove every Build 1 rule in inventory.js, including the
// edge cases the definition of done demands — a failed booking changes
// NOTHING, and seats are released EXACTLY ONCE. Run: npm test
// (Build 2 grows sibling suites for search/sort/publish.)
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// describe/it — node:test suite/case structure.
import { describe, it } from 'node:test';
// DomainError — so assertCode can prove failures are domain errors with codes.
import { DomainError } from '../src/domain/errors.js';
// The inventory API under test — every public function gets exercised below.
import {
  addTier, // tier creation + its validation
  bookTickets, // the capacity rule
  cancelBooking, // release-exactly-once
  createEvent, // draft creation + validation
  createStore, // fresh-world factory (used by the fixture)
  findBookingByReference, // O(1) lookup
  joinWaitlist, // FIFO queueing rules
  offerNextOnWaitlist, // front-of-line offering
  seatsLeft, // the availability definition itself
} from '../src/domain/inventory.js';
// newId/newReference — exercised directly in the first suite.
import { newId, newReference } from '../src/domain/ids.js';

// assertCode(fn, code): run fn, REQUIRE it to throw DomainError with `code`.
// Centralised here so every negative test checks type AND code — a test that
// only checks "it threw" would pass on the wrong error entirely.
function assertCode(fn, code) {
  assert.throws(fn, (err) => { // assert.throws with a validator: the validator MUST return true or the test fails.
    assert.ok(err instanceof DomainError, `expected DomainError, got ${err}`); // Failure 1: wrong error TYPE (a TypeError here would mean a bug, not a refusal).
    assert.equal(err.code, code); // Failure 2: right type, wrong CODE (e.g. VALIDATION where SOLD_OUT belongs).
    return true; // Both checks passed → this throw is the expected refusal.
  }); // End of assert.throws.
} // End of assertCode().

// showWithTier(capacity, priceCents): fixture — a store with one published-
// worthy show already built (event + one tier), so each test starts from the
// same known world and states only what IT changes. Defaults: capacity 3,
// ₦5,000.00 (500000 kobo) — the demo's numbers.
function showWithTier(capacity = 3, priceCents = 500000) {
  const store = createStore(); // Fresh world (tests never share state).
  const event = createEvent(store, { // The event every tier in this fixture belongs to...
    title: 'Afrobeats on the Waterfront', // ...title...
    city: 'Lagos', // ...city...
    venue: 'Landmark Centre', // ...venue...
    startsAt: '2026-12-05T17:00:00Z', // ...and a valid future ISO start.
    organizerId: 'org-chiamaka', // Owner (Build 7 will check ownership against this id).
  }); // End of createEvent.
  const tier = addTier(store, event.id, { name: 'Regular', priceCents, capacity }); // One tier, parameterised so tests can shrink capacity or price.
  return { store, event, tier }; // Hand back all three pieces — tests pick what they need.
} // End of showWithTier().

// --- Suite: identifier minting ---------------------------------------------------
describe('ids', () => {
  // Case: ids are distinct; references are 8 readable-safe symbols; bad lengths refuse.
  it('newId returns distinct ids and newReference is readable-safe', () => {
    assert.notEqual(newId(), newId()); // Two mints → two different ids (crypto UUIDs).
    const ref = newReference(); // Mint one default reference.
    assert.equal(ref.length, 8); // Default length is exactly 8 symbols.
    assert.match(ref, /^[A-HJ-NP-Z2-9]+$/); // Only the safe alphabet: A–Z minus I and O, digits 2–9 (no 0/O, no 1/I).
    assert.throws(() => newReference(2), RangeError); // Length 2 is below the accepted 4–32 range → RangeError (a programming error, not DomainError).
  }); // End of case.
}); // End of ids suite.

// --- Suite: event & tier creation --------------------------------------------------
describe('createEvent / addTier', () => {
  // Case (S02 groundwork): a valid creation lands as a draft with an id.
  it('creates a draft event with a new id', () => {
    const { event } = showWithTier(); // Build the fixture show (we only inspect its event).
    assert.equal(event.status, 'draft'); // New events are drafts — never silently public.
    assert.ok(event.id); // An id was minted and stored.
    assert.equal(event.title, 'Afrobeats on the Waterfront'); // The title round-tripped exactly.
  }); // End of case.

  // Case (S02): missing title/city or a non-real date → VALIDATION, and NOTHING is saved.
  it('rejects a missing title/city or a non-real date with VALIDATION, saving nothing', () => {
    const store = createStore(); // Empty world so "saved nothing" is measurable (size stays 0).
    assertCode(() => createEvent(store, { city: 'Lagos', startsAt: '2026-12-05' }), 'VALIDATION'); // No title → VALIDATION.
    assertCode(() => createEvent(store, { title: 'X', startsAt: '2026-12-05' }), 'VALIDATION'); // No city → VALIDATION.
    assertCode(() => createEvent(store, { title: 'X', city: 'Lagos', startsAt: 'not-a-date' }), 'VALIDATION'); // Unparseable date → VALIDATION.
    assert.equal(store.events.size, 0); // KEY assertion: three failures, zero events stored — validation precedes mutation.
  }); // End of case.

  // Case (S03): a tier records whole-cent price, capacity, and sold = 0.
  it('adds a tier with 0 sold and preserves whole-cent pricing', () => {
    const { tier } = showWithTier(100, 500000); // Capacity 100 at ₦5,000.00.
    assert.equal(tier.sold, 0); // Starts unsold.
    assert.equal(seatsLeft(tier), 100); // All capacity available (capacity − sold).
    assert.equal(tier.priceCents, 500000); // Price stored as whole kobo, untouched.
  }); // End of case.

  // Case (S03): fractional/negative price, capacity < 1 → VALIDATION; unknown event → NOT_FOUND.
  it('rejects fractional/negative price or capacity < 1, and unknown events', () => {
    const { store, event } = showWithTier(); // A real event to (fail to) add tiers to, plus the store.
    assertCode(() => addTier(store, event.id, { name: 'X', priceCents: 10.5, capacity: 1 }), 'VALIDATION'); // Fractional cents don't exist → VALIDATION.
    assertCode(() => addTier(store, event.id, { name: 'X', priceCents: -1, capacity: 1 }), 'VALIDATION'); // Negative price → VALIDATION.
    assertCode(() => addTier(store, event.id, { name: 'X', priceCents: 100, capacity: 0 }), 'VALIDATION'); // Capacity 0 → VALIDATION (a tier must hold someone).
    assertCode(() => addTier(store, 'no-such-event', { name: 'X', priceCents: 100, capacity: 1 }), 'NOT_FOUND'); // Unknown parent event → NOT_FOUND (input fine, record absent).
  }); // End of case.
}); // End of createEvent/addTier suite.

// --- Suite: the capacity rule --------------------------------------------------------
describe('bookTickets — the capacity rule', () => {
  // Case (S06): a valid booking is pending, priced in whole cents, and draws seats down.
  it('books whole seats, prices in cents, and leaves the remainder', () => {
    const { store, tier } = showWithTier(3); // 3 seats available.
    const booking = bookTickets(store, tier.id, 'tunde', 2); // Tunde takes 2.
    assert.equal(booking.status, 'pending'); // Unpaid bookings start 'pending' (payment is Build 4).
    assert.equal(booking.amountCents, 1000000); // 2 × 500000 kobo = ₦10,000.00 — whole-number money, exactly.
    assert.equal(seatsLeft(tier), 1); // 3 − 2 = 1 seat remains.
    assert.match(booking.reference, /^[A-HJ-NP-Z2-9]{8}$/); // Reference minted in the readable-safe alphabet, 8 symbols.
  }); // End of case.

  // Case (S06/S08 groundwork): sell out, then a further booking is SOLD_OUT and changes NOTHING.
  it('sells out, then refuses SOLD_OUT and changes nothing', () => {
    const { store, tier } = showWithTier(3); // 3 seats.
    bookTickets(store, tier.id, 'tunde', 2); // Tunde: 2 seats (1 left).
    bookTickets(store, tier.id, 'ngozi', 1); // Ngozi: the last seat (0 left).
    assert.equal(seatsLeft(tier), 0); // Sold out, proven.
    const soldBefore = tier.sold; // Snapshot sold (3) BEFORE the refused attempt...
    const bookingsBefore = store.bookings.size; // ...and the booking count (2), so "changes nothing" is measurable both ways.
    assertCode(() => bookTickets(store, tier.id, 'ibrahim', 1), 'SOLD_OUT'); // Ibrahim's impossible booking → SOLD_OUT.
    assert.equal(tier.sold, soldBefore); // No seats were taken by the failed booking.
    assert.equal(store.bookings.size, bookingsBefore); // No booking record was created either — atomicity, proven.
  }); // End of case.

  // Case (S06): quantity 0 / negative / fractional / >10 / non-number → VALIDATION.
  it('rejects quantity 0, negative, fractional or > 10 with VALIDATION', () => {
    const { store, tier } = showWithTier(50); // Plenty of seats: any failure here is about QUANTITY, never availability.
    for (const q of [0, -1, 1.5, 11, '2']) { // The rogue's gallery: zero, negative, fractional, over-cap, and a string.
      assertCode(() => bookTickets(store, tier.id, 'tunde', q), 'VALIDATION'); // Each must be VALIDATION (and a string '2' must not be coerced into 2).
    } // End of loop.
    assert.equal(tier.sold, 0); // Five refusals, zero seats taken — validation precedes mutation.
  }); // End of case.

  // Case: booking from a tier that does not exist → NOT_FOUND.
  it('rejects an unknown tier with NOT_FOUND', () => {
    const { store } = showWithTier(); // A store with one real tier (which we deliberately do NOT use).
    assertCode(() => bookTickets(store, 'no-such-tier', 'tunde', 1), 'NOT_FOUND'); // Bogus tier id → NOT_FOUND.
  }); // End of case.

  // Case: reference lookup returns exactly the right booking; unknowns return undefined.
  it('finds a booking by reference (and only by reference)', () => {
    const { store, tier } = showWithTier(); // Fixture show.
    const booking = bookTickets(store, tier.id, 'tunde', 1); // One booking to find.
    assert.equal(findBookingByReference(store, booking.reference), booking); // Same object back — the Map returned OUR booking, not a lookalike.
    assert.equal(findBookingByReference(store, 'ZZZZZZZZ'), undefined); // Well-formed but unknown reference → undefined (lookup semantics, no throw).
    assert.equal(findBookingByReference(store, undefined), undefined); // Non-string input → undefined (garbage tolerated, never a scan or crash).
  }); // End of case.
}); // End of bookTickets suite.

// --- Suite: cancellation & the waitlist ------------------------------------------------
describe('cancelBooking + waitlist', () => {
  // Case: cancelling returns the seats once; a second cancel refuses and re-returns NOTHING.
  it('cancelling releases the seats exactly once; a second cancel is refused', () => {
    const { store, tier } = showWithTier(3); // 3 seats.
    const booking = bookTickets(store, tier.id, 'tunde', 2); // Tunde holds 2 (1 left).
    cancelBooking(store, booking.reference); // Tunde cancels → his 2 seats return.
    assert.equal(booking.status, 'cancelled'); // State flipped (Build 3's machine governs this formally later).
    assert.equal(seatsLeft(tier), 3); // All 3 seats back.
    assertCode(() => cancelBooking(store, booking.reference), 'INVALID_STATE'); // Second cancel → INVALID_STATE...
    assert.equal(seatsLeft(tier), 3); // ...and seats stay at 3: NOT released twice (double-release would give 5 > capacity 3).
  }); // End of case.

  // Case: cancelling a reference that was never issued → NOT_FOUND.
  it('cancelling an unknown reference is NOT_FOUND', () => {
    const { store } = showWithTier(); // Any store will do — the reference simply isn't in it.
    assertCode(() => cancelBooking(store, 'ZZZZZZZZ'), 'NOT_FOUND'); // Unknown reference → NOT_FOUND.
  }); // End of case.

  // Case: you may only queue when the seats cannot fit you; positions are 1-based FIFO.
  it('queues people in order only when the tier cannot fit them', () => {
    const { store, tier } = showWithTier(1); // A single-seat tier.
    assertCode(() => joinWaitlist(store, tier.id, 'efua', 1), 'NOT_SOLD_OUT'); // Seat still free → queueing is refused (book it instead).
    bookTickets(store, tier.id, 'tunde', 1); // Tunde buys the only seat → now genuinely sold out.
    assert.equal(joinWaitlist(store, tier.id, 'efua', 1).position, 1); // Efua queues first → position 1 (front).
    assert.equal(joinWaitlist(store, tier.id, 'segun', 1).position, 2); // Segun queues second → position 2 (behind Efua).
  }); // End of case.

  // Case: when a seat frees up, the FRONT of the line is offered it — in order, never skipped.
  it('names the first person in line when a seat frees up', () => {
    const { store, tier } = showWithTier(2); // 2 seats.
    const booking = bookTickets(store, tier.id, 'tunde', 2); // Tunde buys both → sold out.
    joinWaitlist(store, tier.id, 'efua', 1); // Efua queues (1 seat wanted).
    joinWaitlist(store, tier.id, 'segun', 1); // Segun queues behind her.
    assert.equal(offerNextOnWaitlist(store, tier.id), undefined); // Sold out: NOBODY can be offered a seat yet (peek without dequeue).
    cancelBooking(store, booking.reference); // Tunde cancels → 2 seats free.
    const next = offerNextOnWaitlist(store, tier.id); // Offer to the head of the line...
    assert.equal(next.userId, 'efua'); // ...and it is EFUA (first in) — not Segun. FIFO fairness, proven.
    assert.equal(offerNextOnWaitlist(store, tier.id).userId, 'segun'); // Serving Efua dequeued her, so Segun is now at the head.
    assert.equal(offerNextOnWaitlist(store, tier.id), undefined); // Line drained → undefined, cleanly.
  }); // End of case.
}); // End of cancel/waitlist suite.
