// =============================================================================
// VibeGate · public/js/pages/checkin.js · Build 9 — staff door screen (S14/S15)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: let STAFF admit tickets at one chosen event's door.
// The guest's QR contents (a signed token string) arrive by paste or by
// camera (BarcodeDetector where the browser supports it, graceful message
// where it doesn't — paste always works). Admission itself is server-side
// (signature, event match, state machine CAS): this page only presents the
// verdict honestly, including duplicates with their first-scan time.
// =============================================================================

// api — check-in + event list through the seam (Bearer token attached inside).
import * as api from '../api.js';

// getUser — stored profile for the staff guard.
import { getUser } from '../session.js';

// el/clear/formatDate/initSessionNav — DOM + rendering helpers.
import { clear, el, formatDate, initSessionNav } from '../ui.js';

// --- DOM handles (checkin.html skeleton) -----------------------------------------
const form = document.querySelector('#checkinForm'); // Admit form.
const eventSelect = document.querySelector('#ciEventSelect'); // Door's event picker.
const tokenInput = document.querySelector('#ciToken'); // Pasted/scanned code field.
const scanBtn = document.querySelector('#scanBtn'); // Camera toggle.
const submitBtn = document.querySelector('#ciSubmit'); // Admit action.
const status = document.querySelector('#ciStatus'); // Loading/scanner announcements.
const resultBox = document.querySelector('#ciResult'); // Verdict surface (success/refusal).
const cameraBox = document.querySelector('#cameraBox'); // Live preview mount.

// Camera state (module-singleton like the rest of the page state).
let cameraStream = null; // Active MediaStream (null when camera off).
let scanTimer = null; // Barcode polling interval (null when off).

// showResult(kind, message): paint the verdict ('success' green / 'error' red box).
function showResult(kind, message) {
  clear(resultBox); // One verdict at a time...
  resultBox.append(el('p', { class: kind === 'success' ? 'success-box' : 'error-box', role: 'alert', text: message })); // ...in the matching surface (server wording verbatim for refusals).
} // End of showResult().

// stopCamera(): release the camera + clear the preview (idempotent).
function stopCamera() {
  clearInterval(scanTimer); // Stop polling...
  scanTimer = null; // ...reset the handle...
  if (cameraStream) { for (const track of cameraStream.getTracks()) track.stop(); cameraStream = null; } // ...hardware off (tracks stopped: indicator light dies)...
  clear(cameraBox); // ...preview unmounted.
  scanBtn.textContent = 'Use camera'; // Button returns to its idle label.
} // End of stopCamera().

// toggleCamera(): start/stop BarcodeDetector scanning (paste remains the fallback everywhere).
async function toggleCamera() {
  if (cameraStream) { stopCamera(); status.textContent = 'Camera off — paste the code instead.'; return; } // Second click toggles off.
  if (!('BarcodeDetector' in window)) { status.textContent = 'Camera scanning is not supported in this browser — paste the code instead.'; return; } // Honest unsupported path (paste always works).
  try { // Camera requires user gesture (this click) + permission...
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); // Rear camera preferred (door phones scan forward naturally).
  } catch { status.textContent = 'Camera unavailable — paste the code instead.'; return; } // Denied/blocked: paste path, no dead end.
  const video = el('video', { class: 'ci-video', autoplay: true, muted: true, playsinline: true }); // Preview element (muted+playsinline: mobile-safe autoplay).
  video.srcObject = cameraStream; // Attach the stream...
  video.muted = true; // ...property belt-and-braces (attribute alone doesn't mute in all browsers)...
  cameraBox.append(video); // ...mount the preview...
  await video.play().catch(() => {}); // ...start rendering (failure just means preview-less polling still runs... detect needs frames, so failures surface as no-captures).
  const detector = new window.BarcodeDetector(); // Native decoder (Chrome/Edge; detect() rejects on unsupported formats — guarded below).
  scanBtn.textContent = 'Stop camera'; // Toggle affordance while live.
  status.textContent = 'Scanning… hold the guest’s QR in frame.'; // Door instruction.
  scanTimer = setInterval(async () => { // Poll frames for a code...
    try { // Detection can reject transiently (no code in frame is success-empty, not an exception, in most Chromium builds — catch anyway).
      const codes = await detector.detect(video); // Decode the current frame...
      const raw = codes?.[0]?.rawValue; // ...first code's text...
      if (raw) { tokenInput.value = raw; stopCamera(); status.textContent = 'Code captured — tap Check in ticket.'; tokenInput.focus(); } // ...fill the form + stop (one scan per admission, deliberate).
    } catch { /* transient decode failure: keep polling */ } // End of poll guard.
  }, 300); // 300ms cadence (battery-friendly door scanning).
} // End of toggleCamera().

// main(): staff guard, event loading, form wiring.
async function main() {
  initSessionNav(document.querySelector('#sessionNav')); // Header auth state.
  const user = getUser(); // Stored profile...
  if (!user) { location.href = '/login.html'; return; } // Anonymous: door work needs an account.
  if (user.role !== 'staff') { // Wrong role: explain in place (API would 403 any submit anyway)...
    showResult('error', 'Door check-in is for staff accounts. Log in with a staff account to admit tickets.'); // ...honest surface...
    submitBtn.disabled = true; scanBtn.disabled = true; // ...controls inert (no misleading half-working form).
    status.textContent = ''; // No loading pretense.
    return; // Done (no API calls wasted).
  } // End of role guard.
  try { // Load published events for the door picker...
    const { events } = await api.listEvents(); // Public list (staff sees the same catalogue)...
    eventSelect.append(...events.map((event) => el('option', { value: event.id, text: `${event.title} — ${formatDate(event.startsAt)}` }))); // ...one option per event.
    status.textContent = events.length === 0 ? 'No published events to check in for yet.' : 'Choose the event, then scan or paste a ticket code.'; // Door-ready guidance.
  } catch (error) { // Load failure (dead session handled by api 401-clear + this branch)...
    status.textContent = `Could not load events: ${error.message}`; // ...honest inline failure.
    if (error.code === 'UNAUTHENTICATED' || error.status === 401) location.href = '/login.html'; // Dead session: re-login (after showing why).
    return; // No events, no door work possible.
  } // End of events load.
  scanBtn.addEventListener('click', toggleCamera); // Camera toggle wiring.
  form.addEventListener('submit', async (submitEvent) => { // Admit attempt...
    submitEvent.preventDefault(); // JS owns the flow.
    const token = tokenInput.value.trim(); // Presented code (outer whitespace from scans/pastes trimmed)...
    const eventId = eventSelect.value; // ...for the chosen door...
    if (!token) { showResult('error', 'Paste or scan a ticket code first.'); tokenInput.focus(); return; } // ...required both...
    if (!eventId) { showResult('error', 'Choose the event at this door first.'); eventSelect.focus(); return; } // ...before any network call.
    submitBtn.disabled = true; // One admission at a time...
    const idleLabel = submitBtn.textContent; // ...label to restore...
    submitBtn.textContent = 'Checking…'; // ...working label.
    try { // Verify+admit via the seam (signature, event, state machine server-side).
      const admitted = await api.checkIn({ token, eventId }); // The verdict payload...
      showResult('success', `Checked in: ${admitted.quantity} × ticket for ${admitted.eventTitle ?? 'this event'} (ref ${admitted.reference}) at ${admitted.checkedInAt ? formatDate(admitted.checkedInAt) : 'just now'}.`); // Green confirmation with the facts.
      tokenInput.value = ''; // Clear for the next guest...
      tokenInput.select(); // ...selected-ready (next scan/paste replaces instantly)...
      tokenInput.focus(); // ...and focused (door speed matters).
    } catch (error) { // Refusals carry the teachable message (invalid/duplicate/wrong-event/state)...
      showResult('error', error.message); // ...verbatim server copy (incl. first-scan time on duplicates).
      tokenInput.select(); // Next code replaces the refused text in one paste/scan.
    } finally { // Either way...
      submitBtn.disabled = false; // ...the door can admit the next guest...
      submitBtn.textContent = idleLabel; // ...label restored.
    } // End of attempt cleanup.
  }); // End of submit wiring.
} // End of main().

main(); // Boot (async; failures handled inside).
window.addEventListener('beforeunload', stopCamera); // Release the camera on navigation (polite hardware citizenship).
