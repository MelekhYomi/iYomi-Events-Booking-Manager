# Security checklist (Build 9)

What we protect, and how — each row names the file that implements it, so
an assessor can verify rather than trust.

| Asset | Threat | Protection (where) |
|---|---|---|
| Passwords | Database leak → credential theft | scrypt hash + per-password salt, never stored/returned (`src/lib/password.js`, `authService.publicUser` whitelist) |
| Login sessions | Forged/edited tokens | HS256 signature, alg pinned, constant-time compare, 8h expiry (`src/lib/token.js`, `src/http/guards.js`) |
| Login endpoint | Credential stuffing / account oracle | Uniform `INVALID_CREDENTIALS` (identical body) + dummy-hash timing equalisation; 10/min/IP rate limit → 429 (`authService.login`, `routes.js`, `rateLimit.js`) |
| QR tickets | Forgery (edited/made-up codes) | HMAC-SHA256 signature under a *separate* `TICKET_SECRET`; payload carries only `{ref, iat}` — no PII (`src/lib/ticketToken.js`) |
| Ticket reuse | Photocopied QR admitted twice | CAS `paid → checked_in` (one winner), duplicates refused naming first-scan time (`checkinService`, repository transitions) |
| Wrong-door tickets | Yesterday's/other event's code | Event-match check → `WRONG_EVENT` (`checkinService`) |
| Booking privacy | Reading others' tickets | Owner-only reads; others get 404 (existence hidden) — S13 (`bookingService.getOwnBooking`) |
| Event ownership | Strangers editing publications | Organizer role gate + ownership check → 403 (`routes.js` guards + `eventService.getOwnEvent`) |
| Overselling | 50 buyers, 1 seat | Atomic `reserveSeats` UPDATE + DB CHECK `sold <= capacity` (S08, Build 5) |
| Injection | SQL/XSS via user input | Parameterised `?` queries everywhere (SQLite repo); DOM via `textContent` only, no `innerHTML` (frontend) |
| Browser attacks | Clickjacking, MIME sniff, referrer leak, inline-script XSS | CSP `script-src 'self'` (no inline), `nosniff`, `no-referrer`, `frame-ancestors 'none'` on every response (`securityHeaders.js` via `app.js`) |
| Path traversal | Reading files outside `public/` | Lexical + realpath containment → silent 404 (`app.js servePublicFile`), tested incl. symlink escape |
| Error leakage | Stack traces/internal messages to clients | One error shape `{error:{code,message}}`; unexpected errors collapse to generic 500 (`app.js`) |
| Secrets in git | Committed keys | `.env` git-ignored; `.env.example` documents names only; secrets from env with per-boot random dev fallback + startup warning |

## Honest limitations (demo scope)

- Rate limiting is in-memory per process (resets on restart; multi-instance
  deployments would need a shared store).
- Without `AUTH_SECRET`/`TICKET_SECRET` set, per-boot random secrets are
  used — logins and QRs invalidate on restart (warned at boot).
- No HTTPS termination in-app (TLS belongs to the hosting layer in front).
- Payments are a mock gateway by design: no card numbers ever reach this
  server, and no real money moves.
- **Signup lets anyone choose the `staff` (or `organizer`) role.** Staff can
  check tickets in at any event, so in a real product role assignment would
  be invite/admin-controlled; here it is open on purpose so the capstone can
  be evaluated without user management. The judge accounts are pre-seeded;
  no privilege escalation beyond the role you sign up for is possible.
- The serverless submission deployment uses in-memory storage per instance
  (state resets on cold start; the judge seed re-creates the demo data).

## Pre-demo checks

- [ ] `AUTH_SECRET` and `TICKET_SECRET` set (≥16 chars, different values)
- [ ] `npm test` green (incl. header + rate-limit suites)
- [ ] CI green on GitHub Actions (`.github/workflows/ci.yml`)
- [ ] Scan a paid ticket twice at the door: admit once, duplicate refused with first time
