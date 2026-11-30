import { repaintSelf } from '../lib/repaint';
// Product card + price, ported 1:1 from the live store's src/components/Card.jsx.
import { Component, Input } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { cart, favs, imgProps, lowStockLeft, money, parseJson, stockOf, toast } from '../lib/lm';
import { play } from '../lib/fx';
import { IconPipe } from '../lib/icons';

@Component({
  selector: 'pk-price',
  standalone: true,
  template: `
    <span class="price-now">{{ money(price) }}</span>
    <span *ngIf="off > 0" class="price-old">{{ money(old) }}</span>
    <span *ngIf="off >= 5" class="price-off">خصم {{ off }}%</span>
  `,
})
export class PriceComponent {
  private _rp = repaintSelf();
  @Input() price: any;
  @Input() old: any;
  money = money;
  get off() { return this.old && Number(this.old) > Number(this.price) ? Math.round(((this.old - this.price) / this.old) * 100) : 0; }
}

@Component({
  selector: 'pk-product-card',
  standalone: true,
  imports: [NgFor, NgIf, PriceComponent, IconPipe],
  template: `
  <div class="glass pcard" (click)="open($event)">
    <div class="ph-wrap">
      <a class="slot" [href]="href">
        <img *ngIf="photo" [src]="ip.src" [attr.srcset]="ip.srcset || null" [attr.sizes]="ip.sizes || null" [attr.width]="ip.width || null" [attr.height]="ip.height || null" [attr.decoding]="ip.decoding || null" [alt]="p.name + ' | باندا كيدز مصر'" [attr.loading]="eager ? null : 'lazy'" [attr.fetchpriority]="eager ? 'high' : null" />
        <ng-container *ngIf="!photo">صورة المنتج</ng-container>
      </a>
      <div *ngIf="oos || hot" class="pc-badges">
        <span *ngIf="oos" class="oos-badge">نفدت الكمية</span>
        <span *ngIf="hot" class="hot-badge">الأكثر مبيعًا</span>
      </div>
      <button class="icon-btn fav" [class.on]="on" aria-label="مفضلة" (click)="toggleFav($event)">
        <span [innerHTML]="(on ? 'heartFill' : 'heart') | icon"></span>
      </button>
    </div>
    <a [href]="href" class="nm">{{ p.name }}</a>
    <div *ngIf="low && !oos" class="low-txt"><i aria-hidden="true"></i>الحق، فاضل {{ low }} بس</div>
    <div class="ct">{{ p.subcategory || p.category || '' }}<span *ngIf="p.code" style="color:var(--mute)"> · {{ p.code }}</span></div>
    <div *ngIf="colors.length > 0" style="display:flex;gap:var(--sp-8);margin:var(--sp-4) 0 var(--sp-6)">
      <button type="button" *ngFor="let c of colors" class="cdot" [class.on]="dot === c[0]" [attr.aria-label]="c[0]" [title]="c[0]" [style.background]="c[1] || '#ccc'" (click)="pickDot($event, c)"></button>
    </div>
    <div class="prrow">
      <div class="pr"><pk-price [price]="p.price" [old]="p.old_price" /></div>
      <button *ngIf="!oos" type="button" class="qadd" [class.ok]="added" (click)="quickAdd($event)" [title]="needsPick ? 'اختر الخيارات' : 'أضف إلى السلة'" [attr.aria-label]="(needsPick ? 'اختر خيارات ' : 'أضف ') + p.name + (needsPick ? '' : ' إلى السلة')"><span [innerHTML]="(added ? 'check' : 'bag') | icon"></span></button>
    </div>
  </div>
  `,
})
export class ProductCardComponent {
  private _rp = repaintSelf();
  @Input() p: any = {};
  @Input() eager = false;
  shown: string | null = null;
  dot: string | null = null;
  added = false;

  get href() { return '/product?id=' + this.p.id; }
  get st() { return stockOf(this.p); }
  get oos() { const st = this.st; return st !== null && st <= 0; }
  get hot() { return !this.oos && !!this.p.is_best_seller; }
  get low() { return !this.oos && lowStockLeft(this.p); }
  get on() { return favs.has(this.p.id); }
  get colors(): [string, string][] {
    const m = new Map<string, string>();
    for (const v of (Array.isArray(this.p.variants) ? this.p.variants : [])) if (v && v.color && v.color !== 'أساسي' && !m.has(v.color)) m.set(v.color, v.color_hex);
    return [...m.entries()].slice(0, 5);
  }
  get sizesArr(): string[] { return Array.isArray(this.p.sizes) ? this.p.sizes.filter(Boolean) : []; }
  get vs(): any[] { return Array.isArray(this.p.variants) ? this.p.variants : []; }
  get needsPick() { return this.sizesArr.length > 1 || this.vs.length > 1 || this.vs.some((v) => v && ((v.size && v.size !== 'أساسي') || (v.color && v.color !== 'أساسي'))); }
  get photo() { return this.shown || this.p.image_url; }
  get ip(): any { return this.shown ? { src: this.shown.startsWith('/api/img/') ? this.shown + '?w=720' : this.shown } : imgProps(this.photo); }

  toggleFav(e: Event) { e.preventDefault(); e.stopPropagation(); favs.toggle(this.p.id); }
  open(e: Event) { if (!(e.target as HTMLElement).closest('a,button')) location.href = this.href; }
  pickDot(e: Event, c: [string, string]) {
    e.preventDefault(); e.stopPropagation();
    const ci = parseJson(this.p.color_images, {});
    const u = (ci[c[0]] || [])[0]; if (u) this.shown = u; this.dot = c[0];
  }
  quickAdd(e: Event) {
    e.preventDefault(); e.stopPropagation();
    if (this.needsPick) { location.href = this.href; return; }
    const r = cart.add(this.p, this.sizesArr[0] || '', 1, null);
    if (!r.added) { toast(`المتاح ${r.max} فقط وكلها في سلتكم`); return; }
    play('add'); toast('تمت الإضافة إلى السلة');
    this.added = true; setTimeout(() => (this.added = false), 1400);
    try {
      const card = (e.currentTarget as HTMLElement).closest('.pcard'), img = card && card.querySelector('.slot img');
      const tgt = [...document.querySelectorAll('a[href="/cart"]')].find((a) => a.getBoundingClientRect().width > 0);
      if (img && tgt && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        const a = img.getBoundingClientRect(), b = tgt.getBoundingClientRect();
        const f = document.createElement('img'); f.src = (img as HTMLImageElement).currentSrc || (img as HTMLImageElement).src; f.className = 'fly-img';
        f.style.cssText = `left:${a.left}px;top:${a.top}px;width:${a.width}px;height:${a.height}px`;
        document.body.appendChild(f);
        const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
        const an = f.animate([{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${dx * 0.6}px,${dy * 0.5 - 40}px) scale(.45)`, opacity: .95, offset: .5 }, { transform: `translate(${dx}px,${dy}px) scale(.05)`, opacity: .3 }], { duration: 700, easing: 'cubic-bezier(.5,0,.75,.4)' });
        an.onfinish = () => { f.remove(); tgt.classList.remove('cart-bump'); void (tgt as HTMLElement).offsetWidth; tgt.classList.add('cart-bump'); setTimeout(() => tgt.classList.remove('cart-bump'), 600); };
      }
    } catch { /* animation is optional */ }
  }
}
