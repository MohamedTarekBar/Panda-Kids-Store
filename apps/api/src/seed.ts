import { loadDotEnv } from './lib/env.js';

loadDotEnv();

import mongoose from 'mongoose';
import fs from 'node:fs';

mongoose.set('autoIndex', false); // indexes are owned by migrations
import { loadConfig } from './config.js';
import { migrateUp } from './migrations/runner.js';
import {
  Category, Image, Product, Setting, Shipping, Staff, Counter, seedId, nextId, nowUtc,
} from './models.js';
import { hashPassword, newSalt } from './lib/live.js';

/**
 * Seed the store with the live catalogue: the same products, ids, categories,
 * governorate fees and settings the production store serves, so a local run
 * looks and behaves like the real thing. Idempotent: run it as often as you like.
 *
 *   npm run seed            upsert the live catalogue
 *   npm run seed -- --reset empty the store collections first
 */
interface SeedData {
  settings: Record<string, string>;
  categories: { id: number; name: string; icon: string; subs?: { id: number; name: string; icon: string }[] }[];
  shipping: { governorate: string; fee: number; active: number }[];
  closed_governorates: string[];
  products: Record<string, unknown>[];
  images: { id: number; content_type: string; data: string }[];
}

function readSeedData(): SeedData {
  const candidates = [new URL('./seed-data.json', import.meta.url), new URL('../src/seed-data.json', import.meta.url)];
  for (const url of candidates) {
    if (fs.existsSync(url)) return JSON.parse(fs.readFileSync(url, 'utf8')) as SeedData;
  }
  throw new Error('seed-data.json not found next to the build output or in src/');
}

const WIPE = [
  'products', 'product_variants', 'categories', 'shipping', 'banners', 'settings', 'images',
  'orders', 'order_items', 'order_events', 'inventory_movements', 'coupons', 'coupon_redemptions',
  'reviews', 'customers', 'customer_addresses', 'cart_leads', 'events', 'errors', 'rate_log',
  'social_users', 'otp_codes', 'affiliates', 'aff_clicks', 'aff_orders', 'aff_payouts',
  'blocked_customers', 'delivery_zones', 'cust_requests', 'activity_log', 'address_history',
  'crm_tasks', 'expenses', 'tg_log', 'push_subscriptions', 'vendor_suborders', 'vendor_settlements',
  'expense_categories', 'sales_forecasts', 'monthly_closes', 'order_cost_snapshots',
];

/**
 * Load the catalogue. Called by the CLI below and by the server on a first run against an
 * empty database, so it connects only when nothing is connected yet and leaves the
 * connection open unless it owns it.
 */
export async function seedDatabase(opts: { reset?: boolean } = {}) {
  const config = loadConfig();
  const reset = opts.reset ?? process.argv.includes('--reset');
  const owns = mongoose.connection.readyState !== 1;
  if (owns) await mongoose.connect(config.mongodbUri);
  try {
    await migrateUp((m) => console.log(m));
    const data = readSeedData();

    if (reset) {
      for (const name of WIPE) await mongoose.connection.collection(name).deleteMany({});
      await Counter.deleteMany({});
      console.log(`cleared ${WIPE.length} collections`);
    }

    for (const [key, value] of Object.entries(data.settings)) {
      await Setting.updateOne({ key }, { $set: { value: String(value) } }, { upsert: true });
    }

    let categoryCount = 0;
    for (const parent of data.categories) {
      await Category.updateOne(
        { id: parent.id },
        { $set: { id: parent.id, name: parent.name, parent_id: null, sort: 0, icon: parent.icon || '', active: 1 } },
        { upsert: true },
      );
      categoryCount++;
      let sort = 0;
      for (const sub of parent.subs ?? []) {
        await Category.updateOne(
          { id: sub.id },
          { $set: { id: sub.id, name: sub.name, parent_id: parent.id, sort: sort++, icon: sub.icon || '', active: 1 } },
          { upsert: true },
        );
        categoryCount++;
      }
      await seedId('categories', parent.id);
    }

    // an earlier seed revision shipped a sub-category (id 9) the live catalogue does not have
    await Category.deleteMany({ id: 9, parent_id: 8 });

    const closed = new Set(data.closed_governorates);
    let govIndex = 0;
    for (const row of data.shipping) {
      govIndex++;
      await Shipping.updateOne(
        { governorate: row.governorate },
        { $set: { id: govIndex, governorate: row.governorate, fee: row.fee, active: closed.has(row.governorate) ? 0 : 1 } },
        { upsert: true },
      );
      await seedId('shipping', govIndex);
    }

    for (const product of data.products) {
      const row: Record<string, unknown> = { ...product };
      // the live D1 columns hold JSON strings (the API parses them before responding)
      for (const key of ['sizes', 'images', 'color_images', 'size_guide', 'tags']) {
        const value = row[key];
        if (value !== undefined && typeof value !== 'string') row[key] = JSON.stringify(value);
      }
      if (!row.active) row.active = 1;
      if (!row.status) row.status = 'live';
      if (row.sort === undefined) row.sort = 0;
      await Product.updateOne({ id: row.id as number }, { $set: row }, { upsert: true });
      await seedId('products', row.id as number);
    }

    for (const image of data.images) {
      await Image.updateOne(
        { id: image.id },
        { $set: { id: image.id, content_type: image.content_type, data: image.data, created_at: nowUtc() } },
        { upsert: true },
      );
      await seedId('images', image.id);
    }

    // Owner login. The password comes from ADMIN_PASSWORD, which also signs tokens.
    const username = (process.env.SEED_ADMIN_USERNAME || 'admin').trim();
    const salt = newSalt();
    const existing: any = await Staff.findOne({ username: new RegExp(`^${username}$`, 'i') }).lean();
    const pass_hash = await hashPassword(existing?.salt || salt, config.liveEnv.ADMIN_PASSWORD);
    if (existing) {
      await Staff.updateOne({ id: existing.id }, { $set: { pass_hash, active: 1, role: 'owner' } });
    } else {
      await Staff.create({
        id: await nextId('staff'), username, pass_hash, salt, role: 'owner', active: 1,
        must_change_password: 0, display_name: 'المدير', totp_enabled: 0, totp_last: 0,
        created_at: nowUtc(),
      });
    }

    console.log(
      `seeded: ${data.products.length} product(s), ${categoryCount} category row(s), ${govIndex} governorate(s), ` +
        `${Object.keys(data.settings).length} setting(s), ${data.images.length} image(s), owner "${username}"`,
    );
  } finally {
    if (owns) await mongoose.disconnect();
  }
}

// Only run when this file is the entry point (`npm run seed`), never when the server imports it.
if (process.argv[1] && /seed\.(ts|js)$/.test(process.argv[1])) {
  seedDatabase().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
