// Admin API: product image import, Excel bulk import, Telegram pull (disabled on live), CSV exports.
// Ported from live functions/api/admin/{product-import,products/import,telegram/pull,export,exports}.js.
import type { FastifyInstance } from 'fastify';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Customer, Image, Order, OrderItem, Product, ProductVariant, Staff, VendorSettlement, ActivityLog, Expense, ExpenseCategory, nextId, nowUtc } from '../../models.js';
import { logActivity } from '../../lib/live.js';
import { nextProductCode } from './products.js';
import { area, auth, body, json, owner, query, writer, type Env } from './_shared.js';

const MAX_BYTES = 2.2 * 1024 * 1024;
const MAX_IMG = 3 * 1024 * 1024;
const privateHost = (h: string) => {
  h = String(h || '').toLowerCase();
  return !h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || isIP(h) > 0 || h.includes(':') || h.startsWith('[');
};
/** Refuse hosts that resolve to private or loopback addresses (SSRF guard, stricter than the live check). */
async function resolvesPrivate(host: string): Promise<boolean> {
  try {
    const all = await lookup(host, { all: true });
    return all.some((a) => /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1|fc|fd|fe80)/i.test(a.address));
  } catch { return true; }
}
function sniff(b: Buffer): string {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp';
  return '';
}
async function saveImage(ct: string, buf: Buffer): Promise<string> {
  const id = await nextId('images');
  await Image.create({ id, content_type: ct, data: buf.toString('base64'), created_at: nowUtc() });
  return `/api/img/${id}`;
}
const splitList = (s: unknown) => String(s ?? '').split(/[،,]/).map((x) => x.trim()).filter(Boolean);
const slugify = (s: string) => String(s || '').trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\w\u0600-\u06ff]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);

async function storeImage(url: unknown): Promise<string | null> {
  const u = String(url || '').trim();
  if (!u) return null;
  if (u.startsWith('/api/img/')) return u;
  if (!/^https?:\/\//i.test(u)) return null;
  try {
    const p = new URL(u);
    if (privateHost(p.hostname) || (await resolvesPrivate(p.hostname))) return null;
    const r = await fetch(u, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    const ct = (r.headers.get('content-type') || '').split(';')[0].toLowerCase();
    if (!/^image\/(jpeg|jpg|png|webp|gif)$/.test(ct)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > MAX_IMG) return null;
    return await saveImage(ct === 'image/jpg' ? 'image/jpeg' : ct, buf);
  } catch { return null; }
}

// ---- CSV helpers (UTF-8 BOM so Excel opens Arabic; formula guard) ----
const cell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
};
const raw = (v: string) => ({ __raw: 1, v });
const ph = (v: unknown) => raw(v ? '="' + String(v).replace(/"/g, '') + '"' : '""');
const csvBody = (head: string[], rows: any[][]) =>
  '\ufeff' + [head.map(cell).join(','), ...rows.map((r) => r.map((x) => (x && x.__raw ? x.v : cell(x))).join(','))].join('\r\n');
const STATUSES = ['new', 'confirmed', 'shipped', 'delivered', 'returned_shipment', 'returned_customer', 'returned', 'canceled'];
const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const fmtFreq = (x: unknown) => x ?? '';

export async function importsAdminRoutes(app: FastifyInstance, env: Env) {
  app.post('/api/admin/product-import', async (req, reply) => {
    const a = await writer(req, env, 'products');
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    if (b.action === 'log') {
      await logActivity(a.user, a.role, 'product', 'excel_import', 'products', String(b.summary || '').slice(0, 300)).catch(() => {});
      return json(reply, { ok: true });
    }
    if (b.action !== 'image') return json(reply, { error: 'bad action' }, 400);
    let u: URL;
    try { u = new URL(String(b.url || '').trim()); } catch { return json(reply, { error: 'bad_url' }, 400); }
    if (u.protocol !== 'https:' || privateHost(u.hostname) || u.username || u.password || (await resolvesPrivate(u.hostname))) return json(reply, { error: 'bad_url' }, 400);
    try {
      const r = await fetch(u.toString(), { redirect: 'follow', signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PandaKidsImport/1.0)', Accept: 'image/*' } });
      if (!r.ok) return json(reply, { error: 'fetch_failed', status: r.status }, 422);
      if (privateHost(new URL(r.url).hostname)) return json(reply, { error: 'bad_url' }, 400);
      if (Number(r.headers.get('content-length') || 0) > MAX_BYTES) return json(reply, { error: 'too_large' }, 422);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > MAX_BYTES) return json(reply, { error: 'too_large' }, 422);
      const ct = sniff(buf);
      if (!ct) return json(reply, { error: 'not_image' }, 422);
      return json(reply, { ok: true, url: await saveImage(ct, buf) }, 201);
    } catch { return json(reply, { error: 'fetch_failed' }, 422); }
  });

  // Telegram intake was switched off on live (the bot only sends order notifications).
  app.post('/api/admin/telegram/pull', async (_req, reply) =>
    json(reply, { error: 'disabled', message: 'تم إيقاف استقبال رسائل البوت. البوت يرسل إلى قناة الطلبات فقط.' }, 410));

  app.post('/api/admin/products/import', async (req, reply) => {
    const a = await area(req, env, 'products');
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const rows: any[] = Array.isArray(b.rows) ? b.rows.slice(0, 6) : [];
    if (!rows.length) return json(reply, { error: 'no rows' }, 400);
    const errors: { row: number; msg: string }[] = [], codes: string[] = [];
    let created = 0;
    const isV = a.role === 'vendor';
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      const rowNo = i + 2;
      try {
        const name = String(r['اسم المنتج'] || '').trim().slice(0, 200);
        const category = String(r['القسم'] || '').trim();
        const price = r['السعر'] === '' || r['السعر'] == null ? null : Number(r['السعر']);
        if (!name) { errors.push({ row: rowNo, msg: 'اسم المنتج فاضي' }); continue; }
        if (!category) { errors.push({ row: rowNo, msg: 'القسم فاضي' }); continue; }
        if (price == null || isNaN(price)) { errors.push({ row: rowNo, msg: 'السعر مش رقم' }); continue; }
        const imgs: string[] = [];
        const pushImg = async (u: unknown) => { const x = await storeImage(u); if (x && !imgs.includes(x)) imgs.push(x); };
        await pushImg(r['صورة رئيسية']);
        for (const u of splitList(r['صور إضافية'])) await pushImg(u);
        const colorImages: Record<string, string[]> = {};
        for (const grp of String(r['صور الألوان'] || '').split('|')) {
          const parts = grp.split(/[:：]/);
          const cname = (parts.shift() || '').trim();
          const urls = splitList(parts.join(':'));
          if (!cname || !urls.length) continue;
          const stored: string[] = [];
          for (const u of urls) { const x = await storeImage(u); if (x) stored.push(x); }
          if (stored.length) colorImages[cname] = stored;
        }
        const cutout = await storeImage(r['صورة مقصوصة (اختياري)']);
        const colors = splitList(r['الألوان']), sizes = splitList(r['المقاسات']);
        const hexes: Record<string, string> = {};
        for (const pair of splitList(r['درجات الألوان (اختياري)'])) { const m = pair.split('='); if (m.length === 2) hexes[m[0].trim()] = m[1].trim().slice(0, 9); }
        const stockRaw = String(r['المخزون'] ?? '').trim();
        const stockPairs: Record<string, number> = {};
        let stockAll: number | null = null;
        if (/^\d+$/.test(stockRaw)) stockAll = Number(stockRaw);
        else for (const pair of splitList(stockRaw)) { const m = pair.split('='); if (m.length === 2) stockPairs[m[0].trim()] = Math.max(0, Number(m[1]) || 0); }
        if (isV) {
          const imgCount = new Set([...imgs, ...Object.values(colorImages).flat()]).size;
          if (imgCount < 1) { errors.push({ row: rowNo, msg: 'محتاج صورة واحدة على الأقل (عمود "صورة رئيسية")' }); continue; }
          if (!colors.length) { errors.push({ row: rowNo, msg: 'الألوان فاضية' }); continue; }
          if (!sizes.length) { errors.push({ row: rowNo, msg: 'المقاسات فاضية' }); continue; }
          const totalSt = Object.keys(stockPairs).length ? Object.values(stockPairs).reduce((x, y) => x + y, 0) : stockAll ?? 0;
          if (!(totalSt > 0)) { errors.push({ row: rowNo, msg: 'المخزون لازم يكون أكبر من صفر' }); continue; }
        }
        let code = String(r['كود المنتج (اختياري)'] || '').trim().slice(0, 20);
        if (code && (await Product.exists({ code }))) code = '';
        if (!code) code = await nextProductCode();
        const pid = await nextId('products');
        const num = (v: unknown) => (v === '' || v == null ? null : Number(v) || null);
        await Product.create({
          id: pid, code, slug: slugify(name) + '-' + code.toLowerCase(), sku: code, name, category,
          subcategory: String(r['القسم الفرعي'] || '').trim() || null, price, old_price: num(r['سعر قبل الخصم']),
          cost_price: isV ? null : num(r['التكلفة']), description: String(r['الوصف'] || '').trim().slice(0, 2000) || name,
          short_description: String(r['وصف قصير'] || '').trim().slice(0, 300) || null, image_url: imgs[0] || '',
          images: JSON.stringify(imgs), color_images: JSON.stringify(colorImages), cutout_image: cutout || '', sizes: JSON.stringify(sizes),
          stock: colors.length || sizes.length ? 0 : stockAll, currency: 'EGP', material: String(r['الخامة'] || '').trim().slice(0, 120) || null,
          origin: String(r['بلد الصنع'] || '').trim().slice(0, 60) || null,
          is_new_arrival: isV || String(r['وصل حديثًا (نعم/لا)'] || '').trim() === 'لا' ? 0 : 1, active: 1,
          created_at: nowUtc(), updated_at: nowUtc(), published_at: isV ? null : nowUtc(), vendor: isV ? a.user : null, status: isV ? 'pending' : 'live',
        });
        if (colors.length || sizes.length) {
          for (const c of colors.length ? colors : ['أساسي']) for (const s of sizes.length ? sizes : ['موحد']) {
            await ProductVariant.create({ id: await nextId('product_variants'), product_id: pid, color: c, color_hex: hexes[c] || null, size: s, sku: `${code}-${c}-${s}`.slice(0, 60), stock: stockPairs[`${c}/${s}`] ?? stockAll ?? 0, active: 1 });
          }
        }
        created++; codes.push(code);
      } catch { errors.push({ row: rowNo, msg: 'خطأ غير متوقع' }); }
    }
    return json(reply, { ok: true, created, codes, errors });
  });

  const csvReply = (reply: any, name: string, text: string) => {
    reply.header('Content-Disposition', `attachment; filename="${name}"`).header('Cache-Control', 'no-store');
    return reply.type('text/csv; charset=utf-8').send(text);
  };
  const itemsOf = async (ids: number[]) => {
    const all: any[] = await OrderItem.find({ order_id: { $in: ids } }).lean();
    const m = new Map<number, any[]>();
    for (const i of all) (m.get(i.order_id) || m.set(i.order_id, []).get(i.order_id)!).push(i);
    return m;
  };

  app.get('/api/admin/exports', async (req, reply) => {
    const a = await auth(req, env);
    if (!a) return reply.status(401).send('unauthorized');
    const q = query(req);
    const type = String(q.type || ''), term = String(q.q || '').trim().slice(0, 60);
    const from = String(q.from || '').slice(0, 10), to = String(q.to || '').slice(0, 10);
    const isOwner = a.role === 'owner';
    const day = new Date().toISOString().slice(0, 10);
    const rx = term ? new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;
    const inRange = (d: unknown) => { const s = String(d || '').slice(0, 10); return (!from || s >= from) && (!to || s <= to); };
    const canOrders = isOwner || a.role === 'orders';
    const canProducts = isOwner || a.role === 'products' || a.role === 'vendor';
    const out = (name: string, head: string[], rows: any[][]) => csvReply(reply, `panda-${name}-${day}.csv`, csvBody(head, rows));
    const no = () => reply.status(401).send('unauthorized');

    if (type === 'orders') {
      if (!canOrders) return no();
      let list: any[] = await Order.find(STATUSES.includes(String(q.status)) ? { status: q.status } : {}).sort({ created_at: -1, id: -1 }).lean();
      list = list.filter((o) => inRange(o.created_at) && (!rx || rx.test(o.code) || rx.test(o.phone || '') || rx.test(o.customer_name || ''))).slice(0, 5000);
      const items = await itemsOf(list.map((o) => o.id));
      const rows = list.map((o) => [o.code, o.created_at, o.status, o.customer_name, ph(o.phone), o.governorate, o.address,
        (items.get(o.id) || []).map((i) => `${i.name}${i.code ? ' [' + i.code + ']' : ''}${i.color ? ' ' + i.color : ''}${i.size ? ' (' + i.size + ')' : ''} x${i.qty}`).join(' | '),
        o.subtotal, o.shipping_fee, o.discount, o.coupon || '', o.total, o.payment_method || '', o.payment_status || '', o.tracking_number || '', o.notes || '']);
      return out('orders', ['رقم الطلب', 'التاريخ', 'الحالة', 'العميل', 'الموبايل', 'المحافظة', 'العنوان', 'المنتجات', 'المجموع الفرعي', 'الشحن', 'الخصم', 'الكوبون', 'الإجمالي', 'طريقة الدفع', 'حالة الدفع', 'رقم الشحنة', 'ملاحظات'], rows);
    }
    if (type === 'products') {
      if (!canProducts) return no();
      let list: any[] = await Product.find(a.role === 'vendor' ? { vendor: a.user } : {}).sort({ active: -1, id: 1 }).lean();
      if (rx) list = list.filter((p) => rx.test(p.name || '') || rx.test(p.sku || '') || rx.test(p.code || ''));
      const staff = new Map((await Staff.find({}).select('username display_name').lean()).map((s: any) => [s.username, s.display_name]));
      const head = ['الكود', 'الاسم', 'القسم', 'القسم الفرعي', 'السعر', 'السعر قبل الخصم', 'المخزون', 'نشط', 'التاجر', 'SKU', 'تاريخ الإضافة'];
      if (isOwner) head.push('سعر الجملة', 'المورّد');
      return out('products', head, list.slice(0, 5000).map((p) => {
        const r: any[] = [p.code || '', p.name, p.category, p.subcategory || '', p.price, p.old_price, p.stock, p.active ? 'نعم' : 'لا', staff.get(p.vendor) || p.vendor || '', p.sku || '', p.created_at || ''];
        if (isOwner) r.push(p.cost_price, p.supplier || '');
        return r;
      }));
    }
    if (type === 'customers') {
      if (!canOrders) return no();
      const cs: any[] = await Customer.find({}).sort({ id: -1 }).limit(5000).lean();
      const all: any[] = await Order.find({}).select('phone total status').lean();
      const n = (p: unknown) => String(p || '').replace(/[\s-]/g, '');
      const rows = cs.map((c) => {
        const mine = all.filter((o) => n(o.phone) === n(c.phone));
        return [c.id, c.name, ph(c.phone), c.password_hash ? 'نعم' : 'لا', mine.length, mine.filter((o) => o.status !== 'canceled').reduce((t, o) => t + (o.total || 0), 0), c.created_at];
      });
      return out('customers', ['#', 'الاسم', 'الموبايل', 'مسجّلة بحساب', 'عدد الطلبات', 'إجمالي المشتريات', 'تاريخ التسجيل'], rows);
    }
    if (type === 'activity') {
      if (!isOwner) return no();
      const f: Record<string, unknown> = {};
      if (q.user) f.actor = String(q.user);
      if (q.kind) f.kind = String(q.kind);
      let list: any[] = await ActivityLog.find(f).sort({ id: -1 }).limit(20000).lean();
      list = list.filter((r) => inRange(r.ts) && (!rx || rx.test(r.summary || '') || rx.test(r.target || '')));
      return out('activity', ['الوقت (UTC)', 'المستخدم', 'الصلاحية', 'النوع', 'الإجراء', 'الهدف', 'التفاصيل'], list.map((r) => [r.ts, r.actor, r.role, r.kind, r.action, r.target, r.summary]));
    }
    if (type === 'settlements' || type === 'expenses' || type === 'vendors') {
      if (!isOwner) return no();
      if (type === 'settlements') {
        const f: Record<string, unknown> = {};
        if (q.vendor) f.vendor = String(q.vendor).slice(0, 60);
        const list: any[] = (await VendorSettlement.find(f).sort({ id: -1 }).limit(5000).lean()).filter((s) => inRange(s.created_at));
        const names = new Map((await Staff.find({}).select('username display_name').lean()).map((s: any) => [s.username, s.display_name]));
        return out('settlements', ['#', 'التاجر', 'الاسم', 'المبلغ', 'ملاحظة', 'سجّلها', 'التاريخ'], list.map((s) => [s.id, s.vendor, names.get(s.vendor) || '', s.amount, s.note || '', s.by || '', s.created_at]));
      }
      if (type === 'expenses') {
        const list: any[] = await Expense.find({}).sort({ id: -1 }).limit(5000).lean();
        const cats = new Map((await ExpenseCategory.find({}).lean()).map((c: any) => [c.id, c.name]));
        return out('expenses', ['#', 'البند', 'القسم', 'المبلغ', 'التكرار', 'النوع', 'من', 'إلى', 'نشط', 'ملاحظات'],
          list.map((e) => [e.id, e.name, cats.get(e.category_id) || '', e.amount, fmtFreq(e.frequency), e.kind || '', e.start_date || '', e.end_date || '', e.active ? 'نعم' : 'لا', e.notes || '']));
      }
      const { statement, DEFAULT_COMMISSION } = await import('./vendors.js');
      const vs: any[] = await Staff.find({ role: 'vendor' }).sort({ created_at: 1 }).lean();
      const rows: any[][] = [];
      for (const v of vs) {
        const pct = v.commission_pct != null ? Number(v.commission_pct) : DEFAULT_COMMISSION;
        const s = await statement(v.username);
        const paid = (await VendorSettlement.find({ vendor: v.username }).lean()).reduce((t: number, x: any) => t + (x.amount || 0), 0);
        const comm = Math.round(s.delivered_sales * pct) / 100;
        rows.push([v.username, v.display_name || '', v.active ? 'نعم' : 'لا', pct, s.orders_count, s.pending_sales, s.delivered_sales, s.returned_sales, comm, paid, Math.round((s.delivered_sales - comm - paid) * 100) / 100]);
      }
      return out('vendor-statements', ['التاجر', 'الاسم', 'نشط', 'العمولة %', 'عدد الطلبات', 'مبيعات قيد التنفيذ', 'مبيعات متسلّمة', 'مرتجع/ملغي', 'عمولة باندا كيدز', 'المدفوع للتاجر', 'الصافي المستحق'], rows);
    }
    return reply.status(400).send('unknown type');
  });
}
void owner;
