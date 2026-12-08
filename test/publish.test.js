// =============================================================================
// VibeGate · test/publish.test.js · Build 2 — S04 (criteria in docs/build-2.md)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: prove publish/unpublish + the public list (S04), one test
// per acceptance criterion written for S04, plus the idempotency decisions.
// Run: npm test
// =============================================================================

// assert — Node's strict assertions; a failed assert fails the test.
import assert from 'node:assert/strict';
// describe/it — node:test suite/case structure.
import { describe, it } from 'node:test';
// DomainError — so assertCode can prove refusals are domain errors with codes.
import { DomainError } from '../src/domain/errors.js';
// The inventory API under test: creation (fixture), publish controls, public list.
import {
  addTier, // give fixture events something sellable so they CAN publish
  createEvent, // fixture events start as drafts
  createStore, // fresh-world factory
  listEventSummaries, // the public list S04 controls visibility of
  publishEvent, // draft → published
  unpublishEvent, // published → draft
} from '../src/domain/inventory.js';

// assertCode(fn, code): REQUIRE fn to throw DomainError with exactly `code`.
// (Same helper pattern as inventory.test.js — duplicated deliberately so each
// test file stays readable standalone; it checks TYPE and CODE, not just "threw".)
function assertCode(fn, code) {
  assert.throws(fn, (err) => { // assert.throws with a validator callback.
    assert.ok(err instanceof DomainError, `expected DomainError, got ${err}`); // Wrong TYPE would mean a bug, not a refusal.
    assert.equal(err.code, code); // Right type, wrong CODE still fails here.
    return true; // Both checks passed: this is the expected refusal.
  }); // End of assert.throws.
} // End of assertCode().

// titlesOf(list): project summaries to their titles, for compact assertions.
function titlesOf(list) {
  return list.map((event) => event.title); // One title per summary, order preserved.
} // End of titlesOf().

// makeEvent(store, { withTier }): fixture builder — one draft event, Lagos,
// optionally with a sellable tier. `withTier` selects the two S04 worlds:
// publishable (has a tier) and unpublishable-empty (no tier).
function makeEvent(store, { withTier = true } = {}) {
  const event = createEvent(store, { // A draft event in the fixture store...
    title: 'Publish Test Show', // ...title (titles are asserted via list membership below)...
    city: 'Lagos', // ...city...
    venue: 'Test Hall', // ...venue...
    startsAt: '2026-12-05T17:00:00Z', // ...and a valid future ISO start.
    organizerId: 'org-test', // Owner id (Build 7 territory; harmless here).
  }); // End of createEvent.
  if (withTier) { // Only the publishable world gets a tier...
    addTier(store, event.id, { name: 'General', priceCents: 100000, capacity: 10 }); // ...₦1,000.00 × 10 seats — sellable, so publish is legal.
  } // End of conditional tier.
  return event; // Hand back the event record (draft, with or without a tier).
} // End of makeEvent().

// Suite: S04 publish/unpublish, one case per criterion in docs/build-2.md.
describe('S04 publish and unpublish', () => {
  // Criterion 1: draft WITH a tier → publish → published + on the public list.
  it('publishing a draft with a tier puts it on the public list', () => {
    const store = createStore(); // Fresh world.
    const event = makeEvent(store); // Publishable draft (has a tier).
    assert.equal(event.status, 'draft'); // Starts as a draft...
    assert.deepEqual(titlesOf(listEventSummaries(store)), []); // ...and drafts are NOT public (empty public list).
    publishEvent(store, event.id); // Organizer publishes it.
    assert.equal(event.status, 'published'); // Status flipped to published.
    assert.deepEqual(titlesOf(listEventSummaries(store)), ['Publish Test Show']); // Now visible on the default (publishedOnly) public list.
  }); // End of criterion 1.

  // Criterion 2: draft with NO tier → publish refused INVALID_STATE, stays draft, stays hidden.
  it('publishing an event with no tiers is INVALID_STATE and changes nothing', () => {
    const store = createStore(); // Fresh world.
    const event = makeEvent(store, { withTier: false }); // The empty shopfront: no tiers at all.
    assertCode(() => publishEvent(store, event.id), 'INVALID_STATE'); // Publish attempt → INVALID_STATE.
    assert.equal(event.status, 'draft'); // Still a draft (refusal mutated nothing).
    assert.deepEqual(titlesOf(listEventSummaries(store)), []); // Still absent from the public list.
  }); // End of criterion 2.

  // Criterion 3: published → unpublish → draft + off the public list; republish restores it.
  it('unpublishing takes a published event off the public list until republished', () => {
    const store = createStore(); // Fresh world.
    const event = makeEvent(store); // Publishable draft.
    publishEvent(store, event.id); // Go public first...
    assert.deepEqual(titlesOf(listEventSummaries(store)), ['Publish Test Show']); // ...confirmed on the public list.
    unpublishEvent(store, event.id); // Organizer takes it down.
    assert.equal(event.status, 'draft'); // Back to draft...
    assert.deepEqual(titlesOf(listEventSummaries(store)), []); // ...and off the public list again.
    publishEvent(store, event.id); // Re-publish (the toggle works both ways, repeatedly).
    assert.deepEqual(titlesOf(listEventSummaries(store)), ['Publish Test Show']); // Public once more.
  }); // End of criterion 3.

  // Criterion 4: unknown event id → NOT_FOUND for both publish and unpublish.
  it('publishing or unpublishing an unknown event is NOT_FOUND', () => {
    const store = createStore(); // Fresh (empty) world.
    assertCode(() => publishEvent(store, 'no-such-event'), 'NOT_FOUND'); // Publish a ghost → NOT_FOUND.
    assertCode(() => unpublishEvent(store, 'no-such-event'), 'NOT_FOUND'); // Unpublish a ghost → NOT_FOUND (same contract).
  }); // End of criterion 4.

  // Decision test: publish/unpublish are idempotent toggles (see inventory.js header).
  // Pressing Publish twice (or Unpublish on a draft) is a harmless no-op, never an error.
  it('double publish/unpublish are harmless no-ops (idempotent toggles)', () => {
    const store = createStore(); // Fresh world.
    const event = makeEvent(store); // Publishable draft.
    publishEvent(store, event.id); // First publish: draft → published.
    publishEvent(store, event.id); // Second publish: still published, no throw...
    assert.equal(event.status, 'published'); // ...and still exactly 'published'.
    unpublishEvent(store, event.id); // First unpublish: published → draft.
    unpublishEvent(store, event.id); // Second unpublish on a draft: no throw...
    assert.equal(event.status, 'draft'); // ...still 'draft'.
  }); // End of decision test.

  // Supporting behaviour: publishedOnly=false includes drafts (dashboard view, Build 7).
  it('listEventSummaries with publishedOnly:false includes drafts', () => {
    const store = createStore(); // Fresh world.
    makeEvent(store); // One draft (left unpublished)...
    makeEvent(store); // ...and a second identical-titled draft (two drafts to count).
    assert.equal(listEventSummaries(store).length, 0); // Default view: no drafts on the public list.
    assert.equal(listEventSummaries(store, { publishedOnly: false }).length, 2); // Opt-in view: both drafts present.
  }); // End of supporting case.
}); // End of S04 suite.
