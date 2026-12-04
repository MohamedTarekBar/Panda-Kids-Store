// Admin console client: staff token, fetch wrapper and sign-in/out.
import { store } from '../lib/lm';

const KEY = 'panda_admin_token';
export const admToken = () => store.get(KEY, '') || '';
export const setAdmToken = (t: string) => store.set(KEY, t);
export const clearAdm = () => { store.set(KEY, ''); store.set('panda_admin_role', ''); };

const ROLE_KEY = 'panda_admin_role';
export const admRole = () => store.get(ROLE_KEY, '') || '';
export const setAdmRole = (r: string) => store.set(ROLE_KEY, r || '');

export async function adm(path: string, opts: RequestInit = {}): Promise<any> {
  const t = admToken();
  const headers: Record<string, string> = { ...(opts.headers as any) };
  if (t) headers.Authorization = 'Bearer ' + t;
  const res = await fetch(path, { ...opts, headers });
  let data: any = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const err: any = new Error((data && data.error) || 'request_failed');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const admJson = (path: string, method: string, body: any) =>
  adm(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const login = (username: string, password: string, code?: string) =>
  admJson('/api/admin/login', 'POST', { username, password, ...(code ? { code } : {}) });

/** Cairo-formatted timestamp, matching the live console. */
export const ct = (t: any) => {
  try {
    const x = String(t || '');
    const d = new Date(x.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(x) ? '' : 'Z'));
    if (isNaN(d.getTime())) return x.slice(0, 16);
    const q = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d).reduce((m, r) => ({ ...m, [r.type]: r.value }), {} as Record<string, string>);
    return `${q.year}-${q.month}-${q.day} ${q.hour}:${q.minute}`;
  } catch { return String(t || '').slice(0, 16); }
};

export const egp = (v: any) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('en-EG') + ' ج.م');

export const ST: Record<string, string> = { new: 'جديد', confirmed: 'تم التأكيد', shipped: 'تم الشحن', delivered: 'تم التوصيل', returned_shipment: 'مرتجع شحن', returned_customer: 'مرتجع عميل', returned: 'مرتجع', canceled: 'ملغي' };
