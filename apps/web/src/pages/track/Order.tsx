// One order on the track page: timeline, items, totals, payment box, cancel and "put the items back in the cart".
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, cart, fmtAt, imgW, money, MSNGR_WEB, openMessenger, store, toast } from '../../lib/lm';
import { authHeader } from '../../lib/auth';
import PayBox from './PayBox';

const CHANGE_REASONS = ['أرغب في تغيير المنتجات', 'أرغب في تغيير بيانات التوصيل'];
const FLOW = ['new', 'confirmed', 'shipped', 'delivered'];
const FL: Record<string, string> = { new: 'تم استلام الطلب', confirmed: 'تم تأكيد الطلب وجارٍ تجهيزه', shipped: 'في الطريق إليكم', delivered: 'تم التسليم' };
export const ST: Record<string, string> = { new: 'جديد', confirmed: 'مؤكد', shipped: 'في الطريق', delivered: 'تم التسليم', canceled: 'ملغي', returned: 'مرتجع', returned_shipment: 'شحنة مرتجعة', returned_customer: 'مرتجع' };
const REASONS = ['لم أعد بحاجة إلى الطلب', 'أرغب في تغيير المنتجات', 'أرغب في تغيير بيانات التوصيل', 'مدة التوصيل غير مناسبة', 'أخرى'];

const fmtCancelAt = (t: string) => {
  try { return new Date(String(t).replace(' ', 'T') + 'Z').toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }); } catch { return ''; }
};

export default function Order({ q }: { q: any }) {
  const nav = useNavigate();
  const [o, setO] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [errSt, setErrSt] = useState(0);
  const [cx, setCx] = useState(false);
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState('');
  const [cerr, setCerr] = useState('');
  const [cbusy, setCbusy] = useState(false);
  const [rbBusy, setRbBusy] = useState(false);
  const [rbAsk, setRbAsk] = useState(false);
  const [rbNotes, setRbNotes] = useState<string[]>([]);
  const [bump, setBump] = useState(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const rbKey = o ? 'panda_rebuilt_' + o.code : '';
  const rebuilt = !!(rbKey && store.get(rbKey, null));

  useEffect(() => {
    if (!q) return;
    setLoading(true); setO(null); setErrSt(0);
    const url = q.t ? `/api/track?t=${encodeURIComponent(q.t)}` : `/api/track?code=${encodeURIComponent(q.code)}`;
    const hd: any = q.t ? {} : { headers: authHeader() };
    api(url, hd).then(async (ord) => {
      if (!alive.current) return;
      setLoading(false); setO(ord);
      if (ord.pay && ['awaiting', 'pending_fawry', 'failed'].includes(ord.pay.status)) {
        try {
          await api('/api/pay/xpay-sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: ord.code }) });
          const o2 = await api(url, hd);
          if (alive.current && o2 && JSON.stringify(o2.pay) !== JSON.stringify(ord.pay)) setO(o2);
        } catch { /* keep what we have */ }
      }
    }).catch((e) => { if (alive.current) { setLoading(false); setErrSt(e.status || 0); } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q && q.t, q && q.code, q && q.n, bump]);

  const ps = o && o.pay ? o.pay.status : '';
  const unpaid = !!o && !!o.pay && !['paid', 'cancelled', 'cancelled_paid'].includes(ps);
  const shipPos = (x: any) => Number(x.shipping_fee) > 0;
  const cancelLabel = (() => { const c = o && o.cancel; return c ? (c.by === 'customer' ? 'ألغيتم هذا الطلب' : 'ألغى فريق باندا كيدز هذا الطلب') : null; })();
  const canRebuild = !!o && o.status === 'canceled' && o.cancel && o.cancel.by === 'customer' && CHANGE_REASONS.includes(o.cancel.reason) && (o.items || []).length > 0;
  const steps = (() => {
    if (!o) return [];
    const reached0 = (o.status === 'canceled' || o.status === 'returned' || o.status === 'returned_shipment' || o.status === 'returned_customer') ? -1 : FLOW.indexOf(o.status);
    const reached = unpaid ? 0 : reached0;
    const evAt = (k: string) => { const ev = (o.timeline || []).find((t: any) => t.status === k); return ev ? ev.at : ''; };
    const out: any[] = [{ k: 'new', l: FL.new, done: true, at: evAt('new') }];
    if (o.pay) out.push(ps === 'paid' ? { k: 'pay', l: 'تم الدفع', done: true } : ps === 'failed' ? { k: 'pay', l: 'فشلت عملية الدفع', bad: true } : ps === 'expired' ? { k: 'pay', l: 'انتهت مهلة الدفع', bad: true } : { k: 'pay', l: 'في انتظار الدفع', done: false });
    for (let i = 1; i < FLOW.length; i++) out.push({ k: FLOW[i], l: FL[FLOW[i]], done: !unpaid && i <= reached, at: unpaid ? '' : evAt(FLOW[i]) });
    return out;
  })();

  const doCancel = () => {
    if (cbusy) return;
    if (reason === 'أخرى' && details.trim().length < 5) { setCerr('يرجى توضيح سبب الإلغاء'); return; }
    setCerr(''); setCbusy(true);
    const body: any = { reason, details: details.trim() };
    if (q.t) body.t = q.t; else body.code = o.code;
    const hd: any = { 'Content-Type': 'application/json', ...(q.t ? {} : authHeader()) };
    api('/api/cancel-order', { method: 'POST', headers: hd, body: JSON.stringify(body) })
      .then(() => { setCbusy(false); setCx(false); setBump((n) => n + 1); })
      .catch((e) => {
        setCbusy(false);
        const c = (e && e.data && e.data.error) || '';
        setCerr(['already_shipped', 'order_changed', 'already_confirmed'].includes(c)
          ? 'تم تأكيد الطلب أو تغيّرت حالته. للإلغاء تواصلوا معنا على 01550506075 أو واتساب.'
          : ['online_payment', 'staff_review'].includes(c)
            ? 'هذا الطلب يحتاج إلى مراجعة فريقنا قبل الإلغاء. يرجى التواصل معنا.'
            : 'تعذّر إلغاء الطلب الآن. يرجى المحاولة مرة أخرى.');
        if (['already_shipped', 'order_changed', 'already_confirmed'].includes(c)) setBump((n) => n + 1);
      });
  };

  // Cancel-for-change: put the cancelled order's items back in the cart at today's catalogue prices and stock.
  const rebuild = async (replace: boolean) => {
    if (rbBusy) return;
    setRbBusy(true); setRbAsk(false);
    let products: any[] = [];
    try { products = (await api('/api/products')).products || []; }
    catch { toast('تعذّر تحميل المنتجات الحالية. يرجى المحاولة مرة أخرى'); setRbBusy(false); return; }
    if (store.get(rbKey, null)) { setRbBusy(false); return; }
    if (replace) cart.clear();
    const notes: string[] = []; let added = 0;
    for (const it of o.items || []) {
      const p = products.find((x: any) => String(x.id) === String(it.product_id));
      if (!p) { notes.push(`«${it.name}» لم يعد متاحًا`); continue; }
      const vs: any[] = Array.isArray(p.variants) ? p.variants : [];
      const v = it.variant_id != null ? vs.find((x) => String(x.id) === String(it.variant_id)) : null;
      if (it.variant_id != null && !v) { notes.push(`«${it.name}» تغيّر لونه أو مقاسه ولم يعد متاحًا بنفس الاختيار`); continue; }
      const stock = v ? Number(v.stock) : p.stock == null ? null : Number(p.stock);
      if (stock !== null && !(stock > 0)) { notes.push(`«${it.name}» غير متوفر حاليًا`); continue; }
      const want = Math.max(1, Math.floor(Number(it.qty) || 1));
      const qty = stock !== null ? Math.min(want, stock) : want;
      const vv = v ? { ...v, price: v.price_override != null ? v.price_override : v.price } : null;
      const r = cart.add(p, it.size || '', qty, vv);
      if (r.added) added += r.added; else notes.push(`«${it.name}» موجود في السلة بالكمية المتاحة`);
      if (qty < want) notes.push(`«${it.name}»: المتاح ${qty} فقط من ${want}`);
    }
    store.set(rbKey, Date.now());
    setRbNotes(notes); setRbBusy(false);
    toast(added ? 'تمت إعادة المنتجات إلى السلة بالأسعار الحالية' : 'لم نتمكن من إضافة أي منتج إلى السلة');
    if (added) setTimeout(() => nav('/cart'), notes.length ? 2500 : 600);
  };
  const rbStart = () => { if (rbBusy) return; if (cart.items().length) setRbAsk(true); else void rebuild(false); };

  if (loading) return <div className="glass" style={{ padding: 'var(--sp-18)', marginTop: 'var(--sp-14)' }}>جارٍ البحث عن الطلب...</div>;
  if (errSt) {
    return (
      <div className="glass" style={{ padding: 'var(--sp-18)', marginTop: 'var(--sp-14)' }}>
        {errSt === 404 ? 'رابط التتبع غير صحيح أو غير مكتمل. يرجى استخدام الرابط كما وصلكم كاملًا، أو تسجيل الدخول لعرض طلباتكم.' : errSt === 429 ? 'تكررت المحاولات. يرجى الانتظار قليلًا ثم المحاولة مجددًا.' : 'تعذّر جلب حالة الطلب حاليًا. يرجى المحاولة لاحقًا.'}
      </div>
    );
  }
  if (!o) return null;

  return (
    <div className="glass" style={{ padding: 'var(--sp-20)', marginTop: 'var(--sp-14)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--sp-8)' }}>
        <b style={{ direction: 'ltr' }}>{o.code}</b>
        <span className="tag" style={{ color: o.status === 'canceled' ? 'var(--color-danger)' : 'var(--bur)', fontWeight: 'var(--fw-bold)' }}>
          {unpaid ? (ps === 'failed' ? 'فشل الدفع' : ps === 'expired' ? 'انتهت مهلة الدفع' : 'بانتظار الدفع') : (ST[o.status] || o.status)}
        </span>
      </div>

      {o.pay ? <PayBox o={o} code={o.code} /> : null}

      <div className="tl">
        {o.status === 'canceled' ? (
          <div className="step done">
            <span className="dot" style={{ background: 'var(--color-danger)' }} />
            <div>
              <div className="lbl" style={{ color: 'var(--color-danger)' }}>{cancelLabel || 'تم إلغاء الطلب'}</div>
              {o.cancel && o.cancel.at ? <div className="at">{fmtCancelAt(o.cancel.at)}</div> : null}
              {o.cancel && o.cancel.reason ? <div className="at">السبب: {o.cancel.reason}</div> : null}
              <div className="at">للاستفسار تواصلوا معنا عبر الهاتف أو البريد الإلكتروني الموضحين أسفل الصفحة</div>
            </div>
          </div>
        ) : null}
        {o.status === 'returned_shipment' ? (
          <div className="step done">
            <span className="dot" style={{ background: 'var(--color-xb3541e)' }} />
            <div><div className="lbl" style={{ color: 'var(--color-xb3541e)' }}>عادت الشحنة إلينا ولم يتم تسليمها</div><div className="at">لم يصلكم الطلب ولم يُحتسب عليكم أي مبلغ. تواصلوا معنا إذا رغبتم في إعادة الشحن</div></div>
          </div>
        ) : null}
        {o.status === 'returned_customer' ? (
          <div className="step done">
            <span className="dot" style={{ background: 'var(--color-xb3541e)' }} />
            <div><div className="lbl" style={{ color: 'var(--color-xb3541e)' }}>تم استلام المرتجع</div><div className="at">نراجع القطع ونوافيكم بشأن الاسترداد عبر الهاتف أو البريد الإلكتروني الموضحين أسفل الصفحة</div></div>
          </div>
        ) : null}
        {o.status === 'returned' ? (
          <div className="step done">
            <span className="dot" style={{ background: 'var(--color-xb3541e)' }} />
            <div><div className="lbl" style={{ color: 'var(--color-xb3541e)' }}>تم تسجيل الطلب كمرتجع</div><div className="at">للاستفسار عن المرتجع تواصلوا معنا عبر الهاتف أو البريد الإلكتروني الموضحين أسفل الصفحة</div></div>
          </div>
        ) : null}
        {!['canceled', 'returned_shipment', 'returned_customer', 'returned'].includes(o.status)
          ? steps.map((st: any, i: number) => (
            <div key={i} className={'step' + (st.done ? ' done' : '')}>
              <span className="dot" style={st.bad ? { background: 'var(--color-danger)' } : undefined} />
              <div>
                <div className="lbl" style={st.bad ? { color: 'var(--color-danger)' } : undefined}>{st.l}</div>
                {st.at ? <div className="at">{fmtAt(st.at)}</div> : null}
              </div>
            </div>
          )) : null}
      </div>

      {(o.items || []).length ? (
        <div style={{ marginTop: 'var(--sp-12)', borderTop: 'var(--size-1) dashed var(--line)', paddingTop: 'var(--sp-10)' }}>
          {(o.items || []).map((i: any, idx: number) => (
            <div key={idx} className="sumrow" style={{ alignItems: 'center', gap: 'var(--sp-10)' }}>
              {i.image_url && i.product_id ? (
                <a href={'/product?id=' + i.product_id} style={{ flex: 'none' }}><img src={imgW(i.image_url, 360)} alt="" width={48} height={64} loading="lazy" style={{ width: 48, height: 64, objectFit: 'cover', borderRadius: 'var(--r-10)', display: 'block' }} /></a>
              ) : null}
              {i.image_url && !i.product_id ? <img src={imgW(i.image_url, 360)} alt="" width={48} height={64} loading="lazy" style={{ width: 48, height: 64, objectFit: 'cover', borderRadius: 'var(--r-10)', display: 'block' }} /> : null}
              <span style={{ flex: 1 }}>
                {i.product_id ? <a href={'/product?id=' + i.product_id} style={{ color: 'inherit', textDecoration: 'underline' }}>{i.name}</a> : i.name}
                {i.code ? <span className="tag">{' ' + i.code}</span> : null}
                {i.size ? ' | المقاس: ' + i.size : ''} ×{i.qty}
              </span>
              <b>{money(i.price * i.qty)}</b>
            </div>
          ))}
        </div>
      ) : null}

      {o.subtotal != null ? <div className="sumrow"><span>المنتجات</span><b>{money(o.subtotal)}</b></div> : null}
      {o.discount > 0 ? <div className="sumrow"><span>الخصم</span><b>- {money(o.discount)}</b></div> : null}
      {o.subtotal != null ? <div className="sumrow"><span>الشحن</span><b>{o.shipping_pending ? 'قيد التأكيد' : (shipPos(o) ? money(o.shipping_fee) : 'مجاني')}</b></div> : null}
      <div className="sumrow total">
        <span>{o.shipping_pending ? 'إجمالي المنتجات (الشحن قيد التأكيد)' : (o.status === 'canceled' ? 'قيمة الطلب قبل الإلغاء' : (o.pay ? 'إجمالي الطلب' : 'الإجمالي عند الاستلام'))}</span>
        <b>{money(o.total)}{o.shipping_pending ? ' + الشحن' : ''}</b>
      </div>
      {o.status === 'canceled' ? <div className="tag" style={{ color: 'var(--color-danger)', fontWeight: 'var(--fw-semibold)' }}>تم إلغاء الطلب ولا يوجد مبلغ مستحق.</div> : null}
      {o.shipping_pending ? <div className="tag">سنتصل بكم لتأكيد رسوم الشحن والإجمالي النهائي قبل الشحن.</div> : null}
      {o.tracking_number && o.status !== 'canceled' ? <div className="tag" style={{ marginTop: 'var(--sp-8)' }}>رقم تتبع الشحنة (البوليصة): <b style={{ direction: 'ltr', display: 'inline-block' }}>{o.tracking_number}</b></div> : null}

      {o.can_cancel ? (
        <div className="order-cancel">
          {!cx ? <button type="button" className="linkbtn" onClick={() => setCx(true)}>إلغاء الطلب</button> : (
            <>
              <h3>إلغاء الطلب</h3>
              <p className="tag">لم يُشحن الطلب بعد. سيُلغى بالكامل ولن يكون هناك مبلغ مستحق عند الاستلام.</p>
              <label className="field">
                <span>سبب الإلغاء</span>
                <select value={reason} disabled={cbusy} onChange={(e) => { setReason(e.target.value); setCerr(''); }}>
                  {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
              {reason === 'أخرى' ? (
                <label className="field"><span>توضيح السبب</span><textarea rows={2} maxLength={300} value={details} onChange={(e) => setDetails(e.target.value)} /></label>
              ) : null}
              {cerr ? <p role="alert" className="si-err">{cerr}</p> : null}
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 14 }}>
                <button type="button" className="btn" disabled={cbusy} onClick={doCancel}>{cbusy ? 'جارٍ الإلغاء...' : 'تأكيد إلغاء الطلب'}</button>
                <button type="button" className="btn ghost" disabled={cbusy} onClick={() => setCx(false)}>الاحتفاظ بالطلب</button>
              </div>
            </>
          )}
        </div>
      ) : null}

      {canRebuild ? (
        <div className="order-cancel">
          <h3>تعديل الطلب</h3>
          <p className="tag">يمكنكم إعادة منتجات هذا الطلب إلى السلة بالأسعار والمتاح الحالي، وتعديلها ثم إتمام طلب جديد. هذا الطلب يبقى ملغيًا، ولا يُنقل إليه أي كوبون، ويمكنكم إدخاله مجددًا في السلة.</p>
          {rebuilt ? (
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="tag">تمت إعادة المنتجات إلى السلة.</span>
              <a className="btn" href="/cart">فتح السلة</a>
            </div>
          ) : null}
          {!rebuilt && rbAsk ? (
            <>
              <p className="tag">في سلتكم منتجات حاليًا. ماذا تفضلون؟</p>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <button type="button" className="btn" disabled={rbBusy} onClick={() => rebuild(false)}>إضافتها إلى السلة الحالية</button>
                <button type="button" className="btn ghost" disabled={rbBusy} onClick={() => rebuild(true)}>استبدال السلة بها</button>
              </div>
            </>
          ) : null}
          {!rebuilt && !rbAsk ? <button type="button" className="btn" disabled={rbBusy} onClick={rbStart}>{rbBusy ? 'جارٍ التجهيز...' : 'رجّعوا المنتجات للسلة'}</button> : null}
          {rbNotes.length ? <ul className="tag" style={{ marginTop: 'var(--sp-8)' }}>{rbNotes.map((m, i) => <li key={i}>{m}</li>)}</ul> : null}
        </div>
      ) : null}

      {o.pay && ['new', 'confirmed', 'shipped', 'delivered'].includes(o.status) && ps !== 'cancelled' ? (
        <div className="paybox warn" role="alert">
          <b>إلغاء الطلب المدفوع بالبطاقة</b>
          <div className="tag">عند الإلغاء أو الاسترداد يُعاد المبلغ إلى وسيلة الدفع الأصلية. للإلغاء تواصلوا معنا.</div>
          {o.status === 'new' ? (
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 'var(--sp-10)' }}>
              <a className="btn" href="tel:01550506075">اتصلوا بنا 01550506075</a>
              <a className="btn ghost" href="https://wa.me/201550506075" target="_blank" rel="noopener">تواصلوا واتساب</a>
            </div>
          ) : null}
        </div>
      ) : null}

      {['confirmed', 'shipped', 'delivered'].includes(o.status) ? (
        <div className="order-cancel">
          <h3>تعديل أو إلغاء الطلب</h3>
          <p className="tag">تم تأكيد الطلب. للتعديل أو الإلغاء تواصلوا معنا وسنساعدكم.</p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <a className="btn" href="tel:01550506075">اتصلوا بنا 01550506075</a>
            <a className="btn ghost" href="https://wa.me/201550506075" target="_blank" rel="noopener">تواصلوا واتساب</a>
          </div>
        </div>
      ) : null}

      {o.status !== 'canceled' ? (
        <a className="btn btn-msgr full" style={{ marginTop: 'var(--sp-12)', justifyContent: 'center' }} href={MSNGR_WEB} onClick={() => openMessenger()} target="_blank" rel="noopener">
          الاستفسار عن الطلب عبر الهاتف أو البريد الإلكتروني الموضحين أسفل الصفحة{o.code ? ' (' + o.code + ')' : ''}
        </a>
      ) : null}
    </div>
  );
}
