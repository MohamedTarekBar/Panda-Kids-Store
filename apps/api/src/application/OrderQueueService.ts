// Admin orders queue: read one page of orders with the item, suborder, request,
// affiliate and history detail the console shows. Read only, no writes except
// filling a missing public track token.
import {
  Affiliate, AffOrder, BlockedCustomer, CustRequest, Order, OrderEvent, OrderItem,
  Product, Staff, VendorSubOrder,
} from '../models.js';
import { affEnabled, tokOf } from '../lib/live.js';

export const ORDER_STATUSES = ['new', 'confirmed', 'shipped', 'delivered', 'returned_shipment', 'returned_customer', 'returned', 'canceled'];
const FINAL_ST = ['delivered', 'canceled', 'returned', 'returned_shipment', 'returned_customer'];
const LIMIT = 20;

const strip = (o: any) => {
  const { _id, __v, ...rest } = o;
  return rest;
};

export interface OrderQueueQuery { status?: unknown; phone?: unknown; q?: unknown; page?: unknown }

export async function listOrderQueue(qp: OrderQueueQuery, origin: string) {
  const status = String(qp.status || '');
  const phone = String(qp.phone || '').replace(/[\s-]/g, '').slice(0, 20);
  const q = String(qp.q || '').trim().slice(0, 60);
  const page = Math.max(1, Number(qp.page) || 1);
  const off = (page - 1) * LIMIT;
  const filter: Record<string, unknown> = {};
  if (ORDER_STATUSES.includes(status)) filter.status = status;
  if (phone) filter.phone = phone;
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ code: rx }, { phone: rx }, { customer_name: rx }];
  }
  const rows: any[] = await Order.find(filter).sort({ created_at: -1, id: -1 }).skip(off).limit(LIMIT).lean();
  const total = await Order.countDocuments(filter);

  const ids = rows.map((o) => o.id);
  const codes = rows.map((o) => o.code);
  const items: any[] = ids.length ? await OrderItem.find({ order_id: { $in: ids } }).lean() : [];
  const prods: any[] = items.length ? await Product.find({ id: { $in: items.map((i) => i.product_id) } }).select('id image_url vendor').lean() : [];
  const staffRows: any[] = await Staff.find({}).select('username display_name').lean();
  const prodById = new Map(prods.map((p) => [p.id, p]));
  const displayByUser = new Map(staffRows.map((s) => [String(s.username).toLowerCase(), s.display_name || s.username]));
  const vendorName = (username: string | null | undefined) => (username ? displayByUser.get(String(username).toLowerCase()) || username : null);
  const delivered: any[] = ids.length
    ? await OrderEvent.aggregate([
        { $match: { order_id: { $in: ids }, kind: 'status', value: 'delivered' } },
        { $group: { _id: '$order_id', at: { $max: '$created_at' } } },
      ])
    : [];
  const reqs: any[] = codes.length
    ? await CustRequest.aggregate([
        { $match: { order_code: { $in: codes }, status: { $in: ['open', 'review'] } } },
        { $group: { _id: '$order_code', n: { $sum: 1 } } },
      ])
    : [];
  const subs: any[] = ids.length ? await VendorSubOrder.find({ order_id: { $in: ids } }).lean() : [];
  const blocked: any[] = await BlockedCustomer.find({ active: 1 }).select('phone').lean();
  const blockedSet = new Set(blocked.map((b) => String(b.phone || '').replace(/[\s-]/g, '')));
  const history: any[] = ids.length ? await OrderEvent.find({ order_id: { $in: ids } }).sort({ id: -1 }).lean() : [];
  const history_all = history;
  const affOn = await affEnabled();
  const affOrders: any[] = affOn && ids.length ? await AffOrder.find({ order_id: { $in: ids } }).lean() : [];
  const affById = new Map(affOrders.map((a) => [a.order_id, a]));
  const affs: any[] = affOrders.length ? await Affiliate.find({ id: { $in: affOrders.map((a) => a.affiliate_id) } }).select('id code').lean() : [];
  const codeByAff = new Map(affs.map((a) => [a.id, a.code]));

  const out: any[] = [];
  for (const raw of rows) {
    const o: any = strip(raw);
    o.items = items.filter((i) => i.order_id === o.id).map((i) => {
      const p = prodById.get(i.product_id);
      return {
        line_id: i.id, product_id: i.product_id, code: i.code, name: i.name, size: i.size, color: i.color,
        variant_id: i.variant_id, qty: i.qty, price: i.price,
        image_url: p?.image_url || '', vendor_name: vendorName(p?.vendor),
      };
    });
    o.delivered_at = delivered.find((d) => d._id === o.id)?.at || null;
    o.open_reqs = reqs.find((r) => r._id === o.code)?.n || 0;
    o.blocked = blockedSet.has(String(o.phone || '').replace(/[\s-]/g, ''));
    o.suborders = subs.filter((s) => s.order_id === o.id).map((s) => ({ ...strip(s), vendor_name: vendorName(s.vendor) }));
    if (!o.track_token) {
      o.track_token = await tokOf(o.id);
      await Order.updateOne({ id: o.id, track_token: null }, { $set: { track_token: o.track_token } });
    }
    o.track_url = o.track_token ? `${origin}/track?t=${o.track_token}` : '';
    o.shipping_unset = 0;
    if (o.shipping_pending && FINAL_ST.includes(o.status)) {
      o.shipping_pending = 0;
      o.shipping_unset = 1;
    }
    if (o.status === 'canceled') {
      const evs = history_all.filter((e) => e.order_id === o.id);
      const ce = evs.find((e) => e.kind === 'status' && e.value === 'canceled');
      if (ce) {
        const by = String(ce.by || '');
        o.cancel_by_type = by === 'system' ? 'system' : by.startsWith('customer') ? 'customer' : 'staff';
        o.cancel_by = o.cancel_by_type === 'staff' ? vendorName(by) || by : null;
        o.cancel_at = ce.created_at;
        const note = evs.find((e) => (e.kind === 'cancel' || e.kind === 'note') && e.id > ce.id && String(e.value).startsWith('إلغاء'));
        o.cancel_reason = (note ? String(note.value).replace(/^إلغاء[^:]*:\s*/, '') : o.cancel_reason) || null;
      }
    }
    o.history = history.filter((e) => e.order_id === o.id).slice(0, 5).map(strip).reverse();
    const ao = affById.get(o.id);
    if (ao) {
      o.aff_code = codeByAff.get(ao.affiliate_id) || '';
      o.aff_amount = ao.amount;
      o.aff_status = ao.status;
    }
    out.push(o);
  }
  return { orders: out, total, page, limit: LIMIT };
}
