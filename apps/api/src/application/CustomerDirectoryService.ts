// Admin customer directory: the signed-in social accounts, one customer with
// their addresses and recent orders, or the customer list with counts.
import {
  AddressHistory, BlockedCustomer, Customer, CustomerAddress, Order, SocialUser,
} from '../models.js';

const strip = (o: any) => {
  const { _id, __v, ...rest } = o;
  return rest;
};
const digits = (p: unknown) => String(p ?? '').replace(/[\s-]/g, '');

export interface DirectoryResult { status: number; body: unknown }

export async function customerDirectory(qp: any): Promise<DirectoryResult> {
  if (qp.social) {
    const accounts: any[] = await SocialUser.find({}).sort({ id: -1 }).limit(200).lean();
    const counts = await Order.aggregate([
      { $match: { social_user_id: { $ne: null } } },
      { $group: { _id: '$social_user_id', n: { $sum: 1 } } },
    ]);
    const countBy = new Map(counts.map((c) => [c._id, c.n]));
    const hist: any[] = await AddressHistory.find({}).sort({ id: -1 }).limit(400).lean();
    return {
      status: 200,
      body: {
        accounts: accounts.map((a) => ({
          ...strip(a),
          orders_count: countBy.get(a.id) || 0,
          address_history: hist.filter((h) => h.social_user_id === a.id).slice(0, 30).map(strip),
        })),
      },
    };
  }
  const id = Number(qp.id);
  if (id) {
    const c: any = await Customer.findOne({ id }).lean();
    if (!c) return { status: 404, body: { error: 'not found' } };
    const addresses: any[] = await CustomerAddress.find({ customer_id: id }).sort({ is_default: -1, id: -1 }).lean();
    const orders: any[] = await Order.find({ phone: digits(c.phone) }).sort({ id: -1 }).limit(50).select('code total status created_at').lean();
    return {
      status: 200,
      body: {
        customer: { id: c.id, phone: c.phone, name: c.name, created_at: c.created_at, registered: !!c.password_hash },
        addresses: addresses.map(({ _id, __v, ...a }) => ({
          id: a.id, governorate: a.governorate, address: a.address, address_type: a.address_type, lat: a.lat, lng: a.lng,
          delivery_window: a.delivery_window, is_default: a.is_default, use_count: a.use_count, last_used_at: a.last_used_at,
          landmark: a.landmark, created_at: a.created_at,
        })),
        orders: orders.map(strip),
      },
    };
  }
  const rows: any[] = await Customer.find({}).sort({ id: -1 }).limit(200).lean();
  const blocked: any[] = await BlockedCustomer.find({ active: 1 }).select('phone').lean();
  const blockedSet = new Set(blocked.map((b) => digits(b.phone)));
  const orderCounts = await Order.aggregate([{ $group: { _id: '$phone', n: { $sum: 1 } } }]);
  const countByPhone = new Map(orderCounts.map((o) => [digits(o._id), o.n]));
  const addrCounts = await CustomerAddress.aggregate([{ $group: { _id: '$customer_id', n: { $sum: 1 } } }]);
  const countByCustomer = new Map(addrCounts.map((a) => [a._id, a.n]));
  return {
    status: 200,
    body: {
      customers: rows.map((c) => ({
        id: c.id, phone: c.phone, name: c.name, created_at: c.created_at, registered: !!c.password_hash,
        blocked: blockedSet.has(digits(c.phone)),
        orders_count: countByPhone.get(digits(c.phone)) || 0,
        addresses_count: countByCustomer.get(c.id) || 0,
      })),
    },
  };
}
