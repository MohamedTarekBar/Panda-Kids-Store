// TOTP (RFC 6238, SHA-1, 6 digits, 30s) + recovery codes, stored on the staff row.
// Ported from the live store's functions/api/_totp.js - same secret format, same
// replay protection (a code is accepted once: the matched step is stored).
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const te = new TextEncoder();

export function newSecret(): string {
  const b = new Uint8Array(20);
  crypto.getRandomValues(b);
  let bits = '';
  let out = '';
  for (const x of b) bits += x.toString(2).padStart(8, '0');
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}

function b32dec(s: string): Uint8Array {
  let bits = '';
  for (const c of String(s).replace(/=+$/, '')) bits += B32.indexOf(c).toString(2).padStart(5, '0');
  const out: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return new Uint8Array(out);
}

async function hotp(secret: string, step: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', b32dec(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new Uint8Array(8);
  let n = step;
  for (let i = 7; i >= 0; i--) { msg[i] = n & 255; n = Math.floor(n / 256); }
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const o = h[19] & 15;
  const v = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(v % 1000000).padStart(6, '0');
}

/** Returns the matched time step (> lastStep, so a code can't be replayed) or 0. */
export async function checkCode(secret: string, code: string, lastStep = 0): Promise<number> {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c) || !secret) return 0;
  const now = Math.floor(Date.now() / 30000);
  let hit = 0;
  for (const d of [-1, 0, 1]) {
    const st = now + d;
    const good = (await hotp(secret, st)) === c; // evaluate all three windows (no early exit)
    if (good && st > lastStep) hit = st;
  }
  return hit;
}

export const otpUri = (user: string, secret: string) =>
  `otpauth://totp/Panda Kids Store:${encodeURIComponent(user)}?secret=${secret}&issuer=Panda Kids Store&algorithm=SHA1&digits=6&period=30`;

const sha = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

export function newRecoveryCodes(n = 8): string[] {
  return Array.from({ length: n }, () => {
    const b = new Uint8Array(5);
    crypto.getRandomValues(b);
    return [...b].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase().replace(/(.{5})(.{5})/, '$1-$2');
  });
}

export const hashRecovery = (c: string) => sha(String(c).toUpperCase().replace(/[^A-Z0-9]/g, ''));
export const hashAll = async (codes: string[]) => JSON.stringify(await Promise.all(codes.map(hashRecovery)));

/** Consume a recovery code: returns the updated JSON list, or null if it was not valid. */
export function useRecovery(listJson: string | null, code: string): Promise<string | null> {
  return (async () => {
    let l: string[] = [];
    try { l = JSON.parse(listJson || '[]'); } catch { l = []; }
    const h = await hashRecovery(code);
    const i = l.indexOf(h);
    if (i < 0) return null;
    l.splice(i, 1);
    return JSON.stringify(l);
  })();
}
