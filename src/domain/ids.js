// Identifiers for VibeGate.
//
// Both helpers use node:crypto. Never Math.random: booking references are
// codes people rely on (they are read aloud at the door and typed into the
// API), so they must be unpredictable, not merely "probably different".

import { randomBytes, randomUUID } from 'node:crypto';

/** A fresh, unguessable id for events, tiers and bookings. */
export function newId() {
  return randomUUID();
}

// 32 symbols with no 0/O and no 1/I, so a reference read out loud is hard to
// mishear ("zero or oh?"). 32 also divides 256 evenly, so `byte % 32` has no
// modulo bias: every symbol is exactly as likely as every other.
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * A short, readable booking reference (default 8 symbols), safe to read
 * aloud and short enough to type. Uniqueness is the caller's job: the
 * inventory checks the reference index and re-rolls on a collision.
 */
export function newReference(length = 8) {
  if (!Number.isInteger(length) || length < 4 || length > 32) {
    throw new RangeError('Reference length must be a whole number between 4 and 32');
  }
  const bytes = randomBytes(length);
  let reference = '';
  for (const byte of bytes) {
    reference += REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length];
  }
  return reference;
}

// Compatibility alias: early drafts of the brief named this referenceCode().
export const referenceCode = newReference;
