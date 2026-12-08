// FIFO queue for VibeGate waitlists, built as a linked list.
//
// Why not an Array? Array.shift() must move every remaining element one
// slot left, so dequeue is O(n). Here enqueue appends at the tail and
// dequeue removes at the head: both touch one node, so both are O(1),
// and peek/size are O(1) reads. Keeping head AND tail pointers is what
// makes enqueue O(1) instead of "walk to the end" O(n).
//
// Private fields (#head/#tail/#size) mean nobody outside can rewire the
// list and corrupt the queue.

class QueueNode {
  constructor(value) {
    this.value = value;
    this.next = null;
  }
}

export class Queue {
  #head = null;
  #tail = null;
  #size = 0;

  /** Number of entries waiting. O(1). */
  get size() {
    return this.#size;
  }

  /** True when nobody is waiting. O(1). */
  get isEmpty() {
    return this.#size === 0;
  }

  /** Add to the back of the line. O(1). */
  enqueue(value) {
    const node = new QueueNode(value);
    if (this.#tail) {
      this.#tail.next = node;
    } else {
      this.#head = node;
    }
    this.#tail = node;
    this.#size += 1;
  }

  /** Remove and return the front of the line, or undefined if empty. O(1). */
  dequeue() {
    if (!this.#head) return undefined;
    const { value } = this.#head;
    this.#head = this.#head.next;
    if (!this.#head) this.#tail = null;
    this.#size -= 1;
    return value;
  }

  /** Look at the front of the line without removing anyone. O(1). */
  peek() {
    return this.#head?.value;
  }

  /** Snapshot, front first. O(n) — for display/tests, not the hot path. */
  toArray() {
    const items = [];
    for (let node = this.#head; node; node = node.next) {
      items.push(node.value);
    }
    return items;
  }
}
