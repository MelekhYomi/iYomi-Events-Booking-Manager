// =============================================================================
// VibeGate · test/oversell.test.js · Build 5 — S08, the last-ticket race
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove EXACTLY ONE of 50 simultaneous buyers wins the last
// seat (49 get SOLD_OUT, sold never exceeds capacity) — on SQLite (:memory:)
// and on the memory repository alike. This test FAILS if the atomic
// reserveSeats fix is removed (all 50 read sold=0, all 50 "succeed" — the
// pre-fix behaviour scripts/oversell-demo.js prints). Run: npm test
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// describe/it — node:test suite/case structure.
import { describe, it } from 'node:test';
// createMockPaymentGateway — bookingService's required gateway argument (unused pre-pay).
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
// createMemoryRepository — the in-memory store (parity race case).
import { createMemoryRepository } from '../src/repositories/memory.js';
// createSqliteRepository — the SQLite store (the S08 case proper).
import { createSqliteRepository } from '../src/repositories/sqlite.js';
// The service factories under race (real rules, repositories injected).
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';

// RACERS: simultaneous buyers unleashed at the last seat (the brief's 50).
const RACERS = 50;

// raceForLastSeat(repository): build a 1-seat published show on `repository`,
// fire RACERS simultaneous 1-ticket bookings, return the observable outcome.
// Shared by both repository cases so the race setup exists exactly once.
async function raceForLastSeat(repository) {
  const events = createEventService({ repository }); // Setup through the real event rules.
  const bookings = createBookingService({ repository, paymentGateway: createMockPaymentGateway() }); // The service under race.
  const draft = await events.createEvent({ id: 'org-race', role: 'organizer' }, { title: 'Last Seat Show', city: 'Lagos', venue: 'Demo Arena', startsAt: '2026-12-05T17:00:00Z' }); // The show...
  const tier = await events.addTier({ id: 'org-race', role: 'organizer' }, draft.id, { name: 'Only Seat', priceCents: 100000, capacity: 1 }); // ...with exactly one seat...
  await events.publishEvent({ id: 'org-race', role: 'organizer' }, draft.id); // ...open for booking.
  const outcomes = await Promise.allSettled( // Simultaneous, settled-collected (rejections are data here, not test failures).
    Array.from({ length: RACERS }, (_, index) => bookings.book({ id: `racer-${index}`, role: 'attendee' }, { tierId: tier.id, quantity: 1 })), // 50 distinct buyers × 1 ticket, fired together.
  ); // End of race.
  const tierAfter = await repository.findTier(tier.id); // The tier counter after the dust settles.
  return { outcomes, tierAfter }; // Everything the assertions need.
} // End of raceForLastSeat().

// assertExactlyOneWinner(outcomes, tierAfter): the S08 assertions, shared.
function assertExactlyOneWinner(outcomes, tierAfter) {
  const winners = outcomes.filter((outcome) => outcome.status === 'fulfilled'); // Bookings that RESOLVED (a seat was taken).
  const soldOuts = outcomes.filter((outcome) => outcome.status === 'rejected' && outcome.reason?.code === 'SOLD_OUT'); // Correct refusals.
  const others = outcomes.filter((outcome) => outcome.status === 'rejected' && outcome.reason?.code !== 'SOLD_OUT'); // Anything else is a bug signal.
  assert.equal(winners.length, 1, 'exactly one booking must win the last seat'); // THE assertion (fails pre-fix: 50 winners).
  assert.equal(soldOuts.length, RACERS - 1, 'every loser must be SOLD_OUT'); // 49 correct refusals.
  assert.equal(others.length, 0, 'no other error kind may appear'); // No crashes masquerading as refusals.
  assert.equal(tierAfter.sold, 1); // Counter: exactly the one seat sold...
  assert.ok(tierAfter.sold <= tierAfter.capacity); // ...and never beyond capacity (S08's "sold never exceeds").
} // End of assertExactlyOneWinner().

// Suite: the last-ticket race on both repositories.
describe('oversell (S08)', () => {
  // Case (S08 proper): SQLite — the production store — sells the seat once.
  it('sqlite: 50 simultaneous buyers, exactly 1 succeeds, 49 SOLD_OUT', async () => {
    const repository = createSqliteRepository({ path: ':memory:' }); // Throwaway DB (no file touched).
    try { // Closing in finally keeps handles clean even on assertion failure.
      const { outcomes, tierAfter } = await raceForLastSeat(repository); // Run the race.
      assertExactlyOneWinner(outcomes, tierAfter); // S08 assertions.
    } finally { // Always close...
      repository.close(); // ...the connection.
    } // End of try/finally.
  }); // End of case.

  // Case (parity): memory repository honours the same atomic contract.
  it('memory: 50 simultaneous buyers, exactly 1 succeeds, 49 SOLD_OUT', async () => {
    const repository = createMemoryRepository(); // In-memory store (same interface, same guarantee).
    const { outcomes, tierAfter } = await raceForLastSeat(repository); // Run the identical race.
    assertExactlyOneWinner(outcomes, tierAfter); // Identical assertions — repositories are interchangeable.
  }); // End of case.

  // Case (sanity after the race): the winner's booking is real and readable;
  // a loser retrying afterwards still gets SOLD_OUT (state persisted, not spun).
  it('the winning seat stays sold after the race', async () => {
    const repository = createSqliteRepository({ path: ':memory:' }); // Fresh DB for this case.
    try { // Close in finally as above.
      const events = createEventService({ repository }); // Setup service...
      const bookings = createBookingService({ repository, paymentGateway: createMockPaymentGateway() }); // ...and booking service.
      const draft = await events.createEvent({ id: 'org-race', role: 'organizer' }, { title: 'Last Seat Show', city: 'Lagos', venue: 'Demo Arena', startsAt: '2026-12-05T17:00:00Z' }); // Show...
      const tier = await events.addTier({ id: 'org-race', role: 'organizer' }, draft.id, { name: 'Only Seat', priceCents: 100000, capacity: 1 }); // ...one seat...
      await events.publishEvent({ id: 'org-race', role: 'organizer' }, draft.id); // ...published.
      const winner = await bookings.book({ id: 'early-bird', role: 'attendee' }, { tierId: tier.id, quantity: 1 }); // Sequential winner first...
      assert.equal(winner.status, 'pending'); // ...booking created...
      await assert.rejects(() => bookings.book({ id: 'latecomer', role: 'attendee' }, { tierId: tier.id, quantity: 1 }), (err) => err.code === 'SOLD_OUT'); // ...latecomer still refused AFTER the race (sold state persisted structurally).
      const mine = await bookings.listMine({ id: 'early-bird', role: 'attendee' }); // Winner's list...
      assert.equal(mine.length, 1); // ...contains exactly their booking.
    } finally { // Always close...
      repository.close(); // ...the connection.
    } // End of try/finally.
  }); // End of case.
}); // End of S08 suite.
