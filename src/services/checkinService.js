// =============================================================================
// VibeGate · src/services/checkinService.js · Build 9 — door check-in (S14/S15)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: admit the right people, exactly once. Flow: verify the
// QR token's signature (lib/ticketToken.js) -> resolve the booking ->
// confirm it belongs to THIS event -> confirm it is paid -> claim the
// check-in with a compare-and-set transition (paid -> checked_in, atomic
// in both repositories). Two staff scanning simultaneously therefore admit
// exactly one person: the CAS loser re-reads and gets ALREADY_CHECKED_IN
// naming the first scan's time. Role gating (staff only) is primarily in
// routes via guards; the service re-checks it for direct callers.
// =============================================================================

// DomainError — door refusals with codes (INVALID_TICKET 401 / WRONG_EVENT,
// ALREADY_CHECKED_IN, INVALID_STATE 409 via the shell map).
import { DomainError } from '../domain/errors.js';

// systemClock — default time source when no clock is injected.
import { systemClock } from '../lib/clock.js';

// verifyTicketToken — HMAC verification (null on any fault, by design).
import { verifyTicketToken } from '../lib/ticketToken.js';

// requireText — shared field presence rules (token/eventId).
import { requireText } from '../domain/validation.js';

// createCheckinService({repository, ticketSecret, clock}): door rules over a repo.
// ticketSecret is the SEPARATE QR signing key (never the login secret).
export function createCheckinService({ repository, ticketSecret, clock = systemClock }) {
  const now = () => clock.now(); // Single time source (checkedInAt stamps match the injected clock in tests).

  return { // The service interface routes call.
    // checkIn(actor, {token, eventId}): admit one ticket at one event's door.
    async checkIn(actor, input = {}) {
      if (!actor || actor.role !== 'staff') { // Defence in depth (routes gate first): check-in is staff work, whoever calls.
        throw new DomainError('FORBIDDEN', 'Only staff accounts can check in tickets'); // 403 — even for attendee tokens presented cleverly.
      } // End of role guard.
      const token = requireText(input?.token, 'token'); // A code must be presented (VALIDATION if blank).
      const eventId = requireText(input?.eventId, 'eventId'); // The door's event must be named (VALIDATION).
      const claims = verifyTicketToken(token, ticketSecret, { now: () => now().getTime() }); // Signature+alg+shape+skew verified (null on ANY fault)...
      if (!claims) { // Forged/edited/made-up codes never reach the booking lookup...
        throw new DomainError('INVALID_TICKET', 'This ticket code is not valid'); // ...one honest refusal (401) with no oracle about which check failed.
      } // End of signature guard.
      const booking = await repository.findBookingByReference(claims.reference); // Verified reference -> booking...
      if (!booking) throw new DomainError('INVALID_TICKET', 'This ticket code is not valid'); // ...unknown reference (validly signed codes always resolve in practice): same refusal.
      if (booking.eventId !== eventId) { // Right ticket, wrong door...
        throw new DomainError('WRONG_EVENT', 'This ticket is for a different event'); // ...409 (S14: tonight's door admits tonight's tickets only).
      } // End of event-match guard.
      if (booking.status === 'checked_in') { // Already admitted (the duplicate-scan case)...
        throw new DomainError('ALREADY_CHECKED_IN', `This ticket was already checked in at ${booking.checkedInAt ?? 'an earlier scan'}`, { checkedInAt: booking.checkedInAt ?? null }); // ...409 naming WHEN it was first used (S15: staff can see/log it).
      } // End of duplicate fast-path.
      if (booking.status !== 'paid') { // Pending/cancelled/refunded tickets admit nobody...
        throw new DomainError('INVALID_STATE', `This ticket cannot be admitted (booking is ${booking.status})`, { status: booking.status }); // ...409 state refusal (S15: cancelled/refunded codes die here).
      } // End of paid-state guard.
      const checkedInAt = now().toISOString(); // Admission instant (one read for patch + response).
      const claimed = await repository.transitionBooking(booking.reference, 'paid', { status: 'checked_in', checkedInAt }); // CAS claim paid->checked_in (THE simultaneous-scan guard: one winner).
      if (!claimed) { // Lost the race between our read and the claim...
        const fresh = await repository.findBookingByReference(booking.reference); // ...re-read the winning state...
        if (fresh?.status === 'checked_in') { // ...someone admitted it microseconds ago...
          throw new DomainError('ALREADY_CHECKED_IN', `This ticket was already checked in at ${fresh.checkedInAt ?? 'an earlier scan'}`, { checkedInAt: fresh.checkedInAt ?? null }); // ...duplicate with the first-use time (S15).
        } // End of checked-in race branch.
        throw new DomainError('INVALID_STATE', 'This booking has already been resolved'); // ...other transitions (cancelled meanwhile) also refuse cleanly.
      } // End of claim race.
      const event = await repository.findEvent(booking.eventId); // Display facts for the door screen...
      return { reference: claimed.reference, eventId: claimed.eventId, eventTitle: event?.title ?? null, tierId: claimed.tierId, quantity: claimed.quantity, status: 'checked_in', checkedInAt: claimed.checkedInAt }; // Admitted shape (door confirms who/what just entered).
    }, // End of checkIn.
  }; // End of the service interface.
} // End of createCheckinService().
