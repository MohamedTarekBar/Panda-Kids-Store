import { repaintSelf } from '../lib/repaint';
// Product page, ported 1:1 from the live store's src/pages/Product.jsx.
import { Component, ElementRef, Input, OnChanges, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { affinity, api, cart, deliveryInfo, deliveryWindow, favs, imgW, knownGov, money, MSNGR_WEB, openMessenger, parseJson, recent, stockOf, toast, track } from '../lib/lm';
import { getProducts, setHead } from '../lib/data';
import { PRODUCT_SEO } from '../lib/seo';
import { BagComponent, HeartComponent, HeartFillComponent } from '../lib/icons';
import { PriceComponent, ProductCardComponent } from '../components/card';
import { play } from '../lib/fx';

const SPEC_LABELS: Record<string, string> = {
  brand: 'العلامة التجارية', gender: 'الفئة', collection: 'المجموعة', material: 'الخامة', fabric_type: 'نوع القماش', gsm: 'وزن القماش (جم/م²)',
  fit_type: 'القصّة', style: 'الطراز', sleeve_type: 'نوع الكم', neckline: 'فتحة الرقبة', length: 'الطول', pattern: 'النقشة',
  season: 'الموسم', occasion: 'المناسبة', closure_type: 'نوع القفل', stretchability: 'المطاطية', transparency: 'الشفافية',
  care_instructions: 'تعليمات العناية', origin: 'بلد الصنع', weight: 'الوزن', sku: 'SKU',
};
const dead: any = { opacity: '.4', textDecoration: 'line-through' };
const tagSt = 'color:var(--bur);border:var(--size-1) solid var(--bur);border-radius:var(--r-20);padding:var(--sp-2) var(--sp-10)';
const arrow = (side: string) => `position:absolute;top:50%;${side}:8px;transform:translateY(-50%);width:var(--size-34);height:var(--size-34);border-radius:50%;border:none;background:var(--color-rgba-255-255-255-p88);color:var(--bur);font-size:var(--fs-lg);line-height:var(--lh-1);cursor:pointer;box-shadow:var(--shadow-18)`;

@Component({
  selector: 'pk-acc',
  standalone: true,
  imports: [NgIf, NgFor],
  template: `
    <div class="acc" [class.open]="open" (click)="open = !open"><span>{{ title }}</span><span class="chev"><svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6" /></svg></span></div>
    <div class="body" [style.display]="open ? 'block' : 'none'" style="padding:8px 4px 12px;font-size:13px"><ng-content /></div>
  `,
})
export class AccComponent { @Input() title = ''; open = false; }

@Component({
  selector: 'pk-reviews',
  standalone: true,
  imports: [NgIf, NgFor],
  template: `
  <section *ngIf="d && d.count" class="pdp-rev" aria-label="تقييمات العملاء">
    <div class="sec-t"><h2>تقييمات العملاء</h2><span class="tag"><span class="rv-on">{{ stars(d.avg) }}</span> {{ d.avg }} من 5 · {{ d.count }} تقييم</span></div>
    <div *ngFor="let r of d.reviews" class="glass rv-item"><div><b>{{ r.name }}</b> <span class="rv-on" [attr.aria-label]="r.rating + ' من 5'">{{ stars(r.rating) }}</span></div><p *ngIf="r.body">{{ r.body }}</p><p *ngIf="r.reply" class="tag">رد باندا كيدز: {{ r.reply }}</p></div>
  </section>
  `,
})
export class ReviewsComponent implements OnChanges {
  private _rp = repaintSelf();
  @Input() pid!: number;
  d: any = null;
  stars(n: number) { return '★'.repeat(Math.round(n)); }
  ngOnChanges() { fetch('/api/reviews?product_id=' + this.pid).then((r) => r.json()).then((x) => (this.d = x)).catch(() => {}); }
}

@Component({
  selector: 'pk-delivery',
  standalone: true,
  imports: [NgIf],
  template: `
  <div *ngIf="!d" class="glass" style="padding:var(--sp-12) var(--sp-14);margin-top:var(--sp-14);font-size:var(--fs-sm);line-height:var(--lh-2)" id="pdpDel"></div>
  <div *ngIf="d" class="glass" id="pdpDel" style="padding:var(--sp-12) var(--sp-14);margin-top:var(--sp-14);font-size:var(--fs-sm);line-height:var(--lh-2)">
    <div *ngIf="d.min > 0"><b>موعد التوصيل المتوقع: من {{ w.from }} إلى {{ w.to }}</b> <span style="color:var(--mute);font-size:var(--fs-xs)">(أيام عمل)</span></div>
    <div>الشحن: <ng-container *ngIf="gov; else nogov"><ng-container *ngIf="fee != null; else ask"><b *ngIf="freeNote">مجاني</b><b *ngIf="!freeNote">{{ money(fee) }}</b> إلى {{ gov }}</ng-container><ng-template #ask>يُحدَّد عند تأكيد الطلب</ng-template></ng-container><ng-template #nogov><span style="color:var(--mute)">يُحدَّد بعد اختيار المحافظة في صفحة الطلب</span></ng-template><span *ngIf="d.freeOver > 0 && !freeNote" style="color:var(--mute);font-size:var(--fs-xs)"> | شحن مجاني عند الطلب بقيمة تتجاوز {{ money(d.freeOver) }}</span></div>
    <div>الدفع عند الاستلام متاح</div>
    <div>الاستبدال متاح خلال ١٤ يومًا | <a href="/returns" style="color:var(--bur);font-weight:var(--fw-semibold)">سياسة الاستبدال والاسترجاع</a></div>
  </div>
  `,
})
export class DeliveryComponent implements OnInit {
  private _rp = repaintSelf();
  @Input() p: any;
  d: any = null;
  money = money;
  get w() { return deliveryWindow(this.d.min, this.d.max); }
  get gov() { return knownGov(); }
  get fee() { return this.gov ? this.d.fees[this.gov] : null; }
  get freeNote() { return this.d.freeOver > 0 && this.fee != null && (Number(this.p.price) || 0) >= this.d.freeOver; }
  ngOnInit() { deliveryInfo().then((d) => (this.d = d)).catch(() => {}); }
}

@Component({
  selector: 'pk-product',
  standalone: true,
  imports: [NgIf, NgFor, BagComponent, HeartComponent, HeartFillComponent, PriceComponent, ProductCardComponent, AccComponent, ReviewsComponent, DeliveryComponent],
  template: `
  <main class="wrap" id="pdpMain" [style.min-height]="loading || !all ? '100vh' : null">
    <div *ngIf="loading || !all" class="loading">جارٍ تحميل المنتج...</div>
    <div *ngIf="!loading && all && !p" class="empty">هذا المنتج غير موجود. <a href="/shop" style="color:var(--bur)">العودة إلى المتجر</a></div>
    <ng-container *ngIf="!loading && all && p">
      <div class="pdp">
        <div class="ph-wrap">
          <div class="slot" id="pdpImg" style="position:relative;cursor:zoom-in"
            (touchstart)="swX = $event.touches[0].clientX; swY = $event.touches[0].clientY; swiped = false"
            (touchend)="touchEnd($event)"
            (click)="imgClick()">
            <img *ngIf="cur" [src]="imgW(cur, 720)" [alt]="p.name + ' من باندا كيدز مصر'" fetchpriority="high" decoding="async" />
            <ng-container *ngIf="!cur">صورة المنتج</ng-container>
            <ng-container *ngIf="flat.length > 1">
              <button type="button" aria-label="الصورة السابقة" [style]="arrow('right')" (click)="$event.stopPropagation(); navImg(-1)">›</button>
              <button type="button" aria-label="الصورة التالية" [style]="arrow('left')" (click)="$event.stopPropagation(); navImg(1)">‹</button>
            </ng-container>
          </div>
          <div *ngIf="flat.length > 1" style="display:flex;gap:var(--sp-8);margin-top:var(--sp-8);flex-wrap:wrap">
            <img *ngFor="let g of flat" [alt]="p.name + ' - صورة إضافية'" width="64" height="64" loading="lazy" [src]="imgW(g.u, 360)" (click)="pickImg(g.u)" [style]="thumbSt(g.u)" />
          </div>
        </div>
        <div class="info">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:var(--sp-10)">
            <h1>{{ p.name }}</h1>
            <button class="icon-btn fav" [class.on]="on" aria-label="مفضلة" (click)="toggleFav()"><pk-heart-fill *ngIf="on" /><pk-heart *ngIf="!on" /></button>
          </div>
          <div class="ct" style="color:var(--mute);font-size:var(--fs-sm)">{{ p.category || '' }}{{ p.subcategory ? ' / ' + p.subcategory : '' }}<ng-container *ngIf="p.code"> · رمز المنتج: <b style="color:var(--bur)">{{ p.code }}</b></ng-container></div>
          <div *ngIf="p.is_new_arrival || p.is_best_seller || p.is_featured" style="display:flex;gap:var(--sp-6);flex-wrap:wrap;margin-top:var(--sp-6)">
            <span *ngIf="p.is_new_arrival" class="tag" [style]="tagSt">وصل حديثًا</span>
            <span *ngIf="p.is_best_seller" class="tag" [style]="tagSt">الأكثر مبيعًا</span>
            <span *ngIf="p.is_featured" class="tag" [style]="tagSt">مميز</span>
          </div>
          <p *ngIf="p.short_description" style="font-size:var(--fs-sm);margin-top:var(--sp-6)">{{ p.short_description }}</p>
          <div class="pr" id="pdpPrice" style="margin:var(--sp-8) 0 var(--sp-4)"><pk-price [price]="price" [old]="p.old_price" /></div>
          <div #sec>
            <ng-container *ngIf="hasV">
              <b style="font-size:var(--fs-sm)">اللون</b>
              <div class="sz" id="clBox"><button *ngFor="let c of colors" [class.on]="c === selColor" [disabled]="colorStock[c] <= 0" [style]="colorStock[c] <= 0 ? dead : null" (click)="pickColor(c)"><span *ngIf="hexOf(c)" [style]="dotSt(c)"></span>{{ c }}</button></div>
              <b style="font-size:var(--fs-sm)">المقاس</b>
              <div class="sz" id="szBox"><button *ngFor="let s of sizeList" [class.on]="s === size" [disabled]="sizeDead(s)" [style]="sizeDead(s) ? dead : null" (click)="pickSize(s)">{{ s }}</button></div>
            </ng-container>
            <ng-container *ngIf="!hasV && sizes.length">
              <b style="font-size:var(--fs-sm)">المقاس</b>
              <div class="sz" id="szBox"><button *ngFor="let s of sizes" [class.on]="s === size" (click)="sizeSel = s">{{ s }}</button></div>
            </ng-container>
          </div>
          <div id="pdpNote">
            <div *ngIf="isDead" class="oos-note">{{ hasV ? 'هذا المقاس غير متوفر حاليًا بهذا اللون. جرّبوا لونًا آخر أو تواصلوا معنا' : 'نفدت الكمية حاليًا. تواصلوا معنا لمعرفة موعد توفرها' }}</div>
            <div *ngIf="!isDead && stockQty != null && stockQty > 0 && stockQty < 5" class="low-note">الحق، فاضل {{ stockQty }} بس</div>
            <div *ngIf="!isDead && stockQty != null && stockQty >= 5" class="stock-note">{{ stockQty > 20 ? 'متوفر: أكثر من 20 قطعة' : 'متوفر: ' + stockQty + ' قطعة' }}</div>
          </div>
          <div style="display:flex;align-items:center;gap:var(--sp-10);margin-bottom:var(--sp-10)"><b style="font-size:var(--fs-sm)">الكمية</b>
            <div class="qty" style="display:inline-flex"><button (click)="qty = qtyMinus()">−</button><span>{{ q }}</span><button (click)="qty = qtyPlus()">+</button></div>
          </div>
          <button class="btn full" id="addBtn" [disabled]="isDead" [style]="isDead ? 'opacity:.5' : null" (click)="add()"><pk-bag /> أضف إلى السلة</button>
          <a class="btn btn-msgr full" style="margin-top:var(--sp-10);justify-content:center" [href]="MSNGR_WEB" (click)="openMessenger($event)" target="_blank" rel="noopener"><svg style="width:var(--size-18);height:var(--size-18)" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.36 2 2 6.13 2 11.7c0 2.91 1.19 5.44 3.14 7.17.16.14.26.35.26.57l.05 1.78c.02.57.61.94 1.13.71l1.98-.87c.17-.08.36-.09.54-.03.88.24 1.83.37 2.9.37 5.64 0 10-4.13 10-9.7S17.64 2 12 2zm5.98 7.46l-2.94 4.67c-.47.74-1.47.93-2.17.4l-2.34-1.75a.6.6 0 0 0-.72 0l-3.16 2.4c-.42.32-.97-.18-.69-.63l2.94-4.67c.47-.74 1.47-.93 2.17-.4l2.34 1.75c.2.15.51.15.72 0l3.16-2.4c.42-.32.97.18.69.63z" /></svg> اسألوا عن القطعة على ماسنجر{{ p.code ? ' (' + p.code + ')' : '' }}</a>
          <button class="btn ghost full" style="margin-top:var(--sp-10);justify-content:center" (click)="share()">مشاركة المنتج{{ p.code ? ' (' + p.code + ')' : '' }}</button>
          <p *ngIf="descExtra" class="pdp-desc" style="font-size:var(--fs-sm);color:var(--mute);margin:var(--sp-18) 0 var(--sp-18)">{{ descExtra }}</p>
          <section *ngIf="seoCopy" class="pdp-seo" style="margin:var(--sp-10) 0 var(--sp-18)">
            <h2 style="font-size:var(--fs-md);margin:0 0 var(--sp-6)">عن هذا المنتج</h2>
            <p style="font-size:var(--fs-sm);color:var(--mute);margin:0">{{ seoCopy.d }}</p>
            <p style="font-size:var(--fs-sm);margin:var(--sp-8) 0 0"><a href="/toys-egypt" style="color:var(--bur)">ألعاب أطفال في مصر</a> · <a href="/group-games-kids" style="color:var(--bur)">ألعاب جماعية للأطفال</a></p>
          </section>
          <pk-delivery [p]="p" />
          <a *ngIf="sizeList.length" href="/size-guide" style="display:inline-block;margin-top:var(--sp-10);font-size:var(--fs-sm);color:var(--bur);font-weight:var(--fw-semibold)">هل تحتاجون إلى مساعدة في اختيار المقاس؟ اطلعوا على دليل المقاسات</a>
          <div style="margin-top:var(--sp-22)">
            <pk-acc *ngIf="specs.length" title="مواصفات المنتج">
              <table style="width:100%"><tr *ngFor="let k of specs"><td style="color:var(--mute);padding:var(--sp-5) 0;width:45%">{{ specLabels[k] }}</td><td style="padding:var(--sp-5) 0">{{ p[k] }}</td></tr></table>
            </pk-acc>
            <pk-acc *ngIf="gcols.length" title="مقاسات هذا الموديل">
              <table style="width:100%"><tr><th *ngFor="let gc of gcols">{{ gc[1] }}{{ gc[1] === 'المقاس' ? '' : ' (' + (guide[0].unit || 'cm') + ')' }}</th></tr>
                <tr *ngFor="let r of guide"><td *ngFor="let gc of gcols">{{ r[gc[0]] ?? '—' }}</td></tr></table>
              <p *ngIf="guide[0].fit_notes" class="tag" style="margin-top:var(--sp-6)">{{ guide[0].fit_notes }}</p>
            </pk-acc>
          </div>
        </div>
      </div>
      <pk-reviews [pid]="p.id" />
      <div *ngIf="rel.length">
        <div class="sec-t" style="margin-top:var(--sp-26)"><h2>قد يعجبكم أيضًا</h2><a [href]="'/shop?cat=' + enc(p.category)" style="color:var(--bur);font-size:var(--fs-sm);font-weight:var(--fw-semibold)">عرض القسم</a></div>
        <div class="grid"><pk-product-card *ngFor="let x of rel" [p]="x" /></div>
      </div>
      <div *ngIf="zoom" style="position:fixed;inset:0;background:var(--color-rgba-0-0-0-p9);z-index:var(--z-999);display:flex;align-items:center;justify-content:center;padding:var(--sp-16);cursor:zoom-out" (click)="zoom = ''"><img [src]="zoom" style="max-width:100%;max-height:100%;border-radius:var(--r-14);object-fit:contain" alt="" /></div>
      <div class="pdp-bar" [class.pdp-bar-off]="barOff">
        <div class="pdp-bar-chips"><button *ngIf="hasV" type="button" style="display:none"></button><ng-container *ngIf="hasV"><button *ngFor="let c of colors" type="button" class="pdp-chip" [class.on]="c === selColor" [disabled]="colorStock[c] <= 0" (click)="pickColor(c)"><span *ngIf="hexOf(c)" [style]="dotSt(c)"></span>{{ c }}</button></ng-container></div>
        <div class="pdp-bar-chips"><button *ngFor="let s of sizeList" type="button" class="pdp-chip" [class.on]="s === size" [disabled]="barSizeDead(s)" (click)="barPickSize(s)">{{ s }}</button></div>
        <div class="pdp-bar-row">
          <div class="pdp-bar-info"><div class="pdp-bar-pr"><pk-price [price]="price" [old]="p.old_price" /></div><div class="pdp-bar-sel"></div></div>
          <button class="btn" type="button" [disabled]="isDead" [style]="isDead ? 'opacity:.5' : null" (click)="add()">أضف إلى السلة</button>
          <div class="pdp-qty"><button type="button" aria-label="أقل" (click)="qty = qtyMinus()">−</button><span>{{ q }}</span><button type="button" aria-label="أكثر" (click)="qty = qtyPlus()">+</button></div>
        </div>
      </div>
    </ng-container>
  </main>
  `,
})
export class ProductPage implements OnInit, OnDestroy {
  private _rp = repaintSelf();
  id = 0;
  all: any[] | null = null;
  p: any = null;
  loading = true;
  selColor = '';
  sizeSel = '';
  curImg = '';
  qty = 1;
  zoom = '';
  barOff = false;
  swX = 0; swY = 0; swiped = false;
  MSNGR_WEB = MSNGR_WEB;
  openMessenger = openMessenger;
  imgW = imgW;
  arrow = arrow;
  dead = dead;
  tagSt = tagSt;
  specLabels = SPEC_LABELS;
  @ViewChild('sec') sec?: ElementRef;
  private sub$?: Subscription;
  private onScroll = () => this.updBar();
  private lastPid = 0;

  constructor(private route: ActivatedRoute) {}

  get variants() { return (Array.isArray(this.p?.variants) ? this.p.variants : []).filter((v: any) => v && v.color && v.size); }
  get hasV() { return this.variants.length > 0; }
  get sizes() { return Array.isArray(this.p?.sizes) ? this.p.sizes : []; }
  get colorImgs() { return parseJson(this.p?.color_images, {}); }
  get baseImgs() { const a = parseJson(this.p?.images, []); return a.length ? a : (this.p?.image_url ? [this.p.image_url] : []); }
  get colors() { return [...new Set(this.variants.map((v: any) => v.color))] as string[]; }
  get colorStock(): Record<string, number> { const s: Record<string, number> = {}; for (const v of this.variants) s[v.color] = (s[v.color] || 0) + (Number(v.stock) || 0); return s; }
  get oos() { return this.hasV ? this.variants.every((v: any) => Number(v.stock) <= 0) : (this.p?.stock !== null && this.p?.stock !== undefined && Number(this.p?.stock) <= 0); }
  get sizeList() { return (this.hasV ? [...new Set(this.variants.filter((v: any) => v.color === this.selColor).map((v: any) => v.size))] : this.sizes) as string[]; }
  vOf(s: string) { return this.variants.find((x: any) => x.color === this.selColor && x.size === s); }
  get firstLive() { return this.sizeList.find((s) => { const v = this.vOf(s); return v && Number(v.stock) > 0; }); }
  get size() { return this.hasV ? (this.sizeList.includes(this.sizeSel) ? this.sizeSel : (this.firstLive || this.sizeList[0] || '')) : this.sizeSel; }
  get selV() { return this.hasV ? (this.vOf(this.size) || null) : null; }
  get flat(): { u: string; c: string | null }[] {
    const out: { u: string; c: string | null }[] = [], seen = new Set();
    const push = (u: string, c: string | null) => { if (u && !seen.has(u)) { seen.add(u); out.push({ u, c }); } };
    if (this.hasV) this.colors.forEach((c) => (this.colorImgs[c] || []).forEach((u: string) => push(u, c)));
    this.baseImgs.forEach((u: string) => push(u, null));
    return out;
  }
  get cur() { return (this.curImg && this.flat.some((g) => g.u === this.curImg)) ? this.curImg : ((this.selV && this.selV.image_url) || (this.flat[0] || { u: '' }).u || this.p?.image_url || ''); }
  get price() { return (this.selV && this.selV.price_override != null) ? this.selV.price_override : this.p?.price; }
  get isDead() { return this.hasV ? (!this.selV || Number(this.selV.stock) <= 0) : this.oos; }
  get maxQ() { return this.hasV ? Math.max(1, Math.min(20, Number(this.selV ? this.selV.stock : 0))) : (this.p?.stock != null ? Math.max(1, Math.min(20, Number(this.p.stock))) : 20); }
  get q() { return Math.min(this.qty, this.maxQ); }
  get on() { return this.p && favs.has(this.p.id); }
  get specs() { return Object.keys(SPEC_LABELS).filter((k) => this.p?.[k] !== null && this.p?.[k] !== undefined && String(this.p?.[k]).trim() !== '' && String(this.p?.[k]) !== '0'); }
  get guide() { return parseJson(this.p?.size_guide, []); }
  get gcols() { const g = this.guide; return Array.isArray(g) && g.length ? [['size', 'المقاس'], ['chest', 'الصدر'], ['waist', 'الوسط'], ['hip', 'الأرداف'], ['body_length', 'الطول'], ['shoulder', 'الكتف'], ['sleeve_length', 'الكم'], ['inseam', 'الانسيام']].filter(([k]) => g.some((r: any) => r[k] != null && r[k] !== '')) : []; }
  get seoCopy() { return PRODUCT_SEO[this.id]; }
  get stockQty() { return this.hasV ? (this.selV && this.selV.stock != null ? Number(this.selV.stock) : null) : (this.p?.stock != null ? Number(this.p.stock) : null); }
  get rel() {
    if (!this.all || !this.p) return [];
    const liveR = (x: any) => { const s = stockOf(x); return s === null || s > 0; };
    const rankR = (x: any) => (x.subcategory && x.subcategory === this.p.subcategory ? 2 : 0) + (x.category === this.p.category ? 1 : 0);
    const bandR = (x: any) => (this.p.price != null && x.price != null ? Math.abs(x.price - this.p.price) : 1e9);
    return this.all.filter((x) => x.id !== this.p.id && liveR(x)).sort((a, b) => rankR(b) - rankR(a) || bandR(a) - bandR(b)).slice(0, 4);
  }
  get descExtra() {
    if (!this.p) return null;
    const sd = String(this.p.short_description || '').trim(), d = String(this.p.description || '').trim();
    const show = (d && !(sd && (d === sd || d.startsWith(sd)))) || (this.p.description && d.startsWith(sd) && d.length > sd.length);
    if (!show) return null;
    return sd && d.startsWith(sd) ? (d.slice(sd.length).replace(/^[\s.:،\-–]+/, '') || d) : d;
  }

  enc(s: string) { return encodeURIComponent(s || ''); }
  hexOf(c: string) { return (this.variants.find((v: any) => v.color === c) || {}).color_hex; }
  dotSt(c: string) { const hex = this.hexOf(c); return `display:inline-block;width:12px;height:12px;border-radius:50%;background:${hex};border:1px solid var(--line);vertical-align:-1px;margin-left:5px`; }
  thumbSt(u: string) { return 'width:64px;height:64px;object-fit:cover;border-radius:12px;cursor:pointer;border:2px solid ' + (u === this.cur ? 'var(--bur)' : 'transparent'); }
  sizeDead(s: string) { const v = this.vOf(s); return !v || Number(v.stock) <= 0; }
  barSizeDead(s: string) { const v = this.vOf(s); return this.hasV && (!v || Number(v.stock) <= 0); }
  barPickSize(s: string) { if (this.hasV) this.pickSize(s); else this.sizeSel = s; }
  qtyMinus() { return Math.max(1, this.q - 1); }
  qtyPlus() { return Math.min(this.maxQ, this.q + 1); }
  toggleFav() { favs.toggle(this.p.id); }

  pickImg(u: string) {
    this.curImg = u;
    if (this.hasV) { const hit = this.flat.find((g) => g.u === u); if (hit && hit.c && hit.c !== this.selColor) { this.selColor = hit.c; this.sizeSel = ''; } }
  }
  navImg(dir: number) { if (this.flat.length < 2) return; const i = Math.max(0, this.flat.findIndex((g) => g.u === this.cur)); this.pickImg(this.flat[(i + dir + this.flat.length) % this.flat.length].u); }
  pickColor(c: string) { if (this.colorStock[c] <= 0) return; this.selColor = c; this.sizeSel = ''; this.curImg = (this.colorImgs[c] || [])[0] || ''; }
  pickSize(s: string) { const v = this.vOf(s); if (this.hasV && (!v || Number(v.stock) <= 0)) return; this.sizeSel = s; }
  touchEnd(e: TouchEvent) { const dx = e.changedTouches[0].clientX - this.swX, dy = e.changedTouches[0].clientY - this.swY; if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) { this.swiped = true; this.navImg(dx < 0 ? 1 : -1); } }
  imgClick() { if (this.swiped) { this.swiped = false; return; } this.zoom = this.cur; }

  private adding = false;
  async add() {
    if (this.isDead || this.adding) return;
    this.adding = true;
    try { await this.add0(); } finally { this.adding = false; }
  }
  private async add0() {
    const availStock = this.selV && this.selV.stock != null ? Number(this.selV.stock) : stockOf(this.p);
    const avail = availStock == null ? 20 : Math.max(0, Number(availStock) || 0);
    if (avail <= 0) { toast('لا يوجد مخزون متاح حاليًا'); return; }
    if ((Array.isArray(this.p.tags) ? this.p.tags : []).includes('card-only')) { try { const st = await api('/api/settings'); if (!st.xpay) { toast('هذا المنتج متاح بالدفع الإلكتروني فقط، والدفع الإلكتروني غير متاح حاليًا. يرجى المحاولة لاحقًا'); return; } } catch { /* let the server decide */ } }
    const v = this.selV ? { id: this.selV.id, color: this.selV.color, sku: this.selV.sku, price: this.price, image_url: this.selV.image_url || this.cur || (this.colorImgs[this.selColor] || this.baseImgs)[0] || this.p.image_url } : null;
    const r = cart.add({ ...this.p, stock: avail }, this.size, this.q, v);
    if (r.added) {
      track('add_to_cart', String(this.p.id), 'AddToCart', { content_ids: [String(this.p.id)], content_name: this.p.name, value: (Number(this.price) || 0) * r.added, currency: 'EGP' });
      play('add'); toast(r.added < r.requested ? `أُضيف ${r.added} فقط؛ المتاح ${r.max} فقط` : 'تمت الإضافة إلى السلة');
    } else toast(`المتاح ${r.max} فقط وكلها في سلتكم`);
  }
  async share() {
    const text = `${this.p.name}${this.p.code ? ' (الرمز ' + this.p.code + ')' : ''} من باندا كيدز`;
    track('share_product', String(this.p.id));
    if ((navigator as any).share) { try { await (navigator as any).share({ title: this.p.name, text, url: location.href }); return; } catch (e: any) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(text + ' ' + location.href); toast('تم نسخ الرابط'); } catch { toast(text); }
  }

  private updBar() { const el = this.sec?.nativeElement; if (!el) return; this.barOff = el.getBoundingClientRect().top < window.innerHeight * 0.6; }

  private loadProduct() {
    if (!this.all) return;
    this.p = this.all.find((x) => x.id === this.id) || null;
    if (this.p && this.p.id !== this.lastPid) {
      this.lastPid = this.p.id;
      setHead(this.p.name + ' | Panda Kids Store مصر', String(this.p.short_description || this.p.description || (this.p.name + ' من متجر باندا كيدز في مصر. الدفع عند الاستلام.')).slice(0, 180));
      window.scrollTo(0, 0); requestAnimationFrame(() => window.scrollTo(0, 0));
      recent.add(this.p.id); affinity.bump(this.p.category, this.p.subcategory);
      track('product_view', this.p.id + ' ' + this.p.name, 'ViewContent', { content_ids: [String(this.p.id)], content_name: this.p.name, content_type: 'product', value: Number(this.p.price) || 0, currency: 'EGP' });
      document.body.classList.add('has-pdp-bar');
      // initial selection
      const cs = this.colors;
      this.selColor = this.hasV ? (cs.find((c) => this.colorStock[c] > 0) || cs[0]) : '';
      this.sizeSel = this.sizes[0] || '';
      this.curImg = '';
      this.qty = 1;
      this.updBar();
    } else if (!this.p) {
      document.body.classList.remove('has-pdp-bar');
    }
  }

  ngOnInit() {
    this.sub$ = this.route.queryParamMap.subscribe((m) => { this.id = Number(m.get('id')); this.loadProduct(); });
    getProducts().then((all) => { this.all = all; this.loading = false; this.loadProduct(); }).catch(() => { this.loading = false; });
    window.addEventListener('scroll', this.onScroll, { passive: true });
    window.addEventListener('resize', this.onScroll);
  }
  ngOnDestroy() {
    this.sub$?.unsubscribe();
    document.body.classList.remove('has-pdp-bar');
    window.removeEventListener('scroll', this.onScroll);
    window.removeEventListener('resize', this.onScroll);
  }
}
