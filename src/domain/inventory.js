// =============================================================================
// VibeGate · src/domain/inventory.js · Build 1 — the domain core
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see errors.js header).
//
// This file's job: the booking RULES, running entirely in memory.
// - Events, ticket tiers, bookings and waitlists (the data shapes below).
// - The capacity rule: a booking takes ALL its seats or NOTHING changes.
// - Money is always WHOLE CENTS (kobo): ₦5,000.00 is stored as 500000,
//   never 5000.0, because decimals cannot be trusted for money
//   (0.1 + 0.2 !== 0.3 in floating point).
// This module is pure rules: no I/O, no HTTP, no server. Later builds put
// services/repositories in front of these same rules; they must not copy
// them. (Build 2 extracts the private validators below into validation.js
// when search/sort need to share them — see docs/ai-log.md.)
// =============================================================================

// DomainError — the one error type every rule below throws on failure.
import { DomainError } from './errors.js';

// newId / newReference — crypto-backed id and booking-reference minting.
import { newId, newReference } from './ids.js';

// Queue — the linked-list FIFO used for each tier's waitlist.
import { Queue } from './waitlistQueue.js';

// The most tickets one booking may take. A deliberate anti-hoarding rule:
// nobody can lock up a whole section in a single booking (also S06's cap).
export const MAX_TICKETS_PER_BOOKING = 10;

// Booking states that are HOLDING seats right now. 'pending' (booked, not
// yet paid) and 'paid' both hold seats; 'cancelled' has released them, so
// cancelling it again must FAIL instead of handing the seats back twice.
const HOLDS_SEATS = new Set(['pending', 'paid']);

// -----------------------------------------------------------------------------
// The store — the whole Build 1 world in one object.
//   events             Map: eventId    -> event record   (primary storage)
//   tiers              Map: tierId     -> tier record    (primary storage)
//   bookings           Map: bookingId  -> booking record (primary storage)
//   bookingsByReference Map: reference -> booking        (the O(1) index;
//                        this Map is the entire point of the benchmark)
//   waitlists          Map: tierId     -> Queue of { userId, quantity, joinedAt }
// -----------------------------------------------------------------------------
// createStore(): start an empty world. Every test/demo starts here so no
// state ever leaks between runs.
export function createStore() {
  return { // Return a fresh object literal — five empty Maps, nothing shared between stores.
    events: new Map(), // eventId -> event: primary storage for events.
    tiers: new Map(), // tierId -> tier: primary storage for ticket tiers.
    bookings: new Map(), // bookingId -> booking: primary storage for bookings.
    bookingsByReference: new Map(), // reference -> booking: the O(1) lookup index (hash map = average O(1) get).
    waitlists: new Map(), // tierId -> Queue: one FIFO line per tier (created when the tier is added).
  }; // End of the store shape.
} // End of createStore().

// -----------------------------------------------------------------------------
// Validation helpers (private for now; shared via validation.js from Build 2).
// Every failed check throws DomainError('VALIDATION', ...) and — crucially —
// runs BEFORE any mutation, so a rejected call changes nothing. "Validate
// everything, then mutate" is the pattern every public function follows.
// -----------------------------------------------------------------------------

// requireText(value, field): the value must be a non-blank string.
// Returns the TRIMMED string (what we store); throws VALIDATION otherwise.
function requireText(value, field) {
  if (typeof value !== 'string' || value.trim() === '') { // "Required text" fails when it is not a string at all, or is empty/whitespace-only.
    throw new DomainError('VALIDATION', `${field} is required`, { field }); // DomainError: stable code + human message + which field failed.
  } // End of the failure branch — past it, `value` is a usable string.
  return value.trim(); // Store what the user meant, not their stray spaces (" Lagos " -> "Lagos").
} // End of requireText().

// requireWholeNumber(value, field, { min }): the value must be an integer >= min.
// Used for money (priceCents, min 0) and capacity (min 1). Fractional or
// negative money is exactly the bug whole-cents storage exists to prevent.
function requireWholeNumber(value, field, { min = 0 } = {}) { // Options object so callers pass { min: 1 }; the whole options arg defaults to {} so `{}`/omitted both work.
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) { // Reject non-numbers (e.g. "500"), fractions (10.5), and anything below the minimum — three ways to be wrong, one error.
    throw new DomainError( // Throw the domain error — the caller turns `code` into a response; nothing has been mutated yet.
      'VALIDATION', // Code: the input itself is unacceptable (says nothing about state).
      `${field} must be a whole number of at least ${min}`, // Human message naming the field and its floor.
      { field, value }, // Details: echo the offending field and value for debugging/tests.
    ); // End of throw.
  } // End of failure branch — past it, `value` is a valid whole number.
  return value; // Hand back the validated number unchanged.
} // End of requireWholeNumber().

// requireDate(value, field): the value must be a real date; returns ISO text.
// Accepts ISO strings (the API shape) and Date objects (tests/scripts).
// Why ISO on the way out: one canonical, sortable, comparable format.
function requireDate(value, field = 'startsAt') { // Default field name matches the event property this validates.
  const date = value instanceof Date ? value : new Date(value); // Normalise: keep Date objects as-is, parse everything else (strings) into a Date.
  const isDateInput = typeof value === 'string' || value instanceof Date; // Only strings/Dates are even CANDIDATES — numbers/null/objects are rejected outright below.
  if (!isDateInput || Number.isNaN(date.getTime())) { // Wrong type, OR a string like "not-a-date" that parsed to an Invalid Date (NaN time).
    throw new DomainError('VALIDATION', `${field} must be a real date`, { field, value }); // Same VALIDATION contract as every other helper.
  } // End of failure branch — past it, `date` is a real moment in time.
  return date.toISOString(); // Canonical form: "2026-12-05T17:00:00.000Z" — comparable with plain string / Date.parse everywhere.
} // End of requireDate().

// requireQuantity(quantity): a booking quantity must be a whole 1..10.
// This is S06's rule, enforced here so the API later inherits it for free.
function requireQuantity(quantity) {
  if ( // One combined condition: quantity is wrong if ANY of these hold...
    typeof quantity !== 'number' // ...it is not a number at all (e.g. the string "2" from a form field)...
    || !Number.isInteger(quantity) // ...it is fractional (1.5 tickets do not exist)...
    || quantity < 1 // ...it is zero or negative (booking nothing is not a booking)...
    || quantity > MAX_TICKETS_PER_BOOKING // ...or it exceeds the anti-hoarding cap of 10.
  ) { // End of the combined condition — enter only when quantity is invalid.
    throw new DomainError( // Reject as VALIDATION, before any seat arithmetic happens.
      'VALIDATION', // Code: input unacceptable.
      `Quantity must be a whole number between 1 and ${MAX_TICKETS_PER_BOOKING}`, // Message states the exact allowed range.
      { field: 'quantity', value: quantity }, // Details echo the rejected quantity.
    ); // End of throw.
  } // End of failure branch — past it, quantity is a whole 1..10.
  return quantity; // Hand back the validated quantity.
} // End of requireQuantity().

// -----------------------------------------------------------------------------
// Lookup helpers — the ONLY places "not found" is decided (NOT_FOUND).
// -----------------------------------------------------------------------------

// getEvent(store, eventId): fetch an event or throw NOT_FOUND.
// Private: outsiders use the public functions; this keeps the error consistent.
function getEvent(store, eventId) {
  const event = store.events.get(eventId); // One Map.get — O(1), the same index trick as bookings.
  if (!event) throw new DomainError('NOT_FOUND', 'Event not found', { eventId }); // Missing id is not "bad input" (VALIDATION) — the input was fine, the record does not exist (NOT_FOUND).
  return event; // The event record (live reference — callers mutate it deliberately, e.g. status/tierIds).
} // End of getEvent().

// getTier(store, tierId): fetch a tier or throw NOT_FOUND. Same pattern as getEvent.
function getTier(store, tierId) {
  const tier = store.tiers.get(tierId); // One Map.get — O(1).
  if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found', { tierId }); // Unknown tier → NOT_FOUND (not SOLD_OUT: there is no tier to be sold out of).
  return tier; // The tier record (live reference — bookTickets/cancel adjust its `sold`).
} // End of getTier().

// seatsLeft(tier): seats still available on a tier = capacity − sold. O(1).
export function seatsLeft(tier) {
  return tier.capacity - tier.sold; // The single definition of "available" — booking, waitlist and search all share it.
} // End of seatsLeft().

// -----------------------------------------------------------------------------
// Events and tiers
// -----------------------------------------------------------------------------

// createEvent(store, {...}): create a DRAFT event and save it.
// Draft = not public until published (Build 2+ adds publish). `venue` is
// optional today: Build 2's criteria only reject a missing title/city or a
// bad date (choice recorded in docs/ai-log.md). Every field is validated
// BEFORE the store is touched, so a rejected event saves nothing.
export function createEvent(store, { title, city, venue = '', startsAt, organizerId } = {}) { // Destructured input object; `= {}` means createEvent(store) fails as VALIDATION on title, not as a TypeError crash.
  const event = { // Build the record field by field — each line validates as it goes, and any throw aborts before the store write below.
    id: newId(), // Fresh crypto UUID — the event's primary key everywhere (tiers point back via eventId).
    organizerId: organizerId === undefined ? undefined : String(organizerId), // Owner id kept as a string when supplied (Build 7's ownership checks need it); undefined in the terminal demo.
    title: requireText(title, 'Title'), // Required: a titleless event cannot be found or sold (VALIDATION if blank/missing).
    city: requireText(city, 'City'), // Required: city is a primary search/filter key (VALIDATION if blank/missing).
    venue: venue === null || venue === undefined ? '' : String(venue).trim(), // Optional venue: null/undefined becomes '', anything else is stringified and trimmed.
    startsAt: requireDate(startsAt), // Required real date, stored as canonical ISO (VALIDATION if not a real date).
    status: 'draft', // New events always start as drafts — publishing is a separate, deliberate act (Build 2).
    tierIds: [], // Starts with no tiers; addTier appends here so listing an event's tiers is direct.
  }; // End of the event record.
  store.events.set(event.id, event); // Only NOW mutate the store — every field above validated successfully.
  return event; // Hand back the saved record (with its new id) to the caller.
} // End of createEvent().

// addTier(store, eventId, {...}): add a ticket tier ("General", "VIP"...)
// to an existing event. The tier starts with sold = 0 and gets its own
// empty waitlist queue. Price is whole cents; capacity is whole seats.
export function addTier(store, eventId, { name, priceCents, capacity } = {}) { // Destructured input; `= {}` keeps a missing body a VALIDATION, not a crash.
  const event = getEvent(store, eventId); // The parent must exist first (NOT_FOUND otherwise) — tiers never point at nothing.
  const tier = { // Build the tier record, validating each field as we go (any throw aborts before store writes).
    id: newId(), // Fresh UUID — bookings and waitlists reference the tier by this id.
    eventId: event.id, // Back-pointer to the owning event (the event also lists tierIds — both directions, deliberately).
    name: requireText(name, 'Tier name'), // A tier needs a display name ("General") — blank is VALIDATION.
    priceCents: requireWholeNumber(priceCents, 'priceCents', { min: 0 }), // Money in WHOLE cents; free tiers (0) are allowed, fractions/negatives are not.
    capacity: requireWholeNumber(capacity, 'capacity', { min: 1 }), // A tier that holds nobody is a mistake, not a tier: capacity >= 1.
    sold: 0, // Nobody has bought yet — the counter every booking/cancel adjusts.
  }; // End of the tier record.
  store.tiers.set(tier.id, tier); // Save the tier in primary storage.
  store.waitlists.set(tier.id, new Queue()); // Every tier gets its own empty FIFO waitlist line from birth.
  event.tierIds.push(tier.id); // Register the tier on its event so the event's tier list stays complete.
  return tier; // Hand back the saved tier (id, priceCents, capacity, sold: 0).
} // End of addTier().

// -----------------------------------------------------------------------------
// Bookings — the capacity rule lives here.
// -----------------------------------------------------------------------------
// bookTickets(store, tierId, userId, quantity): book 1–10 tickets from a tier.
//
// Atomicity rule (Build 1): CHECK first, MUTATE second. If the seats are
// not there we throw SOLD_OUT *before* touching `sold`, so a failed
// booking changes nothing. (Build 5 revisits this: in-memory
// check-then-write can oversell under real concurrency, and the fix
// moves the check into one atomic SQL UPDATE. The RULES stay the same;
// only the mechanism changes.)
export function bookTickets(store, tierId, userId, quantity) {
  const tier = getTier(store, tierId); // The tier must exist (NOT_FOUND) — before any quantity/seat logic.
  const attendeeId = requireText(userId, 'User id'); // A booking always has an owner; blank owner is VALIDATION. (Trimmed copy is what we store.)
  requireQuantity(quantity); // Quantity must be a whole 1..10 (VALIDATION) — checked before seats, so "11 tickets" is a validation error even on a full tier.
  if (seatsLeft(tier) < quantity) { // The capacity rule: fewer seats left than requested → the whole booking is refused...
    throw new DomainError( // ...with SOLD_OUT — and CRITICALLY before `tier.sold += quantity` below, so nothing changes.
      'SOLD_OUT', // Code: the request clashes with current state (later mapped to HTTP 409).
      `Only ${seatsLeft(tier)} ticket(s) left in ${tier.name}`, // Human message tells the attendee exactly what IS available — calling seatsLeft again is safe (still unmutated).
      { tierId: tier.id, quantity, seatsLeft: seatsLeft(tier) }, // Details: tier, ask, and availability — enough for the UI to say "only 1 left".
    ); // End of throw.
  } // End of the capacity check — past it, the seats provably exist.

  let reference = newReference(); // Mint a candidate reference (8 readable symbols, crypto-random).
  while (store.bookingsByReference.has(reference)) { // Collision check against the index: a reference must NEVER be reused...
    reference = newReference(); // ...so re-roll until fresh (at 32^8 possibilities this loop effectively never spins twice).
  } // End of uniqueness loop — `reference` is now guaranteed unused in this store.

  tier.sold += quantity; // Take the seats — the ONLY mutation of availability, done once, after all checks passed.
  const booking = { // Build the booking record...
    id: newId(), // ...its primary key (UUID, distinct from the human reference)...
    reference, // ...the readable code attendees quote (indexed below for O(1) lookup)...
    userId: attendeeId, // ...who owns it (Build 7's "only my bookings" rule hangs off this)...
    tierId: tier.id, // ...which tier it draws seats from...
    quantity, // ...how many seats it holds (1..10, validated above)...
    amountCents: tier.priceCents * quantity, // ...what it costs: whole cents × whole tickets = whole cents, no decimals anywhere.
    status: 'pending', // ...starts unpaid; payment (Build 4) is what moves it to 'paid'.
    createdAt: new Date().toISOString(), // ...when it was made (ISO) — Build 8's expiry job ages bookings from this timestamp.
  }; // End of the booking record.
  store.bookings.set(booking.id, booking); // Primary storage, by id.
  store.bookingsByReference.set(reference, booking); // Secondary index, by reference — the O(1) door-lookup path.
  return booking; // Hand back the confirmed (pending) booking, reference included.
} // End of bookTickets().

// findBookingByReference(store, reference): the O(1) lookup.
// One Map.get — no scan, whatever the store size. Unknown or non-string
// references return undefined (this is a lookup, not a command: "not
// found" here is data, and callers like cancelBooking decide to throw).
export function findBookingByReference(store, reference) {
  if (typeof reference !== 'string') return undefined; // Garbage in → undefined (never a throw, never a scan).
  return store.bookingsByReference.get(reference); // Average O(1): hash the string, jump to its slot, done.
} // End of findBookingByReference().

// cancelBooking(store, reference): cancel a booking, releasing its seats
// EXACTLY ONCE. A second cancel of the same booking is INVALID_STATE —
// this guard is what stops the same seats being handed back twice.
export function cancelBooking(store, reference) {
  const booking = findBookingByReference(store, reference); // Resolve via the O(1) index (undefined if unknown).
  if (!booking) { // No such booking → we cannot cancel what does not exist.
    throw new DomainError('NOT_FOUND', 'Booking not found', { reference }); // NOT_FOUND (the reference was well-formed; the record is absent).
  } // End of the missing-booking branch.
  if (!HOLDS_SEATS.has(booking.status)) { // Already cancelled (or refunded/checked-in later): it holds no seats now...
    throw new DomainError( // ...so cancelling again must refuse BEFORE any seat arithmetic...
      'INVALID_STATE', // Code: the request clashes with the booking's current state (later HTTP 409).
      `A ${booking.status} booking cannot be cancelled`, // Message names the offending state.
      { reference: booking.reference, status: booking.status }, // Details pin down which booking and state.
    ); // End of throw.
  } // End of the guard — past it, this booking genuinely still holds its seats.
  const tier = getTier(store, booking.tierId); // The tier whose `sold` counter must give the seats back.
  tier.sold = Math.max(0, tier.sold - booking.quantity); // Release exactly this booking's seats — Math.max(0, ...) is a belt-and-braces floor so `sold` can never go negative even if data was hand-edited.
  booking.status = 'cancelled'; // Flip the state LAST, after seats are released — from here on, HOLDS_SEATS refuses any second cancel.
  return booking; // Hand back the cancelled booking (status now 'cancelled').
} // End of cancelBooking().

// -----------------------------------------------------------------------------
// Waitlist — strictly first-in-first-out.
// -----------------------------------------------------------------------------

// joinWaitlist(store, tierId, userId, quantity = 1): join a tier's line.
// Only allowed when the tier CANNOT currently fit `quantity` seats — if the
// seats are there to book, queueing is the wrong tool (NOT_SOLD_OUT).
// Returns the 1-based position at the back of the line.
export function joinWaitlist(store, tierId, userId, quantity = 1) { // quantity defaults to 1: most people wait for a single seat.
  const tier = getTier(store, tierId); // The tier must exist (NOT_FOUND) before lines/Seats are discussed.
  const attendeeId = requireText(userId, 'User id'); // A place in line belongs to somebody — blank owner is VALIDATION.
  requireQuantity(quantity); // Same 1..10 rule as booking (VALIDATION) — you cannot queue for 11 seats either.
  if (seatsLeft(tier) >= quantity) { // Seats CAN fit this request right now...
    throw new DomainError( // ...so queueing is refused: book the seats instead of blocking the line.
      'NOT_SOLD_OUT', // Code: the premise of the waitlist (sold out) is false.
      `${tier.name} still has ${seatsLeft(tier)} seat(s) — book those instead of waiting`, // Message points at the right action: book.
      { tierId: tier.id, seatsLeft: seatsLeft(tier) }, // Details: tier + current availability.
    ); // End of throw.
  } // End of the premise check — past it, the line is genuinely needed.
  const queue = store.waitlists.get(tier.id); // Fetch this tier's FIFO queue (created by addTier — always present for a real tier).
  queue.enqueue({ userId: attendeeId, quantity, joinedAt: new Date().toISOString() }); // Join the BACK of the line, stamped with who/how-many/when.
  return { tierId: tier.id, userId: attendeeId, quantity, position: queue.size }; // Position = queue size AFTER enqueue (1-based: first in line is position 1).
} // End of joinWaitlist().

// offerNextOnWaitlist(store, tierId): offer freed seats to the HEAD of the
// line — strictly first-in-first-out: only the person at the front is
// considered, and only if their WHOLE request fits. Returns (and removes
// from the queue) that entry, or undefined when the front entry cannot be
// served yet (nobody behind them jumps the queue — fairness is the rule).
export function offerNextOnWaitlist(store, tierId) {
  const tier = getTier(store, tierId); // The tier must exist (NOT_FOUND) — offers are per-tier.
  const queue = store.waitlists.get(tier.id); // This tier's line.
  const head = queue.peek(); // LOOK at the front without removing (peek is O(1)) — removing now could strand them if seats don't fit.
  if (!head || seatsLeft(tier) < head.quantity) return undefined; // Empty line, or the front person's whole request doesn't fit yet → offer nobody (strict FIFO).
  return queue.dequeue(); // Serve the front entry: remove-and-return (O(1)) — they leave the line holding the offered seats.
} // End of offerNextOnWaitlist().
