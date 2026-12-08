// =============================================================================
// VibeGate · src/services/bookingService.js · Build 4 — booking rules for the API
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: book / pay / cancel rules behind the API (S06, S07).
// It receives { repository, paymentGateway } as arguments (never imports
// them), reuses the domain capacity + state-machine rules, and translates
// gateway outcomes into bookings. THE OVERSELL FIX (Build 5): book() does
// NOT read-check-write sold across awaits (Build 4 did, and 50 racers all
// "won" 1 seat — reproduced by scripts/oversell-demo.js before the fix).
// Instead the repository's reserveSeats decides atomically (one UPDATE in
// SQLite; one uninterruptible block in memory) and its boolean is the whole
// seat decision — no lock variable, no double-check (see docs/ai-log.md
// for why those cannot work). Rules unchanged; mechanism now race-proof.
// The public booking view deliberately hides id/userId/chargeId: clients
// address bookings by REFERENCE, and internal ids are not API surface.
// =============================================================================

// assertTransition — the booking state machine guard (Build 3): illegal
// moves (pay a cancelled booking, pay twice) die HERE, before any mutation.
import { assertTransition } from '../domain/bookingStateMachine.js';

// DomainError — every refusal below carries a code for the shell's status map.
import { DomainError } from '../domain/errors.js';

// ids — newId for booking ids, newReference for the human-readable codes.
// (newReference is the Build 1 name; referenceCode is its alias export.)
import { newId, newReference } from '../domain/ids.js';

// Shared field rules (validation.js): quantity 1..10, required text, and
// soldOutError (the SOLD_OUT factory used when the atomic reservation loses).
import { requireQuantity, requireText, soldOutError } from '../domain/validation.js';

// requireActor — the shared identity guard (defined in eventService, reused here: one rule).
import { requireActor } from './eventService.js';

// toPublicBooking(booking): the API view of a booking — everything except the
// internal id, the owner's userId, and the gateway chargeId. Reference,
// eventId/tierId, quantity, amountCents, status, timestamps stay visible.
function toPublicBooking(booking) {
  const { id, userId, chargeId, ...visible } = booking; // Destructure OUT the three private fields; ...visible keeps the rest (chargeId is undefined until paid — rest-spread drops it either way when undefined? No: it is extracted, so never present).
  return visible; // The public shape (a fresh object; the stored record is untouched).
} // End of toPublicBooking().

// createBookingService({ repository, paymentGateway, now }): build the service.
// `now` is an injectable clock (default: real time) so tests can pin
// timestamps deterministically — Build 8 formalises this into lib/clock.js.
export function createBookingService({ repository, paymentGateway, now = () => new Date() }) {
  // getOwnBooking(actor, reference): fetch a booking + ownership, or refuse.
  // Build 7 privacy rule (S13): unknown reference AND somebody else's booking
  // are BOTH NOT_FOUND with the same message — the API never confirms that
  // another person's booking exists, let alone reveals it. (Build 4 answered
  // FORBIDDEN here; the tightening to NOT_FOUND is the documented evolution.)
  async function getOwnBooking(actor, reference) {
    const normalized = String(reference ?? '').trim().toUpperCase(); // References are minted UPPERCASE; accepting any case typed by a human ("ab12cd34") costs one normalisation.
    const booking = await repository.findBookingByReference(normalized); // O(1) reference lookup (Build 1's Map via memory repo; UNIQUE index via SQLite).
    if (!booking || booking.userId !== actor.id) { // Missing OR not yours: indistinguishable on purpose (see header).
      throw new DomainError('NOT_FOUND', 'Booking not found'); // 404 either way (S13).
    } // End of ownership+existence guard.
    return booking; // Your booking record (a copy — mutate-then-update is the flow).
  } // End of getOwnBooking().

  // uniqueReference(): mint a booking reference that is unused in the store.
  // 32^8 possibilities make collisions vanishingly rare — the loop is the
  // correctness guarantee, not probability.
  async function uniqueReference() {
    let reference = newReference(); // First candidate.
    while (await repository.findBookingByReference(reference)) { // Collision with an existing booking?
      reference = newReference(); // Re-roll (never overwrite another attendee's code).
    } // End of uniqueness loop.
    return reference; // A provably unused reference.
  } // End of uniqueReference().

  return { // The service interface routes call.
    // book(actor, input): create a PENDING booking holding `quantity` seats (S06).
    async book(actor, input) {
      const userId = requireActor(actor).id; // Identity (401) — bookings always have an owner (token subject).
      if (input === null || typeof input !== 'object' || Array.isArray(input)) { // Body must be a JSON object...
        throw new DomainError('VALIDATION', 'Request body must be a JSON object'); // ...else 400 before field reads.
      } // End of shape guard.
      const { tierId, quantity } = input; // ONLY tierId + quantity are read (no client-supplied price/status/userId mass-assignment).
      requireText(tierId, 'tierId'); // A tier id must be present text (VALIDATION)...
      requireQuantity(quantity); // ...and quantity a whole 1..10 (S06) — both BEFORE any seat logic.
      const tier = await repository.findTier(tierId); // The tier being booked from...
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found'); // ...unknown tier -> 404.
      const event = await repository.findEvent(tier.eventId); // Its parent event (booking records carry eventId for Build 9's door check)...
      if (!event || event.status !== 'published') { // Draft/unpublished (or dangling) events take no bookings...
        throw new DomainError('INVALID_STATE', 'This event is not open for booking'); // ...409 INVALID_STATE (the tier exists; the EVENT is not open).
      } // End of open-for-booking guard.
      // THE OVERSELL FIX: ONE atomic reservation decides — no read-check-write.
      // (The `tier` read above is only for event/price facts; it is never used
      // to decide availability, because that decision must be atomic.)
      if (!(await repository.reserveSeats(tierId, quantity))) { // Reserve iff the seats fit RIGHT NOW, atomically (0 rows changed = sold out).
        throw soldOutError((await repository.findTier(tierId)) ?? tier); // Lost the race: re-read ONLY to report the true remaining count in the message.
      } // End of reservation branch — past it, WE hold the seats (no other request can take them).
      const booking = { // The pending booking record...
        id: newId(), // ...internal id (never exposed — see toPublicBooking)...
        reference: await uniqueReference(), // ...the human code (provably unused)...
        userId, // ...owned by the actor...
        eventId: event.id, // ...for this event (Build 9 scans match QR event vs door event)...
        tierId, // ...from this tier...
        quantity, // ...holding this many seats...
        amountCents: tier.priceCents * quantity, // ...priced in whole cents from the TIER's price (never client-supplied)...
        status: 'pending', // ...unpaid until pay() succeeds...
        createdAt: now().toISOString(), // ...stamped by the injectable clock.
      }; // End of the booking record.
      try { // Persist the booking...
        return toPublicBooking(await repository.insertBooking(booking)); // ...and return its public view (201 at the route).
      } catch (error) { // Insert failed AFTER seats were reserved...
        await repository.releaseSeats(tierId, quantity); // ...hand them straight back atomically (no silent seat leak)...
        throw error; // ...and surface the original failure.
      } // End of insert guard.
    }, // End of book.

    // listMine(actor): the caller's own bookings, newest first, each enriched
    // with its event essentials + tier name so a ticket list needs no extra calls.
    async listMine(actor) {
      const bookings = await repository.listBookingsForUser(requireActor(actor).id); // Identity (401), then ONLY their bookings (repository-filtered — S13).
      return Promise.all(bookings.map(async (booking) => { // Enrich concurrently (order preserved by Promise.all).
        const [event, tier] = await Promise.all([repository.findEvent(booking.eventId), repository.findTier(booking.tierId)]); // Fetch parents (copies or undefined).
        return { // The enriched public booking...
          ...toPublicBooking(booking), // ...its public fields...
          event: event && { title: event.title, city: event.city, venue: event.venue, startsAt: event.startsAt }, // ...plus the four event facts a ticket screen shows (null if the event vanished — defensive, never expected).
          tierName: tier?.name, // ...and the tier's display name ("General") when resolvable.
        }; // End of enriched object.
      })); // End of enrichment.
    }, // End of listMine.

    // getBooking(actor, reference): read your own booking by reference.
    async getBooking(actor, reference) {
      return toPublicBooking(await getOwnBooking(requireActor(actor), reference)); // Identity -> fetch+ownership (404 either way) -> public view.
    }, // End of getBooking.

    // pay(actor, reference, input): pay a PENDING booking with a mock token (S07).
    async pay(actor, reference, input) {
      const booking = await getOwnBooking(requireActor(actor), reference); // Identity -> fetch+ownership (404 either way, S13).
      assertTransition(booking.status, 'paid'); // State machine FIRST: cancelled/paid bookings are refused BEFORE any money code runs (double-pay impossible here).
      const paymentToken = requireText(input?.paymentToken, 'paymentToken'); // A token must be supplied (VALIDATION if blank/missing; input?. tolerates a missing body).
      const charge = await paymentGateway.charge({ amountCents: booking.amountCents, paymentToken, idempotencyKey: booking.reference }); // Charge via the gateway ONLY (it never sees a card number); reference = idempotency key (gateway charges once per booking even on retries/races past the guard above).
      if (charge.status !== 'succeeded') { // Declined...
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined. Try another card.'); // ...402, and the booking was NEVER mutated — it stays pending for a retry (S07).
      } // End of decline branch.
      const paid = { ...booking, status: 'paid', chargeId: charge.chargeId, paidAt: now().toISOString() }; // The paid record: status flip + gateway receipt id (Build 8 refunds need it) + paid timestamp.
      return toPublicBooking(await repository.updateBooking(paid)); // Persist + public view (chargeId stripped by toPublicBooking).
    }, // End of pay.

    // cancel(actor, reference): cancel an UNPAID booking, releasing its seats (Build 4 policy).
    // Paid bookings: the machine ALLOWS paid->cancelled (the Build 8 refund path), but
    // Build 4 policy refuses with INVALID_STATE until refunds exist — stated in the error.
    async cancel(actor, reference) {
      const booking = await getOwnBooking(requireActor(actor), reference); // Identity -> fetch+ownership (404 either way, S13).
      assertTransition(booking.status, 'cancelled'); // Machine guard: already-cancelled (final) -> INVALID_TRANSITION; pending/paid pass this line...
      if (booking.status !== 'pending') { // ...so reaching here with non-pending means PAID specifically...
        throw new DomainError('INVALID_STATE', 'Only unpaid bookings can be cancelled for now'); // ...Build 4 policy: refunds arrive in Build 8 (409 INVALID_STATE, seats untouched).
      } // End of paid-policy guard.
      const tier = await repository.findTier(booking.tierId); // The tier whose seats must come back...
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found'); // ...(missing tier = corrupted references; refuse loudly, change nothing).
      await repository.releaseSeats(booking.tierId, booking.quantity); // Atomic give-back (repo guards sold>=quantity, so the counter can never go negative). Runs BEFORE the status flip below (a crash between leaves seats free with a still-pending booking — recoverable; the reverse would strand paid-for seats).
      const cancelled = { ...booking, status: 'cancelled' }; // The cancelled record (status flip only — no money field exists yet: nothing was paid).
      return toPublicBooking(await repository.updateBooking(cancelled)); // Persist + public view.
    }, // End of cancel.
  }; // End of the service interface.
} // End of createBookingService().
