// Build 1: domain core rules (inventory.js).
// Covers the Build 1 done-when story plus the edge cases the definition of
// done demands: a failed booking changes nothing, and seats are released
// exactly once. Build 2 grows this file's sibling suites (search/sort).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DomainError } from '../src/domain/errors.js';
import {
  addTier,
  bookTickets,
  cancelBooking,
  createEvent,
  createStore,
  findBookingByReference,
  joinWaitlist,
  offerNextOnWaitlist,
  seatsLeft,
} from '../src/domain/inventory.js';
import { newId, newReference } from '../src/domain/ids.js';

function assertCode(fn, code) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof DomainError, `expected DomainError, got ${err}`);
    assert.equal(err.code, code);
    return true;
  });
}

function showWithTier(capacity = 3, priceCents = 500000) {
  const store = createStore();
  const event = createEvent(store, {
    title: 'Afrobeats on the Waterfront',
    city: 'Lagos',
    venue: 'Landmark Centre',
    startsAt: '2026-12-05T17:00:00Z',
    organizerId: 'org-chiamaka',
  });
  const tier = addTier(store, event.id, { name: 'Regular', priceCents, capacity });
  return { store, event, tier };
}

describe('ids', () => {
  it('newId returns distinct ids and newReference is readable-safe', () => {
    assert.notEqual(newId(), newId());
    const ref = newReference();
    assert.equal(ref.length, 8);
    assert.match(ref, /^[A-HJ-NP-Z2-9]+$/); // no 0/O, no 1/I
    assert.throws(() => newReference(2), RangeError);
  });
});

describe('createEvent / addTier', () => {
  it('creates a draft event with a new id', () => {
    const { event } = showWithTier();
    assert.equal(event.status, 'draft');
    assert.ok(event.id);
    assert.equal(event.title, 'Afrobeats on the Waterfront');
  });

  it('rejects a missing title/city or a non-real date with VALIDATION, saving nothing', () => {
    const store = createStore();
    assertCode(() => createEvent(store, { city: 'Lagos', startsAt: '2026-12-05' }), 'VALIDATION');
    assertCode(() => createEvent(store, { title: 'X', startsAt: '2026-12-05' }), 'VALIDATION');
    assertCode(() => createEvent(store, { title: 'X', city: 'Lagos', startsAt: 'not-a-date' }), 'VALIDATION');
    assert.equal(store.events.size, 0);
  });

  it('adds a tier with 0 sold and preserves whole-cent pricing', () => {
    const { tier } = showWithTier(100, 500000);
    assert.equal(tier.sold, 0);
    assert.equal(seatsLeft(tier), 100);
    assert.equal(tier.priceCents, 500000);
  });

  it('rejects fractional/negative price or capacity < 1, and unknown events', () => {
    const { store, event } = showWithTier();
    assertCode(() => addTier(store, event.id, { name: 'X', priceCents: 10.5, capacity: 1 }), 'VALIDATION');
    assertCode(() => addTier(store, event.id, { name: 'X', priceCents: -1, capacity: 1 }), 'VALIDATION');
    assertCode(() => addTier(store, event.id, { name: 'X', priceCents: 100, capacity: 0 }), 'VALIDATION');
    assertCode(() => addTier(store, 'no-such-event', { name: 'X', priceCents: 100, capacity: 1 }), 'NOT_FOUND');
  });
});

describe('bookTickets — the capacity rule', () => {
  it('books whole seats, prices in cents, and leaves the remainder', () => {
    const { store, tier } = showWithTier(3);
    const booking = bookTickets(store, tier.id, 'tunde', 2);
    assert.equal(booking.status, 'pending');
    assert.equal(booking.amountCents, 1000000); // 2 × ₦5,000.00
    assert.equal(seatsLeft(tier), 1);
    assert.match(booking.reference, /^[A-HJ-NP-Z2-9]{8}$/);
  });

  it('sells out, then refuses SOLD_OUT and changes nothing', () => {
    const { store, tier } = showWithTier(3);
    bookTickets(store, tier.id, 'tunde', 2);
    bookTickets(store, tier.id, 'ngozi', 1);
    assert.equal(seatsLeft(tier), 0);
    const soldBefore = tier.sold;
    const bookingsBefore = store.bookings.size;
    assertCode(() => bookTickets(store, tier.id, 'ibrahim', 1), 'SOLD_OUT');
    assert.equal(tier.sold, soldBefore);
    assert.equal(store.bookings.size, bookingsBefore);
  });

  it('rejects quantity 0, negative, fractional or > 10 with VALIDATION', () => {
    const { store, tier } = showWithTier(50);
    for (const q of [0, -1, 1.5, 11, '2']) {
      assertCode(() => bookTickets(store, tier.id, 'tunde', q), 'VALIDATION');
    }
    assert.equal(tier.sold, 0);
  });

  it('rejects an unknown tier with NOT_FOUND', () => {
    const { store } = showWithTier();
    assertCode(() => bookTickets(store, 'no-such-tier', 'tunde', 1), 'NOT_FOUND');
  });

  it('finds a booking by reference (and only by reference)', () => {
    const { store, tier } = showWithTier();
    const booking = bookTickets(store, tier.id, 'tunde', 1);
    assert.equal(findBookingByReference(store, booking.reference), booking);
    assert.equal(findBookingByReference(store, 'ZZZZZZZZ'), undefined);
    assert.equal(findBookingByReference(store, undefined), undefined);
  });
});

describe('cancelBooking + waitlist', () => {
  it('cancelling releases the seats exactly once; a second cancel is refused', () => {
    const { store, tier } = showWithTier(3);
    const booking = bookTickets(store, tier.id, 'tunde', 2);
    cancelBooking(store, booking.reference);
    assert.equal(booking.status, 'cancelled');
    assert.equal(seatsLeft(tier), 3);
    assertCode(() => cancelBooking(store, booking.reference), 'INVALID_STATE');
    assert.equal(seatsLeft(tier), 3); // not released twice
  });

  it('cancelling an unknown reference is NOT_FOUND', () => {
    const { store } = showWithTier();
    assertCode(() => cancelBooking(store, 'ZZZZZZZZ'), 'NOT_FOUND');
  });

  it('queues people in order only when the tier cannot fit them', () => {
    const { store, tier } = showWithTier(1);
    // Seats are still there — waitlisting is the wrong tool.
    assertCode(() => joinWaitlist(store, tier.id, 'efua', 1), 'NOT_SOLD_OUT');
    bookTickets(store, tier.id, 'tunde', 1);
    assert.equal(joinWaitlist(store, tier.id, 'efua', 1).position, 1);
    assert.equal(joinWaitlist(store, tier.id, 'segun', 1).position, 2);
  });

  it('names the first person in line when a seat frees up', () => {
    const { store, tier } = showWithTier(2);
    const booking = bookTickets(store, tier.id, 'tunde', 2);
    joinWaitlist(store, tier.id, 'efua', 1);
    joinWaitlist(store, tier.id, 'segun', 1);
    // Nobody can be offered a seat while sold out.
    assert.equal(offerNextOnWaitlist(store, tier.id), undefined);
    cancelBooking(store, booking.reference);
    const next = offerNextOnWaitlist(store, tier.id);
    assert.equal(next.userId, 'efua'); // first in, first offered — not Segun
    // Segun is now at the head.
    assert.equal(offerNextOnWaitlist(store, tier.id).userId, 'segun');
    assert.equal(offerNextOnWaitlist(store, tier.id), undefined);
  });
});
