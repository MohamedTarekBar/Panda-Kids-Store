import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { migrateUp, migrateDown, migrateStatus } from '../src/migrations/runner.js';
import { migrations } from '../src/migrations/index.js';

let mongod: MongoMemoryServer;
beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('migrations-test'));
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

describe('migrations', () => {
  it('applies all migrations on a fresh database, in order, and is idempotent', async () => {
    const first = await migrateUp();
    expect(first).toHaveLength(migrations.length);
    const status = await migrateStatus();
    expect(status.every((s) => s.applied)).toBe(true);

    // Second run applies nothing.
    const second = await migrateUp();
    expect(second).toHaveLength(0);

    // Indexes exist.
    const indexes = await mongoose.connection.db!.collection('orders').indexes();
    expect(indexes.map((i) => i.name)).toContain('orders_number_unique');
  });

  it('rolls back the latest migration and re-applies it (upgrade path)', async () => {
    const rolled = await migrateDown();
    expect(rolled).toBe(`2_order-stock-ledger-fields`);
    let status = await migrateStatus();
    expect(status.find((s) => s.version === 2)!.applied).toBe(false);

    const reapplied = await migrateUp();
    expect(reapplied).toEqual(['2_order-stock-ledger-fields']);
    status = await migrateStatus();
    expect(status.every((s) => s.applied)).toBe(true);
  });

  it('backfills legacy orders without touching their data (upgrade path)', async () => {
    // Simulate an order written by the old system: no stockDeducted field.
    await mongoose.connection.db!.collection('orders').insertOne({
      number: 'P-20000101-0001',
      status: 'delivered',
      items: [],
      subtotal: 100,
      shippingFee: 50,
      total: 150,
      address: {},
      payment: { method: 'cod', status: 'cod' },
      placedAt: new Date(),
    });
    await mongoose.connection.db!.collection('migrations').deleteOne({ _id: 2 });
    await migrateUp();
    const legacy = await mongoose.connection.db!.collection('orders').findOne({ number: 'P-20000101-0001' });
    // Delivered under the old rule => treated as already deducted.
    expect(legacy!.stockDeducted).toBe(true);
    expect(legacy!.total).toBe(150);
  });
});
