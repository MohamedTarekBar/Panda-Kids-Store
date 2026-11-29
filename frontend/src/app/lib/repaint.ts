import { ChangeDetectorRef, DestroyRef, inject } from '@angular/core';

// Components here load data with native async/await, which zone.js cannot see.
// Each one registers a repaint callback; main.ts runs them after every fetch settles.
export const repaintFns = new Set<() => void>();
export function repaintSelf(): true {
  const cdr = inject(ChangeDetectorRef);
  const f = () => { try { cdr.detectChanges(); } catch { /* destroyed */ } };
  repaintFns.add(f);
  inject(DestroyRef).onDestroy(() => repaintFns.delete(f));
  return true;
}
