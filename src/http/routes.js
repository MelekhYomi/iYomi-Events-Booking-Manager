// =============================================================================
// VibeGate · src/http/routes.js · Build 7 — REST endpoints (translation + guards)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: map HTTP <-> service calls, apply ROLE guards, nothing
// more. No business rules live here: validation/ownership/capacity/state
// decisions are services+domain. Build 7 changes identity ONLY: the
// x-user-id header is retired — routes now verify the Bearer token via
// guards.js (requireUser/requireRole/optionalUser) and pass the resulting
// actor {id, role} to services. Role gates live here (HTTP edge); ownership
// ("is it yours?") lives in services, as the architecture doc prescribes.
// =============================================================================

// createGuards — token verification + role gates (guards.js).
import { createGuards } from './guards.js';

// DomainError — route-level refusals (RATE_LIMITED) carry codes for the shell map.
import { DomainError } from '../domain/errors.js';

// createRateLimiter/clientKey — per-IP attempt throttling for login + check-in (Build 9).
import { clientKey, createRateLimiter } from '../lib/rateLimit.js';

// openApiDocument — the live API contract served at GET /openapi.json (post-Build-9 alignment).
import { openApiDocument } from './openapi.js';

// toNumber(value): query strings are text — convert numeric fields.
// ''/absent -> undefined (no filter); anything else -> Number(value),
// INCLUDING NaN/fractions, which the domain then rejects as VALIDATION
// (routes translate types; domain judges validity — one home for the rules).
function toNumber(value) {
  return value === undefined || value === '' ? undefined : Number(value); // Number('abc')=NaN flows to filterEvents' VALIDATION — deliberate.
} // End of toNumber().

// searchCriteria(query): shape the raw query object into filter criteria.
// onlyAvailable accepts 'true'/'1' as on; everything else is off — precisely,
// so ?onlyAvailable=yes does not surprise.
function searchCriteria(query) {
  return { // The criteria object eventService.searchPublishedEvents expects...
    q: query.q, // ...text needle (undefined when absent)...
    city: query.city, // ...city needle...
    from: query.from, // ...lower date bound (validated in domain)...
    to: query.to, // ...upper date bound (whole-day handled in domain)...
    maxPriceCents: toNumber(query.maxPriceCents), // ...price cap, typed (validated in domain)...
    onlyAvailable: query.onlyAvailable === 'true' || query.onlyAvailable === '1', // ...availability flag, strictly 'true'/'1'.
  }; // End of criteria object.
} // End of searchCriteria().

// registerApiRoutes(router, {eventService, bookingService, authService, authSecret, now}):
// attach every endpoint + its guard to the router. Returns the router.
export function registerApiRoutes(router, { eventService, bookingService, authService, authSecret, waitlistService, checkinService, now }) {
  const { optionalUser, requireUser, requireRole } = createGuards({ authSecret, now }); // Guard trio bound to this server's secret/clock (now may be undefined -> guards default Date.now).
  const loginLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 }); // Credential-stuffing brake: 10 login attempts/min/IP.
  const checkinLimiter = createRateLimiter({ limit: 120, windowMs: 60_000 }); // Door throughput brake: generous (real scans are sparse), still bounds QR guessing.
  // enforceLimit(limiter, request, label): throw RATE_LIMITED (429) when the caller's bucket is full.
  function enforceLimit(limiter, request, label) {
    const verdict = limiter.check(clientKey(request, label)); // Record/check this attempt (label namespaces the bucket).
    if (!verdict.allowed) throw new DomainError('RATE_LIMITED', `Too many attempts — wait ${verdict.retryAfterSeconds}s and try again`); // 429 via the shell map; retry hint from the limiter.
  } // End of enforceLimit().

  router.get('/openapi.json', () => ({ status: 200, body: openApiDocument })); // Live OpenAPI document (public/docs.html renders it; scripts/export-openapi.js snapshots it to docs/openapi.json).

  // --- Accounts (S01): anyone may attempt signup/login; me needs a token ------
  router.post('/api/auth/signup', async ({ body }) => ({ // SIGN UP: create account + token.
    status: 201, // Created -> 201.
    body: await authService.signup(body), // {token, user} — validation/hashing/duplicates in the service.
  })); // End of POST /api/auth/signup.
  router.post('/api/auth/login', async ({ request, body }) => ({ // LOG IN: verify + token (rate-limited per IP).
    status: 200, // Authenticated (nothing created) -> 200.
    body: await (async () => { enforceLimit(loginLimiter, request, 'login'); return authService.login(body); })(), // Throttle FIRST (429 before any credential work), then the uniform-failure login.
  })); // End of POST /api/auth/login.
  router.get('/api/auth/me', async ({ request }) => ({ // WHO AM I: token -> public profile.
    status: 200, // Read -> 200.
    body: { user: await authService.me(requireUser(request).id) }, // Guard authenticates; service resolves the profile (hash never leaves).
  })); // End of GET /api/auth/me.

  // --- Events (S02–S05): organizers write (role-gated), everyone reads ----------
  router.post('/api/events', async ({ request, body }) => ({ // CREATE EVENT (organizer): 201 + draft.
    status: 201, // Created.
    body: await eventService.createEvent(requireRole(request, 'organizer'), body), // Role gate here; ownership-of-record + validation in service.
  })); // End of POST /api/events.
  router.get('/api/events', async ({ query }) => ({ // SEARCH published events (public — no guard, drafts excluded in service).
    status: 200, // Read.
    body: await eventService.searchPublishedEventsPage(searchCriteria(query), query.sort || 'date', { limit: toNumber(query.limit), offset: toNumber(query.offset) }), // Build 10 paginated envelope {events,total,limit,offset}; routes convert text->numbers, service/domain validate.
  })); // End of GET /api/events.
  router.get('/api/my/events', async ({ request }) => ({ // MY EVENTS (organizer): drafts included (dashboard feed).
    status: 200, // Read.
    body: { events: await eventService.listOwnEvents(requireRole(request, 'organizer')) }, // {events:[...]} — registered BEFORE /:id so 'my' is never captured as an id (registration order matters; segments differ anyway: 3 vs 3? /api/my/events vs /api/events/:id differ at segment 2 — safe either way, explicit first).
  })); // End of GET /api/my/events.
  router.get('/api/events/:id', async ({ request, params }) => ({ // VIEW one event (published: anyone; draft: organizer only — service decides).
    status: 200, // Read.
    body: await eventService.getEvent(optionalUser(request), params.id), // Optional actor (null when anonymous; INVALID token still 401s via optionalUser).
  })); // End of GET /api/events/:id.
  router.patch('/api/events/:id', async ({ request, params, body }) => ({ // EDIT EVENT (organizer-owner): 200 + updated view.
    status: 200, // State change.
    body: await eventService.updateEvent(requireRole(request, 'organizer'), params.id, body), // Role gate here; ownership + field rules in service.
  })); // End of PATCH /api/events/:id.
  router.post('/api/events/:id/tiers', async ({ request, params, body }) => ({ // ADD TIER (organizer-owner): 201.
    status: 201, // Created.
    body: await eventService.addTier(requireRole(request, 'organizer'), params.id, body), // Role here; ownership+fields in service.
  })); // End of POST tiers.
  router.post('/api/events/:id/publish', async ({ request, params }) => ({ // PUBLISH (S04).
    status: 200, // State change.
    body: await eventService.publishEvent(requireRole(request, 'organizer'), params.id), // No-tiers INVALID_STATE in service.
  })); // End of POST publish.
  router.post('/api/events/:id/unpublish', async ({ request, params }) => ({ // UNPUBLISH (S04).
    status: 200, // State change.
    body: await eventService.unpublishEvent(requireRole(request, 'organizer'), params.id), // Idempotent in service.
  })); // End of POST unpublish.

  // --- Bookings (S06–S07, S13): attendees only, and only their own -------------------
  router.post('/api/bookings', async ({ request, body }) => ({ // BOOK tickets (attendee): 201 pending.
    status: 201, // Created.
    body: await bookingService.book(requireRole(request, 'attendee'), body), // Organizer/staff booking -> 403 at this gate.
  })); // End of POST /api/bookings.
  router.get('/api/bookings', async ({ request }) => ({ // MY BOOKINGS (attendee): own only, newest first.
    status: 200, // Read.
    body: { bookings: await bookingService.listMine(requireRole(request, 'attendee')) }, // S13 list privacy (repository-filtered).
  })); // End of GET /api/bookings.
  router.get('/api/bookings/:reference', async ({ request, params }) => ({ // VIEW own booking (other people's -> 404 in service).
    status: 200, // Read.
    body: await bookingService.getBooking(requireRole(request, 'attendee'), params.reference), // Privacy rule in service getOwnBooking.
  })); // End of GET booking.
  router.post('/api/bookings/:reference/pay', async ({ request, params, body }) => ({ // PAY (mock): pending -> paid.
    status: 200, // State change (declined -> 402 via shell map).
    body: await bookingService.pay(requireRole(request, 'attendee'), params.reference, body), // Machine + gateway in service.
  })); // End of POST pay.
  router.get('/api/bookings/:reference/ticket-token', async ({ request, params }) => ({ // TICKET TOKEN (attendee-owner): signed QR payload for paid bookings.
    status: 200, // Read (minting is idempotent — tokens differ only by iat).
    body: await bookingService.ticketTokenFor(requireRole(request, 'attendee'), params.reference), // Owner-only (404 privacy in service).
  })); // End of GET ticket-token.
  router.post('/api/bookings/:reference/cancel', async ({ request, params }) => ({ // CANCEL booking (attendee-owner): pending free, paid refunded by policy (Build 8).
    status: 200, // State change (response carries refundCents/refundPercent from Build 8).
    body: await bookingService.cancel(requireRole(request, 'attendee'), params.reference), // CAS exactly-once + refund in service.
  })); // End of POST cancel.
  router.get('/api/bookings/:reference/refund-quote', async ({ request, params }) => ({ // REFUND QUOTE (attendee-owner): preview before confirming a cancel.
    status: 200, // Read.
    body: await bookingService.refundQuote(requireRole(request, 'attendee'), params.reference), // Same pure policy as cancel (no mutation).
  })); // End of GET refund-quote.

  // --- Waitlist (S11/S12, Build 8): attendee queue + timed offers -------------------------
  router.post('/api/waitlist', async ({ request, body }) => ({ // JOIN the waitlist for a sold-out tier.
    status: 201, // Created -> 201.
    body: await waitlistService.join(requireRole(request, 'attendee'), body), // NOT_SOLD_OUT / ALREADY_ON_WAITLIST in service.
  })); // End of POST /api/waitlist.
  router.get('/api/waitlist/me', async ({ request }) => ({ // MY waitlist entries (waiting + offered, enriched).
    status: 200, // Read.
    body: { entries: await waitlistService.listMine(requireRole(request, 'attendee')) }, // {entries:[...]} envelope (offers drive My Tickets' accept UI).
  })); // End of GET /api/waitlist/me.
  router.post('/api/waitlist/:id/accept', async ({ request, params }) => ({ // ACCEPT an offer -> pending booking (seats already held).
    status: 201, // A booking is created -> 201.
    body: await waitlistService.accept(requireRole(request, 'attendee'), params.id), // OFFER_EXPIRED past deadline (service).
  })); // End of POST accept.
  router.post('/api/waitlist/:id/decline', async ({ request, params }) => ({ // DECLINE an offer / leave the line.
    status: 200, // State change (entry returned).
    body: await waitlistService.decline(requireRole(request, 'attendee'), params.id), // Offered seats release + pass onward in service.
  })); // End of POST decline.

  // --- Door check-in (S14/S15): staff only, rate-limited, signature-verified ----------------
  router.post('/api/checkin', async ({ request, body }) => ({ // CHECK IN a scanned ticket at its event's door.
    status: 200, // Admission recorded (state change on the booking).
    body: await (async () => { enforceLimit(checkinLimiter, request, 'checkin'); return checkinService.checkIn(requireRole(request, 'staff'), body); })(), // Throttle, then staff gate, then signature+state machine in the service.
  })); // End of POST /api/checkin.

  return router; // Hand the wired router back (server.js passes it to the shell).
} // End of registerApiRoutes().
