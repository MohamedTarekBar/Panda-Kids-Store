// The permission gate for /api/admin/*.
//
// It runs in front of the admin middleware chain, so a refused request costs one cached auth
// lookup and nothing else. Three rules keep it safe to deploy:
//   - a route with no rule is untouched;
//   - an unauthenticated request is left to the endpoint, which answers 401 exactly as before;
//   - while enforcement is off (the default), a refusal is only recorded in the activity log.
//     The owner switches enforcement on from the roles screen once the log looks right.
import { json, authRole } from './_util.js';
import { can2, permForRoute, ensurePerms, enforceOn } from './_perms.js';
import { logActivity } from './_audit.js';

const WHO = new Map();
const WHO_TTL = 60000;
const LOGGED = new Map();

/** One staff lookup per token per minute instead of one per request (D1 reads are the scarce thing). */
async function who(request, env) {
  const h = request.headers.get('Authorization') || '';
  if (!h) return null;
  const hit = WHO.get(h);
  if (hit && Date.now() - hit.at < WHO_TTL) return hit.auth;
  const auth = await authRole(request, env).catch(() => null);
  if (WHO.size > 300) WHO.clear();
  WHO.set(h, { at: Date.now(), auth });
  return auth;
}

export async function permGuard(ctx) {
  const { request, env, next } = ctx;
  const perm = permForRoute(new URL(request.url).pathname, request.method);
  if (!perm) return next();
  const auth = await who(request, env);
  if (!auth) return next(); // not signed in: the endpoint's own 401 stands
  await ensurePerms(env);
  if (await can2(env, auth, perm)) return next();
  const on = await enforceOn(env);
  const note = on ? 'perm_denied' : 'perm_would_block';
  const k = auth.user + '|' + perm;
  if (!on) {
    const last = LOGGED.get(k) || 0;
    if (Date.now() - last < 600000) return next(); // already recorded in the last 10 minutes
    LOGGED.set(k, Date.now());
    if (LOGGED.size > 500) LOGGED.clear();
  }
  if (ctx.waitUntil) {
    ctx.waitUntil(logActivity(env, auth.user, auth.role, 'perm', note, perm, (on ? 'ممنوع: ' : 'الصلاحيات غير مفعّلة، كان هيتنفّذ: ') + `${auth.user} → ${perm}`));
  }
  if (!on) return next();
  return json({ error: 'forbidden', perm }, 403);
}
