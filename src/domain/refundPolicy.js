// =============================================================================
// VibeGate · src/domain/refundPolicy.js · Build 8 — S09 refund tiers (pure)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: ONE pure function answering "if a paid booking is
// cancelled NOW, exactly how much comes back?" — ≥7 days before start: 100%,
// ≥2 days: 50%, under 2 days: 0%; an exact boundary belongs to the BETTER
// tier; a started event is EVENT_STARTED (no refunds after the show begins
// — the attendee either attended or no-showed; door rules are Build 9).
// Money stays whole cents: the percentage is floored to integer cents.
// =============================================================================

// DomainError — bad inputs/started events are domain refusals with codes.
import { DomainError } from './errors.js';

// Time constants (milliseconds): the two policy boundaries.
const DAY_MS = 24 * 60 * 60 * 1000; // One day in ms (all policy math is duration-based).
const FULL_REFUND_MIN_MS = 7 * DAY_MS; // ≥7 days out: full refund.
const HALF_REFUND_MIN_MS = 2 * DAY_MS; // ≥2 days out: half refund.

// toTime(value, field): parse a date-ish value to epoch ms or throw VALIDATION.
function toTime(value, field) {
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime(); // Dates pass through; strings/numbers parse.
  if (Number.isNaN(time)) throw new DomainError('VALIDATION', `${field} must be a valid date`, { field, value }); // Garbage in -> VALIDATION (never NaN silently becoming 0%).
  return time; // Epoch milliseconds.
} // End of toTime().

// calculateRefund({amountCents, startsAt, now}): the refund for cancelling at `now`.
// Returns {refundCents, percent} — percent (100|50|0) rides along so UIs can
// explain ("50% refund") without re-deriving the tier from the cents.
export function calculateRefund({ amountCents, startsAt, now } = {}) {
  if (!Number.isInteger(amountCents) || amountCents < 0) { // Money invariant: whole cents, never negative/fractional/text.
    throw new DomainError('VALIDATION', 'amountCents must be a whole number of at least 0', { field: 'amountCents', value: amountCents }); // Same VALIDATION contract as validation.js.
  } // End of amount guard.
  const startMs = toTime(startsAt, 'startsAt'); // Event start instant...
  const nowMs = toTime(now, 'now'); // ...vs the cancellation instant (injected clock in tests).
  const untilStartMs = startMs - nowMs; // Duration until the show (negative once started).
  if (untilStartMs <= 0) { // Show already started (at or past the start instant)...
    throw new DomainError('EVENT_STARTED', 'This event has already started', { startsAt, now }); // ...no refund path exists (409 via the shell map).
  } // End of started guard.
  const percent = untilStartMs >= FULL_REFUND_MIN_MS ? 100 : untilStartMs >= HALF_REFUND_MIN_MS ? 50 : 0; // Tier selection: >= keeps exact boundaries in the BETTER tier (7d exactly -> 100, 2d exactly -> 50).
  const refundCents = Math.floor((amountCents * percent) / 100); // Floored whole cents (9999¢ at 50% -> 4999¢ — the odd cent stays with the house, deterministically).
  return { refundCents, percent }; // Money + the tier that produced it (UI explanation without recomputation).
} // End of calculateRefund().
