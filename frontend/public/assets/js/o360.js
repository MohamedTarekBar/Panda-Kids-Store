/* Order 360 + Customer 360 (Panda admin). Additive: uses existing admin APIs only. */
(function () {
  const E = (s) => escHtml(s == null ? '' : String(s));
  const A = (s) => escAttr(s == null ? '' : String(s));
  const PM = { cod: 'الدفع عند الاستلام', xpay: 'بطاقة (دفع إلكتروني)', instapay: 'إنستاباي' };
  const PS = { paid: 'مدفوع', pending: 'بانتظار الدفع', failed: 'فشل الدفع' };
  const AT = { home: 'منزل', work: 'عمل' };
  const money = (n) => (n == null ? '—' : (Math.round(Number(n) * 100) / 100) + ' ج.م');
  const cleanPhone = (p) => String(p || '').replace(/[\s-]/g, '');
  const intl = (p) => cleanPhone(p).replace(/^0/, '20');

  // Gender-neutral formal MSA WhatsApp templates (replace the older per-status messages)

  // Customer requests (disputes, account deletion): list, status and staff reply, shown on the order and customer 360 pages.
  const RK = { delete: 'طلب حذف حساب', dispute: 'شكوى على طلب' };
  async function reqCard(box, q) {
    try {
      const d = await LM.api('/api/admin/requests?' + q, { headers: auth() });
      const rs = d.requests || [];
      if (!rs.length) return;
      const st = d.statuses || {};
      const div = document.createElement('div'); div.className = 'card';
      div.innerHTML = '<h3>طلبات وشكاوى العميل</h3>' + rs.map((r) => `<div data-rq="${r.id}" style="border:var(--size-1) solid var(--line);border-radius:var(--r-10);padding:var(--sp-8) var(--sp-10);margin-bottom:var(--sp-8)">
        <div><b>${RK[r.kind] || E(r.kind)}</b>${r.order_code ? ' · <span style="direction:ltr;display:inline-block">' + E(r.order_code) + '</span>' : ''} <span class="tag">${E(String(r.created_at).slice(0, 16))}</span></div>
        <div class="tag">السبب: ${E(r.reason)}${r.details ? ' · ' + E(r.details) : ''}</div>
        <div class="acts" style="margin-top:var(--sp-6)"><select data-s>${Object.keys(st).map((k) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${E(st[k])}</option>`).join('')}</select></div>
        <textarea data-r rows="2" maxlength="800" placeholder="رد الفريق (يظهر للعميل في حسابه)" style="width:100%;margin-top:var(--sp-6)">${E(r.staff_reply || '')}</textarea>
        <button class="btn ghost" data-save style="margin-top:var(--sp-6)">حفظ</button>
        ${r.kind === 'delete' ? '<div class="tag" style="margin-top:var(--sp-6)">لتنفيذ الحذف استخدم زر حذف العميل في قائمة العملاء (للمالك).</div>' : ''}</div>`).join('');
      div.querySelectorAll('[data-save]').forEach((b) => { b.onclick = () => { const row = b.closest('[data-rq]'); LM.api('/api/admin/requests', { method: 'PUT', headers: auth(), body: JSON.stringify({ id: Number(row.dataset.rq), status: row.querySelector('[data-s]').value, staff_reply: row.querySelector('[data-r]').value }) }).then(() => LM.toast('تم الحفظ')).catch(() => LM.toast('تعذّر الحفظ')); }; });
      box.appendChild(div);
    } catch { /* optional card */ }
  }

  window.orderWa = function (o) {
    const n = o.customer_name || 'عميلنا الكريم';
    const m = {
      new: `مرحبًا ${n}، نشكركم على الطلب من Panda Kids Store. تم تسجيل الطلب ${o.code} بإجمالي ${o.total} ج.م (شامل الشحن) والدفع عند الاستلام. نرجو تأكيد الطلب.`,
      confirmed: `مرحبًا ${n}، تم تأكيد الطلب ${o.code} من Panda Kids Store وهو قيد التجهيز.`,
      shipped: `مرحبًا ${n}، تم شحن الطلب ${o.code} من Panda Kids Store وهو في الطريق إليكم. نرجو إبقاء الهاتف متاحًا للمندوب.`,
      delivered: `مرحبًا ${n}، نشكركم على اختياركم Panda Kids Store. نأمل أن ينال الطلب ${o.code} رضاكم، ونحن في خدمتكم لأي ملاحظة.`,
      returned_shipment: `مرحبًا ${n}، عادت شحنة الطلب ${o.code} دون تسليم. يسعدنا إعادة الشحن أو تعديل العنوان بحسب ما تفضلون.`,
      returned_customer: `مرحبًا ${n}، تم استلام مرتجع الطلب ${o.code}. سنراجع القطع ونوافيكم بخصوص الاسترداد.`,
      canceled: `مرحبًا ${n}، تم إلغاء الطلب ${o.code}. نحن في خدمتكم إذا رغبتم في تقديم طلب جديد.`,
    };
    return 'https://wa.me/' + intl(o.phone) + '?text=' + encodeURIComponent(m[o.status] || m.new);
  };

  const css = `
  #o360{position:fixed;inset:0;z-index:400;background:var(--bg1,#fff);overflow:auto;direction:rtl;-webkit-overflow-scrolling:touch}
  #o360 .wrap{max-width:760px;margin:0 auto;padding:12px 12px 90px}
  #o360 .bar{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:8px;padding:10px 12px;background:var(--card);border-bottom:1px solid var(--line)}
  #o360 .bar b{flex:1;font-size:15px}
  #o360 .o3tabs{position:sticky;top:58px;z-index:2;display:flex;gap:6px;padding:8px 0;background:var(--bg1,#fff)}
  #o360 .o3tabs button{flex:1;min-height:44px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:inherit;font:inherit;font-size:13px;font-weight:700}
  #o360 .o3tabs button.on{background:var(--bur,#333);color:#fff;border-color:transparent}
  #o360 .card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px;margin-top:12px}
  #o360 h3{margin:0 0 10px;font-size:14px}
  #o360 .kv{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px dashed var(--line);font-size:13.5px}
  #o360 .kv:last-child{border:0}
  #o360 .kv span:first-child{color:var(--mute)}
  #o360 .acts{display:flex;flex-wrap:wrap;gap:8px}
  #o360 .acts .btn,#o360 .acts select{min-height:40px;padding:0 14px;font-size:13px}
  #o360 .it{display:flex;gap:10px;padding:8px 0;border-bottom:1px dashed var(--line);font-size:13px}
  #o360 .it img{width:56px;height:70px;object-fit:cover;border-radius:10px;flex:none;background:#eee}
  #o360 .it .d{flex:1;min-width:0}
  #o360 .pos{color:#2e7d32;font-weight:700}#o360 .neg{color:#b3261e;font-weight:700}
  #o360 textarea,#o360 input[type=text]{width:100%;padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:inherit;font:inherit}
  #o360 .ev{padding:7px 10px;margin-bottom:6px;border-radius:10px;background:rgba(127,127,127,.08);font-size:13px}
  #o360 .ev .who{font-size:11.5px;color:var(--mute)}
  #o360 a.row{display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px dashed var(--line);color:inherit;text-decoration:none;font-size:13.5px}
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  function shell(title) {
    let o = document.getElementById('o360'); if (o) o.remove();
    o = document.createElement('div'); o.id = 'o360';
    o.innerHTML = `<div class="bar"><button class="btn ghost" id="o360x" style="min-height:38px">رجوع ›</button><b>${E(title)}</b></div><div class="wrap" id="o360b">جاري التحميل...</div>`;
    document.body.appendChild(o); document.body.style.overflow = 'hidden';
    o.querySelector('#o360x').onclick = () => { o.remove(); document.body.style.overflow = ''; };
    return o.querySelector('#o360b');
  }
  const kv = (k, v) => `<div class="kv"><span>${k}</span><span style="text-align:left">${v}</span></div>`;

  async function fetchOrder(ref) {
    const d = await LM.api('/api/admin/orders?q=' + encodeURIComponent(ref), { headers: auth() });
    return (d.orders || []).find((x) => String(x.id) === String(ref) || x.code === ref) || null;
  }
  async function costs(items) {
    const m = {};
    await Promise.all([...new Set((items || []).map((i) => i.code).filter(Boolean))].map(async (c) => {
      try { const d = await LM.api('/api/admin/products?q=' + encodeURIComponent(c), { headers: auth() }); const p = (d.products || []).find((x) => x.code === c); if (p) m[c] = p.cost_price; } catch {}
    }));
    return m;
  }


  // phone-first tabs for the order 360: one section at a time
  function tabify(box) {
    const G = [['ملخص', (t) => t === '' || t.startsWith('الإجراءات') || t.startsWith('سجل') || t.startsWith('المصدر')], ['العميل والتوصيل', (t) => t.startsWith('بيانات العميل') || t.startsWith('تعديل')], ['المنتجات والدفع', (t) => t.startsWith('المنتجات') || t.startsWith('الإجمالي')]];
    const cards = [...box.querySelectorAll(':scope > .card')]; if (cards.length < 3) return;
    const tabOf = (c) => { const h = c.querySelector('h3'); const t = h ? h.textContent.trim() : ''; const i = G.findIndex((g) => g[1](t)); return i < 0 ? 0 : i; };
    cards.forEach((c) => { c.dataset.tab = tabOf(c); });
    const bar = document.createElement('div'); bar.className = 'o3tabs';
    bar.innerHTML = G.map((g, i) => `<button type="button" data-t="${i}">${g[0]}</button>`).join('');
    box.insertBefore(bar, box.firstChild);
    const show = (n) => { bar.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.t) === n)); cards.forEach((c) => { c.style.display = Number(c.dataset.tab) === n ? '' : 'none'; }); const sc = document.getElementById('o360'); if (sc) sc.scrollTop = 0; };
    bar.addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (b) show(Number(b.dataset.t)); });
    show(0);
  }
  async function openOrder360(ref) {
    const box = shell('الطلب ' + ref);
    try {
      const o = await fetchOrder(ref);
      if (!o) { box.textContent = 'لم يتم العثور على الطلب.'; return; }
      const [ev, cm, ad] = await Promise.all([
        LM.api('/api/admin/events?order_id=' + o.id, { headers: auth() }).catch(() => ({ events: [] })),
        costs(o.items),
        o.customer_id ? LM.api('/api/admin/customers?id=' + o.customer_id, { headers: auth() }).catch(() => null) : null,
      ]);
      const addr = ad && (ad.addresses || []).find((a) => a.id === o.address_id);
      const landmark = addr && addr.landmark;
      let costTot = 0, anyCost = false;
      const rows = (o.items || []).map((i) => {
        const c = cm[i.code]; const line = (i.price || 0) * i.qty;
        if (c != null) { costTot += c * i.qty; anyCost = true; }
        const mg = c != null ? line - c * i.qty : null;
        return `<div class="it">${i.image_url ? `<img src="${A(i.image_url)}" alt="">` : '<img alt="">'}<div class="d"><b>${E(i.name)}</b>
          <div class="tag">رمز المنتج: <span style="direction:ltr;display:inline-block">${E(i.code || '—')}</span>${i.color ? ' · اللون: ' + E(i.color) : ''}${i.size ? ' · المقاس: ' + E(i.size) : ''}</div>
          <div class="tag">الكمية ${i.qty} × ${money(i.price)} = <b>${money(line)}</b></div>
          <div class="tag">التكلفة: ${c != null ? money(c * i.qty) : 'غير مسجلة'} · الهامش: ${mg != null ? `<span class="${mg >= 0 ? 'pos' : 'neg'}">${money(mg)}</span>` : '—'}</div></div></div>`;
      }).join('');
      const net = (o.subtotal || 0) - (o.discount || 0);
      const margin = anyCost ? net - costTot : null;
      const payLbl = PM[o.payment_method] || PM.cod;
      const payStat = o.shipping_pending ? 'الدفع عند الاستلام بعد تأكيد الشحن' : o.payment_method === 'cod' || !o.payment_method ? (o.status === 'delivered' ? 'تم التحصيل عند الاستلام' : 'يُحصَّل عند الاستلام') : (PS[o.payment_status] || 'بانتظار الدفع');
      const stOpts = Object.keys(ST).filter((s) => s !== 'returned' || o.status === 'returned').map((s) => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${ST[s]}</option>`).join('');
      const evs = (ev.events || []);
      const map = o.lat && o.lng ? `<a href="https://maps.google.com/?q=${o.lat},${o.lng}" target="_blank" rel="noopener">فتح الخريطة</a>` : '—';
      box.innerHTML = `
      <div class="card"><div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:16px;direction:ltr">${E(o.code)}</b><span class="tag">${String(o.created_at).slice(0, 16)}</span></div>
        <div class="tag" style="margin-top:4px">الحالة الحالية: <b>${ST[o.status] || E(o.status)}</b>${o.blocked ? ' · <span class="neg">عميل محظور</span>' : ''}${o.flag ? ' · <span class="neg">' + E(o.flag) + '</span>' : ''}</div></div>

      <div class="card"><h3>الإجراءات</h3><div class="acts">
        <select id="o3st">${stOpts}</select>
        <button class="btn ghost" id="o3print">طباعة البوليصة</button>
        <a class="btn ghost" target="_blank" rel="noopener" href="${orderWa(o)}">رسالة واتساب للعميل</a>
        ${o.payment_method === 'instapay' && o.payment_status !== 'paid' ? '<button class="btn ghost" id="o3paid">تأكيد الدفع</button>' : (o.payment_method === 'cod' ? '' : '')}
        ${['canceled', 'delivered', 'returned', 'returned_shipment', 'returned_customer'].includes(o.status) ? '' : '<button class="btn ghost" id="o3cancel" style="color:#b3261e">إلغاء الطلب</button>'}
        <button class="btn ghost" id="o3cust">ملف العميل 360</button></div>
        <div style="margin-top:10px"><input type="text" id="o3trk" value="${A(o.tracking_number || '')}" placeholder="رقم بوليصة الشحن (يُحفظ عند الخروج من الحقل)"></div></div>

      <div class="card"><h3>بيانات العميل</h3>
        ${kv('الاسم', E(o.customer_name))}
        ${kv('الهاتف', `<span style="direction:ltr;display:inline-block">${E(o.phone)}</span>`)}
        <div class="acts" style="margin:6px 0"><a class="btn ghost" href="tel:${A(cleanPhone(o.phone))}">اتصال</a><a class="btn ghost" target="_blank" rel="noopener" href="https://wa.me/${intl(o.phone)}">واتساب</a></div>
        ${kv('المحافظة', E(o.governorate))}${kv('العنوان', E(o.address))}${kv('أقرب معلم', E(landmark || '—'))}${kv('نوع العنوان', AT[o.address_type] || 'منزل')}${kv('الخريطة', map)}
        ${o.notes ? kv('ملاحظات العميل', E(o.notes)) : ''}</div>

      ${['canceled', 'delivered', 'returned', 'returned_shipment', 'returned_customer'].includes(o.status) ? '' : `<div class="card"><h3>تعديل التوصيل والشحن</h3>
        <div class="ed"><label>الاسم<input type="text" id="oe-name" maxlength="80" value="${A(o.customer_name || '')}"></label>
        <label>الهاتف<input type="tel" id="oe-phone" dir="ltr" inputmode="tel" value="${A(o.phone || '')}"></label>
        <label>المحافظة<input type="text" id="oe-gov" maxlength="40" value="${A(o.governorate || '')}"></label>
        <label>العنوان<textarea id="oe-addr" rows="2" maxlength="300">${E(o.address || '')}</textarea></label>
        ${o.address_id ? `<label>أقرب معلم<input type="text" id="oe-lm" maxlength="200" value="${A(landmark || '')}"></label>` : ''}
        <label>رسوم الشحن (ج.م)<input type="number" id="oe-fee" min="0" max="1000" step="1" inputmode="numeric" value="${o.shipping_pending ? '' : A(o.shipping_fee == null ? '' : o.shipping_fee)}" placeholder="${o.shipping_pending ? 'غير محدد' : ''}"></label></div>
        <div class="tag" style="margin:6px 0">يتم تحديث الإجمالي والمبلغ المطلوب تحصيله في البوليصة تلقائيًا، ويُسجَّل كل تعديل في سجل الطلب.</div>
        <button class="btn" id="oe-save">حفظ التعديلات</button></div>`}

      <div class="card"><h3>المنتجات</h3>${rows || '<div class="tag">لا توجد منتجات.</div>'}</div>

      <div class="card"><h3>الإجمالي والدفع</h3>
        ${kv('إجمالي المنتجات', money(o.subtotal))}${o.discount ? kv('الخصم' + (o.coupon ? ' (' + E(o.coupon) + ')' : ''), '−' + money(o.discount)) : ''}${o.shipping_pending ? kv('الشحن', '<b class="neg">قيد التأكيد هاتفيًا (لم يُحدَّد)</b>') + kv('<b>الإجمالي</b>', '<b>' + money(o.total) + ' + الشحن (غير نهائي)</b>') + `<div class="acts" style="margin-top:8px"><input type="number" min="0" id="o3fee" placeholder="رسوم الشحن المتفق عليها (ج.م)" style="flex:1;min-height:40px;padding:0 12px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:inherit"><button class="btn" id="o3fee-ok">اعتماد الشحن والإجمالي النهائي</button></div>` : kv('الشحن', o.shipping_unset ? 'غير مسجّل' : money(o.shipping_fee)) + kv('<b>الإجمالي</b>', '<b>' + money(o.total) + '</b>')}
        ${kv('إجمالي التكلفة', anyCost ? money(costTot) : 'غير مسجلة')}${kv('الهامش (قبل الشحن)', margin != null ? `<span class="${margin >= 0 ? 'pos' : 'neg'}">${money(margin)}</span>` : '—')}
        ${kv('طريقة الدفع', payLbl)}${kv('حالة الدفع', payStat)}${kv('موعد التسليم المختار', E(o.delivery_window || '—'))}${o.refund_amount != null ? kv('الاسترداد', money(o.refund_amount)) : ''}</div>

      <div class="card"><h3>سجل الحالة والملاحظات</h3>
        ${kv('تاريخ الإنشاء', String(o.created_at).slice(0, 16))}${o.delivered_at ? kv('تاريخ التسليم', String(o.delivered_at).slice(0, 16)) : ''}
        ${evs.length ? evs.map((e) => `<div class="ev">${e.kind === 'status' ? 'الحالة: ' + (STL[e.value] || E(e.value)) : e.kind === 'contact' ? 'تواصل مع العميل: ' + E(e.value) : 'ملاحظة داخلية: ' + E(e.value)}<div class="who">${E(e.by)} — ${String(e.created_at).slice(0, 16)}</div></div>`).join('') : '<div class="tag">لا يوجد سجل بعد.</div>'}
        <textarea id="o3note" rows="2" placeholder="ملاحظة داخلية..." style="margin-top:8px"></textarea>
        <div class="acts" style="margin-top:8px"><button class="btn ghost" id="o3addn">حفظ الملاحظة</button><button class="btn ghost" id="o3addc">تسجيل تواصل</button></div></div>

      <div class="card"><h3>المصدر</h3>${kv('معرّف الجهاز', E(o.device_id || 'غير متوفر'))}${kv('مصدر الحملة', 'غير مسجل')}</div>`;
      tabify(box);
      const patch = (body, msg) => LM.api('/api/admin/orders', { method: 'PATCH', headers: auth(), body: JSON.stringify(Object.assign({ id: o.id }, body)) }).then(() => { LM.toast(msg); openOrder360(o.code); (window.refreshCard && o && o.id ? refreshCard(o.id) : 0); }).catch((e) => { if (e.status === 401) return logout401(); LM.toast('تعذّر تنفيذ الإجراء'); });
      box.querySelector('#o3st').onchange = (e) => { const v = e.target.value; if (v === 'returned_shipment' || v === 'returned_customer') return openReturnModal(o, v); patch({ status: v }, 'تم تحديث الحالة'); };
      const pd = box.querySelector('#o3paid'); if (pd) pd.onclick = () => { if (confirm('تأكيد استلام المبلغ فعليًا؟')) patch({ payment_status: 'paid' }, 'تم تأكيد الدفع'); };
      const cc = box.querySelector('#o3cancel'); if (cc) cc.onclick = () => { if (confirm('تأكيد إلغاء الطلب ' + o.code + '؟')) patch({ status: 'canceled' }, 'تم إلغاء الطلب'); };
      const fb = box.querySelector('#o3fee-ok'); if (fb) fb.onclick = () => { const v = box.querySelector('#o3fee').value; if (v === '' || Number(v) < 0) return LM.toast('أدخلوا رسوم الشحن'); if (confirm('اعتماد الشحن ' + v + ' ج.م وتحديث الإجمالي؟')) patch({ shipping_fee: Number(v) }, 'تم اعتماد الشحن'); };
      box.querySelector('#o3trk').onchange = (e) => patch({ tracking_number: e.target.value.trim() }, 'تم حفظ رقم البوليصة');
      const oes = box.querySelector('#oe-save'); if (oes) oes.onclick = () => {
        const g = (id) => { const e = box.querySelector(id); return e ? e.value.trim() : undefined; };
        const body = { edit: true, customer_name: g('#oe-name'), phone: g('#oe-phone'), governorate: g('#oe-gov'), address: g('#oe-addr') };
        const lm = g('#oe-lm'); if (lm !== undefined) body.landmark = lm;
        const fee = g('#oe-fee'); if (fee !== '' && fee !== undefined) body.shipping_fee = Number(fee);
        if (!body.customer_name || !body.governorate || !body.address) return LM.toast('الاسم والمحافظة والعنوان مطلوبة');
        if (!/^01[0125]\d{8}$/.test(String(body.phone).replace(/[\s-]/g, ''))) return LM.toast('رقم الهاتف غير صحيح');
        if (!confirm('حفظ التعديلات وتحديث إجمالي الطلب والبوليصة؟')) return;
        LM.api('/api/admin/orders', { method: 'PATCH', headers: auth(), body: JSON.stringify(Object.assign({ id: o.id }, body)) })
          .then((d) => { LM.toast(d && d.changed ? 'تم حفظ التعديلات وتحديث الإجمالي' : 'لا توجد تغييرات'); openOrder360(o.code); (window.refreshCard && o && o.id ? refreshCard(o.id) : 0); })
          .catch((e) => { if (e.status === 401) return logout401(); LM.toast(e.data && e.data.error === 'paid_online' ? 'لا يمكن تغيير الشحن لطلب مدفوع إلكترونيًا' : e.data && e.data.error === 'order_final' ? 'لا يمكن تعديل طلب منتهٍ' : 'تعذّر حفظ التعديلات'); });
      };
      box.querySelector('#o3cust').onclick = () => openCustomer360({ id: o.customer_id, phone: o.phone });
      reqCard(box, 'order=' + encodeURIComponent(o.code));
      box.querySelector('#o3print').onclick = () => printWaybill(o, landmark);
      const addEv = (kind) => { const v = box.querySelector('#o3note').value.trim(); if (!v) return; LM.api('/api/admin/events', { method: 'POST', headers: auth(), body: JSON.stringify({ order_id: o.id, kind, value: v }) }).then(() => { LM.toast('تم الحفظ'); openOrder360(o.code); }).catch((e) => { if (e.status === 401) return logout401(); LM.toast('تعذّر الحفظ'); }); };
      box.querySelector('#o3addn').onclick = () => addEv('note');
      box.querySelector('#o3addc').onclick = () => addEv('contact');
    } catch (e) { if (e.status === 401) return logout401(); box.textContent = 'تعذّر تحميل الطلب.'; }
  }

  function printWaybill(o, landmark) {
    const w = window.open('', '_blank'); if (!w) return;
    const items = (o.items || []).map((i) => `<tr><td>${E(i.name)}${i.size ? ' — ' + E(i.size) : ''}${i.color ? ' — ' + E(i.color) : ''}</td><td>${i.qty}</td></tr>`).join('');
    const cod = (o.payment_method || 'cod') === 'cod';
    w.document.write(`<html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>بوليصة ${E(o.code)}</title><style>body{font-family:sans-serif;padding:24px;max-width:600px;margin:auto}h1{font-size:20px}table{width:100%;border-collapse:collapse;margin-top:12px}td,th{border:1px solid #999;padding:8px;text-align:right;font-size:14px}.t{margin:6px 0;font-size:15px}</style></head><body>
    <h1>Panda Kids Store — بوليصة طلب</h1><div class="t">رقم الطلب: <b>${E(o.code)}</b></div>
    <div class="t">المستلم: ${E(o.customer_name)} — ${E(o.phone)}</div>
    <div class="t">العنوان: ${E(o.governorate)}، ${E(o.address)}${landmark ? ' (' + E(landmark) + ')' : ''}</div>
    ${o.delivery_window && o.delivery_window !== 'أي وقت' ? `<div class="t">الموعد المفضل: ${E(o.delivery_window)}</div>` : ''}
    <table><tr><th>المنتجات</th><th>الكمية</th></tr>${items}</table>
    <div class="t" style="margin-top:12px">${cod ? 'المبلغ المطلوب تحصيله: <b>' + money(o.total) + '</b>' : 'مدفوع إلكترونيًا'}</div>
    <script>setTimeout(function(){window.print()},300)<\/script></body></html>`);
    w.document.close();
  }

  async function openCustomer360(ref) {
    const box = shell('ملف العميل');
    try {
      let id = ref.id;
      if (!id && ref.phone) { const l = await LM.api('/api/admin/customers', { headers: auth() }); const c = (l.customers || []).find((x) => cleanPhone(x.phone) === cleanPhone(ref.phone)); id = c && c.id; }
      const d = id ? await LM.api('/api/admin/customers?id=' + id, { headers: auth() }) : null;
      const phone = d ? d.customer.phone : ref.phone;
      const od = await LM.api('/api/admin/orders?phone=' + encodeURIComponent(cleanPhone(phone)), { headers: auth() }).catch(() => ({ orders: [] }));
      const orders = od.orders || [];
      const good = orders.filter((x) => !['canceled', 'returned', 'returned_shipment', 'returned_customer'].includes(x.status));
      const ltv = good.reduce((t, x) => t + (x.total || 0), 0);
      const name = d ? d.customer.name : (orders[0] && orders[0].customer_name) || ref.name || '—';
      const notes = orders.filter((x) => x.notes).map((x) => `<div class="ev">${E(x.notes)}<div class="who">${E(x.code)}</div></div>`).join('');
      box.innerHTML = `
      <div class="card"><b style="font-size:16px">${E(name)}</b>
        ${kv('الهاتف', `<span style="direction:ltr;display:inline-block">${E(phone)}</span>`)}
        <div class="acts" style="margin:6px 0"><a class="btn ghost" href="tel:${A(cleanPhone(phone))}">اتصال</a><a class="btn ghost" target="_blank" rel="noopener" href="https://wa.me/${intl(phone)}">واتساب</a></div>
        ${d ? kv('تاريخ التسجيل', String(d.customer.created_at).slice(0, 10)) + kv('نوع الحساب', d.customer.registered ? 'مسجّل' : 'ضيف') : ''}</div>
      <div class="card"><h3>الملخص</h3>${kv('عدد الطلبات', orders.length)}${kv('الطلبات المكتملة وغير الملغاة', good.length)}${kv('إجمالي المشتريات', '<b>' + money(ltv) + '</b>')}${kv('متوسط الطلب', good.length ? money(ltv / good.length) : '—')}${kv('عميل متكرر', good.length > 1 ? 'نعم' : 'لا')}${kv('آخر طلب', orders[0] ? String(orders[0].created_at).slice(0, 10) : '—')}</div>
      <div class="card"><h3>الطلبات</h3>${orders.length ? orders.map((x) => `<a class="row" href="#" data-o="${A(x.code)}"><span style="direction:ltr"><b>${E(x.code)}</b> · ${String(x.created_at).slice(0, 10)}</span><span>${money(x.total)} · ${ST[x.status] || E(x.status)}</span></a>`).join('') : '<div class="tag">لا توجد طلبات.</div>'}</div>
      <div class="card"><h3>العناوين</h3>${d && d.addresses.length ? d.addresses.map((a) => `<div class="ev">${AT[a.address_type] || 'منزل'} — ${E(a.governorate)}: ${E(a.address)}${a.landmark ? ' (' + E(a.landmark) + ')' : ''}${a.is_default ? ' ★' : ''}</div>`).join('') : '<div class="tag">لا توجد عناوين محفوظة.</div>'}</div>
      <div class="card"><h3>ملاحظات الطلبات</h3>${notes || '<div class="tag">لا توجد ملاحظات.</div>'}</div>`;
      reqCard(box, 'phone=' + encodeURIComponent(cleanPhone(phone)));
      box.querySelectorAll('[data-o]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); openOrder360(a.dataset.o); }));
    } catch (e) { if (e.status === 401) return logout401(); box.textContent = 'تعذّر تحميل العميل.'; }
  }

  window.openOrder360 = openOrder360; window.openCustomer360 = openCustomer360;
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-o360]'); if (a) { e.preventDefault(); e.stopPropagation(); return openOrder360(a.dataset.o360); }
    const c = e.target.closest('[data-c360]'); if (c) { e.preventDefault(); e.stopPropagation(); openCustomer360({ id: Number(c.dataset.c360) || null, phone: c.dataset.phone, name: c.dataset.name }); }
  }, true);
})();
