// =============================================================================
// VibeGate · scripts/seed.js · Build 5 — fill the SQLite database once
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// RUN: npm run seed   (writes to DATABASE_PATH, default data/ticketing.db)
// It seeds through the REAL eventService (same rules as the API: draft ->
// tiers -> publish), and is idempotent: a non-empty database is left alone
// (delete data/ to start over), so running it twice never duplicates shows.
// =============================================================================

// DATABASE_PATH — where the persistent SQLite file lives (config.js).
import { DATABASE_PATH } from '../src/config.js';

// createSqliteRepository — the file-backed store being seeded.
import { createSqliteRepository } from '../src/repositories/sqlite.js';

// createEventService — the real rules (validation/ownership-free seeding actor).
import { createEventService } from '../src/services/eventService.js';

// ORGANIZER: the seeding actor (verified-token shape {id, role} the services
// now require; the repo ensures a bare users row for the id via ensureUser).
const ORGANIZER = { id: 'org-seed', role: 'organizer' };

// DAY_MS: one day in milliseconds for the relative-date arithmetic below.
const DAY_MS = 24 * 60 * 60 * 1000;

// futureIso(nowDate, daysAhead, hourUtc): an ISO timestamp `daysAhead` days
// after seeding day at a fixed UTC hour. Dates are RELATIVE on purpose: the
// original hard-coded Dec-2026 fixtures silently became PAST events once
// that month passed (refunds then refuse with EVENT_STARTED and the demo
// catalogue looks stale), whereas relative dates can never rot.
function futureIso(nowDate, daysAhead, hourUtc) {
  const when = new Date(nowDate.getTime() + daysAhead * DAY_MS); // Shift the seeding instant forward by whole days...
  when.setUTCHours(hourUtc, 0, 0, 0); // ...then pin the clock time so each show keeps its natural start hour.
  return when.toISOString(); // Canonical ISO (the form requireDate stores).
} // End of futureIso().

// buildShows(nowDate): the seed catalogue — title/city/venue/start plus tiers
// (whole cents). Three published shows covering free/standard/multi-tier
// pricing for demos, all starting in the future relative to seeding day.
function buildShows(nowDate) {
  return [
    { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Landmark Centre', startsAt: futureIso(nowDate, 21, 17), tiers: [
      { name: 'General', priceCents: 500000, capacity: 100 }, // ₦5,000 standard.
      { name: 'VIP', priceCents: 1500000, capacity: 20 }, // ₦15,000 premium.
    ] },
    { title: 'Abuja Jazz Night', city: 'Abuja', venue: 'Continental Hall', startsAt: futureIso(nowDate, 28, 19), tiers: [
      { name: 'General', priceCents: 250000, capacity: 50 }, // ₦2,500 standard.
    ] },
    { title: 'Lagos Food Fair', city: 'Lagos', venue: 'Lekki Market Square', startsAt: futureIso(nowDate, 14, 9), tiers: [
      { name: 'Entry', priceCents: 0, capacity: 500 }, // Free entry (0 is a real price).
    ] },
  ]; // End of the seed catalogue.
} // End of buildShows().

// main(): seed unless already seeded; always close the repository.
async function main() {
  const repository = createSqliteRepository({ path: DATABASE_PATH }); // The persistent file store (created + schema-applied on open).
  try { // Guarantee close() below, whatever happens while seeding.
    const existing = await repository.listEvents(); // What is already in the database?
    if (existing.length > 0) { // Already seeded (or real data exists) — do not touch it.
      console.log(`Database already has ${existing.length} event(s) at ${DATABASE_PATH} — nothing seeded (delete data/ to start over).`); // Explain the no-op instead of silently duplicating.
      return; // Idempotent exit (finally still closes the repo).
    } // End of already-seeded guard.
    const events = createEventService({ repository }); // Real service rules drive the seed (no back-door inserts of half-valid data).
    const shows = buildShows(new Date()); // The catalogue for THIS seeding day (future-dated by construction).
    for (const show of shows) { // Seed each show in catalogue order...
      const { tiers, ...eventInput } = show; // Split tiers from event fields (service calls take them separately).
      const created = await events.createEvent(ORGANIZER, eventInput); // Draft via the service (validated).
      for (const tier of tiers) await events.addTier(ORGANIZER, created.id, tier); // Each tier via the service (validated, sold=0).
      const published = await events.publishEvent(ORGANIZER, created.id); // Go public (all seed shows have tiers, so this passes).
      console.log(`  seeded: ${published.title} (${published.city}) — ${published.tierCount} tier(s), from ${published.minPriceCents === 0 ? 'Free' : `₦${published.minPriceCents / 100}`}, id ${published.id}`); // One confirmation line per show (cheapest price, humanised).
    } // End of catalogue loop.
    console.log(`Seeded ${shows.length} published event(s) into ${DATABASE_PATH}. Start the API with: npm start`); // Done + next step for the student.
  } finally { // Always release the database file...
    repository.close(); // ...close() (flushes WAL, frees the file for the server process).
  } // End of try/finally.
} // End of main().

await main(); // Top-level await: run the seed, then let the process exit (no lingering handles after close).
