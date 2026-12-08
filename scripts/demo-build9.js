// =============================================================================
// VibeGate · scripts/demo-build9.js · Build 9 showcase — QR door check-in
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// RUN: npm run demo:build9
// Starts the real server ephemerally and walks the door story: organizer
// publishes family… (1-seat show) -> Ada books+pays -> QR token minted ->
// staff scan at the WRONG event (refused) -> forged code (refused) ->
// correct door admits -> same code again (duplicate refused with first
// time) -> attendee tries to scan (403) -> security headers verified.
// PASS/FAIL per beat; exit code mirrors the verdict.
// =============================================================================

// createClock — fixed door time so checkedInAt assertions are deterministic.
import { createClock } from '../src/lib/clock.js';

// createMemoryRepository — hermetic store (demo never touches data/).
import { createMemoryRepository } from '../src/repositories/memory.js';

// createVibeGateServer — full wiring (auth + check-in + headers + limiters).
import { createVibeGateServer } from '../src/server.js';

// T0: the frozen demo instant (1 Dec 2026, 09:00 UTC; show is 10 days out).
const T0 = new Date('2026-12-01T09:00:00.000Z');

// clock: the fake clock injected into the server.
const clock = createClock(T0);

// listen(server): bind an ephemeral loopback port; resolve the chosen port.
function listen(server) {
  return new Promise((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise(server.address().port))); // Port 0 = free port.
} // End of listen().

// close(server): stop listening; resolve when fully closed.
function close(server) {
  return new Promise((resolvePromise) => server.close(resolvePromise)); // Callback -> promise (finally below).
} // End of close().

// --- Boot ----------------------------------------------------------------------------
const server = createVibeGateServer({ repository: createMemoryRepository(), authSecret: 'demo-build9-auth-secret', ticketSecret: 'demo-build9-ticket-secret', clock }); // Hermetic stack, known secrets, frozen time.
const base = `http://127.0.0.1:${await listen(server)}`; // Ephemeral base.
let failures = 0; // Failure count -> exit code.
const check = (label, ok, detail = '') => { // Record one door beat.
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`); // Verdict + evidence.
  if (!ok) failures += 1; // Failures reach the exit code.
}; // End of check().
const tokens = {}; // Identity key -> token (filled by signupUser).

// signupUser(key, role): register via the real endpoint; store the token.
async function signupUser(key, role) {
  const response = await fetch(`${base}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: key, email: `${key}@demo9.dev`, password: 'password123', role }) }); // Real signup (scrypt + token).
  tokens[key] = (await response.json()).token; // Remember the credential.
  return response.status; // Status for the signup check.
} // End of signupUser().

// call(method, path, {who, body}): one API request -> {status, data, headers}.
async function call(method, path, { who, body } = {}) {
  const headers = {}; // Headers for this call...
  if (who) headers.authorization = `Bearer ${tokens[who]}`; // ...Bearer token for the named identity.
  if (body !== undefined) headers['content-type'] = 'application/json'; // JSON marker for bodies.
  const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); // Real HTTP.
  const text = await response.text(); // Whole body...
  let data; // Parsed body...
  try { data = text ? JSON.parse(text) : null; } catch { data = text; } // ...JSON normally.
  return { status: response.status, data, headers: response.headers }; // Status + body + headers (header checks below).
} // End of call().

console.log(`🎟️  VibeGate — Build 9 door walkthrough at ${base}\n`); // Announce.
try { // The door story; finally closes the server.
  // 0) Cast signups -------------------------------------------------------------------
  const signups = [await signupUser('org', 'organizer'), await signupUser('ada', 'attendee'), await signupUser('staff', 'staff')]; // Three accounts...
  check('Signups issue tokens', signups.every((status) => status === 201), signups.join('/')); // ...all registered.

  // 1) One-seat show + Ada pays + QR minted --------------------------------------------
  const created = await call('POST', '/api/events', { who: 'org', body: { title: 'Door Show', city: 'Lagos', venue: 'Arena', startsAt: new Date(T0.getTime() + 10 * 24 * 60 * 60 * 1000).toISOString() } }); // Draft (10 days out)...
  const tier = await call('POST', `/api/events/${created.data.id}/tiers`, { who: 'org', body: { name: 'Only Seat', priceCents: 100000, capacity: 1 } }); // ...one seat...
  await call('POST', `/api/events/${created.data.id}/publish`, { who: 'org' }); // ...published.
  const booked = await call('POST', '/api/bookings', { who: 'ada', body: { tierId: tier.data.id, quantity: 1 } }); // Ada books...
  await call('POST', `/api/bookings/${booked.data.reference}/pay`, { who: 'ada', body: { paymentToken: 'tok_success' } }); // ...and pays.
  const minted = await call('GET', `/api/bookings/${booked.data.reference}/ticket-token`, { who: 'ada' }); // QR payload minted for the paid booking...
  const token = minted.data.token; // ...the string the QR encodes...
  check('Paid ticket mints a 3-part QR token (no PII)', minted.status === 200 && token.split('.').length === 3 && !token.includes('ada'), `ref ${booked.data.reference}`); // Shape + privacy spot-check.
  const other = await call('POST', '/api/events', { who: 'org', body: { title: 'Other Show', city: 'Abuja', venue: 'Hall', startsAt: new Date(T0.getTime() + 11 * 24 * 60 * 60 * 1000).toISOString() } }); // A second event (wrong-door target)...
  const otherTier = await call('POST', `/api/events/${other.data.id}/tiers`, { who: 'org', body: { name: 'Seat', priceCents: 50000, capacity: 5 } }); // ...with a tier...
  await call('POST', `/api/events/${other.data.id}/publish`, { who: 'org' }); // ...published (its id exists for the wrong-door check).
  void otherTier; // (tier unused beyond making the second event publishable)

  // 2) Wrong door + forged code refused -----------------------------------------------------
  const wrongDoor = await call('POST', '/api/checkin', { who: 'staff', body: { token, eventId: other.data.id } }); // Right ticket, wrong event...
  check('Wrong-event scan -> 409 WRONG_EVENT', wrongDoor.status === 409 && wrongDoor.data.error.code === 'WRONG_EVENT'); // S14 event matching.
  const forged = `${token.slice(0, -3)}xyz`; // Mangle the signature tail...
  const forgedResult = await call('POST', '/api/checkin', { who: 'staff', body: { token: forged, eventId: created.data.id } }); // ...present the forgery...
  check('Forged code -> 401 INVALID_TICKET', forgedResult.status === 401 && forgedResult.data.error.code === 'INVALID_TICKET'); // S15 forgery refusal.

  // 3) Attendee cannot scan (role gate) ---------------------------------------------------------
  const attendeeScan = await call('POST', '/api/checkin', { who: 'ada', body: { token, eventId: created.data.id } }); // Ada presenting her own QR to the endpoint...
  check('Attendee scan attempt -> 403 FORBIDDEN', attendeeScan.status === 403); // Staff-only door (role checked before signature work matters not — gate is first).

  // 4) Correct door admits; second scan is a duplicate naming the first ------------------------------
  const admitted = await call('POST', '/api/checkin', { who: 'staff', body: { token, eventId: created.data.id } }); // Staff scans at the right door...
  check('Staff scan admits + records time', admitted.status === 200 && admitted.data.status === 'checked_in' && Boolean(admitted.data.checkedInAt), admitted.data.checkedInAt); // S14 happy path.
  const duplicate = await call('POST', '/api/checkin', { who: 'staff', body: { token, eventId: created.data.id } }); // Same code again...
  check('Second scan -> 409 ALREADY_CHECKED_IN with first time', duplicate.status === 409 && duplicate.data.error.code === 'ALREADY_CHECKED_IN' && duplicate.data.error.message.includes(admitted.data.checkedInAt)); // S15 duplicate proof.

  // 5) Security headers on the wire -------------------------------------------------------------------
  const health = await call('GET', '/health'); // Any response carries the policy...
  const csp = health.headers.get('content-security-policy') ?? ''; // ...read its CSP...
  check('CSP + nosniff present (no inline scripts)', csp.includes("script-src 'self'") && !csp.includes('unsafe-inline') && health.headers.get('x-content-type-options') === 'nosniff'); // Hardening verified live.
} finally { // Always shut down...
  await close(server); // ...cleanly (maintenance interval was never started in-process here).
} // End of try/finally.
console.log(failures === 0 ? '\nAll Build 9 checks PASS ✓ — browse it with: npm start, then My Tickets (QR) + Door Check-in (staff)' : `\n${failures} check(s) FAILED ✗`); // Verdict.
process.exitCode = failures === 0 ? 0 : 1; // Exit code mirrors verdict.
