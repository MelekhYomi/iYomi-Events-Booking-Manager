// =============================================================================
// VibeGate · test/sqliteRepository.test.js · Build 5 — the SQLite repository
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove the SQLite repo honours the memory repo's interface
// (round-trips, newest-first, miss=undefined) AND that schema constraints
// bite (FK, UNIQUE reference, sold<=capacity CHECK, integer/type checks).
// Run: npm test
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// afterEach/describe/it — fresh DB per test (isolation beats shared fixtures here).
import { afterEach, describe, it } from 'node:test';
// openDatabase — the raw connection (injected so tests can inspect tables).
import { openDatabase } from '../src/db/connection.js';
// createSqliteRepository — the repository under test.
import { createSqliteRepository } from '../src/repositories/sqlite.js';

// Suite state: the injected connection + repository for the current test.
let db; // The raw DatabaseSync (for table-level evidence queries).
let repo; // The repository built on it.

// Fresh world per test: brand-new in-memory DB + repository, closed after.
afterEach(() => {
  repo.close(); // Release the connection (also exercises close() idempotence implicitly across tests).
}); // End of afterEach (setup happens in makeRepo below via beforeEach pattern... see start()).

// start(): (re)create db+repo — called at the top of every test for isolation.
function start() {
  db = openDatabase(':memory:'); // Fresh empty SQLite DB (schema applied by openDatabase).
  repo = createSqliteRepository({ db }); // Repository over the injected connection.
} // End of start().

// Sample records (the shapes services pass in — plain camelCase objects).
const EVENT = { id: 'evt-1', organizerId: 'org-1', title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Landmark Centre', startsAt: '2026-12-05T17:00:00.000Z', status: 'draft' }; // One canonical event.
const TIER = { id: 'tier-1', eventId: 'evt-1', name: 'General', priceCents: 500000, capacity: 100, sold: 0 }; // Its tier.
const BOOKING = { id: 'booking-1', reference: 'ABCDEFGH', userId: 'ada', eventId: 'evt-1', tierId: 'tier-1', quantity: 2, amountCents: 1000000, status: 'pending', createdAt: '2026-12-01T10:00:00.000Z' }; // One pending booking (no optionals yet).

// seedWorld(): insert EVENT+TIER+BOOKING (FK parents first, as services do).
async function seedWorld() {
  await repo.insertEvent(EVENT); // Event (repo ensures the bare organizer user row).
  await repo.insertTier(TIER); // Tier under the event.
  await repo.insertBooking(BOOKING); // Booking (repo ensures the bare attendee row).
} // End of seedWorld().

// Suite: SQLite repository parity + constraints.
describe('sqlite repository', () => {
  // Case: event/tier/booking round-trip with camelCase mapping + copy isolation.
  it('round-trips events, tiers and bookings', async () => {
    start(); // Fresh DB.
    await seedWorld(); // Insert the canonical trio.
    assert.deepEqual(await repo.findEvent('evt-1'), EVENT); // Event comes back byte-identical (snake->camel mapped).
    assert.deepEqual(await repo.findTier('tier-1'), TIER); // Tier likewise.
    assert.deepEqual(await repo.findBookingByReference('ABCDEFGH'), BOOKING); // Booking likewise (no chargeId/paidAt keys — NULLs omitted).
    assert.equal(await repo.findEvent('ghost'), undefined); // Misses are undefined (memory-repo semantics).
    assert.equal(await repo.findTier('ghost'), undefined); // Tier miss likewise.
    assert.equal(await repo.findBookingByReference('ZZZZZZZZ'), undefined); // Booking miss likewise.
    const fetched = await repo.findEvent('evt-1'); // Mutate the returned copy...
    fetched.title = 'HACKED'; // ...locally...
    assert.equal((await repo.findEvent('evt-1')).title, 'Lagos Tech Meetup'); // ...stored row unaffected (repository copies out, like memory.js).
  }); // End of case.

  // Case: bare user rows are ensured for organizer/attendee FK parents.
  it('ensures bare user rows for event organizers and bookers', async () => {
    start(); // Fresh DB.
    await seedWorld(); // Inserts org-1 (organizer) + ada (booker) as bare rows.
    const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n; // Count users rows directly (no repo method by design).
    assert.equal(count, 2); // Exactly the two bare rows (org-1 + ada), no duplicates from repeated ensures.
  }); // End of case.

  // Case: updates replace mutable fields; lists come back in contract order.
  it('updates rows and lists in contract order', async () => {
    start(); // Fresh DB.
    await seedWorld(); // Canonical trio in place.
    await repo.updateEvent({ ...EVENT, status: 'published' }); // Publish via update...
    assert.equal((await repo.findEvent('evt-1')).status, 'published'); // ...persisted.
    const second = { ...BOOKING, id: 'booking-2', reference: 'HJKLMNPQ', quantity: 1, amountCents: 500000 }; // A second, later booking...
    await repo.insertBooking(second); // ...inserted after the first...
    const mine = await repo.listBookingsForUser('ada'); // ...listed for ada...
    assert.deepEqual(mine.map((booking) => booking.reference), ['HJKLMNPQ', 'ABCDEFGH']); // ...NEWEST first (insertion-reverse).
    assert.equal((await repo.listEvents()).length, 1); // One event total.
    assert.equal((await repo.listEventsByOrganizer('org-1')).length, 1); // Owner filter works.
    assert.equal((await repo.listEventsByOrganizer('org-2')).length, 0); // Non-owner filter is empty.
    assert.deepEqual((await repo.listTiersForEvent('evt-1')).map((tier) => tier.id), ['tier-1']); // Tiers-of-event works.
    await repo.updateBooking({ ...BOOKING, status: 'paid', chargeId: 'ch_test', paidAt: '2026-12-01T10:05:00.000Z' }); // Pay write-back...
    const paid = await repo.findBookingByReference('ABCDEFGH'); // ...read back...
    assert.equal(paid.status, 'paid'); // ...status persisted...
    assert.equal(paid.chargeId, 'ch_test'); // ...charge id persisted (NULL-omission only when unset)...
    assert.equal(paid.paidAt, '2026-12-01T10:05:00.000Z'); // ...paid timestamp persisted.
  }); // End of case.

}); // End of parity suite.

// NOTE: repository methods are `async`, so synchronous SQLite throws inside
// them surface as promise REJECTIONS — the constraint assertions below
// correctly use assert.rejects (not assert.throws).

// Suite: constraint enforcement via assert.rejects (async surface errors).
describe('sqlite constraints', () => {
  // Case: every hard rule in schema.sql refuses a violating write.
  it('rejects FK violations, duplicate references, oversold tiers and fractional money', async () => {
    start(); // Fresh DB.
    await repo.insertEvent(EVENT); // Parent event (organizer ensured).
    await repo.insertTier(TIER); // Parent tier.
    // FK: tier under a ghost event.
    await assert.rejects(() => repo.insertTier({ ...TIER, id: 'tier-ghost', eventId: 'ghost-event' }), /FOREIGN KEY/); // Referential integrity bites.
    // CHECK sold<=capacity via updateTier (the wall behind the atomic fix).
    await assert.rejects(() => repo.updateTier({ ...TIER, sold: TIER.capacity + 1 }), /CHECK/); // sold can never exceed capacity.
    // CHECK integer money: fractional price_cents rejected by typeof() guard.
    await assert.rejects(() => repo.insertTier({ ...TIER, id: 'tier-frac', priceCents: 10.5 }), /CHECK/); // 10.5 is not integer cents.
    // UNIQUE reference: the same booking code twice.
    await repo.insertBooking(BOOKING); // First use of ABCDEFGH (ensures ada + event/tier exist as FK parents).
    await assert.rejects(() => repo.insertBooking({ ...BOOKING, id: 'booking-dup' }), /UNIQUE/); // Second use (different id, same reference) refused.
    // CHECK quantity 1..10 at the DB (mirrors the domain cap).
    await assert.rejects(() => repo.insertBooking({ ...BOOKING, id: 'booking-qty', reference: 'XYZ23456', quantity: 11 }), /CHECK/); // 11 tickets impossible even via raw repo writes.
  }); // End of case.
}); // End of constraints suite.
