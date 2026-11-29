// Panda Kids Store (rebuild) on Cloudflare Pages: static Angular build + same-origin proxy of /api to the Render API.
const API = 'https://panda-kids-store-api.onrender.com';
const REDIRECTS = { '/checkout': '/cart', '/checkout/': '/cart', '/product.html': '/product', '/shop.html': '/shop', '/cart.html': '/cart', '/track.html': '/track', '/account.html': '/track', '/faq.html': '/faq', '/terms.html': '/terms', '/privacy.html': '/privacy', '/returns.html': '/returns', '/size-guide.html': '/size-guide' };
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const to = REDIRECTS[url.pathname];
    if (to) return Response.redirect(url.origin + to + url.search, 301);
    if (url.pathname.startsWith('/api/') || url.pathname === '/healthz' || url.pathname === '/readyz') {
      const headers = new Headers(request.headers);
      if (request.method !== 'GET' && request.method !== 'HEAD') headers.set('origin', API);
      return fetch(new Request(API + url.pathname + url.search, { method: request.method, headers, body: request.body, redirect: 'manual' }));
    }
    return env.ASSETS.fetch(request);
  },
};
