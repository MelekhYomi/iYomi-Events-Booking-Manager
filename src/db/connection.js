// =============================================================================
// VibeGate · src/db/connection.js · Build 5 — opening the SQLite database
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: open a node:sqlite database correctly EVERY time —
// foreign keys actually enforced (SQLite needs an explicit PRAGMA per
// connection or FKs are silently ignored), schema applied idempotently,
// and (for real files) WAL + busy-timeout so readers/writers coexist.
// ':memory:' databases vanish on close (tests); file paths persist (server).
// =============================================================================

// mkdirSync — create the data directory for a file database when missing.
import { mkdirSync } from 'node:fs';

// readFileSync — load schema.sql text once at module import (below).
import { readFileSync } from 'node:fs';

// dirname — the directory part of a database file path (to mkdir it).
import { dirname } from 'node:path';

// DatabaseSync — Node 22.13+'s built-in synchronous SQLite driver (no packages).
import { DatabaseSync } from 'node:sqlite';

// SCHEMA: the DDL text, read once. readFileSync on a module-relative URL so
// it works from any cwd (the path is anchored to THIS file, not the shell).
const SCHEMA = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

// IN_MEMORY: the magic path for a throwaway database that dies on close.
export const IN_MEMORY = ':memory:';

// openDatabase(path): open + configure + schema-apply a database.
// Default is a fresh in-memory DB. File paths get their directory created,
// WAL journaling (readers don't block the single writer) and a 5s busy
// timeout (a second process waits for locks instead of failing instantly).
export function openDatabase(path = IN_MEMORY) {
  if (path !== IN_MEMORY) mkdirSync(dirname(path), { recursive: true }); // File DB: ensure data/ exists before SQLite tries to create the file.
  const db = new DatabaseSync(path); // Open the database (created empty if the file/path is new; ':memory:' is always fresh).
  db.exec('PRAGMA foreign_keys = ON;'); // REQUIRED per connection: without this, REFERENCES clauses are decoration and dangling FKs insert happily.
  if (path !== IN_MEMORY) { // File-backed only (WAL is meaningless for :memory:)...
    db.exec('PRAGMA journal_mode = WAL;'); // ...WAL: concurrent readers + one writer without blocking each other.
    db.exec('PRAGMA busy_timeout = 5000;'); // ...wait up to 5s for a lock instead of erroring SQLITE_BUSY under contention.
  } // End of file-only pragmas.
  db.exec(SCHEMA); // Apply the schema (IF NOT EXISTS everywhere: safe on every open, including existing populated files).
  // Backward-compatible migrations: CREATE TABLE IF NOT EXISTS never adds
  // columns to existing tables, so each later-Build column is added here when
  // missing (PRAGMA table_info lists real columns). Seeded/older DB files
  // upgrade in place with data intact.
  const columnExists = (table, column) => db.prepare(`PRAGMA table_info(${table})`).all().some((row) => row.name === column); // Table-suffix interpolation is safe: table names below are OUR constants, never user input.
  if (!columnExists('users', 'password_hash')) db.exec('ALTER TABLE users ADD COLUMN password_hash TEXT'); // Build 7: scrypt hashes for accounts.
  if (!columnExists('bookings', 'checked_in_at')) db.exec('ALTER TABLE bookings ADD COLUMN checked_in_at TEXT'); // Build 9: door-admission stamps.
  return db; // The ready-to-use connection (repository prepares its statements on it).
} // End of openDatabase().
