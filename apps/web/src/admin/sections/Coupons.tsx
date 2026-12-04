// Coupons: create, pause, delete, and see who used each code.
import { useState } from 'react';
import { adm, admJson, ct, egp } from '../api';
import { askOk, toast, useApi } from '../ui';

const AUD: [string, string][] = [['all', 'الكل'], ['new', 'عملاء جدد'], ['returning', 'عملاء قدام']];

export default function Coupons() {
  const { data, err, reload } = useApi<any>('/api/admin/coupons');
  const [form, setForm] = useState<any>({ code: '', kind: 'percent', value: '', min_order: '', max_uses: '', per_customer: '1', max_discount: '', expires_at: '', audience: 'all', note: '' });
  const [busy, setBusy] = useState(false);
  const [red, setRed] = useState<{ code: string; rows: any[] } | null>(null);

  const set = (k: string, v: any) => setForm({ ...form, [k]: v });

  const create = async () => {
    if (!form.code.trim()) { toast('اكتبوا الكود'); return; }
    if (!(Number(form.value) > 0)) { toast('اكتبوا قيمة الخصم'); return; }
    setBusy(true);
    try {
      await admJson('/api/admin/coupons', 'POST', form);
      toast('تم إضافة الكوبون');
      setForm({ code: '', kind: 'percent', value: '', min_order: '', max_uses: '', per_customer: '1', max_discount: '', expires_at: '', audience: 'all', note: '' });
      reload();
    } catch (e: any) {
      const c = e && e.data && e.data.error;
      toast(c === 'bad code' ? 'الكود مش صالح' : c === 'exists' ? 'الكود موجود بالفعل' : 'مش قادرين نضيف الكوبون');
    }
    setBusy(false);
  };

  const toggle = async (c: any) => {
    try { await admJson('/api/admin/coupons', 'PATCH', { code: c.code, active: c.active ? 0 : 1 }); reload(); }
    catch { toast('مش قادرين نحدّث الكوبون'); }
  };

  const del = async (c: any) => {
    if (!(await askOk(`حذف الكوبون ${c.code}؟ الاستخدامات المسجلة هتتمسح كمان.`))) return;
    try { await adm(`/api/admin/coupons?code=${encodeURIComponent(c.code)}`, { method: 'DELETE' }); toast('تم الحذف'); reload(); }
    catch { toast('مش قادرين نحذف الكوبون'); }
  };

  const redemptions = async (code: string) => {
    try {
      const r = await adm('/api/admin/coupons?redemptions=' + encodeURIComponent(code));
      setRed({ code, rows: r.redemptions || [] });
    } catch { toast('مش قادرين نحمل الاستخدامات'); }
  };

  const rows: any[] = data ? data.coupons || [] : [];

  return (
    <>
      <div className="adm-card">
        <h2>كوبون جديد</h2>
        <div className="adm-grid">
          <label className="adm-lbl">الكود<input value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase())} dir="ltr" /></label>
          <label className="adm-lbl">النوع
            <select value={form.kind} onChange={(e) => set('kind', e.target.value)}>
              <option value="percent">نسبة %</option>
              <option value="fixed">مبلغ ثابت</option>
            </select>
          </label>
          <label className="adm-lbl">{form.kind === 'percent' ? 'النسبة %' : 'المبلغ (ج.م)'}<input type="number" min={1} value={form.value} onChange={(e) => set('value', e.target.value)} /></label>
          <label className="adm-lbl">أقل قيمة للطلب<input type="number" min={0} value={form.min_order} onChange={(e) => set('min_order', e.target.value)} /></label>
          <label className="adm-lbl">أقصى خصم (ج.م)<input type="number" min={0} value={form.max_discount} onChange={(e) => set('max_discount', e.target.value)} /></label>
          <label className="adm-lbl">أقصى عدد استخدام<input type="number" min={0} value={form.max_uses} onChange={(e) => set('max_uses', e.target.value)} /></label>
          <label className="adm-lbl">لكل عميل<input type="number" min={0} value={form.per_customer} onChange={(e) => set('per_customer', e.target.value)} /></label>
          <label className="adm-lbl">ينتهي في<input type="date" value={form.expires_at} onChange={(e) => set('expires_at', e.target.value)} dir="ltr" /></label>
          <label className="adm-lbl">الجمهور
            <select value={form.audience} onChange={(e) => set('audience', e.target.value)}>
              {AUD.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className="adm-lbl">ملاحظة<input value={form.note} onChange={(e) => set('note', e.target.value)} /></label>
        </div>
        <button className="adm-btn" disabled={busy} onClick={create} style={{ marginTop: 10 }}>إضافة الكوبون</button>
      </div>

      <div className="adm-card">
        <h2>الكوبونات</h2>
        {err ? <div className="adm-err">{err}</div> : null}
        {!data ? <div className="adm-muted">جارٍ التحميل...</div> : !rows.length ? <div className="adm-muted">مفيش كوبونات لسه.</div> : (
          <table className="adm-table">
            <thead><tr><th>الكود</th><th>الخصم</th><th>أقل طلب</th><th>استُخدم</th><th>ينتهي</th><th>الحالة</th><th /></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.code}>
                  <td dir="ltr"><b>{c.code}</b>{c.note ? <div className="adm-tag">{c.note}</div> : null}</td>
                  <td dir="ltr">{c.kind === 'percent' ? `${c.value}%` : egp(c.value)}{c.max_discount ? ` (حد ${egp(c.max_discount)})` : ''}</td>
                  <td dir="ltr">{c.min_order ? egp(c.min_order) : '—'}</td>
                  <td dir="ltr">{c.used_count}{c.max_uses ? ` / ${c.max_uses}` : ''}</td>
                  <td dir="ltr">{c.expires_at || '—'}</td>
                  <td>{c.active ? <span className="adm-chip ok">شغال</span> : <span className="adm-chip">موقوف</span>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="adm-btn ghost sm" onClick={() => toggle(c)}>{c.active ? 'إيقاف' : 'تشغيل'}</button>{' '}
                    <button className="adm-btn ghost sm" onClick={() => redemptions(c.code)}>الاستخدامات</button>{' '}
                    <button className="adm-btn ghost sm" onClick={() => del(c)}>حذف</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {red ? (
        <div className="adm-card">
          <div className="adm-row-between">
            <h2>استخدامات {red.code}</h2>
            <button className="adm-btn ghost sm" onClick={() => setRed(null)}>إغلاق</button>
          </div>
          {red.rows.length ? (
            <table className="adm-table">
              <thead><tr><th>الطلب</th><th>العميل</th><th>الخصم</th><th>التاريخ</th></tr></thead>
              <tbody>
                {red.rows.map((r, i) => (
                  <tr key={i}>
                    <td dir="ltr">{r.order_code}</td>
                    <td>{r.name || r.phone || '—'}</td>
                    <td dir="ltr">{egp(r.discount)}</td>
                    <td dir="ltr">{ct(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <div className="adm-muted">مفيش استخدامات للكود ده.</div>}
        </div>
      ) : null}
    </>
  );
}
