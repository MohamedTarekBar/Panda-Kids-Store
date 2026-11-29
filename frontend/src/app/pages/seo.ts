import { repaintSelf } from '../lib/repaint';
import { TrustHtmlPipe } from '../lib/trust';
// SEO landing pages (About, ToysEgypt, LedSwords, GroupGames), ported 1:1 from the live store's src/pages/Seo.jsx.
import { Component, Input, OnInit } from '@angular/core';
import { NgFor } from '@angular/common';
import { setHead } from '../lib/data';
import { PRODUCT_SEO } from '../lib/seo';

const A = 'color:var(--bur);font-weight:var(--fw-semibold)';
const IMG: Record<number, string> = { 866: '/assets/img/p/l3bastore-44680-1.webp', 867: '/assets/img/p/l3bastore-44684-1.webp', 868: '/assets/img/p/l3bastore-44759-1.webp' };
const MORE_HTML = `<p style="margin-top:var(--sp-18);font-size:var(--fs-sm)"><a href="/shop" style="${A}">كل المنتجات</a> · <a href="/toys-egypt" style="${A}">ألعاب أطفال في مصر</a> · <a href="/led-light-swords" style="${A}">ألعاب سيوف مضيئة</a> · <a href="/group-games-kids" style="${A}">ألعاب جماعية</a> · <a href="/about" style="${A}">عن باندا كيدز</a> · <a href="/faq" style="${A}">الأسئلة الشائعة</a></p>`;

@Component({
  selector: 'pk-seo-page',
  standalone: true,
  imports: [NgFor, TrustHtmlPipe],
  template: `
  <main class="wrap" style="max-width:var(--size-640)">
    <div class="glass page-body" style="padding:var(--sp-22);margin-top:var(--sp-18)">
      <div [innerHTML]="bodyHtml | trustHtml"></div>
      <div *ngFor="let id of prodIds" style="display:flex;gap:var(--sp-12);align-items:flex-start;margin:var(--sp-12) 0">
        <a [href]="'/product/?id=' + id"><img [src]="IMG[id]" [alt]="SEO[id].t + ' من باندا كيدز مصر'" width="96" height="96" loading="lazy" style="width:96px;height:96px;object-fit:cover;border-radius:var(--r-12,12px)" /></a>
        <div><h3 style="margin:0 0 var(--sp-4)"><a [href]="'/product/?id=' + id" [style]="A">{{ SEO[id].t }}</a></h3><p style="margin:0;font-size:var(--fs-sm);color:var(--mute)">{{ SEO[id].d }}</p></div>
      </div>
      <div [innerHTML]="tailHtml | trustHtml"></div>
      <div [innerHTML]="moreHtml | trustHtml"></div>
    </div>
  </main>
  `,
})
export class SeoPage implements OnInit {
  private _rp = repaintSelf();
  @Input() kind = 'about';
  A = A;
  IMG = IMG;
  SEO = PRODUCT_SEO;
  moreHtml = MORE_HTML;
  get prodIds(): number[] {
    if (this.kind === 'toys') return [866, 867, 868];
    if (this.kind === 'swords') return [866];
    if (this.kind === 'games') return [867, 866];
    return [];
  }
  get bodyHtml(): string {
    if (this.kind === 'about') return `<h1 style="margin-top:0">عن باندا كيدز</h1>
      <p>Panda Kids Store (باندا كيدز ستور) متجر مصري لألعاب ومستلزمات الأطفال، نوصل حاليًا إلى القاهرة والجيزة.</p>
      <h2>ماذا نقدم؟</h2>
      <p>ألعاب ومستلزمات أطفال مختارة، مثل <a href="/led-light-swords" style="${A}">الألعاب المضيئة</a> و<a href="/group-games-kids" style="${A}">الألعاب الجماعية</a>. تصفحوا <a href="/toys-egypt" style="${A}">ألعاب أطفال في مصر</a>.</p>
      <h2>كيف تطلبون؟</h2>
      <p>أضيفوا المنتج إلى السلة وأتموا الطلب بخطوات بسيطة. الدفع عند الاستلام، ويمكنكم تتبع الطلب في أي وقت عبر رابط التتبع الخاص بكم من صفحة <a href="/track" style="${A}">تتبع الطلب</a>.</p>
      <h2>الاستبدال والاسترجاع</h2>
      <p>الاستبدال خلال 14 يومًا وفق <a href="/returns" style="${A}">سياسة الاستبدال والاسترجاع</a>.</p>
      <p>تابعونا على <a href="https://www.facebook.com/profile.php?id=61596783880122" rel="noopener" style="${A}">صفحتنا على فيسبوك</a>. موقعنا: https://www.pandakids.store</p>`;
    if (this.kind === 'toys') return `<h1 style="margin-top:0">ألعاب أطفال في مصر</h1><p>باندا كيدز متجر مصري لألعاب ومستلزمات الأطفال، نوصل حاليًا إلى القاهرة والجيزة. نعرض ألعابًا مضيئة وجماعية وتعليمية، والدفع عند الاستلام.</p>`;
    if (this.kind === 'swords') return `<h1 style="margin-top:0">ألعاب سيوف مضيئة للأطفال</h1><p>تجدون هنا ألعاب السيوف المضيئة بإضاءة LED للعب التخيلي والمغامرات، من باندا كيدز في مصر. الدفع عند الاستلام.</p>`;
    return `<h1 style="margin-top:0">ألعاب جماعية للأطفال</h1><p>ألعاب تجمع الأطفال في لعب واحد ممتع، من باندا كيدز في مصر. الدفع عند الاستلام.</p>`;
  }
  get tailHtml(): string { return this.kind === 'swords' ? `<p>تبحثون عن لعبة أخرى؟ شاهدوا <a href="/group-games-kids" style="${A}">ألعاب جماعية للأطفال</a>.</p>` : ''; }
  ngOnInit() {
    const heads: Record<string, [string, string]> = {
      about: ['عن باندا كيدز | Panda Kids Store مصر', 'Panda Kids Store (باندا كيدز ستور) متجر مصري لألعاب ومستلزمات الأطفال، نوصل حاليًا إلى القاهرة والجيزة. الدفع عند الاستلام.'],
      toys: ['ألعاب أطفال في مصر | Panda Kids Store مصر', 'ألعاب أطفال في مصر من باندا كيدز: ألعاب مضيئة وألعاب جماعية وألعاب تعليمية. نوصل حاليًا إلى القاهرة والجيزة والدفع عند الاستلام.'],
      swords: ['ألعاب سيوف مضيئة للأطفال | Panda Kids Store مصر', 'ألعاب سيوف مضيئة للأطفال في مصر: سيف الأبطال المضيء LED التلسكوبي من باندا كيدز. الدفع عند الاستلام.'],
      games: ['ألعاب جماعية للأطفال | Panda Kids Store مصر', 'ألعاب جماعية للأطفال في مصر من باندا كيدز: لعبة DRONE FLYING من 2 إلى 4 لاعبين وسيف الأبطال المضيء. الدفع عند الاستلام.'],
    };
    const h = heads[this.kind] || heads['about'];
    setHead(h[0], h[1]);
  }
}
