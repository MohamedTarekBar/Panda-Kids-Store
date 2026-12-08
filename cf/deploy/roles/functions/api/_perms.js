// Staff roles and permissions.
//
// Today the panel has four fixed roles (owner / products / orders / vendor) and each endpoint asks
// for a whole area: can(a,'orders'), can(a,'products'). That cannot express "this employee handles
// shipping but must not touch prices". This file adds named roles with per-action permissions, and
// keeps today's behaviour exactly as it is for any role that has no permissions recorded yet.
//
// Rules, in order:
//   1. owner always passes.
//   2. a role with rows in role_permissions is judged only by those rows.
//   3. a role with no rows falls back to the old area check, so nothing changes on day one.
import { can } from './_util.js';

/** Every permission the panel knows, with the Arabic label the roles screen shows. */
export const MODULES = [
  { key: 'orders', ar: 'الطلبات', actions: [['view', 'عرض الطلبات'], ['edit', 'تعديل الطلبات'], ['status', 'تغيير حالة الطلب'], ['cancel', 'إلغاء طلب'], ['delete', 'حذف طلب'], ['export', 'تصدير الطلبات']] },
  { key: 'products', ar: 'المنتجات', actions: [['view', 'عرض المنتجات'], ['create', 'إضافة منتج'], ['edit', 'تعديل المنتج'], ['price', 'تعديل الأسعار'], ['stock', 'تعديل المخزون'], ['delete', 'حذف منتج'], ['import', 'استيراد منتجات']] },
  { key: 'customers', ar: 'العملاء', actions: [['view', 'عرض العملاء'], ['edit', 'تعديل بيانات العميل'], ['delete', 'حذف عميل'], ['export', 'تصدير العملاء']] },
  { key: 'coupons', ar: 'الكوبونات والتسويق', actions: [['view', 'عرض'], ['edit', 'إنشاء وتعديل']] },
  { key: 'shipping', ar: 'الشحن والمناطق', actions: [['view', 'عرض'], ['edit', 'تعديل الرسوم والمناطق']] },
  { key: 'inventory', ar: 'المخزون', actions: [['view', 'عرض'], ['edit', 'تعديل الكميات']] },
  { key: 'reports', ar: 'التقارير', actions: [['view', 'عرض التقارير'], ['export', 'تصدير CSV']] },
  { key: 'staff', ar: 'المستخدمون والصلاحيات', actions: [['view', 'عرض'], ['manage', 'إدارة']] },
  { key: 'settings', ar: 'إعدادات المتجر', actions: [['view', 'عرض'], ['edit', 'تعديل']] },
];

export const ALL_PERMS = MODULES.flatMap((m) => m.actions.map(([a]) => `${m.key}.${a}`));

/** The four roles that already exist, with the permissions that reproduce today's access. */
export const BUILTIN = {
  owner: { ar: 'المالك', perms: ALL_PERMS },
  orders: {
    ar: 'طلبات',
    perms: ['orders.view', 'orders.edit', 'orders.status', 'orders.cancel', 'orders.export', 'customers.view', 'customers.edit', 'customers.export', 'coupons.view', 'shipping.view', 'inventory.view', 'reports.view', 'reports.export'],
  },
  products: {
    ar: 'منتجات',
    perms: ['products.view', 'products.create', 'products.edit', 'products.price', 'products.stock', 'products.delete', 'products.import', 'inventory.view', 'inventory.edit', 'reports.view'],
  },
  vendor: { ar: 'تاجر', perms: ['products.view', 'products.edit', 'products.stock', 'inventory.view'] },
};

/** perm -> the old area, for roles that have no permissions recorded yet. */
const AREA = (perm) => {
  const mod = perm.split('.')[0];
  if (['orders', 'customers', 'reports'].includes(mod)) return 'orders';
  if (['products', 'inventory'].includes(mod)) return 'products';
  return 'settings'; // owner-only today: coupons, shipping, staff, settings
};

const READY = new WeakSet(); // per environment, so a test with a fresh database really starts fresh
export async function ensurePerms(env) {
  if (READY.has(env)) return;
  try {
    await env.DB.batch([
      env.DB.prepare('CREATE TABLE IF NOT EXISTS roles (key TEXT PRIMARY KEY, name_ar TEXT NOT NULL, builtin INTEGER DEFAULT 0, configured INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime(\'now\')))'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS role_permissions (role_key TEXT NOT NULL, perm TEXT NOT NULL, allowed INTEGER DEFAULT 1, PRIMARY KEY (role_key, perm))'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS login_history (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, ok INTEGER, ip TEXT, ua TEXT, at TEXT DEFAULT (datetime(\'now\')))'),
    ]);
    const seeded = await env.DB.prepare("SELECT value FROM settings WHERE key='perms_seeded'").first();
    if (!seeded) {
      const stmts = [];
      for (const [key, r] of Object.entries(BUILTIN)) {
        stmts.push(env.DB.prepare('INSERT OR IGNORE INTO roles (key, name_ar, builtin, configured) VALUES (?,?,1,1)').bind(key, r.ar));
        for (const p of r.perms) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO role_permissions (role_key, perm, allowed) VALUES (?,?,1)').bind(key, p));
      }
      stmts.push(env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('perms_seeded','1')"));
      stmts.push(env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('perm_enforce','0')"));
      await env.DB.batch(stmts);
    }
    READY.add(env);
  } catch { /* a missing settings table or a locked db must never break a request */ }
}

const CACHE = new Map();
const TTL = 60000;

/**
 * The set of permissions a role has, or null when this role has never been configured.
 * null means "use today's behaviour", which is what keeps staff working on the first deploy.
 * A role the owner saved with nothing ticked comes back as an empty set, and that really is nobody.
 */
export async function rolePerms(env, role) {
  const hit = CACHE.get(role);
  if (hit && Date.now() - hit.at < TTL) return hit.set;
  let set = null;
  try {
    const r = await env.DB.prepare('SELECT configured FROM roles WHERE key=?').bind(role).first();
    if (r && Number(r.configured)) {
      const { results } = await env.DB.prepare('SELECT perm, allowed FROM role_permissions WHERE role_key=?').bind(role).all();
      set = new Set((results || []).filter((x) => Number(x.allowed) !== 0).map((x) => x.perm));
    }
  } catch { set = null; }
  CACHE.set(role, { at: Date.now(), set });
  return set;
}

export function clearPermCache() { CACHE.clear(); }

/** The one question every endpoint asks: may this signed-in person do `perm`? */
export async function can2(env, auth, perm) {
  if (!auth) return false;
  if (auth.role === 'owner') return true;
  await ensurePerms(env);
  const set = await rolePerms(env, auth.role);
  if (set === null) return can(auth, AREA(perm));
  return set.has(perm);
}

/** Which permission a route needs. No rule means "not covered": the guard lets it through. */
const ROUTES = [
  [/^\/api\/admin\/orders(\/|$)/, { GET: 'orders.view', PATCH: 'orders.edit', POST: 'orders.edit', DELETE: 'orders.delete' }],
  [/^\/api\/admin\/leads(\/|$)/, { GET: 'orders.view', DELETE: 'orders.edit' }],
  [/^\/api\/admin\/requests(\/|$)/, { GET: 'orders.view', PATCH: 'orders.edit', POST: 'orders.edit' }],
  [/^\/api\/admin\/tasks(\/|$)/, { GET: 'orders.view', POST: 'orders.edit', PATCH: 'orders.edit', DELETE: 'orders.edit' }],
  [/^\/api\/admin\/customers(\/|$)/, { GET: 'customers.view', PATCH: 'customers.edit', DELETE: 'customers.delete' }],
  [/^\/api\/admin\/customer-delete(\/|$)/, { DELETE: 'customers.delete', POST: 'customers.delete' }],
  [/^\/api\/admin\/products(\/|$)/, { GET: 'products.view', POST: 'products.edit', PATCH: 'products.edit', DELETE: 'products.delete' }],
  [/^\/api\/admin\/inventory(\/|$)/, { GET: 'inventory.view', PATCH: 'inventory.edit', POST: 'inventory.edit' }],
  [/^\/api\/admin\/coupons(\/|$)/, { GET: 'coupons.view', POST: 'coupons.edit', PATCH: 'coupons.edit', DELETE: 'coupons.edit' }],
  [/^\/api\/admin\/banners(\/|$)/, { GET: 'coupons.view', POST: 'coupons.edit', PATCH: 'coupons.edit', DELETE: 'coupons.edit' }],
  [/^\/api\/admin\/shipping(\/|$)/, { GET: 'shipping.view', PATCH: 'shipping.edit', POST: 'shipping.edit' }],
  [/^\/api\/admin\/zones(\/|$)/, { GET: 'shipping.view', PATCH: 'shipping.edit', POST: 'shipping.edit', DELETE: 'shipping.edit' }],
  [/^\/api\/admin\/reports(\/|$)/, { GET: 'reports.view' }],
  [/^\/api\/admin\/exports?(\/|$)/, { GET: 'orders.export' }],
  [/^\/api\/admin\/staff(\/|$)/, { GET: 'staff.view', POST: 'staff.manage', PATCH: 'staff.manage', DELETE: 'staff.manage' }],
  [/^\/api\/admin\/roles(\/|$)/, { GET: 'staff.view', POST: 'staff.manage', PATCH: 'staff.manage', DELETE: 'staff.manage' }],
  [/^\/api\/admin\/settings(\/|$)/, { GET: 'settings.view', PATCH: 'settings.edit', POST: 'settings.edit' }],
  [/^\/api\/admin\/backup(\/|$)/, { GET: 'settings.edit', POST: 'settings.edit' }],
  [/^\/api\/admin\/activity(\/|$)/, { GET: 'staff.view' }],
];

/** Routes that must stay open: signing in, and the person reading their own session. */
const OPEN = [/^\/api\/admin\/login(\/|$)/, /^\/api\/admin\/password(\/|$)/, /^\/api\/admin\/totp(\/|$)/, /^\/api\/admin\/logout(\/|$)/, /^\/api\/admin\/me(\/|$)/, /^\/api\/admin\/theme(\/|$)/, /^\/api\/admin\/push(\/|$)/];

export function permForRoute(path, method) {
  if (OPEN.some((re) => re.test(path))) return null;
  for (const [re, map] of ROUTES) {
    if (re.test(path)) return map[String(method || 'GET').toUpperCase()] || null;
  }
  return null;
}

/** Whether the guard should block or only record. Off by default, switched on from the roles screen. */
export async function enforceOn(env) {
  try {
    const r = await env.DB.prepare("SELECT value FROM settings WHERE key='perm_enforce'").first();
    return !!r && String(r.value) === '1';
  } catch { return false; }
}
