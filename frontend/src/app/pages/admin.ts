import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../services/api';

interface Dashboard {
  byStatus: { _id: string; n: number; total: number }[];
  todayOrders: number;
  openDisputes: number;
  pendingReviews: number;
  stockIssues: number;
}

interface OrderRow {
  _id: string;
  number: string;
  guest: { name: string; phone: string };
  total: number;
  status: string;
  payment: { method: string; status: string };
  stockIssue: boolean;
  placedAt: string;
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
  imports: [FormsModule, RouterLink],
  template: `
    <h1>لوحة التحكم</h1>
    @if (!loggedIn()) {
      <div class="card stack" style="max-width:420px;margin:auto">
        <label>رقم الموبايل</label>
        <input [(ngModel)]="phone" />
        <label>كلمة المرور</label>
        <input type="password" [(ngModel)]="password" />
        @if (error()) {
          <p class="error">{{ error() }}</p>
        }
        <button class="btn-primary" (click)="login()">دخول الموظفين</button>
      </div>
    } @else {
      @if (dash(); as d) {
        <div class="grid">
          <div class="card" style="text-align:center"><b style="font-size:26px">{{ d.todayOrders }}</b><div class="muted">طلبات آخر ٢٤ ساعة</div></div>
          <div class="card" style="text-align:center"><b style="font-size:26px">{{ d.openDisputes }}</b><div class="muted">نزاعات مفتوحة</div></div>
          <div class="card" style="text-align:center"><b style="font-size:26px">{{ d.pendingReviews }}</b><div class="muted">تقييمات بانتظار المراجعة</div></div>
          <div class="card" style="text-align:center"><b style="font-size:26px;color:var(--danger)">{{ d.stockIssues }}</b><div class="muted">مشاكل مخزون</div></div>
        </div>
      }

      <div class="row" style="margin:16px 0">
        <select [(ngModel)]="statusFilter" (ngModelChange)="loadOrders()" style="width:auto">
          <option value="">كل الحالات</option>
          @for (s of statuses; track s) {
            <option [value]="s">{{ STATUS_LABELS[s] }}</option>
          }
        </select>
        <button class="btn-ghost" (click)="logout()">خروج</button>
      </div>

      <table>
        <thead><tr><th>الطلب</th><th>العميل</th><th>الإجمالي</th><th>الدفع</th><th>الحالة</th><th></th></tr></thead>
        <tbody>
          @for (o of orders(); track o._id) {
            <tr>
              <td>
                {{ o.number }}
                @if (o.stockIssue) {
                  <span class="chip" style="background:var(--danger);color:#fff">مخزون!</span>
                }
              </td>
              <td>{{ o.guest.name }}<br /><span class="muted" style="font-size:12px">{{ o.guest.phone }}</span></td>
              <td>{{ o.total }} ج.م</td>
              <td>{{ o.payment.method }} / {{ o.payment.status }}</td>
              <td><span class="chip">{{ STATUS_LABELS[o.status] ?? o.status }}</span></td>
              <td><a [routerLink]="['/admin/orders', o._id]">فتح</a></td>
            </tr>
          }
        </tbody>
      </table>
    }
  `,
  styles: ``,
})
export class AdminPage implements OnInit {
  private api = inject(ApiService);
  STATUS_LABELS = STATUS_LABELS;
  statuses = Object.keys(STATUS_LABELS);
  loggedIn = signal(false);
  phone = '';
  password = '';
  error = signal('');
  dash = signal<Dashboard | null>(null);
  orders = signal<OrderRow[]>([]);
  statusFilter = '';

  async ngOnInit() {
    if (this.api.isLoggedIn) {
      try {
        await this.loadAll();
        this.loggedIn.set(true);
      } catch {
        /* not staff */
      }
    }
  }

  async login() {
    this.error.set('');
    try {
      const res = await this.api.post<{ token: string; user: { role: string } }>('/auth/login', {
        phone: this.phone,
        password: this.password,
      });
      if (!['support', 'admin', 'owner'].includes(res.user.role)) {
        this.error.set('هذا الحساب ليس حساب موظفين');
        return;
      }
      this.api.setToken(res.token);
      await this.loadAll();
      this.loggedIn.set(true);
    } catch {
      this.error.set('بيانات الدخول غير صحيحة');
    }
  }

  async loadAll() {
    const [d, o] = await Promise.all([
      this.api.get<Dashboard>('/admin/dashboard'),
      this.api.get<{ orders: OrderRow[] }>(`/admin/orders${this.statusFilter ? `?status=${this.statusFilter}` : ''}`),
    ]);
    this.dash.set(d);
    this.orders.set(o.orders);
  }

  async loadOrders() {
    const o = await this.api.get<{ orders: OrderRow[] }>(`/admin/orders${this.statusFilter ? `?status=${this.statusFilter}` : ''}`);
    this.orders.set(o.orders);
  }

  logout() {
    this.api.setToken('');
    this.loggedIn.set(false);
  }
}
