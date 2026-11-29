import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { Order, PAYMENT_METHODS, type OrderDoc } from '../models/Order.js';
import { Dispute, DISPUTE_TYPES } from '../models/Dispute.js';
import { nextOrderNumber } from '../models/Counter.js';
import { optionalAuth, requireAuth } from '../plugins/auth.js';
import { parseBody, egyptPhone } from '../lib/http.js';
import { priceCart, availablePaymentMethods } from '../services/pricing.js';
import { addrHash, normalizePhone, recordRedemption, validateCoupon } from '../services/coupons.js';
import { sweepHolds } from '../services/holds.js';
import { getProvider } from '../services/payments/index.js';
import { notifyOrderCreated } from '../services/telegram.js';

const itemsSchema = z.array(
  z.object({ productId: z.string().min(1), qty: z.number().int().min(1).max(20) }),
).min(1).max(50);

const quoteSchema = z.object({
  items: itemsSchema,
  couponCode: z.string().trim().max(40).optional(),
  governorate: z.string().trim().max(60).optional(),
  phone: z.string().optional(),
});

const addressSchema = z.object({
  recipient: z.string().trim().min(2).max(100),
  phone: z.string().regex(egyptPhone, 'invalid Egyptian mobile'),
  governorate: z.string().trim().min(2).max(60),
  address: z.string().trim().min(3).max(300),
  notes: z.string().trim().max(500).default(''),
  addressType: z.enum(['home', 'work']).nullable().default(null),
  deliveryWindow: z.string().trim().max(40).default(''),
});

const placeOrderSchema = z.object({
  items: itemsSchema,
  couponCode: z.string().trim().max(40).optional(),
  customerName: z.string().trim().min(2).max(100),
  phone: z.string().regex(egyptPhone, 'invalid Egyptian mobile'),
  address: addressSchema,
  paymentMethod: z.enum(PAYMENT_METHODS),
  saveAddress: z.boolean().default(false),
});

const disputeSchema = z.object({
  orderNumber: z.string().trim().min(3).max(40),
  phone: z.string().regex(egyptPhone),
  type: z.enum(DISPUTE_TYPES),
  reason: z.string().trim().min(3).max(1000),
});

function publicOrder(o: OrderDoc) {
  return {
    id: String(o._id),
    number: o.number,
    items: o.items,
    subtotal: o.subtotal,
    shippingFee: o.shippingFee,
    discount: o.discount,
    total: o.total,
    couponCode: o.couponCode,
    address: o.address,
    payment: o.payment,
    status: o.status,
    timeline: o.timeline,
    placedAt: o.placedAt,
  };
}

export function checkoutRoutes(app: FastifyInstance) {
  // Cart quote: prices, discount, fee, and which payment methods this cart may use.
  app.post('/checkout/quote', { preHandler: optionalAuth }, async (req, reply) => {
    const body = await parseBody(quoteSchema, req.body, reply);
    if (!body) return;
    const phone = normalizePhone(body.phone ?? req.user?.phone);
    const customer = { userId: req.user ? String(req.user._id) : null, phone };
    const priced = await priceCart(body.items, body.couponCode, customer, body.governorate, req.config);
    if (!priced.ok) return reply.code(400).send({ error: priced.error, left: priced.left });
    return {
      ...priced,
      lines: priced.lines.map((l) => ({ productId: String(l.product._id), name: l.name, image: l.image, price: l.price, qty: l.qty, lineTotal: l.lineTotal })),
      paymentMethods: availablePaymentMethods(priced.lines, priced.total, req.config),
    };
  });

  // Coupon preview (shared eligibility rules; no order is created).
  app.post('/coupons/validate', { preHandler: optionalAuth }, async (req, reply) => {
    const body = await parseBody(
      z.object({ code: z.string().min(1).max(40), subtotal: z.number().min(0), phone: z.string().optional() }),
      req.body,
      reply,
    );
    if (!body) return;
    const result = await validateCoupon(body.code, body.subtotal, {
      userId: req.user ? String(req.user._id) : null,
      phone: normalizePhone(body.phone ?? req.user?.phone),
    });
    if (!result.ok) return reply.code(400).send({ ok: false, reason: result.reason });
    return { ok: true, discount: result.discount, code: result.coupon!.code };
  });

  // Place an order (guest or signed-in). No stock moves here; COD stock moves
  // at shipped, online stock moves when payment succeeds.
  app.post('/orders', { preHandler: optionalAuth }, async (req, reply) => {
    const body = await parseBody(placeOrderSchema, req.body, reply);
    if (!body) return;
    await sweepHolds();
    const phone = normalizePhone(body.phone);
    const aHash = addrHash(body.address.governorate, body.address.address);
    const customer = { userId: req.user ? String(req.user._id) : null, phone, addrHash: aHash };

    // Duplicate guard: a double-tap / refresh re-submit returns the original order.
    const recent = await Order.find({
      'guest.phone': phone,
      placedAt: { $gte: new Date(Date.now() - 3 * 60_000) },
    }).sort({ placedAt: -1 });
    const wanted = body.items.map((i) => `${i.productId}:${i.qty}`).sort().join('|');
    for (const r of recent) {
      const have = r.items.map((i) => `${String(i.product)}:${i.qty}`).sort().join('|');
      if (have === wanted) {
        return reply.code(200).send({ ok: true, duplicate: true, order: publicOrder(r) });
      }
    }

    const priced = await priceCart(body.items, body.couponCode, customer, body.address.governorate, req.config);
    if (!priced.ok) return reply.code(400).send({ error: priced.error, left: priced.left });
    if (body.couponCode && !priced.couponCode) {
      return reply.code(400).send({ error: 'coupon', reason: priced.couponReason });
    }

    // The chosen method must be available for this exact cart.
    const methods = availablePaymentMethods(priced.lines, priced.total, req.config);
    const chosen = methods.find((m) => m.method === body.paymentMethod);
    if (!chosen?.available) {
      return reply.code(400).send({ error: 'method_unavailable', method: body.paymentMethod, reason: chosen?.reason });
    }

    const order = await Order.create({
      number: await nextOrderNumber(),
      user: req.user?._id ?? null,
      guest: { name: body.customerName, phone },
      items: priced.lines.map((l) => ({ product: l.product._id, name: l.name, image: l.image, price: l.price, qty: l.qty })),
      subtotal: priced.subtotal,
      shippingFee: priced.shippingFee,
      discount: priced.discount,
      total: priced.total,
      coupon: null,
      couponCode: priced.couponCode,
      address: body.address,
      payment: { method: body.paymentMethod, status: body.paymentMethod === 'cod' ? 'cod' : 'awaiting' },
      timeline: [{ status: 'new', by: req.user?.name ?? 'guest', note: 'تم إنشاء الطلب' }],
    });

    if (priced.couponCode) {
      await recordRedemption({
        code: priced.couponCode,
        orderId: String(order._id),
        orderNumber: order.number,
        userId: customer.userId,
        phone,
        addrHash: aHash,
        discount: priced.discount,
      });
    }

    // Initiate payment through the provider interface.
    const provider = getProvider(body.paymentMethod)!;
    const initiation = await provider.initiate(order, req.config);
    order.payment.status = initiation.paymentStatus;
    order.payment.reference = initiation.reference ?? '';
    order.payment.providerRef = initiation.providerRef ?? '';
    order.payment.instructions = initiation.instructions ?? '';
    order.payment.redirectUrl = initiation.redirectUrl ?? '';
    if (initiation.holdWindowMs) order.payExpiresAt = new Date(Date.now() + initiation.holdWindowMs);
    await order.save();

    // Optionally save the address to the signed-in account.
    if (req.user && body.saveAddress) {
      req.user.addresses.push({ ...body.address, label: body.address.addressType ?? 'home', isDefault: req.user.addresses.length === 0 } as never);
      await req.user.save();
    }

    await notifyOrderCreated(order, req.config, (m) => app.log.info(m));
    return reply.code(201).send({ ok: true, order: publicOrder(order) });
  });

  // Guest order tracking: order number + phone.
  app.get('/orders/track/:number', async (req, reply) => {
    const { number } = req.params as { number: string };
    const phone = normalizePhone((req.query as { phone?: string }).phone);
    if (!egyptPhone.test(phone)) return reply.code(400).send({ error: 'invalid_phone' });
    const order = await Order.findOne({ number, 'guest.phone': phone });
    if (!order) return reply.code(404).send({ error: 'not_found' });
    return { order: publicOrder(order) };
  });

  // Signed-in customer: own orders.
  app.get('/account/orders', { preHandler: requireAuth }, async (req) => {
    const orders = await Order.find({ user: req.user!._id }).sort({ placedAt: -1 }).limit(100);
    return { orders: orders.map(publicOrder) };
  });

  app.get('/account/orders/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const order = await Order.findOne({ _id: id, user: req.user!._id });
    if (!order) return reply.code(404).send({ error: 'not_found' });
    return { order: publicOrder(order) };
  });

  // Signed-in customer: saved addresses (home / work / other).
  app.post('/account/addresses', { preHandler: requireAuth }, async (req, reply) => {
    const body = await parseBody(addressSchema.extend({ label: z.enum(['home', 'work', 'other']).default('home') }), req.body, reply);
    if (!body) return;
    const user = req.user!;
    const { label, ...addr } = body;
    if (user.addresses.length === 0) (addr as { isDefault?: boolean }).isDefault = true;
    user.addresses.push({ ...addr, label } as never);
    await user.save();
    return reply.code(201).send({ addresses: user.addresses });
  });

  app.delete('/account/addresses/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const user = req.user!;
    const before = user.addresses.length;
    user.addresses = user.addresses.filter((a) => String((a as { _id: unknown })._id) !== id) as never;
    if (user.addresses.length === before) return reply.code(404).send({ error: 'not_found' });
    await user.save();
    return { addresses: user.addresses };
  });

  // Customer dispute (return / refund / complaint) tied to an order + phone.
  app.post('/disputes', { preHandler: optionalAuth }, async (req, reply) => {
    const body = await parseBody(disputeSchema, req.body, reply);
    if (!body) return;
    const order = await Order.findOne({ number: body.orderNumber, 'guest.phone': normalizePhone(body.phone) });
    if (!order) return reply.code(404).send({ error: 'not_found' });
    const dispute = await Dispute.create({
      order: order._id,
      user: req.user?._id ?? null,
      type: body.type,
      reason: body.reason,
      slaDueAt: new Date(Date.now() + 48 * 3600_000),
    });
    return reply.code(201).send({ id: String(dispute._id), status: dispute.status });
  });
}
