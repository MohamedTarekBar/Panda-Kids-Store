import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';
import { normPhone } from './request.js';

// --- guard: blocked customers + delivery zones (from _guard.js) ---
export const normAr = (s: unknown) => String(s || '').toLowerCase().replace(/[ً-ٰٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
export function km(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371, r = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
export async function checkGuard(x: { phone: string; dev: string; gov: string; addr: string; lat: number; lng: number; hasLoc: boolean; socId: number | null; method: string }): Promise<{ block?: string; zone?: string; method?: string; flag?: string }> {
  const p = normPhone(x.phone);
  const bl: any[] = await BlockedCustomer.find({ active: 1 }).lean();
  const blockedMethods: string[] = [];
  for (const b of bl) {
    let ds: string[] = []; try { ds = JSON.parse(b.devices || '[]'); } catch { /* */ }
    if (b.device) ds.push(b.device);
    const hit = (b.phone && normPhone(b.phone) === p) || (x.dev && ds.includes(x.dev)) || (x.socId && b.social_id && Number(b.social_id) === Number(x.socId));
    if (!hit) continue;
    let ms: string[] = []; try { ms = JSON.parse(b.methods || '[]'); } catch { /* */ }
    if (!ms.length) return { block: 'unavailable' };
    for (const m of ms) blockedMethods.push(m);
  }
  if (x.method && blockedMethods.includes(x.method)) return { block: 'method_blocked', method: x.method };
  const zs: any[] = await DeliveryZone.find({ active: 1 }).lean();
  const text = normAr(x.gov + ' ' + x.addr);
  const flags: string[] = [];
  for (const z of zs) {
    let hit = false;
    if (x.hasLoc && z.lat != null && z.lng != null && z.radius_km > 0 && km(x.lat, x.lng, z.lat, z.lng) <= z.radius_km) hit = true;
    if (!hit && z.keywords) hit = String(z.keywords).split(/[,،\n]/).map(normAr).filter(Boolean).some((k) => text.includes(k));
    if (!hit) continue;
    if (z.action === 'block') return { block: 'zone_blocked', zone: z.name };
    flags.push(z.name);
  }
  return flags.length ? { flag: 'مراجعة: منطقة ' + flags.join('، ') } : {};
}

