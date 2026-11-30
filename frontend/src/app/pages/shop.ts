import { repaintSelf } from '../lib/repaint';
// Shop page, ported 1:1 from the live store's src/pages/Shop.jsx.
import { Component, OnDestroy, OnInit } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { favs, track } from '../lib/lm';
import { cardProduct, getProducts, setHead } from '../lib/data';
import { loadCats } from '../app';
import { ProductCardComponent } from '../components/card';
import { SubIcoComponent } from '../lib/icons';

const PAGE = 10;
const SORTS: [string, string][] = [['new', 'الأحدث'], ['best', 'الأكثر مبيعًا'], ['sale', 'خصومات'], ['price-asc', 'السعر: من الأقل إلى الأعلى'], ['price-desc', 'السعر: من الأعلى إلى الأقل']];
const shopUrl = (c: string, s?: string) => '/shop' + (c ? '?cat=' + encodeURIComponent(c) + (s ? '&sub=' + encodeURIComponent(s) : '') : '');

@Component({
  selector: 'pk-shop',
  standalone: true,
  imports: [NgFor, NgIf, ProductCardComponent, SubIcoComponent],
  template: `
  <main class="wrap" style="min-height:90vh">
    <div class="sec-t">
      <h2>{{ title }}</h2>
      <div class="chips" [style.margin]="'0'" [style.display]="fav || !cat || !subs.length ? 'none' : 'flex'">
        <a [href]="shopUrl(cat)" [class.on]="!sub">الكل</a>
        <a *ngFor="let s of subs" [href]="shopUrl(cat, s)" [class.on]="sub === s"><pk-subico [icon]="subIcon(s)" />{{ s }}</a>
      </div>
    </div>
    <div class="shoplay">
      <aside class="glass side" id="catTree">
        <h3>الأقسام</h3>
        <a class="it" [class.on]="!fav && !cat && !sub" href="/shop">الكل</a>
        <ng-container *ngFor="let c of cats">
          <a class="it" [class.on]="!fav && cat === c.name && !sub" [href]="shopUrl(c.name)">{{ c.name }}</a>
          <a *ngFor="let s of c.subs || []" class="it sub" [class.on]="!fav && cat === c.name && sub === s.name" [href]="shopUrl(c.name, s.name)"><pk-subico [icon]="s.icon" />{{ s.name }}</a>
        </ng-container>
      </aside>
      <div style="flex:1">
        <input [value]="q" placeholder="ابحثوا عن منتج..." style="width:100%;padding:var(--sp-12) var(--sp-14);border-radius:var(--r-14);border:var(--size-1) solid var(--line);background:var(--card);outline:none;margin-bottom:var(--sp-10)"
          (input)="onQ($event)" />
        <div class="flt" role="group" aria-label="تصفية حسب السعر">
          <label>السعر من<input type="number" inputmode="numeric" min="0" placeholder="0" [value]="pmin" (input)="onPmin($event)" /></label>
          <label>إلى<input type="number" inputmode="numeric" min="0" placeholder="بلا حد" [value]="pmax" (input)="onPmax($event)" /></label>
          <span class="cur">ج.م</span>
        </div>
        <div *ngIf="loHi" class="si-err" role="alert" style="text-align:start">الحد الأدنى للسعر أكبر من الحد الأقصى. يرجى تعديل النطاق.</div>
        <div *ngIf="act.length" class="flt-on" aria-live="polite">
          <div class="flt-top"><b>الفلاتر المفعّلة</b><span class="flt-n">{{ loading ? '' : list.length + ' نتيجة' }}</span><button type="button" class="flt-clear" (click)="clearAll()">مسح الكل</button></div>
          <div class="flt-chips"><button *ngFor="let a of act" type="button" class="flt-chip" (click)="a.f()" [attr.aria-label]="'إزالة الفلتر: ' + a.l">{{ a.l }}<i aria-hidden="true">×</i></button></div>
        </div>
        <div class="chips" style="margin-top:0">
          <button *ngFor="let s of sorts" [class.on]="sort === s[0]" (click)="setSort(s[0])">{{ s[1] }}</button>
        </div>
        <div class="grid" (click)="maybeSave($event)">
          <div *ngIf="err && !all" class="empty">تعذّر تحميل المنتجات حاليًا. يرجى المحاولة لاحقًا.</div>
          <div *ngIf="!err && loading" class="loading">جارٍ تحميل المنتجات...</div>
          <div *ngIf="!loading && !err && !list.length" class="empty">
            <ng-container *ngIf="q">لا توجد نتائج مطابقة للبحث عن «{{ q }}». جرّبوا كلمة أخرى أو <a href="/shop" style="color:var(--bur);font-weight:var(--fw-semibold)">تصفحوا جميع المنتجات</a>.</ng-container>
            <ng-container *ngIf="!q && hasRange">{{ loHi ? 'النطاق السعري غير صحيح: الحد الأدنى أكبر من الحد الأقصى.' : 'لا توجد منتجات ضمن هذا النطاق السعري. جرّبوا نطاقًا أوسع.' }}</ng-container>
            <ng-container *ngIf="!q && !hasRange && sort === 'sale'">لا توجد منتجات عليها خصم حاليًا.</ng-container>
            <ng-container *ngIf="!q && !hasRange && sort !== 'sale' && fav">لا توجد منتجات في المفضلة بعد. اضغطوا على القلب في أي منتج لإضافته.</ng-container>
            <ng-container *ngIf="!q && !hasRange && sort !== 'sale' && !fav">لا توجد منتجات في هذا القسم حاليًا.</ng-container>
          </div>
          <pk-product-card *ngFor="let p of slice; let i = index" [p]="p" [eager]="i < 2" />
          <div *ngIf="list.length > slice.length" style="grid-column:1/-1;text-align:center;margin:var(--sp-4) 0">
            <button class="btn ghost" style="min-width:var(--size-200)" (click)="shown = shown + PAGE">عرض المزيد ({{ list.length - slice.length }} منتج)</button>
          </div>
        </div>
      </div>
    </div>
  </main>
  `,
})
export class ShopPage implements OnInit, OnDestroy {
  private _rp = repaintSelf();
  cat = ''; sub = ''; fav = false;
  sort = 'new';
  q = '';
  shown = PAGE;
  pmin = ''; pmax = '';
  cats: any[] = [];
  all: any[] | null = null;
  loading = true;
  err = false;
  sorts = SORTS;
  PAGE = PAGE;
  shopUrl = shopUrl;
  private scrollBack = 0;
  private sub$?: Subscription;

  constructor(private route: ActivatedRoute, private router: Router) {}

  get title() { return this.fav ? 'المفضلة' : (this.sub || this.cat || 'جميع المنتجات'); }
  get subs() { return [...new Set((this.all || []).filter((p) => !this.cat || p.category === this.cat).map((p) => p.subcategory).filter(Boolean))]; }
  get list() {
    let list = (this.all || []).slice();
    if (this.fav) { const f = favs.all(); list = list.filter((p) => f.includes(p.id)); }
    if (this.cat) list = list.filter((p) => p.category === this.cat);
    if (this.sub) list = list.filter((p) => p.subcategory === this.sub);
    if (this.q) list = list.filter((p) => (p.name + ' ' + (p.description || '') + ' ' + (p.category || '') + ' ' + (p.subcategory || '')).includes(this.q));
    const lo = this.pmin === '' ? null : Number(this.pmin), hi = this.pmax === '' ? null : Number(this.pmax);
    if (lo != null && !Number.isNaN(lo)) list = list.filter((p) => p.price != null && p.price >= lo);
    if (hi != null && !Number.isNaN(hi)) list = list.filter((p) => p.price != null && p.price <= hi);
    const price = (p: any) => (p.price == null ? Number.POSITIVE_INFINITY : p.price);
    if (this.sort === 'sale') list = list.filter((p) => p.old_price && p.price != null && p.old_price > p.price);
    if (this.sort === 'best') list.sort((a, b) => (b.sold || 0) - (a.sold || 0));
    if (this.sort === 'price-asc') list.sort((a, b) => price(a) - price(b));
    if (this.sort === 'price-desc') list.sort((a, b) => price(b) - price(a));
    return list;
  }
  get slice() { return this.list.slice(0, this.shown); }
  get act(): { l: string; f: () => void }[] {
    const act: { l: string; f: () => void }[] = [];
    if (this.cat) act.push({ l: this.cat, f: () => this.go('/shop') });
    if (this.sub) act.push({ l: this.sub, f: () => this.go(shopUrl(this.cat)) });
    if (this.q) act.push({ l: 'بحث: ' + this.q, f: () => { this.q = ''; this.shown = PAGE; } });
    const lo = this.pmin === '' ? null : Number(this.pmin), hi = this.pmax === '' ? null : Number(this.pmax);
    if (lo != null && !Number.isNaN(lo)) act.push({ l: 'من ' + lo + ' ج.م', f: () => (this.pmin = '') });
    if (hi != null && !Number.isNaN(hi)) act.push({ l: 'إلى ' + hi + ' ج.م', f: () => (this.pmax = '') });
    if (this.sort === 'sale') act.push({ l: 'خصومات فقط', f: () => (this.sort = 'new') });
    return act;
  }

  subIcon(n: string) { for (const c of this.cats) { const x = (c.subs || []).find((y: any) => y.name === n); if (x) return x.icon; } return ''; }
  go(url: string) { const [path, qs] = url.split('?'); const qp: any = {}; new URLSearchParams(qs || '').forEach((v, k) => (qp[k] = v)); this.router.navigate([path], { queryParams: qp }); }
  get hasRange() { return this.pmin !== '' || this.pmax !== ''; }
  get loHi() { const lo = this.pmin === '' ? null : Number(this.pmin), hi = this.pmax === '' ? null : Number(this.pmax); return lo != null && hi != null && lo > hi; }
  setSort(k: string) { this.sort = k; this.shown = PAGE; }
  clearAll() { this.q = ''; this.pmin = ''; this.pmax = ''; this.sort = 'new'; this.shown = PAGE; if (this.cat || this.sub || this.fav) this.go('/shop'); }
  onQ(e: Event) { this.q = (e.target as HTMLInputElement).value.trim(); this.shown = PAGE; }
  onPmin(e: Event) { const t = e.target as HTMLInputElement; if (t.value !== '' && Number(t.value) < 0) t.value = ''; this.pmin = t.value; this.shown = PAGE; }
  onPmax(e: Event) { const t = e.target as HTMLInputElement; if (t.value !== '' && Number(t.value) < 0) t.value = ''; this.pmax = t.value; this.shown = PAGE; }
  maybeSave(e: Event) {
    if ((e.target as HTMLElement).closest && (e.target as HTMLElement).closest('a[href*="/product"]')) {
      try { sessionStorage.setItem('panda_shop_state', JSON.stringify({ cat: this.cat, sub: this.sub, sort: this.sort, q: this.q, fav: this.fav, shown: this.shown, scroll: window.scrollY })); } catch { /* ignore */ }
    }
  }

  ngOnInit() {
    track('page_view');
    loadCats().then((c) => (this.cats = c || []));
    this.sub$ = this.route.queryParamMap.subscribe((m) => {
      this.cat = m.get('cat') || ''; this.sub = m.get('sub') || ''; this.fav = m.get('fav') === '1';
      setHead(this.title + ' | Panda Kids Store مصر', 'تسوقوا ' + this.title + ' من باندا كيدز: ألعاب ومستلزمات أطفال مع الدفع عند الاستلام.');
      try {
        const st = JSON.parse(sessionStorage.getItem('panda_shop_state') || 'null');
        if (st && st.cat === this.cat && st.sub === this.sub && st.fav === this.fav && st.sort === 'new' && !st.q) { this.shown = Math.max(PAGE, Number(st.shown) || PAGE); this.scrollBack = Number(st.scroll) || 0; }
        else this.shown = PAGE;
      } catch { this.shown = PAGE; }
    });
    getProducts().then((ps) => {
      this.all = ps.map((p: any) => ({ ...cardProduct(p), description: p.description }));
      this.loading = false;
      if (this.scrollBack) { const y = this.scrollBack; this.scrollBack = 0; requestAnimationFrame(() => window.scrollTo(0, y)); }
    }).catch(() => { this.err = true; this.loading = false; });
  }
  ngOnDestroy() { this.sub$?.unsubscribe(); }
}
