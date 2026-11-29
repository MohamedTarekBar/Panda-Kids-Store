import type { Migration } from './types.js';

/**
 * Initial schema indexes. createIndexes is idempotent: existing indexes with
 * the same name/spec are left alone, so re-running is safe.
 */
export const m001: Migration = {
  version: 1,
  name: 'initial-indexes',
  async up(db) {
    await db.collection('users').createIndexes([
      { key: { phone: 1 }, name: 'users_phone_unique', unique: true },
      { key: { role: 1 }, name: 'users_role' },
    ]);
    await db.collection('categories').createIndexes([
      { key: { slug: 1 }, name: 'categories_slug_unique', unique: true },
    ]);
    await db.collection('products').createIndexes([
      { key: { slug: 1 }, name: 'products_slug_unique', unique: true },
      { key: { sku: 1 }, name: 'products_sku' },
      { key: { category: 1, active: 1 }, name: 'products_category_active' },
      { key: { name: 'text', description: 'text' }, name: 'products_text' },
    ]);
    await db.collection('orders').createIndexes([
      { key: { number: 1 }, name: 'orders_number_unique', unique: true },
      { key: { user: 1, createdAt: -1 }, name: 'orders_user_created' },
      { key: { 'guest.phone': 1, createdAt: -1 }, name: 'orders_guest_phone_created' },
      { key: { status: 1, createdAt: -1 }, name: 'orders_status_created' },
      { key: { 'payment.status': 1 }, name: 'orders_payment_status' },
    ]);
    await db.collection('coupons').createIndexes([
      { key: { code: 1 }, name: 'coupons_code_unique', unique: true },
    ]);
    await db.collection('reviews').createIndexes([
      { key: { product: 1, approved: 1 }, name: 'reviews_product_approved' },
    ]);
    await db.collection('disputes').createIndexes([
      { key: { order: 1 }, name: 'disputes_order' },
      { key: { status: 1 }, name: 'disputes_status' },
    ]);
    await db.collection('stockaudits').createIndexes([
      { key: { product: 1, createdAt: -1 }, name: 'stockaudits_product_created' },
      { key: { order: 1 }, name: 'stockaudits_order' },
    ]);
    await db.collection('couponredemptions').createIndexes([
      { key: { code: 1, status: 1 }, name: 'couponredemptions_code_status' },
      { key: { phone: 1 }, name: 'couponredemptions_phone' },
    ]);
    await db.collection('shippingzones').createIndexes([
      { key: { governorate: 1 }, name: 'shippingzones_gov_unique', unique: true },
    ]);
  },
  async down(db) {
    const drops: Array<[string, string[]]> = [
      ['users', ['users_phone_unique', 'users_role']],
      ['categories', ['categories_slug_unique']],
      ['products', ['products_slug_unique', 'products_sku', 'products_category_active', 'products_text']],
      ['orders', ['orders_number_unique', 'orders_user_created', 'orders_guest_phone_created', 'orders_status_created', 'orders_payment_status']],
      ['coupons', ['coupons_code_unique']],
      ['reviews', ['reviews_product_approved']],
      ['disputes', ['disputes_order', 'disputes_status']],
      ['stockaudits', ['stockaudits_product_created', 'stockaudits_order']],
      ['couponredemptions', ['couponredemptions_code_status', 'couponredemptions_phone']],
      ['shippingzones', ['shippingzones_gov_unique']],
    ];
    for (const [collection, names] of drops) {
      for (const name of names) {
        try {
          await db.collection(collection).dropIndex(name);
        } catch {
          // Index does not exist - nothing to roll back.
        }
      }
    }
  },
};
