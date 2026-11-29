import type { Db } from 'mongodb';
import type { Migration } from './types.js';

/**
 * Indexes for the storefront schema. They mirror the D1 (SQLite) indexes the
 * live store relies on, plus the extra lookups the Mongo port needs (numeric
 * public ids, order tracking tokens, coupon eligibility checks).
 *
 * `autoIndex` is off (see index.ts): indexes are owned here, so a schema change
 * ships as a reviewable migration instead of a surprise index build at boot.
 */
interface Idx {
  key: Record<string, 1 | -1>;
  name: string;
  unique?: boolean;
  partial?: Record<string, unknown>;
}

const nonEmptyString = (field: string) => ({ [field]: { $type: 'string', $gt: '' } });

const INDEXES: Record<string, Idx[]> = {
  counters: [{ key: { key: 1 }, name: 'counters_key_unique', unique: true }],

  products: [
    { key: { id: 1 }, name: 'products_id_unique', unique: true },
    { key: { code: 1 }, name: 'products_code', partial: nonEmptyString('code') },
    { key: { slug: 1 }, name: 'products_slug', partial: nonEmptyString('slug') },
    { key: { active: 1, status: 1, sort: 1, id: 1 }, name: 'products_listing' },
    { key: { category: 1, subcategory: 1 }, name: 'products_category' },
    { key: { vendor: 1 }, name: 'products_vendor' },
  ],
  product_variants: [
    { key: { id: 1 }, name: 'variants_id_unique', unique: true },
    { key: { product_id: 1, id: 1 }, name: 'variants_product' },
    { key: { active: 1, product_id: 1 }, name: 'variants_active_product' },
  ],
  categories: [
    { key: { id: 1 }, name: 'categories_id_unique', unique: true },
    { key: { parent_id: 1, sort: 1 }, name: 'categories_tree' },
  ],
  settings: [{ key: { key: 1 }, name: 'settings_key_unique', unique: true }],
  shipping: [
    { key: { id: 1 }, name: 'shipping_id_unique', unique: true },
    { key: { governorate: 1 }, name: 'shipping_gov_unique', unique: true },
  ],
  banners: [
    { key: { id: 1 }, name: 'banners_id_unique', unique: true },
    { key: { active: 1, sort: 1 }, name: 'banners_active_sort' },
  ],

  customers: [
    { key: { id: 1 }, name: 'customers_id_unique', unique: true },
    { key: { phone: 1 }, name: 'customers_phone_unique', unique: true, partial: nonEmptyString('phone') },
  ],
  customer_addresses: [
    { key: { id: 1 }, name: 'addresses_id_unique', unique: true },
    { key: { customer_id: 1, last_used_at: -1 }, name: 'addresses_customer' },
    { key: { customer_id: 1, addr_hash: 1 }, name: 'addresses_customer_hash' },
  ],
  address_history: [{ key: { social_user_id: 1, id: -1 }, name: 'address_history_user' }],

  orders: [
    { key: { id: 1 }, name: 'orders_id_unique', unique: true },
    { key: { code: 1 }, name: 'orders_code_unique', unique: true },
    { key: { status: 1, created_at: -1 }, name: 'orders_status_created' },
    { key: { created_at: -1 }, name: 'orders_created' },
    { key: { phone: 1, created_at: -1 }, name: 'orders_phone' },
    { key: { customer_id: 1 }, name: 'orders_customer' },
    { key: { social_user_id: 1 }, name: 'orders_social_user' },
    { key: { track_token: 1 }, name: 'orders_track_token', partial: nonEmptyString('track_token') },
    { key: { pay_session_id: 1 }, name: 'orders_pay_session', partial: nonEmptyString('pay_session_id') },
    { key: { vendor: 1 }, name: 'orders_vendor', partial: nonEmptyString('vendor') },
  ],
  order_items: [
    { key: { id: 1 }, name: 'order_items_id_unique', unique: true },
    { key: { order_id: 1 }, name: 'order_items_order' },
    { key: { product_id: 1 }, name: 'order_items_product' },
  ],
  order_events: [
    { key: { order_id: 1, id: 1 }, name: 'order_events_order' },
    { key: { kind: 1, id: -1 }, name: 'order_events_kind' },
  ],
  inventory_movements: [
    { key: { product_id: 1, id: -1 }, name: 'inventory_movements_product' },
    { key: { order_id: 1 }, name: 'inventory_movements_order' },
  ],

  coupons: [
    { key: { id: 1 }, name: 'coupons_id_unique', unique: true },
    { key: { code: 1 }, name: 'coupons_code_unique', unique: true },
  ],
  coupon_redemptions: [
    { key: { code: 1, id: -1 }, name: 'redemptions_code' },
    { key: { order_id: 1 }, name: 'redemptions_order' },
    { key: { phone: 1 }, name: 'redemptions_phone' },
    { key: { customer_id: 1 }, name: 'redemptions_customer' },
    { key: { soc_id: 1 }, name: 'redemptions_soc' },
    { key: { addr_hash: 1 }, name: 'redemptions_addr' },
    { key: { device: 1 }, name: 'redemptions_device' },
    { key: { ip_hash: 1 }, name: 'redemptions_ip' },
  ],

  reviews: [
    { key: { id: 1 }, name: 'reviews_id_unique', unique: true },
    { key: { product_id: 1, status: 1, id: -1 }, name: 'reviews_product' },
    { key: { status: 1, id: -1 }, name: 'reviews_status' },
    { key: { social_user_id: 1 }, name: 'reviews_social_user' },
  ],
  cart_leads: [{ key: { id: -1 }, name: 'cart_leads_recent' }],
  events: [{ key: { type: 1, id: -1 }, name: 'events_type' }],
  errors: [{ key: { kind: 1, last: -1 }, name: 'errors_kind' }],
  images: [{ key: { id: 1 }, name: 'images_id_unique', unique: true }],

  social_users: [
    { key: { id: 1 }, name: 'social_users_id_unique', unique: true },
    { key: { provider: 1, sub: 1 }, name: 'social_users_provider_sub_unique', unique: true },
    { key: { email: 1 }, name: 'social_users_email', partial: nonEmptyString('email') },
  ],
  otp_codes: [
    { key: { phone: 1, created: -1 }, name: 'otp_phone' },
    { key: { exp: 1 }, name: 'otp_exp' },
  ],

  affiliates: [
    { key: { id: 1 }, name: 'affiliates_id_unique', unique: true },
    { key: { code: 1 }, name: 'affiliates_code_unique', unique: true },
    { key: { phone: 1 }, name: 'affiliates_phone_unique', unique: true, partial: nonEmptyString('phone') },
    { key: { token: 1 }, name: 'affiliates_token', partial: nonEmptyString('token') },
    { key: { status: 1 }, name: 'affiliates_status' },
  ],
  aff_clicks: [{ key: { affiliate_id: 1, id: -1 }, name: 'aff_clicks_affiliate' }],
  aff_orders: [
    { key: { order_id: 1 }, name: 'aff_orders_order_unique', unique: true },
    { key: { affiliate_id: 1, status: 1 }, name: 'aff_orders_affiliate' },
    { key: { payout_id: 1 }, name: 'aff_orders_payout' },
  ],
  aff_payouts: [{ key: { affiliate_id: 1, id: -1 }, name: 'aff_payouts_affiliate' }],

  blocked_customers: [
    { key: { phone: 1, active: 1 }, name: 'blocked_phone' },
    { key: { device: 1, active: 1 }, name: 'blocked_device' },
    { key: { social_id: 1, active: 1 }, name: 'blocked_social' },
  ],
  delivery_zones: [{ key: { active: 1 }, name: 'zones_active' }],
  cust_requests: [
    { key: { status: 1, id: -1 }, name: 'cust_requests_status' },
    { key: { social_user_id: 1, id: -1 }, name: 'cust_requests_user' },
  ],

  staff: [
    { key: { id: 1 }, name: 'staff_id_unique', unique: true },
    { key: { username: 1 }, name: 'staff_username_unique', unique: true },
  ],
  vendor_suborders: [
    { key: { order_id: 1 }, name: 'vendor_suborders_order' },
    { key: { vendor: 1, status: 1 }, name: 'vendor_suborders_vendor' },
  ],
  vendor_settlements: [{ key: { vendor: 1, id: -1 }, name: 'vendor_settlements_vendor' }],

  expenses: [{ key: { at: -1 }, name: 'expenses_at' }],
  crm_tasks: [{ key: { done: 1, due: 1 }, name: 'tasks_open_due' }],
  activity_log: [{ key: { id: -1 }, name: 'activity_recent' }, { key: { kind: 1, id: -1 }, name: 'activity_kind' }],
  rate_log: [
    { key: { kind: 1, key: 1, ts: 1 }, name: 'rate_log_lookup' },
    { key: { ts: 1 }, name: 'rate_log_sweep' },
  ],
  tg_log: [{ key: { order_id: 1, id: -1 }, name: 'tg_log_order' }],
  push_subscriptions: [{ key: { endpoint: 1 }, name: 'push_endpoint', unique: true, partial: nonEmptyString('endpoint') }],
};

export const m001: Migration = {
  version: 1,
  name: 'live-schema-indexes',
  async up(db: Db) {
    for (const [collection, indexes] of Object.entries(INDEXES)) {
      await db.collection(collection).createIndexes(
        indexes.map((i) => ({
          key: i.key,
          name: i.name,
          ...(i.unique ? { unique: true } : {}),
          ...(i.partial ? { partialFilterExpression: i.partial } : {}),
        })) as never,
      );
    }
  },
  async down(db: Db) {
    for (const [collection, indexes] of Object.entries(INDEXES)) {
      for (const index of indexes) {
        await db.collection(collection).dropIndex(index.name).catch(() => undefined);
      }
    }
  },
};
