import { buildCsp, inlineScriptHashes, ADMIN_CSP } from './lib/csp.js';
import compress from '@fastify/compress';
import { PROBE_PATH, SPA_ROUTES, NOT_FOUND_BODY } from './lib/spa-routes.js';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import multipart from '@fastify/multipart';
import mongoose from 'mongoose';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { AppConfig } from './config.js';
import { ErrLog, nextId, nowUtc } from './models.js';
import { tgNotify } from './lib/live.js';
import { publicRoutes } from './routes/public.js';
import { authCustRoutes } from './routes/authcust.js';
import { payRoutes } from './routes/pay.js';
import { adminRoutes } from './routes/admin/index.js';
import { vendorRoutes } from './routes/vendor.js';
import { buildSpec, collectRoutes, docsHtml } from './openapi.js';

/**
 * Build the API. Every route keeps the live store's unversioned `/api/...`
 * contract (the storefront and the admin console call exactly these paths), so
 * the edge middleware behaviour is reproduced here: same-origin only writes,
 * the anti-scraping guard on public catalogue reads, a short cache on public
 * reads that any admin write purges, and an error monitor that records
 * server failures.
 */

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
function plain404(reply: FastifyReply) {
  return reply.status(404).header('Cache-Control', 'no-store').type('text/plain; charset=utf-8').send(NOT_FOUND_BODY);
}
function sendJson(reply: FastifyReply, status: number, body: unknown) {
  return reply.status(status).header('Cache-Control', 'no-store').send(body);
}

export async function buildApp(config: AppConfig): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      redact: { paths: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-api-key"]'], censor: '[redacted]' },
    },
    trustProxy: (config.trustProxyHops || false) as unknown as boolean, // number of proxy hops (Fastify accepts a count)
    bodyLimit: 12 * 1024 * 1024,
  });
  // The admin UI sends Content-Type: application/json on bodyless DELETE/POST calls. Accept an empty JSON body (like the live Workers runtime) and still 400 on malformed JSON.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, raw, done) => {
    const text = String(raw || '');
    if (!text.trim()) return done(null, undefined);
    try { done(null, JSON.parse(text)); } catch { const e: any = new Error('bad json'); e.statusCode = 400; done(e, undefined); }
  });


  const routeList = collectRoutes(app);
  await app.register(compress, { global: true, threshold: 1024, encodings: ['br', 'gzip'] }); // text assets and JSON only; images are skipped by content type
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

  const allowedOrigins = new Set([config.storeUrl, ...config.corsOrigins]);

  const storefrontCsp = buildCsp(config.frontendDist ? inlineScriptHashes(path.resolve(config.frontendDist)) : []);
  // Security headers + same-origin CORS lock-down, mirroring the live edge middleware.
  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header('X-Frame-Options', 'SAMEORIGIN');
    reply.header('Content-Security-Policy', /^\/(admin(\.html)?\/?|assets\/js\/(admin|common|dash|gm|o360|ximport)\.js)(\?|$)/.test(req.url) ? ADMIN_CSP : storefrontCsp);
    reply.header('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self)');
    reply.header('Vary', 'Origin');
    if (config.isProduction) reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');

    const origin = req.headers.origin;
    let selfOrigin = false;
    if (origin) {
      try { selfOrigin = new URL(origin).host === String(req.headers['x-forwarded-host'] || req.headers.host || ''); } catch { selfOrigin = false; }
    }
    const sameOrigin = !origin || selfOrigin || allowedOrigins.has(origin);
    if (sameOrigin) {
      if (origin) reply.header('Access-Control-Allow-Origin', origin);
      reply.header('Access-Control-Allow-Credentials', 'true');
    }
    if (req.method === 'OPTIONS') {
      return sendJson(reply.status(204), 204, null);
    }
    if (!sameOrigin) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(reply, 403, { error: 'forbidden_origin' });
      return; // cross-origin reads are answered without an allow-origin header
    }

    // Anti-scraping for public catalogue reads (in-process counter, best effort).
    if ((req.method === 'GET' || req.method === 'HEAD') && PUBLIC_READS.test(req.url.split('?')[0])) {
      const ua = String(req.headers['user-agent'] || '');
      if (!GOOD_BOT.test(ua)) {
        if (!ua || ua.length < 12 || BAD_UA.test(ua)) return sendJson(reply, 403, { error: 'blocked' });
        const p = req.url.split('?')[0];
        if (!/^\/api\/img(\/|$)/.test(p)) {
          const ip = req.ip || 'x';
          const now = Date.now();
          const e = scraperHits.get(ip);
          if (!e || now - e.t > 60_000) {
            scraperHits.set(ip, { t: now, n: 1 });
            if (scraperHits.size > 5000) scraperHits.clear();
          } else {
            e.n++;
            if (e.n > 150) return reply.status(429).header('Retry-After', '60').send({ error: 'rate_limited' });
          }
        }
      }
    }
  });

  // Short-lived cache for public reads; purged by any admin/order write.
  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    const url = req.url.split('?')[0];
    if (req.method !== 'GET' || req.url.includes('?') || !CACHEABLE.has(url) || req.headers.authorization) return;
    const hit = readCache.get(url);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      reply.header('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60');
      reply.header('X-LM-Cache', 'HIT');
      return reply.status(hit.status).send(hit.body);
    }
  });
  app.addHook('onSend', async (req: FastifyRequest, reply: FastifyReply, payload) => {
    const url = req.url.split('?')[0];
    if (req.method === 'GET' && CACHEABLE.has(url) && reply.statusCode === 200 && !req.headers.authorization) {
      reply.header('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60');
      if (!reply.getHeader('X-LM-Cache')) reply.header('X-LM-Cache', 'MISS');
      if (typeof payload === 'string') {
        try { readCache.set(url, { at: Date.now(), body: JSON.parse(payload), status: 200 }); } catch { /* non-JSON: not cached */ }
      }
    }
    if (
      req.method !== 'GET' && req.method !== 'HEAD' && reply.statusCode < 400 &&
      !NO_PURGE.test(url) && (url.startsWith('/api/admin/') || url.startsWith('/api/vendor/') || url === '/api/orders')
    ) {
      readCache.clear();
    }
    return payload;
  });

  // Same 301s as the live store's public/_redirects (kept in sync with the deployed site).
  const REDIRECTS: Record<string, string> = {
    '/checkout': '/cart', '/checkout/': '/cart', '/product.html': '/product', '/shop.html': '/shop', '/cart.html': '/cart',
    '/track.html': '/track', '/account.html': '/track', '/faq.html': '/faq', '/terms.html': '/terms', '/privacy.html': '/privacy',
    '/returns.html': '/returns', '/size-guide.html': '/size-guide',
  };
  app.addHook('onRequest', async (req, reply) => {
    const i = req.url.indexOf('?');
    const to = REDIRECTS[i < 0 ? req.url : req.url.slice(0, i)];
    if (to && (req.method === 'GET' || req.method === 'HEAD')) return reply.redirect(to + (i < 0 ? '' : req.url.slice(i)), 301);
  });

  app.setErrorHandler((err: any, req: FastifyRequest, reply: FastifyReply) => {
    const status = err?.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    if (status >= 500) {
      req.log.error(err);
      void logError('server', err?.stack || err?.message || String(err), req.url.split('?')[0], String(req.headers['user-agent'] || ''));
    }
    return sendJson(reply, status, status >= 500 ? { ok: false, error: 'خطأ في السيرفر' } : { error: err?.message || 'request_failed' });
  });

  app.setNotFoundHandler((req: FastifyRequest, reply: FastifyReply) => {
    return plain404(reply);
  });

  // Liveness / readiness for containers and load balancers.
  app.get('/healthz', async () => ({ ok: true, service: 'panda-kids-store', time: new Date().toISOString() }));
  app.get('/readyz', async (_req, reply) => {
    const db = mongoose.connection.readyState === 1;
    return reply.status(db ? 200 : 503).send({ ok: db, db: mongoose.connection.readyState });
  });

  await publicRoutes(app, config.liveEnv);
  await authCustRoutes(app, config.liveEnv);
  await payRoutes(app, config.liveEnv);
  await adminRoutes(app, config.liveEnv);
  await vendorRoutes(app, config.liveEnv);

  app.get('/api/openapi.json', async (_req, reply) => reply.header('Cache-Control', 'no-cache').send(buildSpec(routeList, '1.0.0')));
  app.get('/api/docs', async (_req, reply) => reply.type('text/html; charset=utf-8').send(docsHtml(buildSpec(routeList, '1.0.0'))));

  // Optionally serve the built Angular storefront from the same origin (single-container deploy).
  if (config.frontendDist) {
    const root = path.resolve(config.frontendDist);
    const indexHtml = path.join(root, 'index.html');
    app.get('/*', async (req: FastifyRequest, reply: FastifyReply) => {
      let urlPath = decodeURIComponent(req.url.split('?')[0]);
      // Dedicated admin host (live: cpandapanel.pandakids.store). When PANEL_HOST is set the panel is served at "/" on that host
      // only, and /admin, /admin/, /admin.html answer 404 everywhere else. Unset = single-host mode (/admin works, used by the demo).
      const panelHost = (process.env.PANEL_HOST || '').toLowerCase();
      const host = String(req.headers.host || '').toLowerCase().split(':')[0];
      const onPanel = !!panelHost && host === panelHost;
      if (onPanel) {
        reply.header('X-Robots-Tag', 'noindex, nofollow, noarchive');
        if (urlPath === '/robots.txt') return reply.type('text/plain; charset=utf-8').send('User-agent: *\nDisallow: /\n');
        if (urlPath === '/' || urlPath === '/index.html' || urlPath === '/admin' || urlPath === '/admin/') urlPath = '/admin.html';
      } else if (panelHost) {
        if (['/admin', '/admin/', '/admin.html'].includes(urlPath)) return plain404(reply);
      } else if (urlPath === '/admin' || urlPath === '/admin/') urlPath = '/admin.html'; // pretty URL, as on the live edge
      if (urlPath.startsWith('/api/') || PROBE_PATH.test(urlPath)) return plain404(reply);
      const target = path.normalize(path.join(root, urlPath));
      if (!target.startsWith(root)) return sendJson(reply, 403, { error: 'forbidden' });
      const exists = fs.existsSync(target) && fs.statSync(target).isFile();
      const known = SPA_ROUTES.has(urlPath.replace(/^\/+|\/+$/g, ''));
      // A missing file (anything with an extension) is a bare 404; an unknown page gets the branded 404 with a real status.
      if (!exists && !known && path.extname(urlPath)) return plain404(reply);
      const file = exists ? target : indexHtml;
      if (!fs.existsSync(file)) return plain404(reply);
      if (!exists && !known) {
        reply.status(404).header('X-Robots-Tag', 'noindex, nofollow');
      }
      const ext = path.extname(file).toLowerCase();
      const immutable = /\/assets\//.test(file) || /-[A-Z0-9]{8}\.(js|css)$/.test(file);
      reply.header('Content-Type', CONTENT_TYPES[ext] || 'application/octet-stream');
      reply.header('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
      return reply.send(Readable.toWeb(fs.createReadStream(file)));
    });
  }

  return app;
}
