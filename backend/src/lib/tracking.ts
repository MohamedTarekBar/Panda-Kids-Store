import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';
import { b64u } from './auth.js';

// --- private per-order tracking token (from _tok.js): 128 random bits, base64url ---
export const newTok = () => b64u(crypto.getRandomValues(new Uint8Array(16)));
export async function tokOf(orderId: number): Promise<string> {
  const r: any = await Order.findOne({ id: orderId }).lean();
  if (r && r.track_token) return r.track_token;
  const t = newTok();
  await Order.updateOne({ id: orderId, $or: [{ track_token: null }, { track_token: { $exists: false } }] }, { $set: { track_token: t } });
  const r2: any = await Order.findOne({ id: orderId }).lean();
  return r2 && r2.track_token ? r2.track_token : t;
}

