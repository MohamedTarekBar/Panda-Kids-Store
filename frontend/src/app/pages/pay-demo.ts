import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApiService } from '../services/api';

/** Demo payment gateway page (development only): simulates the provider callback. */
@Component({
  imports: [RouterLink],
  template: `
    <div class="card demo">
      <h1>بوابة دفع تجريبية</h1>
      <p class="muted">هذه صفحة محاكاة لبوابة الدفع (بيئة التطوير فقط). الطلب: <b>{{ number }}</b></p>
      @if (done()) {
        <p class="ok">{{ message() }}</p>
        <a [routerLink]="['/track', number]" class="btn-primary" style="display:inline-block;text-decoration:none">تتبع الطلب</a>
      } @else {
        <div class="row" style="justify-content:center">
          <button class="btn-primary" (click)="pay('paid')">محاكاة دفع ناجح</button>
          <button class="btn-danger" (click)="pay('failed')">محاكاة فشل الدفع</button>
        </div>
      }
    </div>
  `,
  styles: `
    .demo { text-align: center; margin-top: 40px; }
  `,
})
export class PayDemoPage {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  number = this.route.snapshot.paramMap.get('number') ?? '';
  done = signal(false);
  message = signal('');

  async pay(result: 'paid' | 'failed') {
    await this.api.post(`/dev/demo-pay/${this.number}`, { result });
    this.message.set(result === 'paid' ? 'تم الدفع بنجاح ✅' : 'فشل الدفع');
    this.done.set(true);
  }
}
