// Build 1: the linked-list FIFO queue.
// enqueue/dequeue/peek/size must stay correct in order — and each is O(1)
// because we keep head+tail pointers instead of Array.shift().

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Queue } from '../src/domain/waitlistQueue.js';

describe('Queue (linked list)', () => {
  it('starts empty', () => {
    const q = new Queue();
    assert.equal(q.size, 0);
    assert.equal(q.isEmpty, true);
    assert.equal(q.peek(), undefined);
    assert.equal(q.dequeue(), undefined);
  });

  it('is first-in-first-out', () => {
    const q = new Queue();
    q.enqueue('efua');
    q.enqueue('segun');
    q.enqueue('ibrahim');
    assert.equal(q.size, 3);
    assert.equal(q.peek(), 'efua');
    assert.equal(q.dequeue(), 'efua');
    assert.equal(q.dequeue(), 'segun');
    assert.equal(q.peek(), 'ibrahim');
    assert.equal(q.size, 1);
  });

  it('still works after the queue drains completely', () => {
    const q = new Queue();
    q.enqueue('a');
    assert.equal(q.dequeue(), 'a');
    assert.equal(q.size, 0);
    // The tail pointer must have been reset, or this enqueue would chain
    // onto a detached node and peek() would miss it.
    q.enqueue('b');
    assert.equal(q.peek(), 'b');
    assert.equal(q.dequeue(), 'b');
    assert.equal(q.dequeue(), undefined);
  });

  it('interleaved enqueue/dequeue keeps order', () => {
    const q = new Queue();
    q.enqueue(1);
    q.enqueue(2);
    assert.equal(q.dequeue(), 1);
    q.enqueue(3);
    assert.deepEqual(q.toArray(), [2, 3]);
    assert.equal(q.dequeue(), 2);
    assert.equal(q.dequeue(), 3);
  });
});
