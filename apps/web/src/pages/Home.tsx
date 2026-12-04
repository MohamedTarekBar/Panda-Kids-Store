// Home page, ported 1:1 from the live store's src/pages/Home.jsx.
import { useEffect, useMemo, useRef, useState } from 'react';
import { affinity, api, favs, recent, stockOf, track } from '../lib/lm';
import { cardProduct, getProducts, setHead } from '../lib/data';
import { loadCats } from '../App';
import ProductCard from '../components/ProductCard';
import { Em } from '../lib/icons';

const TOYS = [
  { e: '1f9f8', bg: '#FFE29A', n: 'دبدوب' },
  { e: '1f388', bg: '#FFC9DE', n: 'بالون' },
  { e: '1f697', bg: '#BFE3FF', n: 'سيارة' },
  { e: '1fa80', bg: '#D9CCFF', n: 'يويو' },
  { e: '1f381', bg: '#FFD3B5', n: 'هدية' },
];
const GAME = false; // 1:1 with the live build, which ships the hero game disabled until the owner approves it

const EMO: Record<string, string> = { 'ألعاب': '🧸', 'بالونات وحفلات': '🎈', 'سباحة وبحر': '🏖️', 'إكسسوارات وجمال': '💄' };
const SUBEMO: [string, string][] = [['هيليم', '🎈'], ['بالون', '🎈'], ['شمع', '🎂'], ['زينة', '🎉'], ['سباح', '🛟'], ['مسدس', '🔫'], ['عرايس', '🪆'], ['مطبخ', '🍳'], ['سيار', '🚗'], ['موسيق', '🎵'], ['تعليم', '🧩'], ['كور', '⚽'], ['صلصال', '🎨'], ['شخصيات', '🦖'], ['فتلة', '🌀'], ['إكسسوار', '💄']];
const PAL = ['#FFE29A', '#A7E3A0', '#BFE3FF', '#FFC9DE', '#D9CCFF', '#FFD3B5'];
const emoOf = (n: string) => (SUBEMO.find(([k]) => n.includes(k)) || ['', '✨'])[1];

const TRUST: [string, string, string][] = [
  ['M3 7h11v9H3zM14 10h4l3 3v3h-7', 'الدفع عند الاستلام', 'ادفعوا عند وصول طلبكم'],
  ['M4 12a8 8 0 1 0 3-6.2M4 4v4h4', 'استبدال خلال 14 يومًا', 'وفق سياسة الاستبدال'],
  ['M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z', 'تأكيد هاتفي', 'نتصل بكم قبل الشحن'],
];
const STEPS: [string, string, string][] = [['🛍️', 'اختاروا', 'أضيفوا ما يعجبكم إلى السلة'], ['📝', 'اطلبوا', 'أدخلوا بياناتكم وعنوانكم'], ['📞', 'نؤكد', 'نتصل بكم لتأكيد الطلب'], ['🚚', 'استلموا وادفعوا', 'الدفع عند الاستلام']];
const FAQS: [string, string][] = [['كيف يتم الدفع؟', 'الدفع عند الاستلام.'], ['ما مصاريف الشحن؟', 'تُحدَّد حسب المحافظة، ونوضحها لكم قبل الشحن.'], ['كيف أستفسر عن منتج؟', 'تواصلوا معنا عبر الهاتف أو البريد الإلكتروني الموضحين أسفل الصفحة وسنرد عليكم.']];

const loadBanners = async () => {
  try {
    const d = await api('/api/banners');
    const now = new Date();
    return (d.banners || []).filter((b: any) => {
      const st = b.start_at ? new Date(b.start_at.replace(' ', 'T')) : null;
      const en = b.end_at ? new Date(b.end_at.replace(' ', 'T')) : null;
      return (!st || now >= st) && (!en || now <= en);
    });
  } catch { return []; }
};

const promoBg = ['#E6F7E3', '#FFF1CF', '#E3F1FF', '#FFE3EE'];
const linkStyle = { color: 'var(--bur)', fontWeight: 'var(--fw-semibold)' } as const;
const floats: [string, string][] = [['f1', '1f388'], ['f2', '1f9f8'], ['f3', '1f381'], ['f4', '2b50']];

export default function Home({ cats }: { cats: any[] }) {
  const [banners, setBanners] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(false);
  const [cur, setCur] = useState(0);
  const [toyIdx, setToyIdx] = useState(-1);
  const [hint, setHint] = useState(true);
  const x0 = useRef<number | null>(null);
  const timers = useRef<any>({});
  const slider = useRef<any>(null);

  const toy = toyIdx >= 0 ? TOYS[toyIdx] : null;

  useEffect(() => {
    setHead('Panda Kids Store | باندا كيدز ستور: ألعاب ومستلزمات أطفال في مصر', 'Panda Kids Store (باندا كيدز ستور): متجر مصري لألعاب ومستلزمات الأطفال، نوصل حاليًا إلى القاهرة والجيزة. الدفع عند الاستلام.');
    track('page_view');
    loadBanners().then(setBanners);
    getProducts().then((all) => { setProducts(all.map(cardProduct)); setLoading(false); }).catch(() => { setErr(true); setLoading(false); });
    return () => { clearInterval(slider.current); clearTimeout(timers.current.a); clearTimeout(timers.current.b); };
  }, []);

  useEffect(() => {
    clearInterval(slider.current);
    if (banners.length > 1) slider.current = setInterval(() => setCur((c) => (c + 1) % banners.length), 5000);
    return () => clearInterval(slider.current);
  }, [banners.length]);

  const bubbles = useMemo(() => {
    const s: any[] = [];
    for (const c of cats) for (const x of c.subs || []) s.push({ c: c.name, n: x.name });
    return s.slice(0, 7);
  }, [cats]);

  const hasAff = Object.keys(affinity.all()).length > 0;
  const freshList = useMemo(() => { const f = products.filter((p) => p.is_new_arrival).slice(0, 8); return f.length ? f : products.slice(0, 8); }, [products]);
  const seen = useMemo(() => new Set(freshList.map((p) => p.id)), [freshList]);
  const best = useMemo(() => products.filter((p) => (p.sold || 0) > 0 && !seen.has(p.id)).sort((a, b) => b.sold - a.sold).slice(0, 8), [products, seen]);
  const rec = useMemo(() => recent.list().map((id) => products.find((p) => p.id === id)).filter(Boolean).slice(0, 6), [products]);
  const favDeals = useMemo(() => favs.all().map((id) => products.find((p) => p.id === id)).filter((x: any) => x && x.old_price && x.price != null && x.old_price > x.price).slice(0, 4), [products]);
  const picks = useMemo(() => {
    const live = (p: any) => { const s = stockOf(p); return s === null || s > 0; };
    return products.filter((p) => live(p) && !seen.has(p.id)).slice().sort((a, b) => (affinity.score(b) - affinity.score(a)) || (b.sold || 0) - (a.sold || 0)).slice(0, 8);
  }, [products, seen]);
  const catRows = useMemo(() => {
    const skip = new Set([...seen, ...best.map((p: any) => p.id)]);
    return cats
      .map((c) => ({ title: c.name, link: '/shop?cat=' + encodeURIComponent(c.name), list: products.filter((p) => p.category === c.name && !skip.has(p.id)).slice(0, 8) }))
      .filter((r) => r.list.length);
  }, [cats, products, seen, best]);

  const go = (n: number) => { const len = banners.length; if (!len) return; setCur(((n + len) % len)); };
  const goToy = (next: number) => {
    clearTimeout(timers.current.a); clearTimeout(timers.current.b);
    timers.current.lock = Date.now() + 900;
    timers.current.a = setTimeout(() => setToyIdx(next), 260);
    if (next >= 0) timers.current.b = setTimeout(() => { timers.current.a = setTimeout(() => setToyIdx(-1), 260); }, 4200);
  };
  const tap = () => { setHint(false); goToy(toyIdx >= TOYS.length - 1 ? -1 : toyIdx + 1); };
  const enter = () => { if (toyIdx < 0 && !(timers.current.lock > Date.now()) && window.matchMedia && window.matchMedia('(hover:hover)').matches) { setHint(false); goToy(0); } };

  return (
    <main className="wrap">
      {/* Hero */}
      {banners.length ? (
        <section className="hsl" aria-label="عروض باندا كيدز">
          <div className="hsl-track" style={{ transform: 'translateX(' + cur * 100 + '%)' }}
            onTouchStart={(e) => { x0.current = e.touches[0].clientX; }}
            onTouchEnd={(e) => { if (x0.current == null) return; const dx = e.changedTouches[0].clientX - x0.current; if (Math.abs(dx) > 40) go(cur + (dx < 0 ? 1 : -1)); x0.current = null; }}>
            {banners.map((b, i) => (
              <a key={b.id ?? i} className={'hsl-slide' + (i === cur ? ' on' : '')} href={b.btn_link || '/shop'}>
                <picture>
                  {b.image_mobile ? <source media="(max-width:640px)" srcSet={b.image_mobile} /> : null}
                  <img src={b.image} alt={b.headline || 'باندا كيدز'} fetchPriority={i === 0 ? 'high' : undefined} loading={i === 0 ? undefined : 'lazy'} />
                </picture>
                {b.headline || b.sub || b.btn_text ? (
                  <span className="hsl-tx">
                    {b.headline ? <b>{b.headline}</b> : null}
                    {b.sub ? <i>{b.sub}</i> : null}
                    {b.btn_text ? <span className="hsl-btn">{b.btn_text}</span> : null}
                  </span>
                ) : null}
              </a>
            ))}
          </div>
          {banners.length > 1 ? <button className="hsl-arr hsl-prev" aria-label="السابق" onClick={() => go(cur - 1)}>›</button> : null}
          {banners.length > 1 ? <button className="hsl-arr hsl-next" aria-label="التالي" onClick={() => go(cur + 1)}>‹</button> : null}
          {banners.length > 1 ? (
            <div className="hsl-dots">
              {banners.map((b, i) => (
                <button key={b.id ?? i} className={'hsl-dot' + (i === cur ? ' on' : '')} aria-label={'شريحة ' + (i + 1)} onClick={(e) => { e.preventDefault(); go(i); }} />
              ))}
            </div>
          ) : null}
        </section>
      ) : (
        <section className="pk-hero">
          <div className="pk-hero-in">
            <div className="pk-hero-tx">
              <span className="pk-chip">باندا كيدز</span>
              <h1>ألعاب وهدايا <em>تُسعد</em> أطفالكم في مصر</h1>
              <p>متجر مصري لألعاب ومستلزمات الأطفال، نوصل حاليًا إلى القاهرة والجيزة. الدفع عند الاستلام.</p>
              <a className="btn pk-cta" href="/shop">تسوقوا الآن</a>
            </div>
            <div className="pk-art">
              <button type="button" className={'pk-core' + (toy ? ' is-toy' : '')} style={toy ? { background: toy.bg } : undefined} onClick={tap} onMouseEnter={enter}
                aria-label={GAME ? 'ابدؤوا لعبة أكملوا الصورة واربحوا خصم 20%' : (toy ? 'تحويل اللعبة إلى لعبة أخرى' : 'حوّلوا الباندا إلى لعبة')}>
                {toy
                  ? <img className="pk-toy" aria-hidden="true" alt="" width={96} height={96} src={'/assets/img/tw/' + toy.e + '.svg'} />
                  : <img src="/assets/img/icon-512.png" alt="" width={512} height={512} />}
              </button>
              {floats.map((x) => (
                <i key={x[0]} className={x[0]} aria-hidden="true"><img alt="" width={40} height={40} src={'/assets/img/tw/' + x[1] + '.svg'} /></i>
              ))}
              <small className={'pk-hint' + (hint ? '' : ' off')} aria-live="polite">{toy ? toy.n : 'اضغطوا على الباندا' + (GAME ? ' والعبوا' : '')}</small>
            </div>
          </div>
        </section>
      )}

      {/* Trust strip */}
      <section className="trust" aria-label="مزايا التسوق">
        {TRUST.map((it) => (
          <div className="trust-i" key={it[1]}>
            <span className="trust-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={it[0]} /></svg></span>
            <b>{it[1]}</b><small>{it[2]}</small>
          </div>
        ))}
      </section>

      {/* Bubbles */}
      {bubbles.length ? (
        <section className="pk-bub">
          <div className="sec-t"><h2>تسوقوا حسب القسم</h2></div>
          <div className="pk-bub-row">
            {bubbles.map((x, i) => (
              <a key={x.c + x.n} className="pk-b" href={'/shop?cat=' + encodeURIComponent(x.c) + '&sub=' + encodeURIComponent(x.n)}>
                <span className="pk-bc" style={{ background: PAL[i % PAL.length] }}><Em e={emoOf(x.n)} size={26} /></span>
                <small>{x.n}</small>
              </a>
            ))}
            <a className="pk-b" href="/shop"><span className="pk-bc" style={{ background: '#16301a', color: '#fff' }}>›››</span><small>جميع المنتجات</small></a>
          </div>
        </section>
      ) : null}

      {/* Promos */}
      {cats.length ? (
        <section className="pk-promos">
          {cats.map((c, i) => (
            <a key={c.id ?? c.name} className="pk-promo" style={{ background: promoBg[i % 4] }} href={'/shop?cat=' + encodeURIComponent(c.name)}>
              <span className="pk-pe" aria-hidden="true"><Em e={EMO[c.name] || '🎁'} size={32} /></span>
              <span className="pk-ptx"><b>{c.name}</b></span>
              <i className="pk-dot" aria-hidden="true" />
            </a>
          ))}
        </section>
      ) : null}

      <div id="featured">
        {err ? <div className="empty">تعذّر تحميل المنتجات حاليًا. يرجى المحاولة لاحقًا.</div> : null}
        {!err && loading ? <div className="loading">جارٍ تحميل المنتجات...</div> : null}
        {!err && !loading && !products.length ? <div className="empty">قريبًا: منتجات باندا كيدز الجديدة</div> : null}
        {!err && !loading && products.length > 0 ? (
          <>
            {hasAff && picks.length > 0 ? (
              <>
                <div className="sec-t"><h2>مختارات لكم</h2><span className="tag" style={{ color: 'var(--mute)' }}>بحسب ما تصفحتموه على هذا الجهاز</span></div>
                <div className="grid">{picks.map((p, i) => <ProductCard key={p.id} p={p} eager={i < 2} />)}</div>
              </>
            ) : null}
            {freshList.length ? (
              <>
                <div className="sec-t"><h2>وصل حديثًا</h2><a href="/shop" style={{ color: 'var(--bur)', fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-semibold)' }}>كل المنتجات</a></div>
                <div className="grid">{freshList.map((p, i) => <ProductCard key={p.id} p={p} eager={i < 2} />)}</div>
              </>
            ) : null}
            {best.length ? (
              <>
                <div className="sec-t"><h2>الأكثر مبيعًا</h2></div>
                <div className="grid">{best.map((p, i) => <ProductCard key={p.id} p={p} eager={i < 2} />)}</div>
              </>
            ) : null}
            {catRows.map((row) => (
              <div key={row.title} style={{ display: 'contents' }}>
                <div className="sec-t"><h2>{row.title}</h2><a href={row.link} style={{ color: 'var(--bur)', fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-semibold)' }}>كل المنتجات</a></div>
                <div className="grid">{row.list.map((p, i) => <ProductCard key={p.id} p={p} eager={i < 2} />)}</div>
              </div>
            ))}
            {rec.length ? (
              <>
                <div className="sec-t"><h2>شوهد مؤخرًا</h2></div>
                <div className="grid">{rec.map((p: any, i) => <ProductCard key={p.id} p={p} eager={i < 2} />)}</div>
              </>
            ) : null}
            {favDeals.length ? (
              <>
                <div className="sec-t"><h2>من مفضلتكم بسعر مخفّض</h2><span className="tag" style={{ color: 'var(--mute)' }}>خصم على منتج أضفتموه إلى المفضلة</span></div>
                <div className="grid">{favDeals.map((p: any, i) => <ProductCard key={p.id} p={p} eager={i < 2} />)}</div>
              </>
            ) : null}
          </>
        ) : null}
      </div>

      {/* Steps */}
      <section className="pk-steps">
        <div className="sec-t"><h2>الطلب بخطوات بسيطة</h2></div>
        <div className="pk-st-row">
          {STEPS.map((s, i) => (
            <div key={s[1]} className="pk-st" style={{ background: PAL[i] + '66' }}>
              <span><Em e={s[0]} size={34} /></span><b>{s[1]}</b><small>{s[2]}</small>
            </div>
          ))}
        </div>
      </section>

      {/* Faq */}
      <section className="pk-faq">
        <div className="sec-t"><h2>الأسئلة الشائعة</h2></div>
        {FAQS.map((q) => (
          <details key={q[0]}><summary>{q[0]}</summary><p>{q[1]}</p></details>
        ))}
      </section>

      <div className="glass note">
        <span>الدفع عند الاستلام، وتُوضَّح مصاريف الشحن قبل الشحن. للاستفسار تواصلوا معنا من خلال بيانات التواصل أسفل الصفحة.</span>
        <span className="who"><img loading="lazy" src="/assets/img/logo-badge-sm.webp" alt="" />باندا كيدز | أطفال</span>
      </div>

      <section className="wrap" style={{ margin: 'var(--sp-18) 0' }}>
        <h2>تسوقوا ألعاب الأطفال في مصر</h2>
        <p style={{ color: 'var(--mute)', fontSize: 'var(--fs-sm)' }}>باندا كيدز متجر مصري لألعاب ومستلزمات الأطفال، نوصل حاليًا إلى القاهرة والجيزة. <a href="/about" style={linkStyle}>تعرفوا علينا</a></p>
        <ul style={{ lineHeight: 2, paddingInlineStart: 'var(--sp-18)' }}>
          <li><a href="/toys-egypt" style={linkStyle}>ألعاب أطفال في مصر</a></li>
          <li><a href="/shop" style={linkStyle}>كل المنتجات</a></li>
          <li><a href="/shipping" style={linkStyle}>الشحن والتوصيل</a></li>
          <li><a href="/returns" style={linkStyle}>الاستبدال والاسترجاع</a></li>
        </ul>
      </section>
    </main>
  );
}
