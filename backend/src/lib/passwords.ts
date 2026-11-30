import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';
import { safeEq } from './auth.js';

// --- staff passwords: SHA-256(salt:password) hex, same as the live store ---
const tePw = new TextEncoder();
/** Password hash: scrypt (memory-hard) in the `s1$` format. Old single-pass SHA-256 hashes still verify and are upgraded at the next sign-in. */
const scryptAsync = (pw: string, salt: string) => new Promise<string>((res, rej) => crypto.scrypt(pw.normalize('NFKC'), salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k.toString('hex')))));
export async function hashPassword(salt: string, password: string): Promise<string> {
  return 's1$' + (await scryptAsync(String(password), String(salt)));
}
async function legacyHash(salt: string, password: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', tePw.encode(`${salt}:${password}`));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** True when `password` matches the stored hash (either format). Always does the same work for a missing account. */
export async function verifyPassword(stored: string | undefined, salt: string | undefined, password: string): Promise<boolean> {
  const st = String(stored || ''), sl = String(salt || 'x'.repeat(24));
  if (st.startsWith('s1$')) return safeEq(await hashPassword(sl, password), st);
  const ok = safeEq(await legacyHash(sl, password), st);
  await hashPassword(sl, password); // keep timing similar for unknown users
  return ok && st !== '';
}
export const needsUpgrade = (stored: string | undefined) => !String(stored || '').startsWith('s1$');
export function newSalt(): string {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

