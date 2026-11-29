import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ApiService, type ProductDto } from '../services/api';

interface CategoryDto {
  _id: string;
  name: string;
  slug: string;
}

@Component({
  imports: [RouterLink, FormsModule],
  template: `
    <h1>المنتجات</h1>
    <div class="row filters">
      <input [(ngModel)]="q" (ngModelChange)="load()" placeholder="ابحث عن لعبة..." />
      <select [(ngModel)]="category" (ngModelChange)="load()">
        <option value="">كل الأقسام</option>
        @for (c of categories(); track c._id) {
          <option [value]="c.slug">{{ c.name }}</option>
        }
      </select>
    </div>
    @if (category || q) {
      <div class="row">
        <span class="chip">{{ products().length }} نتيجة</span>
        <button class="btn-ghost" (click)="clear()">مسح الفلاتر</button>
      </div>
    }
    <div class="grid" style="margin-top:14px">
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
          @if (!p.inStock) {
            <span class="chip out">نفدت الكمية</span>
          }
        </a>
      }
    </div>
    @if (products().length === 0) {
      <p class="muted">لا توجد منتجات مطابقة.</p>
    }
  `,
  styles: `
    .filters input { flex: 2; }
    .filters select { flex: 1; }
    .prod { text-decoration: none; }
    .thumb { font-size: 44px; text-align: center; background: var(--bg); border-radius: 12px; padding: 18px; margin-bottom: 8px; }
    .out { background: var(--danger); color: #fff; margin-top: 6px; }
  `,
})
export class ProductsPage implements OnInit {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  categories = signal<CategoryDto[]>([]);
  products = signal<ProductDto[]>([]);
  category = '';
  q = '';

  async ngOnInit() {
    this.category = this.route.snapshot.queryParamMap.get('category') ?? '';
    const cats = await this.api.get<{ categories: CategoryDto[] }>('/categories');
    this.categories.set(cats.categories);
    await this.load();
  }

  async load() {
    const params = new URLSearchParams();
    if (this.category) params.set('category', this.category);
    if (this.q) params.set('q', this.q);
    const res = await this.api.get<{ products: ProductDto[] }>(`/products?${params}`);
    this.products.set(res.products);
  }

  async clear() {
    this.category = '';
    this.q = '';
    await this.load();
  }
}
