# VibeGate — Refund Policy

_Last updated: 16 December 2026 · Implemented in `src/domain/` (refund policy) and
`src/services/bookingService.js`; demonstrated by `npm run demo:build8`._

## 1. Refund amounts (paid bookings)

Refunds are a pure function of the time between the cancellation and the event start:

| Time until event start | Refund |
|---|---:|
| **7 days or more** | **100%** of the ticket price |
| **2 days or more** | **50%** of the ticket price |
| **Under 2 days** | **0%** (cancellation accepted, no refund) |
| **Event already started** | Refusal with `EVENT_STARTED` (no cancellation) |

- **Boundaries belong to the better tier** — exactly 7 days earns 100%, exactly 2 days
  earns 50%.
- All money is held and refunded in **whole cents**; refund totals are floored to whole
  cents so no fractional cent can appear.

## 2. How a refund happens

1. The attendee opens **My Tickets** and chooses *Cancel*.
2. The app shows a **live refund quote** (policy computed from the current time) before
   anything is committed.
3. On confirmation, a **compare-and-set (CAS) booking transition** (`paid → refunded`)
   runs exactly once: double-clicks, retries, and concurrent requests cannot refund
   twice or release the same seat twice.
4. The seat returns to its tier's availability exactly once; if a waitlist exists, the
   head of the FIFO queue is offered it for **15 minutes**.

## 3. Holds, expiry, and waitlist offers (no charge to cancel)

- A **pending** (unpaid) booking holds its seats for **15 minutes**. It can be cancelled
  freely, and it expires automatically afterwards — no money was ever captured.
- A **waitlist offer** also lasts 15 minutes. Declining or letting it expire passes the
  seat to the next person in line; it is not a paid booking, so nothing is refunded.

## 4. Non-refundable situations

- Tickets already **checked in** (`checked_in` is a final state) — no refund after
  admission.
- Bookings in final states `cancelled` or `refunded` — cannot be refunded again.
- Events that have **started** — cancellation itself is refused (`EVENT_STARTED`).

## 5. Money in this demo

Payments and refunds are **simulated** by the mock gateway: no card is charged and no
real money moves. Refund amounts are still computed by the real policy code above, so
the ledger behaviour is identical to what a live payment provider would execute.

## 6. Waitlist fairness (related rule)

Sold-out tiers use a strict FIFO queue. Offered seats are reserved in the tier's `sold`
count immediately, so direct bookings cannot steal a seat that is already offered to
someone in line.
