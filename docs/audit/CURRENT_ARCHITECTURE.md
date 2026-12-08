# CURRENT_ARCHITECTURE.md

Audit of the live Panda Kids system, 9 December 2026.

Evidence used:
- live responses from `https://www.pandakids.store` and `https://cpandapanel.pandakids.store` (headers, HTML, API JSON);
- the live bundles (`/assets/index-BJLFWx_I.js`, `assets/js/admin.js` and friends);
- the live source tree in this workspace at `/downloads/panda-live/panda-kids-store` (115 files under `functions/`, 26 files under `src/`, `public/`, `scripts/`, `vite.config.js`, `package.json`);
- this repository (`Panda-Kids-Store`): `main` holds an Angular/Fastify port, `v2-react-express` holds a React/Express + MongoDB port.

Nothing in the live system was modified. Every live call was a read.

Status of the ports in this repository, stated plainly: the Node/Express + MongoDB builds (`main` with
Angular/Fastify, `v2-react-express` with React/Express) are parked as of 9 December 2026. The owner chose
Cloudflare Workers + D1, so nothing built on Node and MongoDB is progress towards this work, and no further
work will go into those branches.

## 1. What runs in production

| Layer | What it is | Evidence |
| --- | --- | --- |
| Hosting | Cloudflare Pages, free plan, project `panda-kids-store` | response headers (`cf-nel`, `report-to`, `x-build: 20261208-2215-BJLFWx_I`), Cloudflare Pages Analytics beacon in the HTML |
| Storefront | Preact 10.24 + preact-iso 2.8, built with Vite 5 (`@preact/preset-vite`), 26 source files | `package.json` of the live source, hashed bundle `/assets/index-BJLFWx_I.js` (371 KB) |
| Backend | Cloudflare Pages Functions (file-based routing), 115 `.js` files, plain JS on the D1 binding | `functions/` tree, `functions/api/_middleware.js` |
| Database | Cloudflare D1 (SQLite), database `panda-kids-db`, 38 tables in use | table names extracted from the SQL in `functions/`, D1 idioms (`datetime('now')`, `sqlite_master`) |
| Admin panel | Its own subdomain `cpandapanel.pandakids.store`, server-rendered HTML (96 KB) plus vanilla JS: `admin.js` (387 KB), `common.js` (36 KB), `dash.js`, `o360.js`, `ximport.js`, SheetJS from CDN | admin HTML head, bundle sizes |
| Images | Served from the same origin by a function: `/api/img/<id>` | `functions/api/img`, product JSON `image_url: "/api/img/77"` |
| Alerts | Telegram bot to a private channel; push subscriptions table exists | `functions/api/_ordertg.js`, `_notify.js`, `push_log`, `push.js` |

There is no persistent server, so no websockets and no long-running worker. Everything is a request-scoped function.

## 2. Request path

```
browser ──▶ Cloudflare edge (CSP, HSTS, cache)
             ├─ /                → static Preact build (index.html + /assets/*)
             ├─ /api/*           → Pages Function (functions/api/**)
             │                      ├─ guard (anti-scrape, rate limit, origin)
             │                      ├─ auth (staff token | customer token | OTP)
             │                      └─ D1 query (SQLite)
             └─ /api/img/<id>    → image function
cpandapanel.pandakids.store ──▶ static admin HTML + JS ──▶ same /api/admin/* functions
```

Security headers are real and enforced: strict CSP with nonces on the storefront and sha256 hashes on the admin, `frame-ancestors 'none'`, HSTS, `noindex` on the panel, `Permissions-Policy` without camera or microphone.

## 3. Authentication and authorisation as built

- Staff sign in at `/api/admin/login`; the panel keeps a signed token (HMAC over `exp|user|role`), sent as `Authorization: Bearer`. Verified live: `GET /api/admin/orders` without a token answers `401 {"error":"unauthorized"}`.
- Roles in the code: `owner`, plus staff roles routed by area (`orders`, `products`) and `vendor` for the supplier-ish portal at `/api/vendor/*`.
- Two-factor (TOTP) exists (`functions/api/admin/totp.js`, `_totp.js`), enforced for admin accounts.
- Customers: mobile-number sign-in with OTP (`functions/api/otp/*`), social sign-in scaffolding for Google and Facebook (`functions/api/auth/google.js`, `facebook.js`), customer token with a version counter so a password change signs every device out.
- Guards: rate limiting per IP and per action (`_ratelimit.js`), a bot/user-agent guard on catalogue reads (`_guard.js`), a blocklist of customers (`blocked_customers`), audit rows (`activity_log`).

## 4. Business capabilities that already exist

Order flow: creation (`/api/orders`), events (`order_events`), statuses `new → confirmed → shipped → delivered` plus `canceled` and the `returned*` family, customer self-cancel rules, COD plus a card rail through xpay (test mode), stock holds and deduction (`_hold.js`, `_stock.js`, `inventory_movements`), coupons with per-customer limits and redemptions, governorate shipping fees and closed governorates, order tracking by token (`/api/track`), customer accounts with addresses, reviews, complaint requests, cart leads, affiliates (built, currently disabled), expenses and monthly closes, per-order cost snapshots, sales forecasts, CRM tasks, activity log, error log, backups endpoint.

Admin modules that exist (48 function files, 76 paths found in the panel bundles): overview/dashboard, orders and order 360, products and variants, categories, inventory and movements, customers, coupons, shipping and zones, banners, blocks and page content, staff, settings, theme, exports (CSV/XLSX), expenses and margins, affiliates and payouts, vendors and settlements, requests, reviews, tasks, approvals, leads, errors, activity, push, telegram, backup, import.

## 5. What is genuinely missing against the new brief

- Suppliers as a domain: there is no `suppliers` table and no supplier↔product link with purchase cost, availability and lead time. `vendor` is a label on a product and a sub-order row, not a supplier record with contacts, coverage, payment terms or reliability. No fulfillment requests, no assignment engine, no supplier portal scoping beyond the simple `/api/vendor/orders` view.
- Returns as a case: the order carries `return_type`, `return_reason`, `refund_amount`, `returned_at`, `restocked`, but there is no return case, no inspection step, no liability, no reason reporting.
- Inventory: no supplier-reported availability, no per-supplier stock, no "confirmation required" state.
- Payments: xpay only (test mode). No Paymob, Kashier or Fawry adapters, no webhook verification beyond xpay, no reconciliation report.
- Shipping: zones and fees exist; there is no carrier integration and no adapter layer for Bosta or Mylerz.
- Permissions: three effective areas plus vendor. The eight roles in the brief do not exist, and permissions are enforced by area, not per module and action.
- Reports: sales, margins and expenses exist; there is no profitability per supplier, no fulfilment performance, no return-rate-by-reason, no per-governorate breakdown in one place.
- Notifications: Telegram and email. No WhatsApp Cloud API, no per-event notification log with retry.

## 6. Known operational limits, from the live record

- The free D1 plan allows 5M row reads a day, resetting 02:00 Cairo. Panda exhausted it on 5 December 2026 around 19:00: the store returned `503 db unavailable` until the reset, and a static catalogue fallback was added so the site still opens.
- No server process means no background jobs beyond scheduled functions; anything long-running has to be a cron trigger or an external service.
- Admin and storefront share the same API and database, which is why a storefront deploy can affect the panel.

## 7. Source and access that is not available here

- No Cloudflare account access from this environment: account analytics, D1 query logs and deployment history cannot be read, only the public behaviour.
- The D1 schema is created lazily by the functions (`CREATE TABLE IF NOT EXISTS` inside the handlers). There is no single migration file; `schema.sql` in the tree is a stale starter from the LAMMA era and does not describe the live tables.
- No credentials for xpay, Telegram, email, Google or Facebook exist in this workspace; all such integrations can only be inspected as code.

## 8. Verdict in one paragraph

The live stack already implements a working e-commerce backend: catalogue with variants and images, cart and checkout, orders with an event trail, customers, coupons, governorates, inventory movements, expenses, margins, exports, staff with 2FA, audit logs, and a storefront that is fast and Arabic-first. It is not a prototype. What it does not implement is the dropshipping model (suppliers as first-class records, fulfillment requests, assignment, supplier settlements), return cases, granular permissions, payment and carrier provider adapters, and the reporting that depends on supplier costs. Extending this stack costs 0 EGP per month at today's volume and 5 USD per month if the D1 read limit is hit again; replacing it with a Node server and MongoDB costs at least 5 to 12 USD per month plus the migration risk of moving a live store with real orders.
