// Small UI effects: WebAudio sounds (no files) and a confetti shower. Ported 1:1 from the live store's src/lib/fx.js.
const KEY = 'pk_sound';
let ctx: AudioContext | null = null;
export const soundOn = () => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };
export const setSound = (on: boolean) => { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* ignore */ } };
const ac = (): AudioContext | null => {
  if (ctx) return ctx;
  const A = (window as any).AudioContext || (window as any).webkitAudioContext; if (!A) return null;
  try { ctx = new A(); } catch { ctx = null; } return ctx;
};
const tone = (c: AudioContext, f: number, t0: number, dur: number, vol: number, type: OscillatorType = 'sine', f2?: number) => {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(c.destination); o.start(t0); o.stop(t0 + dur + 0.03);
};
// kinds: pop (soft tap), add (item added), win (order placed / prize), miss (retry)
export function play(kind = 'pop') {
  if (!soundOn()) return;
  const c = ac(); if (!c) return;
  try {
    if (c.state === 'suspended') c.resume();
    const t = c.currentTime + 0.01;
    if (kind === 'pop') tone(c, 520, t, 0.09, 0.07, 'sine', 760);
    else if (kind === 'add') { tone(c, 587, t, 0.18, 0.045, 'sine'); tone(c, 880, t + 0.09, 0.32, 0.035, 'sine'); }
    else if (kind === 'miss') tone(c, 300, t, 0.14, 0.06, 'sine', 220);
    else if (kind === 'win') [523, 659, 784, 1046].forEach((f, i) => tone(c, f, t + i * 0.09, 0.22, 0.07, 'triangle'));
  } catch { /* ignore */ }
}

const COLORS = ['#4DAF4A', '#A7E3A0', '#1f2a24', '#f6e7b4', '#7ED97B', '#ffffff'];
export function confetti() {
  try { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return; } catch { /* ignore */ }
  const host = document.createElement('div'); host.className = 'fx-confetti'; host.setAttribute('aria-hidden', 'true');
  const n = 64;
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i');
    const w = 6 + Math.random() * 7, h = Math.random() < 0.5 ? w : w * 2.2;
    s.style.cssText = `left:${Math.random() * 100}%;width:${w}px;height:${h}px;background:${COLORS[i % COLORS.length]};border-radius:${Math.random() < 0.3 ? '50%' : '2px'};animation-duration:${2.4 + Math.random() * 2}s;animation-delay:${Math.random() * 0.9}s;--dx:${(Math.random() * 2 - 1) * 90}px;--rot:${360 + Math.random() * 540}deg`;
    host.appendChild(s);
  }
  document.body.appendChild(host);
  setTimeout(() => host.remove(), 6200);
}
