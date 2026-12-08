// =============================================================================
// VibeGate · public/js/pages/organizer.js · Build 7 — organizer dashboard
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: S02–S04 screens for organizers — create a draft, add
// tiers (naira on screen → cents at the seam), see ALL your events (drafts
// included), publish/unpublish with one click. Role guard first: anonymous
// -> login, non-organizer -> honest notice (the API would 403 anyway; the
// page explains instead of erroring). All data via api.js only.
// =============================================================================

// api — the data seam (events/tier/publish calls).
import * as api from '../api.js';

// getUser — stored profile for the role guard.
import { getUser } from '../session.js';

// el/clear/formatters/initSessionNav — DOM + money/date rendering.
import { clear, el, formatDate, formatMoney, initSessionNav } from '../ui.js';

// --- DOM handles (organizer.html skeleton) --------------------------------------
const status = document.querySelector('#orgStatus'); // Success/info announcements.
const errorBox = document.querySelector('#orgError'); // Failure surface (hidden until needed).
const createForm = document.querySelector('#createEventForm'); // Create-event form.
const tierForm = document.querySelector('#addTierForm'); // Add-tier form.
const tierEventSelect = document.querySelector('#tierEventSelect'); // Event picker for tiers.
const myList = document.querySelector('#myEventsList'); // My-events <ul>.
const myEmpty = document.querySelector('#myEventsEmpty'); // Zero-events panel.

// showError(message): surface a failure (and keep it until the next success).
function showError(message) {
  errorBox.textContent = message; // Server/harness message verbatim.
  errorBox.hidden = false; // Unhide the alert surface.
} // End of showError().

// showStatus(message): success/info line (also clears any stale error).
function showStatus(message) {
  status.textContent = message; // Announce the outcome...
  errorBox.hidden = true; // ...and clear the error surface (success supersedes).
  errorBox.textContent = ''; // Fully cleared.
} // End of showStatus().

// eventRow(event): one dashboard row — facts + publish toggle + public view link.
function eventRow(event) {
  const published = event.status === 'published'; // Visibility derivation (service summary carries status).
  const toggle = el('button', { type: 'button', class: `btn btn-block btn-sm ${published ? 'btn-ghost' : 'btn-primary'}`, text: published ? 'Unpublish' : 'Publish' }); // Toggle label follows state.
  toggle.addEventListener('click', async () => { // Publish/unpublish round-trip...
    toggle.disabled = true; // One attempt at a time...
    try { // ...via the seam (ownership enforced server-side regardless of this UI).
      if (published) await api.unpublishEvent(event.id); // Published -> draft...
      else await api.publishEvent(event.id); // ...draft -> published (no-tier events 409 here — message surfaces below).
      showStatus(published ? `Unpublished "${event.title}".` : `Published "${event.title}" — it's now on the public list.`); // Confirm the transition...
      await loadMyEvents(); // ...and repaint from server truth.
    } catch (error) { // Refusals (NOT_FOUND/FORBIDDEN/INVALID_STATE...) land here...
      showError(error.message); // ...verbatim (e.g. "Add at least one ticket tier before publishing").
      toggle.disabled = false; // Retry allowed (state unchanged server-side).
    } // End of toggle attempt.
  }); // End of toggle wiring.
  const facts = [ // Row facts (built conditionally: public link only when published).
    el('span', { class: `badge ${published ? 'badge-published' : 'badge-draft'}`, text: event.status }), // Status badge first...
    el('span', { class: 'org-event-title', text: event.title }), // ...title...
  ]; // End of fact prefix...
  return el('li', { class: 'org-event' }, [ // Row shell...
    el('div', { class: 'org-event-main' }, [ // Left block...
      el('div', { class: 'org-event-head' }, facts), // ...badge+title row...
      el('p', { class: 'card-meta', text: `${event.venue} · ${event.city} — ${formatDate(event.startsAt)}` }), // ...where/when...
      el('p', { class: 'card-meta', text: `${event.tierCount} tier${event.tierCount === 1 ? '' : 's'} · ${event.minPriceCents === null ? 'no tickets yet' : event.minPriceCents === 0 ? 'Free entry' : `from ${formatMoney(event.minPriceCents)}`} · ${event.seatsLeft} seats left` }), // ...commercial facts (null-price = tierless draft, spelled out).
    ]), // End of main block.
    el('div', { class: 'org-event-actions' }, [ // Right block: toggle (+ public view when live)...
      toggle, // Publish/unpublish.
      ...(published ? [el('a', { class: 'btn btn-ghost btn-sm', href: `/event.html?id=${encodeURIComponent(event.id)}`, text: 'View public' })] : []), // Public view only exists when published.
    ]), // End of actions.
  ]); // End of row.
} // End of eventRow().

// loadMyEvents(): fetch + render the organizer's events and the tier picker.
async function loadMyEvents() {
  const { events } = await api.listMyEvents(); // Own events incl. drafts (organizer-gated server-side).
  clear(myList); // Repaint from scratch (server truth wins).
  clear(tierEventSelect); // Rebuild picker options alongside...
  tierEventSelect.append(...events.map((event) => el('option', { value: event.id, text: `${event.title} (${event.status})` }))); // ...one option per owned event.
  myEmpty.hidden = events.length > 0; // Empty panel only when truly none.
  myList.append(...events.map(eventRow)); // Render rows (text-safe).
  return events; // Callers (create flow) may need the fresh list/ids.
} // End of loadMyEvents().

// main(): guard, wire forms, first load.
async function main() {
  initSessionNav(document.querySelector('#sessionNav')); // Header auth state.
  const user = getUser(); // Stored profile...
  if (!user) { location.href = '/login.html'; return; } // Anonymous: dashboard is private — go log in.
  if (user.role !== 'organizer') { // Wrong role: explain (API would 403 every call anyway)...
    showStatus(''); // Clear any stale status...
    showError('This dashboard is for organizer accounts. Log in with an organizer account, or browse events as an attendee.'); // ...honestly, in place (no redirect loop for attendees).
    for (const formEl of [createForm, tierForm]) formEl.addEventListener('submit', (event) => event.preventDefault()); // Forms inert for non-organizers (prevent reload surprises).
    return; // Done (no API calls made).
  } // End of role guard.
  createForm.addEventListener('submit', async (submitEvent) => { // Create-draft flow...
    submitEvent.preventDefault(); // JS owns it.
    const data = new FormData(createForm); // Field values...
    const startsRaw = String(data.get('startsAt') ?? ''); // datetime-local value ("2026-12-05T17:00")...
    const startsDate = startsRaw ? new Date(startsRaw) : null; // ...parsed in the VISITOR's timezone...
    if (!startsDate || Number.isNaN(startsDate.getTime())) { showError('Choose a valid date and time for the event.'); return; } // ...validated before the API (server re-validates as ISO).
    try { // Create via the seam (organizer token in api.js)...
      const created = await api.createEvent({ title: String(data.get('title') ?? ''), city: String(data.get('city') ?? ''), venue: String(data.get('venue') ?? ''), startsAt: startsDate.toISOString() }); // ISO instant (server canonicalises/validates).
      showStatus(`Draft created: "${created.title}". Add a tier below, then Publish from My events.`); // Next-step guidance...
      createForm.reset(); // Clear for the next draft...
      const events = await loadMyEvents(); // ...repaint list+picker...
      tierEventSelect.value = created.id; // ...and preselect the new draft for tier-adding.
      void events; // (list already rendered; return value intentionally unused beyond repaint)
    } catch (error) { showError(error.message); } // Server refusals verbatim (VALIDATION etc.).
  }); // End of create wiring.
  tierForm.addEventListener('submit', async (submitEvent) => { // Add-tier flow...
    submitEvent.preventDefault(); // JS owns it.
    const data = new FormData(tierForm); // Field values...
    const eventId = String(data.get('eventId') ?? ''); // Target event (picker)...
    const priceNaira = Number(data.get('price')); // Screen unit: NAIRA...
    const capacity = Number(data.get('capacity')); // ...seats as a number...
    if (!eventId) { showError('Create an event first, then add its tiers.'); return; } // No events yet -> nothing to tier.
    if (!Number.isFinite(priceNaira) || priceNaira < 0) { showError('Enter a price of ₦0 or more.'); return; } // Price sanity (server re-validates in cents).
    try { // Add via the seam (cents conversion at this boundary)…
      const tier = await api.addTier(eventId, { name: String(data.get('name') ?? ''), priceCents: Math.round(priceNaira * 100), capacity }); // ...exactly once, here (naira->whole cents).
      showStatus(`Tier added: ${tier.name} — ${formatMoney(tier.priceCents)} × ${tier.capacity}. Publish the event from My events when ready.`); // Confirm + next step...
      tierForm.reset(); // Clear tier fields...
      const events = await loadMyEvents(); // ...repaint (counts/seats refresh)...
      if (events.some((event) => event.id === eventId)) tierEventSelect.value = eventId; // ...restore the picker selection reset() cleared.
    } catch (error) { showError(error.message); } // Refusals verbatim (ownership/validation).
  }); // End of tier wiring.
  try { // First load...
    await loadMyEvents(); // Render my events + picker.
    showStatus('Welcome to your dashboard. Create a draft, add tiers, then publish.'); // Orienting first-run status.
  } catch (error) { // Load failure (dead session -> login; else inline)...
    if (error.code === 'UNAUTHENTICATED' || error.status === 401) { location.href = '/login.html'; return; } // Expired session: re-login.
    showError(error.message); // Honest inline failure.
  } // End of first load.
} // End of main().

main(); // Boot (async; failures handled inside).
