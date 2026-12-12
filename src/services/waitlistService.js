// =============================================================================
// VibeGate · src/services/waitlistService.js · Build 8 — the waitlist (S11/S12)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: queue membership + offer acceptance. Joining is only for
// tiers that cannot fit you (NOT_SOLD_OUT otherwise); one active entry per
// attendee per tier (ALREADY_ON_WAITLIST); offers arrive from seatService
// (seats already reserved in sold) with a 15-minute deadline; accepting
// claims the entry (CAS) and mints the pending booking the seats were held
// for; declining/expiring releases the hold onward. Reads by non-owners are
// NOT_FOUND (S13 privacy extended to entries: never confirm strangers' rows).
// =============================================================================

// DomainError — waitlist refusals with codes (404/409 family via the shell map).
import { DomainError } from '../domain/errors.js';

// newId/newReference — entry ids + booking references (crypto-backed).
import { newId, newReference } from '../domain/ids.js';

// systemClock — default time source when no clock is injected.
import { systemClock } from '../lib/clock.js';

// requireQuantity/requireText — shared field rules (quantity 1..10, tier id present).
import { requireQuantity, requireText } from '../domain/validation.js';

// requireActor — the shared verified-actor guard (defined in eventService).
import { requireActor } from './eventService.js';

// createWaitlistService({repository, clock, seatService}): queue rules over a repo.
// seatService is injected (seat movements/expiry live there); clock enables
// deterministic deadline tests.
export function createWaitlistService({ repository, clock = systemClock, seatService }) {
  const now = () => clock.now(); // Single time source for this service.

  // getTierOr404(tierId): fetch a tier or NOT_FOUND (entry creation needs its event too).
  async function getTierOr404(tierId) {
    const tier = await repository.findTier(tierId); // One lookup...
    if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found'); // ...unknown tier can never be queued for.
    return tier; // The tier record.
  } // End of getTierOr404().

  // mintReference(): a collision-checked booking reference (accept path).
  async function mintReference() {
    let reference = newReference(); // First candidate...
    while (await repository.findBookingByReference(reference)) reference = newReference(); // ...re-roll while taken (32^8 space; loop is the guarantee).
    return reference; // Unused reference.
  } // End of mintReference().

  // enrich(entry): entry + tierName + event essentials (ticket/offer screens).
  async function enrich(entry) {
    const [tier, event] = await Promise.all([repository.findTier(entry.tierId), repository.findEvent(entry.eventId)]); // Parents concurrently (either may be undefined defensively).
    return { ...entry, tierName: tier?.name, event: event && { title: event.title, city: event.city, venue: event.venue, startsAt: event.startsAt } }; // Display facts joined; missing parents degrade to undefined/null fields, never a crash.
  } // End of enrich().

  // getOwnEntry(actorId, entryId): fetch + ownership-or-404 (privacy).
  async function getOwnEntry(actorId, entryId) {
    const entry = await repository.findWaitlistEntry(entryId); // One lookup...
    if (!entry || entry.userId !== actorId) throw new DomainError('NOT_FOUND', 'Waitlist entry not found'); // Missing OR someone else's: indistinguishable (S13 extended).
    return entry; // Your entry record.
  } // End of getOwnEntry().

  return { // The service interface routes call.
    // join(actor, {tierId, quantity}): enter the line for a sold-out tier (S11).
    async join(actor, input = {}) {
      const user = requireActor(actor); // Identity (attendee gate is in routes; this guards direct callers too).
      const tierId = requireText(input?.tierId, 'tierId'); // A tier must be named (VALIDATION).
      const quantity = requireQuantity(input?.quantity ?? 1); // Seats wanted (default 1; whole 1..10).
      const tier = await getTierOr404(tierId); // The tier must exist (404).
      const parentEvent = await repository.findEvent(tier.eventId); // The tier's event must be open before anyone queues for it (Build 10 hardening: draft tiers are not joinable).
      if (!parentEvent || parentEvent.status !== 'published') { // Draft/dangling parent: refuse before availability maths (the tier exists; the EVENT is not open — same vocabulary as bookingService.book).
        throw new DomainError('INVALID_STATE', 'This event is not open for booking'); // 409 INVALID_STATE.
      } // End of published-event guard.
      await seatService.expireOffers(tierId); // Lazy sweep first: expired offers may have freed (then re-offered) seats — join decisions need fresh numbers.
      const freshTier = await repository.findTier(tierId); // Re-read after the sweep (sold may have moved).
      const left = freshTier.capacity - freshTier.sold; // Effective availability (held seats count in sold — offer model).
      if (left >= quantity) { // Seats CAN fit this request right now...
        throw new DomainError('NOT_SOLD_OUT', 'Seats are available — book them instead of joining the waitlist'); // ...queueing is the wrong tool (S11).
      } // End of availability guard.
      const active = typeof repository.findActiveWaitlistEntry === 'function'
        ? await repository.findActiveWaitlistEntry(tierId, user.id) // Indexed active-entry lookup when the repository provides it (Build 10).
        : (await repository.listWaitlistForUser(user.id)).find((entry) => entry.tierId === tierId && ['waiting', 'offered'].includes(entry.status)); // Fallback to the user list for older repository doubles.
      if (active) { // ...an ACTIVE entry for this tier already exists...
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on the waitlist for this tier'); // ...one place in line per person per tier (S11).
      } // End of duplicate guard.
      const entry = { // The queue record...
        id: newId(), // ...entry id (accept/decline address it)...
        tierId, // ...tier queued for...
        eventId: tier.eventId, // ...its event (denormalised for screens)...
        userId: user.id, // ...owned by the actor...
        quantity, // ...seats wanted...
        status: 'waiting', // ...in line (nobody ahead has been offered yet — seatService offers on frees).
        createdAt: now().toISOString(), // ...join instant (FIFO order = insertion order in both repos).
      }; // End of entry record.
      let inserted; // Persisted entry (assigned in the guarded insert below).
      try { // Persist (copy in/out)…
        inserted = await repository.insertWaitlistEntry(entry); // …both repositories now backstop active uniqueness (partial index / mirrored guard).
      } catch (error) { // A concurrent join won the race between the pre-check and here…
        if (/UNIQUE constraint failed|waitlist_one_active_per_person/i.test(String(error?.message))) { // …the store\'s integrity rule decided — translate to the same friendly code.
          throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on the waitlist for this tier'); // Identical outcome to the pre-check path (no oracle difference).
        } // End of uniqueness translation.
        throw error; // Anything else is a real failure — surface it.
      } // End of insert guard.
      const line = (await repository.listWaitlistForTier(tierId)).filter((candidate) => candidate.status === 'waiting' || candidate.status === 'offered'); // Active line AFTER joining (waiting + currently-held offers ahead of you count as ahead).
      const position = line.findIndex((candidate) => candidate.id === inserted.id) + 1; // 1-based place in the active line.
      return { ...inserted, position }; // Entry + its queue position (UI copy: "You're #2 in line").
    }, // End of join.

    // listMine(actor): my ACTIVE entries (waiting + offered), enriched, newest first.
    async listMine(actor) {
      const user = requireActor(actor); // Identity...
      await seatService.expireOffers(); // Lazy global sweep so statuses/countdowns are truthful on read.
      const entries = await repository.listWaitlistForUser(user.id); // Mine only (S13)...
      const active = entries.filter((entry) => entry.status === 'waiting' || entry.status === 'offered'); // ...active ones (history lives on tickets/bookings, not here).
      return Promise.all(active.map(enrich)); // Enriched display shapes (order preserved).
    }, // End of listMine.

    // accept(actor, entryId): claim an offered seat -> pending booking (S12).
    // The seats were reserved at offer time (sold includes them), so accepting
    // needs NO new reservation — it converts the hold into a normal pending
    // booking the attendee then pays (Build 4 pay flow, unchanged).
    async accept(actor, entryId) {
      const user = requireActor(actor); // Identity...
      let entry = await getOwnEntry(user.id, entryId); // Exists + yours (404 otherwise, privacy).
      entry = await seatService.expireEntryIfDue(entry); // Deadline check FIRST (an offer that just lapsed passes on instead of accepting).
      if (entry.status === 'expired') { // Was offered, now lapsed (by the check above or earlier)...
        throw new DomainError('OFFER_EXPIRED', 'This offer has expired — the seat was passed to the next person'); // S12's named error (409).
      } // End of expired branch.
      if (entry.status !== 'offered') { // Waiting (never offered), accepted, declined...
        throw new DomainError('INVALID_STATE', `This entry is ${entry.status} — there is no offer to accept`); // ...nothing to accept (409).
      } // End of offered-state guard.
      const tier = await getTierOr404(entry.tierId); // Price source for the booking (tier cannot vanish in practice; guard anyway).
      const claimed = await repository.transitionWaitlistEntry(entry.id, 'offered', { status: 'accepted' }); // CAS claim: exactly one accepter wins this entry.
      if (!claimed) { // Lost a race (concurrent accept/decline/expiry won first)...
        const fresh = await repository.findWaitlistEntry(entry.id); // ...read the winning state...
        if (fresh?.status === 'expired') throw new DomainError('OFFER_EXPIRED', 'This offer has expired — the seat was passed to the next person'); // ...lapsed under us: same honest error.
        throw new DomainError('INVALID_STATE', 'This offer is no longer available'); // ...otherwise someone else resolved it.
      } // End of claim race.
      const booking = { // The pending booking this hold converts into...
        id: newId(), // ...internal id...
        reference: await mintReference(), // ...human code (collision-checked)...
        userId: user.id, // ...owned by the accepting attendee...
        eventId: entry.eventId, // ...the entry's event...
        tierId: entry.tierId, // ...the entry's tier...
        quantity: entry.quantity, // ...the offered quantity (seats already counted in sold)...
        amountCents: tier.priceCents * entry.quantity, // ...priced from the tier NOW (price truth at acceptance)...
        status: 'pending', // ...unpaid until pay() (normal Build 4 flow)...
        createdAt: now().toISOString(), // ...acceptance instant (expiry ages from here — fresh 15-min hold to pay).
      }; // End of booking record.
      try { // Persist the booking...
        await repository.insertBooking(booking); // ...(seats already reserved at offer — no double-count).
      } catch (error) { // Insert failed AFTER claiming...
        await repository.transitionWaitlistEntry(entry.id, 'accepted', { status: 'offered' }); // ...revert the claim (offer restored with its original deadline; seats still held)...
        throw error; // ...and surface the failure (retriable while the deadline lasts).
      } // End of insert guard.
      await repository.updateWaitlistEntry({ ...claimed, bookingReference: booking.reference }); // Stamp the minted booking onto the entry (ticket screens join on this).
      const { id, userId, ...publicBooking } = booking; // Public shape parity with bookingService (strip internals).
      return publicBooking; // The pending booking (routes answer 201).
    }, // End of accept.

    // decline(actor, entryId): pass on an offer (or leave the line while waiting).
    async decline(actor, entryId) {
      const user = requireActor(actor); // Identity...
      let entry = await getOwnEntry(user.id, entryId); // Exists + yours (404 privacy)...
      entry = await seatService.expireEntryIfDue(entry); // Deadline first (a lapsed offer has already passed on — declining it is a no-op report below).
      if (entry.status === 'declined' || entry.status === 'expired') return entry; // Already resolved/passed-on: idempotent report (nothing held to release).
      if (entry.status === 'accepted') { // Booking already minted from this entry...
        throw new DomainError('INVALID_STATE', 'This offer was already accepted — cancel the booking instead'); // ...decline is the wrong verb now (cancel lives on bookings).
      } // End of accepted guard.
      const wasOffered = entry.status === 'offered'; // Offered entries HOLD seats; waiting ones don't (release differs).
      const declined = await repository.transitionWaitlistEntry(entry.id, entry.status, { status: 'declined' }); // CAS from CURRENT status (waiting|offered -> declined, exactly once).
      if (!declined) { // Lost a race...
        return repository.findWaitlistEntry(entry.id); // ...report the winning state (idempotent read).
      } // End of race branch.
      if (wasOffered) await seatService.releaseAndOffer(entry.tierId, entry.quantity); // Offered seats go back + onward to the next in line.
      return declined; // The declined entry.
    }, // End of decline.
  }; // End of the service interface.
} // End of createWaitlistService().
