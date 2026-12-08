// =============================================================================
// VibeGate · src/jobs/maintenance.js · Build 8 — expiry sweeps (S10 + offers)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: periodically (and on demand in tests) expire the two
// kinds of stale holds — LAPSED WAITLIST OFFERS (seatService.expireOffers)
// and PENDING BOOKINGS older than their hold (bookingService.
// expirePendingBookings) — releasing seats onward to the waitlist each time.
// Tests call runOnce() directly with a fake clock; the server starts the
// interval in startServer(). One sweep = offers first (their deadlines are
// the older promises), then bookings (whose releases may mint fresh offers).
// =============================================================================

// systemClock — default time source (production wall clock).
import { systemClock } from '../lib/clock.js';

// PENDING_HOLD_MS — the shared pending-hold budget (bookingService owns the constant).
import { PENDING_HOLD_MS } from '../services/bookingService.js';

// DEFAULT_INTERVAL_MS: production sweep cadence (once a minute — expiries are
// minute-scale concerns; the lazy paths in pay/accept cover exact deadlines).
const DEFAULT_INTERVAL_MS = 60_000;

// createMaintenanceJob({bookingService, seatService, clock, holdMs, intervalMs, onError}):
// build a sweeper over the injected services. runOnce is the testable unit;
// start/stop manage the production interval (start returns the stop function).
export function createMaintenanceJob({ bookingService, seatService, clock = systemClock, holdMs = PENDING_HOLD_MS, intervalMs = DEFAULT_INTERVAL_MS, onError } = {}) {
  let timer = null; // Active interval handle (null when stopped — start/stop are idempotent).

  // runOnce(): one full sweep; resolves a small report {expiredOfferIds, expiredReferences}.
  async function runOnce() {
    const expiredOffers = await seatService.expireOffers(); // 1) Lapsed offers first (release + pass onward inside).
    const expiredBookings = await bookingService.expirePendingBookings({ at: clock.now(), holdMs }); // 2) Stale pending bookings (CAS-cancel + release + offer).
    return { expiredOfferIds: expiredOffers.map((entry) => entry.id), expiredReferences: expiredBookings.map((booking) => booking.reference) }; // Report ids/refs only (logs/tests observe without booking payloads).
  } // End of runOnce().

  // start(ms?): begin periodic sweeps; returns stop(). Safe to call twice (second is a no-op returning the same stop).
  function start(ms = intervalMs) {
    if (timer) return stop; // Already running: hand back the existing stop (never stack intervals).
    timer = setInterval(() => { // Periodic sweep...
      runOnce().catch((error) => { // ...failures are logged, never crash the server...
        if (onError) onError(error); // ...via the injected reporter when provided...
        else console.error('[maintenance] sweep failed:', error); // ...else stderr (a missed sweep retries next tick; lazily-expired paths still guard reads).
      }); // End of catch.
    }, ms); // End of interval scheduling.
    timer.unref?.(); // Don't keep the process alive solely for sweeps (server's own listener keeps it up; tests can exit).
    return stop; // The stop handle (also exposed below for server close wiring).
  } // End of start().

  // stop(): cancel the interval (idempotent — safe from server close + tests).
  function stop() {
    if (timer) clearInterval(timer); // Cancel pending sweeps...
    timer = null; // ...reset the handle (start() may run again after stop).
  } // End of stop().

  return { runOnce, start, stop }; // The job interface (tests use runOnce; server.js uses start/stop).
} // End of createMaintenanceJob().
