# VibeGate — Privacy Policy

_Last updated: 16 December 2026 · Applies to the VibeGate demo at
<https://vgevents.vercel.app/> and any local copy of this repository._

VibeGate is an educational capstone project. This policy explains, in plain terms,
what the application stores, what it deliberately does **not** collect, and where the
data lives.

## 1. What we collect

| Data | Why | Where it lives |
|---|---|---|
| Account: email address, display name, role (organizer / attendee / staff) | Login, authorization, showing “who booked” | SQLite locally (`data/`, gitignored); in-memory on the serverless demo |
| Password | Verified with **scrypt** (per-user salt); the plain password is never stored | Only the scrypt hash, same store as above |
| Bookings: event, tier, quantity, amount in whole cents, status, timestamps, 15-minute hold expiry | Ticketing core function | Same store |
| Waitlist entries: queue position, offer expiry | FIFO seat offers | Same store |
| Check-in records: ticket reference, event, timestamp, staff member | Door admission and duplicate refusal | Same store |
| Session token (HS256, in browser `localStorage`) | Keeping you signed in | Your browser only; signed with a server secret, not readable by third parties |
| Signed QR payload | Ticket verification | Encoded in the ticket image/text you already hold |

## 2. What we do NOT collect

- **No card numbers.** Payments are mocked: the UI sends only a mock payment token;
  card details never reach the API (see `src/lib/mockPaymentGateway.js`).
- **No cookies** — sessions use `localStorage`, not cookies.
- **No analytics, trackers, ads, or third-party scripts** on application pages.
  The only external resource in the whole product is the Scalar renderer loaded by the
  documentation page `/docs.html` from a CDN; application pages run under a strict
  same-origin Content-Security-Policy.
- **No email, SMS, or push notifications** — the app never contacts you outside the
  page you are looking at.
- **No precise location** — only the city/venue text organizers type for their events.
- **No data is sold or shared with third parties.**

## 3. Where the data is stored

- **Local runs:** a SQLite file in the repository's `data/` directory. It is
  `.gitignore`d and is never committed.
- **Live demo (Vercel):** in-memory per server instance. State **resets on every cold
  start**, which means demo accounts and bookings do not survive indefinitely — this is
  the trade-off for a zero-infrastructure submission (see `docs/deployment.md`).

## 4. Retention and deletion

- Local: delete the `data/` folder to remove everything at once.
- Live demo: data disappears automatically on the next cold start; no backup exists.
- As the data subject you may request deletion at any time by opening a GitHub issue on
  the repository; for the live demo, simply stop using the instance (it self-purges).

## 5. Security of the data

Passwords are hashed with scrypt; sessions are HS256-signed tokens; QR tickets are
signed with a separate secret; every protected route performs role checks; rate
limiting and security headers/CSP are enabled. See
[`docs/data-protection.md`](data-protection.md) and
[`docs/security-checklist.md`](security-checklist.md).

## 6. Children

The demo is coursework and is not directed at children; the public judge credentials
exist solely so instructors can assess it.

## 7. Changes and contact

If this policy changes, the updated version lands in this file with a new date.
Questions: open an issue at <https://github.com/MelekhYomi/iYomi-Events-Booking-Manager>.
