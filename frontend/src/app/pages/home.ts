import { repaintSelf } from '../lib/repaint';
// Home page, ported 1:1 from the live store's src/pages/Home.jsx.
import { Component, OnDestroy, OnInit } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { affinity, api, favs, recent, stockOf, track } from '../lib/lm';
import { cardProduct, getProducts, setHead } from '../lib/data';
import { loadCats } from '../app';
import { ProductCardComponent } from '../components/card';
import { EmComponent, SubIcoComponent, catSvg, IconPipe } from '../lib/icons';
import { HeroGameComponent } from './hero-game';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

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

const TRUST = [
  ['M3 7h11v9H3zM14 10h4l3 3v3h-7', 'الدفع عند الاستلام', 'ادفعوا عند وصول طلبكم'],
  ['M4 12a8 8 0 1 0 3-6.2M4 4v4h4', 'استبدال خلال 14 يومًا', 'وفق سياسة الاستبدال'],
  ['M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z', 'تأكيد هاتفي', 'نتصل بكم قبل الشحن'],
];
const STEPS = [['🛍️', 'اختاروا', 'أضيفوا ما يعجبكم إلى السلة'], ['📝', 'اطلبوا', 'أدخلوا بياناتكم وعنوانكم'], ['📞', 'نؤكد', 'نتصل بكم لتأكيد الطلب'], ['🚚', 'استلموا وادفعوا', 'الدفع عند الاستلام']];
const FAQS = [['كيف يتم الدفع؟', 'الدفع عند الاستلام.'], ['ما مصاريف الشحن؟', 'تُحدَّد حسب المحافظة، ونوضحها لكم قبل الشحن.'], ['كيف أستفسر عن منتج؟', 'تواصلوا معنا عبر الهاتف أو البريد الإلكتروني الموضحين أسفل الصفحة وسنرد عليكم.']];

export const loadBanners = async () => {
  try {
    const d = await api('/api/banners'); const now = new Date();
    return (d.banners || []).filter((b: any) => { const st = b.start_at ? new Date(b.start_at.replace(' ', 'T')) : null; const en = b.end_at ? new Date(b.end_at.replace(' ', 'T')) : null; return (!st || now >= st) && (!en || now <= en); });
  } catch { return []; }
};

@Component({
  selector: 'pk-home',
  standalone: true,
  imports: [NgFor, NgIf, ProductCardComponent, EmComponent, SubIcoComponent, IconPipe, HeroGameComponent],
  template: `
  <main class="wrap">
    <!-- Hero -->
    <section *ngIf="banners.length" class="hsl" aria-label="عروض باندا كيدز">
      <div class="hsl-track" [style.transform]="'translateX(' + cur * 100 + '%)'"
        (touchstart)="ts($event)" (touchend)="te($event)">
        <a *ngFor="let b of banners; let i = index" class="hsl-slide" [class.on]="i === cur" [href]="b.btn_link || '/shop'">
          <picture>
            <source *ngIf="b.image_mobile" media="(max-width:640px)" [attr.srcset]="b.image_mobile" />
            <img [src]="b.image" [alt]="b.headline || 'باندا كيدز'" [attr.fetchpriority]="i === 0 ? 'high' : null" [attr.loading]="i === 0 ? null : 'lazy'" />
          </picture>
          <span *ngIf="b.headline || b.sub || b.btn_text" class="hsl-tx">
            <b *ngIf="b.headline">{{ b.headline }}</b>
            <i *ngIf="b.sub">{{ b.sub }}</i>
            <span *ngIf="b.btn_text" class="hsl-btn">{{ b.btn_text }}</span>
          </span>
        </a>
      </div>
      <button *ngIf="banners.length > 1" class="hsl-arr hsl-prev" aria-label="السابق" (click)="go(cur - 1)">›</button>
      <button *ngIf="banners.length > 1" class="hsl-arr hsl-next" aria-label="التالي" (click)="go(cur + 1)">‹</button>
      <div *ngIf="banners.length > 1" class="hsl-dots"><button *ngFor="let b of banners; let i = index" class="hsl-dot" [class.on]="i === cur" [attr.aria-label]="'شريحة ' + (i + 1)" (click)="$event.preventDefault(); go(i)"></button></div>
    </section>
    <section *ngIf="!banners.length" class="pk-hero">
      <div class="pk-hero-in">
        <div class="pk-hero-tx">
          <span class="pk-chip">باندا كيدز</span>
          <h1>ألعاب وهدايا <em>تُسعد</em> أطفالكم في مصر</h1>
          <p>متجر مصري لألعاب ومستلزمات الأطفال، نوصل حاليًا إلى القاهرة والجيزة. الدفع عند الاستلام.</p>
          <a class="btn pk-cta" href="/shop">تسوقوا الآن</a>
        </div>
        <div class="pk-art" [class.is-game]="gameOpen">
          <pk-hero-game *ngIf="gameOpen" (onClose)="closeGame()" />
          <ng-container *ngIf="!gameOpen">
            <button type="button" class="pk-core" [class.is-toy]="!!toy" [style.background]="toy ? toy.bg : null" (click)="tap()" (mouseenter)="enter()" [attr.aria-label]="gameOn ? 'ابدؤوا لعبة أكملوا الصورة واربحوا خصم 20%' : (toy ? 'تحويل اللعبة إلى لعبة أخرى' : 'حوّلوا الباندا إلى لعبة')">
              <img *ngIf="toy" class="pk-toy" aria-hidden="true" alt="" width="96" height="96" [src]="'/assets/img/tw/' + toy.e + '.svg'" />
              <img *ngIf="!toy" src="/assets/img/icon-512.png" alt="" width="512" height="512" />
            </button>
            <i *ngFor="let x of floats" [class]="x[0]" aria-hidden="true"><img alt="" width="40" height="40" [src]="'/assets/img/tw/' + x[1] + '.svg'" /></i>
            <small class="pk-hint" [class.off]="!hint" aria-live="polite">{{ toy ? toy.n : 'اضغطوا على الباندا' + (gameOn ? ' والعبوا' : '') }}</small>
          </ng-container>
        </div>
      </div>
    </section>

    <!-- Trust strip -->
    <section class="trust" aria-label="مزايا التسوق">
      <div class="trust-i" *ngFor="let it of trust"><span class="trust-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path [attr.d]="it[0]" /></svg></span><b>{{ it[1] }}</b><small>{{ it[2] }}</small></div>
    </section>

    <!-- Bubbles -->
    <section *ngIf="bubbles.length" class="pk-bub">
      <div class="sec-t"><h2>تسوقوا حسب القسم</h2></div>
      <div class="pk-bub-row">
        <a *ngFor="let x of bubbles; let i = index" class="pk-b" [href]="'/shop?cat=' + enc(x.c) + '&sub=' + enc(x.n)">
          <span class="pk-bc" [style.background]="pal[i % pal.length]"><pk-em [e]="emoOf(x.n)" [size]="26" /></span>
          <small>{{ x.n }}</small>
        </a>
        <a class="pk-b" href="/shop"><span class="pk-bc" style="background:#16301a;color:#fff">›››</span><small>جميع المنتجات</small></a>
      </div>
    </section>

    <!-- Promos -->
    <section *ngIf="cats.length" class="pk-promos">
      <a *ngFor="let c of cats; let i = index" class="pk-promo" [style.background]="promoBg[i % 4]" [href]="'/shop?cat=' + enc(c.name)">
        <span class="pk-pe" aria-hidden="true"><pk-em [e]="emo[c.name] || '🎁'" [size]="32" /></span><span class="pk-ptx"><b>{{ c.name }}</b></span><i class="pk-dot" aria-hidden="true"></i>
      </a>
    </section>

    <div id="featured">
      <div *ngIf="err" class="empty">تعذّر تحميل المنتجات حاليًا. يرجى المحاولة لاحقًا.</div>
      <div *ngIf="!err && loading" class="loading">جارٍ تحميل المنتجات...</div>
      <div *ngIf="!err && !loading && !products.length" class="empty">قريبًا: منتجات باندا كيدز الجديدة</div>
      <ng-container *ngIf="!err && !loading && products.length">
        <ng-container *ngIf="hasAff && picks.length > 0">
          <div class="sec-t"><h2>مختارات لكم</h2><span class="tag" style="color:var(--mute)">بحسب ما تصفحتموه على هذا الجهاز</span></div>
          <div class="grid"><pk-product-card *ngFor="let p of picks; let i = index" [p]="p" [eager]="i < 2" /></div>
        </ng-container>
        <ng-container *ngIf="freshList.length">
          <div class="sec-t"><h2>وصل حديثًا</h2><a href="/shop" style="color:var(--bur);font-size:var(--fs-sm);font-weight:var(--fw-semibold)">كل المنتجات</a></div>
          <div class="grid"><pk-product-card *ngFor="let p of freshList; let i = index" [p]="p" [eager]="i < 2" /></div>
        </ng-container>
        <ng-container *ngIf="best.length">
          <div class="sec-t"><h2>الأكثر مبيعًا</h2></div>
          <div class="grid"><pk-product-card *ngFor="let p of best; let i = index" [p]="p" [eager]="i < 2" /></div>
        </ng-container>
        <ng-container *ngFor="let row of catRows">
          <div class="sec-t"><h2>{{ row.title }}</h2><a [href]="row.link" style="color:var(--bur);font-size:var(--fs-sm);font-weight:var(--fw-semibold)">كل المنتجات</a></div>
          <div class="grid"><pk-product-card *ngFor="let p of row.list; let i = index" [p]="p" [eager]="i < 2" /></div>
        </ng-container>
        <ng-container *ngIf="rec.length">
          <div class="sec-t"><h2>شوهد مؤخرًا</h2></div>
          <div class="grid"><pk-product-card *ngFor="let p of rec; let i = index" [p]="p" [eager]="i < 2" /></div>
        </ng-container>
        <ng-container *ngIf="favDeals.length">
          <div class="sec-t"><h2>من مفضلتكم بسعر مخفّض</h2><span class="tag" style="color:var(--mute)">خصم على منتج أضفتموه إلى المفضلة</span></div>
          <div class="grid"><pk-product-card *ngFor="let p of favDeals; let i = index" [p]="p" [eager]="i < 2" /></div>
        </ng-container>
      </ng-container>
    </div>

    <!-- Steps -->
    <section class="pk-steps">
      <div class="sec-t"><h2>الطلب بخطوات بسيطة</h2></div>
      <div class="pk-st-row"><div *ngFor="let s of steps; let i = index" class="pk-st" [style.background]="pal[i] + '66'"><span><pk-em [e]="s[0]" [size]="34" /></span><b>{{ s[1] }}</b><small>{{ s[2] }}</small></div></div>
    </section>

    <!-- Faq -->
    <section class="pk-faq">
      <div class="sec-t"><h2>الأسئلة الشائعة</h2></div>
      <details *ngFor="let q of faqs"><summary>{{ q[0] }}</summary><p>{{ q[1] }}</p></details>
    </section>

    <div class="glass note">
      <span>الدفع عند الاستلام، وتُوضَّح مصاريف الشحن قبل الشحن. للاستفسار تواصلوا معنا من خلال بيانات التواصل أسفل الصفحة.</span>
      <span class="who"><img loading="lazy" src="/assets/img/logo-badge-sm.webp" alt="" />باندا كيدز | أطفال</span>
    </div>
    <section class="wrap" style="margin:var(--sp-18) 0">
      <h2>تسوقوا ألعاب الأطفال في مصر</h2>
      <p style="color:var(--mute);font-size:var(--fs-sm)">باندا كيدز متجر مصري لألعاب ومستلزمات الأطفال، نوصل حاليًا إلى القاهرة والجيزة. <a href="/about" [style]="linkStyle">تعرفوا علينا</a></p>
      <ul style="line-height:2;padding-inline-start:var(--sp-18)">
        <li><a href="/toys-egypt" [style]="linkStyle">ألعاب أطفال في مصر</a></li>
        <li><a href="/led-light-swords" [style]="linkStyle">ألعاب سيوف مضيئة للأطفال</a></li>
        <li><a href="/group-games-kids" [style]="linkStyle">ألعاب جماعية للأطفال</a></li>
        <li><a href="/product/?id=866" [style]="linkStyle">سيف الأبطال المضيء LED التلسكوبي</a></li>
        <li><a href="/product/?id=867" [style]="linkStyle">لعبة DRONE FLYING: التحدي الجوي التفاعلي</a></li>
        <li><a href="/product/?id=868" [style]="linkStyle">كتاب إلكتروني ناطق</a></li>
      </ul>
    </section>
  </main>
  `,
})
export class HomePage implements OnInit, OnDestroy {
  private _rp = repaintSelf();
  cats: any[] = [];
  banners: any[] = [];
  products: any[] = [];
  loading = true;
  err = false;
  cur = 0;
  trust = TRUST;
  steps = STEPS;
  faqs = FAQS;
  pal = PAL;
  emo = EMO;
  emoOf = emoOf;
  promoBg = ['#E6F7E3', '#FFF1CF', '#E3F1FF', '#FFE3EE'];
  linkStyle = 'color:var(--bur);font-weight:var(--fw-semibold)';
  floats = [['f1', '1f388'], ['f2', '1f9f8'], ['f3', '1f381'], ['f4', '2b50']];
  gameOn = GAME;
  gameOpen = false;
  toyIdx = -1;
  spin = 0;
  hint = true;
  private timers: any = {};
  private slider: any = null;
  private x0: number | null = null;

  constructor(private san: DomSanitizer) {}

  get toy() { return this.toyIdx >= 0 ? TOYS[this.toyIdx] : null; }
  get bubbles() { const s: any[] = []; for (const c of this.cats) for (const x of c.subs || []) s.push({ c: c.name, n: x.name }); return s.slice(0, 7); }
  get hasAff() { return Object.keys(affinity.all()).length > 0; }
  get freshList() { const f = this.products.filter((p) => p.is_new_arrival).slice(0, 8); return f.length ? f : this.products.slice(0, 8); }
  get seen() { return new Set(this.freshList.map((p) => p.id)); }
  get best() { return this.products.filter((p) => (p.sold || 0) > 0 && !this.seen.has(p.id)).sort((a, b) => b.sold - a.sold).slice(0, 8); }
  get rec() { return recent.list().map((id) => this.products.find((p) => p.id === id)).filter(Boolean).slice(0, 6); }
  get favDeals() { return favs.all().map((id) => this.products.find((p) => p.id === id)).filter((x) => x && x.old_price && x.price != null && x.old_price > x.price).slice(0, 4); }
  get picks() {
    const live = (p: any) => { const s = stockOf(p); return s === null || s > 0; };
    return this.products.filter((p) => live(p) && !this.seen.has(p.id)).slice().sort((a, b) => (affinity.score(b) - affinity.score(a)) || (b.sold || 0) - (a.sold || 0)).slice(0, 8);
  }
  get catRows() {
    const skip = new Set([...this.seen, ...this.best.map((p: any) => p.id)]);
    return this.cats.map((c) => ({ title: c.name, link: '/shop?cat=' + encodeURIComponent(c.name), list: this.products.filter((p) => p.category === c.name && !skip.has(p.id)).slice(0, 8) })).filter((r) => r.list.length);
  }

  enc(s: string) { return encodeURIComponent(s); }
  ts(e: TouchEvent) { this.x0 = e.touches[0].clientX; }
  te(e: TouchEvent) { if (this.x0 == null) return; const dx = e.changedTouches[0].clientX - this.x0; if (Math.abs(dx) > 40) this.go(this.cur + (dx < 0 ? 1 : -1)); this.x0 = null; }
  go(n: number) { const len = this.banners.length; if (!len) return; this.cur = ((n + len) % len); this.restartSlider(); }

  private restartSlider() {
    clearInterval(this.slider);
    if (this.banners.length > 1) this.slider = setInterval(() => (this.cur = (this.cur + 1) % this.banners.length), 5000);
  }

  private goToy(next: number) {
    clearTimeout(this.timers.a); clearTimeout(this.timers.b);
    this.timers.lock = Date.now() + 900;
    this.spin++;
    this.timers.a = setTimeout(() => (this.toyIdx = next), 260);
    if (next >= 0) this.timers.b = setTimeout(() => { this.spin++; this.timers.a = setTimeout(() => (this.toyIdx = -1), 260); }, 4200);
  }
  tap() { this.hint = false; if (!this.gameOn) { this.goToy(this.toyIdx >= TOYS.length - 1 ? -1 : this.toyIdx + 1); return; } this.goToy(0); clearTimeout(this.timers.c); this.timers.c = setTimeout(() => (this.gameOpen = true), 650); }
  enter() { if (this.toyIdx < 0 && !(this.timers.lock > Date.now()) && window.matchMedia && window.matchMedia('(hover:hover)').matches) { this.hint = false; this.goToy(0); } }
  closeGame() { this.gameOpen = false; this.toyIdx = -1; this.hint = true; }

  ngOnInit() {
    setHead('Panda Kids Store | باندا كيدز ستور: ألعاب ومستلزمات أطفال في مصر', 'Panda Kids Store (باندا كيدز ستور): متجر مصري لألعاب ومستلزمات الأطفال، نوصل حاليًا إلى القاهرة والجيزة. الدفع عند الاستلام.');
    track('page_view');
    loadCats().then((c) => (this.cats = c && c.length ? c : []));
    loadBanners().then((b) => { this.banners = b; this.restartSlider(); });
    getProducts().then((all) => { this.products = all.map(cardProduct); this.loading = false; }).catch(() => { this.err = true; this.loading = false; });
  }
  ngOnDestroy() { clearInterval(this.slider); clearTimeout(this.timers.a); clearTimeout(this.timers.b); clearTimeout(this.timers.c); }
}
