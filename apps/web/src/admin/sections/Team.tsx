// Staff accounts and the activity log (who did what, when).
import { useState } from 'react';
import { adm, admJson, ct } from '../api';
import { askOk, askPrompt, toast, useApi } from '../ui';

const ROLE: Record<string, string> = { owner: 'مالك', products: 'منتجات', orders: 'طلبات', vendor: 'تاجر' };

export default function Team({ only }: { only?: 'staff' | 'activity' }) {
  const staff = useApi<any>('/api/admin/staff');
  const [page, setPage] = useState(1);
  const act = useApi<any>('/api/admin/activity?limit=50&page=' + page);
  const [form, setForm] = useState({ username: '', password: '', role: 'orders', display_name: '' });
  const [busy, setBusy] = useState(false);

  const add = async () => {
    if (form.username.trim().length < 3) { toast('اسم المستخدم قصير'); return; }
    if (form.password.length < 8) { toast('كلمة السر ٨ حروف على الأقل'); return; }
    setBusy(true);
    try {
      await admJson('/api/admin/staff', 'POST', form);
      toast('الموظف اتضاف — شارك بيانات الدخول معاه، وأول دخلة هيطلب منه كلمة سر جديدة');
      setForm({ username: '', password: '', role: 'orders', display_name: '' });
      staff.reload();
    } catch (e: any) {
      toast(e && e.status === 409 ? 'اسم المستخدم ده موجود' : 'مش قادرين نضيف الموظف');
    }
    setBusy(false);
  };

  const toggle = async (m: any) => {
    try { await admJson('/api/admin/staff', 'PATCH', { username: m.username, active: !Number(m.active) }); staff.reload(); }
    catch { toast('مش قادرين نحدّث الموظف'); }
  };

  const del = async (m: any) => {
    if (!(await askOk('حذف الموظف ' + m.username + ' نهائي؟'))) return;
    try { await adm('/api/admin/staff?username=' + encodeURIComponent(m.username), { method: 'DELETE' }); staff.reload(); }
    catch { toast('مش قادرين نحذف الموظف'); }
  };

  const comm = async (m: any) => {
    const v = await askPrompt(`عمولة باندا كيدز للتاجر ${m.username} (%) — سيبوها فاضية ترجع للافتراضي 15%`, { placeholder: String(m.commission_pct ?? '') });
    if (v === null) return;
    try { await admJson('/api/admin/staff', 'PATCH', { username: m.username, commission_pct: v }); toast('العمولة اتحدثت'); staff.reload(); }
    catch { toast('قيمة العمولة مش مقبولة'); }
  };

  const rows: any[] = staff.data ? staff.data.staff || [] : [];
  const acts: any[] = act.data ? act.data.rows || [] : [];
  const pages = act.data ? Math.max(1, Math.ceil(act.data.total / act.data.limit)) : 1;

  return (
    <>
      {only === 'activity' ? null : <div className="adm-card">
        <h2>موظف جديد</h2>
        <div className="adm-grid">
          <label className="adm-lbl">اسم المستخدم<input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} dir="ltr" autoComplete="off" /></label>
          <label className="adm-lbl">كلمة السر المؤقتة<input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" /></label>
          <label className="adm-lbl">الدور
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="orders">طلبات</option>
              <option value="products">منتجات</option>
              <option value="vendor">تاجر</option>
              <option value="owner">مالك</option>
            </select>
          </label>
          <label className="adm-lbl">الاسم الظاهر / اسم المحل<input value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} /></label>
        </div>
        <button className="adm-btn" disabled={busy} onClick={add} style={{ marginTop: 10 }}>إضافة</button>
      </div>}

      {only === 'activity' ? null : <div className="adm-card">
        <h2>الفريق</h2>
        {staff.err ? <div className="adm-err">{staff.err}</div> : null}
        {!staff.data ? <div className="adm-muted">جارٍ التحميل...</div> : !rows.length ? <div className="adm-muted">مفيش موظفين لسه.</div> : (
          <table className="adm-table">
            <thead><tr><th>المستخدم</th><th>الدور</th><th>الحالة</th><th /></tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.username}>
                  <td><b dir="ltr">{m.username}</b>{m.display_name ? <div className="adm-tag">{m.display_name}</div> : null}</td>
                  <td>
                    {ROLE[m.role] || m.role}
                    {m.role === 'vendor' ? (
                      <div className="adm-tag">عمولة باندا كيدز: {m.commission_pct != null ? m.commission_pct : 15}%{m.commission_pct == null ? ' (افتراضي)' : ''}{' '}
                        <a className="adm-link" href="#team" onClick={(e) => { e.preventDefault(); comm(m); }}>تعديل</a>
                      </div>
                    ) : null}
                  </td>
                  <td>
                    {Number(m.active) ? 'شغال' : 'موقوف'}
                    {m.must_change_password ? <div className="adm-tag warn">لسه مغيّرش كلمة السر المؤقتة</div> : null}
                    {m.totp_enabled ? <div className="adm-tag">التحقق بخطوتين مفعّل</div> : null}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="adm-btn ghost sm" onClick={() => toggle(m)}>{Number(m.active) ? 'إيقاف' : 'تشغيل'}</button>{' '}
                    <button className="adm-btn ghost sm" onClick={() => del(m)}>حذف</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>}

      <div className="adm-card">
        <h2>سجل النشاط</h2>
        {!act.data ? <div className="adm-muted">جارٍ التحميل...</div> : (
          <>
            <table className="adm-table">
              <thead><tr><th>الوقت</th><th>الموظف</th><th>النوع</th><th>التفاصيل</th></tr></thead>
              <tbody>
                {acts.map((a) => (
                  <tr key={a.id}>
                    <td dir="ltr" style={{ whiteSpace: 'nowrap' }}>{ct(a.ts)}</td>
                    <td dir="ltr">{a.actor}</td>
                    <td>{a.kind}</td>
                    <td>{a.summary}{a.target ? <span className="adm-tag"> — {a.target}</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pages > 1 ? (
              <div className="oc-pager">
                {page > 1 ? <button className="adm-btn ghost sm" onClick={() => setPage(page - 1)}>السابق</button> : null}
                <span className="adm-muted">صفحة {page} من {pages}</span>
                {page < pages ? <button className="adm-btn ghost sm" onClick={() => setPage(page + 1)}>التالي</button> : null}
              </div>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
