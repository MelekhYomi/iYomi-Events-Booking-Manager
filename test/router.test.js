// =============================================================================
// VibeGate · test/router.test.js · Build 3
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove the tiny router — literal matches, :params
// (single, multiple, decoded), misses (method/shape), normalisation, and
// startup-time validation of bad registrations. Run: npm test
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// describe/it — node:test suite/case structure.
import { describe, it } from 'node:test';
// DomainError — malformed percent-encoding surfaces as INVALID_PATH.
import { DomainError } from '../src/domain/errors.js';
// Router + createRouter factory — the module under test.
import { Router, createRouter } from '../src/http/router.js';

// A recognisable handler double: if match() returns THIS function, routing picked our route.
const healthHandler = () => ({ status: 200, body: { status: 'ok' } }); // Stands in for the /health handler.

// Suite: registration validation (fail at startup, not per-request).
describe('router registration', () => {
  // Case: method must be a non-blank string; path absolute; handler a function.
  it('rejects bad methods, paths, handlers and param names', () => {
    const router = new Router(); // Fresh table per case group.
    assert.throws(() => router.add('', '/x', healthHandler), TypeError); // Empty method.
    assert.throws(() => router.add('   ', '/x', healthHandler), TypeError); // Whitespace-only method.
    assert.throws(() => router.add('GET', 'relative', healthHandler), TypeError); // Path without leading '/'.
    assert.throws(() => router.add('GET', '/x', 'not-a-function'), TypeError); // Handler that cannot be called.
    assert.throws(() => router.get('/x/:', healthHandler), TypeError); // Bare ':' — a param with no name.
    assert.throws(() => router.get('/x/::id', healthHandler), TypeError); // Double colon — malformed param name.
    assert.throws(() => router.get('/x/:user-id', healthHandler), TypeError); // Hyphen is not identifier-shaped.
  }); // End of case.

  // Case: registration is chainable and the factory yields a working Router.
  it('supports chaining and the createRouter factory', () => {
    const router = createRouter(); // Factory-made router...
    assert.ok(router instanceof Router); // ...is a Router instance.
    const returned = router.get('/a', healthHandler).post('/b', healthHandler); // Chained shorthand registrations...
    assert.equal(returned, router); // ...return the same router (chainable by design).
    assert.equal(router.match('GET', '/a').handler, healthHandler); // First chained route registered.
    assert.equal(router.match('POST', '/b').handler, healthHandler); // Second chained route registered.
  }); // End of case.
}); // End of registration suite.

// Suite: matching behaviour against a small fixed route table.
describe('router matching', () => {
  // Case: literal routes match exactly; wrong method/path/shape miss (null).
  it('matches literals exactly and misses cleanly', () => {
    const router = new Router(); // Fresh table.
    router.get('/health', healthHandler); // One literal route.
    assert.equal(router.match('GET', '/health').handler, healthHandler); // Exact hit returns the handler.
    assert.deepEqual(router.match('GET', '/health').params, {}); // No params in a literal route.
    assert.equal(router.match('POST', '/health'), null); // Right path, wrong method -> miss.
    assert.equal(router.match('GET', '/healthz'), null); // Near-miss literal -> miss.
    assert.equal(router.match('GET', '/health/extra'), null); // Extra segment -> miss (shape differs).
    assert.equal(router.match('get', '/health').handler, healthHandler); // Method case-insensitive (canonicalised both sides).
  }); // End of case.

  // Case: ':param' captures exactly one non-empty segment, percent-decoded.
  it('captures and decodes :params', () => {
    const router = new Router(); // Fresh table.
    const handler = () => {}; // Distinct double so identity proves the capture route won.
    router.get('/api/events/:id/tiers/:tierId', handler); // Two params in one pattern.
    const hit = router.match('GET', '/api/events/evt%20123/tiers/tier-9'); // Encoded space in the first param.
    assert.equal(hit.handler, handler); // The param route matched.
    assert.deepEqual(hit.params, { id: 'evt 123', tierId: 'tier-9' }); // Decoded capture + plain capture, named correctly.
    assert.equal(router.match('GET', '/api/events//tiers/tier-9'), null); // Empty segment cannot satisfy ':id'.
    assert.equal(router.match('GET', '/api/events/evt-1'), null); // Too few segments -> miss.
    assert.equal(router.match('GET', '/api/events/evt-1/tiers/t-1/extra'), null); // Too many segments -> miss.
  }); // End of case.

  // Case: normalisation — trailing slashes and query strings never block a match.
  it('ignores trailing slashes and query strings', () => {
    const router = new Router(); // Fresh table.
    router.get('/health', healthHandler); // Literal route, no trailing slash in the pattern.
    assert.equal(router.match('GET', '/health/').handler, healthHandler); // Trailing slash on the request still matches.
    assert.equal(router.match('GET', '/health?verbose=1').handler, healthHandler); // Query string is stripped pre-match.
    const root = new Router(); // A table whose only route is the root...
    root.get('/', healthHandler); // ..."/" is a genuine route (zero segments).
    assert.equal(root.match('GET', '/').handler, healthHandler); // Root matches root (not normalised away to empty).
  }); // End of case.

  // Case: overlapping patterns — first registration wins (documented semantics).
  it('prefers the first registered matching route', () => {
    const router = new Router(); // Fresh table.
    const specific = () => 'specific'; // Would-be handler for the literal.
    const generic = () => 'generic'; // Would-be handler for the param pattern.
    router.get('/api/events/search', specific); // Literal registered FIRST...
    router.get('/api/events/:id', generic); // ...param second.
    assert.equal(router.match('GET', '/api/events/search').handler, specific); // Literal wins for its exact path...
    assert.equal(router.match('GET', '/api/events/abc').handler, generic); // ...param still catches everything else.
  }); // End of case.

  // Case: malformed percent-encoding in a captured segment -> INVALID_PATH.
  it('rejects malformed percent-encoding with INVALID_PATH', () => {
    const router = new Router(); // Fresh table.
    router.get('/api/events/:id', healthHandler); // Param route to trigger decoding.
    assert.throws( // "%E0%A4%A" is truncated UTF-8 percent-encoding: decodeURIComponent throws URIError...
      () => router.match('GET', '/api/events/%E0%A4%A'), // ...on this request...
      (err) => err instanceof DomainError && err.code === 'INVALID_PATH', // ...which the router converts to a DomainError INVALID_PATH (validator must return true).
    ); // End of assert.throws.
  }); // End of case.
}); // End of matching suite.
