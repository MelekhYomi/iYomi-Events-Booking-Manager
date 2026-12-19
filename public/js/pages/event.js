// =============================================================================
// VibeGate · public/js/pages/event.js · Build 6 — event detail + mock checkout
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: render one event (hero, tier cards), let the visitor pick
// a tier + quantity, hold seats via api.createBooking, then pay by mock card
// with a live hold countdown. All data comes through js/api.js ONLY (never
// fetch/mockData directly) and enters the DOM as text via ui.el() — the
// Build 7 fetch swap changes api.js alone. Declined cards keep the hold
// alive for retry; expiry releases the seats (mock cancel) and says so.
// =============================================================================

// api — the data seam (mock today; fetch in Build 7 behind the same exports).
import * as api from '../api.js';

// el/clear/formatters — safe DOM building + the one money/date formatting home.
import { clear, el, formatCountdown, formatDate, formatMoney, initSessionNav } from '../ui.js';

// getUser — waitlist joins require an account (prompt to login when absent).
import { getUser } from '../session.js';

// page: the mount point in event.html everything renders into.
const page = document.querySelector('#page');

// Header session nav (Build 7): paint Login vs account links immediately.
initSessionNav(document.querySelector('#sessionNav'));

// eventId: the ?id= query param identifying the event to show.
const eventId = new URLSearchParams(location.search).get('id');

// HOLD display comes from booking.holdUntil (mock 10 min) — no timer math constants here.

// --- Page state (module-singleton: one event page at a time) -------------------
let currentEvent = null; // The loaded event summary (tiers incl. seatsLeft).
let selectedTierId = null; // Currently chosen tier id (null = none/sold out only).
let booking = null; // The pending checkout booking (null until "Book tickets").
let panelMode = 'summary'; // Booking panel state: summary | checkout | confirmed | expired.
let countdownTimer = null; // setInterval handle for the hold countdown (cleared on every transition).

// selectedTier(): the tier object for selectedTierId (or undefined).
function selectedTier() {
  return currentEvent?.tiers.find((tier) => tier.id === selectedTierId); // Optional chaining: no event loaded yet -> undefined.
} // End of selectedTier().

// maxQuantity(): the stepper ceiling for the selected tier (S06 cap ∧ seats left).
function maxQuantity() {
  const tier = selectedTier(); // Current choice...
  return tier ? Math.min(10, tier.seatsLeft) : 0; // ...0 when nothing bookable (sold out/none), else min(10, seatsLeft).
} // End of maxQuantity().

// showError(message): full-page error state (unknown id, load failure).
function showError(message) {
  clearInterval(countdownTimer); // Stop any countdown (page is leaving the event).
  clear(page); // Empty the mount...
  page.append( // ...with an alert + way back (never a blank/crashed page).
    el('p', { role: 'alert', class: 'error-box', text: message }), // The friendly message (no internals).
    el('p', {}, [el('a', { class: 'btn btn-ghost', href: '/', text: '← Back to all events' })]), // Escape hatch home.
  ); // End of error render.
} // End of showError().

// showEvent(notice): (re)load + render the event; notice = optional banner text.
async function showEvent(notice = '') {
  clearInterval(countdownTimer); // A reload kills any running hold countdown.
  booking = null; // Fresh page state on every (re)load...
  panelMode = 'summary'; // ...back to tier picking...
  clear(page); // ...with the loading face first.
  page.append(el('p', { role: 'status', class: 'status-line', text: 'Loading event…' })); // Spoken loading state.
  let event; // Loaded event (declared for the catch path below).
  try { // Load via the api seam only.
    event = await api.getEvent(eventId); // Mock today, fetch in Build 7 (same call).
  } catch (error) { // NOT_FOUND vs other failures get different copy...
    showError(error.code === 'NOT_FOUND' ? 'We could not find that event. It may have been removed.' : `Could not load the event: ${error.message}`); // ...friendly either way.
    return; // Stop (error page shown).
  } // End of load attempt.
  currentEvent = event; // Remember for tier/panel logic.
  selectedTierId = event.tiers.find((tier) => tier.seatsLeft > 0)?.id ?? event.tiers[0]?.id ?? null; // Default-select the first BOOKABLE tier (else the first tier, shown sold out).
  document.title = `${event.title} | VibeGate`; // Real tab title per event.
  renderEvent(notice); // Paint hero + tiers + panel.
  await tryEnterCheckoutFromLink(); // ?pay=REF deep-link (My Tickets → Pay now): jump straight into that booking's checkout.
} // End of showEvent().

// tryEnterCheckoutFromLink(): honour ?pay=<reference> by entering checkout for that pending booking.
// Used by My Tickets "Pay now" (e.g. a waitlist-accepted booking). Silent no-op
// on any mismatch (wrong event, not yours, already paid): the normal summary
// page is the safe fallback, and the tickets list remains the truth.
async function tryEnterCheckoutFromLink() {
  const payReference = new URLSearchParams(location.search).get('pay'); // Deep-link target booking...
  if (!payReference) return; // ...absent: ordinary visit, summary panel stands.
  try { // Fetch the booking via the seam (owner-only server-side)...
    const found = await api.getBooking(payReference); // Public pending/paid view...
    if (found.status !== 'pending' || found.eventId !== currentEvent.id) return; // Not payable here: fall back to summary silently.
    booking = found; // Adopt as the checkout booking (holdUntil may be absent on real bookings — startCountdown degrades gracefully).
    for (const card of document.querySelectorAll('.tier-card')) card.classList.toggle('selected', card.dataset.tierId === found.tierId); // Exactly its tier reads selected (clear any default elsewhere).
    panelMode = 'checkout'; // Flip panel state...
    renderPanel(); // ...paint checkout for this booking...
    startCountdown(); // ...and start its hold display (static message on real bookings).
    document.querySelector('#bookingPanel')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); // Bring the payment form to the visitor.
  } catch { /* Deep-link target unavailable/not ours: summary page already rendered correctly — do nothing. */ } // End of lookup guard.
} // End of tryEnterCheckoutFromLink().

// renderEvent(notice): build the whole page body from currentEvent.
function renderEvent(notice = '') {
  const event = currentEvent; // Local alias for the builders below.
  clear(page); // Empty (loading face or previous render).
  page.append( // Back link, hero, layout — built as text-safe nodes throughout.
    el('p', {}, [el('a', { class: 'back-link', href: '/', text: '← All events' })]), // Breadcrumb home (arrow is text, fine).
    el('header', { class: `event-hero theme-${event.theme ?? 'coral'}` }, [ // Gradient hero (mock theme; coral fallback for real-API events).
      el('h1', { text: event.title }), // Display title.
      ...(event.tagline ? [el('p', { class: 'hero-tagline', text: event.tagline })] : []), // Strapline when present (mock-only field tolerated absent).
      el('p', { class: 'hero-meta' }, [ // Meta chips row (date + place, ĀT-readable text).
        el('span', { class: 'meta-chip', text: formatDate(event.startsAt) }), // When.
        el('span', { class: 'meta-chip', text: `${event.venue} · ${event.city}` }), // Where.
      ]), // End of chips.
    ]), // End of hero.
    el('div', { class: 'event-layout' }, [ // Two-column stage: tiers (main) + booking panel (aside, sticky on desktop).
      el('section', { class: 'tiers-section', 'aria-label': 'Tickets' }, [ // Ticket selection column.
        el('h2', { text: 'Tickets' }), // Section head.
        el('p', { role: 'alert', class: 'error-text', id: 'pageNotice', text: notice }), // Reload notices (e.g. "page refreshed" after a raced sell-out).
        el('ul', { class: 'tier-list', id: 'tierList' }, event.tiers.map((tier) => tierCard(tier))), // One selectable card per tier.
        el('p', { class: 'hold-note', text: 'Booking holds your seats while pending — pay to confirm them.' }), // Expectation-setting (hold expiry itself arrives in Build 8).
        waitlistSection(event), // Sold-out tiers get a Join-waitlist panel (Build 8); null (filtered by el()) when every tier is bookable.
      ]), // End of tiers section.
      el('aside', { class: 'booking-panel', id: 'bookingPanel', 'aria-label': 'Booking', 'aria-live': 'polite' }), // Live region: panel swaps (summary/checkout/confirmed) announce politely.
    ]), // End of layout.
  ); // End of page render.
  renderPanel(); // Fill the aside for the current panelMode (summary at first).
  if (event.tiers.some((tier) => tier.seatsLeft === 0)) loadWaitlistStatuses(); // Mark tiers the visitor already queued for (async, fire-and-forget).
} // End of renderEvent().

// waitlistSection(event): Join-waitlist panel for sold-out tiers (S11 screen).
function waitlistSection(event) {
  const soldOutTiers = event.tiers.filter((tier) => tier.seatsLeft === 0); // Only sold-out tiers can be queued for.
  if (soldOutTiers.length === 0) return null; // Nothing sold out: no panel (el() filters null children).
  return el('section', { class: 'waitlist-panel', 'aria-label': 'Join the waitlist' }, [ // Panel shell...
    el('h3', { text: 'Sold out — join the waitlist' }), // Head.
    el('p', { class: 'card-meta', text: 'If seats free up, we offer them in line order — you will have 15 minutes to accept.' }), // Fairness contract in one line.
    el('ul', { class: 'waitlist-list' }, soldOutTiers.map((tier) => waitlistRow(tier))), // One row per sold-out tier.
  ]); // End of panel.
} // End of waitlistSection().

// waitlistRow(tier): tier name/price + Join button + per-row status line.
function waitlistRow(tier) {
  const statusSpan = el('span', { class: 'join-status', id: `join-status-${tier.id}`, role: 'status' }); // Per-tier outcome line (position / already-queued / errors).
  const joinBtn = el('button', { type: 'button', class: 'btn btn-primary btn-sm', 'data-join-tier': tier.id, text: 'Join waitlist' }); // Join action (data hook for status-marking).
  joinBtn.addEventListener('click', () => joinWaitlistFor(tier, joinBtn, statusSpan)); // Handler defined below (hoisted function declaration).
  return el('li', { class: 'waitlist-row' }, [ // Row shell...
    el('span', { class: 'waitlist-tier', text: `${tier.name} — ${tier.priceCents === 0 ? 'Free' : formatMoney(tier.priceCents)}` }), // Tier + price...
    joinBtn, // ...join action...
    statusSpan, // ...and its outcome line.
  ]); // End of row.
} // End of waitlistRow().

// joinWaitlistFor(tier, button, statusSpan): join handler for one row (S11).
async function joinWaitlistFor(tier, button, statusSpan) {
  if (!getUser()) { location.href = '/login.html'; return; } // Queueing needs an account (offers land in YOUR tickets).
  button.disabled = true; // One attempt at a time...
  button.textContent = 'Joining…'; // ...labelled.
  try { // Join via the seam (quantity 1: the offer converts to a 1-seat pending booking; bigger parties can book freed seats normally if the line is empty... server accepts quantity param — UI keeps the demo simple at 1).
    const entry = await api.joinWaitlist({ tierId: tier.id, quantity: 1 }); // Server validates sold-out + duplicates.
    button.textContent = 'On waitlist'; // Joined state sticks (disabled stays)...
    statusSpan.textContent = `You are #${entry.position} in line — watch My Tickets for an offer.`; // ...with the position promise.
  } catch (error) { // Refusals (already queued, seats freed meanwhile, auth)...
    statusSpan.textContent = error.message; // ...shown on the row...
    if (error.code === 'ALREADY_ON_WAITLIST') button.textContent = 'On waitlist'; // ...already-queued is a terminal-for-this-row state (button stays disabled).
    else { button.disabled = false; button.textContent = 'Join waitlist'; } // ...other failures retry from the row.
  } // End of join attempt.
} // End of joinWaitlistFor().

// loadWaitlistStatuses(): mark tiers the visitor already queued for/offered.
async function loadWaitlistStatuses() {
  if (!getUser()) return; // Anonymous: nothing to mark (join buttons prompt login instead).
  let entries; // Their active entries...
  try { entries = (await api.listMyWaitlistEntries()).entries; } catch { return; } // ...fetch failure leaves plain Join buttons (join click surfaces errors properly).
  for (const entry of entries) { // Each active entry...
    const button = document.querySelector(`button[data-join-tier="${entry.tierId}"]`); // Its row button (may be absent if tier sold out at load but freed since — then no panel row exists anymore... freed tier renders bookable instead).
    if (!button) continue; // No row: nothing to mark.
    button.disabled = true; // Already queued: joining again is server-refused anyway.
    button.textContent = entry.status === 'offered' ? 'Offer ready' : 'On waitlist'; // State-accurate label...
    const span = document.querySelector(`#join-status-${entry.tierId}`); // ...and status line...
    if (span) span.textContent = entry.status === 'offered' ? 'You have an offer — accept it in My Tickets.' : 'You are in line — watch My Tickets for an offer.'; // ...in words.
  } // End of marking loop.
} // End of loadWaitlistStatuses().

// tierCard(tier): one selectable tier row (button semantics, radio behaviour).
function tierCard(tier) {
  const soldOut = tier.seatsLeft === 0; // Availability derivation (api summaries carry seatsLeft per tier).
  const card = el('button', { // A real <button>: keyboard-focusable, Enter/Space native, disabled when sold out.
    type: 'button', // Never submit a surrounding form (there is none — explicit anyway).
    class: `tier-card${tier.id === selectedTierId ? ' selected' : ''}${soldOut ? ' sold-out' : ''}`, // Selected/sold-out styling hooks.
    disabled: soldOut, // Sold-out tiers CANNOT be selected/booked (screen check) — native disabled, not just CSS.
    'aria-pressed': tier.id === selectedTierId ? 'true' : 'false', // Toggle-button semantics for AT (updated on selection change).
    'data-tier-id': tier.id, // Machine hook for refreshTierCards (never parse labels to find cards).
    'aria-label': `${tier.name}, ${formatMoney(tier.priceCents)}${soldOut ? ', sold out' : `, ${tier.seatsLeft} seats left`}`, // Spoken summary in one breath.
  }, [ // Card contents...
    el('span', { class: 'tier-check', 'aria-hidden': 'true', text: '✓' }), // Selected tick (CSS hides it unless .selected).
    el('span', { class: 'tier-main' }, [ // Left block: name + price...
      el('span', { class: 'tier-name', text: tier.name }), // Tier name ("General").
      el('span', { class: 'tier-price', text: tier.priceCents === 0 ? 'Free' : formatMoney(tier.priceCents) }), // Price (Free spelled out).
    ]), // End of main block.
    soldOut // Right block: the state badge...
      ? el('span', { class: 'badge badge-soldout', text: 'Sold out' }) // ...sold out (red)...
      : el('span', { class: tier.seatsLeft <= 5 ? 'badge badge-low' : 'tier-seats', text: tier.seatsLeft <= 5 ? `Only ${tier.seatsLeft} left` : `${tier.seatsLeft} seats left` }), // ...or availability (amber when nearly gone).
  ]); // End of card button.
  card.addEventListener('click', () => { // Selection is the only job of a click...
    selectedTierId = tier.id; // ...remember the choice...
    refreshTierCards(); // ...repaint pressed/selected states...
    renderPanel(); // ...and rebuild the summary for the new tier (quantity re-clamped there).
  }); // End of click handler.
  return el('li', {}, [card]); // List item wrapper (grid/list semantics for AT).
} // End of tierCard().

// refreshTierCards(): re-apply selected/pressed classes after a selection change.
// (Cheaper + focus-preserving vs rebuilding the list: the clicked card keeps focus.)
function refreshTierCards() {
  for (const card of document.querySelectorAll('.tier-card')) { // Every tier card currently in the DOM...
    const isSelected = card.dataset.tierId === selectedTierId; // Identity via data-tier-id (set at build time) — never via labels/text.
    card.classList.toggle('selected', isSelected); // Visual state...
    card.setAttribute('aria-pressed', String(isSelected)); // ...and AT state, kept in sync.
  } // End of refresh loop.
} // End of refreshTierCards().

// renderPanel(): paint the booking aside for the current panelMode.
function renderPanel() {
  const panel = document.querySelector('#bookingPanel'); // The aside mount...
  if (!panel) return; // ...absent only if the page hasn't rendered (guard).
  clear(panel); // Empty for the new state...
  if (panelMode === 'checkout') renderCheckout(panel); // ...checkout form...
  else if (panelMode === 'confirmed') renderConfirmed(panel); // ...success ticket...
  else if (panelMode === 'expired') renderExpired(panel); // ...hold-ended notice...
  else renderSummary(panel); // ...default: pick tickets.
} // End of renderPanel().

// renderSummary(panel): tier + quantity + total + Book button (pre-hold state).
function renderSummary(panel) {
  const tier = selectedTier(); // What is being booked...
  const max = maxQuantity(); // ...how many at most (0 when sold out/none).
  let quantity = Math.min(Math.max(1, Number(document.querySelector('#qtyInput')?.value ?? 1) || 1), Math.max(1, max)); // Preserve a prior quantity across tier switches, clamped to the new tier's max.
  if (max === 0) quantity = 0; // Sold out/none: quantity is meaningless (book disabled below).
  const qtyError = el('p', { class: 'error-text', role: 'alert', text: '' }); // Quantity validation line (filled by updateSummary).
  const totalEl = el('span', { class: 'summary-total-value', text: tier ? formatMoney(tier.priceCents * quantity) : '—' }); // Running total (recomputed live).
  const bookBtn = el('button', { type: 'button', class: 'btn btn-primary btn-block', text: tier?.seatsLeft === 0 ? 'Sold out' : 'Book tickets' }); // Primary action (label reflects sold-out).
  const qtyInput = el('input', { id: 'qtyInput', class: 'qty-input', type: 'number', min: '1', max: String(Math.max(1, max)), value: String(Math.max(1, quantity)), disabled: max === 0, 'aria-label': 'Quantity' }); // Stepper input (disabled when unbookable).
  const updateSummary = () => { // Recompute total + validation from the input's current value...
    const value = Number(qtyInput.value); // Raw typed value (never trusted)...
    if (!Number.isInteger(value) || value < 1 || value > max) { // ...range-checked against THIS tier's ceiling...
      qtyError.textContent = max === 0 ? '' : `Choose between 1 and ${max} tickets.`; // ...explain the range...
      bookBtn.disabled = true; // ...and block booking until fixed.
      return; // No total update on invalid input (the error says why).
    } // End of invalid branch.
    qtyError.textContent = ''; // Valid: clear any prior error...
    bookBtn.disabled = false; // ...enable booking...
    totalEl.textContent = formatMoney(tier.priceCents * value); // ...and reprice (whole cents × whole tickets).
  }; // End of updateSummary.
  const step = (delta) => { // Stepper buttons share this clamp-and-update path...
    const next = Math.min(Math.max(1, (Number(qtyInput.value) || 1) + delta), Math.max(1, max)); // Clamp into 1..max...
    qtyInput.value = String(next); // ...write it back...
    updateSummary(); // ...and reprice.
  }; // End of step.
  qtyInput.addEventListener('input', updateSummary); // Typed changes reprice/validate live.
  bookBtn.addEventListener('click', async () => { // Hold the seats, then flip to checkout...
    const value = Number(qtyInput.value); // Re-validate at click time (never trust stale state)...
    if (!tier || !Number.isInteger(value) || value < 1 || value > max) { updateSummary(); return; } // ...invalid: show the error, hold nothing.
    bookBtn.disabled = true; // Prevent double-click double-holds...
    bookBtn.textContent = 'Holding seats…'; // ...and say what's happening.
    try { // Create the pending hold via the seam (the ONLY data call).
      booking = await api.createBooking({ tierId: tier.id, quantity: value }); // Seats held mock-side; holdUntil starts the countdown.
      panelMode = 'checkout'; // Flip panel state...
      renderPanel(); // ...paint checkout...
      startCountdown(); // ...and start ticking to holdUntil.
    } catch (error) { // LOOKUP/SOLD_OUT races (page was stale)...
      if (error.code === 'SOLD_OUT') showEvent(`${error.message} The page has been refreshed.`); // ...reload with real numbers + notice.
      else { qtyError.textContent = error.message; bookBtn.disabled = false; bookBtn.textContent = 'Book tickets'; } // ...else inline error + retry.
    } // End of hold attempt.
  }); // End of book handler.
  panel.append( // Summary panel composition...
    el('h2', { class: 'panel-title', text: 'Book tickets' }), // Panel head.
    tier ? el('p', { class: 'panel-tier', text: `${tier.name} — ${tier.priceCents === 0 ? 'Free' : formatMoney(tier.priceCents)} each` }) : el('p', { class: 'panel-tier', text: 'No tickets available' }), // Chosen tier + unit price.
    el('div', { class: 'stepper-row' }, [ // Quantity row: label + stepper...
      el('label', { class: 'field-label', for: 'qtyInput', text: 'Quantity' }), // Labelled step input (a11y).
      el('div', { class: 'stepper' }, [ // − [n] + cluster...
        el('button', { type: 'button', class: 'step-btn', 'aria-label': 'One fewer ticket', disabled: max === 0, onclick: () => step(-1), text: '−' }), // Minus (clamped in step()).
        qtyInput, // The number input itself.
        el('button', { type: 'button', class: 'step-btn', 'aria-label': 'One more ticket', disabled: max === 0, onclick: () => step(1), text: '+' }), // Plus.
      ]), // End of stepper cluster.
    ]), // End of stepper row.
    qtyError, // Validation line (empty when valid).
    el('div', { class: 'summary-row summary-total' }, [ // Total line...
      el('span', { text: 'Total' }), // ...label...
      totalEl, // ...live value (updateSummary owns it).
    ]), // End of total row.
    bookBtn, // The hold action.
    el('p', { class: 'panel-note', text: 'No real payment is taken. Your seats stay held for 15 minutes while you check out.' }), // Honest, user-facing framing (the mock gateway is a demo detail, not UI language).
  ); // End of summary panel.
  updateSummary(); // Initial validation/price pass (also disables Book when sold out... updateSummary enables when valid; sold-out max=0 keeps disabled via invalid branch).
  if (max === 0) bookBtn.disabled = true; // Sold-out/no-tier: Book stays disabled with its "Sold out" label (updateSummary's valid path can't enable here since value check fails at max 0... belt-and-braces explicit).
} // End of renderSummary().

// startCountdown(): tick toward booking.holdUntil every second (fixed-time math).
function startCountdown() {
  clearInterval(countdownTimer); // One countdown at a time (a re-render must not stack timers).
  if (!booking.holdUntil) { // Real API (Build 7+): pending bookings have no holdUntil (expiry job is Build 8) — show a static held message instead of a fake timer.
    const elStatic = document.querySelector('#countdown'); // The timer node...
    if (elStatic) elStatic.textContent = 'Seats held — complete your payment to confirm.'; // ...static truth (no invented deadline).
    return; // No interval to tick.
  } // End of no-holdUntil path.
  const holdUntil = new Date(booking.holdUntil).getTime(); // Expiry instant (epoch ms).
  const tick = () => { // One countdown evaluation...
    const el2 = document.querySelector('#countdown'); // The timer node (may be gone after a panel swap — guard).
    const seconds = Math.ceil((holdUntil - Date.now()) / 1000); // Remaining (ceil: shows 10:00 at the start, not 9:59).
    if (seconds <= 0) { expireCheckout(); return; } // Deadline reached: expire (releases holds, swaps panel).
    if (el2) el2.textContent = `Seats held for ${formatCountdown(seconds)}`; // Publish the remaining hold time.
  }; // End of tick.
  tick(); // Immediate first paint (no 1s blank).
  countdownTimer = setInterval(tick, 1000); // Then once per second.
} // End of startCountdown().

// expireCheckout(): the hold lapsed — release seats (mock cancel) + swap panel.
async function expireCheckout() {
  clearInterval(countdownTimer); // Stop ticking first (no further updates).
  if (booking) { try { await api.cancelBooking(booking.reference); } catch { /* already released/paid races are fine — expiry is best-effort cleanup */ } } // Release the hold (mock parity with Build 8's expiry job).
  booking = null; // The hold is gone...
  panelMode = 'expired'; // ...panel shows the ended state...
  renderPanel(); // ...painted now.
  // Refresh tier counts silently in the background (seats returned): reload event data but keep the expired panel.
  try { currentEvent = await api.getEvent(eventId); refreshTierCards(); } catch { /* offline/mock hiccup: panel message already explains; a manual reload recovers */ } // Best-effort data refresh.
} // End of expireCheckout().

// renderCheckout(panel): the payment form + countdown (pending-hold state).
function renderCheckout(panel) {
  const tierName = currentEvent.tiers.find((candidate) => candidate.id === booking.tierId)?.name ?? 'Ticket'; // Tier display name (defensive fallback).
  const errorBox = el('p', { class: 'error-box', role: 'alert', text: '' }); // Payment errors land here (hidden while empty via :empty CSS? — kept visible-empty is noisy; toggle below).
  errorBox.hidden = true; // Start hidden; validation/decline unhide it.
  const payBtn = el('button', { type: 'submit', class: 'btn btn-primary btn-block', text: `Pay ${formatMoney(booking.amountCents)}` }); // Pay action (label carries the amount).
  const nameInput = el('input', { id: 'ccName', name: 'ccName', type: 'text', autocomplete: 'cc-name', placeholder: 'Adaeze Obi' }); // Cardholder name (mock only).
  const cardInput = el('input', { id: 'ccNumber', name: 'ccNumber', type: 'text', inputmode: 'numeric', autocomplete: 'cc-number', placeholder: '4242 4242 4242 4242' }); // Card number (spaces tolerated, stripped at validation).
  const expiryInput = el('input', { id: 'ccExpiry', name: 'ccExpiry', type: 'text', inputmode: 'numeric', autocomplete: 'cc-exp', placeholder: 'MM/YY' }); // Expiry MM/YY.
  const cvcInput = el('input', { id: 'ccCvc', name: 'ccCvc', type: 'text', inputmode: 'numeric', autocomplete: 'cc-csc', maxlength: '4', placeholder: '123' }); // CVC 3–4 digits.
  const form = el('form', { class: 'pay-form', novalidate: true }, [ // novalidate: OUR validator owns messages (consistent copy/a11y).
    el('div', { class: 'field' }, [el('label', { for: 'ccName', text: 'Name on card' }), nameInput]), // Name field.
    el('div', { class: 'field' }, [el('label', { for: 'ccNumber', text: 'Card number' }), cardInput]), // Number field.
    el('div', { class: 'field-row' }, [ // Expiry + CVC side by side...
      el('div', { class: 'field' }, [el('label', { for: 'ccExpiry', text: 'Expiry (MM/YY)' }), expiryInput]), // Expiry.
      el('div', { class: 'field' }, [el('label', { for: 'ccCvc', text: 'CVC' }), cvcInput]), // CVC.
    ]), // End of row.
    el('p', { class: 'demo-hint', text: 'Demo checkout — no real charge. Use 4242 4242 4242 4242 with any future expiry and any 3-digit CVC.' }), // Friendly card hint (the test-card mapping lives in code, not in the copy).
    payBtn, // Submit.
  ]); // End of pay form.
  const showPayError = (message) => { errorBox.textContent = message; errorBox.hidden = false; }; // One door for payment errors (unhide + text).
  const clearPayError = () => { errorBox.textContent = ''; errorBox.hidden = true; }; // And for clearing them (retry/new attempt).
  form.addEventListener('submit', async (submitEvent) => { // Pay attempt...
    submitEvent.preventDefault(); // JS owns the flow (no page reload).
    if (panelMode !== 'checkout') return; // Stale submit after expiry/success: ignore.
    clearPayError(); // Fresh attempt, fresh message slate.
    const digits = cardInput.value.replace(/\D/g, ''); // Digits only (spaces/dashes cosmetic).
    const expiryMatch = expiryInput.value.trim().match(/^(0[1-9]|1[0-2])\/(\d{2})$/); // MM/YY shape...
    const expiryDate = expiryMatch ? new Date(2000 + Number(expiryMatch[2]), Number(expiryMatch[1]), 0, 23, 59, 59) : null; // ...last instant of that month (valid through expiry month).
    const problems = []; // Human-readable validation problems (first shown, all fixable inline).
    if (!nameInput.value.trim()) problems.push('Enter the name on the card.'); // Name required...
    if (!/^\d{16}$/.test(digits)) problems.push('Enter the 16-digit card number.'); // ...16 digits...
    if (!expiryDate || expiryDate.getTime() < Date.now()) problems.push('Enter a future expiry as MM/YY.'); // ...future expiry...
    if (!/^\d{3,4}$/.test(cvcInput.value.trim())) problems.push('Enter the 3-digit CVC.'); // ...CVC shape.
    if (problems.length > 0) { showPayError(problems[0]); return; } // Show the first problem; fix-and-resubmit loop (hold keeps ticking — honest pressure, demo-length hold).
    const paymentToken = digits.endsWith('0002') ? api.DECLINED_TOKEN : api.SUCCESS_TOKEN; // Test-card mapping (the demo contract on the hint line).
    payBtn.disabled = true; // One attempt at a time...
    payBtn.textContent = 'Processing…'; // ...labelled as such.
    try { // Charge via the seam (mock gateway parity: declined = error, booking pending).
      const paid = await api.pay(booking.reference, paymentToken); // Success -> paid booking...
      clearInterval(countdownTimer); // ...hold countdown done...
      booking = paid; // ...remember the paid record for the confirmation...
      panelMode = 'confirmed'; // ...flip state...
      renderPanel(); // ...and paint the ticket.
    } catch (error) { // Declined or other...
      if (error.code === 'PAYMENT_DECLINED') { // The retryable path (screen check):
        const heldCopy = booking.holdUntil ? `seats still held for ${formatCountdown(Math.max(0, Math.ceil((new Date(booking.holdUntil).getTime() - Date.now()) / 1000)))}` : 'your seats are still held'; // Remaining-hold copy only when the booking carries a deadline (mock); static truth otherwise.
        showPayError(`Your card was declined. Try again — ${heldCopy}.`); // ...decline copy (spec: error shown, retry allowed).
      } else showPayError(`Payment failed: ${error.message}`); // Other failures: honest generic.
      payBtn.disabled = false; // Re-enable for retry (booking stayed pending)...
      payBtn.textContent = `Pay ${formatMoney(booking.amountCents)}`; // ...label restored.
    } // End of pay attempt.
  }); // End of pay submit handler.
  const releaseBtn = el('button', { type: 'button', class: 'btn btn-ghost btn-block', text: 'Release seats and start over' }); // Abandon-checkout action.
  releaseBtn.addEventListener('click', async () => { // Give the hold back cleanly...
    clearInterval(countdownTimer); // Stop the countdown first...
    try { await api.cancelBooking(booking.reference); } catch { /* best-effort: expiry/cancel races resolve to the reload below anyway */ } // ...release via seam...
    booking = null; // ...forget the hold...
    panelMode = 'summary'; // ...back to picking...
    showEvent('Your held seats were released. Pick tickets again when ready.'); // ...fresh page state with the reason on top.
  }); // End of release handler.
  panel.append( // Checkout composition...
    el('h2', { class: 'panel-title', text: 'Checkout' }), // Panel head.
    el('p', { class: 'checkout-line', text: `${booking.quantity} × ${tierName} — ${currentEvent.title}` }), // What is being paid for.
    el('p', { class: 'checkout-total', text: formatMoney(booking.amountCents) }), // Amount due (big).
    el('p', { class: 'ref-chip', text: `Reference ${booking.reference}` }), // The booking code (also on the final ticket).
    el('p', { class: 'countdown', id: 'countdown', role: 'timer', text: '' }), // Live countdown (startCountdown writes it).
    form, // The card form.
    errorBox, // Errors (hidden until needed).
    releaseBtn, // Abandon path.
  ); // End of checkout panel.
} // End of renderCheckout().

// renderConfirmed(panel): success ticket state after payment.
function renderConfirmed(panel) {
  const tierName = currentEvent.tiers.find((candidate) => candidate.id === booking.tierId)?.name ?? 'Ticket'; // Tier name for the ticket line.
  panel.append( // Confirmation composition...
    el('div', { class: 'confirm-icon', 'aria-hidden': 'true', text: '✓' }), // Big tick (decorative; the heading carries meaning).
    el('h2', { class: 'panel-title', text: "You're booked!" }), // Success head.
    el('p', { class: 'checkout-line', text: `${booking.quantity} × ${tierName} — ${currentEvent.title}` }), // Ticket contents.
    el('p', { class: 'ref-big', text: booking.reference }), // The code to quote (Build 9 QR derives from this in the real app).
    el('p', { class: 'checkout-total', text: `Paid ${formatMoney(booking.amountCents)}` }), // Amount paid.
    el('p', { class: 'panel-note', text: 'Saved to your account — find it anytime under My Tickets.' }), // Real-API framing (Build 7).
    el('p', {}, [el('a', { class: 'btn btn-primary btn-block', href: '/tickets.html', text: 'View my tickets' })]), // Primary next step: the ticket in your account.
    el('p', {}, [el('a', { class: 'btn btn-ghost btn-block', href: '/', text: 'Back to all events' })]), // Home link (full-width button look).
  ); // End of confirmation.
} // End of renderConfirmed().

// renderExpired(panel): hold-lapsed state (seats released by expireCheckout).
function renderExpired(panel) {
  panel.append( // Expired composition...
    el('h2', { class: 'panel-title', text: 'Hold ended' }), // Head.
    el('p', { role: 'alert', class: 'error-box', text: 'That hold expired, so the seats were released for other people. Pick tickets again to get a fresh hold.' }), // What happened + why (fairness, S10 preview).
    el('button', { type: 'button', class: 'btn btn-primary btn-block', text: 'Start again', onclick: () => { panelMode = 'summary'; showEvent('Fresh hold available — choose tickets to try again.'); } }), // Restart on fresh data.
  ); // End of expired panel.
} // End of renderExpired().

// --- Boot: need an id, then load ---------------------------------------------------
if (!eventId) { // ?id= missing (direct visit to /event.html)...
  showError('No event was chosen. Pick one from the events list.'); // Friendly dead-end with a way home.
} else { // Normal entry...
  showEvent(); // Load + render (async fire-and-render; errors handled inside).
} // End of boot branch.
