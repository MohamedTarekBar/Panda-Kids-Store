// Proof for roles and permissions. The rule that matters most is the boring one: on the day this
// ships, the four roles that already exist must behave exactly as they do now, and a role with
// nothing recorded must never lock anyone out.
//
//   node --test cf/roles/test/perms.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeD1 } from '../../stock-race/d1.mjs';
import { MODULES, ALL_PERMS, BUILTIN, ensurePerms, can2, rolePerms, permForRoute, enforceOn, clearPermCache } from '../../deploy/roles/functions/api/_perms.js';

function db() {
  const env = makeD1();
  env.db.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)");
  return env;
}
const A = (role) => ({ user: 'u-' + role, role });

test('routes map to one permission each, and uncovered routes are untouched', () => {
  assert.equal(permForRoute('/api/admin/orders', 'GET'), 'orders.view');
  assert.equal(permForRoute('/api/admin/orders', 'PATCH'), 'orders.edit');
  assert.equal(permForRoute('/api/admin/orders', 'DELETE'), 'orders.delete');
  assert.equal(permForRoute('/api/admin/orders/12', 'GET'), 'orders.view');
  assert.equal(permForRoute('/api/admin/reports', 'GET'), 'reports.view');
  assert.equal(permForRoute('/api/admin/staff', 'GET'), 'staff.view');
  assert.equal(permForRoute('/api/admin/staff', 'POST'), 'staff.manage');
  assert.equal(permForRoute('/api/admin/roles', 'PATCH'), 'staff.manage');
  assert.equal(permForRoute('/api/admin/customers', 'DELETE'), 'customers.delete');
  // open routes and anything without a rule must stay exactly as they are today
  assert.equal(permForRoute('/api/admin/login', 'POST'), null);
  assert.equal(permForRoute('/api/admin/password', 'PATCH'), null);
  assert.equal(permForRoute('/api/admin/zzz-not-real', 'GET'), null);
  console.log('  routes: 10 mapped checks, login and unknown routes left open');
});

test('the owner passes everything, before and after the tables exist', async () => {
  const env = db();
  for (const p of ALL_PERMS) assert.equal(await can2(env, A('owner'), p), true);
  await ensurePerms(env);
  for (const p of ALL_PERMS) assert.equal(await can2(env, A('owner'), p), true);
  console.log(`  owner: ${ALL_PERMS.length} permissions, all allowed`);
});

test('before the owner touches anything, the four roles behave exactly as today', async () => {
  const env = db();
  await ensurePerms(env);
  // orders staff: orders and customers yes, products and settings no
  assert.equal(await can2(env, A('orders'), 'orders.view'), true);
  assert.equal(await can2(env, A('orders'), 'orders.delete'), false);
  assert.equal(await can2(env, A('orders'), 'customers.view'), true);
  assert.equal(await can2(env, A('orders'), 'products.edit'), false);
  assert.equal(await can2(env, A('orders'), 'settings.edit'), false);
  // products staff: products yes, orders no
  assert.equal(await can2(env, A('products'), 'products.price'), true);
  assert.equal(await can2(env, A('products'), 'orders.view'), false);
  // vendor: products only, and no reports
  assert.equal(await can2(env, A('vendor'), 'products.edit'), true);
  assert.equal(await can2(env, A('vendor'), 'reports.view'), false);
  console.log('  builtins: orders/products/vendor all match their current access');
});

test('a role nobody configured falls back to today instead of locking out', async () => {
  const env = db();
  await ensurePerms(env);
  // an old install with a role that has no rows at all
  assert.equal(await rolePerms(env, 'warehouse'), null);
  assert.equal(await can2(env, A('warehouse'), 'orders.view'), false);
  // and the fallback follows the old area rule, not a hard no
  assert.equal(await can2(env, A('orders'), 'inventory.view'), true);
  console.log('  unconfigured role: falls back to the old area check, never a blanket denial');
});

test('a custom role is judged only by what the owner ticked', async () => {
  const env = db();
  await ensurePerms(env);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO roles (key, name_ar, builtin, configured) VALUES (?,?,0,1)').bind('shipping', 'الشحن'),
    env.DB.prepare('INSERT INTO role_permissions (role_key, perm, allowed) VALUES (?,?,1)').bind('shipping', 'orders.view'),
    env.DB.prepare('INSERT INTO role_permissions (role_key, perm, allowed) VALUES (?,?,1)').bind('shipping', 'orders.status'),
    env.DB.prepare('INSERT INTO role_permissions (role_key, perm, allowed) VALUES (?,?,1)').bind('shipping', 'reports.view'),
  ]);
  clearPermCache();
  assert.equal(await can2(env, A('shipping'), 'orders.view'), true);
  assert.equal(await can2(env, A('shipping'), 'orders.status'), true);
  assert.equal(await can2(env, A('shipping'), 'reports.view'), true);
  assert.equal(await can2(env, A('shipping'), 'orders.delete'), false);
  assert.equal(await can2(env, A('shipping'), 'products.price'), false);
  console.log('  shipping role: sees orders and reports, cannot delete or touch prices');
});

test('a role the owner saved with nothing ticked really is nobody', async () => {
  const env = db();
  await ensurePerms(env);
  await env.DB.prepare('INSERT INTO roles (key, name_ar, builtin, configured) VALUES (?,?,0,1)').bind('temp', 'مؤقت').run();
  clearPermCache();
  assert.equal(await can2(env, A('temp'), 'orders.view'), false);
  assert.equal(await can2(env, A('temp'), 'reports.view'), false);
  console.log('  empty configured role: no access, and that was the owner\'s explicit choice');
});

test('the guard is off until the owner turns it on', async () => {
  const env = db();
  await ensurePerms(env);
  assert.equal(await enforceOn(env), false);
  await env.DB.prepare("UPDATE settings SET value='1' WHERE key='perm_enforce'").run();
  assert.equal(await enforceOn(env), true);
  console.log('  enforcement: records only by default, blocks only after the switch');
});

test('every builtin permission is a real one, so a typo cannot ship', () => {
  for (const [role, r] of Object.entries(BUILTIN)) {
    for (const p of r.perms) assert.ok(ALL_PERMS.includes(p), `${role} has unknown permission ${p}`);
  }
  const modules = MODULES.map((m) => m.key);
  assert.deepEqual([...new Set(ALL_PERMS.map((p) => p.split('.')[0]))].sort(), modules.sort());
  console.log(`  registry: ${MODULES.length} modules, ${ALL_PERMS.length} permissions, all builtin defaults valid`);
});
