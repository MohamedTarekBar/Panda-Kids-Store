import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { ApiService } from '../services/api';

interface Order360 {
  order: {
    _id: string;
    number: string;
    guest: { name: string; phone: string };
    items: { name: string; qty: number; price: number }[];
    subtotal: number;
    shippingFee: number;
    discount: number;
    total: number;
    status: string;
    payment: { method: string; status: string; reference: string; instructions: string };
    address: Record<string, string>;
    timeline: { status: string; at: string; by: string; note: string }[];
    contactLog: { channel: string; at: string; by: string; note: string }[];
    stockIssue: boolean;
    stockDeducted: boolean;
  };
  disputes: { _id: string; type: string; status: string; reason: string }[];
  stockMovements: { product: { name: string }; delta: number; before: number; after: number; trigger: string; createdAt: string }[];
}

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
  imports: [FormsModule, RouterLink, DatePipe],
  template: `
    @if (data(); as d) {
      <p><a routerLink="/admin">← كل الطلبات</a></p>
      <div class="card stack">
        <div class="spread">
          <h2 style="margin:0">{{ d.order.number }}</h2>
          <span class="chip">{{ STATUS_LABELS[d.order.status] ?? d.order.status }}</span>
        </div>
        <div><b>{{ d.order.guest.name }}</b> - {{ d.order.guest.phone }}</div>
        <div class="muted">{{ d.order.address['governorate'] }} - {{ d.order.address['address'] }}</div>
        @if (d.order.stockIssue) {
          <p class="error">⚠️ المخزون لا يكفي لهذا الطلب - راجع المخزون ثم أعد المحاولة</p>
        }
        <table>
          <thead><tr><th>المنتج</th><th>الكمية</th><th>السعر</th></tr></thead>
          <tbody>
            @for (i of d.order.items; track i.name) {
              <tr><td>{{ i.name }}</td><td>{{ i.qty }}</td><td>{{ i.price }} ج.م</td></tr>
            }
          </tbody>
        </table>
        <div class="spread"><span>منتجات {{ d.order.subtotal }} + شحن {{ d.order.shippingFee }} - خصم {{ d.order.discount }}</span><b class="price">{{ d.order.total }} ج.م</b></div>
        <div>الدفع: <b>{{ d.order.payment.method }}</b> ({{ d.order.payment.status }}) @if (d.order.payment.reference) { - مرجع: {{ d.order.payment.reference }} }</div>

        <div class="row" style="flex-wrap:wrap">
          @for (s of nextStatuses(d.order.status); track s) {
            <button class="btn-primary" (click)="setStatus(s)">{{ STATUS_LABELS[s] }}</button>
          }
          @if (d.order.payment.method !== 'cod' && d.order.payment.status !== 'paid') {
            <button class="btn-ghost" (click)="markPaid()">تأكيد الدفع يدويًا</button>
          }
          @if (d.order.stockIssue) {
            <button class="btn-ghost" (click)="retryStock()">إعادة خصم المخزون</button>
          }
        </div>
        @if (error()) {
          <p class="error">{{ error() }}</p>
        }
        @if (info()) {
          <p class="ok">{{ info() }}</p>
        }
      </div>

      <div class="card stack">
        <b>سجل التواصل مع العميل</b>
        @for (c of d.order.contactLog; track c.at) {
          <div class="row"><span class="chip">{{ c.channel === 'call' ? 'مكالمة' : 'واتساب' }}</span><span class="muted" style="font-size:12px">{{ c.at | date: 'short' }} - {{ c.by }}</span><span>{{ c.note }}</span></div>
        }
        <div class="row">
          <select [(ngModel)]="contactChannel" style="width:auto"><option value="call">مكالمة</option><option value="whatsapp">واتساب</option></select>
          <input [(ngModel)]="contactNote" placeholder="ملاحظة" />
          <button class="btn-primary" (click)="logContact()">تسجيل</button>
        </div>
        <p class="muted" style="font-size:12px">طلبات الدفع عند الاستلام لا تُشحن قبل تسجيل تواصل مع العميل.</p>
      </div>

      <div class="card stack">
        <b>الجدول الزمني</b>
        @for (t of d.order.timeline; track t.at) {
          <div class="row"><span class="chip">{{ STATUS_LABELS[t.status] ?? t.status }}</span><span class="muted" style="font-size:12px">{{ t.at | date: 'short' }} - {{ t.by }}</span><span>{{ t.note }}</span></div>
        }
      </div>

      @if (d.stockMovements.length) {
        <div class="card stack">
          <b>حركات المخزون</b>
          @for (m of d.stockMovements; track m.createdAt) {
            <div class="row"><span>{{ m.product?.name }}</span><span class="price">{{ m.delta > 0 ? '+' : '' }}{{ m.delta }}</span><span class="muted" style="font-size:12px">{{ m.before }} ← {{ m.after }} ({{ m.trigger }})</span></div>
          }
        </div>
      }

      @if (d.disputes.length) {
        <div class="card stack">
          <b>النزاعات</b>
          @for (x of d.disputes; track x._id) {
            <div class="row"><span class="chip">{{ x.type }}</span><span>{{ x.reason }}</span><span class="muted">{{ x.status }}</span></div>
          }
        </div>
      }
    }
  `,
  styles: ``,
})
export class AdminOrderPage implements OnInit {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  STATUS_LABELS = STATUS_LABELS;
  data = signal<Order360 | null>(null);
  error = signal('');
  info = signal('');
  contactChannel: 'call' | 'whatsapp' = 'call';
  contactNote = '';
  private id = '';

  async ngOnInit() {
    this.id = this.route.snapshot.paramMap.get('id')!;
    await this.load();
  }

  async load() {
    this.data.set(await this.api.get<Order360>(`/admin/orders/${this.id}`));
  }

  nextStatuses(current: string): string[] {
    const flow: Record<string, string[]> = {
      new: ['confirmed', 'canceled'],
      confirmed: ['shipped', 'canceled'],
      shipped: ['delivered', 'returned_shipment'],
      delivered: [],
      canceled: [],
    };
    return flow[current] ?? [];
  }

  async setStatus(status: string) {
    this.error.set('');
    this.info.set('');
    try {
      const res = await this.api.patch<{ stock: { action: string } }>(`/admin/orders/${this.id}/status`, { status });
      this.info.set(`تم التحديث (المخزون: ${res.stock.action})`);
      await this.load();
    } catch (e: unknown) {
      const err = e as { error?: { error?: string } };
      this.error.set(err.error?.error === 'contact_required' ? 'سجّل تواصلًا مع العميل أولًا قبل الشحن' : 'تعذر التحديث');
    }
  }

  async markPaid() {
    await this.api.post(`/admin/orders/${this.id}/mark-paid`, {});
    await this.load();
  }

  async retryStock() {
    await this.api.post(`/admin/orders/${this.id}/retry-stock`, {});
    await this.load();
  }

  async logContact() {
    await this.api.post(`/admin/orders/${this.id}/contact-log`, { channel: this.contactChannel, note: this.contactNote });
    this.contactNote = '';
    await this.load();
  }
}
