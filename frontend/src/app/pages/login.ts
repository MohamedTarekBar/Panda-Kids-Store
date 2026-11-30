import { repaintSelf } from '../lib/repaint';
// Login page, ported 1:1 from the live store's src/pages/Login.jsx. v2: signed-in users see the Account page.
import { Component, OnInit } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { api, money, toast, normPhone } from '../lib/lm';
import { setHead } from '../lib/data';
import { authUser, authHeader, clearAuth, signOutAll, authToken } from '../lib/auth';
import { AccountPage } from './account';
import { SignInComponent } from '../components/sign-in';
import { safeNext } from '../lib/next';

const ST: Record<string, string> = { new: 'جديد', confirmed: 'مؤكد', shipped: 'في الطريق', delivered: 'تم التسليم', canceled: 'ملغي' };

@Component({
  selector: 'pk-login',
  standalone: true,
  imports: [NgIf, NgFor, AccountPage, SignInComponent],
  template: `
  <pk-account *ngIf="user && needsPhone === false" [user]="user" />
  <main *ngIf="user && needsPhone === null" class="wrap"><p class="tag">جارٍ تحميل الحساب...</p></main>
  <main *ngIf="!user || needsPhone" class="wrap login-page">
    <div class="glass login-card">
      <h1 style="font-size:1.4rem;margin:0 0 .5rem">{{ user && needsPhone ? 'كمّل بياناتك، خطوة أخيرة' : 'تسجيل الدخول' }}</h1>
      <p *ngIf="!user" class="tag login-intro">سجّلوا الدخول لإتمام الطلب ومتابعته</p>
      <pk-sign-in [resume]="needsPhone ? { token: tok(), user: user } : null" (onDone)="signedIn($event)" />
      <p class="tag login-note">تُحفظ طلباتكم وعناوينكم في حسابكم</p>
      <p style="margin-top:1.2rem"><a [href]="nextUrl || '/cart'" style="color:var(--bur)">{{ nextUrl && nextUrl !== '/cart' ? 'الرجوع' : 'العودة إلى السلة' }}</a></p>
    </div>
  </main>
  `,
})
export class LoginPage implements OnInit {
  private _rp = repaintSelf();
  user: any = null; needsPhone: boolean | null = null;
  nextUrl = safeNext(new URLSearchParams(location.search).get('next'));
  signedIn(u: any) { this.needsPhone = false; this.user = u; if (this.nextUrl) location.assign(this.nextUrl); }
  tok() { try { return authToken(); } catch { return ''; } }
  ngOnInit() {
    setHead('حسابي | Panda Kids Store'); this.user = authUser();
    if (!this.user) return;
    api('/api/auth/profile', { headers: authHeader() }).then((r: any) => { const p = (r.recipient && r.recipient.phone) || (r.delivery && r.delivery.phone) || ''; this.needsPhone = !/^01[0125]\d{8}$/.test(normPhone(p)); }).catch(() => { this.needsPhone = false; });
  }
}
