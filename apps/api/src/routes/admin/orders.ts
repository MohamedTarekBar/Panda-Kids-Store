// Admin API: the orders queue and every order action (status, price, address, returns).
import type { Router } from 'express';
import {
  CouponRedemption, InventoryMovement, Order, OrderEvent, OrderItem,
  Product, ProductVariant, VendorSubOrder, nextId, nowUtc,
} from '../../models.js';
import { orderStillFits, settleAff, stockV2, syncStock, sweepHolds, tgNotify } from '../../lib/live.js';
import { area, body, json, query, type Env } from './_shared.js';
import { ORDER_STATUSES, listOrderQueue } from '../../application/OrderQueueService.js';
import { OrderLifecycleService } from '../../application/OrderLifecycleService.js';
import { isOrderState, type OrderState } from '../../domain/orderLifecycle.js';

export { ORDER_STATUSES };

const lifecycle = new OrderLifecycleService();

const RET_WINDOW_DAYS = 14;
const FINAL_ST = ['delivered', 'canceled', 'returned', 'returned_shipment', 'returned_customer'];

async function addEvent(orderId: number, kind: string, value: string, by: string) {
  await OrderEvent.create({ id: await nextId('order_events'), order_id: orderId, kind, value: String(value).slice(0, 500), by, created_at: nowUtc() });
}

export async function ordersAdminRoutes(app: Router, env: Env) {
  // GET /api/admin/orders?status=&phone=&q=&page=
  app.get('/api/admin/orders', async (req, res) => {
    if (!(await area(req, env, 'orders'))) return json(res, { error: 'unauthorized' }, 401);
    await sweepHolds();
    try {
      const origin = `${req.protocol}://${req.headers.host}`;
      return json(res, await listOrderQueue(query(req) as any, origin));
    } catch {
      return json(res, { error: 'db unavailable' }, 503);
    }
  });

  // PATCH /api/admin/orders - status change, payment, prices, address, returns, waybill
  app.patch('/api/admin/orders', async (req, res) => {
    const a = await area(req, env, 'orders');
    if (!a) return json(res, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(res, { error: 'bad json' }, 400);
    const oid = Number(b.id);
    try {
      // vendor sub-order handed to our courier
      if (b.sub_id && b.sub_status === 'picked_up' && !b.status) {
        const s: any = await VendorSubOrder.findOne({ id: Number(b.sub_id) }).lean();
        if (!s) return json(res, { error: 'not found' }, 404);
        if (s.status !== 'ready') return json(res, { error: 'bad state' }, 400);
        await VendorSubOrder.updateOne({ id: s.id }, { $set: { status: 'picked_up', picked_up_at: nowUtc() } });
        await addEvent(s.order_id, 'vendor_pickup', String(b.sub_vendor || ''), a.user);
        return json(res, { ok: true });
      }
      if (!oid) return json(res, { error: 'id required' }, 400);
      const prev: any = await Order.findOne({ id: oid }).lean();
      if (!prev) return json(res, { error: 'not found' }, 404);

      // unanswered confirmation attempt (no status change)
      if (b.confirm_attempt && !b.status) {
        const how = b.confirm_attempt === 'no_answer_wa' ? 'واتساب بدون رد' : 'اتصال بدون رد';
        await addEvent(oid, 'contact', `محاولة تأكيد: ${how}`, a.user);
        return json(res, { ok: true });
      }

      // staff confirm an InstaPay payment after the credit shows in the bank app
      if (b.payment_status === 'paid' && !b.status) {
        if (prev.payment_method !== 'instapay' || prev.payment_status !== 'awaiting') return json(res, { error: 'invalid payment state' }, 400);
        await Order.updateOne({ id: oid }, { $set: { payment_status: 'paid' } });
        await addEvent(oid, 'payment', 'paid', a.user);
        await syncStock(oid, a.user).catch(() => undefined);
        return json(res, { ok: true });
      }

      // correct unit prices; recompute subtotal and total
      if (Array.isArray(b.line_prices) && !b.status) {
        if (FINAL_ST.includes(prev.status)) return json(res, { error: 'order_final' }, 400);
        if (prev.payment_method && prev.payment_method !== 'cod' && prev.payment_status === 'paid') return json(res, { error: 'paid_online' }, 400);
        const lines: any[] = await OrderItem.find({ order_id: oid }).lean();
        const byId = new Map(lines.map((l) => [Number(l.id), l]));
        const log: string[] = [];
        for (const it of b.line_prices) {
          const l: any = byId.get(Number(it && it.line_id));
          if (!l) return json(res, { error: 'bad line' }, 400);
          const np = Number(it.price);
          if (!Number.isFinite(np) || np <= 0 || np > 1000000) return json(res, { error: 'bad price' }, 400);
          if (np !== Number(l.price || 0)) {
            await OrderItem.updateOne({ id: l.id }, { $set: { price: np } });
            log.push(`${String(l.name).slice(0, 40)}: ${l.price > 0 ? l.price : 'عند الطلب'} ← ${np} ج.م`);
            l.price = np;
          }
        }
        if (!log.length) return json(res, { ok: true, changed: 0, total: prev.total, subtotal: prev.subtotal });
        const sub = lines.reduce((t, l) => t + (l.price > 0 ? l.price * l.qty : 0), 0);
        const total = Math.max(0, sub - (prev.discount || 0)) + (prev.shipping_pending ? 0 : prev.shipping_fee || 0);
        await Order.updateOne({ id: oid }, { $set: { subtotal: sub, total } });
        await addEvent(oid, 'note', `تعديل أسعار الطلب: ${log.join(' | ')} | الإجمالي: ${prev.total || 0} ← ${total} ج.م`, a.user);
        return json(res, { ok: true, changed: log.length, total, subtotal: sub });
      }

      // edit delivery details + shipping fee
      if (b.edit === true && !b.status) {
        if (FINAL_ST.includes(prev.status)) return json(res, { error: 'order_final' }, 400);
        const clean = (v: unknown, n: number) =>
          String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
        const upd: Record<string, unknown> = {};
        const log: string[] = [];
        if (b.customer_name !== undefined) {
          const v = clean(b.customer_name, 80);
          if (!v) return json(res, { error: 'bad name' }, 400);
          if (v !== prev.customer_name) { upd.customer_name = v; log.push(`الاسم: ${prev.customer_name} ← ${v}`); }
        }
        if (b.phone !== undefined) {
          const v = String(b.phone).replace(/[\s-]/g, '');
          if (!/^01[0125]\d{8}$/.test(v)) return json(res, { error: 'bad phone' }, 400);
          if (v !== String(prev.phone || '').replace(/[\s-]/g, '')) { upd.phone = v; log.push(`الهاتف: ${prev.phone} ← ${v}`); }
        }
        if (b.governorate !== undefined) {
          const v = clean(b.governorate, 40);
          if (!v) return json(res, { error: 'bad governorate' }, 400);
          if (v !== prev.governorate) { upd.governorate = v; log.push(`المحافظة: ${prev.governorate} ← ${v}`); }
        }
        if (b.address !== undefined) {
          const v = clean(b.address, 300);
          if (!v) return json(res, { error: 'bad address' }, 400);
          if (v !== prev.address) { upd.address = v; log.push(`العنوان: ${prev.address} ← ${v}`); }
        }
        let total = prev.total;
        let fee = prev.shipping_fee;
        if (b.shipping_fee !== undefined && b.shipping_fee !== '') {
          const f = Number(b.shipping_fee);
          if (!Number.isFinite(f) || f < 0 || f > 1000) return json(res, { error: 'bad fee' }, 400);
          if (f !== (prev.shipping_fee || 0) || prev.shipping_pending) {
            if (prev.payment_method && prev.payment_method !== 'cod' && prev.payment_status === 'paid') return json(res, { error: 'paid_online' }, 400);
            fee = f;
            total = Math.max(0, (prev.subtotal || 0) - (prev.discount || 0)) + f;
            upd.shipping_fee = f;
            upd.total = total;
            upd.shipping_pending = 0;
            log.push(`الشحن: ${prev.shipping_pending ? 'غير محدد' : prev.shipping_fee || 0} ← ${f} ج.م، الإجمالي: ${prev.total} ← ${total} ج.م`);
          }
        }
        if (Object.keys(upd).length) await Order.updateOne({ id: oid }, { $set: upd });
        if (log.length) await addEvent(oid, 'note', `تعديل بيانات الطلب: ${log.join(' | ')}`, a.user);
        return json(res, { ok: true, changed: log.length, total, shipping_fee: fee });
      }

      // agree the shipping fee by phone for an order created without a configured rate
      if (b.shipping_fee !== undefined && !b.status) {
        const fee = Number(b.shipping_fee);
        if (!Number.isFinite(fee) || fee < 0 || fee > 1000) return json(res, { error: 'bad fee' }, 400);
        if (!prev.shipping_pending) return json(res, { error: 'not_pending' }, 400);
        const total = Math.max(0, (prev.subtotal || 0) - (prev.discount || 0)) + fee;
        await Order.updateOne({ id: oid }, { $set: { shipping_fee: fee, total, shipping_pending: 0 } });
        await addEvent(oid, 'note', `تم الاتفاق على الشحن هاتفيًا: ${fee} ج.م، الإجمالي النهائي ${total} ج.م`, a.user);
        return json(res, { ok: true, total });
      }

      // waybill / tracking number
      if (b.tracking_number !== undefined && !b.status) {
        const tn = String(b.tracking_number ?? '').trim().slice(0, 60);
        await Order.updateOne({ id: oid }, { $set: { tracking_number: tn || null } });
        await addEvent(oid, 'tracking', tn, a.user);
        return json(res, { ok: true });
      }

      if ((prev.status === 'returned_shipment' || prev.status === 'returned_customer') && b.status !== prev.status) {
        return json(res, { error: 'order_final' }, 400);
      }
      if (!ORDER_STATUSES.includes(b.status)) return json(res, { error: 'bad status' }, 400);

      // ---- reopen a cancelled order (COD only) ----
      let reopenNote: string | null = null;
      if (prev.status === 'canceled' && b.status !== 'canceled') {
        if (!['new', 'confirmed'].includes(b.status)) return json(res, { error: 'reopen_target' }, 400);
        if (prev.payment_method && prev.payment_method !== 'cod') return json(res, { error: 'reopen_online' }, 409);
        const rr = String(b.reopen_reason || '').trim().slice(0, 300);
        if (!rr) return json(res, { error: 'reopen_reason_required' }, 400);
        reopenNote = `إعادة فتح الطلب بعد الإلغاء (إلى ${b.status === 'new' ? 'جديد' : 'تم التأكيد'}): ${rr}`;
      }
      // confirming a COD order reserves stock: refuse when the lines no longer fit
      if (b.status === 'confirmed' && prev.status !== 'confirmed' && (!prev.payment_method || prev.payment_method === 'cod')) {
        if (!(await orderStillFits(oid))) {
          await addEvent(oid, 'stock_short', 'لا يمكن تأكيد الطلب: المخزون المحجوز للطلبات المؤكدة لا يكفي حاليًا', a.user);
          return json(res, { error: 'stock_insufficient' }, 409);
        }
      }

      // ---- returns ----
      const isRetShip = b.status === 'returned_shipment';
      const isRetCust = b.status === 'returned_customer';
      let retInfo: { frac: number; reason: string; refund: number; note: string; retLines: any[]; daysSince: number | null; override: boolean } | null = null;
      if (isRetShip || isRetCust) {
        if (['returned_shipment', 'returned_customer', 'canceled'].includes(prev.status)) return json(res, { error: 'order_final' }, 400);
        const reason = String(b.return_reason || '').trim().slice(0, 300);
        if (!reason) return json(res, { error: 'reason_required' }, 400);
        if (isRetShip && prev.status === 'delivered') return json(res, { error: 'already_delivered' }, 400);
        let daysSince: number | null = null;
        if (isRetCust) {
          if (prev.status !== 'delivered') return json(res, { error: 'not_delivered' }, 400);
          const d: any = await OrderEvent.findOne({ order_id: oid, kind: 'status', value: 'delivered' }).sort({ created_at: -1 }).lean();
          const at = d?.created_at || prev.created_at;
          daysSince = Math.floor((Date.now() - new Date(String(at).replace(' ', 'T') + 'Z').getTime()) / 86400000);
          if (daysSince > RET_WINDOW_DAYS && !(b.override_window === true && a.role === 'owner')) {
            return json(res, { error: 'return_window_expired', days: daysSince, window: RET_WINDOW_DAYS }, 400);
          }
        }
        const lines: any[] = await OrderItem.find({ order_id: oid }).lean();
        const want = Array.isArray(b.restock_lines) ? b.restock_lines.map(Number) : lines.map((l) => l.id);
        const retLines = isRetCust ? lines.filter((l) => want.includes(Number(l.id))) : [];
        const itemsVal = lines.reduce((t, l) => t + (l.qty || 0) * (l.price || 0), 0);
        const refund = b.refund_amount === undefined || b.refund_amount === '' || b.refund_amount === null
          ? (isRetCust ? itemsVal : 0)
          : Math.max(0, Number(b.refund_amount) || 0);
        retInfo = {
          frac: itemsVal > 0 ? retLines.reduce((t, l) => t + (l.qty || 0) * (l.price || 0), 0) / itemsVal : 1,
          reason,
          refund,
          note: String(b.refund_note || '').trim().slice(0, 300),
          retLines,
          daysSince,
          override: b.override_window === true,
        };
      }

      // a COD order is confirmed with the customer before it leaves "new"
      let confirmVia: string | null = null;
      if (['confirmed', 'shipped', 'delivered'].includes(b.status) && prev.status === 'new' && (prev.payment_method || 'cod') === 'cod') {
        if (!['call', 'whatsapp'].includes(b.confirm_via)) return json(res, { error: 'confirmation_required' }, 400);
        confirmVia = b.confirm_via;
      }
      // an online-payment order must be paid before it moves on (owner override is logged)
      let unpaidOverride: string | null = null;
      if (['confirmed', 'shipped', 'delivered'].includes(b.status) && prev.status !== b.status && prev.payment_method && prev.payment_method !== 'cod' && prev.payment_status !== 'paid') {
        const why = String(b.override_reason || '').trim().slice(0, 200);
        if (b.override_unpaid !== true || why.length < 5) return json(res, { error: 'unpaid_online', payment_status: prev.payment_status || 'awaiting' }, 409);
        unpaidOverride = why;
      }
      // the fee must be agreed before shipping or delivery
      if ((b.status === 'shipped' || b.status === 'delivered') && prev.status !== b.status && prev.shipping_pending) {
        return json(res, { error: 'shipping_pending' }, 400);
      }
      // shipping needs a waybill number and every line priced
      if (b.status === 'shipped' && prev.status !== 'shipped') {
        if (!String(prev.tracking_number || '').trim()) return json(res, { error: 'tracking_required' }, 400);
        const unpriced = await OrderItem.countDocuments({ order_id: oid, $or: [{ price: null }, { price: { $lte: 0 } }] });
        if (unpriced > 0) return json(res, { error: 'price_required' }, 400);
      }

      const setDoc: any = { status: b.status };
      if (b.status === 'canceled') { setDoc.cancel_reason = String(b.cancel_reason || '').trim().slice(0, 300) || null; setDoc.canceled_by = 'staff'; setDoc.canceled_at = nowUtc(); }
      await Order.updateOne({ id: oid }, { $set: setDoc });
      await addEvent(oid, 'status', b.status, a.user);
      if (b.status === 'canceled' && prev.status !== 'canceled' && setDoc.cancel_reason) await addEvent(oid, 'cancel', `إلغاء من الفريق: ${setDoc.cancel_reason}`, a.user);
      if (reopenNote) {
        await addEvent(oid, 'note', reopenNote, a.user);
        await CouponRedemption.updateMany({ order_id: oid, status: 'canceled' }, { $set: { status: 'applied' } });
      }
      if (unpaidOverride) {
        await addEvent(oid, 'payment_override', `تجاوز: الطلب غير مدفوع (${prev.payment_status || 'awaiting'}) وتم نقله إلى ${b.status}. السبب: ${unpaidOverride}`.slice(0, 300), a.user);
      }
      if (confirmVia) {
        await addEvent(oid, 'contact', `تم تأكيد الطلب مع العميل (${confirmVia === 'call' ? 'اتصال' : 'واتساب'})`, a.user);
      }
      if (b.status === 'canceled') await CouponRedemption.updateMany({ order_id: oid, status: { $ne: 'canceled' } }, { $set: { status: 'canceled' } });
      if (b.status === 'delivered') await CouponRedemption.updateMany({ order_id: oid, status: 'applied' }, { $set: { status: 'consumed' } });
      await settleAff(oid, b.status, retInfo ? retInfo.frac : undefined);

      if (retInfo) {
        await Order.updateOne({ id: oid }, {
          $set: {
            return_type: isRetShip ? 'shipment' : 'customer',
            return_reason: retInfo.reason,
            returned_at: nowUtc(),
            refund_amount: retInfo.refund,
            refund_note: retInfo.note || null,
            restocked: JSON.stringify(retInfo.retLines.map((l) => l.id)),
          },
        });
        await addEvent(oid, 'return', JSON.stringify({
          type: isRetShip ? 'shipment' : 'customer', reason: retInfo.reason, refund: retInfo.refund,
          days: retInfo.daysSince, override: retInfo.override, restocked: retInfo.retLines.length,
        }), a.user);
        if (isRetShip) await CouponRedemption.updateMany({ order_id: oid, status: { $ne: 'canceled' } }, { $set: { status: 'canceled' } });
        for (const it of retInfo.retLines) {
          if (it.product_id == null) continue;
          if (it.variant_id != null) await ProductVariant.updateOne({ id: it.variant_id, stock: { $ne: null } }, { $inc: { stock: it.qty } });
          else await Product.updateOne({ id: it.product_id, stock: { $ne: null } }, { $inc: { stock: it.qty } });
          await InventoryMovement.create({
            id: await nextId('inventory_movements'), product_id: it.product_id, delta: Math.abs(it.qty), reason: 'customer_return',
            order_id: oid, note: (prev.code || '') + (it.variant_id != null ? ` v#${it.variant_id}` : ''), by: a.user, created_at: nowUtc(),
          }).catch(() => undefined);
        }
      }

      // stock: v2 keeps the shipped/paid rule; legacy moves stock on the delivered transition
      const v2 = await stockV2();
      if (v2 && !isRetCust) await syncStock(oid, a.user).catch(async () => { await tgNotify(`خطأ مخزون طلب #${oid}`); });
      const toDelivered = !v2 && prev.status !== 'delivered' && b.status === 'delivered';
      const fromDelivered = !v2 && prev.status === 'delivered' && b.status !== 'delivered' && !isRetCust;
      if (toDelivered || fromDelivered) {
        const lines: any[] = await OrderItem.find({ order_id: oid }).lean();
        for (const it of lines) {
          if (it.product_id == null) continue;
          const delta = toDelivered ? -Math.abs(it.qty) : Math.abs(it.qty);
          if (it.variant_id != null) {
            if (toDelivered) {
              const v: any = await ProductVariant.findOne({ id: it.variant_id, stock: { $ne: null } }).lean();
              if (v) await ProductVariant.updateOne({ id: it.variant_id }, { $set: { stock: Math.max(Number(v.stock) - it.qty, 0) } });
            } else {
              await ProductVariant.updateOne({ id: it.variant_id, stock: { $ne: null } }, { $inc: { stock: it.qty } });
            }
          } else if (toDelivered) {
            const p: any = await Product.findOne({ id: it.product_id, stock: { $ne: null } }).lean();
            if (p) await Product.updateOne({ id: it.product_id }, { $set: { stock: Math.max(Number(p.stock) - it.qty, 0) } });
          } else {
            await Product.updateOne({ id: it.product_id, stock: { $ne: null } }, { $inc: { stock: it.qty } });
          }
          await InventoryMovement.create({
            id: await nextId('inventory_movements'), product_id: it.product_id, delta,
            reason: toDelivered ? 'delivered' : `reverted_${b.status}`, order_id: oid,
            note: (prev.code || '') + (it.variant_id != null ? ` v#${it.variant_id}` : ''), by: a.user, created_at: nowUtc(),
          }).catch(() => undefined);
          if (toDelivered) {
            const p: any = await Product.findOne({ id: it.product_id }).lean();
            if (p && p.low_stock_threshold != null) {
              const vs: any[] = await ProductVariant.find({ product_id: it.product_id }).select('stock').lean();
              const withStock = vs.filter((v) => v.stock != null);
              const eff = withStock.length ? withStock.reduce((t, v) => t + Number(v.stock), 0) : p.stock == null ? null : Number(p.stock);
              const before = eff == null ? null : eff + Math.abs(it.qty);
              if (eff != null && eff <= p.low_stock_threshold && (before as number) > p.low_stock_threshold) {
                await tgNotify(`📉 تنبيه مخزون: «${p.name}» (${p.code || it.product_id}) وصل ${eff} قطعة — حد التنبيه ${p.low_stock_threshold}.`);
              }
            }
          }
        }
      }
      return json(res, { ok: true });
    } catch {
      return json(res, { error: 'db unavailable' }, 503);
    }
  });

  // POST /api/admin/orders/transition - the checked way to move an order by hand.
  app.post('/api/admin/orders/transition', async (req, res) => {
    const staff = await area(req, env, 'orders');
    if (!staff) return json(res, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(res, { error: 'bad json' }, 400);
    const id = Number(b.id) || 0;
    const to = String(b.state || '');
    if (!id || !isOrderState(to)) return json(res, { error: 'id and state required' }, 400);
    const r = await lifecycle.transition(id, to as OrderState, String(staff.user || 'staff'), {
      reason: b.reason ? String(b.reason).slice(0, 200) : undefined,
      isOwner: staff.role === 'owner',
    });
    return json(res, r.body, r.status);
  });
}
