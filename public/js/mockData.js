// =============================================================================
// VibeGate · public/js/mockData.js · Build 6 — fake events (same shape as the API)
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: the stand-in catalogue the mock api.js serves in Build 6,
// shaped EXACTLY like real API summaries (docs/api-examples.md) so Build 7
// can swap api.js to fetch() without touching a single page. Money is whole
// cents; tiers carry capacity+sold (seatsLeft is DERIVED by api.js, never
// stored twice where it could drift). One tier is sold out and one is nearly
// gone ON PURPOSE: the sold-out/low-seat screen states need real cases.
// =============================================================================

// mockEvents: the published catalogue (drafts never appear in a public list).
export const mockEvents = [
  { // Lagos Tech Meetup — the flagship listing (seeded in Build 5 too).
    id: 'evt-lagos-tech', // Stable mock id (URL-safe, used in event.html?id=...).
    title: 'Lagos Tech Meetup', // Display title.
    city: 'Lagos', // City filter key.
    venue: 'Landmark Centre', // Venue (text-searchable).
    startsAt: '2026-12-05T17:00:00.000Z', // ISO start (5pm UTC on 5 Dec 2026).
    status: 'published', // Public event.
    organizerId: 'org-demo', // Owner id (mirrors API summaries).
    tagline: 'Builders, founders & curious minds', // Card/hero strapline (mock-only display field).
    theme: 'coral', // Gradient theme key for the card art (styles.css .theme-coral).
    tiers: [ // Sellable tiers for this event.
      { id: 'tier-tech-ga', name: 'General', priceCents: 500000, capacity: 100, sold: 0 }, // ₦5,000 × 100.
      { id: 'tier-tech-vip', name: 'VIP', priceCents: 1500000, capacity: 20, sold: 0 }, // ₦15,000 × 20.
    ], // End of tiers.
  }, // End of Lagos Tech Meetup.
  { // Abuja Jazz Night — cheapest paid tier in the catalogue (₦2,500).
    id: 'evt-abuja-jazz', // Stable mock id.
    title: 'Abuja Jazz Night', // Display title.
    city: 'Abuja', // City filter key.
    venue: 'Continental Hall', // Venue.
    startsAt: '2026-12-06T19:00:00.000Z', // Evening of 6 Dec 2026.
    status: 'published', // Public event.
    organizerId: 'org-demo', // Owner id.
    tagline: 'Live horns under the Harmattan sky', // Strapline.
    theme: 'violet', // Violet gradient art.
    tiers: [ // Two tiers (cheapest drives "from ₦2,500").
      { id: 'tier-jazz-ga', name: 'General', priceCents: 250000, capacity: 50, sold: 12 }, // ₦2,500 × 50, some already sold (38 left).
      { id: 'tier-jazz-vip', name: 'VIP', priceCents: 750000, capacity: 10, sold: 0 }, // ₦7,500 × 10.
    ], // End of tiers.
  }, // End of Abuja Jazz Night.
  { // Lagos Food Fair — the free event (price 0 is displayed as "Free").
    id: 'evt-lagos-food', // Stable mock id.
    title: 'Lagos Food Fair', // Display title.
    city: 'Lagos', // City filter key.
    venue: 'Lekki Market Square', // Venue.
    startsAt: '2026-12-05T09:00:00.000Z', // Morning of 5 Dec (earliest in catalogue).
    status: 'published', // Public event.
    organizerId: 'org-demo', // Owner id.
    tagline: 'Suya, small chops & street-food royalty', // Strapline.
    theme: 'amber', // Amber gradient art.
    tiers: [ // One free tier.
      { id: 'tier-food-entry', name: 'Entry', priceCents: 0, capacity: 500, sold: 0 }, // Free × 500.
    ], // End of tiers.
  }, // End of Lagos Food Fair.
  { // Ibadan Book Reading — SOLD OUT on purpose (screen-check fixture).
    id: 'evt-ibadan-books', // Stable mock id.
    title: 'Ibadan Book Reading', // Display title.
    city: 'Ibadan', // City filter key.
    venue: 'Ibadan City Library', // Venue.
    startsAt: '2026-12-05T17:00:00.000Z', // Same instant as Tech Meetup (sort tie-breaks by title in real API).
    status: 'published', // Public (but unbookable).
    organizerId: 'org-demo', // Owner id.
    tagline: 'Our words, read aloud together', // Strapline.
    theme: 'teal', // Teal gradient art.
    tiers: [ // Sold out: sold == capacity.
      { id: 'tier-books-ga', name: 'General', priceCents: 100000, capacity: 2, sold: 2 }, // ₦1,000 × 2, BOTH gone -> seatsLeft 0.
    ], // End of tiers.
  }, // End of Ibadan Book Reading.
  { // Enugu Lantern Festival — nearly gone (low-seat urgency state).
    id: 'evt-enugu-lanterns', // Stable mock id.
    title: 'Enugu Lantern Festival', // Display title.
    city: 'Enugu', // City filter key.
    venue: 'Okpara Square', // Venue.
    startsAt: '2026-12-12T18:30:00.000Z', // Evening of 12 Dec 2026.
    status: 'published', // Public event.
    organizerId: 'org-demo', // Owner id.
    tagline: 'A thousand lights over Coal City', // Strapline.
    theme: 'coral', // Coral gradient art (theme reuse is fine — colours repeat across catalogue).
    tiers: [ // Almost sold out: 4 of 200 left.
      { id: 'tier-lantern-ga', name: 'General', priceCents: 350000, capacity: 200, sold: 196 }, // ₦3,500, 196/200 gone.
    ], // End of tiers.
  }, // End of Enugu Lantern Festival.
  { // Port Harcourt Film Screening — evening cinema listing.
    id: 'evt-ph-film', // Stable mock id.
    title: 'Port Harcourt Film Screening', // Display title.
    city: 'Port Harcourt', // City filter key.
    venue: 'Azikiwe Street Cinema', // Venue.
    startsAt: '2026-12-18T20:00:00.000Z', // Night of 18 Dec 2026 (latest in catalogue).
    status: 'published', // Public event.
    organizerId: 'org-demo', // Owner id.
    tagline: 'Garden City stories on the big screen', // Strapline.
    theme: 'violet', // Violet gradient art.
    tiers: [ // Standard + premium seating.
      { id: 'tier-film-ga', name: 'General', priceCents: 400000, capacity: 80, sold: 0 }, // ₦4,000 × 80.
      { id: 'tier-film-premium', name: 'Premium', priceCents: 900000, capacity: 15, sold: 0 }, // ₦9,000 × 15.
    ], // End of tiers.
  }, // End of Port Harcourt Film Screening.
]; // End of mockEvents.
