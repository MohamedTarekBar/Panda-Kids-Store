import { repaintSelf } from './lib/repaint';
// Layout shell, ported 1:1 from the live store's src/components/Chrome.jsx + src/index.jsx.
import { ApplicationRef, Component, OnInit, inject } from '@angular/core';
import { Router, RouterOutlet, NavigationEnd } from '@angular/router';
import { NgFor, NgIf } from '@angular/common';
import { filter } from 'rxjs';
import { api, cart, favs, getTheme, getToast, imgW, openMessenger, store, toast, toggleTheme, MSNGR_WEB, bindEmit, installErrorBeacon, track } from './lib/lm';
import { authCfg, authUser } from './lib/auth';
import { soundOn, setSound, play } from './lib/fx';
import { installSmooth } from './lib/smooth';
import { EmComponent, SubIcoComponent, IconPipe } from './lib/icons';

export const loadCats = async () => { try { const j = await api('/api/categories'); return Array.isArray(j.categories) ? j.categories : []; } catch { return []; } };
export const loadBrand = async () => { try { const s = await api('/api/settings'); return { logo_light: s.logo_light || '', logo_dark: s.logo_dark || '', announcement: s.announcement || '', announcement_link: s.announcement_link || '', contact_address: s.contact_address || '', contact_phone: s.contact_phone || '', contact_email: s.contact_email || '' }; } catch { return {} as any; } };

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, NgFor, NgIf, EmComponent, SubIcoComponent, IconPipe],
  template: `
  <a *ngIf="brand.announcement" class="announce-bar" [href]="brand.announcement_link || '#'" [style.pointer-events]="brand.announcement_link ? null : 'none'">{{ brand.announcement }}</a>
  <div *ngIf="appBanShow" class="app-ban" role="region" aria-label="تحميل التطبيق">
    <div class="app-ban-txt"><b>{{ appPlat === 'ios' ? 'تطبيق iPhone قريبًا' : 'حمّلوا تطبيق Panda Kids Store' }}</b><span>{{ appPlat === 'ios' ? 'التطبيق متاح حاليًا لأجهزة Android فقط، وسنعلن عند توفره على iPhone.' : 'أسرع في التصفح، ويبقى متجركم في متناول يدكم دائمًا.' }}</span></div>
    <a *ngIf="appPlat !== 'ios'" class="app-ban-btn" [href]="appUrl" [attr.download]="appUrl.split('/').pop()">تحميل التطبيق</a>
    <button class="app-ban-x" (click)="closeAppBan()" aria-label="إغلاق">×</button>
  </div>
  <header class="glass hdr">
    <a class="brand" href="/" aria-label="Panda Kids Store">
      <img class="logo light-only" [src]="brand.logo_light ? imgW(brand.logo_light, 360) : '/assets/img/logo-flat.webp'" alt="Panda Kids Store" />
      <img class="logo dark-only" loading="lazy" [src]="brand.logo_dark ? imgW(brand.logo_dark, 360) : '/assets/img/logo-flat-dark.webp'" alt="Panda Kids Store" />
    </a>
    <nav class="mainnav">
      <a href="/" [class.on]="path === '/'">الرئيسية</a>
      <a *ngFor="let c of cats" [href]="shopUrl(c.name)" [class.on]="path === '/shop' && query['cat'] === c.name && query['fav'] !== '1'">{{ c.name }}</a>
      <a href="/#contact">تواصلوا معنا</a>
    </nav>
    <div class="acts">
      <button class="icon-btn hd-pref" [attr.aria-label]="snd ? 'إيقاف الأصوات' : 'تشغيل الأصوات'" [attr.aria-pressed]="snd" (click)="toggleSnd()">
        <svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" /><path *ngIf="snd" d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11" /><path *ngIf="!snd" d="M16 9.5l4 5M20 9.5l-4 5" /></svg>
      </button>
      <button class="icon-btn hd-pref" aria-label="الوضع الداكن" (click)="toggleTheme()"><span [innerHTML]="(dark ? 'sun' : 'moon') | icon"></span></button>
      <a class="icon-btn" [class.on]="path === '/shop' && query['fav'] === '1'" href="/shop?fav=1" aria-label="المفضلة" [attr.aria-current]="path === '/shop' && query['fav'] === '1' ? 'page' : null"><span [innerHTML]="'heart' | icon"></span><span *ngIf="favCount > 0" class="badge-n badge-fav">{{ favCount }}</span></a>
      <a *ngIf="authAvail" class="icon-btn" [class.on]="path === '/login'" href="/login" [attr.aria-label]="user ? 'حسابي' : 'تسجيل الدخول'" [attr.title]="user ? 'حسابي' : 'تسجيل الدخول'"><span [innerHTML]="'user' | icon"></span></a>
      <a class="icon-btn" [class.on]="path === '/cart'" href="/cart" aria-label="السلة" [attr.aria-current]="path === '/cart' ? 'page' : null"><span [innerHTML]="'bag' | icon"></span><span class="badge-n" [style.display]="cartCount ? 'flex' : 'none'">{{ cartCount }}</span></a>
      <button class="icon-btn burger" aria-label="القائمة" (click)="drawerOpen = true"><span [innerHTML]="'menu' | icon"></span></button>
    </div>
  </header>
  <router-outlet />
  <footer class="ftr">
    <div class="ft-grid">
      <section class="ft-card ft-about">
        <h4 aria-level="2">Panda Kids Store</h4>
        <p>ألعاب ومستلزمات أطفال في مكان واحد، مع الدفع عند الاستلام.</p>
      </section>
      <section class="ft-card ft-contact" id="contact">
        <h4 aria-level="2">تواصلوا معنا</h4>
        <div class="ft-rows">
          <div *ngIf="brand.contact_address" class="ft-row"><span class="ft-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg></span><span class="ft-tx"><small>العنوان</small><span>{{ brand.contact_address }}</span></span></div>
          <div *ngIf="brand.contact_phone" class="ft-row"><span class="ft-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" /></svg></span><span class="ft-tx"><small>الهاتف</small><span><a [href]="'tel:' + phoneDigits" class="ltr">{{ brand.contact_phone }}</a></span></span></div>
          <div *ngIf="brand.contact_email" class="ft-row"><span class="ft-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7 8 6 8-6" /></svg></span><span class="ft-tx"><small>البريد الإلكتروني</small><span><a [href]="'mailto:' + brand.contact_email" class="ltr">{{ brand.contact_email }}</a></span></span></div>
        </div>
        <a class="ft-wa" [href]="msngr" target="_blank" rel="noopener" (click)="openMessenger($event)">
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.36 2 2 6.13 2 11.7c0 2.91 1.19 5.44 3.14 7.17.16.14.26.35.26.57l.05 1.78c.02.57.61.94 1.13.71l1.98-.87c.17-.08.36-.09.54-.03.88.24 1.83.37 2.9.37 5.64 0 10-4.13 10-9.7S17.64 2 12 2zm5.98 7.46l-2.94 4.67c-.47.74-1.47.93-2.17.4l-2.34-1.75a.6.6 0 0 0-.72 0l-3.16 2.4c-.42.32-.97-.18-.69-.63l2.94-4.67c.47-.74 1.47-.93 2.17-.4l2.34 1.75c.2.15.51.15.72 0l3.16-2.4c.42-.32.97.18.69.63z" /></svg>
          {{ ' ' }}راسلونا عبر ماسنجر
        </a>
      </section>
      <nav class="ft-card ft-nav" aria-label="روابط مهمة">
        <h4 aria-level="2">معلومات مفيدة</h4>
        <a href="/track">تتبع الطلب</a>
        <a href="/shipping">الشحن والتوصيل</a>
        <a href="/returns">الاستبدال والاسترجاع</a>
        <a href="/size-guide">دليل اختيار المنتج</a>
        <a href="/faq">الأسئلة الشائعة</a>
        <a href="/about">عن باندا كيدز</a>
        <a href="/contact">تواصلوا معنا</a>
        <a href="/privacy">سياسة الخصوصية</a>
        <a href="/terms">الشروط والأحكام</a>
        <a *ngIf="appPlat === 'android'" [href]="appUrl" [attr.download]="appUrl.split('/').pop()" class="ft-app">حمّلوا التطبيق (Android)</a>
        <a *ngIf="appPlat === 'ios'" href="/get/" class="ft-app">تطبيق Android متاح الآن، وقريبًا على iPhone</a>
      </nav>
    </div>
    <small class="ft-copy">Panda Kids Store © 2026. جميع الحقوق محفوظة.</small>
  </footer>
  <nav *ngIf="path !== '/cart' && path !== '/cart/'" class="glass tabbar" aria-label="التنقل">
    <a href="/" [class.on]="path === '/'" [attr.aria-current]="path === '/' ? 'page' : null" (click)="homeTab($event)"><span [innerHTML]="'home' | icon"></span><em>الرئيسية</em></a>
    <a href="/shop" [class.on]="path === '/shop' || path === '/product'" [attr.aria-current]="path === '/shop' || path === '/product' ? 'page' : null"><span [innerHTML]="'grid' | icon"></span><em>الأقسام</em></a>
    <a href="/cart" [class.on]="path === '/cart'" [attr.aria-current]="path === '/cart' ? 'page' : null"><span [innerHTML]="'bag' | icon"></span><span class="badge-n" [style.display]="cartCount ? 'flex' : 'none'">{{ cartCount }}</span><em>السلة</em></a>
    <a href="/login" [class.on]="path === '/login' || path === '/track'" [attr.aria-current]="path === '/login' || path === '/track' ? 'page' : null"><span [innerHTML]="'user' | icon"></span><em>حسابي</em></a>
  </nav>
  <div class="drawer-ov" [class.open]="drawerOpen" (click)="drawerOpen = false"></div>
  <aside class="drawer" [class.open]="drawerOpen" [attr.aria-hidden]="drawerOpen ? null : 'true'" [attr.inert]="drawerOpen ? null : ''">
    <a href="/" (click)="drawerOpen = false">الرئيسية</a>
    <ng-container *ngFor="let c of cats">
      <a [href]="shopUrl(c.name)" (click)="drawerOpen = false">{{ c.name }}</a>
      <a *ngFor="let s of c.subs || []" class="sub" [href]="shopUrl(c.name, s.name)" (click)="drawerOpen = false"><pk-subico [icon]="s.icon" />{{ s.name }}</a>
    </ng-container>
    <a href="/#contact" (click)="drawerOpen = false">تواصلوا معنا</a>
    <div class="drawer-prefs">
      <button type="button" [attr.aria-pressed]="snd" (click)="toggleSnd()">{{ snd ? 'الأصوات: تعمل' : 'الأصوات: متوقفة' }}</button>
      <button type="button" (click)="toggleTheme()">{{ dark ? 'الوضع الفاتح' : 'الوضع الداكن' }}</button>
    </div>
  </aside>
  <div class="toast" [class.show]="toastMsg">{{ toastMsg }}</div>
  `,
})
export class App implements OnInit {
  private _rp = repaintSelf();
  private appRef = inject(ApplicationRef);
  private tick = () => queueMicrotask(() => this.appRef.tick());
  cats: any[] = [];
  brand: any = {};
  path = '/';
  query: Record<string, string> = {};
  drawerOpen = false;
  snd = true;
  user: any = null;
  authAvail = false;
  appBanShow = false;
  appPlat = 'other';
  appUrl = '/get/panda-app.apk';
  msngr = MSNGR_WEB;
  imgW = imgW;
  openMessenger = openMessenger;

  constructor(private router: Router) { bindEmit(() => this.onStoreChange()); }

  get dark() { return getTheme() === 'dark'; }
  get cartCount() { return cart.count(); }
  get favCount() { return favs.all().length; }
  get toastMsg() { return getToast(); }
  get phoneDigits() { return String(this.brand.contact_phone || '').replace(/[^\d+]/g, ''); }

  shopUrl(c: string, s?: string) { return '/shop?cat=' + encodeURIComponent(c) + (s ? '&sub=' + encodeURIComponent(s) : ''); }

  toggleSnd() { const n = !this.snd; setSound(n); this.snd = n; if (n) play('pop'); }
  toggleTheme() { toggleTheme(); }
  closeAppBan() { try { localStorage.setItem('app_ban_x', '1'); } catch { /* ignore */ } this.appBanShow = false; }

  homeTab(e: Event) {
    if (this.path !== '/') return;
    e.preventDefault();
    if ((window.scrollY || 0) > 8) window.scrollTo({ top: 0, behavior: 'smooth' });
    else { window.dispatchEvent(new Event('pk:refresh')); toast('تم تحديث الصفحة'); }
  }

  private onStoreChange() { /* default change detection picks up cart/fav/toast via events; drawer lock below */ }

  ngOnInit() {
    installErrorBeacon();
    installSmooth();
    // SPA navigation for same-origin links (preact-iso does this on the live site)
    document.addEventListener('click', (e) => {
      if (e.defaultPrevented || (e as MouseEvent).button || (e as MouseEvent).metaKey || (e as MouseEvent).ctrlKey || (e as MouseEvent).shiftKey) return;
      const a = ((e.target as HTMLElement).closest && (e.target as HTMLElement).closest('a[href]')) as HTMLAnchorElement | null;
      if (!a) return;
      const href = a.getAttribute('href') || '';
      if (!href || href.startsWith('#') || a.target || a.hasAttribute('download')) return;
      let u: URL;
      try { u = new URL(href, location.origin); } catch { return; }
      if (u.origin !== location.origin) return;
      if (/^\/(api|assets|get|admin)(\/|$)/.test(u.pathname) || u.pathname === '/admin.html') return;
      e.preventDefault();
      const path = u.pathname.replace(/\/+$/, '') || '/';
      this.router.navigateByUrl(path + (u.search || ''));
      this.drawerOpen = false;
    });
    loadCats().then((c) => { this.cats = c; this.tick(); });
    loadBrand().then((b) => { this.brand = b; this.tick(); });
    this.snd = soundOn();
    authCfg().then((c) => { this.authAvail = !!c.login_available; this.user = authUser(); this.tick(); });
    this.appPlat = this.plat();
    try {
      if (this.appPlat !== 'other' && !(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) && !localStorage.getItem('app_ban_x')) this.appBanShow = true;
    } catch { /* ignore */ }

    this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd)).subscribe((e) => {
      const u = new URL(e.urlAfterRedirects, location.origin);
      this.path = u.pathname; this.query = Object.fromEntries(u.searchParams.entries());
      document.documentElement.classList.add('lm-nav');
      try { if ((window as any).fbq) (window as any).fbq('track', 'PageView'); } catch { /* ignore */ }
      try { const t = (window as any).ttq; if (t && t.page) t.page(); } catch { /* ignore */ }
      window.scrollTo(0, 0); requestAnimationFrame(() => window.scrollTo(0, 0));
    });
    const u = new URL(location.href); this.path = u.pathname; this.query = Object.fromEntries(u.searchParams.entries());

    // hash links (/#contact, #contact): scroll to the element on any page, without going through the router
    const goHash = (id: string) => {
      const el = id && document.getElementById(decodeURIComponent(id));
      if (!el) return false;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return true;
    };
    document.addEventListener('click', (e) => {
      if (e.defaultPrevented || (e as MouseEvent).button || (e as MouseEvent).metaKey || (e as MouseEvent).ctrlKey || (e as MouseEvent).shiftKey) return;
      const a = ((e.target as HTMLElement).closest && (e.target as HTMLElement).closest('a[href]')) as HTMLAnchorElement | null;
      if (!a) return;
      const m = /^\/?#([^/?]+)$/.exec(a.getAttribute('href') || '');
      if (!m) return;
      if (!document.getElementById(m[1])) return;
      e.preventDefault(); e.stopPropagation();
      const ov = document.querySelector('.drawer-ov.open');
      if (ov) (ov as HTMLElement).click();
      setTimeout(() => goHash(m[1]), ov ? 200 : 0);
      try { history.replaceState(null, '', location.pathname + location.search + '#' + m[1]); } catch { /* ignore */ }
    }, true);
    if (location.hash) setTimeout(() => goHash(location.hash.slice(1)), 600);
    const loadPx = () => { const s = document.createElement('script'); s.src = '/assets/js/pixels.js'; s.defer = true; document.head.appendChild(s); };
    if (document.readyState === 'complete') loadPx(); else window.addEventListener('load', loadPx, { once: true });
  }

  private plat() {
    try {
      const ua = navigator.userAgent || '';
      if (/Android/i.test(ua) || ((navigator as any).userAgentData && (navigator as any).userAgentData.platform === 'Android')) return 'android';
      if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
      if (/Linux/.test(ua) && !/CrOS/.test(ua) && navigator.maxTouchPoints > 1) return 'android';
    } catch { /* ignore */ }
    return 'other';
  }
}
