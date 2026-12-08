// =============================================================================
// VibeGate · src/domain/eventSearch.js · Build 2 — S05
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see errors.js header).
//
// This file's job: PURE search functions over event summaries.
//   summarizeEvent(event, tiers)          -> one list-ready summary object
//   filterEvents(summaries, criteria)     -> NEW filtered array
//   sortEvents(summaries, sortBy)         -> NEW merge-sorted array
//   searchEvents(summaries, criteria, sortBy) -> filter, then sort
//
// "Pure" = same input, same output, nothing outside changes: no store, no
// I/O, inputs never mutated. That is what makes these functions trivial to
// test now and safe to reuse verbatim behind the Build 4 API and Build 6 UI.
// A SUMMARY is the list-shaped view of an event: the event's own fields plus
// numbers derived from its tiers (cheapest price, total seats left).
// =============================================================================

// DomainError — bad search input is VALIDATION, like every other input rule.
import { DomainError } from './errors.js';

// mergeSort — our own stable sort (sorting.js). The built-in sort is never
// used here, so ordering behaviour (including stability) is ours to reason about.
import { mergeSort } from './sorting.js';

// summarizeEvent(event, tiers): build one summary from an event record and
// its tier records. This is the ONLY place tier numbers are folded into
// list shape, so displayed price/seats can never drift out of sync.
// `tiers` items look like { id, eventId, name, priceCents, capacity, sold }.
export function summarizeEvent(event, tiers) {
  return { // The summary object — a fresh literal; the event/tiers are read, never mutated.
    id: event.id, // Event id — the stable identity every tie-break and link uses.
    title: event.title, // Display title (also a search and tie-break key).
    city: event.city, // City (exact-match filter key, case-insensitive).
    venue: event.venue, // Venue (text-search key alongside title).
    startsAt: event.startsAt, // Start instant as ISO text (date filters/sorts read this).
    status: event.status, // 'draft' | 'published' — summaries of drafts are only built when explicitly asked for.
    organizerId: event.organizerId, // Owner id — carried so later layers (Build 4/7) can do ownership checks without a re-fetch.
    tierCount: tiers.length, // How many tiers the event offers (0 = unsellable draft).
    minPriceCents: tiers.length // Cheapest tier price in whole cents — the number price filters/sorts compare...
      ? Math.min(...tiers.map((tier) => tier.priceCents)) // ...computed best-first across tiers (null below when there are none, so "no price" is distinguishable from "free").
      : null, // No tiers → null ("no price"), NOT 0 — 0 means a genuinely free tier, and price filters treat them differently.
    seatsLeft: tiers.reduce((total, tier) => total + (tier.capacity - tier.sold), 0), // Total seats available across all tiers (sum of per-tier remainders; 0 when sold out or tierless).
    tiers: tiers.map((tier) => ({ // Per-tier detail for display (and Build 4's event view), copied — never the live records.
      id: tier.id, // Tier id — the booking target (bookTickets takes tierId).
      name: tier.name, // Tier display name ("General", "VIP"...).
      priceCents: tier.priceCents, // Whole-cent price of this tier.
      capacity: tier.capacity, // Total seats this tier offers.
      sold: tier.sold, // Seats already sold in this tier.
      seatsLeft: tier.capacity - tier.sold, // Seats still bookable in THIS tier (drives the sold-out marking later).
    })), // End of per-tier copies.
  }; // End of the summary object.
} // End of summarizeEvent().

// parseSearchDate(value, field, { endOfDay }): parse a filter bound to epoch ms.
// `from`/`to` arrive as ISO strings (query params) or Dates. A DATE-ONLY
// bound ("2026-12-05") used as `to` must include the WHOLE day — nobody
// means "up to midnight at the START of the 5th" when they filter to the 5th
// (S05 criterion: a 5pm event on 5 Dec is included when filtering to 2026-12-05).
function parseSearchDate(value, field, { endOfDay = false } = {}) { // endOfDay=true only for the upper bound.
  if (typeof value !== 'string' && !(value instanceof Date)) { // Bounds must be date-like: strings (normal) or Dates (tests/scripts).
    throw new DomainError('VALIDATION', `${field} must be a valid date`, { field, value }); // Everything else (numbers, objects...) → VALIDATION.
  } // End of type guard.
  const time = new Date(value).getTime(); // Epoch milliseconds (UTC-based for ISO strings — consistent for comparisons below).
  if (Number.isNaN(time)) { // Unparseable ("yesterday-ish", "2026-13-40") → Invalid Date → NaN time.
    throw new DomainError('VALIDATION', `${field} must be a valid date`, { field, value }); // Bad dates are VALIDATION, never silently ignored filters.
  } // End of validity check.
  const isDateOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value); // "YYYY-MM-DD" with no time part — the whole-day case.
  if (isDateOnly) { // For date-only bounds, additionally prove the calendar date is REAL...
    const [year, month, day] = value.split('-').map(Number); // ...by reading its three components as numbers...
    const parsed = new Date(time); // ...and comparing them with what the parser actually produced (getUTC* matches ISO's UTC reading).
    if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() + 1 !== month || parsed.getUTCDate() !== day) { // Parser rolled over (e.g. Feb 30 → Mar 2): the components disagree → not a real date.
      throw new DomainError('VALIDATION', `${field} must be a valid date`, { field, value }); // Fictional calendar dates are VALIDATION, same as unparseable ones.
    } // End of round-trip check.
  } // End of date-only validation.
  return endOfDay && isDateOnly ? time + 24 * 60 * 60 * 1000 - 1 : time; // Upper date-only bound → last millisecond of that day; every other bound → itself.
} // End of parseSearchDate().

// optionalText(value, field): normalise an optional text criterion.
// undefined/null/blank → undefined (meaning "no such filter"); a non-string
// → VALIDATION; otherwise the trimmed, lower-cased needle for matching.
function optionalText(value, field) {
  if (value === undefined || value === null) return undefined; // Absent criterion → no filtering on this field.
  if (typeof value !== 'string') { // Present but the wrong type (number/object from a query string gone wrong)...
    throw new DomainError('VALIDATION', `${field} must be text`, { field, value }); // ...is a caller error → VALIDATION, never a silent coercion.
  } // End of type check.
  const trimmed = value.trim().toLowerCase(); // Match case-insensitively: normalise both needle (here) and haystack (in the predicate) to lower case.
  return trimmed === '' ? undefined : trimmed; // Blank text filters nothing (an empty search box means "show all").
} // End of optionalText().

// filterEvents(summaries, criteria): return a NEW array of the summaries
// matching ALL given criteria (criteria AND together):
//   q              case-insensitive substring in title OR venue
//   city           case-insensitive EXACT match on city
//   from / to      inclusive instant bounds on startsAt (date-only `to` = whole day)
//   maxPriceCents  cheapest tier <= this (whole cents); tierless events excluded
//   onlyAvailable  when truthy, seatsLeft must be > 0
// The input array and its objects are never mutated (Array.filter copies).
export function filterEvents(summaries, { q, city, from, to, maxPriceCents, onlyAvailable } = {}) { // Destructured criteria; `= {}` makes filterEvents(list) a valid "no filters" call.
  const text = optionalText(q, 'q'); // Normalised text needle, or undefined for "no text filter".
  const wantedCity = optionalText(city, 'city'); // Normalised city needle, or undefined for "no city filter".
  const fromTime = from === undefined || from === null ? undefined : parseSearchDate(from, 'from'); // Lower bound in ms, or undefined when unbounded (validated here, before any filtering).
  const toTime = to === undefined || to === null ? undefined : parseSearchDate(to, 'to', { endOfDay: true }); // Upper bound in ms (whole-day for date-only), or undefined when unbounded.
  if (maxPriceCents !== undefined && maxPriceCents !== null && (!Number.isInteger(maxPriceCents) || maxPriceCents < 0)) { // A price bound, WHEN supplied, must be whole cents >= 0 — fractions/negatives/strings are VALIDATION (S05).
    throw new DomainError('VALIDATION', 'maxPriceCents must be a whole number of cents', { field: 'maxPriceCents', value: maxPriceCents }); // Reject before filtering: bad input never masquerades as "no results".
  } // End of price-bound validation.
  const priceCap = maxPriceCents === null ? undefined : maxPriceCents; // null means "absent" (same as undefined), so the predicate below has one sentinel: undefined.
  return summaries.filter((event) => { // Array.filter builds a NEW array and tests each summary — the input list is untouched.
    if (text && !`${event.title} ${event.venue}`.toLowerCase().includes(text)) return false; // Text: title OR venue (joined with a space so a needle can't accidentally span the boundary in a misleading way... it can match across, harmlessly), case-insensitive substring.
    if (wantedCity && event.city.toLowerCase() !== wantedCity) return false; // City: EXACT match (case-insensitive) — "lag" must not match "Lagos"; searching is q's job.
    const startsAt = new Date(event.startsAt).getTime(); // This event's instant in ms, for bound comparisons.
    if (fromTime !== undefined && startsAt < fromTime) return false; // Before the window → out (bound is INCLUSIVE: startsAt === fromTime is kept).
    if (toTime !== undefined && startsAt > toTime) return false; // After the window → out (inclusive likewise; date-only `to` already stretched to end-of-day).
    if (priceCap !== undefined && (event.minPriceCents === null || event.minPriceCents > priceCap)) return false; // Price: CHEAPEST tier must fit the cap; tierless (null) events are excluded — they have no bookable price, and null <= cap would be a lie.
    if (onlyAvailable && event.seatsLeft <= 0) return false; // Availability: sold-out (or tierless) events drop out when onlyAvailable is on.
    return true; // Survived every active criterion → keep it.
  }); // End of filter predicate — filter returns the new array.
} // End of filterEvents().

// compareText(a, b): three-way text comparison (negative/zero/positive),
// the comparator contract mergeSort expects. Plain < / > on strings is
// deterministic code-point order — exactly what title/id tie-breaks need.
function compareText(a, b) {
  if (a < b) return -1; // a sorts first.
  if (a > b) return 1; // b sorts first.
  return 0; // Identical strings.
} // End of compareText().

// byTitleThenId(a, b): the UNIVERSAL tie-breaker — title (case-insensitive),
// then id. Every sort ends here, so equal primary keys always produce ONE
// deterministic order (title order for same-instant events, per S05), never
// "whatever the sort happened to do".
function byTitleThenId(a, b) {
  return compareText(a.title.toLowerCase(), b.title.toLowerCase()) // Primary tie-break: title, ignoring case ("banana" vs "Apple" shouldn't depend on capitalisation).
    || compareText(a.id, b.id); // Final tie-break: id — unique, so the order is total and repeatable (|| short-circuits: only consulted on equal titles).
} // End of byTitleThenId().

// SORTERS: the three named orderings, keyed by the public sortBy values.
// A lookup table (not if/else) keeps sortEvents free of branching logic and
// makes the valid keys enumerable for validation (SORT_OPTIONS below).
const SORTERS = {
  date: (a, b) => compareText(a.startsAt, b.startsAt) || byTitleThenId(a, b), // Earliest first (ISO-Z strings compare chronologically as text — our summaries always store ISO), then title/id.
  price: (a, b) => { // Cheapest first; an event with no price (null) sorts LAST — it is not "free", it is unbookable.
    const priceA = a.minPriceCents ?? Infinity; // ?? turns ONLY null/undefined into Infinity (a real 0 price stays 0) — no-price events sink to the bottom.
    const priceB = b.minPriceCents ?? Infinity; // Same treatment for the other side of the comparison.
    return compareText(priceA, priceB) || byTitleThenId(a, b); // Compare prices numerically (Infinity works with < / >), then the universal tie-break.
  }, // End of price sorter.
  availability: (a, b) => compareText(b.seatsLeft, a.seatsLeft) || byTitleThenId(a, b), // Most seats left FIRST — note the swapped operands (b vs a) invert the order; ties fall through to title/id.
}; // End of sorter table.

// SORT_OPTIONS: the valid sortBy keys, exported for error messages and tests.
export const SORT_OPTIONS = Object.keys(SORTERS); // ['date', 'price', 'availability'] — derived from the table so the two can never disagree.

// sortEvents(summaries, sortBy = 'date'): return a NEW array ordered by the
// named key ('date' | 'price' | 'availability'), ties by title then id.
// Unknown keys → VALIDATION. Uses OUR mergeSort (stable, non-mutating).
export function sortEvents(summaries, sortBy = 'date') { // Default 'date': "soonest first" is the natural listing order.
  if (!Object.hasOwn(SORTERS, sortBy)) { // hasOwn (not `in`, not truthiness): 'constructor'/'toString' must NOT pass via the prototype chain — a sortBy of "constructor" is VALIDATION, full stop.
    throw new DomainError('VALIDATION', `sort must be one of: ${SORT_OPTIONS.join(', ')}`, { field: 'sort', value: sortBy }); // Message lists the legal keys so callers can correct themselves.
  } // End of key validation.
  return mergeSort(summaries, SORTERS[sortBy]); // Our stable merge sort returns a new array; the input order is preserved for the caller.
} // End of sortEvents().

// searchEvents(summaries, criteria, sortBy): the S05 one-call API —
// filter first (narrow the set), then sort (order the survivors).
export function searchEvents(summaries, criteria = {}, sortBy = 'date') { // Defaults: no criteria + date order = "public list, soonest first".
  return sortEvents(filterEvents(summaries, criteria), sortBy); // Composition only — all rules live in the two functions above, none duplicated here.
} // End of searchEvents().
