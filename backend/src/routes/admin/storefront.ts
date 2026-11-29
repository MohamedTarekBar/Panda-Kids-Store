// Admin API: storefront settings, theme, shipping fees, hero banners, categories.
import type { FastifyInstance } from 'fastify';
import { Banner, Category, Product, Setting, Shipping, nextId } from '../../models.js';
import { loadOverrides, themeValidate, themeVersion } from '../../lib/live.js';
import { area, body, clip, json, owner, qid, query, writer, type Env } from './_shared.js';

const SETTING_KEYS = new Set([
  'stock_v2', 'announcement', 'announcement_link', 'free_shipping_over', 'telegram_bot_token', 'telegram_chat_id',
  'tg_orders_on', 'telegram_orders_chat_id', 'pixel_meta', 'pixel_tiktok', 'instapay_enabled', 'xpay_enabled',
  'contact_address', 'contact_phone', 'contact_email', 'instapay_ipa', 'instapay_link', 'delivery_min_days',
  'delivery_max_days', 'logo_light', 'logo_dark', 'logo_favicon', 'payment_rules', 'aff_enabled', 'aff_default_rate',
]);
const SECRET_KEYS = new Set(['telegram_bot_token']);

// ---- category icons: whitelisted SVG rebuild, or exactly one emoji ----
const SVG_KEYS = ['dress', 'child', 'bag', 'heart', 'home', 'truck', 'sun'];
const SVG_TAGS = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon']);
const SVG_ATTRS = new Set([
  'd', 'viewbox', 'points', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height',
  'transform', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'fill-rule', 'clip-rule', 'opacity', 'fill-opacity', 'stroke-opacity',
]);

/** Rebuild a custom SVG from an allow-list: no scripts, handlers, styles or external refs; colors forced to currentColor. */
export function sanitizeSvg(src: unknown): string | null {
  let t = String(src || '');
  if (t.length > 30000) return null;
  t = t
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  t = t.replace(/<(script|style|foreignObject|title|desc|metadata|defs|image|use|a|animate|set|text|filter|mask|clipPath|linearGradient|radialGradient|pattern|symbol|marker)\b[\s\S]*?(<\/\1\s*>|\/>)/gi, '');
  const re = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s=\/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>/g;
  let out = '';
  let depth = 0;
  let rootSeen = false;
  let vb = '';
  let m: RegExpExecArray | null;
  let n = 0;
  const attrRe = /([^\s=\/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
  while ((m = re.exec(t))) {
    if (++n > 400) return null;
    const close = m[1] === '/';
    const tag = m[2].toLowerCase();
    const self = m[4] === '/';
    if (!SVG_TAGS.has(tag)) continue;
    if (close) {
      if (depth > 0) {
        out += '</' + tag + '>';
        depth--;
      }
      continue;
    }
    let attrs = '';
    let am: RegExpExecArray | null;
    attrRe.lastIndex = 0;
    let w = '';
    let h = '';
    while ((am = attrRe.exec(m[3]))) {
      const k = am[1].toLowerCase();
      let v = am[2] !== undefined ? am[2] : am[3] || '';
      if (!SVG_ATTRS.has(k)) continue;
      v = v.trim();
      if (/[<>&"'`]|url\s*\(|javascript|data:|expression/i.test(v) || v.length > 12000) continue;
      if (tag === 'svg') {
        if (k === 'viewbox') {
          if (/^[-\d.\s,eE]+$/.test(v)) vb = v;
        } else if (k === 'width') w = v;
        else if (k === 'height') h = v;
        continue;
      }
      if (k === 'fill' || k === 'stroke') v = v.toLowerCase() === 'none' ? 'none' : 'currentColor';
      if (k === 'width' || k === 'height') {
        if (!/^[\d.]+(px)?$/.test(v)) continue;
      }
      attrs += ' ' + k.replace('viewbox', 'viewBox') + '="' + v + '"';
    }
    if (tag === 'svg') {
      if (rootSeen) continue;
      rootSeen = true;
      if (!vb) {
        const a = parseFloat(w);
        const b = parseFloat(h);
        vb = a > 0 && b > 0 ? `0 0 ${a} ${b}` : '0 0 24 24';
      }
      out += `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" fill="currentColor">`;
      depth++;
      if (self) {
        out += '</svg>';
        depth--;
      }
      continue;
    }
    if (!rootSeen) continue;
    if (self) out += '<' + tag + attrs + '/>';
    else {
      out += '<' + tag + attrs + '>';
      depth++;
    }
  }
  if (!rootSeen) return null;
  while (depth-- > 0) out += '</' + (depth === 0 ? 'svg' : 'g') + '>';
  if (!/<(path|circle|ellipse|rect|line|polyline|polygon)\b/.test(out)) return null;
  return out.length <= 8000 ? out : null;
}

/** '' / null = default icon; 'svg:<key>' from the whitelist; or exactly ONE emoji. */
export function cleanIcon(v: unknown): { ok: boolean; value?: string | null; svg?: boolean } {
  if (v == null) return { ok: true, value: null };
  const s = String(v).trim();
  if (!s) return { ok: true, value: null };
  if (/<\s*svg[\s>]/i.test(s)) {
    const c = sanitizeSvg(s);
    return c ? { ok: true, value: c } : { ok: false, svg: true };
  }
  if (s.startsWith('svg:')) return SVG_KEYS.includes(s.slice(4)) ? { ok: true, value: s } : { ok: false };
  if (s.length > 24) return { ok: false };
  const segs = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)];
  if (segs.length !== 1) return { ok: false };
  if (!/^(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*)*)$/u.test(s)) return { ok: false };
  return { ok: true, value: s };
}

export async function storefrontRoutes(app: FastifyInstance, env: Env) {
  // ---- settings ----
  app.get('/api/admin/settings', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const rows: any[] = await Setting.find({}).lean();
    const out: Record<string, string> = {};
    for (const r of rows) out[r.key] = SECRET_KEYS.has(r.key) ? (r.value ? '•••' : '') : r.value;
    return json(reply, { settings: out });
  });

  app.put('/api/admin/settings', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    for (const [k, v] of Object.entries(b)) {
      if (!SETTING_KEYS.has(k)) continue;
      if (SECRET_KEYS.has(k) && String(v) === '•••') continue; // unchanged masked secret
      await Setting.updateOne({ key: k }, { $set: { value: String(v).slice(0, 300) } }, { upsert: true });
    }
    return json(reply, { ok: true });
  });

  // ---- theme ----
  app.get('/api/admin/theme', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    return json(reply, { overrides: await loadOverrides() });
  });

  app.put('/api/admin/theme', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    let ov: unknown;
    try {
      ov = themeValidate(b.overrides);
    } catch (e: any) {
      return json(reply, { error: String(e?.message || 'invalid') }, 400);
    }
    const text = JSON.stringify(ov);
    if (text.length > 20000) return json(reply, { error: 'too large' }, 400);
    await Setting.updateOne({ key: 'theme_overrides' }, { $set: { value: text } }, { upsert: true });
    return json(reply, { ok: true, overrides: ov, version: text === '{}' ? '' : themeVersion(text) });
  });

  app.delete('/api/admin/theme', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    await Setting.deleteOne({ key: 'theme_overrides' });
    return json(reply, { ok: true, overrides: {} });
  });

  // ---- shipping ----
  app.get('/api/admin/shipping', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const rows: any[] = await Shipping.find({}).sort({ fee: 1, governorate: 1 }).lean();
    return json(reply, { shipping: rows.map((r) => ({ governorate: r.governorate, fee: r.fee, active: r.active })) });
  });

  app.put('/api/admin/shipping', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const fees = b.fees && typeof b.fees === 'object' ? b.fees : {};
    const act = b.active && typeof b.active === 'object' ? b.active : {};
    for (const [gov, fee] of Object.entries(fees)) {
      const g = String(gov).slice(0, 40);
      if (fee === null) {
        await Shipping.deleteOne({ governorate: g }); // null = remove the rate (back to "pending")
        continue;
      }
      const f = Math.max(0, Math.min(1000, Number(fee) || 0));
      const existing: any = await Shipping.findOne({ governorate: g }).lean();
      if (existing) await Shipping.updateOne({ governorate: g }, { $set: { fee: f } });
      else await Shipping.create({ id: await nextId('shipping'), governorate: g, fee: f, active: 1 });
    }
    for (const [gov, on] of Object.entries(act)) {
      await Shipping.updateOne({ governorate: String(gov).slice(0, 40) }, { $set: { active: on ? 1 : 0 } });
    }
    return json(reply, { ok: true });
  });

  // ---- banners ----
  app.get('/api/admin/banners', async (req, reply) => {
    if (!(await area(req, env, 'any'))) return json(reply, { error: 'unauthorized' }, 401);
    const rows: any[] = await Banner.find({}).sort({ sort: 1, id: 1 }).lean();
    return json(reply, { banners: rows.map(({ _id, __v, ...r }) => r) });
  });

  app.post('/api/admin/banners', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    if (!clip(b.image, 500)) return json(reply, { error: 'image required' }, 400);
    const id = await nextId('banners');
    await Banner.create({
      id,
      image: clip(b.image, 500),
      image_mobile: clip(b.image_mobile, 500) || null,
      headline: clip(b.headline, 120),
      sub: clip(b.sub, 200),
      btn_text: clip(b.btn_text, 40),
      btn_link: clip(b.btn_link, 300),
      start_at: clip(b.start_at, 20) || null,
      end_at: clip(b.end_at, 20) || null,
      sort: Number(b.sort) || 0,
      active: 1,
    });
    return json(reply, { ok: true, id }, 201);
  });

  app.patch('/api/admin/banners', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const id = Number(b.id);
    if (!id) return json(reply, { error: 'bad id' }, 400);
    const sets: Record<string, unknown> = {};
    for (const k of ['image', 'image_mobile', 'headline', 'sub', 'btn_text', 'btn_link', 'start_at', 'end_at']) {
      if (b[k] !== undefined) sets[k] = clip(b[k], 500) || null;
    }
    if (b.sort !== undefined) sets.sort = Number(b.sort) || 0;
    if (b.active !== undefined) sets.active = b.active ? 1 : 0;
    if (!Object.keys(sets).length) return json(reply, { error: 'nothing to update' }, 400);
    await Banner.updateOne({ id }, { $set: sets });
    return json(reply, { ok: true });
  });

  app.delete('/api/admin/banners', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const id = qid(req);
    if (!id) return json(reply, { error: 'bad id' }, 400);
    await Banner.deleteOne({ id });
    return json(reply, { ok: true });
  });

  // ---- categories ----
  app.get('/api/admin/categories', async (req, reply) => {
    if (!(await area(req, env, 'products'))) return json(reply, { error: 'unauthorized' }, 401);
    const rows: any[] = await Category.find({}).sort({ sort: 1, id: 1 }).lean();
    const counts = await Product.aggregate([
      { $group: { _id: { c: '$category', s: '$subcategory' }, n: { $sum: 1 } } },
    ]);
    const used: Record<string, number> = {};
    for (const c of counts) {
      used[c._id.c] = (used[c._id.c] || 0) + c.n;
      if (c._id.s) used[c._id.s] = (used[c._id.s] || 0) + c.n;
    }
    const out = rows
      .map(({ _id, __v, ...r }) => ({ ...r, used: used[r.name] || 0 }))
      .sort((a, b) => {
        const pa = a.parent_id ?? a.id;
        const pb = b.parent_id ?? b.id;
        if (pa !== pb) return pa - pb;
        const sa = a.parent_id ? 1 : 0;
        const sb = b.parent_id ? 1 : 0;
        if (sa !== sb) return sa - sb;
        if (a.sort !== b.sort) return a.sort - b.sort;
        return a.id - b.id;
      });
    return json(reply, { categories: out });
  });

  app.post('/api/admin/categories', async (req, reply) => {
    if (!(await writer(req, env, 'products'))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const name = String(b.name || '').trim().slice(0, 60);
    const parent = b.parent_id ? Number(b.parent_id) : null;
    if (!name) return json(reply, { error: 'name required' }, 400);
    const dup = await Category.findOne({ name, parent_id: parent ?? null }).lean();
    if (dup) return json(reply, { error: 'موجود بالفعل' }, 409);
    if (parent) {
      const p = await Category.findOne({ id: parent, parent_id: null }).lean();
      if (!p) return json(reply, { error: 'parent not found' }, 400);
    }
    const mx: any[] = await Category.find({ parent_id: parent ?? null }).sort({ sort: -1 }).limit(1).lean();
    const id = await nextId('categories');
    await Category.create({ id, name, parent_id: parent, sort: (mx[0]?.sort || 0) + 1, active: 1, icon: '' });
    return json(reply, { ok: true, id }, 201);
  });

  app.put('/api/admin/categories', async (req, reply) => {
    if (!(await writer(req, env, 'products'))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const id = Number(b.id);
    if (!id) return json(reply, { error: 'id required' }, 400);
    const cur: any = await Category.findOne({ id }).lean();
    if (!cur) return json(reply, { error: 'not found' }, 404);
    const name = b.name === undefined ? cur.name : String(b.name || '').trim().slice(0, 60);
    if (!name) return json(reply, { error: 'name required' }, 400);
    const sets: Record<string, unknown> = {
      name,
      sort: b.sort === undefined ? cur.sort : Number(b.sort) || 0,
      active: b.active === undefined ? cur.active : b.active ? 1 : 0,
    };
    if (b.icon !== undefined) {
      const ic = cleanIcon(b.icon);
      if (!ic.ok) {
        return json(reply, { error: ic.svg ? 'ملف الـ SVG مش مناسب: لازم يكون أشكال بسيطة (path/circle/rect...) وحجمه صغير' : 'أيقونة غير صالحة: إيموجي واحد أو أيقونة من القايمة' }, 400);
      }
      sets.icon = ic.value;
    }
    await Category.updateOne({ id }, { $set: sets });
    return json(reply, { ok: true });
  });

  app.delete('/api/admin/categories', async (req, reply) => {
    if (!(await writer(req, env, 'products'))) return json(reply, { error: 'unauthorized' }, 401);
    const id = qid(req);
    if (!id) return json(reply, { error: 'id required' }, 400);
    const cur: any = await Category.findOne({ id }).lean();
    if (!cur) return json(reply, { error: 'not found' }, 404);
    if (await Category.countDocuments({ parent_id: id })) return json(reply, { error: 'امسح الأقسام الفرعية الأول' }, 400);
    const used = await Product.countDocuments({ $or: [{ category: cur.name }, { subcategory: cur.name }] });
    if (used) return json(reply, { error: 'فيه منتجات مرتبطة بالقسم ده — اخفيه بدل الحذف' }, 400);
    await Category.deleteOne({ id });
    return json(reply, { ok: true });
  });
}
