// Admin API: the product catalogue (list/create/update/hide/restore) with variants and cost privacy.
import type { FastifyInstance } from 'fastify';
import { Product, ProductVariant, Setting, Staff, nextId, nowUtc } from '../../models.js';
import { heldMap } from '../../lib/live.js';
import { area, body, json, qid, writer, type Env } from './_shared.js';

const TEXT_FIELDS = [
  'name', 'category', 'subcategory', 'description', 'short_description', 'brand', 'gender', 'collection', 'material',
  'fabric_type', 'gsm', 'fit_type', 'style', 'sleeve_type', 'neckline', 'length', 'pattern', 'season', 'occasion',
  'closure_type', 'stretchability', 'transparency', 'care_instructions', 'origin', 'supplier', 'seo_title',
  'seo_description', 'sku',
];
const NUM_FIELDS = ['price', 'old_price', 'cost_price', 'direct_cost', 'target_markup', 'target_margin', 'weight', 'low_stock_threshold'];
const BOOL_FIELDS = ['is_featured', 'is_best_seller', 'is_new_arrival'];
const OWNER_ONLY = ['cost_price', 'direct_cost', 'target_markup', 'target_margin', 'supplier'];
const ALL_COLS = [...TEXT_FIELDS, ...NUM_FIELDS, ...BOOL_FIELDS, 'sizes', 'tags', 'image_url', 'images', 'color_images', 'cutout_image', 'stock', 'currency', 'size_guide'];

const slugify = (s: unknown) =>
  String(s || '').trim().toLowerCase()
    .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/[^\w\u0600-\u06ff]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);

const num = (v: unknown) => (v === null || v === '' || v === undefined ? null : Number(v));

function fields(b: Record<string, any>) {
  const o: Record<string, unknown> = {};
  for (const k of TEXT_FIELDS) o[k] = b[k] === undefined || b[k] === null ? null : String(b[k]).trim().slice(0, k === 'description' ? 2000 : 300) || null;
  for (const k of NUM_FIELDS) o[k] = num(b[k]);
  for (const k of BOOL_FIELDS) o[k] = b[k] ? 1 : 0;
  o.sizes = JSON.stringify(Array.isArray(b.sizes) ? b.sizes.map((s: unknown) => String(s).slice(0, 10)).slice(0, 12) : []);
  o.tags = JSON.stringify(Array.isArray(b.tags) ? b.tags.map((s: unknown) => String(s).slice(0, 40)).slice(0, 20) : []);
  o.image_url = String(b.image_url || '').trim().slice(0, 500);
  o.cutout_image = String(b.cutout_image || '').trim().slice(0, 500);
  o.images = JSON.stringify((Array.isArray(b.images) ? b.images : []).map((u: unknown) => String(u).trim().slice(0, 500)).filter(Boolean).slice(0, 10));
  o.color_images = JSON.stringify((() => {
    const ci = b.color_images;
    if (!ci || typeof ci !== 'object' || Array.isArray(ci)) return {};
    const out: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(ci)) {
      const arr = (Array.isArray(v) ? v : []).map((u) => String(u).trim().slice(0, 500)).filter(Boolean).slice(0, 8);
      if (String(k).trim() && arr.length) out[String(k).trim().slice(0, 40)] = arr;
    }
    return out;
  })());
  o.stock = b.stock === null || b.stock === '' || b.stock === undefined ? null : Math.max(0, Number(b.stock) || 0);
  o.currency = String(b.currency || 'EGP').trim().slice(0, 8) || 'EGP';
  o.size_guide = JSON.stringify(Array.isArray(b.size_guide)
    ? b.size_guide.slice(0, 20).map((r: any) => ({
        size: String(r.size || '').slice(0, 10), chest: r.chest ?? null, shoulder: r.shoulder ?? null,
        body_length: r.body_length ?? null, sleeve_length: r.sleeve_length ?? null, waist: r.waist ?? null,
        hip: r.hip ?? null, inseam: r.inseam ?? null, unit: String(r.unit || 'cm').slice(0, 6),
        fit_notes: String(r.fit_notes || '').slice(0, 200),
      })).filter((r: any) => r.size)
    : []);
  return o;
}

const colsFor = (role: string) => (role === 'owner' ? ALL_COLS : ALL_COLS.filter((c) => !OWNER_ONLY.includes(c)));

/** Vendor upload rules: enforced server-side so a vendor product can never be submitted half-empty. */
function vendorProblems(f: Record<string, any>, b: Record<string, any>): string[] {
  const miss: string[] = [];
  if (!f.name) miss.push('اسم المنتج');
  if (!f.category) miss.push('القسم');
  if (!(f.price > 0)) miss.push('السعر');
  const imgSet = new Set<string>();
  if (f.image_url) imgSet.add(f.image_url);
  try { for (const u of JSON.parse(f.images || '[]')) imgSet.add(u); } catch { /* ignore */ }
  try { for (const arr of Object.values(JSON.parse(f.color_images || '{}'))) for (const u of arr as string[]) imgSet.add(u); } catch { /* ignore */ }
  if (imgSet.size < 1) miss.push('صورة واحدة على الأقل');
  const vars = Array.isArray(b.variants) ? b.variants : [];
  const colors = new Set(vars.map((v: any) => String(v.color || '').trim()).filter(Boolean));
  try { for (const k of Object.keys(JSON.parse(f.color_images || '{}'))) colors.add(k); } catch { /* ignore */ }
  if (!colors.size) miss.push('لون واحد على الأقل');
  const sizes = new Set(vars.map((v: any) => String(v.size || '').trim()).filter(Boolean));
  try { for (const s of JSON.parse(f.sizes || '[]')) sizes.add(s); } catch { /* ignore */ }
  if (!sizes.size) miss.push('مقاس واحد على الأقل');
  const vStock = vars.reduce((s: number, v: any) => s + Math.max(0, Number(v.stock) || 0), 0);
  const totalStock = vars.length ? vStock : f.stock ?? 0;
  if (!(totalStock > 0)) miss.push('المخزون المتاح (أكبر من صفر)');
  return miss;
}

/** Product codes continue the live series (P-1001, P-1002, ...), stored in settings. */
export async function nextProductCode(): Promise<string> {
  const row: any = await Setting.findOne({ key: 'product_code_next' }).lean();
  const n = Number(row?.value) || 1001;
  await Setting.updateOne({ key: 'product_code_next' }, { $set: { value: String(n + 1) } }, { upsert: true });
  return `P-${n}`;
}

async function replaceVariants(pid: number, variants: unknown) {
  if (!Array.isArray(variants)) return;
  await ProductVariant.deleteMany({ product_id: pid });
  for (const v of variants.slice(0, 200) as any[]) {
    const color = String(v.color || '').trim().slice(0, 40);
    const size = String(v.size || '').trim().slice(0, 20);
    if (!color && !size) continue;
    await ProductVariant.create({
      id: await nextId('product_variants'), product_id: pid, color: color || 'أساسي',
      color_hex: String(v.color_hex || '').slice(0, 9) || null, size: size || 'موحد',
      sku: String(v.sku || '').trim().slice(0, 60) || null,
      price_override: v.price_override === null || v.price_override === '' || v.price_override === undefined ? null : Number(v.price_override),
      stock: Math.max(0, Number(v.stock) || 0), barcode: String(v.barcode || '').slice(0, 60) || null,
      image_url: String(v.image_url || '').trim().slice(0, 500) || null, active: v.active === false ? 0 : 1,
    });
  }
}

async function attachComputed(products: any[], isOwner: boolean) {
  const H = await heldMap();
  const variants: any[] = await ProductVariant.find({}).sort({ id: 1 }).lean();
  const staffRows: any[] = await Staff.find({}).select('username display_name').lean();
  const displayByUser = new Map(staffRows.map((s) => [String(s.username).toLowerCase(), s.display_name || s.username]));
  const byP = new Map<number, any[]>();
  for (const v of variants) {
    const { product_id, ...rest } = v;
    if (!byP.has(product_id)) byP.set(product_id, []);
    byP.get(product_id)!.push(rest);
  }
  for (const p of products) {
    p.vendor_name = p.vendor ? displayByUser.get(String(p.vendor).toLowerCase()) || p.vendor : null;
    p.variants = byP.get(p.id) || [];
    for (const v of p.variants) v.reserved = H.v[v.id] || 0;
    p.reserved = p.variants.length ? p.variants.reduce((t: number, v: any) => t + (v.active ? v.reserved : 0), 0) : H.p[p.id] || 0;
    p.discount_pct = p.old_price && p.price && p.old_price > p.price ? Math.round(((p.old_price - p.price) / p.old_price) * 100) : null;
    if (p.variants.length) p.stock = p.variants.reduce((s: number, v: any) => s + (v.active ? v.stock : 0), 0);
    if (!isOwner) {
      delete p.cost_price;
      delete p.supplier;
      delete p.profit_margin;
    } else {
      p.profit_margin = p.cost_price != null && p.price ? Math.round(((p.price - p.cost_price) / p.price) * 100) : null;
    }
    try { p.tags = JSON.parse(p.tags || '[]'); } catch { p.tags = []; }
    try { p.color_images = JSON.parse(p.color_images || '{}'); } catch { p.color_images = {}; }
    try { p.size_guide = JSON.parse(p.size_guide || '[]'); } catch { p.size_guide = []; }
    try { p.images = JSON.parse(p.images || '[]'); } catch { p.images = []; }
    try { p.sizes = JSON.parse(p.sizes || '[]'); } catch { p.sizes = []; }
  }
  return products;
}

const strip = (o: any) => {
  const { _id, __v, ...rest } = o;
  return rest;
};

export async function productsAdminRoutes(app: FastifyInstance, env: Env) {
  // GET /api/admin/products
  app.get('/api/admin/products', async (req, reply) => {
    const a = await area(req, env, 'products');
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    try {
      const filter: Record<string, unknown> = { status: { $ne: 'archived' } };
      if (a.role === 'vendor') filter.vendor = a.user;
      const rows: any[] = await Product.find(filter).sort({ active: -1, id: 1 }).lean();
      return json(reply, { products: await attachComputed(rows.map(strip), a.role === 'owner') });
    } catch {
      return json(reply, { error: 'db unavailable' }, 503);
    }
  });

  // POST /api/admin/products
  app.post('/api/admin/products', async (req, reply) => {
    const a = await area(req, env, 'products');
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const f = fields(b);
    if (!f.name || !f.category) return json(reply, { error: 'name and category required' }, 400);
    const isV = a.role === 'vendor';
    if (isV) {
      const miss = vendorProblems(f, b);
      if (miss.length) return json(reply, { error: 'incomplete', missing: miss }, 400);
      f.is_featured = 0;
      f.is_best_seller = 0;
    }
    try {
      const code = await nextProductCode();
      const slug = `${(b.slug || slugify(f.name) || 'product') + '-' + code.toLowerCase()}`;
      const id = await nextId('products');
      const row: Record<string, unknown> = {
        id, code, slug, sku: f.sku || code, created_by: a.user, created_at: nowUtc(), updated_at: nowUtc(),
        published_at: b.active === false || isV ? null : nowUtc(), vendor: isV ? a.user : null,
        status: isV ? 'pending' : 'live', active: 1,
      };
      for (const c of colsFor(a.role)) row[c] = f[c];
      await Product.create(row);
      await replaceVariants(id, b.variants);
      return json(reply, { ok: true, id, code, slug, sku: f.sku || code }, 201);
    } catch {
      return json(reply, { error: 'db unavailable' }, 503);
    }
  });

  // PUT /api/admin/products
  app.put('/api/admin/products', async (req, reply) => {
    const a = await area(req, env, 'products');
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const id = Number(b.id);
    if (!id) return json(reply, { error: 'id required' }, 400);
    const f = fields(b);
    if (!f.name || !f.category) return json(reply, { error: 'name and category required' }, 400);
    const isV = a.role === 'vendor';
    try {
      const own: any = await Product.findOne({ id }).lean();
      if (isV) {
        if (!own || own.vendor !== a.user) return json(reply, { error: 'not found' }, 404);
        const miss = vendorProblems(f, b);
        if (miss.length) return json(reply, { error: 'incomplete', missing: miss }, 400);
        f.is_featured = 0;
        f.is_best_seller = 0;
      }
      if (!own) return json(reply, { error: 'not found' }, 404);
      const sets: Record<string, unknown> = { updated_at: nowUtc() };
      for (const c of colsFor(a.role)) sets[c] = f[c];
      if (isV) {
        sets.status = 'pending';
        sets.reject_reason = null;
      }
      await Product.updateOne({ id }, { $set: sets });
      await replaceVariants(id, b.variants);
      return json(reply, { ok: true });
    } catch {
      return json(reply, { error: 'db unavailable' }, 503);
    }
  });

  // PATCH /api/admin/products - hide/show (single or bulk) and vendor re-submission
  app.patch('/api/admin/products', async (req, reply) => {
    const a = await area(req, env, 'products');
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    try {
      if (a.role === 'vendor') {
        const own: any = await Product.findOne({ id: Number(b.id) }).lean();
        if (!own || own.vendor !== a.user) return json(reply, { error: 'not found' }, 404);
        if (b.active) await Product.updateOne({ id: own.id }, { $set: { active: 1, status: 'pending', reject_reason: null } });
        else await Product.updateOne({ id: own.id }, { $set: { active: 0 } });
        return json(reply, { ok: true });
      }
      if (Array.isArray(b.ids) && !b.id) {
        const ids = [...new Set(b.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0))].slice(0, 500);
        if (b.active) {
          await Product.updateMany({ id: { $in: ids }, published_at: null }, { $set: { active: 1, published_at: nowUtc() } });
          await Product.updateMany({ id: { $in: ids }, published_at: { $ne: null } }, { $set: { active: 1 } });
        } else {
          await Product.updateMany({ id: { $in: ids } }, { $set: { active: 0 } });
        }
        return json(reply, { ok: true, changed: ids.length });
      }
      const id = Number(b.id);
      if (!id) return json(reply, { error: 'id required' }, 400);
      if (b.active) {
        const cur: any = await Product.findOne({ id }).lean();
        await Product.updateOne({ id }, { $set: { active: 1, published_at: cur?.published_at || nowUtc() } });
      } else {
        await Product.updateOne({ id }, { $set: { active: 0 } });
      }
      return json(reply, { ok: true });
    } catch {
      return json(reply, { error: 'db unavailable' }, 503);
    }
  });

  // DELETE /api/admin/products?id= - soft delete
  app.delete('/api/admin/products', async (req, reply) => {
    const a = await area(req, env, 'products');
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const id = qid(req);
    if (!id) return json(reply, { error: 'id required' }, 400);
    try {
      if (a.role === 'vendor') {
        const own: any = await Product.findOne({ id }).lean();
        if (!own || own.vendor !== a.user) return json(reply, { error: 'not found' }, 404);
      }
      await Product.updateOne({ id }, { $set: { active: 0 } });
      return json(reply, { ok: true });
    } catch {
      return json(reply, { error: 'db unavailable' }, 503);
    }
  });

  // GET /api/admin/inventory - stock and undelivered demand per product
  app.get('/api/admin/inventory', async (req, reply) => {
    const a = await area(req, env, 'products');
    const b = await area(req, env, 'orders');
    if (!a && !b) return json(reply, { error: 'unauthorized' }, 401);
    const who = (a || b)!;
    const qp = (req.query ?? {}) as Record<string, any>;
    const pid = Number(qp.product_id || 0);
    try {
      const filter: Record<string, unknown> = { active: 1 };
      if (who.role === 'vendor') filter.vendor = who.user;
      const products: any[] = await Product.find(filter).sort({ id: -1 }).select('id name stock vendor').lean();
      const { Order, OrderItem } = await import('../../models.js');
      const pending = await OrderItem.aggregate([
        { $lookup: { from: 'orders', localField: 'order_id', foreignField: 'id', as: 'o' } },
        { $unwind: '$o' },
        { $match: { 'o.status': { $in: ['new', 'confirmed', 'shipped'] } } },
        { $group: { _id: '$product_id', qty: { $sum: '$qty' } } },
      ]);
      const pendingBy = new Map(pending.map((p) => [p._id, p.qty]));
      const out = products.map((p) => ({ id: p.id, name: p.name, stock: p.stock, pending: pendingBy.get(p.id) || 0 }));
      let movements: any[] = [];
      if (pid) {
        if (who.role === 'vendor') {
          const own: any = await Product.findOne({ id: pid }).lean();
          if (!own || own.vendor !== who.user) return json(reply, { error: 'not found' }, 404);
        }
        const { InventoryMovement } = await import('../../models.js');
        movements = (await InventoryMovement.find({ product_id: pid }).sort({ id: -1 }).limit(50).lean())
          .map((m) => ({ delta: m.delta, reason: m.reason, order_id: m.order_id, note: m.note, by: m.by, created_at: m.created_at }));
      }
      void Order;
      return json(reply, { products: out, movements });
    } catch {
      return json(reply, { error: 'db unavailable' }, 503);
    }
  });
}
