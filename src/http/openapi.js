// =============================================================================
// VibeGate · src/http/openapi.js · Post-Build-9 alignment — API documentation source
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: the live OpenAPI 3.1 document served at GET /openapi.json.
// It is the documentation source of truth; scripts/export-openapi.js renders
// it to docs/openapi.json for Hoppscotch/Postman/Insomnia imports. When a
// route or response shape changes in routes.js/services, change this file in
// the same commit — test/openapi.test.js fails if documented operations and
// registered routes drift apart.
// =============================================================================

const json = (schema) => ({ content: { 'application/json': { schema } } }); // Wrap a schema in a JSON response/request body object.
const ref = (name) => ({ $ref: `#/components/schemas/${name}` }); // Shorthand for a component-schema reference.

const errorResponse = (description, codes) => ({ // Build an OpenAPI error response object.
  description: `${description} Possible codes: ${codes.map((code) => `\`${code}\``).join(', ')}.`, // Human summary carrying the stable machine codes.
  ...json(ref('Error')), // The uniform {"error":{code,message}} body schema.
}); // End of errorResponse().

const asUser = [{ BearerAuth: [] }]; // Security requirement: a signed-in Bearer token is required.
const anyone = []; // Security requirement: no credential is required.
const optionalUser = [{}, { BearerAuth: [] }]; // Security requirement: anonymous or Bearer (invalid tokens still 401 via guards).
const eventIdParam = { name: 'id', in: 'path', required: true, description: 'Event id', schema: { type: 'string' } }; // Reused event-id parameter object.
const referenceParam = { name: 'reference', in: 'path', required: true, description: 'Booking reference, for example `A4WMMBBT`', schema: { type: 'string' } }; // Reused booking-reference parameter object.
const entryIdParam = { name: 'id', in: 'path', required: true, description: 'Waitlist entry id', schema: { type: 'string' } }; // Reused waitlist-entry parameter object.

const errors = { // Reusable error responses (one wording for each common refusal).
  validation: errorResponse('The input is missing or wrong.', ['VALIDATION', 'INVALID_JSON']), // 400-class request problems.
  unauthenticated: errorResponse('No token, or the token is edited or expired.', ['UNAUTHENTICATED']), // 401 authentication failures.
  forbidden: errorResponse('Your role is not allowed to do this, or the thing is not yours.', ['FORBIDDEN']), // 403 role/ownership refusals.
  notFound: errorResponse('It does not exist, or it is private to another user or a draft you cannot see.', ['NOT_FOUND']), // 404 including privacy-hidden resources.
};

export const openApiDocument = { // The complete document returned by GET /openapi.json.
  openapi: '3.1.0', // OpenAPI specification version.
  info: { // Human-facing API metadata.
    title: 'VibeGate Event Ticketing API', // Document title.
    version: '1.0.0', // Final capstone API version (Builds 7-9 contract).
    description: [ // Multi-paragraph contract summary for documentation renderers.
      'VibeGate: organizers publish events, attendees book and pay with mock tokens, waitlisted attendees receive timed seat offers, and staff admit signed QR tickets at the door.', // End-to-end domain summary.
      '', // Blank separator line.
      'Data is stored in **SQLite** (`data/ticketing.db`) and survives restarts. Seat reservation is atomic, so simultaneous buyers cannot oversell the last seats.', // Persistence and oversell guarantees.
      '', // Blank separator line.
      '**Who you are.** Sign up or log in, then send `Authorization: Bearer <token>`. Roles are `attendee`, `organizer`, and `staff`, checked server-side on every protected call. Login failures are uniform (`INVALID_CREDENTIALS`) and login/check-in are rate-limited per IP.', // Authentication and authorization contract.
      '', // Blank separator line.
      '**Money** is always a whole number of cents/kobo: `500000` represents 5,000.00. Refunds follow time-to-event tiers (>=7 days 100%, >=2 days 50%, otherwise 0%; started events refuse).', // Money and refund contract.
      '', // Blank separator line.
      '**Errors** always have the shape: `{ "error": { "code": "SOLD_OUT", "message": "..." } }`. QR payloads contain only a booking reference and issued-at time — never personal data.', // Error and QR privacy contract.
    ].join('\n'), // Join the description paragraphs with newlines.
  }, // End of info metadata.
  servers: [{ url: '/', description: 'This server' }], // Relative server entry so the live document works on any host/port.
  tags: [ // Operation group labels used by documentation renderers.
    { name: 'Accounts', description: 'Sign up, log in and identify the current user.' }, // Account operations.
    { name: 'Events', description: 'Organizers create and publish events. Anyone can search published events.' }, // Event operations.
    { name: 'Bookings', description: 'Attendees book, pay, cancel, preview refunds, and obtain signed QR ticket tokens.' }, // Booking operations.
    { name: 'Waitlist', description: 'Sold-out tiers use FIFO queues and 15-minute seat offers.' }, // Waitlist operations.
    { name: 'Door', description: 'Staff verify signed QR tickets and admit each paid ticket exactly once.' }, // Door operations.
    { name: 'System' }, // Infrastructure operations.
  ], // End of tags.
  paths: { // Every documented HTTP operation, keyed by templated path.
    '/health': { // Infrastructure health endpoint (also auto-registered by the shell).
      get: { // GET operation definition.
        tags: ['System'], // Group under System.
        summary: 'Health check', // Short operation name.
        operationId: 'health', // Stable machine-readable operation id.
        security: anyone, // Public endpoint.
        responses: { 200: { description: 'The server is up.', ...json({ type: 'object', properties: { status: { const: 'ok' } } }) } }, // Fixed liveness payload.
      }, // End of GET /health operation.
    }, // End of health path.
    '/openapi.json': { // Live machine-readable copy of this document.
      get: { // GET operation definition.
        tags: ['System'], // Group under System.
        summary: 'OpenAPI document', // Short operation name.
        operationId: 'getOpenApiDocument', // Stable operation id.
        security: anyone, // Public documentation endpoint.
        responses: { 200: { description: 'This OpenAPI document.', ...json({ type: 'object', additionalProperties: true }) } }, // The document itself (self-describing object).
      }, // End of GET /openapi.json operation.
    }, // End of OpenAPI-document path.
    '/api/auth/signup': { // Account creation endpoint.
      post: { // POST operation definition.
        tags: ['Accounts'], // Group under Accounts.
        summary: 'Sign up', // Short operation name.
        description: 'Creates an account, stores only a scrypt password hash, and returns a signed token. (S01)', // Contract details.
        operationId: 'signup', // Stable operation id.
        security: anyone, // Public endpoint.
        requestBody: { required: true, ...json(ref('NewAccount')) }, // Required signup payload schema.
        responses: { // Possible responses.
          201: { description: 'The new user and a signed token.', ...json(ref('AuthResult')) }, // Success payload.
          400: errors.validation, // Validation refusal.
          409: errorResponse('That email is already registered.', ['EMAIL_TAKEN']), // Duplicate-email refusal.
        }, // End of signup responses.
      }, // End of POST signup operation.
    }, // End of signup path.
    '/api/auth/login': { // Credential authentication endpoint.
      post: { // POST operation definition.
        tags: ['Accounts'], // Group under Accounts.
        summary: 'Log in', // Short operation name.
        description: 'Returns a signed token. Unknown email and wrong password intentionally return the same error. This endpoint is rate-limited per IP.', // Uniform-failure and throttling contract.
        operationId: 'login', // Stable operation id.
        security: anyone, // Public endpoint (credential itself authenticates).
        requestBody: { required: true, ...json(ref('Credentials')) }, // Required credentials schema.
        responses: { // Possible responses.
          200: { description: 'The user and a signed token.', ...json(ref('AuthResult')) }, // Success payload.
          401: errorResponse('Wrong email or password.', ['INVALID_CREDENTIALS']), // Uniform credential refusal.
          429: errorResponse('Too many login attempts from this IP.', ['RATE_LIMITED']), // Throttling refusal.
        }, // End of login responses.
      }, // End of POST login operation.
    }, // End of login path.
    '/api/auth/me': { // Current-user endpoint.
      get: { // GET operation definition.
        tags: ['Accounts'], // Group under Accounts.
        summary: 'Who am I', // Short operation name.
        description: 'Resolves the verified token subject to the public profile. The response is enveloped as `{user}`.', // Envelope note matching routes.js.
        operationId: 'me', // Stable operation id.
        security: asUser, // Bearer token required.
        responses: { 200: { description: 'The logged-in user.', ...json({ type: 'object', properties: { user: ref('User') } }) }, 401: errors.unauthenticated }, // Profile or authentication refusal.
      }, // End of GET me operation.
    }, // End of me path.
    '/api/events': { // Event collection endpoint (create + public search).
      post: { // POST operation definition.
        tags: ['Events'], // Group under Events.
        summary: 'Create an event', // Short operation name.
        description: 'Creates a draft owned by the organizer caller. Drafts are not on the public list. (S02)', // Draft/ownership contract.
        operationId: 'createEvent', // Stable operation id.
        security: asUser, // Bearer token required; organizer role enforced server-side.
        requestBody: { required: true, ...json(ref('NewEvent')) }, // Event creation schema.
        responses: { // Possible responses.
          201: { description: 'The new draft event.', ...json(ref('EventDetail')) }, // Created draft.
          400: errors.validation, // Validation refusal.
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Wrong-role refusal.
        }, // End of create-event responses.
      }, // End of POST /api/events operation.
      get: { // GET operation definition.
        tags: ['Events'], // Group under Events.
        summary: 'Search published events', // Short operation name.
        description: 'Search, filter and sort **published** events. Every parameter is optional; ties break by title, then id. (S05)', // Search contract.
        operationId: 'searchEvents', // Stable operation id.
        security: anyone, // Public endpoint.
        parameters: [ // Query parameters accepted by the route.
          { name: 'q', in: 'query', description: 'Text in the title or venue, ignoring case.', schema: { type: 'string' } }, // Free-text filter.
          { name: 'city', in: 'query', description: 'Exact city, ignoring case.', schema: { type: 'string' }, example: 'lagos' }, // Exact-city filter.
          { name: 'from', in: 'query', description: 'Earliest start, inclusive.', schema: { type: 'string', format: 'date-time' } }, // Lower date bound.
          { name: 'to', in: 'query', description: 'Latest start, inclusive. A date-only value includes the whole day.', schema: { type: 'string', format: 'date-time' } }, // Upper date bound.
          { name: 'maxPriceCents', in: 'query', description: 'Cheapest tier must cost at most this many whole cents. Tierless events are left out.', schema: { type: 'integer', minimum: 0 } }, // Price ceiling.
          { name: 'onlyAvailable', in: 'query', description: 'Use `true` or `1` to return only events with seats left.', schema: { type: 'string', enum: ['true', '1', 'false', '0'] } }, // Route accepts true/1 as on; other values are off.
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['date', 'price', 'availability'], default: 'date' } }, // Supported ordering keys.
          { name: 'limit', in: 'query', description: 'Page size (Build 10). Whole number >=1; values above 100 are capped to 100. Default 20.', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } }, // Page-size parameter (clamped server-side).
          { name: 'offset', in: 'query', description: 'Matches to skip before this page (Build 10). Whole number >=0. Default 0.', schema: { type: 'integer', minimum: 0, default: 0 } }, // Page-offset parameter.
        ], // End of search parameters.
        responses: { // Possible responses.
          200: { // Success response.
            description: 'One page of matching published events plus pre-slice paging metadata.', // Build 10 envelope note matching routes.js.
            ...json({ type: 'object', properties: { events: { type: 'array', items: ref('EventSummary') }, total: { type: 'integer', description: 'All matches before paging.' }, limit: { type: 'integer', description: 'Effective page size.' }, offset: { type: 'integer', description: 'Effective skip count.' } } }), // Paginated summaries payload.
          }, // End of success response.
          400: errors.validation, // Bad date, price, sort key, or paging value.
        }, // End of search responses.
      }, // End of GET /api/events operation.
    }, // End of events collection path.
    '/api/my/events': { // Organizer-owned events endpoint.
      get: { // GET operation definition.
        tags: ['Events'], // Group under Events.
        summary: 'My events', // Short operation name.
        description: 'The organizer\'s own events, drafts included.', // Dashboard contract.
        operationId: 'listMyEvents', // Stable operation id.
        security: asUser, // Bearer token required; organizer role enforced server-side.
        responses: { // Possible responses.
          200: { description: 'Your events.', ...json({ type: 'object', properties: { events: { type: 'array', items: ref('EventDetail') } } }) }, // Owned events envelope.
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Wrong-role refusal.
        }, // End of my-events responses.
      }, // End of GET /api/my/events operation.
    }, // End of my-events path.
    '/api/events/{id}': { // Single-event endpoint.
      get: { // GET operation definition.
        tags: ['Events'], // Group under Events.
        summary: 'View an event', // Short operation name.
        description: 'A published event for anyone, or your own draft when authenticated as its organizer. Includes each tier with seats left.', // Visibility contract.
        operationId: 'getEvent', // Stable operation id.
        security: optionalUser, // Anonymous or authenticated; invalid presented tokens still fail auth.
        parameters: [eventIdParam], // Event-id path parameter.
        responses: { 200: { description: 'The event and its tiers.', ...json(ref('EventDetail')) }, 401: errors.unauthenticated, 404: errors.notFound }, // Visibility-aware responses.
      }, // End of GET single-event operation.
      patch: { // PATCH operation definition (partial edit).
        tags: ['Events'], // Group under Events.
        summary: 'Edit an event', // Short operation name.
        description: 'Partially updates **your own** event: title, city, venue and/or startsAt. Omitted fields keep their stored values; id, organizerId and status are never client-settable (status changes via publish/unpublish). (S02)', // Edit contract.
        operationId: 'updateEvent', // Stable operation id.
        security: asUser, // Bearer token required; organizer-owner enforced server-side.
        parameters: [eventIdParam], // Event-id path parameter.
        requestBody: { required: true, ...json({ type: 'object', minProperties: 1, properties: { title: { type: 'string' }, city: { type: 'string' }, venue: { type: 'string' }, startsAt: { type: 'string', format: 'date-time' } } }) }, // Patch schema (at least one editable field).
        responses: { // Possible responses.
          200: { description: 'The updated event.', ...json(ref('EventDetail')) }, // Updated view.
          400: errors.validation, // Shape or field refusal (or an empty patch).
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Not your event.
          404: errors.notFound, // Unknown id.
        }, // End of edit responses.
      }, // End of PATCH single-event operation.
    }, // End of single-event path.
    '/api/events/{id}/tiers': { // Tier creation endpoint.
      post: { // POST operation definition.
        tags: ['Events'], // Group under Events.
        summary: 'Add a ticket tier', // Short operation name.
        description: 'Only the event\'s organizer can add tiers. Prices are whole cents. (S03)', // Ownership/money contract.
        operationId: 'addTier', // Stable operation id.
        security: asUser, // Bearer token required; organizer+owner enforced server-side.
        parameters: [eventIdParam], // Event-id path parameter.
        requestBody: { required: true, ...json(ref('NewTier')) }, // Tier creation schema.
        responses: { // Possible responses.
          201: { description: 'The new tier, with 0 sold and derived seatsLeft.', ...json(ref('Tier')) }, // Created tier.
          400: errors.validation, // Validation refusal.
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Wrong-role/non-owner refusal.
          404: errors.notFound, // Missing event refusal.
        }, // End of add-tier responses.
      }, // End of POST tier operation.
    }, // End of tiers path.
    '/api/events/{id}/publish': { // Publish endpoint.
      post: { // POST operation definition.
        tags: ['Events'], // Group under Events.
        summary: 'Publish an event', // Short operation name.
        description: 'Puts the event on the public list. It needs at least one tier. (S04)', // Visibility precondition.
        operationId: 'publishEvent', // Stable operation id.
        security: asUser, // Bearer token required; organizer+owner enforced server-side.
        parameters: [eventIdParam], // Event-id path parameter.
        responses: { // Possible responses.
          200: { description: 'The published event.', ...json(ref('EventDetail')) }, // Published event.
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Wrong-role/non-owner refusal.
          404: errors.notFound, // Missing event refusal.
          409: errorResponse('The event has no tiers.', ['INVALID_STATE']), // Tier precondition refusal.
        }, // End of publish responses.
      }, // End of POST publish operation.
    }, // End of publish path.
    '/api/events/{id}/unpublish': { // Unpublish endpoint.
      post: { // POST operation definition.
        tags: ['Events'], // Group under Events.
        summary: 'Unpublish an event', // Short operation name.
        description: 'Takes the event off the public list and makes it a draft again. Idempotent. (S04)', // Visibility/idempotency contract.
        operationId: 'unpublishEvent', // Stable operation id.
        security: asUser, // Bearer token required; organizer+owner enforced server-side.
        parameters: [eventIdParam], // Event-id path parameter.
        responses: { // Possible responses.
          200: { description: 'The event, now a draft.', ...json(ref('EventDetail')) }, // Draft event.
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Wrong-role/non-owner refusal.
          404: errors.notFound, // Missing event refusal.
        }, // End of unpublish responses.
      }, // End of POST unpublish operation.
    }, // End of unpublish path.
    '/api/bookings': { // Booking collection endpoints (list mine + create).
      get: { // GET operation definition.
        tags: ['Bookings'], // Group under Bookings.
        summary: 'My bookings', // Short operation name.
        description: 'Only the caller\'s own bookings, newest first, enriched with event facts and tier name. (S13)', // Privacy/ordering contract.
        operationId: 'listMyBookings', // Stable operation id.
        security: asUser, // Bearer token required; attendee role enforced server-side.
        responses: { // Possible responses.
          200: { description: 'Your bookings.', ...json({ type: 'object', properties: { bookings: { type: 'array', items: ref('BookingWithEvent') } } }) }, // Own-bookings envelope.
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Wrong-role refusal.
        }, // End of list-bookings responses.
      }, // End of GET bookings operation.
      post: { // POST operation definition.
        tags: ['Bookings'], // Group under Bookings.
        summary: 'Book tickets', // Short operation name.
        description: 'Atomically holds seats in a tier of a published event. The booking starts as `pending`. (S06)', // Atomic-hold contract.
        operationId: 'book', // Stable operation id.
        security: asUser, // Bearer token required; attendee role enforced server-side.
        requestBody: { required: true, ...json(ref('NewBooking')) }, // Booking creation schema.
        responses: { // Possible responses.
          201: { description: 'The pending booking.', ...json(ref('Booking')) }, // Created pending booking.
          400: errors.validation, // Validation refusal.
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Wrong-role refusal.
          404: errors.notFound, // Missing tier refusal.
          409: errorResponse('Not enough seats left, or the event is not published.', ['SOLD_OUT', 'INVALID_STATE']), // Capacity/state refusals.
        }, // End of book responses.
      }, // End of POST booking operation.
    }, // End of bookings collection path.
    '/api/bookings/{reference}': { // Single-booking endpoint.
      get: { // GET operation definition.
        tags: ['Bookings'], // Group under Bookings.
        summary: 'View a booking', // Short operation name.
        description: 'Returns the owner\'s booking. Another attendee receives 404 so booking existence stays private.', // Privacy contract.
        operationId: 'getBooking', // Stable operation id.
        security: asUser, // Bearer token required; attendee+owner enforced server-side.
        parameters: [referenceParam], // Booking-reference path parameter.
        responses: { 200: { description: 'The booking.', ...json(ref('Booking')) }, 401: errors.unauthenticated, 403: errors.forbidden, 404: errors.notFound }, // Owner/privacy responses.
      }, // End of GET booking operation.
    }, // End of single-booking path.
    '/api/bookings/{reference}/pay': { // Mock-payment endpoint.
      post: { // POST operation definition.
        tags: ['Bookings'], // Group under Bookings.
        summary: 'Pay for a booking (mock)', // Short operation name.
        description: ['Pays a `pending` booking with a mock payment token. No card number is ever sent. (S07)', '', '- `tok_success` pays.', '- `tok_declined` (and any other token in the mock gateway) returns `402 PAYMENT_DECLINED`; the booking stays pending for retry.', '', 'A pending booking older than its 15-minute hold expires first and returns `BOOKING_EXPIRED`.'].join('\n'), // Payment/expiry contract.
        operationId: 'pay', // Stable operation id.
        security: asUser, // Bearer token required; attendee+owner enforced server-side.
        parameters: [referenceParam], // Booking-reference path parameter.
        requestBody: { required: true, ...json({ type: 'object', required: ['paymentToken'], properties: { paymentToken: { type: 'string', enum: ['tok_success', 'tok_declined'] } } }) }, // Mock-token payload.
        responses: { // Possible responses.
          200: { description: 'The booking, now paid.', ...json(ref('Booking')) }, // Paid booking.
          400: errors.validation, // Missing/invalid token field.
          401: errors.unauthenticated, // Authentication refusal.
          402: errorResponse('The mock card was declined.', ['PAYMENT_DECLINED']), // Declined-card refusal.
          403: errors.forbidden, // Wrong-role refusal (non-owner bookings are 404 in the service).
          404: errors.notFound, // Missing or another attendee's booking.
          409: errorResponse('The booking cannot be paid now.', ['INVALID_TRANSITION', 'BOOKING_EXPIRED']), // State/expiry refusals.
        }, // End of pay responses.
      }, // End of POST pay operation.
    }, // End of pay path.
    '/api/bookings/{reference}/ticket-token': { // Signed QR token endpoint.
      get: { // GET operation definition.
        tags: ['Bookings'], // Group under Bookings.
        summary: 'Get signed QR ticket token', // Short operation name.
        description: 'Returns a signed `{ref, iat}` QR payload for the owner\'s paid or checked-in booking. Unpaid/cancelled/refunded bookings refuse with `INVALID_STATE`.', // Minting contract + privacy properties.
        operationId: 'getTicketToken', // Stable operation id.
        security: asUser, // Bearer token required; attendee+owner enforced server-side.
        parameters: [referenceParam], // Booking-reference path parameter.
        responses: { // Possible responses.
          200: { description: 'The signed ticket token and context.', ...json(ref('TicketTokenResult')) }, // QR payload result.
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Wrong-role refusal.
          404: errors.notFound, // Missing or another attendee's booking.
          409: errorResponse('QR tickets are issued only for paid or checked-in bookings.', ['INVALID_STATE']), // Unpaid-state refusal.
        }, // End of ticket-token responses.
      }, // End of GET ticket-token operation.
    }, // End of ticket-token path.
    '/api/bookings/{reference}/cancel': { // Cancel/refund endpoint.
      post: { // POST operation definition.
        tags: ['Bookings'], // Group under Bookings.
        summary: 'Cancel a booking', // Short operation name.
        description: 'Cancels a pending booking for free, or refunds a paid booking by time-to-event policy (>=7 days 100%, >=2 days 50%, otherwise 0%). The CAS transition releases seats exactly once; started events refuse with `EVENT_STARTED`. (S09)', // Refund/CAS contract.
        operationId: 'cancel', // Stable operation id.
        security: asUser, // Bearer token required; attendee+owner enforced server-side.
        parameters: [referenceParam], // Booking-reference path parameter.
        responses: { // Possible responses.
          200: { description: 'The cancelled/refunded booking with refund fields.', ...json(ref('CancelResult')) }, // Cancel/refund result.
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Wrong-role refusal.
          404: errors.notFound, // Missing or another attendee's booking.
          409: errorResponse('The booking is final, already resolved, or its event has started.', ['INVALID_TRANSITION', 'EVENT_STARTED']), // State-chain refusals (INVALID_STATE unreachable after machine guard in current code but retained vocabulary elsewhere).
          502: errorResponse('The payment gateway could not complete the refund; the booking was rolled back to paid.', ['REFUND_FAILED']), // Upstream refund failure (Build 10 rollback path).
        }, // End of cancel responses.
      }, // End of POST cancel operation.
    }, // End of cancel path.
    '/api/bookings/{reference}/refund-quote': { // Refund preview endpoint.
      get: { // GET operation definition.
        tags: ['Bookings'], // Group under Bookings.
        summary: 'Preview refund', // Short operation name.
        description: 'Returns the refund that cancelling now would pay, without mutating the booking. Pending bookings quote zero.', // Non-mutating preview contract.
        operationId: 'refundQuote', // Stable operation id.
        security: asUser, // Bearer token required; attendee+owner enforced server-side.
        parameters: [referenceParam], // Booking-reference path parameter.
        responses: { // Possible responses.
          200: { description: 'The refund preview.', ...json(ref('RefundQuote')) }, // Quote payload.
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Wrong-role refusal.
          404: errors.notFound, // Missing or another attendee's booking.
          409: errorResponse('This booking has no refund preview or its event has started.', ['INVALID_STATE', 'EVENT_STARTED']), // Final-state/started refusals.
        }, // End of refund-quote responses.
      }, // End of GET refund-quote operation.
    }, // End of refund-quote path.
    '/api/waitlist': { // Waitlist join endpoint.
      post: { // POST operation definition.
        tags: ['Waitlist'], // Group under Waitlist.
        summary: 'Join waitlist', // Short operation name.
        description: 'Joins a sold-out tier at the back of its FIFO line. Seats that can be booked directly refuse with `NOT_SOLD_OUT`; a second active entry refuses with `ALREADY_ON_WAITLIST`; draft/unpublished parents refuse with `INVALID_STATE` (Build 10 hardening). (S11)', // Join rules.
        operationId: 'joinWaitlist', // Stable operation id.
        security: asUser, // Bearer token required; attendee role enforced server-side.
        requestBody: { required: true, ...json(ref('NewWaitlistEntry')) }, // Join payload schema.
        responses: { // Possible responses.
          201: { description: 'The waiting entry with its 1-based position.', ...json(ref('WaitlistEntryWithPosition')) }, // Created entry.
          400: errors.validation, // Validation refusal.
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Wrong-role refusal.
          404: errors.notFound, // Missing tier refusal.
          409: errorResponse('Seats are available, this attendee is already active in the line, or the event is not published.', ['NOT_SOLD_OUT', 'ALREADY_ON_WAITLIST', 'INVALID_STATE']), // Join-rule refusals.
        }, // End of join responses.
      }, // End of POST waitlist operation.
    }, // End of waitlist collection path.
    '/api/waitlist/me': { // Caller's active waitlist entries endpoint.
      get: { // GET operation definition.
        tags: ['Waitlist'], // Group under Waitlist.
        summary: 'My waitlist entries', // Short operation name.
        description: 'Returns the caller\'s active waiting/offered entries, enriched with tier and event facts. Expired offers are swept lazily before reading.', // Read/sweep contract.
        operationId: 'listMyWaitlistEntries', // Stable operation id.
        security: asUser, // Bearer token required; attendee role enforced server-side.
        responses: { // Possible responses.
          200: { description: 'Active waitlist entries.', ...json({ type: 'object', properties: { entries: { type: 'array', items: ref('WaitlistEntryEnriched') } } }) }, // Entries envelope.
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Wrong-role refusal.
        }, // End of my-waitlist responses.
      }, // End of GET my-waitlist operation.
    }, // End of waitlist/me path.
    '/api/waitlist/{id}/accept': { // Offer acceptance endpoint.
      post: { // POST operation definition.
        tags: ['Waitlist'], // Group under Waitlist.
        summary: 'Accept a seat offer', // Short operation name.
        description: 'Claims an offered entry and mints the pending booking for seats already held since the offer. The attendee then pays that booking normally. (S12)', // Hold-to-booking contract.
        operationId: 'acceptWaitlistOffer', // Stable operation id.
        security: asUser, // Bearer token required; attendee+owner enforced server-side.
        parameters: [entryIdParam], // Entry-id path parameter.
        responses: { // Possible responses.
          201: { description: 'The newly minted pending booking.', ...json(ref('Booking')) }, // Accepted booking.
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Wrong-role refusal.
          404: errors.notFound, // Missing or another attendee's entry.
          409: errorResponse('The offer lapsed or is no longer acceptable.', ['OFFER_EXPIRED', 'INVALID_STATE']), // Deadline/state refusals.
        }, // End of accept responses.
      }, // End of POST accept operation.
    }, // End of accept path.
    '/api/waitlist/{id}/decline': { // Offer decline/leave-line endpoint.
      post: { // POST operation definition.
        tags: ['Waitlist'], // Group under Waitlist.
        summary: 'Decline an offer or leave the waitlist', // Short operation name.
        description: 'Declines an offered hold (releasing it to the next person) or leaves while waiting. Already declined/expired entries report idempotently.', // Pass-on contract.
        operationId: 'declineWaitlistOffer', // Stable operation id.
        security: asUser, // Bearer token required; attendee+owner enforced server-side.
        parameters: [entryIdParam], // Entry-id path parameter.
        responses: { // Possible responses.
          200: { description: 'The declined (or already resolved) entry.', ...json(ref('WaitlistEntry')) }, // Decline result.
          401: errors.unauthenticated, // Authentication refusal.
          403: errors.forbidden, // Wrong-role refusal.
          404: errors.notFound, // Missing or another attendee's entry.
          409: errorResponse('An accepted entry cannot be declined; cancel its booking instead.', ['INVALID_STATE']), // Accepted-state refusal.
        }, // End of decline responses.
      }, // End of POST decline operation.
    }, // End of decline path.
    '/api/checkin': { // Staff door admission endpoint.
      post: { // POST operation definition.
        tags: ['Door'], // Group under Door.
        summary: 'Check in a ticket', // Short operation name.
        description: 'Staff-only admission for a signed QR token at one event. Forged codes are `INVALID_TICKET`; another event is `WRONG_EVENT`; repeats are `ALREADY_CHECKED_IN` with the first time; unpaid/cancelled tickets refuse. Simultaneous scans admit exactly one through CAS. Rate-limited per IP. (S14/S15)', // Door contract.
        operationId: 'checkIn', // Stable operation id.
        security: asUser, // Bearer token required; staff role enforced at route and service layers.
        requestBody: { required: true, ...json(ref('CheckInRequest')) }, // Token + door event payload.
        responses: { // Possible responses.
          200: { description: 'The admitted ticket summary.', ...json(ref('CheckInResult')) }, // Admission result.
          400: errors.validation, // Missing token/event.
          401: errorResponse('The ticket code is not valid, or the caller is unauthenticated.', ['INVALID_TICKET', 'UNAUTHENTICATED']), // QR/auth refusals (login token vs ticket token are separate secrets).
          403: errors.forbidden, // Non-staff refusal.
          409: errorResponse('Wrong event, already admitted, or booking is not paid.', ['WRONG_EVENT', 'ALREADY_CHECKED_IN', 'INVALID_STATE']), // Door-state refusals.
          429: errorResponse('Too many check-in attempts from this IP.', ['RATE_LIMITED']), // Throttling refusal.
        }, // End of check-in responses.
      }, // End of POST check-in operation.
    }, // End of check-in path.
  }, // End of paths.
  components: { // Reusable schemas and security definitions.
    securitySchemes: { // Named authentication schemes.
      BearerAuth: { // Login-token scheme used across protected operations.
        type: 'http', // HTTP authentication scheme type.
        scheme: 'bearer', // Bearer credential syntax.
        description: 'The token returned by signup or login. Not used to sign QR tickets (those use a separate server secret).', // Secret-separation note.
      }, // End of BearerAuth scheme.
    }, // End of security schemes.
    schemas: { // Named payload schemas referenced above.
      Error: { // Uniform error envelope schema.
        type: 'object', // Object payload.
        required: ['error'], // Error key is mandatory.
        properties: { // Envelope members.
          error: { // Nested error object.
            type: 'object', // Object payload.
            required: ['code', 'message'], // Both fields mandatory.
            properties: { // Error members.
              code: { type: 'string', example: 'SOLD_OUT' }, // Stable machine code.
              message: { type: 'string', example: 'Only 1 ticket(s) left in General' }, // Human-readable message.
            }, // End of error members.
          }, // End of nested error.
        }, // End of envelope members.
      }, // End of Error schema.
      NewAccount: { // Signup request schema.
        type: 'object', // Object payload.
        required: ['name', 'email', 'password'], // Mandatory signup fields (role defaults to attendee).
        properties: { // Signup members.
          name: { type: 'string', example: 'Adaeze Obi' }, // Display name.
          email: { type: 'string', format: 'email', example: 'ada@example.com' }, // Normalised login identity.
          password: { type: 'string', minLength: 8, maxLength: 200, example: 'correct horse battery' }, // Raw only in transit; stored as scrypt hash.
          role: { type: 'string', enum: ['attendee', 'organizer', 'staff'], default: 'attendee' }, // Account role.
        }, // End of signup members.
      }, // End of NewAccount schema.
      Credentials: { // Login request schema.
        type: 'object', // Object payload.
        required: ['email', 'password'], // Both credentials expected (service still fails uniformly if absent).
        properties: { email: { type: 'string' }, password: { type: 'string' } }, // Login members.
      }, // End of Credentials schema.
      User: { // Public user schema (never includes a password hash).
        type: 'object', // Object payload.
        properties: { id: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, role: { type: 'string', enum: ['attendee', 'organizer', 'staff'] } }, // Public profile fields.
      }, // End of User schema.
      AuthResult: { // Signup/login success schema.
        type: 'object', // Object payload.
        properties: { token: { type: 'string' }, user: ref('User') }, // Signed token + public profile.
      }, // End of AuthResult schema.
      NewEvent: { // Event creation schema.
        type: 'object', // Object payload.
        required: ['title', 'city', 'startsAt'], // Venue is optional in VibeGate (defaults to '').
        properties: { // Event members.
          title: { type: 'string', example: 'Lagos Tech Meetup' }, // Required title.
          city: { type: 'string', example: 'Lagos' }, // Required city.
          venue: { type: 'string', example: 'Landmark Centre' }, // Optional venue.
          startsAt: { type: 'string', format: 'date-time', example: '2027-12-05T17:00:00Z' }, // Required real start instant.
        }, // End of event members.
      }, // End of NewEvent schema.
      EventSummary: { // Public event summary schema.
        type: 'object', // Object payload.
        properties: { // Summary members.
          id: { type: 'string' }, // Event id.
          title: { type: 'string' }, // Event title.
          city: { type: 'string' }, // Event city.
          venue: { type: 'string' }, // Event venue.
          startsAt: { type: 'string', format: 'date-time' }, // Event start.
          status: { type: 'string', enum: ['draft', 'published'] }, // Visibility state.
          organizerId: { type: 'string' }, // Owning organizer id.
          tierCount: { type: 'integer' }, // Number of tiers.
          minPriceCents: { type: ['integer', 'null'], description: 'Cheapest tier in whole cents, or null with no tiers.' }, // Nullable cheapest price.
          seatsLeft: { type: 'integer', description: 'Seats left across all tiers.' }, // Total availability.
          tiers: { type: 'array', items: ref('Tier') }, // Enriched tiers are included in VibeGate summaries/detail (also used by EventDetail composition).
        }, // End of summary members.
      }, // End of EventSummary schema.
      EventDetail: { // Full event view schema.
        allOf: [ // Compose summary fields with detail-only fields.
          ref('EventSummary'), // Base event fields.
          { type: 'object', properties: { organizerId: { type: 'string' }, tiers: { type: 'array', items: ref('Tier') } } }, // Owner + enriched tiers.
        ], // End of composition.
      }, // End of EventDetail schema.
      NewTier: { // Tier creation schema.
        type: 'object', // Object payload.
        required: ['name', 'priceCents', 'capacity'], // Mandatory tier fields.
        properties: { name: { type: 'string', example: 'General' }, priceCents: { type: 'integer', minimum: 0, example: 500000 }, capacity: { type: 'integer', minimum: 1, example: 100 } }, // Tier members (whole cents).
      }, // End of NewTier schema.
      Tier: { // Tier response schema.
        type: 'object', // Object payload.
        properties: { id: { type: 'string' }, eventId: { type: 'string' }, name: { type: 'string' }, priceCents: { type: 'integer' }, capacity: { type: 'integer' }, sold: { type: 'integer' }, seatsLeft: { type: 'integer' } }, // Tier fields incl. derived availability.
      }, // End of Tier schema.
      NewBooking: { // Booking creation schema.
        type: 'object', // Object payload.
        required: ['tierId', 'quantity'], // Mandatory booking fields.
        properties: { tierId: { type: 'string' }, quantity: { type: 'integer', minimum: 1, maximum: 10, example: 2 } }, // Booking members.
      }, // End of NewBooking schema.
      Booking: { // Public booking schema (internal id/userId/chargeId stripped).
        type: 'object', // Object payload.
        properties: { // Booking members.
          reference: { type: 'string', example: 'A4WMMBBT' }, // Human lookup code.
          eventId: { type: 'string' }, // Booked event.
          tierId: { type: 'string' }, // Booked tier.
          quantity: { type: 'integer' }, // Seats booked/held.
          amountCents: { type: 'integer', description: 'Tier price times quantity, in whole cents.' }, // Total price.
          status: { type: 'string', enum: ['pending', 'paid', 'cancelled', 'refunded', 'checked_in'] }, // Lifecycle state.
          createdAt: { type: 'string', format: 'date-time' }, // Creation instant (expiry may apply while pending).
          paidAt: { type: 'string', format: 'date-time' }, // Present after payment.
          cancelledAt: { type: 'string', format: 'date-time' }, // Present after cancel/refund paths that set it.
          checkedInAt: { type: 'string', format: 'date-time' }, // Present after door admission.
        }, // End of booking members.
      }, // End of Booking schema.
      BookingWithEvent: { // Enriched booking schema for listMine.
        allOf: [ // Compose booking with display joins.
          ref('Booking'), // Base booking.
          { type: 'object', properties: { tierName: { type: 'string' }, event: { type: 'object', properties: { title: { type: 'string' }, city: { type: 'string' }, venue: { type: 'string' }, startsAt: { type: 'string', format: 'date-time' } } } } }, // Display joins.
        ], // End of composition.
      }, // End of BookingWithEvent schema.
      RefundQuote: { // Non-mutating refund preview schema.
        type: 'object', // Object payload.
        properties: { reference: { type: 'string' }, status: { type: 'string', enum: ['pending', 'paid'] }, amountCents: { type: 'integer' }, startsAt: { type: 'string', format: 'date-time' }, refundCents: { type: 'integer' }, percent: { type: 'integer', enum: [0, 50, 100] } }, // Quote fields (startsAt present on paid quotes).
      }, // End of RefundQuote schema.
      CancelResult: { // Cancel/refund response schema.
        allOf: [ // Booking plus refund outcome fields.
          ref('Booking'), // Base booking after transition.
          { type: 'object', properties: { refundCents: { type: 'integer' }, refundPercent: { type: 'integer', enum: [0, 50, 100] }, refundId: { type: 'string' } } }, // Present on paid refunds (refundId from gateway).
        ], // End of composition.
      }, // End of CancelResult schema.
      TicketTokenResult: { // QR token minting response schema.
        type: 'object', // Object payload.
        required: ['token', 'reference', 'eventId'], // Always-returned fields.
        properties: { token: { type: 'string', description: 'Signed header.payload.signature QR content.' }, reference: { type: 'string' }, eventId: { type: 'string' } }, // Token result members.
      }, // End of TicketTokenResult schema.
      NewWaitlistEntry: { // Waitlist join schema.
        type: 'object', // Object payload.
        required: ['tierId'], // Quantity defaults to 1 server-side.
        properties: { tierId: { type: 'string' }, quantity: { type: 'integer', minimum: 1, maximum: 10, default: 1 } }, // Join members.
      }, // End of NewWaitlistEntry schema.
      WaitlistEntry: { // Stored waitlist entry schema.
        type: 'object', // Object payload.
        properties: { id: { type: 'string' }, tierId: { type: 'string' }, eventId: { type: 'string' }, userId: { type: 'string' }, quantity: { type: 'integer' }, status: { type: 'string', enum: ['waiting', 'offered', 'accepted', 'expired', 'declined'] }, createdAt: { type: 'string', format: 'date-time' }, offeredAt: { type: 'string', format: 'date-time' }, offerExpiresAt: { type: 'string', format: 'date-time' }, bookingReference: { type: 'string' } }, // Lifecycle fields (offer fields appear once offered).
      }, // End of WaitlistEntry schema.
      WaitlistEntryWithPosition: { allOf: [ref('WaitlistEntry'), { type: 'object', properties: { position: { type: 'integer', description: '1-based place in the active line at join.' } } }] }, // Join response composition.
      WaitlistEntryEnriched: { allOf: [ref('WaitlistEntry'), { type: 'object', properties: { tierName: { type: 'string' }, event: { type: 'object', properties: { title: { type: 'string' }, city: { type: 'string' }, venue: { type: 'string' }, startsAt: { type: 'string', format: 'date-time' } } } } }] }, // listMine composition (omitted fields may be undefined defensively in service joins).
      CheckInRequest: { // Door admission request schema.
        type: 'object', // Object payload.
        required: ['token', 'eventId'], // Both fields mandatory.
        properties: { token: { type: 'string', description: 'Signed QR payload pasted/scanned at the door.' }, eventId: { type: 'string', description: 'Event whose door is admitting.' } }, // Admission members.
      }, // End of CheckInRequest schema.
      CheckInResult: { // Door admission success schema.
        type: 'object', // Object payload.
        properties: { reference: { type: 'string' }, eventId: { type: 'string' }, eventTitle: { type: ['string', 'null'] }, tierId: { type: 'string' }, quantity: { type: 'integer' }, status: { type: 'string', enum: ['checked_in'] }, checkedInAt: { type: 'string', format: 'date-time' } }, // Admission summary.
      }, // End of CheckInResult schema.
    }, // End of schemas.
  }, // End of components.
}; // End of OpenAPI document.
