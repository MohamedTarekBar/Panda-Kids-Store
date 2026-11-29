import { Component, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ApiService, type OrderDto } from '../services/api';
import { CartService } from '../services/cart';

interface Quote {
  subtotal: number;
  shippingFee: number;
  discount: number;
  total: number;
  couponCode: string;
  paymentMethods: { method: string; available: boolean; reason?: string }[];
}

const METHOD_LABELS: Record<string, string> = {
  cod: 'الدفع عند الاستلام',
  card: 'بطاقة بنكية',
  fawry: 'فوري باي',
  valu: 'valU بالتقسيط',
};

@Component({
  imports: [FormsModule, RouterLink],
  template: `
    <h1>إتمام الطلب</h1>
    @if (cart.lines().length === 0 && !placed()) {
      <p class="muted">السلة فارغة. <a routerLink="/products">تصفح المنتجات</a></p>
    }

    @if (placed(); as order) {
      <div class="card done">
        <h2>تم استلام طلبك 🎉</h2>
        <p>رقم الطلب: <b class="price">{{ order.number }}</b></p>
        @if (order.payment.instructions) {
          <p>{{ order.payment.instructions }}</p>
        }
        @if (order.payment.redirectUrl) {
          <a [href]="order.payment.redirectUrl" class="btn-primary" style="display:inline-block;text-decoration:none">إكمال الدفع</a>
        }
        <a [routerLink]="['/track', order.number]" class="btn-ghost" style="display:inline-block;text-decoration:none;margin-top:10px">تتبع الطلب</a>
      </div>
    } @else if (step() === 1) {
      <div class="card stack">
        <h2>١- بيانات التوصيل</h2>
        <label>الاسم</label>
        <input [(ngModel)]="name" />
        <label>رقم الموبايل</label>
        <input [(ngModel)]="phone" placeholder="01xxxxxxxxx" />
        <label>المحافظة</label>
        <select [(ngModel)]="governorate" (ngModelChange)="quote()">
          <option>القاهرة</option>
          <option>الجيزة</option>
          <option>الإسكندرية</option>
          <option>أسوان</option>
        </select>
        <label>العنوان بالتفصيل</label>
        <textarea [(ngModel)]="address" rows="2"></textarea>
        <label>ملاحظات (اختياري)</label>
        <input [(ngModel)]="notes" />
        <button class="btn-primary" [disabled]="!validStep1()" (click)="step.set(2)">متابعة للمراجعة</button>
      </div>
    } @else {
      <div class="card stack">
        <h2>٢- المراجعة والدفع</h2>
        @for (l of cart.lines(); track l.productId) {
          <div class="spread"><span>{{ l.name }} × {{ l.qty }}</span><span>{{ l.price * l.qty }} ج.م</span></div>
        }
        <label>كوبون خصم (اختياري)</label>
        <div class="row">
          <input [(ngModel)]="coupon" placeholder="WELCOME10" />
          <button class="btn-ghost" (click)="quote()">تطبيق</button>
        </div>
        @if (quoteError()) {
          <p class="error">{{ quoteError() }}</p>
        }
        @if (q(); as quote) {
          <hr />
          <div class="spread"><span>المنتجات</span><span>{{ quote.subtotal }} ج.م</span></div>
          <div class="spread"><span>الشحن</span><span>{{ quote.shippingFee }} ج.م</span></div>
          @if (quote.discount > 0) {
            <div class="spread ok"><span>خصم {{ quote.couponCode }}</span><span>-{{ quote.discount }} ج.م</span></div>
          }
          <div class="spread"><b>الإجمالي</b><b class="price">{{ quote.total }} ج.م</b></div>
          <h3>طريقة الدفع</h3>
          @for (m of quote.paymentMethods; track m.method) {
            <label class="row method" [class.off]="!m.available">
              <input type="radio" name="pm" [value]="m.method" [(ngModel)]="method" [disabled]="!m.available" style="width:auto" />
              {{ METHOD_LABELS[m.method] }}
              @if (!m.available) {
                <span class="muted" style="font-size:12px">(غير متاحة لهذا الطلب)</span>
              }
            </label>
          }
        }
        <div class="row">
          <button class="btn-ghost" (click)="step.set(1)">رجوع</button>
          <button class="btn-primary" [disabled]="placing() || !q()" (click)="place()">تأكيد الطلب</button>
        </div>
        @if (error()) {
          <p class="error">{{ error() }}</p>
        }
      </div>
    }
  `,
  styles: `
    .done { text-align: center; }
    .method { border: 1.5px solid var(--line); border-radius: 12px; padding: 10px; }
    .method.off { opacity: 0.5; }
  `,
})
export class CheckoutPage implements OnInit {
  cart = inject(CartService);
  private api = inject(ApiService);
  private router = inject(Router);
  METHOD_LABELS = METHOD_LABELS;

  step = signal(1);
  name = '';
  phone = '';
  governorate = 'القاهرة';
  address = '';
  notes = '';
  coupon = '';
  method = 'cod';
  q = signal<Quote | null>(null);
  quoteError = signal('');
  error = signal('');
  placing = signal(false);
  placed = signal<OrderDto | null>(null);

  async ngOnInit() {
    await this.quote();
  }

  validStep1() {
    return this.name.trim().length >= 2 && /^01\d{9}$/.test(this.phone.trim()) && this.address.trim().length >= 3;
  }

  async quote() {
    this.quoteError.set('');
    try {
      const res = await this.api.post<Quote & { couponReason?: string }>('/checkout/quote', {
        items: this.cart.lines().map((l) => ({ productId: l.productId, qty: l.qty })),
        couponCode: this.coupon || undefined,
        governorate: this.governorate,
        phone: this.phone || undefined,
      });
      this.q.set(res);
      if (this.coupon && !res.couponCode) this.quoteError.set('الكوبون غير صالح لهذا الطلب');
      const methods = res.paymentMethods.filter((m) => m.available);
      if (!methods.some((m) => m.method === this.method)) this.method = methods[0]?.method ?? 'cod';
    } catch {
      this.q.set(null);
    }
  }

  async place() {
    this.placing.set(true);
    this.error.set('');
    try {
      const res = await this.api.post<{ ok: boolean; order: OrderDto }>('/orders', {
        items: this.cart.lines().map((l) => ({ productId: l.productId, qty: l.qty })),
        couponCode: this.coupon || undefined,
        customerName: this.name,
        phone: this.phone,
        address: {
          recipient: this.name,
          phone: this.phone,
          governorate: this.governorate,
          address: this.address,
          notes: this.notes,
          addressType: 'home',
          deliveryWindow: '',
        },
        paymentMethod: this.method,
      });
      this.cart.clear();
      this.placed.set(res.order);
    } catch (e) {
      this.error.set('تعذر إتمام الطلب، حاول مرة أخرى.');
    } finally {
      this.placing.set(false);
    }
  }
}
