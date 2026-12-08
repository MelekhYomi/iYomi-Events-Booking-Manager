// =============================================================================
// VibeGate · src/domain/validation.js · Build 2 (extracted from inventory.js)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see errors.js header).
//
// This file's job: the shared INPUT rules. Build 1 kept these helpers private
// inside inventory.js; Build 2 extracts them here — unchanged in behaviour —
// because event creation, tiers, bookings AND (from Build 4) the API services
// must all enforce exactly the same rules. One home for the rules means one
// place to fix them. Every helper either returns a clean value or throws
// DomainError('VALIDATION'|'SOLD_OUT', ...) and NEVER mutates anything.
// =============================================================================

// DomainError — the one error type every helper below throws on failure.
import { DomainError } from './errors.js';

// The most tickets one booking may take. A deliberate anti-hoarding rule:
// nobody can lock up a whole section in a single booking (also S06's cap).
// Exported so inventory.js, services and tests all read the SAME cap.
export const MAX_TICKETS_PER_BOOKING = 10;

// requireText(value, field): the value must be a non-blank string.
// Returns the TRIMMED string (what callers store); throws VALIDATION otherwise.
export function requireText(value, field) { // `field` names the input in the error message (e.g. 'Title').
  if (typeof value !== 'string' || value.trim() === '') { // Fails when it is not a string at all, or is empty/whitespace-only.
    throw new DomainError('VALIDATION', `${field} is required`, { field }); // Stable code + human message + which field failed.
  } // End of the failure branch — past it, `value` is a usable string.
  return value.trim(); // Strip stray spaces: store what the user meant (" Lagos " -> "Lagos").
} // End of requireText().

// requireWholeNumber(value, field, { min }): the value must be an integer >= min.
// Used for money (priceCents, min 0) and capacity (min 1). Fractional or
// negative money is exactly the bug whole-cents storage exists to prevent.
export function requireWholeNumber(value, field, { min = 0 } = {}) { // Options object: callers pass { min: 1 }; the arg itself defaults to {} so omitting it works.
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) { // Reject non-numbers ("500"), fractions (10.5), and below-minimum values — three ways wrong, one error.
    throw new DomainError( // Throw before any mutation: callers validate everything, then mutate.
      'VALIDATION', // Code: the input itself is unacceptable (says nothing about current state).
      `${field} must be a whole number of at least ${min}`, // Message names the field and its floor.
      { field, value }, // Details echo the offending field/value for tests and debugging.
    ); // End of throw.
  } // End of failure branch — past it, `value` is a valid whole number.
  return value; // Hand back the validated number unchanged.
} // End of requireWholeNumber().

// requireDate(value, field): the value must be a real date; returns ISO text.
// Accepts ISO strings (the API shape) and Date objects (tests/scripts).
// Why ISO on the way out: one canonical, sortable, comparable format.
export function requireDate(value, field = 'startsAt') { // Default field name matches the event property this most often validates.
  const date = value instanceof Date ? value : new Date(value); // Normalise: keep Date objects as-is, parse everything else into a Date.
  const isDateInput = typeof value === 'string' || value instanceof Date; // Only strings/Dates are candidates — numbers/null/objects are rejected outright below.
  if (!isDateInput || Number.isNaN(date.getTime())) { // Wrong type, OR an unparseable string ("not-a-date" -> Invalid Date -> NaN time).
    throw new DomainError('VALIDATION', `${field} must be a real date`, { field, value }); // Same VALIDATION contract as every other helper.
  } // End of failure branch — past it, `date` is a real moment in time.
  return date.toISOString(); // Canonical form, e.g. "2026-12-05T17:00:00.000Z" — string-comparable and Date.parse-able everywhere.
} // End of requireDate().

// requireQuantity(quantity): a booking quantity must be a whole 1..10.
// This is S06's rule, enforced here so every caller (domain, API, UI) inherits it.
export function requireQuantity(quantity) {
  if ( // One combined condition — quantity is wrong if ANY of these hold:
    typeof quantity !== 'number' // ...it is not a number (e.g. the string "2" from a form field)...
    || !Number.isInteger(quantity) // ...it is fractional (1.5 tickets do not exist)...
    || quantity < 1 // ...zero or negative (booking nothing is not a booking)...
    || quantity > MAX_TICKETS_PER_BOOKING // ...or above the anti-hoarding cap of 10.
  ) { // End of condition — enter only when invalid.
    throw new DomainError( // Reject as VALIDATION before any seat arithmetic happens.
      'VALIDATION', // Code: input unacceptable.
      `Quantity must be a whole number between 1 and ${MAX_TICKETS_PER_BOOKING}`, // Message states the exact allowed range.
      { field: 'quantity', value: quantity }, // Details echo the rejected quantity.
    ); // End of throw.
  } // End of failure branch — past it, quantity is a whole 1..10.
  return quantity; // Hand back the validated quantity.
} // End of requireQuantity().

// seatsLeft(tier): seats still available on a tier = capacity − sold. O(1).
// THE single definition of "available" — booking, waitlist and search share it.
export function seatsLeft(tier) {
  return tier.capacity - tier.sold; // Capacity minus what is already sold; can be 0, never (in a consistent world) negative.
} // End of seatsLeft().

// soldOutError(tier): build the SOLD_OUT DomainError for a tier, with a
// message that says how much IS available ("Only 1 ticket(s) left in
// Regular"), or that the tier is simply sold out when nothing is left.
export function soldOutError(tier) {
  const left = seatsLeft(tier); // How many seats remain right now (reads the tier; mutates nothing).
  const message = left <= 0 // Nothing left at all?
    ? `${tier.name} is sold out` // Yes → plain sold-out wording.
    : `Only ${left} ticket(s) left in ${tier.name}`; // No → tell the attendee the exact remainder.
  return new DomainError('SOLD_OUT', message, { seatsLeft: Math.max(left, 0) }); // Code SOLD_OUT (later HTTP 409); details floor at 0 so clients never see a negative.
} // End of soldOutError().

// assertSeatsAvailable(tier, quantity): throw SOLD_OUT unless `tier` can
// fit `quantity` more seats. The capacity rule as a one-line guard — the
// caller still checks BEFORE mutating, so a refusal changes nothing.
export function assertSeatsAvailable(tier, quantity) {
  if (seatsLeft(tier) < quantity) throw soldOutError(tier); // Too few seats → throw (with the helpful message/details above).
} // End of assertSeatsAvailable().
