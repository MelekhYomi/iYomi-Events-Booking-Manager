# Build 10: Scale and alignment (bulk data, pagination, hardening)

*Post-Build-9 alignment build. Starts from the finished Build 9 state on `main`.*

**You deliver:** deterministic bulk-event seeding for performance checks, paginated public event search (`limit`/`offset`/`total`), a plain-JavaScript home-page paginator, and hardening of the Build 8 refund/waitlist paths (draft-event join refusal, concurrent-join uniqueness, refund-failure rollback). This build deliberately does **not** replace refunds/waitlists (already delivered in Build 8) and does **not** introduce React/Vite.

**You practise:** paging contracts, transactional bulk inserts, concurrency backstops, rollback compensation, and keeping documentation in lock-step with routes.

**Done when**

- `npm run seed:bulk` creates a deterministic, identifiable catalogue (`#n` titles) with a validated count and a throughput report.
- `GET /api/events` returns `{events,total,limit,offset}` with default limit 20, maximum 100, validated offsets (including past-the-end), and unchanged filter/sort semantics.
- The home page offers previous/next paging with a truthful “Showing X–Y of total” readout and stale-response protection.
- Waitlist joins refuse draft/unpublished parents; ten concurrent duplicate joins produce exactly one created entry; a failing gateway refund rolls the booking back to `paid` and surfaces `REFUND_FAILED` (502).
- `npm test` passes, including the OpenAPI drift guard.

## Notes on scope

Build 8 already delivered refund policy, CAS seat release, timed FIFO waitlist offers, pending expiry, and the maintenance job. Build 10 verifies and hardens those paths rather than replacing them. The instructor example’s later numbering (accounts/pagination as “Build 9”, refunds/waitlist as “Build 10”, React UI) is not adopted: VibeGate keeps the nine-build course numbering from `docs/milestones.md` and its plain-JS frontend.

[All milestones](milestones.md) · [Build 9](build-9.md)
