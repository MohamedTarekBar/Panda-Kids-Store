import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { loadConfig, type AppConfig } from '../src/config.js';
import { buildApp, type PandaApp } from '../src/app.js';
import { migrateUp } from '../src/migrations/runner.js';
import { Product, Shipping } from '../src/models.js';

export interface TestContext { app: PandaApp; mongod: MongoMemoryServer; config: AppConfig }

/** A browser-like user agent: the anti-scrape guard blocks bare HTTP clients, as on the live site. */
export const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';

export async function makeApp(): Promise<TestContext> {
  const mongod = await MongoMemoryServer.create();
  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = mongod.getUri('pandakids-test');
  process.env.ADMIN_PASSWORD = 'test-admin-password-123456';
  process.env.TOKEN_SECRET = 'test-token-secret-0123456789abcdef';
  const config = loadConfig();
  mongoose.set('autoIndex', false); // indexes come from migrations only
  await mongoose.connect(config.mongodbUri);
  await migrateUp();
  await Shipping.create({ id: 1, governorate: 'القاهرة', fee: 50, active: 1 });
  await Product.create({
    id: 1, code: 'P-1', sku: 'P-1', slug: 'test-1', name: 'منتج اختبار', name_en: 'Test product', desc_en: 'A test product', category: 'ألعاب', price: 100, stock: 10,
    active: 1, status: 'live', sizes: '[]', images: '[]', color_images: '{}', size_guide: '[]', tags: '[]',
  });
  const app = await buildApp(config);
  return { app, mongod, config };
}

export async function tearDown(ctx: TestContext): Promise<void> {
  await ctx.app.close();
  await mongoose.disconnect();
  await ctx.mongod.stop();
}
