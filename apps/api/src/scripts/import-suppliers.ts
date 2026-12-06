// Import the current catalogue into the supplier model.
//
// Today the store sells without a supplier record per product: the shop owner buys
// from his own suppliers and ships himself. This script creates the missing rows so
// the platform can run immediately: one supplier per distinct Product.vendor value
// (or a single "main supplier" when the catalogue has none), and one
// supplier_products row per product with the supplier's availability set to
// `confirmation_required`, which is how the business actually works: the supplier
// confirms before anything ships.
//
// It never guesses a purchase cost. cost_price stays 0 until the owner enters the
// real numbers, and a 0 cost is visible in the admin as "cost not set yet".
import { Product, nextId, nowUtc } from '../models.js';
import { Supplier, SupplierProduct } from '../supplierModels.js';

export interface ImportResult {
  suppliers_created: number;
  suppliers_total: number;
  links_created: number;
  links_existing: number;
  products_without_vendor: number;
  by_supplier: Record<string, number>;
}

const DEFAULT_SUPPLIER = 'المورد الرئيسي';

export async function importSuppliers(opts: { dryRun?: boolean } = {}): Promise<ImportResult> {
  const products: any[] = await Product.find({}).select('id vendor').lean();
  const names = new Map<string, string>();
  let withoutVendor = 0;
  for (const p of products) {
    const vendor = String(p.vendor || '').trim();
    if (!vendor) withoutVendor += 1;
    const name = vendor || DEFAULT_SUPPLIER;
    if (!names.has(name)) names.set(name, name);
  }
  const existing: any[] = await Supplier.find({}).lean();
  const byName = new Map(existing.map((s) => [String(s.name), s]));
  const now = nowUtc();
  const result: ImportResult = {
    suppliers_created: 0,
    suppliers_total: existing.length,
    links_created: 0,
    links_existing: 0,
    products_without_vendor: withoutVendor,
    by_supplier: {},
  };
  for (const name of names.keys()) {
    let supplier = byName.get(name);
    if (!supplier) {
      const id = await nextId('suppliers');
      if (!opts.dryRun) {
        await Supplier.create({
          id,
          name,
          status: 'active',
          fulfillment_method: 'shipping_company',
          payment_terms: 'per_delivered_order',
          coverage: [],
          avg_prep_hours: 24,
          reliability: 100,
          notes: 'Created from the existing catalogue. Set the purchase costs and the real contact details.',
          created_at: now,
          updated_at: now,
        });
      }
      supplier = { id, name };
      byName.set(name, supplier as any);
      result.suppliers_created += 1;
    }
    result.by_supplier[name] = 0;
  }
  for (const p of products) {
    const name = String(p.vendor || '').trim() || DEFAULT_SUPPLIER;
    const supplier: any = byName.get(name);
    if (!supplier) continue;
    const link = await SupplierProduct.findOne({ supplier_id: supplier.id, product_id: p.id, variant_id: null }).lean();
    if (link) {
      result.links_existing += 1;
      result.by_supplier[name] += 1;
      continue;
    }
    if (!opts.dryRun) {
      await SupplierProduct.create({
        id: await nextId('supplier_products'),
        supplier_id: supplier.id,
        product_id: p.id,
        variant_id: null,
        cost_price: 0,
        availability: 'confirmation_required',
        min_qty: 1,
        prep_hours: 24,
        quality_status: 'ok',
        is_primary: 1,
        last_stock_check_at: now,
        created_at: now,
        updated_at: now,
      });
    }
    result.links_created += 1;
    result.by_supplier[name] += 1;
  }
  result.suppliers_total = byName.size;
  return result;
}

// CLI: npm run import:suppliers --workspace @panda/api  (add --dry to preview)
if (import.meta.url === `file://${process.argv[1]}`) {
  const { loadConfig } = await import('../config.js');
  const { loadDotEnv } = await import('../lib/env.js');
  const mongoose = (await import('mongoose')).default;
  loadDotEnv();
  const config = loadConfig();
  await mongoose.connect(config.mongodbUri);
  const dry = process.argv.includes('--dry');
  const result = await importSuppliers({ dryRun: dry });
  console.log(dry ? 'dry run, nothing written:' : 'import done:', JSON.stringify(result, null, 2));
  await mongoose.disconnect();
}
