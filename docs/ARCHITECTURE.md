# Panda Kids Store: architecture

Panda Kids Store is being rebuilt as a dropshipping platform for the Egyptian market. The
live store stays up and untouched until the new platform passes the end-to-end acceptance
scenario; cutover to pandakids.store happens after that.

## What the repository contains today

A monorepo, one git repository, two apps plus tests:

| Path | What it is |
| --- | --- |
| `apps/api` | Node 22 + Express 5 + Mongoose 8 API. 57 TypeScript files, 45 collections, 4 public route families (`public`, `authcust`, `pay`, `vendor`) and 13 admin route modules. |
| `apps/web` | React + TypeScript + Vite + Tailwind storefront (Arabic RTL, mobile first) and the admin console at `/admin2`. 30 `.tsx` files. |
| `e2e` | Playwright specs (smoke, accessibility, CSP, login, UX) and screenshot scripts. |
| `docs` | This documentation. |

Inside `apps/api/src`:

- `domain/` pure state machines, no database access: `orderLifecycle.ts`, `supplierLifecycle.ts`.
- `application/` use cases: `OrderService` (order creation, stock holds, coupons), `OrderQueueService`,
  `CouponService`, `CustomerDirectoryService`.
- `routes/` HTTP transport only: validate, call a service, serialise.
- `lib/` cross-cutting modules: auth and tokens, OTP and TOTP, CSP, rate limiting, stock, coupons,
  notifications (Telegram, WhatsApp, email), theme, tracking.
- `models.ts` and `supplierModels.ts` Mongoose schemas.

Tests today: 102 API tests in 13 files, 6 web tests in 2 files, all run with `npm test`.

Seed data is the real live catalogue: 16 Chicco products with Arabic and English names, prices,
images and stock; 1 category; 27 shipping rows (Cairo and Giza at 50 EGP, 2 to 4 days); 7 settings;
one owner account. It is the starting point of the migration, not demo filler.

## What already works and is reused

- Guest checkout. `LOGIN_REQUIRED` defaults to `0`, so an order needs no account. This is what the
  spec asks for; the live site's login-required checkout is not carried over.
- COD as the default payment method, with Fawry and card rails present but off.
- Order creation with duplicate protection, stock holds, coupon validation, governorate shipping fees.
- Order tracking by public token, customer self-cancel rules, returns fields on the order.
- The admin console: orders queue, products, inventory, customers, coupons, shipping zones, requests,
  reviews, staff, activity log, expenses, dashboard KPIs.
- A first supplier portal at `/vendor` (list assigned sub-orders, accept, mark ready, mark picked up,
  flag out of stock). It is the seed of the supplier portal in the spec.
- Supplier-ish data that already exists: `Product.vendor`, `VendorSubOrder`, `VendorSettlement`,
  `Staff.role = 'vendor'`, commission statements.

## Stack decision

Keep React + TypeScript + Vite + Tailwind on the front end and Node + Express + Mongoose + Zod +
Vitest on the back end. Reasons:

1. The spec says to preserve an existing stack unless there is a documented reason to change it.
2. It is the stack the user asked for in December (React, Node/Express, MongoDB) and the one the
   current branch is built and tested on.
3. It runs on free tiers: MongoDB Atlas M0 or a local mongod, any free Node host, Vite static assets.
4. A rewrite would throw away a working storefront, a tested admin console and 102 passing tests,
   and would risk the parity work already done against the live catalogue.

No paid service is required anywhere. Shipping companies, WhatsApp, email and payments stay behind
interfaces with manual fallbacks, as the spec requires.

## Layers

```
routes/            HTTP only: parse, authorise, call a service, serialise
application/       use cases, one per business operation, transaction-safe
domain/            pure rules: state machines, money maths, assignment scoring
models / schemas   Mongoose collections, indexes
lib/               auth, rate limiting, notifications, CSP, theme, tracking
```

Rules that hold everywhere:

- A status is never written directly. `assertTransition` from `domain/` decides, then the change is
  recorded as an `OrderEvent` with the actor and the time.
- Every mutation that moves money or stock is idempotent: a request id or a natural key guards it.
- Supplier cost and supplier identity never cross into a customer response.
- Inputs are validated with Zod at the route boundary.

## Build order

1. Inspect and document (this document, `DATA-MODEL.md`, `STATE-MACHINES.md`). Done.
2. Supplier domain: suppliers, supplier products, fulfillment requests, assignment engine.
3. Order lifecycle wired to the state machine, with the audit trail and the legacy status projection.
4. Admin: supplier management, assignment queue, customer service dashboard, finance.
5. Supplier portal rebuilt on fulfillment requests, scoped server side per supplier.
6. Returns and refunds, supplier settlements and invoices.
7. Customer storefront on the new checkout (guest, COD, Panda branding and copy).
8. Notifications with manual fallbacks, then tests, then the acceptance scenario.
