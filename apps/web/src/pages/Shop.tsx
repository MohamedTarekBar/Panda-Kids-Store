// Shop page, ported 1:1 from the live store's src/pages/Shop.jsx.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { favs, track } from '../lib/lm';
import { cardProduct, getProducts, setHead } from '../lib/data';
import { loadCats } from '../App';
import ProductCard from '../components/ProductCard';
import { SubIco } from '../lib/icons';

const PAGE = 10;
const SORTS: [string, string][] = [['new', 'الأحدث'], ['best', 'الأكثر مبيعًا'], ['sale', 'خصومات'], ['price-asc', 'السعر: من الأقل إلى الأعلى'], ['price-desc', 'السعر: من الأعلى إلى الأقل']];
const shopUrl = (c: string, s?: string) => '/shop' + (c ? '?cat=' + encodeURIComponent(c) + (s ? '&sub=' + encodeURIComponent(s) : '') : '');

export default function Shop({ cats }: { cats: any[] }) {
  const [params, setParams] = useSearchParams();
  const cat = params.get('cat') || '';
  const sub = params.get('sub') || '';
  const fav = params.get('fav') === '1';

  const [sort, setSort] = useState('new');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [pmin, setPmin] = useState('');
  const [pmax, setPmax] = useState('');
  const [all, setAll] = useState<any[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(false);
  const scrollBack = useRef(0);

  const title = fav ? 'المفضلة' : (sub || cat || 'جميع المنتجات');

  useEffect(() => {
    track('page_view');
    loadCats();
    getProducts()
      .then((ps) => {
        setAll(ps.map((p: any) => ({ ...cardProduct(p), description: p.description })));
        setLoading(false);
        if (scrollBack.current) { const y = scrollBack.current; scrollBack.current = 0; requestAnimationFrame(() => window.scrollTo(0, y)); }
      })
      .catch(() => { setErr(true); setLoading(false); });
  }, []);

  // Restore the list position when coming back from a product page.
  useEffect(() => {
    setHead(title + ' | Panda Kids Store مصر', 'تسوقوا ' + title + ' من باندا كيدز: ألعاب ومستلزمات أطفال مع الدفع عند الاستلام.');
    try {
      const st = JSON.parse(sessionStorage.getItem('panda_shop_state') || 'null');
      if (st && st.cat === cat && st.sub === sub && st.fav === fav && st.sort === 'new' && !st.q) {
        setShown(Math.max(PAGE, Number(st.shown) || PAGE));
        scrollBack.current = Number(st.scroll) || 0;
      } else setShown(PAGE);
    } catch { setShown(PAGE); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cat, sub, fav]);

  const subs = useMemo(() => [...new Set((all || []).filter((p) => !cat || p.category === cat).map((p) => p.subcategory).filter(Boolean))], [all, cat]);

  const list = useMemo(() => {
    let l = (all || []).slice();
    if (fav) { const f = favs.all(); l = l.filter((p) => f.includes(p.id)); }
    if (cat) l = l.filter((p) => p.category === cat);
    if (sub) l = l.filter((p) => p.subcategory === sub);
    if (q) l = l.filter((p) => (p.name + ' ' + (p.description || '') + ' ' + (p.category || '') + ' ' + (p.subcategory || '')).includes(q));
    const lo = pmin === '' ? null : Number(pmin), hi = pmax === '' ? null : Number(pmax);
    if (lo != null && !Number.isNaN(lo)) l = l.filter((p) => p.price != null && p.price >= lo);
    if (hi != null && !Number.isNaN(hi)) l = l.filter((p) => p.price != null && p.price <= hi);
    const price = (p: any) => (p.price == null ? Number.POSITIVE_INFINITY : p.price);
    if (sort === 'sale') l = l.filter((p) => p.old_price && p.price != null && p.old_price > p.price);
    if (sort === 'best') l.sort((a, b) => (b.sold || 0) - (a.sold || 0));
    if (sort === 'price-asc') l.sort((a, b) => price(a) - price(b));
    if (sort === 'price-desc') l.sort((a, b) => price(b) - price(a));
    return l;
  }, [all, fav, cat, sub, q, pmin, pmax, sort]);

  const slice = list.slice(0, shown);
  const hasRange = pmin !== '' || pmax !== '';
  const loHi = (pmin !== '' && pmax !== '' && Number(pmin) > Number(pmax));
  const go = (url: string) => { const [path, qs] = url.split('?'); setParams(new URLSearchParams(qs || '')); };
  const act: { l: string; f: () => void }[] = [];
  if (cat) act.push({ l: cat, f: () => go('/shop') });
  if (sub) act.push({ l: sub, f: () => go(shopUrl(cat)) });
  if (q) act.push({ l: 'بحث: ' + q, f: () => { setQ(''); setShown(PAGE); } });
  if (pmin !== '' && !Number.isNaN(Number(pmin))) act.push({ l: 'من ' + pmin + ' ج.م', f: () => setPmin('') });
  if (pmax !== '' && !Number.isNaN(Number(pmax))) act.push({ l: 'إلى ' + pmax + ' ج.م', f: () => setPmax('') });
  if (sort === 'sale') act.push({ l: 'خصومات فقط', f: () => setSort('new') });

  const subIcon = (n: string) => { for (const c of cats) { const x = (c.subs || []).find((y: any) => y.name === n); if (x) return x.icon; } return ''; };
  const clearAll = () => { setQ(''); setPmin(''); setPmax(''); setSort('new'); setShown(PAGE); if (cat || sub || fav) go('/shop'); };
  const num = (v: string) => (v !== '' && Number(v) < 0 ? '' : v);

  return (
    <main className="wrap" style={{ minHeight: '90vh' }}>
      <div className="sec-t">
        <h2>{title}</h2>
        <div className="chips" style={{ margin: '0', display: fav || !cat || !subs.length ? 'none' : 'flex' }}>
          <a href={shopUrl(cat)} className={!sub ? 'on' : undefined}>الكل</a>
          {subs.map((s: any) => (
            <a key={s} href={shopUrl(cat, s)} className={sub === s ? 'on' : undefined}><SubIco icon={subIcon(s)} />{s}</a>
          ))}
        </div>
      </div>
      <div className="shoplay">
        <aside className="glass side" id="catTree">
          <h3>الأقسام</h3>
          <a className={'it' + (!fav && !cat && !sub ? ' on' : '')} href="/shop">الكل</a>
          {cats.map((c) => (
            <div key={c.id ?? c.name} style={{ display: 'contents' }}>
              <a className={'it' + (!fav && cat === c.name && !sub ? ' on' : '')} href={shopUrl(c.name)}>{c.name}</a>
              {(c.subs || []).map((s: any) => (
                <a key={s.id ?? s.name} className={'it sub' + (!fav && cat === c.name && sub === s.name ? ' on' : '')} href={shopUrl(c.name, s.name)}><SubIco icon={s.icon} />{s.name}</a>
              ))}
            </div>
          ))}
        </aside>
        <div style={{ flex: 1 }}>
          <input value={q} placeholder="ابحثوا عن منتج..." style={{ width: '100%', padding: 'var(--sp-12) var(--sp-14)', borderRadius: 'var(--r-14)', border: 'var(--size-1) solid var(--line)', background: 'var(--card)', outline: 'none', marginBottom: 'var(--sp-10)' }}
            onChange={(e) => { setQ(e.target.value.trim()); setShown(PAGE); }} />
          <div className="flt" role="group" aria-label="تصفية حسب السعر">
            <label>السعر من<input type="number" inputMode="numeric" min={0} placeholder="0" value={pmin} onChange={(e) => { setPmin(num(e.target.value)); setShown(PAGE); }} /></label>
            <label>إلى<input type="number" inputMode="numeric" min={0} placeholder="بلا حد" value={pmax} onChange={(e) => { setPmax(num(e.target.value)); setShown(PAGE); }} /></label>
            <span className="cur">ج.م</span>
          </div>
          {loHi ? <div className="si-err" role="alert" style={{ textAlign: 'start' }}>الحد الأدنى للسعر أكبر من الحد الأقصى. يرجى تعديل النطاق.</div> : null}
          {act.length ? (
            <div className="flt-on" aria-live="polite">
              <div className="flt-top"><b>الفلاتر المفعّلة</b><span className="flt-n">{loading ? '' : list.length + ' نتيجة'}</span><button type="button" className="flt-clear" onClick={clearAll}>مسح الكل</button></div>
              <div className="flt-chips">
                {act.map((a) => (
                  <button key={a.l} type="button" className="flt-chip" onClick={a.f} aria-label={'إزالة الفلتر: ' + a.l}>{a.l}<i aria-hidden="true">×</i></button>
                ))}
              </div>
            </div>
          ) : null}
          <div className="chips" style={{ marginTop: 0 }}>
            {SORTS.map((s) => (
              <button key={s[0]} className={sort === s[0] ? 'on' : undefined} onClick={() => { setSort(s[0]); setShown(PAGE); }}>{s[1]}</button>
            ))}
          </div>
          <div className="grid" onClick={(e) => {
            if ((e.target as HTMLElement).closest && (e.target as HTMLElement).closest('a[href*="/product"]')) {
              try { sessionStorage.setItem('panda_shop_state', JSON.stringify({ cat, sub, sort, q, fav, shown, scroll: window.scrollY })); } catch { /* ignore */ }
            }
          }}>
            {err && !all ? <div className="empty">تعذّر تحميل المنتجات حاليًا. يرجى المحاولة لاحقًا.</div> : null}
            {!err && loading ? <div className="loading">جارٍ تحميل المنتجات...</div> : null}
            {!loading && !err && !list.length ? (
              <div className="empty">
                {q ? <>لا توجد نتائج مطابقة للبحث عن «{q}». جرّبوا كلمة أخرى أو <a href="/shop" style={{ color: 'var(--bur)', fontWeight: 'var(--fw-semibold)' }}>تصفحوا جميع المنتجات</a>.</> : null}
                {!q && hasRange ? (loHi ? 'النطاق السعري غير صحيح: الحد الأدنى أكبر من الحد الأقصى.' : 'لا توجد منتجات ضمن هذا النطاق السعري. جرّبوا نطاقًا أوسع.') : null}
                {!q && !hasRange && sort === 'sale' ? 'لا توجد منتجات عليها خصم حاليًا.' : null}
                {!q && !hasRange && sort !== 'sale' && fav ? 'لا توجد منتجات في المفضلة بعد. اضغطوا على القلب في أي منتج لإضافته.' : null}
                {!q && !hasRange && sort !== 'sale' && !fav ? 'لا توجد منتجات في هذا القسم حاليًا.' : null}
              </div>
            ) : null}
            {slice.map((p, i) => <ProductCard key={p.id} p={p} eager={i < 2} />)}
            {list.length > slice.length ? (
              <div style={{ gridColumn: '1/-1', textAlign: 'center', margin: 'var(--sp-4) 0' }}>
                <button className="btn ghost" style={{ minWidth: 'var(--size-200)' }} onClick={() => setShown(shown + PAGE)}>عرض المزيد ({list.length - slice.length} منتج)</button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </main>
  );
}
