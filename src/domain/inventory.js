// VibeGate domain core (Build 1) — runs entirely in memory, in the terminal.
//
// Events, ticket tiers, bookings and waitlists, with the capacity rule:
// a booking either takes all of its seats or nothing changes at all.
//
// Money is always whole cents (kobo). ₦5,000.00 is stored as 500000, never
// 5000.0, because decimals cannot be trusted for money (0.1 + 0.2 !== 0.3).
//
// This module is pure rules: no I/O, no HTTP, no server. Later builds put
// services/repositories in front of these same rules; they must not copy
// them. (Build 2 extracts the validators below into validation.js when
// search/sort need to share them — see docs/ai-log.md.)

import { DomainError } from './errors.js';
import { newId, newReference } from './ids.js';
import { Queue } from './waitlistQueue.js';

/** Most tickets one booking may take. A deliberate anti-hoarding rule. */
export const MAX_TICKETS_PER_BOOKING = 10;

// Booking states that are holding seats right now. A cancelled booking has
// released its seats, so cancelling it again must fail instead of handing
// the same seats back twice.
const HOLDS_SEATS = new Set(['pending', 'paid']);

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

/**
 * The whole Build 1 world in one object.
 * - events / tiers / bookings: id -> record (primary storage)
 * - bookingsByReference: reference -> booking (the O(1) lookup index;
 *   this Map is the entire point of scripts/benchmark-lookup.js)
 * - waitlists: tierId -> Queue of { userId, quantity, joinedAt }
 */
export function createStore() {
  return {
    events: new Map(),
    tiers: new Map(),
    bookings: new Map(),
    bookingsByReference: new Map(),
    waitlists: new Map(),
  };
}

// ---------------------------------------------------------------------------
// Validation helpers (private for now; shared via validation.js from Build 2)
// Every failed check throws DomainError('VALIDATION', ...) and — crucially —
// runs *before* any mutation, so a rejected call changes nothing.
// ---------------------------------------------------------------------------

function requireText(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', `${field} is required`, { field });
  }
  return value.trim();
}

function requireWholeNumber(value, field, { min = 0 } = {}) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new DomainError(
      'VALIDATION',
      `${field} must be a whole number of at least ${min}`,
      { field, value },
    );
  }
  return value;
}

function requireDate(value, field = 'startsAt') {
  // Accept ISO strings (the API shape) and Date objects (tests/scripts).
  const date = value instanceof Date ? value : new Date(value);
  const isDateInput = typeof value === 'string' || value instanceof Date;
  if (!isDateInput || Number.isNaN(date.getTime())) {
    throw new DomainError('VALIDATION', `${field} must be a real date`, { field, value });
  }
  return date.toISOString();
}

function requireQuantity(quantity) {
  if (
    typeof quantity !== 'number'
    || !Number.isInteger(quantity)
    || quantity < 1
    || quantity > MAX_TICKETS_PER_BOOKING
  ) {
    throw new DomainError(
      'VALIDATION',
      `Quantity must be a whole number between 1 and ${MAX_TICKETS_PER_BOOKING}`,
      { field: 'quantity', value: quantity },
    );
  }
  return quantity;
}

// ---------------------------------------------------------------------------
// Lookup helpers
// ---------------------------------------------------------------------------

function getEvent(store, eventId) {
  const event = store.events.get(eventId);
  if (!event) throw new DomainError('NOT_FOUND', 'Event not found', { eventId });
  return event;
}

function getTier(store, tierId) {
  const tier = store.tiers.get(tierId);
  if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found', { tierId });
  return tier;
}

/** Seats still available on a tier. O(1). */
export function seatsLeft(tier) {
  return tier.capacity - tier.sold;
}

// ---------------------------------------------------------------------------
// Events and tiers
// ---------------------------------------------------------------------------

/**
 * Create a draft event. Drafts are not public until published (Build 2+).
 * `venue` is kept optional today (Build 2's criteria only reject a missing
 * title/city or a bad date) — see the AI log note on this choice.
 */
export function createEvent(store, { title, city, venue = '', startsAt, organizerId } = {}) {
  const event = {
    id: newId(),
    organizerId: organizerId === undefined ? undefined : String(organizerId),
    title: requireText(title, 'Title'),
    city: requireText(city, 'City'),
    venue: venue === null || venue === undefined ? '' : String(venue).trim(),
    startsAt: requireDate(startsAt),
    status: 'draft',
    tierIds: [],
  };
  // Only mutate the store once every field has validated (above did not throw).
  store.events.set(event.id, event);
  return event;
}

/** Add a ticket tier ("General", "VIP", ...) to an existing event. */
export function addTier(store, eventId, { name, priceCents, capacity } = {}) {
  const event = getEvent(store, eventId);
  const tier = {
    id: newId(),
    eventId: event.id,
    name: requireText(name, 'Tier name'),
    priceCents: requireWholeNumber(priceCents, 'priceCents', { min: 0 }),
    capacity: requireWholeNumber(capacity, 'capacity', { min: 1 }),
    sold: 0,
  };
  store.tiers.set(tier.id, tier);
  store.waitlists.set(tier.id, new Queue());
  event.tierIds.push(tier.id);
  return tier;
}

// ---------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------

/**
 * Book 1–10 tickets from one tier.
 *
 * Atomicity rule (Build 1): check first, mutate second. If the seats are
 * not there we throw SOLD_OUT *before* touching `sold`, so a failed booking
 * changes nothing. (Build 5 revisits this: in-memory check-then-write can
 * oversell under concurrency, and the fix moves the check into one atomic
 * SQL UPDATE. The rules here stay the same; only the mechanism changes.)
 */
export function bookTickets(store, tierId, userId, quantity) {
  const tier = getTier(store, tierId);
  const attendeeId = requireText(userId, 'User id');
  requireQuantity(quantity);
  if (seatsLeft(tier) < quantity) {
    throw new DomainError(
      'SOLD_OUT',
      `Only ${seatsLeft(tier)} ticket(s) left in ${tier.name}`,
      { tierId: tier.id, quantity, seatsLeft: seatsLeft(tier) },
    );
  }

  // Re-roll the (rare) reference collision instead of ever overwriting one.
  let reference = newReference();
  while (store.bookingsByReference.has(reference)) {
    reference = newReference();
  }

  tier.sold += quantity;
  const booking = {
    id: newId(),
    reference,
    userId: attendeeId,
    tierId: tier.id,
    quantity,
    amountCents: tier.priceCents * quantity,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  store.bookings.set(booking.id, booking);
  store.bookingsByReference.set(reference, booking);
  return booking;
}

/**
 * Find a booking by its reference code in O(1) — one Map.get, no scan.
 * Returns undefined for an unknown/non-string reference.
 */
export function findBookingByReference(store, reference) {
  if (typeof reference !== 'string') return undefined;
  return store.bookingsByReference.get(reference);
}

/**
 * Cancel a booking and release its seats exactly once.
 * Cancelling an already-cancelled (or otherwise non-holding) booking is
 * INVALID_STATE, so seats can never be handed back twice.
 */
export function cancelBooking(store, reference) {
  const booking = findBookingByReference(store, reference);
  if (!booking) {
    throw new DomainError('NOT_FOUND', 'Booking not found', { reference });
  }
  if (!HOLDS_SEATS.has(booking.status)) {
    throw new DomainError(
      'INVALID_STATE',
      `A ${booking.status} booking cannot be cancelled`,
      { reference: booking.reference, status: booking.status },
    );
  }
  const tier = getTier(store, booking.tierId);
  tier.sold = Math.max(0, tier.sold - booking.quantity);
  booking.status = 'cancelled';
  return booking;
}

// ---------------------------------------------------------------------------
// Waitlist
// ---------------------------------------------------------------------------

/**
 * Join the waitlist for a tier that cannot currently fit `quantity` seats.
 * You may only queue when the seats are not there to book — otherwise book
 * them. Returns the 1-based position at the back of the line.
 */
export function joinWaitlist(store, tierId, userId, quantity = 1) {
  const tier = getTier(store, tierId);
  const attendeeId = requireText(userId, 'User id');
  requireQuantity(quantity);
  if (seatsLeft(tier) >= quantity) {
    throw new DomainError(
      'NOT_SOLD_OUT',
      `${tier.name} still has ${seatsLeft(tier)} seat(s) — book those instead of waiting`,
      { tierId: tier.id, seatsLeft: seatsLeft(tier) },
    );
  }
  const queue = store.waitlists.get(tier.id);
  queue.enqueue({ userId: attendeeId, quantity, joinedAt: new Date().toISOString() });
  return { tierId: tier.id, userId: attendeeId, quantity, position: queue.size };
}

/**
 * Offer freed seats to the head of the waitlist — strictly first-in-first-out:
 * only the person at the front is considered, and only if their whole
 * request fits. Returns (and removes) that entry, or undefined when nobody
 * at the front can be served yet.
 */
export function offerNextOnWaitlist(store, tierId) {
  const tier = getTier(store, tierId);
  const queue = store.waitlists.get(tier.id);
  const head = queue.peek();
  if (!head || seatsLeft(tier) < head.quantity) return undefined;
  return queue.dequeue();
}
