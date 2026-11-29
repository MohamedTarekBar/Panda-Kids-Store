// Admin API: customers, their sign-in accounts, reviews, requests, blocks, delivery zones, deletions.
import type { FastifyInstance } from 'fastify';
import {
  AddressHistory, AffOrder, BlockedCustomer, CartLead, CouponRedemption, CustRequest, Customer, CustomerAddress,
  DeliveryZone, InventoryMovement, Order, OrderEvent, OrderItem, Product, ProductVariant, Review, SocialUser,
  VendorSubOrder, nextId, nowUtc,
} from '../../models.js';
import { logActivity, normPhone } from '../../lib/live.js';
import { area, body, json, owner, qid, query, type Env } from './_shared.js';

export const REV_STATUS: Record<string, string> = { pending: 'بانتظار الاعتماد', published: 'منشور', hidden: 'مخفي' };
export const REQ_STATUS: Record<string, string> = { open: 'جديد', review: 'قيد المراجعة', resolved: 'تم الحل', rejected: 'مرفوض' };

const strip = (o: any) => {
  const { _id, __v, ...rest } = o;
  return rest;
};
const digits = (p: unknown) => String(p ?? '').replace(/[\s-]/g, '');

export async function customersAdminRoutes(app: FastifyInstance, env: Env) {
  // ---- customers ----
  app.get('/api/admin/customers', async (req, reply) => {
    if (!(await area(req, env, 'orders'))) return json(reply, { error: 'unauthorized' }, 401);
    const qp = query(req);
    try {
      if (qp.social) {
        const accounts: any[] = await SocialUser.find({}).sort({ id: -1 }).limit(200).lean();
        const counts = await Order.aggregate([
          { $match: { social_user_id: { $ne: null } } },
          { $group: { _id: '$social_user_id', n: { $sum: 1 } } },
        ]);
        const countBy = new Map(counts.map((c) => [c._id, c.n]));
        const hist: any[] = await AddressHistory.find({}).sort({ id: -1 }).limit(400).lean();
        return json(reply, {
          accounts: accounts.map((a) => ({
            ...strip(a),
            orders_count: countBy.get(a.id) || 0,
            address_history: hist.filter((h) => h.social_user_id === a.id).slice(0, 30).map(strip),
          })),
        });
      }
      const id = Number(qp.id);
      if (id) {
        const c: any = await Customer.findOne({ id }).lean();
        if (!c) return json(reply, { error: 'not found' }, 404);
        const addresses: any[] = await CustomerAddress.find({ customer_id: id }).sort({ is_default: -1, id: -1 }).lean();
        const orders: any[] = await Order.find({ phone: digits(c.phone) }).sort({ id: -1 }).limit(50).select('code total status created_at').lean();
        return json(reply, {
          customer: { id: c.id, phone: c.phone, name: c.name, created_at: c.created_at, registered: !!c.password_hash },
          addresses: addresses.map(({ _id, __v, ...a }) => ({
            id: a.id, governorate: a.governorate, address: a.address, address_type: a.address_type, lat: a.lat, lng: a.lng,
            delivery_window: a.delivery_window, is_default: a.is_default, use_count: a.use_count, last_used_at: a.last_used_at,
            landmark: a.landmark, created_at: a.created_at,
          })),
          orders: orders.map(strip),
        });
      }
      const rows: any[] = await Customer.find({}).sort({ id: -1 }).limit(200).lean();
      const blocked: any[] = await BlockedCustomer.find({ active: 1 }).select('phone').lean();
      const blockedSet = new Set(blocked.map((b) => digits(b.phone)));
      const orderCounts = await Order.aggregate([{ $group: { _id: '$phone', n: { $sum: 1 } } }]);
      const countByPhone = new Map(orderCounts.map((o) => [digits(o._id), o.n]));
      const addrCounts = await CustomerAddress.aggregate([{ $group: { _id: '$customer_id', n: { $sum: 1 } } }]);
      const countByCustomer = new Map(addrCounts.map((a) => [a._id, a.n]));
      return json(reply, {
        customers: rows.map((c) => ({
          id: c.id, phone: c.phone, name: c.name, created_at: c.created_at, registered: !!c.password_hash,
          blocked: blockedSet.has(digits(c.phone)),
          orders_count: countByPhone.get(digits(c.phone)) || 0,
          addresses_count: countByCustomer.get(c.id) || 0,
        })),
      });
    } catch {
      return json(reply, { error: 'db unavailable' }, 503);
    }
  });

  // ---- reviews ----
  app.get('/api/admin/reviews', async (req, reply) => {
    if (!(await area(req, env, 'any'))) return json(reply, { error: 'unauthorized' }, 401);
    const qp = query(req);
    if (qp.count) return json(reply, { pending: await Review.countDocuments({ status: 'pending' }) });
    const filter: Record<string, unknown> = qp.status === 'all' ? {} : { status: 'pending' };
    const rows: any[] = await Review.find(filter).sort({ id: -1 }).limit(100).lean();
    return json(reply, { reviews: rows.map(strip), statuses: REV_STATUS });
  });

  app.put('/api/admin/reviews', async (req, reply) => {
    if (!(await area(req, env, 'any'))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    if (!REV_STATUS[String(b.status)]) return json(reply, { error: 'bad_status' }, 400);
    const staff_reply = String(b.staff_reply || '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 600);
    await Review.updateOne({ id: Number(b.id) }, { $set: { status: b.status, staff_reply: staff_reply || null, updated_at: nowUtc() } });
    return json(reply, { ok: true });
  });

  app.delete('/api/admin/reviews', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    await Review.deleteOne({ id: qid(req) });
    return json(reply, { ok: true });
  });

  // ---- customer requests (deletion / dispute) ----
  app.get('/api/admin/requests', async (req, reply) => {
    if (!(await area(req, env, 'any'))) return json(reply, { error: 'unauthorized' }, 401);
    const qp = query(req);
    if (qp.count) return json(reply, { open: await CustRequest.countDocuments({ status: { $in: ['open', 'review'] } }) });
    const filter: Record<string, unknown> = {};
    if (qp.order) filter.order_code = String(qp.order);
    if (qp.user) filter.social_user_id = Number(qp.user);
    if (qp.phone) filter.phone = String(qp.phone);
    if (qp.status === 'open') filter.status = { $in: ['open', 'review'] };
    const rows: any[] = await CustRequest.find(filter).sort({ id: -1 }).limit(100).lean();
    return json(reply, { requests: rows.map(strip), statuses: REQ_STATUS });
  });

  app.put('/api/admin/requests', async (req, reply) => {
    if (!(await area(req, env, 'any'))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    if (!REQ_STATUS[String(b.status)]) return json(reply, { error: 'bad_status' }, 400);
    const staff_reply = String(b.staff_reply || '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 800);
    await CustRequest.updateOne({ id: Number(b.id) }, { $set: { status: b.status, staff_reply: staff_reply || null, updated_at: nowUtc() } });
    return json(reply, { ok: true });
  });

  app.delete('/api/admin/requests', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const id = qid(req);
    if (!id) return json(reply, { error: 'bad_id' }, 400);
    await CustRequest.deleteOne({ id });
    return json(reply, { ok: true });
  });

  // ---- blocks ----
  app.get('/api/admin/blocks', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const rows: any[] = await BlockedCustomer.find({ active: 1 }).sort({ id: -1 }).lean();
    return json(reply, { blocks: rows.map((b) => ({ id: b.id, phone: b.phone, name: b.name, reason: b.reason, created_at: b.created_at, by: b.by, methods: b.methods, social_id: b.social_id, device: b.device })) });
  });

  app.post('/api/admin/blocks', async (req, reply) => {
    const a = await owner(req, env);
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    // block only the devices this customer ordered from, not their phone
    if (b.devices_of) {
      const ph = normPhone(b.devices_of);
      const devices: string[] = await Order.distinct('device_id', { phone: ph, device_id: { $ne: null } });
      let n = 0;
      for (const d of devices) {
        const ex = await BlockedCustomer.findOne({ active: 1, device: d, methods: null }).lean();
        if (ex) continue;
        await BlockedCustomer.create({
          id: await nextId('blocked_customers'), phone: null, name: String(b.name || '').slice(0, 100), devices: '[]',
          reason: String(b.reason || '').slice(0, 200), by: a.user, device: d, active: 1, created_at: nowUtc(),
        });
        n++;
      }
      return json(reply, { ok: true, devices: n, found: devices.length }, 201);
    }
    const phone = normPhone(b.phone || '');
    const socId = Number(b.social_id) || null;
    const device = String(b.device_id || '').trim().slice(0, 60) || null;
    const methods = (Array.isArray(b.methods) ? b.methods : []).filter((m: string) => ['cod', 'xpay'].includes(m));
    if (!/^01\d{9}$/.test(phone) && !socId && !device) return json(reply, { error: 'bad phone' }, 400);
    const mj = methods.length ? JSON.stringify(methods) : null;
    const ex = await BlockedCustomer.findOne({
      active: 1, phone: /^01\d{9}$/.test(phone) ? phone : null,
      social_id: socId ?? null, device: device ?? null, methods: mj,
    }).lean();
    if (ex) return json(reply, { ok: true, id: (ex as any).id, already: true });
    let devices: string[] = [];
    if (/^01\d{9}$/.test(phone) && !methods.length) {
      devices = (await Order.distinct('device_id', { phone, device_id: { $ne: null } })).slice(0, 10);
    }
    let name = String(b.name || '').trim().slice(0, 100);
    if (!name && /^01\d{9}$/.test(phone)) {
      const c: any = await Customer.findOne({ phone }).lean();
      name = c?.name || '';
    }
    await BlockedCustomer.create({
      id: await nextId('blocked_customers'), phone: /^01\d{9}$/.test(phone) ? phone : null, name,
      devices: JSON.stringify(devices), reason: String(b.reason || '').trim().slice(0, 200), by: a.user,
      methods: mj, social_id: socId, device, active: 1, created_at: nowUtc(),
    });
    return json(reply, { ok: true, devices: devices.length }, 201);
  });

  app.delete('/api/admin/blocks', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    await BlockedCustomer.updateOne({ id: qid(req) }, { $set: { active: 0 } });
    return json(reply, { ok: true });
  });

  // ---- delivery zones ----
  app.get('/api/admin/zones', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const rows: any[] = await DeliveryZone.find({}).sort({ id: -1 }).lean();
    return json(reply, { zones: rows.map(strip) });
  });

  app.post('/api/admin/zones', async (req, reply) => {
    const a = await owner(req, env);
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const name = String(b.name || '').trim().slice(0, 80);
    const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
    const lat = num(b.lat);
    const lng = num(b.lng);
    const r = num(b.radius_km);
    const keywords = String(b.keywords || '').trim().slice(0, 400);
    const circle = lat != null && lng != null && (r as number) > 0 && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (r as number) <= 200;
    if (!name || (!circle && !keywords)) return json(reply, { error: 'need name and (center+radius or keywords)' }, 400);
    await DeliveryZone.create({
      id: await nextId('delivery_zones'), name, kind: circle ? 'circle' : 'text',
      lat: circle ? lat : null, lng: circle ? lng : null, radius_km: circle ? r : null,
      keywords, action: b.action === 'flag' ? 'flag' : 'block', active: 1, by: a.user, created_at: nowUtc(),
    });
    return json(reply, { ok: true }, 201);
  });

  app.patch('/api/admin/zones', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const id = Number(b.id);
    const sets: Record<string, unknown> = {};
    if (b.active !== undefined) sets.active = b.active ? 1 : 0;
    if (b.action) sets.action = b.action === 'flag' ? 'flag' : 'block';
    if (Object.keys(sets).length) await DeliveryZone.updateOne({ id }, { $set: sets });
    return json(reply, { ok: true });
  });

  app.delete('/api/admin/zones', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    await DeliveryZone.deleteOne({ id: qid(req) });
    return json(reply, { ok: true });
  });

  // ---- customer delete (anonymise order history, keep the numbers) ----
  app.post('/api/admin/customer-delete', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    if (b.confirm !== true) return json(reply, { error: 'confirm_required' }, 400);
    const c: any = await Customer.findOne({ id: Number(b.customer_id) }).lean();
    if (!c) return json(reply, { error: 'not_found' }, 404);
    const open = await Order.countDocuments({ customer_id: c.id, status: { $in: ['new', 'confirmed', 'shipped'] } });
    if (open > 0 && b.force !== true) return json(reply, { error: 'open_orders', count: open }, 409);
    const socials: number[] = await Order.distinct('social_user_id', { customer_id: c.id, social_user_id: { $ne: null } });
    await Order.updateMany(
      { customer_id: c.id },
      { $set: { customer_name: 'عميل محذوف', address: 'محذوف', notes: null, customer_email: null, device_id: null, lat: null, lng: null, customer_id: null, social_user_id: null } },
    );
    await CustomerAddress.deleteMany({ customer_id: c.id });
    await CartLead.deleteMany({ phone: c.phone });
    if (socials.length) await SocialUser.deleteMany({ id: { $in: socials } });
    await Customer.deleteOne({ id: c.id });
    return json(reply, { ok: true });
  });

  // ---- bulk remove: products (delete vs archive) and customers (full cascade) ----
  app.post('/api/admin/remove', async (req, reply) => {
    const a = await owner(req, env);
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const kind = b.kind === 'customers' ? 'customers' : b.kind === 'products' ? 'products' : '';
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0))].slice(0, 500);
    if (!kind || !ids.length) return json(reply, { error: 'bad request' }, 400);
    const dry = !!b.dry;
    try {
      if (kind === 'products') {
        const prods: any[] = await Product.find({ id: { $in: ids } }).select('id name code').lean();
        const orderCounts = await OrderItem.aggregate([{ $match: { product_id: { $in: ids } } }, { $group: { _id: '$product_id', n: { $sum: 1 } } }]);
        const countBy = new Map(orderCounts.map((c) => [c._id, c.n]));
        const plan = prods.map((p) => ({ id: p.id, name: p.name, code: p.code || '', orders: countBy.get(p.id) || 0, action: (countBy.get(p.id) || 0) > 0 ? 'archive' : 'delete' }));
        if (dry) return json(reply, { ok: true, dry: true, plan });
        const delIds = plan.filter((p) => p.action === 'delete').map((p) => p.id);
        const arcIds = plan.filter((p) => p.action !== 'delete').map((p) => p.id);
        if (delIds.length) {
          await ProductVariant.deleteMany({ product_id: { $in: delIds } });
          await Product.deleteMany({ id: { $in: delIds } });
        }
        if (arcIds.length) await Product.updateMany({ id: { $in: arcIds } }, { $set: { active: 0, status: 'archived' } });
        const label = (p: any) => (p.code ? `${p.code} ` : '') + p.name;
        if (plan.length <= 10) {
          for (const p of plan) {
            await logActivity(a.user, a.role, 'product', p.action === 'delete' ? 'deleted' : 'archived', p.code || `#${p.id}`,
              p.action === 'delete' ? `حذف نهائي للمنتج ${label(p)}` : `أرشفة المنتج ${label(p)} (له ${p.orders} بند طلب سابق)`);
          }
        } else {
          await logActivity(a.user, a.role, 'product', 'deleted', 'bulk',
            `حذف جماعي: ${delIds.length} منتج اتحذف نهائيًا، ${arcIds.length} اتأرشف (${plan.slice(0, 5).map(label).join('، ')} ...)`);
        }
        return json(reply, { ok: true, deleted: delIds.length, archived: arcIds.length });
      }

      // customers: full cascade (orders, items, events, sub-orders, redemptions, movements), restock delivered orders
      const plan: any[] = [];
      const work: { c: any; orders: any[] }[] = [];
      for (const id of ids) {
        const c: any = await Customer.findOne({ id }).lean();
        if (!c) continue;
        const orders: any[] = await Order.find({ $or: [{ customer_id: id }, { phone: digits(c.phone) }] }).select('id code status').lean();
        const addresses = await CustomerAddress.countDocuments({ customer_id: id });
        const carts = await CartLead.countDocuments({ phone: c.phone });
        plan.push({
          id, name: c.name || '', phone: c.phone, orders: orders.length,
          open_orders: orders.filter((o) => ['new', 'confirmed', 'shipped'].includes(o.status)).length,
          delivered_orders: orders.filter((o) => o.status === 'delivered').length, locked_orders: 0,
          items: await OrderItem.countDocuments({ order_id: { $in: orders.map((o) => o.id) } }),
          events: await OrderEvent.countDocuments({ order_id: { $in: orders.map((o) => o.id) } }),
          other: 0, addresses, carts, blocked_skip: false,
        });
        work.push({ c, orders });
      }
      if (dry) return json(reply, { ok: true, dry: true, plan });
      let deleted = 0;
      let ordersGone = 0;
      const tot = { orders: 0, items: 0, events: 0, other: 0, addresses: 0, restocked_units: 0 };
      for (const { c, orders } of work) {
        const orderIds = orders.map((o) => o.id);
        let restocked = 0;
        for (const o of orders) {
          if (o.status !== 'delivered') continue;
          const lines: any[] = await OrderItem.find({ order_id: o.id }).lean();
          for (const it of lines) {
            if (it.product_id == null) continue;
            if (it.variant_id != null) await ProductVariant.updateOne({ id: it.variant_id, stock: { $ne: null } }, { $inc: { stock: it.qty } });
            else await Product.updateOne({ id: it.product_id, stock: { $ne: null } }, { $inc: { stock: it.qty } });
            restocked += it.qty;
          }
        }
        const items = await OrderItem.countDocuments({ order_id: { $in: orderIds } });
        const events = await OrderEvent.countDocuments({ order_id: { $in: orderIds } });
        await OrderItem.deleteMany({ order_id: { $in: orderIds } });
        await OrderEvent.deleteMany({ order_id: { $in: orderIds } });
        await VendorSubOrder.deleteMany({ order_id: { $in: orderIds } });
        await CouponRedemption.deleteMany({ order_id: { $in: orderIds } });
        await InventoryMovement.deleteMany({ order_id: { $in: orderIds } });
        await AffOrder.deleteMany({ order_id: { $in: orderIds } });
        await Order.deleteMany({ id: { $in: orderIds } });
        await CustomerAddress.deleteMany({ customer_id: c.id });
        await CartLead.deleteMany({ phone: c.phone });
        await Customer.deleteOne({ id: c.id });
        deleted++;
        ordersGone += orderIds.length;
        tot.orders += orderIds.length;
        tot.items += items;
        tot.events += events;
        tot.restocked_units += restocked;
        const ad = plan.find((x) => x.id === c.id);
        tot.addresses += ad ? ad.addresses : 0;
        await logActivity(a.user, a.role, 'customer', 'deleted', c.phone,
          `حذف العميل ${c.name || 'بدون اسم'} (${c.phone}) مع ${orderIds.length} طلب و${items} بند و${ad ? ad.addresses : 0} عنوان وكل البيانات المرتبطة${restocked ? ` (رجع ${restocked} قطعة للمخزون)` : ''}`);
      }
      return json(reply, { ok: true, deleted, orders_deleted: ordersGone, totals: tot, skipped: [] });
    } catch {
      return json(reply, { error: 'db unavailable' }, 503);
    }
  });
}
