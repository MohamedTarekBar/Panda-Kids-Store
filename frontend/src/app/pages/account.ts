import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { ApiService, type OrderDto } from '../services/api';

interface UserDto {
  id: string;
  name: string;
  phone: string;
  role: string;
  addresses: { _id: string; label: string; recipient: string; phone: string; governorate: string; address: string }[];
}

const STATUS_LABELS: Record<string, string> = {
  new: 'جديد',
  confirmed: 'مؤكد',
  shipped: 'تم الشحن',
  delivered: 'تم التسليم',
  canceled: 'ملغي',
};

@Component({
  imports: [FormsModule, RouterLink, DatePipe],
  template: `
    <h1>حسابي</h1>
    @if (!user()) {
      <div class="card stack">
        <div class="row" style="justify-content:center">
          <button class="btn-ghost" [disabled]="mode() === 'login'" (click)="mode.set('login')">تسجيل الدخول</button>
          <button class="btn-ghost" [disabled]="mode() === 'register'" (click)="mode.set('register')">حساب جديد</button>
        </div>
        @if (mode() === 'register') {
          <label>الاسم</label>
          <input [(ngModel)]="name" />
        }
        <label>رقم الموبايل</label>
        <input [(ngModel)]="phone" placeholder="01xxxxxxxxx" />
        <label>كلمة المرور</label>
        <input type="password" [(ngModel)]="password" />
        @if (error()) {
          <p class="error">{{ error() }}</p>
        }
        <button class="btn-primary" (click)="submit()">{{ mode() === 'login' ? 'دخول' : 'إنشاء الحساب' }}</button>
      </div>
    } @else {
      <div class="card spread">
        <div><b>{{ user()!.name }}</b><div class="muted">{{ user()!.phone }}</div></div>
        <button class="btn-ghost" (click)="logout()">خروج</button>
      </div>

      <h2>طلباتي</h2>
      @for (o of orders(); track o.id) {
        <div class="card spread">
          <div>
            <b>{{ o.number }}</b>
            <div class="muted" style="font-size:13px">{{ o.placedAt | date: 'mediumDate' }} - {{ o.total }} ج.م</div>
          </div>
          <span class="chip">{{ STATUS_LABELS[o.status] ?? o.status }}</span>
        </div>
      }
      @if (orders().length === 0) {
        <p class="muted">لا توجد طلبات بعد.</p>
      }

      <h2>عناويني</h2>
      @for (a of user()!.addresses; track a._id) {
        <div class="card spread">
          <div>
            <span class="chip">{{ a.label === 'home' ? 'المنزل' : a.label === 'work' ? 'العمل' : 'أخرى' }}</span>
            <b> {{ a.recipient }}</b>
            <div class="muted" style="font-size:13px">{{ a.governorate }} - {{ a.address }}</div>
          </div>
          <button class="btn-danger" (click)="removeAddress(a._id)">حذف</button>
        </div>
      }
      <div class="card stack">
        <b>إضافة عنوان</b>
        <div class="row">
          <select [(ngModel)]="addrLabel" style="width:auto"><option value="home">المنزل</option><option value="work">العمل</option><option value="other">أخرى</option></select>
          <input [(ngModel)]="addrRecipient" placeholder="اسم المستلم" />
          <input [(ngModel)]="addrPhone" placeholder="موبايل المستلم" />
        </div>
        <input [(ngModel)]="addrGov" placeholder="المحافظة" />
        <input [(ngModel)]="addrText" placeholder="العنوان بالتفصيل" />
        <button class="btn-primary" (click)="addAddress()">حفظ العنوان</button>
      </div>
    }
  `,
  styles: ``,
})
export class AccountPage implements OnInit {
  private api = inject(ApiService);
  STATUS_LABELS = STATUS_LABELS;
  mode = signal<'login' | 'register'>('login');
  user = signal<UserDto | null>(null);
  orders = signal<OrderDto[]>([]);
  name = '';
  phone = '';
  password = '';
  error = signal('');
  addrLabel = 'home';
  addrRecipient = '';
  addrPhone = '';
  addrGov = '';
  addrText = '';

  async ngOnInit() {
    if (this.api.isLoggedIn) await this.loadMe();
  }

  async submit() {
    this.error.set('');
    try {
      const path = this.mode() === 'login' ? '/auth/login' : '/auth/register';
      const body: Record<string, string> = { phone: this.phone, password: this.password };
      if (this.mode() === 'register') body['name'] = this.name;
      const res = await this.api.post<{ token: string; user: UserDto }>(path, body);
      this.api.setToken(res.token);
      await this.loadMe();
    } catch (e) {
      this.error.set('تعذر الدخول. تأكد من البيانات.');
    }
  }

  async loadMe() {
    try {
      const res = await this.api.get<{ user: UserDto }>('/auth/me');
      this.user.set(res.user);
      const orders = await this.api.get<{ orders: OrderDto[] }>('/account/orders');
      this.orders.set(orders.orders);
    } catch {
      this.api.setToken('');
    }
  }

  logout() {
    this.api.setToken('');
    this.user.set(null);
    this.orders.set([]);
  }

  async addAddress() {
    const res = await this.api.post<{ addresses: UserDto['addresses'] }>('/account/addresses', {
      label: this.addrLabel,
      recipient: this.addrRecipient,
      phone: this.addrPhone,
      governorate: this.addrGov,
      address: this.addrText,
      notes: '',
      addressType: this.addrLabel === 'other' ? null : this.addrLabel,
      deliveryWindow: '',
    });
    this.user.update((u) => (u ? { ...u, addresses: res.addresses } : u));
  }

  async removeAddress(id: string) {
    const res = await this.api.delete<{ addresses: UserDto['addresses'] }>(`/account/addresses/${id}`);
    this.user.update((u) => (u ? { ...u, addresses: res.addresses } : u));
  }
}
