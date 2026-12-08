// Owner-only staff management.
// GET    /api/admin/staff          - list (no hashes)
// POST   /api/admin/staff          - create {username, password, role: products|orders}
// PATCH  /api/admin/staff          - {username, active} or {username, password} (reset)
// DELETE /api/admin/staff?username=
import { json, authRole, hashPassword, newSalt } from '../_util.js';

const ROLES = new Set(['products', 'orders', 'owner', 'vendor']);
// a role is valid when it is one of the four built-ins or a role the owner created in the roles API
async function roleExists(env, key) {
  if (ROLES.has(key)) return true;
  try { const r = await env.DB.prepare('SELECT key FROM roles WHERE key=?').bind(key).first(); return !!r; } catch { return false; }
}
const cleanUser = (u) => String(u || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 40);

async function ownerOnly(request, env) {
  const a = await authRole(request, env);
  return a && a.role === 'owner' ? a : null;
}

export async function onRequestGet({ request, env }) {
  if (!(await ownerOnly(request, env))) return json({ error: 'unauthorized' }, 401);
  try {
    const { results } = await env.DB.prepare('SELECT username, role, active, created_at, display_name, must_change_password, commission_pct, totp_enabled FROM staff ORDER BY created_at').all();
    return json({ staff: results || [] });
  } catch { return json({ error: 'db unavailable' }, 503); }
}

export async function onRequestPost({ request, env }) {
  if (!(await ownerOnly(request, env))) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  const username = cleanUser(b.username);
  const password = String(b.password || '');
  const wanted = String(b.role || 'orders').trim().toLowerCase();
  const role = (await roleExists(env, wanted)) ? wanted : 'orders';
  const displayName = String(b.display_name || '').trim().slice(0, 60) || null;
  const commission = b.commission_pct === undefined || b.commission_pct === null || b.commission_pct === '' ? null : Number(b.commission_pct);
  if (commission !== null && (!Number.isFinite(commission) || commission < 0 || commission > 90)) return json({ error: 'bad commission' }, 400);
  if (!username || username.length < 3) return json({ error: 'bad username' }, 400);
  if (password.length < 8) return json({ error: 'password too short' }, 400);
  const salt = newSalt();
  try {
    // vendors always start on a temporary password they must change at first login
    await env.DB.prepare('INSERT INTO staff (username, pass_hash, salt, role, display_name, must_change_password, commission_pct) VALUES (?,?,?,?,?,?,?)')
      .bind(username, await hashPassword(salt, password), salt, role, displayName, role === 'vendor' ? 1 : 0, commission).run();
    return json({ ok: true }, 201);
  } catch (e) {
    if (String(e).includes('UNIQUE')) return json({ error: 'username taken' }, 409);
    return json({ error: 'db unavailable' }, 503);
  }
}

export async function onRequestPatch({ request, env }) {
  if (!(await ownerOnly(request, env))) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  const username = cleanUser(b.username);
  if (!username) return json({ error: 'bad username' }, 400);
  try {
    if (b.password !== undefined) {
      if (String(b.password).length < 8) return json({ error: 'password too short' }, 400);
      const salt = newSalt();
      await env.DB.prepare('UPDATE staff SET pass_hash=?, salt=?, must_change_password=1 WHERE username=?')
        .bind(await hashPassword(salt, String(b.password)), salt, username).run();
    }
    if (b.display_name !== undefined) {
      await env.DB.prepare('UPDATE staff SET display_name=? WHERE username=?')
        .bind(String(b.display_name || '').trim().slice(0, 60) || null, username).run();
    }
    if (b.commission_pct !== undefined) {
      const c = b.commission_pct === null || b.commission_pct === '' ? null : Number(b.commission_pct);
      if (c !== null && (!Number.isFinite(c) || c < 0 || c > 90)) return json({ error: 'bad commission' }, 400);
      await env.DB.prepare('UPDATE staff SET commission_pct=? WHERE username=?').bind(c, username).run();
    }
    if (b.role !== undefined) {
      const wanted = String(b.role || '').trim().toLowerCase();
      if (!(await roleExists(env, wanted))) return json({ error: 'unknown role' }, 400);
      const target = await env.DB.prepare('SELECT role FROM staff WHERE username=?').bind(username).first();
      if (target && target.role === 'owner' && wanted !== 'owner') {
        const c = await env.DB.prepare("SELECT COUNT(*) n FROM staff WHERE role='owner' AND active=1").first();
        if ((c?.n || 0) <= 1) return json({ error: 'cannot demote the last owner' }, 400);
      }
      await env.DB.prepare('UPDATE staff SET role=? WHERE username=?').bind(wanted, username).run();
    }
    // owner-only recovery path: clear a row's 2FA so the person can enroll again from their own phone
    if (b.reset_2fa) {
      const t = await env.DB.prepare('SELECT role FROM staff WHERE username=?').bind(username).first();
      if (!t) return json({ error: 'not found' }, 404);
      await env.DB.prepare('UPDATE staff SET totp_secret=NULL, totp_pending=NULL, totp_enabled=0, totp_last=0, totp_recovery=NULL WHERE username=?').bind(username).run();
      return json({ ok: true });
    }
    if (b.active !== undefined) {
      if (!b.active) {
        const target = await env.DB.prepare('SELECT role, active FROM staff WHERE username=?').bind(username).first();
        if (target && target.role === 'owner' && target.active) {
          const c = await env.DB.prepare("SELECT COUNT(*) n FROM staff WHERE role='owner' AND active=1").first();
          if ((c?.n || 0) <= 1) return json({ error: 'cannot deactivate the last owner' }, 400);
        }
      }
      await env.DB.prepare('UPDATE staff SET active=? WHERE username=?').bind(b.active ? 1 : 0, username).run();
    }
    return json({ ok: true });
  } catch { return json({ error: 'db unavailable' }, 503); }
}

export async function onRequestDelete({ request, env }) {
  if (!(await ownerOnly(request, env))) return json({ error: 'unauthorized' }, 401);
  const username = cleanUser(new URL(request.url).searchParams.get('username'));
  try {
    await env.DB.prepare('DELETE FROM staff WHERE username=?').bind(username).run();
    return json({ ok: true });
  } catch { return json({ error: 'db unavailable' }, 503); }
}
