// =============================================================================
// VibeGate · test/build9.test.js · Build 9 — QR check-in, headers, rate limits
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove S14/S15/S16 at the door — signed tokens (no PII,
// tamper/forgery refused), happy check-in, duplicate + simultaneous-scan
// exactly-once, wrong-event/role/cancelled refusals, security headers on
// the wire, and login throttling. Run: npm test
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// after/before/describe/it — server lifecycle + structure.
import { after, before, describe, it } from 'node:test';
// createClock — deterministic check-in timestamps.
import { createClock } from '../src/lib/clock.js';
// signTicketToken/verifyTicketToken — direct unit coverage of the QR payload.
import { signTicketToken, verifyTicketToken } from '../src/lib/ticketToken.js';
// createRateLimiter — direct unit coverage of throttle windows.
import { createRateLimiter } from '../src/lib/rateLimit.js';
// createSqliteRepository — hermetic store for the HTTP suite.
import { createSqliteRepository } from '../src/repositories/sqlite.js';
// createVibeGateServer — full wiring incl. check-in service + limiters.
import { createVibeGateServer } from '../src/server.js';

// TEST secrets (≥16 chars as both token libs require): distinct by design.
const AUTH_SECRET = 'build9-auth-secret-16';
const TICKET_SECRET = 'build9-ticket-secret-16';

// Suite state: server + base + tokens (assigned in before()).
let server; // The API server under test.
let base; // http://127.0.0.1:<ephemeral>.
let tokens; // Identity key -> token ({org, ada, staff}).

// listen(server): bind an ephemeral loopback port; resolve the chosen port.
function listen(server) {
  return new Promise((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise(server.address().port))); // Port 0 = kernel-assigned.
} // End of listen().

// close(server): stop listening; resolve when fully closed.
function close(server) {
  return new Promise((resolvePromise) => server.close(resolvePromise)); // Callback -> promise (teardown).
} // End of close().

// call(method, path, {who, body, rawHeaders}): one request -> {status, data, headers}.
async function call(method, path, { who, body, rawHeaders } = {}) {
  const headers = { ...(rawHeaders ?? {}) }; // Caller headers (forged auth probes etc.)...
  if (who) headers.authorization = `Bearer ${tokens[who]}`; // ...plus Bearer identity when named.
  if (body !== undefined) headers['content-type'] = 'application/json'; // JSON marker for bodies.
  const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); // Real HTTP.
  const text = await response.text(); // Whole body...
  let data; // Parsed body...
  try { data = text ? JSON.parse(text) : null; } catch { data = text; } // ...JSON normally.
  return { status: response.status, data, headers: response.headers }; // Status + body + headers (header assertions need them).
} // End of call().

// signupUser(key, role): register + store the token under `key`.
async function signupUser(key, role) {
  const response = await fetch(`${base}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: key, email: `${key}-b9@test.dev`, password: 'password123', role }) }); // Real signup...
  const data = await response.json(); // ...{token,user}...
  tokens[key] = data.token; // ...remembered for call()'s Bearer mapping.
} // End of signupUser().

// makePaidBooking(startsAt): published 1-tier event + Ada paid booking + QR token.
// Returns {event, tier, booking, token} — the standard door-ready fixture.
async function makePaidBooking(startsAt = '2030-01-01T17:00:00.000Z') {
  const created = await call('POST', '/api/events', { who: 'org', body: { title: 'Door Show', city: 'Lagos', venue: 'Arena', startsAt } }); // Draft...
  const tier = await call('POST', `/api/events/${created.data.id}/tiers`, { who: 'org', body: { name: 'General', priceCents: 100000, capacity: 10 } }); // ...tier...
  await call('POST', `/api/events/${created.data.id}/publish`, { who: 'org' }); // ...published.
  const booked = await call('POST', '/api/bookings', { who: 'ada', body: { tierId: tier.data.id, quantity: 1 } }); // Ada books...
  await call('POST', `/api/bookings/${booked.data.reference}/pay`, { who: 'ada', body: { paymentToken: 'tok_success' } }); // ...and pays (QR issuable only now).
  const minted = await call('GET', `/api/bookings/${booked.data.reference}/ticket-token`, { who: 'ada' }); // Mint the QR payload...
  assert.equal(minted.status, 200); // Fixture precondition: paid tickets mint.
  return { event: created.data, tier: tier.data, booking: booked.data, token: minted.data.token }; // Everything the door cases need.
} // End of makePaidBooking().

// Suite: ticket-token units (payload shape, tamper, alg, skew, secret rules).
describe('ticketToken units', () => {
  // Case: round-trip carries ONLY reference + issued-at (no PII by construction).
  it('mints a minimal {ref, iat} payload and verifies it', () => {
    const token = signTicketToken('ABCD2345', TICKET_SECRET, { now: () => 1_700_000_000_000 }); // Fixed clock...
    const claims = verifyTicketToken(token, TICKET_SECRET, { now: () => 1_700_000_000_000 }); // ...verify at the same instant...
    assert.equal(claims.reference, 'ABCD2345'); // ...reference intact...
    assert.equal(claims.issuedAt.getTime(), 1_700_000_000_000); // ...iat preserved (seconds->Date).
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()); // Decode the payload segment directly...
    assert.deepEqual(Object.keys(payload).sort(), ['iat', 'ref']); // ...exactly two claims — no name/email/price can ride in a QR (S15 privacy).
  }); // End of case.

  // Case: tampering, wrong secret, alg:none and future-iat all verify as null.
  it('rejects tampered, wrong-secret, alg-none and future-dated tokens', () => {
    const token = signTicketToken('ABCD2345', TICKET_SECRET, { now: () => 1_700_000_000_000 }); // Genuine token...
    const tamperedPayload = `${token.split('.')[0]}.${Buffer.from(JSON.stringify({ ref: 'EFGH2345', iat: 1700000000 })).toString('base64url')}.${token.split('.')[2]}`; // Swapped payload, kept signature...
    assert.equal(verifyTicketToken(tamperedPayload, TICKET_SECRET, { now: () => 1_700_000_000_000 }), null); // ...signature no longer matches: null.
    assert.equal(verifyTicketToken(token, 'a-different-secret-16chars', { now: () => 1_700_000_000_000 }), null); // Wrong key: null.
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url'); // Local encoder for the forgery...
    const noneToken = `${encode({ alg: 'none', typ: 'VibeGateTicket' })}.${encode({ ref: 'ABCD2345', iat: 1700000000 })}.`;
    assert.equal(verifyTicketToken(noneToken, TICKET_SECRET, { now: () => 1_700_000_000_000 }), null); // alg:none refused pre-signature.
    const future = signTicketToken('ABCD2345', TICKET_SECRET, { now: () => 1_700_000_000_000 + 3_600_000 }); // Minted 1h "ahead"...
    assert.equal(verifyTicketToken(future, TICKET_SECRET, { now: () => 1_700_000_000_000 }), null); // ...beyond 5-min skew: null (no pre-minted tickets).
  }); // End of case.

  // Case: short secrets are refused at mint AND verify time (TypeError).
  it('refuses short signing secrets', () => {
    assert.throws(() => signTicketToken('ABCD2345', 'short'), TypeError); // Mint guard.
    assert.throws(() => verifyTicketToken('a.b.c', 'short'), TypeError); // Verify guard (same rule both ways).
  }); // End of case.
}); // End of token units.

// Suite: rate limiter units (sliding window semantics).
describe('rateLimiter units', () => {
  // Case: window fills, refuses with retry hint, then ages out and allows again.
  it('allows up to the limit, refuses with retry hint, then recovers after the window', () => {
    let nowMs = 1_000_000; // Mutable fake-past...
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000, now: () => nowMs }); // 3/min budget...
    assert.equal(limiter.check('login:1.2.3.4').allowed, true); // 1st...
    assert.equal(limiter.check('login:1.2.3.4').allowed, true); // 2nd...
    const third = limiter.check('login:1.2.3.4'); // 3rd (last allowed)...
    assert.equal(third.allowed, true); // ...allowed...
    assert.equal(third.remaining, 0); // ...budget now exhausted.
    const fourth = limiter.check('login:1.2.3.4'); // 4th inside the window...
    assert.equal(fourth.allowed, false); // ...refused...
    assert.ok(fourth.retryAfterSeconds >= 1); // ...with a retry hint (≥1s).
    assert.equal(limiter.check('login:9.9.9.9').allowed, true); // Other keys have independent budgets.
    nowMs += 61_000; // Window slides past all three attempts...
    assert.equal(limiter.check('login:1.2.3.4').allowed, true); // ...budget replenished.
    limiter.reset('login:1.2.3.4'); // Manual reset (tests/admin)...
    assert.equal(limiter.check('login:1.2.3.4').remaining, 2); // ...full budget again (3-1 used by this check).
  }); // End of case.
}); // End of limiter units.

// Suite: door behaviour over HTTP (S14/S15) + headers + throttling.
describe('check-in door (Build 9)', () => {
  // Fixture: full server, fake clock, three accounts (organizer/attendee/staff).
  before(async () => {
    const clock = createClock(new Date('2026-12-01T09:00:00.000Z')); // Deterministic door time.
    server = createVibeGateServer({ repository: createSqliteRepository({ path: ':memory:' }), authSecret: AUTH_SECRET, ticketSecret: TICKET_SECRET, clock }); // Hermetic stack, known secrets.
    base = `http://127.0.0.1:${await listen(server)}`; // Ephemeral base...
    tokens = {}; // Token jar...
    await signupUser('org', 'organizer'); // ...organizer...
    await signupUser('ada', 'attendee'); // ...attendee Ada...
    await signupUser('staff', 'staff'); // ...door staff.
  }); // End of before().

  // Teardown: close the server.
  after(async () => {
    await close(server); // Graceful shutdown.
  }); // End of after().

  // Case: QR tokens issue only for paid bookings (pending refused, paid minted).
  it('issues QR tokens only after payment', async () => {
    const created = await call('POST', '/api/events', { who: 'org', body: { title: 'Token Show', city: 'Lagos', venue: 'Arena', startsAt: '2030-01-01T17:00:00.000Z' } }); // Show...
    const tier = await call('POST', `/api/events/${created.data.id}/tiers`, { who: 'org', body: { name: 'General', priceCents: 100000, capacity: 10 } }); // ...tier...
    await call('POST', `/api/events/${created.data.id}/publish`, { who: 'org' }); // ...published.
    const booked = await call('POST', '/api/bookings', { who: 'ada', body: { tierId: tier.data.id, quantity: 1 } }); // Ada books (pending)...
    const early = await call('GET', `/api/bookings/${booked.data.reference}/ticket-token`, { who: 'ada' }); // Mint attempt pre-pay...
    assert.equal(early.status, 409); // ...refused...
    assert.equal(early.data.error.code, 'INVALID_STATE'); // ...unpaid tickets have no QR.
    await call('POST', `/api/bookings/${booked.data.reference}/pay`, { who: 'ada', body: { paymentToken: 'tok_success' } }); // Pay...
    const minted = await call('GET', `/api/bookings/${booked.data.reference}/ticket-token`, { who: 'ada' }); // ...mint now...
    assert.equal(minted.status, 200); // ...200...
    assert.equal(minted.data.token.split('.').length, 3); // ...three-segment signed token.
  }); // End of case.

  // Case (S14): staff scan admits a paid ticket at its own event and records the time.
  it('admits a valid ticket at the right event (staff only, recorded time)', async () => {
    const { event, booking, token } = await makePaidBooking(); // Door-ready fixture...
    const result = await call('POST', '/api/checkin', { who: 'staff', body: { token, eventId: event.id } }); // Staff scans...
    assert.equal(result.status, 200); // ...admitted...
    assert.equal(result.data.status, 'checked_in'); // ...state recorded...
    assert.ok(result.data.checkedInAt); // ...with the admission timestamp...
    assert.equal(result.data.reference, booking.reference); // ...for this booking.
    assert.equal((await call('GET', `/api/bookings/${booking.reference}`, { who: 'ada' })).data.status, 'checked_in'); // Attendee view agrees (persisted).
  }); // End of case.

  // Case (S15): the same code scanned again is a duplicate naming the first scan.
  it('rejects a second scan as ALREADY_CHECKED_IN with the first time', async () => {
    const { event, token } = await makePaidBooking(); // Fresh paid ticket...
    const first = await call('POST', '/api/checkin', { who: 'staff', body: { token, eventId: event.id } }); // First scan admits...
    assert.equal(first.status, 200); // ...200...
    const second = await call('POST', '/api/checkin', { who: 'staff', body: { token, eventId: event.id } }); // Second scan...
    assert.equal(second.status, 409); // ...409...
    assert.equal(second.data.error.code, 'ALREADY_CHECKED_IN'); // ...named duplicate...
    assert.ok(second.data.error.message.includes(first.data.checkedInAt)); // ...message carries the FIRST admission time (staff can log it).
  }); // End of case.

  // Case (S15): simultaneous scans admit exactly one person.
  it('admits exactly one of 10 simultaneous scans of the same code', async () => {
    const { event, token } = await makePaidBooking(); // One paid ticket...
    const results = await Promise.all(Array.from({ length: 10 }, () => call('POST', '/api/checkin', { who: 'staff', body: { token, eventId: event.id } }))); // 10 parallel door attempts...
    const admitted = results.filter((result) => result.status === 200); // Winners...
    const duplicates = results.filter((result) => result.status === 409 && result.data.error.code === 'ALREADY_CHECKED_IN'); // ...and duplicate refusals...
    assert.equal(admitted.length, 1); // ...exactly one admission (CAS claim)...
    assert.equal(duplicates.length, 9); // ...nine honest duplicates.
  }); // End of case.

  // Case (S15): forged/edited/wrong-secret codes are INVALID_TICKET (401), nothing admitted.
  it('rejects forged, edited and wrongly-signed codes as INVALID_TICKET', async () => {
    const { event, booking, token } = await makePaidBooking(); // Real ticket...
    const forgedPayload = `${token.split('.')[0]}.${Buffer.from(JSON.stringify({ ref: booking.reference, iat: 1700000000 })).toString('base64url')}.${token.split('.')[2]}`; // Edited payload, kept signature...
    const forged = await call('POST', '/api/checkin', { who: 'staff', body: { token: forgedPayload, eventId: event.id } }); // ...presented...
    assert.equal(forged.status, 401); // ...401...
    assert.equal(forged.data.error.code, 'INVALID_TICKET'); // ...named invalid (no oracle beyond that).
    const wrongSecret = signTicketToken(booking.reference, 'build9-wrong-secret-16'); // Signed by another key...
    assert.equal((await call('POST', '/api/checkin', { who: 'staff', body: { token: wrongSecret, eventId: event.id } })).status, 401); // ...also 401.
    assert.equal((await call('POST', '/api/checkin', { who: 'staff', body: { token: 'totally-made-up', eventId: event.id } })).data.error.code, 'INVALID_TICKET'); // Made-up string: same refusal.
    assert.equal((await call('GET', `/api/bookings/${booking.reference}`, { who: 'ada' })).data.status, 'paid'); // Booking untouched by all forgery attempts.
  }); // End of case.

  // Case (S14/S15): wrong-event doors and cancelled tickets are refused distinctly.
  it('refuses wrong-event scans (WRONG_EVENT) and cancelled tickets (INVALID_STATE)', async () => {
    const first = await makePaidBooking(); // Ticket for event A...
    const second = await makePaidBooking(); // ...and a second event B (different id).
    const wrongDoor = await call('POST', '/api/checkin', { who: 'staff', body: { token: first.token, eventId: second.event.id } }); // A's ticket at B's door...
    assert.equal(wrongDoor.status, 409); // ...409...
    assert.equal(wrongDoor.data.error.code, 'WRONG_EVENT'); // ...named mismatch.
    const cancelledSetup = await makePaidBooking(); // Another paid ticket...
    await call('POST', `/api/bookings/${cancelledSetup.booking.reference}/cancel`, { who: 'ada' }); // ...refunded/cancelled by Ada (far-future event -> refunded)...
    const deadTicket = await call('POST', '/api/checkin', { who: 'staff', body: { token: cancelledSetup.token, eventId: cancelledSetup.event.id } }); // Its (still well-signed) QR at the door...
    assert.equal(deadTicket.status, 409); // ...409...
    assert.equal(deadTicket.data.error.code, 'INVALID_STATE'); // ...status refuses entry even though the signature is genuine.
  }); // End of case.

  // Case (S14): only staff may check in — attendee 403, anonymous 401.
  it('gates check-in to staff accounts', async () => {
    const { event, token } = await makePaidBooking(); // Door-ready ticket...
    assert.equal((await call('POST', '/api/checkin', { who: 'ada', body: { token, eventId: event.id } })).status, 403); // Attendee scanning -> FORBIDDEN (role gate).
    assert.equal((await call('POST', '/api/checkin', { body: { token, eventId: event.id } })).status, 401); // Anonymous -> UNAUTHENTICATED.
  }); // End of case.

  // Case: security headers ride every response (API + static), CSP without inline script.
  it('sends CSP (self, no inline), nosniff and referrer policy on API and static responses', async () => {
    const health = await call('GET', '/health'); // JSON path...
    const csp = health.headers.get('content-security-policy') ?? ''; // CSP header value...
    assert.ok(csp.includes("script-src 'self'")); // Scripts: same-origin only...
    assert.ok(!csp.includes('unsafe-inline')); // ...and NEVER inline (the XSS backstop).
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff'); // Sniffing disabled.
    assert.ok(health.headers.get('referrer-policy')); // Referrer policy present.
    const css = await fetch(`${base}/css/styles.css`); // Static path...
    assert.ok((css.headers.get('content-security-policy') ?? '').includes("default-src 'self'")); // ...same policy on files too.
    await css.text(); // Drain.
  }); // End of case.

  // Case: login throttling — 10/min/IP allowed through to credential checks, then 429.
  it('rate-limits login attempts per IP (429 after the budget)', async () => {
    let lastStatus = null; // Final attempt's status (the assertion target).
    for (let attempt = 1; attempt <= 11; attempt += 1) { // 11 rapid wrong-password logins (same IP by construction)...
      const result = await call('POST', '/api/auth/login', { body: { email: 'nobody@test.dev', password: 'wrong-password' } }); // ...each hits the limiter first...
      if (attempt <= 10) assert.equal(result.status, 401, `attempt ${attempt} should reach credential check`); // ...first ten: real 401s...
      lastStatus = result.status; // ...track the latest...
      if (attempt === 11) assert.equal(result.data.error.code, 'RATE_LIMITED'); // ...eleventh: throttled code.
    } // End of attempt loop.
    assert.equal(lastStatus, 429); // Budget exhausted -> 429 (not another credential verdict).
  }); // End of case (kept last: it consumes this suite IP's login budget).
}); // End of door suite.
