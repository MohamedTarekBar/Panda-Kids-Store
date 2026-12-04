// Safe post-login redirect: only same-site paths from a fixed list (prevents open redirects).
const ALLOWED = ['/cart', '/shop', '/product', '/account', '/track', '/favorites', '/'];
export function safeNext(raw: unknown): string {
  const v = String(raw ?? '').trim();
  if (!v || v.length > 200) return '';
  if (!v.startsWith('/') || v.startsWith('//') || v.includes('\\') || /[\u0000-\u001f]/.test(v)) return '';
  let u: URL;
  try { u = new URL(v, 'https://x.invalid'); } catch { return ''; }
  if (u.origin !== 'https://x.invalid') return '';
  const base = u.pathname.replace(/\/+$/, '') || '/';
  const first = '/' + (base.split('/')[1] || '');
  if (!ALLOWED.includes(first) && base !== '/') return '';
  return u.pathname + u.search;
}
