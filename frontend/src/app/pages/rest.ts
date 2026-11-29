import { repaintSelf } from '../lib/repaint';
// Rest page (account redirect) and NotFound, ported 1:1 from the live store's src/pages/Rest.jsx.
import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { setHead } from '../lib/data';

@Component({
  selector: 'pk-rest',
  standalone: true,
  template: `<main class="wrap"><p>الطلب لا يتطلب حسابًا. يمكنكم متابعة الطلب من <a href="/track">هنا</a>.</p></main>`,
})
export class RestPage implements OnInit {
  private _rp = repaintSelf();
  constructor(private router: Router) {}
  ngOnInit() { this.router.navigateByUrl('/track'); }
}

@Component({
  selector: 'pk-not-found',
  standalone: true,
  template: `
  <main class="wrap" style="max-width:var(--size-640)">
    <div class="glass empty" style="margin-top:var(--sp-24)">
      <h2 style="margin-bottom:var(--sp-8)">الصفحة غير موجودة</h2>
      <p style="color:var(--mute);margin-bottom:var(--sp-16)">ربما تغيّر الرابط أو لم يعد المنتج متاحًا.</p>
      <a class="btn full" href="/" style="justify-content:center;min-height:var(--size-48)">الصفحة الرئيسية</a>
      <a class="btn ghost full" href="/shop" style="justify-content:center;min-height:var(--size-44);margin-top:var(--sp-8)">تسوقوا جميع المنتجات</a>
    </div>
  </main>
  `,
})
export class NotFoundPage implements OnInit {
  private _rp = repaintSelf();
  ngOnInit() { setHead('الصفحة غير موجودة | Panda Kids Store'); }
}
