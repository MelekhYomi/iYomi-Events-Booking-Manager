// =============================================================================
// VibeGate · scripts/oversell-demo.js · Build 5 — 50 buyers, 1 seat (S08)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// RUN: npm run oversell
// The experiment: one tier with exactly ONE seat; 50 attendees fire booking
// requests at it simultaneously (Promise.allSettled). Correct behaviour is
// exactly 1 success + 49 SOLD_OUT. This script is run BEFORE the fix (to
// watch it fail: all 50 "succeed" into 1 seat) and AFTER (same command,
// same script) — the booking-row count is read back from the database file
// itself, because the buggy code's `sold` column lies (every racer writes
// sold=1 — a lost update — while 50 booking ROWS exist). Verdict printed:
// OVERSOLD (rows > capacity) or SAFE (rows == capacity, exactly 1 winner).
// =============================================================================

// DatabaseSync — node:sqlite reader used AFTER the race to count real rows.
import { DatabaseSync } from 'node:sqlite';

// rmSync — delete the temp demo database (+ WAL sidecars) when done.
import { rmSync } from 'node:fs';

// tmpdir — OS temp area (the demo database is throwaway; never touches data/).
import { tmpdir } from 'node:os';

// join — build temp file paths portably.
import { join } from 'node:path';

// createMockPaymentGateway — booking needs a gateway argument (unused pre-pay).
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';

// createSqliteRepository — the file-backed store the race runs against.
import { createSqliteRepository } from '../src/repositories/sqlite.js';

// createBookingService + createEventService — the REAL rules under race.
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';

// RACERS: how many simultaneous buyers to unleash (the brief's 50).
const RACERS = 50;

// dbPath: a unique throwaway database file in the OS temp directory.
const dbPath = join(tmpdir(), `vibegate-oversell-${process.pid}-${Date.now()}.db`);

// cleanupDb(): remove the demo database and its WAL sidecars (best-effort).
function cleanupDb() {
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(`${dbPath}${suffix}`, { force: true }); // force: missing sidecars are fine.
} // End of cleanupDb().

// ORGANIZER: the setup actor in the verified-token shape {id, role} the
// services have required since Build 7 (bare strings are rejected UNAUTHENTICATED).
const ORGANIZER = { id: 'org-demo', role: 'organizer' };

// main(): set up the 1-seat show, race 50 buyers, then audit the database.
async function main() {
  console.log('🎟️  VibeGate — oversell demo: 50 buyers, 1 seat\n'); // Announce the experiment.
  console.log(`  demo database: ${dbPath}\n`); // Where the evidence lives (deleted at the end).
  const repository = createSqliteRepository({ path: dbPath }); // Fresh file DB (schema applied on open).
  const events = createEventService({ repository }); // Setup goes through the real services.
  const bookings = createBookingService({ repository, paymentGateway: createMockPaymentGateway() }); // The racer-facing service (the code under test).
  let tierId; // The contested tier's id (assigned during setup).
  try { // Setup + race; finally closes the repo so the file can be re-read/deleted.
    // --- Setup: one published show, one seat total -------------------------------------
    const draft = await events.createEvent(ORGANIZER, { title: 'Last Seat Show', city: 'Lagos', venue: 'Demo Arena', startsAt: '2027-12-05T17:00:00Z' }); // The show (draft)...
    const tier = await events.addTier(ORGANIZER, draft.id, { name: 'Only Seat', priceCents: 100000, capacity: 1 }); // ...with EXACTLY ONE seat (₦1,000)...
    tierId = tier.id; // Remember the contested tier.
    await events.publishEvent(ORGANIZER, draft.id); // ...open for booking.

    // --- The race: 50 simultaneous single-seat bookings ----------------------------------
    console.log(`  unleashing ${RACERS} simultaneous bookings for 1 seat…`); // The starting gun.
    const outcomes = await Promise.allSettled( // allSettled: collect every result (bookings reject SOLD_OUT — we want counts, not a first-failure abort).
      Array.from({ length: RACERS }, (_, index) => bookings.book({ id: `racer-${index}`, role: 'attendee' }, { tierId, quantity: 1 })), // 50 distinct attendee actors, 1 ticket each, fired together.
    ); // End of race.
    const successes = outcomes.filter((outcome) => outcome.status === 'fulfilled'); // Winners (promises that resolved to a booking).
    const soldOuts = outcomes.filter((outcome) => outcome.status === 'rejected' && outcome.reason?.code === 'SOLD_OUT'); // Correct refusals...
    const otherErrors = outcomes.filter((outcome) => outcome.status === 'rejected' && outcome.reason?.code !== 'SOLD_OUT'); // ...and anything unexpected (must be zero).
    const tierAfter = await repository.findTier(tierId); // The tier counter AFTER the race (via the repo)...
    console.log(`  bookings succeeded : ${successes.length}`); // Winners count.
    console.log(`  rejected SOLD_OUT  : ${soldOuts.length}`); // Correct refusals count.
    console.log(`  other errors       : ${otherErrors.length}`); // Unexpected failures (want 0).
    console.log(`  tier.sold column   : ${tierAfter.sold} (capacity ${tierAfter.capacity})`); // The counter (may LIE pre-fix — see row count next).
  } finally { // Close before re-reading the file cold...
    repository.close(); // ...so the audit below reads committed database state, not service memory.
  } // End of try/finally.

  // --- Audit: count actual booking ROWS in the database file -------------------------------
  const audit = new DatabaseSync(dbPath, { readOnly: true }); // Cold read of the evidence file.
  const row = audit.prepare('SELECT COUNT(*) AS booking_count FROM bookings WHERE tier_id = ?').get(tierId); // Real rows for the contested tier.
  audit.close(); // Release the audit connection before cleanup deletes the file.
  const bookingRows = row.booking_count; // The ground truth the sold column can hide.
  console.log(`  booking ROWS in db : ${bookingRows}`); // Rows are what the door would face: every row is a person arriving.
  cleanupDb(); // Throwaway demo DB removed (incl. WAL sidecars).
  const oversold = bookingRows > 1; // More bookings than the single seat...
  console.log(oversold // ...the verdict, one line, unambiguous either way:
    ? `\n  ✗ OVERSOLD — ${bookingRows} bookings exist for 1 seat. This is the Build 4 race (fixed next in this Build).`
    : '\n  ✓ SAFE — exactly 1 booking for 1 seat; everyone else got SOLD_OUT.');
} // End of main().

await main(); // Run the experiment (top-level await; process exits when handles close).
