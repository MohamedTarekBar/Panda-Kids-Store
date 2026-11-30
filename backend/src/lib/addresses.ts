import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';
import { addrHash } from './coupons.js';

// --- saved addresses (from _addr.js) ---
export const LANDMARK = ' — علامة مميزة:';
export const baseAddr = (a: unknown) => String(a || '').split(LANDMARK)[0].trim();
export async function saveAddress(custId: number, x: { gov: string; addr: string; type: string | null; lat: number | null; lng: number | null; win: string | null; at?: string }): Promise<number | null> {
  const full = String(x.addr || '').trim(); const base = baseAddr(full);
  if (!custId || !x.gov || base.length < 5) return null;
  const lm = full.includes(LANDMARK) ? full.split(LANDMARK)[1].trim() : null;
  const h = await addrHash(x.gov, base);
  const hasLoc = Number.isFinite(Number(x.lat)) && Number.isFinite(Number(x.lng)) && !!(Number(x.lat) || Number(x.lng));
  const ex: any = await CustomerAddress.findOne({ customer_id: custId, addr_hash: h }).lean();
  if (ex) {
    const $set: any = { use_count: (ex.use_count || 1) + 1 };
    if (x.at) $set.last_used_at = x.at; else $set.last_used_at = nowUtc();
    if (x.type) $set.address_type = x.type;
    if (x.win) $set.delivery_window = x.win;
    if (lm) $set.landmark = lm;
    if (hasLoc) { $set.lat = Number(x.lat); $set.lng = Number(x.lng); }
    await CustomerAddress.updateOne({ id: ex.id }, { $set });
    return ex.id;
  }
  const n = await CustomerAddress.countDocuments({ customer_id: custId });
  if (n >= 10) {
    const old = await CustomerAddress.findOne({ customer_id: custId, is_default: 0 }).sort({ last_used_at: 1, created_at: 1 }).lean();
    if (old) await CustomerAddress.deleteOne({ id: (old as any).id });
  }
  const id = await nextId('customer_addresses');
  await CustomerAddress.create({
    id, customer_id: custId, governorate: x.gov, address: base, address_type: x.type || null,
    lat: hasLoc ? Number(x.lat) : null, lng: hasLoc ? Number(x.lng) : null, delivery_window: x.win || null,
    is_default: n ? 0 : 1, addr_hash: h, use_count: 1, last_used_at: x.at || nowUtc(), landmark: lm, created_at: nowUtc(),
  });
  return id;
}

