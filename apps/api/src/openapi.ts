// OpenAPI 3.0 document generated from the registered routes (so it can never drift from the code),
// plus a dependency-free HTML reference at /api/docs.

export interface RouteInfo { method: string; url: string }

const SUMMARY: Record<string, string> = {
  '/api/products': 'Catalogue (anti-scrape guard applies)',
  '/api/orders': 'Create an order (cod, card or xpay/Fawry)',
  '/api/track': 'Track an order by its 22-character token',
  '/api/settings': 'Public store settings',
  '/api/shipping': 'Shipping fees by governorate',
  '/api/game': 'Hero game draw (server side, rate limited)',
  '/api/supplier/orders': 'Supplier portal: my fulfillment requests, and the moves I may make',
  '/api/supplier/statement': 'Supplier portal: what I am owed and what has been paid',
  '/api/admin/suppliers': 'Admin: suppliers and their product links',
  '/api/admin/assign': 'Admin: which supplier takes which line of a confirmed order',
  '/api/admin/returns': 'Admin: return cases',
};

export function collectRoutes(routes: RouteInfo[]): RouteInfo[] {
  return routes.filter((r) => r.method !== 'head' && r.method !== 'options');
}

function tagOf(url: string): string {
  if (url.startsWith('/api/admin')) return 'admin (staff token)';
  if (url.startsWith('/api/vendor')) return 'vendor (vendor token)';
  if (url.startsWith('/api/supplier')) return 'supplier (supplier token)';
  if (url.startsWith('/api/auth') || url.startsWith('/api/me') || url.startsWith('/api/account')) return 'customer account';
  if (url.startsWith('/api/pay') || url.includes('xpay') || url.includes('fawry')) return 'payments';
  if (url.startsWith('/api/')) return 'storefront';
  return 'ops';
}

export function buildSpec(routes: RouteInfo[], version: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of routes) {
    if (r.url === '/*' || r.url.endsWith('/*')) continue;
    const p = r.url.replace(/:([A-Za-z_]+)/g, '{$1}');
    const tag = tagOf(r.url);
    const secured = tag.startsWith('admin') || tag.startsWith('vendor');
    (paths[p] ||= {})[r.method] = {
      tags: [tag],
      summary: SUMMARY[r.url] || `${r.method.toUpperCase()} ${r.url}`,
      ...(secured ? { security: [{ staffBearer: [] }] } : {}),
      responses: {
        '200': { description: 'OK (JSON, or CSV for export endpoints)' },
        '400': { description: 'Bad request: { error }' },
        ...(secured ? { '401': { description: 'unauthorized' } } : {}),
        '429': { description: 'rate_limited' },
      },
    };
  }
  return {
    openapi: '3.0.3',
    info: {
      title: 'Panda Kids Store API', version,
      description: 'Generated from the registered routes. The API is unversioned at /api/* to match the live store; breaking changes are only made behind a new /api/v2 prefix.',
    },
    servers: [{ url: '/' }],
    components: { securitySchemes: { staffBearer: { type: 'http', scheme: 'bearer', description: 'Token from POST /api/admin/login' } } },
    paths: Object.fromEntries(Object.entries(paths).sort(([a], [b]) => a.localeCompare(b))),
  };
}

export function docsHtml(spec: ReturnType<typeof buildSpec>): string {
  const rows = Object.entries(spec.paths).flatMap(([p, ms]) =>
    Object.entries(ms).map(([m, d]: [string, any]) => `<tr><td><b>${m.toUpperCase()}</b></td><td><code>${p.replace(/</g, '&lt;')}</code></td><td>${d.tags[0]}</td></tr>`));
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Panda Kids Store API</title><body style="font:14px system-ui;max-width:900px;margin:2rem auto;padding:0 1rem"><h1>Panda Kids Store API</h1><p>Machine-readable: <a href="/api/openapi.json">/api/openapi.json</a> (OpenAPI 3.0). ${rows.length} operations.</p><table cellpadding="6" border="1" style="border-collapse:collapse;width:100%"><tr><th>Method</th><th>Path</th><th>Group</th></tr>${rows.join('')}</table></body></html>`;
}
