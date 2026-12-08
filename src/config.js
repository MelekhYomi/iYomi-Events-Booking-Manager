// =============================================================================
// VibeGate · src/config.js · Build 3
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: read environment configuration ONCE, validate it, and
// export plain values the server uses. Secrets (auth/ticket signing) and the
// database path arrive in Builds 5/7/9 — deliberately NOT here yet, so this
// Build's config surface stays exactly as small as this Build's needs.
// =============================================================================

// parsePort(value): turn an env value into a valid TCP port number.
// undefined/'' -> the default 3000 (local development convention, and the
// port docs/api-examples.md assumes). Anything else must be a whole number
// in 0..65535 (0 = "any free port", which tests use via listen(0) directly).
export function parsePort(value) {
  if (value === undefined || value === '') return 3000; // Absent/empty env -> default 3000 (Number('') would be 0 — a silent footgun avoided explicitly).
  const port = Number(value); // Env vars are strings ("8080"); convert once, here.
  if (!Number.isInteger(port) || port < 0 || port > 65535) { // NaN ("abc"), fractions ("30.5"), negatives and >65535 all land here.
    throw new RangeError('PORT must be an integer between 0 and 65535'); // RangeError: configuration is a programming/ops error — fail at startup, loudly, before listening.
  } // End of validation.
  return port; // A trustworthy port number.
} // End of parsePort().

// PORT: the server's listen port, validated at import time (a bad PORT
// crashes startup immediately with the RangeError above — never half-way).
export const PORT = parsePort(process.env.PORT); // Read PORT from the environment (hosting platforms inject it), defaulting inside parsePort.

// fileURLToPath — resolve the default database file relative to THIS module (not cwd).
import { fileURLToPath } from 'node:url';

// DEFAULT_DATABASE_PATH: <project root>/data/ticketing.db (src/../data/...).
// data/ is git-ignored (.gitignore) — the file is local state, never source.
const DEFAULT_DATABASE_PATH = fileURLToPath(new URL('../data/ticketing.db', import.meta.url));

// DATABASE_PATH: env override (tests/deployments) or the default file above.
// Build 5: the SQLite file the server persists to, so data survives restarts.
export const DATABASE_PATH = process.env.DATABASE_PATH || DEFAULT_DATABASE_PATH;

// AUTH_SECRET: the HMAC key signing login tokens (Build 7).
// From the environment in any real deployment (≥16 chars, see token.js).
// MAY be undefined here: server.js then mints a random per-boot secret
// (logins die on restart — acceptable for class demos, loud in the logs).
export const AUTH_SECRET = process.env.AUTH_SECRET || undefined;

// TICKET_SECRET: the SEPARATE HMAC key signing QR ticket tokens (Build 9).
// Deliberately independent from AUTH_SECRET: leaking/comparing one signing
// key must never let an attacker forge the other kind of token.
export const TICKET_SECRET = process.env.TICKET_SECRET || undefined;
