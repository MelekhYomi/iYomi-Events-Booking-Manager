// =============================================================================
// VibeGate · src/domain/ids.js · Build 1
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see errors.js header).
// This file's job: mint identifiers. Both helpers use node:crypto — never
// Math.random, because booking references are codes people rely on (read
// aloud at the door, typed into the API), so they must be unpredictable,
// not merely "probably different".
// =============================================================================

// Import the two crypto primitives we need: randomBytes (for references)
// and randomUUID (for ids). Both come from Node's built-in crypto module.
import { randomBytes, randomUUID } from 'node:crypto';

// newId(): return a fresh, unguessable UUID for an event, tier or booking.
// randomUUID() is the OS-backed generator — collision-proof for our scale.
export function newId() {
  return randomUUID(); // One UUID per call; the caller stores it as the record's `id`.
} // End of newId().

// The reference alphabet: 32 symbols chosen to be read aloud safely.
// - No '0' and no 'O', and no '1' and no 'I': the classic misheard pairs.
// - Exactly 32 symbols, and 256 (every possible byte) divides by 32 evenly,
//   so `byte % 32` has NO modulo bias: each symbol is equally likely.
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// newReference(length): build a short, readable booking reference.
// Default length is 8: long enough to be collision-rare (32^8 combinations),
// short enough to say and type. The caller checks uniqueness (inventory
// re-rolls on collision) — this function's job is only to mint candidates.
export function newReference(length = 8) { // `length` defaults to 8, so the normal call is simply newReference().
  // Guard the input: a reference length must be a whole number in [4, 32].
  // (4 is the shortest code we would ever accept; 32 is a sane ceiling.)
  if (!Number.isInteger(length) || length < 4 || length > 32) { // Reject non-integers and out-of-range lengths before doing any work.
    throw new RangeError('Reference length must be a whole number between 4 and 32'); // RangeError = "you asked for an impossible size"; this is a programming error, not a domain failure, so it is not a DomainError.
  } // End of the length guard — past this line, `length` is trustworthy.
  const bytes = randomBytes(length); // Ask the OS for exactly `length` cryptographically random bytes — one byte per symbol.
  let reference = ''; // The code being built, symbol by symbol; starts empty.
  for (const byte of bytes) { // Visit each random byte once (a byte is a number 0–255).
    reference += REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length]; // Map the byte onto the alphabet (% length wraps 256 values evenly onto 32 symbols — unbiased here) and append that symbol.
  } // End of loop — `reference` now has exactly `length` symbols.
  return reference; // Hand back the finished code, e.g. "2XZSLDK4".
} // End of newReference().

// Compatibility alias: early drafts of the brief named this helper
// `referenceCode()`. Exporting the same function under that name costs one
// line and means either spelling works for any reader of the brief.
export const referenceCode = newReference; // Same function object, second name — no wrapper, no behaviour difference.
