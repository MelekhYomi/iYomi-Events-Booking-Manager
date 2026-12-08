// =============================================================================
// VibeGate · src/lib/rateLimit.js · Build 9 — per-IP attempt throttling
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: a tiny sliding-window limiter for the two endpoints an
// attacker would hammer — POST login (credential stuffing) and POST checkin
// (QR guessing). State is in-memory per process (honest scope for a class
// deployment: a restart resets counters; a multi-instance deployment would
// need a shared store — noted, not hidden). check() is the whole API:
// routes call it, and on `allowed:false` answer 429 RATE_LIMITED upstream.
// =============================================================================

// createRateLimiter({limit, windowMs, now}): build an isolated limiter instance.
// limit = max attempts per window per key; windowMs = sliding window size;
// now = injectable ms clock (tests pin time; production = Date.now).
export function createRateLimiter({ limit = 10, windowMs = 60_000, now = Date.now } = {}) {
  if (!Number.isInteger(limit) || limit < 1) throw new TypeError('rate limit must be a positive whole number'); // Misconfiguration fails loud at wiring time.
  if (!Number.isFinite(windowMs) || windowMs <= 0) throw new TypeError('rate limit window must be a positive duration'); // Same for the window.
  const hitsByKey = new Map(); // key (e.g. "login:1.2.3.4") -> attempt timestamps still inside the window.

  // prune(timestamps, at): drop entries at/past the window edge (strictly older than windowMs).
  function prune(timestamps, at) {
    return timestamps.filter((ts) => at - ts < windowMs); // Keep only attempts younger than the window.
  } // End of prune().

  return { // The limiter interface routes consume.
    // check(key): record one attempt; verdict {allowed, remaining, retryAfterSeconds}.
    check(key) {
      const at = now(); // One instant for prune+record consistency.
      const recent = prune(hitsByKey.get(key) ?? [], at); // This key's in-window attempts...
      if (recent.length >= limit) { // Window already full: refuse WITHOUT recording (refusals must not extend their own lockout)...
        hitsByKey.set(key, recent); // ...persist the pruned list (memory hygiene)...
        return { allowed: false, remaining: 0, retryAfterSeconds: Math.max(1, Math.ceil((recent[0] + windowMs - at) / 1000)) }; // Retry hint = when the OLDEST in-window attempt ages out (≥1s always).
      } // End of refusal branch.
      recent.push(at); // Record this attempt inside the window...
      hitsByKey.set(key, recent); // ...and store it back.
      return { allowed: true, remaining: limit - recent.length, retryAfterSeconds: 0 }; // Allowed, with headroom reported (debugging/tests).
    }, // End of check().
    // reset(key?): forget one key (tests) or everything (no arg). Production routes never call this.
    reset(key) {
      if (key === undefined) hitsByKey.clear(); // Full reset...
      else hitsByKey.delete(key); // ...or one key's history.
    }, // End of reset().
  }; // End of limiter interface.
} // End of createRateLimiter().

// clientKey(request, prefix): the rate-limit bucket key for a request.
// Uses the TCP peer address ONLY: X-Forwarded-For is client-spoofable unless
// a trusted proxy is configured (we have none) — trusting it would let an
// attacker rotate fake IPs and skip the limit entirely.
export function clientKey(request, prefix) {
  const ip = request.socket?.remoteAddress ?? 'unknown'; // Direct peer (loopback in tests/dev).
  return `${prefix}:${ip}`; // Namespaced per endpoint kind (login vs checkin budgets are independent).
} // End of clientKey().
