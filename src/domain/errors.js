// VibeGate domain errors.
//
// One error type for every expected business failure (bad input, sold out,
// not found, invalid state...). `code` is stable and machine-readable —
// later builds map each code to an HTTP status in exactly one place.
// `message` is for humans. Nothing outside the domain should ever print a
// raw stack trace to a user as a substitute for one of these.

export class DomainError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}
