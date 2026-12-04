// Orders section: the same card per order the staff use today (status flow, unit prices,
// shipping fee, waybill, returns, payment, WhatsApp reply, history and print).
import { useCallback, useEffect, useState } from 'react';
import { adm, admJson, admRole, ct, egp, ST } from '../api';
import { askChoice, askOk, askPrompt, toast } from '../ui';
import { ago, esc, orderWa } from '../lib/wa';

const FINAL_ST = ['delivered', 'canceled', 'returned', 'returned_shipment', 'returned_customer'];
const TONE: Record<string, string> = { new: 'warn', confirmed: 'info', shipped: 'info', delivered: 'ok', canceled: 'bad', returned: 'bad', returned_shipment: 'bad', returned_customer: 'bad' };
const NEXT: Record<string, [string, string]> = { new: ['confirmed', 'تأكيد الطلب'], confirmed: ['shipped', 'تم الشحن'], shipped: ['delivered', 'تم التوصيل'] };
const SUBST: Record<string, string> = { new: 'بانتظار التجهيز', ready: 'جاهز للاستلام', picked_up: 'تم الاستلام', oos_flagged: 'مش متوفر' };
const FILTERS: [string, string][] = [
  ['', 'الكل'], ['new', 'جديد'], ['confirmed', 'تم التأكيد'], ['shipped', 'تم الشحن'], ['delivered', 'تم التوصيل'],
  ['returned_shipment', 'مرتجع شحن'], ['returned_customer', 'مرتجع عميل'], ['returned', 'مرتجع (قديم)'], ['canceled', 'ملغي'],
];

const patchOrder = (id: number, body: Record<string, any>) => admJson('/api/admin/orders', 'PATCH', { id, ...body });

function payChip(o: any) {
  const expired = o.payment_status === 'pending_fawry' && o.pay_expires_at && Date.parse(o.pay_expires_at) < Date.now();
  const s = expired ? 'expired' : o.payment_status;
  if (o.payment_method === 'xpay') {
    if (s === 'paid') return <span className="adm-chip ok">💳 كارت — مدفوع ✅</span>;
    if (s === 'pending_fawry')
      return (
        <span className="adm-chip warn">
          ⏳ فوري — بانتظار الدفع · مرجع {o.pay_ref || ''}
          {o.pay_expires_at ? ' · حتى ' + new Date(o.pay_expires_at).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}
        </span>
      );
    if (s === 'expired') return <span className="adm-chip bad">⌛ الدفع انتهت مهلته{o.pay_ref ? ' · مرجع ' + o.pay_ref : ''}</span>;
    if (s === 'failed') return <span className="adm-chip bad">❌ فشل الدفع بالكارت</span>;
    return <span className="adm-chip warn">💳 كارت — بانتظار الدفع</span>;
  }
  if (o.payment_method === 'instapay')
    return o.payment_status === 'paid' ? <span className="adm-chip ok">🏦 إنستاباي — مدفوع ✅</span> : <span className="adm-chip warn">🏦 إنستاباي — بانتظار الدفع</span>;
  return <span className="adm-chip">{o.status === 'delivered' ? 'الدفع عند الاستلام — تم التحصيل' : 'الدفع عند الاستلام'}</span>;
}

function shipLine(o: any) {
  const fin = FINAL_ST.includes(o.status);
  if (o.shipping_pending && !fin) return 'شحن: غير محدد بعد';
  if (o.shipping_unset || (o.shipping_pending && fin)) return 'الشحن: غير مسجّل';
  return 'شحن: ' + egp(o.shipping_fee);
}

function evLine(e: any) {
  const t =
    e.kind === 'status' ? 'الحالة ← ' + (ST[e.value] || e.value)
    : e.kind === 'contact' ? 'تواصل: ' + e.value
    : e.kind === 'tracking' ? 'بوليصة: ' + (e.value || '—')
    : e.kind === 'payment' ? 'الدفع ← ' + e.value
    : e.kind === 'return' ? 'مرتجع'
    : 'ملاحظة: ' + String(e.value || '').slice(0, 90);
  return (
    <div className="adm-ev" key={e.id}>
      {t}
      <span>{e.by || ''} · {ct(e.created_at).slice(5)}</span>
    </div>
  );
}

/** Return dialog (shipment came back / customer returned after delivery). */
function openReturn(o: any, status: 'returned_shipment' | 'returned_customer', onDone: () => void) {
  const cust = status === 'returned_customer';
  const days = o.delivered_at ? Math.floor((Date.now() - new Date(String(o.delivered_at).replace(' ', 'T') + 'Z').getTime()) / 86400000) : null;
  const expired = cust && days !== null && days > 14;
  const bad = (cust && o.status !== 'delivered') || (!cust && o.status === 'delivered');
  const itemsVal = (o.items || []).reduce((t: number, i: any) => t + (i.qty || 0) * (i.price || 0), 0);
  const reasons = cust
    ? ['مقاس مش مناسب', 'المنتج مش زي الصورة', 'عيب في المنتج', 'غيّرت رأيها', 'أخرى']
    : ['العميل مردتش', 'رفضت الاستلام', 'العنوان غلط / مش موجودة', 'الشحنة اتأخرت ورجعت', 'أخرى'];

  const ov = document.createElement('div');
  ov.className = 'adm-ov';
  const box = document.createElement('div');
  box.className = 'adm-modal wide';
  ov.appendChild(box);
  box.innerHTML = `
    <h3 class="adm-modal-h">${cust ? 'مرتجع عميل (بعد التسليم)' : 'مرتجع شحن (الشحنة رجعت ومتسلّمتش)'}</h3>
    <div class="adm-tag">الطلب <span dir="ltr">${esc(o.code)}</span> — ${esc(o.customer_name)}</div>
    ${bad ? `<div class="adm-tag bad">${cust ? 'الطلب لازم يكون «تم التوصيل» الأول.' : 'الطلب اتسلّم فعلًا — استخدم «مرتجع عميل».'}</div>` : ''}
    ${cust ? `<div class="adm-tag ${expired ? 'bad' : 'ok'}">${days === null ? 'تاريخ التسليم مش متسجل' : `اتسلّم من ${days} يوم — ${expired ? 'عدّت مهلة الـ14 يوم' : 'جوه مهلة الـ14 يوم ✅'}`}</div>
      ${expired && admRole() === 'owner' ? '<label class="adm-lbl"><input type="checkbox" id="rtOv"> تجاوز المهلة (استثناء بقرار مني)</label>' : ''}` : ''}
    <label class="adm-lbl">السبب<select id="rtReasonSel">${reasons.map((r) => `<option>${r}</option>`).join('')}</select></label>
    <label class="adm-lbl">تفاصيل إضافية (اختياري)<input id="rtReason" type="text"></label>
    ${cust
      ? `<div class="adm-lbl">رجّع للمخزون (اختار لكل قطعة)${(o.items || [])
          .map((i: any) => `<label class="adm-ck"><input type="checkbox" class="rtLine" value="${i.line_id}" checked> ${esc(i.name)}${i.color ? ' ' + esc(i.color) : ''}${i.size ? ' (' + esc(i.size) + ')' : ''} ×${i.qty}</label>`)
          .join('')}<div class="adm-tag">القطع غير المعلّمة (تالفة مثلًا) مش هترجع للمخزون.</div></div>`
      : '<div class="adm-tag">المخزون مش بيتأثر: القطع ماتخصمتش لأن الطلب ماتسلّمش.</div>'}
    <label class="adm-lbl">${cust ? 'مبلغ الاسترداد للعميل (ج.م)' : 'مبلغ للتسوية (ج.م) — الدفع عند الاستلام: 0'}<input id="rtRefund" type="number" min="0" value="${cust ? itemsVal : o.payment_method === 'instapay' && o.payment_status === 'paid' ? o.total : 0}"></label>
    <label class="adm-lbl">ملاحظة الاسترداد / تسوية الدفع عند الاستلام<input id="rtNote" type="text" placeholder="${cust ? 'مثال: رجّعنا الفلوس كاش / إنستاباي' : 'مثال: ماحصلش تحصيل، مفيش حاجة تتسوّى'}"></label>
    <div id="rtErr" class="adm-tag bad"></div>
    <div class="adm-modal-b"><button class="adm-btn" id="rtOk" ${bad ? 'disabled' : ''}>تأكيد المرتجع</button><button class="adm-btn ghost" id="rtNo">إلغاء</button></div>`;
  document.body.appendChild(ov);

  const close = () => ov.remove();
  (box.querySelector('#rtNo') as HTMLElement).onclick = close;
  ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  const okBtn = box.querySelector('#rtOk') as HTMLButtonElement;
  okBtn.onclick = async () => {
    const sel = (box.querySelector('#rtReasonSel') as HTMLSelectElement).value;
    const extra = (box.querySelector('#rtReason') as HTMLInputElement).value.trim();
    const body: Record<string, any> = {
      status,
      return_reason: extra ? sel + ' — ' + extra : sel,
      refund_amount: Number((box.querySelector('#rtRefund') as HTMLInputElement).value) || 0,
      refund_note: (box.querySelector('#rtNote') as HTMLInputElement).value.trim(),
    };
    if (cust) {
      body.restock_lines = Array.from(box.querySelectorAll('.rtLine:checked')).map((x) => Number((x as HTMLInputElement).value));
      const ovc = box.querySelector('#rtOv') as HTMLInputElement | null;
      if (ovc && ovc.checked) body.override_window = true;
    }
    okBtn.disabled = true;
    try {
      await patchOrder(o.id, body);
      close();
      toast('تم تسجيل المرتجع ✅');
      onDone();
    } catch (e: any) {
      const er = e && e.data && e.data.error;
      okBtn.disabled = false;
      (box.querySelector('#rtErr') as HTMLElement).textContent =
        er === 'return_window_expired' ? `عدّت مهلة الـ14 يوم (${e.data.days} يوم)`
        : er === 'not_delivered' ? 'الطلب لازم يكون تم التوصيل'
        : er === 'already_delivered' ? 'الطلب اتسلّم — استخدم مرتجع عميل'
        : er === 'order_final' ? 'الطلب مرتجع/ملغي قبل هكذا'
        : er === 'reason_required' ? 'اكتبوا السبب'
        : 'مش قادرين نسجّل المرتجع';
    }
  };
}

function printSlip(o: any) {
  const w = window.open('', '_blank', 'width=460,height=680');
  if (!w) { toast('المتصفح منع فتح نافذة الطباعة'); return; }
  const rows = (o.items || [])
    .map((i: any) => `<tr><td>${esc(i.name)}${i.color ? ' — ' + esc(i.color) : ''}${i.size ? ' — ' + esc(i.size) : ''}${i.code ? '<br><small>' + esc(i.code) + '</small>' : ''}</td><td>${i.qty}</td><td>${i.price > 0 ? esc(i.price * i.qty) : '—'}</td></tr>`)
    .join('');
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(o.code)}</title>
  <style>body{font-family:system-ui,"Segoe UI",Tahoma,sans-serif;padding:14px;font-size:13px;color:#111}
  h1{font-size:16px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:8px}
  th,td{border-bottom:1px solid #ddd;padding:4px;text-align:right;font-size:12px}
  .b{font-weight:700}.m{margin-top:6px}small{color:#666}</style></head><body>
  <h1>باندا كيدز — ${esc(o.code)}</h1>
  <div>${esc(o.customer_name)} — <span dir="ltr">${esc(o.phone)}</span></div>
  <div>${esc(o.governorate)} — ${esc(o.address)}</div>
  ${o.recipient_name ? `<div>المستلم: ${esc(o.recipient_name)}</div>` : ''}
  ${o.alt_phone ? `<div>هاتف بديل: <span dir="ltr">${esc(o.alt_phone)}</span></div>` : ''}
  ${o.delivery_note ? `<div>ملاحظات للمندوب: ${esc(o.delivery_note)}</div>` : ''}
  <table><thead><tr><th>المنتج</th><th>الكمية</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="m">الشحن: ${esc(o.shipping_fee || 0)} — الإجمالي: <span class="b">${esc(o.total)} ج.م</span></div>
  <div class="m">طريقة الدفع: ${o.payment_method === 'cod' || !o.payment_method ? 'الدفع عند الاستلام' : o.payment_method === 'instapay' ? 'إنستاباي' : 'كارت / فوري'}</div>
  <script>window.onload=function(){window.print()}</script></body></html>`);
  w.document.close();
}

function OrderCard({ o, reload }: { o: any; reload: () => void }) {
  const [fee, setFee] = useState('');
  const [trk, setTrk] = useState<string>(o.tracking_number || '');
  const [prices, setPrices] = useState<Record<number, string>>({});
  const [det, setDet] = useState<{ open: boolean; loading: boolean; events: any[] }>({ open: false, loading: false, events: [] });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { setTrk(o.tracking_number || ''); }, [o.tracking_number]);

  const fin = FINAL_ST.includes(o.status);
  const pend = !!o.shipping_pending && !fin;
  const nx0 = NEXT[o.status];
  const unpaidOnline = !!o.payment_method && o.payment_method !== 'cod' && o.payment_status !== 'paid' && !!nx0 && !fin;
  const nx = unpaidOnline ? null : nx0;
  const needsPrice = !fin && (o.items || []).some((i: any) => !(i.price > 0));

  const run = async (fn: () => Promise<any>, okMsg?: string) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); if (okMsg) toast(okMsg); reload(); }
    catch (e: any) { toast(errMsg(e)); }
    setBusy(false);
  };

  const errMsg = (e: any) => {
    const c = e && e.data && e.data.error;
    if (e && e.status === 401) return 'انتهت الجلسة — سجّلوا الدخول من جديد';
    return c === 'stock_insufficient' ? 'المخزون المحجوز للطلبات المؤكدة لا يكفي حاليًا'
      : c === 'unpaid_online' ? 'الطلب ده دفع إلكتروني ولسه مدفعش'
      : c === 'shipping_pending' ? 'حدّد رسوم الشحن الأول'
      : c === 'tracking_required' ? 'لازم رقم بوليصة الشحن الأول'
      : c === 'price_required' ? 'حدّد أسعار كل المنتجات الأول'
      : c === 'order_final' ? 'الطلب ده مرتجع/ملغي ومينفعش يتغير'
      : c === 'reopen_online' ? 'الطلبات الإلكترونية لا يُعاد فتحها'
      : 'مش قادرين ننفّذ العملية';
  };

  const goto = async (nv: string) => {
    if (nv === 'returned_shipment' || nv === 'returned_customer') {
      openReturn(o, nv as any, reload);
      return;
    }
    if (nv === 'canceled' && !(await askOk(`إلغاء الطلب ${o.code}؟ ده هيحرّر الكوبون ومينفعش يرجع.`))) return;
    if (nv === 'delivered' && !(await askOk(`تأكيد تسليم الطلب ${o.code}؟ هيتخصم من المخزون.`))) return;

    if (nv === 'shipped' && o.status !== 'shipped') {
      const v = trk.trim();
      if (!v) { toast('لازم تكتب رقم بوليصة الشحن الأول قبل "تم الشحن"'); return; }
      if (v !== String(o.tracking_number || '').trim()) await run(() => patchOrder(o.id, { tracking_number: v }));
    }
    let cg: Record<string, any> | null = {};
    if (o.status === 'new' && ['confirmed', 'shipped', 'delivered'].includes(nv) && (!o.payment_method || o.payment_method === 'cod')) {
      const via = await askChoice(`تأكيد الطلب ${o.code} مع العميل`, 'كلّم العميل أو ابعتله واتساب وتأكد من الاسم والعنوان والمنتجات قبل الشحن.', [
        ['call', '✅ اتأكد بالاتصال'], ['whatsapp', '✅ اتأكد بالواتساب'], ['no_answer', '📵 محدش رد (سجّل محاولة)'], ['', 'إغلاق'],
      ]);
      if (!via) return;
      if (via === 'no_answer') { await run(() => patchOrder(o.id, { confirm_attempt: 'no_answer' }), 'اتسجلت محاولة التأكيد'); return; }
      cg = { confirm_via: via };
    }
    let ovr: Record<string, any> = {};
    if (nv === 'canceled') {
      const cr = await askPrompt('سبب الإلغاء (اختياري)', { placeholder: 'مثال: العميل غيّر رأيه' });
      if (cr) ovr.cancel_reason = cr.slice(0, 300);
    }
    if (['confirmed', 'shipped', 'delivered'].includes(nv) && o.payment_method && o.payment_method !== 'cod' && o.payment_status !== 'paid' && o.status !== nv) {
      const why = await askPrompt(`تحذير: الطلب ${o.code} دفع إلكتروني ولسه مدفعش. الأفضل تستنى الدفع. لو لازم تكمل، اكتبوا سبب التجاوز (هيتسجل باسمك):`, { required: true });
      if (!why || why.trim().length < 5) { toast('اتلغى. الطلب لسه مدفعش'); return; }
      ovr = { override_unpaid: true, override_reason: why.trim() };
    }
    await run(() => patchOrder(o.id, { status: nv, ...cg, ...ovr }), 'اتحدثت الحالة');
  };

  const reopen = async (target: 'new' | 'confirmed') => {
    const why = await askPrompt('سبب إعادة فتح الطلب (مطلوب)', { required: true });
    if (!why) { toast('اتلغت. اكتبوا السبب'); return; }
    const body: Record<string, any> = { status: target, reopen_reason: why.slice(0, 300) };
    if (target === 'confirmed') {
      const via = await askChoice('تم التأكيد عبر', 'اختاروا طريقة التأكيد مع العميل', [['call', 'اتصال'], ['whatsapp', 'واتساب'], ['', 'إلغاء']]);
      if (!['call', 'whatsapp'].includes(via)) { toast('اتلغت. اكتبوا call أو whatsapp'); return; }
      body.confirm_via = via;
    }
    await run(() => patchOrder(o.id, body), 'اتفتح الطلب من جديد');
  };

  const toggleDet = async () => {
    if (det.open) { setDet({ ...det, open: false }); return; }
    setDet({ open: true, loading: true, events: [] });
    try {
      const r = await adm('/api/admin/events?order_id=' + o.id);
      setDet({ open: true, loading: false, events: r.events || [] });
    } catch { setDet({ open: true, loading: false, events: [] }); toast('مش قادرين نحمل السجل'); }
  };

  const addNote = async () => {
    const v = note.trim();
    if (!v) return;
    try {
      await admJson('/api/admin/events', 'POST', { order_id: o.id, kind: 'note', value: v });
      setNote('');
      const r = await adm('/api/admin/events?order_id=' + o.id);
      setDet({ open: true, loading: false, events: r.events || [] });
      toast('اتسجلت');
    } catch { toast('مش قادرين نسجل'); }
  };

  return (
    <article className="ocard">
      <header className="oc-h">
        <div>
          <b className="oc-code" dir="ltr">#{o.code}</b>
          <div className="adm-tag">{ago(o.created_at)} · {ct(o.created_at)}</div>
        </div>
        <div className="oc-hr">
          {o.open_reqs ? <span className="adm-chip bad">شكوى مفتوحة</span> : null}
          <span className={'adm-chip ' + (TONE[o.status] || 'info')}>{ST[o.status] || o.status}</span>
          <b className="oc-tot">{egp(o.total)}</b>
        </div>
      </header>

      {o.return_type ? (
        <div className="oc-alert">
          <b>↩︎ {o.return_type === 'customer' ? 'مرتجع عميل' : 'مرتجع شحن'}{o.returned_at ? ' — ' + String(o.returned_at).slice(0, 10) : ''}</b>
          <div className="adm-tag">السبب: {o.return_reason || '—'}</div>
          {o.refund_amount != null ? <div className="adm-tag">الاسترداد/التسوية: {egp(o.refund_amount)}{o.refund_note ? ' — ' + o.refund_note : ''}</div> : null}
        </div>
      ) : null}

      {o.status === 'canceled' && o.cancel_by_type ? (
        <div className="oc-alert bad">
          <b>تم إلغاء الطلب بواسطة {o.cancel_by_type === 'customer' ? 'العميل' : o.cancel_by_type === 'system' ? 'النظام (انتهت مهلة الدفع)' : 'الموظف ' + (o.cancel_by || '')}</b>
          <div className="adm-tag">{o.cancel_at ? ct(o.cancel_at) : ''}{o.cancel_reason ? ' · السبب: ' + o.cancel_reason : ''}</div>
        </div>
      ) : null}

      {needsPrice ? (
        <div className="oc-alert">
          <b>فيه منتج سعره عند الطلب</b>
          <div className="adm-tag">حدّد سعر الوحدة تحت المنتج وبعدين احفظه. الإجمالي وبوليصة الشحن هيتحدّثوا تلقائيًا.</div>
        </div>
      ) : null}

      {pend ? (
        <div className="oc-alert">
          <b>الشحن قيد التأكيد</b>
          <div className="adm-tag">حدّد رسوم الشحن المتفق عليها لتفعيل الخطوة التالية.</div>
          <div className="oc-fee">
            <input type="number" min={0} max={1000} inputMode="numeric" placeholder="رسوم الشحن (ج.م)" value={fee} onChange={(e) => setFee(e.target.value)} />
            <button className="adm-btn" disabled={busy} onClick={() => {
              if (fee === '' || !(Number(fee) >= 0)) { toast('اكتبوا رسوم الشحن'); return; }
              run(() => patchOrder(o.id, { shipping_fee: Number(fee) }), 'اتعتمد الشحن');
            }}>اعتماد</button>
          </div>
        </div>
      ) : null}

      <section className="oc-cust">
        <b>{o.customer_name}</b>{o.blocked ? <span className="adm-tag bad"> 🚫 محظور</span> : null}
        {o.flag ? <div className="adm-tag warn">⚠️ {o.flag}</div> : null}
        <div><a href={'tel:' + o.phone} dir="ltr" className="adm-link">{o.phone}</a></div>
        <div className="adm-tag">{o.governorate} — {o.address}{o.address_type ? ' (' + (o.address_type === 'home' ? 'منزل' : 'عمل') + ')' : ''}</div>
        {o.delivery_window && o.delivery_window !== 'أي وقت' ? <div className="adm-tag">🕐 الميعاد المفضل: {o.delivery_window}</div> : null}
        {o.lat && o.lng ? <div className="adm-tag"><a className="adm-link" target="_blank" rel="noopener noreferrer" href={`https://maps.google.com/?q=${o.lat},${o.lng}`}>📍 موقع العميل على الخريطة</a></div> : null}
        {o.recipient_name ? <div className="adm-tag">المستلم: {o.recipient_name}</div> : null}
        {o.alt_phone ? <div className="adm-tag">هاتف بديل: <span dir="ltr">{o.alt_phone}</span></div> : null}
        {o.delivery_note ? <div className="adm-tag">ملاحظات للمندوب: {o.delivery_note}</div> : null}
        {o.notes ? <div className="adm-tag">ملاحظات العميل: {o.notes}</div> : null}
      </section>

      <section className="oc-items">
        {(o.items || []).map((i: any) => (
          <div className="oc-it" key={i.line_id}>
            <span className="oc-thumb">
              {i.image_url ? <img src={i.image_url} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : null}
            </span>
            <div>
              <b>{i.name}</b>
              <div className="adm-tag">
                {i.code ? i.code : ''}{i.color ? ' · ' + i.color : ''}{i.size ? ' · ' + i.size : ''} · ×{i.qty} ·{' '}
                {i.price > 0 ? egp(i.price * i.qty) : <b className="adm-bad">السعر عند الطلب</b>}
              </div>
              {fin ? null : (
                <div className="oc-lp">
                  <input
                    type="number" min={1} step="any" inputMode="decimal" placeholder="سعر الوحدة (ج.م)"
                    value={prices[i.line_id] ?? (i.price > 0 ? String(i.price) : '')}
                    onChange={(e) => setPrices({ ...prices, [i.line_id]: e.target.value })}
                  />
                  <button className="adm-btn ghost sm" disabled={busy} onClick={() => {
                    const v = Number(prices[i.line_id] ?? i.price);
                    if (!(v > 0)) { toast('اكتبوا سعر الوحدة'); return; }
                    run(async () => {
                      const r = await patchOrder(o.id, { line_prices: [{ line_id: Number(i.line_id), price: v }] });
                      toast(r && r.changed ? 'تم الحفظ السعر والإجمالي بقى ' + r.total + ' ج.م' : 'السعر زي ما هو');
                    });
                  }}>حفظ السعر</button>
                </div>
              )}
              {i.vendor_name ? <div className="adm-tag bur">🏪 {i.vendor_name}</div> : null}
            </div>
          </div>
        ))}
        {(o.suborders || []).length ? (
          <div className="oc-subs">
            {o.suborders.map((vs: any) => (
              <div className="oc-subrow" key={vs.id}>
                <span className={'adm-chip ' + (vs.status === 'ready' ? 'ok' : vs.status === 'oos_flagged' ? 'bad' : 'info')}>🏪 {vs.vendor_name} — {SUBST[vs.status] || vs.status}</span>
                {vs.status === 'ready' ? (
                  <button className="adm-btn ghost sm" disabled={busy} onClick={async () => {
                    if (!(await askOk(`تأكيد إن المندوب استلم قطع ${vs.vendor_name} للطلب ده؟`))) return;
                    run(() => admJson('/api/admin/orders', 'PATCH', { sub_id: vs.id, sub_status: 'picked_up', sub_vendor: vs.vendor_name }), 'تم تسجيل الاستلام من التاجر ✅');
                  }}>اتسلّم للمندوب</button>
                ) : null}
                {vs.status === 'oos_flagged' && vs.oos_note ? <span className="adm-tag bad">{vs.oos_note}</span> : null}
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <section className="oc-money">
        <div className="adm-tag">{shipLine(o)}{o.discount ? ` · خصم${o.coupon ? ' (' + o.coupon + ')' : ''}: −${egp(o.discount)}` : ''}</div>
        <div className="oc-pay">
          {payChip(o)}
          {o.payment_method === 'instapay' && o.payment_status !== 'paid' ? (
            <button className="adm-btn ghost sm" disabled={busy} onClick={async () => {
              if (!(await askOk(`تأكيد دفع الطلب ${o.code}؟\n\nأكّد بس لو المبلغ ظهر فعلًا في تطبيق البنك / إنستاباي بتاعك — متعتمدش على سكرين شوت من العميل.`))) return;
              run(() => patchOrder(o.id, { payment_status: 'paid' }), 'الدفع اتأكد ✅');
            }}>تأكيد استلام الدفع</button>
          ) : null}
        </div>
      </section>

      {o.track_url ? (
        <section className="oc-tl">
          <div className="adm-tag">رابط تتبع العميل الخاص (أرسلوه للعميل)</div>
          <div className="oc-trkrow">
            <input readOnly value={o.track_url} dir="ltr" onFocus={(e) => e.currentTarget.select()} />
            <button className="adm-btn ghost sm" onClick={() => { navigator.clipboard.writeText(o.track_url).then(() => toast('تم النسخ')); }}>نسخ</button>
          </div>
        </section>
      ) : null}

      <section>
        <input
          className="adm-in"
          type="text"
          value={trk}
          placeholder="رقم بوليصة الشحن"
          onChange={(e) => setTrk(e.target.value)}
          onBlur={() => {
            const v = trk.trim();
            if (v === String(o.tracking_number || '').trim()) return;
            run(() => patchOrder(o.id, { tracking_number: v }), 'رقم البوليصة تم الحفظ');
          }}
        />
      </section>

      <section className="oc-hist">
        <div className="adm-tag b">آخر النشاط</div>
        {(o.history || []).length ? (o.history || []).map(evLine) : <div className="adm-tag">لا يوجد سجل بعد.</div>}
      </section>

      <footer className="oc-f">
        {unpaidOnline ? <button className="adm-btn primary" disabled>بانتظار الدفع الإلكتروني</button> : null}
        {nx ? (
          <button className="adm-btn primary" disabled={busy || ((pend || needsPrice) && nx[0] !== 'confirmed')} onClick={() => goto(nx[0])}>{nx[1]}</button>
        ) : null}
        <a className="adm-btn ghost" target="_blank" rel="noopener noreferrer" href={orderWa(o)}>واتساب</a>
        <a className="adm-btn ghost" href={'tel:' + o.phone}>اتصال</a>
        <button className="adm-btn ghost" onClick={toggleDet}>السجل والملاحظات</button>
        <details className="oc-menu">
          <summary className="adm-btn ghost" aria-label="المزيد">⋯</summary>
          <div className="oc-menu-b">
            {o.status === 'shipped' ? <button onClick={() => goto('returned_shipment')}>مرتجع شحن (ماتسلّمش)</button> : null}
            {o.status === 'delivered' ? <button onClick={() => goto('returned_customer')}>مرتجع عميل</button> : null}
            {unpaidOnline && nx0 ? <button onClick={() => goto(nx0[0])}>{nx0[1]} استثنائيًا دون دفع (يُسجَّل السبب)</button> : null}
            {!fin ? <button className="oc-danger" onClick={() => goto('canceled')}>إلغاء الطلب</button> : null}
            {o.status === 'canceled' && (!o.payment_method || o.payment_method === 'cod') ? (
              <>
                <button onClick={() => reopen('new')}>إعادة فتح الطلب (جديد)</button>
                <button onClick={() => reopen('confirmed')}>إعادة فتح الطلب (تم التأكيد)</button>
              </>
            ) : null}
            <button onClick={() => printSlip(o)}>طباعة بوليصة الطلب</button>
          </div>
        </details>
      </footer>

      {det.open ? (
        <div className="oc-det">
          {det.loading ? <div className="adm-muted">جارٍ التحميل...</div> : det.events.length ? det.events.map(evLine) : <div className="adm-tag">مفيش سجل لسه.</div>}
          <div className="oc-noterow">
            <input className="adm-in" placeholder="ملاحظة داخلية..." value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="adm-btn ghost sm" onClick={addNote}>حفظ ملاحظة</button>
          </div>
        </div>
      ) : null}
    </article>
  );
}

export default function Orders() {
  const [st, setSt] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await adm(`/api/admin/orders?status=${encodeURIComponent(st)}&page=${page}&q=${encodeURIComponent(q.trim())}`);
      setD(r);
      setErr('');
    } catch (e: any) {
      setErr(e && e.status === 401 ? 'انتهت الجلسة — سجّلوا الدخول من جديد' : 'مش قادرين نحمل الطلبات — الخدمة مش متاحة.');
    }
    setLoading(false);
  }, [st, page, q]);

  useEffect(() => { load(); }, [load]);

  const pages = d ? Math.max(1, Math.ceil(d.total / d.limit)) : 1;

  return (
    <div className="adm-card">
      <div className="adm-chips">
        {FILTERS.map(([v, label]) => (
          <button key={v} className={st === v ? 'on' : ''} onClick={() => { setSt(v); setPage(1); }}>{label}</button>
        ))}
      </div>
      <div className="adm-toolbar">
        <input placeholder="ابحث بكود الطلب أو الموبايل أو الاسم" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <span className="adm-muted">{d ? `${d.total} طلب` : ''}</span>
        <button className="adm-btn ghost" onClick={load}>تحديث</button>
      </div>
      {err ? <div className="adm-err">{err}</div> : null}
      {loading && !d ? <div className="adm-muted">جارٍ التحميل...</div> : null}
      {d && !d.orders.length && !loading ? <div className="adm-muted">مفيش طلبات هنا.</div> : null}
      <div className="ocards">
        {(d ? d.orders : []).map((o: any) => <OrderCard key={o.id} o={o} reload={load} />)}
      </div>
      {pages > 1 ? (
        <div className="oc-pager">
          {page > 1 ? <button className="adm-btn ghost" onClick={() => setPage(page - 1)}>السابق</button> : null}
          <span className="adm-muted">صفحة {page} من {pages}</span>
          {page < pages ? <button className="adm-btn ghost" onClick={() => setPage(page + 1)}>التالي</button> : null}
        </div>
      ) : null}
    </div>
  );
}
