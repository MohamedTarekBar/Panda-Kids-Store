# Panda Kids Store — باندا كيدز ستور

Full e-commerce project: **Node.js + Fastify + Mongoose (MongoDB)** backend and an
**Angular** storefront + admin dashboard (RTL Arabic). Mirrors the live Panda Kids
Store business rules, rebuilt on a stable, self-hosted stack.

## Stack

| Layer    | Tech                                                        |
| -------- | ----------------------------------------------------------- |
| Backend  | Node.js 22, Fastify 5, Mongoose 8 (MongoDB 7), TypeScript   |
| Frontend | Angular 22 (standalone, zoneless), RTL Arabic, Cairo font   |
| Database | MongoDB 7 (Docker / local / in-memory for tests & demo)     |
| Tests    | Vitest + mongodb-memory-server (backend), Vitest (frontend) |

## Quick start (Docker)

```bash
cp backend/.env.example backend/.env   # then edit secrets
docker compose up --build
```

- Storefront: http://localhost:4200
- API: http://localhost:4000/api/v1 (probes: `/healthz`, `/readyz`)
- Seed the admin + demo catalog: `docker compose exec backend npm run seed`
  (admin phone `01000000000`, password from `SEED_ADMIN_PASSWORD`; admin UI at /admin)

## Quick start (no Docker)

```bash
cd backend && npm install && npm run demo     # in-memory MongoDB, seeded, on :4000
cd frontend && npm install && npm start       # ng serve with /api proxy, on :4200
```

## Project layout

```
backend/
  src/
    config.ts            env config, validated with zod (fails fast on bad/insecure config)
    app.ts               Fastify app: CORS, multipart, error handler, health probes, /api/v1
    index.ts             boot: connect -> migrate -> listen (graceful shutdown)
    migrate.ts           migration CLI (up | down | status)
    migrations/          versioned, ordered, idempotent migrations + runner
    models/              Mongoose models (users, products, orders, coupons, ...)
    services/
      stock.ts           SINGLE stock authority (deduct/restock) - see "Stock rules"
      holds.ts           stock holds for open orders + lazy expiry sweep
      coupons.ts         shared coupon eligibility - the only place discounts compute
      pricing.ts         server-side cart pricing + payment-method availability
      payments/          provider interface + COD / card / Fawry / valU providers
      telegram.ts        Telegram order notifications (no-op when unconfigured)
      import.ts          product Excel import (upsert by SKU)
    routes/              auth, catalog, checkout, webhooks, admin
  test/                  24 API/rule tests against in-memory MongoDB
frontend/
  src/app/pages/         home, products, product, cart, checkout (2-step), track,
                         pay-demo, account, admin dashboard, admin order 360
```

## Stock rules (enforced server-side only)

One function, `syncStock(orderId)`, is called by every path (admin status change,
payment webhook, manual confirmation, bulk flows):

- **COD**: stock deducts when the order is **shipped** (or delivered if it skipped shipped).
- **Online (card/Fawry/valU)**: stock deducts when payment becomes **paid**.
- Deduction is claimed by an atomic flag (`stockDeducted` false→true): a repeated
  webhook or double click can never double-deduct.
- Stock never goes below 0; a shortage takes what exists and **flags the order**
  (`stockIssue` + timeline + visible in admin) for review.
- Cancel / returned_shipment (and COD back to new/confirmed) restock **exactly**
  what that order deducted (`stockLines`); canceling before deduction restocks nothing.
- Open orders (new/confirmed) **hold** their quantity for availability; unpaid online
  holds expire (card 30 min, Fawry 25 h) via a lazy sweep on order placement and admin lists.
- Every movement writes a row to `stockaudits` (product, delta, before/after, trigger, by).

## Coupons (shared eligibility rules)

`validateCoupon` is the only place a discount is computed (cart preview, offer
checks, order placement). Rules: audience (`all`/`new`/`returning`), per-customer
cap, global max uses, minimum subtotal, percent/fixed capped by `maxDiscount`
and never more than the subtotal. "Same customer" = same account, same phone, or
same address fingerprint (SHA-256 of normalized governorate+address). Canceled
orders free the code. Expiry is a Cairo calendar date. Seeded: `WELCOME10`
(10% first order, capped at 50 EGP).

## Payments

Provider interface (`services/payments/provider.ts`): checkout only talks to the
interface, so wiring the real gateway (XPay) means replacing the provider files.

- **COD**: no initiation.
- **Card / valU**: redirect flow (this build ships a **demo gateway page** at
  `/pay-demo/:number`, enabled only outside production) that calls the same code
  path as the real webhook.
- **Fawry**: returns a payment reference + instructions (service code from
  `FAWRY_SERVICE_CODE`, default 788); paid later via webhook.
- Minimum totals: Fawry and valU each require a 50 EGP total (configurable).
- Products may restrict methods (`allowedPaymentMethods`, e.g. card-only).
- Webhook: `POST /api/v1/webhooks/payments/:method` with header
  `X-Signature: $PAYMENT_WEBHOOK_SECRET`; idempotent; on `paid` it deducts stock.

## Orders

- Guest checkout (no account) and account checkout; accounts keep home/work addresses.
- Guest tracking: order number + phone (`/track`).
- Duplicate guard: a re-submit of the same cart by the same phone within 3 minutes
  returns the original order.
- Statuses: new → confirmed → shipped → delivered, plus canceled /
  returned_shipment / returned_customer. Final states are immutable.
- A COD order cannot ship before a call/WhatsApp contact is logged (admin UI enforces).
- Order 360 and customer 360 pages in the admin dashboard; staff roles
  `support` / `admin` / `owner` (owner manages staff).
- Shipping fees per governorate (`shippingzones`); an inactive zone rejects orders.

## Database migrations

Versioned, ordered, idempotent scripts in `backend/src/migrations/`
(`001_initial_indexes`, `002_order_stock_ledger-fields`); applied versions are
tracked in the `migrations` collection. Indexes are created by migrations, not by
the app. Migrations run automatically at boot (`MIGRATE_ON_BOOT=true`) and manually:

```bash
cd backend
npm run migrate -- status   # what is applied
npm run migrate -- up       # apply pending
npm run migrate -- down     # roll back the latest
```

`002` shows the upgrade path for existing data: orders delivered before the stock
rule are marked already-deducted so the new triggers never touch them; nothing else
about old rows changes. Migration tests cover a fresh DB, a re-run (idempotency),
and a down→up round trip.

## Stability basics

- **Config validation**: all env validated with zod at boot; production refuses to
  boot with default secrets (`JWT_SECRET`, `PAYMENT_WEBHOOK_SECRET`).
- **Structured logging**: Fastify/pino JSON logs; `authorization` and
  `x-signature` headers are redacted. `LOG_LEVEL` controls verbosity.
- **Health**: `GET /healthz` (process up), `GET /readyz` (MongoDB connected, 503 otherwise).
- **API versioning**: everything under `/api/v1`.
- **CI**: `.github/workflows/ci.yml` runs typecheck + tests + build for backend
  and frontend on every push/PR.

## Backups

MongoDB data lives in the `mongo-data` volume. Backup/restore:

```bash
docker compose exec mongo mongodump --db pandakids --archive --gzip > backup-$(date +%F).gz
cat backup-2026-11-29.gz | docker compose exec -T mongo mongorestore --db pandakids --archive --gzip --drop
```

Schedule nightly via cron: `0 3 * * * cd /opt/panda && docker compose exec -T mongo mongodump --db pandakids --archive --gzip > /backups/panda-$(date +\%F).gz`
Keep backups off the same machine (object storage / second disk).

## Tests

```bash
cd backend && npm test     # 24 tests: auth, checkout, coupons, stock rules, holds, migrations, Excel import
cd frontend && npm test    # app shell + cart service
```

Backend tests run against a fresh in-memory MongoDB per file - no services needed.

## Product Excel import

`POST /api/v1/admin/products/import` (multipart field `file`, staff only).
Columns: `name | price | oldPrice | stock | category | description | sku | images`.
Rows with a `sku` upsert; rows without one create. See `sample-import.csv`.

## Honest scope notes

- The card/valU "gateway" is a local demo page; the Fawry webhook is secret-signed
  but the reference generation is local. Wiring real XPay = implement the provider
  interface with their API + point the webhook URL at `/api/v1/webhooks/payments/xpay`.
- Live-site extras not ported: social login (Google/Facebook), OTP, affiliates,
  vendors, expenses, push notifications, hero game, product variants, device/IP
  anti-abuse signals, delivery zones by map pin. The core commerce loop and all
  stated business rules (stock v2, coupons, COD guard, holds, payment methods) are in.
- Coupons here do not require sign-in (the live site does); eligibility is keyed
  to phone + address fingerprint instead.
