import { repaintSelf } from '../lib/repaint';
// Sign in / create account: Google, Facebook (if configured) and email one-time code.
// Ported 1:1 from the live store's src/components/SignIn.jsx.
import { Component, ElementRef, EventEmitter, OnInit, Output, ViewChild } from '@angular/core';
import { NgIf } from '@angular/common';
import { api, toast } from '../lib/lm';
import { authCfg, saveAuth } from '../lib/auth';

const load = (src: string, id: string) => new Promise<void>((res, rej) => { if (document.getElementById(id)) return res(); const s = document.createElement('script'); s.id = id; s.src = src; s.async = true; s.onload = () => res(); s.onerror = () => rej(); document.head.appendChild(s); });
const post = (u: string, b: any) => api(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const ERR: Record<string, string> = { wrong_code: 'الرمز غير صحيح', expired: 'انتهت صلاحية الرمز. يرجى طلب رمز جديد', too_many_tries: 'محاولات كثيرة. يرجى طلب رمز جديد', wait: 'يرجى الانتظار دقيقة قبل طلب رمز جديد', too_many: 'محاولات كثيرة. يرجى المحاولة لاحقًا', invalid_email: 'البريد الإلكتروني غير صحيح', send_failed: 'تعذّر إرسال الرمز' };

@Component({
  selector: 'pk-sign-in',
  standalone: true,
  imports: [NgIf],
  template: `
  <p *ngIf="!cfg" class="tag">جارٍ التحميل...</p>
  <p *ngIf="cfg && !any" class="tag">تسجيل الدخول غير متاح حاليًا.</p>
  <div *ngIf="cfg && any" style="display:flex;flex-direction:column;gap:.9rem;align-items:center">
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
  @Output() onDone = new EventEmitter<any>();
  @ViewChild('gbtn') gbtn?: ElementRef;
  cfg: any = null;
  email = '';
  code = '';
  sent = false;
  busy = false;

  get any() { return this.cfg && (this.cfg.google_client_id || this.cfg.facebook_app_id || this.cfg.email_login); }
  inp(e: Event) { return (e.target as HTMLInputElement).value; }

  done(d: any) { saveAuth(d); toast('تم تسجيل الدخول'); this.onDone.emit(d.user); }

  ngOnInit() { authCfg().then((c) => { this.cfg = c; this.setupGoogle(); }); }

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
