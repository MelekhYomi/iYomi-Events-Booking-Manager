// =============================================================================
// VibeGate · src/domain/errors.js · Build 1
// -----------------------------------------------------------------------------
// COMMENTING STANDARD (applies to every file, every Build):
//   Every meaningful line is commented — what the line does, what it
//   represents, and (where it matters) WHY it is written that way.
//   Blank lines and lone closing braces are the only lines without a
//   comment, because a comment there would hide the code, not explain it.
// =============================================================================

// One error type for every expected business failure (bad input, sold out,
// not found, invalid state...). This header is the file's job description:
// the domain never throws a barestring/Error for a business rule, and it
// never prints a raw stack trace to a user as a substitute for one of these.

// Export the class so every other domain file can `import { DomainError }`.
export class DomainError extends Error { // DomainError IS an Error (real stack, `instanceof Error` works) plus a stable code.
  constructor(code, message, details = {}) { // Build one error: `code` = machine-readable reason, `message` = human text, `details` = optional structured extras (defaults to {} so `err.details` is always safe to read).
    super(message); // Hand `message` to Error so `.message`, `.stack` and console printing behave normally.
    this.name = 'DomainError'; // Label the error so logs show "DomainError" instead of the generic "Error".
    this.code = code; // Store the stable code (e.g. 'VALIDATION', 'SOLD_OUT') — later Builds map this ONE field to an HTTP status.
    this.details = details; // Store extras (which field failed, how many seats were left...) without changing the error shape.
  } // End of constructor — the class needs nothing else: one shape for every expected failure.
} // End of DomainError class.
