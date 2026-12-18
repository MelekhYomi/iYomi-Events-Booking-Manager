// =============================================================================
// VibeGate · src/services/eventService.js · Build 4 — event rules for the API
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: ALL event business rules behind the API — create, tiers,
// publish/unpublish, public search, owned reads. Routes (src/http/routes.js)
// only translate HTTP; this service decides. It receives the repository as
// an ARGUMENT (never imports one), so Build 5 swaps memory->SQLite without
// touching a line here. Validation/search/sorting rules are REUSED from
// src/domain (validation.js, eventSearch.js) — copied nowhere.
// From Build 7, routes pass the VERIFIED token actor ({id, role, email})
// from guards.js — services receive `actor` objects, never raw headers.
// =============================================================================

// DomainError — service refusals carry codes the shell maps to HTTP statuses.
import { DomainError } from '../domain/errors.js';

// summarizeEvent + searchEvents — the pure domain folding/filtering (Build 2).
import { searchEvents, summarizeEvent } from '../domain/eventSearch.js';

// newId — mint event/tier ids (crypto UUIDs).
import { newId } from '../domain/ids.js';

// requireDate / requireText / requireWholeNumber — the shared field rules (Build 2 extraction).
import { requireDate, requireText, requireWholeNumber } from '../domain/validation.js';

// DEFAULT_PAGE_SIZE / MAX_PAGE_SIZE: Build 10 event-search paging bounds (20 default, 100 max).
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

// requireActor(actor): normalise/validate a VERIFIED token actor (guards.js
// output: {id, role, email}). Routes authenticate via guards; this is the
// service-level belt-and-braces for direct callers (seed/tests). A bare
// string is NOT accepted any more (Build 4's x-user-id contract is retired:
// identity now comes only from a verified token). Returns {id, role, email}.
export function requireActor(actor) {
  if (!actor || typeof actor !== 'object' || typeof actor.id !== 'string' || actor.id.trim() === '') { // No actor object, or no usable subject id: there is no "who".
    throw new DomainError('UNAUTHENTICATED', 'Log in first'); // 401 via the shell's map — checked before ANY data access.
  } // End of the identity guard.
  return { id: actor.id.trim(), role: actor.role, email: actor.email }; // Canonical actor (id trimmed; role/email carried for guards/services).
} // End of requireActor().

// requireObject(input): a request body must be a JSON object (not an array,
// scalar, or missing) before we destructure fields from it. Returns input.
function requireObject(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) { // null / primitive / array bodies cannot carry named fields.
    throw new DomainError('VALIDATION', 'Request body must be a JSON object'); // 400 — the client sent the wrong SHAPE (distinct from a field failing validation).
  } // End of the shape guard.
  return input; // A plain object, safe to read named fields from.
} // End of requireObject().

// withTiers(repository, event): the API event view = summary + tier detail.
// summarizeEvent already folds tiers in (incl. per-tier seatsLeft), so this
// helper is the one named place that promise is kept wide-awake.
async function withTiers(repository, event) {
  const tiers = await repository.listTiersForEvent(event.id); // The event's tiers (repository pass-through, copied records).
  return summarizeEvent(event, tiers); // Summary shape: event fields + tierCount/minPriceCents/seatsLeft/tiers[].
} // End of withTiers().

// createEventService({ repository }): build the event service over a repository.
// The repository is INJECTED (memory in Build 4/tests, SQLite from Build 5) —
// this factory is the only place the choice is made (server.js).
export function createEventService({ repository }) {
  // getEventRecord(eventId): fetch-or-404 a raw event record (internal helper).
  async function getEventRecord(eventId) {
    const event = await repository.findEvent(eventId); // One repository lookup (copy or undefined).
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found'); // Unknown id -> NOT_FOUND (404), before any ownership/state logic.
    return event; // The stored record (a copy — safe to spread/update from).
  } // End of getEventRecord().

  // getOwnEvent(actor, eventId): fetch-or-404, then ownership-or-403.
  async function getOwnEvent(actor, eventId) {
    const event = await getEventRecord(eventId); // Existence first (404)...
    if (event.organizerId !== actor.id) { // ...then ownership: somebody else's event cannot be changed by you (FORBIDDEN — organizer rule, Build 7).
      throw new DomainError('FORBIDDEN', 'Only the organizer of this event can change it'); // 403 — you may know it exists; you still may not touch it.
    } // End of ownership guard.
    return event; // Your event record.
  } // End of getOwnEvent().

  return { // The service interface routes call (every method async: repository I/O is async).
    // createEvent(actor, input): create a DRAFT owned by the caller (S02 through the API).
    async createEvent(actor, input) {
      const organizerId = requireActor(actor).id; // Identity first: anonymous creation is impossible (401).
      const { title, city, venue, startsAt } = requireObject(input); // Body shape next; ONLY these four fields are read — client-supplied id/status/organizerId are ignored (no mass assignment).
      const event = { // The draft record, each field validated by the shared domain rules as it is built...
        id: newId(), // ...server-minted id (never client-supplied)...
        organizerId, // ...owned by the ACTOR (Build 7 ownership checks compare against this)...
        title: requireText(title, 'title'), // ...(S02: missing title -> VALIDATION)...
        city: requireText(city, 'city'), // ...(missing city -> VALIDATION)...
        venue: venue === undefined ? '' : String(venue).trim(), // ...(venue optional, trimmed — the Build 1/2 decision, kept)...
        startsAt: requireDate(startsAt, 'startsAt'), // ...(not a real date -> VALIDATION; stored canonical ISO)...
        status: 'draft', // ...and ALWAYS a draft at birth — publishing is the separate S04 act.
      }; // End of the draft record.
      return withTiers(repository, await repository.insertEvent(event)); // Persist, then return the API view (summary + tiers: []).
    }, // End of createEvent.

    // addTier(actor, eventId, input): add a tier to YOUR event (S03 through the API).
    async addTier(actor, eventId, input) {
      const actorUser = requireActor(actor); // Identity (401)...
      const { name, priceCents, capacity } = requireObject(input); // ...body shape (400)...
      await getOwnEvent(actorUser, eventId); // ...existence (404) + ownership (403) BEFORE any field validation, so strangers learn nothing about the event's internals.
      const tier = { // The tier record, fields validated by the shared rules...
        id: newId(), // ...server-minted id...
        eventId, // ...pointing at the path's event (never a body-supplied eventId)...
        name: requireText(name, 'name'), // ...display name required...
        priceCents: requireWholeNumber(priceCents, 'priceCents', { min: 0 }), // ...whole cents, free allowed (S03)...
        capacity: requireWholeNumber(capacity, 'capacity', { min: 1 }), // ...at least one seat (S03)...
        sold: 0, // ...starting unsold.
      }; // End of the tier record.
      const saved = await repository.insertTier(tier); // Persist (repository copies in/out).
      return { ...saved, seatsLeft: saved.capacity - saved.sold }; // API tier view: the record + derived seatsLeft (== capacity at birth).
    }, // End of addTier.

    // updateEvent(actor, eventId, input): edit YOUR event's public facts (S02 through the API).
    // Only title/city/venue/startsAt are editable: id and organizerId are server-owned, and
    // status changes go through publish/unpublish (which own their own rules). A partial
    // patch - fields the client did not send are left exactly as stored.
    async updateEvent(actor, eventId, input) {
      const event = await getOwnEvent(requireActor(actor), eventId); // Identity (401) + existence (404) + ownership (403) BEFORE field work.
      const { title, city, venue, startsAt } = requireObject(input); // Body shape (400); destructuring ignores unknown fields (no mass assignment of status/id).
      const patch = {}; // Only what the client actually sent.
      if (title !== undefined) patch.title = requireText(title, 'title'); // Same rules as create: present text.
      if (city !== undefined) patch.city = requireText(city, 'city'); // Exact-city text (search matches it case-insensitively).
      if (venue !== undefined) patch.venue = String(venue).trim(); // Venue stays optional/trimmed (the create rule).
      if (startsAt !== undefined) patch.startsAt = requireDate(startsAt, 'startsAt'); // Real date -> canonical ISO.
      if (Object.keys(patch).length === 0) { // Nothing sent...
        throw new DomainError('VALIDATION', 'Provide at least one of title, city, venue or startsAt'); // ...is a client mistake (400), not a silent no-op.
      } // End of empty-patch guard.
      return withTiers(repository, await repository.updateEvent({ ...event, ...patch })); // Persist the merge and return the usual API view.
    }, // End of updateEvent.

    // publishEvent(actor, eventId): draft -> published (S04 through the API).
    async publishEvent(actor, eventId) {
      const event = await getOwnEvent(requireActor(actor), eventId); // Identity + existence + ownership, in that order.
      const tiers = await repository.listTiersForEvent(eventId); // What is there to sell?
      if (tiers.length === 0) { // Nothing sellable yet...
        throw new DomainError('INVALID_STATE', 'Add at least one ticket tier before publishing'); // ...refuse (409): an empty public listing helps nobody (same rule as domain Build 2).
      } // End of the sellable guard.
      return withTiers(repository, await repository.updateEvent({ ...event, status: 'published' })); // Flip status, persist, return the public-shaped view (idempotent: republishing just re-sets 'published').
    }, // End of publishEvent.

    // unpublishEvent(actor, eventId): published -> draft (S04 through the API).
    async unpublishEvent(actor, eventId) {
      const event = await getOwnEvent(requireActor(actor), eventId); // Identity + existence + ownership.
      return withTiers(repository, await repository.updateEvent({ ...event, status: 'draft' })); // Back to draft (idempotent for an already-draft event, as in domain).
    }, // End of unpublishEvent.

    // getEvent(actor, eventId): read one event. Published = anyone; draft = ONLY its organizer
    // (to everyone else a draft does not exist — NOT_FOUND, not FORBIDDEN, so drafts leak nothing).
    // `actor` may be null (anonymous via optionalUser).
    async getEvent(actor, eventId) {
      const event = await getEventRecord(eventId); // Existence (404)...
      if (event.status !== 'published' && event.organizerId !== actor?.id) { // ...draft + not-owner (actor may be null for anonymous reads)...
        throw new DomainError('NOT_FOUND', 'Event not found'); // ...indistinguishable from "no such event" — by design.
      } // End of draft-hiding guard.
      return withTiers(repository, event); // The API view (tiers incl. seatsLeft per tier).
    }, // End of getEvent.

    // listOwnEvents(actor): the organizer's OWN events, drafts included (dashboard feed).
    async listOwnEvents(actor) {
      const organizerId = requireActor(actor).id; // Identity (401) — your dashboard is yours only.
      const mine = await repository.listEventsByOrganizer(organizerId); // Owned events in creation order (drafts visible to their owner here, unlike the public list).
      return Promise.all(mine.map((event) => withTiers(repository, event))); // API views (summary + tiers) for each.
    }, // End of listOwnEvents.

    // searchPublishedEvents(criteria, sortBy): the public list, searched (S05 through the API).
    // criteria fields arrive pre-typed by routes (numbers/booleans converted there);
    // ALL validity rules stay in domain eventSearch (bad date/price/sort -> VALIDATION).
    async searchPublishedEvents(criteria = {}, sortBy = 'date') {
      const published = (await repository.listEvents()).filter((event) => event.status === 'published'); // Drafts never reach the search (S02/S04), whatever the criteria.
      const summaries = await Promise.all(published.map((event) => withTiers(repository, event))); // Fold each published event + tiers into summaries (concurrent reads; order preserved by Promise.all).
      return searchEvents(summaries, criteria, sortBy); // Pure domain filter+sort (Build 2 rules, reused — not copied).
    }, // End of searchPublishedEvents.

    // searchPublishedEventsPage(criteria, sortBy, {limit, offset}): ONE page of the search (Build 10).
    // Defaults/caps: limit 20 (max 100), offset 0. Invalid paging values are VALIDATION, checked
    // before any data read. `total` counts ALL matches before slicing, so clients can render
    // "Showing X–Y of total" and know when to stop asking for more pages.
    async searchPublishedEventsPage(criteria = {}, sortBy = 'date', { limit, offset } = {}) {
      const pageSize = limit === undefined ? DEFAULT_PAGE_SIZE : Math.min(requireWholeNumber(limit, 'limit', { min: 1 }), MAX_PAGE_SIZE); // Caller page size, validated whole >=1 then capped at the API maximum (over-large requests clamp, they do not error).
      const start = offset === undefined ? 0 : requireWholeNumber(offset, 'offset', { min: 0 }); // Caller skip count, validated whole >=0.
      const all = await this.searchPublishedEvents(criteria, sortBy); // Full filtered+sorted match set (domain rules unchanged; paging is a service concern).
      return { events: all.slice(start, start + pageSize), total: all.length, limit: pageSize, offset: start }; // Page slice + pre-slice total + effective paging values (offset may exceed total: events simply []).
    }, // End of searchPublishedEventsPage.
  }; // End of the service interface.
} // End of createEventService().
