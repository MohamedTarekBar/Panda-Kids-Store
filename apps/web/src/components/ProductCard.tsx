// Product card + price, ported 1:1 from the live store's src/components/Card.jsx.
import { useState } from 'react';
import { cart, favs, imgProps, lowStockLeft, money, parseJson, stockOf, toast } from '../lib/lm';
import { play } from '../lib/fx';
import { Icon } from '../lib/icons';
import { useLmVersion } from '../lib/store';

export function Price({ price, old }: { price: any; old: any }) {
  const off = old && Number(old) > Number(price) ? Math.round(((Number(old) - Number(price)) / Number(old)) * 100) : 0;
  return (
    <>
      <span className="price-now">{money(price)}</span>
      {off > 0 ? <span className="price-old">{money(old)}</span> : null}
      {off >= 5 ? <span className="price-off">خصم {off}%</span> : null}
    </>
  );
}

export default function ProductCard({ p, eager = false }: { p: any; eager?: boolean }) {
  useLmVersion();
  const [shown, setShown] = useState<string | null>(null);
  const [dot, setDot] = useState<string | null>(null);
  const [added, setAdded] = useState(false);

  const href = '/product?id=' + p.id;
  const st = stockOf(p);
  const oos = st !== null && st <= 0;
  const hot = !oos && !!p.is_best_seller;
  const low = !oos && lowStockLeft(p);
  const on = favs.has(p.id);

  const colorMap = new Map<string, string>();
  for (const v of (Array.isArray(p.variants) ? p.variants : [])) if (v && v.color && v.color !== 'أساسي' && !colorMap.has(v.color)) colorMap.set(v.color, v.color_hex);
  const colors = [...colorMap.entries()].slice(0, 5) as [string, string][];

  const sizesArr: string[] = Array.isArray(p.sizes) ? p.sizes.filter(Boolean) : [];
  const vs: any[] = Array.isArray(p.variants) ? p.variants : [];
  const needsPick = sizesArr.length > 1 || vs.length > 1 || vs.some((v) => v && ((v.size && v.size !== 'أساسي') || (v.color && v.color !== 'أساسي')));
  const photo = shown || p.image_url;
  const ip: any = shown ? { src: shown.startsWith('/api/img/') ? shown + '?w=720' : shown } : imgProps(photo);

  const toggleFav = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); favs.toggle(p.id); };
  const open = (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest('a,button')) location.href = href; };
  const pickDot = (e: React.MouseEvent, c: [string, string]) => {
    e.preventDefault(); e.stopPropagation();
    const ci = parseJson(p.color_images, {});
    const u = (ci[c[0]] || [])[0];
    if (u) setShown(u);
    setDot(c[0]);
  };
  const quickAdd = (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (needsPick) { location.href = href; return; }
    const r = cart.add(p, sizesArr[0] || '', 1, null);
    if (!r.added) { toast(`المتاح ${r.max} فقط وكلها في سلتكم`); return; }
    play('add'); toast('تمت الإضافة إلى السلة');
    setAdded(true); setTimeout(() => setAdded(false), 1400);
    try {
      const card = (e.currentTarget as HTMLElement).closest('.pcard');
      const img = card && card.querySelector('.slot img');
      const tgt = [...document.querySelectorAll('a[href="/cart"]')].find((a) => a.getBoundingClientRect().width > 0);
      if (img && tgt && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        const a = img.getBoundingClientRect(), b = tgt.getBoundingClientRect();
        const f = document.createElement('img');
        f.src = (img as HTMLImageElement).currentSrc || (img as HTMLImageElement).src;
        f.className = 'fly-img';
        f.style.cssText = `left:${a.left}px;top:${a.top}px;width:${a.width}px;height:${a.height}px`;
        document.body.appendChild(f);
        const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
        const an = f.animate(
          [
            { transform: 'translate(0,0) scale(1)', opacity: 1 },
            { transform: `translate(${dx * 0.6}px,${dy * 0.5 - 40}px) scale(.45)`, opacity: 0.95, offset: 0.5 },
            { transform: `translate(${dx}px,${dy}px) scale(.05)`, opacity: 0.3 },
          ],
          { duration: 700, easing: 'cubic-bezier(.5,0,.75,.4)' },
        );
        an.onfinish = () => {
          f.remove();
          tgt.classList.remove('cart-bump');
          void (tgt as HTMLElement).offsetWidth;
          tgt.classList.add('cart-bump');
          setTimeout(() => tgt.classList.remove('cart-bump'), 600);
        };
      }
    } catch { /* animation is optional */ }
  };

  return (
    <div className="glass pcard" onClick={open}>
      <div className="ph-wrap">
        <a className="slot" href={href}>
          {photo
            ? <img src={ip.src} srcSet={ip.srcSet || undefined} sizes={ip.sizes || undefined} width={ip.width || undefined} height={ip.height || undefined} decoding={ip.decoding || undefined} alt={p.name + ' | باندا كيدز مصر'} loading={eager ? undefined : 'lazy'} fetchPriority={eager ? 'high' : undefined} />
            : 'صورة المنتج'}
        </a>
        {oos || hot ? (
          <div className="pc-badges">
            {oos ? <span className="oos-badge">نفدت الكمية</span> : null}
            {hot ? <span className="hot-badge">الأكثر مبيعًا</span> : null}
          </div>
        ) : null}
        <button className={'icon-btn fav' + (on ? ' on' : '')} aria-label="مفضلة" onClick={toggleFav}>
          <Icon name={on ? 'heartFill' : 'heart'} />
        </button>
      </div>
      <a href={href} className="nm">{p.name}</a>
      {low && !oos ? <div className="low-txt"><i aria-hidden="true" />الحق، فاضل {low} بس</div> : null}
      <div className="ct">{p.subcategory || p.category || ''}{p.code ? <span style={{ color: 'var(--mute)' }}> · {p.code}</span> : null}</div>
      {colors.length > 0 ? (
        <div style={{ display: 'flex', gap: 'var(--sp-8)', margin: 'var(--sp-4) 0 var(--sp-6)' }}>
          {colors.map((c) => (
            <button key={c[0]} type="button" className={'cdot' + (dot === c[0] ? ' on' : '')} aria-label={c[0]} title={c[0]} style={{ background: c[1] || '#ccc' }} onClick={(e) => pickDot(e, c)} />
          ))}
        </div>
      ) : null}
      <div className="prrow">
        <div className="pr"><Price price={p.price} old={p.old_price} /></div>
        {!oos ? (
          <button type="button" className={'qadd' + (added ? ' ok' : '')} onClick={quickAdd} title={needsPick ? 'اختر الخيارات' : 'أضف إلى السلة'} aria-label={(needsPick ? 'اختر خيارات ' : 'أضف ') + p.name + (needsPick ? '' : ' إلى السلة')}>
            <Icon name={added ? 'check' : 'bag'} />
          </button>
        ) : null}
      </div>
    </div>
  );
}
