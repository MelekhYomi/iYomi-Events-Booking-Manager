// =============================================================================
// VibeGate · test/frontendApi.test.js · Build 7 — the browser api.js, against the real API
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: import public/js/api.js in Node (pointed at a real
// ephemeral server via __VIBEGATE_API_BASE__) and prove the Build 7 swap —
// signup, organizer create/publish, attendee book/pay-decline/pay, my
// bookings, logout — through the EXACT module the browser pages call.
// (Replaces Build 6's mockApi.test.js: the mock is gone, the contract stayed.)
// Run: npm test
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// after/before/describe/it — server lifecycle + structure.
import { after, before, describe, it } from 'node:test';
// The browser api module under test (fetch seam + session handling).
import * as api from '../public/js/api.js';
// getToken — session persistence evidence (signup must store the token).
import { getToken } from '../public/js/session.js';
// createSqliteRepository — hermetic store for the suite server.
import { createSqliteRepository } from '../src/repositories/sqlite.js';
// createVibeGateServer — the real full stack (auth + services + routes).
import { createVibeGateServer } from '../src/server.js';

// Suite state: server handle (closed in after).
let server; // The API server under test (ephemeral port).

// listen(server): bind an ephemeral loopback port; resolve the chosen port.
function listen(server) {
  return new Promise((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise(server.address().port))); // Port 0 = kernel-assigned.
} // End of listen().

// close(server): stop listening; resolve when fully closed.
function close(server) {
  return new Promise((resolvePromise) => server.close(resolvePromise)); // Callback -> promise (teardown).
} // End of close().

// rejectsWithCode(promise, code): assert the rejection carries exactly `code`.
async function rejectsWithCode(promise, code) {
  await assert.rejects(promise, (err) => { // Validator form...
    assert.equal(err.code, code); // ...the page-facing machine code must match exactly.
    return true; // Approve this rejection.
  }); // End of assert.rejects.
} // End of rejectsWithCode().

// Suite: frontend api.js against the real server.
describe('frontend api (Build 7 fetch seam)', () => {
  // Fixture: real server on throwaway SQLite; point the browser module at it.
  before(async () => {
    server = createVibeGateServer({ repository: createSqliteRepository({ path: ':memory:' }), authSecret: 'frontend-test-secret-16' }); // Hermetic stack, known signing key.
    const port = await listen(server); // Ephemeral bind...
    globalThis.__VIBEGATE_API_BASE__ = `http://127.0.0.1:${port}`; // ...aim the browser module's fetch at it (same-origin in real browsing).
  }); // End of before().

  // Teardown: close server + remove the global base override.
  after(async () => {
    await close(server); // Graceful shutdown...
    delete globalThis.__VIBEGATE_API_BASE__; // ...and no leaked test configuration.
  }); // End of after().

  // Case: organizer signup stores a session; publish flow works through the seam.
  it('signs up an organizer (session stored) and publishes an event', async () => {
    assert.equal(api.SUCCESS_TOKEN, 'tok_success'); // Page token-mapping contract (visual E2E regression: missing export sent paymentToken:undefined).
    assert.equal(api.DECLINED_TOKEN, 'tok_declined'); // Decline spelling likewise exported for pages.
    const signed = await api.signup({ name: 'Org One', email: 'frontend-org@test.dev', password: 'password123', role: 'organizer' }); // Real signup via the browser module...
    assert.ok(signed.token); // ...issued a token...
    assert.equal(getToken(), signed.token); // ...and api.js persisted it via session.js.
    const draft = await api.createEvent({ title: 'Frontend Show', city: 'Lagos', venue: 'Landmark Centre', startsAt: '2026-12-05T17:00:00.000Z' }); // Organizer creates (token attached automatically)...
    assert.equal(draft.status, 'draft'); // ...a draft...
    const tier = await api.addTier(draft.id, { name: 'General', priceCents: 500000, capacity: 10 }); // ...tiers...
    assert.equal(tier.seatsLeft, 10); // ...with derived availability...
    const published = await api.publishEvent(draft.id); // ...publish...
    assert.equal(published.status, 'published'); // ...live...
    const mine = await api.listMyEvents(); // ...and visible in the organizer feed...
    assert.ok(mine.events.some((event) => event.id === draft.id)); // ...(drafts+published for owner).
    await api.unpublishEvent(draft.id); // Unpublish works through the seam too...
    await api.publishEvent(draft.id); // ...and back (leaves it bookable for the next case).
    globalThis.__FRONTEND_TEST_TIER__ = tier.id; // Hand the tier id to the next case (sequential narrative within the suite).
  }); // End of case.

  // Case: attendee books/pays through the seam; decline keeps pending; my list shows it.
  it('attendee books, declines safely, pays, and lists the ticket', async () => {
    await api.signup({ name: 'Adaeze Obi', email: 'frontend-ada@test.dev', password: 'password123', role: 'attendee' }); // Attendee session replaces organizer...
    const booking = await api.createBooking({ tierId: globalThis.__FRONTEND_TEST_TIER__, quantity: 2 }); // ...books 2 (real API pricing/state)...
    assert.equal(booking.status, 'pending'); // ...pending hold...
    assert.equal(booking.amountCents, 1000000); // ...2 × ₦5,000 server-priced.
    await rejectsWithCode(api.pay(booking.reference, 'tok_declined'), 'PAYMENT_DECLINED'); // Declined mock token -> the page-facing code...
    assert.equal((await api.getBooking(booking.reference)).status, 'pending'); // ...booking still pending (retry path).
    const paid = await api.pay(booking.reference, 'tok_success'); // Valid token...
    assert.equal(paid.status, 'paid'); // ...paid.
    const mine = await api.listMyBookings(); // My Tickets feed...
    assert.ok(mine.bookings.some((candidate) => candidate.reference === booking.reference && candidate.status === 'paid')); // ...contains the paid ticket.
    const events = await api.listEvents({ city: 'lagos' }); // Public search through the seam...
    assert.ok(events.events.some((event) => event.id === booking.eventId)); // ...finds the event (sold now 2 of 10).
  }); // End of case.

  // Case: logout drops the session; protected calls then 401.
  it('logout clears the session and protected calls fail UNAUTHENTICATED', async () => {
    api.logout(); // Forget token+profile...
    assert.equal(getToken(), null); // ...storage empty...
    await rejectsWithCode(api.listMyBookings(), 'UNAUTHENTICATED'); // ...and the API refuses (no credential presented).
  }); // End of case.
}); // End of frontend api suite.
