// =============================================================================
// VibeGate · src/lib/ticketToken.js · Build 9 — signed QR ticket tokens
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: mint + verify the payload a ticket QR encodes. The payload
// is deliberately MINIMAL — {ref, iat} only (booking reference + issued-at).
// No names, emails or prices ever enter a QR code (phones photograph these
// codes freely; personal data must not ride along). Integrity comes from an
// HMAC-SHA256 signature under TICKET_SECRET — a DIFFERENT secret from login
// tokens, so a leak of one signing key cannot forge the other. Tokens carry
// no expiry of their own: revocation is the booking's live status at the
// door (a refunded ticket's perfectly-signed QR still gets refused).
// =============================================================================

// createHmac/timingSafeEqual — signing + constant-time verification.
import { createHmac, timingSafeEqual } from 'node:crypto';

// TOKEN_HEADER: the only header minted/accepted (alg pinned, as login tokens).
const TOKEN_HEADER = { alg: 'HS256', typ: 'VibeGateTicket' };

// encodeJson(value): object -> base64url segment (compact, URL/QR-safe).
function encodeJson(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url'); // JSON -> utf8 bytes -> base64url.
} // End of encodeJson().

// signData(data, secret): raw HMAC-SHA256 digest over the signing input.
function signData(data, secret) {
  return createHmac('sha256', secret).update(data).digest(); // "header.payload" ASCII signing input.
} // End of signData().

// requireSecret(secret): fail loudly on a missing/short ticket secret (same
// rule as login tokens — a weak key makes forged QR codes trivial).
function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 16) { // ≥16 chars, always a string (env values are).
    throw new TypeError('The ticket signing secret must be a string of at least 16 characters'); // Misconfiguration surfaces at startup/first use, never as forgeable tickets.
  } // End of secret guard.
} // End of requireSecret().

// signTicketToken(reference, secret, {now}): mint a QR payload for a booking.
// `now` is a millisecond clock function (injected in tests); iat is whole seconds.
export function signTicketToken(reference, secret, { now = Date.now } = {}) {
  requireSecret(secret); // Refuse weak/absent keys (see requireSecret).
  if (typeof reference !== 'string' || reference.trim() === '') { // A QR with no booking reference is meaningless.
    throw new TypeError('A ticket token requires a booking reference'); // Programmer error, not a domain refusal.
  } // End of reference guard.
  const header = encodeJson(TOKEN_HEADER); // Pinned header segment.
  const payload = encodeJson({ ref: reference, iat: Math.floor(now() / 1000) }); // Minimal payload: reference + issued-at ONLY.
  const signature = signData(`${header}.${payload}`, secret).toString('base64url'); // HMAC signature segment.
  return `${header}.${payload}.${signature}`; // The QR string (compact enough for a mid-version QR code).
} // End of signTicketToken().

// verifyTicketToken(token, secret, {now}): {reference, issuedAt} or null.
// Null covers every fault (shape, decoding, alg, signature, future iat) —
// door staff get one honest "invalid code" outcome, attackers get no oracle
// distinguishing "edited" from "made up" from "expired-key".
export function verifyTicketToken(token, secret, { now = Date.now } = {}) {
  requireSecret(secret); // Same fail-loud misconfiguration rule.
  const parts = String(token ?? '').trim().split('.'); // QR scans may carry whitespace/newlines — trim outer noise first.
  if (parts.length !== 3) return null; // Exactly header.payload.signature.
  const [header, payload, signature] = parts; // The three segments.
  try { // One guard for all parsing/comparison below.
    if (JSON.parse(Buffer.from(header, 'base64url').toString()).alg !== 'HS256') return null; // alg pinned (none/confusion refused before signature work).
    const expected = signData(`${header}.${payload}`, secret); // Recompute OUR signature over received segments...
    const actual = Buffer.from(signature, 'base64url'); // ...decode the presented one...
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null; // ...constant-time compare (length-guarded): edited codes die here.
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()); // Signature valid: payload may be parsed/trusted structurally.
    if (typeof claims.ref !== 'string' || claims.ref === '' || typeof claims.iat !== 'number') return null; // Required claims present and rightly typed.
    if (claims.iat > Math.floor(now() / 1000) + 300) return null; // Future-dated beyond 5-min clock-skew tolerance: reject (no pre-minted tickets).
    return { reference: claims.ref, issuedAt: new Date(claims.iat * 1000) }; // The verified booking reference + issue instant.
  } catch { // Any decode/parse explosion...
    return null; // ...is just another invalid code at the door.
  } // End of verification attempt.
} // End of verifyTicketToken().
