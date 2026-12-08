// =============================================================================
// VibeGate · public/js/api.js · Build 6 — THE API SEAM (mock today, fetch in Build 7)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: the ONLY module pages may call for data. Pages never
// fetch() and never import mockData directly. Every function returns a
// Promise with the REAL API's shapes/errors (docs/api-examples.md), so in
// Build 7 THIS FILE ALONE switches to fetch('/api/...') and no page changes.
// A small artificial delay keeps pages honest about loading states.
// =============================================================================

// mockEvents — the stand-in catalogue (cloned below so bookings mutate our copy only).
import { mockEvents } from './mockData.js';

// mergeSort — the shared stable sort from ui.js (public/ can't import src/).
import { mergeSort } from './ui.js';

// DELAY_MS: pretend network latency so loading states are real (150ms is
// enough to see spinners without making the demo feel broken).
const DELAY_MS = 150;

// HOLD_SECONDS: how long a pending mock booking holds its seats (the page
// countdown reads holdUntil; the real API enforces expiry in Build 8).
const HOLD_SECONDS = 10 * 60;

// SUCCESS_TOKEN: the mock payment token that pays (mirrors the real mock gateway).
export const SUCCESS_TOKEN = 'tok_success';

// DECLINED_TOKEN: the token that declines (pages map test-card …0002 to it).
export const DECLINED_TOKEN = 'tok_declined';

// REFERENCE_ALPHABET: same readable alphabet as the real API (no 0/O, 1/I).
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// events: our mutable working copy of the catalogue (bookings change sold counts).
const events = structuredClone(mockEvents);

// bookings: reference -> internal booking record (public view strips secrets).
const bookings = new Map();

// wait(): the pretend-network pause every API function starts with.
function wait() {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, DELAY_MS)); // Resolve after DELAY_MS (pages show loading meanwhile).
} // End of wait().

// apiError(status, code, message): an Error carrying HTTP-ish fields, shaped
// like the real API's {error:{code,message}} — pages branch on err.code.
function apiError(status, code, message) {
  return Object.assign(new Error(message), { status, code }); // Error for stack traces in devtools + code/status for page logic.
} // End of apiError().

// copy(value): deep-copy via structuredClone (callers can never mutate our store).
function copy(value) {
  return structuredClone(value); // Plain-data records only (they are).
} // End of copy().

// mintReference(): an 8-symbol booking code from the crypto RNG (same recipe
// as the server: unbiased %32 over the 32-symbol alphabet), collision-checked.
function mintReference() {
  let reference; // Candidate being rolled.
  do { // Roll until unused...
    const bytes = crypto.getRandomValues(new Uint8Array(8)); // 8 crypto-random bytes (no Math.random for codes people quote).
    reference = [...bytes].map((byte) => REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length]).join(''); // Map bytes onto the alphabet (32 divides 256: unbiased).
  } while (bookings.has(reference)); // ...never reissue another booking's code.
  return reference; // A provably unused reference.
} // End of mintReference().

// summarize(event): the list/detail view — tiers enriched with derived seatsLeft,
// plus tierCount/minPriceCents/total seatsLeft EXACTLY like real summaries.
// Mock-only extras (tagline/theme) ride along; real summaries simply lack
// them, and pages must (and do) tolerate their absence in Build 7.
function summarize(event) {
  const tiers = event.tiers.map((tier) => ({ ...tier, seatsLeft: tier.capacity - tier.sold })); // Per-tier availability, derived at read time (single source: capacity−sold).
  return { // The summary object (a fresh copy-shape; internal `sold` rides along per tier, harmless).
    ...event, // Event's own fields (id/title/city/venue/startsAt/status/organizerId/tagline/theme).
    tiers, // Enriched tiers replace the internal ones.
    tierCount: tiers.length, // How many tiers (real API field).
    minPriceCents: Math.min(...tiers.map((tier) => tier.priceCents)), // Cheapest tier (mock events always have ≥1 tier).
    seatsLeft: tiers.reduce((total, tier) => total + tier.seatsLeft, 0), // Total availability across tiers.
  }; // End of summary.
} // End of summarize().

// toPublicBooking(booking): strip internal fields (id/userId) like the real API.
function toPublicBooking(booking) {
  const { id, userId, ...visible } = booking; // Extract-and-drop the private fields...
  return copy(visible); // ...return a deep copy of the rest (reference/status/amounts/timestamps).
} // End of toPublicBooking().

// (mergeSort is imported from ui.js at the top — one browser sorting util.)

// compareText(a,b): three-way compare for strings (negative/0/positive).
function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0; // Plain code-point order (deterministic tie-breaks).
} // End of compareText().

// byTitleThenId(a,b): the universal tie-break (title case-insensitive, then id).
function byTitleThenId(a, b) {
  return compareText(a.title.toLowerCase(), b.title.toLowerCase()) || compareText(a.id, b.id); // Total deterministic order.
} // End of byTitleThenId().

// SORTERS: the three public orderings (mirrors domain eventSearch semantics).
const SORTERS = {
  date: (a, b) => compareText(a.startsAt, b.startsAt) || byTitleThenId(a, b), // Soonest first.
  price: (a, b) => compareText(a.minPriceCents, b.minPriceCents) || byTitleThenId(a, b), // Cheapest first (mock events always priced).
  availability: (a, b) => compareText(b.seatsLeft, a.seatsLeft) || byTitleThenId(a, b), // Most seats first (operands swapped).
}; // End of sorter table.

// listEvents(criteria): GET /api/events — published summaries, filtered+sorted.
// criteria: {q, city, from, to, maxPriceCents, onlyAvailable, sort} (all optional).
export async function listEvents(criteria = {}) {
  await wait(); // Pretend network (loading states stay honest).
  const { q = '', city = '', from, to, maxPriceCents, onlyAvailable = false, sort = 'date' } = criteria; // Destructure with the no-filter defaults.
  let result = events.filter((event) => event.status === 'published').map(summarize); // Summaries first (drafts excluded like the real API)...
  const needle = q.trim().toLowerCase(); // Normalised text needle...
  if (needle) result = result.filter((event) => `${event.title} ${event.venue}`.toLowerCase().includes(needle)); // ...matched against title-or-venue, case-insensitive.
  if (city) result = result.filter((event) => event.city.toLowerCase() === city.trim().toLowerCase()); // Exact city, case-insensitive (mirrors domain).
  if (from) { const fromTime = new Date(from).getTime(); result = result.filter((event) => new Date(event.startsAt).getTime() >= fromTime); } // Inclusive lower bound.
  if (to) { // Upper bound: a date-only "to" covers the whole day (domain parity).
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(to); // "YYYY-MM-DD" with no time part...
    const toTime = new Date(to).getTime() + (isDateOnly ? 24 * 60 * 60 * 1000 - 1 : 0); // ...stretched to its last millisecond.
    result = result.filter((event) => new Date(event.startsAt).getTime() <= toTime); // Inclusive upper bound.
  } // End of date filtering.
  if (maxPriceCents !== undefined && maxPriceCents !== null) result = result.filter((event) => event.minPriceCents <= maxPriceCents); // Cheapest-tier cap.
  if (onlyAvailable) result = result.filter((event) => event.seatsLeft > 0); // Hide sold-out events.
  return { events: copy(mergeSort(result, SORTERS[sort] ?? SORTERS.date)) }; // Stable sort (unknown key falls back to date at this mock layer; pages only send valid keys) + deep copies out.
} // End of listEvents().

// getEvent(id): GET /api/events/:id — one published event with enriched tiers.
export async function getEvent(id) {
  await wait(); // Pretend network.
  const event = events.find((candidate) => candidate.id === id && candidate.status === 'published'); // Published only (mock catalogue has no drafts to leak).
  if (!event) throw apiError(404, 'NOT_FOUND', 'Event not found'); // Unknown id -> the real API's shape.
  return copy(summarize(event)); // Deep-copied summary (pages cannot mutate the store).
} // End of getEvent().

// createBooking({tierId, quantity}): POST /api/bookings — a pending hold.
export async function createBooking({ tierId, quantity } = {}) {
  await wait(); // Pretend network.
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) { // S06 quantity rule (whole 1..10; Number.isInteger also rejects strings).
    throw apiError(400, 'VALIDATION', 'Quantity must be a whole number from 1 to 10'); // Before any seat logic.
  } // End of quantity guard.
  const event = events.find((candidate) => candidate.status === 'published' && candidate.tiers.some((tier) => tier.id === tierId)); // Owning PUBLISHED event...
  const tier = event?.tiers.find((candidate) => candidate.id === tierId); // ...and its tier.
  if (!tier) throw apiError(404, 'NOT_FOUND', 'Ticket tier not found'); // Unknown/unpublished tier -> 404 here (page layer treats draft-tier booking as not-found; real API uses INVALID_STATE — mock simplification, noted).
  const left = tier.capacity - tier.sold; // Seats available right now (derived — never a stored copy to drift).
  if (quantity > left) throw apiError(409, 'SOLD_OUT', `Only ${left} ticket(s) left in ${tier.name}`); // Capacity rule: refuse whole, change nothing.
  tier.sold += quantity; // Hold the seats in our working copy (pages re-fetch to see new counts).
  const booking = { // The internal record...
    id: crypto.randomUUID(), // ...internal id (stripped from public views)...
    reference: mintReference(), // ...human code (collision-checked)...
    userId: 'attendee-demo', // ...mock owner (Build 7 real identity replaces this)...
    eventId: event.id, // ...event booked...
    tierId, // ...tier booked from...
    quantity, // ...seats held...
    amountCents: tier.priceCents * quantity, // ...whole-cents total from the tier's price...
    status: 'pending', // ...unpaid hold...
    createdAt: new Date().toISOString(), // ...creation instant...
    holdUntil: new Date(Date.now() + HOLD_SECONDS * 1000).toISOString(), // ...hold expiry the countdown reads (Build 8 makes this real).
  }; // End of booking record.
  bookings.set(booking.reference, booking); // Store by reference (the lookup key everywhere below).
  return toPublicBooking(booking); // Public shape only.
} // End of createBooking().

// getBooking(reference): fetch one mock booking (pages: confirmation refresh).
export async function getBooking(reference) {
  await wait(); // Pretend network.
  const booking = bookings.get(String(reference ?? '').trim().toUpperCase()); // Case-normalised lookup (humans type lowercase).
  if (!booking) throw apiError(404, 'NOT_FOUND', 'Booking not found'); // Unknown code -> 404 shape.
  return toPublicBooking(booking); // Public copy.
} // End of getBooking().

// pay(reference, paymentToken): POST /api/bookings/:reference/pay (mock).
export async function pay(reference, paymentToken) {
  await wait(); // Pretend network.
  const booking = bookings.get(String(reference ?? '').trim().toUpperCase()); // Normalised lookup...
  if (!booking) throw apiError(404, 'NOT_FOUND', 'Booking not found'); // ...unknown -> 404.
  if (booking.status === 'paid') throw apiError(409, 'INVALID_TRANSITION', 'Booking is already paid'); // Machine guard FIRST (real-API parity: double-pay refused, never recharged).
  if (booking.status !== 'pending') throw apiError(409, 'INVALID_TRANSITION', `Cannot pay a ${booking.status} booking`); // Cancelled/expired bookings cannot be paid.
  if (paymentToken !== SUCCESS_TOKEN) throw apiError(402, 'PAYMENT_DECLINED', 'Your card was declined. Please try another card.'); // Decline as an ERROR (real API parity via the shell mapping); booking untouched-pPending for retry.
  booking.status = 'paid'; // Success: flip the state...
  booking.paidAt = new Date().toISOString(); // ...stamp payment time...
  return toPublicBooking(booking); // ...return the public paid booking.
} // End of pay().

// cancelBooking(reference): release a pending hold (checkout abandon/expiry).
export async function cancelBooking(reference) {
  await wait(); // Pretend network.
  const booking = bookings.get(String(reference ?? '').trim().toUpperCase()); // Normalised lookup...
  if (!booking) throw apiError(404, 'NOT_FOUND', 'Booking not found'); // ...unknown -> 404.
  if (booking.status === 'paid') throw apiError(409, 'INVALID_STATE', 'Only unpaid bookings can be cancelled for now'); // Paid policy parity (refunds are Build 8).
  if (booking.status !== 'pending') throw apiError(409, 'INVALID_TRANSITION', `Cannot cancel a ${booking.status} booking`); // Already cancelled etc. refused by the machine rule.
  const event = events.find((candidate) => candidate.id === booking.eventId); // Owning event (mock internals)...
  const tier = event?.tiers.find((candidate) => candidate.id === booking.tierId); // ...and its tier...
  if (tier) tier.sold = Math.max(0, tier.sold - booking.quantity); // ...seats handed back (floored, defensive).
  booking.status = 'cancelled'; // Flip AFTER release (same ordering rationale as the server).
  booking.cancelledAt = new Date().toISOString(); // Stamp the cancellation.
  return toPublicBooking(booking); // Public cancelled view.
} // End of cancelBooking().
