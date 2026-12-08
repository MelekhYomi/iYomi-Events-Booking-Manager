// =============================================================================
// VibeGate · test/waitlistQueue.test.js · Build 1
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove the linked-list FIFO queue honours its contract —
// first-in-first-out order, empty-queue behaviour, and correct reuse after
// draining completely (the tail-pointer bug class). Run: npm test
// =============================================================================

// assert — Node's strict assertions: every failed assert fails its test.
import assert from 'node:assert/strict';
// describe/it — node:test's structure: a suite (`describe`) of cases (`it`).
import { describe, it } from 'node:test';
// Queue — the class under test, imported from the domain (never copied here).
import { Queue } from '../src/domain/waitlistQueue.js';

// Suite: every Queue behaviour, grouped so failures point at a contract.
describe('Queue (linked list)', () => {
  // Case: a brand-new queue is empty in every observable way.
  it('starts empty', () => {
    const q = new Queue(); // A fresh queue: head = tail = null, size = 0.
    assert.equal(q.size, 0); // Size reads 0 immediately (the O(1) counter starts honest).
    assert.equal(q.isEmpty, true); // The convenience getter agrees.
    assert.equal(q.peek(), undefined); // Peeking at nobody returns undefined (never throws).
    assert.equal(q.dequeue(), undefined); // Dequeuing from empty returns undefined (the Array.shift-on-[] convention).
  }); // End of case.

  // Case: entries come out in exactly the order they went in (FIFO).
  it('is first-in-first-out', () => {
    const q = new Queue(); // Fresh queue for this case (tests never share state).
    q.enqueue('efua'); // Efua arrives first → front of the line.
    q.enqueue('segun'); // Segun arrives second → behind Efua.
    q.enqueue('ibrahim'); // Ibrahim arrives third → back of the line.
    assert.equal(q.size, 3); // Three arrivals → size 3.
    assert.equal(q.peek(), 'efua'); // Peek shows the FRONT (Efua) without removing her.
    assert.equal(q.dequeue(), 'efua'); // First out is Efua — first in, first served.
    assert.equal(q.dequeue(), 'segun'); // Second out is Segun — order preserved.
    assert.equal(q.peek(), 'ibrahim'); // Ibrahim is now at the front.
    assert.equal(q.size, 1); // One person remains.
  }); // End of case.

  // Case: after the LAST person leaves, the queue must accept new arrivals
  // correctly. This is the classic linked-list bug: if dequeue forgets to
  // reset #tail to null when the list empties, the next enqueue chains onto
  // a detached node and peek() loses the newcomer forever.
  it('still works after the queue drains completely', () => {
    const q = new Queue(); // Fresh queue.
    q.enqueue('a'); // One arrival...
    assert.equal(q.dequeue(), 'a'); // ...and they leave — the queue is now empty (head and tail must BOTH reset).
    assert.equal(q.size, 0); // Counter agrees: empty.
    q.enqueue('b'); // A newcomer after the drain (the moment a stale tail would corrupt).
    assert.equal(q.peek(), 'b'); // The newcomer IS the front (proves the tail reset worked).
    assert.equal(q.dequeue(), 'b'); // And they leave normally.
    assert.equal(q.dequeue(), undefined); // Drained again: empty dequeue is still undefined, not a crash.
  }); // End of case.

  // Case: interleaving arrivals and departures preserves relative order.
  it('interleaved enqueue/dequeue keeps order', () => {
    const q = new Queue(); // Fresh queue.
    q.enqueue(1); // Line: [1]
    q.enqueue(2); // Line: [1, 2]
    assert.equal(q.dequeue(), 1); // Serve 1 → line: [2]
    q.enqueue(3); // New arrival joins the BACK → line: [2, 3] (behind 2, not ahead).
    assert.deepEqual(q.toArray(), [2, 3]); // Snapshot front-first proves the order [2, 3].
    assert.equal(q.dequeue(), 2); // Serve 2 next (not the later arrival 3).
    assert.equal(q.dequeue(), 3); // Finally 3.
  }); // End of case.
}); // End of suite.
