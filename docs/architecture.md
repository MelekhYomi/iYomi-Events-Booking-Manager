# VibeGate architecture

*Written in Build 3, maintained every Build after. The diagrams are the
contract; the tables underneath them say where each box lives in this
repository today and which file is the source of truth when they disagree
with anything else.*

## Layers

```mermaid
flowchart TB
  routes[HTTP routes] --> services[Services]
  services --> rules[Domain rules]
  services --> repositories[Repositories]
  repositories --> data[(Data store)]
```

- **Routes** may translate HTTP requests and responses; they may not contain business rules or access data directly.
- **Services** may coordinate domain rules and repositories; they may not depend on HTTP details or call routes.
- **Domain rules** may validate and apply business rules; they may not perform I/O or depend on services, repositories, or routes.
- **Repositories** may read and write data; they may not make business decisions or call services, rules, or routes.
- **Data store** holds persisted data; it may not call application layers.

Nothing calls upwards: routes → services → (rules, repositories) → data.
`src/server.js` is the one composition root allowed to wire layers together
(it constructs objects and injects them; it decides no rules).

### Where each layer lives in VibeGate

| Layer | Folder / files | Arrived |
|---|---|---|
| Routes (HTTP shell) | `src/http/app.js` (dispatch, JSON, static files, error shape), `src/http/router.js` (method+path matching) | Build 3 |
| Routes (API endpoints) | `src/http/routes.js` — registers REST endpoints on the router, translates HTTP ↔ services only | Build 4 |
| Services | `src/services/` — coordinates domain rules + a repository passed in as an argument (never imported directly) | Build 4 |
| Domain rules | `src/domain/` — `inventory.js`, `validation.js`, `eventSearch.js`, `sorting.js`, `waitlistQueue.js`, `bookingStateMachine.js` (pure: no I/O, no HTTP) | Builds 1–3 |
| Repositories | `src/repositories/` — `memory.js` (Build 4), `sqlite.js` (Build 5); same interface, services unchanged | Builds 4–5 |
| Data store | In-memory Maps (Builds 1–4) → SQLite file `data/ticketing.db` (Build 5, git-ignored) | Build 5 |
| Outside services | `src/lib/` — mock payment gateway incl. refunds (Builds 4/8), password/token signing (Builds 7/9), controllable clock (Build 8) | Builds 4–9 |
| Jobs | `src/jobs/maintenance.js` — offer-lapse + pending-expiry sweeps (interval started in `server.js`) | Build 8 |
| Composition root | `src/server.js` (`createVibeGateServer`, `startServer`), `src/config.js` (validated `PORT`) | Build 3 |

### HTTP shell contract (Build 3, `src/http/app.js`)

- Every error, whatever its cause, is `{"error":{"code","message"}}` — no
  HTML error pages for API callers, and a stack trace never reaches a client.
- `DomainError` codes map to HTTP statuses in exactly one place
  (`STATUS_BY_CODE` in `app.js`): `VALIDATION`/`INVALID_JSON`/`INVALID_PATH`
  → 400, `NOT_FOUND` → 404, `SOLD_OUT`/`INVALID_STATE`/`INVALID_TRANSITION`/
  `NOT_SOLD_OUT` → 409, unmapped codes → 400, unexpected errors → a generic,
  leak-free 500 `INTERNAL_ERROR`.
- Unknown `/api/...` paths → JSON 404. Unknown page paths → static file from
  `public/` (extensionless paths map to `.html`) or the same JSON 404.
- Static files can never escape `public/`: lexical containment (resolved
  path under the root) **and** realpath containment (symlinks resolved, then
  re-checked) must both pass, or the answer is a silent 404.
- Handlers receive `{ request, params, query, body }` and return
  `{ status, body }` (or a raw body for a 200). Routes contain no rules.

## Data model

```mermaid
erDiagram
  USERS ||--o{ EVENTS : organizes
  USERS ||--o{ BOOKINGS : makes
  EVENTS ||--o{ TICKET_TIERS : offers
  TICKET_TIERS ||--o{ BOOKINGS : reserves
  TICKET_TIERS ||--o{ WAITLIST_ENTRIES : queues_for
  USERS ||--o{ WAITLIST_ENTRIES : waits_on

  USERS {
    string id PK
    string name
    string email
    string role
  }
  EVENTS {
    string id PK
    string organizer_id FK
    string title
    string city
    string venue
    datetime starts_at
    string status
  }
  TICKET_TIERS {
    string id PK
    string event_id FK
    string name
    integer price_cents
    integer capacity
    integer sold
  }
  BOOKINGS {
    string id PK
    string user_id FK
    string tier_id FK
    string reference
    integer quantity
    integer amount_cents
    string status
    datetime created_at
  }
  WAITLIST_ENTRIES {
    string id PK
    string tier_id FK
    string event_id FK
    string user_id FK
    integer quantity
    string status
    datetime created_at
    datetime offered_at
    datetime offer_expires_at
    string booking_reference
  }
```

Notes that the diagrams cannot say:

- **Money is whole cents** (`price_cents`, `amount_cents`) — integers only,
  everywhere, in every layer. `500000` kobo displays as ₦5,000.
- `TICKET_TIERS.sold` is the contested counter: Build 5 protects it with
  `CHECK (sold >= 0 AND sold <= capacity)` plus one atomic reservation
  UPDATE, so the last seat goes to exactly one buyer (S08).
- `BOOKINGS.reference` is the human-facing code (8 readable symbols, no
  0/O or 1/I) with a UNIQUE index — the O(1) lookup key from Build 1.
- `EVENTS.status` is a two-state toggle (`draft` ↔ `published`, S04);
  a draft is invisible on the public list.
- `USERS.role` is one of `attendee`, `organizer`, `staff` (enforced
  server-side from Build 7; the column exists from the first schema).
- `WAITLIST_ENTRIES` (Build 8): one row per queue attempt. An `offered`
  row holds its seats **inside `ticket_tiers.sold`** (reserved at offer
  time), so capacity arithmetic never special-cases holds; accepting
  converts the hold into a normal `pending` booking (fresh 15-minute
  payment hold). Lifecycle moves are compare-and-set transitions in both
  repositories — exactly one caller wins each move, which is what makes
  seat release exactly-once under concurrent cancel/expire/accept races.
- Refunds (Build 8): `refunded` is a terminal booking status reached only
  via CAS from `paid`; the refund amount is policy-derived at cancel time
  (`src/domain/refundPolicy.js`) and returned on the cancel response —
  it is deliberately not a stored column (the quote endpoint recomputes
  it with the same pure function, so preview and outcome cannot drift).

## Booking life cycle

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> paid
  pending --> cancelled
  paid --> checked_in
  paid --> refunded
  paid --> cancelled
  cancelled --> [*]
  refunded --> [*]
  checked_in --> [*]
```

The diagram's source of truth in code is `BOOKING_TRANSITIONS` in
`src/domain/bookingStateMachine.js` (frozen data, exhaustively tested in
`test/bookingStateMachine.test.js`). In table form:

| From | Allowed moves | Meaning |
|---|---|---|
| `pending` | `paid`, `cancelled` | Unpaid: pay (Build 4), or cancel/expire (Builds 4/8) |
| `paid` | `checked_in`, `refunded`, `cancelled` | Admit at the door (Build 9), refund/cancel per policy (Build 8) |
| `cancelled` | — final | Nothing leaves: paying it is `INVALID_TRANSITION` |
| `refunded` | — final | Money returned, seats released exactly once |
| `checked_in` | — final | A second scan is a duplicate (Build 9) |

Enforced moves arrive with their Builds: pay/cancel-unpaid (Build 4),
expiry + refunds (Build 8), check-in (Build 9). Until then the machine
exists, is tested, and refuses illegal moves for any caller that asks
(`canTransition` / `assertTransition`).
