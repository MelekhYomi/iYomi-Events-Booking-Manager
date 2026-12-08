// =============================================================================
// VibeGate · test/eventSearch.test.js · Build 2 — S05 (+ S02/S03 via fixtures)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: one test per S05 acceptance criterion in docs/build-2.md
// (search by text/city, date range, price cap, sorts, validation, and the
// "original list unchanged" promise), driven through the real domain.
// Run: npm test
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// describe/it/before — suite/case structure + a once-per-suite fixture hook.
import { before, describe, it } from 'node:test';
// DomainError — so assertCode can prove refusals carry the right code.
import { DomainError } from '../src/domain/errors.js';
// Inventory: build the fixture world and derive its public summaries.
import {
  addTier, // fixture tiers (price/capacity drive every search expectation)
  bookTickets, // sell out the Ibadan tier (for onlyAvailable)
  createEvent, // fixture events
  createStore, // fresh-world factory
  listEventSummaries, // publishedOnly summaries — the search input
  publishEvent, // make fixture events public (except the secret draft)
} from '../src/domain/inventory.js';
// eventSearch: the three pure functions under test.
import { filterEvents, searchEvents, sortEvents } from '../src/domain/eventSearch.js';
// mergeSort — used ONLY to normalise title sets in assertions (our own sort,
// so this file never needs the built-in sort as an oracle).
import { mergeSort } from '../src/domain/sorting.js';

// assertCode(fn, code): REQUIRE fn to throw DomainError with exactly `code`.
function assertCode(fn, code) {
  assert.throws(fn, (err) => { // assert.throws with a validator callback.
    assert.ok(err instanceof DomainError, `expected DomainError, got ${err}`); // Type first: a TypeError here would be a bug, not a refusal.
    assert.equal(err.code, code); // Then the exact machine-readable code.
    return true; // Both checks passed → expected refusal.
  }); // End of assert.throws.
} // End of assertCode().

// titlesOf(list): project summaries to titles for compact order assertions.
function titlesOf(list) {
  return list.map((event) => event.title); // Titles in list order.
} // End of titlesOf().

// titleSetOf(list): titles ORDER-INSENSITIVELY (via our mergeSort) — for
// criteria that promise membership, not order (filter's contract).
function titleSetOf(list) {
  return mergeSort(titlesOf(list)); // Default string order: a canonical set representation.
} // End of titleSetOf().

// Suite state: the published summaries, built once by `before`.
let summaries; // The fixture summaries (published only) — assigned in before().

// Build the fixture world once: five events, four published, one secret draft,
// one sold-out tier. Every expectation below is computed by hand from this table:
//   Lagos Tech Meetup   Lagos   Landmark Centre        Dec 5 17:00  ₦5,000 ×100
//   Abuja Jazz Night    Abuja   Continental Hall       Dec 6 19:00  ₦2,500 ×50, VIP ₦7,500 ×10
//   Lagos Food Fair     Lagos   Lekki Market Square    Dec 5 09:00  ₦0 ×500
//   Ibadan Book Reading Ibadan  Ibadan City Library    Dec 5 17:00  ₦1,000 ×2 (SOLD OUT by booking)
//   Secret Draft Show   Lagos   Hidden Warehouse       Dec 1 10:00  ₦1 ×5 (never published)
before(() => {
  const store = createStore(); // Fresh world for the whole suite.
  const make = (title, city, venue, startsAt, tiers, { publish = true } = {}) => { // Fixture factory: create + tier + (usually) publish.
    const event = createEvent(store, { title, city, venue, startsAt, organizerId: 'org-fixture' }); // The draft event...
    const created = tiers.map((tier) => addTier(store, event.id, tier)); // ...with its tiers added...
    if (publish) publishEvent(store, event.id); // ...published unless the caller opts out (the secret draft).
    return { event, created }; // Hand back both, so callers can book against a tier id.
  }; // End of factory.
  make('Lagos Tech Meetup', 'Lagos', 'Landmark Centre', '2026-12-05T17:00:00Z', [{ name: 'General', priceCents: 500000, capacity: 100 }]); // ₦5,000, 100 seats.
  make('Abuja Jazz Night', 'Abuja', 'Continental Hall', '2026-12-06T19:00:00Z', [ // Two tiers: cheapest (₦2,500) must drive price behaviour.
    { name: 'General', priceCents: 250000, capacity: 50 }, // ₦2,500 × 50.
    { name: 'VIP', priceCents: 750000, capacity: 10 }, // ₦7,500 × 10.
  ]); // End of Jazz fixture.
  make('Lagos Food Fair', 'Lagos', 'Lekki Market Square', '2026-12-05T09:00:00Z', [{ name: 'Entry', priceCents: 0, capacity: 500 }]); // FREE entry — price 0 is a real price, distinct from null.
  const soldOut = make('Ibadan Book Reading', 'Ibadan', 'Ibadan City Library', '2026-12-05T17:00:00Z', [{ name: 'General', priceCents: 100000, capacity: 2 }]); // Same instant as Tech Meetup (the date-tie case), ₦1,000 × 2.
  bookTickets(store, soldOut.created[0].id, 'fixture-user', 2); // Buy BOTH seats → Ibadan is the sold-out event (onlyAvailable case).
  make('Secret Draft Show', 'Lagos', 'Hidden Warehouse', '2026-12-01T10:00:00Z', [{ name: 'General', priceCents: 100, capacity: 5 }], { publish: false }); // Draft: must never appear in summaries below.
  summaries = listEventSummaries(store); // The public list (publishedOnly default) — the input every case searches.
}); // End of before().

// Suite: S05 search/filter/sort + the summary derivations they rely on.
describe('event search (S05)', () => {
  // Supporting: drafts are hidden from the public list the search runs on.
  it('hides drafts from the public list', () => {
    assert.equal(summaries.length, 4); // Four published events (Tech, Jazz, Food, Ibadan).
    assert.ok(!titlesOf(summaries).includes('Secret Draft Show')); // The draft is absent, however we slice it.
  }); // End of case.

  // Supporting: summaries fold tiers into cheapest-price and total-seats correctly.
  it('summarises cheapest price and total seats across tiers', () => {
    const jazz = summaries.find((event) => event.title === 'Abuja Jazz Night'); // The two-tier event.
    assert.equal(jazz.minPriceCents, 250000); // Cheapest tier (General ₦2,500), NOT the VIP price and not an average.
    assert.equal(jazz.seatsLeft, 60); // 50 + 10 across tiers.
    assert.equal(jazz.tierCount, 2); // Both tiers counted.
    const food = summaries.find((event) => event.title === 'Lagos Food Fair'); // The free event.
    assert.equal(food.minPriceCents, 0); // Free is 0 — a real price (distinct from tierless null, tested below).
  }); // End of case.

  // S05 criterion: text search is case-insensitive over title (JAZZ → Abuja Jazz Night only).
  it('searches title/venue text ignoring case', () => {
    assert.deepEqual(titlesOf(filterEvents(summaries, { q: 'JAZZ' })), ['Abuja Jazz Night']); // Uppercase needle, mixed-case title: only Jazz matches.
    assert.deepEqual(titlesOf(filterEvents(summaries, { q: 'landmark' })), ['Lagos Tech Meetup']); // Venue match: "Landmark Centre" contains "landmark" (lowercased).
  }); // End of case.

  // S05 criterion: city filter is exact but case-insensitive (lagos → Lagos only).
  it('filters by city ignoring case, exactly', () => {
    assert.deepEqual(titleSetOf(filterEvents(summaries, { city: 'lagos' })), ['Lagos Food Fair', 'Lagos Tech Meetup']); // Both Lagos events, whatever the needle's case.
    assert.deepEqual(filterEvents(summaries, { city: 'lag' }), []); // Exact means exact: a substring is NOT a city match.
  }); // End of case.

  // S05 criterion: max price compares the CHEAPEST tier; combined with price sort, cheapest first.
  it('filters by maximum cheapest price and sorts cheapest first', () => {
    const result = searchEvents(summaries, { maxPriceCents: 300000 }, 'price'); // Cap ₦3,000: Food ₦0, Ibadan ₦1,000, Jazz ₦2,500 qualify; Tech ₦5,000 does not.
    assert.deepEqual(titlesOf(result), ['Lagos Food Fair', 'Ibadan Book Reading', 'Abuja Jazz Night']); // Qualifying events, cheapest first — exact order asserted.
    assert.deepEqual(titlesOf(searchEvents(summaries, { maxPriceCents: 0 }, 'price')), ['Lagos Food Fair']); // Cap 0 = free only (boundary: <=, not <).
  }); // End of case.

  // S05 criterion: a date-only `to` includes that WHOLE day (5pm event on the 5th is in).
  it('includes the whole day for a date-only "to" bound', () => {
    const onThe5th = filterEvents(summaries, { from: '2026-12-05', to: '2026-12-05' }); // The single day of Dec 5.
    assert.deepEqual(titleSetOf(onThe5th), ['Ibadan Book Reading', 'Lagos Food Fair', 'Lagos Tech Meetup']); // All three Dec-5 events — including both 17:00 ones (the criterion's point).
    const upTo5th = filterEvents(summaries, { to: '2026-12-05' }); // Upper bound alone: everything up to end of Dec 5.
    assert.ok(titlesOf(upTo5th).includes('Lagos Tech Meetup')); // The 17:00 event on the 5th is included (not cut off at midnight-start).
  }); // End of case.

  // Supporting: `from` is inclusive — an event starting exactly at the bound is kept.
  it('treats the "from" bound as inclusive', () => {
    const at17 = filterEvents(summaries, { from: '2026-12-05T17:00:00Z' }); // Bound = the exact start instant of Tech/Ibadan.
    assert.deepEqual(titleSetOf(at17), ['Abuja Jazz Night', 'Ibadan Book Reading', 'Lagos Tech Meetup']); // Both 17:00 events kept (== bound), Food (09:00) excluded, Jazz (Dec 6) kept.
  }); // End of case.

  // Supporting: onlyAvailable hides the sold-out event.
  it('can hide sold-out events with onlyAvailable', () => {
    const available = filterEvents(summaries, { onlyAvailable: true }); // Drop anything with no seats left.
    assert.ok(!titlesOf(available).includes('Ibadan Book Reading')); // Sold-out Ibadan is gone...
    assert.equal(available.length, 3); // ...leaving the three events that still have seats.
  }); // End of case.

  // S05 criterion: bad date / fractional price / unknown sort → VALIDATION (plus the prototype trap).
  it('rejects bad dates, bad prices and unknown sort keys with VALIDATION', () => {
    assertCode(() => filterEvents(summaries, { from: 'yesterday-ish' }), 'VALIDATION'); // Unparseable lower bound.
    assertCode(() => filterEvents(summaries, { to: '2026-02-30' }), 'VALIDATION'); // Fictional calendar date (Feb has no 30th) — parser roll-over caught.
    assertCode(() => filterEvents(summaries, { maxPriceCents: 10.5 }), 'VALIDATION'); // Fractional cents.
    assertCode(() => filterEvents(summaries, { maxPriceCents: -5 }), 'VALIDATION'); // Negative cap.
    assertCode(() => sortEvents(summaries, 'cheapest'), 'VALIDATION'); // Unknown sort key.
    assertCode(() => sortEvents(summaries, 'constructor'), 'VALIDATION'); // Prototype-chain trap: 'constructor' must NOT pass as a sorter.
  }); // End of case.

  // S05 criterion: searching/filtering/sorting NEVER changes the original list.
  it('never changes the original list', () => {
    const beforeIds = summaries.map((event) => event.id); // Snapshot the input order (ids) before...
    const result = searchEvents(summaries, { city: 'lagos' }, 'price'); // ...run a full search+sort...
    assert.deepEqual(summaries.map((event) => event.id), beforeIds); // ...input order untouched...
    assert.notEqual(result, summaries); // ...and the result is a NEW array, not the input handed back.
    filterEvents(summaries, { q: 'jazz' }); // Filtering alone...
    assert.deepEqual(summaries.map((event) => event.id), beforeIds); // ...also leaves the input untouched.
  }); // End of case.

  // Edge: every operation on an empty list returns an empty list (no crashes).
  it('handles an empty list', () => {
    assert.deepEqual(filterEvents([], { q: 'x', city: 'Lagos' }), []); // Filter of nothing is nothing.
    assert.deepEqual(sortEvents([], 'price'), []); // Sort of nothing is nothing.
    assert.deepEqual(searchEvents([], {}, 'availability'), []); // Search of nothing is nothing.
  }); // End of case.

  // Suite: the three named orderings, each asserted as an exact title sequence.
  describe('sorting', () => {
    // S05 criterion: date sort — earliest first; same-instant events stay in TITLE order.
    it('sorts by date, breaking same-instant ties by title', () => {
      // Dec 5 09:00 Food → Dec 5 17:00 tie (Ibadan vs Lagos Tech: 'I' < 'L', so Ibadan first) → Dec 6 Jazz.
      assert.deepEqual(titlesOf(sortEvents(summaries)), ['Lagos Food Fair', 'Ibadan Book Reading', 'Lagos Tech Meetup', 'Abuja Jazz Night']); // Default sortBy is 'date'.
    }); // End of case.

    // Price sort: cheapest first, free (0) ahead of any paid tier.
    it('sorts by price, cheapest first', () => {
      assert.deepEqual(titlesOf(sortEvents(summaries, 'price')), ['Lagos Food Fair', 'Ibadan Book Reading', 'Abuja Jazz Night', 'Lagos Tech Meetup']); // ₦0 < ₦1,000 < ₦2,500 < ₦5,000.
    }); // End of case.

    // Availability sort: most seats left first, sold-out last.
    it('sorts by availability, most seats first', () => {
      assert.deepEqual(titlesOf(sortEvents(summaries, 'availability')), ['Lagos Food Fair', 'Lagos Tech Meetup', 'Abuja Jazz Night', 'Ibadan Book Reading']); // 500, 100, 60, 0 seats left.
    }); // End of case.
  }); // End of sorting suite.

  // Hand-built summaries: the tierless/no-price corner the store fixture cannot publish into existence.
  describe('tierless summaries (minPriceCents null)', () => {
    const ghost = { // A summary for an event with NO tiers — price is null, seats 0.
      id: 'ghost-1', title: 'Ghost No Tiers', city: 'Lagos', venue: 'Nowhere Hall',
      startsAt: '2026-12-01T10:00:00Z', status: 'published', organizerId: 'org-fixture',
      tierCount: 0, minPriceCents: null, seatsLeft: 0, tiers: [],
    }; // End of ghost summary.
    const mixed = [...summaries, ghost]; // The real fixture PLUS the tierless ghost (new array; fixture untouched).

    // S05 criterion: under a price cap, tierless events are LEFT OUT (null is not ≤ any cap).
    it('excludes tierless events from price filters', () => {
      const capped = filterEvents(mixed, { maxPriceCents: 999999999 }); // An effectively unlimited cap...
      assert.ok(!titlesOf(capped).includes('Ghost No Tiers')); // ...still excludes the tierless event (no bookable price).
      assert.ok(titlesOf(filterEvents(mixed, {})).includes('Ghost No Tiers')); // Without a price cap it is present (only price filtering excludes it).
    }); // End of case.

    // Price sort: no-price events go LAST (Infinity), never first as if free.
    it('sorts tierless events last by price', () => {
      const byPrice = sortEvents(mixed, 'price'); // Price order over fixture + ghost.
      assert.equal(byPrice[byPrice.length - 1].title, 'Ghost No Tiers'); // Ghost is the final element.
    }); // End of case.
  }); // End of tierless suite.

  // Composition: searchEvents = filter THEN sort (the S05 one-call promise).
  it('searchEvents filters then sorts', () => {
    const result = searchEvents(summaries, { city: 'Lagos' }, 'price'); // Lagos only, cheapest first: Food (₦0) before Tech (₦5,000).
    assert.deepEqual(titlesOf(result), ['Lagos Food Fair', 'Lagos Tech Meetup']); // Filter narrowed to Lagos; price ordered the survivors.
  }); // End of case.
}); // End of S05 suite.
