// All Mongoose models for the Panda Kids Store port.
// The original runs on Cloudflare D1 (SQLite) with integer autoincrement ids that are part of the
// public API (product ids in URLs, /api/img/<id>, order numbers in the admin). We keep the same
// numeric ids on an `id` field fed by a counters collection; Mongo _id stays internal.
import mongoose, { Schema } from 'mongoose';

const numId = { type: Number, unique: true, index: true } as const;

export const Counter = mongoose.model('Counter', new Schema({
  key: { type: String, unique: true }, seq: { type: Number, default: 0 },
}, { collection: 'counters' }));

export async function nextId(key: string): Promise<number> {
  const r = await Counter.findOneAndUpdate({ key }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  return r.seq;
}
// reserve a specific id (used by seed so the live catalog keeps its real ids)
export async function seedId(key: string, atLeast: number): Promise<void> {
  await Counter.updateOne({ key }, { $max: { seq: atLeast } }, { upsert: true });
}

const loose = Schema.Types.Mixed;

export const Product = mongoose.model('Product', new Schema({
  id: numId,
  code: String, sku: String, slug: String, name: { type: String, required: true }, name_en: String,
  category: String, subcategory: String,
  description: { type: String, default: '' }, desc_en: String, short_description: String,
  price: { type: Number, default: null }, old_price: { type: Number, default: null },
  cost_price: { type: Number, default: null },
  sizes: { type: String, default: '[]' }, // JSON array string, as the live API returns
  image_url: { type: String, default: '' }, images: loose, color_images: loose, cutout_image: String,
  stock: { type: Number, default: null },
  brand: String, gender: String, collection: String, tags: { type: String, default: '' },
  material: String, fabric_type: String, gsm: Number, fit_type: String, style: String,
  sleeve_type: String, neckline: String, length: String, pattern: String, season: String, occasion: String,
  closure_type: String, stretchability: String, transparency: String, care_instructions: String,
  origin: String, currency: String, weight: Number, size_guide: String,
  is_featured: Number, is_best_seller: Number, is_new_arrival: Number,
  published_at: String, updated_at: String, seo_title: String, seo_description: String,
  active: { type: Number, default: 1 }, status: { type: String, default: 'live' },
  sort: { type: Number, default: 0 },
  vendor: { type: String, default: null },
  low_stock_threshold: { type: Number, default: null },
  created_at: String,
}, { collection: 'products', strict: false, suppressReservedKeysWarning: true } as any));

export const ProductVariant = mongoose.model('ProductVariant', new Schema({
  id: numId, product_id: Number, color: String, color_hex: String, size: String, sku: String,
  price_override: { type: Number, default: null }, stock: { type: Number, default: null },
  image_url: String, active: { type: Number, default: 1 },
}, { collection: 'product_variants', strict: false }));

export const Category = mongoose.model('Category', new Schema({
  id: numId, name: String, parent_id: { type: Number, default: null }, sort: { type: Number, default: 0 },
  icon: { type: String, default: '' }, active: { type: Number, default: 1 },
}, { collection: 'categories', strict: false }));

export const Setting = mongoose.model('Setting', new Schema({
  key: { type: String, unique: true }, value: String,
}, { collection: 'settings', strict: false }));

export async function settingGet(key: string): Promise<string | null> {
  const r = await Setting.findOne({ key }).lean();
  return r ? (r as any).value ?? null : null;
}
export async function settingSet(key: string, value: string): Promise<void> {
  await Setting.updateOne({ key }, { $set: { value } }, { upsert: true });
}

export const Shipping = mongoose.model('Shipping', new Schema({
  id: numId, governorate: { type: String, unique: true }, fee: { type: Number, default: 0 }, active: { type: Number, default: 1 },
}, { collection: 'shipping', strict: false }));

export const Banner = mongoose.model('Banner', new Schema({
  id: numId, image: String, image_mobile: String, headline: String, sub: String,
  btn_text: String, btn_link: String, start_at: String, end_at: String,
  sort: { type: Number, default: 0 }, active: { type: Number, default: 1 },
}, { collection: 'banners', strict: false }));

export const Customer = mongoose.model('Customer', new Schema({
  id: numId, phone: { type: String, unique: true }, name: String, created_at: String,
}, { collection: 'customers', strict: false }));

export const CustomerAddress = mongoose.model('CustomerAddress', new Schema({
  id: numId, customer_id: Number, governorate: String, address: String, address_type: String,
  lat: Number, lng: Number, delivery_window: String, landmark: String,
  is_default: { type: Number, default: 0 }, addr_hash: String,
  use_count: { type: Number, default: 1 }, last_used_at: String, created_at: String,
}, { collection: 'customer_addresses', strict: false }));

export const Order = mongoose.model('Order', new Schema({
  id: numId, code: { type: String, unique: true },
  customer_name: String, phone: String, governorate: String, address: String, notes: String,
  subtotal: Number, shipping_fee: Number, discount: { type: Number, default: 0 }, coupon: String,
  total: Number, status: { type: String, default: 'new' },
  lat: Number, lng: Number, address_type: String, delivery_window: String,
  recipient_name: String, alt_phone: String, delivery_note: String,
  customer_id: Number, address_id: Number,
  payment_method: { type: String, default: null }, payment_status: { type: String, default: null },
  device_id: String, flag: String, track_token: String,
  social_user_id: Number, customer_email: String, pay_types: String,
  shipping_pending: { type: Number, default: 0 },
  pay_ref: String, pay_expires_at: String, pay_session_id: String, pay_note: String,
  stock_deducted: { type: Number, default: 0 }, stock_lines: String,
  tracking_number: String,
  sub_status: String, return_type: String, return_reason: String, returned_at: String,
  refund_amount: Number, refund_note: String, restocked: String,
  vendor: String,
  created_at: String, updated_at: String,
}, { collection: 'orders', strict: false }));

export const OrderItem = mongoose.model('OrderItem', new Schema({
  id: numId, order_id: Number, product_id: Number, code: String, name: String,
  size: String, color: String, variant_id: { type: Number, default: null },
  qty: Number, price: { type: Number, default: null }, vendor: String,
}, { collection: 'order_items', strict: false }));

export const OrderEvent = mongoose.model('OrderEvent', new Schema({
  id: numId, order_id: Number, kind: String, value: String, by: String, created_at: String,
}, { collection: 'order_events', strict: false }));

export const Coupon = mongoose.model('Coupon', new Schema({
  id: numId, code: { type: String, unique: true }, kind: String, value: Number,
  max_uses: { type: Number, default: null }, per_customer: { type: Number, default: 1 },
  min_order: { type: Number, default: 0 }, max_discount: { type: Number, default: null },
  expires_at: String, audience: String, note: String, active: { type: Number, default: 1 },
  created_at: String,
}, { collection: 'coupons', strict: false }));

export const CouponRedemption = mongoose.model('CouponRedemption', new Schema({
  id: numId, code: String, order_id: Number, order_code: String, customer_id: Number,
  phone: String, addr_hash: String, discount: Number, status: String,
  soc_id: Number, device: String, ip_hash: String, created_at: String,
}, { collection: 'coupon_redemptions', strict: false }));

export const Review = mongoose.model('Review', new Schema({
  id: numId, product_id: Number, product_code: String, product_name: String, order_code: String,
  social_user_id: Number, display_name: String, rating: Number, body: String,
  status: { type: String, default: 'pending' }, staff_reply: String,
  created_at: String, updated_at: String,
}, { collection: 'reviews', strict: false }));

export const CartLead = mongoose.model('CartLead', new Schema({
  id: numId, phone: String, name: String, items: String, total: Number, created_at: String,
}, { collection: 'cart_leads', strict: false }));

export const Event = mongoose.model('Event', new Schema({
  id: numId, type: String, ref: String, session_id: String, created_at: String,
}, { collection: 'events', strict: false }));

export const Image = mongoose.model('Image', new Schema({
  id: numId, content_type: String, data: String, created_at: String, // base64, like the live D1 table
}, { collection: 'images', strict: false }));

export const InventoryMovement = mongoose.model('InventoryMovement', new Schema({
  id: numId, product_id: Number, delta: Number, reason: String, order_id: Number,
  note: String, by: String, created_at: String,
}, { collection: 'inventory_movements', strict: false }));

export const SocialUser = mongoose.model('SocialUser', new Schema({
  id: numId, provider: String, sub: String, email: String, name: String,
  picture: String, given_name: String, family_name: String, locale: String,
  email_verified: Number, profile_json: String, login_count: { type: Number, default: 0 },
  delivery_json: String, work_json: String, recipient_json: String,
  token_version: { type: Number, default: 0 }, phone_verified: Number, phone: String,
  created: String, last_login: String,
}, { collection: 'social_users', strict: false }));

export const OtpCode = mongoose.model('OtpCode', new Schema({
  id: numId, phone: String, code_hash: String, channel: String,
  tries: { type: Number, default: 0 }, used: { type: Number, default: 0 }, consumed: { type: Number, default: 0 },
  exp: Number, created: Number,
}, { collection: 'otp_codes', strict: false }));

export const Affiliate = mongoose.model('Affiliate', new Schema({
  id: numId, name: String, phone: { type: String, unique: true }, code: { type: String, unique: true },
  token: String, wallet_type: String, wallet_number: String, channel: String,
  status: { type: String, default: 'pending' }, rate_override: { type: Number, default: null },
  notes: String, created_at: String,
}, { collection: 'affiliates', strict: false }));

export const AffClick = mongoose.model('AffClick', new Schema({
  id: numId, affiliate_id: Number, ts: String, path: String, ip_hash: String, ua_hash: String,
}, { collection: 'aff_clicks', strict: false }));

export const AffOrder = mongoose.model('AffOrder', new Schema({
  id: numId, order_id: { type: Number, unique: true }, affiliate_id: Number,
  base_amount: Number, rate: Number, amount: Number, status: { type: String, default: 'pending' },
  created_at: String, approved_at: String, paid_at: String, void_reason: String, payout_id: Number,
}, { collection: 'aff_orders', strict: false }));

export const AffPayout = mongoose.model('AffPayout', new Schema({
  id: numId, affiliate_id: Number, amount: Number, method: String, reference: String,
  paid_at: String, note: String,
}, { collection: 'aff_payouts', strict: false }));

export const BlockedCustomer = mongoose.model('BlockedCustomer', new Schema({
  id: numId, phone: String, name: String, devices: { type: String, default: '[]' },
  methods: String, social_id: Number, device: String, reason: String,
  active: { type: Number, default: 1 }, created_at: String, by: String,
}, { collection: 'blocked_customers', strict: false }));

export const DeliveryZone = mongoose.model('DeliveryZone', new Schema({
  id: numId, name: String, kind: { type: String, default: 'circle' }, lat: Number, lng: Number,
  radius_km: Number, keywords: { type: String, default: '' }, action: { type: String, default: 'block' },
  active: { type: Number, default: 1 }, created_at: String, by: String,
}, { collection: 'delivery_zones', strict: false }));

export const CustRequest = mongoose.model('CustRequest', new Schema({
  id: numId, kind: String, social_user_id: Number, customer_name: String, phone: String,
  order_code: String, reason: String, details: String, status: { type: String, default: 'open' },
  staff_reply: String, created_at: String, updated_at: String,
}, { collection: 'cust_requests', strict: false }));

export const ErrLog = mongoose.model('ErrLog', new Schema({
  id: numId, kind: String, msg: String, url: String, ua: String,
  n: { type: Number, default: 1 }, first: String, last: String,
}, { collection: 'errors', strict: false }));

export const CrmTask = mongoose.model('CrmTask', new Schema({
  id: numId, title: String, kind: String, done: { type: Number, default: 0 },
  due: String, note: String, created_at: String,
}, { collection: 'crm_tasks', strict: false }));

export const RateLog = mongoose.model('RateLog', new Schema({
  id: numId, kind: String, key: String, ts: String,
}, { collection: 'rate_log', strict: false }));

export const ActivityLog = mongoose.model('ActivityLog', new Schema({
  id: numId, ts: String, actor: String, role: String, kind: String, action: String,
  target: String, summary: String,
}, { collection: 'activity_log', strict: false }));

export const AddressHistory = mongoose.model('AddressHistory', new Schema({
  id: numId, social_user_id: Number, label: String, action: String,
  old_json: String, new_json: String, at: String,
}, { collection: 'address_history', strict: false }));

export const Staff = mongoose.model('Staff', new Schema({
  id: numId, username: { type: String, unique: true }, pass_hash: String, salt: String,
  role: String, active: { type: Number, default: 1 }, must_change_password: { type: Number, default: 0 },
  display_name: String, totp_secret: String, totp_enabled: Number, totp_last: Number, totp_recovery: String,
  created_at: String,
}, { collection: 'staff', strict: false }));

export const VendorSubOrder = mongoose.model('VendorSubOrder', new Schema({
  id: numId, order_id: Number, vendor: String, status: { type: String, default: 'new' },
  created_at: String,
}, { collection: 'vendor_suborders', strict: false }));

export const VendorSettlement = mongoose.model('VendorSettlement', new Schema({
  id: numId, vendor: String, amount: Number, note: String, created_at: String, by: String,
}, { collection: 'vendor_settlements', strict: false }));

export const Expense = mongoose.model('Expense', new Schema({
  id: numId, name: String, category_id: { type: Number, default: null }, amount: Number, frequency: String, kind: String,
  start_date: String, end_date: String, notes: String, product_id: { type: Number, default: null }, active: { type: Number, default: 1 },
  created_by: String, created_at: String, updated_at: String,
}, { collection: 'expenses', strict: false }));

export const TgLog = mongoose.model('TgLog', new Schema({
  id: numId, order_id: Number, order_code: String, kind: String, ok: Number, error: String, ts: String,
}, { collection: 'tg_log', strict: false }));

export const PushSub = mongoose.model('PushSub', new Schema({
  id: numId, endpoint: String, keys: loose, created_at: String,
}, { collection: 'push_subscriptions', strict: false }));

// 'YYYY-MM-DD HH:MM:SS' in UTC, matching SQLite datetime('now') which the frontend formats
export const nowUtc = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

// Expense register extras (live: expense_categories, sales_forecasts, monthly_closes, order_cost_snapshots)
export const ExpenseCategory = mongoose.model('ExpenseCategory', new Schema({
  id: numId, name: { type: String, unique: true }, allocation_method: { type: String, default: 'none' }, active: { type: Number, default: 1 },
}, { collection: 'expense_categories', strict: false }));
export const SalesForecast = mongoose.model('SalesForecast', new Schema({
  month: { type: String, unique: true }, orders_target: Number, units_target: Number, revenue_target: Number, notes: String, updated_at: String,
}, { collection: 'sales_forecasts', strict: false }));
export const MonthlyClose = mongoose.model('MonthlyClose', new Schema({
  month: { type: String, unique: true }, closed_by: String, closed_at: String, totals: String,
}, { collection: 'monthly_closes', strict: false }));
export const CostSnapshot = mongoose.model('CostSnapshot', new Schema({
  order_id: { type: Number, unique: true }, month: String, product_revenue: Number, shipping_fee: Number, units: Number,
  landed_cost: Number, allocated_expense: Number, closed: Number, computed_at: String,
}, { collection: 'order_cost_snapshots', strict: false }));
