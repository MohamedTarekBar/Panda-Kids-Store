import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService, type ProductDto } from '../services/api';

interface CategoryDto {
  _id: string;
  name: string;
  slug: string;
  icon: string;
}

@Component({
  imports: [RouterLink],
  template: `
    <section class="hero">
      <div class="panda">🐼</div>
      <h1>كل ما يسعد طفلك في مكان واحد</h1>
      <p>ألعاب ومستلزمات أطفال مختارة بعناية، وتوصيل سريع لباب البيت</p>
      <a routerLink="/products" class="cta">تسوق الآن</a>
    </section>

    <h2>الأقسام</h2>
    <div class="grid">
      @for (c of categories(); track c._id) {
        <a class="card cat" [routerLink]="['/products']" [queryParams]="{ category: c.slug }">
          <span class="dot"></span> {{ c.name }}
        </a>
      }
    </div>

    <h2>وصل حديثًا</h2>
    <div class="grid">
      @for (p of products(); track p.id) {
        <a class="card prod" [routerLink]="['/product', p.slug]">
          <div class="thumb">🧸</div>
          <b>{{ p.name }}</b>
          <div>
            <span class="price">{{ p.price }} ج.م</span>
            @if (p.oldPrice) {
              <span class="old-price">{{ p.oldPrice }} ج.م</span>
            }
          </div>
        </a>
      }
    </div>
  `,
  styles: `
    .hero { text-align: center; padding: 36px 12px; background: linear-gradient(180deg, var(--card), transparent); border-radius: 20px; }
    .panda { font-size: 72px; animation: bounce 2.5s ease-in-out infinite; }
    @keyframes bounce { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-10px); } }
    h1 { font-size: 26px; margin: 10px 0 4px; }
    .hero p { color: var(--muted); }
    .cta { display: inline-block; background: var(--yellow); color: #2b2118; font-weight: 800; padding: 12px 28px; border-radius: 14px; text-decoration: none; margin-top: 10px; }
    .cat { text-decoration: none; font-weight: 700; text-align: center; }
    .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--yellow-dark); margin-inline-end: 6px; animation: blink 1.4s infinite; }
    @keyframes blink { 0%,100% { opacity: 1; } 50% { opacity: 0.25; } }
    .prod { text-decoration: none; }
    .thumb { font-size: 44px; text-align: center; background: var(--bg); border-radius: 12px; padding: 18px; margin-bottom: 8px; }
  `,
})
export class HomePage implements OnInit {
  private api = inject(ApiService);
  categories = signal<CategoryDto[]>([]);
  products = signal<ProductDto[]>([]);

  async ngOnInit() {
    const [cats, prods] = await Promise.all([
      this.api.get<{ categories: CategoryDto[] }>('/categories'),
      this.api.get<{ products: ProductDto[] }>('/products?limit=8'),
    ]);
    this.categories.set(cats.categories);
    this.products.set(prods.products);
  }
}
