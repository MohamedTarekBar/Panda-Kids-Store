/* Decisions dashboard for the Panda admin home. Additive: reads /api/admin/dashboard, every card links to the order 360 / customer 360 / the relevant tab. */
(function () {
  const CT = (t) => { try { const x = String(t || ''); const d = new Date(x.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(x) ? '' : 'Z')); if (isNaN(d)) return x.slice(0, 16); const q = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).reduce((m, r) => (m[r.type] = r.value, m), {}); return `${q.year}-${q.month}-${q.day} ${q.hour}:${q.minute}`; } catch { return String(t || '').slice(0, 16); } };
  const E = (s) => escHtml(s == null ? '' : String(s));
  const A = (s) => escAttr(s == null ? '' : String(s));
  const money = (n) => (n == null ? '—' : (Math.round(Number(n) * 100) / 100).toLocaleString('en-EG') + ' ج.م');
  const cleanPhone = (p) => String(p || '').replace(/[\s-]/g, '');
  const intl = (p) => cleanPhone(p).replace(/^0/, '20');
  const css = `
  #dash{display:grid;grid-template-columns:1fr;gap:12px;margin-bottom:14px}
  @media(min-width:760px){#dash{grid-template-columns:1fr 1fr}#dash .wide{grid-column:1/-1}}
  #dash .dc{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px}
  #dash .dh{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}
  #dash .dh b{font-size:14px}#dash .dh .n{min-width:28px;text-align:center;padding:2px 10px;border-radius:99px;background:var(--bur,#2e7d32);color:#fff;font-size:13px;font-weight:700}
  #dash .dh .n.hot{background:#b3261e}#dash .dh .n.zero{background:rgba(127,127,127,.25);color:inherit}
  #dash a.r{display:flex;justify-content:space-between;gap:8px;padding:9px 0;border-top:1px dashed var(--line);color:inherit;text-decoration:none;font-size:13px}
  #dash .sub{color:var(--mute);font-size:12px}
  #dash .more{display:inline-block;margin-top:8px;font-size:13px;color:var(--bur,#2e7d32);font-weight:700}
  #dash .kp{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:center}
  #dash .kp div{background:rgba(127,127,127,.07);border-radius:12px;padding:10px 4px}
  #dash .kp b{display:block;font-size:15px}#dash .kp span{font-size:11.5px;color:var(--mute)}
  #dash .empty{color:var(--mute);font-size:13px;padding:6px 0}
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  const goTab = (tab, status) => { const b = document.querySelector('.adm-tabs button[data-tab="' + tab + '"]'); if (b) b.click(); if (status !== undefined) setTimeout(() => { const c = document.querySelector('#orderFilter button[data-st="' + status + '"]'); if (c) c.click(); }, 80); };

  function ordCard(title, blk, opts) {
    const rows = (blk.orders || []).map((o) => `<a class="r" href="#" data-o360="${A(o.code)}"><span><b style="direction:ltr;display:inline-block">${E(o.code)}</b><div class="sub">${E(o.customer_name)} · ${E(o.governorate)}</div></span><span style="text-align:left">${money(o.total)}<div class="sub">${CT(o.created_at).slice(5)}</div></span></a>`).join('');
    return `<div class="dc"><div class="dh"><b>${title}</b><span class="n ${blk.n ? (opts.hot ? 'hot' : '') : 'zero'}">${blk.n}</span></div>${rows || `<div class="empty">${opts.empty}</div>`}${opts.tab ? `<a class="more" href="#" data-gotab="${opts.tab}" data-gost="${opts.st == null ? '' : opts.st}">عرض الكل ‹</a>` : ''}</div>`;
  }
  const period = (t, p, owner) => `<div><div class="sub" style="margin-bottom:6px;font-weight:700">${t}</div><div class="kp"><div><b>${p.orders}</b><span>طلبات</span></div><div><b>${money(p.revenue)}</b><span>المبيعات</span></div>${owner ? `<div><b>${money(p.margin)}</b><span>الهامش${p.lines_without_cost ? ' *' : ''}</span></div>` : ''}</div></div>`;

  function paint(d) {
    const box = document.getElementById('dash'); if (!box) return;
    const F = {}; (d.funnel || []).forEach((r) => { F[r.type] = r.n; });
    const stages = [['الزيارات', F.page_view || 0], ['مشاهدة منتج', F.product_view || 0], ['الإضافة للسلة', F.add_to_cart || 0], ['بدء الطلب', F.initiate_checkout || 0], ['إتمام الطلب', F.order_placed || 0]];
    for (let i = 1; i < stages.length; i++) if (stages[i][1] > stages[i - 1][1]) stages[i][1] = stages[i - 1][1];
    const anyMissing = d.owner && (d.periods.today.lines_without_cost || d.periods.week.lines_without_cost || d.periods.month.lines_without_cost);
    box.innerHTML = [
      ordCard('طلبات تحتاج إلى تأكيد', d.need_confirm, { hot: true, empty: 'لا توجد طلبات جديدة.', tab: 'orders', st: 'new' }),
      ordCard('الشحن قيد التأكيد (حدّدوا الرسوم)', d.shipping_pending, { hot: true, empty: 'لا توجد طلبات بانتظار تحديد الشحن.' }),
      ordCard('طلبات مؤكدة وجاهزة للشحن', d.to_ship, { empty: 'لا توجد طلبات بانتظار الشحن.', tab: 'orders', st: 'confirmed' }),
      `<div class="dc"><div class="dh"><b>سلات متروكة</b><span class="n ${d.leads.n ? '' : 'zero'}">${d.leads.n}</span></div>${(d.leads.items || []).map((l) => `<a class="r" href="#" data-c360="" data-phone="${A(l.phone)}" data-name="${A(l.name)}"><span>${E(l.name || 'بدون اسم')}<div class="sub" style="direction:ltr;text-align:right">${E(l.phone)}</div></span><span style="text-align:left">${l.items_count} منتج · ${money(l.items_total)}<div class="sub">${CT(l.created_at).slice(5)}</div></span></a>`).join('') || '<div class="empty">لا توجد سلات متروكة.</div>'}</div>`,
      `<div class="dc wide"><div class="dh"><b>الأداء</b></div><div style="display:grid;gap:12px">${period('اليوم', d.periods.today, d.owner)}${period('آخر ٧ أيام', d.periods.week, d.owner)}${period('آخر ٣٠ يومًا', d.periods.month, d.owner)}</div>${d.owner ? `<div class="sub" style="margin-top:8px">الهامش = سعر البيع − سعر التكلفة المسجل للمنتج، قبل الشحن والمصروفات.${anyMissing ? ' * بعض البنود بلا تكلفة مسجلة فيُحسب هامشها كاملًا.' : ''}</div>` : ''}</div>`,
      `<div class="dc"><div class="dh"><b>مخزون منخفض أو نافد</b><span class="n ${d.stock.length ? 'hot' : 'zero'}">${d.stock.length}</span></div>${d.stock.map((p) => `<a class="r" href="#" data-gotab="inventory"><span>${E(p.name)}<div class="sub">${E(p.code || '')}</div></span><span style="color:${p.stock <= 0 ? '#b3261e' : 'inherit'};font-weight:700">${p.stock <= 0 ? 'نفد' : 'المتبقي ' + p.stock}</span></a>`).join('') || '<div class="empty">المخزون كافٍ.</div>'}<a class="more" href="#" data-gotab="inventory">إدارة المخزون ‹</a></div>`,
      `<div class="dc"><div class="dh"><b>الأكثر مبيعًا (٣٠ يومًا)</b></div>${(d.top || []).map((t) => `<a class="r" href="product.html?id=${t.id}" target="_blank" rel="noopener"><span>${E(t.name)}</span><span>${t.qty} قطعة · ${money(t.revenue)}</span></a>`).join('') || '<div class="empty">لا توجد مبيعات بعد.</div>'}</div>`,
      `<div class="dc wide"><div class="dh"><b>رحلة الشراء (آخر ٣٠ يومًا)</b></div><div style="display:flex;gap:6px;align-items:flex-end">${stages.map((s, i) => { const max = stages[0][1] || 1; const h = Math.max(6, Math.round((s[1] / max) * 44)); const pct = i > 0 && stages[i - 1][1] > 0 ? Math.round((s[1] / stages[i - 1][1]) * 100) + '% تابعوا' : ''; return `<div style="flex:1;text-align:center"><div class="sub" style="height:16px">${pct}</div><div style="height:${h}px;background:var(--bur,#2e7d32);border-radius:8px 8px 0 0;opacity:${1 - i * 0.15}"></div><b style="font-size:13px">${s[1]}</b><div class="sub">${s[0]}</div></div>`; }).join('')}</div></div>`,
    ].join('');
    box.querySelectorAll('[data-gotab]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); goTab(a.dataset.gotab, a.dataset.gost === undefined || a.dataset.gost === '' && a.dataset.gotab !== 'orders' ? undefined : a.dataset.gost); }));
  }

  // ---- header tiles (from the same payload: no second request) ----
  function tiles(t) {
    const g = document.getElementById('statGrid'); if (!g || !t) return;
    const keep = [...g.children].find((n) => (n.textContent || '').includes('أخطاء المتجر'));
    g.innerHTML = `
    <div class="glass stat"><b>${t.orders_new}</b><span>طلب جديد</span></div>
    <div class="glass stat"><b>${t.orders_total}</b><span>كل الطلبات</span></div>
    <div class="glass stat"><b>${Number(t.revenue).toLocaleString('en-EG')}</b><span>إجمالي المبيعات (ج.م)</span></div>
    <div class="glass stat"><b>${t.products}</b><span>منتج معروض</span></div>
    <div class="glass stat"><b>${t.views_today ?? 0}</b><span>زيارة اليوم</span></div>
    <div class="glass stat"><b>${t.views_total ?? 0}</b><span>كل الزيارات</span></div>
    <div class="glass stat"><b>${t.leads_open ?? 0}</b><span>سلة متروكة</span></div>
    <div class="glass stat"><b>${t.out_of_stock ?? 0}</b><span>منتج نفد</span></div>`;
    const stale = !window.__errAt || Date.now() - window.__errAt > 300000;
    if (stale && typeof loadErrors === 'function') { window.__errAt = Date.now(); loadErrors(); } else if (keep) g.appendChild(keep);
  }

  // ---- load: paint the last snapshot instantly, refresh once, never two requests at the same time, nothing while the tab is hidden ----
  const KEY = 'adm_dash_snap';
  let inflight = null, lastHash = '';
  function snapKey() { try { return KEY + ':' + (LM.staff && LM.staff.role || 'u'); } catch { return KEY; } }
  function show(d) { const h = JSON.stringify(d); if (h === lastHash) return; lastHash = h; paint(d); tiles(d.totals); }
  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      const d = await LM.api('/api/admin/dashboard', { headers: auth(), fresh: 1 });
      show(d); try { localStorage.setItem(snapKey(), JSON.stringify({ at: Date.now(), d })); } catch {}
      return d;
    })();
    try { return await inflight; } finally { inflight = null; }
  }
  const skeleton = () => '<div class="dc wide" style="min-height:140px;opacity:.55"><div class="empty">جارٍ تحميل لوحة القرارات…</div></div>';

  async function render() {
    const home = document.getElementById('tab-home'); if (!home) return;
    let box = document.getElementById('dash');
    if (!box) { box = document.createElement('div'); box.id = 'dash'; home.insertBefore(box, home.firstChild); }
    if (LM.staff && LM.staff.role === 'vendor') { box.style.display = 'none'; return; }
    if (!box.firstChild) {
      let snap = null; try { snap = JSON.parse(localStorage.getItem(snapKey()) || 'null'); } catch {}
      if (snap && snap.d && Date.now() - snap.at < 864e5) show(snap.d); else box.innerHTML = skeleton();
    }
    try { await load(); }
    catch (e) { if (e.status === 401) return; if (!lastHash) box.innerHTML = '<div class="dc wide"><div class="empty">تعذّر تحميل لوحة القرارات حاليًا.</div></div>'; }
  }
  // refreshStats used to call /api/admin/stats (9 queries on Panda) plus the dashboard: now one request feeds both.
  window.refreshStats = async function () {
    if (document.hidden && lastHash) return {};
    await render();
    try { return JSON.parse(lastHash).totals || {}; } catch { return {}; }
  };
  window.renderDash = render;
})();
