// VibeGate Build 1 demo — the whole booking story in the terminal.
//
// Story: an organizer creates an event with one small tier. Tunde books 2
// of 3 seats, Ngozi takes the last one, Ibrahim is refused (SOLD_OUT) and
// nothing changes. Efua and Segun join the waitlist. Tunde cancels, his
// seats come back exactly once, and Efua — first in line — is named next.
//
// Run: npm run demo

import { DomainError } from '../src/domain/errors.js';
import {
  addTier,
  bookTickets,
  cancelBooking,
  createEvent,
  createStore,
  findBookingByReference,
  joinWaitlist,
  offerNextOnWaitlist,
  seatsLeft,
} from '../src/domain/inventory.js';

/** Whole cents -> "₦5,000" (no decimals in the terminal story). */
function naira(cents) {
  return `₦${(cents / 100).toLocaleString('en-NG')}`;
}

function heading(text) {
  console.log(`\n${text}`);
  console.log('─'.repeat(text.length));
}

function showError(err) {
  if (err instanceof DomainError) {
    console.log(`  ✗ refused [${err.code}] ${err.message}`);
  } else {
    throw err;
  }
}

console.log('🎟️  VibeGate — Build 1 domain demo');
console.log('Terminal only: no server, no database. Just the rules.');

const store = createStore();

// 1. Organizer creates the event and its tier -------------------------------
heading('1 · Chiamaka the organizer sets up the show');

const event = createEvent(store, {
  title: 'Afrobeats on the Waterfront',
  city: 'Lagos',
  venue: 'Landmark Centre',
  startsAt: '2026-12-05T17:00:00Z',
  organizerId: 'org-chiamaka',
});
const regular = addTier(store, event.id, {
  name: 'Regular',
  priceCents: 500000, // ₦5,000.00 in whole kobo
  capacity: 3,
});
console.log(`  Event  : ${event.title} — ${event.venue}, ${event.city}`);
console.log(`  Tier   : ${regular.name} @ ${naira(regular.priceCents)} · capacity ${regular.capacity}`);
console.log(`  Seats left: ${seatsLeft(regular)}`);

// 2. Tunde books 2 of 3, then finds his booking by reference ----------------
heading('2 · Tunde books 2 seats; Ngozi takes the last one');

const tunde = bookTickets(store, regular.id, 'tunde', 2);
console.log(
  `  Tunde  : booked ${tunde.quantity} · ${naira(tunde.amountCents)} · ref ${tunde.reference} · ${tunde.status}`,
);
const found = findBookingByReference(store, tunde.reference);
console.log(`  Lookup : by reference -> ${found.userId}'s ${found.quantity}-ticket booking (Map.get, O(1))`);

const ngozi = bookTickets(store, regular.id, 'ngozi', 1);
console.log(`  Ngozi  : booked ${ngozi.quantity} · ${naira(ngozi.amountCents)} · ref ${ngozi.reference}`);
console.log(`  Seats left: ${seatsLeft(regular)} — sold out`);

// 3. Ibrahim is refused, and nothing changes ---------------------------------
heading('3 · Ibrahim tries to buy the seat that is no longer there');

try {
  bookTickets(store, regular.id, 'ibrahim', 1);
  console.log('  ✗ ERROR: this booking should have been refused');
} catch (err) {
  showError(err);
}
console.log(`  Still sold out? seats left = ${seatsLeft(regular)}, sold = ${regular.sold} (unchanged)`);

// 4. The waitlist forms, in order --------------------------------------------
heading('4 · Efua and Segun join the waitlist, in that order');

const efua = joinWaitlist(store, regular.id, 'efua', 1);
const segun = joinWaitlist(store, regular.id, 'segun', 1);
console.log(`  Efua   : position ${efua.position}`);
console.log(`  Segun  : position ${segun.position}`);

// 5. Tunde cancels; seats return once; Efua is next ---------------------------
heading("5 · Tunde cancels — and Efua, first in line, is next");

const cancelled = cancelBooking(store, tunde.reference);
console.log(`  Tunde  : booking ${cancelled.reference} is now ${cancelled.status}`);
console.log(`  Seats left: ${seatsLeft(regular)} (his 2 seats came back)`);

const next = offerNextOnWaitlist(store, regular.id);
console.log(
  next
    ? `  Next up: ${next.userId} is named first in line for ${next.quantity} seat(s)`
    : '  Next up: nobody qualifies yet',
);

try {
  cancelBooking(store, tunde.reference);
  console.log('  ✗ ERROR: a second cancel should have been refused');
} catch (err) {
  showError(err);
}
console.log('  (So the same 2 seats can never be released twice.)');

heading('Final state');
console.log(`  ${regular.name}: sold ${regular.sold}/${regular.capacity}, seats left ${seatsLeft(regular)}`);
console.log(`  Bookings: Tunde=${tunde.status}, Ngozi=${ngozi.status} · Segun is still holding his waitlist place`);
console.log('\nBuild 1 story complete ✓ — try `npm run benchmark` next.');
