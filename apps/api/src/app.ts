// The HTTP application: Express 5 on top of the same Mongoose models, ported from the
// Fastify build with identical edge behaviour (same-origin writes, the anti-scraping
// guard on catalogue reads, a short public cache purged by admin writes, the same
// redirects and the same 404). Every route keeps the live store's unversioned
// `/api/...` contract, because the storefront and the admin console call exactly
// these paths.
import compression from 'compression';
import express, { type Express, type NextFunction, type Request, type Response, type Router } from 'express';
import http from 'node:http';
import mongoose from 'mongoose';
import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from './config.js';
import { ErrLog, nextId, nowUtc } from './models.js';
import { tgNotify } from './lib/live.js';
import { ADMIN_CSP, buildCsp, inlineScriptHashes } from './lib/csp.js';
import { NOT_FOUND_BODY, PROBE_PATH, SPA_ROUTES } from './lib/spa-routes.js';
import { publicRoutes } from './routes/public.js';
import { authCustRoutes } from './routes/authcust.js';
import { payRoutes } from './routes/pay.js';
import { adminRoutes } from './routes/admin/index.js';
import { vendorRoutes } from './routes/vendor.js';
import { supplierRoutes } from './routes/supplier.js';
import { buildSpec, collectRoutes, docsHtml, type RouteInfo } from './openapi.js';

/** Content-Security-Policy: same-origin by default, with the third-party scripts the storefront really uses (Google/Facebook sign-in, map tiles, TikTok pixel). */
export const CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline' https://accounts.google.com https://connect.facebook.net https://unpkg.com https://cdn.sheetjs.com https://analytics.tiktok.com; style-src 'self' 'unsafe-inline' https://unpkg.com https://accounts.google.com; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://accounts.google.com https://*.facebook.com https://analytics.tiktok.com; frame-src https://accounts.google.com https://*.facebook.com; object-src 'none'; form-action 'self' https://accounts.google.com; base-uri 'self'; frame-ancestors 'self'";

const PUBLIC_READS = /^\/api\/(products|categories|banners|search|img)(\/|$)/;
const GOOD_BOT =
  /googlebot|bingbot|bingpreview|facebookexternalhit|facebot|whatsapp|twitterbot|telegrambot|linkedinbot|slackbot|pinterest|applebot|duckduckbot|yandex|storeapp|google-inspectiontool|adsbot|mediapartners/i;
const BAD_UA =
  /python-requests|python-urllib|scrapy|aiohttp|httpx|go-http-client|libwww|curl\/|wget|java\/|apache-httpclient|node-fetch|axios|undici|headlesschrome|phantomjs|selenium|puppeteer|playwright|httrack|scrapingbee|apify|crawl4ai|colly|mechanize|jsoup|okhttp\/[0-9.]+ *$/i;

/** Public reads that get the 15s/30s cache (same list as the live edge middleware). */
const CACHEABLE = new Set(['/api/products', '/api/categories', '/api/banners', '/api/settings', '/api/shipping']);
const CACHE_TTL_MS = 30_000;
/** Successful writes that must not purge the public cache (admin dashboards etc). */
const NO_PURGE = /^\/api\/admin\/(activity|tasks|login|staff|errors|events|leads|stream|dashboard|stats)/;

const scraperHits = new Map<string, { t: number; n: number }>();
const readCache = new Map<string, { at: number; body: unknown; status: number }>();

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.map': 'application/json; charset=utf-8',
};

/** Same 301s as the live store's public/_redirects (kept in sync with the deployed site). */
const REDIRECTS: Record<string, string> = {
  '/checkout': '/cart', '/checkout/': '/cart', '/product.html': '/product', '/shop.html': '/shop', '/cart.html': '/cart',
  '/track.html': '/track', '/account.html': '/track', '/faq.html': '/faq', '/terms.html': '/terms', '/privacy.html': '/privacy',
  '/returns.html': '/returns', '/size-guide.html': '/size-guide',
};

/** What the tests and the entrypoint drive: an Express app plus the bits they used from Fastify. */
export interface PandaApp {
  app: Express;
  /** In-process request against the app (the test harness used Fastify's inject). */
  inject(opts: InjectOptions): Promise<InjectResult>;
  listen(port?: number, host?: string): Promise<string>;
  close(): Promise<void>;
}

export interface InjectOptions {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
  url: string;
  payload?: unknown;
  headers?: Record<string, string>;
}

export interface InjectResult {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
  payload: string;
  raw: { statusCode: number; headers: Record<string, string | string[] | undefined> };
  json(): any;
}

export async function logError(kind: string, msg: string, url = '', ua = ''): Promise<void> {
  try {
    const text = String(msg || '').slice(0, 900);
    const existing: any = await ErrLog.findOne({ kind, msg: text }).lean();
    if (existing) await ErrLog.updateOne({ id: existing.id }, { $inc: { n: 1 }, $set: { last: nowUtc() } });
    else await ErrLog.create({ id: await nextId('errors'), kind, msg: text, url: String(url).slice(0, 300), ua: String(ua).slice(0, 300), n: 1, first: nowUtc(), last: nowUtc() });
    await tgNotify(`⚠️ ${kind}: ${text.slice(0, 300)}${url ? `\n${url}` : ''}`);
  } catch {
    /* never let the monitor break a request */
  }
}

/** The one 404 for probes and unknown API paths: same status, body and headers every time, nothing that hints at what exists. */
function plain404(res: Response) {
  return res.status(404).set('Cache-Control', 'no-store').type('text/plain; charset=utf-8').send(NOT_FOUND_BODY);
}
function sendJson(res: Response, status: number, body: unknown) {
  return res.status(status).set('Cache-Control', 'no-store').send(body);
}

/** A Router that records the paths it registers, so the OpenAPI document can never drift from the code. */
function recordingRouter(registry: RouteInfo[]): Router {
  const router = express.Router();
  const methods = ['get', 'post', 'put', 'patch', 'delete', 'all'] as const;
  for (const m of methods) {
    const original = (router as any)[m].bind(router);
    (router as any)[m] = (url: string, ...handlers: any[]) => {
      registry.push({ method: m === 'all' ? 'get' : m, url });
      return original(url, ...handlers);
    };
  }
  return router;
}

/** Same-origin check that also accepts the explicit allow-list, and answers preflights. */
function sameOriginMiddleware(config: AppConfig) {
  const allowedOrigins = new Set([config.storeUrl, ...config.corsOrigins]);
  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    let selfOrigin = false;
    if (origin) {
      try { selfOrigin = new URL(origin).host === String(req.headers['x-forwarded-host'] || req.headers.host || ''); } catch { selfOrigin = false; }
    }
    const sameOrigin = !origin || selfOrigin || allowedOrigins.has(origin);
    if (sameOrigin) {
      if (origin) res.set('Access-Control-Allow-Origin', origin);
      res.set('Access-Control-Allow-Credentials', 'true');
    }
    if (req.method === 'OPTIONS') return res.status(204).send(null);
    if (!sameOrigin) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 403, { error: 'forbidden_origin' });
      return next(); // cross-origin reads are answered without an allow-origin header
    }
    return next();
  };
}

/** Security headers, mirroring the live edge middleware. */
function securityHeaders(config: AppConfig, storefrontCsp: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('X-Frame-Options', 'SAMEORIGIN');
    res.set('Content-Security-Policy', /^\/(admin(\.html)?\/?|assets\/js\/(admin|common|dash|gm|o360|ximport)\.js)(\?|$)/.test(req.url) ? ADMIN_CSP : storefrontCsp);
    res.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self)');
    res.set('Vary', 'Origin');
    if (config.isProduction) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  };
}

/** Anti-scraping for public catalogue reads (in-process counter, best effort). */
function antiScrape() {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const p = req.url.split('?')[0];
    if (!PUBLIC_READS.test(p)) return next();
    const ua = String(req.headers['user-agent'] || '');
    if (GOOD_BOT.test(ua)) return next();
    if (!ua || ua.length < 12 || BAD_UA.test(ua)) return sendJson(res, 403, { error: 'blocked' });
    if (!/^\/api\/img(\/|$)/.test(p)) {
      const ip = req.ip || 'x';
      const now = Date.now();
      const e = scraperHits.get(ip);
      if (!e || now - e.t > 60_000) {
        scraperHits.set(ip, { t: now, n: 1 });
        if (scraperHits.size > 5000) scraperHits.clear();
      } else {
        e.n++;
        if (e.n > 150) return res.status(429).set('Retry-After', '60').send({ error: 'rate_limited' });
      }
    }
    return next();
  };
}

/** Short-lived cache for public reads; purged by any admin/order write. */
function publicCache() {
  return (req: Request, res: Response, next: NextFunction) => {
    const url = req.url.split('?')[0];
    if (req.method !== 'GET' || req.url.includes('?') || !CACHEABLE.has(url) || req.headers.authorization) return next();
    const hit = readCache.get(url);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      res.set('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60');
      res.set('X-LM-Cache', 'HIT');
      return res.status(hit.status).send(hit.body);
    }
    const send = res.send.bind(res);
    (res as any).send = (body: any) => {
      if (res.statusCode === 200 && body && typeof body === 'object') {
        res.set('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60');
        if (!res.getHeader('X-LM-Cache')) res.set('X-LM-Cache', 'MISS');
        readCache.set(url, { at: Date.now(), body, status: 200 });
      }
      return send(body);
    };
    return next();
  };
}

/** Any successful admin/vendor/order write drops the public cache. */
function purgeOnWrite() {
  return (req: Request, res: Response, next: NextFunction) => {
    res.on('finish', () => {
      const url = req.url.split('?')[0];
      if (req.method !== 'GET' && req.method !== 'HEAD' && res.statusCode < 400 && !NO_PURGE.test(url)
        && (url.startsWith('/api/admin/') || url.startsWith('/api/vendor/') || url === '/api/orders')) {
        readCache.clear();
      }
    });
    next();
  };
}

function redirects() {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const i = req.url.indexOf('?');
    const to = REDIRECTS[i < 0 ? req.url : req.url.slice(0, i)];
    if (to) return res.redirect(301, to + (i < 0 ? '' : req.url.slice(i)));
    return next();
  };
}

export async function buildApp(config: AppConfig): Promise<PandaApp> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxyHops || false);
  app.set('query parser', 'simple'); // flat string query values, as the Fastify build had

  // The admin UI sends Content-Type: application/json on bodyless DELETE/POST calls.
  // Accept an empty JSON body (like the live Workers runtime) and still 400 on malformed JSON.
  // The XPay webhook signs the exact bytes it sent, so this one path keeps the raw body.
  app.use('/api/pay/xpay-webhook', express.raw({ type: '*/*', limit: '12mb' }), (req: Request, _res: Response, next: NextFunction) => {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    (req as any).rawBody = raw;
    try { req.body = raw ? JSON.parse(raw) : undefined; } catch { req.body = undefined; }
    next();
  });
  const jsonParser = express.json({ limit: 12 * 1024 * 1024 });
  app.use((req, res, next) => {
    jsonParser(req, res, (err: any) => {
      if (err) {
        const e: any = new Error('bad json');
        e.statusCode = 400;
        return next(e);
      }
      if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        && Object.keys(req.body as object).length === 0 && !Number(req.headers['content-length'] || 0)) {
        req.body = undefined; // bodyless request: same as the Fastify parser
      }
      next();
    });
  });
  app.use(compression({ threshold: 1024 }));

  const registry: RouteInfo[] = [];
  const storefrontCsp = buildCsp(config.frontendDist ? inlineScriptHashes(path.resolve(config.frontendDist)) : []);

  app.use(securityHeaders(config, storefrontCsp));
  app.use(sameOriginMiddleware(config));
  app.use(antiScrape());
  app.use(publicCache());
  app.use(purgeOnWrite());
  app.use(redirects());

  // Liveness / readiness for containers and load balancers.
  app.get('/healthz', (_req, res) => res.send({ ok: true, service: 'panda-kids-store', time: new Date().toISOString() }));
  app.get('/readyz', (_req, res) => {
    const db = mongoose.connection.readyState === 1;
    res.status(db ? 200 : 503).send({ ok: db, db: mongoose.connection.readyState });
  });

  const api = recordingRouter(registry);
  await publicRoutes(api, config.liveEnv);
  await authCustRoutes(api, config.liveEnv);
  await payRoutes(api, config.liveEnv);
  await adminRoutes(api, config.liveEnv);
  await vendorRoutes(api, config.liveEnv);
  await supplierRoutes(api, config.liveEnv);
  app.use(api);

  const routes = collectRoutes(registry);
  app.get('/api/openapi.json', (_req, res) => res.set('Cache-Control', 'no-cache').send(buildSpec(routes, '1.0.0')));
  app.get('/api/docs', (_req, res) => res.type('text/html; charset=utf-8').send(docsHtml(buildSpec(routes, '1.0.0'))));

  // Optionally serve the built storefront from the same origin (single-container deploy).
  if (config.frontendDist) {
    const root = path.resolve(config.frontendDist);
    const indexHtml = path.join(root, 'index.html');
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      let urlPath = decodeURIComponent(req.url.split('?')[0]);
      // Dedicated admin host (live: cpandapanel.pandakids.store). When PANEL_HOST is set the panel is served at "/" on that host
      // only, and /admin, /admin/, /admin.html answer 404 everywhere else. Unset = single-host mode (/admin works, used by the demo).
      const panelHost = (process.env.PANEL_HOST || '').toLowerCase();
      const host = String(req.headers.host || '').toLowerCase().split(':')[0];
      const onPanel = !!panelHost && host === panelHost;
      if (onPanel) {
        res.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
        if (urlPath === '/robots.txt') return res.type('text/plain; charset=utf-8').send('User-agent: *\nDisallow: /\n');
        if (urlPath === '/' || urlPath === '/index.html' || urlPath === '/admin' || urlPath === '/admin/') urlPath = '/admin.html';
      } else if (panelHost) {
        if (['/admin', '/admin/', '/admin.html'].includes(urlPath)) return plain404(res);
      } else if (urlPath === '/admin' || urlPath === '/admin/') urlPath = '/admin.html'; // pretty URL, as on the live edge
      if (urlPath.startsWith('/api/') || PROBE_PATH.test(urlPath)) return plain404(res);
      const target = path.normalize(path.join(root, urlPath));
      if (!target.startsWith(root)) return sendJson(res, 403, { error: 'forbidden' });
      const exists = fs.existsSync(target) && fs.statSync(target).isFile();
      const known = SPA_ROUTES.has(urlPath.replace(/^\/+|\/+$/g, ''));
      // A missing file (anything with an extension) is a bare 404; an unknown page gets the branded 404 with a real status.
      if (!exists && !known && path.extname(urlPath)) return plain404(res);
      const file = exists ? target : indexHtml;
      if (!fs.existsSync(file)) return plain404(res);
      if (!exists && !known) res.status(404).set('X-Robots-Tag', 'noindex, nofollow');
      const ext = path.extname(file).toLowerCase();
      const immutable = /\/assets\//.test(file) || /-[A-Z0-9]{8}\.(js|css)$/.test(file);
      res.set('Content-Type', CONTENT_TYPES[ext] || 'application/octet-stream');
      res.set('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
      return res.sendFile(file);
    });
  }

  app.use((req: Request, res: Response) => plain404(res));

   
  app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
    const status = err?.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    if (status >= 500) {
      console.error(err);
      void logError('server', err?.stack || err?.message || String(err), req.url.split('?')[0], String(req.headers['user-agent'] || ''));
    }
    return sendJson(res, status, status >= 500 ? { ok: false, error: 'خطأ في السيرفر' } : { error: err?.message || 'request_failed' });
  });

  let server: http.Server | null = null;
  let baseUrl = '';

  async function ensureServer(): Promise<string> {
    if (server && baseUrl) return baseUrl;
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    const addr = server!.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
    return baseUrl;
  }

  return {
    app,
    async listen(port = Number(process.env.PORT || 4000), host = '0.0.0.0') {
      server = http.createServer(app);
      await new Promise<void>((resolve) => server!.listen(port, host, () => resolve()));
      baseUrl = `http://127.0.0.1:${port}`;
      return baseUrl;
    },
    async inject(opts: InjectOptions): Promise<InjectResult> {
      const base = await ensureServer();
      const headers: Record<string, string> = { ...(opts.headers || {}) };
      let body: string | undefined;
      if (opts.payload !== undefined) {
        body = typeof opts.payload === 'string' ? opts.payload : JSON.stringify(opts.payload);
        if (!headers['content-type'] && !headers['Content-Type']) headers['content-type'] = 'application/json';
        headers['content-length'] = String(Buffer.byteLength(body));
      }
      const url = new URL(opts.url, base);
      const result = await new Promise<InjectResult>((resolve, reject) => {
        const req = http.request(
          { host: '127.0.0.1', port: Number(url.port), path: url.pathname + url.search, method: opts.method, headers },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c) => chunks.push(Buffer.from(c)));
            res.on('end', () => {
              const text = Buffer.concat(chunks).toString('utf8');
              resolve({
                statusCode: res.statusCode || 0,
                headers: res.headers,
                body: text,
                payload: text,
                raw: { statusCode: res.statusCode || 0, headers: res.headers },
                json: () => JSON.parse(text),
              });
            });
          },
        );
        req.on('error', reject);
        if (body) req.write(body);
        req.end();
      });
      return result;
    },
    async close() {
      if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
      baseUrl = '';
    },
  };
}
