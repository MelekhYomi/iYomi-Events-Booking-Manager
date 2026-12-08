// =============================================================================
// VibeGate · src/services/authService.js · Build 7 — accounts (signup/login/me)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: S01's rules. Signup validates + hashes + stores an
// account and issues a signed token; login verifies WITHOUT leaking whether
// the email exists (same error, dummy-hash timing for unknown emails);
// me() resolves a token's subject back to the public user. Passwords are
// hashed by lib/password.js, tokens signed by lib/token.js — this service
// orchestrates, stores via the injected repository, and NEVER returns the
// password hash in any response (publicUser whitelists fields).
// =============================================================================

// DomainError — auth refusals carry codes (EMAIL_TAKEN 409, INVALID_CREDENTIALS 401...).
import { DomainError } from '../domain/errors.js';

// newId — account primary keys.
import { newId } from '../domain/ids.js';

// hashPassword/verifyPassword — scrypt hashing + constant-time checking (lib/password.js).
import { hashPassword, verifyPassword } from '../lib/password.js';

// signToken — HS256 minting (lib/token.js); the secret arrives via injection.
import { signToken } from '../lib/token.js';

// requireText — shared field rule (name/email presence).
import { requireText } from '../domain/validation.js';

// ROLES: the three account kinds (attendee buys, organizer publishes, staff checks in).
export const ROLES = ['attendee', 'organizer', 'staff'];

// EMAIL_PATTERN: deliberately simple address sanity (one @, a dot after it,
// no whitespace) — deliverability is the mailer's problem, format is ours.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// TOKEN_TTL_SECONDS: login token lifetime (8 hours — a day of class/demo, not forever).
const TOKEN_TTL_SECONDS = 8 * 60 * 60;

// publicUser(record): the ONLY user shape that may leave this service.
// Whitelist by construction: id/name/email/role — passwordHash can never leak through here.
function publicUser({ id, name, email, role }) {
  return { id, name, email, role }; // Fresh object with exactly the public fields.
} // End of publicUser().

// createAuthService({repository, authSecret, now, tokenTtlSeconds}): build the service.
// authSecret (≥16 chars, enforced by token.js) comes from config/server wiring;
// now/tokenTtl are injectable for deterministic expiry tests.
export function createAuthService({ repository, authSecret, now = Date.now, tokenTtlSeconds = TOKEN_TTL_SECONDS }) {
  // issue(user): the {token, user} pair every successful signup/login returns.
  function issue(user) {
    return {
      token: signToken({ sub: user.id, role: user.role }, authSecret, { expiresInSeconds: tokenTtlSeconds, now }), // Signed claims: WHO (sub) + ROLE (guards read role from the token — role changes need re-login, by design).
      user: publicUser(user), // Public profile alongside.
    }; // End of issued pair.
  } // End of issue().

  // dummyHash: a real scrypt hash of a fake password, minted lazily once —
  // login verifies against it for UNKNOWN emails so response timing matches
  // the wrong-password path (no free account-existence oracle via stopwatch).
  let dummyHash; // Lazily-initialised cached hash (undefined until first login).

  return { // The service interface routes call.
    // signup(input): create an account, return {token, user} (S01).
    async signup(input) {
      if (input === null || typeof input !== 'object' || Array.isArray(input)) { // Body shape first (same guard as other services).
        throw new DomainError('VALIDATION', 'Request body must be a JSON object'); // 400 on scalars/arrays/null.
      } // End of shape guard.
      const name = requireText(input.name, 'name'); // Display name required (trimmed by the shared rule).
      const email = requireText(input.email, 'email').toLowerCase(); // Normalised identity: case never creates two accounts ("Ada@X" == "ada@x").
      if (email.length > 254 || !EMAIL_PATTERN.test(email)) { // RFC-ish length cap + shape check.
        throw new DomainError('VALIDATION', 'email must be a valid address'); // 400 — malformed addresses never reach storage.
      } // End of email format guard.
      const { password } = input; // Raw password read (NOT requireText: passwords are never trimmed).
      if (typeof password !== 'string' || password.length < 8 || password.length > 200) { // S01's rule (≥8) + a sane ceiling against abuse.
        throw new DomainError('VALIDATION', 'password must be 8 to 200 characters'); // 400 — message states the rule.
      } // End of password guard.
      const role = input.role ?? 'attendee'; // Default role for plain visitors (organizer/staff are explicit choices).
      if (!ROLES.includes(role)) { // Role whitelist — never trust a client-invented role string.
        throw new DomainError('VALIDATION', `role must be one of ${ROLES.join(', ')}`); // 400 listing legal roles.
      } // End of role guard.
      if (await repository.findUserByEmail(email)) { // Already registered? (friendly pre-check; the UNIQUE constraint backstops races below).
        throw new DomainError('EMAIL_TAKEN', 'That email is already registered'); // 409 (shell map) — S01's duplicate rule.
      } // End of duplicate pre-check.
      const user = { id: newId(), name, email, role, passwordHash: await hashPassword(password) }; // The account record: HASHED password only (raw password dies here).
      try { // Persist...
        await repository.insertUser(user); // ...through the repository (copies in/out; UNIQUE email enforced).
      } catch (error) { // Two simultaneous signups with one email: both passed the pre-check...
        if (/UNIQUE/i.test(String(error.message))) { // ...the constraint decided — translate to the same friendly code.
          throw new DomainError('EMAIL_TAKEN', 'That email is already registered'); // Identical outcome to the pre-check path (no oracle difference).
        } // End of uniqueness translation.
        throw error; // Anything else is a real failure — surface it (500 via shell).
      } // End of insert guard.
      return issue(user); // Signed token + public profile (auto-logged-in after signup, S01).
    }, // End of signup.

    // login(input): verify credentials, return {token, user} (S01).
    // EVERY failure is the same INVALID_CREDENTIALS + message — unknown
    // email, wrong password, missing fields — so the endpoint cannot be used
    // to enumerate accounts. (Missing fields are NOT VALIDATION here, deliberately.)
    async login(input) {
      const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : ''; // Normalised like signup ('' when absent/non-string).
      const password = typeof input?.password === 'string' ? input.password : ''; // Raw password ('' when absent — verification will fail uniformly below).
      const user = email ? await repository.findUserByEmail(email) : undefined; // Lookup only for a present email...
      dummyHash ??= await hashPassword('not-a-real-password'); // ...mint the timing-equaliser hash once (first login pays one extra hash).
      const ok = await verifyPassword(password, user?.passwordHash ?? dummyHash); // ALWAYS run scrypt (real hash or dummy) — timing matches either way.
      if (!user || !ok) { // Unknown email OR wrong password OR bare-row user (no hash): indistinguishable outside...
        throw new DomainError('INVALID_CREDENTIALS', 'Wrong email or password'); // ...one code, one message (S01). Bare rows have passwordHash null -> dummy path -> !user? user exists (bare) but ok=false -> same error. Correct.
      } // End of credential guard.
      return issue(user); // Signed token + public profile.
    }, // End of login.

    // me(userId): resolve a verified token's subject to the public profile.
    async me(userId) {
      const user = await repository.findUserById(userId); // Token subject -> stored account...
      if (!user) throw new DomainError('UNAUTHENTICATED', 'Log in again'); // ...(deleted account / stale token): re-login required.
      return publicUser(user); // Whitelisted profile (hash never leaves).
    }, // End of me.
  }; // End of the service interface.
} // End of createAuthService().
