// =============================================================================
// VibeGate · test/planb-vercel.test.js · Deployment Plan B — Vercel fallback
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove the serverless entry (api/index.js) works as a
// judge deployment with NO infrastructure — wrapping its (req, res) handler
// in a loopback http.Server simulates Vercel's invocation model, then we
// walk the core judge journey: seeded catalogue, all-role logins, attendee
// ticket + QR mint, staff check-in. Ephemerality itself (cold-start reset)
// is inherent to in-memory storage and covered by the judge-seed suite.
// =============================================================================

import assert from 'node:assert/strict'; // Strict assertions (failures carry exact diffs).
import { createServer } from 'node:http'; // Loopback server simulating Vercel's function invocation.
import { after, before, describe, it } from 'node:test'; // Server lifecycle + suite structure.
import handler from '../api/index.js'; // The serverless entry under test (seeds itself on import; vercel.json's splat rewrite delivers every /api/* path to it).

let server; // Loopback wrapper server (assigned in before).
let base; // Ephemeral loopback base URL.

before(async () => { // Boot the simulation once for the suite.
  server = createServer(handler); // Vercel calls handler(req, res) per request — same contract here.
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve)); // Ephemeral loopback port.
  base = `http://127.0.0.1:${server.address().port}`; // Base URL for fetch calls.
}); // End of before.

after(async () => { // Teardown: close the wrapper so the test process can exit.
  await new Promise((resolve) => server.close(resolve)); // (No intervals are started by Plan B — see api/index.js.)
}); // End of after.

async function call(method, path, { token, body } = {}) { // Tiny fetch wrapper -> {status, json}.
  const res = await fetch(base + path, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); // One real HTTP call through the handler.
  return { status: res.status, json: await res.json().catch(() => null) }; // Parsed result.
} // End of call().

describe('Plan B serverless entry (api/index.js)', () => {
  it('serves the seeded catalogue with no signup or infrastructure', async () => {
    const res = await call('GET', '/api/events'); // Anonymous catalogue (judge landing view).
    assert.equal(res.status, 200); // The function answered...
    assert.equal(res.json.total, 5); // ...with the cold-start judge seed's five published events.
  }); // End of catalogue test.

  it('logs in every judge role and completes the staff check-in journey', async () => {
    const login = async (email, password) => { // Local helper: login -> {token, user}.
      const res = await call('POST', '/api/auth/login', { body: { email, password } }); // Real login endpoint.
      assert.equal(res.status, 200, `login for ${email} should succeed`); // Credential contract.
      return res.json; // {token, user}.
    }; // End of login helper.
    const organizer = await login('organizer@vibegate.demo', 'VibeGateOrganizer26!'); // Organizer judge.
    const attendee = await login('attendee@vibegate.demo', 'VibeGateAttendee26!'); // Attendee judge (holds the paid sample).
    const staff = await login('staff@vibegate.demo', 'VibeGateStaff26!'); // Staff judge.
    assert.equal(organizer.user.role, 'organizer'); // Roles resolve as documented...
    assert.equal(staff.user.role, 'staff'); // ...(staff included).

    const mine = await call('GET', '/api/bookings', { token: attendee.token }); // Attendee one's tickets (the seeded paid sample).
    assert.equal(mine.status, 200); // Owner read works.
    const held = mine.json.bookings[0]; // The Lagos Tech paid booking.
    assert.equal(held.status, 'paid'); // Door-ready out of the box.

    const ticket = await call('GET', `/api/bookings/${held.reference}/ticket-token`, { token: attendee.token }); // Mint the signed QR payload.
    assert.equal(ticket.status, 200); // Minting works in-instance (secrets consistent per instance).
    const scan = await call('POST', '/api/checkin', { token: staff.token, body: { token: ticket.json.token, eventId: ticket.json.eventId } }); // Staff verifies the claim.
    assert.equal(scan.status, 200); // First scan admits...
    assert.equal(scan.json.status, 'checked_in'); // ...and records the admission.
    const rescan = await call('POST', '/api/checkin', { token: staff.token, body: { token: ticket.json.token, eventId: ticket.json.eventId } }); // Duplicate scan...
    assert.equal(rescan.status, 409); // ...is refused...
    assert.equal(rescan.json.error.code, 'ALREADY_CHECKED_IN'); // ...with the honest door code.
  }); // End of journey test.

  it('answers /health through the same handler', async () => {
    const res = await call('GET', '/health'); // Liveness probe (direct path; handler passes it through).
    assert.equal(res.status, 200); // Alive.
    assert.equal(res.json.status, 'ok'); // Standard payload.
  }); // End of health test.

  it('normalises the /api/health and /api/openapi.json aliases vercel.json rewrites onto', async () => {
    const health = await call('GET', '/api/health'); // vercel.json rewrites public /health -> here.
    assert.equal(health.status, 200); // Alias resolved to the app-root route...
    assert.equal(health.json.status, 'ok'); // ...with the standard payload.
    const spec = await call('GET', '/api/openapi.json'); // vercel.json rewrites public /openapi.json -> here (docs.html fetches that URL).
    assert.equal(spec.status, 200); // Alias resolved...
    assert.equal(typeof spec.json.openapi, 'string'); // ...to the live OpenAPI document (version field present).
    assert.ok(spec.json.paths['/api/events']); // ...carrying the real route table.
  }); // End of alias test.
}); // End of Plan B suite.
