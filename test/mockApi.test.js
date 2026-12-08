// =============================================================================
// VibeGate · test/mockApi.test.js · Build 6 — the browser mock API, tested in Node
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: import public/js/api.js in Node and prove its contract —
// same shapes + error codes as the real API — so Build 7's fetch swap is
// behaviour-preserving. (Rejection checks read err.code, the page contract.)
// Run: npm test
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// describe/it — node:test suite/case structure.
import { describe, it } from 'node:test';
// The mock API surface pages use (imported exactly as the browser loads it).
import {
  DECLINED_TOKEN, // the declining mock token
  SUCCESS_TOKEN, // the paying mock token
  cancelBooking, // release a pending hold
  createBooking, // hold seats (pending)
  getBooking, // read one booking
  getEvent, // read one event + enriched tiers
  listEvents, // search published events
  pay, // pay a pending booking
} from '../public/js/api.js';

// rejectsWithCode(promise, code): assert the rejection carries exactly `code`.
async function rejectsWithCode(promise, code) {
  await assert.rejects(promise, (err) => { // Validator form: return true only on the exact code.
    assert.equal(err.code, code); // The machine code pages branch on.
    return true; // Approve this rejection as the expected one.
  }); // End of assert.rejects.
} // End of rejectsWithCode().

// Suite: mock list/search behaviour (S05 on mock data).
describe('mock api listEvents/getEvent', () => {
  // Case: defaults return all published events, soonest first, with derived fields.
  it('lists published events sorted by date with derived prices/seats', async () => {
    const { events } = await listEvents(); // No criteria.
    assert.equal(events.length, 6); // Six published mock events, no drafts.
    assert.equal(events[0].title, 'Lagos Food Fair'); // Earliest start (5 Dec 09:00) first by default.
    const jazz = events.find((event) => event.id === 'evt-abuja-jazz'); // The two-tier event...
    assert.equal(jazz.minPriceCents, 250000); // ...cheapest tier drives minPrice...
    assert.equal(jazz.seatsLeft, 48); // ...(50−12 sold) + 10 VIP = 48 derived seats.
    assert.equal(jazz.tiers.find((tier) => tier.id === 'tier-jazz-ga').seatsLeft, 38); // Per-tier derivation agrees.
  }); // End of case.

  // Case: filters narrow exactly like the domain (text/city/price/availability).
  it('filters by text, city, price cap and availability', async () => {
    assert.deepEqual((await listEvents({ q: 'JAZZ' })).events.map((event) => event.title), ['Abuja Jazz Night']); // Case-insensitive text.
    assert.equal((await listEvents({ city: 'lagos' })).events.length, 2); // Exact city, any case (Tech + Food).
    assert.deepEqual((await listEvents({ maxPriceCents: 0 })).events.map((event) => event.id), ['evt-lagos-food']); // Free only at cap 0.
    const available = await listEvents({ onlyAvailable: true }); // Sold-out hidden...
    assert.ok(!available.events.some((event) => event.id === 'evt-ibadan-books')); // ...Ibadan (sold out) absent...
    assert.equal(available.events.length, 5); // ...five events remain.
    const byPrice = await listEvents({ sort: 'price' }); // Cheapest first...
    assert.equal(byPrice.events[0].minPriceCents, 0); // ...free event leads.
  }); // End of case.

  // Case: unknown event id rejects NOT_FOUND (the page's error branch).
  it('rejects unknown events with NOT_FOUND', async () => {
    await rejectsWithCode(getEvent('no-such-event'), 'NOT_FOUND'); // Page shows "could not find that event".
  }); // End of case.
}); // End of list suite.

// Suite: mock booking lifecycle (S06/S07 on mock data). Order matters within
// the module's shared store, so cases build on their own fresh tiers/events.
describe('mock api bookings', () => {
  // Case: quantity/tier/sold-out validation mirrors the real API codes.
  it('validates quantity, tier existence and availability', async () => {
    await rejectsWithCode(createBooking({ tierId: 'tier-tech-ga', quantity: 0 }), 'VALIDATION'); // Zero...
    await rejectsWithCode(createBooking({ tierId: 'tier-tech-ga', quantity: 11 }), 'VALIDATION'); // ...over cap...
    await rejectsWithCode(createBooking({ tierId: 'tier-tech-ga', quantity: 1.5 }), 'VALIDATION'); // ...fractional...
    await rejectsWithCode(createBooking({ tierId: 'no-such-tier', quantity: 1 }), 'NOT_FOUND'); // Unknown tier...
    await rejectsWithCode(createBooking({ tierId: 'tier-books-ga', quantity: 1 }), 'SOLD_OUT'); // Sold-out tier (capacity 2, sold 2 in mock data).
  }); // End of case.

  // Case: hold -> decline (stays pending) -> pay -> double-pay refused.
  it('holds seats, declines safely, pays once', async () => {
    const before = await getEvent('evt-enugu-lanterns'); // Lanterns: 4 of 200 left initially.
    assert.equal(before.tiers[0].seatsLeft, 4); // Fixture precondition (196 sold in mock data).
    const booking = await createBooking({ tierId: 'tier-lantern-ga', quantity: 2 }); // Hold 2...
    assert.equal(booking.status, 'pending'); // ...pending...
    assert.equal(booking.amountCents, 700000); // ...2 × ₦3,500 whole cents...
    assert.match(booking.reference, /^[A-HJ-NP-Z2-9]{8}$/); // ...real-API-shaped reference...
    assert.ok(booking.holdUntil); // ...with a hold expiry for the countdown.
    assert.equal((await getEvent('evt-enugu-lanterns')).tiers[0].seatsLeft, 2); // Hold drew seats down (4->2).
    await rejectsWithCode(pay(booking.reference, DECLINED_TOKEN), 'PAYMENT_DECLINED'); // Declined card...
    assert.equal((await getBooking(booking.reference.toLowerCase())).status, 'pending'); // ...still pending (case-insensitive read too).
    const paid = await pay(booking.reference, SUCCESS_TOKEN); // Valid token...
    assert.equal(paid.status, 'paid'); // ...paid.
    await rejectsWithCode(pay(booking.reference, SUCCESS_TOKEN), 'INVALID_TRANSITION'); // Double-pay refused (machine parity).
  }); // End of case.

  // Case: cancelling a pending hold releases its seats; paid cannot cancel.
  it('cancel releases pending seats and refuses paid cancels', async () => {
    const booking = await createBooking({ tierId: 'tier-film-ga', quantity: 1 }); // Hold 1 film seat...
    assert.equal((await getEvent('evt-ph-film')).tiers.find((tier) => tier.id === 'tier-film-ga').seatsLeft, 79); // ...80->79...
    const cancelled = await cancelBooking(booking.reference); // ...cancel it...
    assert.equal(cancelled.status, 'cancelled'); // ...cancelled...
    assert.equal((await getEvent('evt-ph-film')).tiers.find((tier) => tier.id === 'tier-film-ga').seatsLeft, 80); // ...seat handed back.
    await rejectsWithCode(cancelBooking(booking.reference), 'INVALID_TRANSITION'); // Second cancel refused (final state).
  }); // End of case.
}); // End of bookings suite.
