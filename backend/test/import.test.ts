import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { makeApp, tearDown, type TestContext } from './helpers.js';
import { importProductsFromExcel } from '../src/services/import.js';
import { Product } from '../src/models/Product.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await makeApp();
});
afterAll(async () => {
  await tearDown(ctx);
});

function sheetBuffer(rows: Record<string, unknown>[]): Buffer {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'products');
  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

describe('product Excel import', () => {
  it('creates products from a sheet and upserts by sku', async () => {
    const first = await importProductsFromExcel(
      sheetBuffer([
        { name: 'لعبة قطار', price: 250, stock: 10, category: 'ألعاب أولادي', sku: 'TRAIN-1' },
        { name: '', price: 100 },
        { name: 'سعر غلط', price: 'abc' },
      ]),
    );
    expect(first.created).toBe(1);
    expect(first.errors).toHaveLength(2);

    const second = await importProductsFromExcel(
      sheetBuffer([{ name: 'لعبة قطار محدثة', price: 275, stock: 8, sku: 'TRAIN-1' }]),
    );
    expect(second.updated).toBe(1);
    const p = await Product.findOne({ sku: 'TRAIN-1' });
    expect(p!.price).toBe(275);
    expect(p!.name).toBe('لعبة قطار محدثة');
  });
});
