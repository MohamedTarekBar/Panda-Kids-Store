// Affiliate page, ported 1:1 from the live store's Aff.jsx.
import { useEffect, useState } from 'react';
import { api, money, store, toast } from '../lib/lm';
import { setHead } from '../lib/data';

const FLD: any = { width: '100%', padding: 'var(--sp-12) var(--sp-14)', borderRadius: 'var(--r-14)', border: 'var(--size-1) solid var(--line)', background: 'var(--card)', outline: 'none', marginTop: 'var(--sp-6)' };
const copy = (t: string) => { try { navigator.clipboard.writeText(t); toast('تم النسخ'); } catch { toast(t); } };
const STX: Record<string, string> = { pending: 'قيد المراجعة', active: 'مفعّل', paused: 'متوقف مؤقتًا', banned: 'موقوف' };

function AffDash({ token, onOut }: { token: string; onOut: () => void }) {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    api('/api/aff/me?token=' + encodeURIComponent(token)).then(setD).catch(() => setErr('تعذّر تحميل البيانات. يرجى التأكد من الرابط.'));
  }, [token]);

  if (err) return <div className="glass" style={{ padding: 'var(--sp-18)' }}>{err} <button className="btn ghost" onClick={onOut}>رجوع</button></div>;
  if (!d) return <div className="glass" style={{ padding: 'var(--sp-18)' }}>جارٍ التحميل...</div>;

  const link = location.origin + '/r/' + d.code;
  const stats: [string, any][] = [['الزيارات', d.clicks], ['الطلبات', d.orders], ['المُسلَّمة', d.delivered], ['نسبة العمولة', d.rate + '%'], ['معلّقة', money(d.pending)], ['معتمدة', money(d.approved)], ['مدفوعة', money(d.paid)]];

  return (
    <div className="glass" style={{ padding: 'var(--sp-18)' }}>
      <h3 style={{ marginTop: 0 }}>مرحبًا {d.name}</h3>
      <p className="tag">الحالة: <b>{STX[d.status] || d.status}</b>{d.status === 'pending' ? ' — يعمل الرابط والكود بعد تفعيل الحساب من الإدارة.' : ''}</p>
      <div style={{ margin: 'var(--sp-10) 0' }}>
        <div className="tag">الرابط الشخصي</div>
        <div style={{ direction: 'ltr', wordBreak: 'break-all', fontWeight: 700 }}>{link}</div>
        <button className="btn ghost" onClick={() => copy(link)}>نسخ الرابط</button>
      </div>
      <div style={{ margin: 'var(--sp-10) 0' }}>
        <div className="tag">الكود عند الدفع</div>
        <div style={{ direction: 'ltr', fontWeight: 700, fontSize: 'var(--fs-lg)' }}>{d.code}</div>
        <button className="btn ghost" onClick={() => copy(d.code)}>نسخ الكود</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--sp-8)', marginTop: 'var(--sp-12)' }}>
        {stats.map(([k, v]) => (
          <div className="glass" key={k} style={{ padding: 'var(--sp-10)', textAlign: 'center' }}><div className="tag">{k}</div><b>{v}</b></div>
        ))}
      </div>
      <p className="tag" style={{ marginTop: 'var(--sp-12)' }}>تُحتسب العمولة على قيمة المنتجات بعد الخصم (بدون الشحن)، وتُعتمد بعد تسليم الطلب وتحصيله. لا تظهر لكم أي بيانات عن العملاء.</p>
      <button className="btn ghost" onClick={onOut}>خروج</button>
    </div>
  );
}

export default function Aff() {
  const [token, setToken] = useState('');
  const [info, setInfo] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState<any>({ name: '', phone: '', wallet_type: 'vodafone_cash', wallet_number: '', channel: '', website: '' });

  useEffect(() => {
    setHead('كوني مسوّقة | Panda Kids Store');
    try {
      const q = new URLSearchParams(location.search).get('t');
      const t = q || store.get('aff_token', '');
      if (t) { setToken(t); store.set('aff_token', t); }
    } catch { /* ignore */ }
    api('/api/aff/apply').then(setInfo).catch(() => { /* defaults */ });
  }, []);

  const out = () => { store.set('aff_token', ''); setToken(''); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const r = await api('/api/aff/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) });
      store.set('aff_token', r.token);
      setToken(r.token);
    } catch (er: any) {
      const c = er.data && er.data.error;
      toast(c === 'exists' ? 'هذا الرقم مسجّل بالفعل.' : c === 'wallet_required' ? 'يرجى اختيار المحفظة وإدخال رقمها' : c === 'rate_limited' ? 'محاولات كثيرة. يرجى المحاولة لاحقًا.' : 'يرجى التأكد من الاسم ورقم الموبايل');
    }
    setBusy(false);
  };

  return (
    <main className="wrap" style={{ maxWidth: 'var(--size-640)' }}>
      <div className="glass page-body" style={{ padding: 'var(--sp-22)', marginTop: 'var(--sp-18)' }}>
        <h2 style={{ marginTop: 0 }}>كونوا مسوّقين مع باندا كيدز</h2>
        <p>شاركوا رابطكم أو كودكم مع الأصدقاء وجروبات الواتساب، واكسبوا عمولة على كل طلب يتم تسليمه وتحصيله.</p>
        <ul>
          <li>عمولة {info ? info.rate + '%' : '10%'} على قيمة المنتجات (بدون الشحن).</li>
          <li>تُعتمد العمولة بعد تسليم الطلب فقط، وتُلغى مع الإلغاء أو المرتجع.</li>
          <li>الحد الأدنى للسحب {info ? info.min_payout : 100} ج.م، ويُدفع يدويًا على فودافون كاش أو إنستاباي.</li>
          <li>لا يمكن استخدام الكود على الطلبات الشخصية.</li>
        </ul>
      </div>
      <div style={{ marginTop: 'var(--sp-14)' }}>
        {token ? <AffDash token={token} onOut={out} /> : (
          <form className="glass" style={{ padding: 'var(--sp-18)' }} onSubmit={submit}>
            <h3 style={{ marginTop: 0 }}>سجّلوا الآن</h3>
            <label>الاسم<input style={FLD} required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} /></label>
            <label style={{ display: 'block', marginTop: 'var(--sp-10)' }}>رقم الموبايل<input style={FLD} required inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={20} /></label>
            <label style={{ display: 'block', marginTop: 'var(--sp-10)' }}>المحفظة لاستلام العمولة
              <select style={FLD} value={f.wallet_type} onChange={(e) => setF({ ...f, wallet_type: e.target.value })}>
                <option value="vodafone_cash">فودافون كاش</option>
                <option value="instapay">إنستاباي</option>
              </select>
            </label>
            <label style={{ display: 'block', marginTop: 'var(--sp-10)' }}>رقم المحفظة<input style={FLD} required inputMode="tel" value={f.wallet_number} onChange={(e) => setF({ ...f, wallet_number: e.target.value })} maxLength={40} /></label>
            <label style={{ display: 'block', marginTop: 'var(--sp-10)' }}>أين ستشاركون؟ (اختياري)<input style={FLD} value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })} maxLength={120} placeholder="جروب واتساب، إنستجرام..." /></label>
            <input name="website" tabIndex={-1} autoComplete="off" style={{ position: 'absolute', opacity: 0, width: 0, height: 0, border: 0, padding: 0, pointerEvents: 'none' }} aria-hidden="true" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} />
            <button className="btn" style={{ marginTop: 'var(--sp-14)', width: '100%' }} disabled={busy}>{busy ? '...' : 'إرسال الطلب'}</button>
          </form>
        )}
      </div>
    </main>
  );
}
