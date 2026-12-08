// =============================================================================
// VibeGate · public/js/pages/home.js · Build 6 — browse/search/filter/sort
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: the home screen. It reads the filter form, calls ONLY
// js/api.js (never fetch, never mockData), and renders event cards via
// ui.js helpers (all data as text — never innerHTML). Loading, empty and
// error states are all rendered here so Build 7's fetch swap changes nothing.
// =============================================================================

// api — the data seam (mock today; fetch in Build 7 behind the same exports).
import * as api from '../api.js';

// el/clear/mergeSort/formatMoney/formatDate/formatDayMonth — DOM + formatting utils.
import { clear, el, formatDate, formatDayMonth, formatMoney, initSessionNav, mergeSort } from '../ui.js';

// --- Static DOM handles (the skeleton lives in index.html) ---------------------
const form = document.querySelector('#filters'); // The filters form (submit = search).
const grid = document.querySelector('#events'); // The results <ul> cards render into.
const status = document.querySelector('#status'); // Loading/count/error announcements (role=status).
const stats = document.querySelector('#stats'); // Hero catalogue stats (events/cities/free count).
const citySelect = document.querySelector('#city'); // City <select> (options filled from data).
const emptyState = document.querySelector('#emptyState'); // Zero-results panel (toggled by load()).
const clearButton = document.querySelector('#clearFilters'); // Empty-state reset button.

// readFilters(): snapshot the form into api criteria (naira->cents ONCE, here).
function readFilters() {
  const data = new FormData(form); // Form values by field name.
  const maxNaira = data.get('maxPrice'); // Screen unit: NAIRA ('' = any price)...
  return { // The criteria object api.listEvents expects...
    q: data.get('q') ?? '', // ...free text over title/venue...
    city: data.get('city') ?? '', // ...exact city ('' = all)...
    sort: data.get('sort') ?? 'date', // ...ordering key...
    maxPriceCents: maxNaira === '' || maxNaira === null ? undefined : Math.round(Number(maxNaira) * 100), // ...price cap converted to WHOLE CENTS at this boundary (the only place units change).
    onlyAvailable: data.get('onlyAvailable') === 'true', // ...checkbox: present-and-'true' only.
  }; // End of criteria.
} // End of readFilters().

// priceLabel(event): "Free" or "From ₦X" — the card's price line.
function priceLabel(event) {
  return event.minPriceCents === 0 ? 'Free entry' : `From ${formatMoney(event.minPriceCents)}`; // Free events say so; paid ones lead with the cheapest tier.
} // End of priceLabel().

// seatsLabel(event): availability copy + urgency variant for the CSS badge.
function seatsInfo(event) {
  if (event.seatsLeft === 0) return { text: 'Sold out', className: 'badge badge-soldout' }; // Gone: the red sold-out badge.
  if (event.seatsLeft <= 5) return { text: `Only ${event.seatsLeft} left`, className: 'badge badge-low' }; // Nearly gone: amber urgency.
  return { text: `${event.seatsLeft} seats left`, className: 'card-seats' }; // Comfortable: quiet text.
} // End of seatsInfo().

// eventCard(event): one <li> card (whole card is a link to the event page).
function eventCard(event) {
  const seats = seatsInfo(event); // Availability copy/badge class for this event.
  const artChildren = [ // Card-art contents: the date badge is always there...
    el('div', { class: 'date-badge', 'aria-hidden': 'true' }, [ // Decorative badge (the date is repeated as text below for AT).
      el('span', { class: 'date-day', text: formatDayMonth(event.startsAt).split(' ')[0] }), // Big day number ("5").
      el('span', { class: 'date-month', text: formatDayMonth(event.startsAt).split(' ')[1] ?? '' }), // Month abbrev ("Dec").
    ]), // End of date badge.
  ]; // End of art children...
  if (event.seatsLeft === 0) artChildren.push(el('span', { class: 'badge badge-soldout art-badge', text: 'Sold out' })); // ...plus the sold-out stamp on the art when gone.
  else if (event.seatsLeft <= 5) artChildren.push(el('span', { class: 'badge badge-low art-badge', text: `Only ${event.seatsLeft} left` })); // ...plus the urgency stamp when nearly gone.
  const cardLink = el('a', { class: 'card-link', href: `/event.html?id=${encodeURIComponent(event.id)}`, 'aria-label': `${event.title} — ${event.city}, ${formatDate(event.startsAt)}` }, [ // The link IS the card (one big target; label announces destination + when/where).
    el('div', { class: `card-art theme-${event.theme ?? 'coral'}`, 'aria-hidden': 'true' }, artChildren), // Gradient art panel (theme from mock data; coral fallback for real-API events in Build 7).
    el('div', { class: 'card-body' }, [ // Text block under the art...
      el('h2', { class: 'card-title', text: event.title }), // ...title (text — never markup)...
      ...(event.tagline ? [el('p', { class: 'card-tagline', text: event.tagline })] : []), // ...tagline when the data has one (mock-only field, tolerated absent)...
      el('p', { class: 'card-meta', text: `${event.venue} · ${event.city}` }), // ...where...
      el('p', { class: 'card-meta', text: formatDate(event.startsAt) }), // ...when (full readable date for AT)...
      el('div', { class: 'card-foot' }, [ // Footer row: price left, availability right.
        el('span', { class: 'card-price', text: priceLabel(event) }), // Cheapest-tier price (or Free).
        el('span', { class: seats.className, text: seats.text }), // Availability (badge or quiet text in the foot too — art badge is decorative duplicates removed? No: art badge aria-hidden via parent, foot is the AT-visible one).
      ]), // End of footer row.
    ]), // End of card body.
  ]); // End of card link.
  return el('li', { class: 'event-card' }, [cardLink]); // One grid item.
} // End of eventCard().

// fillCities(): populate the city <select> + hero stats from the full catalogue.
async function fillCities() {
  const { events } = await api.listEvents(); // Unfiltered catalogue (published only).
  const cities = mergeSort([...new Set(events.map((event) => event.city))], (a, b) => (a < b ? -1 : a > b ? 1 : 0)); // Unique cities, A–Z via our stable sort.
  citySelect.append(...cities.map((city) => el('option', { value: city, text: city }))); // One <option> per city (text = inert).
  const freeCount = events.filter((event) => event.minPriceCents === 0).length; // Free events for the stats line.
  stats.textContent = `${events.length} events · ${cities.length} cities${freeCount ? ` · ${freeCount} free` : ''}`; // Hero proof-of-life (set once at load).
} // End of fillCities().

// load(): (re)run the search with current filters and render results/states.
async function load() {
  status.textContent = 'Loading events…'; // Announce work (role=status speaks it).
  clear(grid); // Empty the grid while loading (no stale cards during a search).
  emptyState.hidden = true; // Hide yesterday's empty state until we know.
  try { // Network/mock failures land in catch (status line, no crash).
    const { events } = await api.listEvents(readFilters()); // The one data call (api seam).
    if (events.length === 0) { // Zero matches...
      status.textContent = 'No events match those filters.'; // ...say so...
      emptyState.hidden = false; // ...and show the reset affordance.
      return; // Nothing to render.
    } // End of empty case.
    status.textContent = `${events.length} event${events.length === 1 ? '' : 's'} found`; // Count announcement (pluralised).
    grid.append(...events.map(eventCard)); // Render every card (text-safe via el()).
  } catch (error) { // Load failure...
    status.textContent = `Could not load events: ${error.message}`; // ...honest message in the status line.
  } // End of try/catch.
} // End of load().

// --- Wiring: live filtering (every control re-searches; submit kept for a11y/Enter) ---
let searchDebounce = null; // Pending debounce timer id for the text input.
form.addEventListener('submit', (submitEvent) => { // Enter in the search box submits the form...
  submitEvent.preventDefault(); // ...but we never reload the page — JS owns the list.
  load(); // Run the search now.
}); // End of submit wiring.
document.querySelector('#q').addEventListener('input', () => { // Typing in search...
  clearTimeout(searchDebounce); // ...reset the debounce (wait for a pause)...
  searchDebounce = setTimeout(load, 250); // ...then search (250ms quiet = done typing).
}); // End of text wiring.
for (const id of ['city', 'maxPrice', 'sort', 'onlyAvailable']) { // Every non-text control...
  document.querySelector(`#${id}`).addEventListener('change', load); // ...re-searches immediately on change.
} // End of change wiring.
clearButton.addEventListener('click', () => { // Empty-state reset...
  form.reset(); // ...restore defaults (All cities / Any price / Date / unchecked)...
  load(); // ...and reload the full list.
}); // End of clear wiring.

// --- Boot: session nav, then cities/stats, then the first list -------------------------
initSessionNav(document.querySelector('#sessionNav')); // Header auth state (Login vs account links).
await fillCities(); // Populate <select> + hero stats (top-level await in a module).
load(); // Initial render with default filters (not awaited: fire-and-render).
