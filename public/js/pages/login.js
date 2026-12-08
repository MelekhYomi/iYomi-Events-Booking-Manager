// =============================================================================
// VibeGate · public/js/pages/login.js · Build 7 — log in / sign up screen
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: one card, two modes (login default, signup adds name+role).
// Submits go through api.js ONLY (which persists the session on success);
// failures render the server's message verbatim (login failures are uniform
// by design — INVALID_CREDENTIALS carries no account-existence leak).
// Already-signed-in visitors are routed straight to their role's home.
// =============================================================================

// api — auth endpoints + session persistence (api.js seam).
import * as api from '../api.js';

// getUser — stored profile check for the already-signed-in redirect.
import { getUser } from '../session.js';

// el/initSessionNav — header paint (el unused for static fields; nav needs it).
import { initSessionNav } from '../ui.js';

// homeFor(user): role-based landing page after authentication.
function homeFor(user) {
  if (user.role === 'organizer') return '/organizer.html'; // Organizers land on their dashboard...
  if (user.role === 'staff') return '/checkin.html'; // ...staff straight to the door (Build 9)...
  return '/tickets.html'; // ...attendees to their tickets.
} // End of homeFor().

// --- DOM handles (login.html skeleton) -----------------------------------------
const form = document.querySelector('#authForm'); // The auth form.
const title = document.querySelector('#authTitle'); // Card heading (mode-dependent).
const tabLogin = document.querySelector('#tabLogin'); // Mode tab: log in.
const tabSignup = document.querySelector('#tabSignup'); // Mode tab: sign up.
const nameField = document.querySelector('#nameField'); // Name wrapper (signup only).
const roleField = document.querySelector('#roleField'); // Role wrapper (signup only).
const nameInput = document.querySelector('#name'); // Name input.
const emailInput = document.querySelector('#email'); // Email input.
const passwordInput = document.querySelector('#password'); // Password input.
const roleSelect = document.querySelector('#role'); // Role select (signup only).
const errorBox = document.querySelector('#authError'); // Error surface (hidden until needed).
const submitBtn = document.querySelector('#authSubmit'); // Mode-dependent submit label.

// mode: current card mode ('login' default — returning users are the common case).
let mode = 'login';

// setMode(next): repaint tabs/fields/title for login vs signup.
function setMode(next) {
  mode = next; // Remember the mode for submit branching.
  const signingUp = mode === 'signup'; // Derived flag for all toggles below.
  title.textContent = signingUp ? 'Create your account' : 'Welcome back'; // Heading follows mode.
  tabLogin.classList.toggle('active', !signingUp); // Tab styling...
  tabSignup.classList.toggle('active', signingUp); // ...shared...
  tabLogin.setAttribute('aria-pressed', String(!signingUp)); // ...AT pressed state in sync.
  tabSignup.setAttribute('aria-pressed', String(signingUp)); // (both tabs)
  nameField.hidden = !signingUp; // Name exists only for signup...
  roleField.hidden = !signingUp; // ...and so does role choice (login uses the stored role).
  passwordInput.setAttribute('autocomplete', signingUp ? 'new-password' : 'current-password'); // Correct autofill semantics per mode.
  submitBtn.textContent = signingUp ? 'Create account' : 'Log in'; // Action label follows mode.
  errorBox.hidden = true; // Mode switch clears stale errors...
  errorBox.textContent = ''; // ...fully.
} // End of setMode().

// showError(message): surface a failure in the alert box.
function showError(message) {
  errorBox.textContent = message; // Server/harness message verbatim (uniform login copy is intentional).
  errorBox.hidden = false; // Unhide the alert surface.
} // End of showError().

// --- Wiring -----------------------------------------------------------------------
tabLogin.addEventListener('click', () => setMode('login')); // Tab: login mode.
tabSignup.addEventListener('click', () => setMode('signup')); // Tab: signup mode.
form.addEventListener('submit', async (submitEvent) => { // Auth attempt...
  submitEvent.preventDefault(); // JS owns the flow (no reload).
  errorBox.hidden = true; // Clear the previous attempt's error...
  errorBox.textContent = ''; // ...fully.
  submitBtn.disabled = true; // One attempt at a time...
  const idleLabel = submitBtn.textContent; // ...remember the label to restore on failure.
  submitBtn.textContent = 'Please wait…'; // Working label.
  try { // Delegate to the seam (api.js persists the session on success).
    const data = mode === 'signup' // Branch on mode...
      ? await api.signup({ name: nameInput.value.trim(), email: emailInput.value.trim(), password: passwordInput.value, role: roleSelect.value }) // ...signup carries name+role (password untrimmed — spaces are significant).
      : await api.login({ email: emailInput.value.trim(), password: passwordInput.value }); // ...login carries credentials only.
    location.href = homeFor(data.user); // Role-based landing (organizer dashboard / tickets).
  } catch (error) { // Auth refused (400 validation / 401 credentials / 409 taken)...
    showError(error.message); // ...its message verbatim (login devisuniform by design).
    submitBtn.disabled = false; // Retry allowed...
    submitBtn.textContent = idleLabel; // ...label restored.
  } // End of auth attempt.
}); // End of submit wiring.

// --- Boot ---------------------------------------------------------------------------
initSessionNav(document.querySelector('#sessionNav')); // Header state (Log in link here — we're on that page).
setMode('login'); // Default mode paint (tabs/fields/title).
const existingUser = getUser(); // Already signed in?
if (existingUser) location.href = homeFor(existingUser); // Skip the form entirely (role home).
