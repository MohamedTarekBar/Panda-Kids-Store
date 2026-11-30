import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';

// --- reviews helpers (from _rev.js) ---
export const REV_STATUS: Record<string, string> = { pending: 'بانتظار الاعتماد', published: 'منشور', hidden: 'مخفي' };
export function shortName(n: unknown): string {
  const p = String(n || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return 'عميل';
  return p.length > 1 ? p[0] + ' ' + p[p.length - 1].charAt(0) + '.' : p[0];
}

