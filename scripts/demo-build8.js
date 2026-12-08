// =============================================================================
// VibeGate · scripts/demo-build8.js · Build 8 showcase — refund, waitlist, expiry
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// RUN: npm run demo:build8
// It starts the real server with a FAKE CLOCK (so refund tiers and expiries
// are deterministic) and walks: publish a 1-seat show -> Ada books+pays ->
// Bayo joins the waitlist -> Ada cancels (100% refund quoted + taken) ->
// Bayo is OFFERED the seat -> Bayo accepts + pays -> a second pending hold
// ages past 15 minutes and the maintenance sweep expires it (seat offered
// onward). PASS/FAIL per beat; exit code mirrors the verdict.
// =============================================================================

// createClock — the controllable time source injected into the server.
import { createClock } from '../src/lib/clock.js';

// createMemoryRepository — hermetic store (the demo never touches data/).
import { createMemoryRepository } from '../src/repositories/memory.js';

// createVibeGateServer — full wiring incl. maintenance job (server.maintenanceJob).
import { createVibeGateServer } from '../src/server.js';

// DAY_MS: one day in ms (refund-boundary arithmetic in the story).
const DAY_MS = 24 * 60 * 60 * 1000;

// T0: the frozen story start (1 Dec 2026, 09:00 UTC — event is 10 days out).
const T0 = new Date('2026-12-01T09:00:00.000Z');

// clock: the fake clock the whole demo manipulates (set/advance between beats).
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
const server = createVibeGateServer({ repository: createMemoryRepository(), authSecret: 'demo-build8-secret-16', clock }); // Real stack, fake time.
const base = `http://127.0.0.1:${await listen(server)}`; // Ephemeral base.
let failures = 0; // Failure count -> exit code.
const check = (label, ok, detail = '') => { // Record one story beat.
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`); // Verdict + evidence.
  if (!ok) failures += 1; // Failures reach the exit code.
}; // End of check().
const tokens = {}; // Identity key -> token (filled by signupUser below).

// signupUser(key, role): register via the real endpoint; store the token.
async function signupUser(key, role) {
  const response = await fetch(`${base}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: key, email: `${key}@demo8.dev`, password: 'password123', role }) }); // Real signup (scrypt + token).
  const data = await response.json(); // {token, user}...
  tokens[key] = data.token; // ...remembered for call()'s Bearer mapping.
  return response.status; // Status for the signup check.
} // End of signupUser().

// call(method, path, {who, body}): one API request -> {status, data}.
async function call(method, path, { who, body } = {}) {
  const headers = {}; // Headers for this call...
  if (who) headers.authorization = `Bearer ${tokens[who]}`; // ...Bearer token for the named identity.
  if (body !== undefined) headers['content-type'] = 'application/json'; // JSON marker for bodies.
  const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); // Real HTTP.
  const text = await response.text(); // Whole body...
  let data; // Parsed body...
  try { data = text ? JSON.parse(text) : null; } catch { data = text; } // ...JSON normally.
  return { status: response.status, data }; // Status + body.
} // End of call().

console.log(`🎟️  VibeGate — Build 8 walkthrough at ${base} (fake clock at ${T0.toISOString()})\n`); // Announce (time matters here!).
try { // The story; finally closes the server.
  // 0) Cast signups -------------------------------------------------------------------
  const signups = [await signupUser('org', 'organizer'), await signupUser('ada', 'attendee'), await signupUser('bayo', 'attendee')]; // Three accounts...
  check('Signups issue tokens', signups.every((status) => status === 201), signups.join('/')); // ...all registered.

  // 1) One-seat show, ten days out -------------------------------------------------------
  const created = await call('POST', '/api/events', { who: 'org', body: { title: 'One Seat Show', city: 'Lagos', venue: 'Arena', startsAt: new Date(T0.getTime() + 10 * DAY_MS).toISOString() } }); // Draft 10 days out...
  const tier = await call('POST', `/api/events/${created.data.id}/tiers`, { who: 'org', body: { name: 'Only Seat', priceCents: 100000, capacity: 1 } }); // ...exactly one seat (₦1,000)...
  await call('POST', `/api/events/${created.data.id}/publish`, { who: 'org' }); // ...published.
  check('Setup: 1-seat published show', tier.status === 201, `event ${created.data.id}`); // Fixture live.

  // 2) Ada books + pays; Bayo queues ---------------------------------------------------------
  const adaBooking = await call('POST', '/api/bookings', { who: 'ada', body: { tierId: tier.data.id, quantity: 1 } }); // Ada holds the seat...
  await call('POST', `/api/bookings/${adaBooking.data.reference}/pay`, { who: 'ada', body: { paymentToken: 'tok_success' } }); // ...and pays.
  const bayoJoin = await call('POST', '/api/waitlist', { who: 'bayo', body: { tierId: tier.data.id, quantity: 1 } }); // Bayo queues #1...
  check('Ada pays; Bayo joins waitlist at #1', bayoJoin.status === 201 && bayoJoin.data.position === 1, `ref ${adaBooking.data.reference}`); // Sold-out queueing works.

  // 3) Ada cancels paid: quote 100%, refund taken, Bayo offered -------------------------------
  const quote = await call('GET', `/api/bookings/${adaBooking.data.reference}/refund-quote`, { who: 'ada' }); // Preview first (UI confirm step)...
  check('Refund quote at 10 days = 100%', quote.data.percent === 100 && quote.data.refundCents === 100000, `${quote.data.refundCents}¢`); // Full tier quote.
  const cancelled = await call('POST', `/api/bookings/${adaBooking.data.reference}/cancel`, { who: 'ada' }); // Cancel for real...
  check('Paid cancel -> refunded + full amount back', cancelled.status === 200 && cancelled.data.status === 'refunded' && cancelled.data.refundCents === 100000); // S09 happy path.
  const bayoEntries = (await call('GET', '/api/waitlist/me', { who: 'bayo' })).data.entries; // Bayo's line now...
  check('Freed seat offered to Bayo (head of line)', bayoEntries[0]?.status === 'offered', `expires ${bayoEntries[0]?.offerExpiresAt}`); // S12 pass-on.

  // 4) Bayo accepts -> pending booking -> pays ---------------------------------------------------
  const accepted = await call('POST', `/api/waitlist/${bayoJoin.data.id}/accept`, { who: 'bayo' }); // Claim the hold...
  const bayoPaid = await call('POST', `/api/bookings/${accepted.data.reference}/pay`, { who: 'bayo', body: { paymentToken: 'tok_success' } }); // ...and pay it...
  check('Bayo accepts + pays the offered seat', accepted.status === 201 && bayoPaid.data.status === 'paid', `ref ${accepted.data.reference}`); // Waitlist-to-paid, end to end.

  // 5) Expiry sweep: a fresh pending hold ages out and the seat frees -----------------------------
  const second = await call('POST', '/api/events', { who: 'org', body: { title: 'Expiry Show', city: 'Abuja', venue: 'Hall', startsAt: new Date(T0.getTime() + 20 * DAY_MS).toISOString() } }); // Second show (20 days out)...
  const tier2 = await call('POST', `/api/events/${second.data.id}/tiers`, { who: 'org', body: { name: 'General', priceCents: 50000, capacity: 5 } }); // ...5 seats...
  await call('POST', `/api/events/${second.data.id}/publish`, { who: 'org' }); // ...published.
  const pending = await call('POST', '/api/bookings', { who: 'ada', body: { tierId: tier2.data.id, quantity: 1 } }); // Ada holds unpaid...
  clock.advance(16 * 60 * 1000); // ...16 minutes pass (past the 15-min hold)...
  const report = await server.maintenanceJob.runOnce(); // ...sweep (the production job).
  const after = await call('GET', `/api/bookings/${pending.data.reference}`, { who: 'ada' }); // Booking afterwards...
  check('Sweep expires stale pending (seat freed)', report.expiredReferences.includes(pending.data.reference) && after.data.status === 'cancelled', `expired: ${report.expiredReferences.join(',')}`); // S10 via the job.
} finally { // Always shut down...
  await close(server); // ...cleanly.
} // End of try/finally.
console.log(failures === 0 ? '\nAll Build 8 checks PASS ✓ — browse it with: npm start (tickets page: refund quotes, offers, countdowns)' : `\n${failures} check(s) FAILED ✗`); // Verdict.
process.exitCode = failures === 0 ? 0 : 1; // Exit code mirrors verdict.
