// =============================================================================
// VibeGate · src/lib/clock.js · Build 8 — controllable time
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: ONE way to ask "what time is it now?" so refund tiers,
// offer deadlines and booking expiry are testable deterministically.
// Production uses systemClock (the real wall clock); tests inject
// createClock(start) and advance/set time at will — no waiting, no flakes,
// no Date.now() scattered through services where it cannot be controlled.
// =============================================================================

// toDate(value): normalise Date|string|number into a fresh valid Date.
// Throws TypeError on garbage (a misconfigured clock is a programming error).
function toDate(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value); // Copy Dates (callers may mutate theirs); parse the rest.
  if (Number.isNaN(date.getTime())) throw new TypeError('clock time must be a valid date'); // Fail loud at construction/set — never run on Invalid Date silently.
  return date; // A trustworthy instant.
} // End of toDate().

// createClock(start): a manually-controlled clock stuck at `start` until moved.
// now() always returns a NEW Date (callers mutating the result can't move our time).
export function createClock(start = new Date()) {
  let current = toDate(start); // The simulated instant (private state, only moved via set/advance below).
  return { // The clock interface services consume ({now} — plus test controls).
    now() { // Current simulated instant.
      return new Date(current.getTime()); // Defensive copy (see header).
    }, // End of now().
    set(value) { // Jump to an exact instant (tests pin refund boundaries this way).
      current = toDate(value); // Normalise + validate.
      return new Date(current.getTime()); // Echo the new instant (convenience for assertions).
    }, // End of set().
    advance(milliseconds) { // Move forward by a duration (offer/hold ageing in tests).
      current = new Date(current.getTime() + Number(milliseconds)); // Shift the private instant.
      return new Date(current.getTime()); // Echo the new instant.
    }, // End of advance().
  }; // End of clock object.
} // End of createClock().

// systemClock: the production clock — real wall time, every call fresh.
export const systemClock = {
  now() { // Delegates to the JS engine clock (the only place Date.now semantics live).
    return new Date(); // Right now, really.
  }, // End of system now().
}; // End of systemClock.
