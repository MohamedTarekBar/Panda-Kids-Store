import { Product, effectivePrice, type ProductDoc } from '../models/Product.js';
import { ShippingZone } from '../models/ShippingZone.js';
import { validateCoupon, type CouponCustomer, type CouponRejectReason } from './coupons.js';
import { heldQty } from './holds.js';
import type { AppConfig } from '../config.js';

export interface CartItemInput {
  productId: string;
  qty: number;
}

export interface PricedLine {
  product: ProductDoc;
  name: string;
  image: string;
  price: number;
  qty: number;
  lineTotal: number;
}

export interface PriceResult {
  ok: boolean;
  error?: string;
  left?: number;
  lines: PricedLine[];
  subtotal: number;
  shippingFee: number;
  discount: number;
  total: number;
  couponCode: string;
  couponReason?: CouponRejectReason;
}

/** Shipping fee for a governorate: zone fee when configured, else the store default. */
export async function shippingFeeFor(governorate: string, config: AppConfig): Promise<{ fee: number; closed: boolean }> {
  const zone = await ShippingZone.findOne({ governorate: governorate.trim() });
  if (zone) {
    if (!zone.active) return { fee: 0, closed: true };
    return { fee: zone.fee, closed: false };
  }
  return { fee: config.shippingFeeEgp, closed: false };
}

/**
 * Server-side cart pricing. The browser sends product ids + quantities only;
 * every price, discount and fee is computed here from the database.
 * Availability counts stock net of quantities held by other open orders.
 */
export async function priceCart(
  items: CartItemInput[],
  couponCode: string | undefined,
  customer: CouponCustomer,
  governorate: string | undefined,
  config: AppConfig,
): Promise<PriceResult> {
  const empty: PriceResult = {
    ok: true,
    lines: [],
    subtotal: 0,
    shippingFee: 0,
    discount: 0,
    total: 0,
    couponCode: '',
  };
  if (!items.length) return { ...empty, ok: false, error: 'cart_empty' };

  const lines: PricedLine[] = [];
  for (const item of items) {
    const qty = Math.floor(Number(item.qty));
    if (!Number.isFinite(qty) || qty < 1 || qty > 20) return { ...empty, ok: false, error: 'invalid_quantity' };
    const product = await Product.findById(item.productId);
    if (!product || !product.active) return { ...empty, ok: false, error: 'product_unavailable' };
    // Stock is deducted later (ship/paid), so open orders hold their quantity here.
    const held = await heldQty(String(product._id));
    const inThisCart = lines
      .filter((l) => String(l.product._id) === String(product._id))
      .reduce((s, l) => s + l.qty, 0);
    const left = product.stock - held - inThisCart;
    if (left < qty) {
      return { ...empty, ok: false, error: 'out_of_stock', left: Math.max(0, left) };
    }
    if (!(effectivePrice(product) > 0)) return { ...empty, ok: false, error: 'price_unavailable' };
    const price = effectivePrice(product);
    lines.push({ product, name: product.name, image: product.images[0] ?? '', price, qty, lineTotal: price * qty });
  }

  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  let discount = 0;
  let appliedCode = '';
  let couponReason: CouponRejectReason | undefined;
  if (couponCode && couponCode.trim()) {
    const result = await validateCoupon(couponCode, subtotal, customer);
    if (result.ok) {
      discount = result.discount;
      appliedCode = result.coupon!.code;
    } else {
      couponReason = result.reason;
    }
  }
  const { fee, closed } = await shippingFeeFor(governorate ?? '', config);
  if (closed) return { ...empty, ok: false, error: 'gov_closed' };
  const total = subtotal - discount + fee;
  return { ok: true, lines, subtotal, shippingFee: fee, discount, total, couponCode: appliedCode, couponReason };
}

/**
 * The payment methods a given cart may use: store-wide method rules
 * (minimum totals per provider) intersected with every product's allowed
 * methods, so a card-only product keeps the chooser to card only.
 */
export function availablePaymentMethods(
  lines: PricedLine[],
  total: number,
  config: AppConfig,
): { method: string; available: boolean; reason?: string }[] {
  const allowedByProducts = (method: 'cod' | 'card' | 'fawry' | 'valu') =>
    lines.every((l) => {
      const allowed = l.product.allowedPaymentMethods ?? [];
      return allowed.length === 0 || allowed.includes(method);
    });

  const rule = (method: 'cod' | 'card' | 'fawry' | 'valu', minTotal: number) => {
    if (!allowedByProducts(method)) return { method, available: false, reason: 'product_restriction' };
    if (total < minTotal) return { method, available: false, reason: `min_total_${minTotal}` };
    return { method, available: true };
  };

  return [
    rule('cod', 0),
    rule('card', 0),
    rule('fawry', config.fawryMinTotalEgp),
    rule('valu', config.valuMinTotalEgp),
  ];
}
