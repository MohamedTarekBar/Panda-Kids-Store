import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { CartService } from './services/cart';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <header>
      <div class="container row spread">
        <a routerLink="/" class="brand">🐼 باندا كيدز <span>STORE</span></a>
        <nav class="row">
          <a routerLink="/products" routerLinkActive="on">المنتجات</a>
          <a routerLink="/track" routerLinkActive="on">تتبع الطلب</a>
          <a routerLink="/account" routerLinkActive="on">حسابي</a>
          <a routerLink="/cart" class="cart-link">🛒 <b>{{ cart.count() }}</b></a>
          <button class="btn-ghost theme" (click)="toggleTheme()">{{ dark() ? '☀️' : '🌙' }}</button>
        </nav>
      </div>
    </header>
    <main class="container">
      <router-outlet />
    </main>
    <footer>
      <div class="container">
        <p><b>باندا كيدز ستور</b> - ألعاب ومستلزمات الأطفال</p>
        <p class="muted">النزهة، القاهرة - 01550506075 - info&#64;pandakids.store</p>
      </div>
    </footer>
  `,
  styles: `
    header { background: var(--card); border-bottom: 2px solid var(--yellow); position: sticky; top: 0; z-index: 10; }
    header .row { padding: 10px 0; }
    .brand { font-weight: 800; font-size: 20px; text-decoration: none; }
    .brand span { color: var(--yellow-dark); font-size: 13px; }
    nav a { text-decoration: none; font-weight: 700; font-size: 14px; padding: 6px 8px; border-radius: 8px; }
    nav a.on { background: var(--yellow); color: #2b2118; }
    .cart-link b { color: var(--yellow-dark); }
    .theme { padding: 6px 10px; }
    main { min-height: 70vh; padding-top: 18px; padding-bottom: 40px; }
    footer { border-top: 1.5px solid var(--line); padding: 20px 0; text-align: center; }
  `,
})
export class App {
  cart = inject(CartService);
  dark = signal(localStorage.getItem('pk_theme') === 'dark');

  constructor() {
    this.apply();
  }
  toggleTheme() {
    this.dark.update((d) => !d);
    localStorage.setItem('pk_theme', this.dark() ? 'dark' : 'light');
    this.apply();
  }
  private apply() {
    const forced = new URLSearchParams(location.search).get('theme');
    document.documentElement.dataset['theme'] = forced ?? (this.dark() ? 'dark' : 'light');
  }
}
