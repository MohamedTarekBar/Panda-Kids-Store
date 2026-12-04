// Complaints and delete-account requests, plus the product reviews waiting for approval.
import { useState } from 'react';
import { adm, admJson, ct } from '../api';
import { askOk, askPrompt, toast, useApi } from '../ui';

const REQ: Record<string, string> = { open: 'مفتوح', review: 'قيد المراجعة', done: 'تم', rejected: 'مرفوض' };
const REV: Record<string, string> = { pending: 'بانتظار الاعتماد', approved: 'معتمد', rejected: 'مرفوض' };

export default function Feedback({ only }: { only?: 'requests' | 'reviews' }) {
  const [reqFilter, setReqFilter] = useState<'open' | 'all'>('open');
  const reqs = useApi<any>('/api/admin/requests' + (reqFilter === 'open' ? '?status=open' : ''));
  const revs = useApi<any>('/api/admin/reviews');
  const [reply, setReply] = useState<Record<string, string>>({});

  const setReq = async (r: any, status: string) => {
    const text = reply['r' + r.id] ?? r.staff_reply ?? '';
    try { await admJson('/api/admin/requests', 'PUT', { id: r.id, status, staff_reply: text }); toast('تم التحديث'); reqs.reload(); }
    catch { toast('مش قادرين نحدّث الطلب'); }
  };

  const delReq = async (r: any) => {
    if (!(await askOk('حذف الطلب ده نهائي؟'))) return;
    try { await adm('/api/admin/requests?id=' + r.id, { method: 'DELETE' }); reqs.reload(); }
    catch { toast('مش قادرين نحذف'); }
  };

  const setRev = async (v: any, status: string) => {
    const text = reply['v' + v.id] ?? v.staff_reply ?? '';
    try { await admJson('/api/admin/reviews', 'PUT', { id: v.id, status, staff_reply: text }); toast('تم التحديث'); revs.reload(); }
    catch { toast('مش قادرين نحدّث التقييم'); }
  };

  const delRev = async (v: any) => {
    if (!(await askOk('حذف التقييم ده نهائي؟'))) return;
    try { await adm('/api/admin/reviews?id=' + v.id, { method: 'DELETE' }); revs.reload(); }
    catch { toast('مش قادرين نحذف'); }
  };

  return (
    <>
      {only === 'reviews' ? null : <div className="adm-card">
        <div className="adm-row-between">
          <h2>شكاوى العملاء وطلبات حذف الحسابات</h2>
          <div className="adm-chips" style={{ margin: 0 }}>
            <button className={reqFilter === 'open' ? 'on' : ''} onClick={() => setReqFilter('open')}>المفتوحة</button>
            <button className={reqFilter === 'all' ? 'on' : ''} onClick={() => setReqFilter('all')}>الكل</button>
          </div>
        </div>
        {reqs.err ? <div className="adm-err">{reqs.err}</div> : null}
        {!reqs.data ? <div className="adm-muted">جارٍ التحميل...</div> : !(reqs.data.requests || []).length ? <div className="adm-muted">مفيش طلبات هنا.</div> : (
          reqs.data.requests.map((r: any) => (
            <div key={r.id} className="ocard" style={{ marginBottom: 10 }}>
              <div className="adm-row-between">
                <b>{r.kind === 'delete' ? 'طلب حذف حساب' : r.kind === 'complaint' ? 'شكوى' : r.kind || 'طلب'}{r.order_code ? ' — ' + r.order_code : ''}</b>
                <span className={'adm-chip ' + (r.status === 'open' ? 'warn' : r.status === 'done' ? 'ok' : 'info')}>{REQ[r.status] || r.status}</span>
              </div>
              <div className="adm-tag">{r.customer_name || '—'} · <span dir="ltr">{r.phone || '—'}</span> · {ct(r.created_at)}</div>
              {r.reason ? <div className="adm-tag">السبب: {r.reason}</div> : null}
              {r.details ? <div className="adm-tag">{r.details}</div> : null}
              <div className="oc-noterow">
                <input className="adm-in" placeholder="رد الموظف (يظهر للعميل)" value={reply['r' + r.id] ?? r.staff_reply ?? ''} onChange={(e) => setReply({ ...reply, ['r' + r.id]: e.target.value })} />
                <button className="adm-btn sm" onClick={() => setReq(r, 'done')}>حفظ وتم</button>
                <button className="adm-btn ghost sm" onClick={() => setReq(r, 'review')}>قيد المراجعة</button>
                <button className="adm-btn ghost sm" onClick={() => setReq(r, 'rejected')}>رفض</button>
                <button className="adm-btn ghost sm" onClick={() => delReq(r)}>حذف</button>
              </div>
            </div>
          ))
        )}
      </div>}

      {only === 'requests' ? null : <div className="adm-card">
        <h2>تقييمات المنتجات</h2>
        {revs.err ? <div className="adm-err">{revs.err}</div> : null}
        {!revs.data ? <div className="adm-muted">جارٍ التحميل...</div> : !(revs.data.reviews || []).length ? <div className="adm-muted">مفيش تقييمات بانتظار الاعتماد.</div> : (
          revs.data.reviews.map((v: any) => (
            <div key={v.id} className="ocard" style={{ marginBottom: 10 }}>
              <div className="adm-row-between">
                <b>{v.product_name || v.product_code || '—'} — {v.display_name || 'عميل'}</b>
                <span className="adm-chip">{'★'.repeat(Number(v.rating) || 0)}</span>
              </div>
              <div className="adm-tag">{ct(v.created_at)} · <span className={'adm-chip ' + (v.status === 'approved' ? 'ok' : v.status === 'rejected' ? 'bad' : 'warn')}>{REV[v.status] || v.status}</span></div>
              {v.body ? <div>{v.body}</div> : null}
              <div className="oc-noterow">
                <input className="adm-in" placeholder="رد المتجر (اختياري)" value={reply['v' + v.id] ?? v.staff_reply ?? ''} onChange={(e) => setReply({ ...reply, ['v' + v.id]: e.target.value })} />
                <button className="adm-btn sm" onClick={() => setRev(v, 'approved')}>اعتماد</button>
                <button className="adm-btn ghost sm" onClick={() => setRev(v, 'rejected')}>رفض</button>
                <button className="adm-btn ghost sm" onClick={() => delRev(v)}>حذف</button>
              </div>
            </div>
          ))
        )}
      </div>}
    </>
  );
}
