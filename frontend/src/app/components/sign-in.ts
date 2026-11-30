import { repaintSelf } from '../lib/repaint';
// Sign in / create account: Google, Facebook (if configured) and email one-time code.
// Ported 1:1 from the live store's src/components/SignIn.jsx.
import { ChangeDetectorRef, Component, ElementRef, inject, EventEmitter, Input, OnInit, Output, ViewChild } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { api, toast, normPhone, store } from '../lib/lm';
import { authCfg, saveAuth, authHeader } from '../lib/auth';

const load = (src: string, id: string) => new Promise<void>((res, rej) => { if (document.getElementById(id)) return res(); const s = document.createElement('script'); s.id = id; s.src = src; s.async = true; s.onload = () => res(); s.onerror = () => rej(); document.head.appendChild(s); });
const post = (u: string, b: any) => api(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const ERR: Record<string, string> = { wrong_code: 'الرمز غير صحيح', expired: 'انتهت صلاحية الرمز. يرجى طلب رمز جديد', too_many_tries: 'محاولات كثيرة. يرجى طلب رمز جديد', wait: 'يرجى الانتظار دقيقة قبل طلب رمز جديد', too_many: 'محاولات كثيرة. يرجى المحاولة لاحقًا', invalid_email: 'البريد الإلكتروني غير صحيح', send_failed: 'تعذّر إرسال الرمز' };

@Component({
  selector: 'pk-sign-in',
  standalone: true,
  imports: [NgIf, NgFor],
  template: `
  <form *ngIf="need" (submit)="$event.preventDefault(); save(true)" style="display:flex;flex-direction:column;gap:.6rem;width:100%;max-width:340px;margin-inline:auto;text-align:start" novalidate>
    <h2 style="font-size:1.2rem;margin:0">أكملوا بيانات الحساب</h2>
    <p class="tag" style="margin:0">الاسم ورقم الموبايل مطلوبان للتواصل بشأن الطلبات. يمكنكم إضافة العنوان الآن أو إكماله عند الطلب.</p>
    <label class="tag">الاسم بالكامل<input name="n" autocomplete="name" maxlength="80" [value]="f.name" (input)="f.name = inp($event); draft()" style="width:100%;min-height:44px;padding:.6rem .8rem;border-radius:var(--r-14);border:1px solid var(--line);background:var(--card);color:inherit" /></label>
    <label class="tag">رقم الموبايل (مطلوب)<input name="p" dir="ltr" inputmode="numeric" autocomplete="tel" maxlength="14" [value]="f.phone" (input)="f.phone = ph($event); draft()" style="width:100%;min-height:44px;padding:.6rem .8rem;border-radius:var(--r-14);border:1px solid var(--line);background:var(--card);color:inherit" /></label>
    <b style="font-size:.95rem">عنوان التوصيل</b>
    <select name="g" [value]="f.gov" (change)="f.gov = inp($event); draft()" style="min-height:44px;border-radius:var(--r-14);border:1px solid var(--line);background:var(--card);color:inherit;padding:0 .6rem"><option value="">المحافظة</option><option *ngFor="let g of govs" [value]="g">{{ g }}</option></select>
    <input name="c" placeholder="المنطقة" maxlength="80" [value]="f.city" (input)="f.city = inp($event); draft()" style="min-height:44px;padding:.6rem .8rem;border-radius:var(--r-14);border:1px solid var(--line);background:var(--card);color:inherit" />
    <input name="a" placeholder="الشارع" maxlength="200" [value]="f.addr" (input)="f.addr = inp($event); draft()" style="min-height:44px;padding:.6rem .8rem;border-radius:var(--r-14);border:1px solid var(--line);background:var(--card);color:inherit" />
    <input name="b" placeholder="العمارة" maxlength="20" [value]="f.bld" (input)="f.bld = inp($event); draft()" style="min-height:44px;padding:.6rem .8rem;border-radius:var(--r-14);border:1px solid var(--line);background:var(--card);color:inherit" />
    <input name="fl" placeholder="الدور (اختياري)" maxlength="20" [value]="f.floor" (input)="f.floor = inp($event)" style="min-height:44px;padding:.6rem .8rem;border-radius:var(--r-14);border:1px solid var(--line);background:var(--card);color:inherit" />
    <input name="ap" placeholder="الشقة (اختياري)" maxlength="20" [value]="f.apt" (input)="f.apt = inp($event)" style="min-height:44px;padding:.6rem .8rem;border-radius:var(--r-14);border:1px solid var(--line);background:var(--card);color:inherit" />
    <input name="lm" placeholder="علامة مميزة (اختياري)" maxlength="120" [value]="f.landmark" (input)="f.landmark = inp($event)" style="min-height:44px;padding:.6rem .8rem;border-radius:var(--r-14);border:1px solid var(--line);background:var(--card);color:inherit" />
    <div *ngIf="ferr" class="tag" style="color:#b3261e" role="alert">{{ ferr }}</div>
    <button type="submit" class="btn" [disabled]="busy">حفظ البيانات والمتابعة</button>
    <button type="button" class="btn ghost" [disabled]="busy" (click)="save(false)">إضافة العنوان لاحقًا والمتابعة</button>
    <p class="tag" style="margin:0">عند تخطي العنوان، يُحفظ الاسم ورقم الموبايل فقط.</p>
  </form>
  <p *ngIf="!cfg && !need" class="tag">جارٍ التحميل...</p>
  <p *ngIf="cfg && !any && !need" class="tag">تسجيل الدخول غير متاح حاليًا.</p>
  <div *ngIf="cfg && any && !need" style="display:flex;flex-direction:column;gap:.9rem;align-items:center">
    <div *ngIf="cfg.google_client_id" #gbtn></div>
    <button *ngIf="cfg.facebook_app_id" type="button" class="btn" style="width:280px;background:#1877F2;color:#fff" (click)="fb()">المتابعة عبر Facebook</button>
    <div *ngIf="cfg.email_login" style="width:100%;max-width:320px;display:flex;flex-direction:column;gap:.6rem">
      <div *ngIf="cfg.google_client_id || cfg.facebook_app_id" class="tag" style="text-align:center">أو عبر البريد الإلكتروني</div>
      <input type="email" dir="ltr" inputmode="email" autocomplete="email" placeholder="البريد الإلكتروني" [value]="email" [disabled]="sent" (input)="email = inp($event)" style="min-height:var(--ctl-h,44px);padding:0 .8rem;border-radius:12px;border:1px solid var(--line);background:var(--bg1);color:var(--ink);text-align:center" />
      <ng-container *ngIf="sent">
        <input type="text" dir="ltr" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="الرمز المكوّن من 6 أرقام" [value]="code" (input)="code = inp($event).replace(/\\D/g, '')" style="min-height:var(--ctl-h,44px);padding:0 .8rem;border-radius:12px;border:1px solid var(--line);background:var(--bg1);color:var(--ink);text-align:center;letter-spacing:4px" />
        <button type="button" class="btn" [disabled]="busy || code.length !== 6" (click)="verify()">تأكيد الرمز</button>
        <button type="button" class="linkbtn" (click)="sent = false; code = ''">تغيير البريد أو إعادة الإرسال</button>
      </ng-container>
      <button *ngIf="!sent" type="button" class="btn" [disabled]="busy || !email.includes('@')" (click)="send()">إرسال رمز التحقق</button>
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

  need = false; ferr = ''; govs: string[] = []; pending: any = null;
  f: any = { name: '', phone: '', gov: '', city: '', addr: '', bld: '', floor: '', apt: '', landmark: '' };
  ph(e: Event) {
    const v = (e.target as HTMLInputElement).value.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776)).replace(/\D/g, '').slice(0, 14);
    (e.target as HTMLInputElement).value = v; return v;
  }
  draft() { try { store.set('panda_onboard_draft', { token: this.pending && this.pending.token, name: this.f.name, phone: this.f.phone, address: { gov: this.f.gov, city: this.f.city, addr: this.f.addr, bld: this.f.bld }, at: Date.now() }); } catch {} }
  async done(d: any) {
    saveAuth(d);
    let prof: any = null;
    try { prof = await api('/api/auth/profile', { headers: authHeader() }); } catch {}
    const ok = (v: any) => /^01[0125]\d{8}$/.test(normPhone(v));
    if (prof && (ok(prof.recipient && prof.recipient.phone) || ok(prof.delivery && prof.delivery.phone))) { toast('تم تسجيل الدخول'); this.onDone.emit(d.user); return; }
    this.pending = d; this.need = true; this.paint();
    const dr: any = store.get('panda_onboard_draft', null as any);
    const fresh = dr && dr.token === d.token && Date.now() - Number(dr.at) < 86400000;
    this.f = { ...this.f, name: (fresh && dr.name) || (d.user && d.user.name) || '', phone: (fresh && dr.phone) || '', ...(fresh && dr.address ? dr.address : {}) };
    try { const sh = await api('/api/shipping'); this.govs = (Array.isArray(sh) ? sh : sh.shipping || []).map((x: any) => x.governorate).filter(Boolean); } catch {}
  }
  async save(withAddr: boolean) {
    if (this.busy) return;
    const name = this.f.name.trim(), phone = normPhone(this.f.phone);
    if (name.length < 2) { this.ferr = 'يرجى إدخال الاسم'; return; }
    if (!/^01[0125]\d{8}$/.test(phone)) { this.ferr = 'يرجى إدخال رقم موبايل مصري صحيح (مثال: 01012345678)'; return; }
    const body: any = { recipient: { name, phone } };
    if (withAddr) {
      if (!(this.f.gov && this.f.city.trim() && this.f.addr.trim() && this.f.bld.trim())) { this.ferr = 'يرجى إكمال المحافظة والمنطقة والشارع ورقم العمارة، أو اختيار إضافة العنوان لاحقًا'; return; }
      body.delivery = { gov: this.f.gov, city: this.f.city.trim(), addr: this.f.addr.trim(), bld: this.f.bld.trim(), floor: this.f.floor.trim(), apt: this.f.apt.trim(), landmark: this.f.landmark.trim(), at: 'home', name, phone, other: false };
    }
    this.ferr = ''; this.busy = true;
    try { await api('/api/auth/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify(body) }); store.set('panda_onboard_draft', null); this.need = false; toast('تم تسجيل الدخول'); this.onDone.emit(this.pending.user); }
    catch { this.ferr = 'تعذّر حفظ البيانات. يرجى المحاولة مرة أخرى'; }
    this.busy = false;
  }

  private cdr = inject(ChangeDetectorRef);
  private paint() { try { this.cdr.detectChanges(); } catch { /* destroyed */ } }
  ngOnInit() { if (this.resume && this.resume.token) this.done(this.resume); authCfg().then((c) => { this.cfg = c; this.paint(); this.setupGoogle(); }); }

  private setupGoogle() {
    const cfg = this.cfg;
    if (!cfg || !cfg.google_client_id) return;
    load('https://accounts.google.com/gsi/client?hl=ar', 'gsi').then(() => {
      const g = (window as any).google;
      g.accounts.id.initialize({ client_id: cfg.google_client_id, callback: (r: any) => post('/api/auth/google', { credential: r.credential }).then((d) => this.done(d)).catch(() => toast('تعذّر تسجيل الدخول عبر Google')) });
      setTimeout(() => { if (this.gbtn) g.accounts.id.renderButton(this.gbtn.nativeElement, { theme: 'outline', size: 'large', text: 'continue_with', locale: 'ar', width: 280 }); });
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
  async send() { this.busy = true; try { await post('/api/auth/email-send', { email: this.email }); this.sent = true; toast('تم إرسال الرمز إلى بريدكم'); } catch (e: any) { toast(ERR[e.message] || 'تعذّر إرسال الرمز'); } this.busy = false; }
  async verify() { this.busy = true; try { this.done(await post('/api/auth/email-verify', { email: this.email, code: this.code })); } catch (e: any) { toast(ERR[e.message] || 'تعذّر التحقق'); } this.busy = false; }
}
