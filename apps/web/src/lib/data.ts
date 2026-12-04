// Data loading shared by pages, ported 1:1 from the live store's src/lib/data.js.
import { api, parseJson } from './lm';

const isBrowser = typeof window !== 'undefined';

export async function getProducts(): Promise<any[]> {
  let tp = '';
  if (isBrowser) { try { const u = new URLSearchParams(location.search).get('tp'); if (u) sessionStorage.setItem('pk_tp', u); tp = sessionStorage.getItem('pk_tp') || ''; } catch { /* ignore */ } }
  const d = await api('/api/products' + (tp ? '?tp=' + encodeURIComponent(tp) : ''));
  return (d && Array.isArray(d.products)) ? d.products : [];
}

// simple per-key resource cache with pk:refresh invalidation (mirrors useResource)
const cache: Record<string, any> = {};
export async function resource<T>(key: string, load: () => Promise<T>): Promise<T> {
  const d = await load();
  cache[key] = d;
  return d;
}
export const cached = (key: string) => cache[key];
if (isBrowser) window.addEventListener('pk:refresh', () => { for (const k of Object.keys(cache)) delete cache[k]; });

// what a product card needs
export function cardProduct(p: any) {
  const vars = Array.isArray(p.variants) ? p.variants : [];
  return {
    id: p.id, code: p.code, name: p.name, category: p.category, subcategory: p.subcategory, price: p.price, old_price: p.old_price,
    image_url: p.image_url, stock: p.stock, sold: p.sold, is_best_seller: p.is_best_seller, is_new_arrival: p.is_new_arrival,
    color_images: parseJson(p.color_images, {}),
    variants: vars.map((v: any) => ({ color: v.color, color_hex: v.color_hex, stock: v.stock })),
  };
}

export const head = { title: 'Panda Kids Store | ألعاب ومستلزمات أطفال', description: 'Panda Kids Store: ألعاب ومستلزمات أطفال في مصر. الدفع عند الاستلام.' };
export function setHead(title?: string, description?: string) {
  if (title) { head.title = title; if (isBrowser) document.title = title; }
  if (description) head.description = description;
}
