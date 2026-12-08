// =============================================================================
// VibeGate · src/http/routes.js · Build 4 — REST endpoints (translation only)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: map HTTP <-> service calls, NOTHING more. Each handler
// reads the actor header / params / query / body, calls ONE service method,
// and wraps the result as {status, body}. No business rules live here (the
// architecture doc forbids it): validation, ownership, capacity and state
// decisions are all in domain/services. Until Build 7 (login), the caller
// identifies itself with the x-user-id header — routes pass it through as
// actorId (undefined when absent; services decide UNAUTHENTICATED).
// =============================================================================

// actorOf(request): extract the caller's claimed identity, or undefined.
// Node lower-cases header names; the value is a string when present.
function actorOf(request) {
  return request.headers['x-user-id']; // May be undefined — services' requireActor turns absence into UNAUTHENTICATED where identity is mandatory.
} // End of actorOf().

// toNumber(value): query strings are text — convert the numeric field.
// ''/absent -> undefined (no filter); anything else -> Number(value),
// INCLUDING NaN/fractions, which the domain then rejects as VALIDATION
// (routes translate types; domain judges validity — one home for the rules).
function toNumber(value) {
  return value === undefined || value === '' ? undefined : Number(value); // Number('abc')=NaN and Number('10.5')=10.5 flow to filterEvents' VALIDATION — deliberate.
} // End of toNumber().

// searchCriteria(query): shape the raw query object into filter criteria.
// onlyAvailable accepts 'true'/'1' as on (the two spellings clients use);
// everything else is off — precisely, so ?onlyAvailable=yes does not surprise.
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

// registerApiRoutes(router, { eventService, bookingService }): attach every
// Build 4 endpoint to the router. Returns the router (chainable wiring).
export function registerApiRoutes(router, { eventService, bookingService }) {
  // --- Events (S02–S05 through the API) --------------------------------------
  router.post('/api/events', async ({ request, body }) => ({ // CREATE EVENT (organizer): 201 + the draft.
    status: 201, // Created -> 201 (a new resource now exists).
    body: await eventService.createEvent(actorOf(request), body), // Service decides identity/validation/ownership-of-record.
  })); // End of POST /api/events.
  router.get('/api/events', async ({ query }) => ({ // SEARCH published events (anyone, drafts hidden by the service).
    status: 200, // Read -> 200.
    body: { events: await eventService.searchPublishedEvents(searchCriteria(query), query.sort || 'date') }, // {events:[...]} envelope; sort defaults to 'date' in the service/domain too.
  })); // End of GET /api/events.
  router.get('/api/events/:id', async ({ request, params }) => ({ // VIEW one event (published: anyone; draft: organizer only — service decides).
    status: 200, // Read -> 200.
    body: await eventService.getEvent(actorOf(request), params.id), // Actor may be undefined (anonymous) — drafts then 404 in the service.
  })); // End of GET /api/events/:id.
  router.post('/api/events/:id/tiers', async ({ request, params, body }) => ({ // ADD TIER (organizer-owner): 201 + tier.
    status: 201, // Created -> 201.
    body: await eventService.addTier(actorOf(request), params.id, body), // Ownership + field rules in the service.
  })); // End of POST /api/events/:id/tiers.
  router.post('/api/events/:id/publish', async ({ request, params }) => ({ // PUBLISH (S04): draft -> public.
    status: 200, // State change on an existing resource -> 200.
    body: await eventService.publishEvent(actorOf(request), params.id), // No-tiers -> INVALID_STATE in the service.
  })); // End of POST /api/events/:id/publish.
  router.post('/api/events/:id/unpublish', async ({ request, params }) => ({ // UNPUBLISH (S04): public -> draft.
    status: 200, // State change -> 200.
    body: await eventService.unpublishEvent(actorOf(request), params.id), // Idempotent in the service.
  })); // End of POST /api/events/:id/unpublish.

  // --- Bookings (S06–S07 through the API) --------------------------------------
  router.post('/api/bookings', async ({ request, body }) => ({ // BOOK tickets: 201 + pending booking.
    status: 201, // Created -> 201.
    body: await bookingService.book(actorOf(request), body), // Capacity/state rules in the service (+domain).
  })); // End of POST /api/bookings.
  router.get('/api/bookings', async ({ request }) => ({ // MY bookings (own only, newest first, enriched).
    status: 200, // Read -> 200.
    body: { bookings: await bookingService.listMine(actorOf(request)) }, // {bookings:[...]} envelope, mirroring the events list.
  })); // End of GET /api/bookings.
  router.get('/api/bookings/:reference', async ({ request, params }) => ({ // VIEW one booking by reference (owner only).
    status: 200, // Read -> 200.
    body: await bookingService.getBooking(actorOf(request), params.reference), // 404 unknown / 403 not-yours decided in the service.
  })); // End of GET /api/bookings/:reference.
  router.post('/api/bookings/:reference/pay', async ({ request, params, body }) => ({ // PAY (mock): pending -> paid.
    status: 200, // State change -> 200 (declined -> 402 from the shell's code map, booking stays pending).
    body: await bookingService.pay(actorOf(request), params.reference, body), // State machine + gateway in the service.
  })); // End of POST /api/bookings/:reference/pay.
  router.post('/api/bookings/:reference/cancel', async ({ request, params }) => ({ // CANCEL unpaid: pending -> cancelled, seats released.
    status: 200, // State change -> 200 (paid -> 409 INVALID_STATE until Build 8 refunds).
    body: await bookingService.cancel(actorOf(request), params.reference), // Release-exactly-once enforced in the service.
  })); // End of POST /api/bookings/:reference/cancel.

  return router; // Hand the wired router back (server.js passes it to the shell).
} // End of registerApiRoutes().
