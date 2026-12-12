// =============================================================================
// VibeGate · src/repositories/memory.js · Build 4 — data access, in memory
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: READ and WRITE records, nothing else. No validation, no
// capacity rules, no state decisions — those live in domain/services. The
// methods are async even though Maps are synchronous, because Build 5's
// SQLite repository implements the SAME interface with genuinely async I/O:
// services `await` either one without ever knowing which is underneath.
// Records are deep-copied in AND out (structuredClone) so a caller editing a
// returned object can never silently rewrite stored state — exactly how a
// real database behaves, and a bug class worth designing out from the start.
// =============================================================================

// copy(record): deep-copy a record, preserving undefined for "not found".
// structuredClone handles our plain-data records (strings/numbers/null) safely.
function copy(record) {
  return record === undefined ? undefined : structuredClone(record); // undefined stays undefined (find-miss); anything else is cloned whole.
} // End of copy().

// createMemoryRepository(): a fresh, empty in-memory data store.
// Maps keyed by each record's natural identity: events/tiers by id,
// bookings by REFERENCE (the O(1) door/API lookup key from Build 1).
export function createMemoryRepository() {
  const users = new Map(); // userId -> user record (Build 7 accounts; bare rows are SQL-only in sqlite.js).
  const events = new Map(); // eventId -> event record.
  const tiers = new Map(); // tierId -> tier record.
  const bookings = new Map(); // reference -> booking record (reference IS the key: lookups never scan).
  const waitlistEntries = new Map(); // entryId -> waitlist entry record (Build 8; insertion order = FIFO per tier).

  return { // The repository interface — repositories/sqlite.js (Build 5) mirrors every method name below.
    // --- Users (Build 7 accounts) ----------------------------------------------
    async insertUser(user) { // Store a NEW account (passwordHash already hashed by authService — repos never see raw passwords).
      if (user.email && [...users.values()].some((existing) => existing.email === user.email)) { // Email uniqueness guard (authService pre-checks for the friendly EMAIL_TAKEN; this is the race backstop, sqlite UNIQUE parity).
        throw new Error('UNIQUE constraint failed: users.email'); // Message mirrors SQLite's so authService's catch recognises both stores.
      } // End of uniqueness guard.
      users.set(user.id, copy(user)); // Key by id, store a copy.
      return copy(user); // Return a copy (hash included — internal record; services strip it publicly).
    }, // End of insertUser.
    async findUserByEmail(email) { // Fetch one account by email (undefined on miss; bare NULL-email rows never match a string).
      return copy([...users.values()].find((user) => user.email === email)); // Linear scan is fine at class scale (sqlite uses its UNIQUE index).
    }, // End of findUserByEmail.
    async findUserById(id) { // Fetch one account by id (undefined on miss).
      return copy(users.get(id)); // Map.get + copy.
    }, // End of findUserById.

    // --- Events -------------------------------------------------------------
    async insertEvent(event) { // Store a NEW event record.
      events.set(event.id, copy(event)); // Key by id; store a COPY (later caller edits cannot leak in).
      return copy(event); // Return another copy (the caller cannot edit our stored one either).
    }, // End of insertEvent.
    async findEvent(id) { // Fetch one event by id, or undefined when absent.
      return copy(events.get(id)); // Map.get (O(1)) + copy; copy(undefined) is undefined — miss semantics.
    }, // End of findEvent.
    async updateEvent(event) { // Replace the stored event having event.id (upsert; services check existence first).
      events.set(event.id, copy(event)); // Overwrite-by-id with a copy of the new state.
      return copy(event); // Return the stored shape (a copy).
    }, // End of updateEvent.
    async listEvents() { // Every event record (insertion order — ordering for display is the service/domain's job).
      return [...events.values()].map((event) => copy(event)); // Copy each, so the list cannot be used to mutate storage.
    }, // End of listEvents.
    async listEventsByOrganizer(organizerId) { // One organizer's events (dashboard data, Build 7).
      return [...events.values()].filter((event) => event.organizerId === organizerId).map((event) => copy(event)); // Filter by owner, then copy out.
    }, // End of listEventsByOrganizer.

    // --- Ticket tiers ---------------------------------------------------------
    async insertTier(tier) { // Store a NEW tier record.
      tiers.set(tier.id, copy(tier)); // Key by id, store a copy.
      return copy(tier); // Return a copy.
    }, // End of insertTier.
    async findTier(id) { // Fetch one tier by id, or undefined when absent.
      return copy(tiers.get(id)); // O(1) Map.get + copy (miss -> undefined).
    }, // End of findTier.
    async updateTier(tier) { // Replace the stored tier having tier.id (upsert; services guard first).
      tiers.set(tier.id, copy(tier)); // Overwrite-by-id with a copy (Build 4 booking flow adjusts `sold` through here — the known oversell window Build 5 closes).
      return copy(tier); // Return the stored shape (a copy).
    }, // End of updateTier.
    async listTiersForEvent(eventId) { // All tiers belonging to one event.
      return [...tiers.values()].filter((tier) => tier.eventId === eventId).map((tier) => copy(tier)); // Filter by parent event, copy out (insertion order within the event).
    }, // End of listTiersForEvent.
    // reserveSeats(tierId, quantity): THE OVERSELL FIX (memory edition).
    // Check-and-take happen in one synchronous block with NO await between
    // them: JavaScript runs this body to completion before any other
    // request's code interleaves, so two racers cannot both pass. (The
    // SQLite edition achieves the same atomicity inside ONE UPDATE.)
    // Returns true when the seats were taken, false when they don't fit.
    async reserveSeats(tierId, quantity) {
      const tier = tiers.get(tierId); // The live stored tier (internal reference — mutated deliberately below).
      if (!tier || tier.sold + quantity > tier.capacity) return false; // Missing tier or insufficient room: take NOTHING, report false.
      tier.sold += quantity; // Take the seats atomically with the check above (no await in between — the whole method body is one uninterruptible turn).
      return true; // Seats reserved: the caller may now insert its booking.
    }, // End of reserveSeats.
    // releaseSeats(tierId, quantity): give seats back (cancel + insert-failure paths).
    // Guarded by sold>=quantity so a double-release can never drive sold negative.
    async releaseSeats(tierId, quantity) {
      const tier = tiers.get(tierId); // The live stored tier.
      if (!tier || tier.sold < quantity) return false; // Missing tier, or fewer sold than asked to release: change nothing.
      tier.sold -= quantity; // Hand the seats back (same no-await atomicity as reserveSeats).
      return true; // Seats released.
    }, // End of releaseSeats.

    // --- Bookings ---------------------------------------------------------------
    async insertBooking(booking) { // Store a NEW booking record, keyed by its reference.
      bookings.set(booking.reference, copy(booking)); // Reference-keyed storage: findBookingByReference is one Map.get.
      return copy(booking); // Return a copy.
    }, // End of insertBooking.
    async findBookingByReference(reference) { // Fetch one booking by reference, or undefined when absent.
      return copy(bookings.get(reference)); // O(1) — this is the lookup Build 1 benchmarked.
    }, // End of findBookingByReference.
    async listBookingsForUser(userId) { // One attendee's bookings, NEWEST first (ticket-list order, Build 7).
      return [...bookings.values()].filter((booking) => booking.userId === userId).reverse().map((booking) => copy(booking)); // Filter by owner, reverse insertion order (newest last-inserted first), copy out. (reverse() mutates the fresh filtered array only — storage untouched.)
    }, // End of listBookingsForUser.
    async updateBooking(booking) { // Replace the stored booking having booking.reference (upsert; services guard first).
      bookings.set(booking.reference, copy(booking)); // Overwrite-by-reference with a copy (pay/cancel status changes flow through here).
      return copy(booking); // Return the stored shape (a copy).
    }, // End of updateBooking.
    async listBookings() { // Every booking, insertion order (expiry sweeps scan this).
      return [...bookings.values()].map((booking) => copy(booking)); // Copies out (callers transition via CAS, never by mutating these).
    }, // End of listBookings.
    // transitionBooking(reference, expectedStatus, patch): COMPARE-AND-SET.
    // Applies patch ONLY if the stored status still equals expectedStatus —
    // the exactly-once guard for concurrent cancel/pay/expiry races. The
    // check+set run in one synchronous block (no await inside), so in this
    // single-threaded store two racers cannot both win. Returns the updated
    // booking, or null when the status had already moved on.
    async transitionBooking(reference, expectedStatus, patch) {
      const stored = bookings.get(reference); // The live stored record (internal reference).
      if (!stored || stored.status !== expectedStatus) return null; // Missing, or status already moved: change nothing.
      const updated = { ...stored, ...patch }; // Merge the patch over the CURRENT record (fields not in patch survive).
      bookings.set(reference, copy(updated)); // Store a copy of the transitioned record.
      return copy(updated); // Hand back the new shape (copy — caller edits can't reach storage).
    }, // End of transitionBooking.

    // --- Waitlist entries (Build 8) ---------------------------------------------------
    async insertWaitlistEntry(entry) { // Store a new queue entry (waiting/offered/...).
      if ((entry.status === 'waiting' || entry.status === 'offered') && [...waitlistEntries.values()].some((existing) => existing.tierId === entry.tierId && existing.userId === entry.userId && ['waiting', 'offered'].includes(existing.status))) { // Build 10 integrity: mirror SQLite's partial unique index (the concurrent-join backstop; the service pre-check gives the friendly code).
        throw new Error('UNIQUE constraint failed: waitlist_one_active_per_person'); // Message mirrors the SQLite index failure so waitlistService translates both stores identically.
      } // End of active-uniqueness guard.
      waitlistEntries.set(entry.id, copy(entry)); // Key by entry id, store a copy (Map order = join order per tier).
      return copy(entry); // Return a copy.
    }, // End of insertWaitlistEntry.
    async findActiveWaitlistEntry(tierId, userId) { // The attendee's ACTIVE entry for a tier, if any (Build 10, mirrors the partial index).
      return copy([...waitlistEntries.values()].find((entry) => entry.tierId === tierId && entry.userId === userId && ['waiting', 'offered'].includes(entry.status))); // Linear scan is fine at class scale (SQLite uses its partial unique index).
    }, // End of findActiveWaitlistEntry.
    async findWaitlistEntry(id) { // Fetch one entry by id (undefined on miss).
      return copy(waitlistEntries.get(id)); // Map.get + copy.
    }, // End of findWaitlistEntry.
    async updateWaitlistEntry(entry) { // Replace the stored entry having entry.id (upsert; services guard first).
      waitlistEntries.set(entry.id, copy(entry)); // Overwrite-by-id with a copy.
      return copy(entry); // Return the stored shape (a copy).
    }, // End of updateWaitlistEntry.
    async listWaitlistForTier(tierId) { // A tier's entries in JOIN order (FIFO head-finding reads this).
      return [...waitlistEntries.values()].filter((entry) => entry.tierId === tierId).map((entry) => copy(entry)); // Filter by tier, copies out, insertion order preserved.
    }, // End of listWaitlistForTier.
    async listWaitlistForUser(userId) { // One attendee's entries, NEWEST first (mirrors bookings ordering).
      return [...waitlistEntries.values()].filter((entry) => entry.userId === userId).reverse().map((entry) => copy(entry)); // Filter + reverse insertion + copies.
    }, // End of listWaitlistForUser.
    async listWaitlistEntries() { // Every entry (offer-expiry sweeps scan this).
      return [...waitlistEntries.values()].map((entry) => copy(entry)); // Copies out, insertion order.
    }, // End of listWaitlistEntries.
    // transitionWaitlistEntry(id, expectedStatus, patch): CAS for entry lifecycle
    // (offered->accepted/expired/declined exactly once — the double-release guard).
    async transitionWaitlistEntry(id, expectedStatus, patch) {
      const stored = waitlistEntries.get(id); // Live stored entry.
      if (!stored || stored.status !== expectedStatus) return null; // Missing, or already moved on: change nothing.
      const updated = { ...stored, ...patch }; // Merge patch over current entry.
      waitlistEntries.set(id, copy(updated)); // Store the transitioned copy.
      return copy(updated); // Return the new shape.
    }, // End of transitionWaitlistEntry.

    // close(): lifecycle no-op for memory (nothing to flush/close). SQLite's
    // close really closes its connection — services never call this; server.js
    // owns shutdown. Present so both repositories share one full interface.
    close() { /* deliberately empty: in-memory state dies with the process */ }, // End of close (no-op by design).
  }; // End of the repository interface.
} // End of createMemoryRepository().
