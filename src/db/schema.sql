-- =============================================================================
-- VibeGate · src/db/schema.sql · Build 5 — the SQLite schema
-- -----------------------------------------------------------------------------
-- COMMENTING STANDARD (SQL edition): every table/constraint says what it
-- represents and WHY it exists (see src/domain/errors.js for the standard).
-- connection.js runs this file on EVERY database open; every statement is
-- IF NOT EXISTS, so re-running it on a populated database changes nothing.
-- The rules that must never break live HERE as constraints, so even a bug
-- in JavaScript cannot store a booking for a nonexistent tier, sell more
-- seats than a tier holds, or persist fractional money.
-- =============================================================================

-- People. Build 4's x-user-id callers are not real user rows yet, so the
-- repository inserts a BARE row (id only, rest NULL) the first time an id is
-- seen (INSERT OR IGNORE) to satisfy foreign keys; Build 7 signup fills in
-- name/email/role/password_hash for real. Nullable-by-design until then:
-- UNIQUE email still allows many NULL emails in SQLite (NULLs never equal).
CREATE TABLE IF NOT EXISTS users (
  id     TEXT PRIMARY KEY,                                        -- The identity: account id (bare rows pre-Build 7, real accounts after).
  name   TEXT,                                                    -- Display name (NULL for bare pre-signup rows).
  email  TEXT UNIQUE,                                             -- Login email (NULL until signup; UNIQUE among real accounts).
  role   TEXT CHECK (role IN ('attendee', 'organizer', 'staff')), -- One of the three roles; NULL passes CHECK (unknown != wrong).
  password_hash TEXT                                              -- scrypt$<salt>$<hash> (Build 7); NULL for bare rows. NEVER return this via the API.
);

-- Events. organizer_id is a real FK into users (bare rows make it satisfiable).
CREATE TABLE IF NOT EXISTS events (
  id            TEXT PRIMARY KEY,                                                         -- Server-minted event id (UUID text).
  organizer_id  TEXT NOT NULL REFERENCES users (id),                                      -- Owning organizer (ownership checks compare this).
  title         TEXT NOT NULL CHECK (length(trim(title)) > 0),                            -- Non-blank title, enforced by the DB too.
  city          TEXT NOT NULL CHECK (length(trim(city)) > 0),                             -- Non-blank city (search/filter key).
  venue         TEXT NOT NULL DEFAULT '',                                                 -- Optional venue, '' when unknown.
  starts_at     TEXT NOT NULL,                                                            -- ISO-8601 start instant (canonical from domain requireDate).
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published'))    -- Two visibility states only (S04 toggle).
);

-- Ticket tiers. price_cents/capacity have TYPE+range checks because SQLite is
-- dynamically typed: typeof(...)='integer' rejects 10.5 and '500' at the door.
-- sold carries the last line of defence against overselling (see CHECK below).
CREATE TABLE IF NOT EXISTS ticket_tiers (
  id           TEXT PRIMARY KEY,                                                            -- Server-minted tier id.
  event_id     TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,                     -- Parent event; deleting an event deletes its tiers.
  name         TEXT NOT NULL CHECK (length(trim(name)) > 0),                               -- Non-blank tier name ("General", "VIP").
  price_cents  INTEGER NOT NULL CHECK (typeof(price_cents) = 'integer' AND price_cents >= 0), -- Whole cents only, never negative/fractional.
  capacity     INTEGER NOT NULL CHECK (typeof(capacity) = 'integer' AND capacity >= 1),    -- At least one seat.
  sold         INTEGER NOT NULL DEFAULT 0,                                                  -- Seats taken so far (the contested counter).
  CHECK (sold >= 0 AND sold <= capacity)                                                    -- HARD WALL: sold can never exceed capacity, whatever the app does.
);

-- Bookings. reference is UNIQUE (the human code can never be issued twice);
-- quantity mirrors the domain's 1..10 rule; status mirrors the Build 3 machine.
-- charge_id/paid_at stay NULL until payment (Build 4 fields, persisted now);
-- cancelled_at stays NULL until Build 8's refund-aware cancel sets it.
CREATE TABLE IF NOT EXISTS bookings (
  id            TEXT PRIMARY KEY,                                                                   -- Server-minted booking id.
  reference     TEXT NOT NULL UNIQUE,                                                             -- 8-symbol human code (door/API lookup key).
  user_id       TEXT NOT NULL REFERENCES users (id),                                              -- The attendee who booked (bare row ensured by repo).
  event_id      TEXT NOT NULL REFERENCES events (id),                                             -- The event booked (Build 9 door/event matching).
  tier_id       TEXT NOT NULL REFERENCES ticket_tiers (id),                                       -- The tier whose seats this holds.
  quantity      INTEGER NOT NULL CHECK (typeof(quantity) = 'integer' AND quantity BETWEEN 1 AND 10), -- Domain cap, doubled by the DB.
  amount_cents  INTEGER NOT NULL CHECK (typeof(amount_cents) = 'integer' AND amount_cents >= 0), -- Whole cents charged (tier price × quantity).
  status        TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'cancelled', 'refunded', 'checked_in')), -- The five machine states, exactly.
  charge_id     TEXT,                                                                             -- Mock gateway receipt id after payment (NULL while pending).
  created_at    TEXT NOT NULL,                                                                    -- ISO creation instant (Build 8 expiry ages from this).
  paid_at       TEXT,                                                                             -- ISO payment instant (NULL until paid).
  cancelled_at  TEXT,                                                                             -- ISO cancellation instant (NULL until cancelled; set from Build 8).
  checked_in_at TEXT                                                                              -- ISO door-admission instant (NULL until staff check-in; Build 9).
);

-- Waitlist entries (Build 8). One row per (attendee, tier) attempt: waiting in
-- line, then offered (seats held under a deadline), then accepted/expired/
-- declined. Offered seats are RESERVED in ticket_tiers.sold at offer time,
-- so capacity arithmetic everywhere else stays the plain sold counter.
CREATE TABLE IF NOT EXISTS waitlist_entries (
  id                TEXT PRIMARY KEY,                                                                  -- Server-minted entry id.
  tier_id           TEXT NOT NULL REFERENCES ticket_tiers (id),                                      -- Tier being queued for.
  event_id          TEXT NOT NULL REFERENCES events (id),                                            -- Its event (denormalised for ticket screens).
  user_id           TEXT NOT NULL REFERENCES users (id),                                             -- Attendee in line (bare-row ensured like bookings).
  quantity          INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),                              -- Seats wanted (mirrors the booking cap).
  status            TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'offered', 'accepted', 'expired', 'declined')), -- Lifecycle (compare-and-set transitions only).
  created_at        TEXT NOT NULL,                                                                   -- ISO queue-join instant (FIFO order = rowid/insertion).
  offered_at        TEXT,                                                                            -- ISO offer-made instant (NULL until offered).
  offer_expires_at  TEXT,                                                                            -- ISO offer deadline (NULL until offered).
  booking_reference TEXT                                                                             -- Booking minted on accept (NULL until then; plain text, no FK — set after booking insert).
);

-- Indexes for the three hot lookups (FK columns): tiers-of-an-event,
-- bookings-of-a-tier (oversell row counts), bookings-of-a-user (my tickets).
CREATE INDEX IF NOT EXISTS ticket_tiers_event_id ON ticket_tiers (event_id); -- Tiers by event.
CREATE INDEX IF NOT EXISTS bookings_tier_id ON bookings (tier_id);           -- Bookings by tier.
CREATE INDEX IF NOT EXISTS bookings_user_id ON bookings (user_id);           -- Bookings by attendee.
CREATE INDEX IF NOT EXISTS waitlist_tier_id ON waitlist_entries (tier_id);   -- The line for a tier (FIFO head-finding).
CREATE INDEX IF NOT EXISTS waitlist_user_id ON waitlist_entries (user_id);   -- My waitlist entries / offers.
-- Build 10 integrity: at most one ACTIVE entry per attendee+tier. A partial
-- unique index (rather than a table constraint) also upgrades pre-Build-10
-- database files in place when connection.js reapplies this schema.
CREATE UNIQUE INDEX IF NOT EXISTS waitlist_one_active_per_person
  ON waitlist_entries (tier_id, user_id) WHERE status IN ('waiting', 'offered');
