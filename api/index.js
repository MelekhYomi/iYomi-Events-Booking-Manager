// =============================================================================
// VibeGate · api/index.js · Deployment — the Vercel serverless entry point
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: run the WHOLE API as one Vercel Function (the primary
// submission deployment — see docs/deployment.md). Routing note (hard-won,
// live-probed 16 Dec 2026): a filesystem catch-all ([...path].js) matched
// only ONE path segment on this deployment, so nested routes
// (/api/auth/login, /api/events/:id) 404d at Vercel's edge. The entry is
// therefore plain api/index.js, and vercel.json carries the splat rewrite
// {"/api/(.*)" -> "/api/index"} which delivers EVERY /api/* request here
// with the ORIGINAL path intact in req.url for our own router to dispatch.
// It wires the identical composition root
// (createVibeGateServer) over the in-memory repository and seeds the judge
// accounts + catalogue on cold start, so every judge login works with zero
// infrastructure and no payment method anywhere.
// HONEST LIMIT: in-memory state is per-instance and resets on cold starts —
// accounts/bookings created mid-assessment can vanish between visits. The
// seeded judge logins and catalogue ALWAYS come back on a fresh instance,
// and the local Node+SQLite server remains the persistent way to run it.
// =============================================================================

// randomBytes — per-instance fallback signing secrets when the Vercel env
// vars are unset (consistent WITHIN the instance, which is all tokens need).
import { randomBytes } from 'node:crypto';

// AUTH_SECRET + TICKET_SECRET — validated config (env on Vercel, else undefined).
import { AUTH_SECRET, TICKET_SECRET } from '../src/config.js';

// createMemoryRepository — the ephemeral store (a Function has no persistent disk).
import { createMemoryRepository } from '../src/repositories/memory.js';

// createVibeGateServer — the identical composition root `npm start` uses.
import { createVibeGateServer } from '../src/server.js';

// seedJudges — judge accounts + catalogue + sample bookings on cold start.
import { seedJudges } from '../scripts/seed-judges.js';

const authSecret = AUTH_SECRET ?? randomBytes(32).toString('hex'); // Login-token key: env in real use, per-instance random otherwise.
const ticketSecret = TICKET_SECRET ?? randomBytes(32).toString('hex'); // QR-token key: SEPARATE from authSecret (Build 9 rule), same fallback logic.

const repository = createMemoryRepository(); // One ephemeral store per function instance (the stated limitation above).
const server = createVibeGateServer({ repository, authSecret, ticketSecret }); // The full stack (services + routes + shell), not listening — Vercel drives it per request.
// requestListener: the app server's own async (req, res) handler, captured once.
// Calling (and AWAITING) it directly — instead of server.emit('request', ...) —
// is load-bearing on Vercel: the platform awaits OUR exported promise and may
// freeze the sandbox as soon as it resolves, so a fire-and-forget emit can be
// frozen mid-response (FUNCTION_INVOCATION_FAILED / hangs that never reproduce
// on a local loopback server, which never freezes anything). Awaiting the
// listener keeps the invocation alive until the response is fully written.
const requestListener = server.listeners('request')[0]; // The single listener createAppServer registered (its async handler).
// NOTE: the maintenance job is deliberately NOT started here — a
// free-running interval would outlive requests in a serverless sandbox;
// expiry still happens lazily on pay/waitlist paths, and state resets on
// cold start anyway. (The local server.js entry point DOES start it.)

let seedError; // Sticky seed failure (surfaced as a clean 500, never a half-seeded app silently serving).
const ready = seedJudges({ repository, authSecret, ticketSecret }) // Seed once per instance...
  .catch((error) => { seedError = error; }); // ...remembering failure instead of rejecting every request with a stack.

// ALIASES: public root routes whose requests arrive here with an /api-
// prefixed path (vercel.json rewrites /health and /openapi.json onto this
// function; depending on the edge's rewrite handling the delivered path may
// be the original root path or the /api-prefixed alias — normalise BOTH ways
// to the app-root route the shell serves). Every other URL passes through
// unchanged: the splat rewrite preserves the original /api/* path, which is
// exactly what our router matches.
const ALIASES = { '/api/health': '/health', '/api/openapi.json': '/openapi.json' };

// normalizeUrl(rawUrl): map an alias path back to its app-root path (query
// string preserved); every other URL passes through unchanged. Unparseable
// input also passes through (the app shell answers it with its own 400).
function normalizeUrl(rawUrl) {
  try { // Parse against a dummy origin to isolate pathname + search...
    const url = new URL(rawUrl, 'http://localhost'); // ...req.url is always origin-relative on Vercel.
    const alias = ALIASES[url.pathname]; // Is this one of the two aliased root routes?
    return alias ? `${alias}${url.search}` : rawUrl; // Aliased: app-root path (+query); otherwise: untouched original.
  } catch { // Malformed URL: hand it to the shell untouched (it owns the 400).
    return rawUrl; // End of fallback.
  } // End of try/catch.
} // End of normalizeUrl().

// handler(req, res): the Vercel Function entry — wait for the seed, normalise
// the two aliased root routes, then hand req/res to the app's listener.
export default async function handler(req, res) {
  await ready; // Never serve before (or instead of failing) the seed completes.
  if (seedError) { // Seeding failed at cold start...
    console.error('Judge seed failed:', seedError); // ...log the real cause server-side...
    res.writeHead(500, { 'content-type': 'application/json' }); // ...answer the standard shape...
    res.end(JSON.stringify({ error: { code: 'INTERNAL', message: 'Server failed to initialise' } })); // ...with no internals leaked.
    return; // Nothing else to do for this request.
  } // End of seed-failure branch.
  req.url = normalizeUrl(req.url); // /api/health -> /health, /api/openapi.json -> /openapi.json (all else untouched).
  await requestListener(req, res); // Dispatch into the app AND await completion (see requestListener note above: never fire-and-forget on Vercel).
} // End of handler().
