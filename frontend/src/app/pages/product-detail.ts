import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ApiService, type ProductDto } from '../services/api';
import { CartService } from '../services/cart';

interface ReviewDto {
  _id: string;
  guestName: string;
  rating: number;
  text: string;
}

@Component({
  imports: [RouterLink, FormsModule],
  template: `
    @if (product(); as p) {
      <div class="card">
        <div class="thumb">🧸</div>
        <h1>{{ p.name }}</h1>
        <p class="muted">{{ p.description }}</p>
        <div>
          <span class="price" style="font-size:22px">{{ p.price }} ج.م</span>
          @if (p.oldPrice) {
            <span class="old-price">{{ p.oldPrice }} ج.م</span>
          }
        </div>
        <div class="row" style="margin-top:14px">
          <input type="number" [(ngModel)]="qty" min="1" [max]="p.stock" style="width:80px" />
          <button class="btn-primary" [disabled]="!p.inStock" (click)="add(p)">
            {{ p.inStock ? 'أضف إلى السلة' : 'نفدت الكمية' }}
          </button>
        </div>
        @if (added()) {
          <p class="ok">تمت الإضافة! <a routerLink="/cart">اذهب إلى السلة</a></p>
        }
      </div>

      <h2>التقييمات</h2>
      @for (r of reviews(); track r._id) {
        <div class="card">
          <b>{{ r.guestName || 'عميل' }}</b> - <span class="price">{{ '★'.repeat(r.rating) }}</span>
          <p>{{ r.text }}</p>
        </div>
      }
      @if (reviews().length === 0) {
        <p class="muted">لا توجد تقييمات بعد.</p>
      }

      <div class="card stack">
        <b>أضف تقييمك</b>
        <label>الاسم</label>
        <input [(ngModel)]="reviewName" />
        <label>التقييم (1-5)</label>
        <input type="number" [(ngModel)]="reviewRating" min="1" max="5" />
        <label>رأيك</label>
        <textarea [(ngModel)]="reviewText" rows="3"></textarea>
        <button class="btn-primary" (click)="sendReview(p)">إرسال</button>
        @if (reviewSent()) {
          <p class="ok">شكرًا! سيظهر تقييمك بعد المراجعة.</p>
        }
      </div>
    }
  `,
  styles: `
    .thumb { font-size: 72px; text-align: center; background: var(--bg); border-radius: 16px; padding: 30px; }
    h1 { margin: 12px 0 4px; }
  `,
})
export class ProductDetailPage implements OnInit {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  private cart = inject(CartService);
  product = signal<ProductDto | null>(null);
  reviews = signal<ReviewDto[]>([]);
  qty = 1;
  added = signal(false);
  reviewName = '';
  reviewRating = 5;
  reviewText = '';
  reviewSent = signal(false);

  async ngOnInit() {
    const slug = this.route.snapshot.paramMap.get('slug')!;
    const res = await this.api.get<{ product: ProductDto; reviews: ReviewDto[] }>(`/products/${slug}`);
    this.product.set(res.product);
    this.reviews.set(res.reviews);
  }

  add(p: ProductDto) {
    this.cart.add({ productId: p.id, name: p.name, slug: p.slug, price: p.price, image: p.images[0] ?? '' }, this.qty);
    this.added.set(true);
  }

  async sendReview(p: ProductDto) {
    await this.api.post(`/products/${p.slug}/reviews`, {
      rating: this.reviewRating,
      text: this.reviewText,
      guestName: this.reviewName,
    });
    this.reviewSent.set(true);
  }
}
