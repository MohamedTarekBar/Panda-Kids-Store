import { repaintSelf } from '../lib/repaint';
// Cart + checkout, ported 1:1 from the live store's src/pages/Cart.jsx.
import { Component, DoCheck, Input, OnDestroy, OnInit } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { GOVS, api, cart, deliveryWindow, imgW, money, normPhone, stockOf, store, toast, track } from '../lib/lm';
import { setHead } from '../lib/data';
import { BriefcaseComponent, CheckComponent, ChevComponent, HomeIcComponent, PencilComponent } from '../lib/icons';
import { confetti, play } from '../lib/fx';
import { SignInComponent } from '../components/sign-in';
import { authCfg, authUser, authHeader, clearAuth } from '../lib/auth';
import { govFromPin, loadGovs, pickLocation } from '../lib/geo';
import { suggestArea } from '../lib/districts';
import { addrLines } from '../lib/addr';

const WHY: Record<string, string> = { login_required: 'رموز الخصم متاحة للمسجّلين فقط. يرجى تسجيل الدخول أو إنشاء حساب', invalid: 'رمز الخصم غير صحيح. يرجى التأكد منه', expired: 'انتهت صلاحية رمز الخصم', used: 'تم استخدام هذا الرمز من قبل', exhausted: 'انتهى الحد الأقصى لاستخدام هذا الرمز', not_eligible: 'رمز الخصم مخصص للطلب الأول فقط ولا ينطبق على حسابكم' };
const WINDOWS = ['أي وقت', 'من 12 إلى 3 ظهرًا', 'من 3 إلى 6 مساءً', 'من 6 إلى 9 مساءً'];
const FIELD_MSG: Record<string, string> = { name: 'أدخلوا الاسم (حرفان على الأقل)', phone: 'أدخلوا رقم هاتف مصريًا صحيحًا: 11 رقمًا يبدأ بـ 010 أو 011 أو 012 أو 015', gov: 'اختاروا المحافظة', city: 'أدخلوا المدينة أو الحي', addr: 'أدخلوا اسم الشارع', bld: 'أدخلوا رقم العمارة أو المبنى' };

@Component({
  selector: 'pk-copy-btn',
  standalone: true,
  template: `<button class="btn ghost" style="padding:var(--sp-4) var(--sp-12);font-size:var(--fs-xs)" (click)="copy()">{{ t }}</button>`,
})
export class CopyBtnComponent {
  private _rp = repaintSelf();
  @Input() v: any = '';
  t = 'نسخ';
  async copy() { try { await navigator.clipboard.writeText(String(this.v)); } catch { /* ignore */ } this.t = 'تم النسخ'; setTimeout(() => (this.t = 'نسخ'), 1500); }
}

@Component({
  selector: 'pk-pay-handoff',
  standalone: true,
  imports: [CheckComponent],
  template: `
  <main class="wrap" style="max-width:34rem;margin-block:2rem">
    <div class="glass ok-panel" style="padding:var(--sp-20);text-align:center">
      <div class="ok-ic"><pk-check /></div>
      <h1 style="font-size:var(--fs-lg);margin:var(--sp-12) 0 var(--sp-4)">تم حفظ طلبكم</h1>
      <div class="code">{{ h.code }}</div>
      <ol style="text-align:right;margin:var(--sp-14) auto;padding-inline-start:var(--sp-22);max-width:var(--size-420);line-height:1.9">
        <li>طلبكم رقم <b>{{ h.code }}</b> محفوظ لدينا بقيمة {{ money(h.total) }}، ولن يُؤكَّد قبل إتمام الدفع.</li>
        <li>سننقلكم الآن إلى صفحة الدفع الآمنة الخاصة بمزوّد الدفع (XPay) لإدخال بيانات الدفع. لا نحتفظ ببيانات بطاقتكم.</li>
        <li>بعد الدفع تعودون تلقائيًا إلى موقعنا لمتابعة حالة طلبكم.</li>
      </ol>
      <button type="button" class="btn full" style="min-height:var(--ctl-h)" (click)="go()">المتابعة إلى صفحة الدفع الآمنة</button>
      <p class="tag" style="margin-top:var(--sp-10)">{{ left > 0 ? 'سيتم نقلكم تلقائيًا خلال ' + left + ' ثوانٍ' : 'جارٍ فتح صفحة الدفع...' }}</p>
      <p class="tag" style="margin-top:var(--sp-4)">إذا لم تكملوا الدفع، يمكنكم متابعة الطلب أو إعادة الدفع من <a [href]="h.t ? '/track?t=' + enc(h.t) : '/track'" style="color:var(--bur)">رابط متابعة الطلب</a>.</p>
    </div>
  </main>
  `,
})
export class PayHandoffComponent implements OnInit, OnDestroy {
  private _rp = repaintSelf();
  @Input() h: any;
  left = 8;
  money = money;
  private timer: any;
  enc(s: string) { return encodeURIComponent(s); }
  go() { window.location.href = this.h.url; }
  ngOnInit() { const tick = () => { if (this.left <= 0) { this.go(); return; } this.timer = setTimeout(() => { this.left--; tick(); }, 1000); }; tick(); }
  ngOnDestroy() { clearTimeout(this.timer); }
}

@Component({
  selector: 'pk-done',
  standalone: true,
  imports: [NgIf, CheckComponent, CopyBtnComponent],
  template: `
  <div class="glass ok-panel" style="margin-top:var(--sp-24)">
    <div class="ok-ic"><pk-check /></div>
    <h2 style="margin-top:var(--sp-14)">تم استلام طلبكم!</h2>
    <div *ngIf="reg" class="glass" style="margin-top:var(--sp-12);padding:var(--sp-14);text-align:center"><b>احفظوا بياناتكم لطلبكم الجاي</b><div class="tag" style="margin:var(--sp-4) 0 var(--sp-10)">الحساب يحفظ بياناتكم ويسهّل متابعة الطلبات وإعادة الطلب.</div>
      <label style="display:flex;gap:8px;align-items:flex-start;text-align:right;margin-bottom:var(--sp-10);min-height:44px"><input type="checkbox" style="width:24px;height:24px;flex:none" [checked]="consent" (change)="consent = $any($event.target).checked" /><span class="tag" style="margin:0">أوافق على حفظ اسمي ورقم موبايلي وعنواني في حساب باسمي. يمكنني حذف الحساب في أي وقت.</span></label>
      <button type="button" class="btn ghost" style="width:100%;max-width:320px" [disabled]="!consent" (click)="saveData()">حفظ بياناتي</button></div>
    <div class="code">{{ d.code }}</div>
    <div *ngIf="ip" style="text-align:right;background:var(--card);border:var(--size-1) solid var(--line);border-radius:var(--r-16);padding:var(--sp-16);margin-top:var(--sp-16);max-width:var(--size-420);margin-inline:auto">
      <div style="font-weight:var(--fw-bold);margin-bottom:var(--sp-8)">أكملوا الدفع عبر إنستاباي</div>
      <div class="tag" style="margin-bottom:var(--sp-12)">تم تسجيل طلبكم وحجزه، وفي انتظار تأكيد التحويل</div>
      <a *ngIf="instapay && instapay.link" class="btn full" [href]="instapay.link" target="_blank" rel="noopener" style="justify-content:center;margin-bottom:var(--sp-8)">الدفع عبر إنستاباي ↗</a>
      <div class="sumrow"><span>حوّلوا إلى عنوان IPA</span><b style="direction:ltr">{{ ip.ipa }}</b><pk-copy-btn #c1 [v]="ip.ipa" /></div>
      <div class="sumrow"><span>المبلغ المطلوب</span><b>{{ money(ip.amount) }}</b><pk-copy-btn #c2 [v]="ip.amount" /></div>
      <div class="sumrow"><span>اكتبوا في خانة سبب التحويل</span><b style="direction:ltr">{{ ip.reference }}</b><pk-copy-btn #c3 [v]="ip.reference" /></div>
      <div class="tag" style="margin-top:var(--sp-10)">بعد التحويل نراجع وصول المبلغ في حسابنا ونؤكد طلبكم، ولا حاجة لإرسال أي شيء إضافي.</div>
    </div>
    <p *ngIf="!ip" style="color:var(--mute);font-size:var(--fs-sm)">احتفظوا برابط التتبع أعلاه لمتابعة حالة الطلب في أي وقت. سنتصل بكم لتأكيد الطلب قبل الشحن. <ng-container *ngIf="d.pending">إجمالي المنتجات: <b>{{ money(d.total) }}</b>، ولم يُحدَّد الشحن بعد. سنتصل بكم لتأكيد رسوم الشحن والإجمالي النهائي قبل الشحن، والدفع عند الاستلام.</ng-container><ng-container *ngIf="!d.pending">الإجمالي: <b>{{ money(d.total) }}</b> والدفع عند الاستلام.</ng-container></p>
    <div *ngIf="d.t" class="glass" style="padding:var(--sp-14);margin-top:var(--sp-16);text-align:start">
      <div style="font-weight:var(--fw-bold);margin-bottom:var(--sp-6)">رابط تتبع طلبكم الخاص</div>
      <div class="tag" style="margin-bottom:var(--sp-8)">احتفظوا بهذا الرابط، فهو الطريقة الوحيدة لتتبع الطلب دون حساب. لا تشاركوه مع غيركم.</div>
      <button type="button" class="btn" style="width:100%;min-height:var(--ctl-h);justify-content:center" (click)="copyLink()">{{ linkT }}</button>
    </div>
    <div style="display:flex;gap:var(--sp-10);justify-content:center;margin-top:var(--sp-20);flex-wrap:wrap">
      <a class="btn" [href]="d.t ? '/track?t=' + enc(d.t) : '/track?code=' + enc(d.code)">تتبع الطلب</a>
      <a class="btn ghost" href="/shop">متابعة التسوق</a>
    </div>
  </div>
  `,
})
export class DoneComponent implements OnInit {
  private _rp = repaintSelf();
  @Input() d: any;
  @Input() instapay: any = null;
  reg = false;
  consent = false;
  /** Explicit consent first: only then is the order's contact data handed to the sign-in screen (nothing is created until the phone is verified there). */
  saveData() {
    if (!this.consent) return;
    try { const g: any = store.get('panda_guest', null as any); if (g) store.set('panda_save_consent', { n: g.n, p: g.p, g: g.g, c: g.c, a: g.a, b: g.b, f: g.f, ap: g.ap, l: g.l, at: Date.now() }); } catch { /* ignore */ }
    location.assign('/login?next=/account');
  }
  linkT = 'نسخ الرابط';
  money = money;
  get ip() { return this.d.payment && this.d.payment.method === 'instapay' ? this.d.payment : null; }
  enc(s: string) { return encodeURIComponent(s); }
  async copyLink() {
    const v = location.origin + '/track?t=' + this.d.t;
    let ok = false;
    try { await navigator.clipboard.writeText(v); ok = true; } catch { /* fall back below */ }
    if (!ok) { try { const ta = document.createElement('textarea'); ta.value = v; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove(); } catch { /* ignore */ } }
    this.linkT = ok ? 'تم نسخ الرابط' : 'تعذّر النسخ، حاولوا مجددًا'; setTimeout(() => (this.linkT = 'نسخ الرابط'), 2000);
  }
  ngOnInit() { authCfg().then((c) => (this.reg = !!c.login_available && !authUser())); }
}

@Component({
  selector: 'pk-cart',
  standalone: true,
  imports: [NgIf, NgFor, SignInComponent, PayHandoffComponent, DoneComponent, HomeIcComponent, BriefcaseComponent, PencilComponent, ChevComponent],
  template: `
  <main class="wrap" id="cartMain">
    <div *ngIf="!mounted" class="loading">جارٍ تحميل السلة...</div>
    <ng-container *ngIf="mounted">
      <pk-pay-handoff *ngIf="handoff" [h]="handoff" />
      <pk-done *ngIf="!handoff && done" [d]="done" [instapay]="cfg.instapay" />
      <div *ngIf="!handoff && !done && !items.length" class="glass empty" style="margin-top:var(--sp-24)"><p style="font-size:var(--fs-md);margin-bottom:var(--sp-14)">السلة فارغة</p><a class="btn" href="/shop">ابدأوا التسوق</a></div>
      <div *ngIf="!handoff && !done && items.length" class="cartlay">
        <div class="glass" style="padding:var(--sp-18) var(--sp-18) var(--sp-8)">
          <div class="citem" *ngFor="let it of items; let i = index">
            <div class="slot thumb"><img *ngIf="it.image_url" [src]="imgW(it.image_url, 360)" alt="" width="72" height="96" loading="lazy" decoding="async" /><ng-container *ngIf="!it.image_url">صورة</ng-container></div>
            <div class="info">
              <div class="nm">{{ it.name }}</div>
              <div class="meta"><ng-container *ngIf="it.code"><bdi dir="ltr">{{ it.code }}</bdi>{{ ' | ' }}</ng-container>{{ it.color ? 'اللون: ' + it.color + ' | ' : '' }}{{ it.size ? 'المقاس: ' + it.size + ' | ' : '' }}{{ money(it.price) }}</div>
              <button class="rm" (click)="removeItem(i)">حذف</button>
              <a class="btn ghost" [href]="'/product?id=' + it.id" style="min-height:32px;height:32px;padding:0 var(--sp-12);font-size:var(--fs-sm,13px);margin-inline-start:var(--sp-12);text-decoration:none">التفاصيل</a>
            </div>
            <div class="qty">
              <button (click)="setQty(i, it.qty - 1)">−</button><span>{{ it.qty }}</span>
              <button [disabled]="it.qty >= availFor(it)" [style]="it.qty >= availFor(it) ? 'opacity:.35' : null" (click)="incQty(i, it)">+</button>
              <small *ngIf="it.qty >= availFor(it)" class="qty-cap" role="status">المتاح {{ availFor(it) }} فقط</small>
            </div>
          </div>
          <div *ngIf="acct.user" style="padding:var(--sp-10) var(--sp-4) 0">
            <div style="display:flex;gap:var(--sp-8)">
              <input placeholder="رمز الخصم (إن وُجد)" style="flex:1;min-width:0;padding:var(--sp-12) var(--sp-14);border-radius:var(--r-14);border:var(--size-1) solid var(--line);background:var(--card);outline:none" [value]="coupon ? coupon.code : cpIn" (input)="cpIn = inp($event)" />
              <button class="btn ghost" style="min-width:var(--size-96)" (click)="applyCoupon()">{{ coupon ? 'إلغاء' : 'تطبيق' }}</button>
            </div>
            <div class="tag" style="margin:var(--sp-6) var(--sp-2) 0;min-height:var(--size-16)">{{ cpMsg }}</div>
            <button *ngIf="!coupon && !welcomeUsed" type="button" class="tag" style="margin:var(--sp-6) 0 0;padding:var(--sp-8) var(--sp-12);border-radius:var(--r-14);border:var(--size-1) dashed var(--bur);background:transparent;color:var(--bur);cursor:pointer;text-align:start;width:100%" (click)="cpIn = 'WELCOME10'">أول طلب لكم؟ استخدموا الرمز <b>WELCOME10</b> للحصول على خصم 10% (حتى 50 ج.م).</button>
          </div>
          <div *ngIf="!acct.user && acct.avail" style="padding:var(--sp-10) var(--sp-4) 0"><button type="button" class="tag" style="padding:var(--sp-10) var(--sp-12);border-radius:var(--r-14);border:var(--size-1) dashed var(--bur);background:transparent;color:var(--bur);cursor:pointer;text-align:start;width:100%" (click)="showSignFromCoupon()">رموز الخصم متاحة للمسجّلين فقط. سجّلوا الدخول أو أنشئوا حسابًا للاستفادة منها.</button></div>
          <div style="padding:var(--sp-10) var(--sp-4) var(--sp-16)">
            <div class="sumrow"><span>المجموع الفرعي</span><b>{{ unknown ? 'يُؤكَّد بعد الطلب' : money(sub) }}</b></div>
            <div *ngIf="discount" class="sumrow" style="color:var(--bur)"><span>خصم ({{ coupon.code }})</span><b>− {{ money(discount) }}</b></div>
            <div *ngIf="cfg.freeOver > 0 && !unknown" class="tag" style="margin:var(--sp-2) var(--sp-2) var(--sp-6);color:var(--bur);font-weight:var(--fw-semibold)">{{ left > 0 ? 'أضيفوا منتجات بقيمة ' + money(left) + ' للحصول على شحن مجاني' : 'تهانينا! الشحن مجاني' }}</div>
            <div class="sumrow"><span>الشحن</span><b>{{ closedGov(ck.gov) ? 'غير متاح حاليًا' : fee == null ? (ck.gov ? 'نؤكده معكم قبل الشحن' : 'يُحدَّد حسب المحافظة') : fee === 0 ? 'مجاني' : money(fee) }}</b></div>
            <div class="sumrow total"><span>الإجمالي</span><b>{{ unknown ? 'سيتم تأكيد السعر عند التواصل' : money(sub - discount + (fee || 0)) + (fee == null ? ' + الشحن' : '') }}</b></div>
          </div>
          <div *ngIf="coBlocked.length" class="ck-note" role="alert" style="border-color:var(--color-danger);margin:var(--sp-10) 0">
            <b>لا يمكن إتمام الطلب حاليًا.</b>
            <div *ngFor="let b of coBlocked" style="display:flex;gap:var(--sp-8);align-items:center;justify-content:space-between;flex-wrap:wrap;margin-top:var(--sp-6)"><span class="tag" style="flex:1;min-width:60%">المنتج «{{ b.it.name }}» متاح بالدفع الإلكتروني فقط، والدفع الإلكتروني غير متاح حاليًا.</span><button type="button" class="btn ghost" style="padding:var(--sp-4) var(--sp-12)" (click)="removeItem(b.i)">إزالة المنتج</button></div>
          </div>
          <div *ngIf="cross.length" style="margin:var(--sp-2) var(--sp-4) var(--sp-16)"><b style="font-size:var(--fs-sm)">قد يعجبكم أيضًا</b>
            <div style="display:flex;gap:var(--sp-10);margin-top:var(--sp-8);overflow-x:auto;padding-bottom:var(--sp-4)">
              <a *ngFor="let p of cross" [href]="'/product?id=' + p.id" style="min-width:var(--size-120);max-width:var(--size-120);text-decoration:none;color:inherit">
                <div class="slot" style="height:var(--size-110);border-radius:var(--r-14);overflow:hidden"><img *ngIf="p.image_url" [src]="imgW(p.image_url, 360)" alt="" loading="lazy" decoding="async" style="width:100%;height:100%;object-fit:cover" /></div>
                <div style="font-size:var(--fs-xs);margin-top:var(--sp-4);line-height:var(--lh-1p55)">{{ p.name }}</div>
                <div style="font-size:var(--fs-xs);font-weight:var(--fw-bold);color:var(--bur)">{{ money(p.price) }}</div>
              </a>
            </div>
          </div>
        </div>

        <div class="glass" style="padding:var(--sp-22)" id="ckPanel">
          <div class="ck-prog" aria-label="خطوات الطلب"><span [class]="ck.step === 1 ? 'on' : 'done'"><i>1</i> بيانات التوصيل</span><span [class]="ck.step === 2 ? 'on' : ''"><i>2</i> المراجعة والتأكيد</span></div>
          <div *ngIf="ck.step === 1 && gated" class="glass" style="padding:var(--sp-20);text-align:center"><h3 style="margin:0 0 .4rem">سجّلوا الدخول لإتمام الطلب</h3><p class="tag" style="margin:0 0 1rem">أنشئوا حسابًا أو سجّلوا الدخول، ثم أكملوا بيانات التوصيل وحدّدوا الموقع. الدفع عند الاستلام متاح.</p><pk-sign-in (onDone)="signedInGated($event)" /></div>
          <ng-container *ngIf="ck.step === 1 && !gated">
            <h2 class="ck-h">بيانات التوصيل</h2>
            <div *ngIf="coBlocked.length" class="ck-note" role="alert" style="border-color:var(--color-danger);margin:var(--sp-10) 0">
              <b>لا يمكن إتمام الطلب حاليًا.</b>
              <div *ngFor="let b of coBlocked" style="display:flex;gap:var(--sp-8);align-items:center;justify-content:space-between;flex-wrap:wrap;margin-top:var(--sp-6)"><span class="tag" style="flex:1;min-width:60%">المنتج «{{ b.it.name }}» متاح بالدفع الإلكتروني فقط، والدفع الإلكتروني غير متاح حاليًا.</span><button type="button" class="btn ghost" style="padding:var(--sp-4) var(--sp-12)" (click)="removeItem(b.i)">إزالة المنتج</button></div>
            </div>
            <div *ngIf="!acct.need && acct.avail && !acct.user" id="ck-signin" style="margin:var(--sp-8) 0 var(--sp-14);padding:var(--sp-14);border-radius:var(--r-18);background:linear-gradient(135deg,var(--bur),#6b2a8f);color:#fff">
              <b style="display:block;font-size:var(--fs-md)">لديكم حساب؟ أو أنشئوا حسابًا الآن</b>
              <div style="font-size:var(--fs-sm);margin:var(--sp-4) 0 var(--sp-10);opacity:.95">سجّلوا الدخول لتعبئة بياناتكم تلقائيًا، واستخدام رموز الخصم، ومتابعة طلباتكم.</div>
              <div *ngIf="showSign" style="background:var(--card);color:var(--ink);border-radius:var(--r-14);padding:var(--sp-14)"><pk-sign-in (onDone)="signedIn($event)" /></div>
              <button *ngIf="!showSign" type="button" class="btn" style="background:#fff;color:var(--bur);width:100%;min-height:var(--size-48);font-weight:var(--fw-bold)" (click)="showSign = true">تسجيل الدخول / إنشاء حساب</button>
              <div style="font-size:var(--fs-xs);margin-top:var(--sp-8);opacity:.9">التسجيل اختياري — يمكنكم إتمام الطلب كضيف.</div>
            </div>
            <p *ngIf="!(!acct.need && acct.avail && !acct.user)" class="wz-sub">{{ acct.need ? 'أكملوا بيانات التوصيل لإتمام الطلب. الدفع عند الاستلام متاح.' : 'نحتاج فقط إلى بيانات التوصيل.' }}</p>
            <div *ngIf="hasPa" class="field" id="ck-sum"><label>عنوان التوصيل</label>
              <div class="ck-addrs">
                <div *ngFor="let k of ['home', 'work']" class="ck-addr" [class.on]="sel === k">
                  <button *ngIf="!pa[k]" type="button" class="ck-addr-h" [attr.aria-pressed]="sel === k" (click)="addSlot(k)"><pk-home-ic *ngIf="k === 'home'" /><pk-briefcase *ngIf="k === 'work'" /><b>{{ 'إضافة عنوان ' + (k === 'home' ? 'المنزل' : 'العمل') }}</b><span class="ck-addr-s"></span><i class="ck-addr-c" aria-hidden="true">+</i></button>
                  <ng-container *ngIf="pa[k]">
                    <div class="ck-addr-hr"><button type="button" class="ck-rb" role="radio" [attr.aria-checked]="sel === k" [attr.aria-label]="'اختيار عنوان ' + (k === 'home' ? 'المنزل' : 'العمل')" (click)="sel !== k && pickAddr(k)"><span class="ck-radio" [class.on]="sel === k" aria-hidden="true"></span></button>
                      <button type="button" class="ck-addr-h" [attr.aria-expanded]="openK[k]" (click)="openK[k] = !openK[k]">
                      <pk-home-ic *ngIf="k === 'home'" /><pk-briefcase *ngIf="k === 'work'" /><b>{{ k === 'home' ? 'منزل' : 'عمل' }}</b><span class="ck-addr-s"><em *ngIf="addrIncomplete(pa[k])" class="ck-inc">أكملوا العنوان</em><ng-container *ngIf="!addrIncomplete(pa[k])">{{ addrBrief(pa[k]) }}</ng-container></span><i class="ck-addr-c" [class.up]="openK[k]" aria-hidden="true"><pk-chev /></i></button>
                      <button *ngIf="sel === k" type="button" class="ck-edit" aria-label="تعديل هذا العنوان" (click)="editOpen = true"><pk-pencil /></button></div>
                    <div *ngIf="openK[k]" class="ck-addr-b"><span *ngFor="let t of addrLinesOf(pa[k])">{{ t }}</span></div>
                  </ng-container>
                </div>
              </div>
            </div>
            <div *ngIf="!hasPa && collapsed" class="ck-card" id="ck-sum"><div class="ck-card-h"><b>بيانات التوصيل</b><button type="button" class="ck-edit" aria-label="تعديل بيانات التوصيل" aria-expanded="false" (click)="editOpen = true"><pk-pencil /></button></div>
              <div class="ck-line" *ngFor="let t of addrLinesOf(ck)">{{ t }}</div></div>
            <div [style]="collapsed ? 'display:none' : ''">
              <div class="field"><label>1. حدّدوا موقعكم على الخريطة <em class="opt">(موصى به)</em></label>
                <button type="button" class="btn ghost" style="width:100%;min-height:var(--ctl-h)" (click)="pickPin()">{{ ck.pin ? 'تغيير الموقع على الخريطة' : 'حدّدوا الموقع على الخريطة' }}</button>
                <div class="tag" style="margin-top:var(--sp-4)"><ng-container *ngIf="ck.pin">تم تحديد الموقع<ng-container *ngIf="ck.gov">، المحافظة: <b>{{ ck.gov }}</b></ng-container> | <a target="_blank" rel="noopener" [href]="'https://maps.google.com/?q=' + ck.pin.lat + ',' + ck.pin.lng" style="color:var(--bur)">عرض على الخريطة</a> · <button type="button" class="linkbtn" (click)="set({ pin: null })">إلغاء الموقع</button></ng-container><ng-container *ngIf="!ck.pin">اختياري، ويساعد المندوب على الوصول بسرعة.</ng-container></div>
              </div>
              <div class="tag" style="margin:calc(var(--sp-4) * -1) 0 var(--sp-14)">نستخدم الموقع لاختيار المحافظة وتسهيل وصول المندوب. يبقى الموقع لدى باندا كيدز فقط ولا نشاركه مع أي خدمة خارجية. الشارع ورقم العمارة تكتبونهما بأنفسكم أدناه، ويمكنكم تخطي الخريطة وإدخال العنوان يدويًا.</div>
              <div class="ck-grid">
                <div *ngIf="knownNP && !npEdit" class="field full" style="display:flex;align-items:center;justify-content:space-between;gap:var(--sp-10)"><span><b>{{ ck.name }}</b> · <span dir="ltr">{{ ck.phone }}</span></span><button type="button" class="btn ghost" (click)="npEdit = true">تعديل</button></div>
                <ng-container *ngIf="!knownNP || npEdit">
                  <div class="field full" [class.invalid]="bad.name"><label>الاسم بالكامل</label><input data-f="name" type="text" autocomplete="name" enterkeyhint="next" [value]="ck.name" (input)="npEdit = true; set({ name: inp($event) })" (blur)="touch('name')" /><div class="err">{{ msg.name }}</div></div>
                  <div class="field full" [class.invalid]="bad.phone"><label>رقم الهاتف</label>
                    <input type="tel" inputmode="tel" autocomplete="tel-national" enterkeyhint="next" placeholder="01xxxxxxxxx" dir="ltr" style="text-align:right" [value]="ck.phone" (input)="npEdit = true; phoneInput($event)" (blur)="touch('phone')" />
                    <div class="err">{{ msg.phone }}</div>
                    <div class="wz-note" style="margin-top:var(--sp-4)">سنتصل بكم على هذا الرقم لتأكيد الطلب وعند التوصيل.</div>
                  </div>
                </ng-container>
                <div *ngIf="!emailLocked" class="field full"><label>البريد الإلكتروني (اختياري)</label><input type="email" dir="ltr" style="text-align:right" inputmode="email" autocomplete="email" enterkeyhint="next" placeholder="name@example.com" [value]="ck.email" (input)="set({ email: inp($event) })" />
                  <div class="wz-note" style="margin-top:var(--sp-4)">يُستخدم لإيصال الدفع الإلكتروني ولتعبئة بيانات صفحة الدفع تلقائيًا.</div></div>
              </div>
              <div *ngIf="saved.length" class="field"><label>عناوينكم المحفوظة</label>
                <div style="display:flex;flex-direction:column;gap:var(--sp-6)"><button *ngFor="let a of saved" type="button" class="btn ghost" style="text-align:start;justify-content:flex-start;min-height:var(--ctl-h);height:auto;padding:var(--sp-8) var(--sp-12);white-space:normal;line-height:var(--lh-1p55)" (click)="useSaved(a)">{{ a.address_type === 'work' ? 'عمل' : 'منزل' }}: {{ a.governorate }} — {{ a.address.length > 50 ? a.address.slice(0, 50) + '…' : a.address }}</button></div>
              </div>
              <div class="ck-grid">
                <div class="field" [class.invalid]="bad.gov"><label>المحافظة</label>
                  <select data-f="gov" autocomplete="address-level1" [value]="ck.gov" (change)="set({ gov: inp($event) })" (blur)="touch('gov')">
                    <option value="">اختاروا المحافظة</option>
                    <option *ngFor="let g of GOVS" [value]="g" [selected]="g === ck.gov">{{ g }}{{ closedGov(g) ? ' (التوصيل غير متاح حاليًا)' : cfg.fees[g] != null ? ' (الشحن ' + cfg.fees[g] + ' ج.م)' : '' }}</option>
                  </select>
                  <div class="err">{{ msg.gov }}</div>
                </div>
                <div class="field" [class.invalid]="bad.city"><label>المنطقة</label><input data-f="city" type="text" autocomplete="address-level2" enterkeyhint="next" placeholder="مثال: النزهة، مدينة نصر" [value]="ck.city" (input)="set({ city: inp($event) })" (blur)="touch('city')" /><div class="err">{{ msg.city }}</div></div>
              </div>
              <div *ngIf="closedGov(ck.gov)" class="ck-note"><b>نعتذر، لا يتوفر التوصيل إلى {{ ck.gov }} حاليًا.</b><div class="tag">{{ openGovs.length ? 'يتوفر التوصيل حاليًا إلى: ' + openGovs.join(' و') + ' فقط.' : 'التوصيل متوقف مؤقتًا في جميع المحافظات.' }}</div></div>
              <div class="field full" [class.invalid]="bad.addr"><label>الشارع</label><input data-f="addr" type="text" autocomplete="address-line1" enterkeyhint="next" placeholder="اسم الشارع" [value]="ck.addr" (input)="set({ addr: inp($event) })" (blur)="touch('addr')" /><div class="err">{{ msg.addr }}</div></div>
              <div class="ck-grid3">
                <div class="field" [class.invalid]="bad.bld"><label>رقم العمارة</label><input data-f="bld" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" [value]="ck.bld" (input)="set({ bld: inp($event) })" (blur)="touch('bld')" /><div class="err">{{ msg.bld }}</div></div>
                <div class="field"><label>الدور <em class="opt">(اختياري)</em></label><input type="text" inputmode="numeric" autocomplete="off" [value]="ck.floor" (input)="set({ floor: inp($event) })" /></div>
                <div class="field"><label>الشقة <em class="opt">(اختياري)</em></label><input type="text" inputmode="numeric" autocomplete="off" [value]="ck.apt" (input)="set({ apt: inp($event) })" /></div>
              </div>
              <div class="field"><label>علامة مميزة أو تعليمات للتوصيل <em class="opt">(اختياري)</em></label><input placeholder="مثال: بجوار مسجد الرحمن، يرجى الاتصال قبل الوصول" [value]="ck.landmark" (input)="set({ landmark: inp($event) })" /></div>
              <div class="ck-grid3">
                <div class="field"><label>اسم المستلم <em class="opt">(اختياري)</em></label><input maxlength="80" autocomplete="off" placeholder="إذا كان الاستلام لشخص آخر" [value]="ck.rc" (input)="set({ rc: inp($event) })" /></div>
                <div class="field"><label>هاتف بديل <em class="opt">(اختياري)</em></label><input type="tel" dir="ltr" inputmode="tel" maxlength="14" placeholder="01xxxxxxxxx" [value]="ck.alt" (input)="altIn($event)" /></div>
                <div class="field"><label>ملاحظات للمندوب <em class="opt">(اختياري)</em></label><input maxlength="200" placeholder="مثال: عند المدخل الرئيسي" [value]="ck.dnote" (input)="set({ dnote: inp($event) })" /></div>
              </div>
              <div *ngIf="!(pa.home || pa.work)" class="field"><label>نوع العنوان</label>
                <div class="ck-seg">
                  <button type="button" [class.on]="ck.at === 'home'" [attr.aria-pressed]="ck.at === 'home'" (click)="set({ at: 'home' })">منزل</button>
                  <button type="button" [class.on]="ck.at === 'work'" [attr.aria-pressed]="ck.at === 'work'" (click)="set({ at: 'work' })">عمل</button>
                </div>
              </div>
              <div class="tag" style="margin-top:var(--sp-8)">تُحفظ بيانات التوصيل على هذا الجهاز لتسهيل طلباتكم القادمة، ولا تُشارك مع أي جهة خارجية.</div>
            </div>
            <input type="text" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;opacity:0;height:0;width:0;border:0;padding:0;pointer-events:none" [value]="honeyText" (input)="honeyText = inp($event)" />
            <button class="btn full" [disabled]="coBlocked.length > 0" style="margin-top:var(--sp-14);min-height:var(--ctl-h)" (click)="toReview()">مراجعة الطلب</button>
          </ng-container>
          <ng-container *ngIf="ck.step === 2">
            <h2 class="ck-h">راجعوا طلبكم وأكدوه</h2>
            <div *ngIf="coBlocked.length" class="ck-note" role="alert" style="border-color:var(--color-danger);margin:var(--sp-10) 0">
              <b>لا يمكن إتمام الطلب حاليًا.</b>
              <div *ngFor="let b of coBlocked" style="display:flex;gap:var(--sp-8);align-items:center;justify-content:space-between;flex-wrap:wrap;margin-top:var(--sp-6)"><span class="tag" style="flex:1;min-width:60%">المنتج «{{ b.it.name }}» متاح بالدفع الإلكتروني فقط، والدفع الإلكتروني غير متاح حاليًا.</span><button type="button" class="btn ghost" style="padding:var(--sp-4) var(--sp-12)" (click)="removeItem(b.i)">إزالة المنتج</button></div>
            </div>
            <div class="ck-card">
              <div class="ck-card-h"><b>بيانات التوصيل</b><button type="button" class="linkbtn" (click)="editOpen = true; set({ step: 1 })">تعديل</button></div>
              <div class="ck-line">{{ ck.name }} · <span dir="ltr">{{ ck.phone }}</span></div>
              <div class="ck-line">{{ fullAddr() }}، {{ ck.gov }}</div>
              <div class="ck-line tag">{{ ck.at === 'work' ? 'عنوان عمل' : 'عنوان منزل' }}{{ ck.pin ? ' · مع موقع على الخريطة' : '' }}</div>
            </div>
            <div class="ck-card">
              <div class="ck-card-h"><b>المنتجات</b><button type="button" class="linkbtn" (click)="scrollToCartItem()">تعديل السلة</button></div>
              <div class="ck-it" *ngFor="let it of items"><div class="slot ck-th"><img *ngIf="it.image_url" [src]="imgW(it.image_url, 360)" alt="" width="48" height="64" loading="lazy" decoding="async" /></div><div class="ck-itx"><div class="nm">{{ it.name }}</div><div class="tag">{{ itemMeta(it) }} الكمية: {{ it.qty }}</div></div><b>{{ it.price != null ? money(it.price * it.qty) : 'يتأكد' }}</b></div>
            </div>
            <div *ngIf="(cfg.instapay || cfg.xpay) && fee != null" class="field"><label>طريقة الدفع</label>
              <div *ngIf="prl.reasons.length" class="tag" style="margin-bottom:var(--sp-8);color:var(--bur)">{{ prl.reasons.join(' ') }}</div>
              <div *ngIf="coAny && cfg.xpay" class="tag" style="margin-bottom:var(--sp-8);color:var(--bur)">تحتوي السلة على منتج متاح بالدفع الإلكتروني فقط، لذلك يتوفر الدفع بالبطاقة فقط لهذا الطلب.</div>
              <div style="display:grid;gap:var(--sp-8)">
                <label *ngIf="okCod" class="payopt" [class.on]="ck.pay === 'cod'"><input type="radio" name="ckPay" value="cod" [checked]="ck.pay === 'cod'" (change)="set({ pay: 'cod' })" /><span class="paytxt"><b>الدفع نقدًا عند الاستلام</b><span class="tag">يتم الدفع لمندوب الشحن عند وصول الطلب. لا يوجد دفع مقدم.</span></span></label>
                <label *ngIf="cfg.xpay && okOnline" class="payopt" [class.on]="ck.pay === 'xpay'"><input type="radio" name="ckPay" value="xpay" [checked]="ck.pay === 'xpay'" (change)="set({ pay: 'xpay' })" /><span class="paytxt"><b>الدفع إلكترونيًا بالبطاقة</b><span class="tag">دفع آمن بالبطاقة (3D Secure). ستنتقلون إلى صفحة الدفع ثم تعودون إلى المتجر.</span><span class="tag pay-fee">عند الاسترداد يُعاد المبلغ إلى وسيلة الدفع الأصلية.</span></span></label>
                <label *ngIf="cfg.instapay && okCod && !coAny" class="payopt" [class.on]="ck.pay === 'instapay'"><input type="radio" name="ckPay" value="instapay" [checked]="ck.pay === 'instapay'" (change)="set({ pay: 'instapay' })" /><span class="paytxt"><b>إنستاباي (InstaPay)</b><span class="tag">تحويل فوري من أي بنك. تظهر بيانات التحويل بعد تأكيد الطلب.</span></span></label>
              </div>
            </div>
            <div *ngIf="!((cfg.instapay || cfg.xpay) && fee != null)" class="ck-card"><div class="ck-card-h"><b>الدفع نقدًا عند الاستلام</b></div><div class="ck-line tag">يتم الدفع لمندوب الشحن عند وصول الطلب. لا يوجد دفع مقدم، وسنتصل بكم لتأكيد الطلب قبل الشحن.</div></div>
            <div class="field"><label>موعد التسليم المفضل <em class="opt">(اختياري)</em></label><select [value]="ck.win" (change)="set({ win: inp($event) })"><option *ngFor="let x of WINDOWS" [selected]="x === ck.win">{{ x }}</option></select></div>
            <div class="field"><label>ملاحظات على الطلب <em class="opt">(اختياري)</em></label><input type="text" [value]="ck.notes" (input)="set({ notes: inp($event) })" /></div>
            <div class="ck-card ck-pay">
              <div class="sumrow"><span>المنتجات</span><b>{{ unknown ? 'يُؤكَّد بعد الطلب' : money(sub) }}</b></div>
              <div *ngIf="discount" class="sumrow" style="color:var(--bur)"><span>خصم ({{ coupon.code }})</span><b>− {{ money(discount) }}</b></div>
              <div class="sumrow"><span>الشحن</span><b>{{ fee == null ? 'نؤكده معكم قبل الشحن' : fee === 0 ? 'مجاني' : money(fee) }}</b></div>
              <div *ngIf="cfg.min > 0" class="sumrow"><span>مدة التوصيل المتوقعة</span><b>من {{ w.from }} إلى {{ w.to }}</b></div>
              <div class="sumrow total"><span>{{ fee == null ? 'إجمالي المنتجات' : (ck.pay === 'xpay' || ck.pay === 'instapay' ? 'المبلغ المطلوب دفعه' : 'الإجمالي عند الاستلام') }}</span><b>{{ total == null ? 'سيتم تأكيد السعر عند التواصل' : money(total) }}</b></div>
              <div *ngIf="fee == null && !unknown" class="tag">لم تُسجَّل مصاريف الشحن لمحافظتكم بعد، وسنتصل بكم لتأكيدها قبل الشحن. لا يُدفع أي مبلغ قبل ذلك.</div>
            </div>
            <div *ngIf="otp" class="glass" role="dialog" aria-label="تأكيد رقم الموبايل" style="margin-top:var(--sp-14);padding:var(--sp-14);text-align:center">
              <b>نأكد رقم موبايلكم أولًا</b>
              <p class="tag" style="margin:var(--sp-4) 0 var(--sp-10)">للطلبات الكبيرة نرسل رمزًا من 6 أرقام إلى <bdi dir="ltr">{{ ck.phone }}</bdi> قبل تأكيد الطلب. سلتكم وبياناتكم محفوظة.</p>
              <button *ngIf="!otp.sent" type="button" class="btn full" style="min-height:44px" [disabled]="otp.busy" (click)="otpSend()">{{ otp.busy ? 'جارٍ الإرسال...' : 'أرسلوا لي الرمز' }}</button>
              <ng-container *ngIf="otp.sent">
                <input type="text" dir="ltr" inputmode="numeric" maxlength="6" autocomplete="one-time-code" autofocus aria-label="رمز التأكيد" style="font-size:16px;min-height:44px;width:100%;max-width:320px;text-align:center;letter-spacing:4px" [value]="otp.code" (input)="otpCode($event)" />
                <button type="button" class="btn full" style="min-height:44px;margin-top:8px" [disabled]="otp.busy || otp.code.length !== 6" (click)="otpVerify()">{{ otp.busy ? 'جارٍ التأكيد...' : 'تأكيد وإتمام الطلب' }}</button>
                <button type="button" class="linkbtn" style="min-height:44px" [disabled]="otp.busy || otp.left > 0" (click)="otpSend()">{{ otp.left > 0 ? 'إعادة الإرسال بعد ' + otp.left + ' ثانية' : 'أعد الإرسال' }}</button>
              </ng-container>
              <div *ngIf="otp.err" class="si-err" role="alert">{{ otp.err }}</div>
              <button type="button" class="linkbtn" style="min-height:44px" (click)="otpCancel()">رجوع لتعديل الطلب</button>
            </div>
            <button class="btn full" [disabled]="busy || coBlocked.length > 0" style="margin-top:var(--sp-14);min-height:var(--ctl-h);font-size:var(--fs-md)" (click)="submit()">{{ busy ? 'جارٍ إرسال الطلب...' : ck.pay === 'xpay' ? 'تأكيد الطلب والدفع إلكترونيًا' : 'تأكيد الطلب' }}</button>
            <button class="wz-back" (click)="set({ step: 1 }); scrollTop()">العودة لتعديل البيانات</button>
          </ng-container>
          <div class="ck-help">
            <div class="tag">للاستبدال والاسترجاع، يرجى الاطلاع على <a href="/returns" style="color:var(--bur)">سياسة الاستبدال والاسترجاع</a>.</div>
            <a *ngIf="cfg.wa" class="ck-wa" [href]="waLink" target="_blank" rel="noopener">تحتاجون إلى مساعدة؟ تواصلوا معنا عبر واتساب</a>
          </div>
        </div>
      </div>
    </ng-container>
  </main>
  `,
})
export class CartPage implements OnInit, OnDestroy, DoCheck {
  private _rp = repaintSelf();
  mounted = false;
  cfg: any = { fees: {}, closed: [], freeOver: 0, instapay: null, xpay: false, min: 0, max: 0, wa: '', loaded: false };
  stock: any = null;
  editOpen = false;
  crossAll: any[] = [];
  ck: any;
  bad: any = {};
  coupon: any = null;
  showSign = false;
  handoff: any = null;
  cpMsg = '';
  cpIn = '';
  busy = false;
  acct: any = { need: false, avail: false, user: null };
  done: any = null;
  pa: any = { home: null, work: null, rec: null };
  sel = '';
  openK: any = {};
  otherOn = false;
  welcomeOk = false;
  prl: any = { allowed: ['cod', 'card', 'fawry'], reasons: [] };
  saved: any[] = [];
  honeyText = '';
  GOVS = GOVS;
  WINDOWS = WINDOWS;
  msg = FIELD_MSG;
  money = money;
  imgW = imgW;
  private t0 = Date.now();
  private ic = false;
  private doneRef = false;
  private lock = false;
  private leadT: any = null;
  private sent: Record<string, number> = {};
  private visListener = () => { if (document.visibilityState === 'visible') this.loadStock().then((m) => { if (m) { this.stock = m; this.reconcile(m); } }); };
  private hideListener = () => { if (this.ic && !this.doneRef && (this.ck.name || this.ck.phone || this.ck.addr)) track('checkout_abandoned', 'step' + this.ck.step); };
  private pagehideLead = () => this.saveLead();

  constructor() {
    const g: any = store.get('panda_guest', null) || {};
    let d: any = null; try { d = JSON.parse(sessionStorage.getItem('panda_ck_draft') || 'null'); } catch { /* ignore */ }
    d = d && typeof d === 'object' ? d : {};
    const pick = (k: string, gv: any, def: any) => (d[k] !== undefined && d[k] !== null ? d[k] : (gv !== undefined && gv !== null ? gv : def));
    this.ck = { step: 1, name: pick('name', g.n, ''), phone: pick('phone', g.p, ''), email: pick('email', g.e, ''), gov: pick('gov', g.g, ''), city: pick('city', g.c, ''), addr: pick('addr', g.a, ''), bld: pick('bld', g.b, ''), floor: pick('floor', g.f, ''), apt: pick('apt', g.ap, ''), landmark: pick('landmark', g.l, ''), rc: pick('rc', g.rc, ''), alt: pick('alt', g.alt, ''), dnote: pick('dnote', g.dnote, ''), at: pick('at', g.at, 'home'), win: pick('win', g.win, 'أي وقت'), notes: pick('notes', '', ''), pin: (d.pin || g.pin) && (d.pin || g.pin).lat && (d.pin || g.pin).lng ? (d.pin || g.pin) : null, pay: 'cod', remember: !!g.n };
  }

  inp(e: Event) { return (e.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value; }
  get items() { return cart.items(); }
  get gated() { return this.acct.need && !this.acct.user; }
  get emailLocked() { return !!(this.acct.user && this.acct.user.email); }
  get hasPa() { return !!(this.pa.home || this.pa.work); }
  npEdit = false;
  get knownNP() { return !!(this.acct.user && this.ck.name && this.ck.name.trim().length >= 2 && /^01[0125]\d{8}$/.test(normPhone(this.ck.phone))); }
  get welcomeUsed() { return !this.welcomeOk; }
  get coAny() { return this.items.some((it: any) => { const pr = this.crossAll.find((x) => x.id === it.id); return !!pr && String(typeof pr.tags === 'string' ? pr.tags : JSON.stringify(pr.tags || [])).includes('card-only'); }); }
  get okCod() { return this.prl.allowed.includes('cod') && !this.coAny; }
  get okOnline() { return this.prl.allowed.includes('card') || this.prl.allowed.includes('fawry'); }
  get sub() { return cart.subtotal(); }
  // The saved coupon is re-checked 400ms after the cart subtotal changes (live parity).
  private lastSub = cart.subtotal(); private subTimer: any;
  ngDoCheck() {
    const sub = cart.subtotal();
    if (sub === this.lastSub) return;
    this.lastSub = sub;
    clearTimeout(this.subTimer);
    if (!this.coupon || this.coupon.affiliate) return;
    this.subTimer = setTimeout(() => this.recheckCoupon(), 400);
  }
  async recheckCoupon() {
    const c = this.coupon; if (!c || c.affiliate) return;
    try {
      const r = await api('/api/coupon', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ code: c.code, device_id: store.get('lm_dev', ''), subtotal: cart.subtotal(), phone: this.ck.phone, governorate: this.ck.gov, address: this.ck.addr }) });
      if (!this.coupon || this.coupon.code !== c.code || !r) return;
      if (r.ok && !r.affiliate) { if (r.discount !== c.discount) { this.coupon = { code: c.code, discount: r.discount }; toast(`تم تحديث الخصم. وفّرتم ${money(r.discount)}`); } }
      else if (r.ok === false) {
        this.coupon = null; store.set('panda_coupon', '');
        toast(r.reason === 'min_order' ? `يُطبَّق رمز الخصم على الطلبات التي تبلغ ${money(r.min || 0)} أو أكثر. أُلغي الخصم بعد تعديل السلة` : 'أُلغي رمز الخصم لأنه لم يعد متاحًا لهذه السلة');
      }
    } catch { /* ignore */ }
  }
  get unknown() { return cart.hasUnknownPrice(); }
  get discount() { return this.coupon ? Math.min(this.coupon.discount, this.sub) : 0; }
  get fee() { let f = this.ck.gov ? (this.cfg.fees[this.ck.gov] ?? null) : null; if (this.cfg.freeOver > 0 && !this.unknown && this.sub - this.discount >= this.cfg.freeOver) f = 0; return f; }
  get total() { return this.unknown ? null : this.sub - this.discount + (this.fee || 0); }
  get openGovs() { return GOVS.filter((g) => !this.cfg.closed.includes(g)); }
  get left() { return this.cfg.freeOver - (this.sub - this.discount); }
  get w() { return deliveryWindow(this.cfg.min, this.cfg.max); }
  get waLink() { const w = this.cfg.wa; return 'https://wa.me/' + (w.startsWith('+') ? w.slice(1) : w.startsWith('0') ? '20' + w.slice(1) : w); }
  get coBlocked() { return (this.cfg.xpay || !this.cfg.loaded) ? [] : this.items.map((it: any, i: number) => ({ it, i })).filter(({ it }: any) => { const pr = this.crossAll.find((x) => x.id === it.id); return !!pr && String(typeof pr.tags === 'string' ? pr.tags : JSON.stringify(pr.tags || [])).includes('card-only'); }); }
  get cross(): any[] {
    if (!this.crossAll.length) return [];
    const inCart = new Set(this.items.map((i: any) => i.id)), subs = new Set(), cats = new Set();
    for (const it of this.items) { const p = this.crossAll.find((x) => x.id === it.id); if (p) { if (p.category) cats.add(p.category); if (p.subcategory) subs.add(p.subcategory); } }
    const ok = (p: any) => !inCart.has(p.id) && p.price != null && (stockOf(p) === null || (stockOf(p) as number) > 0);
    let recs = this.crossAll.filter((p) => ok(p) && p.subcategory && subs.has(p.subcategory));
    recs = recs.concat(this.crossAll.filter((p) => ok(p) && !recs.includes(p) && p.category && cats.has(p.category)));
    return recs.sort((a, b) => a.price - b.price).slice(0, 3);
  }

  closedGov(g: string) { return !!g && this.cfg.closed.includes(g); }
  val() {
    const name = this.ck.name.trim(), phone = normPhone(this.ck.phone), addr = this.ck.addr.trim(), city = this.ck.city.trim(), bld = this.ck.bld.trim();
    return { name: name.length < 2, phone: !/^01[0125]\d{8}$/.test(phone), gov: !this.ck.gov, city: city.length < 2, addr: addr.length < 4, bld: !bld, _: { name, phone, addr, city, bld } };
  }
  get complete() { const vb = this.val(); return !['name', 'phone', 'gov', 'city', 'addr', 'bld'].some((k) => (vb as any)[k]) && !this.closedGov(this.ck.gov); }
  get collapsed() { return (this.hasPa || this.complete) && !this.editOpen; }
  touch(k: string) { this.bad = { ...this.bad, [k]: (this.val() as any)[k] }; }
  set(o: any) {
    const wasStep = this.ck.step;
    this.ck = { ...this.ck, ...o };
    try { const { pay, step, remember, ...d } = this.ck; sessionStorage.setItem('panda_ck_draft', JSON.stringify(d)); } catch { /* ignore */ }
    if (o.step === 2 && wasStep !== 2) { this.loadRules(); this.loadSaved(); }
    if (o.phone !== undefined && this.acct.user) this.checkWelcome();
  }
  scrollTop() { requestAnimationFrame(() => { const el = document.querySelector('.cartlay'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }); }
  scrollToCartItem() { const el = document.querySelector('.cartlay .citem'); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  removeItem(i: number) { cart.remove(i); }
  setQty(i: number, q: number) { cart.setQty(i, q); }
  incQty(i: number, it: any) { if (it.qty >= this.availFor(it)) return toast('هذه آخر كمية متاحة من المنتج'); cart.setQty(i, it.qty + 1); }
  availFor(it: any, m: any = this.stock) { if (!m) return 20; const a = m[it.id + '|' + (it.variant_id ?? '')]; return a === undefined ? 0 : Math.min(20, a); }
  addrIncomplete(a: any) { return !(a.gov && a.city && a.addr && a.bld); }
  addrBrief(a: any) { return [a.city && 'المنطقة: ' + a.city, a.addr && 'الشارع: ' + a.addr].filter(Boolean).join('، '); }
  addrLinesOf(a: any) { return addrLines(a); }
  nameOf(a: any, rec: any) { return a && a.other ? { name: a.name || '', phone: a.phone || '' } : { name: (rec && rec.name) || (a && a.name) || '', phone: (rec && rec.phone) || (a && a.phone) || '' }; }
  fillFrom(a: any, key: string, rec: any) { return { ...this.nameOf(a, rec), gov: a.gov || '', city: a.city || '', addr: a.addr || '', bld: a.bld || '', floor: a.floor || '', apt: a.apt || '', landmark: a.landmark || '', pin: a.pin || null, at: key }; }
  pickAddr(key: string) { const a = this.pa[key]; if (!a) return; this.set(this.fillFrom(a, key, this.pa.rec)); this.otherOn = !!a.other; this.sel = key; this.editOpen = false; this.bad = {}; }
  addSlot(k: string) { this.sel = k; this.otherOn = false; this.set({ ...this.nameOf(null, this.pa.rec), gov: '', city: '', addr: '', bld: '', floor: '', apt: '', landmark: '', pin: null, at: k }); this.editOpen = true; this.bad = {}; }
  useSaved(a: any) { this.set({ gov: a.governorate, addr: a.address, landmark: '', at: a.address_type === 'work' ? 'work' : 'home', pin: a.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng } : null }); }
  async pickPin() { const pin = await pickLocation(this.ck.pin); if (!pin) return; await loadGovs(); const g = govFromPin(pin); const ar = suggestArea(pin); this.set({ pin, ...(g ? { gov: g } : {}), ...(ar && !this.ck.city ? { city: ar } : {}) }); if (!g) toast('تم تحديد الموقع، لكن تعذّر معرفة المحافظة. يرجى اختيارها يدويًا'); }
  phoneInput(e: Event) { this.set({ phone: this.inp(e) }); clearTimeout(this.leadT); this.leadT = setTimeout(() => this.saveLead(), 2500); }
  signedIn(u: any) { this.acct = { need: false, avail: true, user: u }; this.showSign = false; this.ck = { ...this.ck, name: this.ck.name || (u && u.name) || '', email: (u && u.email) || this.ck.email }; setTimeout(() => this.loadProfile(), 50); this.checkWelcome(); }
  signedInGated(u: any) { this.acct = { need: true, user: u }; if (!this.ck.name && u && u.name) this.set({ name: u.name }); this.checkWelcome(); }
  showSignFromCoupon() { this.showSign = true; this.set({ step: 1 }); setTimeout(() => { const el = document.getElementById('ck-signin'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 150); }
  itemMeta(it: any): string { return [it.color && 'اللون: ' + it.color, it.size && 'المقاس: ' + it.size].filter(Boolean).join(' · '); }
  fullAddr() { const ck = this.ck; return [ck.city && ck.city.trim(), ck.addr.trim(), ck.bld.trim() && 'عمارة ' + ck.bld.trim(), ck.floor.trim() && 'الدور ' + ck.floor.trim(), ck.apt.trim() && 'شقة ' + ck.apt.trim()].filter(Boolean).join('، ') + (ck.landmark.trim() ? ' (علامة مميزة: ' + ck.landmark.trim() + ')' : ''); }

  private fire(ev: string, extra?: any) { if (this.sent[ev] && !extra) return; this.sent[ev] = 1; track(ev, 'step' + this.ck.step, null, null); }

  loadProfile() {
    api('/api/auth/profile', { headers: authHeader() }).then((r) => {
      const ok = (a: any) => (a && (a.addr || a.city) ? a : null);
      const h = ok(r && r.delivery), w = ok(r && r.work);
      const rec = r && r.recipient && r.recipient.name && r.recipient.phone ? r.recipient : null;
      this.pa = { home: h, work: w, rec };
      if (rec) this.ck = { ...this.ck, name: this.ck.name || rec.name, phone: this.ck.phone || rec.phone };
      if (!h && !w) return;
      let draft: any = null; try { draft = JSON.parse(sessionStorage.getItem('panda_ck_draft') || 'null'); } catch { /* ignore */ }
      const last = (r && r.last_at) || store.get('panda_last_addr', '');
      const match = draft && draft.addr ? (h && h.addr === draft.addr ? 'home' : w && w.addr === draft.addr ? 'work' : '') : '';
      const key = draft && draft.addr ? (match || (draft.at === 'work' ? 'work' : 'home')) : ((last === 'work' && w) ? 'work' : (h ? 'home' : 'work'));
      this.sel = key;
      if (draft && draft.addr && !match) return;
      if (!(key === 'work' ? w : h)) { this.ck = { ...this.ck, ...this.nameOf(null, rec), at: key }; return; }
      const a = key === 'work' ? w : h;
      this.otherOn = !!a.other;
      this.ck = { ...this.ck, ...this.fillFrom(a, key, rec) };
    }).catch(() => {});
  }

  checkWelcome() {
    if (!this.acct.user) { this.welcomeOk = false; return; }
    const offerPhone = normPhone(this.ck.phone);
    api('/api/coupon?offer=WELCOME10&device=' + encodeURIComponent(store.get('lm_dev', '')) + '&phone=' + encodeURIComponent(offerPhone || ''), { headers: authHeader() }).then((r) => { this.welcomeOk = !!(r && r.offer); }).catch(() => { this.welcomeOk = false; });
  }

  loadRules() {
    api('/api/pay/rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gov: this.ck.gov, lat: this.ck.pin ? this.ck.pin.lat : undefined, lng: this.ck.pin ? this.ck.pin.lng : undefined, phone: this.ck.phone, total: cart.subtotal(), items: cart.items().map((i: any) => ({ product_id: i.id })) }) })
      .then((r) => { if (r && Array.isArray(r.allowed)) { this.prl = { allowed: r.allowed, reasons: r.reasons || [] }; const on = r.allowed.includes('card') || r.allowed.includes('fawry'); if (this.ck.pay === 'xpay' && !on) this.set({ pay: 'cod' }); else if (this.ck.pay === 'cod' && !r.allowed.includes('cod') && on) this.set({ pay: 'xpay' }); } }).catch(() => {});
  }

  loadSaved() {
    const ph = String(this.ck.phone || '').replace(/[\s-]/g, '');
    if (!/^01\d{9}$/.test(ph)) return;
    const dev = store.get('lm_dev', ''); if (!dev) return;
    fetch('/api/my-addresses?phone=' + encodeURIComponent(ph) + '&device=' + encodeURIComponent(dev), { cache: 'no-store' }).then((r) => r.json()).then((d) => { if (d && Array.isArray(d.addresses)) this.saved = d.addresses; }).catch(() => {});
  }

  async loadStock() {
    try {
      let tp = ''; try { tp = sessionStorage.getItem('pk_tp') || ''; } catch {}
      const d = await api('/api/products' + (tp ? '?tp=' + encodeURIComponent(tp) : '')); const m: any = {};
      this.crossAll = d.products || [];
      for (const p of d.products || []) {
        const vars = Array.isArray(p.variants) ? p.variants : [];
        if (vars.length) for (const v of vars) m[p.id + '|' + v.id] = Math.max(0, Number(v.stock) || 0);
        else m[p.id + '|'] = p.stock == null ? 20 : Math.max(0, Number(p.stock) || 0);
      }
      return m;
    } catch { return null; }
  }
  reconcile(m: any = this.stock): boolean {
    if (!m) return false;
    let changed = false; const kept: any[] = [], notes: string[] = [];
    for (const it of cart.items()) {
      const av = this.availFor(it, m);
      if (av <= 0) { changed = true; notes.push(`«${it.name}» أُزيل من السلة لعدم توفره حاليًا`); continue; }
      if (!(it.qty >= 1) || !Number.isFinite(Number(it.qty))) { it.qty = 1; changed = true; notes.push(`تم تصحيح كمية «${it.name}» وفقًا للمتاح`); }
      // name, code, image and price always come from the live catalogue (variant values first)
      const lp: any = (this.crossAll || []).find((x: any) => x.id === it.id);
      if (lp) {
        const lv: any = it.variant_id != null && Array.isArray(lp.variants) ? lp.variants.find((x: any) => x.id === it.variant_id) : null;
        const np = lv && lv.price_override != null ? lv.price_override : lp.price;
        if (np != null && Number(np) > 0 && Number(it.price) !== Number(np)) { if (it.price != null) { changed = true; notes.push(`تم تحديث سعر «${lp.name || it.name}» بالسعر الحالي`); } it.price = Number(np); }
        const nn = lp.name || it.name, nc = (lv && lv.sku) || lp.code || it.code, ni = (lv && lv.image_url) || lp.image_url || it.image_url;
        if (it.name !== nn || (it.code || '') !== (nc || '') || (it.image_url || '') !== (ni || '')) changed = true;
        it.name = nn; it.code = nc; it.image_url = ni;
      }
      if (it.qty > av) { it.qty = av; changed = true; notes.push(`تم تعديل كمية «${it.name}» إلى ${av} وهي الكمية المتاحة`); }
      kept.push(it);
    }
    if (changed) { cart.save(kept); notes.forEach((n, i) => setTimeout(() => toast(n), i * 2300)); }
    return changed;
  }

  saveLead() {
    const phone = String(this.ck.phone).replace(/[\s-]/g, '');
    if (!/^01\d{9}$/.test(phone) || !cart.items().length) return;
    api('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, name: this.ck.name, items: cart.items().map((i: any) => ({ id: i.id, name: i.name, size: i.size, qty: i.qty, price: i.price })), total: cart.subtotal() }) }).catch(() => {});
  }

  async restoreCoupon() {
    const code = String(store.get('panda_coupon', '') || ''); const sub = cart.subtotal(); if (!code || !sub || this.coupon) return;
    try {
      const r = await api('/api/coupon', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ code, device_id: store.get('lm_dev', ''), subtotal: sub, phone: this.ck.phone, governorate: this.ck.gov, address: this.ck.addr }) });
      if (r && r.ok) { this.coupon = { code, discount: r.discount, affiliate: !!r.affiliate }; this.cpMsg = r.affiliate ? 'تم تسجيل كود المسوّق' : `تم تطبيق الخصم. وفّرتم ${money(r.discount)}`; } else store.set('panda_coupon', '');
    } catch { /* keep saved code for next visit */ }
  }
  async applyCoupon() {
    if (this.coupon) { this.coupon = null; this.cpMsg = ''; store.set('panda_coupon', ''); return; }
    const code = this.cpIn.trim(); if (!code) { this.cpMsg = 'أدخلوا رمز الخصم أولًا'; return; }
    try {
      const r = await api('/api/coupon', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ code, device_id: store.get('lm_dev', ''), subtotal: cart.subtotal(), phone: this.ck.phone, governorate: this.ck.gov, address: this.ck.addr }) });
      if (!r.ok) { if (code.toUpperCase() === 'WELCOME10' && (r.reason === 'used' || r.reason === 'not_eligible')) store.set('panda_welcome_used', true); this.cpMsg = r.reason === 'min_order' ? `يُطبَّق رمز الخصم على الطلبات التي تبلغ ${money(r.min || 0)} أو أكثر` : (WHY[r.reason] || 'رمز الخصم غير صالح. يرجى التأكد منه'); return; }
      this.coupon = { code: code.toUpperCase(), discount: r.discount, affiliate: r.affiliate }; store.set('panda_coupon', code.toUpperCase()); this.cpMsg = r.affiliate ? 'تم تسجيل كود المسوّق' : `تم تطبيق الخصم. وفّرتم ${money(r.discount)}`;
    } catch (e: any) { this.cpMsg = e.status === 429 ? 'تكررت المحاولات. يرجى الانتظار قليلًا ثم المحاولة مجددًا' : 'تعذّر التحقق من الرمز حاليًا'; }
  }

  async toReview() {
    const v = this.val(); const b = { name: v.name, phone: v.phone, gov: v.gov, city: v.city, addr: v.addr, bld: v.bld };
    this.bad = b;
    const first = ['name', 'phone', 'gov', 'city', 'addr', 'bld'].find((k) => (b as any)[k]);
    if (first && this.collapsed) { this.editOpen = true; toast('أكملوا بيانات العنوان للمتابعة'); return; }
    if (first) { toast(FIELD_MSG[first]); const el = document.querySelector('[data-f="' + first + '"]'); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); const i = (el.matches('input,select,textarea') ? el : el.querySelector('input,select,textarea')) as HTMLElement | null; if (i) i.focus({ preventScroll: true }); } return; }
    if (this.closedGov(this.ck.gov)) { toast(`نعتذر، لا يتوفر التوصيل إلى ${this.ck.gov} حاليًا. يرجى اختيار محافظة أخرى`); return; }
    { const m = await this.loadStock(); if (m) { this.stock = m; if (this.reconcile(m)) return; } }
    { const co = cart.items().filter((it: any) => { const pr = this.crossAll.find((x) => x.id === it.id); return pr && (Array.isArray(pr.tags) ? pr.tags : []).includes('card-only'); }); if (co.length && !this.cfg.xpay) { toast(`المنتج «${co[0].name}» متاح بالدفع الإلكتروني فقط، والدفع الإلكتروني غير متاح حاليًا. يرجى إزالته من السلة أو المحاولة لاحقًا`); return; } }
    if (this.coupon && !this.coupon.affiliate) {
      try {
        const fa = [v._.city, v._.addr, v._.bld && 'عمارة ' + v._.bld].filter(Boolean).join('، ');
        const r = await api('/api/coupon', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ code: this.coupon.code, device_id: store.get('lm_dev', ''), subtotal: cart.subtotal(), phone: v._.phone, governorate: this.ck.gov, address: fa }) });
        if (r.ok && !r.affiliate) { if (r.discount !== this.coupon.discount) this.coupon = { code: this.coupon.code, discount: r.discount }; }
        else if (!r.ok) { this.coupon = null; this.cpMsg = ''; toast('تم إلغاء رمز الخصم لأنه غير متاح لهذا الطلب: ' + (r.reason === 'min_order' ? `الحد الأدنى ${money(r.min || 0)}` : (WHY[r.reason] || 'تعذّر قبول الرمز')) + '. الإجمالي أدناه بعد الإلغاء'); }
      } catch (e) {}
    }
    this.fire('customer_info_completed'); this.fire('address_completed'); this.fire('order_reviewed');
    this.set({ name: v._.name, phone: v._.phone, addr: v._.addr, city: v._.city, bld: v._.bld, step: 2 });
    this.scrollTop();
  }

  normAlt() { return normPhone(String(this.ck.alt || '').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776)).replace(/\D/g, '')); }
  altIn(e: Event) { const t = e.target as HTMLInputElement; const v = String(t.value).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776)).replace(/\D/g, ''); if (v !== t.value) t.value = v; this.set({ alt: v }); }
  // Risk-based phone check: the server asks for a code only for large or flagged orders.
  otp: any = null; proof = '';
  async otpSend() {
    const o = this.otp; if (!o || o.busy) return; o.busy = true; o.err = '';
    try { await api('/api/otp/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: normPhone(this.ck.phone), email: (this.ck.email || '').trim() || undefined, purpose: 'order' }) }); o.sent = true; o.left = 60; clearInterval(o.t); o.t = setInterval(() => { o.left = Math.max(0, o.left - 1); if (!o.left) clearInterval(o.t); }, 1000); }
    catch (e: any) { o.err = ({ wait: 'يرجى الانتظار دقيقة قبل طلب رمز جديد', too_many: 'محاولات كثيرة. يرجى المحاولة لاحقًا', otp_unavailable: 'تعذّر إرسال الرمز حاليًا. تواصلوا معنا عبر واتساب', send_failed: 'تعذّر إرسال الرمز. حاولوا مرة أخرى' } as any)[e.message] || 'تعذّر إرسال الرمز'; if (e.message === 'wait') o.sent = true; }
    o.busy = false;
  }
  otpCode(e: Event) { const o = this.otp; const v = String((e.target as HTMLInputElement).value).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776)).replace(/\D/g, '').slice(0, 6); (e.target as HTMLInputElement).value = v; o.code = v; o.err = ''; if (v.length === 6) this.otpVerify(); }
  async otpVerify() {
    const o = this.otp; if (!o || o.busy || o.code.length !== 6) return; o.busy = true; o.err = '';
    try {
      const v: any = await api('/api/otp/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: normPhone(this.ck.phone), code: o.code, purpose: 'order' }) });
      this.proof = v.verified_token; clearInterval(o.t); this.otp = null; this.lock = false; this.submit(); return;
    } catch (e: any) { o.err = ({ wrong_code: 'الرمز غير صحيح', expired: 'انتهت صلاحية الرمز. اطلبوا رمزًا جديدًا', too_many_tries: 'محاولات كثيرة. اطلبوا رمزًا جديدًا', too_many: 'محاولات كثيرة. يرجى المحاولة لاحقًا' } as any)[e.message] || 'تعذّر التحقق من الرمز'; o.code = ''; }
    o.busy = false;
  }
  otpCancel() { if (this.otp) clearInterval(this.otp.t); this.otp = null; }
  async submit() {
    if (this.lock) return; this.lock = true;
    if (this.closedGov(this.ck.gov)) { this.lock = false; this.set({ step: 1 }); toast(`نعتذر، لا يتوفر التوصيل إلى ${this.ck.gov} حاليًا`); return; }
    if (this.reconcile()) { this.lock = false; toast('تم تعديل الكميات بحسب المتاح. يرجى مراجعة السلة ثم التأكيد مجددًا'); return; }
    this.busy = true; this.fire('order_submitted');
    const ck = this.ck; const fee = this.fee; const total = this.total;
    const body = {
      phone_proof: this.proof || undefined, tp: (() => { try { return sessionStorage.getItem('pk_tp') || undefined; } catch { return undefined; } })(), customer_name: ck.name, phone: ck.phone, email: ((this.emailLocked ? this.acct.user.email : ck.email) || '').trim() || undefined, governorate: ck.gov, address: this.fullAddr(), notes: ck.notes, expected_total: total == null || fee == null ? undefined : total,
      address_type: ck.at, delivery_window: ck.win, lat: ck.pin ? ck.pin.lat : undefined, lng: ck.pin ? ck.pin.lng : undefined,
      coupon: this.coupon ? this.coupon.code : undefined, website: this.honeyText || '', t: Date.now() - this.t0,
      items: cart.items().map((i: any) => ({ product_id: i.id, variant_id: i.variant_id ?? undefined, size: i.size, qty: i.qty })),
      recipient_name: (ck.rc || '').trim() || undefined, alt_phone: this.normAlt() || undefined, delivery_note: (ck.dnote || '').trim() || undefined,
      payment_method: fee == null ? 'cod' : ck.pay,
      device_id: (() => { let d = store.get('lm_dev', ''); if (!d) { d = 'd' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); store.set('lm_dev', d); } return d; })(),
    };
    try {
      const r = await api('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify(body) });
      store.set('panda_guest', { n: ck.name, p: ck.phone, e: ck.email, g: ck.gov, c: ck.city, a: ck.addr, b: ck.bld, f: ck.floor, ap: ck.apt, l: ck.landmark, rc: ck.rc, alt: ck.alt, dnote: ck.dnote, at: ck.at, win: ck.win, pin: ck.pin });
      if (this.acct.user) {
        const slot = this.sel === 'home' || this.sel === 'work' ? this.sel : (!this.pa[ck.at] ? ck.at : '');
        if (slot) api('/api/auth/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ [slot === 'work' ? 'work' : 'delivery']: { name: ck.name, phone: ck.phone, gov: ck.gov, city: ck.city, addr: ck.addr, bld: ck.bld, floor: ck.floor, apt: ck.apt, landmark: ck.landmark, at: slot, pin: ck.pin, other: false } }) }).catch(() => {});
        if (!this.pa.rec) api('/api/auth/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ recipient: { name: ck.name, phone: ck.phone } }) }).catch(() => {});
        store.set('panda_last_addr', slot || ck.at);
      }
      this.doneRef = true; try { sessionStorage.removeItem('panda_ck_draft'); } catch { /* ignore */ }
      const my: any[] = store.get('panda_my_orders', []) || []; my.unshift({ code: r.code, t: r.track_token || '', total: r.total, at: Date.now() }); store.set('panda_my_orders', my.slice(0, 20));
      const contents = cart.items().map((i: any) => ({ id: String(i.id), quantity: i.qty }));
      cart.clear();
      track('order_confirmed', r.code); track('order_placed', r.code, 'Purchase', { value: r.total, currency: 'EGP', order_id: r.code, contents });
      if (r.payment && r.payment.method === 'xpay') {
        try {
          const pr = await api('/api/pay/xpay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: r.code }) });
          if (pr && pr.url) { store.set('panda_last_pay', { c: r.code, p: ck.phone }); this.handoff = { code: r.code, t: r.track_token || '', total: r.total, url: pr.url, method: ck.pay }; this.busy = false; window.scrollTo({ top: 0 }); return; }
        } catch { /* fall through to the order-saved screen */ }
      }
      play('win'); setTimeout(confetti, 250);
      this.done = { code: r.code, t: r.track_token || '', total: r.total, payment: r.payment, pending: !!r.shipping_pending };
    } catch (err: any) {
      this.busy = false; this.lock = false;
      const d = err.data || {}, e = d.error;
      const refresh = () => this.loadStock().then((m) => { this.stock = m; this.reconcile(m); });
      if (e === 'otp_required') { this.proof = ''; this.otp = { sent: false, code: '', err: '', busy: false, left: 0, t: null }; return; }
      if (e === 'out_of_stock') { toast(`الكمية المطلوبة غير متوفرة: «${d.product}»${d.color ? ' | اللون: ' + d.color : ''}${d.size ? ' | المقاس: ' + d.size : ''} | المتاح حاليًا ${d.left} قطعة فقط. يرجى تعديل الكمية من السلة`); return refresh(); }
      if (String(e || '').startsWith('unknown product')) { toast('يوجد منتج في السلة غير متاح حاليًا. يرجى إزالته ثم المحاولة مجددًا'); return refresh(); }
      if (e === 'unknown variant') return toast('تغيّر لون أو مقاس أحد المنتجات في السلة. يرجى مراجعة السلة والمحاولة مجددًا');
      if (e === 'missing or invalid fields') { this.set({ step: 1 }); return toast('هناك بيانات ناقصة. يرجى مراجعة بيانات التوصيل'); }
      if (e === 'total_changed') { toast(`تم تحديث الإجمالي إلى ${money(d.total)}. يرجى مراجعته ثم التأكيد مجددًا`); return; }
      if (e === 'gov_closed') { toast(`نعتذر، لا يتوفر التوصيل إلى ${d.governorate || this.ck.gov} حاليًا`); return this.set({ step: 1 }); }
      if (e === 'login_required') { clearAuth(); this.acct = { need: true, user: null }; this.set({ step: 1 }); return toast('يرجى تسجيل الدخول لإتمام الطلب'); }
      if (e === 'order_too_large') return toast('قيمة الطلب أكبر من الحد المسموح للطلب الواحد. يرجى تقسيم الطلب أو التواصل معنا عبر واتساب');
      if (e === 'price_unavailable') return toast('أحد المنتجات في السلة غير متاح للطلب حاليًا. يرجى حذفه من السلة والمحاولة مجددًا');
      if (e === 'card_only_unavailable') return toast('يوجد في السلة منتج متاح بالدفع الإلكتروني فقط، والدفع الإلكتروني غير متاح حاليًا. يرجى إزالة هذا المنتج أو المحاولة لاحقًا');
      if (e === 'payment_not_allowed') { this.prl = { allowed: d.allowed || [], reasons: d.reasons || [] }; return toast((d.reasons && d.reasons[0]) || 'طريقة الدفع المختارة غير متاحة لهذا الطلب. يرجى اختيار طريقة أخرى'); }
      if (e === 'method_blocked') { this.set({ pay: d.method === 'cod' ? 'xpay' : 'cod' }); return toast(d.method === 'cod' ? 'نعتذر، الدفع عند الاستلام غير متاح لهذا الحساب أو الرقم حاليًا. يرجى اختيار الدفع الإلكتروني أو التواصل معنا عبر واتساب' : 'نعتذر، الدفع الإلكتروني غير متاح لهذا الحساب أو الرقم حاليًا. يرجى اختيار الدفع عند الاستلام أو التواصل معنا عبر واتساب'); }
      if (e === 'unavailable') return toast('نعتذر، تعذّر إكمال الطلب حاليًا. للمساعدة تواصلوا معنا عبر واتساب');
      if (e === 'zone_blocked') { toast('نعتذر، لا يتوفر التوصيل إلى منطقتكم حاليًا. نعمل على توسيع مناطق التوصيل'); return this.set({ step: 1 }); }
      if (err.status === 409) return toast('نعتذر، نفدت كمية أحد المنتجات في السلة. يرجى مراجعة الكميات');
      if (err.status === 429) { const ra = Number(d.retry_after) || 0; const m = Math.max(1, Math.ceil(ra / 60)); return toast('عدد الطلبات كبير خلال وقت قصير. ' + (ra ? `يمكنكم المحاولة مجددًا بعد ${m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m <= 10 ? m + ' دقائق' : m + ' دقيقة'}` : 'يرجى الانتظار دقائق ثم المحاولة مجددًا')); }
      if (e === 'coupon') { this.coupon = null; return toast('أُلغي رمز الخصم. تم تحديث الإجمالي، يرجى مراجعته ثم التأكيد. ' + (d.reason === 'min_order' ? `يُطبَّق رمز الخصم على الطلبات التي تبلغ ${money(d.min || 0)} أو أكثر` : (WHY[d.reason] || 'تم رفض رمز الخصم. يرجى إزالته والمحاولة مجددًا'))); }
      toast('لم يكتمل الطلب. ' + (err.status === 503 ? 'خدمة الطلبات غير متاحة حاليًا، يرجى المحاولة لاحقًا' : 'يرجى التأكد من الاتصال بالإنترنت والمحاولة مجددًا'));
    }
  }

  ngOnInit() {
    setHead('السلة | Panda Kids Store');
    this.mounted = true;
    if (this.items.length && !this.ic) { this.ic = true; this.fire('checkout_started'); track('initiate_checkout', '', 'InitiateCheckout', { value: cart.subtotal(), currency: 'EGP', num_items: this.items.reduce((n: number, i: any) => n + i.qty, 0) }); }
    authCfg().then((c) => {
      const u = authUser();
      this.acct = { need: !!c.login_required, avail: !!c.login_available, user: u };
      if (u && u.email) this.ck = { ...this.ck, email: u.email };
      if (u) { this.loadProfile(); this.checkWelcome(); this.restoreCoupon(); }
    });
    (async () => {
      let fees: any = {}, closed: string[] = [], freeOver = 0, instapay = null, xpay = false, min = 0, max = 0, wa = '';
      try { const sh = await api('/api/shipping'); fees = sh.fees || {}; closed = Array.isArray(sh.closed) ? sh.closed : []; } catch { /* defaults */ }
      try { const st = await api('/api/settings'); freeOver = Number(st.free_shipping_over) || 0; instapay = st.instapay || null; xpay = !!st.xpay; wa = String(st.contact_whatsapp || st.contact_phone || '').replace(/[^0-9+]/g, ''); min = Math.max(0, parseInt(st.delivery_min_days, 10) || 0); max = Math.max(min, parseInt(st.delivery_max_days, 10) || 0); } catch { /* defaults */ }
      this.cfg = { fees, closed, freeOver, instapay, xpay, min, max, wa, loaded: true };
      loadGovs();
      const smap = await this.loadStock();
      this.stock = smap; this.reconcile(smap);
      this.t0 = Date.now();
    })();
    document.addEventListener('visibilitychange', this.visListener);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.hideListener(); });
    window.addEventListener('pagehide', this.hideListener);
    window.addEventListener('pagehide', this.pagehideLead);
  }
  ngOnDestroy() {
    document.removeEventListener('visibilitychange', this.visListener);
    window.removeEventListener('pagehide', this.hideListener);
    window.removeEventListener('pagehide', this.pagehideLead);
    clearTimeout(this.leadT); clearTimeout(this.subTimer);
  }
}
