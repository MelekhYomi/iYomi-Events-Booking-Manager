// =============================================================================
// VibeGate · scripts/demo-build10.js · Build 10 showcase — pagination + hardening
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// RUN: npm run demo:build10
// Starts the real server ephemerally, seeds a deterministic bulk catalogue
// into a throwaway in-memory-backed... (SQLite :memory: via repository injection
// is not used here; the server wires its configured store — this demo instead
// seeds through the PUBLIC API so it exercises exactly what a client sees),
// then walks: paginated search (defaults/cap/validation), draft-waitlist
// refusal, and a concurrent-join race. PASS/FAIL per beat; exit code mirrors it.
// =============================================================================

import { createMemoryRepository } from '../src/repositories/memory.js'; // Hermetic store (demo never touches data/).
import { createVibeGateServer } from '../src/server.js'; // Full wiring (auth + pagination + waitlist).

function listen(server) { // Bind an ephemeral loopback port; resolve the chosen port.
  return new Promise((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise(server.address().port))); // Port 0 = kernel-assigned.
} // End of listen().

function close(server) { // Stop listening; resolve when fully closed.
  return new Promise((resolvePromise) => server.close(resolvePromise)); // Callback -> promise (finally below).
} // End of close().

const server = createVibeGateServer({ repository: createMemoryRepository(), authSecret: 'demo-build10-auth-secret', ticketSecret: 'demo-build10-ticket-secret' }); // Hermetic stack.
const base = `http://127.0.0.1:${await listen(server)}`; // Ephemeral base.
let failures = 0; // Failure count -> exit code.
const tokens = {}; // Identity key -> token.

function check(label, ok, detail = '') { // Record one verdict line.
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`); // Verdict + evidence.
  if (!ok) failures += 1; // Failures reach the exit code.
} // End of check().

async function signupUser(key, role) { // Register one demo account; store its token.
  const response = await fetch(`${base}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: key, email: `${key}@demo10.dev`, password: 'password123', role }) }); // Real signup.
  tokens[key] = (await response.json()).token; // Remember the credential.
  return response.status; // Status for the signup check.
} // End of signupUser().

async function call(method, path, { who, body } = {}) { // One API request -> {status, data}.
  const headers = {}; // Headers for this call...
  if (who) headers.authorization = `Bearer ${tokens[who]}`; // ...Bearer token for the named identity.
  if (body !== undefined) headers['content-type'] = 'application/json'; // JSON marker for bodies.
  const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); // Real HTTP.
  const text = await response.text(); // Whole body...
  let data; // Parsed body...
  try { data = text ? JSON.parse(text) : null; } catch { data = text; } // ...JSON normally.
  return { status: response.status, data }; // Status + body.
} // End of call().

console.log(`🎟️  VibeGate — Build 10 walkthrough at ${base}\n`); // Announce.
try { // The story; finally closes the server.
  check('Signups issue tokens', [await signupUser('org', 'organizer'), await signupUser('ada', 'attendee'), await signupUser('bayo', 'attendee')].every((s) => s === 201)); // Cast ready.

  // Seed 25 published events through the API (small, fast, deterministic order by date).
  for (let i = 1; i <= 25; i += 1) { // Events #1..#25...
    const created = await call('POST', '/api/events', { who: 'org', body: { title: `Bulk10 Show #${i}`, city: 'Lagos', venue: 'Arena', startsAt: new Date(Date.UTC(2027, 0, i, 18)).toISOString() } }); // ...draft i (Jan 2027, day i)...
    await call('POST', `/api/events/${created.data.id}/tiers`, { who: 'org', body: { name: 'General', priceCents: 100000, capacity: 10 } }); // ...one tier...
    await call('POST', `/api/events/${created.data.id}/publish`, { who: 'org' }); // ...published.
  } // End of seed loop.

  // Pagination contract over HTTP.
  const page1 = await call('GET', '/api/events?sort=date'); // Defaults...
  check('Default page = 20 of 25 with total/limit/offset', page1.data.events.length === 20 && page1.data.total === 25 && page1.data.limit === 20 && page1.data.offset === 0); // Build 10 envelope.
  const page2 = await call('GET', '/api/events?sort=date&offset=20'); // Second page...
  check('Offset 20 returns the final 5', page2.data.events.length === 5 && page2.data.offset === 20); // Tail slice.
  const capped = await call('GET', '/api/events?limit=500'); // Over-large limit...
  check('Limit clamps to the 100 maximum', capped.data.limit === 100); // Cap, not error.
  const invalid = await call('GET', '/api/events?limit=0'); // Invalid paging...
  check('limit=0 -> 400 VALIDATION', invalid.status === 400 && invalid.data.error.code === 'VALIDATION'); // Server-judged validity.

  // Draft-event waitlist refusal (Build 10 hardening).
  const draft = await call('POST', '/api/events', { who: 'org', body: { title: 'Draft Queue', city: 'Lagos', venue: 'Arena', startsAt: '2027-02-01T18:00:00.000Z' } }); // Draft (never published)...
  const draftTier = await call('POST', `/api/events/${draft.data.id}/tiers`, { who: 'org', body: { name: 'General', priceCents: 100000, capacity: 1 } }); // ...with a tier...
  const draftJoin = await call('POST', '/api/waitlist', { who: 'ada', body: { tierId: draftTier.data.id, quantity: 1 } }); // Ada tries to queue for the draft...
  check('Draft-event waitlist join -> 409 INVALID_STATE', draftJoin.status === 409 && draftJoin.data.error.code === 'INVALID_STATE'); // Hardening proof.

  // Concurrent duplicate joins: exactly one wins.
  const first = (await call('GET', '/api/events?limit=1&sort=date')).data.events[0]; // First published event (date order)...
  const firstTierId = first.tiers[0].id; // ...its tier (fill it first so joining is legal)...
  await call('POST', '/api/bookings', { who: 'ada', body: { tierId: firstTierId, quantity: 10 } }); // ...Ada books all 10 seats (sold out now)...
  const attempts = await Promise.all(Array.from({ length: 5 }, () => call('POST', '/api/waitlist', { who: 'bayo', body: { tierId: firstTierId, quantity: 1 } }))); // Bayo fires 5 simultaneous joins...
  const wins = attempts.filter((a) => a.status === 201).length; // Winners...
  const dupes = attempts.filter((a) => a.status === 409 && a.data.error?.code === 'ALREADY_ON_WAITLIST').length; // ...and duplicate refusals.
  check('Concurrent joins: exactly 1 created, 4 ALREADY_ON_WAITLIST', wins === 1 && dupes === 4, `${wins}/${dupes}`); // Store backstop proof.
} finally { // Always shut down...
  await close(server); // ...cleanly.
} // End of try/finally.
console.log(failures === 0 ? '\nAll Build 10 checks PASS ✓ — browse it with: npm start, then page through the home catalogue (npm run seed:bulk for thousands more)' : `\n${failures} check(s) FAILED ✗`); // Verdict.
process.exitCode = failures === 0 ? 0 : 1; // Exit code mirrors verdict.
