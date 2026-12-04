// Admin console (React): staff sign-in and the section shell. Ported section by section from admin.js.
// The old console stays at /admin; this one is served at /admin2 until it covers every tab.
import { useEffect, useState } from 'react';
import { adm, admToken, clearAdm, ct, egp, login, setAdmRole, setAdmToken, ST } from './api';
import { Toaster } from './ui';
import Orders from './sections/Orders';
import Inventory from './sections/Inventory';
import Customers from './sections/Customers';
import Coupons from './sections/Coupons';
import Shipping from './sections/Shipping';
import Feedback from './sections/Feedback';
import Team from './sections/Team';
import './admin.css';

const SECTIONS: { key: string; label: string; ready?: boolean }[] = [
  { key: 'home', label: 'الرئيسية', ready: true },
  { key: 'products', label: 'المنتجات', ready: true },
  { key: 'orders', label: 'الطلبات', ready: true },
  { key: 'inventory', ready: true, label: 'المخزون' },
  { key: 'customers', ready: true, label: 'العملاء' },
  { key: 'coupons', ready: true, label: 'الكوبونات' },
  { key: 'shipping', ready: true, label: 'الشحن والمناطق' },
  { key: 'payments', label: 'الدفع' },
  { key: 'banners', label: 'البانرات' },
  { key: 'theme', label: 'الثيم والشعار' },
  { key: 'aff', label: 'المسوقون' },
  { key: 'expenses', label: 'المصروفات' },
  { key: 'requests', ready: true, label: 'الشكاوى والطلبات' },
  { key: 'reviews', ready: true, label: 'التقييمات' },
  { key: 'approvals', label: 'الموافقات' },
  { key: 'staff', ready: true, label: 'الفريق' },
  { key: 'vendors', label: 'الموردون' },
  { key: 'activity', ready: true, label: 'سجل النشاط' },
  { key: 'bulk', label: 'الاستيراد والتصدير' },
];

function Login({ onDone }: { onDone: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needCode, setNeedCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try {
      const r = await login(username.trim(), password, needCode ? code.trim() : undefined);
      if (r && r.totp_required && !r.token) { setNeedCode(true); setErr('أدخلوا رمز التحقق من التطبيق'); }
      else if (r && r.token) { setAdmToken(r.token); setAdmRole(r.role || ''); onDone(); }
      else setErr('تعذّر تسجيل الدخول');
    } catch (e2: any) {
      const c = e2 && e2.data && e2.data.error;
      setErr(c === 'totp_required' ? 'أدخلوا رمز التحقق من التطبيق' : c === 'wrong_code' ? 'الرمز غير صحيح' : c === 'too_many_attempts' ? 'محاولات كثيرة. حاولوا بعد ربع ساعة' : c === 'wrong credentials' ? 'اسم المستخدم أو كلمة المرور غير صحيحة' : 'تعذّر تسجيل الدخول');
      if (c === 'totp_required' || c === 'wrong_code') setNeedCode(true);
    }
    setBusy(false);
  };

  return (
    <div className="adm-login">
      <form className="adm-login-card" onSubmit={submit}>
        <h1>لوحة باندا كيدز</h1>
        <p className="adm-muted">دخول فريق العمل</p>
        <label>اسم المستخدم<input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required /></label>
        <label>كلمة المرور<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
        {needCode ? <label>رمز التحقق (6 أرقام)<input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" dir="ltr" autoComplete="one-time-code" /></label> : null}
        {err ? <div className="adm-err" role="alert">{err}</div> : null}
        <button type="submit" disabled={busy}>{busy ? 'جارٍ الدخول...' : 'دخول'}</button>
      </form>
    </div>
  );
}

function Home() {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => { adm('/api/admin/dashboard').then(setD).catch(() => setErr('تعذّر تحميل لوحة المتابعة')); }, []);
  if (err) return <div className="adm-card adm-err">{err}</div>;
  if (!d) return <div className="adm-card adm-muted">جارٍ التحميل...</div>;
  const cards: [string, any, string][] = [
    ['طلبات تحتاج تأكيد', d.need_confirm && d.need_confirm.n, 'orders'],
    ['طلبات جاهزة للشحن', d.to_ship && d.to_ship.n, 'orders'],
    ['بانتظار تحديد الشحن', d.shipping_pending && d.shipping_pending.n, 'orders'],
    ['سلات متروكة', d.leads && d.leads.n, 'leads'],
  ];
  const p = (d.periods && (d.periods.today || d.periods[0])) || {};
  return (
    <>
      <div className="adm-cards">
        {cards.map(([label, n, k]) => (
          <div className="adm-card adm-kpi" key={k}>
            <span>{label}</span>
            <b>{n ?? 0}</b>
          </div>
        ))}
      </div>
      <div className="adm-card">
        <h2>ملخص اليوم</h2>
        <div className="adm-rows">
          <div><span>الطلبات</span><b>{p.orders ?? 0}</b></div>
          <div><span>الإيراد</span><b>{egp(p.revenue ?? 0)}</b></div>
          <div><span>الزيارات</span><b>{p.views ?? 0}</b></div>
        </div>
      </div>
      {d.stock && d.stock.length ? (
        <div className="adm-card">
          <h2>مخزون منخفض</h2>
          <table className="adm-table">
            <thead><tr><th>المنتج</th><th>المتاح</th></tr></thead>
            <tbody>
              {d.stock.slice(0, 10).map((s: any, i: number) => (
                <tr key={i}><td>{s.name || s.code}</td><td dir="ltr">{s.stock ?? s.left ?? 0}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {d.need_confirm && d.need_confirm.orders && d.need_confirm.orders.length ? (
        <div className="adm-card">
          <h2>أحدث الطلبات المحتاجة تأكيد</h2>
          <table className="adm-table">
            <thead><tr><th>الطلب</th><th>العميل</th><th>المحافظة</th><th>الإجمالي</th><th>التاريخ</th></tr></thead>
            <tbody>
              {d.need_confirm.orders.slice(0, 8).map((o: any) => (
                <tr key={o.code}>
                  <td dir="ltr">{o.code}</td><td>{o.customer_name}</td><td>{o.governorate}</td>
                  <td dir="ltr">{egp(o.total)}</td><td dir="ltr">{ct(o.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}

function Products() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { adm('/api/admin/products').then((r) => setRows(r.products || [])).catch(() => setErr('تعذّر تحميل المنتجات')); }, []);
  if (err) return <div className="adm-card adm-err">{err}</div>;
  if (!rows) return <div className="adm-card adm-muted">جارٍ التحميل...</div>;
  const needle = q.trim().toLowerCase();
  const list = needle ? rows.filter((p) => [p.name, p.name_en, p.code, p.sku, p.category].filter(Boolean).some((v) => String(v).toLowerCase().includes(needle))) : rows;
  return (
    <div className="adm-card">
      <div className="adm-toolbar">
        <input placeholder="ابحث بالاسم أو الكود أو القسم" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="adm-muted">{list.length} منتج</span>
      </div>
      <table className="adm-table">
        <thead><tr><th>الكود</th><th>الاسم</th><th>الاسم بالإنجليزية</th><th>القسم</th><th>السعر</th><th>المتاح</th><th>الحالة</th></tr></thead>
        <tbody>
          {list.map((p) => (
            <tr key={p.id}>
              <td dir="ltr">{p.code || p.sku || p.id}</td>
              <td>{p.name}</td>
              <td dir="ltr" className={p.name_en ? '' : 'adm-muted'}>{p.name_en || '—'}</td>
              <td>{p.category}{p.subcategory ? ' / ' + p.subcategory : ''}</td>
              <td dir="ltr">{egp(p.price)}</td>
              <td dir="ltr">{p.stock == null ? '—' : p.stock}</td>
              <td>{p.active ? 'ظاهر' : 'مخفي'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AdminApp() {
  const [authed, setAuthed] = useState(!!admToken());
  const [tab, setTab] = useState(() => (location.hash || '').replace('#', '') || 'home');
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    if (location.hash.slice(1) !== tab) history.replaceState(null, '', '#' + tab);
  }, [tab]);

  if (!authed) return <><Login onDone={() => setAuthed(true)} /><Toaster /></>;

  const ready = SECTIONS.find((s) => s.key === tab)?.ready;
  return (
    <div className="adm">
      <aside className={'adm-side' + (menu ? ' open' : '')}>
        <div className="adm-brand">باندا كيدز<span>لوحة التحكم</span></div>
        <button className="adm-burger" aria-label="القائمة" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? '✕' : '☰'}</button>
        <nav>
          {SECTIONS.map((s) => (
            <button key={s.key} className={tab === s.key ? 'on' : ''} onClick={() => { setTab(s.key); setMenu(false); }}>
              {s.label}{s.ready ? null : <em className="adm-soon">قريبًا</em>}
            </button>
          ))}
        </nav>
        <button className="adm-out" onClick={() => { clearAdm(); setAuthed(false); }}>تسجيل الخروج</button>
      </aside>
      <main className="adm-main">
        <header className="adm-top">
          <h1>{SECTIONS.find((s) => s.key === tab)?.label || 'الرئيسية'}</h1>
          <a className="adm-old" href="/admin">اللوحة القديمة</a>
        </header>
        {tab === 'home' ? <Home />
          : tab === 'products' ? <Products />
          : tab === 'orders' ? <Orders />
          : tab === 'inventory' ? <Inventory />
          : tab === 'customers' ? <Customers />
          : tab === 'coupons' ? <Coupons />
          : tab === 'shipping' ? <Shipping />
          : tab === 'requests' ? <Feedback only="requests" />
          : tab === 'reviews' ? <Feedback only="reviews" />
          : tab === 'staff' ? <Team only="staff" />
          : tab === 'activity' ? <Team only="activity" />
          : ready ? null : (
          <div className="adm-card adm-muted">هذا القسم قيد النقل إلى الواجهة الجديدة. استخدموا اللوحة القديمة مؤقتًا.</div>
        )}
      </main>
      <Toaster />
    </div>
  );
}

export { ST };
