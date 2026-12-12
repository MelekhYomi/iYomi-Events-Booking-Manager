// =============================================================================
// VibeGate · src/repositories/sqlite.js · Build 5 — data access, in SQLite
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: the SAME interface as repositories/memory.js, backed by
// SQLite instead of Maps — services cannot tell which is underneath. It
// only reads/writes (rules live in services; hard rules also live in schema
// constraints). Every query is a prepared statement with ? placeholders:
// values are bound as DATA, never interpolated as SQL text, so injection is
// structurally impossible. Rows are snake_case columns; the app speaks
// camelCase — the toEvent/toTier/toBooking mappers below are the one
// translation point. reserveSeats/releaseSeats (below) are the Build 5
// oversell fix: seat-taking decided by the database in one atomic UPDATE.
// =============================================================================

// openDatabase — connection factory (connection.js: pragmas + schema).
import { openDatabase } from '../db/connection.js';

// withoutNulls(record): drop null-valued keys from a mapped record.
// Optional booking fields (chargeId/paidAt/cancelledAt) are absent-as-undefined
// in memory.js records; NULL columns here mean the same "not set", so the
// mapped object omits them — both repositories return the same shapes.
function withoutNulls(record) {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== null)); // Keep every non-null entry (0 and '' are real values and survive).
} // End of withoutNulls().

// toUser(row): users row -> account record (INTERNAL: includes passwordHash);
// miss -> undefined. Bare rows (pre-signup FK parents) map with NULL fields —
// authService's publicUser() is the only path that reaches API responses.
function toUser(row) {
  return row && { // Miss short-circuit, as everywhere below.
    id: row.id, // Primary key.
    name: row.name, // Display name (NULL on bare rows).
    email: row.email, // Login email (NULL on bare rows).
    role: row.role, // attendee|organizer|staff (NULL on bare rows).
    passwordHash: row.password_hash, // scrypt hash (NULL on bare rows) — never serialised publicly.
  }; // End of mapped user.
} // End of toUser().

// toEvent(row): events row (snake_case) -> event record (camelCase); miss -> undefined.
function toEvent(row) {
  return row && { // Falsy row (undefined on a miss) short-circuits to undefined — services treat both as "not found".
    id: row.id, // Primary key.
    organizerId: row.organizer_id, // Owner (bare users row may back it — see ensureUser).
    title: row.title, // Display title.
    city: row.city, // City.
    venue: row.venue, // Venue ('' default).
    startsAt: row.starts_at, // ISO start instant.
    status: row.status, // 'draft' | 'published'.
  }; // End of mapped event.
} // End of toEvent().

// toTier(row): ticket_tiers row -> tier record; miss -> undefined.
function toTier(row) {
  return row && { // Miss short-circuit, as above.
    id: row.id, // Primary key.
    eventId: row.event_id, // Parent event.
    name: row.name, // Tier display name.
    priceCents: row.price_cents, // Whole cents.
    capacity: row.capacity, // Total seats.
    sold: row.sold, // Seats taken (CHECK-guarded <= capacity).
  }; // End of mapped tier.
} // End of toTier().

// toBooking(row): bookings row -> booking record; miss -> undefined.
function toBooking(row) {
  return row && withoutNulls({ // Map, then drop NULL optionals (chargeId/paidAt/cancelledAt when unset).
    id: row.id, // Internal booking id.
    reference: row.reference, // Human code (UNIQUE column).
    userId: row.user_id, // Owner attendee id.
    eventId: row.event_id, // Event booked.
    tierId: row.tier_id, // Tier booked from.
    quantity: row.quantity, // Seats held (1..10 CHECK).
    amountCents: row.amount_cents, // Whole cents charged.
    status: row.status, // Machine state (CHECK-guarded set of five).
    chargeId: row.charge_id, // Gateway receipt (NULL until paid -> omitted).
    createdAt: row.created_at, // ISO creation instant.
    paidAt: row.paid_at, // Payment instant (NULL -> omitted).
    cancelledAt: row.cancelled_at, // Cancellation instant (NULL -> omitted; set from Build 8).
    checkedInAt: row.checked_in_at, // Door-admission instant (NULL -> omitted; set at staff check-in, Build 9).
  }); // End of mapped booking.
} // End of toBooking().

// toWaitlistEntry(row): waitlist_entries row -> entry record; miss -> undefined.
function toWaitlistEntry(row) {
  return row && withoutNulls({ // Map, then drop NULL optionals (offeredAt/expires/bookingReference until relevant).
    id: row.id, // Primary key.
    tierId: row.tier_id, // Tier queued for.
    eventId: row.event_id, // Its event.
    userId: row.user_id, // Attendee in line.
    quantity: row.quantity, // Seats wanted (1..10).
    status: row.status, // waiting|offered|accepted|expired|declined.
    createdAt: row.created_at, // ISO join instant.
    offeredAt: row.offered_at, // Offer instant (NULL until offered -> omitted).
    offerExpiresAt: row.offer_expires_at, // Offer deadline (NULL until offered -> omitted).
    bookingReference: row.booking_reference, // Booking minted on accept (NULL until then -> omitted).
  }); // End of mapped entry.
} // End of toWaitlistEntry().

// createSqliteRepository({ path, db }): build the SQLite repository.
// `path` opens a new connection (default ':memory:' via openDatabase);
// `db` injects an existing connection (tests that need to inspect tables).
// All statements are prepared ONCE here (parsed/optimised once, reused per call).
export function createSqliteRepository({ path, db = openDatabase(path) } = {}) {
  const sql = { // The prepared-statement table (created once per repository).
    ensureUser: db.prepare('INSERT OR IGNORE INTO users (id) VALUES (?)'), // Bare user row for a new actor id (FK parent for events/bookings) — OR IGNORE = already-known ids are fine.
    insertUser: db.prepare('INSERT INTO users (id, name, email, role, password_hash) VALUES (?, ?, ?, ?, ?)'), // New account row (UNIQUE email enforced by schema).
    findUserByEmail: db.prepare('SELECT * FROM users WHERE email = ?'), // One account by email (UNIQUE index; NULL emails never match).
    findUserById: db.prepare('SELECT * FROM users WHERE id = ?'), // One account by id.
    insertEvent: db.prepare('INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status) VALUES (?, ?, ?, ?, ?, ?, ?)'), // New event row (parameter order matches the column list).
    findEvent: db.prepare('SELECT * FROM events WHERE id = ?'), // One event by id (undefined on miss).
    updateEvent: db.prepare('UPDATE events SET title = ?, city = ?, venue = ?, starts_at = ?, status = ? WHERE id = ?'), // Replace mutable fields by id (id/organizer immutable through the repo).
    listEvents: db.prepare('SELECT * FROM events ORDER BY rowid'), // All events in insertion order (rowid = insert sequence for TEXT-PK tables).
    listEventsByOrganizer: db.prepare('SELECT * FROM events WHERE organizer_id = ? ORDER BY rowid'), // One organizer's events, insertion order.
    insertTier: db.prepare('INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold) VALUES (?, ?, ?, ?, ?, ?)'), // New tier row.
    findTier: db.prepare('SELECT * FROM ticket_tiers WHERE id = ?'), // One tier by id.
    updateTier: db.prepare('UPDATE ticket_tiers SET name = ?, price_cents = ?, capacity = ?, sold = ? WHERE id = ?'), // Replace mutable tier fields by id (Build 4 oversell window lives here until the fix commit).
    listTiersForEvent: db.prepare('SELECT * FROM ticket_tiers WHERE event_id = ? ORDER BY rowid'), // An event's tiers in creation order.
    // THE OVERSELL FIX (SQLite edition): check-and-take in ONE UPDATE.
    // SQLite executes the whole statement atomically (single-writer): racers
    // serialise on it, and `sold + ? <= capacity` is evaluated against the
    // CURRENT row inside the same statement — no stale read is possible.
    // `.changes` (rows modified) is the verdict: 1 = we won the seats, 0 = full.
    reserveSeats: db.prepare('UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity'), // Take seats iff room remains — atomically.
    releaseSeats: db.prepare('UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?'), // Give seats back iff that many are sold — atomically (never negative).
    insertBooking: db.prepare('INSERT INTO bookings (id, reference, user_id, event_id, tier_id, quantity, amount_cents, status, charge_id, created_at, paid_at, cancelled_at, checked_in_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'), // New booking row (NULLs for unset optionals).
    findBookingByReference: db.prepare('SELECT * FROM bookings WHERE reference = ?'), // The O(1)-equivalent lookup (UNIQUE index on reference).
    listBookingsForUser: db.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY rowid DESC'), // Own bookings, newest first (rowid DESC = reverse insertion; created_at ties at ms resolution would misorder).
    updateBooking: db.prepare('UPDATE bookings SET status = ?, charge_id = ?, paid_at = ?, cancelled_at = ?, checked_in_at = ? WHERE reference = ?'), // Pay/cancel/check-in write-back by reference (the fields those flows mutate).
    listBookings: db.prepare('SELECT * FROM bookings ORDER BY rowid'), // Every booking (expiry sweeps scan this).
    // COMPARE-AND-SET booking transition: the status predicate rides INSIDE
    // the UPDATE, so SQLite itself serialises racers — exactly one UPDATE
    // can match a given expected status; rivals change 0 rows.
    transitionBooking: db.prepare('UPDATE bookings SET status = ?, charge_id = ?, paid_at = ?, cancelled_at = ?, checked_in_at = ? WHERE reference = ? AND status = ?'),
    insertWaitlistEntry: db.prepare('INSERT INTO waitlist_entries (id, tier_id, event_id, user_id, quantity, status, created_at, offered_at, offer_expires_at, booking_reference) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    findWaitlistEntry: db.prepare('SELECT * FROM waitlist_entries WHERE id = ?'),
    findActiveWaitlistEntry: db.prepare("SELECT * FROM waitlist_entries WHERE tier_id = ? AND user_id = ? AND status IN ('waiting', 'offered')"), // Build 10 active-entry lookup (partial unique index backs it).
    updateWaitlistEntry: db.prepare('UPDATE waitlist_entries SET status = ?, offered_at = ?, offer_expires_at = ?, booking_reference = ? WHERE id = ?'),
    listWaitlistForTier: db.prepare('SELECT * FROM waitlist_entries WHERE tier_id = ? ORDER BY rowid'), // FIFO join order for a tier.
    listWaitlistForUser: db.prepare('SELECT * FROM waitlist_entries WHERE user_id = ? ORDER BY rowid DESC'), // Newest first.
    listWaitlistEntries: db.prepare('SELECT * FROM waitlist_entries ORDER BY rowid'), // All entries (offer sweeps).
    transitionWaitlistEntry: db.prepare('UPDATE waitlist_entries SET status = ?, offered_at = ?, offer_expires_at = ?, booking_reference = ? WHERE id = ? AND status = ?'), // CAS lifecycle transition.
  }; // End of prepared statements.

  // Internal readers (shared by the public methods: prepare once, map on read).
  const findEvent = (id) => toEvent(sql.findEvent.get(id)); // One row -> camelCase event (or undefined).
  const findTier = (id) => toTier(sql.findTier.get(id)); // One row -> camelCase tier (or undefined).
  const findBooking = (reference) => toBooking(sql.findBookingByReference.get(reference)); // One row -> camelCase booking (or undefined).

  return { // The repository interface — method-for-method parity with memory.js.
    async insertUser(user) { // Store a new account (hash already computed by authService).
      sql.insertUser.run(user.id, user.name, user.email, user.role, user.passwordHash); // Bind fields (UNIQUE email throws here on a signup race — authService maps it to EMAIL_TAKEN).
      return toUser(sql.findUserById.get(user.id)); // Return the stored shape (internal record incl. hash).
    }, // End of insertUser.
    async findUserByEmail(email) { // Fetch one account by email (undefined on miss).
      return toUser(sql.findUserByEmail.get(email)); // Indexed lookup + map.
    }, // End of findUserByEmail.
    async findUserById(id) { // Fetch one account by id (undefined on miss).
      return toUser(sql.findUserById.get(id)); // Primary-key lookup + map.
    }, // End of findUserById.
    async insertEvent(event) { // Store a new event (ensuring its organizer row exists first).
      sql.ensureUser.run(event.organizerId); // Bare FK parent: x-user-id actors have no users row until Build 7 signup (INSERT OR IGNORE makes repeats harmless).
      sql.insertEvent.run(event.id, event.organizerId, event.title, event.city, event.venue, event.startsAt, event.status); // Bind fields as DATA (? placeholders — injection-proof by construction).
      return findEvent(event.id); // Return the stored shape (re-read + mapped, like memory.js copies).
    }, // End of insertEvent.
    async findEvent(id) { // Fetch one event by id (undefined on miss — same semantics as memory).
      return findEvent(id); // Delegate to the internal mapped reader.
    }, // End of findEvent.
    async updateEvent(event) { // Replace an event's mutable fields by id.
      sql.updateEvent.run(event.title, event.city, event.venue, event.startsAt, event.status, event.id); // Bind new values + id (upsert semantics at repo level; services check existence first).
      return findEvent(event.id); // Return the stored shape.
    }, // End of updateEvent.
    async listEvents() { // Every event, insertion order.
      return sql.listEvents.all().map(toEvent); // All rows -> mapped events (ORDER BY rowid in the statement).
    }, // End of listEvents.
    async listEventsByOrganizer(organizerId) { // One organizer's events, insertion order.
      return sql.listEventsByOrganizer.all(organizerId).map(toEvent); // Bound owner filter -> mapped events.
    }, // End of listEventsByOrganizer.
    async insertTier(tier) { // Store a new tier.
      sql.insertTier.run(tier.id, tier.eventId, tier.name, tier.priceCents, tier.capacity, tier.sold); // Bind all fields (FK to events enforced: ghost eventId throws).
      return findTier(tier.id); // Return the stored shape.
    }, // End of insertTier.
    async findTier(id) { // Fetch one tier by id (undefined on miss).
      return findTier(id); // Delegate to the internal mapped reader.
    }, // End of findTier.
    async updateTier(tier) { // Replace a tier's mutable fields by id (CHECK sold<=capacity guards the write).
      sql.updateTier.run(tier.name, tier.priceCents, tier.capacity, tier.sold, tier.id); // Bind new values + id (a sold>capacity write throws CHECK — the wall holds even here).
      return findTier(tier.id); // Return the stored shape.
    }, // End of updateTier.
    async listTiersForEvent(eventId) { // An event's tiers in creation order.
      return sql.listTiersForEvent.all(eventId).map(toTier); // Bound parent filter -> mapped tiers.
    }, // End of listTiersForEvent.
    async reserveSeats(tierId, quantity) { // Atomically take `quantity` seats iff they fit (see statement comment above).
      return sql.reserveSeats.run(quantity, tierId, quantity).changes === 1; // true iff exactly one row changed (we won); 0 changes = sold out.
    }, // End of reserveSeats.
    async releaseSeats(tierId, quantity) { // Atomically give `quantity` seats back iff that many are sold.
      return sql.releaseSeats.run(quantity, tierId, quantity).changes === 1; // true iff a row changed (seats actually released).
    }, // End of releaseSeats.
    async insertBooking(booking) { // Store a new booking (ensuring its user row exists first).
      sql.ensureUser.run(booking.userId); // Bare FK parent for the attendee (same pattern as organizers).
      sql.insertBooking.run(booking.id, booking.reference, booking.userId, booking.eventId, booking.tierId, booking.quantity, booking.amountCents, booking.status, booking.chargeId ?? null, booking.createdAt, booking.paidAt ?? null, booking.cancelledAt ?? null, booking.checkedInAt ?? null); // Bind fields (?? null: unset optionals persist as SQL NULL).
      return findBooking(booking.reference); // Return the stored shape.
    }, // End of insertBooking.
    async findBookingByReference(reference) { // Fetch one booking by reference (undefined on miss).
      return findBooking(reference); // Delegate to the internal mapped reader.
    }, // End of findBookingByReference.
    async listBookingsForUser(userId) { // One attendee's bookings, newest first.
      return sql.listBookingsForUser.all(userId).map(toBooking); // Bound owner filter (rowid DESC in the statement) -> mapped bookings.
    }, // End of listBookingsForUser.
    async updateBooking(booking) { // Write back pay/cancel mutations by reference.
      sql.updateBooking.run(booking.status, booking.chargeId ?? null, booking.paidAt ?? null, booking.cancelledAt ?? null, booking.checkedInAt ?? null, booking.reference); // Bind mutated fields + lookup key (?? null preserves NULL semantics for unset optionals).
      return findBooking(booking.reference); // Return the stored shape.
    }, // End of updateBooking.
    async listBookings() { // Every booking, insertion order (expiry sweeps).
      return sql.listBookings.all().map(toBooking); // All rows -> mapped bookings.
    }, // End of listBookings.
    // transitionBooking(reference, expectedStatus, patch): CAS (see statement comment).
    // Merges patch over the CURRENT row, then updates WHERE status=expected:
    // 1 changed row = we won the transition; 0 = someone else moved first (null).
    async transitionBooking(reference, expectedStatus, patch) {
      const current = findBooking(reference); // Current mapped booking (patch base)...
      if (!current || current.status !== expectedStatus) return null; // Missing, or already moved on: change nothing (fast path; the SQL predicate is the real guard under races).
      const merged = { ...current, ...patch }; // Full new row shape (fields absent from patch keep current values).
      const { changes } = sql.transitionBooking.run(merged.status, merged.chargeId ?? null, merged.paidAt ?? null, merged.cancelledAt ?? null, merged.checkedInAt ?? null, reference, expectedStatus); // Atomic CAS write...
      return changes === 1 ? findBooking(reference) : null; // ...won -> reread; lost the race -> null (exactly-once proven by the row count).
    }, // End of transitionBooking.
    async insertWaitlistEntry(entry) { // Store a new queue entry (ensuring its user row exists first).
      sql.ensureUser.run(entry.userId); // Bare FK parent for the attendee (same pattern as bookings).
      sql.insertWaitlistEntry.run(entry.id, entry.tierId, entry.eventId, entry.userId, entry.quantity, entry.status, entry.createdAt, entry.offeredAt ?? null, entry.offerExpiresAt ?? null, entry.bookingReference ?? null); // Bind fields (optionals as NULL until offered/accepted).
      return toWaitlistEntry(sql.findWaitlistEntry.get(entry.id)); // Return the stored shape.
    }, // End of insertWaitlistEntry.
    async findWaitlistEntry(id) { // Fetch one entry by id (undefined on miss).
      return toWaitlistEntry(sql.findWaitlistEntry.get(id)); // PK lookup + map.
    }, // End of findWaitlistEntry.
    async findActiveWaitlistEntry(tierId, userId) { // The attendee's ACTIVE entry for a tier, if any (Build 10).
      return toWaitlistEntry(sql.findActiveWaitlistEntry.get(tierId, userId)); // Partial-index lookup + map (undefined on miss).
    }, // End of findActiveWaitlistEntry.
    async updateWaitlistEntry(entry) { // Replace an entry's mutable fields by id (upsert; services guard first).
      sql.updateWaitlistEntry.run(entry.status, entry.offeredAt ?? null, entry.offerExpiresAt ?? null, entry.bookingReference ?? null, entry.id); // Bind lifecycle fields + id.
      return toWaitlistEntry(sql.findWaitlistEntry.get(entry.id)); // Return the stored shape.
    }, // End of updateWaitlistEntry.
    async listWaitlistForTier(tierId) { // A tier's entries in join (FIFO) order.
      return sql.listWaitlistForTier.all(tierId).map(toWaitlistEntry); // Bound tier filter -> mapped entries.
    }, // End of listWaitlistForTier.
    async listWaitlistForUser(userId) { // One attendee's entries, newest first.
      return sql.listWaitlistForUser.all(userId).map(toWaitlistEntry); // Bound owner filter -> mapped entries.
    }, // End of listWaitlistForUser.
    async listWaitlistEntries() { // Every entry (offer-expiry sweeps).
      return sql.listWaitlistEntries.all().map(toWaitlistEntry); // All rows -> mapped entries.
    }, // End of listWaitlistEntries.
    // transitionWaitlistEntry(id, expectedStatus, patch): CAS lifecycle transition.
    async transitionWaitlistEntry(id, expectedStatus, patch) {
      const current = toWaitlistEntry(sql.findWaitlistEntry.get(id)); // Current entry (patch base)...
      if (!current || current.status !== expectedStatus) return null; // Missing/moved-on: change nothing (fast path; SQL predicate is the race guard).
      const merged = { ...current, ...patch }; // Full new shape...
      const { changes } = sql.transitionWaitlistEntry.run(merged.status, merged.offeredAt ?? null, merged.offerExpiresAt ?? null, merged.bookingReference ?? null, id, expectedStatus); // ...atomic CAS write (id + expected status predicate).
      return changes === 1 ? toWaitlistEntry(sql.findWaitlistEntry.get(id)) : null; // Won -> reread; lost -> null.
    }, // End of transitionWaitlistEntry.
    close() { // Close the underlying connection (idempotent: isOpen guard).
      if (db.isOpen) db.close(); // node:sqlite close — guarded because a double-close would throw (server shutdown + test teardown can both call).
    }, // End of close.
  }; // End of the repository interface.
} // End of createSqliteRepository().
