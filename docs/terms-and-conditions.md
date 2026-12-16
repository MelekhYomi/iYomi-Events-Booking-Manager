# VibeGate — Terms and Conditions

_Last updated: 16 December 2026 · Applies to <https://vgevents.vercel.app/> and any
deployment of this repository._

## 1. Nature of the service

VibeGate is an **educational capstone demonstration** of an event ticketing and booking
system, built for assessment. It is not a commercial ticketing platform. By using it you
agree to these terms.

## 2. No real transactions

- All payments and refunds are **simulated** (mock gateway). No card is charged, no
  money moves, and **card numbers are never transmitted or stored** — the card field in
  the demo checkout is illustrative only.
- Tickets issued by the demo have **no cash value** and grant no entry to any real event.
- The card number printed in the walkthroughs (`4242 4242 4242 4242`) is a public test
  number for the mock flow.

## 3. Public demo credentials and acceptable use

- The judge accounts and passwords published in `README.md` and `SUBMISSION.md` exist so
  instructors can assess every role **without signing up**. They are intentionally public.
- You agree to use them only for evaluation/demonstration, and **not** to:
  abuse rate limits or attempt denial-of-service, attempt to access other users' data,
  inject malicious content into events/tickets, or misrepresent demo tickets as real.
- Accounts and data on the live demo may be **reset or deleted at any time** (cold-start
  re-seeding); do not treat it as durable storage.

## 4. Availability

The live demo runs on serverless infrastructure with **ephemeral, in-memory state**:
sessions and bookings reset on cold starts, and uptime is best-effort. The authoritative,
durable copy of the system is the GitHub repository; local runs with SQLite persist.

## 5. Privacy and data protection

Governed by [`privacy-policy.md`](privacy-policy.md) and
[`data-protection.md`](data-protection.md). In short: minimal data, no trackers, no
third-party sharing, and automatic erasure on the demo instance.

## 6. Refunds (of simulated payments)

Governed by [`refund-policy.md`](refund-policy.md) — time-to-event tiers (100% / 50% /
0%), final states after check-in, and CAS-guarded single refunds.

## 7. Intellectual property

The application code, documentation, and design are the author's coursework submitted to
the course. The underlying assignment brief and instructor reference materials remain
their respective owners'. Reuse of this code outside assessment is permitted for
learning purposes with attribution.

## 8. Liability

The software is provided **"as is"**, without warranty of any kind. To the extent
permitted by law, the author is not liable for any claims arising from use of the demo,
including lost demo data, inability to access the site, or reliance on simulated tickets
or payments.

## 9. Contact

Questions or issues: <https://github.com/MelekhYomi/iYomi-Events-Booking-Manager>.
