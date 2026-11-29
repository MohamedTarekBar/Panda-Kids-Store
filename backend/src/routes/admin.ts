import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { Order, ORDER_STATUSES, FINAL_STATUSES, type OrderStatus } from '../models/Order.js';
import { User, USER_ROLES } from '../models/User.js';
import { Product } from '../models/Product.js';
import { Category } from '../models/Category.js';
import { Coupon, COUPON_AUDIENCES } from '../models/Coupon.js';
import { Review } from '../models/Review.js';
import { Dispute, DISPUTE_STATUSES } from '../models/Dispute.js';
import { StockAudit } from '../models/StockAudit.js';
import { ShippingZone } from '../models/ShippingZone.js';
import { CouponRedemption } from '../models/CouponRedemption.js';
import { requireRole } from '../plugins/auth.js';
import { parseBody, egyptPhone } from '../lib/http.js';
import { syncStock } from '../services/stock.js';
import { sweepHolds } from '../services/holds.js';
import { releaseRedemption } from '../services/coupons.js';
import { importProductsFromExcel } from '../services/import.js';

const staff = requireRole('support', 'admin', 'owner');
const manager = requireRole('admin', 'owner');

const statusSchema = z.object({ status: z.enum(ORDER_STATUSES) });
const contactSchema = z.object({ channel: z.enum(['call', 'whatsapp']), note: z.string().trim().max(500).default('') });

const productSchema = z.object({
  name: z.string().trim().min(2).max(200),
  slug: z.string().trim().min(2).max(200).optional(),
  sku: z.string().trim().max(60).default(''),
  description: z.string().max(5000).default(''),
  price: z.number().min(0),
  oldPrice: z.number().min(0).nullable().default(null),
  images: z.array(z.string()).max(10).default([]),
  category: z.string().nullable().default(null),
  stock: z.number().int().min(0).default(0),
  source: z.string().max(200).default(''),
  active: z.boolean().default(true),
  allowedPaymentMethods: z.array(z.enum(['cod', 'card', 'fawry', 'valu'])).default([]),
});

const couponSchema = z.object({
  code: z.string().trim().min(2).max(40),
  kind: z.enum(['percent', 'fixed']),
  value: z.number().min(0),
  maxDiscount: z.number().min(0).nullable().default(null),
  minOrder: z.number().min(0).default(0),
  audience: z.enum(COUPON_AUDIENCES).default('all'),
  perCustomer: z.number().int().min(0).default(1),
  maxUses: z.number().int().min(0).nullable().default(null),
  expiresAt: z.string().nullable().default(null),
  active: z.boolean().default(true),
});

const staffSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().regex(egyptPhone),
  password: z.string().min(8).max(100),
  role: z.enum(['support', 'admin']),
});

function slugify(text: string): string {
  return text.trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/[^\p{Letter}\p{Number}-]/gu, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

export function adminRoutes(app: FastifyInstance) {
  // ---------- dashboard ----------
  app.get('/admin/dashboard', { preHandler: staff }, async () => {
    const [byStatus, todayOrders, openDisputes, pendingReviews, stockIssues] = await Promise.all([
      Order.aggregate([{ $group: { _id: '$status', n: { $sum: 1 }, total: { $sum: '$total' } } }]),
      Order.find({ placedAt: { $gte: new Date(Date.now() - 24 * 3600_000) } }).countDocuments(),
      Dispute.countDocuments({ status: { $in: ['open', 'in_progress'] } }),
      Review.countDocuments({ approved: false }),
      Order.countDocuments({ stockIssue: true }),
    ]);
    return { byStatus, todayOrders, openDisputes, pendingReviews, stockIssues };
  });

  // ---------- orders ----------
  app.get('/admin/orders', { preHandler: staff }, async (req) => {
    await sweepHolds();
    const q = req.query as { status?: string; page?: string };
    const filter: Record<string, unknown> = {};
    if (q.status && (ORDER_STATUSES as readonly string[]).includes(q.status)) filter.status = q.status;
    const page = Math.max(1, Number(q.page) || 1);
    const [orders, total] = await Promise.all([
      Order.find(filter).sort({ placedAt: -1 }).skip((page - 1) * 30).limit(30).lean(),
      Order.countDocuments(filter),
    ]);
    return { orders, total, page, pages: Math.ceil(total / 30) };
  });

  // Order 360: everything about one order in one place.
  app.get('/admin/orders/:id', { preHandler: staff }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const order = await Order.findById(id).populate('user', 'name phone email').lean();
    if (!order) return reply.code(404).send({ error: 'not_found' });
    const [disputes, redemptions, stockMovements] = await Promise.all([
      Dispute.find({ order: order._id }).lean(),
      CouponRedemption.find({ order: order._id }).lean(),
      StockAudit.find({ order: order._id }).sort({ createdAt: -1 }).lean(),
    ]);
    return { order, disputes, redemptions, stockMovements };
  });

  // Status change. Rules: final states are immutable; a COD order cannot ship
  // before a call/WhatsApp contact with the customer is logged; every change
  // goes through the single stock authority.
  app.patch('/admin/orders/:id/status', { preHandler: staff }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = await parseBody(statusSchema, req.body, reply);
    if (!body) return;
    const order = await Order.findById(id);
    if (!order) return reply.code(404).send({ error: 'not_found' });
    if (FINAL_STATUSES.includes(order.status)) return reply.code(400).send({ error: 'order_final' });
    if (body.status === 'shipped' && order.payment.method === 'cod' && order.contactLog.length === 0) {
      return reply.code(400).send({ error: 'contact_required' });
    }
    order.status = body.status as OrderStatus;
    order.timeline.push({ status: body.status, by: req.user!.name });
    await order.save();
    if (body.status === 'canceled') await releaseRedemption(String(order._id));
    const stock = await syncStock(String(order._id), req.user!.name);
    return { ok: true, order, stock };
  });

  app.post('/admin/orders/:id/contact-log', { preHandler: staff }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = await parseBody(contactSchema, req.body, reply);
    if (!body) return;
    const order = await Order.findByIdAndUpdate(
      id,
      { $push: { contactLog: { channel: body.channel, by: req.user!.name, note: body.note } } },
      { new: true },
    );
    if (!order) return reply.code(404).send({ error: 'not_found' });
    return { ok: true, contactLog: order.contactLog };
  });

  // Manual payment confirmation for online orders (e.g. verified off-band).
  app.post('/admin/orders/:id/mark-paid', { preHandler: manager }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const order = await Order.findById(id);
    if (!order) return reply.code(404).send({ error: 'not_found' });
    if (order.payment.method === 'cod') return reply.code(400).send({ error: 'cod_order' });
    if (order.payment.status === 'paid') return { ok: true, already: true };
    order.payment.status = 'paid';
    order.timeline.push({ status: 'paid', by: req.user!.name, note: 'تأكيد يدوي' });
    await order.save();
    const stock = await syncStock(String(order._id), req.user!.name);
    return { ok: true, stock };
  });

  // Retry a flagged (oversell) deduction after restocking.
  app.post('/admin/orders/:id/retry-stock', { preHandler: manager }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const order = await Order.findById(id);
    if (!order) return reply.code(404).send({ error: 'not_found' });
    if (order.stockDeducted) return { ok: true, already: true };
    const stock = await syncStock(String(order._id), req.user!.name);
    const fresh = await Order.findById(id).lean();
    return { ok: true, stock, stockIssue: fresh?.stockIssue ?? false };
  });

  // ---------- customers ----------
  app.get('/admin/customers', { preHandler: staff }, async () => {
    const customers = await User.find({ role: 'customer' }).sort({ createdAt: -1 }).limit(100).lean();
    const counts = await Order.aggregate([{ $group: { _id: '$guest.phone', n: { $sum: 1 }, total: { $sum: '$total' } } }]);
    const byPhone = new Map(counts.map((c) => [c._id, c]));
    return {
      customers: customers.map((c) => ({
        id: String(c._id), name: c.name, phone: c.phone, email: c.email, createdAt: c.createdAt,
        orders: byPhone.get(c.phone)?.n ?? 0, spent: byPhone.get(c.phone)?.total ?? 0,
      })),
    };
  });

  // Customer 360.
  app.get('/admin/customers/:id', { preHandler: staff }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const customer = await User.findById(id).lean();
    if (!customer) return reply.code(404).send({ error: 'not_found' });
    const orders = await Order.find({ $or: [{ user: customer._id }, { 'guest.phone': customer.phone }] }).sort({ placedAt: -1 }).lean();
    const orderIds = orders.map((o) => o._id);
    const disputes = await Dispute.find({ order: { $in: orderIds } }).lean();
    return { customer, orders, disputes };
  });

  // ---------- products / categories ----------
  app.get('/admin/products', { preHandler: staff }, async () => {
    const products = await Product.find().populate('category', 'name slug').sort({ createdAt: -1 }).limit(500).lean();
    return { products };
  });

  app.post('/admin/products', { preHandler: manager }, async (req, reply) => {
    const body = await parseBody(productSchema, req.body, reply);
    if (!body) return;
    const slug = body.slug || slugify(body.name) || `product-${Date.now()}`;
    if (await Product.exists({ slug })) return reply.code(409).send({ error: 'slug_taken' });
    const product = await Product.create({ ...body, slug });
    return reply.code(201).send({ product });
  });

  app.put('/admin/products/:id', { preHandler: manager }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = await parseBody(productSchema.partial(), req.body, reply);
    if (!body) return;
    const product = await Product.findByIdAndUpdate(id, { $set: body }, { new: true });
    if (!product) return reply.code(404).send({ error: 'not_found' });
    return { product };
  });

  app.delete('/admin/products/:id', { preHandler: manager }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const product = await Product.findByIdAndUpdate(id, { $set: { active: false } }, { new: true });
    if (!product) return reply.code(404).send({ error: 'not_found' });
    return { ok: true };
  });

  app.post('/admin/categories', { preHandler: manager }, async (req, reply) => {
    const body = await parseBody(z.object({ name: z.string().trim().min(2).max(100), icon: z.string().default(''), order: z.number().int().default(0) }), req.body, reply);
    if (!body) return;
    const slug = slugify(body.name) || `category-${Date.now()}`;
    if (await Category.exists({ slug })) return reply.code(409).send({ error: 'slug_taken' });
    const category = await Category.create({ ...body, slug });
    return reply.code(201).send({ category });
  });

  // Excel product import (multipart, field name: file).
  app.post('/admin/products/import', { preHandler: manager }, async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.code(400).send({ error: 'file_required' });
    const buffer = await file.toBuffer();
    const result = await importProductsFromExcel(buffer);
    return result;
  });

  // ---------- coupons ----------
  app.get('/admin/coupons', { preHandler: staff }, async () => {
    const coupons = await Coupon.find().sort({ createdAt: -1 }).lean();
    return { coupons };
  });

  app.post('/admin/coupons', { preHandler: manager }, async (req, reply) => {
    const body = await parseBody(couponSchema, req.body, reply);
    if (!body) return;
    const code = body.code.toUpperCase();
    if (await Coupon.exists({ code })) return reply.code(409).send({ error: 'code_taken' });
    const coupon = await Coupon.create({ ...body, code, expiresAt: body.expiresAt ? new Date(body.expiresAt) : null });
    return reply.code(201).send({ coupon });
  });

  app.put('/admin/coupons/:id', { preHandler: manager }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = await parseBody(couponSchema.partial(), req.body, reply);
    if (!body) return;
    const coupon = await Coupon.findByIdAndUpdate(
      id,
      { $set: { ...body, ...(body.code ? { code: body.code.toUpperCase() } : {}), ...(body.expiresAt ? { expiresAt: new Date(body.expiresAt) } : {}) } },
      { new: true },
    );
    if (!coupon) return reply.code(404).send({ error: 'not_found' });
    return { coupon };
  });

  // ---------- reviews ----------
  app.get('/admin/reviews', { preHandler: staff }, async (req) => {
    const q = req.query as { approved?: string };
    const filter = q.approved === undefined ? {} : { approved: q.approved === 'true' };
    const reviews = await Review.find(filter).populate('product', 'name slug').sort({ createdAt: -1 }).limit(100).lean();
    return { reviews };
  });

  app.post('/admin/reviews/:id/approve', { preHandler: staff }, async (req, reply) => {
    const review = await Review.findByIdAndUpdate((req.params as { id: string }).id, { $set: { approved: true } }, { new: true });
    if (!review) return reply.code(404).send({ error: 'not_found' });
    return { ok: true };
  });

  app.delete('/admin/reviews/:id', { preHandler: staff }, async (req, reply) => {
    const review = await Review.findByIdAndDelete((req.params as { id: string }).id);
    if (!review) return reply.code(404).send({ error: 'not_found' });
    return { ok: true };
  });

  // ---------- disputes ----------
  app.get('/admin/disputes', { preHandler: staff }, async () => {
    const disputes = await Dispute.find().populate('order', 'number status total').sort({ createdAt: -1 }).limit(100).lean();
    return { disputes };
  });

  app.patch('/admin/disputes/:id', { preHandler: staff }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = await parseBody(
      z.object({ status: z.enum(DISPUTE_STATUSES).optional(), note: z.string().trim().max(500).optional() }),
      req.body,
      reply,
    );
    if (!body) return;
    const dispute = await Dispute.findById(id);
    if (!dispute) return reply.code(404).send({ error: 'not_found' });
    if (body.status) dispute.status = body.status;
    if (body.note) dispute.notes.push({ by: req.user!.name, text: body.note });
    await dispute.save();
    return { dispute };
  });

  // ---------- staff (owner only) ----------
  app.get('/admin/staff', { preHandler: requireRole('owner') }, async () => {
    const members = await User.find({ role: { $in: ['support', 'admin', 'owner'] } }).select('name phone role disabled createdAt').lean();
    return { staff: members };
  });

  app.post('/admin/staff', { preHandler: requireRole('owner') }, async (req, reply) => {
    const body = await parseBody(staffSchema, req.body, reply);
    if (!body) return;
    if (await User.exists({ phone: body.phone })) return reply.code(409).send({ error: 'phone_taken' });
    const member = await User.create({
      name: body.name,
      phone: body.phone,
      passwordHash: await bcrypt.hash(body.password, 10),
      role: body.role,
    });
    return reply.code(201).send({ id: String(member._id), role: member.role });
  });

  app.patch('/admin/staff/:id', { preHandler: requireRole('owner') }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = await parseBody(z.object({ disabled: z.boolean().optional(), role: z.enum(USER_ROLES).optional() }), req.body, reply);
    if (!body) return;
    const member = await User.findByIdAndUpdate(id, { $set: body }, { new: true }).select('name phone role disabled');
    if (!member) return reply.code(404).send({ error: 'not_found' });
    return { staff: member };
  });

  // ---------- shipping zones ----------
  app.get('/admin/shipping-zones', { preHandler: staff }, async () => {
    return { zones: await ShippingZone.find().sort({ governorate: 1 }).lean() };
  });

  app.post('/admin/shipping-zones', { preHandler: manager }, async (req, reply) => {
    const body = await parseBody(
      z.object({ governorate: z.string().trim().min(2).max(60), fee: z.number().min(0), active: z.boolean().default(true) }),
      req.body,
      reply,
    );
    if (!body) return;
    const zone = await ShippingZone.findOneAndUpdate(
      { governorate: body.governorate },
      { $set: { fee: body.fee, active: body.active } },
      { upsert: true, new: true },
    );
    return reply.code(201).send({ zone });
  });

  // ---------- stock audit ----------
  app.get('/admin/stock-audit', { preHandler: staff }, async (req) => {
    const q = req.query as { productId?: string };
    const filter = q.productId ? { product: q.productId } : {};
    const movements = await StockAudit.find(filter).populate('product', 'name sku').populate('order', 'number').sort({ createdAt: -1 }).limit(100).lean();
    return { movements };
  });
}
