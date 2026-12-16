# VibeGate — Data Protection

_Last updated: 16 December 2026 · Companion to [`privacy-policy.md`](privacy-policy.md);
controls inventoried in [`security-checklist.md`](security-checklist.md)._

How the capstone protects the data it does hold, end to end.

## 1. Data inventory (what exists, in one place)

| Category | Fields | Store |
|---|---|---|
| Accounts | email, display name, role, scrypt password hash (per-user salt) | SQLite (`data/`, local) / in-memory (demo) |
| Events & tiers | title, description, city, venue, start/end times, prices in cents, capacity, publish state | same |
| Bookings | reference (O(1) lookup), event, tier, quantity, amount cents, state (`pending → paid → refunded` / `checked_in`), hold expiry | same |
| Waitlist | FIFO position, offer expiry, offer state | same |
| Check-ins | ticket reference, event, timestamp, admitting staff member | same |

Nothing else is persisted. There are no cookies, no analytics events, no third-party
data shares, and no card numbers anywhere in the pipeline (the mock gateway is
token-only by design).

## 2. Transport and hosting

- The live site is served over **HTTPS** by Vercel (TLS terminated at the host; the app
  itself does not terminate TLS — documented in README → *Known scope and limitations*).
- Local development runs on loopback (`http://localhost:3000`).

## 3. Secrets handling

- `AUTH_SECRET` (sessions) and `TICKET_SECRET` (QR signing) are read from environment
  variables. They are **never committed**: the repository ships `.env.example` with
  placeholder names only, and `.gitignore` blocks `.env`, `*.db`, `data/`, and
  `node_modules`.
- If a secret is unset, a **random per-instance secret** is generated — safe default
  (sessions/QRs simply reset with the instance), never a hard-coded fallback.
- The two secrets must be different values; docs explain how to generate them.

## 4. Access control

- **Authentication:** scrypt password verification (cost-tuned, per-user salt).
- **Sessions:** HS256-signed, expiring tokens; logout invalidates the session client-side
  and protected routes reject missing/invalid tokens with `UNAUTHENTICATED`.
- **Authorization:** every protected route checks the actor's role
  (`{id, role}` context) — organizers only mutate their own events, staff only check in,
  attendees only see their own bookings.
- **QR tickets:** payloads are signed with `TICKET_SECRET`; forged or foreign tokens are
  refused, and check-in uses a CAS transition so a ticket admits **exactly once**
  (`ALREADY_CHECKED_IN` on duplicates).

## 5. Application hardening

- Security headers and a strict same-origin **CSP** on application pages (the docs page
  alone may load its renderer from a CDN).
- **Rate limiting** on auth/sensitive endpoints (in-process; resets on restart).
- Input validation at the domain boundary; errors return structured codes, never stacks.
- **Integrity transitions:** booking state changes are compare-and-set — no double
  refund, double seat release, or double check-in is possible under concurrency.

## 6. Retention and deletion

- **Demo (Vercel):** in-memory — all data is destroyed on cold start; nothing survives
  the instance, and no backups exist.
- **Local:** delete the `data/` directory to erase the entire database at once.
- No data leaves the machine/instance except the HTTPS responses to its own users.

## 7. Incident contact

Report a suspected vulnerability by opening a private security advisory or an issue on
<https://github.com/MelekhYomi/iYomi-Events-Booking-Manager>. For this coursework demo,
triage is best-effort by the author.
