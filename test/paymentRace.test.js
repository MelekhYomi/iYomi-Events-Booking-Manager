// =============================================================================
// VibeGate · test/paymentRace.test.js · Post-review hardening — pay is a CAS too
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove the EXACTLY-ONCE guarantee covers pay() as well as
// cancel/expiry/check-in. Before the fix, pay() persisted with a plain
// updateBooking overwrite: if a booking was cancelled (or expired) while the
// payment gateway was still charging, the overwrite resurrected it as 'paid'
// even though its seat had already been released and could be sold twice.
// These tests force that interleaving deterministically (a delayed mock
// gateway holds the charge open while the test cancels/expires the booking)
// and FAIL on the pre-fix overwrite. Run: npm test
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// describe/it — node:test suite/case structure.
import { describe, it } from 'node:test';
// createClock — the controllable time source (hold expiry is clock-driven).
import { createClock } from '../src/lib/clock.js';
// createMockPaymentGateway — the gateway under race; delayMs keeps the charge in flight.
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
// createMemoryRepository — the in-memory store (parity case).
import { createMemoryRepository } from '../src/repositories/memory.js';
// createSqliteRepository — the SQLite store (the production case).
import { createSqliteRepository } from '../src/repositories/sqlite.js';
// The real services under race (rules intact; repositories/clock/gateway injected).
import { createBookingService, PENDING_HOLD_MS } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';

// T0: frozen "now" for the whole suite (hold expiry is relative to the booking's createdAt).
const T0 = new Date('2026-12-01T10:00:00Z');

// GATEWAY_DELAY_MS: how long the mock charge stays in flight. Long enough that
// the test's cancel/sweep always lands INSIDE the charge window, short enough
// to keep the suite fast (real timer, since this is a real Node process).
const GATEWAY_DELAY_MS = 20;

// settle(ms): wait `ms` of real time so the in-flight pay() reaches the gateway await.
const settle = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

// setup(repository): a one-seat published show + the services, clock and
// gateway wired exactly like production (only the clock is fake).
async function setup(repository) {
  const clock = createClock(T0); // Frozen at T0 until a case moves it.
  const gateway = createMockPaymentGateway({ delayMs: GATEWAY_DELAY_MS }); // Charging takes a moment: the race window.
  const events = createEventService({ repository }); // Real event rules...
  const bookings = createBookingService({ repository, paymentGateway: gateway, clock }); // ...real booking rules over the injected store.
  const draft = await events.createEvent({ id: 'org-race', role: 'organizer' }, { title: 'Race Show', city: 'Lagos', venue: 'Demo Arena', startsAt: '2027-06-05T17:00:00Z' }); // The show...
  const tier = await events.addTier({ id: 'org-race', role: 'organizer' }, draft.id, { name: 'Only Seat', priceCents: 100000, capacity: 1 }); // ...with exactly ONE seat...
  await events.publishEvent({ id: 'org-race', role: 'organizer' }, draft.id); // ...open for booking.
  return { clock, gateway, bookings, tier }; // Everything a race case needs.
} // End of setup().

// assertNeverOversold(repository, tier, winnerReference): the invariant shared
// by every pay-race case - at most ONE paid booking may exist for a one-seat
// tier, the counter never exceeds capacity, and the reference we expect to own
// the seat is the one that does.
async function assertNeverOversold(repository, tier, winnerReference) {
  const all = await repository.listBookings(); // Every booking after the dust settles.
  const paid = all.filter((booking) => booking.status === 'paid'); // Bookings that hold a paid seat.
  assert.equal(paid.length, 1, 'a one-seat tier can never end with two paid bookings'); // THE regression assertion (pre-fix: 2).
  assert.equal(paid[0].reference, winnerReference, 'the paid seat belongs to the legitimate winner'); // And it is the right one.
  const tierAfter = await repository.findTier(tier.id); // The counter after the race...
  assert.ok(tierAfter.sold <= tierAfter.capacity, 'sold must never exceed capacity'); // ...which can never oversell.
} // End of assertNeverOversold().

// payCancelRace(repository): the reviewed reproduction - Alice books the only
// seat, starts paying, and cancels while the charge is in flight; Bob then
// takes the freed seat and pays. Exactly one paid booking may survive.
async function payCancelRace(repository) {
  const { bookings, gateway, tier } = await setup(repository); // Fixture.
  const alice = await bookings.book({ id: 'alice', role: 'attendee' }, { tierId: tier.id, quantity: 1 }); // Alice holds the only seat (pending).
  const payPromise = bookings.pay({ id: 'alice', role: 'attendee' }, alice.reference, { paymentToken: 'tok_success' }); // Charge starts...
  await settle(5); // ...and is in flight here.
  const cancelled = await bookings.cancel({ id: 'alice', role: 'attendee' }, alice.reference); // Cancel wins meanwhile: CAS pending->cancelled + seat released.
  assert.equal(cancelled.status, 'cancelled'); // Alice's booking really is cancelled...
  await assert.rejects(payPromise, (error) => error.code === 'INVALID_TRANSITION' || error.code === 'BOOKING_EXPIRED'); // ...so pay MUST refuse (and reverse its charge), never resurrect it.
  const kept = await repository.findBookingByReference(alice.reference); // Re-read the stored record...
  assert.equal(kept.status, 'cancelled', 'pay must never overwrite a cancelled booking back to paid'); // ...still cancelled (pre-fix: 'paid').
  assert.equal(gateway.refundCount, 1, 'the losing charge was reversed exactly once'); // Money never kept for a dead booking.
  const bob = await bookings.book({ id: 'bob', role: 'attendee' }, { tierId: tier.id, quantity: 1 }); // Bob takes the freed seat...
  await bookings.pay({ id: 'bob', role: 'attendee' }, bob.reference, { paymentToken: 'tok_success' }); // ...and pays legitimately.
  await assertNeverOversold(repository, tier, bob.reference); // One paid booking, one seat, no oversell.
} // End of payCancelRace().

// Suite: pay() races every other status change and must lose exactly once.
describe('pay races (exactly-once status changes)', () => {
  // Case (production store): the reviewed pay-vs-cancel race on SQLite.
  it('sqlite: pay racing cancel cannot resurrect the booking (no oversell)', async () => {
    const repository = createSqliteRepository({ path: ':memory:' }); // Throwaway DB.
    try { // Close in finally even on failure.
      await payCancelRace(repository); // The reproduction.
    } finally { // Always close...
      repository.close(); // ...the connection.
    } // End of try/finally.
  }); // End of case.

  // Case (parity): the memory repository honours the same guarantee.
  it('memory: pay racing cancel cannot resurrect the booking (no oversell)', async () => {
    await payCancelRace(createMemoryRepository()); // Same reproduction, same assertions.
  }); // End of case.

  // Case (expiry): the maintenance sweep resolves the booking while the charge is in flight.
  it('sqlite: expiry sweep during a charge refunds instead of resurrecting', async () => {
    const repository = createSqliteRepository({ path: ':memory:' }); // Throwaway DB.
    try { // Close in finally.
      const { bookings, clock, gateway, tier } = await setup(repository); // Fixture.
      const carol = await bookings.book({ id: 'carol', role: 'attendee' }, { tierId: tier.id, quantity: 1 }); // Carol holds the only seat.
      const payPromise = bookings.pay({ id: 'carol', role: 'attendee' }, carol.reference, { paymentToken: 'tok_success' }); // Charge starts...
      await settle(5); // ...in flight now.
      clock.advance(PENDING_HOLD_MS + 1000); // The 15-minute hold lapses mid-charge...
      const expired = await bookings.expirePendingBookings(); // ...and the sweep runs: CAS pending->cancelled + release.
      assert.equal(expired.length, 1, 'the sweep expired the pending booking'); // Sweep won the seat release.
      await assert.rejects(payPromise, (error) => error.code === 'BOOKING_EXPIRED'); // Pay names the expiry honestly (409)...
      assert.equal(gateway.refundCount, 1, 'the charge on the expired booking was reversed'); // ...after reversing the charge.
      const kept = await repository.findBookingByReference(carol.reference); // Stored record...
      assert.equal(kept.status, 'cancelled', 'the expired booking stays cancelled'); // ...never resurrected.
      const tierAfter = await repository.findTier(tier.id); // Counter after the dust settles...
      assert.equal(tierAfter.sold, 0, 'the released seat is fully free again'); // No phantom sale.
    } finally { // Always close...
      repository.close(); // ...the connection.
    } // End of try/finally.
  }); // End of case.

  // Case (double pay): two simultaneous pays share ONE idempotent charge;
  // the CAS loser returns the winner's paid booking instead of refunding it.
  it('sqlite: two simultaneous pays charge once and both see the paid booking', async () => {
    const repository = createSqliteRepository({ path: ':memory:' }); // Throwaway DB.
    try { // Close in finally.
      const { bookings, gateway, tier } = await setup(repository); // Fixture.
      const dave = await bookings.book({ id: 'dave', role: 'attendee' }, { tierId: tier.id, quantity: 1 }); // Dave holds the only seat.
      const results = await Promise.allSettled([ // Fire both pays together...
        bookings.pay({ id: 'dave', role: 'attendee' }, dave.reference, { paymentToken: 'tok_success' }), // ...request one...
        bookings.pay({ id: 'dave', role: 'attendee' }, dave.reference, { paymentToken: 'tok_success' }), // ...and request two.
      ]); // End of simultaneous pays.
      assert.ok(results.every((result) => result.status === 'fulfilled'), 'both pays resolve (the loser joins the winner)'); // No spurious failure.
      assert.ok(results.every((result) => result.value.status === 'paid'), 'both callers see the paid booking'); // Same outcome, once.
      assert.equal(gateway.chargeCount, 1, 'the gateway charged exactly once (idempotent per reference)'); // Money taken once.
      assert.equal(gateway.refundCount, 0, 'a concurrent pay must never reverse the valid charge'); // The subtle half: no refund!
      await assertNeverOversold(repository, tier, dave.reference); // Still one paid booking, one seat.
    } finally { // Always close...
      repository.close(); // ...the connection.
    } // End of try/finally.
  }); // End of case.
}); // End of pay-races suite.
