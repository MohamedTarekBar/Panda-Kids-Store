// Product page, ported 1:1 from the live store's Product.jsx.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { affinity, api, cart, deliveryInfo, deliveryWindow, favs, imgW, knownGov, money, MSNGR_WEB, openMessenger, parseJson, recent, stockOf, toast, track } from '../lib/lm';
import { getProducts, setHead } from '../lib/data';
import { PRODUCT_SEO } from '../lib/seo';
import { Icon } from '../lib/icons';
import { play } from '../lib/fx';
import { useLmVersion } from '../lib/store';
import ProductCard, { Price } from '../components/ProductCard';

const SPEC_LABELS: Record<string, string> = {
  brand: 'العلامة التجارية', gender: 'الفئة', collection: 'المجموعة', material: 'الخامة', fabric_type: 'نوع القماش', gsm: 'وزن القماش (جم/م²)',
  fit_type: 'القصّة', style: 'الطراز', sleeve_type: 'نوع الكم', neckline: 'فتحة الرقبة', length: 'الطول', pattern: 'النقشة',
  season: 'الموسم', occasion: 'المناسبة', closure_type: 'نوع القفل', stretchability: 'المطاطية', transparency: 'الشفافية',
  care_instructions: 'تعليمات العناية', origin: 'بلد الصنع', weight: 'الوزن', sku: 'SKU',
};
const DEAD: any = { opacity: 0.4, textDecoration: 'line-through' };
const TAG_ST: any = { color: 'var(--bur)', border: 'var(--size-1) solid var(--bur)', borderRadius: 'var(--r-20)', padding: 'var(--sp-2) var(--sp-10)' };
const arrow = (side: string): any => ({ position: 'absolute', top: '50%', [side]: 8, transform: 'translateY(-50%)', width: 'var(--size-34)', height: 'var(--size-34)', borderRadius: '50%', border: 'none', background: 'var(--color-rgba-255-255-255-p88)', color: 'var(--bur)', fontSize: 'var(--fs-lg)', lineHeight: 'var(--lh-1)', cursor: 'pointer', boxShadow: 'var(--shadow-18)' });
const stars = (n: number) => '★'.repeat(Math.round(n));

function Acc({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className={'acc' + (open ? ' open' : '')} onClick={() => setOpen(!open)}>
        <span>{title}</span>
        <span className="chev"><svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg></span>
      </div>
      <div className="body" style={{ display: open ? 'block' : 'none', padding: '8px 4px 12px', fontSize: 13 }}>{children}</div>
    </>
  );
}

function Reviews({ pid }: { pid: number }) {
  const [d, setD] = useState<any>(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/reviews?product_id=' + pid).then((r) => r.json()).then((x) => { if (alive) setD(x); }).catch(() => { /* none */ });
    return () => { alive = false; };
  }, [pid]);
  if (!d || !d.count) return null;
  return (
    <section className="pdp-rev" aria-label="تقييمات العملاء">
      <div className="sec-t">
        <h2>تقييمات العملاء</h2>
        <span className="tag"><span className="rv-on">{stars(d.avg)}</span> {d.avg} من 5 · {d.count} تقييم</span>
      </div>
      {(d.reviews || []).map((r: any, i: number) => (
        <div key={i} className="glass rv-item">
          <div><b>{r.name}</b> <span className="rv-on" aria-label={r.rating + ' من 5'}>{stars(r.rating)}</span></div>
          {r.body ? <p>{r.body}</p> : null}
          {r.reply ? <p className="tag">رد باندا كيدز: {r.reply}</p> : null}
        </div>
      ))}
    </section>
  );
}

function Delivery({ p }: { p: any }) {
  const [d, setD] = useState<any>(null);
  useEffect(() => { deliveryInfo().then((x) => setD(x)).catch(() => { /* ignore */ }); }, []);
  const gov = knownGov();
  const fee = d && gov ? d.fees[gov] : null;
  const freeNote = !!(d && d.freeOver > 0 && fee != null && (Number(p.price) || 0) >= d.freeOver);
  if (!d) return <div className="glass" style={{ padding: 'var(--sp-12) var(--sp-14)', marginTop: 'var(--sp-14)', fontSize: 'var(--fs-sm)', lineHeight: 'var(--lh-2)' }} id="pdpDel" />;
  const w = deliveryWindow(d.min, d.max);
  return (
    <div className="glass" id="pdpDel" style={{ padding: 'var(--sp-12) var(--sp-14)', marginTop: 'var(--sp-14)', fontSize: 'var(--fs-sm)', lineHeight: 'var(--lh-2)' }}>
      {d.min > 0 ? <div><b>موعد التوصيل المتوقع: من {w.from} إلى {w.to}</b> <span style={{ color: 'var(--mute)', fontSize: 'var(--fs-xs)' }}>(أيام عمل)</span></div> : null}
      <div>
        الشحن:{' '}
        {gov ? (fee != null ? <>{freeNote ? <b>مجاني</b> : <b>{money(fee)}</b>} إلى {gov}</> : 'يُحدَّد عند تأكيد الطلب') : <span style={{ color: 'var(--mute)' }}>يُحدَّد بعد اختيار المحافظة في صفحة الطلب</span>}
        {d.freeOver > 0 && !freeNote ? <span style={{ color: 'var(--mute)', fontSize: 'var(--fs-xs)' }}> | شحن مجاني عند الطلب بقيمة تتجاوز {money(d.freeOver)}</span> : null}
      </div>
      <div>الدفع عند الاستلام متاح</div>
      <div>الاستبدال متاح خلال ١٤ يومًا | <a href="/returns" style={{ color: 'var(--bur)', fontWeight: 'var(--fw-semibold)' }}>سياسة الاستبدال والاسترجاع</a></div>
    </div>
  );
}

export default function Product() {
  useLmVersion();
  const [sp] = useSearchParams();
  const id = Number(sp.get('id'));
  const [all, setAll] = useState<any[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [selColor, setSelColor] = useState('');
  const [sizeSel, setSizeSel] = useState('');
  const [curImg, setCurImg] = useState('');
  const [qty, setQty] = useState(1);
  const [zoom, setZoom] = useState('');
  const [barOff, setBarOff] = useState(false);
  const sw = useRef({ x: 0, y: 0, swiped: false });
  const adding = useRef(false);
  const secRef = useRef<HTMLDivElement | null>(null);
  const lastPid = useRef(0);

  const p: any = useMemo(() => (all ? all.find((x) => x.id === id) || null : null), [all, id]);

  const variants: any[] = (Array.isArray(p?.variants) ? p.variants : []).filter((v: any) => v && v.color && v.size);
  const hasV = variants.length > 0;
  const sizes: string[] = Array.isArray(p?.sizes) ? p.sizes : [];
  const colorImgs: any = parseJson(p?.color_images, {});
  const baseImgs: string[] = (() => { const a = parseJson(p?.images, []); return a.length ? a : (p?.image_url ? [p.image_url] : []); })();
  const colors: string[] = [...new Set(variants.map((v: any) => v.color))] as string[];
  const colorStock: Record<string, number> = (() => { const s: Record<string, number> = {}; for (const v of variants) s[v.color] = (s[v.color] || 0) + (Number(v.stock) || 0); return s; })();
  const oos = hasV ? variants.every((v: any) => Number(v.stock) <= 0) : (p?.stock !== null && p?.stock !== undefined && Number(p?.stock) <= 0);
  const sizeList: string[] = hasV ? [...new Set(variants.filter((v: any) => v.color === selColor).map((v: any) => v.size))] as string[] : sizes;
  const vOf = (s: string) => variants.find((x: any) => x.color === selColor && x.size === s);
  const firstLive = sizeList.find((s) => { const v = vOf(s); return v && Number(v.stock) > 0; });
  const size = hasV ? (sizeList.includes(sizeSel) ? sizeSel : (firstLive || sizeList[0] || '')) : sizeSel;
  const selV = hasV ? (vOf(size) || null) : null;
  const flat: { u: string; c: string | null }[] = (() => {
    const out: { u: string; c: string | null }[] = [], seen = new Set<string>();
    const push = (u: string, c: string | null) => { if (u && !seen.has(u)) { seen.add(u); out.push({ u, c }); } };
    if (hasV) colors.forEach((c) => (colorImgs[c] || []).forEach((u: string) => push(u, c)));
    baseImgs.forEach((u) => push(u, null));
    return out;
  })();
  const cur = (curImg && flat.some((g) => g.u === curImg)) ? curImg : ((selV && selV.image_url) || (flat[0] || { u: '' }).u || p?.image_url || '');
  const price = (selV && selV.price_override != null) ? selV.price_override : p?.price;
  const isDead = hasV ? (!selV || Number(selV.stock) <= 0) : oos;
  const maxQ = hasV ? Math.max(1, Math.min(20, Number(selV ? selV.stock : 0))) : (p?.stock != null ? Math.max(1, Math.min(20, Number(p.stock))) : 20);
  const q = Math.min(qty, maxQ);
  const on = !!(p && favs.has(p.id));
  const specs = Object.keys(SPEC_LABELS).filter((k) => p?.[k] !== null && p?.[k] !== undefined && String(p?.[k]).trim() !== '' && String(p?.[k]) !== '0');
  const guide: any[] = parseJson(p?.size_guide, []);
  const gcols: string[][] = (Array.isArray(guide) && guide.length)
    ? ([['size', 'المقاس'], ['chest', 'الصدر'], ['waist', 'الوسط'], ['hip', 'الأرداف'], ['body_length', 'الطول'], ['shoulder', 'الكتف'], ['sleeve_length', 'الكم'], ['inseam', 'الانسام']] as string[][]).filter(([k]) => guide.some((r: any) => r[k] != null && r[k] !== ''))
    : [];
  const seoCopy = PRODUCT_SEO[id];
  const stockQty = hasV ? (selV && selV.stock != null ? Number(selV.stock) : null) : (p?.stock != null ? Number(p.stock) : null);
  const rel = (() => {
    if (!all || !p) return [];
    const liveR = (x: any) => { const s = stockOf(x); return s === null || s > 0; };
    const rankR = (x: any) => (x.subcategory && x.subcategory === p.subcategory ? 2 : 0) + (x.category === p.category ? 1 : 0);
    const bandR = (x: any) => (p.price != null && x.price != null ? Math.abs(x.price - p.price) : 1e9);
    return all.filter((x) => x.id !== p.id && liveR(x)).sort((a, b) => rankR(b) - rankR(a) || bandR(a) - bandR(b)).slice(0, 4);
  })();
  const descExtra = (() => {
    if (!p) return null;
    const sd = String(p.short_description || '').trim(), d = String(p.description || '').trim();
    const show = (d && !(sd && (d === sd || d.startsWith(sd)))) || (p.description && d.startsWith(sd) && d.length > sd.length);
    if (!show) return null;
    return sd && d.startsWith(sd) ? (d.slice(sd.length).replace(/^[\s.:،\-–]+/, '') || d) : d;
  })();

  const hexOf = (c: string) => (variants.find((v: any) => v.color === c) || {}).color_hex;
  const dotSt = (c: string): any => ({ display: 'inline-block', width: 12, height: 12, borderRadius: '50%', background: hexOf(c), border: '1px solid var(--line)', verticalAlign: '-1px', marginLeft: 5 });
  const thumbSt = (u: string): any => ({ width: 64, height: 64, objectFit: 'cover', borderRadius: 12, cursor: 'pointer', border: '2px solid ' + (u === cur ? 'var(--bur)' : 'transparent') });
  const sizeDead = (s: string) => { const v = vOf(s); return !v || Number(v.stock) <= 0; };
  const barSizeDead = (s: string) => { const v = vOf(s); return hasV && (!v || Number(v.stock) <= 0); };

  const pickImg = (u: string) => {
    setCurImg(u);
    if (hasV) { const hit = flat.find((g) => g.u === u); if (hit && hit.c && hit.c !== selColor) { setSelColor(hit.c); setSizeSel(''); } }
  };
  const navImg = (dir: number) => { if (flat.length < 2) return; const i = Math.max(0, flat.findIndex((g) => g.u === cur)); pickImg(flat[(i + dir + flat.length) % flat.length].u); };
  const pickColor = (c: string) => { if (colorStock[c] <= 0) return; setSelColor(c); setSizeSel(''); setCurImg((colorImgs[c] || [])[0] || ''); };
  const pickSize = (s: string) => { const v = vOf(s); if (hasV && (!v || Number(v.stock) <= 0)) return; setSizeSel(s); };
  const touchEnd = (e: React.TouchEvent) => {
    const dx = e.changedTouches[0].clientX - sw.current.x, dy = e.changedTouches[0].clientY - sw.current.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) { sw.current.swiped = true; navImg(dx < 0 ? 1 : -1); }
  };
  const imgClick = () => { if (sw.current.swiped) { sw.current.swiped = false; return; } setZoom(cur); };

  const add0 = async () => {
    const availStock = selV && selV.stock != null ? Number(selV.stock) : stockOf(p);
    const avail = availStock == null ? 20 : Math.max(0, Number(availStock) || 0);
    if (avail <= 0) { toast('لا يوجد مخزون متاح حاليًا'); return; }
    if ((Array.isArray(p.tags) ? p.tags : []).includes('card-only')) {
      try { const st = await api('/api/settings'); if (!st.xpay) { toast('هذا المنتج متاح بالدفع الإلكتروني فقط، والدفع الإلكتروني غير متاح حاليًا. يرجى المحاولة لاحقًا'); return; } } catch { /* let the server decide */ }
    }
    const v = selV ? { id: selV.id, color: selV.color, sku: selV.sku, price, image_url: selV.image_url || cur || (colorImgs[selColor] || baseImgs)[0] || p.image_url } : null;
    const r = cart.add({ ...p, stock: avail }, size, q, v);
    if (r.added) {
      track('add_to_cart', String(p.id), 'AddToCart', { content_ids: [String(p.id)], content_name: p.name, value: (Number(price) || 0) * r.added, currency: 'EGP' });
      play('add');
      toast(r.added < r.requested ? `أُضيف ${r.added} فقط؛ المتاح ${r.max} فقط` : 'تمت الإضافة إلى السلة');
    } else toast(`المتاح ${r.max} فقط وكلها في سلتكم`);
  };
  const add = async () => {
    if (isDead || adding.current) return;
    adding.current = true;
    try { await add0(); } finally { adding.current = false; }
  };
  const share = async () => {
    const text = `${p.name}${p.code ? ' (الرمز ' + p.code + ')' : ''} من باندا كيدز`;
    track('share_product', String(p.id));
    if ((navigator as any).share) {
      try { await (navigator as any).share({ title: p.name, text, url: location.href }); return; } catch (e: any) { if (e && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text + ' ' + location.href); toast('تم نسخ الرابط'); } catch { toast(text); }
  };

  // Load the catalogue once, then track scroll for the sticky bar.
  useEffect(() => {
    let alive = true;
    getProducts().then((list) => { if (alive) { setAll(list); setLoading(false); } }).catch(() => { if (alive) setLoading(false); });
    const onScroll = () => { const el = secRef.current; if (!el) return; setBarOff(el.getBoundingClientRect().top < window.innerHeight * 0.6); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      alive = false;
      document.body.classList.remove('has-pdp-bar');
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  // Per-product setup: head, scroll, recents, analytics and the initial colour/size.
  useEffect(() => {
    if (!p) { if (!loading) document.body.classList.remove('has-pdp-bar'); return; }
    if (p.id === lastPid.current) return;
    lastPid.current = p.id;
    setHead(p.name + ' | Panda Kids Store مصر', String(p.short_description || p.description || (p.name + ' من متجر باندا كيدز في مصر. الدفع عند الاستلام.')).slice(0, 180));
    window.scrollTo(0, 0);
    requestAnimationFrame(() => window.scrollTo(0, 0));
    recent.add(p.id);
    affinity.bump(p.category, p.subcategory);
    track('product_view', p.id + ' ' + p.name, 'ViewContent', { content_ids: [String(p.id)], content_name: p.name, content_type: 'product', value: Number(p.price) || 0, currency: 'EGP' });
    document.body.classList.add('has-pdp-bar');
    const cs = colors;
    setSelColor(hasV ? (cs.find((c) => colorStock[c] > 0) || cs[0]) : '');
    setSizeSel(sizes[0] || '');
    setCurImg('');
    setQty(1);
    const el = secRef.current;
    setBarOff(!!el && el.getBoundingClientRect().top < window.innerHeight * 0.6);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p, loading]);

  return (
    <main className="wrap" id="pdpMain" style={{ minHeight: loading || !all ? '100vh' : undefined }}>
      {loading || !all ? <div className="loading">جارٍ تحميل المنتج...</div> : null}
      {!loading && all && !p ? <div className="empty">هذا المنتج غير موجود. <a href="/shop" style={{ color: 'var(--bur)' }}>العودة إلى المتجر</a></div> : null}

      {!loading && all && p ? (
        <>
          <div className="pdp">
            <div className="ph-wrap">
              <div
                className="slot" id="pdpImg" style={{ position: 'relative', cursor: 'zoom-in' }}
                onTouchStart={(e) => { sw.current.x = e.touches[0].clientX; sw.current.y = e.touches[0].clientY; sw.current.swiped = false; }}
                onTouchEnd={touchEnd}
                onClick={imgClick}
              >
                {cur ? <img src={imgW(cur, 720)} alt={p.name + ' من باندا كيدز مصر'} fetchPriority="high" decoding="async" /> : 'صورة المنتج'}
                {flat.length > 1 ? (
                  <>
                    <button type="button" aria-label="الصورة السابقة" style={arrow('right')} onClick={(e) => { e.stopPropagation(); navImg(-1); }}>›</button>
                    <button type="button" aria-label="الصورة التالية" style={arrow('left')} onClick={(e) => { e.stopPropagation(); navImg(1); }}>‹</button>
                  </>
                ) : null}
              </div>
              {flat.length > 1 ? (
                <div style={{ display: 'flex', gap: 'var(--sp-8)', marginTop: 'var(--sp-8)', flexWrap: 'wrap' }}>
                  {flat.map((g, i) => (
                    <img key={i} alt={p.name + ' - صورة إضافية'} width={64} height={64} loading="lazy" src={imgW(g.u, 360)} onClick={() => pickImg(g.u)} style={thumbSt(g.u)} />
                  ))}
                </div>
              ) : null}
            </div>

            <div className="info">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--sp-10)' }}>
                <h1>{p.name}</h1>
                <button className={'icon-btn fav' + (on ? ' on' : '')} aria-label="مفضلة" onClick={() => favs.toggle(p.id)}><Icon name={on ? 'heartFill' : 'heart'} /></button>
              </div>
              <div className="ct" style={{ color: 'var(--mute)', fontSize: 'var(--fs-sm)' }}>
                {p.category || ''}{p.subcategory ? ' / ' + p.subcategory : ''}
                {p.code ? <> · رمز المنتج: <b style={{ color: 'var(--bur)' }}>{p.code}</b></> : null}
              </div>
              {p.is_new_arrival || p.is_best_seller || p.is_featured ? (
                <div style={{ display: 'flex', gap: 'var(--sp-6)', flexWrap: 'wrap', marginTop: 'var(--sp-6)' }}>
                  {p.is_new_arrival ? <span className="tag" style={TAG_ST}>وصل حديثًا</span> : null}
                  {p.is_best_seller ? <span className="tag" style={TAG_ST}>الأكثر مبيعًا</span> : null}
                  {p.is_featured ? <span className="tag" style={TAG_ST}>مميز</span> : null}
                </div>
              ) : null}
              {p.short_description ? <p style={{ fontSize: 'var(--fs-sm)', marginTop: 'var(--sp-6)' }}>{p.short_description}</p> : null}
              <div className="pr" id="pdpPrice" style={{ margin: 'var(--sp-8) 0 var(--sp-4)' }}><Price price={price} old={p.old_price} /></div>

              <div ref={secRef}>
                {hasV ? (
                  <>
                    <b style={{ fontSize: 'var(--fs-sm)' }}>اللون</b>
                    <div className="sz" id="clBox">
                      {colors.map((c) => (
                        <button key={c} className={c === selColor ? 'on' : ''} disabled={colorStock[c] <= 0} style={colorStock[c] <= 0 ? DEAD : undefined} onClick={() => pickColor(c)}>
                          {hexOf(c) ? <span style={dotSt(c)} /> : null}{c}
                        </button>
                      ))}
                    </div>
                    <b style={{ fontSize: 'var(--fs-sm)' }}>المقاس</b>
                    <div className="sz" id="szBox">
                      {sizeList.map((s) => (
                        <button key={s} className={s === size ? 'on' : ''} disabled={sizeDead(s)} style={sizeDead(s) ? DEAD : undefined} onClick={() => pickSize(s)}>{s}</button>
                      ))}
                    </div>
                  </>
                ) : null}
                {!hasV && sizes.length ? (
                  <>
                    <b style={{ fontSize: 'var(--fs-sm)' }}>المقاس</b>
                    <div className="sz" id="szBox">
                      {sizes.map((s) => <button key={s} className={s === size ? 'on' : ''} onClick={() => setSizeSel(s)}>{s}</button>)}
                    </div>
                  </>
                ) : null}
              </div>

              <div id="pdpNote">
                {isDead ? <div className="oos-note">{hasV ? 'هذا المقاس غير متوفر حاليًا بهذا اللون. جرّبوا لونًا آخر أو تواصلوا معنا' : 'نفدت الكمية حاليًا. تواصلوا معنا لمعرفة موعد توفرها'}</div> : null}
                {!isDead && stockQty != null && stockQty > 0 && stockQty < 5 ? <div className="low-note">الحق، فاضل {stockQty} بس</div> : null}
                {!isDead && stockQty != null && stockQty >= 5 ? <div className="stock-note">{stockQty > 20 ? 'متوفر: أكثر من 20 قطعة' : 'متوفر: ' + stockQty + ' قطعة'}</div> : null}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--sp-10)', marginBottom: 'var(--sp-10)' }}>
                <b style={{ fontSize: 'var(--fs-sm)' }}>الكمية</b>
                <div className="qty" style={{ display: 'inline-flex' }}>
                  <button onClick={() => setQty(Math.max(1, q - 1))}>−</button>
                  <span>{q}</span>
                  <button onClick={() => setQty(Math.min(maxQ, q + 1))}>+</button>
                </div>
              </div>

              <button className="btn full" id="addBtn" disabled={isDead} style={isDead ? { opacity: 0.5 } : undefined} onClick={add}><Icon name="bag" /> أضف إلى السلة</button>
              <a className="btn btn-msgr full" style={{ marginTop: 'var(--sp-10)', justifyContent: 'center' }} href={MSNGR_WEB} onClick={() => openMessenger()} target="_blank" rel="noopener">
                <svg style={{ width: 'var(--size-18)', height: 'var(--size-18)' }} viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.36 2 2 6.13 2 11.7c0 2.91 1.19 5.44 3.14 7.17.16.14.26.35.26.57l.05 1.78c.02.57.61.94 1.13.71l1.98-.87c.17-.08.36-.09.54-.03.88.24 1.83.37 2.9.37 5.64 0 10-4.13 10-9.7S17.64 2 12 2zm5.98 7.46l-2.94 4.67c-.47.74-1.47.93-2.17.4l-2.34-1.75a.6.6 0 0 0-.72 0l-3.16 2.4c-.42.32-.97-.18-.69-.63l2.94-4.67c.47-.74 1.47-.93 2.17-.4l2.34 1.75c.2.15.51.15.72 0l3.16-2.4c.42-.32.97.18.69.63z" /></svg>
                {' اسألوا عن القطعة على ماسنجر' + (p.code ? ' (' + p.code + ')' : '')}
              </a>
              <button className="btn ghost full" style={{ marginTop: 'var(--sp-10)', justifyContent: 'center' }} onClick={share}>مشاركة المنتج{p.code ? ' (' + p.code + ')' : ''}</button>

              {descExtra ? <p className="pdp-desc" style={{ fontSize: 'var(--fs-sm)', color: 'var(--mute)', margin: 'var(--sp-18) 0 var(--sp-18)' }}>{descExtra}</p> : null}
              {seoCopy ? (
                <section className="pdp-seo" style={{ margin: 'var(--sp-10) 0 var(--sp-18)' }}>
                  <h2 style={{ fontSize: 'var(--fs-md)', margin: '0 0 var(--sp-6)' }}>عن هذا المنتج</h2>
                  <p style={{ fontSize: 'var(--fs-sm)', color: 'var(--mute)', margin: 0 }}>{seoCopy.d}</p>
                  <p style={{ fontSize: 'var(--fs-sm)', margin: 'var(--sp-8) 0 0' }}><a href="/toys-egypt" style={{ color: 'var(--bur)' }}>ألعاب أطفال في مصر</a> · <a href="/group-games-kids" style={{ color: 'var(--bur)' }}>ألعاب جماعية للأطفال</a></p>
                </section>
              ) : null}

              <Delivery p={p} />
              {sizeList.length ? <a href="/size-guide" style={{ display: 'inline-block', marginTop: 'var(--sp-10)', fontSize: 'var(--fs-sm)', color: 'var(--bur)', fontWeight: 'var(--fw-semibold)' }}>هل تحتاجون إلى مساعدة في اختيار المقاس؟ اطلعوا على دليل المقاسات</a> : null}

              <div style={{ marginTop: 'var(--sp-22)' }}>
                {specs.length ? (
                  <Acc title="مواصفات المنتج">
                    <table style={{ width: '100%' }}>
                      <tbody>
                        {specs.map((k) => (
                          <tr key={k}><td style={{ color: 'var(--mute)', padding: 'var(--sp-5) 0', width: '45%' }}>{SPEC_LABELS[k]}</td><td style={{ padding: 'var(--sp-5) 0' }}>{p[k]}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </Acc>
                ) : null}
                {gcols.length ? (
                  <Acc title="مقاسات هذا الموديل">
                    <table style={{ width: '100%' }}>
                      <thead>
                        <tr>{gcols.map((gc) => <th key={gc[0]}>{gc[1]}{gc[1] === 'المقاس' ? '' : ' (' + (guide[0].unit || 'cm') + ')'}</th>)}</tr>
                      </thead>
                      <tbody>
                        {guide.map((r: any, i: number) => (
                          <tr key={i}>{gcols.map((gc) => <td key={gc[0]}>{r[gc[0]] ?? '—'}</td>)}</tr>
                        ))}
                      </tbody>
                    </table>
                    {guide[0].fit_notes ? <p className="tag" style={{ marginTop: 'var(--sp-6)' }}>{guide[0].fit_notes}</p> : null}
                  </Acc>
                ) : null}
              </div>
            </div>
          </div>

          <Reviews pid={p.id} />

          {rel.length ? (
            <div>
              <div className="sec-t" style={{ marginTop: 'var(--sp-26)' }}>
                <h2>قد يعجبكم أيضًا</h2>
                <a href={'/shop?cat=' + encodeURIComponent(p.category || '')} style={{ color: 'var(--bur)', fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-semibold)' }}>عرض القسم</a>
              </div>
              <div className="grid">{rel.map((x: any) => <ProductCard key={x.id} p={x} />)}</div>
            </div>
          ) : null}

          {zoom ? (
            <div style={{ position: 'fixed', inset: 0, background: 'var(--color-rgba-0-0-0-p9)', zIndex: 'var(--z-999)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'var(--sp-16)', cursor: 'zoom-out' }} onClick={() => setZoom('')}>
              <img src={zoom} style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 'var(--r-14)', objectFit: 'contain' }} alt="" />
            </div>
          ) : null}

          <div className={'pdp-bar' + (barOff ? ' pdp-bar-off' : '')}>
            <div className="pdp-bar-chips">
              {hasV ? colors.map((c) => (
                <button key={c} type="button" className={'pdp-chip' + (c === selColor ? ' on' : '')} disabled={colorStock[c] <= 0} onClick={() => pickColor(c)}>
                  {hexOf(c) ? <span style={dotSt(c)} /> : null}{c}
                </button>
              )) : null}
            </div>
            <div className="pdp-bar-chips">
              {sizeList.map((s) => (
                <button key={s} type="button" className={'pdp-chip' + (s === size ? ' on' : '')} disabled={barSizeDead(s)} onClick={() => (hasV ? pickSize(s) : setSizeSel(s))}>{s}</button>
              ))}
            </div>
            <div className="pdp-bar-row">
              <div className="pdp-bar-info">
                <div className="pdp-bar-pr"><Price price={price} old={p.old_price} /></div>
                <div className="pdp-bar-sel" />
              </div>
              <button className="btn" type="button" disabled={isDead} style={isDead ? { opacity: 0.5 } : undefined} onClick={add}>أضف إلى السلة</button>
              <div className="pdp-qty">
                <button type="button" aria-label="أقل" onClick={() => setQty(Math.max(1, q - 1))}>−</button>
                <span>{q}</span>
                <button type="button" aria-label="أكثر" onClick={() => setQty(Math.min(maxQ, q + 1))}>+</button>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </main>
  );
}
