import { repaintSelf } from '../lib/repaint';
// Sign in / create account: Google, Facebook (if configured) and email one-time code.
// Ported 1:1 from the live store's src/components/SignIn.jsx.
import { ChangeDetectorRef, Component, ElementRef, inject, EventEmitter, Input, OnInit, Output, ViewChild } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { GOVS, api, toast, normPhone, store } from '../lib/lm';
import { authCfg, saveAuth, authHeader } from '../lib/auth';

const load = (src: string, id: string) => new Promise<void>((res, rej) => { if (document.getElementById(id)) return res(); const s = document.createElement('script'); s.id = id; s.src = src; s.async = true; s.onload = () => res(); s.onerror = () => rej(); document.head.appendChild(s); });
const DRAFT = 'panda_onboard_draft';
const EMPTY_ADDR = { gov: '', city: '', addr: '', bld: '', floor: '', apt: '', landmark: '', at: 'home', pin: null };
const ph0 = (v: any) => String(v || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776)).replace(/\D/g, '');
const post = (u: string, b: any) => api(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const ERR: Record<string, string> = { wrong_code: 'الرمز غير صحيح', expired: 'انتهت صلاحية الرمز. يرجى طلب رمز جديد', too_many_tries: 'محاولات كثيرة. يرجى طلب رمز جديد', wait: 'يرجى الانتظار دقيقة قبل طلب رمز جديد', too_many: 'محاولات كثيرة. يرجى المحاولة لاحقًا', invalid_email: 'البريد الإلكتروني غير صحيح', send_failed: 'تعذّر إرسال الرمز' };

@Component({
  selector: 'pk-sign-in',
  standalone: true,
  imports: [NgIf, NgFor],
  template: `
  <div *ngIf="pending" class="si-acct">
    <b class="si-acct-title">أكملوا بيانات الحساب</b>
    <p class="tag" style="margin:0">الاسم ورقم الموبايل مطلوبان للتواصل بشأن الطلبات. يمكنكم إضافة العنوان الآن أو إكماله عند الطلب.</p>
    <label class="si-acct-field"><span>الاسم بالكامل</span><input autocomplete="name" maxlength="80" [value]="name" (input)="name = inp($event); ferr = ''; draft()" /></label>
    <label class="si-acct-field"><span>رقم الموبايل (مطلوب)</span><input name="panda-recipient-mobile" type="tel" dir="ltr" inputmode="tel" autocomplete="tel-national" maxlength="14" placeholder="01xxxxxxxxx" [value]="phone" (input)="phone = ph($event); ferr = ''; draft()" /></label>
    <div class="si-acct-address">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><b>عنوان التوصيل</b><button type="button" class="linkbtn si-acct-skip" [disabled]="busy" (click)="save(true)">إضافته لاحقًا</button></div>
      <p class="tag" style="margin:.25rem 0 .75rem">يُحفظ في حسابكم لتسهيل الطلبات القادمة. يمكنكم تعديله لاحقًا.</p>
      <label class="si-acct-field"><span>المحافظة</span><select [value]="addr.gov" (change)="setA('gov', inp($event))"><option value="">اختاروا المحافظة</option><option *ngFor="let g of govs" [value]="g" [selected]="g === addr.gov">{{ g }}</option></select></label>
      <label class="si-acct-field"><span>المنطقة</span><input autocomplete="address-level2" maxlength="80" [value]="addr.city" (input)="setA('city', inp($event))" /></label>
      <label class="si-acct-field"><span>الشارع</span><input autocomplete="address-line1" maxlength="200" [value]="addr.addr" (input)="setA('addr', inp($event))" /></label>
      <div class="si-acct-row">
        <label class="si-acct-field"><span>العمارة</span><input maxlength="20" [value]="addr.bld" (input)="setA('bld', inp($event))" /></label>
        <label class="si-acct-field"><span>الدور (اختياري)</span><input maxlength="20" [value]="addr.floor" (input)="setA('floor', inp($event))" /></label>
        <label class="si-acct-field"><span>الشقة (اختياري)</span><input maxlength="20" [value]="addr.apt" (input)="setA('apt', inp($event))" /></label>
      </div>
      <label class="si-acct-field"><span>علامة مميزة (اختياري)</span><input maxlength="120" [value]="addr.landmark" (input)="setA('landmark', inp($event))" /></label>
    </div>
    <div *ngIf="ferr" id="siErr" class="si-err" role="alert">{{ ferr }}</div>
    <button type="button" class="btn si-send" [disabled]="busy" (click)="save(false)">{{ busy ? 'جارٍ الحفظ...' : 'حفظ البيانات والمتابعة' }}</button>
    <button type="button" class="linkbtn si-acct-skip" [disabled]="busy" (click)="save(true)">إضافة العنوان لاحقًا والمتابعة</button>
    <p class="tag" style="margin:0;text-align:center">عند تخطي العنوان، يُحفظ الاسم ورقم الموبايل فقط.</p>
  </div>
  <p *ngIf="!cfg && !pending" class="tag">جارٍ التحميل...</p>
  <p *ngIf="cfg && !any && !pending" class="tag">تسجيل الدخول غير متاح حاليًا.</p>
  <div *ngIf="cfg && any && !pending" class="si-methods" style="display:flex;flex-direction:column;gap:20px;align-items:center">
    <div *ngIf="cfg.google_client_id" class="si-google" #gbtn></div>
    <button *ngIf="cfg.facebook_app_id" type="button" class="btn" style="width:280px;background:#1877F2;color:#fff" (click)="fb()">المتابعة عبر Facebook</button>
    <div *ngIf="cfg.email_login" style="width:100%;max-width:320px;display:flex;flex-direction:column;gap:.6rem">
      <div *ngIf="cfg.google_client_id || cfg.facebook_app_id" class="tag" style="text-align:center">أو عبر البريد الإلكتروني</div>
      <input name="panda-login-email" type="email" dir="ltr" inputmode="email" autocomplete="email" placeholder="البريد الإلكتروني" [value]="email" [disabled]="sent" [attr.aria-invalid]="err && !sent ? 'true' : null" [attr.aria-describedby]="err && !sent ? 'siErr' : null" (input)="email = inp($event); err = ''" style="min-height:var(--ctl-h,44px);padding:0 .8rem;border-radius:12px;border:1px solid var(--line);background:var(--bg1);color:var(--ink);text-align:center" />
      <div *ngIf="err" id="siErr" class="si-err" role="alert">{{ err }}</div>
      <ng-container *ngIf="sent">
        <input type="text" dir="ltr" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="الرمز المكوّن من 6 أرقام" [value]="code" [attr.aria-invalid]="err ? 'true' : null" [attr.aria-describedby]="err ? 'siErr' : null" (input)="code = inp($event).replace(/\\D/g, ''); err = ''" style="min-height:var(--ctl-h,44px);padding:0 .8rem;border-radius:12px;border:1px solid var(--line);background:var(--bg1);color:var(--ink);text-align:center;letter-spacing:4px" />
        <button type="button" class="btn si-send" [disabled]="busy || code.length !== 6" (click)="verify()">تأكيد الرمز</button>
        <button type="button" class="linkbtn" (click)="sent = false; code = ''; err = ''">تغيير البريد أو إعادة الإرسال</button>
      </ng-container>
      <button *ngIf="!sent" type="button" class="btn si-send" [disabled]="busy" (click)="trySend()">{{ busy ? 'جارٍ الإرسال...' : 'إرسال رمز التحقق' }}</button>
    </div>
  </div>
  `,
})
export class SignInComponent implements OnInit {
  private _rp = repaintSelf();
  @Input() resume: any = null;
  @Output() onDone = new EventEmitter<any>();
  @ViewChild('gbtn') gbtn?: ElementRef;
  cfg: any = null;
  email = '';
  code = '';
  sent = false;
  busy = false;

  get any() { return this.cfg && (this.cfg.google_client_id || this.cfg.facebook_app_id || this.cfg.email_login); }
  inp(e: Event) { return (e.target as HTMLInputElement).value; }

  pending: any = null; ferr = ''; err = ''; busy2 = false;
  govs: string[] = GOVS;
  name = ''; phone = '';
  addr: any = { ...EMPTY_ADDR };
  setA(k: string, v: string) { this.addr = { ...this.addr, [k]: v }; this.ferr = ''; this.draft(); }
  ph(e: Event) {
    const v = (e.target as HTMLInputElement).value.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776)).replace(/\D/g, '');
    (e.target as HTMLInputElement).value = v; return v;
  }
  draft() { if (this.pending && this.pending.token) store.set(DRAFT, { token: this.pending.token, name: this.name, phone: this.phone, address: this.addr, at: Date.now() }); }
  async done(d: any) {
    saveAuth(d);
    let prof: any = null;
    try { prof = await api('/api/auth/profile', { headers: { Authorization: 'Bearer ' + d.token } }); } catch {}
    const rec = prof && (prof.recipient || prof.delivery);
    if (rec && /^01[0125]\d{8}$/.test(normPhone(rec.phone || ''))) { toast('تم تسجيل الدخول'); this.onDone.emit(d.user); return; }
    this.name = (rec && rec.name) || (d.user && d.user.name) || ''; this.phone = ''; this.ferr = '';
    this.addr = { ...EMPTY_ADDR, ...((prof && prof.delivery) || {}) };
    this.pending = d; this.paint();
  }
  async save(skipAddr: boolean) {
    if (this.busy) return;
    this.draft();
    const name = this.name.trim(), phone = normPhone(this.phone);
    if (name.length < 2) { this.ferr = 'يرجى إدخال الاسم'; return; }
    if (!/^01[0125]\d{8}$/.test(phone)) { this.ferr = 'يرجى إدخال رقم موبايل مصري صحيح (مثال: 01012345678)'; return; }
    const a = this.addr;
    if (!skipAddr && !(a.gov && String(a.city).trim() && String(a.addr).trim() && String(a.bld).trim())) { this.ferr = 'يرجى إكمال المحافظة والمنطقة والشارع ورقم العمارة، أو اختيار إضافة العنوان لاحقًا'; return; }
    this.busy = true; this.ferr = '';
    const body: any = { recipient: { name, phone } };
    if (!skipAddr) body.delivery = { ...a, name, phone, other: false };
    try {
      await api('/api/auth/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.pending.token }, body: JSON.stringify(body) });
      store.set(DRAFT, null);
      this.onDone.emit({ ...this.pending.user, name: this.pending.user.name || name });
    } catch { this.ferr = 'تعذّر حفظ البيانات. يرجى المحاولة مرة أخرى'; }
    this.busy = false; this.paint();
  }
  trySend() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.trim())) { this.err = 'يرجى إدخال بريد إلكتروني صحيح'; return; }
    this.send();
  }

  private cdr = inject(ChangeDetectorRef);
  private paint() { try { this.cdr.detectChanges(); } catch { /* destroyed */ } }
  ngOnInit() {
    const r = this.resume;
    const dr: any = store.get(DRAFT, null as any);
    if (r && r.token && dr && dr.token === r.token && dr.at && Date.now() - Number(dr.at) < 24 * 36e5) {
      this.name = String(dr.name || ''); this.phone = ph0(dr.phone || ''); this.addr = { ...EMPTY_ADDR, ...(dr.address || {}), pin: null }; this.pending = { token: dr.token, user: r.user };
    } else if (r && r.token) this.done(r);
    authCfg().then((c) => { this.cfg = c; this.paint(); this.setupGoogle(); });
  }

  private setupGoogle() {
    const cfg = this.cfg;
    if (!cfg || !cfg.google_client_id) return;
    load('https://accounts.google.com/gsi/client?hl=ar', 'gsi').then(() => {
      const g = (window as any).google;
      g.accounts.id.initialize({ client_id: cfg.google_client_id, callback: (r: any) => post('/api/auth/google', { credential: r.credential }).then((d) => this.done(d)).catch(() => toast('تعذّر تسجيل الدخول عبر Google')) });
      setTimeout(() => { if (this.gbtn) g.accounts.id.renderButton(this.gbtn.nativeElement, { theme: document.documentElement.dataset['theme'] === 'dark' ? 'filled_black' : 'outline', size: 'large', text: 'continue_with', locale: 'ar', width: 280, shape: 'pill' }); });
    }).catch(() => {});
  }

  async fb() {
    try {
      await load('https://connect.facebook.net/ar_AR/sdk.js', 'fbsdk');
      const FB = (window as any).FB;
      FB.init({ appId: this.cfg.facebook_app_id, version: 'v21.0', cookie: false, xfbml: false });
      FB.login((r: any) => { if (!r.authResponse) return toast('تم إلغاء تسجيل الدخول'); post('/api/auth/facebook', { access_token: r.authResponse.accessToken }).then((d: any) => this.done(d)).catch(() => toast('تعذّر تسجيل الدخول عبر Facebook')); }, { scope: 'public_profile,email' });
    } catch { toast('تعذّر فتح Facebook'); }
  }
  async send() { this.busy = true; try { await post('/api/auth/email-send', { email: this.email }); this.sent = true; this.err = ''; toast('تم إرسال الرمز إلى بريدكم'); } catch (e: any) { const m = ERR[e.message] || 'تعذّر إرسال الرمز'; this.err = m; toast(m); } this.busy = false; }
  async verify() { this.busy = true; try { this.done(await post('/api/auth/email-verify', { email: this.email, code: this.code })); } catch (e: any) { const m = ERR[e.message] || 'تعذّر التحقق'; this.err = m; toast(m); } this.busy = false; }
}
