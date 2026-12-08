// =============================================================================
// VibeGate · test/bookingStateMachine.test.js · Build 3
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove the booking state machine EXHAUSTIVELY — every
// allowed move passes, every other move (25 pairs) is refused, unknown
// states are refused, and final states have no exits. Run: npm test
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// describe/it — node:test suite/case structure.
import { describe, it } from 'node:test';
// DomainError — illegal moves must be domain errors carrying INVALID_TRANSITION.
import { DomainError } from '../src/domain/errors.js';
// The machine under test: state list, transition table, and its three questions.
import {
  BOOKING_STATES, // every legal state name
  BOOKING_TRANSITIONS, // the allowed-moves table (data)
  allowedTransitions, // legal destinations from a state (copy)
  assertTransition, // guard: throw unless the move is legal
  canTransition, // predicate: is the move legal? (never throws)
  isFinalState, // predicate: does no move leave this state?
} from '../src/domain/bookingStateMachine.js';

// EXPECTED: the brief's arrows, transcribed independently in the test.
// pending -> paid | cancelled; paid -> checked_in | refunded | cancelled;
// cancelled/refunded/checked_in -> (nothing: final). If the implementation
// table and this table ever disagree, a test below fails — that is the point
// of stating the rules twice, in two places, from the same spec.
const EXPECTED = {
  pending: ['paid', 'cancelled'], // Unpaid: pay, or cancel/expire.
  paid: ['checked_in', 'refunded', 'cancelled'], // Paid: admit, refund, or cancel.
  cancelled: [], // Final.
  refunded: [], // Final.
  checked_in: [], // Final.
}; // End of the expected transition table.

// Suite: the machine, checked as a complete 5×5 matrix plus edge cases.
describe('booking state machine', () => {
  // Case: the exported table IS the spec table, and the state list matches its keys.
  it('exports exactly the specified states and transitions, frozen', () => {
    assert.deepEqual(BOOKING_TRANSITIONS, EXPECTED); // Deep equality against the independently-transcribed spec...
    // (deepEqual ignores frozen-ness/key order details it does not compare — it compares the moves themselves.)
    assert.deepEqual(new Set(BOOKING_STATES), new Set(Object.keys(EXPECTED))); // Every state is listed; no extras, none missing.
    assert.ok(Object.isFrozen(BOOKING_TRANSITIONS)); // The table cannot be edited at runtime...
    assert.ok(Object.isFrozen(BOOKING_TRANSITIONS.pending)); // ...nor can any single move list inside it.
    assert.ok(Object.isFrozen(BOOKING_STATES)); // The state list is frozen too.
  }); // End of case.

  // Case: THE exhaustive matrix — all 25 (from,to) pairs agree with EXPECTED.
  it('allows exactly the specified moves (all 25 pairs)', () => {
    for (const from of BOOKING_STATES) { // Every origin state...
      for (const to of BOOKING_STATES) { // ...against every destination (including itself: self-moves must be refused).
        assert.equal(canTransition(from, to), EXPECTED[from].includes(to), `${from} -> ${to}`); // The predicate must match the spec on EVERY pair — the failure message names the pair.
      } // End of destination loop.
    } // End of origin loop.
  }); // End of case.

  // Case: assertTransition passes silently on each of the 5 legal moves.
  it('assertTransition accepts every legal move', () => {
    for (const [from, destinations] of Object.entries(EXPECTED)) { // Each origin and its legal destinations...
      for (const to of destinations) { // ...every legal arrow...
        assert.equal(assertTransition(from, to), undefined); // ...must not throw (returns undefined by design).
      } // End of destination loop.
    } // End of origin loop.
  }); // End of case.

  // Case: the brief's named example — paying a CANCELLED booking is refused.
  it('refuses to pay a cancelled booking (INVALID_TRANSITION with details)', () => {
    assert.throws( // The guard must throw...
      () => assertTransition('cancelled', 'paid'), // ...on cancelled -> paid...
      (err) => { // ...and the error must be precise, checked field by field:
        assert.ok(err instanceof DomainError); // It is a domain refusal, not a TypeError/bug.
        assert.equal(err.code, 'INVALID_TRANSITION'); // Machine-readable code BUILD 4 maps to HTTP 409.
        assert.equal(err.details.from, 'cancelled'); // Details record the attempted origin...
        assert.equal(err.details.to, 'paid'); // ...and destination...
        assert.deepEqual(err.details.allowed, []); // ...and what WAS allowed (nothing — cancelled is final).
        return true; // Validator approves: this throw is exactly the expected refusal.
      }, // End of validator.
    ); // End of assert.throws.
  }); // End of case.

  // Case: other classic illegal moves — skipping states, reversing finals, double-pay.
  it('refuses skipping, reversing and repeating moves', () => {
    assert.equal(canTransition('pending', 'checked_in'), false); // Cannot check in before paying (must pass through paid).
    assert.equal(canTransition('pending', 'refunded'), false); // Cannot refund money never taken.
    assert.equal(canTransition('paid', 'pending'), false); // No going backwards to unpaid.
    assert.equal(canTransition('paid', 'paid'), false); // Paying twice is illegal (Build 4's "charged only once" rule starts here).
    assert.equal(canTransition('checked_in', 'refunded'), false); // Attended already: no refund after the show.
    assert.equal(canTransition('refunded', 'paid'), false); // Refunded is final: cannot resurrect by paying again.
  }); // End of case.

  // Case: unknown state names — questions answer false, guards throw INVALID_TRANSITION.
  it('treats unknown states as having no legal moves', () => {
    assert.equal(canTransition('placeholder', 'paid'), false); // Unknown origin: false (never throws).
    assert.equal(canTransition('pending', 'placeholder'), false); // Unknown destination: false.
    assert.equal(canTransition('constructor', 'paid'), false); // Prototype names are NOT states (hasOwn guard — 'constructor' must not leak through).
    assert.deepEqual(allowedTransitions('placeholder'), []); // Allowed-from-unknown is the empty list (asking never crashes).
    assert.throws(() => assertTransition('placeholder', 'paid'), (err) => err instanceof DomainError && err.code === 'INVALID_TRANSITION' && err.details.allowed.length === 0); // Guard on unknown origin: INVALID_TRANSITION, allowed=[] in details.
  }); // End of case.

  // Case: final-state predicate agrees with the table (exitless = final).
  it('identifies final states', () => {
    assert.equal(isFinalState('cancelled'), true); // Exitless.
    assert.equal(isFinalState('refunded'), true); // Exitless.
    assert.equal(isFinalState('checked_in'), true); // Exitless.
    assert.equal(isFinalState('pending'), false); // Has exits.
    assert.equal(isFinalState('paid'), false); // Has exits.
    assert.equal(isFinalState('placeholder'), false); // Unknown is not "final" — it simply does not exist.
    assert.deepEqual(allowedTransitions('paid'), ['checked_in', 'refunded', 'cancelled']); // Copy of paid's exits, in table order.
  }); // End of case.
}); // End of suite.
