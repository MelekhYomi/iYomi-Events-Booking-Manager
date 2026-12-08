// =============================================================================
// VibeGate · test/sorting.test.js · Build 2
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove OUR mergeSort — correct order, STABILITY (equal
// keys keep original order), and non-mutation. Note: the built-in array
// sort is used nowhere in this file either; expected orders are written
// out by hand, and the large-input check verifies "sorted + same items"
// directly instead of comparing against the runtime's sort.
// Run: npm test
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// describe/it — node:test suite/case structure.
import { describe, it } from 'node:test';
// mergeSort — the hand-written sort (src/domain/sorting.js) under test.
import { mergeSort } from '../src/domain/sorting.js';

// Suite: mergeSort's contract, promise by promise.
describe('mergeSort', () => {
  // Case: with no comparator, numbers come back ascending (defaultCompare).
  it('sorts numbers ascending by default', () => {
    assert.deepEqual(mergeSort([5, 2, 9, 1, 5, 6]), [1, 2, 5, 5, 6, 9]); // Hand-written expected order, duplicates kept (5 appears twice in, twice out).
  }); // End of case.

  // Case: with no comparator, strings come back in < / > order.
  it('sorts strings ascending by default', () => {
    assert.deepEqual(mergeSort(['banana', 'apple', 'cherry']), ['apple', 'banana', 'cherry']); // Alphabetical by code point via the default comparator.
  }); // End of case.

  // Case: degenerate inputs work — and still return a copy, never the same array.
  it('handles empty and single-item arrays, always returning a new array', () => {
    const empty = []; // An empty input array to identify by reference.
    const single = [42]; // A one-element input array to identify by reference.
    assert.deepEqual(mergeSort(empty), []); // Empty in → empty out.
    assert.deepEqual(mergeSort(single), [42]); // Single in → the same single value out.
    assert.notEqual(mergeSort(empty), empty); // The result is a COPY (different array object) — callers can never mutate the input through it.
    assert.notEqual(mergeSort(single), single); // Same copy guarantee for the single-item base case.
  }); // End of case.

  // Case: already-sorted and reverse-sorted inputs both come out sorted.
  it('handles sorted and reverse-sorted inputs', () => {
    assert.deepEqual(mergeSort([1, 2, 3, 4]), [1, 2, 3, 4]); // Already sorted stays sorted (merge halves agree throughout).
    assert.deepEqual(mergeSort([4, 3, 2, 1]), [1, 2, 3, 4]); // Fully reversed is fully inverted by the merges.
  }); // End of case.

  // Case: THE stability proof — equal keys keep their ORIGINAL relative order.
  // Input interleaves key 2 (a, c, e) and key 1 (b, d); a stable sort by key
  // must yield b, d (key 1, original order) then a, c, e (key 2, original order).
  it('is stable: equal keys keep their original order', () => {
    const people = [ // Five items, only two distinct keys — stability is the only thing deciding within-key order.
      { key: 2, id: 'a' }, // First key-2 item in the input.
      { key: 1, id: 'b' }, // First key-1 item.
      { key: 2, id: 'c' }, // Second key-2 item.
      { key: 1, id: 'd' }, // Second key-1 item.
      { key: 2, id: 'e' }, // Third key-2 item.
    ]; // End of fixture.
    const sorted = mergeSort(people, (x, y) => x.key - y.key); // Sort by key ONLY — ids play no part, so any within-key order change exposes instability.
    assert.deepEqual(sorted.map((p) => p.id), ['b', 'd', 'a', 'c', 'e']); // Key-1 pair keeps b-before-d; key-2 triple keeps a-c-e: stable, exactly as required.
  }); // End of case.

  // Case: a custom comparator fully controls direction (descending here).
  it('orders by a custom comparator (descending)', () => {
    assert.deepEqual(mergeSort([1, 5, 3], (a, b) => b - a), [5, 3, 1]); // Swapped operands → descending.
  }); // End of case.

  // Case: the input array is NEVER mutated — same items, same order, after sorting.
  it('does not change the original array', () => {
    const original = [3, 1, 2]; // The array we hand over...
    const snapshot = [...original]; // ...photographed first (shallow copy of the order).
    mergeSort(original); // Sort it (result deliberately discarded — we test the INPUT's fate).
    assert.deepEqual(original, snapshot); // Input still [3, 1, 2]: mergeSort sorted copies/slices only.
  }); // End of case.

  // Case: a large deterministic input comes out sorted with nothing lost/added.
  // (Deterministic LCG pseudo-random — no Math.random, so failures reproduce.)
  it('sorts a large deterministic input without losing or duplicating items', () => {
    let seed = 42; // LCG state — fixed seed, fixed sequence, reproducible test.
    const nextValue = () => { // Advance the generator and yield the next pseudo-random 0–99 value.
      seed = (seed * 1103515245 + 12345) % 2147483648; // Classic glibc LCG constants; the sequence is fully determined by the seed.
      return seed % 100; // Fold into a small range so duplicates occur (sorting must handle equal keys).
    }; // End of generator.
    const data = Array.from({ length: 500 }, nextValue); // 500 values from the generator (Array.from calls nextValue 500 times).
    const sorted = mergeSort(data, (a, b) => a - b); // Our sort, ascending.
    assert.equal(sorted.length, data.length); // Nothing lost or invented: same count out as in.
    for (let i = 1; i < sorted.length; i += 1) { // Walk every adjacent pair...
      assert.ok(sorted[i - 1] <= sorted[i], `out of order at ${i}: ${sorted[i - 1]} > ${sorted[i]}`); // ...each pair must be non-decreasing (the definition of ascending order).
    } // End of pairwise check.
    const counts = new Map(); // Multiset fingerprint of the INPUT: value -> occurrences.
    for (const value of data) counts.set(value, (counts.get(value) ?? 0) + 1); // Count every input value (?? 0 handles first sight).
    for (const value of sorted) counts.set(value, (counts.get(value) ?? 0) - 1); // Cancel each output occurrence against the input counts...
    for (const remaining of counts.values()) assert.equal(remaining, 0); // ...every count must land on exactly zero: same multiset in and out.
  }); // End of case.

  // Case: non-array input is a programming error, refused loudly (TypeError).
  it('rejects non-array input', () => {
    assert.throws(() => mergeSort('not-an-array'), TypeError); // A string is iterable but NOT an array — mergeSort must refuse it, not guess.
  }); // End of case.
}); // End of suite.
