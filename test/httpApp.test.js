// =============================================================================
// VibeGate · test/httpApp.test.js · Build 3 — the HTTP shell over REAL HTTP
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: start the real server on a free port and prove the shell
// contract end-to-end — /health, JSON dispatch, the ONE error shape, status
// mapping (incl. leak-free 500s), static serving, HEAD, and public/
// containment (including a symlink escape, where the OS permits creating one).
// Run: npm test
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// fs/os/path — temp public directories + a symlink fixture for containment tests.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
// http — raw requests whose paths are sent verbatim (fetch normalises ".." away).
import http from 'node:http';
// tmpdir — the OS temp area (per-test fixture roots live here, cleaned up after).
import { tmpdir } from 'node:os';
// join — platform-correct path joining for fixture files.
import { join } from 'node:path';
// before/after — suite-level server lifecycle; describe/it — structure.
import { after, before, describe, it } from 'node:test';
// DomainError — for the handler that proves code->status mapping.
import { DomainError } from '../src/domain/errors.js';
// Router — to register this suite's probe routes.
import { Router } from '../src/http/router.js';
// createAppServer — the shell under test.
import { createAppServer } from '../src/http/app.js';
// createVibeGateServer — server.js wiring (also proves import does NOT listen).
import { createVibeGateServer } from '../src/server.js';

// createMemoryRepository — injected here so the wiring test never opens the real data file.
import { createMemoryRepository } from '../src/repositories/memory.js';

// listen(server): bind an ephemeral loopback port; resolve the chosen port.
function listen(server) {
  return new Promise((resolvePromise) => { // Wrap listen's callback in a promise.
    server.listen(0, '127.0.0.1', () => resolvePromise(server.address().port)); // Port 0 = kernel picks a free one (no collisions between runs).
  }); // End of promise.
} // End of listen().

// close(server): stop listening; resolve when fully closed.
function close(server) {
  return new Promise((resolvePromise) => server.close(resolvePromise)); // Callback -> promise (test teardown awaits it).
} // End of close().

// rawGet(port, path): GET with the path sent VERBATIM (no client normalisation).
// fetch()/URL would collapse dot-segments before sending, hiding exactly the
// traversal shapes servePublicFile must refuse — so this probe goes raw.
function rawGet(port, path) {
  return new Promise((resolvePromise, rejectPromise) => { // Promise over the callback request.
    const request = http.request({ host: '127.0.0.1', port, path, method: 'GET' }, (response) => { // Explicit path: bytes go out as written.
      const chunks = []; // Response chunks.
      response.on('data', (chunk) => chunks.push(chunk)); // Buffer the chunk...
      response.on('end', () => resolvePromise({ status: response.statusCode, text: Buffer.concat(chunks).toString('utf8') })); // ...decode once, resolve {status, text}.
    }); // End of response callback.
    request.on('error', rejectPromise); // Transport errors reject (counted as test failure upstream).
    request.end(); // Send the bodiless GET.
  }); // End of promise.
} // End of rawGet().

// Suite state: the shell under test + its base URL (assigned in before()).
let server; // The http.Server (closed in after()).
let base; // "http://127.0.0.1:<ephemeral>" for fetch probes.

// Suite: app-shell behaviour through real HTTP requests.
describe('http shell (app.js)', () => {
  // Fixture: a shell with probe routes covering each dispatch/error branch.
  before(async () => {
    const router = new Router(); // Fresh route table for the probes.
    router.post('/api/echo', ({ body, query }) => ({ status: 200, body: { youSent: body ?? null, query } })); // Echo handler: returns parsed body + query so tests can verify both.
    router.get('/api/throws-sold-out', () => { throw new DomainError('SOLD_OUT', 'Only 1 ticket(s) left in Regular'); }); // Known code -> must map to 409 with this message.
    router.get('/api/throws-unmapped', () => { throw new DomainError('SOME_NEW_CODE', 'custom problem'); }); // Unmapped DomainError code -> must default to 400.
    router.get('/api/throws-generic', () => { throw new Error('internal secret: db password hunter2'); }); // Unexpected failure -> generic 500, secret must NOT appear.
    server = createAppServer({ router }); // The shell (auto-registers GET /health — that is part of what we test).
    const port = await listen(server); // Bind ephemeral loopback...
    base = `http://127.0.0.1:${port}`; // ...and remember the base URL for probes.
  }); // End of before().

  // Teardown: close the server so the test process can exit promptly.
  after(async () => {
    await close(server); // Graceful close (all responses already completed).
  }); // End of after().

  // Case: GET /health is registered by the shell itself — 200 {"status":"ok"} as JSON.
  it('answers GET /health with 200 {"status":"ok"}', async () => {
    const response = await fetch(`${base}/health`); // The probe every uptime checker uses.
    assert.equal(response.status, 200); // Healthy = 200.
    assert.deepEqual(await response.json(), { status: 'ok' }); // Exact body (no extra fields).
    assert.ok((response.headers.get('content-type') ?? '').includes('application/json')); // Declared JSON, not HTML.
  }); // End of case.

  // Case: unknown /api paths get the standard JSON 404 — never an HTML error page.
  it('returns the standard JSON 404 for unknown API paths', async () => {
    const response = await fetch(`${base}/api/anything`); // No such route (Build 4 adds real ones).
    const body = await response.json(); // Parse the error...
    assert.equal(response.status, 404); // ...status 404...
    assert.deepEqual(Object.keys(body), ['error']); // ...ONE top-level key...
    assert.deepEqual(Object.keys(body.error), ['code', 'message']); // ...whose error object carries exactly code+message (in that construction order)...
    assert.equal(body.error.code, 'NOT_FOUND'); // ...with the NOT_FOUND code.
  }); // End of case.

  // Case: a matched handler receives the parsed JSON body and the query object.
  it('dispatches body and query to handlers', async () => {
    const response = await fetch(`${base}/api/echo?city=Lagos&sort=price`, { // Query string rides along...
      method: 'POST', // ...on a POST echo...
      headers: { 'content-type': 'application/json' }, // ...with a JSON body...
      body: JSON.stringify({ hello: 'VibeGate', n: 2 }), // ...containing a string and a number.
    }); // End of fetch.
    const body = await response.json(); // The echo...
    assert.equal(response.status, 200); // ...succeeded...
    assert.deepEqual(body.youSent, { hello: 'VibeGate', n: 2 }); // ...body arrived parsed (objects, not raw text).
    assert.deepEqual(body.query, { city: 'Lagos', sort: 'price' }); // Query arrived as an object.
  }); // End of case.

  // Case: non-JSON and empty bodies reach the handler as undefined (documented contract).
  it('passes undefined body for non-JSON or empty bodies', async () => {
    const plain = await fetch(`${base}/api/echo`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'hello' }); // Wrong content-type: shell must not try to parse it as JSON.
    assert.equal((await plain.json()).youSent, null); // Handler saw undefined -> echoed null (our probe's ?? null).
    const empty = await fetch(`${base}/api/echo`, { method: 'POST', headers: { 'content-type': 'application/json' } }); // JSON content-type but ZERO bytes.
    assert.equal((await empty.json()).youSent, null); // Empty is "no body", not INVALID_JSON — POSTs without bodies stay legal.
  }); // End of case.

  // Case: malformed JSON is a 400 INVALID_JSON in the standard shape — no stack trace anywhere.
  it('rejects malformed JSON with 400 INVALID_JSON and no stack trace', async () => {
    const response = await fetch(`${base}/api/echo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not json' }); // Broken JSON...
    const text = await response.text(); // ...read as TEXT so the leak assertions below inspect every byte...
    const body = JSON.parse(text); // ...then parsed for shape checks.
    assert.equal(response.status, 400); // Client error.
    assert.equal(body.error.code, 'INVALID_JSON'); // The dedicated code...
    assert.ok(!text.includes('SyntaxError')); // ...parser internals not leaked...
    assert.ok(!/\n\s*at\s/.test(text)); // ...and no stack frames ("  at ...") in the payload.
  }); // End of case.

  // Case: an oversized JSON body is refused VALIDATION instead of buffered without limit.
  it('refuses oversized bodies with VALIDATION', async () => {
    const response = await fetch(`${base}/api/echo`, { // 1,000,001 bytes > the 1,000,000 cap...
      method: 'POST', headers: { 'content-type': 'application/json' }, body: 'a'.repeat(1_000_001), // (also invalid JSON — the SIZE refusal must win, proving the cap fires mid-stream.)
    }); // End of fetch.
    const body = await response.json(); // The refusal...
    assert.equal(response.status, 400); // ...is a 400...
    assert.equal(body.error.code, 'VALIDATION'); // ...coded VALIDATION (not INVALID_JSON — size is checked while reading, before parsing).
  }); // End of case.

  // Case: DomainError codes map to precise statuses; unmapped codes default to 400.
  it('maps DomainError codes to HTTP statuses', async () => {
    const soldOut = await fetch(`${base}/api/throws-sold-out`); // Known code probe...
    const soldOutBody = await soldOut.json(); // ...its mapped response...
    assert.equal(soldOut.status, 409); // SOLD_OUT is a state clash -> 409 (the whole point of the map).
    assert.equal(soldOutBody.error.code, 'SOLD_OUT'); // Code preserved verbatim...
    assert.match(soldOutBody.error.message, /Only 1 ticket/); // ...message preserved too.
    const unmapped = await fetch(`${base}/api/throws-unmapped`); // Unknown code probe...
    assert.equal(unmapped.status, 400); // ...defaults to 400 (fail-soft: never a crash for a new code).
    assert.equal((await unmapped.json()).error.code, 'SOME_NEW_CODE'); // Code still round-trips.
  }); // End of case.

  // Case: an unexpected Error becomes a generic 500 — its message NEVER reaches the client.
  it('turns unexpected errors into a leak-free generic 500', async () => {
    const response = await fetch(`${base}/api/throws-generic`); // Handler throws Error('...hunter2').
    const text = await response.text(); // Inspect the ENTIRE body...
    assert.equal(response.status, 500); // ...status 500...
    assert.equal(JSON.parse(text).error.code, 'INTERNAL_ERROR'); // ...generic code...
    assert.ok(!text.includes('hunter2')); // ...and the secret appears NOWHERE in the response.
  }); // End of case.

  // Case: static serving — index, nested CSS, extensionless pages, HEAD discipline.
  it('serves static files from public/ with correct types', async () => {
    const home = await fetch(`${base}/`); // Root maps to index.html...
    const homeText = await home.text(); // ...read it...
    assert.equal(home.status, 200); // ...served...
    assert.ok((home.headers.get('content-type') ?? '').includes('text/html')); // ...as HTML...
    assert.ok(homeText.includes('VibeGate')); // ...with our brand/content (proves THIS repo's public/).
    const css = await fetch(`${base}/css/styles.css`); // Nested asset...
    assert.equal(css.status, 200); // ...served...
    assert.ok((css.headers.get('content-type') ?? '').includes('text/css')); // ...typed text/css...
    assert.ok((await css.text()).includes('--ink')); // ...with the design token (content, not just headers).
    const head = await fetch(`${base}/css/styles.css`, { method: 'HEAD' }); // HEAD probe...
    assert.equal(head.status, 200); // ...same status...
    assert.ok(Number(head.headers.get('content-length')) > 0); // ...same length header...
    assert.equal(await head.text(), ''); // ...but ZERO body bytes (HEAD semantics).
  }); // End of case.

  // Case: writes to page paths and missing files get JSON 404s (never HTML errors, never files).
  it('returns JSON 404 for writes to page paths and missing files', async () => {
    const posted = await fetch(`${base}/some-page`, { method: 'POST' }); // POST to an unmatched page path...
    assert.equal(posted.status, 404); // ...404...
    assert.equal((await posted.json()).error.code, 'NOT_FOUND'); // ...standard shape.
    const missing = await fetch(`${base}/no-such-page`); // Extensionless miss -> no-such-page.html (absent)...
    assert.equal(missing.status, 404); // ...404, not a crash (missing public file handled).
    assert.equal((await missing.json()).error.code, 'NOT_FOUND'); // Standard shape again.
  }); // End of case.

  // Case: server.js wiring — createVibeGateServer() serves /health, and importing it did NOT listen.
  // (If the entry-point guard leaked, this test process would hold port 3000 open and never exit.)
  it('server.js factory builds a working shell without listening on import', async () => {
    const wiredServer = createVibeGateServer({ repository: createMemoryRepository() }); // Composition root output (built, not listening; memory repo keeps the test off the real DB file).
    const wiredPort = await listen(wiredServer); // Test listens ephemerally...
    try { // ...probe it...
      const response = await fetch(`http://127.0.0.1:${wiredPort}/health`); // Health via the wired server...
      assert.equal(response.status, 200); // ...healthy...
      assert.deepEqual(await response.json(), { status: 'ok' }); // ...exact body.
    } finally { // ...always close what we opened...
      await close(wiredServer); // ...so the suite exits cleanly.
    } // End of try/finally.
  }); // End of case.
}); // End of shell suite.

// Suite: public/ containment against a purpose-built temp tree (not the repo's public/).
describe('static containment (temp public dir)', () => {
  // Case: encoded traversal cannot read the secret file sitting BESIDE public/.
  it('refuses encoded traversal outside the public directory', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'vibegate-containment-')); // Fresh fixture root in the OS temp area.
    const publicDir = join(root, 'public'); // The served root inside the fixture...
    try { // Fixture + probes, always cleaned up below.
      mkdirSync(publicDir); // Create public/...
      writeFileSync(join(publicDir, 'inside.txt'), 'public hello'); // ...a legitimately servable file...
      writeFileSync(join(root, 'secret.txt'), 'TOP SECRET outside public'); // ...and the secret OUTSIDE it, one level up.
      const contained = createAppServer({ publicDirectory: publicDir }); // A shell serving ONLY the fixture public/.
      const port = await listen(contained); // Ephemeral bind...
      try { // Probes against the fixture server...
        const inside = await rawGet(port, '/inside.txt'); // Legit file first (control: serving works at all).
        assert.equal(inside.status, 200); // Control passes...
        assert.ok(inside.text.includes('public hello')); // ...serving the right bytes...
        const traversal = await rawGet(port, '/%2e%2e%2fsecret.txt'); // Encoded "../secret.txt", sent verbatim...
        assert.equal(traversal.status, 404); // ...refused with the silent 404...
        assert.ok(!traversal.text.includes('TOP SECRET')); // ...and the secret bytes appear NOWHERE.
        const traversal2 = await rawGet(port, '/..%2f..%2fsecret.txt'); // Deeper encoded escape attempt...
        assert.equal(traversal2.status, 404); // ...also refused...
        assert.ok(!traversal2.text.includes('TOP SECRET')); // ...also without leaking.
      } finally { // Fixture server always closes...
        await close(contained); // ...before cleanup.
      } // End of probe try/finally.
    } finally { // Fixture tree always removed...
      rmSync(root, { recursive: true, force: true }); // ...recursively, ignoring absence (force).
    } // End of fixture try/finally.
  }); // End of case.

  // Case: a symlink INSIDE public/ pointing OUTSIDE must not be followed (realpath check).
  // Windows may refuse symlink creation without privilege — then this case skips honestly.
  it('refuses a symlink inside public/ that points outside it', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'vibegate-symlink-')); // Fresh fixture root.
    const publicDir = join(root, 'public'); // Served root...
    try { // Fixture + probe, always cleaned up.
      mkdirSync(publicDir); // Create public/...
      const secretPath = join(root, 'secret.txt'); // The outside target...
      writeFileSync(secretPath, 'SYMLINK SECRET'); // ...with secret content...
      try { // Creating the escape-hatch link...
        symlinkSync(secretPath, join(publicDir, 'link.txt'), 'file'); // ...a symlink inside public/ pointing out.
      } catch { // OS refused (e.g. Windows without developer mode/privilege)...
        t.skip('symlink creation not permitted on this OS/user'); // ...skip HONESTLY (the realpath code path is still reviewed in app.js).
        return; // Case ends as skipped (finally still cleans up).
      } // End of symlink attempt.
      const contained = createAppServer({ publicDirectory: publicDir }); // Shell over the fixture public/.
      const port = await listen(contained); // Ephemeral bind...
      try { // Probe the link...
        const viaLink = await rawGet(port, '/link.txt'); // Request THROUGH the symlink...
        assert.equal(viaLink.status, 404); // ...refused (realpath containment)...
        assert.ok(!viaLink.text.includes('SYMLINK SECRET')); // ...without leaking the target bytes.
      } finally { // Always close...
        await close(contained); // ...the fixture server.
      } // End of probe try/finally.
    } finally { // Always remove the fixture tree.
      rmSync(root, { recursive: true, force: true }); // Recursive + forced cleanup.
    } // End of fixture try/finally.
  }); // End of case.
}); // End of containment suite.
