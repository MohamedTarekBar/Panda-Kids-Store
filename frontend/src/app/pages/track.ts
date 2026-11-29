import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { ApiService, type OrderDto } from '../services/api';

const STATUS_LABELS: Record<string, string> = {
  new: 'جديد',
  confirmed: 'مؤكد',
  shipped: 'تم الشحن',
  delivered: 'تم التسليم',
  canceled: 'ملغي',
  returned_shipment: 'مرتجع شحنة',
  returned_customer: 'مرتجع عميل',
};

@Component({
  imports: [FormsModule, DatePipe],
  template: `
    <h1>تتبع الطلب</h1>
    <div class="card stack">
      <label>رقم الطلب</label>
      <input [(ngModel)]="number" placeholder="P-20261129-0001" />
      <label>رقم الموبايل</label>
      <input [(ngModel)]="phone" placeholder="01xxxxxxxxx" />
      <button class="btn-primary" (click)="track()">تتبع</button>
      @if (error()) {
        <p class="error">لم يتم العثور على الطلب. تأكد من الرقم ورقم الموبايل.</p>
      }
    </div>

    @if (order(); as o) {
      <div class="card stack" style="margin-top:14px">
        <div class="spread"><b>{{ o.number }}</b><span class="chip">{{ STATUS_LABELS[o.status] ?? o.status }}</span></div>
        <div class="spread"><span>الإجمالي</span><b class="price">{{ o.total }} ج.م</b></div>
        <div><span class="muted">طريقة الدفع:</span> {{ o.payment.method }}</div>

        @if (o.payment.status === 'pending_fawry') {
          <div class="fawry">
            <b>الدفع عبر فوري</b>
            <p>{{ o.payment.instructions }}</p>
            <p>رقم المرجع: <b>{{ o.payment.reference }}</b></p>
          </div>
        }
        @if (o.payment.status === 'awaiting' && o.payment.redirectUrl) {
          <a [href]="o.payment.redirectUrl" class="btn-primary" style="display:inline-block;text-decoration:none">إكمال الدفع</a>
        }
        @if (o.payment.status === 'paid') {
          <p class="ok">تم الدفع ✅</p>
        }

        <h3>مراحل الطلب</h3>
        @for (t of o.timeline; track t.at) {
          <div class="row">
            <span class="chip">{{ STATUS_LABELS[t.status] ?? t.status }}</span>
            <span class="muted" style="font-size:13px">{{ t.at | date: 'short' }}</span>
            <span>{{ t.note }}</span>
          </div>
        }
      </div>
    }
  `,
  styles: `
    .fawry { background: #0070ba; color: #fff; border-radius: 14px; padding: 14px; }
    .fawry b { color: #ffc531; }
  `,
})
export class TrackPage implements OnInit {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  STATUS_LABELS = STATUS_LABELS;
  number = '';
  phone = '';
  order = signal<OrderDto | null>(null);
  error = signal(false);

  ngOnInit() {
    this.number = this.route.snapshot.paramMap.get('number') ?? '';
  }

  async track() {
    this.error.set(false);
    this.order.set(null);
    try {
      const res = await this.api.get<{ order: OrderDto }>(`/orders/track/${this.number}?phone=${this.phone}`);
      this.order.set(res.order);
    } catch {
      this.error.set(true);
    }
  }
}
