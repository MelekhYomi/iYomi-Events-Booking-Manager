// =============================================================================
// VibeGate · src/domain/waitlistQueue.js · Build 1
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see errors.js header).
// This file's job: a first-in-first-out (FIFO) waitlist queue.
//
// Why a linked list and not an Array? With an array, dequeue() via
// shift() must move EVERY remaining element one slot left — O(n).
// Here enqueue appends at the tail and dequeue removes at the head: each
// touches exactly one node, so both are O(1), as are peek() and size.
// Keeping BOTH a head and a tail pointer is what makes enqueue O(1)
// instead of "walk to the end of the line" O(n).
// =============================================================================

// One node of the list: a value plus a pointer to the next node.
// This class is file-private (not exported): callers only ever see Queue.
class QueueNode {
  constructor(value) { // Each node wraps one queued entry (e.g. { userId, quantity, joinedAt }).
    this.value = value; // Store the entry itself on the node.
    this.next = null; // Start unlinked; enqueue() wires `next` when a follower arrives.
  } // End of node construction.
} // End of QueueNode.

// The queue itself. Private fields (#head/#tail/#size) mean no outside code
// can rewire the list and corrupt the queue — all access goes through the
// four methods below.
export class Queue {
  #head = null; // PRIVATE: the front node (next to be served), or null when empty.
  #tail = null; // PRIVATE: the back node (last to arrive), or null when empty — this pointer is what makes enqueue O(1).
  #size = 0; // PRIVATE: how many entries are waiting; maintained on every change so `size` is an O(1) read, never a recount.

  // `size` — a getter, so callers write `queue.size` (a number), not a method call.
  get size() {
    return this.#size; // O(1): just read the counter.
  } // End of size getter.

  // `isEmpty` — convenience boolean, same getter style as `size`.
  get isEmpty() {
    return this.#size === 0; // O(1): empty exactly when the counter says so.
  } // End of isEmpty getter.

  // enqueue(value): add `value` to the BACK of the line. O(1).
  enqueue(value) {
    const node = new QueueNode(value); // Wrap the entry in a fresh, unlinked node.
    if (this.#tail) { // Two cases: is there already a last person in line?
      this.#tail.next = node; // Yes → link the current tail forward to our new node (we are now behind them).
    } else { // No tail means the queue is empty...
      this.#head = node; // ...so our node is simultaneously the front AND (below) the back.
    } // End of branch — either way the new node is now in the list.
    this.#tail = node; // In both cases we become the new back of the line.
    this.#size += 1; // Count the arrival so `size` stays an O(1) read.
  } // End of enqueue().

  // dequeue(): remove and return the FRONT entry, or undefined if empty. O(1).
  dequeue() {
    if (!this.#head) return undefined; // Empty queue: nobody to serve — undefined is the queue convention (same as Array.shift on []).
    const { value } = this.#head; // Remember the front entry's value before unlinking its node.
    this.#head = this.#head.next; // Advance the front pointer to the next person (the old front node is now unreachable → garbage).
    if (!this.#head) this.#tail = null; // If that was the last person, the tail must reset to null too — otherwise the next enqueue would chain onto a detached node and peek() would lose them.
    this.#size -= 1; // One person served: decrement the O(1) counter.
    return value; // Hand the served entry to the caller.
  } // End of dequeue().

  // peek(): look at the FRONT entry WITHOUT removing anyone. O(1).
  peek() {
    return this.#head?.value; // Optional chaining: front entry's value, or undefined when empty — offering the next seat only needs to LOOK.
  } // End of peek().

  // toArray(): snapshot, front first. O(n) — for display/tests only, never the hot path.
  toArray() {
    const items = []; // The snapshot being built, front first.
    for (let node = this.#head; node; node = node.next) { // Walk head→tail, one node at a time (this walk is the O(n) part).
      items.push(node.value); // Copy each entry into the snapshot (the nodes themselves stay untouched).
    } // End of walk — every waiting entry is in `items`, in order.
    return items; // Return the plain-array snapshot.
  } // End of toArray().
} // End of Queue.
