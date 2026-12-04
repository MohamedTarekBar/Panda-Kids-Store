// SEO landing pages (About, ToysEgypt, LedSwords, GroupGames), ported 1:1 from the live store's Seo.jsx.
import { useEffect } from 'react';
import { setHead } from '../lib/data';
import { PRODUCT_SEO } from '../lib/seo';

const A = 'color:var(--bur);font-weight:var(--fw-semibold)';
const IMG: Record<number, string> = { 866: '/assets/img/p/l3bastore-44680-1.webp', 867: '/assets/img/p/l3bastore-44684-1.webp', 868: '/assets/img/p/l3bastore-44759-1.webp' };
const MORE_HTML = `<p style="margin-top:var(--sp-18);font-size:var(--fs-sm)"><a href="/shop" style="${A}">كل المنتجات</a> · <a href="/toys-egypt" style="${A}">ألعاب أطفال في مصر</a> · <a href="/shipping" style="${A}">الشحن والتوصيل</a> · <a href="/contact" style="${A}">تواصلوا معنا</a> · <a href="/about" style="${A}">عن باندا كيدز</a> · <a href="/faq" style="${A}">الأسئلة الشائعة</a></p>`;

const HEADS: Record<string, [string, string]> = {
  about: ['عن باندا كيدز | Panda Kids Store مصر', 'Panda Kids Store (باندا كيدز ستور) متجر مصري لألعاب ومستلزمات الأطفال، نوصل حاليًا إلى القاهرة والجيزة. الدفع عند الاستلام.'],
  toys: ['ألعاب أطفال في مصر | Panda Kids Store مصر', 'ألعاب أطفال في مصر من باندا كيدز: ألعاب مضيئة وألعاب جماعية وألعاب تعليمية. نوصل حاليًا إلى القاهرة والجيزة والدفع عند الاستلام.'],
  swords: ['ألعاب سيوف مضيئة للأطفال | Panda Kids Store مصر', 'ألعاب سيوف مضيئة للأطفال في مصر: سيف الأبطال المضيء LED التلسكوبي من باندا كيدز. الدفع عند الاستلام.'],
  games: ['ألعاب جماعية للأطفال | Panda Kids Store مصر', 'ألعاب جماعية للأطفال في مصر من باندا كيدز: لعبة DRONE FLYING من 2 إلى 4 لاعبين وسيف الأبطال المضيء. الدفع عند الاستلام.'],
};

function bodyHtml(kind: string): string {
  if (kind === 'about') return `<h1 style="margin-top:0">عن باندا كيدز</h1><p>Panda Kids Store (باندا كيدز ستور) متجر مصري لألعاب ومستلزمات الأطفال، نوصل حاليًا إلى القاهرة والجيزة.</p><h2>ماذا نقدم؟</h2><p>ألعاب ومستلزمات أطفال مختارة. تصفحوا <a href="/shop" style="${A}">كل المنتجات</a>. تصفحوا <a href="/toys-egypt" style="${A}">ألعاب أطفال في مصر</a>.</p><h2>كيف تطلبون؟</h2><p>أضيفوا المنتج إلى السلة وسجّلوا الدخول لإتمام الطلب بخطوات بسيطة. الدفع عند الاستلام أو إلكترونيًا، ويمكنكم تتبع الطلب في أي وقت عبر رابط التتبع الخاص بكم من صفحة <a href="/track" style="${A}">تتبع الطلب</a>.</p><h2>الاستبدال والاسترجاع</h2><p>الاستبدال خلال 14 يومًا وفق <a href="/returns" style="${A}">سياسة الاستبدال والاسترجاع</a>.</p><p>تابعونا على <a href="https://www.facebook.com/profile.php?id=61596783880122" rel="noopener" style="${A}">صفحتنا على فيسبوك</a>. موقعنا: https://www.pandakids.store</p>`;
  if (kind === 'toys') return `<h1 style="margin-top:0">ألعاب أطفال في مصر</h1><p>باندا كيدز متجر مصري لألعاب ومستلزمات الأطفال، نوصل حاليًا إلى القاهرة والجيزة. والدفع عند الاستلام.</p>`;
  if (kind === 'swords') return `<h1 style="margin-top:0">ألعاب سيوف مضيئة للأطفال</h1><p>تجدون هنا ألعاب السيوف المضيئة بإضاءة LED للعب التخيلي والمغامرات، من باندا كيدز في مصر. الدفع عند الاستلام.</p>`;
  return `<h1 style="margin-top:0">ألعاب جماعية للأطفال</h1><p>ألعاب تجمع الأطفال في لعب واحد ممتع، من باندا كيدز في مصر. الدفع عند الاستلام.</p>`;
}

export default function Seo({ kind = 'about' }: { kind?: string }) {
  useEffect(() => {
    const h = HEADS[kind] || HEADS.about;
    setHead(h[0], h[1]);
  }, [kind]);

  const prodIds = kind === 'toys' ? [] : kind === 'swords' ? [866] : kind === 'games' ? [867, 866] : [];
  const tailHtml = kind === 'swords' ? `<p>تبحثون عن لعبة أخرى؟ شاهدوا <a href="/group-games-kids" style="${A}">ألعاب جماعية للأطفال</a>.</p>` : '';

  return (
    <main className="wrap" style={{ maxWidth: 'var(--size-640)' }}>
      <div className="glass page-body" style={{ padding: 'var(--sp-22)', marginTop: 'var(--sp-18)' }}>
        <div dangerouslySetInnerHTML={{ __html: bodyHtml(kind) }} />
        {prodIds.map((id) => (
          <div key={id} style={{ display: 'flex', gap: 'var(--sp-12)', alignItems: 'flex-start', margin: 'var(--sp-12) 0' }}>
            <a href={'/product/?id=' + id}>
              <img src={IMG[id]} alt={PRODUCT_SEO[id].t + ' من باندا كيدز مصر'} width={96} height={96} loading="lazy" style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 'var(--r-12,12px)' }} />
            </a>
            <div>
              <h3 style={{ margin: '0 0 var(--sp-4)' }}><a href={'/product/?id=' + id} style={{ color: 'var(--bur)', fontWeight: 'var(--fw-semibold)' }}>{PRODUCT_SEO[id].t}</a></h3>
              <p style={{ margin: 0, fontSize: 'var(--fs-sm)', color: 'var(--mute)' }}>{PRODUCT_SEO[id].d}</p>
            </div>
          </div>
        ))}
        {tailHtml ? <div dangerouslySetInnerHTML={{ __html: tailHtml }} /> : null}
        <div dangerouslySetInnerHTML={{ __html: MORE_HTML }} />
      </div>
    </main>
  );
}
