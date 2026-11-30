import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';

// --- Telegram notifications (fail-safe, never blocks). Disabled without bot settings. ---
export async function tgNotify(text: string): Promise<void> {
  try {
    const token = await settingGet('telegram_bot_token');
    const chat = await settingGet('telegram_orders_chat_id');
    if (!token || !chat) return;
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text }), signal: AbortSignal.timeout(3500),
    });
  } catch { /* never break the request */ }
}
export async function payEvent(orderId: number, text: string): Promise<void> {
  try {
    const t = String(text);
    const k = /تم استلام الدفع/.test(t) ? 'paid' : /فشلت|انتهت مهلة/.test(t) ? 'failed' : '';
    if (k) await tgNotify(k === 'paid' ? 'تم استلام الدفع' : t);
    const { OrderEvent } = await import('../models.js');
    await OrderEvent.create({ id: await nextId('order_events'), order_id: orderId, kind: 'payment', value: String(text).slice(0, 200), by: 'xpay', created_at: nowUtc() });
  } catch { /* ignore */ }
}

// --- activity log (from _audit.js): who did what, never secrets ---
const clip = (v: unknown, n = 120) => String(v ?? '').replace(/[\r\n]+/g, ' ').slice(0, n);
export async function logActivity(actor: unknown, role: unknown, kind: string, action: string, target: unknown, summary: unknown): Promise<void> {
  try {
    await ActivityLog.create({ id: await nextId('activity_log'), ts: nowUtc(), actor: clip(actor, 60), role: clip(role, 20), kind, action, target: clip(target, 80), summary: clip(summary, 300) });
    if (Math.random() < 0.01) {
      const max = await ActivityLog.findOne().sort({ id: -1 }).lean();
      if (max) await ActivityLog.deleteMany({ id: { $lt: (max as any).id - 50000 } });
    }
  } catch { /* logging must never break the request */ }
}

