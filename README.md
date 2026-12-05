# Panda Kids Store — React + Express rebuild

A standalone rebuild of https://www.pandakids.store with a **React 19** storefront, a **React admin console**
and a **Node 22 + Express 5 + MongoDB** API. Arabic RTL, same routes, same copy and the same `/api/*` contract as
the live store, so the two can be compared side by side.

The earlier Angular + Fastify build of the same store lives in its own repository
(https://github.com/MohamedTarekBar/Panda-Kids-Store); this repository holds only the React + Express project.

## Stack

| Layer | Tech |
| --- | --- |
| API | Node 22, Express 5, Mongoose 8, TypeScript, zod config validation |
| Storefront | React 19, Vite 6, TypeScript, Tailwind 4, RTL |
| Admin console | React (same app, served at `/admin2`), staff sign-in with TOTP |
| Database | MongoDB 7 (local, Atlas M0, or in-memory for tests) |
| Tests | Vitest + mongodb-memory-server, Playwright for e2e |
| Lint | ESLint 9 flat config with typescript-eslint and react-hooks |

## Layout

```
apps/api/          Express API: routes/, models.ts, lib/, migrations/, test/, seed
apps/web/          React app: pages/, admin/ (console), lib/, public/ (fonts, css, assets)
e2e/               Playwright specs against a local server
scripts/           one-off migration helpers
docs/              API contract, security notes, test matrix
```

## Run it (3 steps)

```bash
# 1. install MongoDB Community 7 and start it (default port 27017)
#    macOS:  brew tap mongodb/brew && brew install mongodb-community && brew services start mongodb-community
#    Windows/Linux: install the MSI/tarball and start the service (mongod)

# 2. install the project
npm install

# 3. start API and web together
npm run dev
```

Open http://localhost:5173 for the store and http://localhost:5173/admin2 for the console
(staff login `admin` / `dev-admin-password` on a fresh database).

That is all the setup there is. The first run creates the database `panda` on
`mongodb://127.0.0.1:27017`, applies the migrations and loads the demo catalogue by itself, so the
store has products, categories and shipping fees immediately. No `.env` file is needed: every
setting has a working default, and `apps/api/.env.example` lists them for when you want to change one.

```bash
npm run seed                  # reload the demo catalogue (idempotent, rewrites settings)
npm run seed -- --reset       # empty the store collections first
npm run build && npm start    # production build: API serves the built web app on :4000
```

## Checks

```bash
npm run lint        # ESLint over apps/ and e2e/
npm run typecheck   # tsc --noEmit in every workspace
npm test            # API suite (in-memory MongoDB) + web unit tests
npm run build       # API tsc build + web production build
npm run e2e         # Playwright, needs the API running on :4000
```

## Engineering conventions

These are the rules the project is held to; where the code does not meet them yet it is listed as debt, not hidden.

- **Layers.** `routes/` only parse the request, check the role and shape the response. Business rules live in
  `application/` (use cases such as `OrderService`) or `lib/` (one topic per file: pricing, stock, coupons, guard).
  Persistence is the Mongoose models in `models.ts`; schema changes ship as numbered files in `migrations/`.
- **One responsibility per file.** A route file may not grow business rules; a page may not grow data fetching that
  belongs in a hook (`pages/cart/useCheckout.ts`).
- **Types over `any`.** New code is typed; `@typescript-eslint/no-explicit-any` reports the remaining legacy `any`
  as a warning so the debt stays visible and shrinks with each change.
- **Errors.** Every handler answers with a JSON `{ error }` and a real status code; a failed database call is `503`,
  a missing permission `401/403`, bad input `400`. Client-facing text is Arabic, log text is English.
- **Security.** Every admin route checks the staff role first; the request body is validated before use; user text is
  escaped before it reaches HTML or a printed slip; secrets come from the environment only.
- **Tests.** A behaviour change comes with a test in `apps/api/test` (API) or next to the module (web). `npm test`
  must pass before a push; `npm run lint` and `npm run typecheck` must be clean.

## Known limits

- **Payments are not live-ready.** Fawry is reached through XPay and the merchant code `788` is still unconfirmed by
  the provider; the card and wallet flow is wired but has only been exercised in test mode.
- **A successful test checkout is not payment readiness.** Treat the checkout as verified for orders and stock only.
- **`stock_v2` is off by default.** The legacy rule applies: a new cash-on-delivery order holds no stock until it is
  confirmed. Turning the flag on changes stock behaviour and needs its own review.
- WhatsApp OTP needs a Meta Business account, a dedicated number and a payment method; email OTP needs a verified
  sending domain. Both stay inert until their keys are set.
- This project never writes to the live store: the live site is read-only reference (GET requests and screenshots).
