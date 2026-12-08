// =============================================================================
// VibeGate · test/auth.test.js · Build 7 — accounts, tokens, roles, privacy
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove S01+S13 through real HTTP — signup (hashed, unique,
// ≥8-char passwords), login (uniform failure), token verification
// (tamper/expiry/alg-confusion refused), role gates (403 wrong role),
// ownership privacy (404 for others' bookings), and the retired
// x-user-id contract (401). Run: npm test
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// after/before/describe/it — server lifecycle + structure.
import { after, before, describe, it } from 'node:test';
// createSqliteRepository — hermetic store for the suite (no file touched).
import { createSqliteRepository } from '../src/repositories/sqlite.js';
// signToken — to forge expired/alg-confused tokens deterministically in tests.
import { signToken } from '../src/lib/token.js';
// createVibeGateServer — full wiring incl. auth service + guards.
import { createVibeGateServer } from '../src/server.js';

// TEST_SECRET: fixed signing secret for the suite (≥16 chars as token.js requires).
const TEST_SECRET = 'test-auth-secret-16chars';

// Suite state: server + base (assigned in before()).
let server; // The API server under test.
let base; // http://127.0.0.1:<ephemeral>.
let emailCounter = 0; // Unique-email mint (each test gets fresh accounts: no shared-state coupling).

// freshEmail(tag): a unique valid email per call (counter-suffixed).
function freshEmail(tag) {
  emailCounter += 1; // Advance the mint...
  return `${tag}-${emailCounter}@test.dev`; // ...unique per test (signups never collide across cases).
} // End of freshEmail().

// listen(server): bind an ephemeral loopback port; resolve the chosen port.
function listen(server) {
  return new Promise((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise(server.address().port))); // Port 0 = kernel-assigned.
} // End of listen().

// close(server): stop listening; resolve when fully closed.
function close(server) {
  return new Promise((resolvePromise) => server.close(resolvePromise)); // Callback -> promise (teardown).
} // End of close().

// call(method, path, {token, body, headers}): one request -> {status, data}.
async function call(method, path, { token, body, headers = {} } = {}) {
  const finalHeaders = { ...headers }; // Caller-supplied headers (e.g. x-user-id probes) first...
  if (token !== undefined) finalHeaders.authorization = `Bearer ${token}`; // ...then the Bearer credential when a token is supplied.
  if (body !== undefined) finalHeaders['content-type'] = 'application/json'; // JSON marker for bodies.
  const response = await fetch(`${base}${path}`, { method, headers: finalHeaders, body: body === undefined ? undefined : JSON.stringify(body) }); // Real HTTP.
  const text = await response.text(); // Whole body...
  let data; // Parsed body...
  try { data = JSON.parse(text); } catch { data = text; } // ...JSON normally, raw text fallback.
  return { status: response.status, data }; // Status + body for assertions.
} // End of call().

// signupUser(role, tag='user'): register a fresh account; return {token, user}.
async function signupUser(role = 'attendee', tag = 'user') {
  const email = freshEmail(tag); // Unique email...
  const result = await call('POST', '/api/auth/signup', { body: { name: tag, email, password: 'password123', role } }); // ...valid password + requested role.
  assert.equal(result.status, 201); // Fixture precondition: signup works.
  return { token: result.data.token, user: result.data.user, email }; // Credentials for the test to wield.
} // End of signupUser().

// Suite: Build 7 auth behaviour.
describe('auth (Build 7)', () => {
  // Fixture: full server on throwaway SQLite with the fixed test secret.
  before(async () => {
    server = createVibeGateServer({ repository: createSqliteRepository({ path: ':memory:' }), authSecret: TEST_SECRET }); // Hermetic stack (no file, known signing key).
    base = `http://127.0.0.1:${await listen(server)}`; // Ephemeral base.
  }); // End of before().

  // Teardown: close the server (repo close rides along via server close hook).
  after(async () => {
    await close(server); // Graceful shutdown.
  }); // End of after().

  // --- S01: signup ---------------------------------------------------------------------
  it('signs up with a hashed password, unique email and a token (no password returned)', async () => {
    const email = freshEmail('ada'); // Unique address for this case...
    const result = await call('POST', '/api/auth/signup', { body: { name: 'Adaeze Obi', email, password: 'password123', role: 'attendee' } }); // ...valid signup payload.
    assert.equal(result.status, 201); // Created.
    assert.equal(result.data.user.email, email); // Stored normalised (already lower-case here).
    assert.equal(result.data.user.role, 'attendee'); // Role recorded.
    assert.equal(result.data.token.split('.').length, 3); // JWT shape: header.payload.signature.
    const serialized = JSON.stringify(result.data); // The WHOLE response...
    assert.ok(!serialized.includes('password123')); // ...never contains the raw password...
    assert.ok(!serialized.includes('passwordHash')); // ...nor the hash field (publicUser whitelist).
  }); // End of case.

  // --- S01: duplicate + validation ---------------------------------------------------------
  it('rejects duplicate emails (case-insensitive), short passwords, bad roles and malformed emails', async () => {
    const email = freshEmail('dup'); // One address, used twice...
    const first = await call('POST', '/api/auth/signup', { body: { name: 'First', email, password: 'password123', role: 'attendee' } }); // ...first registration wins...
    assert.equal(first.status, 201); // ...201...
    const duplicate = await call('POST', '/api/auth/signup', { body: { name: 'Second', email: email.toUpperCase(), password: 'password123', role: 'attendee' } }); // ...same email, different case...
    assert.equal(duplicate.status, 409); // ...409...
    assert.equal(duplicate.data.error.code, 'EMAIL_TAKEN'); // ...(normalisation makes case variants the same account).
    const shortPassword = await call('POST', '/api/auth/signup', { body: { name: 'Short', email: freshEmail('short'), password: 'short', role: 'attendee' } }); // 5-char password...
    assert.equal(shortPassword.status, 400); // ...400 (S01's ≥8 rule)...
    assert.equal(shortPassword.data.error.code, 'VALIDATION'); // ...VALIDATION.
    const badRole = await call('POST', '/api/auth/signup', { body: { name: 'Role', email: freshEmail('role'), password: 'password123', role: 'admin' } }); // Invented role...
    assert.equal(badRole.status, 400); // ...400 (role whitelist).
    const badEmail = await call('POST', '/api/auth/signup', { body: { name: 'Mail', email: 'not-an-email', password: 'password123', role: 'attendee' } }); // Malformed address...
    assert.equal(badEmail.status, 400); // ...400.
  }); // End of case.

  // --- S01: login ------------------------------------------------------------------------------
  it('logs in with correct credentials; wrong password and unknown email are indistinguishable', async () => {
    const { email } = await signupUser('attendee', 'login-user'); // A real account to log into...
    const good = await call('POST', '/api/auth/login', { body: { email, password: 'password123' } }); // Correct credentials...
    assert.equal(good.status, 200); // ...200...
    assert.ok(good.data.token); // ...with a fresh token.
    const wrongPassword = await call('POST', '/api/auth/login', { body: { email, password: 'wrong-password' } }); // Known email, bad password...
    const unknownEmail = await call('POST', '/api/auth/login', { body: { email: freshEmail('ghost'), password: 'password123' } }); // ...vs unknown email...
    assert.equal(wrongPassword.status, 401); // ...both 401...
    assert.equal(unknownEmail.status, 401); // ...both 401...
    assert.deepEqual(unknownEmail.data, wrongPassword.data); // ...IDENTICAL bodies (no account-existence oracle, S01).
    assert.equal(wrongPassword.data.error.code, 'INVALID_CREDENTIALS'); // The uniform code.
  }); // End of case.

  // --- S01: token verification (me) ------------------------------------------------------------------
  it('me works with a valid token; absent, garbage, tampered and expired tokens are 401', async () => {
    const { token, user } = await signupUser('organizer', 'me-user'); // A real account+token...
    const me = await call('GET', '/api/auth/me', { token }); // ...presented correctly...
    assert.equal(me.status, 200); // ...200...
    assert.equal(me.data.user.id, user.id); // ...resolving to the same account...
    assert.equal(me.data.user.passwordHash, undefined); // ...(field absent — belt over the whitelist).
    assert.equal((await call('GET', '/api/auth/me')).status, 401); // No token -> 401.
    assert.equal((await call('GET', '/api/auth/me', { token: 'not-a-token' })).status, 401); // Garbage -> 401.
    const tampered = `${token.slice(0, -2)}aa`; // Flip the signature tail...
    assert.equal((await call('GET', '/api/auth/me', { token: tampered })).status, 401); // ...edited token -> 401 (signature).
    const expired = signToken({ sub: user.id, role: 'organizer' }, TEST_SECRET, { expiresInSeconds: -10 }); // Already-expired token (same secret)...
    assert.equal((await call('GET', '/api/auth/me', { token: expired })).status, 401); // ...401 (expiry enforced).
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url'); // Local encoder for the alg-confusion forgery...
    const noneToken = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: user.id, role: 'organizer', exp: 9999999999 })}.`; // alg:none header, far-future exp, NO signature...
    assert.equal((await call('GET', '/api/auth/me', { token: noneToken })).status, 401); // ...refused (alg pinned to HS256 before anything trusts it).
    assert.equal((await call('GET', '/api/auth/me', { headers: { 'x-user-id': user.id } })).status, 401); // Retired contract: x-user-id alone authenticates NOBODY now.
  }); // End of case.

  // --- Roles + ownership (S13 and the organizer mirror) ---------------------------------------------------
  it('enforces roles (403 wrong role) and booking privacy (404 for others)', async () => {
    const organizer = await signupUser('organizer', 'org-a'); // Event owner...
    const organizer2 = await signupUser('organizer', 'org-b'); // Stranger organizer...
    const ada = await signupUser('attendee', 'ada'); // Booker...
    const bayo = await signupUser('attendee', 'bayo'); // Other attendee...
    // Role gates fire before any business logic:
    assert.equal((await call('POST', '/api/events', { token: ada.token, body: { title: 'Nope', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' } })).status, 403); // Attendee creating events -> 403.
    assert.equal((await call('POST', '/api/bookings', { token: organizer.token, body: { tierId: 'x', quantity: 1 } })).status, 403); // Organizer booking -> 403.
    // Build a real bookable event as organizer, Ada books it:
    const created = await call('POST', '/api/events', { token: organizer.token, body: { title: 'Privacy Show', city: 'Lagos', venue: 'Hall', startsAt: '2026-12-05T17:00:00Z' } }); // Organizer creates...
    const tier = await call('POST', `/api/events/${created.data.id}/tiers`, { token: organizer.token, body: { name: 'General', priceCents: 100000, capacity: 10 } }); // ...tiers...
    await call('POST', `/api/events/${created.data.id}/publish`, { token: organizer.token }); // ...publishes.
    const booked = await call('POST', '/api/bookings', { token: ada.token, body: { tierId: tier.data.id, quantity: 1 } }); // Ada books (201)...
    assert.equal(booked.status, 201); // ...fixture works.
    const reference = booked.data.reference; // Ada's handle...
    assert.equal((await call('GET', `/api/bookings/${reference}`, { token: bayo.token })).status, 404); // Bayo reading it -> 404 (S13 privacy: existence hidden).
    assert.equal((await call('POST', `/api/bookings/${reference}/pay`, { token: bayo.token, body: { paymentToken: 'tok_success' } })).status, 404); // Bayo paying it -> 404.
    assert.equal((await call('GET', `/api/bookings/${reference}`, { token: ada.token })).status, 200); // Ada herself -> 200 (owner unaffected).
    assert.equal((await call('POST', `/api/events/${created.data.id}/tiers`, { token: organizer2.token, body: { name: 'Sneaky', priceCents: 1, capacity: 1 } })).status, 403); // Stranger organizer editing -> 403 FORBIDDEN (organizer ownership rule).
    const mine = await call('GET', '/api/bookings', { token: ada.token }); // Ada's list...
    assert.ok(mine.data.bookings.some((booking) => booking.reference === reference)); // ...contains her booking...
    const bayoMine = await call('GET', '/api/bookings', { token: bayo.token }); // Bayo's list...
    assert.ok(!bayoMine.data.bookings.some((booking) => booking.reference === reference)); // ...does NOT (list privacy, S13).
  }); // End of case.
}); // End of auth suite.
