// Panda Kids Store (rebuild) on Cloudflare Pages: static Angular build + same-origin proxy of /api to the Render API.
// Keep in step with backend/src/lib/spa-routes.ts (a backend test compares the lists).
const SPA_ROUTES = ['', 'shop', 'product', 'cart', 'checkout', 'track', 'account', 'login', 'aff', 'faq', 'terms', 'privacy', 'returns', 'shipping', 'contact', 'size-guide', 'about', 'toys-egypt', 'admin'];
const API = 'https://panda-kids-store-api.onrender.com';
const REDIRECTS = { '/checkout': '/cart', '/checkout/': '/cart', '/product.html': '/product', '/shop.html': '/shop', '/cart.html': '/cart', '/track.html': '/track', '/account.html': '/track', '/faq.html': '/faq', '/terms.html': '/terms', '/privacy.html': '/privacy', '/returns.html': '/returns', '/size-guide.html': '/size-guide' };
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Scanner paths get the same bare 404 as the API (mirrors backend/src/lib/spa-routes.ts).
    if (/^\/(?:wp-[^/]*|xmlrpc\.php|phpmyadmin[^/]*|pma|cgi-bin|vendor|\.[^/]*|.*\/\.[^/]*)(?:\/|$)|\.(?:php\d?|asp|aspx|jsp|cgi|env|git|bak|old|sql|ini|ya?ml|log|zip|tar|gz)$/i.test(url.pathname)) {
      return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
    }
    const to = REDIRECTS[url.pathname];
    if (to) return Response.redirect(url.origin + to + url.search, 301);
    if (url.pathname.startsWith('/api/') || url.pathname === '/healthz' || url.pathname === '/readyz') {
      const headers = new Headers(request.headers);
      if (request.method !== 'GET' && request.method !== 'HEAD') headers.set('origin', API);
      return fetch(new Request(API + url.pathname + url.search, { method: request.method, headers, body: request.body, redirect: 'manual' }));
    }
    const res = await env.ASSETS.fetch(request);
    const h = new Headers(res.headers);
    // Unknown page (no file extension, not a real route): the branded Angular 404 page with a real 404 status and noindex.
    const seg = url.pathname.replace(/^\/+|\/+$/g, '');
    const unknownPage = !/\.[a-z0-9]+$/i.test(url.pathname) && !SPA_ROUTES.includes(seg) && res.status === 200;
    if (unknownPage) h.set('X-Robots-Tag', 'noindex, nofollow');
    h.set('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' https://accounts.google.com https://connect.facebook.net https://unpkg.com https://cdn.sheetjs.com https://analytics.tiktok.com; style-src 'self' 'unsafe-inline' https://unpkg.com https://accounts.google.com; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://accounts.google.com https://*.facebook.com https://analytics.tiktok.com; frame-src https://accounts.google.com https://*.facebook.com; object-src 'none'; form-action 'self' https://accounts.google.com; base-uri 'self'; frame-ancestors 'self'");
    h.set('X-Content-Type-Options', 'nosniff'); h.set('Referrer-Policy', 'strict-origin-when-cross-origin'); h.set('X-Frame-Options', 'SAMEORIGIN');
    h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self)');
    return new Response(res.body, { status: unknownPage ? 404 : res.status, statusText: res.statusText, headers: h });
  },
};
