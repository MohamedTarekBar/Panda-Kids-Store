// Shared helpers for Panda Kids Store API (Cloudflare Pages Functions)
export const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  });

// Admin token: base64url(expiryUnix).hmacSha256(expiryUnix, ADMIN_PASSWORD)
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const te = new TextEncoder();

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', te.encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, te.encode(String(msg))));
}

export async function makeToken(env, ttlSec = 60 * 60 * 24 * 7) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `${b64u(te.encode(String(exp)))}.${await hmac(env.ADMIN_PASSWORD, String(exp))}`;
}

export async function checkToken(request, env) {
  const h = request.headers.get('Authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const [expB64, sig] = token.split('.');
  if (!expB64 || !sig || !env.ADMIN_PASSWORD) return false;
  let exp;
  try { exp = Number(new TextDecoder().decode(Uint8Array.from(atob(expB64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))); }
  catch { return false; }
  if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
  const want = await hmac(env.ADMIN_PASSWORD, String(exp));
  return sig === want;
}

// --- staff auth: token = b64u(exp).b64u(user|role).hmac(exp|user|role) ---
// legacy 2-part tokens (owner password login) still verify as role 'owner'.
export async function makeStaffToken(env, user, role, ttlSec = 60 * 60 * 24) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `${b64u(te.encode(String(exp)))}.${b64u(te.encode(`${user}|${role}`))}.${await hmac(env.ADMIN_PASSWORD, `${exp}|${user}|${role}`)}`;
}

export async function hashPassword(salt, password) {
  const d = await crypto.subtle.digest('SHA-256', te.encode(`${salt}:${password}`));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function newSalt() {
  const b = new Uint8Array(12); crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

const ROLE_RANK = { owner: 3, products: 2, orders: 2, vendor: 1 };

// returns {user, role} or null
export async function authRole(request, env) {
  const h = request.headers.get('Authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const parts = token.split('.');
  if (parts.length !== 3 || !env.ADMIN_PASSWORD) return null;
  const [expB64, payloadB64, sig] = parts;
  let exp, payload;
  try {
    exp = Number(new TextDecoder().decode(Uint8Array.from(atob(expB64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
    payload = new TextDecoder().decode(Uint8Array.from(atob(payloadB64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
  } catch { return null; }
  if (!Number.isFinite(exp) || exp < Date.now() / 1000) return null;
  const [user, role] = payload.split('|');
  if (!user || !ROLE_RANK[role]) return null;
  const want = await hmac(env.ADMIN_PASSWORD, `${exp}|${user}|${role}`);
  if (sig !== want) return null;
  // every user (owner included) must still be an active staff row; role comes from the row
  const s = await env.DB.prepare('SELECT active, role FROM staff WHERE username=?').bind(user).first();
  if (!s || !s.active) return null;
  return { user, role: s.role };
}

// stable, never-reused product codes (L-1001, L-1002, ...): counter lives in settings,
// so a deleted product's code is never handed out again
export async function nextProductCode(env) {
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('product_code_next', '1001') ON CONFLICT(key) DO NOTHING").run();
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key='product_code_next'").first();
  const n = Number(row?.value) || 1001;
  await env.DB.prepare("UPDATE settings SET value=? WHERE key='product_code_next'").bind(String(n + 1)).run();
  return 'P-' + n;
}

export const can = (auth, area) =>
  !!auth && (auth.role === 'owner' || (area === 'products' && (auth.role === 'products' || auth.role === 'vendor')) || (area === 'orders' && auth.role === 'orders') || (area === 'any' && auth.role !== 'vendor'));

export const row = (r) => ({ ...r, sizes: safeParse(r.sizes, []) });
const safeParse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

// --- customer auth: token = b64u(exp).b64u("cust|<id>").hmac(exp|cust|<id>) ---
// Normalize Egyptian mobile input: Arabic-Indic digits, +20/0020 prefixes, spaces/dashes
export function normPhone(s) {
  let p = String(s ?? '').trim();
  p = p.replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
  p = p.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)));
  p = p.replace(/[\s\-()]/g, '');
  if (p.startsWith('+20')) p = '0' + p.slice(3);
  else if (p.startsWith('0020')) p = '0' + p.slice(4);
  else if (p.startsWith('20') && p.length === 12) p = '0' + p.slice(2);
  return p;
}

export async function makeCustToken(env, id, ttlSec = 60 * 60 * 24 * 180) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `${b64u(te.encode(String(exp)))}.${b64u(te.encode(`cust|${id}`))}.${await hmac(env.ADMIN_PASSWORD, `${exp}|cust|${id}`)}`;
}

// returns {id} or null
export async function authCustomer(request, env) {
  const h = request.headers.get('Authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const parts = token.split('.');
  if (parts.length !== 3 || !env.ADMIN_PASSWORD) return null;
  const [expB64, payloadB64, sig] = parts;
  let exp, payload;
  try {
    exp = Number(new TextDecoder().decode(Uint8Array.from(atob(expB64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
    payload = new TextDecoder().decode(Uint8Array.from(atob(payloadB64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
  } catch { return null; }
  if (!Number.isFinite(exp) || exp < Date.now() / 1000) return null;
  const m = payload.match(/^cust\|(\d+)$/);
  if (!m) return null;
  const id = Number(m[1]);
  const want = await hmac(env.ADMIN_PASSWORD, `${exp}|cust|${id}`);
  if (sig !== want) return null;
  const c = await env.DB.prepare('SELECT id FROM customers WHERE id=?').bind(id).first();
  return c ? { id } : null;
}
