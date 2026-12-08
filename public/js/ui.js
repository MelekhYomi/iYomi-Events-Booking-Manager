// =============================================================================
// VibeGate · public/js/ui.js · Build 6 — tiny DOM/formatting helpers
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: build DOM safely and format money/dates ONCE. The royal
// rule: data ALWAYS enters via textContent (el's `text:` prop and string
// children go through append=text nodes) — innerHTML is never used for data,
// so an event title like "<script>…" renders as inert text, not markup (XSS-safe by construction).
// =============================================================================

// Session helpers — the header nav renders Login vs account state from here.
import { clearSession, getUser } from './session.js';

// el(tag, props, children): create an element with attributes/listeners/children.
//   el('a', {href:'/event?id=1', class:'card-link', text:'Read more'}, [])
//   el('li', {class:'card'}, [childNode, 'plain text child'])
// Props: class -> className; text -> textContent; on* functions -> listeners;
// true -> bare attribute ('disabled'); false/null/undefined -> skipped.
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag); // A real element (never parsed from a string — parsing is where injection lives).
  for (const [key, value] of Object.entries(props)) { // Apply each prop in declaration order...
    if (value === undefined || value === null || value === false) continue; // ...skipping absent switches (disabled:false must NOT render disabled="false").
    if (key === 'class') node.className = value; // class sets className (HTML's `class` attribute name).
    else if (key === 'text') node.textContent = value; // text is INERT by definition (textContent never parses markup).
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value); // onClick -> 'click' listener (key.slice(2) strips the "on").
    else if (value === true) node.setAttribute(key, ''); // Boolean-true attributes render bare (checked, disabled, required...).
    else node.setAttribute(key, String(value)); // Everything else is a plain attribute (numbers stringified).
  } // End of prop loop.
  const list = [].concat(children).filter((child) => child !== null && child !== undefined && child !== false); // Normalise single-child vs array; drop empty slots (conditional rendering idiom).
  node.append(...list); // append() accepts nodes AND strings (strings become text nodes — safe).
  return node; // The finished element, detached (caller appends it into the page).
} // End of el().

// clear(node): empty an element's children (re-render from scratch pattern).
export function clear(node) {
  node.replaceChildren(); // Modern, atomic emptying (no innerHTML='' needed, no string parsing).
} // End of clear().

// formatMoney(cents): whole cents -> "₦5,000" (the ONLY money formatter).
// 500000 -> ₦5,000 · 0 -> ₦0 (pages show "Free" themselves where nicer) ·
// 250050 -> ₦2,500.50 (kobo remainder shown only when present).
export function formatMoney(cents) {
  const naira = cents / 100; // Display conversion only — storage/arithmetic stay in whole cents.
  return `₦${naira.toLocaleString('en-NG', { minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`; // en-NG grouping; decimals only for a kobo remainder.
} // End of formatMoney().

// formatDate(iso): ISO instant -> "5 Dec 2026, 17:00" in the VIEWER's locale
// (en-GB ordering day-month-year, 24h clock — unambiguous for Nigerian users).
export function formatDate(iso) {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); // Explicit field list (stable across browsers vs dateStyle presets).
} // End of formatDate().

// formatDayMonth(iso): "5 Dec" — the compact badge date for cards.
export function formatDayMonth(iso) {
  const date = new Date(iso); // Parse the ISO instant...
  return `${date.getDate()} ${date.toLocaleString('en-GB', { month: 'short' })}`; // ...day number + short month (e.g. "5 Dec").
} // End of formatDayMonth().

// mergeSort(items, compare): stable sort (new array, input untouched).
// The browser edition of the domain algorithm (public/ cannot import src/):
// split, sort halves, merge taking LEFT on ties (<=) for stability.
// Shared here because both api.js (event ordering) and pages (city lists)
// need deterministic order without the built-in array sort.
export function mergeSort(items, compare) {
  if (items.length <= 1) return [...items]; // Base case: still a copy (callers may mutate the result freely).
  const middle = Math.floor(items.length / 2); // Split point.
  const left = mergeSort(items.slice(0, middle), compare); // Sort left half (slices copy).
  const right = mergeSort(items.slice(middle), compare); // Sort right half.
  const merged = []; // Merged output being built.
  let li = 0; // Left cursor.
  let ri = 0; // Right cursor.
  while (li < left.length && ri < right.length) { // Both halves have items...
    if (compare(left[li], right[ri]) <= 0) { merged.push(left[li]); li += 1; } // ...take left on ties too (<=): stability.
    else { merged.push(right[ri]); ri += 1; } // Right strictly smaller: take right.
  } // End of merge loop.
  while (li < left.length) { merged.push(left[li]); li += 1; } // Drain left tail.
  while (ri < right.length) { merged.push(right[ri]); ri += 1; } // Drain right tail.
  return merged; // New sorted array.
} // End of mergeSort().

// initSessionNav(container): fill a header <span id="sessionNav"> from the
// stored session — "Log in" when anonymous; name/role + My Tickets +
// (organizer) Dashboard + Log out when signed in. Every page calls this so
// the frame stays identical while auth state changes underneath it.
export function initSessionNav(container) {
  if (!container) return; // Pages without the placeholder simply skip (defensive).
  clear(container); // Rebuild from current session state every call.
  const user = getUser(); // Stored public profile (null when logged out).
  if (!user) { // Anonymous: one quiet link...
    container.append(el('a', { class: 'nav-link', href: '/login.html', text: 'Log in' })); // ...to the login/signup page.
    return; // Done.
  } // End of anonymous branch.
  const bits = [el('span', { class: 'nav-user', text: `${user.name || user.email} · ${user.role}` })]; // Who-you-are chip...
  bits.push(el('a', { class: 'nav-link', href: '/tickets.html', text: 'My Tickets' })); // ...tickets link (all roles land somewhere sensible)...
  if (user.role === 'organizer') bits.push(el('a', { class: 'nav-link', href: '/organizer.html', text: 'Dashboard' })); // ...dashboard only for organizers...
  bits.push(el('button', { class: 'nav-link nav-logout', type: 'button', text: 'Log out', onclick: () => { clearSession(); location.href = '/'; } })); // ...and logout (clears + home).
  container.append(...bits); // Paint the signed-in cluster.
} // End of initSessionNav().

// formatCountdown(totalSeconds): 600 -> "10:00" (mm:ss, clamped at zero).
export function formatCountdown(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds)); // Never negative; whole seconds only.
  const minutes = String(Math.floor(safe / 60)).padStart(2, '0'); // Whole minutes, zero-padded (10:00 not 10:0).
  const seconds = String(safe % 60).padStart(2, '0'); // Remainder seconds, zero-padded.
  return `${minutes}:${seconds}`; // The mm:ss pair.
} // End of formatCountdown().
