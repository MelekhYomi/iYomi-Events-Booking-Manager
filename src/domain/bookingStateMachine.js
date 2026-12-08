// =============================================================================
// VibeGate · src/domain/bookingStateMachine.js · Build 3
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see errors.js header).
//
// This file's job: the booking life cycle as DATA plus two questions.
// A booking is always in exactly ONE state, and it may only move along the
// arrows below — every other move is refused (paying a cancelled booking,
// "un-refunding", checking in twice...). Writing the arrows as frozen data
// (not buried in if-statements across the codebase) means there is ONE
// place to read the rules, test them exhaustively, and have the Build 4/8
// services ask "may I do this move?" instead of each reinventing the answer.
//
//     pending ──► paid ──► checked_in   (final)
//       │  ▲      │  └────► refunded    (final)
//       │  │      └───────► cancelled  (final)
//       ▼  └──────────────► cancelled  (unpaid cancel: nothing to refund)
//     cancelled/refunded/checked_in — final: NOTHING leaves these states.
// =============================================================================

// DomainError — illegal moves are refused with code INVALID_TRANSITION.
import { DomainError } from './errors.js';

// BOOKING_STATES: every state a booking can be in, listed in life-cycle order.
// Frozen so no caller can add/remove states at runtime and desync the machine.
export const BOOKING_STATES = Object.freeze([
  'pending', // Booked but not yet paid — seats held, money not taken (can expire: Build 8).
  'paid', // Money taken (mock payment) — the ticket is real now.
  'cancelled', // The booking was given up — unpaid cancel, paid cancel, or expiry (final).
  'refunded', // Paid, then cancelled under the refund policy (Build 8) — money returned (final).
  'checked_in', // Admitted at the door by staff scan (Build 9) — the visit happened (final).
]); // End of the frozen state list.

// BOOKING_TRANSITIONS: the ONLY allowed moves, as from-state -> [to-states].
// This object IS the state machine diagram in docs/architecture.md, in code.
// Frozen (object and each list) so rules cannot be edited by accident at runtime.
export const BOOKING_TRANSITIONS = Object.freeze({
  pending: Object.freeze(['paid', 'cancelled']), // Unpaid booking: pay it, or cancel/expire it. Nothing else may happen to it.
  paid: Object.freeze(['checked_in', 'refunded', 'cancelled']), // Paid booking: admit it, refund it, or cancel it (refund policy decides money in Build 8).
  cancelled: Object.freeze([]), // Final: a cancelled booking can never be paid, reactivated or "un-cancelled".
  refunded: Object.freeze([]), // Final: money returned and seats released — the story is over.
  checked_in: Object.freeze([]), // Final: the person came in — a second scan must be rejected as a duplicate (Build 9).
}); // End of the transition table — the single source of truth for "may this move?".

// canTransition(from, to): ask whether the move from->to is allowed. O(k),
// where k is the from-state's move count (max 3) — effectively instant.
// NEVER throws: it is a question, and unknown states simply answer false.
export function canTransition(from, to) {
  if (!Object.hasOwn(BOOKING_TRANSITIONS, from)) return false; // Unknown from-state (typo, legacy value...): no moves are defined from it, so every move is refused. hasOwn, not `in`: 'constructor' must not sneak through the prototype.
  return BOOKING_TRANSITIONS[from].includes(to); // Allowed exactly when `to` is listed for `from` (self-moves like paid->paid are NOT listed, hence refused — paying twice is illegal by design).
} // End of canTransition().

// assertTransition(from, to): demand the move from->to, or throw.
// Returns undefined when allowed (call it for its guard, not its result).
// Illegal moves throw DomainError INVALID_TRANSITION with the allowed moves
// in `details`, so an error message can tell the user what WAS possible.
export function assertTransition(from, to) {
  if (canTransition(from, to)) return undefined; // Legal move: nothing to do — the guard passes silently.
  const allowed = Object.hasOwn(BOOKING_TRANSITIONS, from) // What COULD this booking have done instead? (For an unknown from-state: nothing — empty list.)
    ? [...BOOKING_TRANSITIONS[from]] // A COPY of the allowed moves (never hand out the frozen internal list for mutation games... it is frozen anyway; the copy keeps details independent).
    : []; // Unknown from-state: no legal moves exist, and the error details say so honestly.
  throw new DomainError( // Refuse the move — BEFORE the caller mutates anything (services call this first).
    'INVALID_TRANSITION', // Code: the request clashes with the booking's current state (later mapped to HTTP 409).
    `Cannot move a booking from ${from} to ${to}`, // Human message names both ends of the illegal arrow.
    { from, to, allowed }, // Details: the attempted move + what was allowed (feeds API messages/tests).
  ); // End of throw.
} // End of assertTransition().

// allowedTransitions(from): the legal destination states from `from`, as a
// fresh array copy. Unknown from-states yield [] (consistent with canTransition
// answering false for everything) — asking must never crash the caller.
export function allowedTransitions(from) {
  if (!Object.hasOwn(BOOKING_TRANSITIONS, from)) return []; // No such state → no legal moves (never throw on a question).
  return [...BOOKING_TRANSITIONS[from]]; // A copy, so callers cannot (even try to) edit the machine's frozen lists.
} // End of allowedTransitions().

// isFinalState(state): true when the booking's story is over — no move
// leaves a final state. Unknown states are NOT final (false): we only call
// states final that the machine itself lists with zero exits.
export function isFinalState(state) {
  return Object.hasOwn(BOOKING_TRANSITIONS, state) && BOOKING_TRANSITIONS[state].length === 0; // Listed AND exitless: hasOwn first so 'constructor' etc. cannot fake it via the prototype.
} // End of isFinalState().
