import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';
import { digits } from './request.js';

// --- payment rules (from _payrules.js). Admin-editable JSON in settings.payment_rules. ---
export const METHODS = ['cod', 'card', 'fawry'];
const GOVS: Record<string, [number, number, string?]> = {
  'القاهرة': [30.05, 31.25, 'gc'], 'الجيزة': [30.01, 31.21, 'gc'], 'القليوبية': [30.18, 31.2, 'gc'], 'الإسكندرية': [31.2, 29.92], 'البحيرة': [31.0, 30.45], 'الدقهلية': [31.05, 31.38], 'الشرقية': [30.6, 31.5],
  'الغربية': [30.87, 31.03], 'المنوفية': [30.55, 30.99], 'كفر الشيخ': [31.11, 30.94], 'دمياط': [31.42, 31.81], 'بورسعيد': [31.26, 32.3], 'الإسماعيلية': [30.6, 32.27], 'السويس': [29.97, 32.55],
  'شمال سيناء': [31.13, 33.8], 'جنوب سيناء': [28.24, 33.62], 'الفيوم': [29.31, 30.84], 'بني سويف': [29.07, 31.1], 'المنيا': [28.11, 30.75], 'أسيوط': [27.18, 31.18], 'سوهاج': [26.56, 31.7],
  'قنا': [26.16, 32.72], 'الأقصر': [25.7, 32.64], 'أسوان': [24.09, 32.9], 'البحر الأحمر': [27.26, 33.81], 'الوادي الجديد': [25.44, 30.55], 'مطروح': [31.35, 27.24],
};
const normGov = (s: unknown) => String(s || '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
const GN: Record<string, [number, number, string?]> = Object.fromEntries(Object.entries(GOVS).map(([k, v]) => [normGov(k), v]));
const kmH = (a: number, b: number, c: number, d: number) => { const r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r; const h = Math.sin(x / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(y / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
export function pinMismatch(gov: string, lat: number, lng: number): boolean {
  const g = GN[normGov(gov)]; if (!g || !Number.isFinite(lat) || !Number.isFinite(lng) || (!lat && !lng)) return false;
  let best: [number, number, string?] | null = null, bd = 1e9;
  for (const v of Object.values(GN)) { const d = kmH(lat, lng, v[0], v[1]); if (d < bd) { bd = d; best = v; } }
  const own = kmH(lat, lng, g[0], g[1]);
  if (best === g || (g[2] && best && best[2] === g[2])) return false;
  return own > 60;
}
export async function loadRules(): Promise<any[]> {
  try { const v = await settingGet('payment_rules'); const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}
export function evalRules(rules: any[], ctx: any): { allowed: string[]; reasons: string[]; hit: string[] } {
  let allowed = new Set(METHODS); const reasons: string[] = [], hit: string[] = [];
  for (const r of rules || []) {
    if (!r.on) continue; const c = r.if || {};
    if (c.total_min != null && !(ctx.total >= c.total_min)) continue;
    if (c.total_max != null && !(ctx.total <= c.total_max)) continue;
    if (c.govs && c.govs.length && !c.govs.some((g: string) => normGov(g) === normGov(ctx.gov))) continue;
    if (c.tag && !(ctx.tags || []).includes(c.tag)) continue;
    if (c.customer === 'new' && ctx.returning) continue;
    if (c.customer === 'returning' && !ctx.returning) continue;
    if (c.pin_mismatch && !pinMismatch(ctx.gov, ctx.lat, ctx.lng)) continue;
    const before = allowed.size; allowed = new Set([...allowed].filter((m) => (r.allow || []).includes(m)));
    hit.push(r.id); if (allowed.size < before || before === 0) reasons.push(r.msg || 'بعض طرق الدفع غير متاحة لهذا الطلب');
  }
  return { allowed: [...allowed], reasons: [...new Set(reasons)], hit };
}
export const onlineTypes = (allowed: string[]) => (METHODS.every((m) => allowed.includes(m)) ? null : ['card', 'fawry'].filter((m) => allowed.includes(m)));
export async function buildCtx(x: { total: number; gov: string; productIds: number[]; phone: string; lat: number; lng: number }) {
  const tags = new Set<string>();
  for (const id of (x.productIds || []).slice(0, 50)) {
    try {
      const p: any = await Product.findOne({ id: Number(id) }).lean();
      String((p && p.tags) || '').toLowerCase().replace(/[\[\]"']/g, '').split(/[,،|;\n]+/).forEach((t) => { const tt = t.trim(); if (tt) tags.add(tt); });
    } catch { /* ignore */ }
  }
  let returning = false; const d = digits(x.phone);
  if (d) { try { returning = !!(await Order.findOne({ phone: d, status: { $nin: ['cancelled', 'canceled'] } }).lean()); } catch { /* */ } }
  return { total: Number(x.total) || 0, gov: x.gov, tags: [...tags], returning, lat: Number(x.lat), lng: Number(x.lng) };
}

