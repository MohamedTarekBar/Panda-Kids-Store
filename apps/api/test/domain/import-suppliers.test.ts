import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, type TestContext } from '../helpers.js';
import { importSuppliers } from '../../src/scripts/import-suppliers.js';
import { Supplier, SupplierProduct } from '../../src/supplierModels.js';
import { Product, nowUtc } from '../../src/models.js';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await makeApp();
  const now = nowUtc();
  // The helper already created product 1 with no vendor; add two more, one with a vendor.
  await Product.create([
    { id: 2, code: 'P-2', name: 'منتج ثانٍ', price: 200, stock: 5, active: 1, vendor: 'مورد شيكو', created_at: now },
    { id: 3, code: 'P-3', name: 'منتج ثالث', price: 300, stock: 5, active: 1, vendor: 'مورد شيكو', created_at: now },
  ]);
});

afterAll(async () => { await tearDown(ctx); });

describe('importing the catalogue into suppliers', () => {
  it('creates one supplier for the products with no vendor and one per vendor', async () => {
    const r = await importSuppliers();
    expect(r.suppliers_created).toBe(2); // main supplier + "مورد شيكو"
    expect(r.links_created).toBe(3);
    expect(r.products_without_vendor).toBe(1);
    const names = (await Supplier.find({}).lean()).map((s) => s.name).sort();
    expect(names).toEqual(['المورد الرئيسي', 'مورد شيكو']);
  });

  it('links every product with availability that needs confirming, and no invented cost', async () => {
    const links: any[] = await SupplierProduct.find({}).lean();
    expect(links.length).toBe(3);
    expect(links.every((l) => l.availability === 'confirmation_required')).toBe(true);
    expect(links.every((l) => l.cost_price === 0)).toBe(true);
    expect(links.every((l) => l.is_primary === 1)).toBe(true);
  });

  it('is safe to run twice', async () => {
    const again = await importSuppliers();
    expect(again.suppliers_created).toBe(0);
    expect(again.links_created).toBe(0);
    expect(again.links_existing).toBe(3);
    expect(await SupplierProduct.countDocuments({})).toBe(3);
    expect(await Supplier.countDocuments({})).toBe(2);
  });

  it('writes nothing in a dry run', async () => {
    await SupplierProduct.deleteMany({});
    await Supplier.deleteMany({});
    const dry = await importSuppliers({ dryRun: true });
    expect(dry.links_created).toBe(3);
    expect(await Supplier.countDocuments({})).toBe(0);
    expect(await SupplierProduct.countDocuments({})).toBe(0);
  });
});
