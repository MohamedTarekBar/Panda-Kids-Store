# EXISTING_API_DOCUMENTATION.md

The live HTTP contract, as observed on 9 December 2026. Everything is same-origin under
`https://www.pandakids.store/api/*`, unversioned, JSON in and JSON out, `Cache-Control: no-store` unless
stated. The admin panel on `cpandapanel.pandakids.store` calls the same origin's `/api/admin/*`.

How this inventory was built, so it can be checked:

1. every path referenced by the deployed panel bundles (`assets/js/admin.js`, `common.js`, `dash.js`,
   `o360.js`, `page-content`, `ximport.js`) was extracted from the shipped JavaScript;
2. every route file in the live source snapshot at `/downloads/panda-live/panda-kids-store/functions/api`
   was listed;
3. the two lists were compared, and each path only the bundle knows was probed live. A missing route
   answers `404 {"error":"not_found"}` while an existing protected route answers
   `401 {"error":"unauthorized"}`, which tells them apart without credentials.

## Authentication model

| Caller | How it authenticates | Failure |
| --- | --- | --- |
| Staff | `Authorization: Bearer <staff token>`, HMAC over `exp\|user\|role` | `401 {"error":"unauthorized"}` |
| Customer | `Authorization: Bearer <customer token>` (versioned, revoked by a password change) | `401` |
| Supplier (vendor role) | staff token with role `vendor`, scoped server side | `401` |
| Anonymous | none | reads allowed on the public catalogue only |

Confirmed live: `GET /api/admin/orders` → `401 {"error":"unauthorized"}`; `GET /api/admin/zzz-not-real` →
`404 {"error":"not_found"}`.

## Public storefront endpoints (no token)

| Path | Purpose | Observed shape |
| --- | --- | --- |
| `GET /api/products` | catalogue, active products, filtering and paging | `{"products":[{id,code,sku,slug,name,category,subcategory,description,price,old_price,sizes,image_url,images,stock,...}]}` |
| `GET /api/categories` | category list | array of categories with counts |
| `GET /api/settings` | public settings | `{announcement,announcement_link,free_shipping_over,pixel_meta,pixel_tiktok,logo_light,logo_dark,logo_favicon,contact_address,contact_phone,contact_email,delivery_min_days,delivery_max_days,season}` |
| `GET /api/shipping` | fees and closed governorates | `{"fees":{"القاهرة":50,"الجيزة":50},"closed":[...21 governorates]}` |
| `GET /api/banners` | home banners | banner rows |
| `GET /api/reviews` | published reviews | review rows |
| `GET /api/catalog/suggest?q=` | search suggestions | `{"q":"شيكو","items":[{type:"product",id,name,name_en,price,image_url,category}]}` |
| `GET /api/img/<id>` | product image bytes | image with cache headers |
| `GET /api/theme.css` | live theme as CSS | generated from settings |
| `POST /api/orders` | create an order | `{ok,code,track_token,total,...}`; `code` is `P-YYYYMMDD-XXXX` |
| `GET /api/track?t=<token>` | guest tracking | order state and labels; token is 22 characters |
| `POST /api/cancel-order` | customer self-cancel inside the rules | `{ok}` or a reason |
| `POST /api/coupon` / `GET /api/coupon?offer=` | validate a code / check an offer | `{ok,discount}` or `{ok:false,reason,min}` |
| `POST /api/lead`, `POST /api/ev`, `POST /api/err` | cart lead, analytics event, client error | `{ok}` |
| `POST /api/game` | hero game draw | server-side draw, rate limited |
| `GET /api/my-addresses` | signed-in customer addresses | address rows |

Guard behaviour: catalogue reads are blocked for obvious bot user agents, and requests are rate limited
per IP. Live reads with a normal browser user agent work; a bare `curl` user agent does not.

## Customer account endpoints

`/api/auth/config`, `/api/auth/google`, `/api/auth/facebook`, `/api/auth/me`, `/api/auth/profile`,
`/api/auth/orders`, `/api/auth/requests`, `/api/auth/reviews`, `/api/auth/email-send`,
`/api/auth/email-verify`, `/api/auth/delete`, and the OTP family under `/api/otp/*`
(`send`, `verify`, and the supporting files). Sign-in is by mobile number with an OTP; social sign-in
exists for Google and Facebook.

## Payment endpoints

`/api/pay/rules` (which methods are allowed for a cart, and why), `/api/pay/xpay` (create a payment),
`/api/pay/xpay-sync`, `/api/pay/xpay-webhook` (provider callback), `/api/pay/_state.js`. Only xpay is
wired, in test mode. No Paymob, Kashier or Fawry adapter exists.

## Supplier-ish (vendor) endpoints

`GET /api/vendor/orders` (sub-orders assigned to the signed-in vendor, with their lines and totals),
`POST /api/vendor/orders` (accept, ready, picked up, flag out of stock), `GET /api/vendor/stats`.
Scoped by the vendor role; customer name, phone and address are not returned.

## Admin endpoints

48 function files in the source snapshot, 76 paths referenced by the panel, 17 paths that exist live but
are absent from the snapshot.

Snapshot (each is `/api/admin/<name>`): activity, affiliates, aff-orders, aff-payouts, approvals, backup,
banners, blocks, categories, coupons, customer-delete, customers, dashboard, errors, events, expenses
(plus allocation, costs, dashboard, orders), export, exports, game, inventory, leads, login, margins,
orders, password, pay-rules, product-import, products (plus import), push, remove, requests, reviews,
settings, shipping, staff, stats, stream, tasks, telegram (plus pull), theme, totp, upload, vendors,
zones.

Present live but not in the snapshot (probed: `401`, so the route exists): banner-slots, banner-themes,
bosta, brand-banners, content-i18n, i18n-strings, offers, page-content, pages, product-en,
purchase-orders, reorder, search, sections, story-intro, suppliers, test-order. Only `enroll` answered
`404`, so it is not deployed.

That difference matters: production runs a newer build than the source snapshot in this workspace. Any
work on suppliers, purchase orders or Bosta must start by reading the deployed code path, not the
snapshot.

## Contract rules that must not change

1. Paths stay unversioned under `/api/*`. A new backend that moves them breaks the storefront and the panel.
2. Order codes keep the `P-YYYYMMDD-XXXX` shape; tracking tokens stay 22 characters; both appear in links
   the customer may already hold.
3. Product ids are numeric and part of the public contract (`/product/<slug>`, `/api/img/<id>`).
4. `GET /api/shipping` keeps `fees` as a governorate→fee map and `closed` as a list of governorate names.
5. Money fields are numbers in EGP, never strings; `price: null` means "price on request" and the UI has a
   state for it.
6. Errors keep the `{"error":"..."}` shape with 400/401/403/404/409/429/503 codes; the panel and the
   storefront both branch on them.
7. The image endpoint stays `/api/img/<id>` so existing `<img>` URLs and cached pages keep working.

## What is documented nowhere and should be

Request and response bodies for the admin write paths are not documented anywhere in the code or the
panel; they are inferred by the panel's own calls. The first deliverable of any backend work should be a
generated reference (the React port in this repository already builds one from the registered routes at
`/api/docs`, which is the pattern to keep).
