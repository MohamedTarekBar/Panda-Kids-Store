import { permGuard } from '../_permguard.js';

// Admin API responses must never be cached (stale reorder/stock lists were served after deploys).
async function noStore(context) {
  const res = await context.next();
  const h = new Headers(res.headers);
  h.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  h.set('Pragma', 'no-cache');
  h.set('Expires', '0');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

// permGuard runs first: a request that is refused costs one cached auth lookup and nothing else.
export const onRequest = [permGuard, noStore];
