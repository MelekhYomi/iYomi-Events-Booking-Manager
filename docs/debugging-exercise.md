# Debugging exercise — Build 8 write-up

*The brief's `docs/debugging-exercise.md` handout was not in the shipped
docs pack, so this file documents our own real debugging exercise from
Build 7 (the only genuine production-style bug this project has produced
so far), written in the method the course teaches: reproduce → isolate →
hypothesise → fix → regression-proof. Swap/extend with the instructor
handout when it is issued.*

## Symptom

First live checkout against the real API (Build 7 browser E2E): paying
with a valid test card failed with **`paymentToken is required`**, even
though the card form was fully filled and validated client-side.

## Reproduction

1. `npm start`, sign up as attendee, open any published event.
2. Select tickets → Book → fill the card form (`4242 4242 4242 4242`,
   future expiry, any CVC) → Pay.
3. Result: `Payment failed: paymentToken is required` (402-path copy in
   the UI; HTTP 400 VALIDATION from the server).

Deterministic: every checkout failed identically, while the same flow
via `tests/frontendApi.test.js` (Node, calling `api.pay(ref, 'tok_success')`
with a literal string) passed.

## Isolation

- Server side was innocent: `bookingService.pay` requires a non-empty
  `paymentToken` and the request body genuinely lacked it — `curl`-level
  repro with `{}` confirmed `VALIDATION` (correct server behaviour).
- Client side: the submit handler maps card digits to a token via
  `api.SUCCESS_TOKEN` / `api.DECLINED_TOKEN` (Build 6 mock exported both).
- The Build 7 `public/js/api.js` rewrite (mock → fetch) reimplemented the
  functions but **dropped the two exported constants**. So
  `api.SUCCESS_TOKEN === undefined`, JSON serialisation silently omitted
  `paymentToken: undefined`, and the server's (correct) validation fired.

## Fix

Export `SUCCESS_TOKEN`/`DECLINED_TOKEN` from the fetch `api.js` (one-line
constants, matching the mock gateway's spellings), restoring the Build 6
page contract the checkout was written against.

## Regression proof

- `test/frontendApi.test.js` now asserts both constants' exact values
  (the test that previously used literals and therefore missed it).
- Live re-run: same browser flow → `You're booked!` with reference, then
  My Tickets shows the paid booking.

## Lessons recorded

1. A seam swap (mock → fetch) must preserve *exports*, not just functions
   — page code legitimately reaches for sibling constants.
2. `JSON.stringify` silently dropping `undefined` fields turns a wiring
   bug into a downstream server validation error that points at the
   wrong layer. (Our server is right to require the token; the client
   was wrong to send nothing.)
3. Tests over the seam with literals can give false confidence — the
   contract test now pins the constants the pages actually consume.
4. Rendering every build in a real browser (our standing practice) is
   what caught this class of bug; the automated suite stayed green
   throughout.
