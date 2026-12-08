// =============================================================================
// VibeGate · src/http/router.js · Build 3
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: the tiniest honest router — method + path pattern ->
// handler, with `:param` segments. It knows NOTHING about bookings, JSON
// bodies or responses: matching a URL to a handler (and extracting params)
// is all it does. Routes are registered in Build 4 (src/http/routes.js);
// app.js asks this router "who handles GET /api/events/abc?" per request.
// =============================================================================

// DomainError — a malformed percent-encoding in a path is a client error
// reported as INVALID_PATH (mapped to HTTP 400 by app.js), not a crash.
import { DomainError } from '../domain/errors.js';

// PARAM_NAME: the legal shape of a `:param` name — a JS-identifier-ish token.
// Validating at registration time means a typo like `/:` or `/::id` fails
// loudly when the server starts, not mysteriously on the first request.
const PARAM_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

// normalizePath(path): canonicalise a request/pattern path for matching.
// - drops any query string ("?..." — routing never looks at the query)
// - removes trailing slashes ("/health/" routes the same as "/health")
// - "/" itself stays "/" (the root is a real route, not an empty string)
function normalizePath(path) {
  const withoutQuery = path.split('?')[0]; // Everything before the first '?' is the path; the rest is query (app.js parses it separately).
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) { // A trailing slash on anything longer than "/"...
    return withoutQuery.replace(/\/+$/, ''); // ...is stripped (all of them: "/health//" is still just "/health").
  } // End of trailing-slash case.
  return withoutQuery; // Root "/" and ordinary paths pass through unchanged.
} // End of normalizePath().

// toSegments(path): split a normalised path into segments for comparison.
// "/" -> [] (zero segments); "/api/events/:id" -> ['api', 'events', ':id'].
function toSegments(path) {
  const normalized = normalizePath(path); // Canonicalise first so patterns and requests are compared in the same shape.
  if (normalized === '/') return []; // The root has no segments (splitting "/" naively would invent an empty one).
  return normalized.split('/').slice(1); // Split on '/' and drop the empty string before the leading slash ("/a/b" -> ['', 'a', 'b'] -> ['a', 'b']).
} // End of toSegments().

// Router: an append-only route table with first-match-wins semantics.
// Routes are tried in REGISTRATION order, so register specific paths before
// param paths that could shadow them (e.g. /api/events/search before
// /api/events/:id) — same rule as every small router, stated here on purpose.
export class Router {
  #routes = []; // PRIVATE: the route table [{ method, path, segments, handler }] in registration order — only add/match touch it.

  // add(method, path, handler): register a route. Returns this (chainable).
  // Validation is strict and immediate (TypeError = programmer error at
  // startup): a non-empty method, an absolute path (starts with '/'), a
  // function handler, and well-formed ':param' names.
  add(method, path, handler) {
    if (typeof method !== 'string' || method.trim() === '') { // Method must be a non-blank string ("GET", "POST"...).
      throw new TypeError('A route requires an HTTP method'); // Fail at startup, where the stack trace points at the bad registration.
    } // End of method check.
    if (typeof path !== 'string' || !path.startsWith('/')) { // Path must be absolute — "/health", never "health" (relative patterns would silently never match).
      throw new TypeError('A route path must be an absolute path starting with /'); // Same startup-failure reasoning.
    } // End of path check.
    if (typeof handler !== 'function') { // The handler must be callable — app.js will invoke it per request.
      throw new TypeError('A route handler must be a function'); // Registering a non-function is a bug to surface now, not a 500 later.
    } // End of handler check.
    const segments = toSegments(path); // Pre-split the pattern ONCE at registration (matching then only compares arrays).
    for (const segment of segments) { // Validate every ':param' segment's name...
      if (segment.startsWith(':') && !PARAM_NAME.test(segment.slice(1))) { // ...a bare ':' or '::id' or ':user-id' is malformed.
        throw new TypeError(`Invalid route parameter in path: ${path}`); // Name the offending path so the fix is obvious from the error.
      } // End of malformed-param branch.
    } // End of segment validation.
    this.#routes.push({ method: method.trim().toUpperCase(), path, segments, handler }); // Store the route (method canonicalised to UPPER so 'get' and 'GET' are the same route).
    return this; // Return the router so registrations can chain: router.get(...).post(...).
  } // End of add().

  // get(path, handler): shorthand for add('GET', ...) — the read verbs.
  get(path, handler) {
    return this.add('GET', path, handler); // Delegate: one validation/registration path, no duplication.
  } // End of get().

  // post(path, handler): shorthand for add('POST', ...) — the create/act verbs.
  post(path, handler) {
    return this.add('POST', path, handler); // Delegate, as above.
  } // End of post().

  // put(path, handler): shorthand for add('PUT', ...) — full replacement (Build 4+ spare).
  put(path, handler) {
    return this.add('PUT', path, handler); // Delegate, as above.
  } // End of put().

  // patch(path, handler): shorthand for add('PATCH', ...) — partial update (spare).
  patch(path, handler) {
    return this.add('PATCH', path, handler); // Delegate, as above.
  } // End of patch().

  // delete(path, handler): shorthand for add('DELETE', ...) — removal (spare).
  delete(path, handler) {
    return this.add('DELETE', path, handler); // Delegate, as above. (Named `delete` like the HTTP method; legal as a method name.)
  } // End of delete().

  // match(method, path): find the first route handling method+path.
  // Returns { handler, params } on a hit (params decoded), or null on a miss.
  // A segment-count mismatch can never match (params capture exactly ONE
  // segment — '/events/a/b' does not match '/events/:id'). Registration
  // order decides between overlapping patterns (first match wins).
  match(method, path) {
    const wantedMethod = String(method ?? '').trim().toUpperCase(); // Canonicalise the request method the same way add() canonicalised registrations.
    const actualSegments = toSegments(path); // The request path, split for comparison (query/trailing-slash already normalised away).
    for (const route of this.#routes) { // Try routes in registration order (first match wins — see class comment).
      if (route.method !== wantedMethod) continue; // Wrong method: this route is for another verb; keep looking.
      if (route.segments.length !== actualSegments.length) continue; // Wrong shape: '/events/:id' (2) can never match '/events/a/b' (3).
      const params = {}; // Captured ':param' values for THIS candidate route (discarded if a later segment fails).
      let matches = true; // Optimistic: assume match until a segment disagrees.
      for (let index = 0; index < route.segments.length; index += 1) { // Walk the pattern and the request side by side...
        const expected = route.segments[index]; // The pattern segment (literal or ':param').
        const actual = actualSegments[index]; // The request's segment at the same position.
        if (expected.startsWith(':')) { // A ':param' pattern segment captures whatever is here...
          if (actual === '') { matches = false; break; } // ...but never an EMPTY segment (a param must capture something real).
          try { // Percent-decode the captured segment ("%20" -> " ", "%C3%A9" -> "é")...
            params[expected.slice(1)] = decodeURIComponent(actual); // ...so handlers see the value the client MEANT, not its encoding.
          } catch { // Malformed percent-encoding (e.g. "%E0%A4%A") makes decodeURIComponent throw URIError...
            throw new DomainError('INVALID_PATH', 'The request path is invalid'); // ...which is the client's fault: INVALID_PATH (HTTP 400), reported, not crashed.
          } // End of decode attempt.
        } else if (expected !== actual) { // A literal segment must match byte-for-byte...
          matches = false; // ...any disagreement kills this candidate route.
          break; // Stop early — no point comparing further segments of a dead candidate.
        } // End of segment comparison.
      } // End of segment walk.
      if (matches) return { handler: route.handler, params }; // Full match: hand app.js the handler + captured params.
    } // End of route scan — no route matched.
    return null; // Miss: app.js decides what a miss means (JSON 404 for /api, static file otherwise).
  } // End of match().
} // End of Router class.

// createRouter(): convenience factory for callers that prefer functions to
// `new` — returns an empty Router. (Both spellings are supported on purpose:
// app.js/server.js use the factory; tests use the class. Same object either way.)
export function createRouter() {
  return new Router(); // A fresh, empty route table.
} // End of createRouter().
