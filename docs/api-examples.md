# API examples (Builds 4–8)

Every call the API supports, with `curl`, in the order you would use them:
create, publish, book, pay. Start the server first:

```bash
npm start          # listens on http://localhost:3000
```

Try each call below with curl, or import `docs/hoppscotch/build-4.collection.json`
plus `docs/hoppscotch/local.environment.json` into Hoppscotch (desktop app).

Since Build 5 the data is stored in SQLite (`data/ticketing.db`), so it survives
a restart. Run `npm run seed` once for a few sample events, or delete the
`data/` folder to start empty. Ids and booking references are new for every
event and booking: copy them from each response into the variables below.

Since Build 7, calls that change data need a login token:
`Authorization: Bearer <token>` (the old `x-user-id` header is retired).
Sign up / log in first and save the token from the response, e.g.:

```bash
curl -s -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"name":"Org One","email":"org@test.dev","password":"password123","role":"organizer"}'
# -> {"token":"...","user":{...}}   save it as ORG_TOKEN (repeat with role "attendee" for ADA_TOKEN)
```

## Errors

Every error has the same shape:

```json
{ "error": { "code": "SOLD_OUT", "message": "Only 1 ticket(s) left in General" } }
```

| Code | Status | When |
|---|---|---|
| `VALIDATION`, `INVALID_JSON` | 400 | The input is missing or wrong |
| `UNAUTHENTICATED`, `INVALID_CREDENTIALS` | 401 | No/invalid Bearer token; or login failed (same message for unknown email and wrong password) |
| `PAYMENT_DECLINED` | 402 | The mock card was declined. The booking stays pending |
| `FORBIDDEN` | 403 | Wrong role for this call, or not your event |
| `NOT_FOUND` | 404 | No such event, tier, booking or route — including another attendee's booking (Build 7 privacy) |
| `SOLD_OUT`, `INVALID_STATE`, `INVALID_TRANSITION`, `EMAIL_TAKEN`, `NOT_SOLD_OUT`, `ALREADY_ON_WAITLIST`, `OFFER_EXPIRED`, `EVENT_STARTED`, `BOOKING_EXPIRED` | 409 | The request clashes with current state (Build 8 codes: waitlist/expiry/refund rules) |

## 1. Create an event (organizer)

```bash
curl -s -X POST http://localhost:3000/api/events \
  -H 'content-type: application/json' -H "Authorization: Bearer $ORG_TOKEN" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Landmark Centre","startsAt":"2027-12-05T17:00:00Z"}'
```

`201` with the new draft event. Copy its id:

```bash
EVENT_ID=paste-the-id-here
```

## 2. Add a ticket tier (organizer)

`priceCents` is whole cents (or kobo): 500000 is 5,000.00.

```bash
curl -s -X POST http://localhost:3000/api/events/$EVENT_ID/tiers \
  -H 'content-type: application/json' -H "Authorization: Bearer $ORG_TOKEN" \
  -d '{"name":"General","priceCents":500000,"capacity":100}'
```

`201` with the tier, `sold: 0` and `seatsLeft: 100`. Copy its id:

```bash
TIER_ID=paste-the-id-here
```

## 3. Publish the event (organizer)

```bash
curl -s -X POST http://localhost:3000/api/events/$EVENT_ID/publish -H "Authorization: Bearer $ORG_TOKEN"
```

`200` with `"status":"published"`. An event with no tiers gets `409 INVALID_STATE`.

To take it off the public list again:

```bash
curl -s -X POST http://localhost:3000/api/events/$EVENT_ID/unpublish -H "Authorization: Bearer $ORG_TOKEN"
```

(Publish it again before you carry on.)

## 3b. Edit the event (organizer)

```bash
curl -s -X PATCH http://localhost:3000/api/events/$EVENT_ID \
  -H "Authorization: Bearer $ORG_TOKEN" -H 'Content-Type: application/json' \
  -d '{"title":"Lagos Tech Meetup (November)","startsAt":"2029-12-05T18:00:00Z"}'
```

`200` with the updated event. Send at least one of `title`, `city`, `venue`,
`startsAt`; omitted fields keep their values. `id`, `organizerId` and
`status` are never editable here (status changes via publish/unpublish) —
an empty patch is `400 VALIDATION`, and somebody else's event is `403`.

## 4. Search published events (anyone)

All query parameters are optional: `q` (title or venue), `city`, `from`, `to`
(a date-only `to` includes the whole day), `maxPriceCents`, `onlyAvailable=true`,
and `sort` = `date` (default), `price` or `availability`.

```bash
curl -s 'http://localhost:3000/api/events?city=lagos&maxPriceCents=600000&sort=price'
```

`200` with `{"events":[...]}`. Drafts are never listed.

## 5. View one event (anyone)

```bash
curl -s http://localhost:3000/api/events/$EVENT_ID
```

`200` with the event and its tiers, including `seatsLeft` for each.

## 6. Book tickets (attendee)

```bash
curl -s -X POST http://localhost:3000/api/bookings \
  -H 'content-type: application/json' -H "Authorization: Bearer $ADA_TOKEN" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

`201` with a `pending` booking, its `amountCents` and its `reference`. Copy the reference:

```bash
REF=paste-the-reference-here
```

## 7. View a booking (the attendee who made it)

```bash
curl -s http://localhost:3000/api/bookings/$REF -H "Authorization: Bearer $ADA_TOKEN"
```

## 8. Pay for a booking (the attendee who made it)

The mock gateway never sees a card number. It takes a payment token instead:
`tok_success` pays, `tok_declined` is declined.

A declined card (`402 PAYMENT_DECLINED`, the booking stays pending):

```bash
curl -s -X POST http://localhost:3000/api/bookings/$REF/pay \
  -H 'content-type: application/json' -H "Authorization: Bearer $ADA_TOKEN" \
  -d '{"paymentToken":"tok_declined"}'
```

A valid card (`200`, `"status":"paid"`):

```bash
curl -s -X POST http://localhost:3000/api/bookings/$REF/pay \
  -H 'content-type: application/json' -H "Authorization: Bearer $ADA_TOKEN" \
  -d '{"paymentToken":"tok_success"}'
```

Paying again gets `409 INVALID_TRANSITION`, and the card is not charged a second time.

## 9. Cancel an unpaid booking (the attendee who made it)

Make a second booking (step 6) and cancel it. Its seats go back to the tier.

```bash
curl -s -X POST http://localhost:3000/api/bookings/$REF/cancel -H "Authorization: Bearer $ADA_TOKEN"
```

`200` with `"status":"cancelled"`, `refundCents: 0`. Cancelling a **paid**
booking refunds by policy (next section) and lands in `refunded` instead.

## 10. Refund quote + cancel a paid booking (Build 8, S09)

Preview first (the UI shows this amount before confirming):

```bash
curl -s http://localhost:3000/api/bookings/$REF/refund-quote -H "Authorization: Bearer $ADA_TOKEN"
# -> {"refundCents":..., "percent":100|50|0}   (>=7 days: 100%, >=2 days: 50%, else 0%; started: 409 EVENT_STARTED)
```

Then confirm with the same cancel call as step 9: `200` with
`"status":"refunded"`, `refundCents` and `refundPercent`. Seats are
released exactly once — cancelling again gets `409 INVALID_TRANSITION`
and releases nothing more. Unpaid bookings older than 15 minutes expire
(the server sweeps every minute; paying one late gets `409 BOOKING_EXPIRED`):

```bash
curl -s -X POST http://localhost:3000/api/bookings/$REF/pay \
  -H 'content-type: application/json' -H "Authorization: Bearer $ADA_TOKEN" \
  -d '{"paymentToken":"tok_success"}'   # after 15 min unpaid -> 409 BOOKING_EXPIRED, seats released
```

## 11. Waitlist: join, offer, accept (Build 8, S11/S12)

When a tier is sold out, attendees can queue (quantity 1–10):

```bash
curl -s -X POST http://localhost:3000/api/waitlist \
  -H 'content-type: application/json' -H "Authorization: Bearer $BAYO_TOKEN" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":1}"
# -> 201 {"status":"waiting","position":1,...}
#    seats available -> 409 NOT_SOLD_OUT · already queued -> 409 ALREADY_ON_WAITLIST
```

When a seat frees (cancel/expiry/decline), the head of the line is
*offered* it for 15 minutes — the seats are held for them specifically:

```bash
curl -s http://localhost:3000/api/waitlist/me -H "Authorization: Bearer $BAYO_TOKEN"
# -> {"entries":[{"status":"offered","offerExpiresAt":"..."}]}

curl -s -X POST http://localhost:3000/api/waitlist/$ENTRY_ID/accept -H "Authorization: Bearer $BAYO_TOKEN"
# -> 201 pending booking (pay it as in step 8). Too late -> 409 OFFER_EXPIRED (seat passed on).
curl -s -X POST http://localhost:3000/api/waitlist/$ENTRY_ID/decline -H "Authorization: Bearer $BAYO_TOKEN"
# -> 200 declined; the seat passes to the next person immediately.
```

## Health check

```bash
curl -s http://localhost:3000/health
```
