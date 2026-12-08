// GET    /api/admin/roles      -> modules, roles with their permissions, staff with last login, the switch
// POST   /api/admin/roles      -> {key, name_ar, from?}   create a custom role
// PATCH  /api/admin/roles      -> {key, perms:[...]}      save a role's permissions
//                              -> {enforce: 0|1}          guard records only, or blocks
// DELETE /api/admin/roles?key= -> remove a custom role nobody holds
// Owner only, through the same permission check everything else uses.
import { json, authRole } from '../_util.js';
import { MODULES, ALL_PERMS, can2, ensurePerms, clearPermCache, enforceOn } from '../_perms.js';
import { logActivity } from '../_audit.js';

const KEY = (s) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 20);
const NAME = (s) => String(s || '').trim().slice(0, 40);

async function guard(request, env, perm) {
  const a = await authRole(request, env);
  if (!a) return null;
  return (await can2(env, a, perm)) ? a : null;
}

export async function onRequestGet({ request, env }) {
  const a = await guard(request, env, 'staff.view');
  if (!a) return json({ error: 'unauthorized' }, 401);
  await ensurePerms(env);
  try {
    const res = await env.DB.batch([
      env.DB.prepare('SELECT key, name_ar, builtin, configured FROM roles ORDER BY builtin DESC, key'),
      env.DB.prepare('SELECT role_key, perm, allowed FROM role_permissions'),
      env.DB.prepare('SELECT username, role, display_name, active, must_change_password FROM staff ORDER BY role, username'),
      env.DB.prepare('SELECT username, MAX(at) AS last_at, COUNT(*) AS logins FROM login_history WHERE ok=1 GROUP BY username'),
    ]);
    const roles = (res[0].results || []).map((r) => ({ key: r.key, name_ar: r.name_ar, builtin: !!r.builtin, configured: !!r.configured, perms: [] }));
    const byKey = new Map(roles.map((r) => [r.key, r]));
    for (const p of res[1].results || []) {
      const r = byKey.get(p.role_key);
      if (r && Number(p.allowed) !== 0) r.perms.push(p.perm);
    }
    for (const r of roles) if (r.key === 'owner') r.perms = ALL_PERMS.slice(); // the owner is always everything
    const last = new Map((res[3].results || []).map((x) => [x.username, x]));
    const staff = (res[2].results || []).map((s) => ({ ...s, last_at: (last.get(s.username) || {}).last_at || null, logins: Number((last.get(s.username) || {}).logins) || 0 }));
    return json({ modules: MODULES, perms: ALL_PERMS, roles, staff, enforce: (await enforceOn(env)) ? 1 : 0, me: a.user });
  } catch { return json({ error: 'db unavailable' }, 503); }
}

export async function onRequestPost({ request, env }) {
  const a = await guard(request, env, 'staff.manage');
  if (!a) return json({ error: 'unauthorized' }, 401);
  await ensurePerms(env);
  let b; try { b = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  const key = KEY(b.key), name = NAME(b.name_ar);
  if (!key || key.length < 2 || key === 'owner') return json({ error: 'bad key' }, 400);
  if (!name) return json({ error: 'bad name' }, 400);
  const from = KEY(b.from) || 'orders';
  try {
    const exists = await env.DB.prepare('SELECT key FROM roles WHERE key=?').bind(key).first();
    if (exists) return json({ error: 'role exists' }, 409);
    const { results: src } = await env.DB.prepare('SELECT perm FROM role_permissions WHERE role_key=? AND allowed=1').bind(from).all();
    const perms = (src || []).map((r) => r.perm).filter((p) => ALL_PERMS.includes(p));
    const stmts = [
      env.DB.prepare('INSERT INTO roles (key, name_ar, builtin, configured) VALUES (?,?,0,1)').bind(key, name),
      ...perms.map((p) => env.DB.prepare('INSERT OR REPLACE INTO role_permissions (role_key, perm, allowed) VALUES (?,?,1)').bind(key, p)),
    ];
    await env.DB.batch(stmts);
    clearPermCache();
    if (env.DB && a) { try { await logActivity(env, a.user, a.role, 'perm', 'role_created', key, `دور جديد «${name}» بـ${perms.length} صلاحية`); } catch {} }
    return json({ ok: true, key, perms }, 201);
  } catch { return json({ error: 'db unavailable' }, 503); }
}

export async function onRequestPatch({ request, env }) {
  const a = await guard(request, env, 'staff.manage');
  if (!a) return json({ error: 'unauthorized' }, 401);
  await ensurePerms(env);
  let b; try { b = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  try {
    if (b.enforce !== undefined) {
      const on = b.enforce === 1 || b.enforce === '1' || b.enforce === true;
      await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('perm_enforce',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(on ? '1' : '0').run();
      try { await logActivity(env, a.user, a.role, 'perm', on ? 'enforce_on' : 'enforce_off', 'perm_enforce', on ? 'تم تفعيل منع الصلاحيات' : 'الصلاحيات بقت تسجيل بس'); } catch {}
      return json({ ok: true, enforce: on ? 1 : 0 });
    }
    const key = KEY(b.key);
    if (!key) return json({ error: 'bad key' }, 400);
    if (key === 'owner') return json({ error: 'owner is always everything' }, 400);
    const role = await env.DB.prepare('SELECT key, name_ar FROM roles WHERE key=?').bind(key).first();
    if (!role) return json({ error: 'unknown role' }, 404);
    if (!Array.isArray(b.perms)) return json({ error: 'perms must be an array' }, 400);
    const perms = [...new Set(b.perms.map(String))];
    const bad = perms.filter((p) => !ALL_PERMS.includes(p));
    if (bad.length) return json({ error: 'unknown permission', bad: bad.slice(0, 10) }, 400);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM role_permissions WHERE role_key=?').bind(key),
      env.DB.prepare('UPDATE roles SET configured=1 WHERE key=?').bind(key),
      ...perms.map((p) => env.DB.prepare('INSERT OR REPLACE INTO role_permissions (role_key, perm, allowed) VALUES (?,?,1)').bind(key, p)),
    ]);
    clearPermCache();
    try { await logActivity(env, a.user, a.role, 'perm', 'role_saved', key, `صلاحيات «${role.name_ar}»: ${perms.length} صلاحية`); } catch {}
    return json({ ok: true, key, perms });
  } catch { return json({ error: 'db unavailable' }, 503); }
}

export async function onRequestDelete({ request, env }) {
  const a = await guard(request, env, 'staff.manage');
  if (!a) return json({ error: 'unauthorized' }, 401);
  await ensurePerms(env);
  const key = KEY(new URL(request.url).searchParams.get('key'));
  if (!key) return json({ error: 'bad key' }, 400);
  try {
    const role = await env.DB.prepare('SELECT key, name_ar, builtin FROM roles WHERE key=?').bind(key).first();
    if (!role) return json({ error: 'unknown role' }, 404);
    if (Number(role.builtin)) return json({ error: 'builtin role' }, 400);
    const used = await env.DB.prepare('SELECT COUNT(*) AS n FROM staff WHERE role=?').bind(key).first();
    if (Number(used && used.n)) return json({ error: 'role in use', n: Number(used.n) }, 409);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM role_permissions WHERE role_key=?').bind(key),
      env.DB.prepare('DELETE FROM roles WHERE key=?').bind(key),
    ]);
    clearPermCache();
    try { await logActivity(env, a.user, a.role, 'perm', 'role_deleted', key, `حذف الدور «${role.name_ar}»`); } catch {}
    return json({ ok: true });
  } catch { return json({ error: 'db unavailable' }, 503); }
}
