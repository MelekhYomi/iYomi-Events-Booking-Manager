// =============================================================================
// VibeGate · src/http/guards.js · Build 7 — authentication vs authorization
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: turn the Authorization header into a trusted actor, and
// gate routes by ROLE. Authentication = WHO are you? (valid signed token).
// Authorization = WHAT may you do? (your role, checked HERE on the server —
// hiding a button in the page is politeness, not security). Guards know
// HTTP + tokens only; ownership ("is it YOURS?") stays in the services.
// =============================================================================

// DomainError — guard refusals: UNAUTHENTICATED 401 / FORBIDDEN 403 (shell map).
import { DomainError } from '../domain/errors.js';

// verifyToken — HS256 verification (lib/token.js); null = invalid for any reason.
import { verifyToken } from '../lib/token.js';

// createGuards({ authSecret, now }): build the guard trio for a secret.
// The factory shape lets tests inject a known secret + clock (expiry cases).
export function createGuards({ authSecret, now = Date.now }) {
  // bearerToken(request): extract the "Bearer <token>" credential, or null.
  function bearerToken(request) {
    const header = request.headers.authorization; // Node lower-cases header names; value is a string when present.
    const match = typeof header === 'string' ? /^Bearer\s+(.+)$/i.exec(header) : null; // Scheme is case-insensitive per RFC; token is the rest.
    return match ? match[1].trim() : null; // Trimmed credential, or null when absent/malformed.
  } // End of bearerToken().

  // optionalUser(request): actor-or-null. No header = anonymous (null).
  // A PRESENT but invalid/expired token is an ERROR (not anonymous) — quietly
  // downgrading a bad token to anonymous would mask expired-session bugs.
  function optionalUser(request) {
    const token = bearerToken(request); // Credential if any...
    if (!token) return null; // ...absent: anonymous visitor (public reads allowed).
    const claims = verifyToken(token, authSecret, { now }); // Verify signature+alg+expiry (null on ANY problem)...
    if (!claims) throw new DomainError('UNAUTHENTICATED', 'Your session is not valid. Log in again.'); // ...present-but-bad: 401 with a re-login hint.
    return { id: claims.sub, role: claims.role, email: claims.email }; // The actor object services consume (id is the join key everywhere).
  } // End of optionalUser().

  // requireUser(request): authentication mandatory — actor or 401.
  function requireUser(request) {
    const user = optionalUser(request); // May throw (bad token) or return null (absent)...
    if (!user) throw new DomainError('UNAUTHENTICATED', 'Log in first'); // ...absent is the 401 here.
    return user; // Authenticated actor.
  } // End of requireUser().

  // requireRole(request, ...roles): authentication + role membership.
  // FORBIDDEN (403) not UNAUTHENTICATED when logged in but wrong role —
  // the client IS known; it just may not do this (attendee creating events).
  function requireRole(request, ...roles) {
    const user = requireUser(request); // 401s propagate (absent/bad token).
    if (!roles.includes(user.role)) { // Authenticated, wrong role...
      throw new DomainError('FORBIDDEN', `Only ${roles.join(' or ')} accounts can do that`); // ...403 naming the allowed roles.
    } // End of role guard.
    return user; // Authenticated AND authorised for this verb.
  } // End of requireRole().

  return { optionalUser, requireUser, requireRole }; // The guard trio routes wire in.
} // End of createGuards().
