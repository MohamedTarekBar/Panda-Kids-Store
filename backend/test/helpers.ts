import mongoose from 'mongoose';
import type { FastifyInstance } from 'fastify';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { loadConfig, type AppConfig } from '../src/config.js';
import { buildApp } from '../src/app.js';

export interface TestContext {
  app: FastifyInstance;
  mongod: MongoMemoryServer;
  config: AppConfig;
}

/** App + fresh in-memory MongoDB for one test file. */
export async function makeApp(): Promise<TestContext> {
  const mongod = await MongoMemoryServer.create();
  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = mongod.getUri('pandakids-test');
  const config = loadConfig();
  await mongoose.connect(config.mongodbUri);
  const app = await buildApp(config);
  return { app, mongod, config };
}

export async function tearDown(ctx: TestContext): Promise<void> {
  await ctx.app.close();
  await mongoose.disconnect();
  await ctx.mongod.stop();
}

export const TEST_ADDRESS = {
  recipient: 'محمد طارق',
  phone: '01012345678',
  governorate: 'القاهرة',
  address: '١٥ شارع مصطفى النحاس، مدينة نصر',
  notes: '',
  addressType: 'home' as const,
  deliveryWindow: '',
};

export async function createProduct(app: FastifyInstance, over: Record<string, unknown> = {}) {
  const { Product } = await import('../src/models/Product.js');
  return Product.create({
    name: 'منتج اختبار ' + Math.random().toString(36).slice(2, 7),
    slug: 'test-' + Math.random().toString(36).slice(2, 9),
    price: 100,
    stock: 10,
    active: true,
    ...over,
  });
}

export async function createStaff(over: Record<string, unknown> = {}) {
  const bcrypt = (await import('bcryptjs')).default;
  const { User } = await import('../src/models/User.js');
  return User.create({
    name: 'موظف',
    phone: '0109999' + String(Math.floor(Math.random() * 10000)).padStart(4, '0'),
    passwordHash: await bcrypt.hash('password123', 4),
    role: 'admin',
    ...over,
  });
}

export async function staffToken(user: { _id: unknown; role: string; name: string }, config: AppConfig) {
  const { signToken } = await import('../src/plugins/auth.js');
  return signToken(user as never, config);
}

export async function placeOrder(
  app: FastifyInstance,
  over: Record<string, unknown> = {},
) {
  const product = await createProduct(app);
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/orders',
    payload: {
      items: [{ productId: String(product._id), qty: 2 }],
      customerName: 'محمد طارق',
      phone: '01012345678',
      address: TEST_ADDRESS,
      paymentMethod: 'cod',
      ...over,
    },
  });
  return { res, product };
}
