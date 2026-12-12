// =============================================================================
// VibeGate · public/js/api.js · Build 7 — THE API SEAM, now on the real API
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: the ONLY module pages call for data (unchanged contract
// from Build 6's mock — same function names, shapes and error codes) — but
// since Build 7 every call is a real fetch() to our API with the stored
// Bearer token attached. Pages never fetch() themselves and never saw the
// mock: THIS one-file swap is the entire Build 6->7 frontend change.
// Errors reject as Error objects carrying {status, code, message} exactly
// like the mock did, so page error handling is identical. A 401 from a
// non-auth endpoint clears the stored session (dead token -> re-login).
// =============================================================================

// Session storage — token attach/clear + post-login persistence.
import { clearSession, getToken, setSession, setUser } from './session.js';

// SUCCESS_TOKEN / DECLINED_TOKEN: the mock gateway's token spellings (pages
// map test-card numbers to these). Exported for parity with the Build 6 mock
// seam — the visual E2E caught their absence (pay sent paymentToken:undefined).
export const SUCCESS_TOKEN = 'tok_success';
export const DECLINED_TOKEN = 'tok_declined';

// apiBase(): where the API lives. '' in the browser = same origin (our server
// serves pages AND api). Tests may preset globalThis.__VIBEGATE_API_BASE__.
function apiBase() {
  return globalThis.__VIBEGATE_API_BASE__ ?? ''; // Read at CALL time (tests set it after import).
} // End of apiBase().

// request(path, {method, body}): one authenticated JSON call -> parsed data.
// Throws Error{status,code,message} on any non-2xx (shape mirrors the server's
// {"error":{code,message}}), so pages branch on err.code as they did with the mock.
async function request(path, { method = 'GET', body } = {}) {
  const headers = {}; // Headers for this call...
  const token = getToken(); // ...plus the credential when logged in...
  if (token) headers.authorization = `Bearer ${token}`; // Bearer attach (guards.js verifies signature+expiry server-side).
  if (body !== undefined) headers['content-type'] = 'application/json'; // JSON marker for writes.
  const response = await fetch(`${apiBase()}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); // The real HTTP call (same-origin in the browser).
  const text = await response.text(); // Whole body as text first...
  let data = null; // Parsed body (null for empty responses)...
  try { data = text ? JSON.parse(text) : null; } catch { data = text; } // ...JSON normally, raw text fallback (defensive).
  if (!response.ok) { // Server refused (any 4xx/5xx): translate to the page-facing error shape.
    const code = data?.error?.code ?? `HTTP_${response.status}`; // Server code when present (SOLD_OUT, VALIDATION...), synthetic otherwise.
    const message = data?.error?.message ?? `Request failed (${response.status})`; // Human message from the server when available.
    if (response.status === 401 && !path.includes('/api/auth/')) clearSession(); // Dead/expired token: forget it (pages redirect to login on next load). Login failures (auth paths) never clear a not-yet-set session distinction... they also just clear nothing useful — excluded for clarity.
    throw Object.assign(new Error(message), { status: response.status, code }); // Error + machine fields (identical contract to the mock's apiError).
  } // End of error branch.
  return data; // Success payload (already the right shape per endpoint).
} // End of request().

// queryString(criteria): build "?a=b&c=d" skipping absent values (listEvents).
function queryString(criteria) {
  const params = new URLSearchParams(); // Spec-compliant encoding builder.
  for (const [key, value] of Object.entries(criteria)) { // Each criterion...
    if (value === undefined || value === null || value === '' || value === false) continue; // ...absent/false means "no filter" (never send onlyAvailable=false noise... false is the default anyway).
    params.set(key, String(value)); // Numbers/booleans stringify (server converts + validates).
  } // End of param loop.
  const qs = params.toString(); // Encoded query (without '?')...
  return qs ? `?${qs}` : ''; // ...prefixed only when non-empty.
} // End of queryString().

// --- Events -------------------------------------------------------------------
// listEvents(criteria): GET /api/events -> {events,total,limit,offset} (published, filtered+sorted+paged server-side, Build 10).
export async function listEvents(criteria = {}) {
  return request(`/api/events${queryString({ ...criteria, sort: criteria.sort || 'date', limit: criteria.limit ?? 20, offset: criteria.offset ?? 0 })}`); // Default page matches the server (20, offset 0) while still passing caller paging through.
} // End of listEvents().

// getEvent(id): GET /api/events/:id -> event summary with enriched tiers.
export async function getEvent(id) {
  return request(`/api/events/${encodeURIComponent(id)}`); // Encoded id segment (ids are UUIDs — belt and braces).
} // End of getEvent().

// createEvent(input): POST /api/events (organizer token required) -> draft view.
export async function createEvent(input) {
  return request('/api/events', { method: 'POST', body: input }); // {title,city,venue,startsAt} — server validates + owns.
} // End of createEvent().

// addTier(eventId, input): POST /api/events/:id/tiers (organizer-owner) -> tier view.
export async function addTier(eventId, input) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, { method: 'POST', body: input }); // {name,priceCents,capacity}.
} // End of addTier().

// publishEvent(id): POST /api/events/:id/publish (organizer-owner).
export async function publishEvent(id) {
  return request(`/api/events/${encodeURIComponent(id)}/publish`, { method: 'POST' }); // No body (guard+service decide).
} // End of publishEvent().

// unpublishEvent(id): POST /api/events/:id/unpublish (organizer-owner).
export async function unpublishEvent(id) {
  return request(`/api/events/${encodeURIComponent(id)}/unpublish`, { method: 'POST' }); // Back to draft.
} // End of unpublishEvent().

// listMyEvents(): GET /api/my/events (organizer) -> {events} incl. drafts.
export async function listMyEvents() {
  return request('/api/my/events'); // Dashboard feed.
} // End of listMyEvents().

// --- Bookings -------------------------------------------------------------------
// createBooking({tierId, quantity}): POST /api/bookings (attendee) -> pending booking.
export async function createBooking({ tierId, quantity } = {}) {
  return request('/api/bookings', { method: 'POST', body: { tierId, quantity } }); // Server prices it (never client-supplied).
} // End of createBooking().

// getBooking(reference): GET /api/bookings/:reference (owner; others 404).
export async function getBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}`); // Privacy handled server-side.
} // End of getBooking().

// listMyBookings(): GET /api/bookings (attendee) -> {bookings} enriched, newest first.
export async function listMyBookings() {
  return request('/api/bookings'); // My Tickets feed.
} // End of listMyBookings().

// pay(reference, paymentToken): POST /api/bookings/:reference/pay (mock token).
export async function pay(reference, paymentToken) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, { method: 'POST', body: { paymentToken } }); // Declined -> err.code PAYMENT_DECLINED (page keeps the hold/retry UX from Build 6).
} // End of pay().

// cancelBooking(reference): POST /api/bookings/:reference/cancel (owner, unpaid).
export async function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, { method: 'POST' }); // Releases seats server-side.
} // End of cancelBooking().

// refundQuote(reference): GET /api/bookings/:reference/refund-quote (owner) -> preview {refundCents, percent} without cancelling.
export async function refundQuote(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/refund-quote`); // Same pure policy as cancel — preview and charge can never disagree (modulo clock).
} // End of refundQuote().

// joinWaitlist({tierId, quantity}): POST /api/waitlist (attendee) -> entry (+position).
export async function joinWaitlist({ tierId, quantity = 1 } = {}) {
  return request('/api/waitlist', { method: 'POST', body: { tierId, quantity } }); // NOT_SOLD_OUT / ALREADY_ON_WAITLIST surface as err.code.
} // End of joinWaitlist().

// listMyWaitlistEntries(): GET /api/waitlist/me (attendee) -> {entries} active (waiting + offered, enriched).
export async function listMyWaitlistEntries() {
  return request('/api/waitlist/me'); // Offer cards + waiting lines render from this.
} // End of listMyWaitlistEntries().

// acceptWaitlistOffer(entryId): POST /api/waitlist/:id/accept (attendee-owner) -> pending booking.
export async function acceptWaitlistOffer(entryId) {
  return request(`/api/waitlist/${encodeURIComponent(entryId)}/accept`, { method: 'POST' }); // OFFER_EXPIRED past the deadline (err.code).
} // End of acceptWaitlistOffer().

// declineWaitlistOffer(entryId): POST /api/waitlist/:id/decline (attendee-owner) -> entry.
export async function declineWaitlistOffer(entryId) {
  return request(`/api/waitlist/${encodeURIComponent(entryId)}/decline`, { method: 'POST' }); // Offered seats pass onward server-side.
} // End of declineWaitlistOffer().

// ticketToken(reference): GET /api/bookings/:reference/ticket-token (owner) -> {token,...} signed QR payload.
export async function ticketToken(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/ticket-token`); // Paid bookings only (server decides 409 otherwise).
} // End of ticketToken().

// checkIn({token, eventId}): POST /api/checkin (staff) -> admitted booking summary.
export async function checkIn({ token, eventId } = {}) {
  return request('/api/checkin', { method: 'POST', body: { token, eventId } }); // Signature/state refusals surface as err.code (INVALID_TICKET etc.).
} // End of checkIn().

// --- Accounts (S01) -------------------------------------------------------------------
// signup(input): POST /api/auth/signup -> {token, user}; persists the session.
export async function signup(input) {
  const data = await request('/api/auth/signup', { method: 'POST', body: input }); // Server hashes + validates + issues.
  setSession(data.token, data.user); // Auto-logged-in (pages route by role next).
  return data; // {token, user} for the caller (pages mostly just redirect).
} // End of signup().

// login(input): POST /api/auth/login -> {token, user}; persists the session.
export async function login(input) {
  const data = await request('/api/auth/login', { method: 'POST', body: input }); // Uniform INVALID_CREDENTIALS on failure (thrown by request()).
  setSession(data.token, data.user); // Remember the fresh session.
  return data; // {token, user}.
} // End of login().

// me(): GET /api/auth/me -> public profile; refreshes the stored profile.
export async function me() {
  const data = await request('/api/auth/me'); // Guard-verified identity...
  setUser(data.user); // ...refresh stored profile (role/name may have changed server-side).
  return data.user; // The profile alone (pages/tests convenience).
} // End of me().

// logout(): forget the local session (server tokens are stateless — nothing to revoke).
export function logout() {
  clearSession(); // Drop token+profile (next API call goes anonymous and pages redirect to login where needed).
} // End of logout().
