// Coupon rules for the storefront: check a code against a cart, and check whether
// an offered code is available to the signed-in customer. Same rules and the same
// response shapes the live store returns; the routes only handle transport.
import type { Request } from 'express';
import { Customer } from '../models.js';
import {
  normPhone, clientIp, addrHash, ipFingerprint, validateCoupon, couponOffered, affByCode, authSoc, authRole,
} from '../lib/live.js';

export interface RouteResult { status: number; body: unknown }

const clean = (v: unknown) => String(v || '').trim().toUpperCase().slice(0, 40);

/** POST /api/coupon - validate a code for the current cart. */
export async function applyCoupon(req: Request, env: any, body: any): Promise<RouteResult> {
  const code = clean(body.code);
  const subtotal = Math.max(0, Number(body.subtotal) || 0);
  const phone = normPhone(body.phone);
  if (!code) return { status: 400, body: { error: 'no code' } };
  try {
    const af = await affByCode(code);
    if (af && af.status === 'active') return { status: 200, body: { ok: true, discount: 0, affiliate: true } };
    const soc = await authSoc(req, env.TOKEN_SECRET);
    const staff = soc ? null : await authRole(req, env.TOKEN_SECRET).catch(() => null);
    if (!soc && !staff) return { status: 200, body: { ok: false, reason: 'login_required' } };
    const cust: any = phone ? await Customer.findOne({ phone }).lean() : null;
    const ah = body.address ? await addrHash(body.governorate, body.address) : '';
    const v = await validateCoupon({
      code, subtotal, customerId: cust ? cust.id : null, phone: cust ? cust.phone : phone, addrHash: ah,
      device: String(body.device_id || '').slice(0, 60), socId: soc ? soc.id : null, ipHash: await ipFingerprint(clientIp(req)),
    });
    if (!v.ok) return { status: 200, body: { ok: false, reason: v.reason, min: (v as any).min } };
    return { status: 200, body: { ok: true, discount: v.discount } };
  } catch (e) {
    (req as any).log?.error?.(e);
    return { status: 503, body: { error: 'db unavailable' } };
  }
}

/** GET /api/coupon?offer=CODE - is this code on offer for the signed-in customer? */
export async function offerAvailable(req: Request, env: any, query: any): Promise<RouteResult> {
  const code = clean(query.offer);
  if (!code) return { status: 200, body: { offer: false } };
  try {
    const soc = await authSoc(req, env.TOKEN_SECRET);
    if (!soc) return { status: 200, body: { offer: false } };
    const phone = normPhone(query.phone || '');
    const cust: any = phone ? await Customer.findOne({ phone }).lean() : null;
    const offer = await couponOffered(code, {
      customerId: cust ? cust.id : null, phone, addrHash: '',
      device: String(query.device || '').slice(0, 60), socId: soc.id, ipHash: await ipFingerprint(clientIp(req)),
    });
    return { status: 200, body: { offer } };
  } catch { return { status: 200, body: { offer: false } }; }
}
