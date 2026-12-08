// POST /api/admin/login {username, password} -> {token, role, name}
// Everyone logs in with username + password (owner is a user row with role owner).
import { json, makeStaffToken, hashPassword } from '../_util.js';
import { ensurePerms } from '../_perms.js';
import { clientIp } from '../_ratelimit.js';
import { ensureTotp, checkCode, useRecovery } from '../_totp.js';
import { makeEnrollTicket } from '../_util.js';

// failed-attempt counters (D1 rate_log): per IP, per IP+username, and a high global ceiling per username.
// Lockouts count FAILURES only. The per-username limit is keyed with the IP so a stranger can't lock the owner out.
async function failures(env, kind, key, windowSec) {
  const since = new Date(Date.now() - windowSec * 1000).toISOString().slice(0, 19).replace('T', ' ');
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM rate_log WHERE kind=? AND key=? AND ts>=?').bind(kind, String(key).slice(0, 80), since).first();
  return Number(r?.n || 0);
}
const addFail = (env, kind, key) => env.DB.prepare('INSERT INTO rate_log (kind, key) VALUES (?,?)').bind(kind, String(key).slice(0, 80)).run();
const safeEq = (a, b) => { // constant-time string compare
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

export async function onRequestPost({ request, env }) {
  let b; try { b = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  const password = String(b.password || '');
  const username = String(b.username || '').trim().slice(0, 60);
  if (!username || !password) return json({ error: 'missing credentials' }, 400);
  try {
    await ensurePerms(env); // creates login_history on the first sign-in after a deploy
    const ip = clientIp(request);
    const ua = String(request.headers.get('user-agent') || '').slice(0, 160);
    const note = (who, ok) => env.DB.prepare('INSERT INTO login_history (username, ok, ip, ua) VALUES (?,?,?,?)').bind(String(who || '').slice(0, 60), ok ? 1 : 0, ip, ua).run().catch(() => {});
    const uname = username.toLowerCase();
    // temporary lockout (15 min): 20 failures per IP, 5 per IP+username, 40 per username overall
    if ((await failures(env, 'login_fail_ip', ip, 900)) >= 20 || (await failures(env, 'login_fail_ipuser', ip + '|' + uname, 900)) >= 5 || (await failures(env, 'login_fail_user', uname, 3600)) >= 40) {
      return json({ error: 'too_many_attempts' }, 429);
    }
    await ensureTotp(env);
    const s = await env.DB.prepare('SELECT username AS canon, pass_hash, salt, role, active, must_change_password, display_name, totp_secret, totp_enabled, totp_last, totp_recovery FROM staff WHERE username=? COLLATE NOCASE').bind(username).first();
    // always hash, even for unknown users, so response time doesn't reveal which usernames exist
    const hash = await hashPassword(s ? s.salt : 'x'.repeat(24), password);
    if (!s || !s.active || !safeEq(hash, s.pass_hash)) {
      await addFail(env, 'login_fail_ip', ip); await addFail(env, 'login_fail_ipuser', ip + '|' + uname); await addFail(env, 'login_fail_user', uname);
      await note(uname, 0);
      return json({ error: 'wrong credentials' }, 401);
    }
    // no 2FA on the row yet: no session. Hand back a short ticket that only opens the enrollment flow.
    if (!s.totp_enabled) return json({ enroll_required: true, ticket: await makeEnrollTicket(env, s.canon) });
    if (s.totp_enabled) {
      const code = String(b.code || '').trim();
      if (!code) return json({ totp_required: true }); // password was right; ask for the 6-digit code (not counted as a failure)
      let ok = false;
      const step = await checkCode(s.totp_secret, code, s.totp_last || 0);
      if (step) { await env.DB.prepare('UPDATE staff SET totp_last=? WHERE username=?').bind(step, s.canon).run(); ok = true; }
      else {
        const left = await useRecovery(s.totp_recovery, code);
        if (left !== null) { await env.DB.prepare('UPDATE staff SET totp_recovery=? WHERE username=?').bind(left, s.canon).run(); ok = true; }
      }
      if (!ok) {
        await addFail(env, 'login_fail_ip', ip); await addFail(env, 'login_fail_ipuser', ip + '|' + uname); await addFail(env, 'login_fail_user', uname);
        await note(s.canon, 0);
        return json({ error: 'wrong_code' }, 401);
      }
    }
    await note(s.canon, 1);
    return json({ token: await makeStaffToken(env, s.canon, s.role), role: s.role, name: s.canon, display_name: s.display_name || '', must_change_password: !!s.must_change_password });
  } catch { return json({ error: 'db unavailable' }, 503); }
}
