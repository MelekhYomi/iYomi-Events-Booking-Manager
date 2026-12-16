// =============================================================================
// VibeGate · src/server.js · Build 3 — composition root + entry point
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: WIRE layers together and (when run directly) start
// listening. It contains no business rules and no routing decisions — it
// constructs services over an injected repository/gateway, registers their
// routes, hands the router to the HTTP shell (app.js), and listens. The
// pattern — one composition root, injectable parts — is what let Build 5
// swap memory->SQLite by changing ONE default line below.
// =============================================================================

// pathToFileURL — compare "am I the main module?" without path-separator bugs.
import { pathToFileURL } from 'node:url';

// createAppServer — the HTTP shell (app.js): dispatch, static files, errors.
import { createAppServer } from './http/app.js';

// Router — the route table (router.js) this server dispatches through.
import { Router } from './http/router.js';

// PORT + DATABASE_PATH + AUTH_SECRET + TICKET_SECRET — validated environment config (config.js).
import { AUTH_SECRET, DATABASE_PATH, PORT, TICKET_SECRET } from './config.js';

// randomBytes — per-boot fallback signing secret when AUTH_SECRET is unset (dev only).
import { randomBytes } from 'node:crypto';

// createMemoryRepository — the in-memory data store. This is imported EAGERLY
// (it is dependency-free) because it backs the no-argument default below; the
// SQLite store is loaded LAZILY inside defaultRepository() instead, so that
// merely importing this module — as the Vercel serverless entry does — never
// evaluates node:sqlite or reads schema.sql at cold start (the bundler does
// not trace files loaded via readFileSync, and the experimental sqlite driver
// has no business in a function that never opens a database file).
import { createMemoryRepository } from './repositories/memory.js';

// createMockPaymentGateway — the pretend payment provider (tok_success pays).
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';

// createEventService / createBookingService — the business-rule layer (Build 4),
// each constructed over the injected repository/gateway.
import { createEventService } from './services/eventService.js';
import { createBookingService } from './services/bookingService.js';

// createAuthService — accounts (Build 7): signup/login/me over the repository.
import { createAuthService } from './services/authService.js';

// registerApiRoutes — attaches every REST endpoint to a router (translation + guards).
import { registerApiRoutes } from './http/routes.js';

// systemClock — default time source threaded into booking/seat/waitlist services + the maintenance job.
import { systemClock } from './lib/clock.js';

// createSeatService / createWaitlistService — Build 8 seat movements + queue rules.
import { createSeatService } from './services/seatService.js';
import { createWaitlistService } from './services/waitlistService.js';

// createMaintenanceJob — expiry sweeps (offer lapse + pending-hold expiry), started by startServer.
import { createMaintenanceJob } from './jobs/maintenance.js';

// createCheckinService — door admissions over signed QR tokens (Build 9).
import { createCheckinService } from './services/checkinService.js';

// defaultRepository(): the repository used when the caller injects none.
// Called ONLY from the entry-point path (startServer / the bottom guard):
// when this module is the main module (`node src/server.js`, i.e. `npm start`)
// the default is the persistent SQLite file — dynamically imported so the
// sqlite driver and its schema.sql read happen on demand, never at import.
// When this module is merely IMPORTED (tests, demos, the Vercel function),
// a dependency-free memory repository is the default instead. Returns a
// promise because the sqlite branch needs the dynamic import to resolve.
let cachedDefaultRepository; // The lazily-built default store (undefined until first asked).
async function defaultRepository() { // Async: the sqlite module is imported on first use only.
  if (cachedDefaultRepository) return cachedDefaultRepository; // Already built: reuse (one store per process, as before).
  const isEntryPoint = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href; // Am I the main module (`node src/server.js`)?
  cachedDefaultRepository = isEntryPoint // Direct run -> persistent file store; mere import -> memory store.
    ? (await import('./repositories/sqlite.js')).createSqliteRepository({ path: DATABASE_PATH }) // The Build 5 default (SQLite behind the same async interface as memory.js).
    : createMemoryRepository(); // Imported (tests/demos/serverless): serve from memory unless a repo is injected.
  return cachedDefaultRepository; // The cached default for subsequent calls.
} // End of defaultRepository().

// peekDefaultRepository(): the SYNCHRONOUS default-repository decision used
// by the factory's parameter default, so createVibeGateServer stays sync for
// its many existing callers. It returns the store defaultRepository() has
// already resolved when one exists; otherwise it builds the MEMORY store
// (the import path). The sqlite branch is only ever reached through
// startServer()/the entry guard, which await defaultRepository() FIRST and
// then pass the resolved repository in explicitly — so no-argument factory
// calls from imported modules (tests/demos/serverless) always get memory,
// and the real entry point always gets the persistent file.
function peekDefaultRepository() { // Synchronous peek at the (possibly not-yet-built) default store.
  if (cachedDefaultRepository) return cachedDefaultRepository; // Resolved already (entry-point path): hand it straight over.
  return createMemoryRepository(); // Not resolved (mere import): memory store — sqlite is never touched from here.
} // End of peekDefaultRepository().

// createVibeGateServer(options): THE composition root — build a configured,
// not-yet-listening server. Defaults wire the full Build 4 stack (mock
// gateway + both services + API routes + HTTP shell); the default repository
// comes from peekDefaultRepository() above, and every caller may inject
// their own repository/gateway/router/public dir (tests, demos and the
// Vercel entry do).
export function createVibeGateServer({
  repository = peekDefaultRepository(), // Default data store (see peekDefaultRepository: build synchronously from what defaultRepository has decided).
  paymentGateway = createMockPaymentGateway(), // Default payments: the mock provider (tok_success/tok_declined).
  authSecret = AUTH_SECRET ?? randomBytes(32).toString('hex'), // Token signing secret: env in real deployments; random per-boot fallback for class demos (logins reset on restart — warned in startServer).
  ticketSecret = TICKET_SECRET ?? randomBytes(32).toString('hex'), // QR signing secret (SEPARATE from authSecret by design; same env-or-random fallback + warning).
  clock = systemClock, // Time source for refunds/offers/expiry (tests inject createClock()).
  router = new Router(), // Default route table (routes registered below).
  publicDirectory, // Static root override for tests; undefined -> app.js default (public/).
} = {}) {
  const eventService = createEventService({ repository }); // Event rules over the injected repository.
  const seatService = createSeatService({ repository, clock }); // Seat movements (release + FIFO offers + offer expiry).
  const waitlistService = createWaitlistService({ repository, clock, seatService }); // Queue membership + offer acceptance (uses seatService sweeps).
  const bookingService = createBookingService({ repository, paymentGateway, clock, seatService, ticketSecret }); // Booking rules over repository + gateway + seats (+ QR minting secret).
  const authService = createAuthService({ repository, authSecret }); // Account rules over the same repository + signing secret.
  const checkinService = createCheckinService({ repository, ticketSecret, clock }); // Door admissions verified with the QR secret (never the login secret).
  registerApiRoutes(router, { eventService, bookingService, authService, authSecret, waitlistService, checkinService }); // Attach all endpoints + guards to the router (returns it; wiring side-effect is the point).
  const maintenanceJob = createMaintenanceJob({ bookingService, seatService, clock }); // Expiry sweeper (started by startServer; exposed for tests via server.maintenanceJob).
  const server = createAppServer({ router, publicDirectory }); // The HTTP shell (adds /health if absent) — server, not yet listening.
  server.maintenanceJob = maintenanceJob; // Expose the job (startServer starts it; tests drive runOnce() with a fake clock).
  server.on('close', () => { maintenanceJob.stop(); repository.close?.(); }); // On shutdown: stop sweeps, then close the data store (SQLite flush/release; memory close is a no-op).
  return server; // The wired server (listening is startServer's job, or the caller's in tests).
} // End of createVibeGateServer().

// startServer(port): resolve the default (SQLite, entry-point) repository,
// then create + listen, with a readiness log line and graceful shutdown on
// SIGINT/SIGTERM (Ctrl-C in dev, stop signals in hosting). Async because the
// sqlite module loads lazily here; returns a promise for the listening
// server (the entry-point guard below awaits it the same way). Tests/scripts
// that import this module never call this — they build servers directly.
export async function startServer(port = PORT) {
  const repository = await defaultRepository(); // The persistent store (entry-point branch; loads sqlite on demand).
  const server = createVibeGateServer({ repository }); // The full VibeGate stack over the resolved store.
  server.maintenanceJob.start(); // Expiry sweeps every minute (offers lapse + stale pendings release); stopped again on server close (see factory hook).
  server.listen(port, () => { // Begin accepting connections; callback fires once bound...
    console.log(`🎟️  VibeGate listening on http://localhost:${port}`); // ...tell the developer exactly where to point the browser...
    console.log(`   Health check: http://localhost:${port}/health`); // ...and the one URL that proves the server is alive.
    if (!AUTH_SECRET) console.log('   AUTH_SECRET is not set: logins end when the server restarts (set one for real deployments).'); // Honest dev-mode warning (per-boot random secret).
    if (!TICKET_SECRET) console.log('   TICKET_SECRET is not set: QR tickets invalidate on restart (set one for real deployments).'); // Same honesty for door tokens.
  }); // End of listen.
  const shutDown = () => server.close(() => process.exit(0)); // Close gracefully (finish in-flight responses), then exit 0.
  process.once('SIGINT', shutDown); // Ctrl-C (dev terminals) — once only: a second Ctrl-C during shutdown still force-quits.
  process.once('SIGTERM', shutDown); // Hosting stop signal gets the same graceful path.
  return server; // Hand back the server (tests close it; scripts may ignore it).
} // End of startServer().

// Entry-point guard: start ONLY when run directly (`node src/server.js` /
// `npm start`), never when imported by tests or the demo script. Comparing
// module URL to argv[1]'s file URL is the ESM "main module" idiom.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer(); // Direct run: listen on PORT (default 3000).
} // End of entry-point guard.
