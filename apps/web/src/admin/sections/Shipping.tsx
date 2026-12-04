// Shipping: the fee and open/closed switch per governorate, delivery estimate, and the
// delivery zones that block or flag suspicious addresses at checkout.
import { useEffect, useState } from 'react';
import { adm, admJson } from '../api';
import { askOk, toast, useApi } from '../ui';

export default function Shipping() {
  const ship = useApi<any>('/api/admin/shipping');
  const settings = useApi<any>('/api/admin/settings');
  const zones = useApi<any>('/api/admin/zones');
  const [fees, setFees] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [days, setDays] = useState<{ min: string; max: string }>({ min: '0', max: '0' });
  const [busy, setBusy] = useState(false);
  const [zone, setZone] = useState<any>({ name: '', keywords: '', lat: '', lng: '', radius_km: '', action: 'block' });

  useEffect(() => {
    if (!ship.data) return;
    const f: Record<string, string> = {};
    const o: Record<string, boolean> = {};
    for (const r of ship.data.shipping || []) {
      f[r.governorate] = r.fee === null || r.fee === undefined ? '' : String(r.fee);
      o[r.governorate] = !!Number(r.active);
    }
    setFees(f); setOpen(o);
  }, [ship.data]);

  useEffect(() => {
    const s = (settings.data && settings.data.settings) || {};
    if (s.delivery_min_days !== undefined) setDays({ min: String(s.delivery_min_days), max: String(s.delivery_max_days ?? s.delivery_min_days) });
  }, [settings.data]);

  const govs = ((ship.data && ship.data.shipping) || []).map((r: any) => r.governorate);

  const save = async () => {
    setBusy(true);
    const f: Record<string, number> = {};
    for (const g of govs) if (String(fees[g] ?? '').trim() !== '') f[g] = Number(fees[g]) || 0;
    const a: Record<string, number> = {};
    for (const g of govs) a[g] = open[g] ? 1 : 0;
    let mn = parseInt(days.min, 10); if (!Number.isFinite(mn) || mn < 0) mn = 0; mn = Math.min(30, mn);
    let mx = parseInt(days.max, 10); if (!Number.isFinite(mx) || mx < mn) mx = mn; mx = Math.min(30, mx);
    try {
      await admJson('/api/admin/shipping', 'PUT', { fees: f, active: a });
      await admJson('/api/admin/settings', 'PUT', { delivery_min_days: String(mn), delivery_max_days: String(mx) });
      toast('إعدادات الشحن تم الحفظ');
      ship.reload();
    } catch { toast('مش قادرين نحفظ'); }
    setBusy(false);
  };

  const addZone = async () => {
    if (!zone.name.trim()) { toast('اكتبوا اسم المنطقة'); return; }
    try {
      await admJson('/api/admin/zones', 'POST', zone);
      toast('تمت إضافة المنطقة');
      setZone({ name: '', keywords: '', lat: '', lng: '', radius_km: '', action: 'block' });
      zones.reload();
    } catch (e: any) {
      const c = e && e.data && e.data.error;
      toast(c === 'need name and (center+radius or keywords)' ? 'محتاجين اسم + (مركز ونصف قطر) أو كلمات دالة' : 'مش قادرين نضيف المنطقة');
    }
  };

  const zoneToggle = async (z: any, patch: any) => {
    try { await admJson('/api/admin/zones', 'PATCH', { id: z.id, ...patch }); zones.reload(); }
    catch { toast('مش قادرين نحدّث المنطقة'); }
  };

  const zoneDel = async (z: any) => {
    if (!(await askOk(`حذف منطقة ${z.name}؟`))) return;
    try { await adm('/api/admin/zones?id=' + z.id, { method: 'DELETE' }); zones.reload(); }
    catch { toast('مش قادرين نحذف المنطقة'); }
  };

  return (
    <>
      <div className="adm-card">
        <h2>أسعار الشحن</h2>
        <div className="adm-toolbar">
          <label className="adm-lbl">أقل مدة توصيل (يوم)<input type="number" min={0} max={30} value={days.min} onChange={(e) => setDays({ ...days, min: e.target.value })} /></label>
          <label className="adm-lbl">أقصى مدة توصيل (يوم)<input type="number" min={0} max={30} value={days.max} onChange={(e) => setDays({ ...days, max: e.target.value })} /></label>
        </div>
        {ship.err ? <div className="adm-err">{ship.err}</div> : null}
        {!ship.data ? <div className="adm-muted">جارٍ التحميل...</div> : (
          <div className="adm-grid">
            {govs.map((g: string) => (
              <div key={g} className="adm-cell">
                <label className="adm-lbl">{g}
                  <input type="number" min={0} max={1000} placeholder="غير محدد" value={fees[g] ?? ''} onChange={(e) => setFees({ ...fees, [g]: e.target.value })} />
                </label>
                <label className="adm-ck"><input type="checkbox" checked={!!open[g]} onChange={(e) => setOpen({ ...open, [g]: e.target.checked })} /> التوصيل مفتوح</label>
              </div>
            ))}
          </div>
        )}
        <button className="adm-btn" disabled={busy} onClick={save} style={{ marginTop: 10 }}>حفظ أسعار الشحن</button>
      </div>

      <div className="adm-card">
        <h2>مناطق التوصيل</h2>
        <div className="adm-grid">
          <label className="adm-lbl">اسم المنطقة<input value={zone.name} onChange={(e) => setZone({ ...zone, name: e.target.value })} /></label>
          <label className="adm-lbl">كلمات دالة (تفصلها فاصلة)<input value={zone.keywords} onChange={(e) => setZone({ ...zone, keywords: e.target.value })} /></label>
          <label className="adm-lbl">خط العرض<input value={zone.lat} onChange={(e) => setZone({ ...zone, lat: e.target.value })} dir="ltr" /></label>
          <label className="adm-lbl">خط الطول<input value={zone.lng} onChange={(e) => setZone({ ...zone, lng: e.target.value })} dir="ltr" /></label>
          <label className="adm-lbl">نصف القطر (كم)<input value={zone.radius_km} onChange={(e) => setZone({ ...zone, radius_km: e.target.value })} dir="ltr" /></label>
          <label className="adm-lbl">الإجراء
            <select value={zone.action} onChange={(e) => setZone({ ...zone, action: e.target.value })}>
              <option value="block">منع الطلب</option>
              <option value="flag">تعليم للمراجعة</option>
            </select>
          </label>
        </div>
        <button className="adm-btn" onClick={addZone} style={{ marginTop: 10 }}>إضافة منطقة</button>
        {!zones.data ? null : (zones.data.zones || []).length ? (
          <table className="adm-table" style={{ marginTop: 10 }}>
            <thead><tr><th>المنطقة</th><th>النوع</th><th>الإجراء</th><th>الحالة</th><th /></tr></thead>
            <tbody>
              {(zones.data.zones || []).map((z: any) => (
                <tr key={z.id}>
                  <td>{z.name}{z.keywords ? <div className="adm-tag">{z.keywords}</div> : null}</td>
                  <td>{z.kind === 'circle' ? `دائرة ${z.radius_km} كم` : 'كلمات دالة'}</td>
                  <td>
                    <select value={z.action} onChange={(e) => zoneToggle(z, { action: e.target.value })}>
                      <option value="block">منع</option>
                      <option value="flag">تعليم</option>
                    </select>
                  </td>
                  <td>
                    <label className="adm-ck"><input type="checkbox" checked={!!Number(z.active)} onChange={(e) => zoneToggle(z, { active: e.target.checked })} /></label>
                  </td>
                  <td><button className="adm-btn ghost sm" onClick={() => zoneDel(z)}>حذف</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="adm-muted" style={{ marginTop: 8 }}>مفيش مناطق مضافة.</div>}
      </div>
    </>
  );
}
