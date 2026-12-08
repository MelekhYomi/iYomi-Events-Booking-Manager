// =============================================================================
// VibeGate · src/lib/token.js · Build 7 — signed login tokens (HS256)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: mint and verify the tokens login returns. Format is the
// JWT shape — header.payload.signature, each base64url — signed with
// HMAC-SHA256 under a server-only secret. Anyone can READ a token, but
// nobody can EDIT it (role escalation, extended expiry) without the secret,
// and verifyToken rejects everything that is not perfectly formed, signed
// with OUR secret, alg=HS256, and unexpired — returning null for all of it
// (guards.js turns null into UNAUTHENTICATED; callers never branch on why).
// =============================================================================

// createHmac — the HS256 signer; timingSafeEqual — constant-time compare.
import { createHmac, timingSafeEqual } from 'node:crypto';

// TOKEN_HEADER: the only header we ever mint or accept (alg pinned to HS256).
const TOKEN_HEADER = { alg: 'HS256', typ: 'JWT' };

// encodeJson(value): object -> base64url(utf8 JSON) (compact + URL-safe, no padding chars to escape).
function encodeJson(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url'); // JSON.stringify then base64url (Node's built-in alphabet variant).
} // End of encodeJson().

// signData(data, secret): raw HMAC-SHA256 digest bytes over the signing input.
function signData(data, secret) {
  return createHmac('sha256', secret).update(data).digest(); // HMAC over "header.payload" ASCII (the JWT signing input).
} // End of signData().

// requireSecret(secret): fail LOUDLY on a missing/short signing secret.
// A short secret is brute-forceable; a missing one must never silently
// become "unsigned". TypeError = server misconfiguration (startup), by design.
function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 16) { // At least 16 chars, always a string (env values are strings).
    throw new TypeError('The signing secret must be a string of at least 16 characters'); // AUTH_SECRET misconfiguration surfaces at first use/startup, not as forgeable tokens.
  } // End of secret guard.
} // End of requireSecret().

// signToken(claims, secret, {expiresInSeconds, now}): mint a token.
// claims e.g. {sub: userId, role: 'attendee'}; iat/exp are added here
// (seconds since epoch) so callers can never forget or fake expiry.
export function signToken(claims, secret, { expiresInSeconds = 8 * 60 * 60, now = Date.now } = {}) {
  requireSecret(secret); // Refuse to mint with a weak/absent secret (see requireSecret).
  const issuedAt = Math.floor(now() / 1000); // Whole seconds (JWT convention; injected now() keeps tests deterministic).
  const header = encodeJson(TOKEN_HEADER); // Pinned HS256 header segment.
  const payload = encodeJson({ ...claims, iat: issuedAt, exp: issuedAt + expiresInSeconds }); // Claims + standard time fields.
  const signature = signData(`${header}.${payload}`, secret).toString('base64url'); // HMAC over the exact signing input.
  return `${header}.${payload}.${signature}`; // The three-segment token.
} // End of signToken().

// verifyToken(token, secret, {now}): claims object, or null for ANY problem.
// Null covers: wrong shape, undecodable JSON, alg !== HS256 (alg:none and
// confusion attacks rejected before signature work), bad signature
// (constant-time compared), missing/non-numeric/expired exp.
export function verifyToken(token, secret, { now = Date.now } = {}) {
  requireSecret(secret); // Same misconfiguration fail-loud (a missing secret must not verify-as-open).
  const parts = String(token ?? '').split('.'); // Defensive stringify (null/undefined -> '' -> wrong part count).
  if (parts.length !== 3) return null; // Exactly header.payload.signature, no more, no less.
  const [header, payload, signature] = parts; // The three segments.
  try { // All parsing/comparison inside one guard: any surprise -> null below.
    if (JSON.parse(Buffer.from(header, 'base64url').toString()).alg !== 'HS256') return null; // Pin the algorithm BEFORE trusting anything (alg confusion/"none" refused).
    const expected = signData(`${header}.${payload}`, secret); // Recompute OUR signature over the RECEIVED segments (byte-exact).
    const actual = Buffer.from(signature, 'base64url'); // The presented signature decoded...
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null; // ...length-guarded constant-time compare (edited tokens die here).
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()); // Signature valid: the payload may now be trusted enough to parse...
    if (typeof claims.exp !== 'number' || claims.exp <= now() / 1000) return null; // ...but expiry is still enforced (exp required, future strictly).
    return claims; // Authentic, HS256, unexpired claims.
  } catch { // Any decode/parse explosion...
    return null; // ...is just another invalid token (never a 500).
  } // End of verification attempt.
} // End of verifyToken().
