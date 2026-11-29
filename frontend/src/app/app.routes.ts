import { Routes } from '@angular/router';
import { HomePage } from './pages/home';
import { ProductsPage } from './pages/products';
import { ProductDetailPage } from './pages/product-detail';
import { CartPage } from './pages/cart-page';
import { CheckoutPage } from './pages/checkout';
import { TrackPage } from './pages/track';
import { PayDemoPage } from './pages/pay-demo';
import { AccountPage } from './pages/account';
import { AdminPage } from './pages/admin';
import { AdminOrderPage } from './pages/admin-order';

export const routes: Routes = [
  { path: '', component: HomePage },
  { path: 'products', component: ProductsPage },
  { path: 'product/:slug', component: ProductDetailPage },
  { path: 'cart', component: CartPage },
  { path: 'checkout', component: CheckoutPage },
  { path: 'track', component: TrackPage },
  { path: 'track/:number', component: TrackPage },
  { path: 'pay-demo/:number', component: PayDemoPage },
  { path: 'account', component: AccountPage },
  { path: 'admin', component: AdminPage },
  { path: 'admin/orders/:id', component: AdminOrderPage },
  { path: '**', redirectTo: '' },
];
