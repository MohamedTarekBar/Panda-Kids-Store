// Customers: search by phone, their order history, blocking a phone, and the delete request
// the privacy page promises (anonymise the history, keep the numbers).
import { useState } from 'react';
import { adm, admJson, ct, egp, ST } from '../api';
import { askOk, askPrompt, toast, useApi } from '../ui';

export default function Customers() {
  const { data, err, reload } = useApi<any>('/api/admin/customers');
  const blocks = useApi<any>('/api/admin/blocks');
  const [q, setQ] = useState('');
  const [found, setFound] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);

  const needle = q.trim().toLowerCase();
  const all: any[] = (data && data.customers) || [];
  const rows = all.filter((c: any) => !needle || String(c.name || '').toLowerCase().includes(needle) || String(c.phone || '').includes(needle));
  const blockByPhone = new Map<string, any>(((blocks.data && blocks.data.blocks) || []).map((b: any) => [String(b.phone || ''), b]));

  const search = async () => {
    const phone = q.replace(/[\s-]/g, '');
    if (!/^01\d{9}$/.test(phone)) { toast('اكتبوا رقم موبايل صحيح (11 رقم يبدأ بـ 01)'); return; }
    setBusy(true);
    try {
      const d = await adm('/api/admin/orders?phone=' + encodeURIComponent(phone));
      setFound({ phone, total: d.total, orders: d.orders || [] });
    } catch { toast('مش قادرين نبحث الآن'); }
    setBusy(false);
  };

  const block = async (c: any) => {
    const reason = await askPrompt(`سبب حظر ${c.name || c.phone}؟ (اختياري)`, { placeholder: 'مثال: طلبات وهمية متكررة' });
    try {
      await admJson('/api/admin/blocks', 'POST', { phone: c.phone, name: c.name || '', reason });
      toast('تم الحظر');
      reload(); blocks.reload();
    } catch { toast('مش قادرين نحظر الرقم'); }
  };

  const unblock = async (phone: string) => {
    const b = blockByPhone.get(String(phone));
    if (!b) { toast('مفيش حظر مسجّل للرقم ده'); return; }
    if (!(await askOk(`رفع الحظر عن ${phone}؟`))) return;
    try {
      await adm('/api/admin/blocks?id=' + b.id, { method: 'DELETE' });
      toast('تم رفع الحظر');
      reload(); blocks.reload();
    } catch { toast('مش قادرين نرفع الحظر'); }
  };

  const del = async (c: any) => {
    if (!(await askOk(`حذف حساب ${c.name || c.phone}؟ الطلبات هتفضل بالأرقام من غير بيانات شخصية. مينفعش يترجع.`))) return;
    try {
      await admJson('/api/admin/customer-delete', 'POST', { customer_id: c.id, confirm: true });
      toast('تم حذف الحساب');
      reload();
    } catch (e: any) {
      toast(e && e.data && e.data.error === 'confirm_required' ? 'التأكيد مطلوب' : 'مش قادرين نحذف الحساب');
    }
  };

  return (
    <>
      <div className="adm-card">
        <h2>بحث بالرقم</h2>
        <div className="adm-toolbar">
          <input placeholder="01xxxxxxxxx" value={q} onChange={(e) => setQ(e.target.value)} dir="ltr" inputMode="tel" />
          <button className="adm-btn" disabled={busy} onClick={search}>بحث</button>
          <button className="adm-btn ghost" onClick={() => { setFound(null); setQ(''); }}>مسح</button>
        </div>
        {found ? (
          found.orders.length ? (
            <div>
              <div className="adm-tag">{found.total} طلب — آخر محافظة: {found.orders[0].governorate}</div>
              {found.orders.map((o: any) => (
                <div key={o.id} style={{ borderTop: '1px solid var(--adm-line)', padding: '8px 0' }}>
                  <div className="adm-row-between">
                    <b dir="ltr">{o.code}</b>
                    <span className="adm-tag">{ST[o.status] || o.status} — {egp(o.total)} — {ct(o.created_at).slice(0, 10)}</span>
                  </div>
                  <div className="adm-tag">{(o.items || []).map((i: any) => `${i.name} ×${i.qty}`).join('، ')}</div>
                </div>
              ))}
            </div>
          ) : <div className="adm-muted">مفيش طلبات للرقم ده.</div>
        ) : null}
      </div>

      <div className="adm-card">
        <h2>العملاء</h2>
        {err ? <div className="adm-err">{err}</div> : null}
        <div className="adm-toolbar">
          <input placeholder="ابحث بالاسم أو الرقم" value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="adm-muted">{rows.length} عميل</span>
        </div>
        {!data ? <div className="adm-muted">جارٍ التحميل...</div> : (
          <table className="adm-table">
            <thead><tr><th>الاسم</th><th>الموبايل</th><th>الطلبات</th><th>الحساب</th><th>الحالة</th><th /></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td>{c.name || '—'}</td>
                  <td dir="ltr"><a className="adm-link" href={'tel:' + c.phone}>{c.phone}</a></td>
                  <td dir="ltr">{c.orders_count}</td>
                  <td>{c.registered ? 'مسجّل' : 'زائر'}</td>
                  <td>{c.blocked ? <span className="adm-chip bad">محظور</span> : <span className="adm-chip ok">عادي</span>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {c.blocked
                      ? <button className="adm-btn ghost sm" onClick={() => unblock(c.phone)}>رفع الحظر</button>
                      : <button className="adm-btn ghost sm" onClick={() => block(c)}>حظر</button>}
                    {' '}
                    <button className="adm-btn ghost sm" onClick={() => del(c)}>حذف الحساب</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {((blocks.data && blocks.data.blocks) || []).length ? (
        <div className="adm-card">
          <h2>المحظورون</h2>
          <table className="adm-table">
            <thead><tr><th>الرقم</th><th>الاسم</th><th>السبب</th><th>التاريخ</th><th /></tr></thead>
            <tbody>
              {blocks.data.blocks.map((b: any) => (
                <tr key={b.id}>
                  <td dir="ltr">{b.phone || '—'}</td>
                  <td>{b.name || '—'}</td>
                  <td>{b.reason || '—'}</td>
                  <td dir="ltr">{ct(b.created_at)}</td>
                  <td><button className="adm-btn ghost sm" onClick={() => unblock(b.phone)}>رفع الحظر</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}
