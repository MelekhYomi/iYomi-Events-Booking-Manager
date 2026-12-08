// =============================================================================
// VibeGate · scripts/demo-build6.js · Build 6 showcase (updated Build 7) — pages served + seam check
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// RUN: npm run demo:build6
// It starts the real server ephemerally and checks the frontend is SERVED
// correctly (pages + modules + CSS with right types/content), plus the
// Build 6 architecture rule by source inspection: pages never fetch() and
// api.js is the real fetch seam since Build 7 (the one-file swap). The
// interactive flows (sold-out, decline-retry, countdown) are verified in
// the browser + test/mockApi.test.js — see README Build 6.
// =============================================================================

// readFileSync — source inspection for the seam checks below.
import { readFileSync } from 'node:fs';

// createMemoryRepository — hermetic repo for the demo server (pages are static anyway).
import { createMemoryRepository } from '../src/repositories/memory.js';

// createVibeGateServer — the full stack whose static serving is under test.
import { createVibeGateServer } from '../src/server.js';

// listen(server): bind an ephemeral loopback port; resolve the chosen port.
function listen(server) {
  return new Promise((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise(server.address().port))); // Port 0 = free port.
} // End of listen().

// close(server): stop listening; resolve when fully closed.
function close(server) {
  return new Promise((resolvePromise) => server.close(resolvePromise)); // Callback -> promise (finally below).
} // End of close().

// --- Boot ----------------------------------------------------------------------------
const server = createVibeGateServer({ repository: createMemoryRepository() }); // Real wiring, ephemeral data (pages don't depend on API rows).
const base = `http://127.0.0.1:${await listen(server)}`; // Ephemeral base for fetches.
let failures = 0; // Failure count -> exit code.
const check = (label, ok, detail = '') => { // Record one verdict line.
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`); // PASS/FAIL + evidence.
  if (!ok) failures += 1; // Failures must reach the exit code.
}; // End of check().
console.log(`🎟️  VibeGate — Build 6 frontend check at ${base}\n`); // Announce.
try { // The page/asset sequence (finally below closes the server).
  const home = await fetch(`${base}/`); // Home page...
  const homeText = await home.text(); // ...body...
  check('GET / serves home (VibeGate + filters form)', home.status === 200 && homeText.includes('id="filters"') && homeText.includes('/js/pages/home.js'), `status ${home.status}`); // Page + its module wired.
  const eventPage = await fetch(`${base}/event.html?id=evt-lagos-tech`); // Event page...
  const eventText = await eventPage.text(); // ...body...
  check('GET /event.html serves the event page shell', eventPage.status === 200 && eventText.includes('id="page"') && eventText.includes('/js/pages/event.js'), `status ${eventPage.status}`); // Mount + module present.
  const css = await fetch(`${base}/css/styles.css`); // Stylesheet...
  const cssText = await css.text(); // ...body...
  check('GET /css/styles.css -> text/css with VibeGate tokens', css.status === 200 && (css.headers.get('content-type') ?? '').includes('text/css') && cssText.includes('--coral'), `status ${css.status}`); // Type + token evidence.
  for (const asset of ['/js/ui.js', '/js/session.js', '/js/api.js', '/js/pages/home.js', '/js/pages/event.js', '/js/pages/login.js', '/js/pages/tickets.js', '/js/pages/organizer.js']) { // Every frontend module (Build 7 set)...
    const res = await fetch(`${base}${asset}`); // ...is served...
    check(`GET ${asset} -> 200 JavaScript`, res.status === 200 && (res.headers.get('content-type') ?? '').includes('javascript'), `status ${res.status}`); // ...with a JS content type (module scripts need it).
    await res.text(); // Drain the body (clean connections for the close below).
  } // End of asset loop.
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'); // Source reader rooted at the repo (script lives in scripts/).
  const codeOnly = (path) => read(path).split('\n').map((line) => line.split('//')[0]).join('\n'); // Strip // comments before token checks (comments LEGITIMATELY mention fetch(/innerHTML while explaining the rules — checking raw text would false-fail on the documentation itself).
  check('pages never fetch() directly (api seam holds)', !codeOnly('public/js/pages/home.js').includes('fetch(') && !codeOnly('public/js/pages/event.js').includes('fetch('), 'home.js + event.js clean'); // The Build 7 swap stays one file.
  check('api.js is the real fetch seam (Build 7, mock retired)', codeOnly('public/js/api.js').includes('fetch(') && codeOnly('public/js/api.js').includes('Bearer') && !codeOnly('public/js/api.js').includes('mockEvents'), 'pages unchanged, one-file swap'); // The Build 6->7 seam, verified in source.
  check('no innerHTML anywhere in public/js (text-only rendering)', !['public/js/ui.js', 'public/js/session.js', 'public/js/api.js', 'public/js/pages/home.js', 'public/js/pages/event.js', 'public/js/pages/login.js', 'public/js/pages/tickets.js', 'public/js/pages/organizer.js'].some((path) => codeOnly(path).includes('innerHTML')), 'all data via textContent/el()'); // XSS-by-construction, verified on code (comments may name the banned API while explaining why).
} finally { // Always shut down...
  await close(server); // ...cleanly.
} // End of try/finally.
console.log(failures === 0 ? '\nAll Build 6 checks PASS ✓ — browse it with: npm start' : `\n${failures} check(s) FAILED ✗`); // Verdict.
process.exitCode = failures === 0 ? 0 : 1; // Exit code mirrors verdict.
