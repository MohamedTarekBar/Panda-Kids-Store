// Auth state, ported 1:1 from the live store's src/lib/auth.js.
import { api, store } from './lm';

let cfgP: Promise<any> | null = null;
export const authCfg = () => (cfgP ||= api('/api/auth/config').catch(() => ({})));
export const resetAuthCfg = () => { cfgP = null; };
export const authToken = () => store.get('panda_token', null as any);
export const authUser = () => (authToken() ? store.get('panda_user', null as any) : null);
export const authHeader = () => { const t = authToken(); return t ? { Authorization: 'Bearer ' + t } : {} as any; };
export const saveAuth = (d: any) => { store.set('panda_token', d.token); store.set('panda_user', d.user); };
export const clearAuth = () => { store.set('panda_token', null); store.set('panda_user', null); };

// Full sign-out: wipe everything tied to the visitor (cart, saved details, orders, favourites, token) so the next
// person on this device sees nothing. Kept: theme, sound, device id (anti-fraud), app banner dismissal, admin/affiliate sessions.
export function signOutAll() {
  try {
    const keep = /^(panda_theme|panda_sound|lm_dev|lm_sound|app_ban_x|adm_tab|aff_token|panda_admin)/i;
    Object.keys(localStorage).forEach((k) => { if (!keep.test(k) && !/sound|theme/i.test(k)) localStorage.removeItem(k); });
    sessionStorage.clear();
  } catch { /* private mode */ }
  location.replace('/');
}
