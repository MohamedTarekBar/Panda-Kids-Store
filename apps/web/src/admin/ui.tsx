// Small UI helpers the console shares: toasts and modal confirms, in the same Arabic
// wording the staff already know from the old console.
import { useEffect, useState } from 'react';

type Msg = { id: number; text: string };
let seq = 0;
const listeners = new Set<(m: Msg) => void>();

export function toast(text: string) {
  const m = { id: ++seq, text };
  listeners.forEach((l) => l(m));
}

export function Toaster() {
  const [items, setItems] = useState<Msg[]>([]);
  useEffect(() => {
    const add = (m: Msg) => {
      setItems((cur) => [...cur, m]);
      setTimeout(() => setItems((cur) => cur.filter((x) => x.id !== m.id)), 3200);
    };
    listeners.add(add);
    return () => {
      listeners.delete(add);
    };
  }, []);
  if (!items.length) return null;
  return (
    <div className="adm-toasts" role="status" aria-live="polite">
      {items.map((m) => (
        <div className="adm-toast" key={m.id}>{m.text}</div>
      ))}
    </div>
  );
}

function overlay(): { ov: HTMLDivElement; box: HTMLDivElement } {
  const ov = document.createElement('div');
  ov.className = 'adm-ov';
  const box = document.createElement('div');
  box.className = 'adm-modal';
  ov.appendChild(box);
  document.body.appendChild(ov);
  return { ov, box };
}

/** Yes/no confirm. Resolves true when the staff member accepts. */
export function askOk(text: string): Promise<boolean> {
  return new Promise((res) => {
    const { ov, box } = overlay();
    const done = (v: boolean) => { ov.remove(); res(v); };
    box.innerHTML = `<p class="adm-modal-t"></p><div class="adm-modal-b"><button class="adm-btn" data-v="1">تأكيد</button><button class="adm-btn ghost" data-v="0">إلغاء</button></div>`;
    (box.querySelector('.adm-modal-t') as HTMLElement).textContent = text;
    ov.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b) return done(b.dataset.v === '1');
      if (e.target === ov) done(false);
    });
  });
}

/** Single-line prompt. Resolves '' when cancelled. */
export function askPrompt(text: string, opts: { required?: boolean; placeholder?: string } = {}): Promise<string> {
  return new Promise((res) => {
    const { ov, box } = overlay();
    const done = (v: string) => { ov.remove(); res(v); };
    box.innerHTML = `<p class="adm-modal-t"></p><input class="adm-modal-in" /><div class="adm-modal-b"><button class="adm-btn" data-v="1">موافق</button><button class="adm-btn ghost" data-v="0">إلغاء</button></div>`;
    (box.querySelector('.adm-modal-t') as HTMLElement).textContent = text;
    const inp = box.querySelector('input') as HTMLInputElement;
    inp.placeholder = opts.placeholder || '';
    inp.focus();
    const ok = () => {
      const v = inp.value.trim();
      if (opts.required && !v) { inp.focus(); return; }
      done(v);
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') done(''); });
    ov.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) { if (e.target === ov) done(''); return; }
      if (b.dataset.v === '1') ok(); else done('');
    });
  });
}

/** Multi-button choice. Resolves the chosen value, or '' when closed. */
export function askChoice(title: string, text: string, choices: [string, string][]): Promise<string> {
  return new Promise((res) => {
    const { ov, box } = overlay();
    const done = (v: string) => { ov.remove(); res(v); };
    box.innerHTML = `<p class="adm-modal-t"></p><p class="adm-modal-s"></p><div class="adm-modal-b col">${choices
      .map(([v, label], i) => `<button class="adm-btn${i === choices.length - 1 ? ' ghost' : ''}" data-v="${v}"></button>`)
      .join('')}</div>`;
    (box.querySelector('.adm-modal-t') as HTMLElement).textContent = title;
    (box.querySelector('.adm-modal-s') as HTMLElement).textContent = text;
    box.querySelectorAll('button').forEach((b, i) => { b.textContent = choices[i][1]; });
    ov.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b) return done(b.dataset.v || '');
      if (e.target === ov) done('');
    });
  });
}

/** Tiny data hook: load a GET path, keep the last good data, expose reload. */
export function useApi<T = any>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setLoading(true);
    import('./api').then(({ adm }) =>
      adm(path)
        .then((d) => { if (live) { setData(d); setErr(''); } })
        .catch((e: any) => { if (live) setErr(e && e.status === 401 ? 'انتهت الجلسة — سجّلوا الدخول من جديد' : 'تعذّر تحميل البيانات'); })
        .finally(() => { if (live) setLoading(false); }),
    );
    return () => { live = false; };
  }, [path, tick]);
  return { data, err, loading, reload: () => setTick((t) => t + 1) };
}
