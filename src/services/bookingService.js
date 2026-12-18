// =============================================================================
// VibeGate · src/services/bookingService.js · Builds 4–8 — booking rules for the API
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

// calculateRefund — the S09 refund tiers (domain/refundPolicy.js, Build 8).
import { calculateRefund } from '../domain/refundPolicy.js';

// createSeatService — seat release + waitlist offering (seatService.js, Build 8);
// used as the default when the composition root doesn't inject one (stateless
// over the same repository/clock, so the default is behaviour-identical).
import { createSeatService } from './seatService.js';

// PENDING_HOLD_MS: how long an unpaid booking holds its seats (15 minutes —
// the S10 expiry boundary; the maintenance job and lazy pay-expiry share it).
export const PENDING_HOLD_MS = 15 * 60 * 1000;

// signTicketToken — QR payload minting (lib/ticketToken.js, Build 9).
import { signTicketToken } from '../lib/ticketToken.js';

// requireActor — the shared identity guard (defined in eventService, reused here: one rule).
import { requireActor } from './eventService.js';

// toPublicBooking(booking): the API view of a booking — everything except the
// internal id, the owner's userId, and the gateway chargeId. Reference,
// eventId/tierId, quantity, amountCents, status, timestamps stay visible.
function toPublicBooking(booking) {
  const { id, userId, chargeId, ...visible } = booking; // Destructure OUT the three private fields; ...visible keeps the rest (chargeId exists only after payment, and is always stripped here).
  return visible; // The public shape (a fresh object; the stored record is untouched).
} // End of toPublicBooking().

// createBookingService({ repository, paymentGateway, clock, now, seatService }):
// build the service. `clock` (lib/clock.js shape {now()}) is the Build 8 time
// source; legacy `now` function is still accepted for older direct callers.
export function createBookingService({ repository, paymentGateway, clock, now, seatService, ticketSecret }) {
  const nowFn = clock ? () => clock.now() : (now ?? (() => new Date())); // One time read path for the whole service (clock wins over legacy now).
  const seats = seatService ?? createSeatService({ repository, clock: clock ?? { now: nowFn } }); // Seat movements (release+offer) — injected by server.js, defaulted here for direct constructions (oversell tests etc.).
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

  // isHoldExpired(booking): has this pending booking outlived its hold? (S10 boundary: age >= PENDING_HOLD_MS).
  function isHoldExpired(booking) {
    return new Date(booking.createdAt).getTime() + PENDING_HOLD_MS <= nowFn().getTime(); // Inclusive boundary: exactly-at-hold counts as expired.
  } // End of isHoldExpired().

  // expireBooking(booking): CAS-cancel a pending booking + release/offer its seats.
  // Returns the cancelled record, or null when the CAS lost (already resolved
  // concurrently) — only the CAS winner releases seats, exactly once.
  async function expireBooking(booking) {
    const cancelled = await repository.transitionBooking(booking.reference, 'pending', { status: 'cancelled', cancelledAt: nowFn().toISOString() }); // CAS: pending -> cancelled (atomic in both repos).
    if (!cancelled) return null; // Someone else resolved it first (paid/cancelled): release nothing.
    await seats.releaseAndOffer(booking.tierId, booking.quantity); // Winner releases + offers onward (FIFO).
    return cancelled; // The expired-cancelled record.
  } // End of expireBooking().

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
      if (event.startsAt && new Date(event.startsAt).getTime() <= nowFn().getTime()) { // Doors have opened (canonical ISO; the truthiness guard tolerates legacy rows without a date)...
        throw new DomainError('EVENT_STARTED', 'This event has already started'); // ...409: selling tickets after the show starts only manufactures refund disputes - refunds already refuse after start (one consistent rule).
      } // End of started guard.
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
        createdAt: nowFn().toISOString(), // ...stamped by the injectable clock.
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
      if (booking.status === 'pending' && isHoldExpired(booking)) { // Hold lapsed before payment (S10 lazy expiry — the maintenance sweep may not have run yet)...
        await expireBooking(booking); // ...release the seats exactly once (CAS-guarded)...
        throw new DomainError('BOOKING_EXPIRED', 'This booking expired before payment — your seats were released'); // ...and name it distinctly (409) instead of a generic transition error.
      } // End of lazy-expiry branch.
      assertTransition(booking.status, 'paid'); // State machine: cancelled/paid bookings are refused BEFORE any money code runs (double-pay impossible here).
      const paymentToken = requireText(input?.paymentToken, 'paymentToken'); // A token must be supplied (VALIDATION if blank/missing; input?. tolerates a missing body).
      const charge = await paymentGateway.charge({ amountCents: booking.amountCents, paymentToken, idempotencyKey: booking.reference }); // Charge via the gateway ONLY (it never sees a card number); reference = idempotency key (gateway charges once per booking even on retries/races past the guard above).
      if (charge.status !== 'succeeded') { // Declined...
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined. Try another card.'); // ...402, and the booking was NEVER mutated — it stays pending for a retry (S07).
      } // End of decline branch.
      // CAS, NOT an overwrite (the last exactly-once gap, closed): the gateway
      // await above is a race window - a cancel or the expiry sweep may have
      // resolved this booking (and RELEASED its seats) while the charge was
      // in flight. A plain updateBooking would resurrect it as 'paid' and let
      // the freed seat sell again (2 paid bookings, 1 seat). transitionBooking
      // is the same compare-and-set every other status change uses: exactly
      // one of {pay, cancel, expiry} can win.
      const paid = await repository.transitionBooking(booking.reference, 'pending', { status: 'paid', chargeId: charge.chargeId, paidAt: nowFn().toISOString() }); // CAS pending -> paid, carrying the gateway receipt id (Build 8 refunds need it) + paid timestamp.
      if (!paid) { // Lost the CAS: someone resolved the booking while we were charging.
        const current = await repository.findBookingByReference(booking.reference); // Re-read to see the winner's outcome...
        if (current?.status === 'paid') return toPublicBooking(current); // ...a concurrent pay won: the gateway is idempotent per reference, so this is the SAME charge - return the paid booking (never reverse a valid payment).
        try { // ...otherwise the booking is cancelled/expired and its seats were already released: reverse the charge,
          await paymentGateway.refund({ amountCents: booking.amountCents, chargeId: charge.chargeId, idempotencyKey: `refund:${booking.reference}` }); // idempotent per booking, so a retried request cannot double-reverse.
        } catch { // ...unless even the reversal fails,
          throw new DomainError('REFUND_FAILED', 'Your payment went through but the booking had already been resolved and the automatic reversal failed. Contact support with your booking reference.'); // ...which we must say honestly (502), never hide.
        } // End of reversal guard.
        if (isHoldExpired(booking)) throw new DomainError('BOOKING_EXPIRED', 'This booking expired before payment completed - your payment has been reversed'); // Expiry won: name it distinctly (nothing kept, nothing oversold).
        throw new DomainError('INVALID_TRANSITION', 'This booking was cancelled while the payment was processing - your payment has been reversed'); // A cancel won: same honest outcome.
      } // End of lost-CAS branch.
      return toPublicBooking(paid); // Persist + public view (chargeId stripped by toPublicBooking).
    }, // End of pay.

    // cancel(actor, reference): cancel pending (free) or paid (refund by policy) — S09.
    // Exactly-once is structural: the compare-and-set status transition
    // (pending->cancelled / paid->refunded) is won by ONE caller; only the
    // winner refunds/releases. A second cancel finds the booking already in a
    // final state and dies at the machine guard below — seats can never be
    // released twice (the Build 8 CAS requirement).
    async cancel(actor, reference) {
      const booking = await getOwnBooking(requireActor(actor), reference); // Identity -> fetch+ownership (404 either way, S13).
      if (booking.status === 'pending') { // Unpaid: nothing to refund, seats simply go back (onward to the waitlist)...
        const cancelled = await repository.transitionBooking(booking.reference, 'pending', { status: 'cancelled', cancelledAt: nowFn().toISOString() }); // CAS claim (null = a concurrent pay/cancel/expiry won).
        if (!cancelled) throw new DomainError('INVALID_TRANSITION', 'This booking has already been resolved'); // Race lost: refuse, release nothing.
        await seats.releaseAndOffer(booking.tierId, booking.quantity); // Winner releases + offers FIFO.
        return { ...toPublicBooking(cancelled), refundCents: 0, refundPercent: 0 }; // Public view + explicit zero refund (UI copy stays honest).
      } // End of pending branch.
      if (booking.status === 'paid') { // Paid: policy-priced refund, then the same exactly-once release.
        const event = await repository.findEvent(booking.eventId); // Event facts for the policy (startsAt)...
        if (!event) throw new DomainError('NOT_FOUND', 'Event not found'); // ...(dangling reference = integrity failure; refuse before money moves).
        const policy = calculateRefund({ amountCents: booking.amountCents, startsAt: event.startsAt, now: nowFn() }); // Tier by time-to-event (throws EVENT_STARTED past the doors).
        const refunded = await repository.transitionBooking(booking.reference, 'paid', { status: 'refunded', cancelledAt: nowFn().toISOString() }); // CAS claim paid->refunded (machine-legal; exactly one caller wins).
        if (!refunded) throw new DomainError('INVALID_TRANSITION', 'This booking has already been resolved'); // Race lost (e.g. checked in meanwhile): no refund, no release.
        let refund; // Gateway receipt (assigned in the guarded refund below).
        try { // Money back via the gateway (idempotent per booking — a retried cancel can never double-pay-out)…
          refund = await paymentGateway.refund({ amountCents: policy.refundCents, chargeId: booking.chargeId, idempotencyKey: `refund:${booking.reference}` }); // …attempt the payout for the CLAIMED refund…
          if (refund?.status !== 'refunded' && refund?.status !== 'succeeded') throw new Error('gateway refund did not succeed'); // …a non-success RESULT is a failure too (Build 10: never strand a refunded-but-unpaid booking).
        } catch { // Gateway threw or refused AFTER we claimed paid->refunded…
          await repository.transitionBooking(booking.reference, 'refunded', { status: 'paid', cancelledAt: null }); // …roll the claim back (Build 10: the attendee keeps a valid paid ticket and may retry; seats were never released, so nothing to undo there).
          throw new DomainError('REFUND_FAILED', 'The refund could not be made. Please try again.'); // 502 (upstream payment failure) — distinct from validation/state refusals.
        } // End of refund guard.
        await seats.releaseAndOffer(booking.tierId, booking.quantity); // Winner releases + offers (only after money succeeded).
        return { ...toPublicBooking(refunded), refundCents: policy.refundCents, refundPercent: policy.percent, refundId: refund.refundId }; // Public view + refund receipt fields (UI shows the amount).
      } // End of paid branch.
      assertTransition(booking.status, 'cancelled'); // Final states (cancelled/refunded/checked_in): always throws INVALID_TRANSITION here.
      throw new DomainError('INVALID_STATE', 'This booking cannot be cancelled'); // Unreachable (assertTransition threw) — keeps the function total.
    }, // End of cancel.

    // refundQuote(actor, reference): preview a cancel's refund WITHOUT cancelling (UI confirm step).
    // Pending -> zeros (nothing charged). Paid -> policy at the current clock instant.
    async refundQuote(actor, reference) {
      const booking = await getOwnBooking(requireActor(actor), reference); // Owner-only (404 privacy, same as reads).
      if (booking.status === 'pending') return { reference: booking.reference, status: booking.status, amountCents: booking.amountCents, refundCents: 0, percent: 0 }; // Nothing paid, nothing to return.
      if (booking.status !== 'paid') throw new DomainError('INVALID_STATE', 'Refunds are only available for pending or paid bookings'); // Final states have no quote.
      const event = await repository.findEvent(booking.eventId); // Policy inputs...
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found'); // ...(integrity guard, as in cancel).
      const policy = calculateRefund({ amountCents: booking.amountCents, startsAt: event.startsAt, now: nowFn() }); // Same pure policy — quote and cancel can never disagree (modulo clock movement between calls).
      return { reference: booking.reference, status: booking.status, amountCents: booking.amountCents, startsAt: event.startsAt, refundCents: policy.refundCents, percent: policy.percent }; // Preview shape for the confirm UI.
    }, // End of refundQuote.

    // ticketTokenFor(actor, reference): mint the signed QR payload for a PAID booking (Build 9).
    // Owner-only (S13 via getOwnBooking: others get 404). Checked-in tickets may
    // re-mint (the door then honestly answers ALREADY_CHECKED_IN).
    async ticketTokenFor(actor, reference) {
      const booking = await getOwnBooking(requireActor(actor), reference); // Identity + ownership (404 either way).
      if (booking.status !== 'paid' && booking.status !== 'checked_in') { // Unpaid/cancelled/refunded bookings have no door-worthy code...
        throw new DomainError('INVALID_STATE', 'QR tickets are issued for paid bookings'); // ...409 (pay first — checkout mints nothing before payment).
      } // End of paid-state guard.
      const token = signTicketToken(booking.reference, ticketSecret, { now: () => nowFn().getTime() }); // Signed {ref, iat} only — no personal data in the QR.
      return { token, reference: booking.reference, eventId: booking.eventId }; // Token + context for the ticket screen.
    }, // End of ticketTokenFor.

    // expirePendingBookings({at, holdMs}): sweep pending bookings older than the hold (S10).
    // Used by the maintenance job; tests call it (or the job) with a fake clock.
    // Each expiry goes through the CAS helper, so sweeps racing pays/cancels release exactly once.
    async expirePendingBookings({ at, holdMs = PENDING_HOLD_MS } = {}) {
      const nowDate = at ? new Date(at) : nowFn(); // Sweep instant (injectable for tests).
      const cutoff = nowDate.getTime() - holdMs; // Created-at-or-before this = expired (boundary inclusive: age >= hold).
      const all = await repository.listBookings(); // Every booking (class-scale scan; the job runs periodically, not per request).
      const expired = []; // Public views of what expired this sweep.
      for (const booking of all) { // Examine each booking...
        if (booking.status !== 'pending') continue; // Paid/final bookings are untouched by expiry (S10).
        if (new Date(booking.createdAt).getTime() > cutoff) continue; // Still within its hold: leave it.
        const cancelled = await expireBooking(booking); // CAS-cancel + release + offer onward.
        if (cancelled) expired.push(toPublicBooking(cancelled)); // Only actual transitions count (race losers excluded).
      } // End of sweep loop.
      return expired; // What this sweep expired.
    }, // End of expirePendingBookings.
  }; // End of the service interface.
} // End of createBookingService().
