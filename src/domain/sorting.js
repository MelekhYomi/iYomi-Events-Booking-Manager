// =============================================================================
// VibeGate · src/domain/sorting.js · Build 2
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see errors.js header).
//
// This file's job: mergeSort(items, compare) — written by hand, as the brief
// requires. The built-in array sort is deliberately NOT used anywhere here:
// you cannot claim to understand sorting if the runtime does it for you.
//
// Properties the rest of VibeGate relies on:
// - STABLE: items that compare equal keep their original relative order.
//   (This is what lets a later title tie-break compose cleanly, and what
//   "sort by date, same-day events stay in title order" builds on.)
// - NON-MUTATING: the input array is never touched; a NEW array is returned.
// - O(n log n) in every case: split in half, sort each half, merge.
// =============================================================================

// defaultCompare(a, b): order two values the natural way when the caller
// supplies no comparator — numbers numerically, anything else by < / >.
// Contract (shared with custom comparators): negative = a first,
// zero = equal, positive = b first.
function defaultCompare(a, b) { // The fallback ordering, applied only when no compare function is passed.
  if (a < b) return -1; // a belongs before b.
  if (a > b) return 1; // b belongs before a.
  return 0; // Neither is less: they are equal (for numbers/strings this means same value).
} // End of defaultCompare().

// mergeSort(items, compare): return a NEW, stably-sorted copy of `items`.
// `compare(a, b)` follows the negative/zero/positive contract above.
// The input array is never modified (we sort slices/copies, never it).
export function mergeSort(items, compare = defaultCompare) { // Default param: mergeSort([3,1,2]) just works, no comparator needed.
  if (!Array.isArray(items)) { // Defensive guard: sorting a non-array is a programming error, never a silent no-op.
    throw new TypeError('mergeSort expects an array'); // TypeError (not DomainError): this is a caller bug, not a business refusal.
  } // End of guard — past it, `items` is an array we may read (never write).
  if (items.length <= 1) { // Base case: zero or one element is ALREADY sorted (vacuously)...
    return [...items]; // ...but still return a COPY, so callers can never mutate our input through the result.
  } // End of base case.
  const middle = Math.floor(items.length / 2); // Split point: floor(n/2) — the left half gets the smaller share on odd lengths.
  const left = mergeSort(items.slice(0, middle), compare); // Recursively sort the left half (slice copies first — input untouched).
  const right = mergeSort(items.slice(middle), compare); // Recursively sort the right half the same way.
  return merge(left, right, compare); // Stitch the two sorted halves into one sorted array (merge does the stability-critical work).
} // End of mergeSort().

// merge(left, right, compare): combine two ALREADY-SORTED arrays into one
// sorted array by repeatedly taking the smaller front element. O(n).
// STABILITY LIVES HERE: on a tie (compare === 0) we take from the LEFT
// half first (`<= 0` below), so equal items keep their original order —
// left-half items originally preceded right-half items.
function merge(left, right, compare) {
  const merged = []; // The output being built (a fresh array — the inputs are never modified).
  let leftIndex = 0; // Cursor into `left`: index of the next left item not yet taken.
  let rightIndex = 0; // Cursor into `right`: index of the next right item not yet taken.
  while (leftIndex < left.length && rightIndex < right.length) { // While BOTH halves still have items, choose the smaller front...
    if (compare(left[leftIndex], right[rightIndex]) <= 0) { // Left front is smaller, OR EQUAL — equal goes LEFT first: this single `<=` is what makes the sort stable.
      merged.push(left[leftIndex]); // Take the left front item into the output.
      leftIndex += 1; // Advance the left cursor past the item just taken.
    } else { // Right front is strictly smaller...
      merged.push(right[rightIndex]); // ...take the right front item instead.
      rightIndex += 1; // Advance the right cursor past the item just taken.
    } // End of choice.
  } // End of main loop — at least one half is now exhausted, the other may have a tail.
  while (leftIndex < left.length) { // Drain any left tail (already in order, no comparisons needed)...
    merged.push(left[leftIndex]); // ...append the next remaining left item...
    leftIndex += 1; // ...and advance (appending the whole tail preserves order).
  } // End of left drain.
  while (rightIndex < right.length) { // Drain any right tail the same way...
    merged.push(right[rightIndex]); // ...append the next remaining right item...
    rightIndex += 1; // ...and advance.
  } // End of right drain — every item from both halves is now in `merged`, sorted and stable.
  return merged; // Return the new merged array (inputs left exactly as they were).
} // End of merge().
