// =============================================================================
// VibeGate · src/http/app.js · Build 3 — the HTTP shell (no business rules!)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job (the "routes" layer's outer half): turn HTTP bytes into a
// handler call and the handler's result back into HTTP bytes. It serves
// /health, dispatches matched routes, serves static files from public/, and
// shapes EVERY error the same way: {"error":{"code","message"}}. It contains
// NO booking/event rules — those live in domain/services (Build 4) — and a
// stack trace NEVER reaches the client: unknown failures collapse to a
// generic 500 with no internal detail.
// =============================================================================

// createReadStream — stream static files to the response without loading whole files into memory.
import { createReadStream } from 'node:fs';

// realpath + stat — resolve symlinks/canonical paths and inspect files safely (containment checks below).
import { realpath, stat } from 'node:fs/promises';

// createServer — Node's built-in HTTP server (no framework, per the brief).
import { createServer } from 'node:http';

// extname / isAbsolute / relative / resolve / sep — path arithmetic for the
// "never escape public/" guarantee (resolve + relative containment checks).
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';

// fileURLToPath — turn this module's own URL into a filesystem path (for the default public/ dir).
import { fileURLToPath } from 'node:url';

// DomainError — expected failures carry a code; app.js maps code -> HTTP status.
import { DomainError } from '../domain/errors.js';

// Router — the method+path matcher (router.js) this shell dispatches through.
import { Router } from './router.js';

// applySecurityHeaders — CSP/nosniff/referrer hardening on every response (Build 9).
import { applySecurityHeaders } from './securityHeaders.js';

// DEFAULT_PUBLIC_DIRECTORY: <project root>/public/, derived from THIS file's
// location (src/http/app.js -> ../../public) so the server works from any cwd.
const DEFAULT_PUBLIC_DIRECTORY = fileURLToPath(new URL('../../public/', import.meta.url));

// CONTENT_TYPES: file extension -> Content-Type header for static serving.
// Browsers decide rendering/safety from this header, so it must be accurate
// (notably: .js as JavaScript, .html as HTML, everything unknown as binary).
const CONTENT_TYPES = {
  '.css': 'text/css; charset=utf-8', // Stylesheets.
  '.html': 'text/html; charset=utf-8', // Pages.
  '.ico': 'image/x-icon', // Favicons.
  '.jpeg': 'image/jpeg', // JPEG photos.
  '.jpg': 'image/jpeg', // JPEG photos (short extension, same type).
  '.js': 'text/javascript; charset=utf-8', // Browser ES modules (Build 6).
  '.json': 'application/json; charset=utf-8', // JSON data files.
  '.png': 'image/png', // PNG images.
  '.svg': 'image/svg+xml', // SVG images.
  '.txt': 'text/plain; charset=utf-8', // Plain text.
  '.webp': 'image/webp', // WebP images.
}; // End of the content-type table.

// STATUS_BY_CODE: THE one place a DomainError code becomes an HTTP status.
// Codes listed here get their precise status; any other DomainError code
// defaults to 400 (see the catch block). Each build adds its codes HERE
// and nowhere else (Build 4 added UNAUTHENTICATED/PAYMENT_DECLINED/FORBIDDEN).
const STATUS_BY_CODE = {
  VALIDATION: 400, // Bad input values (missing/fractional/out-of-range fields).
  INVALID_JSON: 400, // Body claimed JSON but did not parse.
  INVALID_PATH: 400, // Malformed percent-encoding in the URL path.
  UNAUTHENTICATED: 401, // No/invalid token identity (Build 4 x-user-id retired in Build 7).
  INVALID_CREDENTIALS: 401, // Login failed (unknown email OR wrong password — same message, Build 7).
  PAYMENT_DECLINED: 402, // Mock gateway declined the card; booking stays pending (Build 4).
  FORBIDDEN: 403, // Authenticated, but not yours/wrong role: not your event, or role gate failed (Builds 4/7).
  EMAIL_TAKEN: 409, // Signup with an already-registered email (Build 7).
  INVALID_TICKET: 401, // QR token signature/shape invalid (Build 9 door refusal).
  NOT_FOUND: 404, // No such event/tier/booking/route/file.
  WRONG_EVENT: 409, // Ticket presented at another event's door (Build 9).
  ALREADY_CHECKED_IN: 409, // Ticket already admitted — duplicate scan (Build 9).
  RATE_LIMITED: 429, // Too many login/checkin attempts from this IP (Build 9).
  REFUND_FAILED: 502, // Gateway refund failed after the CAS claim; booking rolled back to paid (Build 10).
  INVALID_TRANSITION: 409, // Booking state machine refused the move (Build 3's new code).
  SOLD_OUT: 409, // Capacity rule refused the booking (Build 1 code, wired now for Build 4).
  INVALID_STATE: 409, // Request clashes with current state (e.g. publish without tiers).
  NOT_SOLD_OUT: 409, // Waitlist join attempted while seats remain (Build 8 joining rules).
  ALREADY_ON_WAITLIST: 409, // Duplicate active waitlist entry for the tier (Build 8).
  OFFER_EXPIRED: 409, // Accepting an offer past its deadline (Build 8).
  EVENT_STARTED: 409, // Refund requested after the event started (Build 8 policy).
  BOOKING_EXPIRED: 409, // Paying a booking whose hold lapsed (Build 8 expiry).
}; // End of the code->status map.

// MAX_BODY_BYTES: the largest JSON body we will read (1 MB). Bodies beyond
// this are refused VALIDATION instead of being buffered without limit —
// an unbounded read is a trivial denial-of-service against our own server.
const MAX_BODY_BYTES = 1_000_000;

// sendJson(response, status, body, { headOnly }): write one JSON response.
// `headOnly` (HEAD requests): send the SAME headers (incl. content-length of
// the would-be body) but no body bytes, as HTTP requires for HEAD.
function sendJson(response, status, body, { headOnly = false } = {}) {
  const payload = JSON.stringify(body ?? null); // Serialise once (null body -> "null", never an empty 200-with-no-body surprise).
  response.writeHead(status, { // Status line + headers first...
    'content-type': 'application/json; charset=utf-8', // ...declaring JSON so clients parse it as data, not HTML.
    'content-length': Buffer.byteLength(payload), // Byte length (NOT string length — ₦ and accents are multi-byte in UTF-8).
  }); // End of writeHead.
  response.end(headOnly ? undefined : payload); // HEAD: headers only. Others: the JSON payload, then close.
} // End of sendJson().

// sendError(response, status, code, message, headOnly): the ONE error shape.
// Every failure in the whole app — 400/404/409/500 — returns exactly
// {"error":{"code","message"}} so clients (and tests) handle errors uniformly.
function sendError(response, status, code, message, headOnly = false) {
  sendJson(response, status, { error: { code, message } }, { headOnly }); // Delegate the writing; this helper owns the SHAPE.
} // End of sendError().

// readJsonBody(request): read + parse a JSON request body, or undefined.
// - No JSON content-type (or no body at all) -> undefined (handlers decide
//   whether a missing body is an error for their route).
// - Oversized -> VALIDATION. Unparseable -> INVALID_JSON.
// Chunks are buffered as BUFFERS and decoded once at the end: decoding chunk-
// by-chunk as text can split a multi-byte UTF-8 character across a chunk
// boundary and corrupt it (₦ at the seam) — Buffer.concat avoids that class.
async function readJsonBody(request) {
  const contentType = request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase(); // Media type only ("application/json; charset=utf-8" -> "application/json"); tolerant of a missing header.
  if (contentType !== 'application/json') return undefined; // Not JSON: we do not consume the stream here; handlers see body=undefined (Build 4 routes validate).
  const chunks = []; // Raw Buffer chunks, in arrival order.
  let total = 0; // Running byte count for the size cap.
  for await (const chunk of request) { // Stream the body in (backpressure-safe; no unbounded string building).
    total += chunk.length; // Count this chunk's BYTES (chunk is a Buffer here).
    if (total > MAX_BODY_BYTES) { // Cap exceeded mid-stream...
      throw new DomainError('VALIDATION', 'Request body is too large', { maxBytes: MAX_BODY_BYTES }); // ...refuse immediately instead of buffering the rest.
    } // End of cap check.
    chunks.push(chunk); // Keep the chunk for the single decode below.
  } // End of read loop — the whole body is buffered (bounded by the cap).
  if (total === 0) return undefined; // An empty body is "no body", not a JSON parse error (POSTs without bodies stay legal where handlers allow).
  const text = Buffer.concat(chunks).toString('utf8'); // Decode ONCE, whole: multi-byte characters split across chunks survive intact.
  try { // Parse the decoded text as JSON...
    return JSON.parse(text); // ...success: the parsed value (object/array/primitive) is the body.
  } catch { // Syntax error in the client's JSON...
    throw new DomainError('INVALID_JSON', 'Request body must contain valid JSON'); // ...report INVALID_JSON (400) — our parser's message/stack stays server-side.
  } // End of parse attempt.
} // End of readJsonBody().

// servePublicFile(response, pathname, publicDirectory, method): serve ONE
// file from public/ — and NEVER a file outside it. Two containment checks:
//   1. Lexical: resolve(root, '.'+filePath) must stay under root — this
//      stops "/../src/server.js" and encoded variants (decoded first).
//   2. Realpath: after resolving symlinks, the real file must still be
//      under the real root — this stops a symlink inside public/ that
//      points outside it. Paths with no extension map to "<path>.html"
//      ("/event" -> "event.html", the Build 6 page convention); "/" is
//      "index.html". Missing files answer the standard JSON 404.
async function servePublicFile(response, pathname, publicDirectory, method) {
  let decodedPath; // The percent-decoded URL path ("/%2e%2e/x" -> "/../x") — decoded BEFORE any check.
  try { // Decoding can throw on malformed percent-encoding...
    decodedPath = decodeURIComponent(pathname); // ...so it happens in its own guard...
  } catch { // Malformed encoding: the client's path is invalid, full stop.
    sendError(response, 400, 'INVALID_PATH', 'The request path is invalid', method === 'HEAD'); // Standard error shape, correct status.
    return; // Nothing served.
  } // End of decode guard.
  const root = resolve(publicDirectory); // Absolute public root (lexical base for containment check 1).
  const filePath = decodedPath === '/' ? '/index.html' : extname(decodedPath) ? decodedPath : `${decodedPath}.html`; // Root -> index; has-extension -> as-is; extensionless -> ".html" page.
  const requestedPath = resolve(root, `.${filePath}`); // Join under root ('.' prefix keeps an absolute-looking filePath from escaping via resolve semantics).
  const relativePath = relative(root, requestedPath); // Path from root to the target (lexical).
  if (isAbsolute(relativePath) || relativePath === '..' || relativePath.startsWith(`..${sep}`)) { // Target is outside root (or on another drive): lexical escape.
    sendError(response, 404, 'NOT_FOUND', 'File not found', method === 'HEAD'); // 404 (not 403): do not even confirm what exists outside public/.
    return; // Refuse before touching the filesystem.
  } // End of lexical containment check.
  try { // Filesystem phase: canonicalise, verify, stream.
    const [realRoot, realFile] = await Promise.all([realpath(root), realpath(requestedPath)]); // Resolve symlinks in BOTH paths (a missing root/file throws ENOENT -> handled in catch as 404).
    const actualRelativePath = relative(realRoot, realFile); // Where the REAL file sits relative to the REAL root.
    if (isAbsolute(actualRelativePath) || actualRelativePath === '..' || actualRelativePath.startsWith(`..${sep}`)) { // A symlink (or mount) escaped the root...
      sendError(response, 404, 'NOT_FOUND', 'File not found', method === 'HEAD'); // ...same silent 404.
      return; // Refuse.
    } // End of realpath containment check.
    const fileStats = await stat(realFile); // Inspect the canonical file...
    if (!fileStats.isFile()) { // ...a directory (or socket/fifo) is not a servable file here.
      sendError(response, 404, 'NOT_FOUND', 'File not found', method === 'HEAD'); // 404, standard shape.
      return; // Refuse.
    } // End of is-file check.
    if (filePath === '/docs.html') { // Documentation-only CSP widening: the Scalar CDN bundle (and its inline styles) must load for /docs.html, while every other page keeps the strict app-wide policy set at dispatch.
      response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https://cdn.jsdelivr.net; font-src 'self' data: https://cdn.jsdelivr.net; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
    } // End of docs-only policy override (replaces, never appends to, the dispatch-time header).
    response.writeHead(200, { // 200 + accurate headers...
      'content-length': fileStats.size, // ...exact byte count (clients can show progress / verify completeness).
      'content-type': CONTENT_TYPES[extname(realFile).toLowerCase()] ?? 'application/octet-stream', // Known extension -> precise type; unknown -> safe binary.
    }); // End of writeHead.
    if (method === 'HEAD') { // HEAD = "the headers GET would send, without the body"...
      response.end(); // ...so end immediately after the headers.
      return; // Done (the file is never even opened).
    } // End of HEAD shortcut.
    const stream = createReadStream(realFile); // Stream the file (constant memory, however large).
    stream.on('error', () => { // Mid-stream failure (file vanished, disk error...)...
      if (response.headersSent) response.destroy(); // Headers already gone: the only honest move is to abort the connection.
      else sendError(response, 500, 'INTERNAL_ERROR', 'An unexpected error occurred'); // No headers yet: a clean generic 500 (no detail leaked).
    }); // End of stream error handler.
    stream.pipe(response); // Flow file bytes into the response until EOF.
  } catch (error) { // Filesystem failures land here (missing root/file, permission...).
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') { // Missing file (or a non-directory where a directory was expected): the everyday 404.
      sendError(response, 404, 'NOT_FOUND', 'File not found', method === 'HEAD'); // Standard shape.
      return; // Handled.
    } // End of expected-missing branch.
    throw error; // Anything else is unexpected: rethrow into the 500 handler (logged server-side, generic to client).
  } // End of filesystem phase.
} // End of servePublicFile().

// createAppServer({ router, publicDirectory }): build (but do NOT listen) the
// VibeGate HTTP server. Listening is server.js's job; tests call listen(0)
// themselves on an ephemeral port. If the caller's router has no GET /health,
// one is registered here (health is infrastructure, not a business route).
export function createAppServer({ router = new Router(), publicDirectory = DEFAULT_PUBLIC_DIRECTORY } = {}) {
  if (!router.match('GET', '/health')) { // No health route registered by the caller...
    router.get('/health', () => ({ status: 200, body: { status: 'ok' } })); // ...register the standard one: 200 {"status":"ok"} (what uptime checks poll).
  } // End of health registration.
  return createServer(async (request, response) => { // Async handler: routing, body reading, file serving may all await I/O.
    applySecurityHeaders(response); // Build 9 hardening first: CSP/nosniff/referrer on EVERY response path below (setHeader merges into later writeHead calls).
    const headOnly = request.method === 'HEAD'; // HEAD discipline remembered for every send below (headers yes, body bytes no).
    try { // One guard for the whole request: ANY failure becomes the standard JSON error (or a destroyed socket if headers went out).
      let url; // Parsed request URL (pathname + query) — declared outside the inner try for the catch's sake.
      try { // Parsing can fail on exotic request targets (e.g. "OPTIONS *")...
        url = new URL(request.url, 'http://localhost'); // ...so parse against a dummy base (only pathname/search are ever read).
      } catch { // Unparseable target...
        throw new DomainError('INVALID_PATH', 'The request path is invalid'); // ...report INVALID_PATH (400) through the standard mapping below.
      } // End of URL parse guard.
      const route = router.match(request.method ?? 'GET', url.pathname) // Exact-method match first...
        ?? (headOnly ? router.match('GET', url.pathname) : null); // ...HEAD falls back to the GET route (same resource; body suppressed by headOnly).
      const body = await readJsonBody(request); // Read/parse any JSON body BEFORE dispatch (bad JSON is a 400 even before routing debates; undefined when absent/non-JSON).
      if (route) { // A handler owns this request...
        const query = Object.fromEntries(url.searchParams); // Query string as a plain object (repeated keys: last wins — documented behaviour).
        const result = await route.handler({ request, params: route.params, query, body }); // THE handler contract: ({request, params, query, body}) -> {status, body} (or a raw body value, status 200).
        const status = result?.status ?? 200; // Handler's status when given, else 200.
        const payload = result !== null && typeof result === 'object' && 'body' in result ? result.body : (result ?? null); // {status,body} unwraps to body; anything else IS the body (null/undefined -> JSON null).
        sendJson(response, status, payload, { headOnly }); // Serialise the result (HEAD-safe).
      } else if (url.pathname === '/api' || url.pathname.startsWith('/api/')) { // Unmatched API path (/api itself included)...
        sendError(response, 404, 'NOT_FOUND', 'API route not found', headOnly); // ...always JSON 404 — never an HTML error page for API callers.
      } else if (request.method === 'GET' || request.method === 'HEAD') { // Unmatched non-API read...
        await servePublicFile(response, url.pathname, publicDirectory, request.method); // ...serve from public/ (the Build 6 site lives here).
      } else { // Unmatched non-API write (POST/PUT/... to a page path): there is nothing to write to...
        sendError(response, 404, 'NOT_FOUND', 'Route not found', headOnly); // ...JSON 404, same shape.
      } // End of dispatch.
    } catch (error) { // Any DomainError, parse failure, or unexpected blow-up lands here.
      if (response.headersSent) { // Response already (partially) sent: a JSON error can no longer be represented...
        response.destroy(error); // ...abort the connection (the client sees a dropped response, which is at least honest).
        return; // Nothing more can be sent.
      } // End of headers-sent case.
      if (error instanceof DomainError) { // Expected business/client failure: map its code, show ITS message (safe by design)...
        sendError(response, STATUS_BY_CODE[error.code] ?? 400, error.code, error.message, headOnly); // ...400 for any DomainError code not yet in the map (fail-soft, never a crash).
        return; // Handled.
      } // End of DomainError case.
      sendError(response, 500, 'INTERNAL_ERROR', 'An unexpected error occurred', headOnly); // Unexpected: generic 500 — message/stack stay SERVER-side (in logs), never in the body.
    } // End of request guard.
  }); // End of createServer.
} // End of createAppServer().
