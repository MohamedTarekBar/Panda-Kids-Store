// Rest page (account redirect) and NotFound, ported 1:1 from the live store's Rest.jsx.
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { setHead } from '../lib/data';

export function Rest() {
  const nav = useNavigate();
  useEffect(() => { nav('/track', { replace: true }); }, [nav]);
  return <main className="wrap"><p>الطلب لا يتطلب حسابًا. يمكنكم متابعة الطلب من <a href="/track">هنا</a>.</p></main>;
}

export function NotFound() {
  useEffect(() => {
    setHead('الصفحة غير موجودة | Panda Kids Store');
    // The server already answers 404 + X-Robots-Tag; this covers in-app navigation to an unknown route.
    let m = document.head.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!m) { m = document.createElement('meta'); m.name = 'robots'; document.head.appendChild(m); }
    m.content = 'noindex, nofollow';
    return () => { document.head.querySelector('meta[name="robots"]')?.remove(); };
  }, []);
  return (
    <main className="wrap" style={{ maxWidth: 'var(--size-640)' }}>
      <div className="glass empty" style={{ marginTop: 'var(--sp-24)' }}>
        <h2 style={{ marginBottom: 'var(--sp-8)' }}>الصفحة غير موجودة</h2>
        <p style={{ color: 'var(--mute)', marginBottom: 'var(--sp-16)' }}>ربما تغيّر الرابط أو لم يعد المنتج متاحًا.</p>
        <a className="btn full" href="/" style={{ justifyContent: 'center', minHeight: 'var(--size-48)' }}>الصفحة الرئيسية</a>
        <a className="btn ghost full" href="/shop" style={{ justifyContent: 'center', minHeight: 'var(--size-44)', marginTop: 'var(--sp-8)' }}>تسوقوا جميع المنتجات</a>
      </div>
    </main>
  );
}

// The /account route redirects to /track; an unknown route shows the not-found panel.
export default function RestPage({ notFound = false }: { notFound?: boolean }) {
  return notFound ? <NotFound /> : <Rest />;
}
