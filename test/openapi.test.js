// =============================================================================
// VibeGate · test/openapi.test.js · Post-Build-9 alignment — OpenAPI drift guard
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove the served OpenAPI document and the registered
// routes cannot silently drift apart, and that every $ref resolves. Route
// registration uses inert service doubles: routing/guard wiring is under
// test here, business behaviour is covered by the API/auth/build suites.
// Run: npm test
// =============================================================================

import assert from 'node:assert/strict'; // Strict assertions (failures carry exact diffs).
import { describe, it } from 'node:test'; // Node test structure for this guard suite.
import { openApiDocument } from '../src/http/openapi.js'; // The live document served at GET /openapi.json.
import { Router } from '../src/http/router.js'; // The app's own router (matching semantics under test).
import { registerApiRoutes } from '../src/http/routes.js'; // Route registration (guards + auth/booking/event/waitlist/checkin).
import { createMemoryRepository } from '../src/repositories/memory.js'; // Real inert repository for guard construction (no file I/O).
import { createAuthService } from '../src/services/authService.js'; // Real auth service factory (registerApiRoutes only needs the object shape).
import { createEventService } from '../src/services/eventService.js'; // Real event service factory (shape only here).
import { createBookingService } from '../src/services/bookingService.js'; // Real booking service factory (shape only here).
import { createWaitlistService } from '../src/services/waitlistService.js'; // Real waitlist service factory (shape only here).
import { createCheckinService } from '../src/services/checkinService.js'; // Real check-in service factory (shape only here).
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js'; // Mock gateway needed to construct bookingService for registration.
import { createSeatService } from '../src/services/seatService.js'; // Real seat service (waitlistService dependency).

const repository = createMemoryRepository(); // Shared inert store (registration never reads it in this suite).
const seatService = createSeatService({ repository }); // Seat movements dependency for waitlist construction.
const eventService = createEventService({ repository }); // Event service instance for route registration.
const bookingService = createBookingService({ repository, paymentGateway: createMockPaymentGateway(), ticketSecret: 'openapi-test-ticket-16' }); // Booking service instance for registration.
const waitlistService = createWaitlistService({ repository, seatService }); // Waitlist service instance for registration.
const checkinService = createCheckinService({ repository, ticketSecret: 'openapi-test-ticket-16' }); // Check-in service instance for registration.
const authService = createAuthService({ repository, authSecret: 'openapi-test-auth-secret-16' }); // Auth service instance for registration.

const router = registerApiRoutes(new Router(), { eventService, bookingService, authService, authSecret: 'openapi-test-auth-secret-16', waitlistService, checkinService }); // Register every real API route exactly as server.js does.
router.get('/health', () => {}); // The shell auto-registers /health in createAppServer; mirror it here for documentation completeness.

const operations = Object.entries(openApiDocument.paths).flatMap(([path, methods]) => Object.keys(methods).map((method) => ({ method: method.toUpperCase(), path }))); // Flatten documented operations to METHOD + templated path.

describe('OpenAPI document', () => { // Drift-guard suite.
  it('documents only routes that exist', () => { // Every documented operation must resolve in the router.
    for (const { method, path } of operations) { // Examine each documented operation...
      const concrete = path.replace(/\{[^}]+\}/g, 'example'); // Replace template params with a concrete segment router.match can consume.
      assert.ok(router.match(method, concrete), `${method} ${path} is documented but has no route`); // Fail with the operation named when documentation invents a route.
    } // End of operation loop.
  }); // End of documented-only-exists case.

  it('documents every current API route', () => { // The exact final-state operation inventory.
    const expected = [ // Complete VibeGate route inventory (health + OpenAPI + Builds 4-9 APIs).
      'GET /health', // Liveness.
      'GET /openapi.json', // Live contract.
      'POST /api/auth/signup', // Account creation.
      'POST /api/auth/login', // Authentication.
      'GET /api/auth/me', // Current profile.
      'GET /api/my/events', // Organizer-owned events.
      'POST /api/events', // Create draft.
      'GET /api/events', // Public search.
      'GET /api/events/{id}', // Event detail.
      'PATCH /api/events/{id}', // Edit own event.
      'POST /api/events/{id}/tiers', // Tier creation.
      'POST /api/events/{id}/publish', // Publish.
      'POST /api/events/{id}/unpublish', // Unpublish.
      'GET /api/bookings', // Own bookings.
      'POST /api/bookings', // Create booking.
      'GET /api/bookings/{reference}', // Own booking detail.
      'POST /api/bookings/{reference}/pay', // Mock payment.
      'GET /api/bookings/{reference}/ticket-token', // Signed QR payload.
      'POST /api/bookings/{reference}/cancel', // Cancel/refund.
      'GET /api/bookings/{reference}/refund-quote', // Refund preview.
      'POST /api/waitlist', // Join queue.
      'GET /api/waitlist/me', // My active entries.
      'POST /api/waitlist/{id}/accept', // Accept offer.
      'POST /api/waitlist/{id}/decline', // Decline offer/leave.
      'POST /api/checkin', // Staff admission.
    ]; // End of expected inventory.
    assert.deepEqual(operations.map(({ method, path }) => `${method} ${path}`).sort(), expected.sort()); // Exact set equality (order-insensitive) catches adds/removes/renames.
  }); // End of every-route-documented case.

  it('points every $ref at a defined component', () => { // Documentation-internal-allocation integrity.
    const refs = JSON.stringify(openApiDocument).match(/#\/components\/[a-z]+\/\w+/gi) ?? []; // Extract every component reference in the document.
    for (const target of refs) { // Resolve each reference...
      const [, , group, name] = target.split('/'); // Decompose #/components/<group>/<name>.
      assert.ok(openApiDocument.components[group]?.[name], `${target} is not defined`); // Fail naming the dangling reference.
    } // End of reference loop.
  }); // End of refs-resolve case.
}); // End of OpenAPI suite.
