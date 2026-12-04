// Inventory: stock vs the demand still sitting in open orders, plus each product's movement log.
import { useState } from 'react';
import { adm, ct } from '../api';
import { toast, useApi } from '../ui';

const REASON: Record<string, string> = { delivered: 'اتسلّم الطلب', restock: 'إرجاع للمخزون', adjust: 'تعديل يدوي' };

export default function Inventory() {
  const { data, err } = useApi<any>('/api/admin/inventory');
  const [mv, setMv] = useState<{ name: string; loading: boolean; rows: any[] } | null>(null);

  const openMoves = async (id: number, name: string) => {
    setMv({ name, loading: true, rows: [] });
    try {
      const r = await adm('/api/admin/inventory?product_id=' + id);
      setMv({ name, loading: false, rows: r.movements || [] });
    } catch {
      setMv({ name, loading: false, rows: [] });
      toast('مش قادرين نحمل الحركة');
    }
  };

  const rows: any[] = data ? data.products || [] : [];
  const over = rows.filter((r) => r.stock != null && Number(r.pending) > Number(r.stock));

  return (
    <>
      {over.length ? (
        <div className="adm-card adm-warn">
          ⚠️ طلبات معلّقة أكتر من المخزون في: {over.map((r) => r.name).join('، ')} — راجع المخزون قبل ما توصّل.
        </div>
      ) : null}
      <div className="adm-card">
        <h2>المخزون</h2>
        {err ? <div className="adm-err">{err}</div> : null}
        {!data ? <div className="adm-muted">جارٍ التحميل...</div> : (
          <table className="adm-table">
            <thead><tr><th>المنتج</th><th>المخزون</th><th>معلّق في طلبات</th><th>المتاح فعليًا</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const avail = r.stock == null ? null : Number(r.stock) - Number(r.pending || 0);
                return (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td dir="ltr">{r.stock == null ? '—' : r.stock}</td>
                    <td dir="ltr">{Number(r.pending) || 0}</td>
                    <td dir="ltr" className={avail != null && avail < 0 ? 'adm-bad b' : ''}>{avail == null ? '—' : avail}</td>
                    <td><button className="adm-btn ghost sm" onClick={() => openMoves(r.id, r.name)}>حركة المخزون</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {mv ? (
        <div className="adm-card">
          <h2>حركة المخزون: {mv.name}</h2>
          {mv.loading ? <div className="adm-muted">جارٍ التحميل...</div> : mv.rows.length ? mv.rows.map((m, i) => (
            <div className="adm-tag" key={i} style={{ padding: '6px 0', borderTop: '1px solid var(--adm-line)' }}>
              <b className={m.delta < 0 ? 'adm-bad' : 'adm-ok'}>{m.delta > 0 ? '+' : ''}{m.delta}</b>
              {' — '}
              {m.reason === 'delivered' ? 'اتسلّم الطلب' : String(m.reason || '').startsWith('reverted_') ? 'الطلب اترجع من التسليم إلى ' + String(m.reason).slice(9) : REASON[m.reason] || m.reason}
              {m.note ? ' — ' + m.note : ''}{m.by ? ' — بواسطة ' + m.by : ''} — {ct(m.created_at)}
            </div>
          )) : <div className="adm-tag">لسه مفيش حركة مخزون للمنتج ده.</div>}
          <button className="adm-btn ghost sm" onClick={() => setMv(null)} style={{ marginTop: 8 }}>إغلاق</button>
        </div>
      ) : null}
    </>
  );
}
