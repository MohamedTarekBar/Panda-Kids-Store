import { Injectable, computed, signal } from '@angular/core';

export interface CartLine {
  productId: string;
  name: string;
  slug: string;
  price: number;
  image: string;
  qty: number;
}

@Injectable({ providedIn: 'root' })
export class CartService {
  readonly lines = signal<CartLine[]>(JSON.parse(localStorage.getItem('pk_cart') ?? '[]'));
  readonly count = computed(() => this.lines().reduce((s, l) => s + l.qty, 0));
  readonly subtotal = computed(() => this.lines().reduce((s, l) => s + l.price * l.qty, 0));

  private persist() {
    localStorage.setItem('pk_cart', JSON.stringify(this.lines()));
  }

  add(line: Omit<CartLine, 'qty'>, qty = 1) {
    this.lines.update((lines) => {
      const existing = lines.find((l) => l.productId === line.productId);
      if (existing) existing.qty += qty;
      else lines.push({ ...line, qty });
      return [...lines];
    });
    this.persist();
  }

  setQty(productId: string, qty: number) {
    this.lines.update((lines) =>
      qty <= 0 ? lines.filter((l) => l.productId !== productId) : lines.map((l) => (l.productId === productId ? { ...l, qty } : l)),
    );
    this.persist();
  }

  clear() {
    this.lines.set([]);
    this.persist();
  }
}
