// =============================================================================
// VibeGate · public/js/pages/tickets.js · Build 7 — My Tickets (S13 screen)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: show the signed-in attendee ONLY their own bookings
// (server-filtered; this page merely renders). Role routing is honest:
// organizers get a dashboard pointer, staff a Build-9 notice, anonymous
// visitors a trip to /login.html. Ticket cards carry the reference (the
// Build 9 QR derives from it) + paid/pending/cancelled status badges.
// =============================================================================

// api — the data seam (listMyBookings is the only call this page needs).
import * as api from '../api.js';

// getUser — stored profile for the auth/role guard.
import { getUser } from '../session.js';

// el/clear/formatters/initSessionNav — DOM + money/date rendering.
import { clear, el, formatDate, formatMoney, initSessionNav } from '../ui.js';

// list: the ticket cards mount.
const list = document.querySelector('#ticketsList');

// status: loading/count/error announcements.
const status = document.querySelector('#ticketsStatus');

// emptyState: the no-bookings panel (toggled by the loader).
const emptyState = document.querySelector('#ticketsEmpty');

// BADGE_CLASS: booking status -> badge CSS class (colour language by state).
const BADGE_CLASS = { paid: 'badge-paid', pending: 'badge-pending', cancelled: 'badge-cancelled', refunded: 'badge-cancelled', checked_in: 'badge-paid' }; // Refunded reads as closed (grey); checked-in as completed (green family).

// ticketCard(booking): one booking as a ticket-stub card (all text via el()).
function ticketCard(booking) {
  const event = booking.event ?? {}; // Enriched event facts (listMine always sends them; defensive {} keeps rendering total).
  return el('article', { class: 'ticket-card' }, [ // Ticket stub...
    el('div', { class: 'ticket-head' }, [ // Top row: title + status...
      el('h3', { class: 'ticket-title', text: event.title ?? 'Event' }), // ...event title...
      el('span', { class: `badge ${BADGE_CLASS[booking.status] ?? 'badge-pending'}`, text: booking.status }), // ...status badge.
    ]), // End of head row.
    el('p', { class: 'card-meta', text: `${event.venue ?? ''} · ${event.city ?? ''}` }), // Where (enriched fields, ''-tolerant).
    el('p', { class: 'card-meta', text: event.startsAt ? formatDate(event.startsAt) : '' }), // When (guarded: enriched always carries it, but never crash a ticket on a missing date).
    el('p', { class: 'ticket-line', text: `${booking.quantity} × ${booking.tierName ?? 'Ticket'}` }), // What (quantity × tier name).
    el('p', { class: 'ticket-line', text: booking.status === 'paid' ? `Paid ${formatMoney(booking.amountCents)}` : booking.status === 'pending' ? `Total ${formatMoney(booking.amountCents)} — awaiting payment` : `${formatMoney(booking.amountCents)} (${booking.status})` }), // Amount line, status-honest (a pending ticket must not claim "Paid" — caught in visual review).
    el('p', { class: 'ref-chip', text: `Ref ${booking.reference}` }), // The quoteable code (QR source in Build 9).
    el('p', { class: 'ticket-booked', text: `Booked ${formatDate(booking.createdAt)}` }), // Purchase stamp.
  ]); // End of ticket card.
} // End of ticketCard().

// noticeCard(title, text, href, linkText): role-routing notice panel (organizer/staff).
function noticeCard(titleText, text, href, linkText) {
  return el('div', { class: 'empty-state' }, [ // Reuses the empty-state surface (dashed card)...
    el('h2', { text: titleText }), // ...head...
    el('p', { text }), // ...explanation...
    el('p', {}, [el('a', { class: 'btn btn-primary', href, text: linkText })]), // ...and the way onward.
  ]); // End of notice.
} // End of noticeCard().

// main(): guard -> role route -> load + render.
async function main() {
  initSessionNav(document.querySelector('#sessionNav')); // Header auth state first (paints even on redirect paths).
  const user = getUser(); // Stored profile...
  if (!user) { location.href = '/login.html'; return; } // Anonymous: tickets are private — go log in (S13).
  if (user.role === 'organizer') { // Organizers land on their dashboard's cousin page...
    status.textContent = 'Organizer account'; // ...explain instead of erroring from the attendee-only API...
    clear(list); // ...with a pointer card...
    list.append(noticeCard('Your events live in the Dashboard', 'Organizers publish and manage events there; attendee tickets are for attendee accounts.', '/organizer.html', 'Go to Dashboard')); // ...to the right place.
    return; // Done (no API call wasted on a role-gated endpoint).
  } // End of organizer branch.
  if (user.role === 'staff') { // Staff: door check-in arrives in Build 9...
    status.textContent = 'Staff account'; // ...say so honestly...
    clear(list); // ...with a notice card (QR scanning is next build, not a broken page).
    list.append(noticeCard('Staff check-in arrives in Build 9', 'Door scanning with signed QR codes is the final build. For now, browse events to preview what attendees see.', '/', 'Browse events')); // ...and where to look meanwhile.
    return; // Done.
  } // End of staff branch.
  status.textContent = 'Loading your tickets…'; // Attendee: loading announcement.
  try { // Load ONLY my bookings (server-filtered by token subject — S13).
    const { bookings } = await api.listMyBookings(); // The seam call (enriched, newest first).
    clear(list); // Empty the mount...
    if (bookings.length === 0) { // No tickets yet...
      status.textContent = 'No tickets yet.'; // ...announce...
      emptyState.hidden = false; // ...show the browse CTA panel.
      return; // Nothing to render.
    } // End of empty case.
    status.textContent = `${bookings.length} ticket${bookings.length === 1 ? '' : 's'}`; // Count announcement.
    list.append(...bookings.map(ticketCard)); // Render every ticket (text-safe).
  } catch (error) { // Load failure (401 expired session vs other)...
    if (error.code === 'UNAUTHENTICATED' || error.status === 401) { location.href = '/login.html'; return; } // Dead session: re-login (api.js already cleared storage on 401).
    status.textContent = `Could not load your tickets: ${error.message}`; // Honest inline failure.
  } // End of load attempt.
} // End of main().

main(); // Boot (async fire-and-render; failures handled inside).
