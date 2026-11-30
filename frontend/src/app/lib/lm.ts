// Shared non-visual logic, ported 1:1 from the live store's src/lib/lm.js:
// storage, api, cart, favourites, engagement signals, toast, theme, helpers.
import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

const isBrowser = typeof window !== 'undefined';

export const store = {
  get<T>(k: string, d: T): T {
    if (!isBrowser) return d;
    try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; }
  },
  set(k: string, v: any) { if (!isBrowser) return; try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};

@Injectable({ providedIn: 'root' })
export class StoreVersion {
  private v = new BehaviorSubject(0);
  readonly changes = this.v.asObservable();
  bump() { this.v.next(this.v.value + 1); }
}

let emitFn: () => void = () => {};
export function bindEmit(f: () => void) { emitFn = f; }
const emit = () => emitFn();

export const money = (p: any) => (p === null || p === undefined || p === '' ? 'السعر عند الطلب' : Number(p).toLocaleString('en-EG') + ' ج.م');

export async function api(path: string, opts?: RequestInit): Promise<any> {
  const r = await fetch(path, opts);
  let d: any = null; try { d = await r.json(); } catch { /* not json */ }
  if (!r.ok) { const e: any = new Error((d && d.error) || ('HTTP ' + r.status)); e.status = r.status; e.data = d; throw e; }
  return d;
}

// resized WebP variants: /api/img/<id>?w=360|720 (falls back to the original when none exists)
const IMG = /^\/api\/img\/\d+$/;
export const imgW = (u: string, w: number) => (IMG.test(String(u || '')) ? u + '?w=' + w : u);
export const imgProps = (u: string, sizes = '(max-width:700px) 50vw, 25vw'): any => (IMG.test(String(u || ''))
  ? { src: u + '?w=360', srcset: `${u}?w=360 360w, ${u}?w=720 720w`, sizes, width: 360, height: 480, decoding: 'async' }
  : { src: u });

export const parseJson = (v: any, d: any) => { if (v && typeof v === 'object') return v; try { return JSON.parse(v || ''); } catch { return d; } };

export const stockOf = (p: any): number | null => {
  const vars = Array.isArray(p.variants) ? p.variants : [];
  if (vars.length) return vars.reduce((s: number, v: any) => s + (Number(v.stock) || 0), 0);
  return p.stock === null || p.stock === undefined ? null : Number(p.stock);
};
export const lowStockLeft = (p: any) => { const s = stockOf(p); return s !== null && s > 0 && s < 5 ? s : 0; };

export interface CartItem { id: number; code: string; name: string; size: string; color: string; variant_id: any; qty: number; price: number | null; image_url: string; }

// ---- cart ----
export const cart = {
  items(): CartItem[] { return store.get('panda_cart', [] as CartItem[]); },
  save(items: CartItem[]) { store.set('panda_cart', items); emit(); },
  add(p: any, size: string, qty: number, v: any) {
    qty = Math.max(1, Math.floor(Number(qty) || 1));
    const vid = v && v.id != null ? v.id : null;
    const items = cart.items();
    const ex = items.find((i) => i.id === p.id && i.size === size && (i.variant_id ?? null) === vid);
    const so = stockOf(p);
    const max = Math.min(20, so === null || so === undefined ? 20 : Math.max(0, Number(so) || 0));
    const cur = ex ? Math.max(1, Math.floor(Number(ex.qty) || 1)) : 0;
    const next = Math.max(0, Math.min(max, cur + qty));
    const added = Math.max(0, next - cur);
    if (added) {
      if (ex) ex.qty = next;
      else items.push({ id: p.id, code: (v && v.sku) || p.code || '', name: p.name, size, color: (v && v.color) || '', variant_id: vid, qty: added, price: (v && v.price != null ? v.price : p.price) ?? null, image_url: (v && v.image_url) || p.image_url || '' });
      cart.save(items);
    }
    return { added, left: Math.max(0, max - next), requested: qty, max };
  },
  setQty(idx: number, qty: number) { const items = cart.items(); if (!items[idx]) return; items[idx].qty = Math.max(1, Math.min(20, qty)); cart.save(items); },
  remove(idx: number) { const items = cart.items(); items.splice(idx, 1); cart.save(items); },
  clear() { cart.save([]); },
  count() { return cart.items().reduce((a, b) => a + b.qty, 0); },
  subtotal() { return cart.items().reduce((a, b) => a + (b.price || 0) * b.qty, 0); },
  hasUnknownPrice() { return cart.items().some((i) => i.price == null); },
};

// ---- favourites ----
export const favs = {
  all(): number[] { return store.get('panda_favs', [] as number[]); },
  has(id: number) { return favs.all().includes(id); },
  toggle(id: number) { let f = favs.all(); f = f.includes(id) ? f.filter((x) => x !== id) : f.concat(id); store.set('panda_favs', f); emit(); return f.includes(id); },
};

// ---- device-local engagement signals ----
export const recent = {
  list(): number[] { return store.get('panda_recent', [] as number[]); },
  add(id: number) { const r = recent.list().filter((x) => x !== id); r.unshift(id); store.set('panda_recent', r.slice(0, 10)); },
};
export const affinity = {
  all(): Record<string, number> { return store.get('panda_affinity', {} as Record<string, number>); },
  bump(cat: string, sub?: string) { if (!cat) return; const a = affinity.all(); a[cat] = (a[cat] || 0) + 1; if (sub) a[cat + '>' + sub] = (a[cat + '>' + sub] || 0) + 1; store.set('panda_affinity', a); },
  score(p: any) { const a = affinity.all(); return (a[p.category] || 0) + 2 * (a[p.category + '>' + p.subcategory] || 0); },
};

// ---- analytics (own counter) + pixels ----
export function track(type: string, ref?: string, pixelEvent?: string | null, pixelParams?: any) {
  if (!isBrowser) return;
  try {
    let sid = store.get('panda_sid', '');
    if (!sid) { sid = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('panda_sid', sid); }
    const body = JSON.stringify({ type, ref: ref || location.pathname + location.search, sid });
    if (navigator.sendBeacon) navigator.sendBeacon('/api/ev', new Blob([body], { type: 'application/json' }));
    else fetch('/api/ev', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch { /* analytics must never break the page */ }
  const w: any = window;
  if (pixelEvent && w.LM && w.LM.pixel) { try { w.LM.pixel(pixelEvent, pixelParams || {}); } catch { /* ignore */ } }
}

// ---- toast ----
let toastMsg = '', toastTimer: any;
export function toast(msg: string) { if (!String(msg || '').trim()) return; toastMsg = msg; emit(); clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastMsg = ''; emit(); }, 2200); }
export const getToast = () => toastMsg;

// ---- theme ----
export const getTheme = () => (isBrowser ? document.documentElement.dataset['theme'] || 'light' : 'light');
export function toggleTheme() {
  const t = getTheme() === 'dark' ? 'light' : 'dark';
  store.set('panda_theme', t); document.documentElement.dataset['theme'] = t;
  const m = document.querySelector('meta[name="theme-color"]'); if (m) (m as HTMLMetaElement).content = t === 'dark' ? '#0c0c0c' : '#ffffff';
  emit();
}

// ---- phone normalisation (same rules as the server) ----
export function normPhone(v: any): string {
  let p = String(v ?? '').trim();
  p = p.replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
  p = p.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)));
  p = p.replace(/[\s\-()]/g, '');
  if (p.startsWith('+20')) p = '0' + p.slice(3);
  else if (p.startsWith('0020')) p = '0' + p.slice(4);
  else if (p.startsWith('20') && p.length === 12) p = '0' + p.slice(2);
  return p;
}

export const GOVS = ['القاهرة', 'الجيزة', 'الإسكندرية', 'القليوبية', 'الدقهلية', 'الشرقية', 'الغربية', 'المنوفية', 'البحيرة', 'كفر الشيخ', 'دمياط', 'بورسعيد', 'الإسماعيلية', 'السويس', 'الفيوم', 'بني سويف', 'المنيا', 'أسيوط', 'سوهاج', 'قنا', 'الأقصر', 'أسوان', 'البحر الأحمر', 'مطروح', 'شمال سيناء', 'جنوب سيناء', 'الوادي الجديد'];

export const MSNGR_WEB = ''; // set later (store Messenger link); empty hides the Messenger buttons
export function openMessenger(ev?: Event) {
  if (/android|iphone|ipad|ipod/i.test(navigator.userAgent)) return;
  if (ev) ev.preventDefault();
  window.open(MSNGR_WEB, '_blank', 'noopener');
}

// ---- delivery estimate (business days, Egypt weekend = Fri+Sat) ----
const DAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export const fmtArDate = (d: Date) => `${DAYS_AR[d.getDay()]} ${d.getDate()} ${MONTHS_AR[d.getMonth()]}`;
function addBizDays(n: number) { const d = new Date(); let added = 0; while (added < n) { d.setDate(d.getDate() + 1); if (d.getDay() !== 5 && d.getDay() !== 6) added++; } return d; }
export const deliveryWindow = (minD: number, maxD: number) => ({ from: fmtArDate(addBizDays(minD)), to: fmtArDate(addBizDays(Math.max(minD, maxD))) });
let DEL: any = null;
export async function deliveryInfo() {
  if (DEL) return DEL;
  let st: any = {}, fees: any = {};
  try { st = await api('/api/settings'); } catch { /* defaults */ }
  try { fees = (await api('/api/shipping')).fees || {}; } catch { /* defaults */ }
  DEL = { min: Math.max(0, Math.min(30, parseInt(st.delivery_min_days, 10) || 0)), max: Math.max(0, Math.min(30, parseInt(st.delivery_max_days, 10) || 0)), fees, freeOver: Number(st.free_shipping_over) || 0 };
  if (DEL.max < DEL.min) DEL.max = DEL.min;
  return DEL;
}
export function knownGov(): string {
  try { const f = JSON.parse(sessionStorage.getItem('panda_ck_form') || '{}'); if (f.g) return f.g; } catch { /* none */ }
  try { return localStorage.getItem('panda_last_gov') || ''; } catch { return ''; }
}

// ---- client error beacon ----
export function installErrorBeacon() {
  const send = (msg: string) => { try { navigator.sendBeacon('/api/err', new Blob([JSON.stringify({ msg, url: location.pathname })], { type: 'application/json' })); } catch { /* ignore */ } };
  window.addEventListener('error', (e) => { if (e.message) send(`${e.message} @${e.filename || ''}:${e.lineno || 0}`); });
  window.addEventListener('unhandledrejection', (e) => send('unhandledrejection: ' + String(e.reason).slice(0, 300)));
}

export const utc = (iso: string) => { const t = String(iso || ''); return /Z|[+-]\d\d:?\d\d$/.test(t) ? t : t.replace(' ', 'T') + 'Z'; };
export const fmtAt = (iso: string) => { try { return new Date(utc(iso)).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
