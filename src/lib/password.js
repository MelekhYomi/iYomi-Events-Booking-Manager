// =============================================================================
// VibeGate · src/lib/password.js · Build 7 — password hashing (scrypt)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: turn passwords into stored hashes, and check candidates
// against them — NOTHING else touches raw passwords. We never store a
// password: we store a one-way, deliberately SLOW scramble (scrypt), so an
// attacker who steals the database must still guess-and-hash per attempt.
// Every password gets its own random salt, so identical passwords (and
// rainbow tables) produce unrelated stored values: scrypt$<salt>$<hash>.
// =============================================================================

// randomBytes — per-password salt from the OS crypto RNG.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// promisify — scrypt's callback API becomes awaitable (hashing is async I/O-ish CPU work).
import { promisify } from 'node:util';

// scryptAsync: the promisified scrypt KDF (password, salt, keyLength -> derived key).
const scryptAsync = promisify(scrypt);

// KEY_LENGTH: derived-key size in bytes (64 = 512 bits — comfortably beyond brute-force relevance for the hash half).
const KEY_LENGTH = 64;

// SALT_BYTES: per-password salt size (16 bytes = 128 bits, fresh per hash).
const SALT_BYTES = 16;

// hashPassword(password): raw password -> stored string "scrypt$<saltB64>$<keyB64>".
// The salt travels WITH the hash (salts are not secret — uniqueness is their job).
export async function hashPassword(password) {
  const salt = randomBytes(SALT_BYTES); // Fresh OS-random salt for THIS password (never reused).
  const key = await scryptAsync(password, salt, KEY_LENGTH); // Slow on purpose (scrypt defaults): each guess costs real CPU+memory.
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`; // Self-describing stored format (scheme$salt$hash).
} // End of hashPassword().

// verifyPassword(password, stored): true iff candidate matches the stored hash.
// Malformed stored values answer false (never throw): login treats every
// mismatch identically, and timingSafeEqual compares ALL bytes (a === would
// leak the matching-prefix length through response timing).
export async function verifyPassword(password, stored) {
  const [scheme, saltText, keyText] = String(stored ?? '').split('$'); // Parse scheme$salt$hash (?? '' makes null/undefined safe).
  if (scheme !== 'scrypt' || !saltText || !keyText) return false; // Not our format (bare rows, garbage): no match, no crash.
  const expected = Buffer.from(keyText, 'base64'); // The stored derived key...
  const actual = await scryptAsync(password, Buffer.from(saltText, 'base64'), expected.length); // ...candidate derived with the SAME salt+length (cost paid equally either way).
  if (actual.length !== expected.length) return false; // timingSafeEqual throws on length mismatch — guard first (corrupt stored data).
  return timingSafeEqual(actual, expected); // Constant-time compare: timing reveals nothing about where they differ.
} // End of verifyPassword().
