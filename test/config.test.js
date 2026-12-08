// =============================================================================
// VibeGate · test/config.test.js · Build 3
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove PORT parsing (config.js) — defaults, valid values,
// and loud startup failure (RangeError) on garbage. Run: npm test
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// describe/it — node:test suite/case structure.
import { describe, it } from 'node:test';
// parsePort + PORT — the pure parser under test and its already-applied result.
import { PORT, parsePort } from '../src/config.js';

// Suite: parsePort's contract, value by value.
describe('config PORT parsing', () => {
  // Case: absent/empty env -> the documented default 3000 (not Number('')===0).
  it('defaults to 3000 when absent or empty', () => {
    assert.equal(parsePort(undefined), 3000); // Unset variable.
    assert.equal(parsePort(''), 3000); // Set-but-empty variable (common in CI templates).
  }); // End of case.

  // Case: ordinary valid values pass through as numbers, bounds included.
  it('accepts valid ports including the bounds', () => {
    assert.equal(parsePort('8080'), 8080); // Typical explicit port (string env -> number).
    assert.equal(parsePort('0'), 0); // 0 is legal TCP ("any free port") — tests/hosts rely on it.
    assert.equal(parsePort('65535'), 65535); // Maximum legal TCP port.
  }); // End of case.

  // Case: garbage/non-integer/out-of-range -> RangeError at startup (fail loud, fail early).
  it('rejects garbage, fractions and out-of-range values', () => {
    assert.throws(() => parsePort('abc'), RangeError); // Not a number at all (Number -> NaN -> not integer).
    assert.throws(() => parsePort('30.5'), RangeError); // Fractional port does not exist.
    assert.throws(() => parsePort('-1'), RangeError); // Negative.
    assert.throws(() => parsePort('65536'), RangeError); // One past the maximum.
    assert.throws(() => parsePort('3000x'), RangeError); // Trailing junk (Number -> NaN; NOT parseInt's silent 3000).
  }); // End of case.

  // Case: the exported PORT is itself a valid port (the import already validated it).
  it('exports a valid PORT', () => {
    assert.ok(Number.isInteger(PORT)); // Whole number...
    assert.ok(PORT >= 0 && PORT <= 65535); // ...inside the legal range (in tests: whatever the env said, default 3000).
  }); // End of case.
}); // End of suite.
