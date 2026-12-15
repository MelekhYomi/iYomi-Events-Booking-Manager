// =============================================================================
// VibeGate · api/index.js · Deployment Plan B — Vercel serverless fallback
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: run the WHOLE app as one Vercel Function when the primary
// Fly.io deployment (docs/deployment.md) is unavailable — e.g. no payment
// method for Fly yet. It wires the identical composition root
// (createVibeGateServer) over the in-memory repository and seeds the judge
// accounts + catalogue on cold start, so every judge login works with zero
// infrastructure. PRIMARY mode is unaffected: while vercel.json rewrites
// /api/* to Fly, those rewrites win and this function stays dormant; delete
// the rewrites to flip to Plan B (see the Plan B section of deployment.md).
// HONEST LIMIT: in-memory state is per-instance and resets on cold starts —
// accounts/bookings created mid-assessment can vanish between visits. That
// is exactly why Fly is primary and this is the fallback, not the reverse.
// =============================================================================

// randomBytes — per-instance fallback signing secrets when the Vercel env
// vars are unset (consistent WITHIN the instance, which is all tokens need).
import { randomBytes } from 'node:crypto';

// AUTH_SECRET + TICKET_SECRET — validated config (env on Vercel, else undefined).
import { AUTH_SECRET, TICKET_SECRET } from '../src/config.js';

// createMemoryRepository — the ephemeral store (Plan B has no persistent disk).
import { createMemoryRepository } from '../src/repositories/memory.js';

// createVibeGateServer — the identical composition root the Fly server uses.
import { createVibeGateServer } from '../src/server.js';

// seedJudges — judge accounts + catalogue + sample bookings on cold start.
import { seedJudges } from '../scripts/seed-judges.js';

const authSecret = AUTH_SECRET ?? randomBytes(32).toString('hex'); // Login-token key: env in real use, per-instance random otherwise.
const ticketSecret = TICKET_SECRET ?? randomBytes(32).toString('hex'); // QR-token key: SEPARATE from authSecret (Build 9 rule), same fallback logic.

const repository = createMemoryRepository(); // One ephemeral store per function instance (the Plan B limitation, stated above).
const server = createVibeGateServer({ repository, authSecret, ticketSecret }); // The full stack (services + routes + shell), not listening — Vercel drives it per request.
// NOTE: the maintenance job is deliberately NOT started here — a
// free-running interval would outlive requests in a serverless sandbox;
// expiry still happens lazily on pay/waitlist paths, and Plan B state
// resets on cold start anyway.

let seedError; // Sticky seed failure (surfaced as a clean 500, never a half-seeded app silently serving).
const ready = seedJudges({ repository, authSecret, ticketSecret }) // Seed once per instance...
  .catch((error) => { seedError = error; }); // ...remembering failure instead of rejecting every request with a stack.

// handler(req, res): the Vercel Function entry — wait for the seed, then hand
// the raw Node request/response pair to the app server's request listener.
export default async function handler(req, res) {
  await ready; // Never serve before (or instead of failing) the seed completes.
  if (seedError) { // Seeding failed at cold start...
    console.error('Plan B judge seed failed:', seedError); // ...log the real cause server-side...
    res.writeHead(500, { 'content-type': 'application/json' }); // ...answer the standard shape...
    res.end(JSON.stringify({ error: { code: 'INTERNAL', message: 'Server failed to initialise' } })); // ...with no internals leaked.
    return; // Nothing else to do for this request.
  } // End of seed-failure branch.
  server.emit('request', req, res); // Dispatch into the app (the http.Server is used as a pure request listener here).
} // End of handler().
