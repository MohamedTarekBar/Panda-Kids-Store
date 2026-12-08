/* Reports screen for the Panda admin panel: a date range, then sales, best sellers and sales by
   governorate, with a CSV for each table.
   Self-contained on purpose: it injects its own tab, its own section and its own menu entry, so the
   only change to the existing panel is one <script> line in admin.html. It reads the same
   /api/admin/reports endpoint for everything, and never writes. */
(function () {
  const ROLE_OK = ['owner', 'orders'];
  const E = (s) => escHtml(s == null ? '' : String(s));
  const A = (s) => escAttr(s == null ? '' : String(s));
  const money = (n) => (n == null ? '—' : (Math.round(Number(n) * 100) / 100).toLocaleString('en-EG') + ' ج.م');
  const num = (n) => (n == null ? '—' : Number(n).toLocaleString('en-EG'));
  const ST = { new: 'جديد', confirmed: 'مؤكد', shipped: 'تم الشحن', delivered: 'تم التسليم', canceled: 'ملغي', returned: 'مرتجع', returned_shipment: 'مرتجع شحن', returned_customer: 'مرتجع عميل' };
  const PAY = { cod: 'الدفع عند الاستلام', instapay: 'إنستاباي', xpay: 'بطاقة أونلاين' };

  const css = `
  #repBar{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end}
  #repBar label{font-size:12.5px;color:var(--mute);display:flex;flex-direction:column;gap:4px}
  #repBar input[type=date]{padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:inherit;font:inherit}
  #repQuick{display:flex;gap:6px;flex-wrap:wrap}
  #repQuick button{font-size:12.5px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:transparent;color:inherit;cursor:pointer}
  #repQuick button.on{background:var(--bur,#2e7d32);border-color:transparent;color:#fff}
  #repBody{display:grid;grid-template-columns:1fr;gap:12px}
  @media(min-width:820px){#repBody{grid-template-columns:1fr 1fr}#repBody .wide{grid-column:1/-1}}
  #repBody .rc{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px}
  #repBody .rh{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px}
  #repBody .rh b{font-size:14px}
  #repBody .kpi{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  #repBody .kpi div{background:rgba(127,127,127,.07);border-radius:12px;padding:10px 6px;text-align:center;min-width:0}
  #repBody .kpi b{display:block;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #repBody .rc{min-width:0}
  @media(max-width:560px){#repBody .kpi{grid-template-columns:1fr 1fr}#repBody .kpi b{font-size:13.5px}#repBody .kpi span{font-size:11px}}
  #repBody .kpi span{font-size:11.5px;color:var(--mute)}
  #repBody table{width:100%;border-collapse:collapse;font-size:13px}
  #repBody th,#repBody td{padding:7px 4px;border-top:1px dashed var(--line);text-align:right}
  #repBody th{color:var(--mute);font-weight:600;font-size:12px;border-top:0}
  #repBody td.n{font-variant-numeric:tabular-nums}
  #repBody .empty{color:var(--mute);font-size:13px;padding:8px 0}
  #repChart{display:flex;gap:2px;align-items:flex-end;overflow-x:auto;padding:2px 0 0}
  #repChart .col{flex:1 0 10px;max-width:36px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:3px;height:104px}
  #repChart .b{width:100%;background:var(--gold,#4DAF4A);border-radius:6px 6px 2px 2px;min-height:2px;opacity:.9;transition:opacity .15s}
  #repChart .col:hover .b{opacity:1}
  #repChart .b.zero{background:var(--line);opacity:.7}
  #repChart .lb{font-size:9.5px;color:var(--mute);white-space:nowrap;line-height:1}
  #repChart .lb.hide{visibility:hidden}
  #repAxisTop{display:flex;justify-content:space-between;font-size:11px;color:var(--mute);margin-bottom:4px}
  #repNote{font-size:11.5px;color:var(--mute);margin-top:6px}
  .repCsv{font-size:11.5px;padding:5px 10px;border-radius:8px;border:1px solid var(--line);background:transparent;color:inherit;cursor:pointer}
  `;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const cairo = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const shift = (iso, days) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
  const today = () => cairo(new Date());
  const short = (d) => (d || '').slice(5);

  let state = { from: shift(today(), -29), to: today() };
  let inflight = null;

  function build() {
    const tabs = document.querySelector('.adm-tabs');
    if (tabs && !tabs.querySelector('button[data-tab="reports"]')) {
      const b = document.createElement('button');
      b.dataset.tab = 'reports';
      b.dataset.roles = 'owner orders';
      b.textContent = 'التقارير';
      const before = tabs.querySelector('button[data-tab="activity"]');
      tabs.insertBefore(b, before || null);
      b.addEventListener('click', () => render());
    }
    const content = document.querySelector('.adm-content');
    if (content && !document.getElementById('tab-reports')) {
      const s = document.createElement('section');
      s.id = 'tab-reports';
      s.style.display = 'none';
      s.innerHTML = `
        <div class="glass" style="padding:var(--sp-16);margin-bottom:var(--sp-12)">
          <div id="repBar">
            <label>من<input type="date" id="repFrom"></label>
            <label>إلى<input type="date" id="repTo"></label>
            <div id="repQuick">
              <button data-q="today">اليوم</button>
              <button data-q="7">٧ أيام</button>
              <button data-q="30">٣٠ يومًا</button>
              <button data-q="month">الشهر الحالي</button>
            </div>
            <button class="btn" id="repGo" style="min-height:38px">عرض التقرير</button>
          </div>
        </div>
        <div id="repBody"></div>`;
      content.appendChild(s);
      const from = s.querySelector('#repFrom'), to = s.querySelector('#repTo');
      from.value = state.from; to.value = state.to;
      const apply = () => { state = { from: from.value || state.from, to: to.value || state.to }; render(); };
      s.querySelector('#repGo').addEventListener('click', apply);
      from.addEventListener('change', apply);
      to.addEventListener('change', apply);
      s.querySelectorAll('#repQuick button').forEach((btn) => btn.addEventListener('click', () => {
        const q = btn.dataset.q;
        const t = today();
        state = q === 'today' ? { from: t, to: t } : q === 'month' ? { from: t.slice(0, 8) + '01', to: t } : { from: shift(t, -(Number(q) - 1)), to: t };
        from.value = state.from; to.value = state.to;
        s.querySelectorAll('#repQuick button').forEach((x) => x.classList.toggle('on', x === btn));
        render();
      }));
      const d30 = s.querySelector('#repQuick button[data-q="30"]');
      if (d30) d30.classList.add('on');
    }
    // the sidebar menu is rebuilt by the panel from navItemsFor(): add the entry there once
    if (typeof navItemsFor === 'function' && !window.__repNav) {
      window.__repNav = true;
      const orig = navItemsFor;
      window.navItemsFor = function () {
        const groups = orig();
        if (!ROLE_OK.includes(window.role)) return groups;
        const item = { t: 'reports', l: 'التقارير', roles: 'owner orders', ic: '' };
        const last = groups[groups.length - 1];
        if (last) last.items = last.items.concat([item]); else groups.push({ g: 'التقارير', items: [item] });
        return groups;
      };
    }
  }

  async function api(path) { return LM.api(path, { headers: auth(), fresh: 1 }); }

  function csvButton(table, label) {
    return `<button class="repCsv" data-csv="${A(table)}">⬇️ ${E(label)}</button>`;
  }

  function paint(d) {
    const box = document.getElementById('repBody');
    if (!box) return;
    const t = d.totals || {};
    const days = d.days || [];
    const maxRev = Math.max(1, ...days.map((x) => x.revenue));
    const perRow = (window.innerWidth || 1024) < 560 ? 3 : 6; // a readable date under a few bars, never a crowd
    const step = Math.max(1, Math.ceil(days.length / perRow));
    const bars = days.map((x, i) => {
      const h = Math.max(2, Math.round((x.revenue / maxRev) * 84));
      const show = i === 0 || i === days.length - 1 || i % step === 0;
      return `<div class="col" title="${A(x.d)} · ${A(money(x.revenue))} · ${A(num(x.orders))} طلب"><div class="b${x.revenue ? '' : ' zero'}" style="height:${h}px"></div><span class="lb${show ? '' : ' hide'}">${E(short(x.d))}</span></div>`;
    }).join('');
    const bestRows = (d.best || []).map((b, i) => `<tr><td class="n">${i + 1}</td><td>${E(b.name)}</td><td class="n">${num(b.qty)}</td><td class="n">${money(b.revenue)}</td></tr>`).join('');
    const govRows = (d.gov || []).map((g) => `<tr><td>${E(g.governorate)}</td><td class="n">${num(g.orders)}</td><td class="n">${money(g.revenue)}</td></tr>`).join('');
    const payRows = (d.payment || []).map((p) => `<tr><td>${E(PAY[p.method] || p.method)}</td><td class="n">${num(p.orders)}</td><td class="n">${money(p.revenue)}</td></tr>`).join('');
    const stRows = (d.status || []).map((s) => `<tr><td>${E(ST[s.status] || s.status)}</td><td class="n">${num(s.n)}</td></tr>`).join('');
    const custRows = (d.customers || []).map((c) => `<tr><td>${E(c.name || 'بدون اسم')}</td><td style="direction:ltr;text-align:right">${E(c.phone)}</td><td class="n">${num(c.orders)}</td><td class="n">${money(c.spent)}</td></tr>`).join('');
    box.innerHTML = `
      <div class="rc wide"><div class="rh"><b>الفترة ${E(d.range.from)} ← ${E(d.range.to)}</b><span style="font-size:12px;color:var(--mute)">بتوقيت القاهرة</span></div>
        <div class="kpi">
          <div><b>${num(t.orders)}</b><span>طلب</span></div>
          <div><b>${money(t.revenue)}</b><span>المبيعات</span></div>
          <div><b>${money(t.aov)}</b><span>متوسط الطلب</span></div>
          <div><b>${num(t.items)}</b><span>قطعة مبيعة</span></div>
          <div><b>${num(t.canceled)}</b><span>ملغي</span></div>
          <div><b>${num(t.returned)}</b><span>مرتجع</span></div>
          ${d.owner ? `<div><b>${money(t.margin)}</b><span>الهامش${t.lines_without_cost ? ' *' : ''}</span></div><div><b>${money(t.shipping)}</b><span>الشحن</span></div><div><b>${money(t.discount)}</b><span>الخصومات</span></div>` : ''}
        </div>
        ${d.owner && t.lines_without_cost ? `<div id="repNote">* ${num(t.lines_without_cost)} بند بلا سعر تكلفة مسجل، فيُحسب هامشه كاملًا.</div>` : ''}
      </div>
      <div class="rc wide"><div class="rh"><b>المبيعات يومًا بيوم</b>${csvButton('days', 'CSV')}</div>
        ${days.length ? `<div id="repAxisTop"><span>أقصى يوم ${money(maxRev === 1 ? 0 : maxRev)}</span><span>${num(days.length)} يوم</span></div>
        <div id="repChart">${bars}</div>` : '<div class="empty">لا توجد مبيعات في هذه الفترة.</div>'}
      </div>
      <div class="rc"><div class="rh"><b>الأكثر مبيعًا</b>${csvButton('best', 'CSV')}</div>
        ${bestRows ? `<table><thead><tr><th>#</th><th>المنتج</th><th>قطع</th><th>المبيعات</th></tr></thead><tbody>${bestRows}</tbody></table>` : '<div class="empty">لا توجد مبيعات في هذه الفترة.</div>'}</div>
      <div class="rc"><div class="rh"><b>المبيعات حسب المحافظة</b>${csvButton('gov', 'CSV')}</div>
        ${govRows ? `<table><thead><tr><th>المحافظة</th><th>طلبات</th><th>المبيعات</th></tr></thead><tbody>${govRows}</tbody></table>` : '<div class="empty">لا توجد مبيعات في هذه الفترة.</div>'}</div>
      <div class="rc"><div class="rh"><b>طرق الدفع</b>${csvButton('payment', 'CSV')}</div>
        ${payRows ? `<table><thead><tr><th>الطريقة</th><th>طلبات</th><th>المبيعات</th></tr></thead><tbody>${payRows}</tbody></table>` : '<div class="empty">لا توجد بيانات.</div>'}</div>
      <div class="rc"><div class="rh"><b>حالات الطلبات</b>${csvButton('status', 'CSV')}</div>
        ${stRows ? `<table><thead><tr><th>الحالة</th><th>عدد</th></tr></thead><tbody>${stRows}</tbody></table>` : '<div class="empty">لا توجد بيانات.</div>'}</div>
      ${d.owner ? `<div class="rc wide"><div class="rh"><b>أفضل العملاء</b>${csvButton('customers', 'CSV')}</div>
        ${custRows ? `<table><thead><tr><th>العميل</th><th>الموبايل</th><th>طلبات</th><th>إجمالي الشراء</th></tr></thead><tbody>${custRows}</tbody></table>` : '<div class="empty">لا توجد بيانات.</div>'}</div>` : ''}`;
    box.querySelectorAll('[data-csv]').forEach((b) => b.addEventListener('click', () => download(b.dataset.csv)));
  }

  async function download(table) {
    try {
      const url = `/api/admin/reports?from=${encodeURIComponent(state.from)}&to=${encodeURIComponent(state.to)}&format=csv&table=${encodeURIComponent(table)}`;
      const r = await fetch(url, { headers: auth() });
      if (!r.ok) throw new Error('http ' + r.status);
      const blob = await r.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `panda-${table}-${state.from}_${state.to}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { alert('تعذّر تحميل الملف: ' + (e.message || e)); }
  }

  async function render() {
    const box = document.getElementById('repBody');
    if (!box) return;
    if (inflight) return inflight;
    box.innerHTML = '<div class="rc wide" style="opacity:.6"><div class="empty">جارٍ تجهيز التقرير…</div></div>';
    inflight = (async () => {
      try {
        const d = await api(`/api/admin/reports?from=${encodeURIComponent(state.from)}&to=${encodeURIComponent(state.to)}`);
        paint(d);
        return d;
      } catch (e) {
        if (e.status !== 401) box.innerHTML = '<div class="rc wide"><div class="empty">تعذّر تحميل التقرير حاليًا. جرّب مرة أخرى.</div></div>';
      } finally { inflight = null; }
    })();
    return inflight;
  }

  build();
  window.renderReports = render;
})();
