import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeApp, tearDown, type TestContext } from './helpers.js';
import { Product } from '../src/models.js';

let ctx: TestContext;
beforeAll(async () => { ctx = await makeApp(); });
afterAll(async () => { await tearDown(ctx); });

describe('backup and restore', () => {
  it('round-trips the catalogue through gzipped NDJSON', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-backup-'));
    const env = { ...process.env, MONGODB_URI: process.env.MONGODB_URI! };
    execFileSync('npx', ['tsx', 'src/scripts/backup.ts', 'backup', dir], { env, stdio: 'pipe' });
    expect(fs.existsSync(path.join(dir, 'products.ndjson.gz'))).toBe(true);
    await Product.deleteMany({});
    expect(await Product.countDocuments()).toBe(0);
    execFileSync('npx', ['tsx', 'src/scripts/backup.ts', 'restore', dir], { env, stdio: 'pipe' });
    expect(await Product.countDocuments()).toBe(1);
    expect((await Product.findOne({ id: 1 }).lean())?.name).toBe('منتج اختبار');
  }, 60000);
});
