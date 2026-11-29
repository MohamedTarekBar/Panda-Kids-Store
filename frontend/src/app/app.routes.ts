import { Routes } from '@angular/router';
import { HomePage } from './pages/home';
import { ShopPage } from './pages/shop';

// Home and shop ship in the first bundle. Every other page is a lazy chunk.
const staticRoute = (path: string, key: string) => ({
  path,
  loadComponent: () => import('./pages/static').then((m) => m.StaticPage),
  resolve: {
    title: () => import('./pages/static').then((m) => m.STATIC_TITLES[key]),
    html: () => import('./pages/static').then((m) => m.STATIC_PAGES[key]),
  },
});
const seo = (path: string, kind: string) => ({ path, loadComponent: () => import('./pages/seo').then((m) => m.SeoPage), data: { kind } });

export const routes: Routes = [
  { path: '', component: HomePage },
  { path: 'shop', component: ShopPage },
  { path: 'product', loadComponent: () => import('./pages/product').then((m) => m.ProductPage) },
  { path: 'cart', loadComponent: () => import('./pages/cart').then((m) => m.CartPage) },
  { path: 'checkout', loadComponent: () => import('./pages/cart').then((m) => m.CartPage) },
  { path: 'track', loadComponent: () => import('./pages/track').then((m) => m.TrackPage) },
  { path: 'account', loadComponent: () => import('./pages/rest').then((m) => m.RestPage) },
  { path: 'login', loadComponent: () => import('./pages/login').then((m) => m.LoginPage) },
  { path: 'aff', loadComponent: () => import('./pages/aff').then((m) => m.AffPage) },
  staticRoute('faq', 'faq'),
  staticRoute('terms', 'terms'),
  staticRoute('privacy', 'privacy'),
  staticRoute('returns', 'returns'),
  staticRoute('shipping', 'shipping'),
  staticRoute('contact', 'contact'),
  { path: 'size-guide', loadComponent: () => import('./pages/static').then((m) => m.SizeGuidePage) },
  seo('about', 'about'),
  seo('toys-egypt', 'toys'),
  seo('led-light-swords', 'swords'),
  seo('group-games-kids', 'games'),
  { path: '**', loadComponent: () => import('./pages/rest').then((m) => m.NotFoundPage) },
];
