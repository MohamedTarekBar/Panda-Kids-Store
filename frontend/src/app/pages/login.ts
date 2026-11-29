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
  <main *ngIf="!user" class="wrap" style="max-width:34rem;margin-block:2rem">
    <div class="glass" style="padding:1.4rem;text-align:center">
      <h1 style="font-size:1.4rem;margin:0 0 .5rem">تسجيل الدخول أو إنشاء حساب</h1>
      <p class="tag" style="margin:0 0 1rem">تسجيل الدخول اختياري: يحفظ بياناتكم ويتيح متابعة طلباتكم بسهولة. ويمكنكم إتمام الطلب دون حساب.</p>
      <pk-sign-in (onDone)="user = $event" />
      <p class="tag" style="margin:1rem 0 0;padding:.7rem;border-radius:var(--r-10);background:var(--slotbg)">طلباتكم وعناوينكم المحفوظة تظهر هنا بعد تسجيل الدخول. وإذا طلبتم دون حساب، فتتبعون الطلب عبر الرابط الخاص الذي وصلكم عند إتمام الطلب.</p>
      <p style="margin-top:1.2rem"><a href="/cart" style="color:var(--bur)">العودة إلى السلة</a></p>
    </div>
  </main>
  `,
})
export class LoginPage implements OnInit {
  private _rp = repaintSelf();
  user: any = null;
  ngOnInit() { setHead('حسابي | Panda Kids Store'); this.user = authUser(); }
}
