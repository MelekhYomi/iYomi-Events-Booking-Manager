// =============================================================================
// VibeGate · src/server.js · Build 3 — composition root + entry point
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: WIRE layers together and (when run directly) start
// listening. It contains no business rules and no routing decisions — it
// constructs the Router, hands it to the HTTP shell (app.js), and listens.
// Build 4 grows this file's wiring (services + repository + payment
// gateway); the pattern — one composition root, injectable parts — stays.
// =============================================================================

// pathToFileURL — compare "am I the main module?" without path-separator bugs.
import { pathToFileURL } from 'node:url';

// createAppServer — the HTTP shell (app.js): dispatch, static files, errors.
import { createAppServer } from './http/app.js';

// Router — the route table (router.js) this server dispatches through.
import { Router } from './http/router.js';

// PORT — validated listen port from the environment (config.js).
import { PORT } from './config.js';

// createVibeGateServer(options): build a configured-but-not-listening server.
// Callers (tests, Build 4's wiring) may inject their own router/public dir;
// defaults give a stock VibeGate shell with /health + public/ serving.
export function createVibeGateServer({ router = new Router(), publicDirectory } = {}) {
  return createAppServer({ router, publicDirectory }); // app.js registers GET /health if missing and returns the http.Server (not yet listening).
} // End of createVibeGateServer().

// startServer(port): create + listen, with a readiness log line and graceful
// shutdown on SIGINT/SIGTERM (Ctrl-C in dev, stop signals in hosting).
// Returns the listening server so tests/scripts can close it themselves.
export function startServer(port = PORT) {
  const server = createVibeGateServer(); // A stock VibeGate shell (Build 4 injects API routes here instead).
  server.listen(port, () => { // Begin accepting connections; callback fires once bound...
    console.log(`🎟️  VibeGate listening on http://localhost:${port}`); // ...tell the developer exactly where to point the browser...
    console.log(`   Health check: http://localhost:${port}/health`); // ...and the one URL that proves the server is alive.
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
