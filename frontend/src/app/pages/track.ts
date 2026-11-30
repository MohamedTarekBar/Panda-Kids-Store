import { repaintSelf } from '../lib/repaint';
// Track page, ported 1:1 from the live store's src/pages/Track.jsx.
import { Component, Input, OnChanges, OnDestroy, OnInit } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { MSNGR_WEB, api, fmtAt, imgW, money, normPhone, openMessenger, store } from '../lib/lm';
import { setHead } from '../lib/data';
import { authUser, authHeader } from '../lib/auth';

const FLOW = ['new', 'confirmed', 'shipped', 'delivered'];
const FL: Record<string, string> = { new: 'تم استلام الطلب', confirmed: 'تم تأكيد الطلب وجارٍ تجهيزه', shipped: 'في الطريق إليكم', delivered: 'تم التسليم' };
const ST: Record<string, string> = { new: 'جديد', confirmed: 'مؤكد', shipped: 'في الطريق', delivered: 'تم التسليم', canceled: 'ملغي', returned: 'مرتجع', returned_shipment: 'شحنة مرتجعة', returned_customer: 'مرتجع' };

@Component({
  selector: 'pk-paybox',
  standalone: true,
  imports: [NgIf],
  template: `
  <div *ngIf="o.pay && o.pay.status === 'cancelled'" class="paybox bad"><b>الدفع الإلكتروني</b><div class="tag">لم يتم خصم أي مبلغ لهذا الطلب.</div></div>
  <div *ngIf="o.pay && o.pay.status === 'cancelled_paid'" class="paybox bad"><b>رد المبلغ</b><div class="tag">كان الدفع الإلكتروني قد تم لهذا الطلب. سنتواصل معكم لرد المبلغ إلى وسيلة الدفع نفسها. للاستفسار تواصلوا معنا عبر الهاتف أو البريد الموضحين أسفل الصفحة.</div></div>
  <div *ngIf="o.pay && o.pay.status === 'paid'" class="paybox ok"><b>تم استلام الدفع</b><div class="tag">شكرًا لكم. طلبكم قيد التجهيز.</div></div>
  <div *ngIf="p && p.status === 'pending_fawry' && p.fawry_ref" class="paybox warn fwy">
    <div class="fwy-top"><span class="fwy-brand"><i class="fwy-wm" aria-hidden="true">fawry</i><b>الدفع عبر فوري</b></span><span *ngIf="chip" class="fwy-chip" [class.soon]="leftMs > 0 && leftMs < 3600000">{{ chip }}</span></div>
    <div class="fwy-meta"><ng-container *ngIf="o.total != null">المبلغ المطلوب <b>{{ money(o.total) }}</b></ng-container>{{ o.total != null && p.expires_at ? ' · ' : '' }}<ng-container *ngIf="p.expires_at">آخر موعد <b>{{ fmtAt(p.expires_at) }}</b></ng-container></div>
    <div class="fwy-ref"><span dir="ltr">{{ p.fawry_ref }}</span>
      <button type="button" class="fwy-copy" [class.done]="copied" [attr.aria-label]="copied ? 'تم النسخ' : 'نسخ الرقم المرجعي'" (click)="copy()">
        <svg *ngIf="copied" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        <svg *ngIf="!copied" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>
      </button></div>
    <div class="fwy-copied" role="status" aria-live="polite">{{ copied ? 'تم النسخ' : '' }}</div>
    <div class="fwy-code">كود الخدمة: <b>788</b></div>
    <ol class="fwy-steps"><li>افتحوا تطبيق فوري أو اذهبوا إلى أقرب منفذ.</li><li>اختاروا «الدفع بالرقم المرجعي»، أو اذكروا كود الخدمة 788، وأدخلوا الرقم.</li></ol>
    <div class="tag">يتأكد الدفع تلقائيًا بعد السداد.</div>
  </div>
  <div *ngIf="p && p.status === 'expired'" class="paybox bad"><b>انتهت مهلة الدفع</b><div class="tag">{{ p.fawry_ref ? 'انتهت مهلة الرقم المرجعي ' + p.fawry_ref + ' دون سداد.' : 'لم تكتمل عملية الدفع.' }} لم يتم خصم أي مبلغ. يمكنكم إعادة المحاولة.</div>
    <button type="button" class="btn full" [disabled]="busy" style="margin-top:var(--sp-10)" (click)="retry()">{{ busy ? 'جارٍ الفتح...' : 'إعادة الدفع' }}</button><div class="tag">{{ err }}</div></div>
  <div *ngIf="p && p.status === 'failed'" class="paybox bad"><b>لم تكتمل عملية الدفع</b><div class="tag">لم يتم خصم أي مبلغ. يمكنكم إعادة المحاولة بالبطاقة نفسها أو ببطاقة أخرى أو عبر فوري.</div>
    <button type="button" class="btn full" [disabled]="busy" style="margin-top:var(--sp-10)" (click)="retry()">{{ busy ? 'جارٍ الفتح...' : 'إعادة الدفع' }}</button><div class="tag">{{ err }}</div></div>
  <div *ngIf="p && !['paid', 'cancelled', 'cancelled_paid', 'pending_fawry', 'expired', 'failed'].includes(p.status)" class="paybox warn"><b>بانتظار إتمام الدفع</b><div class="tag">لم يصلنا تأكيد الدفع بعد. إن لم تكملوا الدفع يمكنكم المتابعة من الزر أدناه.</div>
    <button type="button" class="btn full" [disabled]="busy" style="margin-top:var(--sp-10)" (click)="retry()">{{ busy ? 'جارٍ الفتح...' : 'إكمال الدفع' }}</button><div class="tag">{{ err }}</div></div>
  `,
})
export class PayBoxComponent {
  private _rp = repaintSelf();
  @Input() o: any;
  @Input() code = '';
  busy = false;
  copied = false;
  err = '';
  money = money;
  fmtAt = fmtAt;

  get p() { return this.o.pay; }
  get leftMs() { return this.p.expires_at ? Date.parse(this.p.expires_at) - Date.now() : 0; }
  get chip() {
    const p = this.p;
    if (!p.expires_at) return '';
    const left = this.leftMs;
    const mins = Math.max(0, Math.floor(left / 60000)), hh = Math.floor(mins / 60), mm = mins % 60;
    if (left <= 0) return 'انتهت المهلة';
    if (hh >= 24) return 'متبقي ' + Math.floor(hh / 24) + (Math.floor(hh / 24) === 1 ? ' يوم' : ' أيام');
    if (hh >= 1) return 'متبقي ' + hh + ' ساعة' + (mm ? ' و' + mm + ' دقيقة' : '');
    return 'متبقي ' + mm + ' دقيقة';
  }
  async retry() {
    this.busy = true; this.err = '';
    try { const r = await api('/api/pay/xpay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: this.code }) }); if (r && r.url) { window.location.href = r.url; return; } this.err = 'تعذر فتح صفحة الدفع. يرجى المحاولة لاحقًا.'; }
    catch (e: any) { this.err = e && e.data && e.data.error === 'fawry_pending' ? 'لديكم رقم مرجعي صالح للدفع عبر فوري. يرجى سداده قبل الموعد المحدد.' : 'تعذر فتح صفحة الدفع. يرجى المحاولة لاحقًا.'; }
    this.busy = false;
  }
  copy() {
    const ok = () => { this.copied = true; setTimeout(() => (this.copied = false), 1800); };
    const old = () => { try { const t = document.createElement('textarea'); t.value = this.p.fawry_ref; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select(); const r = document.execCommand('copy'); document.body.removeChild(t); if (r) ok(); } catch { /* ignore */ } };
    try { navigator.clipboard.writeText(this.p.fawry_ref).then(ok, old); } catch { old(); }
  }
}

@Component({
  selector: 'pk-order',
  standalone: true,
  imports: [NgIf, NgFor, PayBoxComponent],
  template: `
  <div *ngIf="loading" class="glass" style="padding:var(--sp-18);margin-top:var(--sp-14)">جارٍ البحث عن الطلب...</div>
  <div *ngIf="errSt" class="glass" style="padding:var(--sp-18);margin-top:var(--sp-14)">{{ errSt === 404 ? 'رابط التتبع غير صحيح أو غير مكتمل. يرجى استخدام الرابط كما وصلكم كاملًا، أو تسجيل الدخول لعرض طلباتكم.' : errSt === 429 ? 'تكررت المحاولات. يرجى الانتظار قليلًا ثم المحاولة مجددًا.' : 'تعذّر جلب حالة الطلب حاليًا. يرجى المحاولة لاحقًا.' }}</div>
  <div *ngIf="o" class="glass" style="padding:var(--sp-20);margin-top:var(--sp-14)">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:var(--sp-8)">
      <b style="direction:ltr">{{ o.code }}</b>
      <span class="tag" [style]="'color:' + (o.status === 'canceled' ? 'var(--color-danger)' : 'var(--bur)') + ';font-weight:var(--fw-bold)'">{{ unpaid ? (ps === 'failed' ? 'فشل الدفع' : ps === 'expired' ? 'انتهت مهلة الدفع' : 'بانتظار الدفع') : (ST[o.status] || o.status) }}</span>
    </div>
    <pk-paybox *ngIf="o.pay" [o]="o" [code]="o.code" />
    <div class="tl">
      <div *ngIf="o.status === 'canceled'" class="step done"><span class="dot" style="background:var(--color-danger)"></span><div><div class="lbl" style="color:var(--color-danger)">تم إلغاء الطلب</div><div class="at">للاستفسار تواصلوا معنا عبر الهاتف أو البريد الإلكتروني الموضحين أسفل الصفحة</div></div></div>
      <div *ngIf="o.status === 'returned_shipment'" class="step done"><span class="dot" style="background:var(--color-xb3541e)"></span><div><div class="lbl" style="color:var(--color-xb3541e)">عادت الشحنة إلينا ولم يتم تسليمها</div><div class="at">لم يصلكم الطلب ولم يُحتسب عليكم أي مبلغ. تواصلوا معنا إذا رغبتم في إعادة الشحن</div></div></div>
      <div *ngIf="o.status === 'returned_customer'" class="step done"><span class="dot" style="background:var(--color-xb3541e)"></span><div><div class="lbl" style="color:var(--color-xb3541e)">تم استلام المرتجع</div><div class="at">نراجع القطع ونوافيكم بشأن الاسترداد عبر الهاتف أو البريد الإلكتروني الموضحين أسفل الصفحة</div></div></div>
      <div *ngIf="o.status === 'returned'" class="step done"><span class="dot" style="background:var(--color-xb3541e)"></span><div><div class="lbl" style="color:var(--color-xb3541e)">تم تسجيل الطلب كمرتجع</div><div class="at">للاستفسار عن المرتجع تواصلوا معنا عبر الهاتف أو البريد الإلكتروني الموضحين أسفل الصفحة</div></div></div>
      <ng-container *ngIf="!['canceled', 'returned_shipment', 'returned_customer', 'returned'].includes(o.status)">
        <div *ngFor="let st of steps" class="step" [class.done]="st.done"><span class="dot" [style]="st.bad ? 'background:var(--color-danger)' : ''"></span><div><div class="lbl" [style]="st.bad ? 'color:var(--color-danger)' : ''">{{ st.l }}</div><div *ngIf="st.at" class="at">{{ fmtAt(st.at) }}</div></div></div>
      </ng-container>
    </div>
    <div *ngIf="(o.items || []).length" style="margin-top:var(--sp-12);border-top:var(--size-1) dashed var(--line);padding-top:var(--sp-10)">
      <div class="sumrow" *ngFor="let i of o.items" style="align-items:center;gap:var(--sp-10)">
        <a *ngIf="i.image_url && i.product_id" [href]="'/product?id=' + i.product_id" style="flex:none"><img [src]="imgW(i.image_url, 360)" alt="" width="48" height="64" loading="lazy" style="width:48px;height:64px;object-fit:cover;border-radius:var(--r-10);display:block" /></a>
        <img *ngIf="i.image_url && !i.product_id" [src]="imgW(i.image_url, 360)" alt="" width="48" height="64" loading="lazy" style="width:48px;height:64px;object-fit:cover;border-radius:var(--r-10);display:block" />
        <span style="flex:1"><a *ngIf="i.product_id" [href]="'/product?id=' + i.product_id" style="color:inherit;text-decoration:underline">{{ i.name }}</a><ng-container *ngIf="!i.product_id">{{ i.name }}</ng-container><span *ngIf="i.code"> <span class="tag">{{ i.code }}</span></span>{{ i.size ? ' | المقاس: ' + i.size : '' }} ×{{ i.qty }}</span><b>{{ money(i.price * i.qty) }}</b>
      </div>
    </div>
    <div *ngIf="o.subtotal != null" class="sumrow"><span>المنتجات</span><b>{{ money(o.subtotal) }}</b></div>
    <div *ngIf="o.discount > 0" class="sumrow"><span>الخصم</span><b>- {{ money(o.discount) }}</b></div>
    <div *ngIf="o.subtotal != null" class="sumrow"><span>الشحن</span><b>{{ o.shipping_pending ? 'قيد التأكيد' : (shipPos(o) ? money(o.shipping_fee) : 'مجاني') }}</b></div>
    <div class="sumrow total"><span>{{ o.shipping_pending ? 'إجمالي المنتجات (الشحن قيد التأكيد)' : (o.status === 'canceled' ? 'قيمة الطلب قبل الإلغاء' : (o.pay ? 'إجمالي الطلب' : 'الإجمالي عند الاستلام')) }}</span><b>{{ money(o.total) }}{{ o.shipping_pending ? ' + الشحن' : '' }}</b></div>
    <div *ngIf="o.shipping_pending" class="tag">سنتصل بكم لتأكيد رسوم الشحن والإجمالي النهائي قبل الشحن.</div>
    <div *ngIf="o.tracking_number" class="tag" style="margin-top:var(--sp-8)">رقم تتبع الشحنة (البوليصة): <b style="direction:ltr;display:inline-block">{{ o.tracking_number }}</b></div>
    <div *ngIf="o.can_cancel" class="paybox" style="margin-top:var(--sp-12)" id="cancel-box">
      <button *ngIf="!cx" type="button" class="linkbtn" style="background:none;border:0;color:var(--bur);text-decoration:underline;cursor:pointer;font:inherit" (click)="cx = true">إلغاء الطلب</button>
      <div *ngIf="cx">
        <b>إلغاء الطلب</b>
        <div class="tag">لم يُشحن الطلب بعد. سيُلغى بالكامل ولن يكون هناك مبلغ مستحق عند الاستلام.</div>
        <div style="display:flex;flex-direction:column;gap:var(--sp-6);margin:var(--sp-10) 0">
          <button *ngFor="let r of REASONS" type="button" class="wz-chip" [class.on]="reason === r" (click)="reason = r">{{ r }}</button>
        </div>
        <textarea *ngIf="reason === 'أخرى'" maxlength="300" rows="3" [value]="details" (input)="details = $any($event.target).value" placeholder="اكتبوا السبب" style="width:100%"></textarea>
        <div *ngIf="cerr" class="tag" style="color:#b3261e" role="alert">{{ cerr }}</div>
        <button type="button" class="btn full" [disabled]="cbusy" style="margin-top:var(--sp-10)" (click)="doCancel()">{{ cbusy ? 'جارٍ الإلغاء...' : 'تأكيد إلغاء الطلب' }}</button>
        <button type="button" class="btn full ghost" style="margin-top:var(--sp-6)" (click)="cx = false">الاحتفاظ بالطلب</button>
      </div>
    </div>
    <div *ngIf="o.status === 'canceled'" class="paybox bad" style="margin-top:var(--sp-12)"><b>تم إلغاء الطلب</b></div>
    <div *ngIf="!o.can_cancel && ['confirmed', 'shipped', 'delivered'].includes(o.status)" class="paybox" style="margin-top:var(--sp-12)"><b>تعديل أو إلغاء الطلب</b><div class="tag">تم تأكيد الطلب. للتعديل أو الإلغاء تواصلوا معنا وسنساعدكم.</div></div>
    <a class="btn btn-msgr full" style="margin-top:var(--sp-12);justify-content:center" [href]="MSNGR_WEB" (click)="openMessenger($event)" target="_blank" rel="noopener">الاستفسار عن الطلب عبر الهاتف أو البريد الإلكتروني الموضحين أسفل الصفحة{{ o.code ? ' (' + o.code + ')' : '' }}</a>
  </div>
  `,
})
export class OrderComponent implements OnChanges {
  private _rp = repaintSelf();
  @Input() q: any;
  o: any = null;
  loading = true;
  errSt = 0;
  ST = ST;
  fmtAt = fmtAt;
  money = money;
  imgW = imgW;
  MSNGR_WEB = MSNGR_WEB;
  openMessenger = openMessenger;

  cx = false; reason = ''; details = ''; cerr = ''; cbusy = false;
  REASONS = ['لم أعد بحاجة إلى الطلب', 'أرغب في تغيير المنتجات', 'أرغب في تغيير بيانات التوصيل', 'مدة التوصيل غير مناسبة', 'أخرى'];
  doCancel() {
    if (this.cbusy) return;
    if (!this.reason) { this.cerr = 'يرجى اختيار سبب الإلغاء'; return; }
    if (this.reason === 'أخرى' && this.details.trim().length < 5) { this.cerr = 'يرجى كتابة السبب (5 أحرف على الأقل)'; return; }
    this.cerr = ''; this.cbusy = true;
    const body: any = { reason: this.reason, details: this.details.trim() };
    if (this.q.t) body.t = this.q.t; else body.code = this.o.code;
    const hd: any = { 'Content-Type': 'application/json', ...(this.q.t ? {} : authHeader()) };
    api('/api/cancel-order', { method: 'POST', headers: hd, body: JSON.stringify(body) }).then(() => { this.cbusy = false; this.cx = false; this.q = { ...this.q, n: (this.q.n || 0) + 1 }; this.ngOnChanges(); }).catch((e) => {
      this.cbusy = false;
      const c = e && e.data && e.data.error || '';
      this.cerr = ['already_shipped', 'order_changed', 'already_confirmed'].includes(c) ? 'تم تأكيد الطلب أو تغيّرت حالته. للإلغاء تواصلوا معنا هاتفيًا أو عبر واتساب.' : ['online_payment', 'staff_review'].includes(c) ? 'هذا الطلب يحتاج إلى مراجعة فريقنا قبل الإلغاء. يرجى التواصل معنا.' : 'تعذّر إلغاء الطلب الآن. يرجى المحاولة مرة أخرى.';
      if (['already_shipped', 'order_changed', 'already_confirmed'].includes(c)) this.ngOnChanges();
    });
  }
  shipPos(o: any): boolean { return Number(o.shipping_fee) > 0; }
  get ps() { return this.o.pay ? this.o.pay.status : ''; }
  get unpaid() { return !!this.o.pay && !['paid', 'cancelled', 'cancelled_paid'].includes(this.ps); }
  get steps(): any[] {
    const o = this.o;
    const reached0 = (o.status === 'canceled' || o.status === 'returned' || o.status === 'returned_shipment' || o.status === 'returned_customer') ? -1 : FLOW.indexOf(o.status);
    const reached = this.unpaid ? 0 : reached0;
    const evAt = (k: string) => { const ev = (o.timeline || []).find((t: any) => t.status === k); return ev ? ev.at : ''; };
    const steps: any[] = [{ k: 'new', l: FL.new, done: true, at: evAt('new') }];
    if (o.pay) steps.push(this.ps === 'paid' ? { k: 'pay', l: 'تم الدفع', done: true } : this.ps === 'failed' ? { k: 'pay', l: 'فشلت عملية الدفع', bad: true } : this.ps === 'expired' ? { k: 'pay', l: 'انتهت مهلة الدفع', bad: true } : { k: 'pay', l: 'في انتظار الدفع', done: false });
    for (let i = 1; i < FLOW.length; i++) steps.push({ k: FLOW[i], l: FL[FLOW[i]], done: !this.unpaid && i <= reached, at: this.unpaid ? '' : evAt(FLOW[i]) });
    if (o.status === 'canceled') steps.push({ k: 'canceled', l: 'تم إلغاء الطلب', bad: true });
    return steps;
  }

  ngOnChanges() {
    const q = this.q;
    if (!q) return;
    this.loading = true; this.o = null; this.errSt = 0;
    const url = q.t ? `/api/track?t=${encodeURIComponent(q.t)}` : `/api/track?code=${encodeURIComponent(q.code)}`;
    const hd = q.t ? {} : { headers: authHeader() };
    api(url, hd).then(async (o) => {
      this.loading = false; this.o = o;
      if (o.pay && ['awaiting', 'pending_fawry', 'failed'].includes(o.pay.status)) {
        try { await api('/api/pay/xpay-sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: o.code }) }); const o2 = await api(url, hd); if (o2 && JSON.stringify(o2.pay) !== JSON.stringify(o.pay)) this.o = o2; } catch { /* keep what we have */ }
      }
    }).catch((e) => { this.loading = false; this.errSt = e.status || 0; });
  }
}

@Component({
  selector: 'pk-track',
  standalone: true,
  imports: [NgIf, NgFor, OrderComponent],
  template: `
  <main class="wrap" style="max-width:var(--size-640)">
    <ng-container *ngIf="mounted">
      <ng-container *ngIf="user; else guest">
        <div class="glass" style="padding:var(--sp-20);margin-top:var(--sp-18)">
          <h2 style="font-size:var(--fs-lg);margin-bottom:var(--sp-10)">طلباتي</h2>
          <p *ngIf="list === null" class="tag">جارٍ التحميل...</p>
          <p *ngIf="list !== null && !list.length" class="tag">لا توجد طلبات على حسابكم بعد. <a href="/shop" style="color:var(--bur)">تصفّحوا المنتجات</a></p>
          <button *ngFor="let o of list" class="wz-chip" [class.on]="q && q.code === o.code" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:var(--sp-6);width:100%" (click)="q = { code: o.code, n: (q ? q.n : 0) + 1 }">
            <b style="direction:ltr">{{ o.code }}</b><span class="tag">{{ o.unpaid ? 'بانتظار الدفع' : (ST[o.status] || o.status) }} - {{ money(o.total) }}</span>
          </button>
        </div>
        <pk-order *ngIf="q" [q]="q" />
      </ng-container>
      <ng-template #guest>
        <pk-order *ngIf="q" [q]="q" />
        <div *ngIf="!q" class="glass" style="padding:var(--sp-22);margin-top:var(--sp-18)">
          <h2 style="font-size:var(--fs-lg);margin-bottom:var(--sp-6)">تتبع الطلب</h2>
          <p style="font-size:var(--fs-sm);color:var(--mute);margin-bottom:var(--sp-14)">يتم تتبع كل طلب عبر رابط خاص يصلكم عند إتمام الطلب وفي رسالة التأكيد. افتحوا هذا الرابط لمشاهدة حالة طلبكم. لا حاجة لإدخال رقم الطلب أو الهاتف.</p>
          <a class="btn full" href="/login" style="justify-content:center">تسجيل الدخول لعرض كل طلباتكم</a>
        </div>
        <div *ngIf="mine.length && !q" class="glass" style="padding:var(--sp-20);margin-top:var(--sp-14)">
          <h3 style="font-size:var(--fs-md);margin-bottom:var(--sp-10)">طلباتكم من هذا الجهاز</h3>
          <button *ngFor="let o of mine" class="wz-chip" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:var(--sp-6);width:100%" (click)="q = { t: o.t, n: 1 }">
            <b style="direction:ltr">{{ o.code }}</b><span class="tag">{{ dateAr(o.at) }} - {{ money(o.total) }}</span>
          </button>
        </div>
      </ng-template>
    </ng-container>
  </main>
  `,
})
export class TrackPage implements OnInit {
  private _rp = repaintSelf();
  mounted = false;
  user: any = null;
  list: any[] | null = null;
  q: any = null;
  mine: any[] = [];
  ST = ST;
  money = money;

  constructor(private route: ActivatedRoute) {}

  dateAr(at: number) { return new Date(at).toLocaleDateString('ar-EG'); }

  ngOnInit() {
    setHead('تتبع الطلب | Panda Kids Store');
    this.mounted = true;
    const t = this.route.snapshot.queryParamMap.get('t');
    const code = this.route.snapshot.queryParamMap.get('code');
    if (t) this.q = { t, n: 0 };
    this.user = authUser();
    this.mine = store.get('panda_my_orders', []).filter((o: any) => o.t);
    if (this.user) {
      api('/api/auth/orders', { headers: authHeader() }).then((r) => {
        const l = r.orders || [];
        this.list = l;
        if (!t) { const m = code && l.find((x: any) => x.code === code); const pick = m || l[0]; if (pick) this.q = { code: pick.code, n: 0 }; }
      }).catch(() => (this.list = []));
    }
  }
}
