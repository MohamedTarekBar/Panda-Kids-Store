import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { App } from './app';
import { CartService } from './services/cart';

describe('App', () => {
  it('creates the app shell with the brand', async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), provideHttpClient()],
    }).compileComponents();
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.brand')?.textContent).toContain('باندا كيدز');
  });

  it('cart service adds lines and computes totals', () => {
    const cart = TestBed.runInInjectionContext(() => new CartService());
    cart.add({ productId: 'p1', name: 'لعبة', slug: 'toy', price: 100, image: '' }, 2);
    cart.add({ productId: 'p2', name: 'لعبة ٢', slug: 'toy-2', price: 50, image: '' }, 1);
    expect(cart.count()).toBe(3);
    expect(cart.subtotal()).toBe(250);
    cart.setQty('p1', 0);
    expect(cart.count()).toBe(1);
    cart.clear();
    expect(cart.count()).toBe(0);
  });
});
