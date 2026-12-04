// JS eased scrolling: iOS Safari ignores CSS scroll-behavior in many versions. Ported 1:1 from src/lib/smooth.js.
let raf = 0;
const reduced = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
function offsets() {
  const h = document.querySelector('.hdr'); const tb = document.querySelector('.tabbar');
  const top = h && getComputedStyle(h).position === 'sticky' ? h.getBoundingClientRect().bottom + 8 : 16;
  return { top: Math.max(top, 16), bottom: tb ? tb.getBoundingClientRect().height + 12 : 12 };
}
let origTo: any = null;
const jump = (y: number) => origTo.call(window, { top: y, left: 0, behavior: 'instant' });
export function animateTo(y: number) {
  const max = Math.max(0, document.documentElement.scrollHeight - innerHeight);
  const to = Math.min(Math.max(0, y), max); const from = scrollY; const d = to - from;
  cancelAnimationFrame(raf);
  if (Math.abs(d) < 2) return;
  if (reduced()) { jump(to); return; }
  const dur = Math.min(750, Math.max(380, Math.abs(d) * 0.45)); const t0 = performance.now();
  const stop = () => { cancelAnimationFrame(raf); };
  addEventListener('touchstart', stop, { once: true, passive: true }); addEventListener('wheel', stop, { once: true, passive: true });
  const step = (now: number) => { const p = Math.min(1, (now - t0) / dur); jump(from + d * ease(p)); if (p < 1) raf = requestAnimationFrame(step); };
  raf = requestAnimationFrame(step);
}
export function installSmooth() {
  if (typeof window === 'undefined' || (window as any).__smoothOn) return; (window as any).__smoothOn = true;
  origTo = window.scrollTo;
  window.scrollTo = function (a: any, b?: any) {
    if (a && typeof a === 'object') {
      if (a.behavior === 'smooth' && typeof a.top === 'number') return animateTo(a.top);
      cancelAnimationFrame(raf); return origTo.call(window, a);
    }
    cancelAnimationFrame(raf); return origTo.call(window, a, b);
  } as any;
  const origInto = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (o?: any) {
    if (o && typeof o === 'object' && o.behavior === 'smooth') {
      const r = this.getBoundingClientRect(); const of = offsets(); const vh = innerHeight;
      let y;
      if (o.block === 'center') y = scrollY + r.top - (vh - r.height) / 2;
      else if (o.block === 'end') y = scrollY + r.bottom - vh + of.bottom;
      else y = scrollY + r.top - of.top;
      return animateTo(y);
    }
    return origInto.call(this, o);
  };
}
