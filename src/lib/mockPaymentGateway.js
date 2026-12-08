// =============================================================================
// VibeGate · src/lib/mockPaymentGateway.js · Build 4 — pretend payments
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: stand in for a real payment provider. No real money
// moves, and — critically — it NEVER sees a card number: in a real shop the
// browser sends card details straight to the provider and receives a TOKEN;
// our API only ever passes that token along. The mock token decides the
// outcome: 'tok_success' charges, anything else (incl. 'tok_declined') is
// declined. charge() is IDEMPOTENT per idempotencyKey: a repeated success
// with the same key returns the ORIGINAL charge instead of charging again
// (declines are not remembered, so the attendee can retry with another card).
// =============================================================================

// newId — mint unique charge ids (crypto UUIDs; prefixed "ch_" below).
import { newId } from '../domain/ids.js';

// SUCCESS_TOKEN: the one mock token that pays (the demo/API-examples token).
export const SUCCESS_TOKEN = 'tok_success';

// DECLINED_TOKEN: the token that always declines (named for readability in
// tests/demos — note ANY token other than SUCCESS_TOKEN declines too).
export const DECLINED_TOKEN = 'tok_declined';

// createMockPaymentGateway({ delayMs }): build a mock provider instance.
// delayMs optionally simulates provider latency (Build 5's oversell demo
// uses it to widen race windows honestly); production default is instant.
// Each instance keeps its OWN charge ledger + count (tests stay isolated).
export function createMockPaymentGateway({ delayMs = 0 } = {}) {
  const chargesByKey = new Map(); // idempotencyKey -> successful charge result (successes only; declines never stored).
  const refundsByKey = new Map(); // idempotencyKey -> successful refund result (Build 8: refunds idempotent per booking too).
  let chargeCount = 0; // How many times money was ACTUALLY taken (test observable: idempotent replays must not increment).
  let refundCount = 0; // How many refunds ACTUALLY issued (same observability for the cancel flow).

  return { // The gateway interface bookingService depends on (a real provider would expose the same shape).
    // charge({ amountCents, paymentToken, idempotencyKey }): attempt payment.
    // Resolves {status:'succeeded', chargeId, amountCents} on success, or
    // {status:'declined', reason} on decline — DECLINE IS A RESULT, not a
    // throw: the service translates it into the PAYMENT_DECLINED API error.
    async charge({ amountCents, paymentToken, idempotencyKey } = {}) {
      if (delayMs > 0) await new Promise((resolvePromise) => setTimeout(resolvePromise, delayMs)); // Optional simulated latency (race demos/tests); skipped entirely at delayMs=0.
      const previous = chargesByKey.get(idempotencyKey); // Idempotency replay? (Same key = same logical payment attempt, e.g. a retried request.)
      if (previous) return previous; // Return the ORIGINAL charge — money is taken exactly once per key, however often charge() is retried.
      if (paymentToken !== SUCCESS_TOKEN) { // The mock's whole decision rule: only tok_success pays; declined/unknown/garbage tokens decline.
        return { status: 'declined', reason: 'Card declined' }; // A result, not a throw — the caller decides the API error (booking stays pending).
      } // End of decline branch.
      chargeCount += 1; // Real (mock) money moves NOW — count it exactly here, once per unique successful key.
      const result = { status: 'succeeded', chargeId: `ch_${newId()}`, amountCents }; // The charge receipt: provider-style id + the amount taken (whole cents).
      chargesByKey.set(idempotencyKey, result); // Remember by key BEFORE returning, so any concurrent replay finds it (single-threaded JS: this set is atomic with the check above).
      return result; // Hand back the receipt.
    }, // End of charge().

    // refund({amountCents, chargeId, idempotencyKey}): give money back (Build 8).
    // Idempotent per key exactly like charge(): a retried cancel-refund returns
    // the ORIGINAL refund instead of paying out twice. Always succeeds in the
    // mock (a real provider could decline/fail — the service treats a throw
    // here as a failed cancellation and surfaces it).
    async refund({ amountCents, chargeId, idempotencyKey } = {}) {
      if (delayMs > 0) await new Promise((resolvePromise) => setTimeout(resolvePromise, delayMs)); // Same simulated latency knob as charge().
      const previous = refundsByKey.get(idempotencyKey); // Replay check (same logical refund attempt keyed by booking reference).
      if (previous) return previous; // Original refund returned — money moves once per key.
      refundCount += 1; // A real (mock) payout happens now, counted once.
      const result = { status: 'refunded', refundId: `re_${newId()}`, amountCents, chargeId: chargeId ?? null }; // Receipt: refund id + amount + originating charge.
      refundsByKey.set(idempotencyKey, result); // Remember BEFORE returning (single-threaded check-set atomicity, as charge()).
      return result; // Hand back the receipt.
    }, // End of refund().

    // chargeCount (getter): successful charges taken by THIS gateway instance.
    // Exists for tests ("paying twice charged once") — production code never reads it.
    get chargeCount() {
      return chargeCount; // The private counter, read-only to the outside.
    }, // End of chargeCount getter.

    // refundCount (getter): successful refunds issued by this instance (tests).
    get refundCount() {
      return refundCount; // The private refund counter, read-only outside.
    }, // End of refundCount getter.
  }; // End of the gateway interface.
} // End of createMockPaymentGateway().
