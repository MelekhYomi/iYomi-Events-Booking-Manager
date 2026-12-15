// =============================================================================
// VibeGate · test/judge-seed.test.js · Deployment — judge-ready seed accounts
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove the deployment seed that lets judges log in without
// signing up — seedJudges() creates the four role accounts (organizer, two
// attendees, staff) through the real auth rules, publishes the catalogue
// under the judge organizer with FUTURE dates, books+pays the two sample
// tickets (one door-ready QR booking, one sold-out waitlist demo), and is
// fully idempotent when run twice. Also proves every judge login works with
// its published password through the real login path.
// =============================================================================

import assert from 'node:assert/strict'; // Strict assertions (failures carry exact diffs).
import { describe, it } from 'node:test'; // Suite structure (no HTTP server needed — service level).
import { createMemoryRepository } from '../src/repositories/memory.js'; // In-memory store (seed target under test).
import { createAuthService } from '../src/services/authService.js'; // Real login path for the credential checks.
import { createEventService } from '../src/services/eventService.js'; // Catalogue/visibility checks through real rules.
import { JUDGE_ACCOUNTS, seedJudges } from '../scripts/seed-judges.js'; // The seed under test + its published account table.

const FIXED_NOW = new Date('2026-12-15T08:00:00.000Z'); // Frozen seeding instant (relative dates anchor here).
const TEST_SECRET = 'test-secret-that-is-long-enough'; // ≥16 chars for token signing in these unit tests.

describe('judge seed (scripts/seed-judges.js)', () => {
  it('creates one login per role (attendee doubled) that can really log in', async () => {
    const repository = createMemoryRepository(); // Fresh empty store (the "fresh deployment" case).
    const result = await seedJudges({ repository, authSecret: TEST_SECRET, ticketSecret: TEST_SECRET, now: () => FIXED_NOW }); // Seed once at the frozen instant.
    assert.equal(result.users.length, 4); // Organizer + attendee + attendee2 + staff — the full judge card.
    assert.deepEqual(result.users.map((user) => user.role).sort(), ['attendee', 'attendee', 'organizer', 'staff']); // Roles exactly as documented.
    const auth = createAuthService({ repository, authSecret: TEST_SECRET }); // The same login judges will use in the browser.
    for (const spec of JUDGE_ACCOUNTS) { // Every published credential...
      const loggedIn = await auth.login({ email: spec.email, password: spec.password }); // ...must authenticate...
      assert.equal(loggedIn.user.role, spec.role); // ...with the documented role.
      assert.equal(loggedIn.user.passwordHash, undefined); // (And the hash never rides along in the public profile.)
    } // End of credential loop.
  }); // End of accounts test.

  it('publishes a future-dated catalogue owned by the judge organizer', async () => {
    const repository = createMemoryRepository(); // Fresh store for an isolated catalogue check.
    const result = await seedJudges({ repository, authSecret: TEST_SECRET, ticketSecret: TEST_SECRET, now: () => FIXED_NOW }); // Seed at the frozen instant.
    const organizer = result.users.find((user) => user.role === 'organizer'); // The catalogue owner actor ({id, role...}).
    const events = createEventService({ repository }); // Real service view of the same store.
    const mine = await events.listOwnEvents({ id: organizer.id, role: 'organizer' }); // The organizer's dashboard feed.
    assert.equal(mine.length, 5); // The documented five-show catalogue.
    assert.ok(mine.every((event) => event.status === 'published')); // All seeded shows are public.
    assert.ok(mine.every((event) => new Date(event.startsAt).getTime() > FIXED_NOW.getTime())); // Nothing seeded in the past (the Build 5 fixture-date trap).
    const publicList = await events.searchPublishedEvents({}, 'date'); // Anonymous catalogue view (what attendees/judges browse).
    assert.equal(publicList.length, 5); // Judges see the same five shows without any account.
  }); // End of catalogue test.

  it('books two paid samples: a door-ready ticket and a sold-out waitlist demo', async () => {
    const repository = createMemoryRepository(); // Fresh store for an isolated booking check.
    const result = await seedJudges({ repository, authSecret: TEST_SECRET, ticketSecret: TEST_SECRET, now: () => FIXED_NOW }); // Seed (books the samples).
    assert.equal(result.bookings.length, 2); // Exactly the two documented sample bookings.
    assert.ok(result.bookings.every((booking) => booking.status === 'paid')); // Both paid (QR-mintable / door-ready).
    const workshop = result.events.find((event) => event.title === 'Kano Design Workshop'); // The one-seat demo event.
    assert.equal(workshop.tiers[0].seatsLeft, 0); // Its only seat is taken -> attendee one can join the waitlist at once.
    const tech = result.events.find((event) => event.title === 'Lagos Tech Meetup'); // The first sample event.
    const general = tech.tiers.find((tier) => tier.name === 'General'); // Attendee one's tier (booked x2)...
    assert.equal(general.seatsLeft, general.capacity - 2); // ...sold exactly 2 seats.
  }); // End of sample-bookings test.

  it('is idempotent: a second run creates no duplicate users, events, or bookings', async () => {
    const repository = createMemoryRepository(); // Fresh store; seed twice into the SAME one.
    const first = await seedJudges({ repository, authSecret: TEST_SECRET, ticketSecret: TEST_SECRET, now: () => FIXED_NOW }); // First run creates everything.
    const second = await seedJudges({ repository, authSecret: TEST_SECRET, ticketSecret: TEST_SECRET, now: () => FIXED_NOW }); // Second run must be a no-op...
    assert.deepEqual(second.users.map((user) => user.id), first.users.map((user) => user.id)); // ...same account ids (no re-signup)...
    assert.equal(second.events.length, first.events.length); // ...same catalogue size...
    assert.deepEqual(second.bookings.map((booking) => booking.reference), first.bookings.map((booking) => booking.reference)); // ...and the same sample bookings (no double-pay).
    const attendeeOne = second.users.find((user) => user.email === 'attendee@vibegate.demo'); // Sample holder #1 for a store-level count...
    const held = await repository.listBookingsForUser(attendeeOne.id); // ...their bookings in the raw store...
    assert.equal(held.length, 1); // ...exactly one (the Lagos Tech sample) after two seed runs.
  }); // End of idempotency test.
}); // End of judge-seed suite.

describe('judge seed — errors and edges', () => {
  it('refuses to seed without a repository', async () => {
    await assert.rejects(() => seedJudges({}), /requires a repository/); // Fail-fast guard (nowhere to write is not success).
  }); // End of missing-repository test.
}); // End of errors suite.
