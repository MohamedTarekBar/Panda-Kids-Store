import type { FastifyInstance } from 'fastify';
import { RateLog, Staff, nextId, nowUtc } from '../../models.js';
import { makeStaffToken, hashPassword, newSalt, verifyPassword, needsUpgrade } from '../../lib/live.js';
import { checkCode, hashAll, newRecoveryCodes, newSecret, otpUri, useRecovery } from '../../lib/totp.js';
import { logActivity } from '../../lib/live.js';
import { auth, body, json, owner, query, type Env } from './_shared.js';

/**
 * Staff sign-in: username + password, optional TOTP second factor, and the
 * lockouts the live console uses (20 failures per IP, 5 per IP+username,
 * 40 per username, all inside their windows).
 */
async function failures(kind: string, key: string, windowSec: number): Promise<number> {
  const since = new Date(Date.now() - windowSec * 1000).toISOString().slice(0, 19).replace('T', ' ');
  return RateLog.countDocuments({ kind, key: String(key).slice(0, 80), ts: { $gte: since } });
}
const addFail = (kind: string, key: string) =>
  RateLog.create({ id: 0, kind, key: String(key).slice(0, 80), ts: nowUtc() }).then(async (d: any) => {
    if (!d.id) await RateLog.updateOne({ _id: d._id }, { $set: { id: await nextId('rate_log') } });
  });

const safeEq = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

export async function authRoutes(app: FastifyInstance, env: Env) {
  // POST /api/admin/login {username, password, code?} -> {token, role, name, display_name}
  app.post('/api/admin/login', async (req, reply) => {
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const password = String(b.password || '');
    const username = String(b.username || '').trim().slice(0, 60);
    if (!username || !password) return json(reply, { error: 'missing credentials' }, 400);
    try {
      const ip = req.ip || 'x';
      const uname = username.toLowerCase();
      if (
        (await failures('login_fail_ip', ip, 900)) >= 20 ||
        (await failures('login_fail_ipuser', `${ip}|${uname}`, 900)) >= 5 ||
        (await failures('login_fail_user', uname, 3600)) >= 40
      ) {
        await logActivity(username, '', 'auth', 'login_locked', username, 'محاولات دخول كتير — اتقفل مؤقتًا (15 دقيقة)');
        return json(reply, { error: 'too_many_attempts' }, 429);
      }
      const staff: any = await Staff.findOne({ username: new RegExp(`^${username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }).lean();
      // always hash, even for unknown users, so response time doesn't reveal which usernames exist
      const pwOk = await verifyPassword(staff?.pass_hash, staff?.salt, password);
      if (!staff || !staff.active || !pwOk) {
        await addFail('login_fail_ip', ip);
        await addFail('login_fail_ipuser', `${ip}|${uname}`);
        await addFail('login_fail_user', uname);
        await logActivity(username, '', 'auth', 'login_failed', username, 'محاولة دخول فاشلة');
        return json(reply, { error: 'wrong credentials' }, 401);
      }
      if (staff.totp_enabled) {
        const code = String(b.code || '').trim();
        if (!code) return json(reply, { totp_required: true });
        let ok = false;
        const step = await checkCode(staff.totp_secret, code, Number(staff.totp_last || 0));
        if (step) {
          await Staff.updateOne({ username: staff.username }, { $set: { totp_last: step } });
          ok = true;
        } else {
          const left = await useRecovery(staff.totp_recovery, code);
          if (left !== null) {
            await Staff.updateOne({ username: staff.username }, { $set: { totp_recovery: left } });
            ok = true;
          }
        }
        if (!ok) {
          await addFail('login_fail_ip', ip);
          await addFail('login_fail_ipuser', `${ip}|${uname}`);
          await addFail('login_fail_user', uname);
          return json(reply, { error: 'wrong_code' }, 401);
        }
      }
      if (needsUpgrade(staff.pass_hash)) await Staff.updateOne({ id: staff.id }, { $set: { pass_hash: await hashPassword(staff.salt, password) } }); // upgrade the old hash format
      await logActivity(staff.username, staff.role, 'auth', 'login', staff.username, 'سجّل دخول');
      return json(reply, {
        token: await makeStaffToken(env.ADMIN_PASSWORD, staff.username, staff.role),
        role: staff.role,
        name: staff.username,
        display_name: staff.display_name || '',
        must_change_password: !!staff.must_change_password,
      });
    } catch {
      return json(reply, { error: 'db unavailable' }, 503);
    }
  });

  // GET /api/admin/password - who am I (the console's session probe)
  app.get('/api/admin/password', async (req, reply) => {
    const a = await auth(req, env);
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const staff: any = await Staff.findOne({ username: new RegExp(`^${a.user}$`, 'i') }).lean();
    return json(reply, { user: a.user, role: a.role, display_name: staff?.display_name || '', totp_enabled: !!staff?.totp_enabled });
  });

  // PUT /api/admin/password {current, next} - change my own password
  app.put('/api/admin/password', async (req, reply) => {
    const a = await auth(req, env);
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const next = String(b.next || '');
    if (next.length < 8) return json(reply, { error: 'كلمة السر لازم 8 حروف على الأقل' }, 400);
    const staff: any = await Staff.findOne({ username: new RegExp(`^${a.user}$`, 'i') }).lean();
    if (!staff) return json(reply, { error: 'unauthorized' }, 401);
    if (!(await verifyPassword(staff.pass_hash, staff.salt, String(b.current || '')))) return json(reply, { error: 'كلمة السر الحالية غلط' }, 401);
    const salt = newSalt();
    await Staff.updateOne({ id: staff.id }, { $set: { salt, pass_hash: await hashPassword(salt, next), must_change_password: 0 } });
    await logActivity(a.user, a.role, 'auth', 'password_change', a.user, 'غيّر كلمة السر');
    return json(reply, { ok: true });
  });

  // GET /api/admin/totp - my 2FA state
  app.get('/api/admin/totp', async (req, reply) => {
    const a = await auth(req, env);
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const staff: any = await Staff.findOne({ username: new RegExp(`^${a.user}$`, 'i') }).lean();
    return json(reply, { enabled: !!staff?.totp_enabled, secret: staff?.totp_pending || '', recovery_left: JSON.parse(staff?.totp_recovery || '[]').length });
  });

  // POST /api/admin/totp {action: 'setup'|'enable'|'disable', code?}
  app.post('/api/admin/totp', async (req, reply) => {
    const a = await auth(req, env);
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const staff: any = await Staff.findOne({ username: new RegExp(`^${a.user}$`, 'i') }).lean();
    if (!staff) return json(reply, { error: 'unauthorized' }, 401);
    if (b.action === 'setup') {
      const secret = newSecret();
      await Staff.updateOne({ id: staff.id }, { $set: { totp_pending: secret, totp_enabled: 0 } });
      return json(reply, { ok: true, secret, uri: otpUri(staff.username, secret) });
    }
    if (b.action === 'enable') {
      if (!staff.totp_pending) return json(reply, { error: 'ابدأ الإعداد الأول' }, 400);
      const step = await checkCode(staff.totp_pending, String(b.code || ''), 0);
      if (!step) return json(reply, { error: 'الكود غلط' }, 400);
      const codes = newRecoveryCodes();
      await Staff.updateOne({ id: staff.id }, { $set: { totp_secret: staff.totp_pending, totp_pending: '', totp_enabled: 1, totp_last: step, totp_recovery: await hashAll(codes) } });
      await logActivity(a.user, a.role, 'auth', 'totp_enable', a.user, 'فعّل التحقق بخطوتين');
      return json(reply, { ok: true, recovery_codes: codes });
    }
    if (b.action === 'disable') {
      if (!(await verifyPassword(staff.pass_hash, staff.salt, String(b.password || '')))) return json(reply, { error: 'كلمة السر غلط' }, 401);
      await Staff.updateOne({ id: staff.id }, { $set: { totp_enabled: 0, totp_secret: '', totp_pending: '', totp_recovery: '[]' } });
      await logActivity(a.user, a.role, 'auth', 'totp_disable', a.user, 'عطّل التحقق بخطوتين');
      return json(reply, { ok: true });
    }
    return json(reply, { error: 'bad action' }, 400);
  });

  // GET /api/admin/staff - list staff users (owner)
  app.get('/api/admin/staff', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const rows: any[] = await Staff.find({}).sort({ id: 1 }).lean();
    return json(reply, {
      staff: rows.map((s) => ({
        id: s.id, username: s.username, role: s.role, active: s.active, display_name: s.display_name || '',
        totp_enabled: !!s.totp_enabled, created_at: s.created_at,
      })),
    });
  });

  // POST /api/admin/staff {username, password, role, display_name?} - add a staff user (owner)
  app.post('/api/admin/staff', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const username = String(b.username || '').trim().slice(0, 60);
    const role = String(b.role || 'orders');
    if (!username || !['owner', 'products', 'orders', 'vendor'].includes(role)) return json(reply, { error: 'بيانات غير صالحة' }, 400);
    if (String(b.password || '').length < 8) return json(reply, { error: 'كلمة السر لازم 8 حروف على الأقل' }, 400);
    if (await Staff.findOne({ username: new RegExp(`^${username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }).lean()) {
      return json(reply, { error: 'الاسم مستخدم بالفعل' }, 409);
    }
    const salt = newSalt();
    const id = await nextId('staff');
    await Staff.create({
      id, username, salt, pass_hash: await hashPassword(salt, String(b.password)), role, active: 1,
      must_change_password: 1, display_name: String(b.display_name || '').slice(0, 60), totp_enabled: 0, totp_last: 0, created_at: nowUtc(),
    });
    return json(reply, { ok: true, id }, 201);
  });

  // PUT /api/admin/staff {id, role?, active?, password?, display_name?} (owner)
  app.put('/api/admin/staff', async (req, reply) => {
    const me = await owner(req, env);
    if (!me) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const id = Number(b.id);
    if (!id) return json(reply, { error: 'id required' }, 400);
    const target: any = await Staff.findOne({ id }).lean();
    if (!target) return json(reply, { error: 'not found' }, 404);
    const sets: Record<string, unknown> = {};
    if (b.role !== undefined) {
      if (!['owner', 'products', 'orders', 'vendor'].includes(String(b.role))) return json(reply, { error: 'role غير صالح' }, 400);
      sets.role = b.role;
    }
    if (b.active !== undefined) {
      if (target.username.toLowerCase() === me.user.toLowerCase() && !b.active) return json(reply, { error: 'مش ممكن توقف حسابك' }, 400);
      sets.active = b.active ? 1 : 0;
    }
    if (b.display_name !== undefined) sets.display_name = String(b.display_name).slice(0, 60);
    if (b.password) {
      if (String(b.password).length < 8) return json(reply, { error: 'كلمة السر لازم 8 حروف على الأقل' }, 400);
      const salt = newSalt();
      sets.salt = salt;
      sets.pass_hash = await hashPassword(salt, String(b.password));
      sets.must_change_password = 1;
    }
    if (!Object.keys(sets).length) return json(reply, { error: 'nothing to update' }, 400);
    await Staff.updateOne({ id }, { $set: sets });
    return json(reply, { ok: true });
  });

  // DELETE /api/admin/staff?id= (owner)
  app.delete('/api/admin/staff', async (req, reply) => {
    const me = await owner(req, env);
    if (!me) return json(reply, { error: 'unauthorized' }, 401);
    const id = Number(query(req).id);
    if (!id) return json(reply, { error: 'id required' }, 400);
    const target: any = await Staff.findOne({ id }).lean();
    if (!target) return json(reply, { error: 'not found' }, 404);
    if (target.username.toLowerCase() === me.user.toLowerCase()) return json(reply, { error: 'مش ممكن تحذف حسابك' }, 400);
    const owners = await Staff.countDocuments({ role: 'owner', active: 1 });
    if (target.role === 'owner' && owners <= 1) return json(reply, { error: 'لازم يفضل مالك واحد على الأقل' }, 400);
    await Staff.deleteOne({ id });
    return json(reply, { ok: true });
  });
}
