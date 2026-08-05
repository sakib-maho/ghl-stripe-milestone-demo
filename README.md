# GHL → Stripe Milestone Payment Automation (Demo)

> **This is a personal portfolio / interview-demo project.** It is **not** an official
> GoHighLevel integration, and it is **not** production client code. The "GHL webhook" payload
> below is a **simulated example** I wrote to look like a plausible appointment-milestone event —
> a real GHL webhook would need to be adapted to match GHL's actual payload format. All Stripe
> activity uses **test mode only**.

## Overview

This service receives a webhook when a client hits a billing milestone (e.g., their 4th
appointment) and automatically charges their saved Stripe payment method — the kind of
"automate the manual follow-up" workflow that's common when a CRM (GoHighLevel, in this case)
drives billing events. The interesting engineering problem isn't the happy path, it's **making
this reliable**: webhooks get retried, arrive out of order, or get duplicated, and a naive
"charge on every webhook" implementation will double-charge a client sooner or later. This
project is built around preventing that.

It demonstrates:
- Webhook authentication (shared-secret header)
- Milestone tracking per client, with duplicate / out-of-order / skipped-milestone detection
- Stripe off-session `PaymentIntent`s with a deterministic idempotency key
- A payment-hold status and an internal (mocked) failure notification
- Reconciliation between a synchronous Stripe call and Stripe's own webhook, so a crash
  mid-request can't leave the database out of sync with what Stripe actually did
- Structured audit logging
- An automated test suite covering all of the above, with Stripe fully mocked

## Architecture

```
src/
  app.ts, server.ts        Express app wiring + entrypoint
  config/                  env validation (Zod), composition root (manual DI container)
  controllers/              thin HTTP handlers — no business logic
  routes/                   route → middleware → controller wiring
  services/
    milestone.service.ts              pure milestone decision logic (no I/O)
    stripe-payment.service.ts         builds the Stripe charge request + idempotency key
    payment-reconciliation.service.ts shared "apply Stripe result to DB" logic
    ghl-webhook.service.ts            orchestrates the whole GHL webhook flow
    notification.service.ts           INotificationService + console-log demo implementation
  repositories/             Prisma queries, incl. the "claim" insert used for locking
  middleware/               auth, validation, raw-body (for Stripe sigs), error handling
  schemas/                  Zod request schemas
  stripe/                   IStripeClient interface + real Stripe SDK wrapper
  errors/                   typed AppError hierarchy → HTTP status codes
prisma/                     schema.prisma, seed.ts
tests/                      unit/ (pure logic) and integration/ (supertest + real Postgres)
```

**Dependency injection is intentionally minimal** — no DI framework. `config/container.ts` is a
single composition root that wires concrete implementations into services; tests call the same
`buildContainer()` function with a fake `IStripeClient` / `INotificationService` injected instead.

## Request flow

```mermaid
sequenceDiagram
    participant GHL as GHL (simulated)
    participant API as Express API
    participant DB as Postgres
    participant Stripe as Stripe
    participant Notify as Notification (mock)

    GHL->>API: POST /webhooks/ghl/appointment-milestone
    API->>API: verify x-webhook-secret
    API->>API: validate payload (Zod)
    API->>DB: claim WebhookEvent (unique on eventId & clientId+appointmentNumber)
    alt already claimed
        DB-->>API: unique constraint violation
        API-->>GHL: 200 DUPLICATE
    else claimed
        API->>API: evaluateMilestone(latestMilestone, appointmentNumber)
        alt out of order / skipped
            API->>DB: mark WebhookEvent OUT_OF_ORDER / REQUIRES_REVIEW
            API-->>GHL: 409
        else charge
            API->>DB: create PaymentAttempt (PENDING, idempotencyKey)
            API->>Stripe: PaymentIntents.create(off_session, confirm: true, idempotencyKey)
            Stripe-->>API: succeeded | card_error
            API->>DB: update PaymentAttempt + WebhookEvent + Client (atomic, status-guarded)
            opt payment failed
                API->>DB: set Client.status = PAYMENT_HOLD
                API->>Notify: notifyPaymentFailure(...)
            end
            API-->>GHL: 202 SUCCEEDED | FAILED
        end
    end

    Note over Stripe,API: If the process crashes between the Stripe call and the DB write,\nStripe's own webhook reconciles the PENDING PaymentAttempt later.
    Stripe->>API: POST /webhooks/stripe (payment_intent.succeeded/payment_failed)
    API->>API: verify Stripe-Signature
    API->>DB: find PENDING PaymentAttempt (by PI id, else by idempotency key)
    API->>DB: apply result if still PENDING (no-op if already reconciled)
```

## Reliability & idempotency strategy

Three layers, in order of how early they kick in:

1. **Database claim (primary defense).** `WebhookEvent` has unique constraints on
   `externalEventId` and on `(clientId, appointmentNumber)`. The very first thing the handler
   does is `INSERT` that row. Two concurrent requests for the same event, or for the same
   client + appointment number, race on that insert — the loser gets a Postgres unique-violation
   (`P2002`), which is treated as `DUPLICATE`. **Stripe is never called until this insert wins**,
   so there is no window where two requests both reach Stripe for the same appointment.

2. **Deterministic Stripe idempotency key (defense in depth).** Every charge for a given
   client + appointment number uses the same key: `charge:{clientId}:appointment:{appointmentNumber}`,
   passed via Stripe's request options (not just metadata). Even in a hypothetical bug where the
   DB claim were bypassed, Stripe itself would return the original PaymentIntent instead of
   creating a second charge.

3. **Status-guarded reconciliation.** Applying a Stripe result to the database
   (`PaymentReconciliationService.applyPaymentResult`) is a single code path shared by both the
   synchronous `confirm()` response and the async Stripe webhook. Both writes are guarded by
   `WHERE status = 'PENDING'` — whichever one reaches the database first wins, the second is a
   safe no-op. This is what makes the Stripe webhook a true *reconciliation* mechanism (for the
   "app crashed after Stripe confirmed but before we wrote it down" case) rather than a second
   place a double-update could sneak in.

HTTP status codes are chosen so that **naive webhook retries are always safe**:
`202` (new, processed), `200` (already processed — duplicate), `409` (out of order / needs
review — deliberately not retried automatically), `401` (bad secret), `422` (bad payload).

## Milestone rules

Charging starts at appointment 4 (`FIRST_CHARGE_APPOINTMENT_NUMBER`, default 4). The exact
decision table (implemented as a pure function in `src/services/milestone.service.ts`):

| Client state | appointmentNumber | Decision |
|---|---|---|
| no prior charge | `< 4` | ignored (not chargeable yet, `202`) |
| no prior charge | `== 4` | **charge** |
| no prior charge | `> 4` | requires review (`409`) — first milestone was skipped |
| `latestSuccessfulMilestone = N` | `<= N` | out of order (`409`) |
| `latestSuccessfulMilestone = N` | `== N + 1` | **charge** |
| `latestSuccessfulMilestone = N` | `> N + 1` | requires review (`409`) — a milestone was skipped |

`latestSuccessfulMilestone` is only advanced **after** Stripe confirms success — a failed charge
never lets the client "skip ahead."

## Database design summary

- **Client** — one row per billed client; tracks `latestSuccessfulMilestone` and `status`
  (`ACTIVE` / `PAYMENT_HOLD`).
- **WebhookEvent** — one row per inbound GHL webhook; doubles as the concurrency-safe claim via
  its two unique constraints (`externalEventId`; `clientId + appointmentNumber`). Records the
  raw payload for auditing.
- **PaymentAttempt** — one row per charge attempt; unique `idempotencyKey`, indexed
  `stripePaymentIntentId` (used by the reconciliation webhook), decline metadata on failure.

## Setup

### Prerequisites
- Node.js 20+
- Docker (for Postgres)
- A Stripe **test-mode** account

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment
```bash
cp .env.example .env
```
Fill in `GHL_WEBHOOK_SECRET` (any string — this is a shared secret you invent for the demo),
`STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (see "Stripe test-mode setup" below).

### 3. Start Postgres
```bash
docker compose up -d
```

### 4. Run migrations
```bash
npm run prisma:migrate
```

### 5. Seed a sample client
```bash
npm run prisma:seed
```
This creates `client_001` (`John Smith`) with `latestSuccessfulMilestone = 3`, so the example
curl request below (appointment 4) will trigger a real charge attempt. **Before running it for
real**, replace the seed's `stripeCustomerId` / `defaultPaymentMethodId` with a real Stripe
test-mode customer and payment method (see below) — `prisma/seed.ts` documents this.

### 6. Run the server
```bash
npm run dev
```

## Stripe test-mode setup

1. Create a Stripe account (or use an existing one) and switch to **test mode**.
2. Get your test secret key from the Stripe Dashboard → Developers → API keys → put it in
   `STRIPE_SECRET_KEY`.
3. Create a test customer and attach a test payment method, e.g. via the Stripe CLI:
   ```bash
   stripe customers create --name "John Smith"
   stripe payment_methods attach pm_card_visa --customer <cus_id>
   ```
   (`pm_card_visa` is one of [Stripe's built-in test payment method tokens](https://stripe.com/docs/testing).)
   Update `prisma/seed.ts` (or the `Client` row directly) with the resulting `cus_...` and `pm_...` ids.
4. For the `/webhooks/stripe` endpoint, forward events locally with the Stripe CLI:
   ```bash
   stripe listen --forward-to localhost:3000/webhooks/stripe
   ```
   Copy the `whsec_...` signing secret it prints into `STRIPE_WEBHOOK_SECRET`.
5. To see a decline, use a [Stripe test card](https://stripe.com/docs/testing#declined-payments)
   for the payment method instead (e.g. `pm_card_chargeDeclinedInsufficientFunds`).

## Running tests

```bash
npm test
```

Integration tests use `supertest` against the real Postgres instance from `docker-compose.yml`
(tables are truncated between tests) with a **fake `IStripeClient`** injected via
`buildContainer({ stripeClient, ... })` — no real Stripe API calls happen in the test suite, and
test files run serially since they share that one database. Unit tests cover the milestone
decision table and the Stripe request-building logic in isolation.

```bash
npm run typecheck   # tsc --noEmit
npm run lint         # eslint
```

## Example requests

### curl
```bash
curl -X POST http://localhost:3000/webhooks/ghl/appointment-milestone \
  -H "Content-Type: application/json" \
  -H "x-webhook-secret: $GHL_WEBHOOK_SECRET" \
  -d '{
    "eventId": "evt_ghl_123",
    "clientId": "client_001",
    "clientName": "John Smith",
    "appointmentNumber": 4,
    "stripeCustomerId": "cus_test123",
    "timestamp": "2026-08-05T00:00:00Z"
  }'
```

### Example success response (`202`)
```json
{ "status": "SUCCEEDED" }
```

### Example duplicate response (`200`)
```json
{ "status": "DUPLICATE", "detail": "DUPLICATE_EVENT_ID" }
```

### Example failure response (`202` — charge attempted, Stripe declined)
```json
{ "status": "FAILED" }
```
(the client is moved to `PAYMENT_HOLD`, the decline is recorded on the `PaymentAttempt`, and the
mocked notification service logs a structured failure alert)

### Example out-of-order / skipped-milestone response (`409`)
```json
{ "status": "REQUIRES_REVIEW" }
```

## Assumptions

- "Appointment milestone" numbers are strictly sequential per client; the first chargeable one
  is configurable (`FIRST_CHARGE_APPOINTMENT_NUMBER`, default 4) but every milestone after that
  must arrive in order, one at a time.
- An unknown `clientId` is treated as a `422` validation error rather than auto-creating a
  client — in this demo, clients are provisioned out-of-band (via the seed script).
- The GHL payload shape in the prompt is taken as-is; this is explicitly **not** derived from
  official GHL documentation.
- Off-session `PaymentIntent`s that land in `requires_action` (rather than `succeeded` or a
  card error) are treated as a failure for this demo, since there's no customer present to
  complete additional authentication.

## Production improvements (out of scope for this demo)

- Replace the console-log `ConsoleNotificationService` with a real provider (SendGrid, SES,
  PagerDuty) behind the existing `INotificationService` interface.
- Re-fetch (or `SELECT ... FOR UPDATE`) the `Client` row inside the same transaction as the
  webhook claim, so milestone evaluation can't read a stale `latestSuccessfulMilestone` if two
  *different* appointment numbers for the same client arrive in the same instant. (This can't
  cause a double charge — the claim + idempotency key still prevent that — but it could cause an
  avoidable `REQUIRES_REVIEW` under rare concurrent traffic.)
- Add retry/backoff for transient Stripe network errors, distinct from card declines.
- Add authentication/authorization for the health endpoint and structured request logging
  (correlation IDs) across the whole request lifecycle.
- Move the seed data (test customer/payment method ids) out of source and into a documented
  manual setup step or a `.env`-driven config, since they're inherently environment-specific.
- Add monitoring/alerting on the `REQUIRES_REVIEW` and `PAYMENT_HOLD` states, since both require
  a human to unblock a client in this design.

## Security considerations

- The GHL webhook secret is compared with a timing-safe comparison (`crypto.timingSafeEqual`)
  to avoid leaking it via response-time side channels.
- The Stripe webhook is authenticated via Stripe's own signature verification
  (`stripe.webhooks.constructEvent`), not just the shared secret pattern used for the GHL side.
- No card numbers or full payment method details are ever stored — only Stripe's own IDs
  (`stripeCustomerId`, `defaultPaymentMethodId`, `stripePaymentIntentId`).
- `.env` is git-ignored; `.env.example` contains no real secrets.
- There is no endpoint that creates or exposes clients over HTTP — client provisioning is a
  local seed script only, so there's no unauthenticated data-creation surface to lock down.
