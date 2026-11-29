import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CartService } from '../services/cart';

@Component({
  imports: [RouterLink],
  template: `
    <h1>سلة التسوق</h1>
    @if (cart.lines().length === 0) {
      <div class="card" style="text-align:center">
        <p>السلة فارغة 🐼</p>
        <a routerLink="/products" class="btn-primary" style="display:inline-block;text-decoration:none;padding:10px 18px;border-radius:12px">تصفح المنتجات</a>
      </div>
    }
    @for (l of cart.lines(); track l.productId) {
      <div class="card spread">
        <div>
          <b>{{ l.name }}</b>
          <div class="price">{{ l.price }} ج.م × {{ l.qty }}</div>
        </div>
        <div class="row">
          <button class="btn-ghost" (click)="cart.setQty(l.productId, l.qty - 1)">-</button>
          <button class="btn-ghost" (click)="cart.setQty(l.productId, l.qty + 1)">+</button>
        </div>
      </div>
    }
    @if (cart.lines().length > 0) {
      <div class="card spread">
        <b>الإجمالي قبل الشحن</b>
        <b class="price">{{ cart.subtotal() }} ج.م</b>
      </div>
      <a routerLink="/checkout" class="btn-primary checkout">إتمام الطلب</a>
    }
  `,
  styles: `
    .card { margin-bottom: 10px; }
    .checkout { display: block; text-align: center; text-decoration: none; margin-top: 14px; }
  `,
})
export class CartPage {
  cart = inject(CartService);
}
