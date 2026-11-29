import { Routes } from '@angular/router';
import { HomePage } from './pages/home';
import { ShopPage } from './pages/shop';
import { ProductPage } from './pages/product';
import { CartPage } from './pages/cart';
import { TrackPage } from './pages/track';
import { LoginPage } from './pages/login';
import { StaticPage, SizeGuidePage, STATIC_PAGES, STATIC_TITLES } from './pages/static';
import { SeoPage } from './pages/seo';
import { AffPage } from './pages/aff';
import { RestPage, NotFoundPage } from './pages/rest';

const staticRoute = (path: string, key: string) => ({ path, component: StaticPage, data: { title: STATIC_TITLES[key], html: STATIC_PAGES[key] } });

export const routes: Routes = [
  { path: '', component: HomePage },
  { path: 'shop', component: ShopPage },
  { path: 'product', component: ProductPage },
  { path: 'cart', component: CartPage },
  { path: 'checkout', component: CartPage },
  { path: 'track', component: TrackPage },
  { path: 'account', component: RestPage },
  { path: 'login', component: LoginPage },
  { path: 'aff', component: AffPage },
  staticRoute('faq', 'faq'),
  staticRoute('terms', 'terms'),
  staticRoute('privacy', 'privacy'),
  staticRoute('returns', 'returns'),
  { path: 'size-guide', component: SizeGuidePage },
  { path: 'about', component: SeoPage, data: { kind: 'about' } },
  { path: 'toys-egypt', component: SeoPage, data: { kind: 'toys' } },
  { path: 'led-light-swords', component: SeoPage, data: { kind: 'swords' } },
  { path: 'group-games-kids', component: SeoPage, data: { kind: 'games' } },
  { path: '**', component: NotFoundPage },
];
