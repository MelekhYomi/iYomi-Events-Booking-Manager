// =============================================================================
// VibeGate · public/js/pages/tickets.js · Build 7–8 — My Tickets + seat offers
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: the attendee's private area — ONLY their bookings (server
// filtered, S13) and their waitlist state: live offer cards with countdowns
// (accept/decline, Build 8 S12) and ticket cards with a refund-confirm
// cancel flow (quote first via api.refundQuote, then api.cancelBooking).
// Role routing stays honest: organizer -> dashboard pointer, staff ->
// Build-9 notice, anonymous -> login.
// =============================================================================

// api — the data seam (bookings, refund quotes, waitlist entries/offers).
import * as api from '../api.js';

// getUser — stored profile for auth/role guards.
import { getUser } from '../session.js';

// el/clear/formatters/initSessionNav — DOM + money/date rendering.
import { clear, el, formatCountdown, formatDate, formatMoney, initSessionNav } from '../ui.js';

// qrcode — the vendored encoder (public/js/qr.js, MIT): black box, only called.
import qrcode from '../qr.js';

// --- DOM handles (tickets.html skeleton) ---------------------------------------
const list = document.querySelector('#ticketsList'); // Ticket cards mount.
const status = document.querySelector('#ticketsStatus'); // Loading/count/outcome announcements.
const emptyState = document.querySelector('#ticketsEmpty'); // Zero-bookings panel.
const offersSection = document.querySelector('#offersSection'); // Seat-offers section shell.
const offersList = document.querySelector('#offersList'); // Offer cards + waiting lines mount.

// BADGE_CLASS: booking status -> badge CSS class (colour language by state).
const BADGE_CLASS = { paid: 'badge-paid', pending: 'badge-pending', cancelled: 'badge-cancelled', refunded: 'badge-refunded', checked_in: 'badge-paid' }; // Refunded gets its own plum badge (money returned ≠ cancelled).

// offerTimer: the 1s countdown ticker for offer deadlines (null when idle).
let offerTimer = null;

// ticketCard(booking): one booking as a ticket-stub card (all text via el()).
function ticketCard(booking) {
  const event = booking.event ?? {}; // Enriched event facts (listMine always sends them; defensive {} keeps rendering total).
  const children = [ // Card contents in order...
    el('div', { class: 'ticket-head' }, [ // Top row: title + status...
      el('h3', { class: 'ticket-title', text: event.title ?? 'Event' }), // ...event title...
      el('span', { class: `badge ${BADGE_CLASS[booking.status] ?? 'badge-pending'}`, text: booking.status }), // ...status badge.
    ]), // End of head row.
    el('p', { class: 'card-meta', text: `${event.venue ?? ''} · ${event.city ?? ''}` }), // Where (enriched fields, ''-tolerant).
    el('p', { class: 'card-meta', text: event.startsAt ? formatDate(event.startsAt) : '' }), // When (guarded: enriched always carries it, but never crash a ticket on a missing date).
    el('p', { class: 'ticket-line', text: `${booking.quantity} × ${booking.tierName ?? 'Ticket'}` }), // What (quantity × tier name).
    el('p', { class: 'ticket-line', text: booking.status === 'paid' ? `Paid ${formatMoney(booking.amountCents)}` : booking.status === 'pending' ? `Total ${formatMoney(booking.amountCents)} — awaiting payment` : `${formatMoney(booking.amountCents)} (${booking.status})` }), // Amount line, status-honest (a pending ticket must not claim "Paid").
    el('p', { class: 'ref-chip', text: `Ref ${booking.reference}` }), // The quoteable code (QR source in Build 9).
    el('p', { class: 'ticket-booked', text: `Booked ${formatDate(booking.createdAt)}` }), // Purchase stamp.
  ]; // End of base contents...
  if (booking.status === 'paid' || booking.status === 'checked_in') { // Door-worthy tickets carry a scannable QR (Build 9)...
    const slot = el('div', { class: 'qr-slot', 'aria-label': `QR ticket for reference ${booking.reference}` }); // Mount for the fetched+encoded QR...
    renderTicketQr(slot, booking.reference); // ...filled async (token fetch + encode; failures degrade to the reference text below).
    children.push(slot); // ...appended after the facts.
  } // End of QR branch.
  if (booking.status === 'pending' || booking.status === 'paid') { // Cancellable states get actions...
    const actions = el('div', { class: 'ticket-actions' }); // Action slot (confirm UI replaces its contents)...
    if (booking.status === 'pending') actions.append(el('a', { class: 'btn btn-primary btn-sm', href: `/event.html?id=${encodeURIComponent(booking.eventId)}&pay=${encodeURIComponent(booking.reference)}`, text: 'Pay now' })); // Pending: deep-link into that booking's checkout (Build 8 accept-flow completion).
    const cancelBtn = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Cancel booking' }); // Entry point to the refund-confirm flow...
    cancelBtn.addEventListener('click', () => showCancelConfirm(booking, actions)); // ...wired per-card (closure knows this booking).
    actions.append(cancelBtn); // ...seeded with the button(s)...
    children.push(actions); // ...and appended to the card contents.
  } // End of actionable branch.
  return el('article', { class: 'ticket-card' }, children); // The stub card.
} // End of ticketCard().

// showCancelConfirm(booking, actions): quote-then-confirm UI inside the card (S09 screen).
async function showCancelConfirm(booking, actions) {
  clear(actions); // Replace the lone Cancel button with the confirm block...
  const quoteLine = el('p', { class: 'cancel-quote', text: 'Checking your refund…' }); // Quote loading copy (filled async below).
  const confirmBtn = el('button', { type: 'button', class: 'btn btn-primary btn-sm', text: 'Confirm cancel', disabled: true }); // Disabled until the quote lands (no blind cancels).
  const keepBtn = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Keep booking' }); // Bail-out (restores the card via reload below).
  keepBtn.addEventListener('click', () => loadTickets()); // Keep = repaint the plain card (state lives server-side; nothing was mutated by the quote).
  confirmBtn.addEventListener('click', async () => { // Confirmed cancel...
    confirmBtn.disabled = true; // One attempt...
    keepBtn.disabled = true; // ...from either button.
    try { // Cancel via the seam (server CAS + refund policy decide the outcome).
      const result = await api.cancelBooking(booking.reference); // Refunded or cancelled payload...
      status.textContent = result.refundCents > 0 ? `Cancelled — refunded ${formatMoney(result.refundCents)} (${result.refundPercent}%).` : 'Cancelled — seats released.'; // Outcome line (money honesty).
      await loadTickets(); // Repaint with the new status (refunded/cancelled badge).
    } catch (error) { // Refusals (already resolved, started event, races)...
      status.textContent = `Cancel failed: ${error.message}`; // ...verbatim...
      confirmBtn.disabled = false; keepBtn.disabled = false; // ...and retry stays possible.
    } // End of confirm attempt.
  }); // End of confirm wiring.
  actions.append(quoteLine, el('div', { class: 'cancel-actions' }, [confirmBtn, keepBtn])); // Quote line + button row.
  try { // Fetch the preview (same policy as the real cancel — quote and outcome cannot disagree modulo clock movement between calls).
    const quote = await api.refundQuote(booking.reference); // {refundCents, percent,...}
    quoteLine.textContent = booking.status === 'pending' ? 'No payment taken yet — cancelling releases your seats.' : `Cancel now for a ${quote.percent}% refund (${formatMoney(quote.refundCents)} back)?`; // Status-true copy.
    confirmBtn.disabled = false; // Quote known: allow the confirm.
  } catch (error) { // Quote failed (already resolved, event started...)...
    quoteLine.textContent = `Could not check refund: ${error.message}`; // ...say so; Confirm stays disabled (no blind money moves).
  } // End of quote fetch.
} // End of showCancelConfirm().

// offerCard(entry): one live seat offer with countdown + Accept/Decline (S12 screen).
function offerCard(entry) {
  const event = entry.event ?? {}; // Enriched facts (defensive {}).
  const acceptBtn = el('button', { type: 'button', class: 'btn btn-primary btn-sm', text: 'Accept seats' }); // Claim the hold -> pending booking.
  const declineBtn = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Decline' }); // Pass it onward.
  acceptBtn.addEventListener('click', async () => { // Accept flow...
    acceptBtn.disabled = true; declineBtn.disabled = true; // One resolution path at a time...
    acceptBtn.textContent = 'Accepting…'; // Working label.
    try { // Claim via the seam (server CAS + booking mint).
      const booking = await api.acceptWaitlistOffer(entry.id); // Pending booking for the held seats...
      status.textContent = `Offer accepted — booking ${booking.reference} is pending under your tickets. Pay it to confirm.`; // Orient: pay it from the list below.
      await loadOffers(); // Offers repaint (this one consumed)...
      await loadTickets(); // ...and the new pending ticket appears.
    } catch (error) { // OFFER_EXPIRED (deadline passed mid-click) vs other...
      status.textContent = error.code === 'OFFER_EXPIRED' ? 'That offer expired — the seats passed to the next person.' : `Accept failed: ${error.message}`; // ...honest copy either way...
      await loadOffers(); // ...and the offer list re-reads truth (passed on / gone).
    } // End of accept attempt.
  }); // End of accept wiring.
  declineBtn.addEventListener('click', async () => { // Decline flow...
    declineBtn.disabled = true; acceptBtn.disabled = true; // One path...
    try { // Pass via the seam (server releases + offers onward atomically-ish).
      await api.declineWaitlistOffer(entry.id); // Declined (or already passed on — idempotent server-side report).
      status.textContent = 'Offer declined — the seats went to the next person in line.'; // Outcome line.
      await loadOffers(); // Repaint offers (this one gone, next person's may appear elsewhere — not ours).
    } catch (error) { // Failure...
      status.textContent = `Decline failed: ${error.message}`; // ...verbatim...
      declineBtn.disabled = false; acceptBtn.disabled = false; // ...retry allowed.
    } // End of decline attempt.
  }); // End of decline wiring.
  return el('article', { class: 'ticket-card offer-card' }, [ // Offer stub (amber spine via .offer-card CSS)...
    el('div', { class: 'ticket-head' }, [ // Title + state badge...
      el('h3', { class: 'ticket-title', text: event.title ?? 'Event' }), // ...event...
      el('span', { class: 'badge badge-pending', text: 'Offer' }), // ...offer badge (amber = act soon).
    ]), // End of head.
    el('p', { class: 'ticket-line', text: `${entry.quantity} × ${entry.tierName ?? 'Ticket'} held for you` }), // What's being offered.
    el('p', { class: 'offer-countdown', 'data-offer-countdown': entry.offerExpiresAt, text: 'Checking deadline…' }), // Live deadline (ticker fills it; dataset carries the instant).
    el('div', { class: 'cancel-actions' }, [acceptBtn, declineBtn]), // Accept/decline row.
  ]); // End of offer card.
} // End of offerCard().

// startOfferTicker(): 1s countdown text updates for every offer card present.
function startOfferTicker() {
  clearInterval(offerTimer); // Replace any previous ticker (single ticker invariant).
  const tick = () => { // One evaluation pass...
    let anyAlive = false; // Any offer still within deadline?
    let anyExpired = false; // Any countdown just crossed zero? (Triggers a reload pass.)
    for (const node of document.querySelectorAll('[data-offer-countdown]')) { // Each live countdown node...
      const seconds = Math.ceil((new Date(node.dataset.offerCountdown).getTime() - Date.now()) / 1000); // Remaining (ceil = generous last second).
      if (seconds <= 0) { node.textContent = 'Offer ended'; anyExpired = true; } // Crossed: mark + flag reload.
      else { node.textContent = `Offer ends in ${formatCountdown(seconds)}`; anyAlive = true; } // Alive: publish remaining.
    } // End of node loop.
    if (anyExpired) { clearInterval(offerTimer); offerTimer = null; loadOffers().then(() => loadTickets()).catch(() => {}); } // A deadline passed: server state changed (passed on) — re-read both lists once.
    else if (!anyAlive) { clearInterval(offerTimer); offerTimer = null; } // No offers left on screen: stop ticking (loadOffers restarts when offers exist).
  }; // End of tick.
  tick(); // Immediate first paint.
  offerTimer = setInterval(tick, 1000); // Then per-second.
} // End of startOfferTicker().

// loadOffers(): fetch + render waitlist offers/waiting lines (attendee only path).
async function loadOffers() {
  let entries; // Their active entries...
  try { entries = (await api.listMyWaitlistEntries()).entries; } catch { offersSection.hidden = true; return; } // ...fetch failure hides the section quietly (tickets below still render; offers are enhancement, not the page).
  clear(offersList); // Repaint from server truth...
  const offered = entries.filter((entry) => entry.status === 'offered'); // Live offers first-class...
  const waiting = entries.filter((entry) => entry.status === 'waiting'); // ...then the waiting line.
  if (offered.length === 0 && waiting.length === 0) { offersSection.hidden = true; clearInterval(offerTimer); offerTimer = null; return; } // Nothing active: section hidden, ticker stopped.
  offersSection.hidden = false; // Something to show: reveal...
  offersList.append(...offered.map(offerCard)); // ...offer cards...
  if (waiting.length > 0) { // ...plus a one-line waiting summary...
    const desc = waiting.map((entry) => `${entry.tierName ?? 'Ticket'} — ${entry.event?.title ?? 'Event'}`).join(' · '); // Compact "what for" list.
    offersList.append(el('p', { class: 'waiting-line', text: `Waiting in line: ${desc}` })); // ...as one quiet line (positions are server-order; join response already told the user theirs).
  } // End of waiting line.
  if (offered.length > 0) startOfferTicker(); // Live countdowns only when offers exist.
} // End of loadOffers().

// renderTicketQr(slot, reference): fetch the signed token and render its QR (SVG via DOMParser — no innerHTML for generated markup either).
async function renderTicketQr(slot, reference) {
  try { // Token fetch + encode (either failing degrades to reference text — the guest can still quote it).
    const { token } = await api.ticketToken(reference); // Signed {ref,iat} payload (server-minted, owner-only).
    const qr = qrcode(0, 'M'); // Auto-version, medium error-correction (the vendored black box).
    qr.addData(token); // The signed string is the QR content (no PII in it by construction).
    qr.make(); // Compute modules.
    const svgText = qr.createSvgTag({ cellSize: 3, margin: 8 }); // Library-generated SVG markup...
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml'); // ...parsed into a real SVG element (never innerHTML)...
    if (doc.documentElement) slot.append(doc.documentElement); // ...and mounted.
    slot.append(el('p', { class: 'qr-caption', text: 'Scan at the door' })); // Caption under the code.
  } catch { // Token unavailable (offline, already resolved states raced, encoder failure)...
    slot.append(el('p', { class: 'qr-caption', text: `QR unavailable — quote ref ${reference} at the door` })); // ...the reference alone still admits via staff lookup help (door copy keeps humans in the loop).
  } // End of QR attempt.
} // End of renderTicketQr().

// noticeCard(title, text, href, linkText): role-routing notice panel (organizer/staff).
function noticeCard(titleText, text, href, linkText) {
  return el('div', { class: 'empty-state' }, [ // Reuses the empty-state surface (dashed card)...
    el('h2', { text: titleText }), // ...head...
    el('p', { text }), // ...explanation...
    el('p', {}, [el('a', { class: 'btn btn-primary', href, text: linkText })]), // ...and the way onward.
  ]); // End of notice.
} // End of noticeCard().

// loadTickets(): fetch + render ONLY the caller's bookings (S13).
async function loadTickets() {
  status.textContent = 'Loading your tickets…'; // Announce work (role=status speaks it).
  clear(list); // Empty while loading (no stale tickets during a refresh).
  emptyState.hidden = true; // Hide yesterday's empty state until we know.
  try { // Server-filtered by token subject — privacy is structural, not a page filter.
    const { bookings } = await api.listMyBookings(); // Enriched, newest first.
    if (bookings.length === 0) { // No bookings...
      status.textContent = 'No tickets yet.'; // ...announce...
      emptyState.hidden = false; // ...show the browse CTA panel.
      return; // Nothing to render.
    } // End of empty case.
    status.textContent = `${bookings.length} ticket${bookings.length === 1 ? '' : 's'}`; // Count announcement.
    list.append(...bookings.map(ticketCard)); // Render every ticket (text-safe).
  } catch (error) { // Load failure (401 dead session vs other)...
    if (error.code === 'UNAUTHENTICATED' || error.status === 401) { location.href = '/login.html'; return; } // Expired session: re-login (api.js already cleared storage on 401).
    status.textContent = `Could not load your tickets: ${error.message}`; // Honest inline failure.
  } // End of load attempt.
} // End of loadTickets().

// main(): session guard -> role routing -> offers + tickets.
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
    list.append(noticeCard('Door check-in is ready', 'Staff scan signed QR codes at the door from the check-in page — admitted tickets update instantly.', '/checkin.html', 'Go to door check-in')); // ...straight to the scanner (Build 9).
    return; // Done.
  } // End of staff branch.
  await loadOffers(); // Seat offers first (time-sensitive — deadlines tick)...
  await loadTickets(); // ...then the ticket list (accepts land here).
} // End of main().

main(); // Boot (async fire-and-render; failures handled inside).
