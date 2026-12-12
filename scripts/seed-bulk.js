// =============================================================================
// VibeGate · scripts/seed-bulk.js · Build 10 — bulk catalogue for search/pagination checks
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// RUN: npm run seed:bulk            (default 2,000 events)
//      npm run seed:bulk -- 50000  (any whole count from 1 to 1,000,000)
// Deterministic: the same count generates the same catalogue every run.
// Bulk titles end in " #n" so they are easy to spot and filter. This writes
// ONLY to the configured local SQLite database (DATABASE_PATH).
// =============================================================================

import { DATABASE_PATH } from '../src/config.js'; // Configured SQLite file (local dev data only).
import { openDatabase } from '../src/db/connection.js'; // Schema-applied connection factory.
import { createSqliteRepository } from '../src/repositories/sqlite.js'; // Repository wrapper (organizer lookup + close lifecycle).
import { createAuthService } from '../src/services/authService.js'; // Real signup path for creating the bulk organizer when missing.
import { addBulkEvents, countBulkEvents } from './lib/bulkEvents.js'; // Deterministic bulk generator + bulk counter.

const COUNT = Number(process.argv[2] ?? 2000); // Requested bulk count (CLI arg or the 2,000 default).
if (!Number.isInteger(COUNT) || COUNT < 1 || COUNT > 1_000_000) { // Guard rails: whole counts only, capped at one million rows per run.
  console.error('Give a whole number of events between 1 and 1,000,000, for example: npm run seed:bulk -- 5000'); // Operator guidance on stderr...
  process.exit(1); // ...with a failing exit code (scripts/CI can rely on it).
} // End of count validation.

const db = openDatabase(DATABASE_PATH); // Open + migrate the configured local database.
const repository = createSqliteRepository({ db }); // Repository over the same connection (organizer lookup/close).
try { // Guarantee repository.close() in finally below.
  const auth = createAuthService({ repository, authSecret: 'seed-script-not-used-for-tokens' }); // Signup-only helper (its tokens are discarded; real logins use the server secret).
  const organizer = (await repository.findUserByEmail('organizer@demo.test')) // Reuse the bulk organizer when already present...
    ?? (await auth.signup({ name: 'Demo Organizer', email: 'organizer@demo.test', password: 'demo-password-1', role: 'organizer' })).user; // ...otherwise create it through real signup validation/hashing (local dev credential, documented in CLI output below).

  const firstNumber = countBulkEvents(db) + 1; // Continue numbering after existing bulk rows (repeated runs append rather than collide on titles).
  const startedAt = performance.now(); // Wall-clock start for the throughput report.
  const tiers = addBulkEvents(db, organizer.id, COUNT, firstNumber); // Transactional deterministic insert...
  const ms = performance.now() - startedAt; // Elapsed insertion time...
  const total = db.prepare("SELECT COUNT(*) AS n FROM events WHERE status = 'published'").get().n; // Published total after seeding (direct SQL count).
  console.log(`Added ${COUNT} events and ${tiers} ticket tiers in ${ms.toFixed(0)} ms.`); // Throughput report...
  console.log(`The database now has ${total} published events: ${DATABASE_PATH}`); // ...and absolute published total...
  console.log('Bulk organizer: organizer@demo.test / demo-password-1 (local development only)'); // Honest local-only credential disclosure (never use in deployment).
} finally { // Always release the connection...
  repository.close(); // ...including on validation/insert failures (finally-flushes WAL).
} // End of try/finally.
