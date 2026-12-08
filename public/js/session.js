// =============================================================================
// VibeGate · public/js/session.js · Build 7 — browser session storage
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: remember the logged-in token + public user BETWEEN page
// loads (localStorage), with an in-memory fallback where localStorage is
// unavailable (Node tests, locked-down contexts). It stores NO passwords —
// only the signed token (which expires server-side regardless) + profile.
// =============================================================================

// Storage keys (namespaced so other apps on the origin can never collide).
const TOKEN_KEY = 'vibegate.token';
const USER_KEY = 'vibegate.user';

// In-memory fallbacks (used only when localStorage is unavailable).
let memoryToken = null; // Fallback token store.
let memoryUser = null; // Fallback user store (parsed object, not JSON text).

// storage(): localStorage when usable, else null. Access itself can throw
// in exotic contexts, so the probe is guarded (returns null -> memory path).
function storage() {
  try { // Probe: merely touching window.localStorage can throw (blocked cookies etc.).
    return globalThis.localStorage ?? null; // Present in browsers; undefined in Node.
  } catch { // Blocked access...
    return null; // ...falls back to memory silently (session still works this page-load).
  } // End of probe guard.
} // End of storage().

// getToken(): the stored signed token, or null when logged out.
export function getToken() {
  const store = storage(); // Backend choice...
  return store ? store.getItem(TOKEN_KEY) : memoryToken; // ...localStorage value (or null) vs memory fallback.
} // End of getToken().

// getUser(): the stored public profile {id,name,email,role}, or null.
export function getUser() {
  const store = storage(); // Backend choice...
  if (!store) return memoryUser; // Memory path: already an object.
  const raw = store.getItem(USER_KEY); // Stored JSON text...
  if (!raw) return null; // ...absent -> logged out.
  try { return JSON.parse(raw); } catch { return null; } // Corrupt JSON -> treat as logged out (never crash a page over storage).
} // End of getUser().

// setSession(token, user): persist a fresh login/signup pair.
export function setSession(token, user) {
  const store = storage(); // Backend choice...
  if (store) { // Persistent path...
    store.setItem(TOKEN_KEY, token); // Token survives reloads (server expiry still governs validity).
    store.setItem(USER_KEY, JSON.stringify(user)); // Profile JSON beside it.
  } else { // Memory path (tests/no-storage browsers)...
    memoryToken = token; // Keep in module memory for this page-load session.
    memoryUser = user; // Same for the profile object.
  } // End of backend branch.
} // End of setSession().

// setUser(user): refresh the stored profile only (e.g. after /api/auth/me).
export function setUser(user) {
  const store = storage(); // Backend choice...
  if (store) store.setItem(USER_KEY, JSON.stringify(user)); // Overwrite profile JSON (token untouched).
  else memoryUser = user; // Memory mirror.
} // End of setUser().

// clearSession(): forget everything (logout, or a 401 proving the token dead).
export function clearSession() {
  const store = storage(); // Backend choice...
  if (store) { store.removeItem(TOKEN_KEY); store.removeItem(USER_KEY); } // Remove both keys (logged-out state).
  memoryToken = null; // Memory mirrors cleared either way (no stale fallback reads).
  memoryUser = null; // Profile cleared too.
} // End of clearSession().

// isLoggedIn(): convenience predicate (a token exists — validity is the server's call).
export function isLoggedIn() {
  return getToken() !== null; // Presence only; expired tokens still 401 at the API and pages redirect then.
} // End of isLoggedIn().
