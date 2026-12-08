// =============================================================================
// VibeGate · scripts/demo.js · Build 1
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: tell the whole Build 1 booking story in the terminal.
// Run it with: npm run demo
//
// Story beats (the brief's done-when): an organizer creates an event ->
// Tunde books 2 of 3 seats -> Ngozi takes the last one -> Ibrahim is
// REFUSED (SOLD_OUT, nothing changes) -> Efua & Segun join the waitlist
// -> Tunde cancels (seats return exactly once) -> Efua, first in line,
// is NAMED as next.
// =============================================================================

// DomainError — so demo refusals print the error's code, not a stack trace.
import { DomainError } from '../src/domain/errors.js';

// The inventory rules this story exercises — imported as a set, one per line
// so a reader can tick each story beat against the function that performs it.
import {
  addTier, // create a ticket tier on an event
  bookTickets, // book 1–10 seats (the capacity rule)
  cancelBooking, // cancel + release seats exactly once
  createEvent, // create a draft event
  createStore, // a fresh in-memory world
  findBookingByReference, // O(1) lookup by reference code
  joinWaitlist, // join a sold-out tier's FIFO line
  offerNextOnWaitlist, // name/serve the front of the line
  seatsLeft, // capacity − sold, at each beat
} from '../src/domain/inventory.js';

// naira(cents): format whole cents for display — 500000 -> "₦5,000".
// Display only: divides by 100 for humans; storage stays whole cents.
function naira(cents) {
  return `₦${(cents / 100).toLocaleString('en-NG')}`; // Divide (display), group thousands (en-NG locale), prefix the ₦ sign.
} // End of naira().

// heading(text): print a section title with a matching underline.
function heading(text) {
  console.log(`\n${text}`); // Blank line first (breathing room), then the title.
  console.log('─'.repeat(text.length)); // Underline exactly as wide as the title (─ repeated text.length times).
} // End of heading().

// showError(err): print an expected refusal as "[CODE] message".
// Anything that is NOT a DomainError is a bug — rethrow it loudly.
function showError(err) {
  if (err instanceof DomainError) { // Expected business refusal (SOLD_OUT, INVALID_STATE...) — the story's "refused" beats.
    console.log(`  ✗ refused [${err.code}] ${err.message}`); // Show the stable code + the human message; no stack trace for expected failures.
  } else { // Not a business refusal → a real bug in our code...
    throw err; // ...rethrow so it crashes visibly instead of being dressed up as a story beat.
  } // End of branch.
} // End of showError().

// --- Opening banner -----------------------------------------------------------
console.log('🎟️  VibeGate — Build 1 domain demo'); // Brand line: whose story this is.
console.log('Terminal only: no server, no database. Just the rules.'); // Set expectations: pure domain, per the brief.

// --- Beat 0: a fresh world -----------------------------------------------------
const store = createStore(); // Every run starts from an empty store — demos are reproducible.

// --- Beat 1: the organizer sets up the show ------------------------------------
heading('1 · Chiamaka the organizer sets up the show'); // Section title for beat 1.

const event = createEvent(store, { // Chiamaka creates the event (draft) in one call...
  title: 'Afrobeats on the Waterfront', // ...its display title...
  city: 'Lagos', // ...its city (a search key later)...
  venue: 'Landmark Centre', // ...its venue...
  startsAt: '2026-12-05T17:00:00Z', // ...and its start (ISO instant: 5pm UTC on 5 Dec 2026).
  organizerId: 'org-chiamaka', // ...owned by organizer "org-chiamaka" (Build 7 checks ownership against this).
}); // End of createEvent — `event` is the saved draft, id included.
const regular = addTier(store, event.id, { // Chiamaka adds ONE small tier (capacity 3, so the story can sell out fast)...
  name: 'Regular', // Tier display name — appears in the SOLD_OUT message later.
  priceCents: 500000, // ₦5,000.00 stored as 500000 whole kobo (never a decimal).
  capacity: 3, // Only 3 seats: sell-out, refusal and waitlist all happen within this demo.
}); // End of addTier — `regular` is the saved tier, sold: 0.
console.log(`  Event  : ${event.title} — ${event.venue}, ${event.city}`); // Show what was created, human-readably.
console.log(`  Tier   : ${regular.name} @ ${naira(regular.priceCents)} · capacity ${regular.capacity}`); // Show tier name, formatted price, capacity.
console.log(`  Seats left: ${seatsLeft(regular)}`); // Baseline: all 3 seats available.

// --- Beat 2: two bookings sell the tier out ------------------------------------
heading('2 · Tunde books 2 seats; Ngozi takes the last one'); // Section title for beat 2.

const tunde = bookTickets(store, regular.id, 'tunde', 2); // Tunde books 2 of 3 → pending booking, reference minted.
console.log( // Show Tunde's booking: how many, what it costs, its reference, its state.
  `  Tunde  : booked ${tunde.quantity} · ${naira(tunde.amountCents)} · ref ${tunde.reference} · ${tunde.status}`, // ₦10,000 (2 × ₦5,000), ref like "2XZSLDK4", status "pending" (unpaid).
); // End of Tunde's line.
const found = findBookingByReference(store, tunde.reference); // Immediately look Tunde up by reference — the O(1) Map path (no scan).
console.log(`  Lookup : by reference -> ${found.userId}'s ${found.quantity}-ticket booking (Map.get, O(1))`); // Prove the lookup returned TUNDE's booking, not just any booking.

const ngozi = bookTickets(store, regular.id, 'ngozi', 1); // Ngozi takes the last seat → the tier is now sold out.
console.log(`  Ngozi  : booked ${ngozi.quantity} · ${naira(ngozi.amountCents)} · ref ${ngozi.reference}`); // Ngozi's single ₦5,000 booking + her reference.
console.log(`  Seats left: ${seatsLeft(regular)} — sold out`); // 0 left: the setup for refusal + waitlist beats.

// --- Beat 3: a refusal that changes nothing ------------------------------------
heading('3 · Ibrahim tries to buy the seat that is no longer there'); // Section title for beat 3.

try { // Ibrahim's booking is EXPECTED to fail — catch it and print it as a story beat...
  bookTickets(store, regular.id, 'ibrahim', 1); // ...attempt the impossible booking (1 seat from a sold-out tier)...
  console.log('  ✗ ERROR: this booking should have been refused'); // ...if we ever reach this line, the capacity rule is broken — say so loudly.
} catch (err) { // Land here when (correctly) refused...
  showError(err); // ...and print "[SOLD_OUT] Only 0 ticket(s) left in Regular".
} // End of try/catch.
console.log(`  Still sold out? seats left = ${seatsLeft(regular)}, sold = ${regular.sold} (unchanged)`); // The proof: sold is still 3 — a failed booking mutated nothing.

// --- Beat 4: the waitlist forms, in order ---------------------------------------
heading('4 · Efua and Segun join the waitlist, in that order'); // Section title for beat 4.

const efua = joinWaitlist(store, regular.id, 'efua', 1); // Efua joins first (wants 1 seat) → she is position 1.
const segun = joinWaitlist(store, regular.id, 'segun', 1); // Segun joins second (wants 1 seat) → position 2, behind Efua.
console.log(`  Efua   : position ${efua.position}`); // Print Efua's 1-based position (1 = front of the line).
console.log(`  Segun  : position ${segun.position}`); // Print Segun's position (2) — order is the fairness guarantee.

// --- Beat 5: cancel frees seats; the front of the line is named ------------------
heading("5 · Tunde cancels — and Efua, first in line, is next"); // Section title for beat 5.

const cancelled = cancelBooking(store, tunde.reference); // Tunde cancels by reference → his 2 seats return to the tier.
console.log(`  Tunde  : booking ${cancelled.reference} is now ${cancelled.status}`); // Confirm: same reference, status flipped to "cancelled".
console.log(`  Seats left: ${seatsLeft(regular)} (his 2 seats came back)`); // 2 seats free again (sold drops 3 → 1, Ngozi still holds hers).

const next = offerNextOnWaitlist(store, regular.id); // Offer the freed seats to the HEAD of the queue (strict FIFO).
console.log( // Name who is next — the brief's final required beat.
  next // Did anyone qualify? (An entry object, or undefined.)
    ? `  Next up: ${next.userId} is named first in line for ${next.quantity} seat(s)` // Yes → Efua (first in, first offered) for her 1 seat.
    : '  Next up: nobody qualifies yet', // No → (would mean the queue was empty or the front request didn't fit.)
); // End of the next-up line.

try { // Now the double-cancel guard: releasing Tunde's seats AGAIN must refuse...
  cancelBooking(store, tunde.reference); // ...attempt the second cancel of the same booking...
  console.log('  ✗ ERROR: a second cancel should have been refused'); // ...reaching here would mean seats were handed back twice — a critical bug.
} catch (err) { // Correctly refused...
  showError(err); // ...prints "[INVALID_STATE] A cancelled booking cannot be cancelled".
} // End of try/catch.
console.log('  (So the same 2 seats can never be released twice.)'); // The moral of beat 5, in one line.

// --- Final state ------------------------------------------------------------------
heading('Final state'); // Section title for the wrap-up.
console.log(`  ${regular.name}: sold ${regular.sold}/${regular.capacity}, seats left ${seatsLeft(regular)}`); // Tier truth: sold 1/3 (Ngozi), 2 seats left free for Efua to claim.
console.log(`  Bookings: Tunde=${tunde.status}, Ngozi=${ngozi.status} · Segun is still holding his waitlist place`); // Booking truth: Tunde cancelled, Ngozi still pending (unpaid), Segun still queued behind (now-served) Efua.
console.log('\nBuild 1 story complete ✓ — try `npm run benchmark` next.'); // Sign off and point at the benchmark (the other done-when).
