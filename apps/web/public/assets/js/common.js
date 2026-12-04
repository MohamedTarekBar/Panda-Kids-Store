/* Panda Kids Store shared: theme, icons, cart, api */
(function () {
  // ---- error beacon: report uncaught client errors (throttled by server dedupe) ----
  window.addEventListener('error', (e) => {
    try {
      if (!e.message) return;
      navigator.sendBeacon('/api/err', new Blob([JSON.stringify({ msg: `${e.message} @${e.filename || ''}:${e.lineno || 0}`, url: location.pathname })], { type: 'application/json' }));
    } catch {}
  });
  window.addEventListener('unhandledrejection', (e) => {
    try {
      navigator.sendBeacon('/api/err', new Blob([JSON.stringify({ msg: 'unhandledrejection: ' + String(e.reason).slice(0, 300), url: location.pathname })], { type: 'application/json' }));
    } catch {}
  });
  // ---- theme: explicit color-scheme so the page can never render black ----
  window.LM = window.LM || {};
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  LM.store = store;

  LM.applyTheme = function (t) {
    document.documentElement.dataset.theme = t;
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = t === 'dark' ? '#0c0c0c' : '#ffffff';
  };
  LM.theme = function () { return document.documentElement.dataset.theme || 'light'; };
  LM.toggleTheme = function () {
    const t = LM.theme() === 'dark' ? 'light' : 'dark';
    store.set('panda_theme', t); LM.applyTheme(t); LM.paintThemeIcons();
  };
  LM.paintThemeIcons = function () {
    document.querySelectorAll('[data-theme-ic]').forEach((el) => {
      el.innerHTML = LM.theme() === 'dark' ? LM.icons.sun : LM.icons.moon;
    });
  };

  // ---- line icons (1.6 stroke, v7 style) ----
  const ic = (p) => `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  LM.icons = {
    menu: ic('<path d="M4 7h16M4 12h16M4 17h16"/>'),
    bag: ic('<path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 016 0v2"/>'),
    search: ic('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>'),
    heart: ic('<path d="M12 20S4 15 4 9.5A4.5 4.5 0 0112 7a4.5 4.5 0 018 2.5C20 15 12 20 12 20z"/>'),
    heartFill: '<svg class="i" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 20S4 15 4 9.5A4.5 4.5 0 0112 7a4.5 4.5 0 018 2.5C20 15 12 20 12 20z"/></svg>',
    home: ic('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>'),
    grid: ic('<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>'),
    person: ic('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>'),
    back: ic('<path d="M9 5l7 7-7 7"/>'),
    chev: ic('<path d="M15 5l-7 7 7 7"/>'),
    close: ic('<path d="M5 5l14 14M19 5L5 19"/>'),
    sun: ic('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
    moon: ic('<path d="M20 13.5A8.5 8.5 0 1110.5 4 6.8 6.8 0 0020 13.5z"/>'),
    trash: ic('<path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6"/>'),
    phone: ic('<path d="M6 3h4l2 5-2.5 1.5a12 12 0 005 5L16 12l5 2v4a2 2 0 01-2 2A16 16 0 014 5a2 2 0 012-2z"/>'),
    truck: ic('<path d="M3 7h11v8H3zM14 10h4l3 3v2h-7z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>'),
    check: ic('<path d="M4 12.5l5 5L20 6.5"/>'),
    plus: ic('<path d="M12 5v14M5 12h14"/>'),
    minus: ic('<path d="M5 12h14"/>'),
    box: ic('<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>'),
    dress: '<svg width="38" height="38" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"><path d="M16 5l4 4 4-4M16 5l-3 10 3 3-8 17h24l-8-17 3-3-3-10"/></svg>',
    child: '<svg width="38" height="38" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="20" cy="12" r="6"/><path d="M12 36v-9a8 8 0 0116 0v9M16 36v-5M24 36v-5"/></svg>',
  };

  // ---- money ----
  LM.money = function (p) {
    if (p === null || p === undefined || p === '') return 'السعر عند الطلب';
    return Number(p).toLocaleString('en-EG') + ' ج.م';
  };

  // ---- api ----
  LM.api = async function (path, opts) {
    const r = await fetch(path, opts);
    let d = null; try { d = await r.json(); } catch {}
    if (!r.ok) { const e = new Error((d && d.error) || ('HTTP ' + r.status)); e.status = r.status; e.data = d; throw e; }
    return d;
  };
  LM.getProducts = async function () {
    try { const d = await LM.api('/api/products'); if (d && Array.isArray(d.products)) return d.products; } catch {}
    const d = await LM.api('products.json'); // bundled fallback catalog
    return d.products || [];
  };

  // ---- delivery estimate (business days, Egypt weekend = Fri+Sat) ----
  LM.DAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  LM.MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  LM.fmtArDate = (d) => `${LM.DAYS_AR[d.getDay()]} ${d.getDate()} ${LM.MONTHS_AR[d.getMonth()]}`;
  LM.addBizDays = (n) => {
    const d = new Date();
    let added = 0;
    while (added < n) { d.setDate(d.getDate() + 1); if (d.getDay() !== 5 && d.getDay() !== 6) added++; }
    return d;
  };
  LM.deliveryWindow = (minD, maxD) => ({ from: LM.fmtArDate(LM.addBizDays(minD)), to: LM.fmtArDate(LM.addBizDays(Math.max(minD, maxD))) });
  let DEL = null;
  LM.deliveryInfo = async () => {
    if (DEL) return DEL;
    let st = {}, fees = {};
    try { st = await LM.api('/api/settings'); } catch {}
    try { fees = (await LM.api('/api/shipping')).fees || {}; } catch {}
    DEL = {
      min: Math.max(0, Math.min(30, parseInt(st.delivery_min_days, 10) || 2)),
      max: Math.max(1, Math.min(30, parseInt(st.delivery_max_days, 10) || 5)),
      fees,
      freeOver: Number(st.free_shipping_over) || 0,
    };
    if (DEL.max < DEL.min) DEL.max = DEL.min;
    return DEL;
  };
  // governorate the shopper already told us (last checkout form or confirmed order)
  LM.knownGov = () => {
    try { const f = JSON.parse(sessionStorage.getItem('panda_ck_form') || '{}'); if (f.g) return f.g; } catch {}
    try { return localStorage.getItem('panda_last_gov') || ''; } catch { return ''; }
  };

  // ---- cart ----
  LM.cart = {
    items() { return store.get('panda_cart', []); },
    save(items) { store.set('panda_cart', items); LM.paintCartCounts(); },
    add(p, size, qty, v) {
      qty = qty || 1;
      const vid = v && v.id != null ? v.id : null;
      const items = LM.cart.items();
      const ex = items.find((i) => i.id === p.id && i.size === size && (i.variant_id ?? null) === vid);
      if (ex) ex.qty = Math.min(20, ex.qty + qty);
      else items.push({ id: p.id, code: (v && v.sku) || p.code || '', name: p.name, size, color: (v && v.color) || '', variant_id: vid, qty, price: (v && v.price != null ? v.price : p.price) ?? null, image_url: (v && v.image_url) || p.image_url || '' });
      LM.cart.save(items);
    },
    setQty(idx, qty) {
      const items = LM.cart.items();
      if (!items[idx]) return;
      items[idx].qty = Math.max(1, Math.min(20, qty));
      LM.cart.save(items);
    },
    remove(idx) { const items = LM.cart.items(); items.splice(idx, 1); LM.cart.save(items); },
    clear() { LM.cart.save([]); },
    count() { return LM.cart.items().reduce((a, b) => a + b.qty, 0); },
    subtotal() { return LM.cart.items().reduce((a, b) => a + (b.price || 0) * b.qty, 0); },
    hasUnknownPrice() { return LM.cart.items().some((i) => i.price == null); },
  };
  LM.paintCartCounts = function () {
    document.querySelectorAll('[data-cart-count]').forEach((el) => {
      const n = LM.cart.count();
      el.textContent = n; el.style.display = n ? 'flex' : 'none';
    });
  };

  // ---- favorites ----
  LM.favs = {
    all() { return store.get('panda_favs', []); },
    has(id) { return LM.favs.all().includes(id); },
    toggle(id) {
      let f = LM.favs.all();
      f = f.includes(id) ? f.filter((x) => x !== id) : f.concat(id);
      store.set('panda_favs', f);
      return f.includes(id);
    },
  };

  // ---- lightweight analytics (own D1 counter; no third parties) ----
  LM.track = function (type, ref, pixelEvent, pixelParams) {
    try {
      let sid = LM.store.get('panda_sid', '');
      if (!sid) { sid = Math.random().toString(36).slice(2) + Date.now().toString(36); LM.store.set('panda_sid', sid); }
      const body = JSON.stringify({ type, ref: ref || location.pathname + location.search, sid });
      if (navigator.sendBeacon) { navigator.sendBeacon('/api/ev', new Blob([body], { type: 'application/json' })); }
      else fetch('/api/ev', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
    } catch {}
    if (pixelEvent) { try { LM.pixel && LM.pixel(pixelEvent, pixelParams || {}); } catch {} }
  };

  // ---- toast ----
  let toastT;
  LM.toast = function (msg) {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200);
  };

  // ---- governorates ----
  LM.GOVS = ['القاهرة','الجيزة','الإسكندرية','القليوبية','الدقهلية','الشرقية','الغربية','المنوفية','البحيرة','كفر الشيخ','دمياط','بورسعيد','الإسماعيلية','السويس','الفيوم','بني سويف','المنيا','أسيوط','سوهاج','قنا','الأقصر','أسوان','البحر الأحمر','مطروح','شمال سيناء','جنوب سيناء','الوادي الجديد'];

  // governorate polygons (bundled) — pin -> governorate lookup, no external API
  let EGOV = null;
  fetch('/assets/data/eg-govs.json').then((r) => r.json()).then((d) => { EGOV = d; }).catch(() => {});
  LM.govFromPin = function (pin) {
    if (!pin || !EGOV) return '';
    const inside = (lng, lat, ring) => {
      let ins = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
        if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) ins = !ins;
      }
      return ins;
    };
    for (const g of EGOV) for (const r of g.r) if (inside(pin.lng, pin.lat, r)) return g.n;
    return '';
  };

  // ---- shared chrome: drawer, theme buttons ----
  // ---- announcement bar (storefront only) ----
  LM.announce = async function () {
    if (location.pathname.includes('admin') || /^cpandapanel\./.test(location.hostname)) return;
    try {
      const d = await LM.api('/api/settings');
      if (!d.announcement) return;
      const bar = document.createElement('a');
      bar.className = 'announce-bar';
      bar.textContent = d.announcement;
      bar.href = d.announcement_link || '#';
      if (!d.announcement_link) bar.style.pointerEvents = 'none';
      document.body.prepend(bar);
    } catch {}
  };

  document.addEventListener('DOMContentLoaded', () => {
    LM.paintCartCounts(); LM.paintThemeIcons();
    LM.track('page_view'); LM.announce();
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => b.addEventListener('click', LM.toggleTheme));
    const ov = document.querySelector('.drawer-ov'), dr = document.querySelector('.drawer');
    document.querySelectorAll('[data-drawer-open]').forEach((b) => b.addEventListener('click', () => { ov && ov.classList.add('open'); dr && dr.classList.add('open'); }));
    const close = () => { ov && ov.classList.remove('open'); dr && dr.classList.remove('open'); };
    ov && ov.addEventListener('click', close);
    document.querySelectorAll('[data-drawer-close]').forEach((b) => b.addEventListener('click', close));
  });
})();

/* shared rendering helpers */
LM.esc = function (s) { return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); };
LM.normPhone = function (v) {
  let p = String(v ?? '').trim();
  p = p.replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
  p = p.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)));
  p = p.replace(/[\s\-()]/g, '');
  if (p.startsWith('+20')) p = '0' + p.slice(3);
  else if (p.startsWith('0020')) p = '0' + p.slice(4);
  else if (p.startsWith('20') && p.length === 12) p = '0' + p.slice(2);
  return p;
};
LM.priceHtml = function (price, old) {
  const now = `<span class="price-now">${LM.money(price)}</span>`;
  if (!old || !(Number(old) > Number(price))) return now;
  const off = Math.round(((old - price) / old) * 100);
  return `${now}<span class="price-old">${LM.money(old)}</span>${off >= 5 ? `<span class="price-off">خصم ${off}%</span>` : ''}`;
};
/* resized WebP variants of stored photos: /api/img/<id>?w=360|720 (falls back to the original when no variant exists) */
LM.imgW = (u, w) => (/^\/api\/img\/\d+$/.test(String(u || '')) ? u + '?w=' + w : u);
LM.imgSet = (u, sizes, eager) => {
  if (!/^\/api\/img\/\d+$/.test(String(u || ''))) return `src="${LM.esc(u)}"`;
  return `src="${u}?w=360" srcset="${u}?w=360 360w, ${u}?w=720 720w" sizes="${sizes || '(max-width:700px) 50vw, 25vw'}" width="360" height="480" decoding="async"${eager ? ' fetchpriority="high"' : ' loading="lazy"'}`;
};
LM.cardHtml = function (p) {
  const img = p.image_url ? `<img ${LM.imgSet(p.image_url)} alt="${LM.esc(p.name)}">` : 'صورة المنتج';
  const on = LM.favs.has(p.id);
  const _st = LM.stockOf(p);
  const oos = _st !== null && _st <= 0;
  const hot = !oos && !!p.is_best_seller;
  const low = !oos && !hot && LM.lowStockLeft(p);
  const dots = [...new Map((Array.isArray(p.variants) ? p.variants : []).filter((v) => v && v.color && v.color !== 'أساسي').map((v) => [v.color, v.color_hex])).entries()].slice(0, 5);
  return `<div class="glass pcard">
    <div class="ph-wrap">
      <a class="slot" href="product.html?id=${p.id}">${img}</a>
      ${oos ? '<span class="oos-badge">نفدت الكمية</span>' : ''}
      ${hot ? '<span class="hot-badge">الأكثر مبيعًا</span>' : ''}
      ${low ? `<span class="low-badge">باقي ${low} بس</span>` : ''}
      <button class="icon-btn fav ${on ? 'on' : ''}" data-fav="${p.id}" aria-label="مفضلة">${on ? LM.icons.heartFill : LM.icons.heart}</button>
    </div>
    <a href="product.html?id=${p.id}" class="nm">${LM.esc(p.name)}</a>
    <div class="ct">${LM.esc(p.subcategory || p.category || '')}${p.code ? ` <span style="color:var(--mute)">· ${LM.esc(p.code)}</span>` : ''}</div>
    ${dots.length ? `<div style="display:flex;gap:var(--sp-8);margin:var(--sp-4) 0 var(--sp-6)">${dots.map(([c, h]) => { const ci = (() => { try { const o = typeof p.color_images === 'string' ? JSON.parse(p.color_images || '{}') : (p.color_images || {}); return (o[c] || [])[0] || ''; } catch { return ''; } })(); return `<button type="button" class="cdot" aria-label="${LM.esc(c)}" title="${LM.esc(c)}" data-cimg="${LM.esc(ci)}" style="background:${LM.esc(h || 'var(--color-swatch-fallback)')}"></button>`; }).join('')}</div>` : ''}
    <div class="pr">${LM.priceHtml(p.price, p.old_price)}</div>
  </div>`;
};
LM.bindFavs = function (root) {
  root.querySelectorAll('[data-fav]').forEach((b) => b.addEventListener('click', () => {
    const on = LM.favs.toggle(Number(b.dataset.fav));
    b.classList.toggle('on', on);
    b.innerHTML = on ? LM.icons.heartFill : LM.icons.heart;
  }));
};

/* ===== Messenger contact: try the app, fall back to the page's web chat ===== */
LM.MSNGR_ID = '';
LM.MSNGR_WEB = '';
// Mobile taps stay plain navigations: messenger.com/t/<id> is a universal link, so iOS/Android
// hand it to the Messenger app when installed; otherwise the browser lands on the page's chat
// (login first), never the marketing page. JS redirects would break the universal-link handoff.
LM.openMessenger = function (ev) {
  if (/android|iphone|ipad|ipod/i.test(navigator.userAgent)) return; // let the href work
  if (ev) ev.preventDefault();
  window.open(LM.MSNGR_WEB, '_blank', 'noopener');
};

/* ===== Shared footer (stacked socials, all pages) ===== */
(function () {
  if (location.pathname.includes('admin') || /^cpandapanel\./.test(location.hostname)) return;
  const SOC = [
    { l: 'ماسنجر', u: '', c: 'soc-ms', h: LM.MSNGR_WEB, svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.36 2 2 6.13 2 11.7c0 2.91 1.19 5.44 3.14 7.17.16.14.26.35.26.57l.05 1.78c.02.57.61.94 1.13.71l1.98-.87c.17-.08.36-.09.54-.03.88.24 1.83.37 2.9.37 5.64 0 10-4.13 10-9.7S17.64 2 12 2zm5.98 7.46l-2.94 4.67c-.47.74-1.47.93-2.17.4l-2.34-1.75a.6.6 0 0 0-.72 0l-3.16 2.4c-.42.32-.97-.18-.69-.63l2.94-4.67c.47-.74 1.47-.93 2.17-.4l2.34 1.75c.2.15.51.15.72 0l3.16-2.4c.42-.32.97.18.69.63z"/></svg>' },
    { l: 'فيسبوك', u: '', c: 'soc-fb', h: '', svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 22v-8h2.7l.4-3.2h-3.1V8.7c0-.9.3-1.6 1.6-1.6h1.7V4.2c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.4-4 4.1v2.6H7.6V14h2.8v8h3.1z"/></svg>' },
    { l: 'إنستجرام', u: '', c: 'soc-ig', h: '', svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><circle cx="12" cy="12" r="3.8"/><circle cx="17.2" cy="6.8" r="1.2" fill="currentColor" stroke="none"/></svg>' },
    { l: 'تيك توك', u: '', c: 'soc-tt', h: '', svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.8 3c.4 2.1 1.9 3.7 4 4v3c-1.5 0-2.9-.5-4-1.3v6.5a5.7 5.7 0 1 1-5.7-5.7c.3 0 .7 0 1 .1v3.1a2.7 2.7 0 1 0 1.7 2.5V3h3z"/></svg>' },
  ];
  document.addEventListener('DOMContentLoaded', () => {
    if (document.querySelector('.ftr')) return;
    const f = document.createElement('footer');
    f.className = 'ftr';
    f.innerHTML = `
      <div class="ft-card">
        <h4>تواصلوا معنا</h4>
        <p>كلمونا في أي وقت، بنرد بسرعة</p>
        <a class="ft-wa" href="${SOC[0].h}" target="_blank" rel="noopener" onclick="LM.openMessenger(event)">${SOC[0].svg}</a>
        <div class="ft-secs">${SOC.slice(1).map((s) => `<a href="${s.h}" target="_blank" rel="noopener">${s.svg} ${s.l}</a>`).join('')}</div>
      </div>
      <nav class="ft-card ft-nav" aria-label="روابط مهمة">
        <a href="/track">طلباتي</a>
        <a href="/returns">الاستبدال والاسترجاع</a>
        <a href="/size-guide">اختيار المنتج المناسب</a>
        <a href="/faq">الأسئلة الشائعة</a>
        <a href="/privacy">سياسة الخصوصية</a>
        <a href="/terms">الشروط والأحكام</a>
      </nav>
      <small>Panda Kids Store © 2026 — ألعاب ومستلزمات أطفال في مكان واحد</small>`;
    document.body.appendChild(f);
  });
})();

/* ===== Shared map picker (Leaflet + OSM, free) -> Promise<{lat,lng}|null> ===== */
LM.loadLeaflet = function () {
  return new Promise((res, rej) => {
    if (window.L) return res();
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(css);
    const js = document.createElement('script'); js.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; js.onload = res; js.onerror = rej; document.head.appendChild(js);
  });
};
LM.pickLocation = function (start) {
  return new Promise(async (resolve) => {
    try { await LM.loadLeaflet(); } catch { LM.toast('الخريطة مش راضيين تفتح — تأكدوا من النت'); return resolve(null); }
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:var(--color-rgba-0-0-0-p5);z-index:var(--z-9999);display:flex;align-items:center;justify-content:center;padding:var(--sp-14)';
    ov.innerHTML = `<div style="background:var(--card);border-radius:var(--r-18);width:100%;max-width:var(--size-520);overflow:hidden">
      <div style="padding:var(--sp-12) var(--sp-14);font-weight:var(--fw-semibold)">حرّكوا الدبوس على مكانك بالظبط</div>
      <div id="lmMap" style="height:var(--size-320)"></div>
      <div style="display:flex;gap:var(--sp-8);padding:var(--sp-12) var(--sp-14);flex-wrap:wrap">
        <button class="btn" id="lmOk" style="flex:1">تأكيد الموقع</button>
        <button class="btn ghost" id="lmMe" style="flex:1">📡 استخدموا GPS</button>
        <button class="btn ghost" id="lmNo" style="min-width:var(--size-70)">إلغاء</button>
      </div></div>`;
    document.body.appendChild(ov);
    const st = start || { lat: 30.0444, lng: 31.2357 };
    const map = L.map('lmMap').setView([st.lat, st.lng], start ? 16 : 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(map);
    const mk = L.marker([st.lat, st.lng], { draggable: true }).addTo(map);
    map.on('click', (e) => mk.setLatLng(e.latlng));
    document.getElementById('lmMe').addEventListener('click', () => {
      if (!navigator.geolocation) return LM.toast('المتصفح مش بيدعم تحديد الموقع');
      navigator.geolocation.getCurrentPosition(
        (pos) => { const ll = { lat: pos.coords.latitude, lng: pos.coords.longitude }; mk.setLatLng(ll); map.setView(ll, 17); },
        () => LM.toast('مش قادرين نوصل لموقعك — حرّكوا الدبوس بإيدك'), { timeout: 10000 });
    });
    document.getElementById('lmOk').addEventListener('click', () => {
      const ll = mk.getLatLng();
      ov.remove();
      resolve({ lat: Math.round(ll.lat * 1e6) / 1e6, lng: Math.round(ll.lng * 1e6) / 1e6 });
    });
    document.getElementById('lmNo').addEventListener('click', () => { ov.remove(); resolve(null); });
  });
};

/* ---- branding: custom logos set from admin (owner) ---- */
fetch('/api/settings').then((r) => (r.ok ? r.json() : null)).then((s) => {
  if (!s) return;
  if (s.logo_light) document.querySelectorAll('.hdr .logo.light-only').forEach((i) => { i.src = LM.imgW(s.logo_light, 360); });
  if (s.logo_dark) document.querySelectorAll('.hdr .logo.dark-only').forEach((i) => { i.src = LM.imgW(s.logo_dark, 360); });
  if (s.logo_favicon) document.querySelectorAll('link[rel="icon"],link[rel="apple-touch-icon"]').forEach((l) => { l.href = LM.imgW(s.logo_favicon, 360); });
}).catch(() => {});

/* ---- dynamic categories (admin-managed) ---- */
LM.loadCats = async function () {
  try {
    const c = JSON.parse(sessionStorage.getItem('panda_cats') || 'null');
    if (c && c.t > Date.now() - 5 * 60e3) return c.d;
  } catch {}
  try {
    const r = await fetch('/api/categories');
    const j = await r.json();
    const d = Array.isArray(j.categories) ? j.categories : [];
    try { sessionStorage.setItem('panda_cats', JSON.stringify({ t: Date.now(), d })); } catch {}
    return d;
  } catch { return []; }
};
LM.renderCats = function (cats) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  // header nav: keep first (الرئيسية) and last (تواصل) links, rebuild the middle
  document.querySelectorAll('[data-cats="nav"]').forEach((nav) => {
    const links = [...nav.querySelectorAll('a')];
    if (links.length < 2) return;
    links.slice(1, -1).forEach((a) => a.remove());
    const before = links[links.length - 1];
    cats.forEach((c) => {
      const a = document.createElement('a');
      a.href = 'shop.html?cat=' + encodeURIComponent(c.name);
      a.dataset.navcat = c.name;
      a.textContent = c.name;
      nav.insertBefore(a, before);
    });
  });
  // shop sidebar tree
  document.querySelectorAll('[data-cats="tree"]').forEach((tree) => {
    tree.innerHTML = '<h3>الأقسام</h3><a class="it" href="shop.html" data-cat="">الكل</a>' + cats.map((c) =>
      `<a class="it" href="shop.html?cat=${encodeURIComponent(c.name)}" data-cat="${esc(c.name)}">${esc(c.name)}</a>` +
      (c.subs || []).map((s) => `<a class="it sub" href="shop.html?cat=${encodeURIComponent(c.name)}&sub=${encodeURIComponent(s.name)}" data-cat="${esc(c.name)}" data-sub="${esc(s.name)}">${esc(s.name)}</a>`).join('')
    ).join('');
  });
  // mobile drawer: keep first (الرئيسية) and last (تواصل) links
  document.querySelectorAll('[data-cats="drawer"]').forEach((dr) => {
    const links = [...dr.querySelectorAll('a')];
    if (links.length < 2) return;
    links.slice(1, -1).forEach((a) => a.remove());
    const before = links[links.length - 1];
    cats.forEach((c) => {
      const a = document.createElement('a');
      a.href = 'shop.html?cat=' + encodeURIComponent(c.name);
      a.textContent = c.name;
      dr.insertBefore(a, before);
      (c.subs || []).forEach((s) => {
        const sa = document.createElement('a');
        sa.className = 'sub';
        sa.href = 'shop.html?cat=' + encodeURIComponent(c.name) + '&sub=' + encodeURIComponent(s.name);
        sa.textContent = s.name;
        dr.insertBefore(sa, before);
      });
    });
  });
  // home circles: one card per main category, reusing the existing icon templates
  document.querySelectorAll('[data-cats="circles"]').forEach((row) => {
    const tpls = [...row.querySelectorAll('a.cat')];
    if (!tpls.length) return;
    row.innerHTML = cats.map((c, i) => {
      const tpl = tpls[Math.min(i, tpls.length - 1)];
      const icon = tpl.querySelector('.ic').innerHTML;
      const subs = (c.subs || []).map((s) => `<i>${esc(s.name)}</i>`).join('');
      const small = (c.subs || []).map((s) => esc(s.name)).join(' و');
      return `<a class="glass cat" href="shop.html?cat=${encodeURIComponent(c.name)}"><span class="ic">${icon}</span><span class="tt"><b>${esc(c.name)}</b><small>${small}</small><span class="subs">${subs}</span></span></a>`;
    }).join('');
  });
};
document.addEventListener('DOMContentLoaded', async () => {
  if (!document.querySelector('[data-cats]')) return;
  const cats = await LM.loadCats();
  if (cats.length) LM.renderCats(cats);
});

/* ---- engagement helpers (device-local only, nothing leaves the browser) ---- */
LM.stockOf = function (p) {
  const vars = Array.isArray(p.variants) ? p.variants : [];
  if (vars.length) return vars.reduce((s, v) => s + (Number(v.stock) || 0), 0);
  return p.stock === null || p.stock === undefined ? null : Number(p.stock);
};
// honest low-stock: only when the real remaining count is 1..3
LM.lowStockLeft = function (p) {
  const s = LM.stockOf(p);
  return s !== null && s > 0 && s <= 3 ? s : 0;
};
LM.recent = {
  list() { return LM.store.get('panda_recent', []); },
  add(id) {
    let r = LM.recent.list().filter((x) => x !== id);
    r.unshift(id);
    LM.store.set('panda_recent', r.slice(0, 10));
  },
};
LM.affinity = {
  all() { return LM.store.get('panda_affinity', {}); },
  bump(cat, sub) {
    if (!cat) return;
    const a = LM.affinity.all();
    a[cat] = (a[cat] || 0) + 1;
    if (sub) a[cat + '>' + sub] = (a[cat + '>' + sub] || 0) + 1;
    LM.store.set('panda_affinity', a);
  },
  score(p) {
    const a = LM.affinity.all();
    return (a[p.category] || 0) + 2 * (a[p.category + '>' + p.subcategory] || 0);
  },
};


/* product cards: big color dots swap the card photo; tapping anywhere else on the card opens the product */
document.addEventListener('click', (e) => {
  const card = e.target.closest && e.target.closest('.pcard');
  if (!card) return;
  const dot = e.target.closest('.cdot');
  if (dot) {
    e.preventDefault(); e.stopPropagation();
    const u = dot.dataset.cimg, im = card.querySelector('.slot img');
    if (u && im) { im.removeAttribute('srcset'); im.src = LM.imgW(u, 720); }
    card.querySelectorAll('.cdot').forEach((d) => d.classList.toggle('on', d === dot));
    return;
  }
  if (e.target.closest('a,button,[data-fav]')) return;
  const a = card.querySelector('a.nm, a.slot');
  if (a && a.href) location.href = a.href;
});
