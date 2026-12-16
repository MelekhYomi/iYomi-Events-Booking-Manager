// =============================================================================
// VibeGate · scripts/seed-judges.js · Deployment — judge-ready demo accounts
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// RUN: npm run seed:judges   (writes to DATABASE_PATH, default data/ticketing.db)
// This file's job: make a FRESH deployment instantly assessable — four fixed
// public demo accounts (one per role, the attendee role doubled so privacy
// and waitlist scenarios need no second signup), a published sample catalogue
// OWNED BY the judge organizer, and two paid sample bookings so the staff
// door flow has a real QR ticket to verify on first login. Everything goes
// through the REAL auth/event/booking services (same rules as the API), and
// the whole seed is idempotent: re-running creates nothing twice, so it is
// safe to run at every deploy. Dates are computed relative to seeding day —
// hard-coded fixture dates would silently rot into the past.
// WARNING: these credentials are PUBLIC demo credentials for assessment only
// (documented in README.md + docs/deployment.md). Never reuse them anywhere
// real; a production deployment must disable this seed and manage its own users.
// =============================================================================

// randomBytes — per-run fallback signing secrets when the env ones are unset
// (the seed discards the tokens it mints; only the password HASHES persist).
import { randomBytes } from 'node:crypto';

// pathToFileURL — the "am I the main module?" check so tests can import
// seedJudges() without the CLI block firing.
import { pathToFileURL } from 'node:url';

// DATABASE_PATH + AUTH_SECRET + TICKET_SECRET — validated environment config.
import { AUTH_SECRET, DATABASE_PATH, TICKET_SECRET } from '../src/config.js';

// NOTE: the SQLite repository is deliberately NOT statically imported here.
// This module is also imported by the Vercel serverless entry
// (api/[...path].js), whose bundle must never evaluate node:sqlite or read
// schema.sql. The CLI path in main() below dynamically imports it instead
// (only when run directly as `npm run seed:judges`).

// createAuthService — real signup rules (validation + scrypt hashing) for the
// judge accounts; seeded this way, judge logins exercise the same code path
// as a browser signup.
import { createAuthService } from '../src/services/authService.js';

// createEventService — real draft -> tiers -> publish rules for the catalogue.
import { createEventService } from '../src/services/eventService.js';

// createBookingService — real book/pay rules for the paid sample bookings.
import { createBookingService } from '../src/services/bookingService.js';

// createMockPaymentGateway — tok_success pays (the documented demo gateway).
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';

// DAY_MS — one day in milliseconds for the relative-date arithmetic below.
const DAY_MS = 24 * 60 * 60 * 1000;

// JUDGE_ACCOUNTS: the four published demo logins (documented in README.md and
// docs/deployment.md). The attendee role appears twice so a judge can play
// BOTH sides of the privacy/waitlist scenarios without signing up.
export const JUDGE_ACCOUNTS = [
  { name: 'Judge Organizer', email: 'organizer@vibegate.demo', role: 'organizer', password: 'VibeGateOrganizer26!' }, // Publishes events; owns the seeded catalogue.
  { name: 'Judge Attendee', email: 'attendee@vibegate.demo', role: 'attendee', password: 'VibeGateAttendee26!' }, // Books/pays; holds sample booking #1 (Lagos Tech General x2).
  { name: 'Judge Attendee Two', email: 'attendee2@vibegate.demo', role: 'attendee', password: 'VibeGateAttendee26!' }, // Second attendee; holds the single Kano workshop seat (waitlist demo).
  { name: 'Judge Staff', email: 'staff@vibegate.demo', role: 'staff', password: 'VibeGateStaff26!' }, // Door check-in for any event (QR verification).
]; // End of JUDGE_ACCOUNTS.

// futureIso(nowDate, daysAhead, hourUtc): an ISO timestamp `daysAhead` days
// after seeding day at a fixed UTC hour — relative dates can never rot into
// the past the way the Build 5 fixture dates (Dec 2026) eventually did.
function futureIso(nowDate, daysAhead, hourUtc) {
  const when = new Date(nowDate.getTime() + daysAhead * DAY_MS); // Shift the seeding instant forward by whole days...
  when.setUTCHours(hourUtc, 0, 0, 0); // ...then pin the clock time so door/refund demos read naturally.
  return when.toISOString(); // Canonical ISO (the form requireDate stores).
} // End of futureIso().

// judgeCatalogue(nowDate): the seeded shows — title/city/venue/relative start
// plus tiers in whole cents. Keep one small-capacity show (Kano, capacity 1)
// whose only seat is taken by attendee two's paid sample booking: attendee
// one can then join its waitlist immediately, no setup needed.
function judgeCatalogue(nowDate) {
  return [
    { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Landmark Centre', startsAt: futureIso(nowDate, 21, 17), tiers: [ // Sample-booking event #1 (attendee one, General x2).
      { name: 'General', priceCents: 500000, capacity: 100 }, // ₦5,000 standard.
      { name: 'VIP', priceCents: 1500000, capacity: 20 }, // ₦15,000 premium.
    ] },
    { title: 'Abuja Jazz Night', city: 'Abuja', venue: 'Continental Hall', startsAt: futureIso(nowDate, 28, 19), tiers: [
      { name: 'General', priceCents: 250000, capacity: 50 }, // ₦2,500 standard.
    ] },
    { title: 'Lagos Food Fair', city: 'Lagos', venue: 'Lekki Market Square', startsAt: futureIso(nowDate, 14, 9), tiers: [
      { name: 'Entry', priceCents: 0, capacity: 500 }, // Free entry (0 is a real price).
    ] },
    { title: 'Kano Design Workshop', city: 'Kano', venue: 'Design Hub Kano', startsAt: futureIso(nowDate, 35, 10), tiers: [
      { name: 'Workshop Seat', priceCents: 800000, capacity: 1 }, // ONE seat: sold out by the sample booking -> instant waitlist demo.
    ] },
    { title: 'Enugu Creator Summit', city: 'Enugu', venue: 'International Conference Centre', startsAt: futureIso(nowDate, 42, 11), tiers: [
      { name: 'Creator Pass', priceCents: 1000000, capacity: 80 }, // ₦10,000 standard.
      { name: 'Student', priceCents: 300000, capacity: 120 }, // ₦3,000 concession.
    ] },
  ]; // End of the catalogue.
} // End of judgeCatalogue().

// toActor(user): strip a stored/fresh user record to the verified-token actor
// shape {id, role, email} the services require (passwordHash never rides along).
function toActor(user) {
  return { id: user.id, role: user.role, email: user.email }; // Exactly the actor fields (email kept for logging/context).
} // End of toActor().

// seedJudges({repository, authSecret, ticketSecret, paymentGateway, now}):
// ensure the four accounts, the published catalogue, and the two paid sample
// bookings exist — creating only what is missing. Returns {users, events,
// bookings}: public users, the organizer's fresh event summaries, and the two
// sample bookings (public views), for tests and the CLI summary log.
export async function seedJudges({
  repository, // The injected data store (SQLite on the server, memory in tests).
  authSecret = AUTH_SECRET ?? randomBytes(32).toString('hex'), // Signup token signing (tokens discarded; hashes are what persist).
  ticketSecret = TICKET_SECRET ?? randomBytes(32).toString('hex'), // QR signing fallback (live QRs are minted by the server at runtime).
  paymentGateway = createMockPaymentGateway(), // Demo gateway: tok_success pays for the sample bookings.
  now = () => new Date(), // Injectable clock: catalogue dates + booking stamps derive from it.
} = {}) {
  if (!repository) throw new Error('seedJudges requires a repository'); // Fail fast: seeding into nowhere would look successful and be meaningless.
  const nowDate = now(); // The seeding instant (relative dates anchor here).
  const auth = createAuthService({ repository, authSecret }); // Real signup rules (hashing/validation reused, not copied).
  const events = createEventService({ repository }); // Real event rules for the catalogue.
  const bookings = createBookingService({ repository, paymentGateway, now, ticketSecret }); // Real book/pay rules (legacy `now` clock form) for the samples.

  // --- 1. Accounts: find-or-create each judge login by email. ----------------
  const users = []; // Public profiles in JUDGE_ACCOUNTS order (returned to callers).
  const byEmail = new Map(); // email -> actor, for the steps below.
  for (const spec of JUDGE_ACCOUNTS) { // One pass over the four roles...
    const existing = await repository.findUserByEmail(spec.email); // ...already seeded? (idempotent re-runs land here).
    if (existing) { // Yes: reuse the stored account (never reset its password under a judge).
      const actor = toActor(existing); // Strip the hash: only the actor shape travels onward.
      users.push({ id: actor.id, name: existing.name, email: actor.email, role: actor.role }); // Public profile for the summary.
      byEmail.set(spec.email, actor); // Addressable by email below.
      continue; // Next account.
    } // End of existing-account branch.
    const { user } = await auth.signup({ name: spec.name, email: spec.email, password: spec.password, role: spec.role }); // No: create through real S01 rules (scrypt-hashed).
    users.push(user); // Public profile (authService already whitelists fields).
    byEmail.set(spec.email, toActor(user)); // Addressable by email below.
  } // End of accounts loop.
  const organizer = byEmail.get('organizer@vibegate.demo'); // The catalogue owner (judges publish/edit THESE events).
  const attendeeOne = byEmail.get('attendee@vibegate.demo'); // Sample booking #1 holder.
  const attendeeTwo = byEmail.get('attendee2@vibegate.demo'); // Sample booking #2 holder (the single Kano seat).

  // --- 2. Catalogue: publish any show the organizer does not already own. ---
  const ownedByTitle = new Map((await events.listOwnEvents(organizer)).map((event) => [event.title, event])); // Titles are the idempotency key (our own seed data, no renames).
  for (const show of judgeCatalogue(nowDate)) { // Seed in catalogue order...
    if (ownedByTitle.has(show.title)) continue; // ...already published from an earlier run: leave it (and its bookings) untouched.
    const { tiers, ...eventInput } = show; // Split tiers from event fields (service calls take them separately).
    const created = await events.createEvent(organizer, eventInput); // Draft via the service (validated).
    for (const tier of tiers) await events.addTier(organizer, created.id, tier); // Each tier via the service (validated, sold=0).
    const published = await events.publishEvent(organizer, created.id); // Go public (every show has tiers, so this passes).
    ownedByTitle.set(show.title, published); // Remember it for the sample bookings below.
  } // End of catalogue loop.

  // --- 3. Paid sample bookings: one per attendee, only if not already held. -
  // ensurePaidSample(actor, eventTitle, tierName, quantity): book + pay via
  // the real services unless the actor already holds a paid/checked-in booking
  // for that tier (then that booking is returned, untouched).
  async function ensurePaidSample(actor, eventTitle, tierName, quantity) {
    const event = ownedByTitle.get(eventTitle); // The published summary (tiers incl. ids/seatsLeft).
    const tier = event.tiers.find((candidate) => candidate.name === tierName); // The named tier (seed data guarantees it exists).
    const mine = await repository.listBookingsForUser(actor.id); // The actor's bookings (copies; newest first).
    const held = mine.find((booking) => booking.tierId === tier.id && (booking.status === 'paid' || booking.status === 'checked_in')); // Already holds a door-worthy ticket?
    if (held) return held; // Yes: idempotent — return it as-is (the judge may have checked it in meanwhile).
    const pending = await bookings.book(actor, { tierId: tier.id, quantity }); // No: hold the seats through the real booking rules...
    return bookings.pay(actor, pending.reference, { paymentToken: 'tok_success' }); // ...and pay with the demo gateway's success token.
  } // End of ensurePaidSample().
  const sampleBookings = []; // Public booking views (returned to callers).
  sampleBookings.push(await ensurePaidSample(attendeeOne, 'Lagos Tech Meetup', 'General', 2)); // Attendee one: 2x General paid -> My Tickets QR ready for staff.
  sampleBookings.push(await ensurePaidSample(attendeeTwo, 'Kano Design Workshop', 'Workshop Seat', 1)); // Attendee two: the only Kano seat -> tier sold out, waitlist open.

  const freshEvents = await events.listOwnEvents(organizer); // Re-read AFTER bookings so seatsLeft reflects the samples.
  return { users, events: freshEvents, bookings: sampleBookings }; // The whole judge-ready state, summarised.
} // End of seedJudges().

// main(): the CLI path — seed the configured SQLite file and print the judge
// login card (emails only here; the passwords live in the published docs).
// The SQLite repository is dynamically imported HERE (not at module top) so
// importing this file — as the Vercel serverless entry does — never pulls
// node:sqlite or schema.sql into the function bundle.
async function main() {
  const { createSqliteRepository } = await import('../src/repositories/sqlite.js'); // Lazy: sqlite only when actually seeding a file.
  const repository = createSqliteRepository({ path: DATABASE_PATH }); // The persistent store (created + schema-applied on open).
  try { // Guarantee close() below, whatever happens while seeding.
    const { users, events, bookings } = await seedJudges({ repository }); // Env secrets apply when set; fallbacks inside otherwise.
    console.log(`Judge seed complete in ${DATABASE_PATH}:`); // Where the data went (the volume path on Fly).
    for (const user of users) console.log(`  ${user.role.padEnd(9)} ${user.email}`); // One line per login (no passwords in logs).
    console.log(`  ${events.length} published event(s); sample paid bookings: ${bookings.map((booking) => booking.reference).join(', ')}`); // Catalogue + door-ready tickets.
    console.log('  Passwords (public demo credentials — see docs/deployment.md): organizer/attendee/staff per README "Judge accounts".'); // Pointer, not the secrets themselves.
    if (!AUTH_SECRET || !TICKET_SECRET) console.log('  WARNING: AUTH_SECRET/TICKET_SECRET unset — set stable secrets on the host or sessions/QRs reset on restart.'); // The Build 9 honesty warning, repeated where it matters most.
  } finally { // Always release the database file...
    repository.close(); // ...close() (flushes WAL, frees the file for the server process).
  } // End of try/finally.
} // End of main().

// Entry-point guard: run the CLI ONLY when executed directly (`npm run
// seed:judges`), never when tests import seedJudges (the ESM "main module" idiom).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(); // Top-level await: seed, then let the process exit (no lingering handles after close).
} // End of entry-point guard.
