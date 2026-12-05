// Pin -> governorate (bundled polygons) and the Leaflet map picker (loaded on demand). Ported 1:1 from src/lib/geo.js.
import { toast } from './lm';

let EGOV: any = null, loading: Promise<any> | null = null;
export function loadGovs(): Promise<any> { return EGOV ? Promise.resolve(EGOV) : (loading ||= fetch('/assets/data/eg-govs.json').then((r) => r.json()).then((d) => (EGOV = d)).catch(() => null)); }
export function govFromPin(pin: any): string {
  if (!pin || !EGOV) return '';
  const inside = (lng: number, lat: number, ring: number[][]) => {
    let ins = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) ins = !ins;
    }
    return ins;
  };
  for (const g of EGOV) for (const r of g.r) if (inside(pin.lng, pin.lat, r)) return g.n;
  return '';
}
function loadLeaflet(): Promise<void> {
  return new Promise((res, rej) => {
    if ((window as any).L) return res();
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(css);
    const js = document.createElement('script'); js.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; js.onload = () => res(); js.onerror = rej; document.head.appendChild(js);
  });
}
export function pickLocation(start: any): Promise<any> {
  // eslint-disable-next-line no-async-promise-executor
  return new Promise(async (resolve) => {
    try { await loadLeaflet(); } catch { toast('تعذّر فتح الخريطة. يرجى التأكد من الاتصال بالإنترنت'); return resolve(null); }
    const ov = document.createElement('div');
    ov.className = 'lm-ov';
    ov.innerHTML = `<div class="lm-box" role="dialog" aria-modal="true" aria-label="تحديد الموقع">
      <div class="lm-hd"><div><b>حدّدوا موقع التوصيل</b><span>حرّكوا الدبوس أو اضغطوا على الخريطة لتحديد موقعكم بدقة.</span></div><button type="button" class="lm-x" id="lmNo" aria-label="إغلاق">×</button></div>
      <div class="lm-map"><div id="lmMap"></div>
        <button type="button" class="lm-me" id="lmMe"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>موقعي الحالي</button></div>
      <div class="lm-ft"><button type="button" class="btn lm-ok" id="lmOk">تأكيد الموقع</button><button type="button" class="btn ghost lm-no" id="lmNo2">إلغاء</button></div></div>`;
    document.body.appendChild(ov);
    const L = (window as any).L;
    const st = start || { lat: 30.0444, lng: 31.2357 };
    const map = L.map('lmMap').setView([st.lat, st.lng], start ? 16 : 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(map);
    const mk = L.marker([st.lat, st.lng], { draggable: true }).addTo(map);
    map.on('click', (e: any) => mk.setLatLng(e.latlng));
    ov.querySelector('#lmMe')!.addEventListener('click', () => {
      if (!navigator.geolocation) return toast('المتصفح لا يدعم تحديد الموقع');
      navigator.geolocation.getCurrentPosition((pos) => { const ll = { lat: pos.coords.latitude, lng: pos.coords.longitude }; mk.setLatLng(ll); map.setView(ll, 17); }, () => toast('تعذّر تحديد موقعكم. حرّكوا الدبوس يدويًا'), { timeout: 10000 });
    });
    ov.querySelector('#lmOk')!.addEventListener('click', () => { const ll = mk.getLatLng(); ov.remove(); resolve({ lat: Math.round(ll.lat * 1e6) / 1e6, lng: Math.round(ll.lng * 1e6) / 1e6 }); });
    const close = () => { ov.remove(); resolve(null); };
    ov.querySelector('#lmNo')!.addEventListener('click', close); ov.querySelector('#lmNo2')!.addEventListener('click', close);
    ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  });
}
