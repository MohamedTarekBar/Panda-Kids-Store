import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';
import { digits } from './request.js';

const te = new TextEncoder();
export const b64u = (buf: ArrayBuffer | Uint8Array) =>
  Buffer.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uDecode = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

export async function sha(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', te.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', te.encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, te.encode(String(msg))));
}

/** Constant-time string compare (token signatures, one-time codes). */
export function safeEq(a: string, b: string): boolean {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
/** Domain-separated MAC: one master secret, a different derived key per purpose (staff, customer, otp ...), so a value made for one purpose never verifies for another. */
export async function mac(secret: string, purpose: string, msg: string): Promise<string> {
  const derived = await hmac(String(secret), 'panda:key:' + purpose);
  return hmac(derived, msg);
}

// --- staff token: b64u(exp).b64u(user|role).hmac(exp|user|role) ---
const ROLE_RANK: Record<string, number> = { owner: 3, products: 2, orders: 2, vendor: 1 };

export async function makeStaffToken(secret: string, user: string, role: string, ttlSec = 60 * 60 * 24) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `${b64u(te.encode(String(exp)))}.${b64u(te.encode(`${user}|${role}`))}.${await mac(secret, 'staff', `${exp}|${user}|${role}`)}`;
}
export interface StaffAuth { user: string; role: string }
export async function authRole(request: FastifyRequest, secret: string): Promise<StaffAuth | null> {
  const h = request.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const parts = token.split('.');
  if (parts.length !== 3 || !secret) return null;
  let exp: number, payload: string;
  try { exp = Number(b64uDecode(parts[0])); payload = b64uDecode(parts[1]); } catch { return null; }
  if (!Number.isFinite(exp) || exp < Date.now() / 1000) return null;
  const [user, role] = payload.split('|');
  if (!user || !ROLE_RANK[role]) return null;
  const want = await mac(secret, 'staff', `${exp}|${user}|${role}`);
  if (!safeEq(parts[2], want)) return null;
  const s = await Staff.findOne({ username: new RegExp('^' + escRe(user) + '$', 'i') }).lean();
  if (!s || !(s as any).active) return null;
  return { user, role: (s as any).role };
}
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const can = (auth: StaffAuth | null, area: string) =>
  !!auth && (auth.role === 'owner' || (area === 'products' && (auth.role === 'products' || auth.role === 'vendor')) || (area === 'orders' && auth.role === 'orders') || (area === 'any' && auth.role !== 'vendor'));

// --- customer (social account) token: `${id}.${exp}.${ver}.${mac(secret, 'customer', id|exp|ver)}` ---
// `ver` is SocialUser.token_version: bumping it (sign-out everywhere, account change) revokes every token issued before.
export interface SocUser { id: number; provider: string; email: string; name: string }
export const SOC_TOKEN_TTL = 60 * 60 * 24 * 30;
export async function makeSocToken(secret: string, id: number, ttl = SOC_TOKEN_TTL) {
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const u: any = await SocialUser.findOne({ id }).select({ token_version: 1 }).lean();
  const ver = Number(u?.token_version) || 0;
  return `${id}.${exp}.${ver}.${await mac(secret, 'customer', `${id}|${exp}|${ver}`)}`;
}
export async function authSoc(request: FastifyRequest, secret: string): Promise<SocUser | null> {
  const h = request.headers.authorization || '';
  const [id, exp, ver, sig] = (h.startsWith('Bearer ') ? h.slice(7) : '').split('.');
  if (!id || !exp || ver === undefined || !sig || Number(exp) < Date.now() / 1000) return null;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(ver) || !safeEq(sig, await mac(secret, 'customer', `${id}|${exp}|${ver}`))) return null;
  const u = await SocialUser.findOne({ id: Number(id) }).lean();
  if (!u) return null;
  const a = u as any;
  if ((Number(a.token_version) || 0) !== Number(ver)) return null;
  return { id: a.id, provider: a.provider, email: a.email, name: a.name };
}
export async function upsertUser(provider: string, sub: string, email: string, name: string) {
  const ex = await SocialUser.findOne({ provider, sub }).lean();
  if (ex) {
    await SocialUser.updateOne({ id: (ex as any).id }, { $set: { email: email || '', name: name || '', last_login: nowUtc() } });
    return ex as any;
  }
  const id = await nextId('social_users');
  await SocialUser.create({ id, provider, sub, email: email || '', name: name || '', created: nowUtc(), last_login: nowUtc() });
  return { id, provider, email: email || '', name: name || '' };
}
export async function saveGoogleProfile(id: number, t: any) {
  const keep: any = {};
  for (const k of ['sub', 'email', 'email_verified', 'name', 'given_name', 'family_name', 'picture', 'locale', 'hd']) if (t[k] !== undefined && t[k] !== '') keep[k] = t[k];
  await SocialUser.updateOne({ id }, {
    $set: {
      picture: String(t.picture || '').slice(0, 500) || null,
      given_name: String(t.given_name || '').slice(0, 100) || null,
      family_name: String(t.family_name || '').slice(0, 100) || null,
      locale: String(t.locale || '').slice(0, 20) || null,
      email_verified: t.email_verified === 'true' || t.email_verified === true ? 1 : 0,
      profile_json: JSON.stringify(keep).slice(0, 2000),
    },
    $inc: { login_count: 1 },
  });
}

// Normalize Egyptian mobile input: Arabic-Indic digits, +20/0020 prefixes, spaces/dashes
