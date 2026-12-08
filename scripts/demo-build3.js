// =============================================================================
// VibeGate · scripts/demo-build3.js · Build 3 showcase — RENDER & TEST THIS
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// TWO WAYS TO RUN (from the project root):
//   npm run demo:build3              SELF-CHECK: starts the server on a free
//                                    port, runs 8 real HTTP checks, prints
//                                    PASS/FAIL per check, then shuts down.
//   npm run demo:build3 -- --serve  SERVE: starts the real server and STAYS
//                                    UP — open http://localhost:3000 in a
//                                    browser (or `npm start` for the same).
// This is Build 3's "render": the first build you can open in a browser.
// =============================================================================

// DomainError — for the demo route that proves code->status mapping (SOLD_OUT -> 409).
import { DomainError } from '../src/domain/errors.js';

// The booking state machine (Build 3 deliverable #2) — a mini beat at the end.
import { allowedTransitions, canTransition, isFinalState } from '../src/domain/bookingStateMachine.js';

// createAppServer — the HTTP shell under test (app.js).
import { createAppServer } from '../src/http/app.js';

// Router — to register the script-local demo routes below.
import { Router } from '../src/http/router.js';

// createVibeGateServer — server.js's wiring (used in --serve mode: stock shell).
import { createVibeGateServer } from '../src/server.js';

// http (node:http) — for the RAW traversal request fetch() would normalise away.
import http from 'node:http';

// PORT — validated env port for --serve mode (config.js; default 3000).
import { PORT } from '../src/config.js';

// --- Demo routes (script-local only — NOT production routes) -------------------------
// These exist purely so the shell's dispatch/error behaviour is visible:
// echo proves body parsing, sold-out proves code->status mapping, boom proves
// a generic 500 never leaks internal messages.
function demoRouter() {
  const router = new Router(); // A fresh route table for the demo shell.
  router.post('/api/echo', ({ body }) => ({ status: 200, body: { youSent: body ?? null } })); // Echo: returns the parsed JSON body inside {youSent} so the check can compare it.
  router.get('/api/demo-sold-out', () => { throw new DomainError('SOLD_OUT', 'Only 1 ticket(s) left in Regular'); }); // Always refuses SOLD_OUT — the shell must answer 409 with the standard shape.
  router.get('/api/demo-boom', () => { throw new Error('demo internal secret: db password hunter2'); }); // Always explodes with a "secret" — the shell must answer a generic 500 WITHOUT it.
  return router; // The demo route table.
} // End of demoRouter().

// listen(server, port): start listening; resolve with the bound address port.
function listen(server, port) {
  return new Promise((resolvePromise) => { // Wrap the callback API in a promise for sequential awaits below.
    server.listen(port, '127.0.0.1', () => resolvePromise(server.address().port)); // Bind loopback only; resolve the ACTUAL port (0 -> assigned free port).
  }); // End of promise.
} // End of listen().

// close(server): stop listening and wait for the close to complete.
function close(server) {
  return new Promise((resolvePromise) => server.close(resolvePromise)); // server.close callback -> promise resolution (clean shutdown, no hanging handles).
} // End of close().

// rawGet(port, path): a GET with the path sent VERBATIM (no URL normalisation).
// fetch()/new URL would collapse "/../" before sending, hiding traversal bugs;
// http.request with an explicit path sends exactly what we write — the honest test.
function rawGet(port, path) {
  return new Promise((resolvePromise, rejectPromise) => { // Promise over the callback-style request.
    const request = http.request({ host: '127.0.0.1', port, path, method: 'GET' }, (response) => { // Explicit host/port/path/method — path goes out byte-for-byte.
      const chunks = []; // Response chunks (Buffers).
      response.on('data', (chunk) => chunks.push(chunk)); // Buffer each chunk...
      response.on('end', () => resolvePromise({ status: response.statusCode, text: Buffer.concat(chunks).toString('utf8') })); // ...decode once at end, resolve {status, text}.
    }); // End of response handling.
    request.on('error', rejectPromise); // Transport failure -> reject (the caller counts it as a failed check).
    request.end(); // Send (no body on a GET).
  }); // End of promise.
} // End of rawGet().

// --- --serve mode: stay up for the browser ----------------------------------------------
if (process.argv.includes('--serve')) { // The student asked to KEEP the server running and browse it.
  const server = createVibeGateServer(); // Stock VibeGate shell: /health + public/ (Build 4 adds API routes).
  server.listen(PORT, () => { // Listen on the configured port (default 3000) and stay up...
    console.log(`🎟️  VibeGate (Build 3) serving at http://localhost:${PORT}`); // ...tell the student where to point the browser...
    console.log(`   Open http://localhost:${PORT}/            — the static site from public/`);
    console.log(`   Open http://localhost:${PORT}/health      — {"status":"ok"}`);
    console.log('   Press Ctrl-C to stop.');
  }); // End of listen.
} else { // Default mode: ephemeral self-check, then shut down and exit with a verdict.
  // --- Self-check run ------------------------------------------------------------------
  const server = createAppServer({ router: demoRouter() }); // The shell + demo routes, on a free port (no port conflicts with a running npm start).
  const port = await listen(server, 0); // Bind port 0 = "any free port"; learn which one we got.
  const base = `http://127.0.0.1:${port}`; // Base URL for fetch checks.
  let failures = 0; // Running failure count (drives the process exit code).
  const check = (label, ok, detail) => { // Record one verdict: PASS line or FAIL line + count.
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`); // Label always; detail (status/body excerpt) when given.
    if (!ok) failures += 1; // A failure must survive into the exit code (CI/scripts can rely on it).
  }; // End of check().
  console.log(`🎟️  VibeGate — Build 3 HTTP self-check at ${base}\n`); // Announce the ephemeral address.
  try { // Checks run sequentially; the finally below always closes the server.
    const health = await fetch(`${base}/health`); // 1) Health endpoint (shell-registered).
    const healthBody = await health.json(); // Parse its JSON body...
    check('GET /health -> 200 {"status":"ok"}', health.status === 200 && healthBody.status === 'ok', `status ${health.status}, body ${JSON.stringify(healthBody)}`); // ...and verify both halves.
    const home = await fetch(`${base}/`); // 2) Static index from public/.
    const homeText = await home.text(); // Read the HTML...
    check('GET / serves public/index.html (text/html, VibeGate)', home.status === 200 && (home.headers.get('content-type') ?? '').includes('text/html') && homeText.includes('VibeGate'), `status ${home.status}`); // ...status + type + brand marker.
    const css = await fetch(`${base}/css/styles.css`); // 3) Nested static asset.
    const cssText = await css.text(); // Read the CSS...
    check('GET /css/styles.css -> text/css with --ink token', css.status === 200 && (css.headers.get('content-type') ?? '').includes('text/css') && cssText.includes('--ink'), `status ${css.status}`); // ...type + our token present.
    const missing = await fetch(`${base}/api/anything`); // 4) Unknown API route.
    const missingBody = await missing.json(); // Its JSON error...
    check('GET /api/anything -> 404 standard error shape', missing.status === 404 && missingBody.error?.code === 'NOT_FOUND', `status ${missing.status}, ${JSON.stringify(missingBody)}`); // ...code checked, shape checked.
    const echo = await fetch(`${base}/api/echo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hello: 'VibeGate' }) }); // 5) JSON echo round-trip.
    const echoBody = await echo.json(); // Parse the echo...
    check('POST /api/echo round-trips the JSON body', echo.status === 200 && echoBody.youSent?.hello === 'VibeGate', `status ${echo.status}`); // ...what we sent is what the handler received.
    const badJson = await fetch(`${base}/api/echo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not json' }); // 6) Malformed JSON body.
    const badJsonBody = await badJson.json(); // Its error body...
    check('Malformed JSON -> 400 INVALID_JSON, no stack trace', badJson.status === 400 && badJsonBody.error?.code === 'INVALID_JSON' && !JSON.stringify(badJsonBody).includes('at '), `status ${badJson.status}, ${JSON.stringify(badJsonBody)}`); // ...code + no stack-frame text ("at ...") anywhere.
    const soldOut = await fetch(`${base}/api/demo-sold-out`); // 7a) DomainError mapping.
    check('DomainError SOLD_OUT -> 409 with its message', soldOut.status === 409 && (await soldOut.json()).error?.code === 'SOLD_OUT', `status ${soldOut.status}`); // Status comes from the code map, message from the error.
    const boom = await fetch(`${base}/api/demo-boom`); // 7b) Unexpected-error mapping.
    const boomText = await boom.text(); // Raw body (we assert on TEXT here: the secret must appear NOWHERE).
    check('Unexpected Error -> generic 500, secret NOT leaked', boom.status === 500 && !boomText.includes('hunter2'), `status ${boom.status}, body ${boomText}`); // Leak check is the whole point of this beat.
    const traversal = await rawGet(port, '/%2e%2e%2fsrc%2fserver.js'); // 8) Encoded traversal, sent verbatim (rawGet — fetch would normalise this away).
    check('Encoded traversal /%2e%2e%2f... -> 404, file NOT served', traversal.status === 404 && !traversal.text.includes('createVibeGateServer'), `status ${traversal.status}`); // public/ containment, proven over the wire.
    const head = await fetch(`${base}/css/styles.css`, { method: 'HEAD' }); // 9) HEAD discipline.
    check('HEAD /css/styles.css -> 200, content-length set, empty body', head.status === 200 && Number(head.headers.get('content-length')) > 0 && (await head.text()) === '', `status ${head.status}`); // Headers of GET, body of nothing.
  } finally { // Whatever happened above...
    await close(server); // ...the demo server always shuts down (no hanging process).
  } // End of try/finally.
  console.log('\nBooking state machine (Build 3 deliverable #2):'); // Transition to the non-HTTP deliverable.
  console.log(`  pending -> paid allowed?      ${canTransition('pending', 'paid')}`); // true — the happy path.
  console.log(`  pending -> checked_in allowed? ${canTransition('pending', 'checked_in')}`); // false — must pass through paid.
  console.log(`  cancelled -> paid allowed?     ${canTransition('cancelled', 'paid')}`); // false — cancelled is final (paying a cancelled booking is refused).
  console.log(`  paid -> refunded allowed?      ${canTransition('paid', 'refunded')}`); // true — Build 8's refund path.
  console.log(`  checked_in is final?           ${isFinalState('checked_in')} (allowed exits: ${JSON.stringify(allowedTransitions('checked_in'))})`); // true + [] — nothing leaves a final state.
  console.log(failures === 0 ? '\nAll Build 3 checks PASS ✓ — browse it with: npm run demo:build3 -- --serve' : `\n${failures} check(s) FAILED ✗`); // Verdict + the pointer to serve mode.
  process.exitCode = failures === 0 ? 0 : 1; // Exit code mirrors the verdict (0 = all pass) without truncating stdout via process.exit().
} // End of mode branch.
