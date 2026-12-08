// =============================================================================
// VibeGate · scripts/demo-build2.js · Build 2 showcase — RENDER & TEST THIS
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// HOW TO RUN (from the project root):  npm run demo:build2
// WHAT YOU ARE LOOKING AT: the Build 2 milestone rendered in the terminal —
// publish controls (S04), the public list hiding drafts, and search /
// filter / sort (S05) over real domain data. There is no website yet (that
// is Build 6); this script is Build 2's screen. Try editing the criteria in
// section 3 (e.g. another city, a different maxPriceCents) and re-running —
// every line below is the same code the tests exercise (npm test).
// =============================================================================

// DomainError — so expected refusals (INVALID_STATE...) print as story beats.
import { DomainError } from '../src/domain/errors.js';

// The inventory rules this showcase drives.
import {
  addTier, // fixture tiers (prices/capacities drive every search result)
  bookTickets, // sell out one tier (for the onlyAvailable beat)
  createEvent, // fixture events (drafts first)
  createStore, // a fresh world per run
  listEventSummaries, // the public list (published only by default)
  publishEvent, // S04: draft → published
  unpublishEvent, // S04: published → draft
} from '../src/domain/inventory.js';

// The pure search functions (S05) — filter, sort, and filter-then-sort.
import { filterEvents, searchEvents, sortEvents } from '../src/domain/eventSearch.js';

// naira(cents): whole cents -> "₦5,000" (or "Free" at 0, "—" for no price).
function naira(cents) {
  if (cents === null || cents === undefined) return '—'; // Tierless: no price exists to show (null is "no tiers", not free).
  if (cents === 0) return 'Free'; // A genuinely free tier reads better than ₦0.
  return `₦${(cents / 100).toLocaleString('en-NG')}`; // Whole kobo → naira for display only; storage stays whole cents.
} // End of naira().

// whenText(iso): "2026-12-05T17:00:00.000Z" -> "5 Dec 2026, 17:00" (UTC parts).
function whenText(iso) {
  const date = new Date(iso); // Parse the stored ISO instant.
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; // Short month names for display.
  const day = date.getUTCDate(); // Day-of-month in UTC (matches the Z in our ISO strings).
  const month = months[date.getUTCMonth()]; // Month name via the lookup table.
  const hours = String(date.getUTCHours()).padStart(2, '0'); // 24h hour, zero-padded ("09", not "9").
  const minutes = String(date.getUTCMinutes()).padStart(2, '0'); // Minutes, zero-padded likewise.
  return `${day} ${month} ${date.getUTCFullYear()}, ${hours}:${minutes}`; // One human line, e.g. "5 Dec 2026, 17:00".
} // End of whenText().

// showEvent(event): print ONE summary as a single scannable line.
function showEvent(event) {
  console.log(`  • ${event.title} — ${event.city} · ${whenText(event.startsAt)} · from ${naira(event.minPriceCents)} · ${event.seatsLeft} seat(s) left`); // Title, city, when, cheapest price, availability — the five things an attendee scans for.
} // End of showEvent().

// showList(title, list): print a titled block of summaries (or "(none)").
function showList(title, list) {
  console.log(`\n${title}`); // Blank line + the section/result heading.
  if (list.length === 0) { // Nothing matched...
    console.log('  (none)'); // ...say so plainly instead of printing an empty block.
    return; // Done — no per-event lines to print.
  } // End of empty case.
  for (const event of list) showEvent(event); // One line per event, in list order.
} // End of showList().

// heading(text): a section banner with a matching underline.
function heading(text) {
  console.log(`\n${text}`); // Blank line first (breathing room), then the title.
  console.log('─'.repeat(text.length)); // Underline exactly as wide as the title.
} // End of heading().

// showError(err): print an expected domain refusal as "[CODE] message".
function showError(err) {
  if (err instanceof DomainError) { // Expected business refusal (INVALID_STATE...) → story beat.
    console.log(`  ✗ refused [${err.code}] ${err.message}`); // Code + message, no stack trace for expected failures.
  } else { // Anything else is a bug in our code...
    throw err; // ...crash loudly rather than dressing it up as a beat.
  } // End of branch.
} // End of showError().

// --- Opening banner --------------------------------------------------------------
console.log('🎟️  VibeGate — Build 2 showcase: publish, search, filter, sort');
console.log('Run it any time with: npm run demo:build2   (edit section 3 and re-run!)');

// --- Fixture: a small, deliberate world -------------------------------------------
const store = createStore(); // A fresh world per run — reproducible output.

// makeShow(...): fixture factory — create an event, add its tiers, publish it
// (unless told not to). Returns the event so beats can reference it.
function makeShow(title, city, venue, startsAt, tiers, { publish = true } = {}) {
  const event = createEvent(store, { title, city, venue, startsAt, organizerId: 'org-demo' }); // The draft...
  for (const tier of tiers) addTier(store, event.id, tier); // ...plus each of its tiers...
  if (publish) publishEvent(store, event.id); // ...public unless this show is meant to stay a draft...
  return event; // ...handed back for the beats that need its id.
} // End of makeShow().

makeShow('Lagos Tech Meetup', 'Lagos', 'Landmark Centre', '2026-12-05T17:00:00Z', [{ name: 'General', priceCents: 500000, capacity: 100 }]); // ₦5,000, 100 seats.
makeShow('Abuja Jazz Night', 'Abuja', 'Continental Hall', '2026-12-06T19:00:00Z', [ // Two tiers — cheapest (₦2,500) drives price results.
  { name: 'General', priceCents: 250000, capacity: 50 }, // ₦2,500 × 50.
  { name: 'VIP', priceCents: 750000, capacity: 10 }, // ₦7,500 × 10.
]); // End of Jazz fixture.
makeShow('Lagos Food Fair', 'Lagos', 'Lekki Market Square', '2026-12-05T09:00:00Z', [{ name: 'Entry', priceCents: 0, capacity: 500 }]); // Free × 500.
const readers = makeShow('Ibadan Book Reading', 'Ibadan', 'Ibadan City Library', '2026-12-05T17:00:00Z', [{ name: 'General', priceCents: 100000, capacity: 2 }]); // ₦1,000 × 2 — about to sell out.
makeShow('Secret Draft Show', 'Lagos', 'Hidden Warehouse', '2026-12-01T10:00:00Z', [{ name: 'General', priceCents: 100, capacity: 5 }], { publish: false }); // Draft — must stay invisible below.
const emptyShow = createEvent(store, { title: 'Empty Shopfront', city: 'Enugu', venue: 'TBD', startsAt: '2026-12-20T18:00:00Z', organizerId: 'org-demo' }); // Tierless draft — the INVALID_STATE beat (deliberately NO addTier call).
const ibadanTierIds = readers.tierIds; // Ibadan's tier id(s), to sell the tier out next.
bookTickets(store, ibadanTierIds[0], 'demo-user', 2); // Buy BOTH Ibadan seats → the sold-out event (onlyAvailable beat).

// --- Section 1: publish controls (S04) ----------------------------------------------
heading('1 · Publish controls (S04): empty shows cannot go public');

try { // Publishing the tierless show is EXPECTED to fail...
  publishEvent(store, emptyShow.id); // ...attempt it...
  console.log('  ✗ ERROR: publishing a tierless event should have been refused'); // ...reaching here means the guard is broken — say so.
} catch (err) { // Correctly refused...
  showError(err); // ...prints "[INVALID_STATE] Add at least one ticket tier before publishing".
} // End of try/catch.
console.log(`  Empty Shopfront is still: ${emptyShow.status} (unchanged)`); // Proof the refusal mutated nothing.

const techOnPublic = listEventSummaries(store).some((event) => event.title === 'Lagos Tech Meetup'); // Is Tech on the public list right now?
console.log(`  Lagos Tech Meetup on the public list before unpublish? ${techOnPublic}`); // Baseline: yes (it was published by the fixture).
console.log('  → unpublishing Lagos Tech Meetup…'); // Narrate the toggle...
const techEvent = listEventSummaries(store, { publishedOnly: false }).find((event) => event.title === 'Lagos Tech Meetup'); // Find the event record (drafts included) to act on its id.
unpublishEvent(store, techEvent.id); // Take it off the public list.
showList('Public list AFTER unpublishing Tech (drafts hidden):', listEventSummaries(store)); // The public should now see 3 events, no Tech, no Secret Draft.
publishEvent(store, techEvent.id); // Put it back — the toggle is reversible...
console.log(`  …and republished: status = ${techEvent.status}`); // ...confirmed by its status.

heading('2 · The public list (drafts are never listed)');
const summaries = listEventSummaries(store); // Published-only summaries — THE input to every search below.
showList(`Public events (${summaries.length}):`, summaries); // Insertion order here; ordering for display is section 4's job.
console.log('  (Secret Draft Show and Empty Shopfront are drafts — correctly absent.)'); // Name the absentees so the hiding is visible, not accidental.

// --- Section 3: search & filter (S05) — EDIT THESE AND RE-RUN ------------------------
heading('3 · Search & filter (S05) — edit the criteria in the code and re-run');
showList('q = "JAZZ" (title/venue text, any case):', filterEvents(summaries, { q: 'JAZZ' })); // Text search: only Abuja Jazz Night.
showList('q = "landmark" (matches the VENUE):', filterEvents(summaries, { q: 'landmark' })); // Venue search: Lagos Tech Meetup at Landmark Centre.
showList('city = "lagos" (exact city, any case):', filterEvents(summaries, { city: 'lagos' })); // City filter: the two Lagos events.
showList('from/to = 2026-12-05 only (date-only "to" = whole day):', filterEvents(summaries, { from: '2026-12-05', to: '2026-12-05' })); // All three Dec-5 events, incl. the 17:00 ones.
showList('maxPriceCents = 300000 (₦3,000), sorted by price:', searchEvents(summaries, { maxPriceCents: 300000 }, 'price')); // Cheapest-tier cap + price order: Free, ₦1,000, ₦2,500 (Tech ₦5,000 excluded).
showList('onlyAvailable = true (sold-out hidden):', filterEvents(summaries, { onlyAvailable: true })); // Ibadan Book Reading (0 seats) drops out.

// --- Section 4: sorting ----------------------------------------------------------------
heading('4 · Sorting the same list three ways (stable merge sort, input untouched)');
showList('By date (soonest first; 17:00 tie broken by title):', sortEvents(summaries, 'date')); // Food 09:00 → Ibadan before Lagos Tech (title) → Jazz Dec 6.
showList('By price (cheapest first):', sortEvents(summaries, 'price')); // ₦0 → ₦1,000 → ₦2,500 → ₦5,000.
showList('By availability (most seats left first):', sortEvents(summaries, 'availability')); // 500 → 100 → 60 → 0.

// --- Section 5: immutability proof -------------------------------------------------------
heading('5 · The original list never changes');
const orderBefore = summaries.map((event) => event.title).join(' | '); // Snapshot the input order...
searchEvents(summaries, { city: 'lagos' }, 'price'); // ...run searching + sorting (result discarded on purpose)...
const orderAfter = summaries.map((event) => event.title).join(' | '); // ...then re-snapshot...
console.log(`  Before: ${orderBefore}`); // ...print before...
console.log(`  After : ${orderAfter}`); // ...print after — identical strings prove non-mutation.
console.log(`  Identical? ${orderBefore === orderAfter}`); // Explicit true/false for the reader (and for eyeballing a failure).
console.log('\nBuild 2 showcase complete ✓ — run `npm test` for the full S05/S04 proof, then try editing section 3.');
