import { repaintSelf } from '../lib/repaint';
// Affiliate page, ported 1:1 from the live store's src/pages/Aff.jsx.
import { Component, Input, OnInit } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { api, money, store, toast } from '../lib/lm';
import { setHead } from '../lib/data';

const fld = 'width:100%;padding:var(--sp-12) var(--sp-14);border-radius:var(--r-14);border:var(--size-1) solid var(--line);background:var(--card);outline:none;margin-top:var(--sp-6)';
const copy = (t: string) => { try { navigator.clipboard.writeText(t); toast('تم النسخ'); } catch { toast(t); } };
const STX: Record<string, string> = { pending: 'قيد المراجعة', active: 'مفعّل', paused: 'متوقف مؤقتًا', banned: 'موقوف' };

@Component({
  selector: 'pk-aff-dash',
  standalone: true,
  imports: [NgIf, NgFor],
  template: `
  <div *ngIf="err" class="glass" style="padding:var(--sp-18)">{{ err }} <button class="btn ghost" (click)="onOut()">رجوع</button></div>
  <div *ngIf="!err && !d" class="glass" style="padding:var(--sp-18)">جارٍ التحميل...</div>
  <div *ngIf="!err && d" class="glass" style="padding:var(--sp-18)">
    <h3 style="margin-top:0">مرحبًا {{ d.name }}</h3>
    <p class="tag">الحالة: <b>{{ STX[d.status] || d.status }}</b>{{ d.status === 'pending' ? ' — يعمل الرابط والكود بعد تفعيل الحساب من الإدارة.' : '' }}</p>
    <div style="margin:var(--sp-10) 0"><div class="tag">الرابط الشخصي</div><div style="direction:ltr;word-break:break-all;font-weight:700">{{ link }}</div><button class="btn ghost" (click)="copy(link)">نسخ الرابط</button></div>
    <div style="margin:var(--sp-10) 0"><div class="tag">الكود عند الدفع</div><div style="direction:ltr;font-weight:700;font-size:var(--fs-lg)">{{ d.code }}</div><button class="btn ghost" (click)="copy(d.code)">نسخ الكود</button></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-8);margin-top:var(--sp-12)">
      <div class="glass" style="padding:var(--sp-10);text-align:center" *ngFor="let kv of stats"><div class="tag">{{ kv[0] }}</div><b>{{ kv[1] }}</b></div>
    </div>
    <p class="tag" style="margin-top:var(--sp-12)">تُحتسب العمولة على قيمة المنتجات بعد الخصم (بدون الشحن)، وتُعتمد بعد تسليم الطلب وتحصيله. لا تظهر لكم أي بيانات عن العملاء.</p>
    <button class="btn ghost" (click)="onOut()">خروج</button>
  </div>
  `,
})
export class AffDashComponent implements OnInit {
  private _rp = repaintSelf();
  @Input() token = '';
  @Input() onOut: () => void = () => {};
  d: any = null;
  err = '';
  STX = STX;
  copy = copy;
  get link() { return location.origin + '/r/' + this.d.code; }
  get stats() { const d = this.d; return [['الزيارات', d.clicks], ['الطلبات', d.orders], ['المُسلَّمة', d.delivered], ['نسبة العمولة', d.rate + '%'], ['معلّقة', money(d.pending)], ['معتمدة', money(d.approved)], ['مدفوعة', money(d.paid)]]; }
  ngOnInit() { api('/api/aff/me?token=' + encodeURIComponent(this.token)).then((d) => (this.d = d)).catch(() => (this.err = 'تعذّر تحميل البيانات. يرجى التأكد من الرابط.')); }
}

@Component({
  selector: 'pk-aff',
  standalone: true,
  imports: [NgIf, AffDashComponent],
  template: `
  <main class="wrap" style="max-width:var(--size-640)">
    <div class="glass page-body" style="padding:var(--sp-22);margin-top:var(--sp-18)">
      <h2 style="margin-top:0">كونوا مسوّقين مع باندا كيدز</h2>
      <p>شاركوا رابطكم أو كودكم مع الأصدقاء وجروبات الواتساب، واكسبوا عمولة على كل طلب يتم تسليمه وتحصيله.</p>
      <ul><li>عمولة {{ info ? info.rate + '%' : '10%' }} على قيمة المنتجات (بدون الشحن).</li><li>تُعتمد العمولة بعد تسليم الطلب فقط، وتُلغى مع الإلغاء أو المرتجع.</li><li>الحد الأدنى للسحب {{ info ? info.min_payout : 100 }} ج.م، ويُدفع يدويًا على فودافون كاش أو إنستاباي.</li><li>لا يمكن استخدام الكود على الطلبات الشخصية.</li></ul>
    </div>
    <div style="margin-top:var(--sp-14)">
      <pk-aff-dash *ngIf="token" [token]="token" [onOut]="out" />
      <form *ngIf="!token" class="glass" style="padding:var(--sp-18)" (submit)="submit($event)">
        <h3 style="margin-top:0">سجّلوا الآن</h3>
        <label>الاسم<input [style]="fld" required [value]="f.name" (input)="f.name = inp($event)" maxlength="80" /></label>
        <label style="display:block;margin-top:var(--sp-10)">رقم الموبايل<input [style]="fld" required inputmode="tel" [value]="f.phone" (input)="f.phone = inp($event)" maxlength="20" /></label>
        <label style="display:block;margin-top:var(--sp-10)">المحفظة لاستلام العمولة<select [style]="fld" [value]="f.wallet_type" (change)="f.wallet_type = inp($event)"><option value="vodafone_cash">فودافون كاش</option><option value="instapay">إنستاباي</option></select></label>
        <label style="display:block;margin-top:var(--sp-10)">رقم المحفظة<input [style]="fld" required inputmode="tel" [value]="f.wallet_number" (input)="f.wallet_number = inp($event)" maxlength="40" /></label>
        <label style="display:block;margin-top:var(--sp-10)">أين ستشاركون؟ (اختياري)<input [style]="fld" [value]="f.channel" (input)="f.channel = inp($event)" maxlength="120" placeholder="جروب واتساب، إنستجرام..." /></label>
        <input name="website" tabindex="-1" autocomplete="off" style="position:absolute;opacity:0;width:0;height:0;border:0;padding:0;pointer-events:none" aria-hidden="true" [value]="f.website" (input)="f.website = inp($event)" />
        <button class="btn" style="margin-top:var(--sp-14);width:100%" [disabled]="busy">{{ busy ? '...' : 'إرسال الطلب' }}</button>
      </form>
    </div>
  </main>
  `,
})
export class AffPage implements OnInit {
  private _rp = repaintSelf();
  token = '';
  info: any = null;
  busy = false;
  f: any = { name: '', phone: '', wallet_type: 'vodafone_cash', wallet_number: '', channel: '', website: '' };
  fld = fld;
  out = () => { store.set('aff_token', ''); this.token = ''; };
  inp(e: Event) { return (e.target as HTMLInputElement | HTMLSelectElement).value; }
  ngOnInit() {
    setHead('كوني مسوّقة | Panda Kids Store');
    try { const q = new URLSearchParams(location.search).get('t'); const t = q || store.get('aff_token', ''); if (t) { this.token = t; store.set('aff_token', t); } } catch { /* ignore */ }
    api('/api/aff/apply').then((i) => (this.info = i)).catch(() => {});
  }
  async submit(e: Event) {
    e.preventDefault(); if (this.busy) return; this.busy = true;
    try {
      const r = await api('/api/aff/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(this.f) });
      store.set('aff_token', r.token); this.token = r.token;
    } catch (er: any) {
      const c = er.data && er.data.error;
      toast(c === 'exists' ? 'هذا الرقم مسجّل بالفعل.' : c === 'wallet_required' ? 'يرجى اختيار المحفظة وإدخال رقمها' : c === 'rate_limited' ? 'محاولات كثيرة. يرجى المحاولة لاحقًا.' : 'يرجى التأكد من الاسم ورقم الموبايل');
    }
    this.busy = false;
  }
}
