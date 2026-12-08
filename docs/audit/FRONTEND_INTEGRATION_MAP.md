# FRONTEND_INTEGRATION_MAP.md

How the live storefront and the live admin panel talk to the backend, and what any change on Workers and
D1 must keep working.

## Storefront

Built with Preact 10 + preact-iso and Vite 5, output in `public/` plus hashed assets. Source in `src/`:

| File | Role |
| --- | --- |
| `src/index.jsx` | app entry and router |
| `src/pages/Home.jsx` | home, hero, banners, sections |
| `src/pages/Shop.jsx` | listing with filters, sorting, paging, search |
| `src/pages/Product.jsx` | product page, variants, add to cart, related |
| `src/pages/Cart.jsx` | cart and checkout steps |
| `src/pages/Track.jsx` | order tracking by token |
| `src/pages/Account.jsx` | account, addresses, orders, requests |
| `src/pages/Login.jsx` | mobile-number sign-in with OTP |
| `src/pages/Static.jsx` | policy and info pages |
| `src/pages/Seo.jsx` | metadata, JSON-LD |
| `src/pages/Aff.jsx` | affiliate page (feature exists, disabled) |
| `src/pages/HeroGame.jsx` | hero game |
| `src/pages/Rest.jsx` | 404 and misc |
| `src/components/Card.jsx`, `Chrome.jsx`, `Icons.jsx`, `SignIn.jsx` | shared UI |
| `src/lib/data.js` | the API client: every fetch goes through here |
| `src/lib/auth.js`, `addr.js`, `geo.js`, `districts.js`, `seo.js`, `lm.js`, `fx.js`, `smooth.js` | auth state, addresses, governorates and districts, SEO, local storage, effects, smooth scroll |

The cart is client-side (local storage), not a server cart; `cart_leads` records an abandoned cart when a
phone is typed.

### What the storefront depends on

- `/api/products` for listing and product pages, including `price: null` meaning "price on request".
- `/api/categories`, `/api/banners`, `/api/settings`, `/api/shipping` for the shell of every page.
- `/api/orders` for checkout, and the returned `code` and `track_token` for the confirmation screen and
  the tracking link. Both must keep their shapes: `P-YYYYMMDD-XXXX` and 22 characters.
- `/api/coupon` for discounts, `/api/pay/rules` for which payment methods to offer.
- `/api/img/<id>` for every product image, including cached and previously shared URLs.
- `/api/track?t=` for guest tracking, `/api/auth/*` and `/api/otp/*` for accounts.
- Slugs: product URLs are `/product/<slug>` where the slug ends in `-p-<code>`; changing the slug rules
  breaks shared links and search results.

## Admin panel

`cpandapanel.pandakids.store` serves a server-rendered HTML page (96 KB) and vanilla JavaScript:
`admin.js` (387 KB, the main console), `common.js` (36 KB, shared helpers and API client), `dash.js`
(dashboard), `o360.js` (order and customer 360), `page-defaults.js` (content defaults), `ximport.js`
(imports with SheetJS). No framework and no build step, so the panel is edited by editing those files.

It talks to the same origin's `/api/admin/*` with a staff bearer token, and renders every module from the
same JSON the storefront's data comes from. That is why the panel and the storefront can never disagree
about a product or an order: one database, one API.

## Contract rules for backend work on Workers and D1

1. Keep every existing path and response shape. Add new fields, never rename or drop old ones.
2. Keep the numeric ids, the order code shape, the 22-character tracking token, and `/api/img/<id>`.
3. Keep `{"error":"..."}` bodies with the same status codes; the panel branches on them.
4. Keep `Cache-Control: no-store` on API responses that change, and keep the CSP nonces and hashes as they
   are; the storefront and the panel both rely on them.
5. Any new endpoint goes under `/api/admin/*` (staff) or `/api/*` (public) with the same guard and
   rate-limit middleware the existing routes use, so nothing new is unprotected.
6. When a response must grow, grow it in place (extra fields) and let the panel ignore what it does not
   know yet. Never ship a storefront change that requires the backend to be redeployed first in the same
   minute; deploy the backend field first, the UI second.

## What the storefront does not need and should not get

- No server-side cart, no session cookies, no framework migration. The Preact build is fast on weak
  connections today (one 371 KB bundle, one CSS file, preloaded Arabic font) and rebuilding it is risk
  without payoff.
- No change to the login rule as part of this work. Whether checkout stays login-required or becomes
  guest is the owner's product decision; it is recorded as an open question, not a technical gap.
