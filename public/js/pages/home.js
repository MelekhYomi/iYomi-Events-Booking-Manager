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
const pagination = document.querySelector('#pagination'); // Build 10 page-navigation bar (hidden until >1 page exists).
const prevButton = document.querySelector('#prevPage'); // Previous-page action.
const nextButton = document.querySelector('#nextPage'); // Next-page action.
const pageInfo = document.querySelector('#pageInfo'); // "Showing X–Y of total" readout.

// Build 10 paging state (the server owns slicing; this page remembers only where it is).
const PAGE_SIZE = 20; // Events per page (mirrors the API default; the server caps at 100).
let currentOffset = 0; // Offset of the page currently displayed (0 = first page).
let currentTotal = 0; // Total matches for the current filters (from the last response).
let loadSequence = 0; // Monotonic request id (stale responses must not overwrite newer filter results).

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

// fillCities(): populate the city <select> + hero stats from the first catalogue page (Build 10).
// NOTE: with pagination the first page may not contain every city/free event at very large
// catalogue sizes. The filter list below therefore starts from that first page; the paginated
// results themselves remain server-filtered and authoritative.
async function fillCities() {
  const { events, total } = await api.listEvents({ limit: PAGE_SIZE, offset: 0 }); // First page only (Build 10 paging) — enough to seed the city picker/stats at class scale.
  const cities = mergeSort([...new Set(events.map((event) => event.city))], (a, b) => (a < b ? -1 : a > b ? 1 : 0)); // Unique cities on this page, A–Z via our stable sort.
  citySelect.append(...cities.map((city) => el('option', { value: city, text: city }))); // One <option> per discovered city (text = inert).
  const freeOnPage = events.filter((event) => event.minPriceCents === 0).length; // Free events visible on page one (labelled honestly below).
  stats.textContent = total > events.length ? `${total} events · ${cities.length} cities on this page${freeOnPage ? ` · ${freeOnPage} free here` : ''}` : `${events.length} events · ${cities.length} cities${freeOnPage ? ` · ${freeOnPage} free` : ''}`; // Hero stats stay truthful at any catalogue size.
} // End of fillCities().

// renderPagination(total, offset, limit): paint/hide the Build 10 page bar from server metadata.
function renderPagination(total, offset, limit) {
  currentTotal = total; // Remember the pre-slice match count (next/prev availability + readout derive from it).
  currentOffset = offset; // Remember the displayed page's start.
  const pages = Math.max(1, Math.ceil(total / limit)); // Total page count (at least one, even for zero matches).
  const currentPage = pages === 0 ? 1 : Math.min(pages, Math.floor(offset / limit) + 1); // 1-based current page (clamped for offset-past-end defensively).
  pagination.hidden = total <= limit; // One page or fewer: no navigation needed.
  prevButton.disabled = offset <= 0; // First page: nowhere back to go.
  nextButton.disabled = offset + limit >= total; // Last page (or beyond): nowhere forward to go.
  const from = total === 0 ? 0 : offset + 1; // First displayed match number (1-based for humans).
  const to = Math.min(total, offset + limit); // Last displayed match number.
  pageInfo.textContent = total === 0 ? 'No events' : `Showing ${from}–${to} of ${total} · page ${currentPage} of ${pages}`; // Position readout (tabular-friendly numbers).
} // End of renderPagination().

// load(offset = 0): (re)run the search with current filters at one page offset and render results/states.
// Filter changes always call load() with offset 0; paginator buttons call load(newOffset).
async function load(offset = 0) {
  const sequence = ++loadSequence; // Claim this request's generation (responses check it before painting).
  status.textContent = 'Loading events…'; // Announce work (role=status speaks it).
  clear(grid); // Empty the grid while loading (no stale cards during a search).
  emptyState.hidden = true; // Hide yesterday's empty state until we know.
  pagination.hidden = true; // Hide page controls until fresh metadata lands (no stale paging during loads).
  try { // Network failures land in catch (status line, no crash).
    const page = await api.listEvents({ ...readFilters(), limit: PAGE_SIZE, offset }); // The one data call (api seam, paginated server-side).
    if (sequence !== loadSequence) return; // A newer filter/page request superseded this response: drop it silently.
    const { events, total, limit, offset: servedOffset } = page; // Page slice + authoritative paging metadata.
    if (events.length === 0) { // Zero matches on this page...
      status.textContent = 'No events match those filters.'; // ...say so (also covers offset beyond total with total>0: readout below still explains via pagination metadata)...
      emptyState.hidden = total === 0; // ...reset affordance only when filters truly match nothing.
      renderPagination(total, servedOffset, limit); // Keep page metadata truthful even for an empty slice.
      return; // Nothing to render.
    } // End of empty-page case.
    status.textContent = `${total} event${total === 1 ? '' : 's'} found`; // Total-match announcement (not just this page's count).
    grid.append(...events.map(eventCard)); // Render this page's cards (text-safe via el()).
    renderPagination(total, servedOffset, limit); // Paint/hide controls + readout from the same metadata.
  } catch (error) { // Load failure...
    if (sequence !== loadSequence) return; // Stale failure: a newer request owns the status line now.
    status.textContent = `Could not load events: ${error.message}`; // ...honest message in the status line.
  } // End of try/catch.
} // End of load().

// goToPage(offset): paginator navigation (clamped, then delegated to load()).
function goToPage(offset) {
  const target = Math.max(0, Math.min(offset, Math.max(0, currentTotal - PAGE_SIZE))); // Never request a negative offset or start past the last full page window.
  load(target); // Fire-and-render (load handles stale-response protection).
} // End of goToPage().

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
  load(0); // ...and reload page one.
}); // End of clear wiring.
prevButton.addEventListener('click', () => goToPage(currentOffset - PAGE_SIZE)); // Previous page (clamped inside goToPage).
nextButton.addEventListener('click', () => goToPage(currentOffset + PAGE_SIZE)); // Next page (clamped inside goToPage).

// --- Boot: session nav, then cities/stats, then the first list -------------------------
initSessionNav(document.querySelector('#sessionNav')); // Header auth state (Login vs account links).
await fillCities(); // Populate <select> + hero stats (top-level await in a module).
load(0); // Initial render (page one) with default filters (not awaited: fire-and-render).
