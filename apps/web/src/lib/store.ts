// React bindings for the shared store in lib/lm.ts (cart, favourites, toast, theme).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { subscribe } from './lm';

let version = 0;
const bump = () => { version++; };

function subscribeCounted(cb: () => void) {
  return subscribe(() => { bump(); cb(); });
}

/** Re-render whenever the shared store changes (cart, favourites, toast, theme). */
export function useLmVersion(): number {
  return useSyncExternalStore(subscribeCounted, () => version, () => 0);
}

/** Load data once on mount, with the component kept alive across re-renders. */
export function useAsync<T>(load: () => Promise<T>, deps: unknown[] = [], initial: T | null = null) {
  const [data, setData] = useState<T | null>(initial);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    setLoading(true);
    load()
      .then((d) => { if (alive.current) { setData(d); setError(null); } })
      .catch((e) => { if (alive.current) setError(e); })
      .finally(() => { if (alive.current) setLoading(false); });
    return () => { alive.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, error, loading };
}

/** Run an async action from an event handler, tracking a pending flag. */
export function usePending(): [boolean, <T>(fn: () => Promise<T>) => Promise<T | undefined>] {
  const [pending, setPending] = useState(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>) => {
    setPending(true);
    try { return await fn(); } finally { setPending(false); }
  }, []);
  return [pending, run];
}
