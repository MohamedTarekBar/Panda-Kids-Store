# Panda Kids Store (باندا كيدز ستور)

A standalone rebuild of https://www.pandakids.store: **Node.js 22 + Fastify 5 + Mongoose (MongoDB)** backend and an
**Angular 22** storefront (RTL Arabic), with the live admin console served from the same origin.
The goal is a 1:1 match of the live site: same design, routes, Arabic copy and API contract (`/api/*`, unversioned like live).

Demo: https://panda-kids-store-api.onrender.com (Render free web service + MongoDB Atlas M0, seeded demo data).
It is a separate environment: it never touches the live Cloudflare site, its D1 database or any production credential.

## Stack

| Layer    | Tech |
| -------- | ---- |
| Backend  | Fastify 5, Mongoose 8, TypeScript, zod config validation, pino logs |
| Frontend | Angular 22 (standalone, zoneless, lazy routes), RTL, Cairo font |
| Admin    | the live admin console (`frontend/public/admin.html`) pointed at `/api/admin/*` |
| Database | MongoDB 7 (Atlas M0, Docker, or in-memory for tests) |
| Tests    | Vitest + mongodb-memory-server |
| CI       | GitHub Actions: backend typecheck + tests, frontend build |

## Run it

Docker (API + storefront + MongoDB):

```bash
cp backend/.env.example backend/.env      # set ADMIN_PASSWORD and TOKEN_SECRET (openssl rand -hex 32)
docker compose up --build                 # http://localhost:4000
```

`SEED_ON_BOOT=true` (compose default) upserts the demo catalogue at start. **Set it to `false` for a real store**,
because the seed rewrites settings on every boot.

Without Docker:

```bash
# needs a MongoDB on 127.0.0.1:27017 (e.g. `docker run -p 27017:27017 mongo:7`)
cd backend && npm ci && npm run seed && npm run dev      # API on :4000
cd frontend && npm ci && npm start                       # ng serve with an /api proxy, :4200
```

Owner login on the admin console (`/admin`): username `admin`, password = `ADMIN_PASSWORD`. Change it after first sign-in.

## Configuration

All environment variables are validated at boot (`backend/src/config.ts`); a bad value stops the process with a readable
error. Production refuses to boot with the development `ADMIN_PASSWORD`. See `backend/.env.example` for every variable.
Optional integrations (Google sign-in, Resend email codes, XPay/Fawry, Telegram, WhatsApp) stay inert until their keys are set.
No secret is stored in the repo; set them as environment variables on the host.

## Database migrations

A real migration system (`backend/src/migrations/`): numbered, ordered, idempotent `up`/`down`, applied versions recorded in
the `migrations` collection. Mongoose `autoIndex` is off, so **indexes exist only through migrations**
(001 storefront indexes, 002 expense ledger indexes).

```bash
npm run migrate -- status | up | down      # from backend/
```

`MIGRATE_ON_BOOT=true` (default) applies pending migrations at start. Tests cover fresh apply, idempotence and rollback.

## Operations

- **Health**: `GET /healthz` (process up), `GET /readyz` (MongoDB connected, 503 otherwise). Used by Docker and Render.
- **Logging**: structured JSON (pino) with request ids; `authorization` headers are redacted; `LOG_LEVEL` sets verbosity.
- **API versioning**: the public contract is `/api/*` exactly as on the live site (the existing storefront and admin depend on it).
  A breaking change would ship under a new `/api/v2` prefix, never by editing `/api/*`.
- **API docs**: `GET /api/openapi.json` (OpenAPI 3.0, generated from the registered routes) and `GET /api/docs`.
- **Rate limiting**: per-IP limits on checkout, OTP, coupons, game and a global API cap (`rate_log` collection).
- **Security headers**: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production;
  same-origin CORS allow-list; staff tokens are HMAC-signed with expiry; the anti-scrape guard blocks bot user agents on catalogue reads.
  There is no Content-Security-Policy yet (see "Not done").
- **Admin audit log**: every staff mutation writes to `activity_log` (viewable and exportable in the console).
- **Image import safety**: only https URLs, no raw IPs, hostnames that resolve to private ranges are refused.

### Backups

Two options, both restore-tested.

1. Built-in logical backup, no external tools (gzipped NDJSON per collection):

   ```bash
   cd backend && npm run build
   npm run backup -- ./backups/$(date +%F)            # writes <collection>.ndjson.gz
   npm run restore -- ./backups/2026-11-29 --drop     # --drop replaces existing documents
   ```

   `backend/test/backup.test.ts` backs up, deletes and restores the catalogue in CI.
2. Native: `docker compose exec mongo mongodump --db pandakids --archive --gzip > backup.gz` and
   `mongorestore --archive --gzip --drop` to restore.

Schedule nightly with cron (`0 3 * * * cd /opt/panda/backend && npm run backup -- /backups/$(date +\%F)`) and copy the files
off the machine. **Atlas M0 has no automatic backups**, so on the free tier this script is the backup. No off-site
destination is configured yet (needs a decision from the owner).

### Keep-alive (documented, not enabled)

Render's free web service sleeps after about 15 minutes idle, so the first request after a pause takes several seconds.
A scheduled ping to `/healthz` every 10 minutes avoids it. It is **not enabled** here.

## Tests

```bash
cd backend && npm test      # 30 tests
```

- Contract tests: public API shapes, anti-scrape, checkout (COD, order code `P-YYYYMMDD-XXXX`, 22-char track token), validation.
- Admin tests: owner-only access, affiliates and payouts, vendor commission math, expenses, CSV exports, import safety, OpenAPI, headers.
- Migration tests and a backup/restore round trip.
- End-to-end (Playwright, iPhone viewport, `e2e/`): storefront RTL render, all main routes without script errors, product page,
  API checks, admin login rejection, and a synthetic COD order placed and tracked. Run: `cd e2e && npm ci && npx playwright install chromium && npm test`
  against a running server (`BASE_URL`, default http://localhost:4000). CI runs it on every push.

## Business rules carried over from live

- **Stock**: `stock_v2` is **OFF by default**, so stock is deducted when an order is marked delivered (the live behaviour).
  The v2 rules (COD deducts at shipped, online at paid, floor at 0 with a shortage flag, restock only what was deducted)
  are implemented and tested separately and switch on with the `stock_v2` setting.
- **Coupons** require sign-in. **Order codes** `P-YYYYMMDD-XXXX`. **Tracking** by a 22-character token.
- **Payments**: COD, card and Fawry under payment method `xpay`. Orders have a payment hold window (30 min card, 25 h Fawry).

## Honest scope: what is not proven or not done

- **Fawry service code 788 is unconfirmed by XPay.** It is carried from the live site; do not treat it as verified.
- **A test checkout is not proof of live payment readiness.** Real card/Fawry payments need XPay keys and XPay's own confirmation; none are configured here.
- Google sign-in needs the deployed origin added in Google Cloud; email codes on the demo reach only the owner's address
  (no verified sending domain in Resend).
- Demo-customer orders are simulated by design (same as live).
- Not done yet: Content-Security-Policy, a dedicated accessibility audit, off-site backup storage,
  a custom domain (the demo runs on onrender.com), GitHub Pages hosting (the app uses root-absolute URLs, so it needs a root-path host).
- Telegram "pull" is disabled, as on live (the bot only sends order notifications).

## Layout

```
backend/src/   config.ts  app.ts  index.ts  openapi.ts  seed.ts  migrate.ts
               models.ts  lib/live.ts (stock, coupons, auth, rate limits)  migrations/  scripts/backup.ts
               routes/    public.ts authcust.ts pay.ts vendor.ts admin/*.ts
frontend/      Angular app (src/app), static admin console and assets (public/)
Dockerfile     one image: API + built storefront     docker-compose.yml   app + MongoDB
render.yaml    Render blueprint (free web service)   .github/workflows   CI
```
