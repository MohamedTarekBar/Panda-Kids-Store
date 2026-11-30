import { repaintSelf } from '../lib/repaint';
// Login page, ported 1:1 from the live store's src/pages/Login.jsx. v2: signed-in users see the Account page.
import { Component, OnInit } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { api, money, toast } from '../lib/lm';
import { setHead } from '../lib/data';
import { authUser, authHeader, clearAuth, signOutAll } from '../lib/auth';
import { AccountPage } from './account';
import { SignInComponent } from '../components/sign-in';

const ST: Record<string, string> = { new: 'جديد', confirmed: 'مؤكد', shipped: 'في الطريق', delivered: 'تم التسليم', canceled: 'ملغي' };

@Component({
  selector: 'pk-login',
  standalone: true,
  imports: [NgIf, NgFor, AccountPage, SignInComponent],
  template: `
  <pk-account *ngIf="user" [user]="user" />
  <main *ngIf="!user" class="wrap login-wrap" style="max-width:34rem;margin-block:2rem">
    <div class="glass login-card" style="padding:1.4rem;text-align:center">
      <h1 class="login-h" style="font-size:1.4rem;margin:0 0 .5rem">تسجيل الدخول أو إنشاء حساب</h1>
      <p class="tag login-intro" style="margin:0 0 1rem">تسجيل الدخول اختياري: يحفظ بياناتكم ويتيح متابعة طلباتكم بسهولة. ويمكنكم إتمام الطلب دون حساب.</p>
      <div class="login-form"><pk-sign-in (onDone)="user = $event" /></div>
      <p class="tag login-note" style="margin:1rem 0 0;padding:.7rem;border-radius:var(--r-10);background:var(--slotbg)">طلباتكم وعناوينكم المحفوظة تظهر هنا بعد تسجيل الدخول. وإذا طلبتم دون حساب، فتتبعون الطلب عبر الرابط الخاص الذي وصلكم عند إتمام الطلب.</p>
      <p class="login-back" style="margin-top:1.2rem"><a href="/cart" style="color:var(--bur)">العودة إلى السلة</a></p>
    </div>
  </main>
  `,
  // Desktop only (>=992px): two-column card. Below that the page is the original narrow mobile column.
  styles: [`
    @media (min-width: 992px) {
      .login-wrap { max-width: 64rem !important; margin-block: 3rem !important; }
      .login-card { display: grid; grid-template-columns: 1fr 1fr; column-gap: 3rem; align-items: start; text-align: start !important; padding: 2.4rem !important; }
      .login-h { grid-column: 1; font-size: 1.9rem !important; margin: 0 0 .8rem !important; }
      .login-intro { grid-column: 1; font-size: var(--fs-md); line-height: 1.9; margin: 0 0 1rem !important; }
      .login-note { grid-column: 1; margin: 0 !important; }
      .login-back { grid-column: 1; margin-top: 1rem !important; }
      .login-form { grid-column: 2; grid-row: 1 / span 4; padding: 1.4rem; border-radius: var(--r-10); background: var(--slotbg); }
    }
  `],
})
export class LoginPage implements OnInit {
  private _rp = repaintSelf();
  user: any = null;
  ngOnInit() { setHead('حسابي | Panda Kids Store'); this.user = authUser(); }
}
