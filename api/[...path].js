// =============================================================================
// VibeGate · api/[...path].js · Deployment — the Vercel serverless entry point
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: run the WHOLE API as one Vercel Function (the primary
// submission deployment — see docs/deployment.md). The catch-all filename
// [...path] is load-bearing: Vercel routes every /api/* request here with
// the ORIGINAL path intact in req.url, whereas a plain api/index.js would
// only match bare /api. It wires the identical composition root
// (createVibeGateServer) over the in-memory repository and seeds the judge
// accounts + catalogue on cold start, so every judge login works with zero
// infrastructure and no payment method anywhere.
// HONEST LIMIT: in-memory state is per-instance and resets on cold starts —
// accounts/bookings created mid-assessment can vanish between visits. The
// seeded judge logins and catalogue ALWAYS come back on a fresh instance,
// and the local Node+SQLite server remains the persistent way to run it.
// =============================================================================

// TEMPORARY DIAGNOSTIC (remove after the Vercel cold-start cause is known):
// only node:crypto is imported eagerly. Everything else loads inside
// ensureReady()'s try/catch, so ANY import-time or construction-time failure
// on Vercel is caught and echoed in the response body (see die()) instead of
// surfacing as an opaque FUNCTION_INVOCATION_FAILED. History: two structural
// fixes (lazy-sqlite, awaited listener) shipped and the deployed function
// still failed with no local reproduction — this deploy names the real cause.

// randomBytes — per-instance fallback signing secrets when the Vercel env
// vars are unset (consistent WITHIN the instance, which is all tokens need).
import { randomBytes } from 'node:crypto';

// DIAGNOSTIC STATE: the lazily-built stack + the first failure seen (if any).
let requestListener; // The app's async (req, res) listener once built (undefined until ensureReady resolves it).
let bootError; // Sticky first-boot failure (error object from dynamic import / construction / seed).
let bootPromise; // The single in-flight boot (shared by concurrent first requests).

// describeError(error): one-line "Name: message" for the diagnostic echo
// (message only — no stack — so the probe response stays small).
function describeError(error) {
  return `${error?.name ?? 'Error'}: ${error?.message ?? String(error)}`; // Name + message (the actionable part).
} // End of describeError().

// ensureReady(): build the whole stack on first use — dynamically importing
// config/memory/server/seed (in that order, so the echo can name WHICH step
// failed), then seeding the judges. Caches success; caches the first error
// in bootError so every later request reports the same cause instantly.
async function ensureReady() {
  if (requestListener) return; // Already booted: fast path.
  if (bootError) throw bootError; // Already failed: rethrow the remembered cause.
  bootPromise ??= (async () => { // Build once (concurrent first requests share this promise).
    try { // Every step guarded: any throw becomes bootError (diagnostic echo).
      const { AUTH_SECRET, TICKET_SECRET } = await import('../src/config.js'); // Step 1: validated env config.
      const authSecret = AUTH_SECRET ?? randomBytes(32).toString('hex'); // Login-token key: env in real use, per-instance random otherwise.
      const ticketSecret = TICKET_SECRET ?? randomBytes(32).toString('hex'); // QR-token key: SEPARATE from authSecret (Build 9 rule), same fallback logic.
      const { createMemoryRepository } = await import('../src/repositories/memory.js'); // Step 2: the ephemeral store.
      const repository = createMemoryRepository(); // One store per function instance (the stated limitation above).
      const { createVibeGateServer } = await import('../src/server.js'); // Step 3: the composition root.
      const server = createVibeGateServer({ repository, authSecret, ticketSecret }); // Not listening — Vercel drives it per request.
      requestListener = server.listeners('request')[0]; // Capture the app's async listener (awaited per request below).
      const { seedJudges } = await import('../scripts/seed-judges.js'); // Step 4: the judge seed.
      await seedJudges({ repository, authSecret, ticketSecret }); // Seed accounts + catalogue + samples once per instance.
    } catch (error) { // Any step failed...
      bootError = error; // ...remember the FIRST cause...
      throw error; // ...and surface it to the waiting handler (die() echoes it).
    } // End of boot guard.
  })(); // End of boot IIFE.
  await bootPromise; // Wait for the shared boot to settle (success leaves requestListener set).
} // End of ensureReady().

// die(res, stage, error): TEMPORARY DIAGNOSTIC response — echoes the real
// failure (stage + message + node version) so one probe names the Vercel
// cause. Removed (with this whole restructure) once the fix lands.
function die(res, stage, error) {
  console.error(`[DIAG] boot failed at ${stage}:`, error); // Full error (incl. stack) in Vercel's runtime log.
  if (res.headersSent) { res.destroy(error); return; } // Too late for headers: drop the connection honestly.
  res.writeHead(500, { 'content-type': 'application/json' }); // Diagnostic status...
  res.end(JSON.stringify({ diag: true, stage, error: describeError(error), node: process.version })); // ...with the actionable echo.
} // End of die().

// ALIASES: internal paths vercel.json rewrites the two public root routes
// onto, so this catch-all Function serves them: GET /health and
// GET /openapi.json live at the app root in app.js/routes.js, but Vercel
// only routes /api/* to Functions — hence the /api-prefixed aliases here.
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

// handler(req, res): the Vercel Function entry — boot (once), normalise the
// two aliased root routes, then dispatch into the app's listener and AWAIT it
// (the platform may freeze the sandbox when our promise resolves, so the
// invocation must stay open until the response completes). Every failure
// routes to die() — TEMPORARY DIAGNOSTIC, removed with the restructure.
export default async function handler(req, res) {
  try { // Guard the whole dispatch: anything escaping becomes the diagnostic echo.
    await ensureReady(); // Never serve before (or instead of failing) the boot completes.
    req.url = normalizeUrl(req.url); // /api/health -> /health, /api/openapi.json -> /openapi.json (all else untouched).
    await requestListener(req, res); // Awaited: response fully written before our promise resolves.
  } catch (error) { // Boot or dispatch failure...
    die(res, bootError ? 'boot' : 'dispatch', error); // ...echoed (temporary diagnostic) instead of an opaque invocation failure.
  } // End of handler guard.
} // End of handler().
