/* Excel product import (admin, owner). Parse .xlsx (+ optional .zip of images) in the browser, validate every row with an Arabic
   error report, preview "new / updates / errors", then save through the normal product API. Imported products are hidden drafts. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const H = () => ({ Authorization: 'Bearer ' + LM.store.get('panda_admin_token', ''), 'Content-Type': 'application/json' });
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /* ---------- zip reader (stored + deflate) ---------- */
  async function inflate(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const w = ds.writable.getWriter(); w.write(bytes); w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }
  async function unzip(buf) {
    const u = new Uint8Array(buf), dv = new DataView(buf); const files = {};
    let e = u.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('zip');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
    const dec = new TextDecoder();
    for (let i = 0; i < n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const flags = dv.getUint16(p + 8, true);
      const name = (flags & 0x800 ? dec.decode(u.subarray(p + 46, p + 46 + nl)) : new TextDecoder('utf-8').decode(u.subarray(p + 46, p + 46 + nl)));
      p += 46 + nl + el + cl;
      if (name.endsWith('/')) continue;
      const lnl = dv.getUint16(off + 26, true), lel = dv.getUint16(off + 28, true), ds = off + 30 + lnl + lel;
      const raw = u.subarray(ds, ds + csize);
      files[name] = { method, raw, get: async () => (method === 0 ? raw : await inflate(raw)) };
    }
    return files;
  }

  /* ---------- xlsx reader ---------- */
  const colIdx = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  async function readXlsx(buf) {
    const z = await unzip(buf); const dec = new TextDecoder(); const xml = async (n) => (z[n] ? new DOMParser().parseFromString(dec.decode(await z[n].get()), 'application/xml') : null);
    const ss = []; const sx = await xml('xl/sharedStrings.xml');
    if (sx) for (const si of sx.getElementsByTagName('si')) ss.push([...si.getElementsByTagName('t')].map((t) => t.textContent).join(''));
    const wb = await xml('xl/workbook.xml'), rels = await xml('xl/_rels/workbook.xml.rels');
    const sheets = [...wb.getElementsByTagName('sheet')]; let pick = sheets.find((s) => /منتجات|products/i.test(s.getAttribute('name'))) || sheets[0];
    const rid = pick.getAttribute('r:id') || pick.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const rel = [...rels.getElementsByTagName('Relationship')].find((r) => r.getAttribute('Id') === rid);
    let target = rel.getAttribute('Target').replace(/^\//, ''); if (!target.startsWith('xl/')) target = 'xl/' + target;
    const sh = await xml(target); const rows = [];
    for (const r of sh.getElementsByTagName('row')) {
      const row = []; const rn = Number(r.getAttribute('r'));
      for (const c of r.getElementsByTagName('c')) {
        const t = c.getAttribute('t'); const v = c.getElementsByTagName('v')[0]; let val = '';
        if (t === 's') val = v ? ss[Number(v.textContent)] : '';
        else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
        else if (v) val = v.textContent;
        row[colIdx(c.getAttribute('r'))] = val;
      }
      rows[rn - 1] = row;
    }
    return { name: pick.getAttribute('name'), rows: rows.map((r) => r || []) };
  }

  /* ---------- columns (fixed to the store's real product fields) ---------- */
  const COLS = [
    ['sku', 'كود المنتج (SKU)'], ['name', 'اسم المنتج'], ['category', 'القسم'], ['subcategory', 'القسم الفرعي'], ['brand', 'الماركة'],
    ['description', 'الوصف'], ['short_description', 'وصف مختصر'], ['price', 'السعر (جنيه)'], ['old_price', 'السعر قبل الخصم'],
    ['cost_price', 'التكلفة (داخلي)'], ['stock', 'المخزون'], ['sizes', 'المقاسات (افصل بـ ,)'], ['material', 'الخامة'], ['weight', 'الوزن (جم)'],
    ['tags', 'كلمات بحث (Tags)'], ['card_only', 'الدفع بالكارت فقط'], ['is_featured', 'منتج مميز'], ['is_best_seller', 'الأكثر مبيعًا'],
    ['is_new_arrival', 'وصل حديثًا'], ['image', 'رابط الصورة الرئيسية'], ['images', 'روابط صور إضافية (رابط في كل سطر)'], ['image_file', 'اسم ملف الصورة (من الـ zip)'], ['supplier', 'المورّد (داخلي)'],
  ];
  const norm = (s) => String(s || '').replace(/[*\u200f\u200e]/g, '').replace(/\s+/g, ' ').trim();
  const num = (v) => { const s = String(v == null ? '' : v).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[,،\s]/g, ''); return s === '' ? null : (/^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN); };
  const yn = (v) => { const s = norm(v).toLowerCase(); if (!s) return 0; if (['نعم', 'yes', 'y', '1', 'true'].includes(s)) return 1; if (['لا', 'no', 'n', '0', 'false'].includes(s)) return 0; return NaN; };
  const base = (n) => String(n).split('/').pop();
  const stem = (n) => base(n).replace(/\.[^.]+$/, '').toLowerCase();

  let STATE = null; // {rows:[{n, rec, errors, warns, kind, existing}], zip, cats}

  async function analyse(xlsxBuf, zipBuf) {
    const x = await readXlsx(xlsxBuf);
    const head = x.rows[0] || []; const map = {};
    head.forEach((h, i) => { const bs = (t) => norm(t).split(' (')[0]; const k = COLS.find((c) => bs(c[1]) === bs(h)); if (k && map[k[0]] === undefined) map[k[0]] = i; });
    const missingCols = ['sku', 'name', 'category', 'price', 'stock'].filter((k) => map[k] === undefined).map((k) => COLS.find((c) => c[0] === k)[1]);
    if (missingCols.length) throw new Error('الأعمدة الإجبارية غير موجودة في الملف: ' + missingCols.join('، ') + '. يرجى استخدام القالب المحدّث.');
    const cats = (await LM.api('/api/admin/categories', { headers: H() })).categories || [];
    const mains = cats.filter((c) => !c.parent_id), subs = cats.filter((c) => c.parent_id);
    const prods = (await LM.api('/api/admin/products', { headers: H() })).products || [];
    const bySku = {}; prods.forEach((p) => { if (p.sku) bySku[String(p.sku).toLowerCase()] = p; if (p.code) bySku[String(p.code).toLowerCase()] = bySku[String(p.code).toLowerCase()] || p; });
    let zip = null; if (zipBuf) { const z = await unzip(zipBuf); zip = {}; for (const k of Object.keys(z)) if (/\.(jpe?g|png|webp|gif)$/i.test(k) && !/__MACOSX/.test(k)) zip[stem(k)] = { name: base(k), file: z[k] }; }
    const seen = {}; const rows = [];
    for (let i = 1; i < x.rows.length; i++) {
      const r = x.rows[i]; const g = (k) => (map[k] === undefined ? '' : String(r[map[k]] == null ? '' : r[map[k]]).trim());
      if (!r.some((v) => String(v == null ? '' : v).trim())) continue;
      const e = [], w = []; const rec = {};
      rec.sku = g('sku'); rec.name = g('name'); rec.category = g('category'); rec.subcategory = g('subcategory');
      if (!rec.sku) e.push('كود المنتج (SKU) مطلوب'); else if (rec.sku.length > 60) e.push('كود المنتج طويل جدًا (60 حرفًا كحد أقصى)');
      else if (seen[rec.sku.toLowerCase()]) e.push('الكود مكرر في الملف نفسه (الصف ' + seen[rec.sku.toLowerCase()] + ')'); else seen[rec.sku.toLowerCase()] = i + 1;
      if (!rec.name) e.push('اسم المنتج مطلوب'); else if (rec.name.length > 300) e.push('الاسم طويل جدًا');
      const mc = mains.find((c) => norm(c.name) === norm(rec.category));
      if (!rec.category) e.push('القسم مطلوب'); else if (!mc) e.push('القسم «' + rec.category + '» غير موجود في المتجر. اختاروا من القائمة في ورقة «القوائم»');
      if (rec.subcategory) { const sc = subs.find((c) => norm(c.name) === norm(rec.subcategory) && mc && c.parent_id === mc.id); if (mc && !sc) e.push('القسم الفرعي «' + rec.subcategory + '» غير تابع للقسم «' + rec.category + '»'); }
      const price = num(g('price')); if (price === null) e.push('السعر مطلوب'); else if (isNaN(price) || price <= 0) e.push('السعر يجب أن يكون رقمًا أكبر من صفر'); else rec.price = price;
      const old = num(g('old_price')); if (old !== null) { if (isNaN(old)) e.push('السعر قبل الخصم ليس رقمًا'); else if (rec.price && old <= rec.price) e.push('السعر قبل الخصم يجب أن يكون أكبر من السعر'); else rec.old_price = old; }
      const cost = num(g('cost_price')); if (cost !== null) { if (isNaN(cost) || cost < 0) e.push('التكلفة يجب أن تكون رقمًا لا يقل عن صفر'); else rec.cost_price = cost; }
      const stock = num(g('stock')); if (stock === null) e.push('المخزون مطلوب (اكتبوا 0 إن لم يتوفر)'); else if (isNaN(stock) || stock < 0 || !Number.isInteger(stock)) e.push('المخزون يجب أن يكون عددًا صحيحًا لا يقل عن صفر'); else rec.stock = stock;
      const wt = num(g('weight')); if (wt !== null) { if (isNaN(wt) || wt < 0) e.push('الوزن ليس رقمًا صحيحًا'); else rec.weight = wt; }
      const sizes = g('sizes').split(/[,،\n]/).map((s) => s.trim()).filter(Boolean); if (sizes.length > 12) e.push('المقاسات أكثر من 12'); else if (sizes.some((s) => s.length > 10)) e.push('أحد المقاسات أطول من 10 أحرف'); else if (sizes.length) rec.sizes = sizes;
      const tags = g('tags').split(/[,،\n]/).map((s) => s.trim()).filter(Boolean); rec.tags = tags.slice(0, 19);
      for (const [k, lab] of [['card_only', 'الدفع بالكارت فقط'], ['is_featured', 'منتج مميز'], ['is_best_seller', 'الأكثر مبيعًا'], ['is_new_arrival', 'وصل حديثًا']]) { const v = yn(g(k)); if (isNaN(v)) e.push('«' + lab + '» يقبل نعم أو لا فقط'); else rec[k] = v; }
      for (const k of ['brand', 'description', 'short_description', 'material', 'supplier']) if (g(k)) rec[k] = g(k);
      if (rec.description && rec.description.length > 2000) e.push('الوصف أطول من 2000 حرف');
      const link = g('image'), extra = g('images').split(/[\n\s]+/).map((s) => s.trim()).filter(Boolean);
      const okUrl = (u) => { try { const p = new URL(u); return p.protocol === 'https:'; } catch { return false; } };
      if (link && !okUrl(link)) e.push('رابط الصورة الرئيسية غير صالح (يجب أن يبدأ بـ https://)'); else if (link) rec.image_link = link;
      const badX = extra.find((u) => !okUrl(u)); if (badX) e.push('أحد روابط الصور الإضافية غير صالح'); else rec.image_links = extra.slice(0, 9);
      if (extra.length > 9) w.push('تم تجاهل الصور الإضافية بعد التاسعة');
      if (zip) {
        const f = g('image_file'); const sk = rec.sku.toLowerCase();
        if (f) { const hit = zip[stem(f)]; if (!hit) e.push('ملف الصورة «' + f + '» غير موجود في ملف الـ zip'); else rec.zip_main = hit; }
        else if (zip[sk]) rec.zip_main = zip[sk];
        rec.zip_extra = []; for (let k = 2; k <= 10; k++) if (zip[sk + '-' + k]) rec.zip_extra.push(zip[sk + '-' + k]);
      } else if (g('image_file')) e.push('اسم ملف صورة مكتوب لكن لم يتم رفع ملف zip للصور');
      const ex = rec.sku ? bySku[rec.sku.toLowerCase()] : null;
      const hasImg = rec.image_link || rec.zip_main || (ex && ex.image_url);
      if (!hasImg) w.push('لا توجد صورة: سيُحفظ كمسودة ويلزم إضافة صورة قبل النشر');
      if (ex && ex.vendor) e.push('هذا الكود يخص منتجًا لمورّد، لا يمكن تحديثه من الاستيراد');
      rows.push({ n: i + 1, rec, errors: e, warns: w, kind: ex ? 'update' : 'new', existing: ex || null });
    }
    return { rows, sheet: x.name };
  }

  /* ---------- UI ---------- */
  function msg(t, bad) { const m = $('xiMsg'); m.textContent = t || ''; m.style.color = bad ? 'var(--danger,#b3261e)' : ''; }
  function render() {
    const rows = STATE.rows; const ok = rows.filter((r) => !r.errors.length);
    const nN = ok.filter((r) => r.kind === 'new').length, nU = ok.filter((r) => r.kind === 'update').length, nE = rows.length - ok.length;
    $('xiSum').innerHTML = `<div class="xi-chips"><span class="xi-chip ok">${nN} جديد</span><span class="xi-chip up">${nU} تحديث</span><span class="xi-chip ${nE ? 'bad' : ''}">${nE} أخطاء</span></div>`
      + `<div class="tag">${rows.length} صف في الملف. المنتجات الجديدة تُحفظ كمسودات مخفية. المنتج الذي كوده موجود يُحدَّث بدل أن يتكرر، ولا يُنشر ولا يُخفى تلقائيًا.</div>`;
    $('xiList').innerHTML = rows.map((r) => `<div class="xi-row ${r.errors.length ? 'bad' : ''}"><div class="xi-h"><b>${esc(r.rec.name || '(بدون اسم)')}</b><span class="tag">صف ${r.n} · ${esc(r.rec.sku || '')}</span><span class="xi-chip ${r.errors.length ? 'bad' : r.kind === 'update' ? 'up' : 'ok'}">${r.errors.length ? 'خطأ' : r.kind === 'update' ? 'تحديث' : 'جديد'}</span></div>`
      + r.errors.map((e) => `<div class="xi-e">${esc(e)}</div>`).join('') + r.warns.map((e) => `<div class="xi-w">${esc(e)}</div>`).join('') + '</div>').join('');
    $('xiPrev').style.display = ''; $('xiGo').disabled = !ok.length; $('xiGo').textContent = ok.length ? `تأكيد الحفظ (${nN} جديد، ${nU} تحديث)` + (nE ? ` وتجاهل ${nE} صف به أخطاء` : '') : 'لا توجد صفوف صالحة للحفظ';
  }
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  async function zipImage(hit) {
    const data = await hit.file.get(); const ext = hit.name.split('.').pop().toLowerCase(); const ct = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
    const r = await LM.api('/api/admin/upload', { method: 'POST', headers: H(), body: JSON.stringify({ data: b64(data), content_type: ct }) }); return r.url;
  }
  async function linkImage(url) { const r = await LM.api('/api/admin/product-import', { method: 'POST', headers: H(), body: JSON.stringify({ action: 'image', url }) }); return r.url; }

  async function commit() {
    const ok = STATE.rows.filter((r) => !r.errors.length); $('xiGo').disabled = true; let done = 0, created = 0, updated = 0; const fails = [];
    for (const r of ok) {
      msg(`جارٍ الحفظ ${++done} من ${ok.length}...`);
      try {
        const rec = r.rec; const imgs = []; const noteImg = [];
        try { if (rec.zip_main) imgs.push(await zipImage(rec.zip_main)); else if (rec.image_link) imgs.push(await linkImage(rec.image_link)); } catch (e) { noteImg.push('الصورة الرئيسية'); }
        const extra = [];
        for (const z of rec.zip_extra || []) { try { extra.push(await zipImage(z)); } catch (e) { noteImg.push('صورة إضافية'); } }
        if (!(rec.zip_extra || []).length) for (const u of rec.image_links || []) { try { extra.push(await linkImage(u)); } catch (e) { noteImg.push('صورة إضافية'); } }
        const body = r.existing ? JSON.parse(JSON.stringify(r.existing)) : {};
        if (r.existing) {
          const p = r.existing; body.id = p.id; body.tags = Array.isArray(p.tags) ? p.tags : []; try { body.sizes = typeof p.sizes === 'string' ? JSON.parse(p.sizes || '[]') : (p.sizes || []); } catch { body.sizes = []; }
          try { body.images = typeof p.images === 'string' ? JSON.parse(p.images || '[]') : (p.images || []); } catch { body.images = []; }
          delete body.variants;
        }
        const set = (k, v) => { if (v !== undefined && v !== '') body[k] = v; };
        set('sku', rec.sku); set('name', rec.name); set('category', rec.category); if (rec.subcategory) body.subcategory = rec.subcategory; else if (!r.existing) body.subcategory = '';
        for (const k of ['brand', 'description', 'short_description', 'material', 'supplier', 'price', 'old_price', 'cost_price', 'stock', 'weight']) set(k, rec[k]);
        if (rec.sizes) body.sizes = rec.sizes;
        // flags and tags: the sheet is the source of truth for these columns
        body.is_featured = rec.is_featured; body.is_best_seller = rec.is_best_seller; body.is_new_arrival = rec.is_new_arrival;
        const tags = rec.tags.filter((t) => t !== 'card-only'); if (rec.card_only) tags.push('card-only'); body.tags = tags;
        if (imgs.length) { body.image_url = imgs[0]; }
        if (extra.length || imgs.length) body.images = extra.length ? extra : (body.images || []);
        if (!r.existing) { if (!body.image_url) body.image_url = ''; }
        if (r.existing) { await LM.api('/api/admin/products', { method: 'PUT', headers: H(), body: JSON.stringify(body) }); updated++; }
        else {
          body.active = false; const c = await LM.api('/api/admin/products', { method: 'POST', headers: H(), body: JSON.stringify(body) });
          let hidden = false; for (let t = 0; t < 3 && !hidden; t++) { try { await LM.api('/api/admin/products', { method: 'PATCH', headers: H(), body: JSON.stringify({ id: c.id, active: false }) }); hidden = true; } catch (e) { /* retry */ } }
          if (!hidden) throw new Error('تم إنشاء المنتج لكن تعذّر إخفاؤه. أخفوه يدويًا فورًا');
          created++;
        }
        if (noteImg.length) fails.push({ r, text: 'تم الحفظ لكن تعذّر تنزيل: ' + [...new Set(noteImg)].join('، ') + ' (تحقق من الرابط)' });
      } catch (e) { fails.push({ r, text: 'لم يُحفظ: ' + ((e && e.data && e.data.error) || e.message || 'خطأ') }); }
    }
    try { await LM.api('/api/admin/product-import', { method: 'POST', headers: H(), body: JSON.stringify({ action: 'log', summary: `استيراد Excel: ${created} جديد (مسودات)، ${updated} تحديث، ${fails.filter((f) => /^لم/.test(f.text)).length} فشل، ${STATE.rows.length - ok.length} صف مرفوض` }) }); } catch (e) { /* ignore */ }
    msg(`تم: ${created} منتج جديد (مسودة مخفية)، ${updated} تحديث.` + (fails.length ? ` ${fails.length} ملاحظة أدناه.` : ''), fails.some((f) => /^لم/.test(f.text)));
    $('xiList').innerHTML = (fails.length ? fails.map((f) => `<div class="xi-row bad"><div class="xi-h"><b>${esc(f.r.rec.name)}</b><span class="tag">صف ${f.r.n}</span></div><div class="xi-e">${esc(f.text)}</div></div>`).join('') : '<div class="xi-row"><div class="xi-h"><b>تم الحفظ بدون ملاحظات</b></div></div>');
    $('xiGo').style.display = 'none'; STATE = null;
  }
  async function pick() {
    const f = $('xiFile').files[0], z = $('xiZip').files[0]; if (!f) { msg('اختاروا ملف Excel أولًا', 1); return; }
    msg('جارٍ قراءة الملف...'); $('xiPrev').style.display = 'none';
    try { STATE = await analyse(await f.arrayBuffer(), z ? await z.arrayBuffer() : null); msg(''); $('xiGo').style.display = ''; render(); } catch (e) { msg(e.message === 'zip' ? 'الملف ليس ملف Excel (.xlsx) صالحًا' : e.message, 1); }
  }
  document.addEventListener('DOMContentLoaded', () => { if (!$('xiCheck')) return; $('xiCheck').addEventListener('click', pick); $('xiGo').addEventListener('click', commit); });
  window.__xi = { analyse, readXlsx, unzip };
})();
