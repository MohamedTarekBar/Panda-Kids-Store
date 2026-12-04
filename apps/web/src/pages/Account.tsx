// Account page v2, ported 1:1 from the live store's Account.jsx.
import { useEffect, useState } from 'react';
import { GOVS, api, money, toast } from '../lib/lm';
import { setHead } from '../lib/data';
import { authHeader, signOutAll } from '../lib/auth';
import { govFromPin, loadGovs, pickLocation } from '../lib/geo';
import { suggestArea } from '../lib/districts';
import { Icon } from '../lib/icons';

const ST: Record<string, string> = { new: 'جديد', confirmed: 'مؤكد', shipped: 'في الطريق', delivered: 'تم التسليم', canceled: 'ملغي' };
const EMPTY: any = { name: '', phone: '', gov: '', city: '', addr: '', bld: '', floor: '', apt: '', landmark: '', at: 'home', pin: null };
const DEL_R = ['لم أعد أستخدم الحساب', 'مخاوف تتعلق بالخصوصية', 'أنشأت حسابًا آخر', 'أخرى'];
const DIS_R = ['المنتج لم يصل', 'المنتج تالف أو به عيب', 'المنتج مختلف عن الوصف', 'منتج ناقص من الطلب', 'مبلغ غير صحيح', 'أخرى'];
const RST: Record<string, string> = { open: 'تم الاستلام', review: 'قيد المراجعة', resolved: 'تم الحل', rejected: 'مرفوض' };
const REQ_ERR: Record<string, string> = { already_open: 'لديكم طلب مفتوح بالفعل. سنتواصل معكم قريبًا', too_many: 'تم إرسال عدد كبير من الطلبات اليوم. يرجى المحاولة لاحقًا', details_required: 'يرجى كتابة بعض التفاصيل', order_canceled: 'هذا الطلب ملغي' };
const RV_ST: Record<string, string> = { pending: 'قيد المراجعة', published: 'منشور', hidden: 'غير منشور' };
const RV_ERR: Record<string, string> = { already_reviewed: 'تم تقييم هذا المنتج من قبل', not_eligible: 'يمكن التقييم بعد تسليم الطلب', bad_rating: 'يرجى اختيار عدد النجوم' };
const line = (d: any) => (d && (d.addr || d.city) ? [d.city && 'المنطقة: ' + d.city, d.addr && 'الشارع: ' + d.addr].filter(Boolean).join('، ') : '');
const cancelAt = (t: string) => { try { return new Date(String(t).replace(' ', 'T') + 'Z').toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }); } catch { return ''; } };
const starsOf = (n: number) => '★'.repeat(n);

function Recipient({ rec, onSave }: { rec: any; onSave: (v: any) => Promise<boolean> }) {
  const ok = !!(rec && rec.name && rec.phone);
  const [open, setOpen] = useState(!ok && rec !== null);
  const [v, setV] = useState<any>(rec || { name: '', phone: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { setV(rec || { name: '', phone: '' }); if (rec !== null && !(rec && rec.name && rec.phone)) setOpen(true); }, [rec]);
  const save = async () => { setBusy(true); const r = await onSave(v); setBusy(false); if (r) setOpen(false); };
  return (
    <details className="glass acct-card acct-addr" open={open} onToggle={(e: any) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="acct-addr-t">المستلم</span>
        <span className="tag acct-addr-s" style={{ whiteSpace: 'normal' }}>{ok ? <>{rec.name} · <span dir="ltr">{rec.phone}</span></> : 'أضيفوا الاسم ورقم الهاتف'}</span>
        <span className="acct-addr-b" aria-hidden="true"><Icon name="chev" /></span>
      </summary>
      <div className="field"><label>الاسم بالكامل</label><input value={v.name || ''} autoComplete="name" onChange={(e) => setV({ ...v, name: e.target.value })} /></div>
      <div className="field"><label>رقم الهاتف</label><input value={v.phone || ''} type="tel" inputMode="tel" dir="ltr" style={{ textAlign: 'right' }} autoComplete="tel-national" placeholder="01xxxxxxxxx" onChange={(e) => setV({ ...v, phone: e.target.value })} /></div>
      <p className="tag">يُستخدم هذا الاسم والرقم في كل عناوينكم وطلباتكم، فلا نطلبهما مجددًا.</p>
      <button className="btn full" disabled={busy} onClick={save}>{busy ? 'جارٍ الحفظ...' : 'حفظ'}</button>
    </details>
  );
}

function AddrCard({ title, data, copyFrom = null, onSave, onDelete }: { title: string; data: any; copyFrom?: any; onSave: (d: any) => Promise<boolean>; onDelete: () => void }) {
  const [d, setD] = useState<any>({ ...EMPTY, ...(data || {}) });
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const filled = !!(data && (data.addr || data.city));
  useEffect(() => { setD({ ...EMPTY, ...(data || {}) }); }, [data]);
  const pick = async () => {
    const pin = await pickLocation(d.pin);
    if (!pin) return;
    await loadGovs();
    const g = govFromPin(pin); const a = suggestArea(pin);
    setD({ ...d, pin, ...(g ? { gov: g } : {}), ...(a && !d.city ? { city: a } : {}) });
    toast(a ? 'تم تحديد الموقع واقتراح المنطقة. يمكنكم تعديلها' : 'تم تحديد الموقع. أكملوا اسم المنطقة والشارع يدويًا');
  };
  const save = async () => { setSaving(true); const ok = await onSave(d); setSaving(false); if (ok) setOpen(false); };
  const copyAddr = () => { const c = copyFrom; setD({ ...d, gov: c.gov || '', city: c.city || '', addr: c.addr || '', bld: c.bld || '', floor: c.floor || '', apt: c.apt || '', landmark: c.landmark || '', pin: c.pin || null }); };
  return (
    <details className="glass acct-card acct-addr" open={open} onToggle={(e: any) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="acct-addr-t" style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--sp-6)' }}>
          <Icon name={title === 'عنوان العمل' ? 'briefcase' : 'home'} />{title}
        </span>
        <span className="tag acct-addr-s" style={{ whiteSpace: 'normal' }}>{filled ? line(data) : 'لم يُضف بعد'}</span>
        <span className="acct-addr-b" aria-hidden="true"><Icon name="chev" /></span>
      </summary>
      {copyFrom && !filled ? <button type="button" className="btn ghost" style={{ width: '100%', marginBottom: 'var(--sp-10)' }} onClick={copyAddr}>نفس عنوان البيت</button> : null}
      <button type="button" className="btn ghost" style={{ width: '100%', marginBottom: 'var(--sp-10)' }} onClick={pick}>{d.pin ? 'تعديل الموقع على الخريطة' : 'تحديد الموقع على الخريطة (يملأ المحافظة والمنطقة)'}</button>
      <p className="tag">الموقع يبقى داخل Panda Kids ولا يُرسل إلى أي خدمة خارجية. المنطقة المقترحة تقريبية ويمكنكم تعديلها.</p>
      <div className="field">
        <label>المحافظة</label>
        <select value={d.gov} onChange={(e) => setD({ ...d, gov: e.target.value })}>
          <option value="">اختاروا المحافظة</option>
          {GOVS.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
      </div>
      <div className="field"><label>المنطقة</label><input value={d.city || ''} onChange={(e) => setD({ ...d, city: e.target.value })} /></div>
      <div className="field"><label>الشارع</label><input value={d.addr || ''} onChange={(e) => setD({ ...d, addr: e.target.value })} /></div>
      <div className="acct-row">
        <div className="field"><label>العمارة</label><input value={d.bld || ''} onChange={(e) => setD({ ...d, bld: e.target.value })} /></div>
        <div className="field"><label>الدور</label><input value={d.floor || ''} onChange={(e) => setD({ ...d, floor: e.target.value })} /></div>
        <div className="field"><label>الشقة</label><input value={d.apt || ''} onChange={(e) => setD({ ...d, apt: e.target.value })} /></div>
      </div>
      <div className="field"><label>علامة مميزة</label><input value={d.landmark || ''} onChange={(e) => setD({ ...d, landmark: e.target.value })} /></div>
      <button className="btn full" disabled={saving} onClick={save}>{saving ? 'جارٍ الحفظ...' : 'حفظ العنوان'}</button>
      {filled ? <button type="button" className="linkbtn" style={{ marginTop: 'var(--sp-10)' }} onClick={() => { if (confirm('حذف ' + title + '؟ يُحفظ سجل بالتغيير لدينا.')) onDelete(); }}>حذف هذا العنوان</button> : null}
    </details>
  );
}

function ReqForm({ kind = 'delete', order, onDone, onCancel }: { kind?: string; order?: string; onDone: () => void; onCancel: () => void }) {
  const reasons = kind === 'delete' ? DEL_R : DIS_R;
  const [reason, setReason] = useState(reasons[0]);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api('/api/auth/requests', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ kind, reason, details, order_code: order }) });
      toast('تم إرسال طلبكم. سنراجعه ونتواصل معكم');
      onDone();
    } catch (e: any) { toast(REQ_ERR[e && e.data && e.data.error] || 'تعذّر الإرسال حاليًا. يرجى المحاولة لاحقًا'); }
    setBusy(false);
  };
  return (
    <div className="acct-req">
      {kind === 'delete' ? <p className="tag" style={{ margin: '0 0 var(--sp-8)' }}>سيراجع فريقنا الطلب ويحذف الحساب. تبقى بيانات الطلبات السابقة لدينا لأغراض التوصيل والسجلات.</p> : null}
      <div className="field">
        <label>{kind === 'delete' ? 'سبب الحذف' : 'ما المشكلة؟'}</label>
        <select value={reason} onChange={(e) => setReason(e.target.value)}>{reasons.map((r) => <option key={r} value={r}>{r}</option>)}</select>
      </div>
      <div className="field">
        <label>{reason === 'أخرى' ? 'التفاصيل' : 'تفاصيل إضافية (اختياري)'}</label>
        <textarea rows={3} maxLength={800} value={details} onChange={(e) => setDetails(e.target.value)} />
      </div>
      <div style={{ display: 'flex', gap: 'var(--sp-8)' }}>
        <button type="button" className="btn" disabled={busy} onClick={send}>{kind === 'delete' ? 'إرسال طلب الحذف' : 'إرسال الشكوى'}</button>
        <button type="button" className="btn ghost" onClick={onCancel}>إلغاء</button>
      </div>
    </div>
  );
}

function ReviewItem({ order, it, onDone }: { order: string; it: any; onDone: () => void }) {
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!rating) { toast(RV_ERR.bad_rating); return; }
    setBusy(true);
    try {
      await api('/api/auth/reviews', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ order_code: order, product_id: it.product_id, rating, body }) });
      toast('شكرًا لكم. سيظهر تقييمكم بعد مراجعته');
      onDone();
    } catch (e: any) { toast(RV_ERR[e && e.data && e.data.error] || 'تعذّر الإرسال حاليًا. يرجى المحاولة لاحقًا'); }
    setBusy(false);
  };
  return (
    <div className="acct-req">
      <b style={{ fontSize: 'var(--fs-sm)' }}>{it.name}</b>
      <div className="rv-stars" role="radiogroup" aria-label="التقييم">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" className={'rv-star' + (n <= rating ? ' on' : '')} role="radio" aria-checked={n === rating} aria-label={n + ' من 5'} onClick={() => setRating(n)}>★</button>
        ))}
      </div>
      <div className="field"><label>رأيكم في المنتج (اختياري)</label><textarea rows={3} maxLength={600} value={body} onChange={(e) => setBody(e.target.value)} /></div>
      <button type="button" className="btn" disabled={busy} onClick={send}>إرسال التقييم</button>
    </div>
  );
}

export default function Account({ user }: { user: any }) {
  const [orders, setOrders] = useState<any[] | null>(null);
  const [home, setHome] = useState<any>(null);
  const [work, setWork] = useState<any>(null);
  const [pic, setPic] = useState('');
  const [rec, setRec] = useState<any>(null);
  const [reqs, setReqs] = useState<any[]>([]);
  const [formFor, setFormFor] = useState('');
  const [rv, setRv] = useState<any>({ mine: [], todo: [] });

  const loadReqs = () => api('/api/auth/requests', { headers: authHeader() }).then((r: any) => setReqs(r.requests || [])).catch(() => { /* none */ });
  const loadRv = () => api('/api/auth/reviews', { headers: authHeader() }).then((r: any) => setRv({ mine: r.mine || [], todo: r.todo || [] })).catch(() => { /* none */ });

  useEffect(() => {
    setHead('حسابي | Panda Kids Store');
    loadReqs(); loadRv();
    api('/api/auth/orders', { headers: authHeader() }).then((r: any) => setOrders(r.orders || [])).catch(() => setOrders([]));
    api('/api/auth/profile', { headers: authHeader() }).then((r: any) => {
      if (r.user && r.user.picture) setPic(r.user.picture);
      setHome(r.delivery || null); setWork(r.work || null); setRec(r.recipient || null);
    }).catch(() => { /* guest */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const put = async (body: any, msg: string): Promise<boolean> => {
    try {
      const r = await api('/api/auth/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify(body) });
      setHome(r.delivery || null); setWork(r.work || null);
      if (r.recipient) setRec(r.recipient);
      toast(msg);
      return true;
    } catch (e: any) {
      toast(e && e.data && e.data.error === 'bad_phone' ? 'رقم الهاتف غير صحيح. يرجى التحقق منه' : 'تعذّر الحفظ حاليًا. يرجى المحاولة لاحقًا');
      return false;
    }
  };

  const initial = String(user?.name || user?.email || '?').trim().charAt(0).toUpperCase();
  const hasDeleteReq = !!reqs.find((r) => r.kind === 'delete' && (r.status === 'open' || r.status === 'review'));
  const myReviews = (code: string) => rv.mine.filter((x: any) => x.order_code === code);
  const todoReviews = (code: string) => rv.todo.filter((x: any) => x.order_code === code);
  const dispute = (code: string) => reqs.find((r) => r.kind === 'dispute' && r.order_code === code);
  const liveDispute = (code: string) => { const d = dispute(code); return d && (d.status === 'open' || d.status === 'review'); };
  const closeForm = () => setFormFor('');
  const disputeDone = () => { setFormFor(''); loadReqs(); };
  const deleteDone = () => { setFormFor(''); loadReqs(); };

  return (
    <main className="wrap acct" style={{ maxWidth: '36rem', marginBlock: 'var(--sp-20)' }}>
      <section className="glass acct-head">
        {pic ? <img src={pic} alt="" width={64} height={64} referrerPolicy="no-referrer" /> : <span className="acct-av">{initial}</span>}
        <div style={{ flex: 1 }}>
          <h1>حسابي</h1>
          <div className="tag" style={{ direction: 'ltr', textAlign: 'start' }}>{user.email || user.name}</div>
        </div>
        <button type="button" className="btn ghost" style={{ padding: 'var(--sp-6) var(--sp-12)', fontSize: 'var(--fs-sm)', whiteSpace: 'nowrap', flex: 'none' }} onClick={() => signOutAll()}>تسجيل الخروج</button>
      </section>

      <Recipient rec={rec} onSave={(v) => put({ recipient: v }, 'تم حفظ بيانات المستلم')} />

      <h2 className="acct-h">عناويني</h2>
      <AddrCard title="عنوان البيت" data={home} onSave={(d) => put({ delivery: d }, 'تم حفظ عنوان البيت')} onDelete={() => { void put({ delete: 'home' }, 'تم حذف عنوان البيت'); }} />
      <AddrCard title="عنوان العمل" data={work} copyFrom={home && (home.addr || home.city) ? home : null} onSave={(d) => put({ work: d }, 'تم حفظ عنوان العمل')} onDelete={() => { void put({ delete: 'work' }, 'تم حذف عنوان العمل'); }} />

      <section className="glass acct-card">
        <h2>طلباتي</h2>
        {orders === null ? <p className="tag">جارٍ التحميل...</p> : null}
        {orders !== null && !orders.length ? <p className="tag">لا توجد طلبات بعد. <a href="/shop" style={{ color: 'var(--bur)' }}>تصفّحوا المنتجات</a></p> : null}
        {orders && orders.length ? (
          <div className="acct-orders">
            {orders.map((o: any) => (
              <div key={o.code} className="acct-ord">
                <a href={'/track?code=' + encodeURIComponent(o.code)}>
                  <b style={{ direction: 'ltr' }}>{o.code}</b>
                  <span className={'acct-chip st-' + (o.unpaid ? 'new' : o.status)}>{o.unpaid ? 'بانتظار الدفع' : (ST[o.status] || o.status)}</span>
                  <span>{money(o.total)}</span>
                </a>
                {o.status === 'canceled' && o.cancel ? (
                  <div className="tag acct-ord-x" style={{ color: 'var(--color-danger)' }}>
                    {o.cancel.by === 'customer' ? 'ألغيتم هذا الطلب' : 'ألغى فريق باندا كيدز هذا الطلب'}
                    {o.cancel.at ? ' | ' + cancelAt(o.cancel.at) : ''}{o.cancel.reason ? ' | السبب: ' + o.cancel.reason : ''}
                  </div>
                ) : null}
                {o.can_cancel ? <a className="linkbtn acct-ord-x" href={'/track?code=' + encodeURIComponent(o.code)}>إلغاء الطلب</a> : null}
                {myReviews(o.code).map((x: any, i: number) => (
                  <div key={i} className="tag acct-ord-x">{starsOf(x.rating)} {x.product_name}: {RV_ST[x.status] || x.status}{x.staff_reply ? ' | ردنا: ' + x.staff_reply : ''}</div>
                ))}
                {todoReviews(o.code).length ? (
                  <>
                    {formFor === 'r:' + o.code ? (
                      <div>
                        {todoReviews(o.code).map((it: any, i: number) => <ReviewItem key={i} order={o.code} it={it} onDone={loadRv} />)}
                        <button type="button" className="linkbtn acct-ord-x" onClick={() => setFormFor('')}>إغلاق</button>
                      </div>
                    ) : null}
                    {formFor !== 'r:' + o.code ? <button type="button" className="linkbtn acct-ord-x" onClick={() => setFormFor('r:' + o.code)}>قيّموا المنتجات</button> : null}
                  </>
                ) : null}
                {dispute(o.code) ? (
                  <div className="tag acct-ord-x">الشكوى: {RST[dispute(o.code).status] || dispute(o.code).status}{dispute(o.code).staff_reply ? ' | ردنا: ' + dispute(o.code).staff_reply : ''}</div>
                ) : null}
                {formFor === 'd:' + o.code ? <ReqForm kind="dispute" order={o.code} onDone={disputeDone} onCancel={closeForm} /> : null}
                {formFor !== 'd:' + o.code && !liveDispute(o.code) && (o.status === 'canceled' || !o.unpaid) ? (
                  <button type="button" className="linkbtn acct-ord-x" onClick={() => setFormFor('d:' + o.code)}>الإبلاغ عن مشكلة في هذا الطلب</button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <section className="acct-foot">
        {formFor === 'del' ? <div className="glass acct-card" style={{ width: '100%' }}><ReqForm kind="delete" onDone={deleteDone} onCancel={closeForm} /></div> : null}
        {formFor !== 'del' && hasDeleteReq ? <p className="tag">تم استلام طلب حذف الحساب وهو قيد المراجعة.</p> : null}
        {formFor !== 'del' && !hasDeleteReq ? <button className="linkbtn" onClick={() => setFormFor('del')}>طلب حذف الحساب</button> : null}
      </section>
    </main>
  );
}
