// =============================================================================
// VibeGate · scripts/demo-build4.js · Build 4 showcase — RENDER & TEST THIS
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// RUN (project root):  npm run demo:build4
// It starts the REAL Build 4 server on a free port and walks the exact story
// in docs/api-examples.md — create, tier, publish, search, book, declined
// payment, successful payment, sell-out, cancel-and-reuse — printing PASS/
// FAIL per step and exiting non-zero if any step fails. To drive it by hand
// instead: npm start, then follow docs/api-examples.md with curl (or import
// docs/hoppscotch/build-4.collection.json). Data is in-memory (Build 4):
// restarting clears it; Build 5 persists to SQLite.
// =============================================================================

// createVibeGateServer — the full wiring (mock gateway; repository injected below).
import { createVibeGateServer } from '../src/server.js';

// createMemoryRepository — injected so the walkthrough is ephemeral/reproducible (never touches data/ticketing.db).
import { createMemoryRepository } from '../src/repositories/memory.js';

// listen(server): bind an ephemeral loopback port; resolve the chosen port.
function listen(server) {
  return new Promise((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise(server.address().port))); // Port 0 = free port assigned by the kernel.
} // End of listen().

// close(server): stop listening; resolve when fully closed.
function close(server) {
  return new Promise((resolvePromise) => server.close(resolvePromise)); // Callback -> promise (always shut down in finally below).
} // End of close().

// --- Boot the real server ------------------------------------------------------------
const server = createVibeGateServer({ repository: createMemoryRepository(), authSecret: 'demo-auth-secret-16chars' }); // Full stack on an ephemeral memory repo (re-runnable story); Build 7: token auth.
const base = `http://127.0.0.1:${await listen(server)}`; // Ephemeral base URL for all fetch steps.
let failures = 0; // Failure count driving the exit code.
const check = (label, ok, detail = '') => { // Record one story beat's verdict.
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`); // PASS/FAIL + optional evidence (status/body excerpt).
  if (!ok) failures += 1; // Failures must reach the exit code.
}; // End of check().

// TOKENS: demo identity key -> signed token from signup (Build 7 contract:
// identity is a verified Bearer token; x-user-id no longer works).
const TOKENS = {}; // Filled by signupUser() before the story steps run.

// signupUser(key, email, role): register one demo account; store its token.
async function signupUser(key, email, role) {
  const response = await fetch(`${base}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: key, email, password: 'password123', role }) }); // Real signup endpoint (scrypt hash + token issued).
  const data = await response.json(); // {token, user} on 201...
  TOKENS[key] = data.token; // ...remembered for call()'s Bearer mapping.
  return response.status; // Status for the signup check line.
} // End of signupUser().

// call(method, path, {user, body}): one API request -> {status, data}.
async function call(method, path, { user, body } = {}) {
  const headers = {}; // Headers for this call.
  if (user !== undefined) headers.authorization = `Bearer ${TOKENS[user]}`; // Verified-token identity (Build 7).
  if (body !== undefined) headers['content-type'] = 'application/json'; // JSON marker for bodies.
  const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); // Real HTTP to the listening server.
  const text = await response.text(); // Whole body as text first...
  try { return { status: response.status, data: JSON.parse(text) }; } catch { return { status: response.status, data: text }; } // ...parsed JSON normally, raw text fallback.
} // End of call().

console.log(`🎟️  VibeGate — Build 4 API walkthrough at ${base}\n`); // Announce the ephemeral server.
try { // The story; finally closes the server whatever happens.
  // 0) Sign up the cast (Build 7 identity) ------------------------------------------------
  const signupStatuses = []; // Signup statuses collected for one summary check.
  signupStatuses.push(await signupUser('org-demo', 'org-demo@test.dev', 'organizer')); // Organizer account...
  signupStatuses.push(await signupUser('ada', 'ada@test.dev', 'attendee')); // ...Ada...
  signupStatuses.push(await signupUser('bayo', 'bayo@test.dev', 'attendee')); // ...Bayo...
  signupStatuses.push(await signupUser('cy', 'cy@test.dev', 'attendee')); // ...and Cy.
  check('Signups issue tokens (201 ×4)', signupStatuses.every((status) => status === 201), signupStatuses.join('/')); // Identities ready (tokens stored).

  // 1) Organizer creates the event (draft) -------------------------------------------
  const created = await call('POST', '/api/events', { user: 'org-demo', body: { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Landmark Centre', startsAt: '2027-12-05T17:00:00.000Z' } }); // S02 via API (future-dated so Build 8's refund policy treats cancelling as ≥7 days out).
  check('POST /api/events -> 201 draft', created.status === 201 && created.data.status === 'draft', `id ${created.data.id}`); // Draft at birth, id minted.
  const eventId = created.data.id; // The event handle for every later call.

  // 2) Publishing with NO tier is refused ----------------------------------------------
  const earlyPublish = await call('POST', `/api/events/${eventId}/publish`, { user: 'org-demo' }); // S04 guard...
  check('POST publish (no tiers) -> 409 INVALID_STATE', earlyPublish.status === 409 && earlyPublish.data.error?.code === 'INVALID_STATE', JSON.stringify(earlyPublish.data.error)); // ...409 with the standard shape.

  // 3) Add the tier, then publish --------------------------------------------------------
  const tier = await call('POST', `/api/events/${eventId}/tiers`, { user: 'org-demo', body: { name: 'General', priceCents: 500000, capacity: 3 } }); // S03: ₦5,000 × 3 seats (small, so the story can sell out).
  check('POST tiers -> 201, sold 0, seatsLeft 3', tier.status === 201 && tier.data.sold === 0 && tier.data.seatsLeft === 3, `tier ${tier.data.id}`); // Tier view correct.
  const published = await call('POST', `/api/events/${eventId}/publish`, { user: 'org-demo' }); // Now sellable...
  check('POST publish -> 200 published', published.status === 200 && published.data.status === 'published'); // ...public.

  // 4) Search finds it ---------------------------------------------------------------------
  const search = await call('GET', '/api/events?city=lagos&sort=price'); // S05 via query params.
  check('GET /api/events?city=lagos&sort=price finds it', search.status === 200 && search.data.events.some((event) => event.id === eventId), `${search.data.events.length} event(s)`); // Listed publicly.

  // 5) Ada books 2 of 3 -----------------------------------------------------------------------
  const adaBooking = await call('POST', '/api/bookings', { user: 'ada', body: { tierId: tier.data.id, quantity: 2 } }); // S06.
  check('POST /api/bookings (Ada ×2) -> 201 pending ₦10,000', adaBooking.status === 201 && adaBooking.data.status === 'pending' && adaBooking.data.amountCents === 1000000, `ref ${adaBooking.data.reference}`); // Pending + whole-cents amount + reference.

  // 6) Declined card: 402, booking stays pending ---------------------------------------------
  const declined = await call('POST', `/api/bookings/${adaBooking.data.reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_declined' } }); // Mock decline...
  const afterDecline = await call('GET', `/api/bookings/${adaBooking.data.reference}`, { user: 'ada' }); // ...booking afterwards...
  check('Declined pay -> 402, still pending (retryable)', declined.status === 402 && afterDecline.data.status === 'pending', declined.data.error?.code); // S07 criterion 2.

  // 7) Valid card: paid --------------------------------------------------------------------------
  const paid = await call('POST', `/api/bookings/${adaBooking.data.reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_success' } }); // Mock success...
  const paidAgain = await call('POST', `/api/bookings/${adaBooking.data.reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_success' } }); // ...and a double-pay attempt...
  check('Valid pay -> paid; paying again -> 409 INVALID_TRANSITION', paid.data.status === 'paid' && paidAgain.status === 409 && paidAgain.data.error?.code === 'INVALID_TRANSITION'); // S07 criteria 1+4.

  // 8) Bayo takes the last seat; Cy is refused ------------------------------------------------------
  const bayoBooking = await call('POST', '/api/bookings', { user: 'bayo', body: { tierId: tier.data.id, quantity: 1 } }); // Bayo: last seat (pending).
  const cyLate = await call('POST', '/api/bookings', { user: 'cy', body: { tierId: tier.data.id, quantity: 1 } }); // Cy: one too many...
  check('Sell-out: Bayo books last seat, Cy -> 409 SOLD_OUT', bayoBooking.status === 201 && cyLate.status === 409 && cyLate.data.error?.code === 'SOLD_OUT'); // S06 sold-out criterion via API.

  // 9) Bayo cancels unpaid; Cy takes the freed seat ----------------------------------------------------
  const bayoCancelled = await call('POST', `/api/bookings/${bayoBooking.data.reference}/cancel`, { user: 'bayo' }); // Unpaid cancel releases the seat...
  const cyBooking = await call('POST', '/api/bookings', { user: 'cy', body: { tierId: tier.data.id, quantity: 1 } }); // ...Cy books it...
  check('Cancel unpaid frees the seat for Cy (201)', bayoCancelled.data.status === 'cancelled' && cyBooking.status === 201, `Cy ref ${cyBooking.data?.reference}`); // Release-and-reuse, end to end.

  // 10) Guards: paid cancel refused, stranger read refused, anonymous refused ------------------------------
  const cancelPaid = await call('POST', `/api/bookings/${adaBooking.data.reference}/cancel`, { user: 'ada' }); // Ada (paid) tries to cancel...
  const strangerRead = await call('GET', `/api/bookings/${adaBooking.data.reference}`, { user: 'bayo' }); // Bayo reads Ada's booking...
  const anonymous = await call('GET', `/api/bookings/${adaBooking.data.reference}`); // No identity at all...
  check('Paid cancel -> refunded 100%; stranger read -> 404 (hidden); anonymous -> 401', cancelPaid.status === 200 && cancelPaid.data.status === 'refunded' && cancelPaid.data.refundCents === 1000000 && strangerRead.status === 404 && anonymous.status === 401); // Build 8 refund + Build 7 privacy in one beat.
} finally { // Always shut the demo server down...
  await close(server); // ...so the script exits promptly (no hanging listener).
} // End of try/finally.
console.log(failures === 0 ? '\nAll Build 4 checks PASS ✓ — drive it by hand with: npm start, then docs/api-examples.md (curl)' : `\n${failures} check(s) FAILED ✗`); // Verdict + the by-hand pointer.
process.exitCode = failures === 0 ? 0 : 1; // Exit code mirrors the verdict (scripts/CI can rely on it).
