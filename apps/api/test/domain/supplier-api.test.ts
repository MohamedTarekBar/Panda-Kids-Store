import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, UA, type TestContext } from '../helpers.js';
import { makeStaffToken } from '../../src/lib/live.js';
import { Order, OrderItem, Product, Staff, nextId, nowUtc } from '../../src/models.js';
import { SupplierProduct } from '../../src/supplierModels.js';

let ctx: TestContext;
let ownerH: Record<string, string>, agentH: Record<string, string>, vendorH: Record<string, string>;
let supplierId = 0;

beforeAll(async () => {
  ctx = await makeApp();
  const secret = process.env.TOKEN_SECRET!;
  await Staff.create([
    { id: 1, username: 'admin', role: 'owner', active: 1, display_name: 'Owner' },
    { id: 2, username: 'agent1', role: 'orders', active: 1, display_name: 'Agent' },
    { id: 3, username: 'shop1', role: 'vendor', active: 1, display_name: 'Shop' },
  ]);
  const h = (token: string) => ({ 'user-agent': UA, authorization: 'Bearer ' + token, 'content-type': 'application/json' });
  ownerH = h(await makeStaffToken(secret, 'admin', 'owner'));
  agentH = h(await makeStaffToken(secret, 'agent1', 'orders'));
  vendorH = h(await makeStaffToken(secret, 'shop1', 'vendor'));
  const now = nowUtc();
  await Order.create({ id: 500, code: 'P-API-1', status: 'confirmed', governorate: 'القاهرة', total: 100, created_at: now });
  await OrderItem.create({ id: 900, order_id: 500, product_id: 1, name: 'منتج اختبار', qty: 1, price: 100 });
  await Order.create({ id: 501, code: 'P-API-2', status: 'new', governorate: 'القاهرة', total: 100, created_at: now });
  await OrderItem.create({ id: 901, order_id: 501, product_id: 1, name: 'منتج اختبار', qty: 1, price: 100 });
});

afterAll(async () => { await tearDown(ctx); });

const call = (method: string, url: string, headers: Record<string, string>, payload?: unknown) =>
  ctx.app.inject({ method: method as never, url, headers, payload: payload as never });

describe('supplier admin API', () => {
  it('only lets the owner create a supplier', async () => {
    const denied = await call('POST', '/api/admin/suppliers', vendorH, { name: 'مورد' });
    expect(denied.statusCode).toBe(401);
    const r = await call('POST', '/api/admin/suppliers', ownerH, {
      name: 'مورد القاهرة', phone: '01000000000', governorate: 'القاهرة', coverage: ['القاهرة'], reliability: 90,
    });
    expect(r.statusCode).toBe(200);
    const body = JSON.parse(r.body);
    expect(body.ok).toBe(true);
    supplierId = body.id;
    expect(supplierId).toBeGreaterThan(0);
  });

  it('rejects a supplier without a name', async () => {
    const r = await call('POST', '/api/admin/suppliers', ownerH, { name: ' ' });
    expect(r.statusCode).toBe(400);
  });

  it('links a product to the supplier with its cost and availability', async () => {
    const r = await call('POST', '/api/admin/suppliers/products', ownerH, {
      supplier_id: supplierId, product_id: 1, cost_price: 60, availability: 'available', is_primary: true, prep_hours: 12,
    });
    expect(r.statusCode).toBe(200);
    const link = await SupplierProduct.findOne({ supplier_id: supplierId, product_id: 1 }).lean();
    expect(link!.cost_price).toBe(60);
    expect(link!.is_primary).toBe(1);
  });

  it('rejects an unknown availability value', async () => {
    const r = await call('POST', '/api/admin/suppliers/products', ownerH, {
      supplier_id: supplierId, product_id: 1, availability: 'maybe',
    });
    expect(r.statusCode).toBe(400);
  });

  it('never exposes supplier cost on the public catalogue', async () => {
    const r = await call('GET', '/api/products', { 'user-agent': UA });
    expect(r.statusCode).toBe(200);
    expect(r.body).not.toContain('cost_price');
    expect(r.body).not.toContain('supplier_id');
  });

  it('shows the assignment plan to an orders agent', async () => {
    const r = await call('GET', '/api/admin/assign?order_id=500', agentH);
    expect(r.statusCode).toBe(200);
    const body = JSON.parse(r.body);
    expect(body.plan.groups.length).toBe(1);
    expect(body.plan.groups[0].supplier_id).toBe(supplierId);
    expect(body.plan.split).toBe(false);
  });

  it('assigns a confirmed order and refuses an unconfirmed one', async () => {
    const ok = await call('POST', '/api/admin/assign', agentH, { order_id: 500 });
    expect(ok.statusCode).toBe(200);
    expect(JSON.parse(ok.body).requests.length).toBe(1);
    const no = await call('POST', '/api/admin/assign', agentH, { order_id: 501 });
    expect(no.statusCode).toBe(409);
    expect(JSON.parse(no.body).error).toBe('not_assignable');
  });

  it('updates availability in bulk and stamps the check time', async () => {
    const link = await SupplierProduct.findOne({ supplier_id: supplierId, product_id: 1 }).lean();
    const denied = await call('POST', '/api/admin/suppliers/availability', agentH, { lines: [{ id: 1, availability: 'low_stock' }] });
    expect(denied.statusCode).toBe(401); // availability is an inventory action, not an orders one
    const r = await call('POST', '/api/admin/suppliers/availability', ownerH, {
      lines: [{ id: link!.id, availability: 'low_stock' }],
    });
    expect(r.statusCode).toBe(200);
    expect(JSON.parse(r.body).updated).toBe(1);
    const after = await SupplierProduct.findOne({ id: link!.id }).lean();
    expect(after!.availability).toBe('low_stock');
  });

  it('keeps one primary supplier per product', async () => {
    const r = await call('POST', '/api/admin/suppliers', ownerH, { name: 'مورد بديل' });
    const second = JSON.parse(r.body).id;
    await call('POST', '/api/admin/suppliers/products', ownerH, {
      supplier_id: second, product_id: 1, cost_price: 70, availability: 'available', is_primary: true,
    });
    const rows: any[] = await SupplierProduct.find({ product_id: 1 }).lean();
    expect(rows.filter((x) => x.is_primary).length).toBe(1);
    expect(rows.find((x) => x.is_primary)!.supplier_id).toBe(second);
  });

  it('keeps the product catalogue untouched by supplier data', async () => {
    const p = await Product.findOne({ id: 1 }).lean();
    expect(p!.price).toBe(100);
    expect(await Product.countDocuments({})).toBe(1);
    expect(await nextId('suppliers')).toBeGreaterThan(0);
  });
});

describe('supplier money API', () => {
  it('keeps the finance surface to the owner', async () => {
    const agent = await call('GET', `/api/admin/suppliers/statement?supplier_id=${supplierId}`, agentH);
    expect(agent.statusCode).toBe(401);
    const ownerRes = await call('GET', `/api/admin/suppliers/statement?supplier_id=${supplierId}`, ownerH);
    expect(ownerRes.statusCode).toBe(200);
    const body = JSON.parse(ownerRes.body);
    expect(body.supplier.id).toBe(supplierId);
    expect(body.delivered_total).toBe(0); // nothing delivered yet
    expect(body.outstanding).toBe(0);
  });

  it('refuses an invoice for a period with no delivered orders', async () => {
    const r = await call('POST', '/api/admin/suppliers/invoices', ownerH, { supplier_id: supplierId });
    expect(r.statusCode).toBe(409);
    expect(JSON.parse(r.body).error).toBe('nothing_delivered_in_period');
  });

  it('answers 404 for a supplier that does not exist', async () => {
    const r = await call('GET', '/api/admin/suppliers/statement?supplier_id=99999', ownerH);
    expect(r.statusCode).toBe(404);
  });
});
