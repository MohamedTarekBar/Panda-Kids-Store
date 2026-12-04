// Layout shell, ported 1:1 from the live store's src/components/Chrome.jsx + src/index.jsx.
// React Router owns navigation here (the Angular build intercepted same-origin links by hand).
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { api, cart, favs, getTheme, getToast, imgW, installErrorBeacon, MSNGR_WEB, openMessenger, toast, toggleTheme } from './lib/lm';
import { authCfg, authUser } from './lib/auth';
import { setSound, soundOn } from './lib/fx';
import { installSmooth } from './lib/smooth';
import { Icon, SubIco } from './lib/icons';
import { useLmVersion } from './lib/store';
import Home from './pages/Home';

const Shop = lazy(() => import('./pages/Shop'));
const Product = lazy(() => import('./pages/Product'));
const Cart = lazy(() => import('./pages/Cart'));
const Track = lazy(() => import('./pages/Track'));
const Login = lazy(() => import('./pages/Login'));
const Rest = lazy(() => import('./pages/Rest'));
const Aff = lazy(() => import('./pages/Aff'));
const Static = lazy(() => import('./pages/Static'));
const Seo = lazy(() => import('./pages/Seo'));

export const loadCats = async () => { try { const j = await api('/api/categories'); return Array.isArray(j.categories) ? j.categories : []; } catch { return []; } };
export const loadBrand = async () => {
  try {
    const s = await api('/api/settings');
    return {
      logo_light: s.logo_light || '', logo_dark: s.logo_dark || '', announcement: s.announcement || '',
      announcement_link: s.announcement_link || '', contact_address: s.contact_address || '',
      contact_phone: s.contact_phone || '', contact_email: s.contact_email || '',
    };
  } catch { return {} as any; }
};

const shopUrl = (c: string, s?: string) => '/shop?cat=' + encodeURIComponent(c) + (s ? '&sub=' + encodeURIComponent(s) : '');

function platform() {
  try {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua) || ((navigator as any).userAgentData && (navigator as any).userAgentData.platform === 'Android')) return 'android';
    if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Linux/.test(ua) && !/CrOS/.test(ua) && navigator.maxTouchPoints > 1) return 'android';
  } catch { /* ignore */ }
  return 'other';
}

export default function App() {
  useLmVersion();
  const { pathname, search, hash } = useLocation();
  const [cats, setCats] = useState<any[]>([]);
  const [brand, setBrand] = useState<any>({});
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [snd, setSnd] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [authAvail, setAuthAvail] = useState(false);
  const [appBanShow, setAppBanShow] = useState(false);
  const [appPlat, setAppPlat] = useState('other');

  const query = Object.fromEntries(new URLSearchParams(search).entries());
  const dark = getTheme() === 'dark';
  const cartCount = cart.count();
  const favCount = favs.all().length;
  const toastMsg = getToast();
  const phoneDigits = String(brand.contact_phone || '').replace(/[^\d+]/g, '');
  const appUrl = '/get/panda-app.apk';
  const path = pathname.replace(/\/+$/, '') || '/';

  useEffect(() => {
    installErrorBeacon();
    installSmooth();
    setSnd(soundOn());
    setAppPlat(platform());
    loadCats().then(setCats);
    loadBrand().then(setBrand);
    authCfg().then((c) => { setAuthAvail(!!c.login_available); setUser(authUser()); });
    try {
      if (platform() !== 'other' && !(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) && !localStorage.getItem('app_ban_x')) setAppBanShow(true);
    } catch { /* ignore */ }
    const loadPx = () => { const s = document.createElement('script'); s.src = '/assets/js/pixels.js'; s.defer = true; document.head.appendChild(s); };
    if (document.readyState === 'complete') loadPx(); else window.addEventListener('load', loadPx, { once: true });
  }, []);

  // Route changes: page-view pixels, scroll to top, hash target.
  useEffect(() => {
    document.documentElement.classList.add('lm-nav');
    try { if ((window as any).fbq) (window as any).fbq('track', 'PageView'); } catch { /* ignore */ }
    try { const t = (window as any).ttq; if (t && t.page) t.page(); } catch { /* ignore */ }
    setDrawerOpen(false);
    if (hash) {
      const el = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    }
    window.scrollTo(0, 0);
    requestAnimationFrame(() => window.scrollTo(0, 0));
  }, [pathname, search, hash]);

  const toggleSnd = () => { const n = !snd; setSound(n); setSnd(n); };
  const closeAppBan = () => { try { localStorage.setItem('app_ban_x', '1'); } catch { /* ignore */ } setAppBanShow(false); };

  return (
    <>
      {brand.announcement ? (
        <a className="announce-bar" href={brand.announcement_link || '#'} style={brand.announcement_link ? undefined : { pointerEvents: 'none' }}>{brand.announcement}</a>
      ) : null}

      {appBanShow ? (
        <div className="app-ban" role="region" aria-label="تحميل التطبيق">
          <div className="app-ban-txt">
            <b>{appPlat === 'ios' ? 'تطبيق iPhone قريبًا' : 'حمّلوا تطبيق Panda Kids Store'}</b>
            <span>{appPlat === 'ios' ? 'التطبيق متاح حاليًا لأجهزة Android فقط، وسنعلن عند توفره على iPhone.' : 'أسرع في التصفح، ويبقى متجركم في متناول يدكم دائمًا.'}</span>
          </div>
          {appPlat !== 'ios' ? <a className="app-ban-btn" href={appUrl} download={appUrl.split('/').pop()}>تحميل التطبيق</a> : null}
          <button className="app-ban-x" onClick={closeAppBan} aria-label="إغلاق">×</button>
        </div>
      ) : null}

      <header className="glass hdr">
        <Link className="brand" to="/" aria-label="Panda Kids Store">
          <img className="logo light-only" src={brand.logo_light ? imgW(brand.logo_light, 360) : '/assets/img/logo-flat.webp'} alt="Panda Kids Store" />
          <img className="logo dark-only" loading="lazy" src={brand.logo_dark ? imgW(brand.logo_dark, 360) : '/assets/img/logo-flat-dark.webp'} alt="Panda Kids Store" />
        </Link>
        <nav className="mainnav">
          <Link to="/" className={path === '/' ? 'on' : undefined}>الرئيسية</Link>
          {cats.map((c) => (
            <Link key={c.id ?? c.name} to={shopUrl(c.name)} className={path === '/shop' && query['cat'] === c.name && query['fav'] !== '1' ? 'on' : undefined}>{c.name}</Link>
          ))}
          <a href="/#contact">تواصلوا معنا</a>
        </nav>
        <div className="acts">
          <button className="icon-btn hd-pref" aria-label={snd ? 'إيقاف الأصوات' : 'تشغيل الأصوات'} aria-pressed={snd} onClick={toggleSnd}>
            <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" />
              {snd ? <path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11" /> : <path d="M16 9.5l4 5M20 9.5l-4 5" />}
            </svg>
          </button>
          <button className="icon-btn hd-pref" aria-label="الوضع الداكن" onClick={toggleTheme}><Icon name={dark ? 'sun' : 'moon'} /></button>
          <Link className={'icon-btn' + (path === '/shop' && query['fav'] === '1' ? ' on' : '')} to="/shop?fav=1" aria-label="المفضلة" aria-current={path === '/shop' && query['fav'] === '1' ? 'page' : undefined}>
            <Icon name="heart" />
            {favCount > 0 ? <span className="badge-n badge-fav">{favCount}</span> : null}
          </Link>
          {authAvail ? (
            <Link className={'icon-btn' + (path === '/login' ? ' on' : '')} to="/login" aria-label={user ? 'حسابي' : 'تسجيل الدخول'} title={user ? 'حسابي' : 'تسجيل الدخول'}>
              <Icon name="user" />
            </Link>
          ) : null}
          <Link className={'icon-btn' + (path === '/cart' ? ' on' : '')} to="/cart" aria-label="السلة" aria-current={path === '/cart' ? 'page' : undefined}>
            <Icon name="bag" />
            <span className="badge-n" style={{ display: cartCount ? 'flex' : 'none' }}>{cartCount}</span>
          </Link>
          <button className="icon-btn burger" aria-label="القائمة" onClick={() => setDrawerOpen(true)}><Icon name="menu" /></button>
        </div>
      </header>

      <Suspense fallback={<div className="loading">جارٍ التحميل...</div>}>
        <Routes>
          <Route path="/" element={<Home cats={cats} />} />
          <Route path="/shop" element={<Shop cats={cats} />} />
          <Route path="/product" element={<Product />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/checkout" element={<Cart />} />
          <Route path="/track" element={<Track />} />
          <Route path="/account" element={<Rest />} />
          <Route path="/login" element={<Login />} />
          <Route path="/aff" element={<Aff />} />
          <Route path="/faq" element={<Static page="faq" />} />
          <Route path="/terms" element={<Static page="terms" />} />
          <Route path="/privacy" element={<Static page="privacy" />} />
          <Route path="/returns" element={<Static page="returns" />} />
          <Route path="/shipping" element={<Static page="shipping" />} />
          <Route path="/contact" element={<Static page="contact" />} />
          <Route path="/size-guide" element={<Static page="size-guide" />} />
          <Route path="/about" element={<Seo kind="about" />} />
          <Route path="/toys-egypt" element={<Seo kind="toys" />} />
          <Route path="*" element={<Rest notFound />} />
        </Routes>
      </Suspense>

      <footer className="ftr">
        <div className="ft-grid">
          <section className="ft-card ft-about">
            <h4 aria-level={2}>Panda Kids Store</h4>
            <p>ألعاب ومستلزمات أطفال في مكان واحد، مع الدفع عند الاستلام.</p>
          </section>
          <section className="ft-card ft-contact" id="contact">
            <h4 aria-level={2}>تواصلوا معنا</h4>
            <div className="ft-rows">
              {brand.contact_address ? (
                <div className="ft-row"><span className="ft-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg></span><span className="ft-tx"><small>العنوان</small><span>{brand.contact_address}</span></span></div>
              ) : null}
              {brand.contact_phone ? (
                <div className="ft-row"><span className="ft-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" /></svg></span><span className="ft-tx"><small>الهاتف</small><span><a href={'tel:' + phoneDigits} className="ltr">{brand.contact_phone}</a></span></span></div>
              ) : null}
              {brand.contact_email ? (
                <div className="ft-row"><span className="ft-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7 8 6 8-6" /></svg></span><span className="ft-tx"><small>البريد الإلكتروني</small><span><a href={'mailto:' + brand.contact_email} className="ltr">{brand.contact_email}</a></span></span></div>
              ) : null}
            </div>
            <a className="ft-wa" href={MSNGR_WEB} target="_blank" rel="noopener" onClick={(e) => openMessenger(e.nativeEvent)}>
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.36 2 2 6.13 2 11.7c0 2.91 1.19 5.44 3.14 7.17.16.14.26.35.26.57l.05 1.78c.02.57.61.94 1.13.71l1.98-.87c.17-.08.36-.09.54-.03.88.24 1.83.37 2.9.37 5.64 0 10-4.13 10-9.7S17.64 2 12 2zm5.98 7.46l-2.94 4.67c-.47.74-1.47.93-2.17.4l-2.34-1.75a.6.6 0 0 0-.72 0l-3.16 2.4c-.42.32-.97-.18-.69-.63l2.94-4.67c.47-.74 1.47-.93 2.17-.4l2.34 1.75c.2.15.51.15.72 0l3.16-2.4c.42-.32.97.18.69.63z" /></svg>
              {' '}راسلونا عبر ماسنجر
            </a>
          </section>
          <nav className="ft-card ft-nav" aria-label="روابط مهمة">
            <h4 aria-level={2}>معلومات مفيدة</h4>
            <Link to="/track">تتبع الطلب</Link>
            <Link to="/shipping">الشحن والتوصيل</Link>
            <Link to="/returns">الاستبدال والاسترجاع</Link>
            <Link to="/size-guide">دليل اختيار المنتج</Link>
            <Link to="/faq">الأسئلة الشائعة</Link>
            <Link to="/about">عن باندا كيدز</Link>
            <Link to="/contact">تواصلوا معنا</Link>
            <Link to="/privacy">سياسة الخصوصية</Link>
            <Link to="/terms">الشروط والأحكام</Link>
            {appPlat === 'android' ? <a href={appUrl} download={appUrl.split('/').pop()} className="ft-app">حمّلوا التطبيق (Android)</a> : null}
            {appPlat === 'ios' ? <a href="/get/" className="ft-app">تطبيق Android متاح الآن، وقريبًا على iPhone</a> : null}
          </nav>
        </div>
        <small className="ft-copy">Panda Kids Store © 2026. جميع الحقوق محفوظة.</small>
      </footer>

      {path !== '/cart' && path !== '/cart/' ? (
        <nav className="glass tabbar" aria-label="التنقل">
          <Link to="/" className={path === '/' ? 'on' : undefined} aria-current={path === '/' ? 'page' : undefined}
            onClick={(e) => {
              if (path !== '/') return;
              e.preventDefault();
              if ((window.scrollY || 0) > 8) window.scrollTo({ top: 0, behavior: 'smooth' });
              else { window.dispatchEvent(new Event('pk:refresh')); toast('تم تحديث الصفحة'); }
            }}>
            <Icon name="home" /><em>الرئيسية</em>
          </Link>
          <Link to="/shop" className={path === '/shop' || path === '/product' ? 'on' : undefined} aria-current={path === '/shop' || path === '/product' ? 'page' : undefined}><Icon name="grid" /><em>الأقسام</em></Link>
          <Link to="/cart" className={path === '/cart' ? 'on' : undefined} aria-current={path === '/cart' ? 'page' : undefined}>
            <Icon name="bag" /><span className="badge-n" style={{ display: cartCount ? 'flex' : 'none' }}>{cartCount}</span><em>السلة</em>
          </Link>
          <Link to="/login" className={path === '/login' || path === '/track' ? 'on' : undefined} aria-current={path === '/login' || path === '/track' ? 'page' : undefined}><Icon name="user" /><em>حسابي</em></Link>
        </nav>
      ) : null}

      <div className={'drawer-ov' + (drawerOpen ? ' open' : '')} onClick={() => setDrawerOpen(false)} />
      <aside className={'drawer' + (drawerOpen ? ' open' : '')} aria-hidden={drawerOpen ? undefined : 'true'} {...(drawerOpen ? {} : { inert: '' as any })}>
        <Link to="/" onClick={() => setDrawerOpen(false)}>الرئيسية</Link>
        {cats.map((c) => (
          <div key={c.id ?? c.name} style={{ display: 'contents' }}>
            <Link to={shopUrl(c.name)} onClick={() => setDrawerOpen(false)}>{c.name}</Link>
            {(c.subs || []).map((s: any) => (
              <Link key={s.id ?? s.name} className="sub" to={shopUrl(c.name, s.name)} onClick={() => setDrawerOpen(false)}><SubIco icon={s.icon} />{s.name}</Link>
            ))}
          </div>
        ))}
        <a href="/#contact" onClick={() => setDrawerOpen(false)}>تواصلوا معنا</a>
        <div className="drawer-prefs">
          <button type="button" aria-pressed={snd} onClick={toggleSnd}>{snd ? 'الأصوات: تعمل' : 'الأصوات: متوقفة'}</button>
          <button type="button" onClick={toggleTheme}>{dark ? 'الوضع الفاتح' : 'الوضع الداكن'}</button>
        </div>
      </aside>

      <div className={'toast' + (toastMsg ? ' show' : '')}>{toastMsg}</div>
    </>
  );
}
