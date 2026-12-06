// Admin API: suppliers, the products each supplier can ship, availability updates,
// and assigning a confirmed order to its suppliers.
//
// Costs and supplier identities live here and never leave the admin surface: the
// storefront reads products only. Every write needs the owner; reading and
// assigning are open to the orders area (store manager, operations).
import type { Router } from 'express';
import { FulfillmentRequest, Supplier, SupplierInvoice, SupplierProduct, SUPPLIER_AVAILABILITY, SUPPLIER_STATUSES } from '../../supplierModels.js';
import { Order, Product, nextId, nowUtc } from '../../models.js';
import { area, body, json, owner, query, type Env } from './_shared.js';
import { SupplierAssignmentService } from '../../application/SupplierAssignmentService.js';
import { SupplierSettlementService } from '../../application/SupplierSettlementService.js';

const clip = (v: unknown, n = 160) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v: unknown, fallback = 0) => (v === null || v === undefined || v === '' ? fallback : Math.max(0, Number(v) || 0));
const numOrNull = (v: unknown) => (v === null || v === undefined || v === '' ? null : Math.max(0, Number(v) || 0));
const strip = (o: any) => {
  const { _id, __v, ...rest } = o;
  return rest;
};

const assignment = new SupplierAssignmentService();
const settlement = new SupplierSettlementService();

export async function suppliersAdminRoutes(app: Router, env: Env) {
  // ---- suppliers ----
  app.get('/api/admin/suppliers', async (req, res) => {
    if (!(await area(req, env, 'orders'))) return json(res, { error: 'unauthorized' }, 401);
    const id = Number(query(req).id) || 0;
    if (id) {
      const s: any = await Supplier.findOne({ id }).lean();
      if (!s) return json(res, { error: 'not found' }, 404);
      const links: any[] = await SupplierProduct.find({ supplier_id: id }).lean();
      const products: any[] = await Product.find({ id: { $in: links.map((l) => l.product_id) } }).select('id name name_en price image_url active').lean();
      const byId = new Map(products.map((p) => [p.id, p]));
      const invoices: any[] = await SupplierInvoice.find({ supplier_id: id }).sort({ id: -1 }).limit(50).lean();
      return json(res, {
        supplier: strip(s),
        products: links.map((l) => ({
          ...strip(l),
          name: byId.get(l.product_id)?.name || null,
          name_en: byId.get(l.product_id)?.name_en || null,
          price: byId.get(l.product_id)?.price ?? null,
          image_url: byId.get(l.product_id)?.image_url || '',
          active: byId.get(l.product_id)?.active ?? null,
        })),
        invoices: invoices.map(strip),
      });
    }
    const rows: any[] = await Supplier.find({}).sort({ id: -1 }).lean();
    const links: any[] = await SupplierProduct.find({}).select('supplier_id availability is_primary').lean();
    const count = new Map<number, { products: number; available: number; primary: number }>();
    for (const l of links) {
      const c = count.get(l.supplier_id) ?? { products: 0, available: 0, primary: 0 };
      c.products += 1;
      if (l.availability === 'available' || l.availability === 'low_stock') c.available += 1;
      if (l.is_primary) c.primary += 1;
      count.set(l.supplier_id, c);
    }
    return json(res, {
      suppliers: rows.map((s) => ({
        ...strip(s),
        products: count.get(s.id)?.products || 0,
        available: count.get(s.id)?.available || 0,
        primary: count.get(s.id)?.primary || 0,
      })),
    });
  });

  app.post('/api/admin/suppliers', async (req, res) => {
    if (!(await owner(req, env))) return json(res, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(res, { error: 'bad json' }, 400);
    const name = clip(b.name, 120);
    if (name.length < 2) return json(res, { error: 'name required' }, 400);
    const status = String(b.status || 'active');
    const now = nowUtc();
    const id = await nextId('suppliers');
    await Supplier.create({
      id,
      name,
      staff_user: clip(b.staff_user, 60),
      contact_name: clip(b.contact_name),
      phone: clip(b.phone, 20),
      whatsapp: clip(b.whatsapp, 20),
      email: clip(b.email),
      address: clip(b.address, 300),
      governorate: clip(b.governorate, 60),
      status: (SUPPLIER_STATUSES as readonly string[]).includes(status) ? status : 'active',
      fulfillment_method: clip(b.fulfillment_method, 30) || 'shipping_company',
      payment_terms: clip(b.payment_terms, 30) || 'per_delivered_order',
      coverage: Array.isArray(b.coverage) ? b.coverage.map((g: unknown) => clip(g, 60)).filter(Boolean).slice(0, 40) : [],
      avg_prep_hours: num(b.avg_prep_hours, 24),
      return_policy: clip(b.return_policy, 500),
      reliability: Math.min(100, num(b.reliability, 100)),
      notes: clip(b.notes, 1000),
      created_at: now,
      updated_at: now,
    });
    return json(res, { ok: true, id });
  });

  app.patch('/api/admin/suppliers', async (req, res) => {
    if (!(await owner(req, env))) return json(res, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(res, { error: 'bad json' }, 400);
    const id = Number(b.id) || 0;
    if (!id) return json(res, { error: 'id required' }, 400);
    const sets: Record<string, unknown> = { updated_at: nowUtc() };
    if (b.name !== undefined) {
      const name = clip(b.name, 120);
      if (name.length < 2) return json(res, { error: 'name required' }, 400);
      sets.name = name;
    }
    for (const key of ['staff_user', 'contact_name', 'phone', 'whatsapp', 'email', 'governorate', 'fulfillment_method', 'payment_terms', 'return_policy', 'notes'] as const) {
      if (b[key] !== undefined) sets[key] = clip(b[key], key === 'notes' ? 1000 : 300);
    }
    if (b.address !== undefined) sets.address = clip(b.address, 300);
    if (b.status !== undefined) {
      const status = String(b.status);
      if (!(SUPPLIER_STATUSES as readonly string[]).includes(status)) return json(res, { error: 'bad status' }, 400);
      sets.status = status;
    }
    if (b.coverage !== undefined) {
      sets.coverage = Array.isArray(b.coverage) ? b.coverage.map((g: unknown) => clip(g, 60)).filter(Boolean).slice(0, 40) : [];
    }
    if (b.avg_prep_hours !== undefined) sets.avg_prep_hours = num(b.avg_prep_hours, 24);
    if (b.reliability !== undefined) sets.reliability = Math.min(100, num(b.reliability, 100));
    const r = await Supplier.updateOne({ id }, { $set: sets });
    if (!r.matchedCount) return json(res, { error: 'not found' }, 404);
    return json(res, { ok: true });
  });

  // ---- the products a supplier can ship ----
  app.get('/api/admin/suppliers/products', async (req, res) => {
    if (!(await area(req, env, 'products'))) return json(res, { error: 'unauthorized' }, 401);
    const q = query(req);
    const filter: Record<string, unknown> = {};
    if (Number(q.supplier_id)) filter.supplier_id = Number(q.supplier_id);
    if (Number(q.product_id)) filter.product_id = Number(q.product_id);
    const rows: any[] = await SupplierProduct.find(filter).sort({ id: -1 }).limit(500).lean();
    return json(res, { links: rows.map(strip) });
  });

  app.post('/api/admin/suppliers/products', async (req, res) => {
    if (!(await owner(req, env))) return json(res, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(res, { error: 'bad json' }, 400);
    const supplierId = Number(b.supplier_id) || 0;
    const productId = Number(b.product_id) || 0;
    if (!supplierId || !productId) return json(res, { error: 'supplier_id and product_id required' }, 400);
    const supplier = await Supplier.findOne({ id: supplierId }).select('id').lean();
    if (!supplier) return json(res, { error: 'supplier not found' }, 404);
    const product = await Product.findOne({ id: productId }).select('id').lean();
    if (!product) return json(res, { error: 'product not found' }, 404);
    const availability = String(b.availability || 'confirmation_required');
    if (!(SUPPLIER_AVAILABILITY as readonly string[]).includes(availability)) return json(res, { error: 'bad availability' }, 400);
    const variantId = b.variant_id === null || b.variant_id === undefined || b.variant_id === '' ? null : Number(b.variant_id);
    const now = nowUtc();
    const existing: any = await SupplierProduct.findOne({ supplier_id: supplierId, product_id: productId, variant_id: variantId }).lean();
    const sets = {
      supplier_sku: clip(b.supplier_sku, 80),
      cost_price: num(b.cost_price),
      availability,
      min_qty: Math.max(1, num(b.min_qty, 1)),
      prep_hours: numOrNull(b.prep_hours),
      quality_status: clip(b.quality_status, 30) || 'ok',
      is_primary: b.is_primary ? 1 : 0,
      last_price_at: now,
      last_stock_check_at: now,
      notes: clip(b.notes, 500),
      updated_at: now,
    };
    if (existing) {
      await SupplierProduct.updateOne({ id: existing.id }, { $set: sets });
      if (sets.is_primary) {
        await SupplierProduct.updateMany({ product_id: productId, variant_id: variantId, id: { $ne: existing.id } }, { $set: { is_primary: 0 } });
      }
      return json(res, { ok: true, id: existing.id, updated: true });
    }
    const id = await nextId('supplier_products');
    await SupplierProduct.create({
      id, supplier_id: supplierId, product_id: productId, variant_id: variantId, ...sets, created_at: now,
    });
    if (sets.is_primary) {
      await SupplierProduct.updateMany({ product_id: productId, variant_id: variantId, id: { $ne: id } }, { $set: { is_primary: 0 } });
    }
    return json(res, { ok: true, id, updated: false });
  });

  // A supplier confirming what it actually has right now.
  app.post('/api/admin/suppliers/availability', async (req, res) => {
    if (!(await area(req, env, 'products'))) return json(res, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(res, { error: 'bad json' }, 400);
    const list = Array.isArray(b.lines) ? b.lines : [];
    if (!list.length || list.length > 500) return json(res, { error: 'lines required' }, 400);
    const now = nowUtc();
    let updated = 0;
    for (const line of list) {
      const id = Number(line?.id) || 0;
      const availability = String(line?.availability || '');
      if (!id || !(SUPPLIER_AVAILABILITY as readonly string[]).includes(availability)) continue;
      const r = await SupplierProduct.updateOne({ id }, { $set: { availability, last_stock_check_at: now, updated_at: now } });
      updated += r.matchedCount;
    }
    return json(res, { ok: true, updated });
  });

  // ---- assigning a confirmed order ----
  app.get('/api/admin/assign', async (req, res) => {
    if (!(await area(req, env, 'orders'))) return json(res, { error: 'unauthorized' }, 401);
    const orderId = Number(query(req).order_id) || 0;
    if (!orderId) return json(res, { error: 'order_id required' }, 400);
    const order: any = await Order.findOne({ id: orderId }).select('id code status governorate').lean();
    if (!order) return json(res, { error: 'not found' }, 404);
    const plan = await assignment.plan(orderId);
    if (!plan) return json(res, { error: 'not found' }, 404);
    const existing: any[] = await FulfillmentRequest.find({ order_id: orderId }).lean();
    return json(res, { order, plan, existing: existing.map(strip) });
  });

  app.post('/api/admin/assign', async (req, res) => {
    const staff = await area(req, env, 'orders');
    if (!staff) return json(res, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(res, { error: 'bad json' }, 400);
    const orderId = Number(b.order_id) || 0;
    if (!orderId) return json(res, { error: 'order_id required' }, 400);
    const manual: Record<number, number> = {};
    if (b.manual && typeof b.manual === 'object') {
      for (const [productId, supplierId] of Object.entries(b.manual as Record<string, unknown>)) {
        const p = Number(productId);
        const s = Number(supplierId);
        if (p && s) manual[p] = s;
      }
    }
    const r = await assignment.assign(orderId, String(staff.user || 'staff'), manual);
    return json(res, r.body, r.status);
  });

  // ---- supplier money (owner only: this is the finance surface) ----
  app.get('/api/admin/suppliers/statement', async (req, res) => {
    if (!(await owner(req, env))) return json(res, { error: 'unauthorized' }, 401);
    const q = query(req);
    const supplierId = Number(q.supplier_id) || 0;
    if (!supplierId) return json(res, { error: 'supplier_id required' }, 400);
    const from = q.from ? clip(q.from, 30) : null;
    const to = q.to ? clip(q.to, 30) : null;
    const statement = await settlement.statement(supplierId, from, to);
    if (!statement) return json(res, { error: 'not found' }, 404);
    return json(res, statement);
  });

  app.post('/api/admin/suppliers/invoices', async (req, res) => {
    if (!(await owner(req, env))) return json(res, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(res, { error: 'bad json' }, 400);
    const supplierId = Number(b.supplier_id) || 0;
    if (!supplierId) return json(res, { error: 'supplier_id required' }, 400);
    const r = await settlement.createInvoice(supplierId, b.from ? clip(b.from, 30) : null, b.to ? clip(b.to, 30) : null, 'owner', b.number ? clip(b.number, 40) : undefined);
    return json(res, r.body, r.status);
  });

  app.post('/api/admin/suppliers/invoices/pay', async (req, res) => {
    if (!(await owner(req, env))) return json(res, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(res, { error: 'bad json' }, 400);
    const id = Number(b.id) || 0;
    if (!id) return json(res, { error: 'id required' }, 400);
    const r = await settlement.recordPayment(id, Number(b.amount) || 0, 'owner', clip(b.note, 200));
    return json(res, r.body, r.status);
  });
}
