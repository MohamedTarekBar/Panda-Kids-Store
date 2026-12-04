// Track page: a guest's order link, or the signed-in customer's order list.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, money, store } from '../lib/lm';
import { setHead } from '../lib/data';
import { authHeader, authUser } from '../lib/auth';
import Order, { ST } from './track/Order';

const dateAr = (at: number) => new Date(at).toLocaleDateString('ar-EG');

export default function Track() {
  const [sp] = useSearchParams();
  const [user, setUser] = useState<any>(null);
  const [list, setList] = useState<any[] | null>(null);
  const [q, setQ] = useState<any>(null);
  const [mine, setMine] = useState<any[]>([]);

  useEffect(() => {
    setHead('تتبع الطلب | Panda Kids Store');
    const t = sp.get('t');
    const code = sp.get('code');
    if (t) setQ({ t, n: 0 });
    const u = authUser();
    setUser(u);
    setMine((store.get('panda_my_orders', []) || []).filter((o: any) => o.t));
    if (u) {
      api('/api/auth/orders', { headers: authHeader() }).then((r) => {
        const l = r.orders || [];
        setList(l);
        if (!t) {
          const m = code && l.find((x: any) => x.code === code);
          const pick = m || l[0];
          if (pick) setQ({ code: pick.code, n: 0 });
        }
      }).catch(() => setList([]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="wrap" style={{ maxWidth: 'var(--size-640)' }}>
      {user ? (
        <>
          <div className="glass" style={{ padding: 'var(--sp-20)', marginTop: 'var(--sp-18)' }}>
            <h2 style={{ fontSize: 'var(--fs-lg)', marginBottom: 'var(--sp-10)' }}>طلباتي</h2>
            {list === null ? <p className="tag">جارٍ التحميل...</p> : null}
            {list !== null && !list.length ? <p className="tag">لا توجد طلبات على حسابكم بعد. <a href="/shop" style={{ color: 'var(--bur)' }}>تصفّحوا المنتجات</a></p> : null}
            {(list || []).map((o: any) => (
              <button
                key={o.code}
                className={'wz-chip' + (q && q.code === o.code ? ' on' : '')}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--sp-6)', width: '100%' }}
                onClick={() => setQ({ code: o.code, n: (q ? q.n : 0) + 1 })}
              >
                <b style={{ direction: 'ltr' }}>{o.code}</b>
                <span className="tag">{(o.unpaid ? 'بانتظار الدفع' : (ST[o.status] || o.status)) + ' - ' + money(o.total)}</span>
              </button>
            ))}
          </div>
          {q ? <Order q={q} /> : null}
        </>
      ) : (
        <>
          {q ? <Order q={q} /> : null}
          {!q ? (
            <div className="glass" style={{ padding: 'var(--sp-22)', marginTop: 'var(--sp-18)' }}>
              <h2 style={{ fontSize: 'var(--fs-lg)', marginBottom: 'var(--sp-6)' }}>تتبع الطلب</h2>
              <p style={{ fontSize: 'var(--fs-sm)', color: 'var(--mute)', marginBottom: 'var(--sp-14)' }}>يتم تتبع كل طلب عبر رابط خاص يصلكم عند إتمام الطلب وفي رسالة التأكيد. افتحوا هذا الرابط لمشاهدة حالة طلبكم. لا حاجة لإدخال رقم الطلب أو الهاتف.</p>
              <a className="btn full" href="/login" style={{ justifyContent: 'center' }}>تسجيل الدخول لعرض كل طلباتكم</a>
            </div>
          ) : null}
          {mine.length && !q ? (
            <div className="glass" style={{ padding: 'var(--sp-20)', marginTop: 'var(--sp-14)' }}>
              <h3 style={{ fontSize: 'var(--fs-md)', marginBottom: 'var(--sp-10)' }}>طلباتكم من هذا الجهاز</h3>
              {mine.map((o: any, i: number) => (
                <button key={i} className="wz-chip" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--sp-6)', width: '100%' }} onClick={() => setQ({ t: o.t, n: 1 })}>
                  <b style={{ direction: 'ltr' }}>{o.code}</b>
                  <span className="tag">{dateAr(o.at) + ' - ' + money(o.total)}</span>
                </button>
              ))}
            </div>
          ) : null}
        </>
      )}
    </main>
  );
}
