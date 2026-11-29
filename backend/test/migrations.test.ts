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
    expect(indexes.map((i) => i.name)).toContain('orders_code_unique');
  });

  it('rolls back the latest migration and re-applies it', async () => {
    const rolled = await migrateDown();
    expect(rolled).toBeTruthy();
    let status = await migrateStatus();
    expect(status.some((s) => !s.applied)).toBe(true);
    const reapplied = await migrateUp();
    expect(reapplied).toHaveLength(1);
    status = await migrateStatus();
    expect(status.every((s) => s.applied)).toBe(true);
  });
});
