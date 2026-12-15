// =============================================================================
// VibeGate · scripts/lib/bulkEvents.js · Build 10 — deterministic bulk catalogue data
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: generate repeatable made-up events/tiers directly on a
// SQLite connection for search/pagination performance checks. It is a local
// development tool only: titles carry a trailing "#n" so bulk rows are easy
// to identify and never confused with the curated seed catalogue.
// =============================================================================

import { newId } from '../../src/domain/ids.js'; // Crypto UUIDs for bulk event/tier primary keys.

let state = 20261210; // Mulberry-style PRNG state (fixed seed: every run generates the same catalogue).
function random() { // Next deterministic pseudo-random value in [0,1).
  state = (state + 0x6d2b79f5) | 0; // Advance the 32-bit generator state.
  let t = Math.imul(state ^ (state >>> 15), 1 | state); // Mix the state (32-bit multiplication).
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; // Second mixing round.
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296; // Normalise the unsigned 32-bit result to [0,1).
} // End of random().

const pick = (list) => list[Math.floor(random() * list.length)]; // Pick one deterministic item from a list.
const between = (min, max) => min + Math.floor(random() * (max - min + 1)); // Deterministic integer in [min,max] inclusive.

const CITIES = { // Nigerian catalogue cities (plus regional neighbours for filter variety) -> venues.
  Lagos: ['Landmark Centre', 'Eko Hotel', 'Muson Centre', 'Terra Kulture', 'Freedom Park'], // Lagos venues.
  Abuja: ['Transcorp Hilton', 'Bolingo Hotel', 'Eagle Square', 'Jabi Lake Park'], // Abuja venues.
  Ibadan: ['University of Ibadan', 'Cultural Centre Mokola', 'Premier Hotel'], // Ibadan venues.
  'Port Harcourt': ['Hotel Presidential', 'Pleasure Park', 'Obi Wali Centre'], // Port Harcourt venues.
  Kano: ['Coronation Hall', 'Sharada Hall'], // Kano venues.
  Enugu: ['Hotel Presidential', 'Michael Okpara Square'], // Enugu venues.
  Accra: ['Accra International Conference Centre', 'Alliance Française'], // Accra venues.
  Nairobi: ['KICC', 'Sarit Centre', 'Uhuru Gardens'], // Nairobi venues.
}; // End of bulk cities/venues.

const KINDS = ['Tech Meetup', 'Design Summit', 'Afrobeats Night', 'Book Fair', 'Food Festival', 'Startup Pitch Night', 'Comedy Show', 'Jazz Evening', 'Film Screening', 'Art Exhibition', 'Football Viewing', 'Career Fair', 'Fashion Week', 'Hackathon', 'Gospel Concert', 'Poetry Slam', 'Yoga Morning', 'Marathon Expo']; // Event-kind fragments.
const THEMES = ['Golden', 'Midnight', 'Harmattan', 'Sunrise', 'Rooftop', 'Open Air', 'Founders', 'Community', 'Future', 'Heritage', 'Neon', 'Savanna', 'Lagoon', 'Unity', 'Summit', 'Rhythm']; // Title prefixes.
const TIER_NAMES = ['General', 'Regular', 'Early Bird', 'VIP', 'Student', 'Table for 4', 'Backstage']; // Tier name pool (shuffled per event).

// addBulkEvents(db, organizerId, count, firstNumber, { baseDate }): insert `count` events + tiers in ONE transaction.
// Returns the number of tiers inserted. Titles end in " #n" (n from firstNumber) for easy identification.
// baseDate anchors the ~18-month date spread (default: today, UTC midnight) —
// relative on purpose, so bulk catalogues never rot into the past the way the
// original fixed Dec-2026 base eventually would; titles/tiers stay deterministic.
export function addBulkEvents(db, organizerId, count, firstNumber = 1, { baseDate = new Date() } = {}) {
  const insertEvent = db.prepare('INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status) VALUES (?, ?, ?, ?, ?, ?, ?)'); // Parameterised event insert (prepared once).
  const insertTier = db.prepare('INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold) VALUES (?, ?, ?, ?, ?, ?)'); // Parameterised tier insert.
  const firstDay = Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth(), baseDate.getUTCDate()); // Bulk catalogue starts at baseDate's UTC midnight (deterministic spread from seeding day).
  let tiers = 0; // Tier counter for the caller's report.
  db.exec('BEGIN'); // One transaction: bulk seeding is all-or-nothing (never a half-written catalogue).
  try { // Guarded body: any failure rolls the whole batch back.
    for (let i = firstNumber; i < firstNumber + count; i += 1) { // Generate each numbered event...
      const city = pick(Object.keys(CITIES)); // Deterministic city choice...
      const startsAt = new Date(firstDay + between(0, 540) * 86_400_000 + between(8, 21) * 3_600_000).toISOString(); // ...start within ~18 months, 08:00–21:00.
      const id = newId(); // Fresh event id...
      const status = random() < 0.92 ? 'published' : 'draft'; // 92% published / 8% draft (filters must hide drafts).
      insertEvent.run(id, organizerId, `${pick(THEMES)} ${pick(KINDS)} #${i}`, city, pick(CITIES[city]), startsAt, status); // Insert the event row.
      const names = [...TIER_NAMES].sort(() => random() - 0.5).slice(0, between(1, 4)); // 1–4 shuffled tier names (deterministic shuffle).
      for (const name of names) { // Add each tier for this event...
        const capacity = pick([20, 50, 100, 200, 500, 1000]); // Realistic capacity pool...
        const sold = random() < 0.1 ? capacity : Math.floor(random() * capacity * 0.8); // ~10% sold out; others partially sold (never over capacity).
        const priceCents = random() < 0.08 ? 0 : between(5, 600) * 10_000; // ~8% free tiers; paid tiers in whole naira*100 cents.
        insertTier.run(newId(), id, name, priceCents, capacity, sold); // Insert the tier row (CHECK sold<=capacity holds by construction).
        tiers += 1; // Count it for the report.
      } // End of tier loop.
    } // End of event loop.
    db.exec('COMMIT'); // Batch accepted atomically.
  } catch (error) { // Any insert/constraint failure...
    db.exec('ROLLBACK'); // ...discard the entire batch...
    throw error; // ...and surface the original failure to the CLI.
  } // End of transaction guard.
  return tiers; // Tier count for reporting.
} // End of addBulkEvents().

// countBulkEvents(db): how many bulk-titled events exist (titles ending " #n").
export function countBulkEvents(db) {
  return db.prepare("SELECT COUNT(*) AS n FROM events WHERE title LIKE '% #%'").get().n; // Count identifiable bulk rows directly in SQL.
} // End of countBulkEvents().
