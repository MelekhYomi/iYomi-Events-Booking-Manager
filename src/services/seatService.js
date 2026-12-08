// =============================================================================
// VibeGate · src/services/seatService.js · Build 8 — seat release + waitlist offers
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: the seat movements behind cancels/expiry/offers. The key
// model decision: AN OFFER RESERVES ITS SEATS IMMEDIATELY (sold += quantity
// via the repo's atomic reserveSeats). Held seats therefore live inside the
// ordinary `sold` counter — direct bookings (also reserveSeats) can never
// steal them, capacity checks need no special-case, and "sold out" simply
// means sold == capacity, held seats included. Offer expiry releases the
// reservation and passes the seats to the next person in line (strict FIFO:
// only the head is ever considered, and only if their whole request fits).
// =============================================================================

// systemClock — default time source when no clock is injected (production).
import { systemClock } from '../lib/clock.js';

// OFFER_TTL_MS: how long an offered seat stays held for its person (15 minutes).
export const OFFER_TTL_MS = 15 * 60 * 1000;

// createSeatService({repository, clock}): seat movements over a repository.
// Stateless by design (all state is in the repository) — safe to construct
// per service-graph and share via bookingService's default when not injected.
export function createSeatService({ repository, clock = systemClock }) {
  const now = () => clock.now(); // Single time read per operation (injected clock in tests).

  // offerNext(tierId): offer freed seats to the head(s) of this tier's line.
  // STRICT FIFO loop: peek head; if their whole request fits (reserveSeats
  // atomically), mark offered with a deadline and continue to the next head
  // while seats remain; if the head does NOT fit, stop — nobody behind them
  // jumps the queue (fairness over utilisation, Build 1 doctrine kept).
  async function offerNext(tierId) {
    const offered = []; // Entries offered during this call (for caller reporting).
    for (;;) { // Loop until the line empties, the head cannot fit, or a race moves an entry (each pass re-reads — progress is guaranteed because an offered/claimed head leaves the waiting pool).
      const entries = await repository.listWaitlistForTier(tierId); // This tier's line in join order.
      const head = entries.find((entry) => entry.status === 'waiting'); // First still-waiting entry (offered entries already hold seats and are skipped).
      if (!head) return offered; // Nobody waiting: freed seats stay free.
      const reserved = await repository.reserveSeats(tierId, head.quantity); // ATOMIC hold (sold includes the held seats from here on).
      if (!reserved) return offered; // Head's whole request doesn't fit: STOP (no skipping — fairness).
      const nowDate = now(); // One instant for both stamps (offeredAt + deadline agree).
      const claimed = await repository.transitionWaitlistEntry(head.id, 'waiting', { // CAS claim: waiting -> offered (exactly one offerer wins a given entry).
        status: 'offered',
        offeredAt: nowDate.toISOString(), // When the offer was made...
        offerExpiresAt: new Date(nowDate.getTime() + OFFER_TTL_MS).toISOString(), // ...and its deadline (15 min).
      }); // End of CAS claim.
      if (!claimed) { // Lost the race (entry changed under us — e.g. concurrent sweeps)...
        await repository.releaseSeats(tierId, head.quantity); // ...undo OUR reservation (the winner holds theirs)...
        continue; // ...and re-read the line (progress: the head is no longer waiting).
      } // End of lost-race branch.
      offered.push(claimed); // Record the live offer...
      // Loop: more freed seats may serve the next person in line too.
    } // End of offering loop.
  } // End of offerNext().

  // expireOffers(tierId?): sweep due offers (optionally one tier only).
  // Each due offer: CAS offered->expired; ONLY the CAS winner releases the
  // held seats and offers them onward — concurrent sweeps cannot double-release.
  async function expireOffers(tierId) {
    const nowDate = now(); // Sweep instant (one read for consistent due checks).
    const entries = tierId ? await repository.listWaitlistForTier(tierId) : await repository.listWaitlistEntries(); // Scope: one tier's line, or every entry.
    const expired = []; // Swept entries (for the maintenance report).
    for (const entry of entries) { // Examine each candidate...
      if (entry.status !== 'offered' || !entry.offerExpiresAt || new Date(entry.offerExpiresAt).getTime() > nowDate.getTime()) continue; // Not offered, or deadline not yet reached: skip.
      const swept = await repository.transitionWaitlistEntry(entry.id, 'offered', { status: 'expired' }); // CAS claim the expiry (exactly one sweeper wins).
      if (!swept) continue; // Someone else already resolved this offer (accepted/declined/expired): release nothing.
      expired.push(swept); // We own this expiry...
      await repository.releaseSeats(entry.tierId, entry.quantity); // ...release its held seats...
      await offerNext(entry.tierId); // ...and pass them to the next person in line immediately.
    } // End of sweep loop.
    return expired; // What expired during this sweep.
  } // End of expireOffers().

  // expireEntryIfDue(entry): lazy expiry for ONE entry (accept/join/list paths).
  // Returns the freshest entry record: expired-and-passed-on when due, else as-is.
  async function expireEntryIfDue(entry) {
    if (entry.status !== 'offered' || !entry.offerExpiresAt || new Date(entry.offerExpiresAt).getTime() > now().getTime()) return entry; // Not offered or not due: nothing to do.
    const swept = await repository.transitionWaitlistEntry(entry.id, 'offered', { status: 'expired' }); // CAS claim (same exactly-once as the sweep).
    if (!swept) return repository.findWaitlistEntry(entry.id); // Lost the race: return whoever's version won (accepted/declined/expired).
    await repository.releaseSeats(entry.tierId, entry.quantity); // Release the held seats...
    await offerNext(entry.tierId); // ...straight to the next in line.
    return swept; // The expired entry (callers branch on status === 'expired').
  } // End of expireEntryIfDue().

  // releaseAndOffer(tierId, quantity): the shared "seats freed" path used by
  // cancel + expiry + decline: give seats back, then offer onward FIFO.
  async function releaseAndOffer(tierId, quantity) {
    const released = await repository.releaseSeats(tierId, quantity); // Atomic give-back (guarded sold>=quantity in both repos).
    const offered = released ? await offerNext(tierId) : []; // Only offer what was actually freed (a failed release offers nothing).
    return { released, offered }; // Report both halves (maintenance/tests observe).
  } // End of releaseAndOffer().

  return { offerNext, expireOffers, expireEntryIfDue, releaseAndOffer }; // The seat-movement interface services compose.
} // End of createSeatService().
