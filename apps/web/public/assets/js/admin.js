const ST = { new: 'جديد', confirmed: 'تم التأكيد', shipped: 'تم الشحن', delivered: 'تم التوصيل', returned_shipment: 'مرتجع شحن (ماتسلّمش)', returned_customer: 'مرتجع عميل (بعد التسليم)', returned: 'مرتجع (قديم)', canceled: 'ملغي' };
const SUBS = { 'حريمي': ['عبايات', 'بيجامات', 'داخلي', 'لانجري'], 'أطفال': ['ولادي', 'بناتي'] };
const CT = (t) => { try { const x = String(t || ''); const d = new Date(x.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(x) ? '' : 'Z')); if (isNaN(d)) return x.slice(0, 16); const q = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).reduce((m, r) => (m[r.type] = r.value, m), {}); return `${q.year}-${q.month}-${q.day} ${q.hour}:${q.minute}`; } catch { return String(t || '').slice(0, 16); } };
function askOk(msg) {
  return new Promise((res) => {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px';
    const box = document.createElement('div');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    box.style.cssText = 'background:var(--card,#fff);color:var(--ink,#111);border-radius:14px;padding:18px;max-width:420px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,.3);direction:rtl';
    const t = document.createElement('div'); t.style.cssText = 'white-space:pre-wrap;line-height:1.7;margin-bottom:14px'; t.textContent = String(msg);
    const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;justify-content:flex-start';
    const ok = document.createElement('button'); ok.className = 'btn'; ok.textContent = 'تأكيد';
    const no = document.createElement('button'); no.className = 'btn'; no.style.opacity = '.75'; no.textContent = 'إلغاء';
    const done = (v) => { document.removeEventListener('keydown', kd, true); ov.remove(); res(v); };
    const kd = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(false); } };
    ok.onclick = () => done(true); no.onclick = () => done(false); ov.onclick = (e) => { if (e.target === ov) done(false); };
    document.addEventListener('keydown', kd, true);
    row.append(ok, no); box.append(t, row); ov.append(box); document.body.append(ov); no.focus();
  });
}
let token = LM.store.get('panda_admin_token', '');
let orderFilter = '', orderPage = 1, orderSearch = '';

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('loginBtn').addEventListener('click', login);
  document.getElementById('pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
  document.getElementById('logoutBtn').addEventListener('click', () => { LM.admCacheClear && LM.admCacheClear(); token = ''; LM.store.set('panda_admin_token', ''); location.reload(); });
  document.querySelectorAll('.adm-tabs button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.adm-tabs button').forEach((x) => x.classList.toggle('on', x === b));
    try { localStorage.setItem('adm_tab', b.dataset.tab); if (location.hash.slice(1) !== b.dataset.tab) history.replaceState(null, '', '#' + b.dataset.tab); } catch {}
    document.querySelectorAll('section[id^="tab-"]').forEach((el) => { el.style.display = 'tab-' + b.dataset.tab === el.id ? '' : 'none'; });
    if (b.dataset.tab === 'payments') loadPayRules();
    if (b.dataset.tab === 'approvals') loadApprovals();
    if (b.dataset.tab === 'customers') loadCustomers();
    if (b.dataset.tab === 'cats') loadCatsAdmin();
    if (b.dataset.tab === 'logo') loadLogoTab();
    if (b.dataset.tab === 'theme') loadThemeTab();
    if (b.dataset.tab === 'vorders') loadVOrders();
    if (b.dataset.tab === 'vsales') loadVSales();
    if (b.dataset.tab === 'vendors') loadVendors();
    if (b.dataset.tab === 'activity') loadActivity(1);
    if (b.dataset.tab === 'aff') loadAff();
    if (b.dataset.tab === 'zones') loadZones();
    if (b.dataset.tab === 'push') loadPush();
    if (b.dataset.tab === 'work') loadWork();
    if (b.dataset.tab === 'requests') loadRequests();
    setNavActive(b.dataset.tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));
  document.getElementById('csSearch').addEventListener('click', customerSearch);
  document.getElementById('csPhone').addEventListener('keydown', (e) => { if (e.key === 'Enter') customerSearch(); });
  document.getElementById('cpAdd').addEventListener('click', addCoupon);
  document.getElementById('anSave').addEventListener('click', saveAnnouncement);
  document.getElementById('pxSave').addEventListener('click', savePixels);
  const ctS = document.getElementById('ctSave'); if (ctS) ctS.addEventListener('click', saveContact);
  const xpS = document.getElementById('xpSave'); if (xpS) xpS.addEventListener('click', saveXpay);
  const ipS = document.getElementById('ipSave'); if (ipS) ipS.addEventListener('click', saveInstapay);
  document.getElementById('bnAdd').addEventListener('click', addBanner);
  document.getElementById('tgSave').addEventListener('click', saveTelegramToken);
  document.getElementById('tgDetect').addEventListener('click', detectTelegramChat);
  document.getElementById('tgTest').addEventListener('click', testTelegram);
  document.getElementById('shipSave').addEventListener('click', saveShipping);
  const exA = document.getElementById('exAdd'); if (exA) exA.addEventListener('click', addExpense);
  const exCA = document.getElementById('exCatAdd'); if (exCA) exCA.addEventListener('click', addExpenseCategory);
  const exAL = document.getElementById('exAllocLoad'); if (exAL) exAL.addEventListener('click', () => { loadAllocation(); loadCosts(); loadFinDash(); });
  const fcS = document.getElementById('fcSave'); if (fcS) fcS.addEventListener('click', saveForecast);
  const cmb = document.getElementById('closeMonthBtn'); if (cmb) cmb.addEventListener('click', closeMonth);
  document.getElementById('stAdd').addEventListener('click', addStaff);
  document.getElementById('bkPhotos').addEventListener('change', onBulkPhotos);
  document.getElementById('bkCsv').addEventListener('change', onBulkCsv);
  document.getElementById('bkSave').addEventListener('click', saveBulk);
  document.querySelectorAll('#orderFilter button').forEach((b) => b.addEventListener('click', () => {
    orderFilter = b.dataset.st; orderPage = 1;
    document.querySelectorAll('#orderFilter button').forEach((x) => x.classList.toggle('on', x === b));
    loadOrders();
  }));
  document.getElementById('pfCat').addEventListener('change', paintSubs);
  document.getElementById('pfReset').addEventListener('click', resetForm);
  const pS = document.getElementById('pSearch'); if (pS) pS.addEventListener('input', renderProducts);
  document.getElementById('pForm').addEventListener('submit', saveProduct);
  document.getElementById('pfAddVariant').addEventListener('click', () => { addVariantRow(); paintColorImgs(); });
  document.getElementById('pfSyncColors').addEventListener('click', () => paintColorImgs());
  document.getElementById('pfAddSg').addEventListener('click', () => addSgRow());
  document.getElementById('pfImgFile').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) { pendingImage = null; showImgPreview(''); return; }
    try {
      const dataUrl = await resizeImage(f);
      pendingImage = { data: dataUrl.split(',')[1], content_type: 'image/jpeg' };
      showImgPreview(dataUrl); LM.toast('الصورة جاهزة — هتترفع مع حفظ المنتج');
    } catch { LM.toast('الصورة دي مش متقروية — جرّب صورة تانية'); }
  });
  document.getElementById('pfCutoutFile').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) { pendingCutout = null; showCutoutPreview(''); return; }
    try {
      // no resize/re-encode here: re-encoding to JPEG would kill the transparent background
      if (f.size > 2100 * 1024) { LM.toast('الصورة أكبر من 2 ميجا — صغّرها الأول'); e.target.value = ''; return; }
      const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
      pendingCutout = { data: dataUrl.split(',')[1], content_type: f.type === 'image/webp' ? 'image/webp' : 'image/png' };
      showCutoutPreview(dataUrl); LM.toast('المقصوصة جاهزة — هتترفع مع حفظ المنتج');
    } catch { LM.toast('الصورة دي مش متقروية — جرّب صورة تانية'); }
  });
  paintSubs();
  document.getElementById('pwForceBtn').addEventListener('click', submitForcePw);
  if (token) { if (LM.store.get('panda_admin_mcp', '')) showForcePw(); else enter(); }
});

// owner-set temporary passwords: the vendor must choose a new one before the dashboard opens
function showForcePw() {
  document.getElementById('loginView').style.display = 'none';
  document.getElementById('dashView').style.display = 'none';
  document.getElementById('pwForce').style.display = '';
}
async function submitForcePw() {
  const oldPw = document.getElementById('pfOldPw').value;
  const newPw = document.getElementById('pfNewPw').value;
  const newPw2 = document.getElementById('pfNewPw2').value;
  const errEl = document.getElementById('pfNewErr');
  const bad = (msg) => { errEl.textContent = msg; errEl.closest('.field').classList.add('invalid'); };
  errEl.closest('.field').classList.remove('invalid');
  if (newPw.length < 8) return bad('كلمة السر الجديدة ٨ حروف على الأقل');
  if (newPw !== newPw2) return bad('التأكيد مش مطابق لكلمة السر الجديدة');
  if (newPw === oldPw) return bad('لازم كلمة سر مختلفة عن المؤقتة');
  try {
    await LM.api('/api/admin/password', { method: 'POST', headers: auth(), body: JSON.stringify({ old_password: oldPw, new_password: newPw }) });
    LM.store.set('panda_admin_mcp', '');
    document.getElementById('pwForce').style.display = 'none';
    LM.toast('كلمة السر الجديدة تم الحفظ ✅');
    enter();
  } catch (e) {
    if (e.status === 401) { if (e.data && e.data.error === 'wrong credentials') return bad('كلمة السر المؤقتة غلط'); return logout401(); }
    bad('مش قادرين نحفظ الآن — جرّب مجددًا');
  }
}

function auth() { return { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }; }

let role = LM.store.get('panda_admin_role', '');
let myName = LM.store.get('panda_admin_name', '');

async function login() {
  const pw = document.getElementById('pw').value;
  const un = document.getElementById('un').value.trim();
  if (!un) { document.getElementById('un').closest('.field').classList.add('invalid'); return; }
  try {
    const r = await LM.api('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: un, password: pw, code: (document.getElementById('totpCode') || {}).value || '' }) });
    if (r.totp_required) { document.getElementById('totpField').style.display = ''; document.getElementById('totpCode').focus(); return; }
    token = r.token; role = r.role || 'owner'; myName = r.name || '';
    LM.store.set('panda_admin_token', token); LM.store.set('panda_admin_role', role); LM.store.set('panda_admin_name', myName);
    LM.store.set('panda_admin_shop', r.display_name || '');
    LM.store.set('panda_admin_mcp', r.must_change_password ? '1' : '');
    if (r.must_change_password) return showForcePw();
    enter();
  } catch (e) {
    if (e.data && e.data.error === 'wrong_code') { document.getElementById('totpErr').textContent = 'الكود غلط أو منتهي'; document.getElementById('totpField').classList.add('invalid'); return; }
    document.getElementById('pw').closest('.field').classList.add('invalid');
    document.getElementById('pwErr').textContent = e.status === 401 ? 'بيانات الدخول غير صحيحة' : e.status === 429 ? 'محاولات كتير — استنى ١٥ دقيقة وجرب مجددًا' : 'خدمة الإدارة مش متاحة الآن';
  }
}

function applyRoleUI() {
  const roleAr = { owner: 'مالك', products: 'منتجات', orders: 'طلبات', vendor: 'تاجر' };
  const shop = LM.store.get('panda_admin_shop', '');
  const prof = document.getElementById('admProfile');
  if (prof) prof.innerHTML = myName ? `<div class="adm-ava">${escHtml((shop && role === 'vendor' ? shop : myName).trim().charAt(0))}</div><div><div class="nm">${escHtml(shop && role === 'vendor' ? shop : myName)}</div><div class="rl">${role === 'vendor' ? escHtml(myName) + ' — ' : ''}${roleAr[role] || role}</div></div><button class="btn ghost" style="min-height:var(--size-32);padding:0 var(--sp-10);font-size:var(--fs-xs)" onclick="document.getElementById('logoutBtn').click()">خروج</button>` : '';
  let firstShown = null;
  document.querySelectorAll('.adm-tabs button').forEach((b) => {
    const ok = (b.dataset.roles || '').split(' ').includes(role);
    b.style.display = ok ? '' : 'none';
    if (ok && !firstShown) firstShown = b;
  });
  // if the active tab is hidden for this role, switch to the first visible one
  const active = document.querySelector('.adm-tabs button.on');
  if (active && active.style.display === 'none' && firstShown) firstShown.click();
  // keep the section across a refresh: URL hash first, then the last one used
  try {
    const want = decodeURIComponent(location.hash.slice(1)) || localStorage.getItem('adm_tab') || '';
    const wb = want && document.querySelector(`.adm-tabs button[data-tab="${want}"]`);
    if (wb && wb.style.display !== 'none' && !wb.classList.contains('on')) wb.click();
  } catch {}
  // owner-only product fields (cost price, supplier)
  document.querySelectorAll('.pfOwnerOnly').forEach((el) => { el.style.display = role === 'owner' ? '' : 'none'; });
  // vendor view: own products only, rules always visible, no marketing flags or store stats
  const isV = role === 'vendor';
  document.getElementById('statGrid').style.display = isV ? 'none' : '';
  document.getElementById('vendorRules').style.display = isV ? '' : 'none';
  document.querySelectorAll('.pfNoVendor').forEach((el) => { el.style.display = isV ? 'none' : ''; });
  buildNav();
}

async function refreshStats() {
  if (role !== 'vendor') loadReqBadge();
  const s = await LM.api('/api/admin/stats', { headers: auth() });
  document.getElementById('statGrid').innerHTML = `
    <div class="glass stat"><b>${s.orders_new}</b><span>طلب جديد</span></div>
    <div class="glass stat"><b>${s.orders_total}</b><span>كل الطلبات</span></div>
    <div class="glass stat"><b>${Number(s.revenue).toLocaleString('en-EG')}</b><span>إجمالي المبيعات (ج.م)</span></div>
    <div class="glass stat"><b>${s.products}</b><span>منتج معروض</span></div>
    <div class="glass stat"><b>${s.views_today ?? 0}</b><span>زيارة اليوم</span></div>
    <div class="glass stat"><b>${s.views_total ?? 0}</b><span>كل الزيارات</span></div>
    <div class="glass stat"><b>${s.leads_open ?? 0}</b><span>سلة متروكة</span></div>
    <div class="glass stat"><b>${s.out_of_stock ?? 0}</b><span>منتج نفد</span></div>`;
  loadErrors();
  return s;
}

// error monitor card (owner only)
async function loadErrors() {
  if (LM.staff?.role !== 'owner') return;
  try {
    const { errors } = await LM.api('/api/admin/errors', { headers: auth() });
    if (!errors || !errors.length) return;
    document.getElementById('statGrid').innerHTML += `<div class="glass" style="grid-column:1/-1;padding:var(--sp-12) var(--sp-14);font-size:var(--fs-12p5)">
      <div style="display:flex;justify-content:space-between;align-items:center"><b>⚠️ أخطاء المتجر (${errors.length})</b><button class="btn btn-ghost" style="padding:var(--sp-4) var(--sp-10);font-size:var(--fs-11)" onclick="clearErrors()">مسح الكل</button></div>
      ${errors.slice(0, 8).map((e) => `<div style="margin-top:var(--sp-6);border-top:var(--size-1) solid var(--line);padding-top:var(--sp-6);color:var(--mute)"><b style="color:var(--bur)">${e.kind === 'client' ? 'متصفح' : 'سيرفر'}</b> ×${e.n} — ${escHtml(String(e.msg).slice(0, 120))} <span style="font-size:var(--fs-11)">(${e.last})</span></div>`).join('')}
    </div>`;
  } catch {}
}
async function clearErrors() {
  await LM.api('/api/admin/errors', { method: 'POST', headers: auth(), body: JSON.stringify({ clear: 1 }) });
  loadStats();
}

// new-order alert: poll stats, beep + toast + title badge when new orders grow
let lastNew = null;
function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination); o.frequency.value = 880;
    g.gain.setValueAtTime(0.15, ctx.currentTime);
    o.start(); o.stop(ctx.currentTime + 0.25);
    setTimeout(() => { const o2 = ctx.createOscillator(); o2.connect(g); o2.frequency.value = 1174; o2.start(); o2.stop(ctx.currentTime + 0.25); }, 280);
  } catch {}
}
let pendingNewOrders = 0;
function showNewOrderBanner(n) {
  let b = document.getElementById('newOrdBanner');
  if (!b) {
    b = document.createElement('button');
    b.id = 'newOrdBanner'; b.className = 'btn';
    b.style.cssText = 'position:fixed;top:var(--size-78);left:50%;transform:translateX(-50%);z-index:var(--z-60);box-shadow:var(--shadow-17);padding:0 var(--sp-18);min-height:var(--size-40)';
    b.addEventListener('click', () => {
      b.remove(); pendingNewOrders = 0;
      document.querySelector('.adm-tabs button[data-tab="orders"]').click();
      orderPage = 1; loadOrders(); refreshStats().catch(() => {});
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    document.body.appendChild(b);
  }
  b.textContent = `🔔 ${n} طلب جديد — اضغط للتحديث`;
}
/* Realtime: a streaming connection signals changes; data is re-read through the normal authenticated APIs. Free alternative to socket.io. */
const RT = { run: false, ok: false, o: 0, a: 0, delay: 1000, ctl: null };
const rtSleep = (ms) => new Promise((r) => setTimeout(r, ms));
function rtEvent(e) {
  RT.o = e.o || RT.o; RT.a = e.a || RT.a;
  if (e.t === 'hello' || e.t === 'bye') return;
  LM.admCacheClear();
  if (e.t === 'order') { pollNewOrders(); refreshStats().catch(() => {}); }
  else if (e.t === 'change') { const sec = document.querySelector('section[id^="tab-"]:not([style*="none"])'); if (sec && sec.id === 'tab-orders') pollNewOrders(); }
}
async function rtLoop() {
  if (RT.run) return; RT.run = true;
  while (token && !document.hidden) {
    try {
      RT.ctl = new AbortController();
      const r = await fetch('/api/admin/stream?o=' + RT.o + '&a=' + RT.a, { headers: auth(), signal: RT.ctl.signal, cache: 'no-store' });
      if (r.status === 401) { logout401(); break; }
      if (r.status === 403) break;
      if (!r.ok || !r.body) throw new Error('stream ' + r.status);
      RT.ok = true; RT.delay = 1000;
      const rd = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true }); let i;
        while ((i = buf.indexOf('\n\n')) >= 0) { const ch = buf.slice(0, i); buf = buf.slice(i + 2); const m = /^data: (.*)$/m.exec(ch); if (m) { try { rtEvent(JSON.parse(m[1])); } catch (e) {} } }
      }
      RT.ok = false; await rtSleep(200);
    } catch (e) {
      RT.ok = false; if (e && e.name === 'AbortError') { await rtSleep(200); continue; }
      await rtSleep(RT.delay); RT.delay = Math.min(RT.delay * 2, 30000);
    }
  }
  RT.run = false; RT.ok = false;
}
function startRealtime() {
  if (RT.started) { rtLoop(); return; } RT.started = true; rtLoop();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { try { RT.ctl && RT.ctl.abort(); } catch (e) {} }
    else { LM.admCacheClear(); setTimeout(() => { rtLoop(); pollNewOrders(); }, 150); }
  });
}
async function pollNewOrders() {
  if (document.hidden) return; // no background work while the tab is not visible
  try {
    const s = await LM.api('/api/admin/stats', { headers: auth(), fresh: 1 });
    if (lastNew !== null && s.orders_new > lastNew) {
      beep();
      // never reload lists or move the page under the user: show a small banner instead
      pendingNewOrders += s.orders_new - lastNew;
      showNewOrderBanner(pendingNewOrders);
    }
    lastNew = s.orders_new;
    NAV_BADGES.orders = s.orders_new || 0; updateNavBadges(); loadReqBadge();
  } catch (e) { if (e.status === 401) return logout401(); }
}

async function enter() {
  document.getElementById('loginView').style.display = 'none';
  document.getElementById('dashView').style.display = '';
  document.getElementById('logoutBtn').style.display = '';
  const bb = document.getElementById('admBottom'); if (bb) bb.style.display = '';
  applyRoleUI();
  addExportButtons();
  loadCatsIntoForm();
  if (role === 'vendor') {
    loadVOrders(); loadProducts();
    pollVendorOrders(); setInterval(pollVendorOrders, 45000);
    return; // no store-wide stats, owner orders polling, or owner data for vendors
  }
  try { await refreshStats(); } catch (e) { if (e.status === 401) return logout401(); }
  if (role === 'owner' || role === 'orders') {
    loadOrders(); loadLeads();
    const flt = document.getElementById('orderFilter');
    if (flt && !document.getElementById('orderSearch')) {
      const inp = document.createElement('input');
      inp.id = 'orderSearch'; inp.placeholder = 'دوّر برقم الطلب / الموبايل / الاسم'; inp.className = 'input';
      inp.style.cssText = 'max-width:var(--size-260);padding:var(--sp-8) var(--sp-12);font-size:var(--fs-13)';
      let t; inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { orderSearch = inp.value.trim(); orderPage = 1; loadOrders(); }, 350); });
      flt.parentElement.insertBefore(inp, flt.nextSibling);
    }
    if (flt && !document.getElementById('exportBtn')) {
      const a = document.createElement('button');
      a.id = 'exportBtn'; a.textContent = 'تصدير الطلبات (Excel/CSV)'; a.className = 'btn ghost'; a.style.marginInlineStart = 'auto';
      a.addEventListener('click', exportOrders);
      flt.parentElement.insertBefore(a, flt.nextSibling);
    }
    if (role === 'owner' && flt && !document.getElementById('backupBtn')) {
      const b = document.createElement('button');
      b.id = 'backupBtn'; b.textContent = 'نسخة احتياطية كاملة'; b.className = 'btn ghost';
      b.addEventListener('click', async () => {
        try {
          const r = await fetch('/api/admin/backup', { headers: auth() });
          if (r.status === 401) return logout401();
          const blob = await r.blob();
          const a2 = document.createElement('a');
          a2.href = URL.createObjectURL(blob); a2.download = `panda-backup-${new Date().toISOString().slice(0, 10)}.json`; a2.click();
          URL.revokeObjectURL(a2.href);
          LM.toast('النسخة الاحتياطية اتنزّلت');
        } catch { LM.toast('مش قادرين نعمل نسخة'); }
      });
      flt.parentElement.insertBefore(b, document.getElementById('exportBtn')?.nextSibling || flt.nextSibling);
    }
  }
  if (role === 'owner' || role === 'products') { loadProducts(); loadInventory(); }
  else if (role === 'orders') loadInventory();
  if (role === 'owner') { loadCoupons(); loadShipping(); loadStaff(); loadAnnouncement(); loadTelegramStatus(); loadBanners(); loadExpenses(); loadCosts(); loadFinDash(); loadApprovals(); }
  pollNewOrders(); setInterval(pollNewOrders, 45000); startRealtime();
}
function admBeacon(m) { try { navigator.sendBeacon('/api/err', new Blob([JSON.stringify({ msg: m, url: '/admin' })], { type: 'application/json' })); } catch (e) {} }
window.addEventListener('error', (e) => { if (e.message) admBeacon('admin js: ' + e.message + ' @' + (e.lineno || 0)); });
window.addEventListener('unhandledrejection', (e) => admBeacon('admin rejection: ' + String(e.reason).slice(0, 200)));
const _api0 = LM.api;
/* Admin data cache: memory only, per session. Fresh <30s: served with no request. Older: served instantly and refreshed in the
   background (stale-while-revalidate). Any admin write clears everything, so the user never sees stale data after own edits. */
const ADM_CACHE = new Map(); const ADM_FRESH = 30000, ADM_MAX = 1800000;
const ADM_SKIP = /\/api\/admin\/(login|totp|password|backup|upload|errors|theme|stats)/;
const ADM_RELOAD = [[/\/api\/admin\/orders\?status/, () => document.getElementById('tab-orders') && typeof loadOrders === 'function' && loadOrders({ soft: true })], [/\/api\/admin\/products$/, () => loadProducts()]];
LM.admCacheClear = () => ADM_CACHE.clear();
LM.admCacheStats = { hit: 0, miss: 0, stale: 0 };
function admBg(path, opts, key, old) {
  _api0(path, opts).then((d) => {
    const j = JSON.stringify(d); const changed = !old || old.j !== j;
    ADM_CACHE.set(key, { t: Date.now(), j });
    if (changed) for (const [re, fn] of ADM_RELOAD) if (re.test(path)) { const sec = document.querySelector('section[id^="tab-"]:not([style*="none"])'); if (sec && ((re.source.includes('orders') && sec.id === 'tab-orders') || (re.source.includes('products') && sec.id === 'tab-products'))) try { fn(); } catch (e) {} }
  }).catch(() => {});
}
const _api1 = async function (path, opts) {
  const p = String(path); const m = ((opts && opts.method) || 'GET').toUpperCase();
  if (p.indexOf('/api/admin/') !== 0) return _api0(path, opts);
  if (m !== 'GET') { ADM_CACHE.clear(); const r = await _api0(path, opts); ADM_CACHE.clear(); return r; }
  if (ADM_SKIP.test(p) || (opts && opts.fresh)) return _api0(path, opts);
  const key = (token || '') .slice(-8) + '|' + p; const c = ADM_CACHE.get(key); const now = Date.now();
  if (c && now - c.t < ADM_MAX) {
    if (now - c.t >= ADM_FRESH) { LM.admCacheStats.stale++; c.t = now - ADM_FRESH + 5000; admBg(path, opts, key, c); } else LM.admCacheStats.hit++;
    return JSON.parse(c.j);
  }
  LM.admCacheStats.miss++;
  const d = await _api0(path, opts); ADM_CACHE.set(key, { t: Date.now(), j: JSON.stringify(d) }); return d;
};
LM.api = async function (path, opts) { try { return await _api1(path, opts); } catch (e) { if (e && e.status === 401 && String(path).indexOf('/api/admin/login') < 0) { LM._last401 = String(path); } throw e; } };
function logout401() {
  ADM_CACHE.clear();
  const where = LM._last401 || ''; token = ''; role = ''; myName = '';
  LM.store.set('panda_admin_token', ''); LM.store.set('panda_admin_role', ''); LM.store.set('panda_admin_name', ''); LM.store.set('panda_admin_mcp', '');
  document.getElementById('dashView').style.display = 'none'; document.getElementById('loginView').style.display = '';
  const lo = document.getElementById('logoutBtn'); if (lo) lo.style.display = 'none';
  const bb = document.getElementById('admBottom'); if (bb) bb.style.display = 'none';
  const pe = document.getElementById('pwErr'); const f = pe && pe.closest('.field');
  if (pe) { pe.textContent = 'الجلسة انتهت أو مرفوضة (' + where + ') — سجّل دخول مجددًا'; f.classList.add('invalid'); }
  admBeacon('admin 401 at ' + where);
}

function orderWa(o) {
  const itemsTxt = (o.items || []).map((i) => `${i.name}${i.code ? ' (' + i.code + ')' : ''}${i.color ? ' لون ' + i.color : ''}${i.size ? ' مقاس ' + i.size : ''} ×${i.qty}`).join('، ');
  const prepaid = !!o.payment_method && o.payment_method !== 'cod';
  const paidNow = o.payment_status === 'paid';
  const link = o.track_url ? ` رابط تتبع الطلب: ${o.track_url}` : '';
  const hello = `السلام عليكم ${o.customer_name}، معكم Panda Kids.`;
  const msgs = {
    new: prepaid
      ? (paidNow ? `${hello} تم استلام طلبكم ${o.code} والدفع الإلكتروني: ${itemsTxt}. الإجمالي ${o.total} ج.م. سنبدأ التجهيز ونوافيكم بالتفاصيل.${link}`
        : `${hello} تم تسجيل طلبكم ${o.code}: ${itemsTxt}. الإجمالي ${o.total} ج.م، والدفع إلكتروني ولم يكتمل بعد. لن نجهّز الطلب قبل إتمام الدفع، ويمكنكم إكماله أو متابعة الطلب من الرابط.${link}`)
      : `${hello} تم تسجيل طلبكم ${o.code}: ${itemsTxt}. الإجمالي ${o.total} ج.م شاملًا الشحن، والدفع عند الاستلام. هل تؤكدون الطلب؟${link}`,
    confirmed: `${hello} تم تأكيد طلبكم ${o.code} وجارٍ تجهيزه، وسيصلكم قريبًا بإذن الله.${link}`,
    shipped: prepaid ? `${hello} طلبكم ${o.code} في الطريق إليكم الآن. الطلب مدفوع مسبقًا ولا يلزم دفع أي مبلغ عند الاستلام. يرجى إبقاء الهاتف متاحًا للمندوب.${link}`
      : `${hello} طلبكم ${o.code} في الطريق إليكم الآن. يرجى إبقاء الهاتف متاحًا للمندوب، والدفع عند الاستلام.${link}`,
    delivered: `${hello} نشكركم على ثقتكم. نأمل أن ينال طلبكم ${o.code} إعجابكم، وإذا كانت لديكم أي ملاحظة أو رغبتم في الاستبدال فنحن في خدمتكم.`,
    returned_shipment: `${hello} عادت شحنة طلبكم ${o.code} إلينا ولم يتم تسليمها. إذا رغبتم في إعادة الشحن أو تعديل العنوان، يرجى إبلاغنا.`,
    returned_customer: `${hello} استلمنا مرتجع طلبكم ${o.code}. سنراجع القطع ونوافيكم بخصوص الاسترداد.`,
    canceled: `${hello} تم إلغاء طلبكم ${o.code}. إذا تم ذلك بالخطأ أو رغبتم في إعادة الطلب، فنحن في خدمتكم.`,
  };
  return `https://wa.me/${String(o.phone).replace(/[\s-]/g, '').replace(/^0/, '20')}?text=${encodeURIComponent(msgs[o.status] || msgs.new)}`;
}

function retBadge(o) {
  if (!o.return_type) return '';
  const cust = o.return_type === 'customer';
  return `<div class="tag" style="margin-top:var(--sp-6);color:var(--color-xb3541e);font-weight:var(--fw-bold)">↩︎ ${cust ? 'مرتجع عميل' : 'مرتجع شحن'}${o.returned_at ? ' — ' + String(o.returned_at).slice(0, 10) : ''}</div>`
    + `<div class="tag">السبب: ${escHtml(o.return_reason || '—')}</div>`
    + (o.refund_amount != null ? `<div class="tag">الاسترداد/التسوية: ${LM.money(o.refund_amount)}${o.refund_note ? ' — ' + escHtml(o.refund_note) : ''}</div>` : '');
}

function openReturnModal(o, status) {
  const cust = status === 'returned_customer';
  const days = o.delivered_at ? Math.floor((Date.now() - new Date(String(o.delivered_at).replace(' ', 'T') + 'Z').getTime()) / 86400000) : null;
  const expired = cust && days !== null && days > 14;
  const bad = (cust && o.status !== 'delivered') || (!cust && o.status === 'delivered');
  const itemsVal = (o.items || []).reduce((t, i) => t + (i.qty || 0) * (i.price || 0), 0);
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;z-index:var(--z-300);background:var(--color-rgba-0-0-0-p5);display:flex;align-items:flex-end;justify-content:center;padding:var(--sp-12)';
  const reasons = cust ? ['مقاس مش مناسب', 'المنتج مش زي الصورة', 'عيب في المنتج', 'غيّرت رأيها', 'أخرى'] : ['العميل مردتش', 'رفضت الاستلام', 'العنوان غلط / مش موجودة', 'الشحنة اتأخرت ورجعت', 'أخرى'];
  ov.innerHTML = `<div class="glass" style="width:100%;max-width:var(--size-520);max-height:92vh;overflow:auto;padding:var(--sp-18);border-radius:var(--r-22);background:var(--card)">
    <h3 style="margin:0 0 var(--sp-4)">${cust ? 'مرتجع عميل (بعد التسليم)' : 'مرتجع شحن (الشحنة رجعت ومتسلّمتش)'}</h3>
    <div class="tag" style="margin-bottom:var(--sp-10)">الطلب ${escHtml(o.code)} — ${escHtml(o.customer_name)}</div>
    ${bad ? `<div class="tag" style="color:var(--color-xb3261e);font-weight:var(--fw-bold);margin-bottom:var(--sp-8)">${cust ? 'الطلب لازم يكون «تم التوصيل» الأول.' : 'الطلب اتسلّم فعلًا — استخدم «مرتجع عميل».'}</div>` : ''}
    ${cust ? `<div class="tag" style="margin-bottom:var(--sp-8);font-weight:var(--fw-bold);color:${expired ? 'var(--color-danger-deep)' : 'var(--color-success)'}">${days === null ? 'تاريخ التسليم مش متسجل' : `اتسلّم من ${days} يوم — ${expired ? 'عدّت مهلة الـ14 يوم' : 'جوه مهلة الـ14 يوم ✅'}`}</div>
    ${expired && role === 'owner' ? '<label style="display:flex;gap:var(--sp-6);align-items:center;font-size:var(--fs-13);margin-bottom:var(--sp-8)"><input type="checkbox" id="rtOv"> تجاوز المهلة (استثناء بقرار مني)</label>' : ''}` : ''}
    <div class="field"><label>السبب</label><select id="rtReasonSel">${reasons.map((r) => `<option>${r}</option>`).join('')}</select><input id="rtReason" type="text" placeholder="تفاصيل إضافية (اختياري)" style="margin-top:var(--sp-6)"></div>
    ${cust ? `<div class="field"><label>رجّع للمخزون (اختار لكل قطعة)</label>${(o.items || []).map((i) => `<label style="display:flex;gap:var(--sp-8);align-items:center;font-size:var(--fs-13p5);padding:var(--sp-4) 0"><input type="checkbox" class="rtLine" value="${i.line_id}" checked> ${escHtml(i.name)}${i.color ? ' ' + escHtml(i.color) : ''}${i.size ? ' (' + escHtml(i.size) + ')' : ''} ×${i.qty}</label>`).join('')}<div class="tag">القطع غير المعلّمة (تالفة مثلًا) مش هترجع للمخزون.</div></div>` : '<div class="tag" style="margin-bottom:var(--sp-8)">المخزون مش بيتأثر: القطع ماتخصمتش لأن الطلب ماتسلّمش.</div>'}
    <div class="field"><label>${cust ? 'مبلغ الاسترداد للعميل (ج.م)' : 'مبلغ للتسوية (ج.م) — الدفع عند الاستلام: 0'}</label><input id="rtRefund" type="number" min="0" value="${cust ? itemsVal : (o.payment_method === 'instapay' && o.payment_status === 'paid' ? o.total : 0)}"></div>
    <div class="field"><label>ملاحظة الاسترداد / تسوية الدفع عند الاستلام</label><input id="rtNote" type="text" placeholder="${cust ? 'مثال: رجّعنا الفلوس كاش / إنستاباي' : 'مثال: ماحصلش تحصيل، مفيش حاجة تتسوّى'}"></div>
    <div id="rtErr" class="tag" style="color:var(--color-xb3261e);min-height:var(--size-18)"></div>
    <div style="display:flex;gap:var(--sp-8)"><button class="btn full" id="rtOk" ${bad ? 'disabled' : ''}>تأكيد المرتجع</button><button class="btn ghost" id="rtNo">إلغاء</button></div></div>`;
  document.body.appendChild(ov);
  const close = () => { ov.remove(); };
  ov.querySelector('#rtNo').onclick = close;
  ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  ov.querySelector('#rtOk').onclick = async () => {
    const sel = ov.querySelector('#rtReasonSel').value, extra = ov.querySelector('#rtReason').value.trim();
    const body = { id: o.id, status, return_reason: extra ? sel + ' — ' + extra : sel, refund_amount: Number(ov.querySelector('#rtRefund').value) || 0, refund_note: ov.querySelector('#rtNote').value.trim() };
    if (cust) { body.restock_lines = [...ov.querySelectorAll('.rtLine:checked')].map((x) => Number(x.value)); const ovc = ov.querySelector('#rtOv'); if (ovc && ovc.checked) body.override_window = true; }
    const btn = ov.querySelector('#rtOk'); btn.disabled = true;
    try { await LM.api('/api/admin/orders', { method: 'PATCH', headers: auth(), body: JSON.stringify(body) }); ov.remove(); LM.toast('تم تسجيل المرتجع ✅'); refreshCard(o.id); }
    catch (e) {
      if (e.status === 401) return logout401();
      const er = e.data && e.data.error; btn.disabled = false;
      ov.querySelector('#rtErr').textContent = er === 'return_window_expired' ? `عدّت مهلة الـ14 يوم (${e.data.days} يوم)` : er === 'not_delivered' ? 'الطلب لازم يكون تم التوصيل' : er === 'already_delivered' ? 'الطلب اتسلّم — استخدم مرتجع عميل' : er === 'order_final' ? 'الطلب مرتجع/ملغي قبل هكذا' : er === 'reason_required' ? 'اكتبوا السبب' : 'مش قادرين نسجّل المرتجع';
    }
  };
}

const FINAL_ST = ['delivered', 'canceled', 'returned', 'returned_shipment', 'returned_customer'];
let ORD = {};
const ST_TONE = { new: 'warn', confirmed: 'info', shipped: 'info', delivered: 'ok', canceled: 'bad', returned: 'bad', returned_shipment: 'bad', returned_customer: 'bad' };
function ordShip(o) {
  const fin = FINAL_ST.includes(o.status);
  if (o.shipping_pending && !fin) return 'شحن: غير محدد بعد';
  if (o.shipping_unset || (o.shipping_pending && fin)) return 'الشحن: غير مسجّل';
  return 'شحن: ' + LM.money(o.shipping_fee);
}
function ordEvLine(e) {
  const t = e.kind === 'status' ? 'الحالة ← ' + (STL[e.value] || e.value) : e.kind === 'contact' ? 'تواصل: ' + escHtml(e.value) : e.kind === 'tracking' ? 'بوليصة: ' + escHtml(e.value || '—') : e.kind === 'payment' ? 'الدفع ← ' + escHtml(e.value) : e.kind === 'return' ? 'مرتجع' : 'ملاحظة: ' + escHtml(String(e.value).slice(0, 90));
  return `<div class="oc-ev">${t}<span>${escHtml(e.by || '')} · ${CT(e.created_at).slice(5)}</span></div>`;
}
const NEXT_ST = { new: ['confirmed', 'تأكيد الطلب'], confirmed: ['shipped', 'تم الشحن'], shipped: ['delivered', 'تم التوصيل'] };
function ago(ts) {
  const t = new Date(String(ts).replace(' ', 'T') + (String(ts).includes('Z') ? '' : 'Z')).getTime(); if (!t) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'الآن'; if (m < 60) return 'من ' + m + ' دقيقة'; if (m < 1440) return 'من ' + Math.round(m / 60) + ' ساعة'; return 'من ' + Math.round(m / 1440) + ' يوم';
}
function cancelBox(o) {
  if (o.status !== 'canceled' || !o.cancel_by_type) return '';
  const who = o.cancel_by_type === 'customer' ? 'العميل' : o.cancel_by_type === 'system' ? 'النظام (انتهت مهلة الدفع)' : 'الموظف ' + escHtml(o.cancel_by || '');
  return `<div class="oc-alert" style="background:#fdecea;border-color:#f5c2c0"><b style="color:#b3261e">تم إلغاء الطلب بواسطة ${who}</b><span class="tag">${o.cancel_at ? CT(o.cancel_at) : ''}${o.cancel_reason ? ' · السبب: ' + escHtml(o.cancel_reason) : ''}</span></div>`;
}
function orderCardHtml(o) {
  const fin = FINAL_ST.includes(o.status), pend = !!o.shipping_pending && !fin;
  const nx0 = NEXT_ST[o.status]; const unpaidOnline = !!o.payment_method && o.payment_method !== 'cod' && o.payment_status !== 'paid' && nx0 && nx0[0] !== undefined && !fin;
  const nx = unpaidOnline ? null : nx0;
  const thumbs = (o.items || []);
  const items = thumbs.map((i) => `<div class="oc-it">${i.image_url ? `<img src="${escAttr(i.image_url)}" alt="" loading="lazy">` : '<div class="oc-ph"></div>'}<div class="oc-itd"><b>${escHtml(i.name)}</b><div class="tag">${i.code ? escHtml(i.code) : ''}${i.color ? ' · ' + escHtml(i.color) : ''}${i.size ? ' · ' + escHtml(i.size) : ''} · ×${i.qty} · ${i.price > 0 ? LM.money(i.price * i.qty) : '<b style="color:var(--color-xb3261e)">السعر عند الطلب</b>'}</div>${fin ? '' : `<div class="oc-lp" style="display:flex;gap:6px;align-items:center;margin-top:4px"><input type="number" min="1" step="any" inputmode="decimal" placeholder="سعر الوحدة (ج.م)" value="${i.price > 0 ? i.price : ''}" data-lp="${i.line_id}" style="width:130px;min-height:32px"><button class="btn ghost oc-sm" data-lpok="${o.id}" data-line="${i.line_id}">حفظ السعر</button></div>`}${i.vendor_name ? `<div class="tag" style="color:var(--bur)">🏪 ${escHtml(i.vendor_name)}</div>` : ''}</div></div>`).join('');
  const subs = (o.suborders || []).length ? '<div class="oc-subs">' + o.suborders.map((vs) => `<div class="oc-subrow"><span class="vsub-chip ${vs.status}">🏪 ${escHtml(vs.vendor_name)} — ${SUBST[vs.status] || vs.status}</span>${vs.status === 'ready' ? `<button class="btn ghost oc-sm" data-subpick="${vs.id}" data-vname="${escAttr(vs.vendor_name)}">اتسلّم للمندوب</button>` : ''}${vs.status === 'oos_flagged' && vs.oos_note ? `<span class="tag" style="color:var(--color-xb3261e)">${escHtml(vs.oos_note)}</span>` : ''}</div>`).join('') + '</div>' : '';
  const xs = o.payment_status === 'pending_fawry' && o.pay_expires_at && Date.parse(o.pay_expires_at) < Date.now() ? 'expired' : o.payment_status;
  const pay = o.payment_method === 'xpay' ? (xs === 'paid' ? '<span class="oc-chip ok">💳 كارت — مدفوع ✅</span>'
      : xs === 'pending_fawry' ? `<span class="oc-chip warn">⏳ فوري — بانتظار الدفع · مرجع ${escHtml(o.pay_ref || '')}${o.pay_expires_at ? ' · حتى ' + escHtml(new Date(o.pay_expires_at).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : ''}</span>`
      : xs === 'expired' ? `<span class="oc-chip bad">⌛ الدفع انتهت مهلته${o.pay_ref ? ' · مرجع ' + escHtml(o.pay_ref) : ''}</span>`
      : xs === 'failed' ? '<span class="oc-chip bad">❌ فشل الدفع بالكارت</span>'
      : '<span class="oc-chip warn">💳 كارت — بانتظار الدفع</span>')
    : o.payment_method === 'instapay' ? (o.payment_status === 'paid' ? '<span class="oc-chip ok">🏦 إنستاباي — مدفوع ✅</span>' : `<span class="oc-chip warn">🏦 إنستاباي — بانتظار الدفع</span><button class="btn ghost oc-sm" data-pay="${o.id}" data-code="${escAttr(o.code)}">تأكيد استلام الدفع</button>`)
    : `<span class="oc-chip">${o.status === 'delivered' ? 'الدفع عند الاستلام — تم التحصيل' : 'الدفع عند الاستلام'}</span>`;
  const hist = (o.history || []).length ? o.history.map(ordEvLine).join('') : '<div class="tag">لا يوجد سجل بعد.</div>';
  const menu = `<details class="oc-menu"><summary class="btn ghost" aria-label="المزيد">⋯</summary><div class="oc-menu-b">
      ${o.status === 'shipped' ? `<button data-act="returned_shipment" data-id="${o.id}">مرتجع شحن (ماتسلّمش)</button>` : ''}${o.status === 'delivered' ? `<button data-act="returned_customer" data-id="${o.id}">مرتجع عميل</button>` : ''}
      ${unpaidOnline ? `<button data-next="${nx0[0]}" data-id="${o.id}">${nx0[1]} استثنائيًا دون دفع (يُسجَّل السبب)</button>` : ''}
      ${!fin ? `<button data-act="canceled" data-id="${o.id}" class="oc-danger">إلغاء الطلب</button>` : ''}
      ${o.status === 'canceled' && (!o.payment_method || o.payment_method === 'cod') ? `<button data-reopen="new" data-id="${o.id}">إعادة فتح الطلب (جديد)</button><button data-reopen="confirmed" data-id="${o.id}">إعادة فتح الطلب (تم التأكيد)</button>` : ''}
      <button data-det="${o.id}" data-phone="${escAttr(o.phone)}" data-code="${escAttr(o.code)}" data-name="${escAttr(o.customer_name)}">السجل والملاحظات والطباعة</button></div></details>`;
  return `<article class="ocard" data-oc="${o.id}">
    <header class="oc-h"><div><b class="oc-code">#${escHtml(o.code)}</b><div class="tag">${ago(o.created_at)} · ${CT(o.created_at)}</div></div>
      <div class="oc-hr">${o.open_reqs ? '<span class="oc-pill oc-bad">شكوى مفتوحة</span>' : ''}<span class="oc-pill oc-${ST_TONE[o.status] || 'info'}">${ST[o.status] || o.status}</span><b class="oc-tot">${LM.money(o.total)}</b></div></header>
    ${retBadge(o)}
    ${cancelBox(o)}
    ${(!fin && thumbs.some((i) => !(i.price > 0))) ? '<div class="oc-alert"><b>فيه منتج سعره عند الطلب</b><span class="tag">حدّد سعر الوحدة تحت المنتج وبعدين احفظه. الإجمالي وبوليصة الشحن هيتحدّثوا تلقائيًا.</span></div>' : ''}
    ${pend ? `<div class="oc-alert"><b>الشحن قيد التأكيد</b><span class="tag">حدّد رسوم الشحن المتفق عليها لتفعيل الخطوة التالية.</span><div class="oc-fee"><input type="number" min="0" max="1000" inputmode="numeric" placeholder="رسوم الشحن (ج.م)" data-fee="${o.id}"><button class="btn" data-feeok="${o.id}">اعتماد</button></div></div>` : ''}
    <section class="oc-cust"><b>${escHtml(o.customer_name)}</b>${o.blocked ? ' <span class="tag" style="color:var(--color-xb3261e);font-weight:var(--fw-bold)">🚫 محظور</span>' : ''}${o.flag ? `<div class="tag" style="color:var(--color-xb3541e);font-weight:var(--fw-bold)">⚠️ ${escHtml(o.flag)}</div>` : ''}
      <div><a href="tel:${escAttr(o.phone)}" style="color:var(--bur);direction:ltr;display:inline-block">${escHtml(o.phone)}</a></div>
      <div class="tag">${escHtml(o.governorate)} — ${escHtml(o.address)}${o.address_type ? ' (' + (o.address_type === 'home' ? 'منزل' : 'عمل') + ')' : ''}</div>
      ${o.delivery_window && o.delivery_window !== 'أي وقت' ? `<div class="tag">🕐 الميعاد المفضل: ${escHtml(o.delivery_window)}</div>` : ''}${o.lat && o.lng ? `<div class="tag"><a target="_blank" rel="noopener" style="color:var(--bur)" href="https://maps.google.com/?q=${o.lat},${o.lng}">📍 موقع العميل على الخريطة</a></div>` : ''}${o.recipient_name ? `<div class="tag">المستلم: ${escHtml(o.recipient_name)}</div>` : ''}${o.alt_phone ? `<div class="tag">هاتف بديل: <span dir="ltr">${escHtml(o.alt_phone)}</span></div>` : ''}${o.delivery_note ? `<div class="tag">ملاحظات للمندوب: ${escHtml(o.delivery_note)}</div>` : ''}${o.notes ? `<div class="tag oc-note">ملاحظات العميل: ${escHtml(o.notes)}</div>` : ''}</section>
    <section class="oc-items">${items}${subs}</section>
    <section class="oc-money"><div class="tag oc-ship">${ordShip(o)}${o.discount ? ` · خصم${o.coupon ? ' (' + escHtml(o.coupon) + ')' : ''}: −${LM.money(o.discount)}` : ''}</div><div class="oc-pay">${pay}</div></section>
    ${o.track_url ? `<section class="oc-tl"><div class="tag">رابط تتبع العميل الخاص (أرسلوه للعميل)</div><div style="display:flex;gap:var(--sp-6);align-items:center"><input type="text" readonly value="${escAttr(o.track_url)}" style="direction:ltr;flex:1;font-size:.75rem" onclick="this.select()"><button class="btn ghost oc-sm" type="button" onclick="navigator.clipboard.writeText('${escAttr(o.track_url)}').then(()=>{this.textContent='تم النسخ'})">نسخ</button></div></section>` : ''}
    <section><input type="text" class="oc-trk" data-trk="${o.id}" value="${escAttr(o.tracking_number || '')}" placeholder="رقم بوليصة الشحن"></section>
    <section class="oc-hist"><div class="tag" style="font-weight:var(--fw-bold)">آخر النشاط</div>${hist}</section>
    <footer class="oc-f">${unpaidOnline ? '<button class="btn oc-primary" disabled>بانتظار الدفع الإلكتروني</button>' : ''}${nx ? `<button class="btn oc-primary" data-next="${nx[0]}" data-id="${o.id}" ${(pend || (!fin && thumbs.some((i) => !(i.price > 0)))) && nx[0] !== 'confirmed' ? 'disabled' : ''}>${nx[1]}</button>` : ''}<a class="btn ghost oc-ic" target="_blank" rel="noopener" href="${orderWa(o)}" aria-label="واتساب" style="color:var(--color-x1faa55)">واتساب</a><a class="btn ghost oc-ic" href="tel:${escAttr(o.phone)}" aria-label="اتصال">اتصال</a><button class="btn ghost" data-o360="${o.code}">360</button>${menu}</footer>
    <div class="ord-detail" data-detrow="${o.id}" style="display:none"><div id="det-${o.id}">جاري التحميل...</div></div>
  </article>`;
}
// replace one card in place (keeps the open notes panel, focus-free, and the scroll position)
function paintCard(o) {
  const old = document.querySelector(`[data-oc="${o.id}"]`);
  ORD[o.id] = o;
  if (!old) return;
  const det = old.querySelector('.ord-detail');
  const top = old.getBoundingClientRect().top;
  const t = document.createElement('div'); t.innerHTML = orderCardHtml(o);
  const nu = t.firstElementChild;
  if (det && det.style.display !== 'none') nu.querySelector('.ord-detail').replaceWith(det);
  old.replaceWith(nu);
  const d = nu.getBoundingClientRect().top - top;
  if (Math.abs(d) > 1 && top < 0) window.scrollBy(0, d);
}
async function refreshCard(id) {
  const o = ORD[id]; if (!o) return;
  try { const d = await LM.api('/api/admin/orders?q=' + encodeURIComponent(o.code), { headers: auth(), fresh: 1 }); const n = (d.orders || []).find((x) => x.id === id); if (n) paintCard(n); } catch (e) { if (e.status === 401) logout401(); }
}
function askConfirm(o) {
  return new Promise((res) => {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
    d.innerHTML = `<div style="background:var(--card,#fff);color:inherit;border-radius:16px;padding:18px;max-width:380px;width:100%;direction:rtl;font-family:inherit"><b style="font-size:16px">تأكيد الطلب ${o.code} مع العميل</b><p style="margin:8px 0 12px;font-size:13px;opacity:.8">كلّم العميل أو ابعتله واتساب وتأكد من الاسم والعنوان والمنتجات قبل الشحن.</p><div style="display:grid;gap:8px"><button class="btn" data-v="call">✅ اتأكد بالاتصال</button><button class="btn" data-v="whatsapp">✅ اتأكد بالواتساب</button><button class="btn ghost" data-v="no_answer">📵 محدش رد (سجّل محاولة)</button><button class="btn ghost" data-v="">إغلاق</button></div></div>`;
    d.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b || e.target === d) { d.remove(); res(b ? b.dataset.v : ''); } });
    document.body.appendChild(d);
  });
}
async function ordConfirmGate(o, nv) {
  if (o.status !== 'new' || !['confirmed', 'shipped', 'delivered'].includes(nv) || (o.payment_method && o.payment_method !== 'cod')) return {};
  const v = await askConfirm(o);
  if (!v) return null;
  if (v === 'no_answer') { try { await ordPatch(o.id, { confirm_attempt: 'no_answer' }); LM.toast('اتسجلت محاولة التأكيد'); refreshCard(o.id); } catch (er) { LM.toast('مش قادرين نسجّل المحاولة'); } return null; }
  return { confirm_via: v };
}
async function ordTrkGate(o, nv) {
  if (nv !== 'shipped' || o.status === 'shipped') return true;
  const inp = document.querySelector(`[data-trk="${o.id}"]`);
  const v = inp ? inp.value.trim() : String(o.tracking_number || '').trim();
  if (!v) { LM.toast('لازم تكتب رقم بوليصة الشحن الأول قبل "تم الشحن"'); if (inp) { inp.focus(); inp.scrollIntoView({ block: 'center' }); inp.style.outline = '2px solid var(--color-xb3261e)'; } return false; }
  if (v !== String(o.tracking_number || '').trim()) {
    try { await ordPatch(o.id, { tracking_number: v }); o.tracking_number = v; } catch (er) { if (er.status === 401) { logout401(); return false; } LM.toast('مش قادرين نحفظ رقم البوليصة'); return false; }
  }
  return true;
}
async function ordPatch(id, body) { return LM.api('/api/admin/orders', { method: 'PATCH', headers: auth(), body: JSON.stringify(Object.assign({ id }, body)) }); }
let ordBound = false;
function bindOrders(root) {
  if (ordBound) return; ordBound = true;
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button,a'); if (!b) return;
    if (b.dataset.det) { const m = b.closest('details'); if (m) m.open = false; return toggleOrderDetail(Number(b.dataset.det), b.dataset); }
    if (b.dataset.reopen) {
      const m = b.closest('details'); if (m) m.open = false;
      const id = Number(b.dataset.id), o = ORD[id], target = b.dataset.reopen;
      const why = (prompt('سبب إعادة فتح الطلب (مطلوب)') || '').trim().slice(0, 300);
      if (!why) { LM.toast('اتلغت. اكتبوا السبب'); return; }
      const body = { status: target, reopen_reason: why };
      if (target === 'confirmed') { const via = (prompt('تم التأكيد عبر: اكتبوا call أو whatsapp') || '').trim(); if (!['call', 'whatsapp'].includes(via)) { LM.toast('اتلغت. اكتبوا call أو whatsapp'); return; } body.confirm_via = via; }
      try { await ordPatch(id, body); LM.toast('اتفتح الطلب من جديد'); await refreshCard(id); }
      catch (er) { if (er.status === 401) return logout401(); const c = er.data && er.data.error; LM.toast(c === 'stock_insufficient' ? 'المخزون المحجوز لا يكفي حاليًا' : c === 'reopen_online' ? 'الطلبات الإلكترونية لا يُعاد فتحها' : 'مش قادرين نعيد فتح الطلب'); }
      return;
    }
    if (b.dataset.next || b.dataset.act) {
      const m = b.closest('details'); if (m) m.open = false;
      const id = Number(b.dataset.id), o = ORD[id], nv = b.dataset.next || b.dataset.act, prev = o.status;
      if (nv === 'returned_shipment' || nv === 'returned_customer') return openReturnModal(o, nv);
      if (nv === 'canceled' && !(await askOk(`إلغاء الطلب ${o.code}؟ ده هيحرّر الكوبون ومينفعش يرجع.`))) return;
      if (nv === 'delivered' && !(await askOk(`تأكيد تسليم الطلب ${o.code}؟ هيتخصم من المخزون.`))) return;
      if (!(await ordTrkGate(o, nv))) return;
      const cg = await ordConfirmGate(o, nv); if (cg === null) return;
      let ovr = {};
      if (nv === 'canceled') { const cr = prompt('سبب الإلغاء (اختياري)'); if (cr && cr.trim()) ovr.cancel_reason = cr.trim().slice(0, 300); }
      if (['confirmed', 'shipped', 'delivered'].includes(nv) && o.payment_method && o.payment_method !== 'cod' && o.payment_status !== 'paid' && o.status !== nv) {
        const why = prompt(`تحذير: الطلب ${o.code} دفع إلكتروني ولسه مدفعش (${o.payment_status || 'في انتظار الدفع'}). الأفضل تستنى الدفع. لو لازم تكمل، اكتبوا سبب التجاوز (هيتسجل باسمك):`);
        if (!why || why.trim().length < 5) { LM.toast('اتلغى. الطلب لسه مدفعش'); return; }
        ovr = { override_unpaid: true, override_reason: why.trim() };
      }
      o.status = nv; paintCard(o);
      try { await ordPatch(id, Object.assign({ status: nv }, cg, ovr)); LM.toast('اتحدثت الحالة'); refreshCard(id); }
      catch (er) { if (er.status === 401) return logout401(); o.status = prev; paintCard(o); LM.toast(er.data && er.data.error === 'stock_insufficient' ? 'لا يمكن تأكيد الطلب: المخزون المحجوز للطلبات المؤكدة لا يكفي حاليًا' : er.data && er.data.error === 'unpaid_online' ? 'الطلب ده دفع إلكتروني ولسه مدفعش' : er.data && er.data.error === 'shipping_pending' ? 'حدّد رسوم الشحن الأول' : er.data && er.data.error === 'tracking_required' ? 'لازم رقم بوليصة الشحن الأول' : er.data && er.data.error === 'price_required' ? 'حدّد أسعار كل المنتجات الأول' : er.data && er.data.error === 'order_final' ? 'الطلب ده مرتجع/ملغي ومينفعش يتغير' : 'مش قادرين نحدث الحالة'); }
      return;
    }
    if (b.dataset.lpok) {
      const id = Number(b.dataset.lpok), inp = b.parentElement.querySelector('input'), v = Number(inp.value);
      if (!(v > 0)) { LM.toast('اكتبوا سعر الوحدة'); return; }
      b.disabled = true;
      try { const r = await ordPatch(id, { line_prices: [{ line_id: Number(b.dataset.line), price: v }] }); LM.toast(r && r.changed ? 'تم الحفظ السعر والإجمالي بقى ' + r.total + ' ج.م' : 'السعر زي ما هو'); await refreshCard(id); }
      catch (er) { b.disabled = false; if (er.status === 401) return logout401(); LM.toast(er.data && er.data.error === 'order_final' ? 'الطلب منتهي، مينفعش يتعدل' : 'مش قادرين نحفظ السعر'); }
      return;
    }
    if (b.dataset.feeok) {
      const id = Number(b.dataset.feeok), inp = b.closest('.oc-alert').querySelector('input'), v = inp.value.trim();
      if (v === '' || !(Number(v) >= 0)) { LM.toast('اكتبوا رسوم الشحن'); return; }
      b.disabled = true;
      try { await ordPatch(id, { shipping_fee: Number(v) }); LM.toast('اتعتمد الشحن'); await refreshCard(id); }
      catch (er) { b.disabled = false; if (er.status === 401) return logout401(); LM.toast('مش قادرين نعتمد الشحن'); }
      return;
    }
    if (b.dataset.pay) {
      if (!(await askOk(`تأكيد دفع الطلب ${b.dataset.code}؟\n\nأكّد بس لو المبلغ ظهر فعلًا في تطبيق البنك / إنستاباي بتاعك — متعتمدش على سكرين شوت من العميل.`))) return;
      const id = Number(b.dataset.pay), o = ORD[id], prev = o.payment_status;
      o.payment_status = 'paid'; paintCard(o);
      try { await ordPatch(id, { payment_status: 'paid' }); LM.toast('الدفع اتأكد ✅'); refreshCard(id); }
      catch (er) { if (er.status === 401) return logout401(); o.payment_status = prev; paintCard(o); LM.toast('مش قادرين نأكد الدفع'); }
    }
    if (b.dataset.subpick) {
      if (!(await askOk(`تأكيد إن المندوب استلم قطع ${b.dataset.vname} للطلب ده؟`))) return;
      const id = Number(b.closest('[data-oc]').dataset.oc);
      try { await LM.api('/api/admin/orders', { method: 'PATCH', headers: auth(), body: JSON.stringify({ sub_id: Number(b.dataset.subpick), sub_status: 'picked_up', sub_vendor: b.dataset.vname }) }); LM.toast('تم تسجيل الاستلام من التاجر ✅'); refreshCard(id); }
      catch (er) { if (er.status === 401) return logout401(); LM.toast(er.status === 400 ? 'التاجر لسه مجهّزش الطلب' : 'مش قادرين نسجّل الاستلام'); }
    }
  });
  root.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.matches('input[data-trk]')) {
      const id = Number(t.dataset.trk), o = ORD[id], v = t.value.trim();
      try { await ordPatch(id, { tracking_number: v }); if (o) o.tracking_number = v; LM.toast('رقم البوليصة تم الحفظ'); }
      catch (er) { if (er.status === 401) return logout401(); LM.toast('مش قادرين نحفظ رقم البوليصة'); }
    } else if (t.matches('select[data-oid]')) {
      const id = Number(t.dataset.oid), o = ORD[id], prev = o.status, nv = t.value;
      if (nv === 'returned_shipment' || nv === 'returned_customer') { t.value = prev; return openReturnModal(o, nv); }
      if (!(await ordTrkGate(o, nv))) { t.value = prev; return; }
      const cg = await ordConfirmGate(o, nv); if (cg === null) { t.value = prev; return; }
      o.status = nv; paintCard(o);   // optimistic: the card updates at once, nothing else moves
      try { await ordPatch(id, Object.assign({ status: nv }, cg)); LM.toast('اتحدثت الحالة'); refreshCard(id); }
      catch (er) { if (er.status === 401) return logout401(); o.status = prev; paintCard(o); LM.toast(er.data && er.data.error === 'order_final' ? 'الطلب ده مرتجع/ملغي ومينفعش يتغير' : 'مش قادرين نحدث الحالة'); }
    }
  });
}
async function loadOrders(opts) {
  const soft = opts && opts.soft;
  const tbl = document.getElementById('ordersTbl');
  bindOrders(tbl);
  if (!soft) tbl.innerHTML = '<div class="loading">جاري التحميل...</div>';
  try {
    const d = await LM.api(`/api/admin/orders?status=${orderFilter}&page=${orderPage}&q=${encodeURIComponent(orderSearch)}`, { headers: auth(), fresh: soft ? 1 : undefined });
    if (soft) { // background refresh: only touch cards whose data changed and that nobody is editing; never re-render the list
      for (const n of d.orders) { const old = ORD[n.id], el = document.querySelector(`[data-oc="${n.id}"]`); if (!el) continue; if (el.contains(document.activeElement) || (old && JSON.stringify(old) === JSON.stringify(n))) continue; paintCard(n); }
      return;
    }
    ORD = {}; d.orders.forEach((o) => { ORD[o.id] = o; });
    if (!d.orders.length) { tbl.innerHTML = '<div class="empty">مفيش طلبات هنا.</div>'; document.getElementById('ordersPager').innerHTML = ''; return; }
    tbl.innerHTML = d.orders.map(orderCardHtml).join('');
    const pages = Math.ceil(d.total / d.limit);
    document.getElementById('ordersPager').innerHTML =
      (orderPage > 1 ? `<button class="btn ghost" data-pg="${orderPage - 1}">السابق</button>` : '') +
      (pages > 1 ? `<span style="align-self:center;font-size:var(--fs-13);color:var(--mute)">صفحة ${orderPage} من ${pages}</span>` : '') +
      (orderPage < pages ? `<button class="btn ghost" data-pg="${orderPage + 1}">التالي</button>` : '');
    document.querySelectorAll('#ordersPager [data-pg]').forEach((b) => b.addEventListener('click', () => { orderPage = Number(b.dataset.pg); loadOrders(); window.scrollTo(0, 0); }));
  } catch (e) { if (e.status === 401) return logout401(); if (!soft) tbl.innerHTML = '<div class="empty">مش قادرين نحمل الطلبات — الخدمة مش متاحة.</div>'; }
}

let CATS_MAP = null;
function paintSubs() {
  const cat = document.getElementById('pfCat').value;
  document.getElementById('pfSub').innerHTML = ((CATS_MAP || SUBS)[cat] || []).map((s) => `<option>${s}</option>`).join('');
}
async function loadCatsIntoForm() {
  try {
    const d = await LM.api('/api/admin/categories', { headers: auth() });
    const map = {};
    (d.categories || []).filter((c) => c.active && !c.parent_id).forEach((c) => {
      map[c.name] = (d.categories || []).filter((x) => x.parent_id === c.id && x.active).map((x) => x.name);
    });
    if (Object.keys(map).length) {
      CATS_MAP = map;
      const sel = document.getElementById('pfCat');
      const cur = sel.value;
      sel.innerHTML = Object.keys(map).map((c) => `<option>${c}</option>`).join('');
      if (map[cur]) sel.value = cur;
      paintSubs();
    }
  } catch {}
}
let pendingImage = null; // {data, content_type} after client-side resize
let pendingCutout = null; // {data, content_type} PNG/WebP kept as-is to preserve transparency

function setPfOpen(open, scroll) {
  const c = document.getElementById('pfCard'), b = document.getElementById('pfToggle');
  if (!c || !b) return;
  c.style.display = open ? '' : 'none';
  b.textContent = open ? '✕ إغلاق نموذج المنتج' : '＋ إضافة منتج';
  b.classList.toggle('ghost', open); b.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open && scroll) c.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
document.addEventListener('DOMContentLoaded', () => {
  const b = document.getElementById('pfToggle');
  if (b) b.addEventListener('click', () => { const open = document.getElementById('pfCard').style.display === 'none'; if (open && !document.getElementById('pfId').value) resetForm(); setPfOpen(open, true); });
});
function resetForm() {
  document.getElementById('pForm').reset(); document.getElementById('pfId').value = '';
  document.getElementById('pfTitle').textContent = 'إضافة منتج'; paintSubs();
  document.getElementById('pfVariants').innerHTML = '';
  document.getElementById('pfSizeGuide').innerHTML = '';
  document.getElementById('pfBrand').value = 'Panda Kids Store';
  document.getElementById('pfSlugShow').style.display = 'none';
  syncStockVisibility();
  pendingImage = null; showImgPreview('');
  pendingCutout = null; showCutoutPreview('');
  document.getElementById('pfCutout').value = '';
  COLOR_IMGS = {}; paintColorImgs();
}

function showCutoutPreview(src) {
  const img = document.getElementById('pfCutoutPreview');
  if (!img) return;
  if (src) { img.src = src; img.style.display = 'block'; } else { img.removeAttribute('src'); img.style.display = 'none'; }
}
function showImgPreview(src) {
  const img = document.getElementById('pfImgPreview');
  if (src) { img.src = src; img.style.display = 'block'; } else { img.removeAttribute('src'); img.style.display = 'none'; }
}

function resizeImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('img'));
      img.onload = () => {
        const MAX = 1600;
        let { width: w, height: h } = img;
        if (Math.max(w, h) > MAX) { const k = MAX / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function uploadPendingImage() {
  const res = await LM.api('/api/admin/upload', { method: 'POST', headers: auth(), body: JSON.stringify(pendingImage) });
  return res.url;
}

/* ===== variant + size-guide row editors ===== */
function variantRow(v = {}) {
  const d = document.createElement('div');
  d.className = 'pfrow';
  d.innerHTML = `<input placeholder="اللون" value="${escAttr(v.color || '')}" data-vk="color" style="max-width:var(--size-100)">
    <input type="color" value="${escAttr(v.color_hex || '#000000')}" data-vk="color_hex" title="درجة اللون (بتظهر كنقط في المتجر)" style="width:var(--size-38);min-width:var(--size-38);height:var(--size-38);padding:var(--sp-2);border:var(--size-1) solid var(--line);border-radius:var(--r-8);background:var(--card)">
    <input placeholder="المقاس" value="${escAttr(v.size || '')}" data-vk="size" style="max-width:var(--size-80)">
    <input placeholder="SKU" value="${escAttr(v.sku || '')}" data-vk="sku" style="max-width:var(--size-110);direction:ltr">
    <input placeholder="سعر خاص" type="number" min="0" value="${v.price_override ?? ''}" data-vk="price_override" style="max-width:var(--size-90)">
    <input placeholder="مخزون" type="number" min="0" value="${v.stock ?? ''}" data-vk="stock" style="max-width:var(--size-80)">
    <button type="button" class="btn ghost" style="padding:var(--sp-4) var(--sp-10)" data-vdel>×</button>`;
  d.querySelector('[data-vdel]').addEventListener('click', () => { d.remove(); syncStockVisibility(); });
  return d;
}
function addVariantRow(v) {
  document.getElementById('pfVariants').appendChild(variantRow(v));
  syncStockVisibility();
}
function syncStockVisibility() {
  const has = document.querySelectorAll('#pfVariants .pfrow').length > 0;
  document.getElementById('pfStockWrap').style.display = has ? 'none' : '';
}
function readVariants() {
  return [...document.querySelectorAll('#pfVariants .pfrow')].map((r) => {
    const g = (k) => r.querySelector(`[data-vk="${k}"]`).value.trim();
    return { color: g('color'), color_hex: g('color_hex') || null, size: g('size'), sku: g('sku') || null, price_override: g('price_override') === '' ? null : Number(g('price_override')), stock: g('stock') === '' ? 0 : Number(g('stock')) };
  }).filter((v) => v.color || v.size);
}
function sgRow(r = {}) {
  const d = document.createElement('div');
  d.className = 'pfrow';
  const cells = [['size', 'مقاس', 60], ['chest', 'صدر', 64], ['waist', 'خصر', 64], ['hip', 'أرداف', 64], ['body_length', 'طول', 64], ['sleeve_length', 'كم', 60], ['shoulder', 'كتف', 60], ['inseam', 'باطن', 60]];
  d.innerHTML = cells.map(([k, ph, w]) => `<input placeholder="${ph}" value="${r[k] ?? ''}" data-sk="${k}" style="max-width:${w}px">`).join('') +
    '<button type="button" class="btn ghost" style="padding:var(--sp-4) var(--sp-10)" data-sdel>×</button>';
  d.querySelector('[data-sdel]').addEventListener('click', () => d.remove());
  return d;
}
function addSgRow(r) { document.getElementById('pfSizeGuide').appendChild(sgRow(r)); }
function readSizeGuide() {
  return [...document.querySelectorAll('#pfSizeGuide .pfrow')].map((r) => {
    const o = {};
    r.querySelectorAll('[data-sk]').forEach((i) => { const v = i.value.trim(); o[i.dataset.sk] = i.dataset.sk === 'size' ? v : (v === '' ? null : Number(v)); });
    return o;
  }).filter((o) => o.size);
}

async function saveProduct(e) {
  e.preventDefault();
  const sizes = document.getElementById('pfSizes').value.split(/[،,]/).map((s) => s.trim()).filter(Boolean);
  const tags = document.getElementById('pfTags').value.split(/[،,]/).map((s) => s.trim()).filter(Boolean);
  const num = (id) => document.getElementById(id).value === '' ? null : Number(document.getElementById(id).value);
  const txt = (id) => document.getElementById(id).value.trim() || null;
  const variants = readVariants();
  const body = {
    name: document.getElementById('pfName').value.trim(),
    brand: document.getElementById('pfBrand').value.trim() || 'Panda Kids Store',
    category: document.getElementById('pfCat').value,
    gender: document.getElementById('pfGender').value || null,
    fit_type: document.getElementById('pfFit').value || null,
    sku: txt('pfSku'),
    price: num('pfPrice'),
    old_price: num('pfOld'),
    cost_price: num('pfCost'),
    low_stock_threshold: num('pfLowStock'),
    supplier: txt('pfSupplier'),
    weight: num('pfWeight'),
    subcategory: document.getElementById('pfSub').value || null,
    short_description: txt('pfShort'),
    collection: txt('pfCollection'),
    description: document.getElementById('pfDesc').value.trim(),
    sizes, tags,
    is_featured: document.getElementById('pfFeatured').checked,
    is_best_seller: document.getElementById('pfBest').checked,
    is_new_arrival: document.getElementById('pfNew').checked,
    material: txt('pfMaterial'), fabric_type: txt('pfFabric'), gsm: txt('pfGsm'), style: txt('pfStyle'),
    sleeve_type: txt('pfSleeve'), neckline: txt('pfNeck'), length: txt('pfLength'), pattern: txt('pfPattern'),
    season: txt('pfSeason'), occasion: txt('pfOccasion'), closure_type: txt('pfClosure'),
    stretchability: txt('pfStretch'), transparency: txt('pfTransp'), care_instructions: txt('pfCare'), origin: txt('pfOrigin'),
    seo_title: txt('pfSeoTitle'), seo_description: txt('pfSeoDesc'),
    size_guide: readSizeGuide(),
    color_images: COLOR_IMGS,
    image_url: document.getElementById('pfImg').value.trim(),
    cutout_image: document.getElementById('pfCutout').value.trim(),
    stock: variants.length ? 0 : (document.getElementById('pfStock').value === '' ? null : Number(document.getElementById('pfStock').value)),
  };
  if (variants.length) body.variants = variants;
  if (!body.name || !body.description) return;
  const id = document.getElementById('pfId').value;
  const active = document.getElementById('pfStatus').value === '1';
  try {
    if (pendingImage) { body.image_url = await uploadPendingImage(); }
    if (pendingCutout) {
      const res = await LM.api('/api/admin/upload', { method: 'POST', headers: auth(), body: JSON.stringify(pendingCutout) });
      body.cutout_image = res.url;
    }
    if (id) {
      body.id = Number(id);
      await LM.api('/api/admin/products', { method: 'PUT', headers: auth(), body: JSON.stringify(body) });
      const cur = PRODUCTS_CACHE.find((x) => x.id === Number(id));
      if (cur && active !== !!cur.active) await LM.api('/api/admin/products', { method: 'PATCH', headers: auth(), body: JSON.stringify({ id: Number(id), active }) });
    } else {
      await LM.api('/api/admin/products', { method: 'POST', headers: auth(), body: JSON.stringify(body) });
    }
    LM.toast(role === 'vendor' ? 'تم الحفظ وراح للمراجعة — هيظهر على الموقع بعد موافقة الإدارة' : 'تم الحفظ المنتج'); resetForm(); setPfOpen(false); loadProducts();
  } catch (e) {
    if (e.status === 401) return logout401();
    if (e.data && Array.isArray(e.data.missing) && e.data.missing.length) { LM.toast('ناقص قبل الحفظ: ' + e.data.missing.join('، ')); return; }
    LM.toast('مش قادرين نحفظ المنتج');
  }
}

/* ===== owner-only delete (products / customers): dry-run plan -> clear confirmation -> delete ===== */
function admConfirm(title, lines, okText) {
  return new Promise((resolve) => {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:var(--z-300);background:var(--color-rgba-0-0-0-p5);display:flex;align-items:center;justify-content:center;padding:var(--sp-12);animation:adm-section-in var(--dur-200) var(--ease-out) backwards';
    ov.innerHTML = `<div class="glass" role="dialog" aria-modal="true" style="width:100%;max-width:var(--size-520);max-height:90vh;overflow:auto;padding:var(--sp-18);border-radius:var(--r-22);background:var(--card)">
      <h3 style="margin:0 0 var(--sp-8);color:var(--color-danger)">${escHtml(title)}</h3>
      <div style="font-size:var(--fs-sm);line-height:var(--lh-1p7)">${lines.map((l) => `<div style="margin-bottom:var(--sp-6)">${l}</div>`).join('')}</div>
      <div style="display:flex;gap:var(--sp-8);margin-top:var(--sp-14)"><button class="btn" id="cfOk" style="flex:1;background:var(--color-danger)">${escHtml(okText)}</button><button class="btn ghost" id="cfNo" style="flex:1">إلغاء</button></div></div>`;
    const done = (v) => { ov.remove(); resolve(v); };
    ov.querySelector('#cfOk').onclick = () => done(true); ov.querySelector('#cfNo').onclick = () => done(false);
    ov.addEventListener('click', (e) => { if (e.target === ov) done(false); });
    document.body.appendChild(ov); ov.querySelector('#cfNo').focus();
  });
}
async function admRemove(kind, ids) {
  let plan;
  try { plan = (await LM.api('/api/admin/remove', { method: 'POST', headers: auth(), body: JSON.stringify({ kind, ids, dry: true }) })).plan; }
  catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نجهّز الحذف'); return false; }
  if (!plan.length) { LM.toast('مفيش حاجة تتحذف'); return false; }
  let ok;
  if (kind === 'products') {
    const del = plan.filter((p) => p.action === 'delete'), arc = plan.filter((p) => p.action === 'archive');
    const nm = (p) => escHtml((p.code ? p.code + ' ' : '') + p.name);
    const lines = [];
    if (del.length) lines.push(`<b>${del.length}</b> منتج هيتحذف نهائياً (عمره ما اتطلب): ${del.slice(0, 5).map(nm).join('، ')}${del.length > 5 ? '…' : ''}`);
    if (arc.length) lines.push(`<b>${arc.length}</b> منتج اتطلب قبل هكذا فهيتأرشف مش هيتمسح (بيختفي من المتجر والقوائم وتقارير الطلبات القديمة فضلت سليمة): ${arc.slice(0, 5).map(nm).join('، ')}${arc.length > 5 ? '…' : ''}`);
    lines.push('الحذف مش بيرجع.');
    ok = await admConfirm(plan.length === 1 ? 'حذف المنتج؟' : `حذف ${plan.length} منتج؟`, lines, 'أيوه، احذف');
  } else {
    const sum = (k) => plan.reduce((t, c) => t + (c[k] || 0), 0);
    const ord = sum('orders'), op = sum('open_orders'), ad = sum('addresses'), locked = plan.filter((c) => c.locked_orders > 0);
    const lines = [`هيتحذف <b>${plan.length}</b> عميل: ${plan.slice(0, 4).map((c) => escHtml((c.name || 'بدون اسم') + ' ' + c.phone)).join('، ')}${plan.length > 4 ? '…' : ''}`,
      `ومعاهم <b>${ord}</b> طلب و<b>${sum('items')}</b> بند طلب و<b>${ad}</b> عنوان محفوظ و<b>${sum('events') + sum('other') + sum('carts')}</b> سجل مرتبط (تتبع، كوبونات، حركة مخزون، سلات متروكة…).`,
      'الطلبات دي هتختفي كمان من الإحصائيات والتقارير (الإيراد وعدد الطلبات).'];
    if (sum('delivered_orders')) lines.push(`فيه <b>${sum('delivered_orders')}</b> طلب اتسلّم، والقطع بتاعته هترجع للمخزون.`);
    if (op) lines.push(`<span style="color:var(--color-danger);font-weight:var(--fw-bold)">تحذير: فيه ${op} طلب لسه شغال (جديد/متأكد/مشحون) هيتمسح ومش هيتجهز ولا يتشحن!</span>`);
    if (locked.length) lines.push(`<span style="color:var(--color-danger)">${locked.length} عميل ليهم طلبات في شهر اتقفل محاسبياً، دول مش هيتحذفوا: ${locked.slice(0, 3).map((c) => escHtml(c.phone)).join('، ')}</span>`);
    lines.push('بيفضل سطر واحد بس في سجل النشاط. الحذف مش بيرجع.');
    ok = await admConfirm(plan.length === 1 ? 'حذف العميل؟' : `حذف ${plan.length} عميل؟`, lines, 'أيوه، احذف');
  }
  if (!ok) return false;
  try {
    const r = await LM.api('/api/admin/remove', { method: 'POST', headers: auth(), body: JSON.stringify({ kind, ids }) });
    LM.admCacheClear();
    LM.toast(kind === 'products' ? `تم: ${r.deleted} اتحذف، ${r.archived} اتأرشف` : `تم حذف ${r.deleted} عميل و${r.orders_deleted || 0} طلب${r.skipped && r.skipped.length ? ' — ' + r.skipped.length + ' اتخطّوا (شهر مقفول)' : ''}`);
    return true;
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحذف'); return false; }
}

let PRODUCTS_CACHE = [];
async function loadProducts() {
  const tbl = document.getElementById('productsTbl');
  tbl.innerHTML = '<tr><td class="loading">جاري التحميل...</td></tr>';
  let list;
  try { list = (await LM.api('/api/admin/products', { headers: auth() })).products; }
  catch (e) { if (e.status === 401) return logout401(); tbl.innerHTML = '<tr><td class="empty">مش قادرين نحمل المنتجات.</td></tr>'; return; }
  PRODUCTS_CACHE = list;
  renderProducts();
}
let PROD_LIMIT = 40;
const PSEL = new Set();
function renderProducts(keep) {
  if (keep !== true) PROD_LIMIT = 40;
  const tbl = document.getElementById('productsTbl');
  const q = (document.getElementById('pSearch')?.value || '').trim().toLowerCase();
  const supSel = document.getElementById('pSupFilter'); const supF = supSel ? supSel.value : '';
  let list0 = supF ? PRODUCTS_CACHE.filter((p) => (supF === '__none' ? !p.supplier : p.supplier === supF)) : PRODUCTS_CACHE;
  const list = q ? list0.filter((p) => (p.name || '').toLowerCase().includes(q) || (p.code || '').toLowerCase().includes(q)) : list0;
  if (!list.length) { tbl.innerHTML = '<tr><td class="empty">مفيش منتجات مطابقة.</td></tr>'; return; }
  const statusBadge = (p) => {
    if (p.status === 'pending') return ' <span class="tag" style="color:var(--color-xb3541e)">قيد المراجعة</span>';
    if (p.status === 'rejected') return ` <span class="tag" style="color:var(--color-danger)">مرفوض${p.reject_reason ? ': ' + escHtml(p.reject_reason) : ''}</span>`;
    return '';
  };
  const IC = { edit: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>', link: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>', pause: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>', play: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20"/></svg>', trash: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>' };
  const rowHtml = (p) => `
    <tr${p.active ? '' : ' style="opacity:.5"'}>
      <td><input type="checkbox" data-psel="${p.id}" ${PSEL.has(p.id) ? 'checked' : ''} aria-label="تحديد" style="margin-inline-end:6px"><b>${escHtml(p.name)}</b>${p.code ? ` <span class="tag" style="direction:ltr;unicode-bidi:embed">${escHtml(p.code)}</span>` : ''}${p.active ? '' : ' <span class="tag">(موقوف)</span>'}${statusBadge(p)}<div class="tag">${escHtml((p.description || '').slice(0, 60))}</div></td>
      ${role === 'owner' ? `<td class="tag">${p.vendor ? escHtml(p.vendor_name || p.vendor) : 'باندا كيدز'}${p.supplier ? `<div class="tag" style="direction:ltr">@${escHtml(p.supplier)}</div>` : ''}</td>` : ''}
      <td>${escHtml(p.category)}${p.subcategory ? ' / ' + escHtml(p.subcategory) : ''}</td>
      <td>${LM.money(p.price)}${p.old_price ? `<div class="tag">قبل: ${LM.money(p.old_price)}</div>` : ''}</td>
      <td class="tag">${p.stock == null ? 'غير محدود' : (p.stock === 0 || p.stock - (p.reserved || 0) <= 0) ? '<b style="color:var(--color-danger)">' + (p.stock > 0 ? 'محجوز بالكامل' : 'نفد') + '</b>' : p.stock}${p.reserved ? `<div class="tag">محجوز: ${p.reserved} · المتاح: ${Math.max(0, (p.stock || 0) - p.reserved)}</div>` : ''}</td>
      <td class="p-acts">
        <button class="ibtn" data-edit="${p.id}" title="تعديل" aria-label="تعديل">${IC.edit}</button>
        <button class="ibtn" data-share="${p.id}" title="نسخ رابط المشاركة" aria-label="نسخ رابط المشاركة">${IC.link}</button>
        <button class="ibtn" style="${p.active ? '' : 'color:var(--color-x2e7d32)'}" data-del="${p.id}" data-act="${p.active ? 0 : 1}" title="${p.active ? 'إيقاف' : 'تشغيل'}" aria-label="${p.active ? 'إيقاف' : 'تشغيل'}">${p.active ? IC.pause : IC.play}</button>${role === 'owner' ? `
        <button class="ibtn danger" data-rm="${p.id}" title="حذف" aria-label="حذف">${IC.trash}</button>` : ''}
      </td>
    </tr>`;
  tbl.innerHTML = `<tr><th>المنتج</th>${role === 'owner' ? '<th>التاجر / المصدر</th>' : ''}<th>القسم</th><th>السعر</th><th>المخزون</th><th></th></tr>` + `<tr><td colspan="6" style="padding:var(--sp-8)"><div style="display:flex;gap:var(--sp-10);align-items:center;flex-wrap:wrap"><label class="tag" style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" id="pSelAll"> تحديد كل المنتجات المطابقة (${list.length})</label><span class="tag" id="pSelN">${PSEL.size ? 'المحدد: ' + PSEL.size + ' من ' + list.length : ''}</span><button class="btn ghost" id="pSelHide" style="min-height:var(--size-36);display:${PSEL.size ? '' : 'none'}">إخفاء المحدد</button>${role === 'owner' ? `<button class="btn ghost" id="pSelDel" style="min-height:var(--size-36);color:var(--color-danger);display:${PSEL.size ? '' : 'none'}">حذف المحدد</button>` : ''}</div></td></tr>` + list.slice(0, PROD_LIMIT).map(rowHtml).join('') + (list.length > PROD_LIMIT ? `<tr id="pMoreRow"><td colspan="6" style="text-align:center"><button class="btn ghost" id="pMore" style="min-height:var(--size-40)">عرض المزيد (${list.length - PROD_LIMIT})</button></td></tr>` : '');
  const bindRows = (root) => {
  root.querySelectorAll('[data-share]').forEach((b) => b.addEventListener('click', async () => {
    const url = location.origin + '/product.html?id=' + b.dataset.share;
    try { await navigator.clipboard.writeText(url); LM.toast('اتنسخ — لما تنشره على فيسبوك هيظهر بالصورة والسعر تلقائي'); }
    catch { prompt('انسخ الرابط:', url); }
  }));
  root.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
    const p = list.find((x) => x.id === Number(b.dataset.edit)); if (!p) return;
    setPfOpen(true, true);
    document.getElementById('pfTitle').textContent = 'تعديل: ' + p.name;
    document.getElementById('pfId').value = p.id;
    document.getElementById('pfName').value = p.name;
    const pfCatEl = document.getElementById('pfCat');
    if (p.category && !Array.from(pfCatEl.options).some((o) => o.value === p.category)) pfCatEl.add(new Option(p.category, p.category));
    pfCatEl.value = p.category; paintSubs();
    if (p.subcategory) document.getElementById('pfSub').value = p.subcategory;
    const set = (id, v) => { document.getElementById(id).value = v ?? ''; };
    set('pfPrice', p.price); set('pfOld', p.old_price); set('pfCost', p.cost_price);
    set('pfLowStock', p.low_stock_threshold); set('pfSupplier', p.supplier); set('pfWeight', p.weight);
    set('pfSizes', (p.sizes || []).join(', '));
    set('pfDesc', p.description); set('pfShort', p.short_description); set('pfCollection', p.collection);
    set('pfTags', (p.tags || []).join(', '));
    set('pfBrand', p.brand || 'Panda Kids Store'); set('pfGender', p.gender || ''); set('pfFit', p.fit_type || '');
    set('pfSku', p.sku); set('pfStatus', p.active ? '1' : '0');
    document.getElementById('pfFeatured').checked = !!p.is_featured;
    document.getElementById('pfBest').checked = !!p.is_best_seller;
    document.getElementById('pfNew').checked = !!p.is_new_arrival;
    set('pfMaterial', p.material); set('pfFabric', p.fabric_type); set('pfGsm', p.gsm); set('pfStyle', p.style);
    set('pfSleeve', p.sleeve_type); set('pfNeck', p.neckline); set('pfLength', p.length); set('pfPattern', p.pattern);
    set('pfSeason', p.season); set('pfOccasion', p.occasion); set('pfClosure', p.closure_type);
    set('pfStretch', p.stretchability); set('pfTransp', p.transparency); set('pfCare', p.care_instructions); set('pfOrigin', p.origin);
    set('pfSeoTitle', p.seo_title); set('pfSeoDesc', p.seo_description);
    const sl = document.getElementById('pfSlugShow');
    if (p.slug) { sl.textContent = 'الرابط: /product?id=' + p.id + ' — slug: ' + p.slug; sl.style.display = 'block'; } else sl.style.display = 'none';
    document.getElementById('pfImg').value = p.image_url || '';
    document.getElementById('pfCutout').value = p.cutout_image || '';
    pendingCutout = null; showCutoutPreview(p.cutout_image || '');
    document.getElementById('pfVariants').innerHTML = '';
    (p.variants || []).forEach((v) => addVariantRow(v));
    document.getElementById('pfSizeGuide').innerHTML = '';
    (p.size_guide || []).forEach((r) => addSgRow(r));
    COLOR_IMGS = (p.color_images && typeof p.color_images === 'object') ? p.color_images : {}; paintColorImgs();
    document.getElementById('pfStock').value = p.variants?.length ? '' : (p.stock ?? '');
    syncStockVisibility();
    pendingImage = null; showImgPreview(p.image_url || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));
  root.querySelectorAll('[data-psel]').forEach((c) => c.addEventListener('change', () => { const id = Number(c.dataset.psel); if (c.checked) PSEL.add(id); else PSEL.delete(id); pselRefresh(); }));
  root.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', async () => { if (await admRemove('products', [Number(b.dataset.rm)])) loadProducts(); }));
  root.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const activating = b.dataset.act === '1';
    if (!activating && !(await askOk('إيقاف المنتج ده في المتجر؟ (مش بيتحذف، بيتخبى بس)'))) return;
    try {
      await LM.api('/api/admin/products', { method: 'PATCH', headers: auth(), body: JSON.stringify({ id: Number(b.dataset.del), active: activating }) });
      LM.toast(activating ? 'المنتج رجع للمتجر' : 'المنتج اتوقف'); loadProducts();
    } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين ننفذ'); }
  }));
  };
  const pselRefresh = () => { const n = PSEL.size; const l = document.getElementById('pSelN'); if (l) l.textContent = n ? 'المحدد: ' + n + ' من ' + list.length : ''; ['pSelHide', 'pSelDel'].forEach((id) => { const e = document.getElementById(id); if (e) e.style.display = n ? '' : 'none'; }); };
  bindRows(tbl);
  document.getElementById('pSelAll')?.addEventListener('change', (e) => {
    if (e.target.checked) list.forEach((p) => PSEL.add(p.id)); else list.forEach((p) => PSEL.delete(p.id));
    tbl.querySelectorAll('[data-psel]').forEach((c) => { c.checked = PSEL.has(Number(c.dataset.psel)); }); pselRefresh();
  });
  document.getElementById('pSelHide')?.addEventListener('click', async () => {
    const ids = [...PSEL]; if (!ids.length || !(await askOk('إخفاء ' + ids.length + ' منتج من المتجر؟ (مش بيتحذفوا، ترجّعهم بعدين)'))) return;
    let ok = 0; try { const r = await LM.api('/api/admin/products', { method: 'PATCH', headers: auth(), body: JSON.stringify({ ids, active: false }) }); ok = r.changed || ids.length; } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نخبّي'); return; }
    PSEL.clear(); LM.toast('اتخبّى ' + ok + ' منتج'); loadProducts();
  });
  document.getElementById('pSelDel')?.addEventListener('click', async () => { const ids = [...PSEL]; if (!ids.length) return; if (await admRemove('products', ids)) { PSEL.clear(); loadProducts(); } });
  // lazy rendering: 40 rows at a time, appended when the end of the list nears the screen
  if (window._pIO) { window._pIO.disconnect(); window._pIO = null; }
  const loadMore = () => {
    const mr = document.getElementById('pMoreRow'); if (!mr) return;
    const from = PROD_LIMIT; PROD_LIMIT += 40;
    const tmp = document.createElement('tbody'); tmp.innerHTML = list.slice(from, PROD_LIMIT).map(rowHtml).join(''); bindRows(tmp);
    const frag = document.createDocumentFragment(); while (tmp.firstChild) frag.appendChild(tmp.firstChild); mr.parentNode.insertBefore(frag, mr);
    if (PROD_LIMIT >= list.length) { mr.remove(); if (window._pIO) { window._pIO.disconnect(); window._pIO = null; } }
    else { const bt = document.getElementById('pMore'); if (bt) bt.textContent = 'عرض المزيد (' + (list.length - PROD_LIMIT) + ')'; }
  };
  document.getElementById('pMore')?.addEventListener('click', loadMore);
  const mr0 = document.getElementById('pMoreRow');
  if (mr0 && 'IntersectionObserver' in window) { window._pIO = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) loadMore(); }, { rootMargin: '500px' }); window._pIO.observe(mr0); }
}
function escHtml(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function escAttr(s) { return escHtml(s); }

/* ===== Bulk add ===== */
let bulkPhotos = []; // {dataUrl, data, content_type}
let bulkCsv = [];    // rows from CSV
let bulkRows = [];   // merged review rows

const CSV_HEADERS = {
  'name': 'name', 'اسم': 'name', 'اسم المنتج': 'name',
  'price': 'price', 'سعر': 'price', 'السعر': 'price',
  'old_price': 'old', 'سعر قبل الخصم': 'old', 'السعر قبل الخصم': 'old',
  'category': 'cat', 'قسم': 'cat', 'القسم': 'cat',
  'subcategory': 'sub', 'قسم فرعي': 'sub', 'القسم الفرعي': 'sub',
  'sizes': 'sizes', 'مقاسات': 'sizes', 'المقاسات': 'sizes',
  'description': 'desc', 'وصف': 'desc', 'الوصف': 'desc',
  'stock': 'stock', 'مخزون': 'stock', 'المخزون': 'stock',
};
CSV_HEADERS['filename'] = 'filename'; CSV_HEADERS['file'] = 'filename'; CSV_HEADERS['image'] = 'filename'; CSV_HEADERS['صورة'] = 'filename'; CSV_HEADERS['الصورة'] = 'filename'; CSV_HEADERS['اسم الملف'] = 'filename';
const CSV_ORDER = ['filename', 'name', 'price', 'old', 'cat', 'sub', 'sizes', 'stock', 'desc'];
// stage-2 product properties: optional extra CSV columns (arabic or english headers)
const CSV_EXTRA = {
  gender: 'gender', 'النوع': 'gender', brand: 'brand', ماركة: 'brand', البراند: 'brand',
  material: 'material', الخامة: 'material', fabric_type: 'fabric_type', 'نوع القماش': 'fabric_type', gsm: 'gsm',
  fit_type: 'fit_type', 'القصة': 'fit_type', style: 'style', sleeve_type: 'sleeve_type', 'نوع الكم': 'sleeve_type',
  neckline: 'neckline', 'فتحة الرقبة': 'neckline', length: 'length', الطول: 'length', pattern: 'pattern', النقشة: 'pattern',
  season: 'season', الموسم: 'season', occasion: 'occasion', المناسبة: 'occasion', closure_type: 'closure_type', 'نوع القفل': 'closure_type',
  stretchability: 'stretchability', المطاطية: 'stretchability', transparency: 'transparency', الشفافية: 'transparency',
  care_instructions: 'care_instructions', 'تعليمات العناية': 'care_instructions', origin: 'origin', 'بلد الصنع': 'origin',
  cost_price: 'cost_price', التكلفة: 'cost_price', 'سعر التكلفة': 'cost_price',
  low_stock_threshold: 'low_stock_threshold', 'حد التنبيه': 'low_stock_threshold',
  tags: 'tags', تاجات: 'tags', collection: 'collection', كولكشن: 'collection',
  short_description: 'short_description', 'وصف قصير': 'short_description',
  sku: 'sku', supplier: 'supplier', المورد: 'supplier',
  seo_title: 'seo_title', seo_description: 'seo_description',
  is_featured: 'is_featured', مميز: 'is_featured', is_best_seller: 'is_best_seller', 'الأكثر مبيعًا': 'is_best_seller', is_new_arrival: 'is_new_arrival', 'وصل حديثًا': 'is_new_arrival',
  currency: 'currency', العملة: 'currency',
};
Object.assign(CSV_HEADERS, CSV_EXTRA);
const CSV_EXTRA_KEYS = [...new Set(Object.values(CSV_EXTRA))];
const CSV_NUM = new Set(['cost_price', 'gsm', 'low_stock_threshold']);
const CSV_BOOL = new Set(['is_featured', 'is_best_seller', 'is_new_arrival']);

function parseCsv(text) {
  text = String(text).replace(/^﻿/, '');
  const first = text.split('\n', 1)[0] || '';
  const delim = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const grid = []; let row = [], cur = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
      else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((x) => x.trim() !== '')) grid.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim() !== '')) grid.push(row);
  if (!grid.length) return [];
  let keys;
  const head = grid[0].map((h) => CSV_HEADERS[h.trim().toLowerCase()] || null);
  if (head.some(Boolean)) { keys = head; grid.shift(); }
  else keys = CSV_ORDER;
  return grid.map((r) => {
    const o = {};
    keys.forEach((k, i) => { if (k && r[i] !== undefined) o[k] = r[i].trim(); });
    return o;
  });
}

async function onBulkPhotos(e) {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  const hint = document.getElementById('bkHint');
  for (let i = 0; i < files.length; i++) {
    hint.textContent = `جاري تجهيز الصور ${i + 1} من ${files.length}...`;
    try {
      const dataUrl = await resizeImage(files[i]);
      bulkRows.push(newBulkCard([{ dataUrl, data: dataUrl.split(',')[1], content_type: 'image/jpeg', fname: files[i].name || ('صورة-' + (i + 1)) }]));
    } catch { /* skip unreadable */ }
  }
  hint.textContent = bulkRows.length ? `${bulkRows.filter((r) => !r.removed).length} منتج جاهز — اكتبوا الاسم والسعر على كل كارت تحت.` : 'مفيش صورة اتقرت — جرّب صور تانية.';
  applyCsvToCards();
  renderBulk();
}
function newBulkCard(photos) {
  return { photos, name: '', price: '', old: '', cat: 'حريمي', sub: '', sizes: '', desc: '', stock: '', removed: false, err: false, sel: false };
}

function onBulkCsv(e) {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    bulkCsv = parseCsv(reader.result);
    applyCsvToCards(true);
  };
  reader.readAsText(f, 'utf-8');
}

const baseName = (fn) => String(fn || '').trim().toLowerCase().replace(/\.[^.]+$/, '');
function applyCsvToCards(announce) {
  const hint = document.getElementById('bkHint');
  if (!bulkCsv.length) { if (announce) hint.textContent = 'الملف مفيهوش بيانات متقروية.'; return; }
  if (!bulkCsv.some((r) => r.filename)) {
    if (announce) hint.textContent = '⚠️ الملف مفيهوش عمود filename — مش هنعرف نربط البيانات بالصور. ضيف عمود filename فيه اسم ملف كل صورة بالظبط.';
    return;
  }
  let matched = 0;
  const missed = [];
  for (const row of bulkCsv) {
    if (!row.filename) continue;
    const card = bulkRows.find((c) => !c.removed && c.photos.some((ph) => baseName(ph.fname) === baseName(row.filename)));
    if (!card) { missed.push(row.filename); continue; }
    if (row.name) card.name = row.name;
    if (row.price) card.price = row.price;
    if (row.old) card.old = row.old;
    if (row.cat && SUBS[row.cat]) card.cat = row.cat;
    if (row.sub) card.sub = row.sub;
    if (row.sizes) card.sizes = row.sizes;
    if (row.desc) card.desc = row.desc;
    if (row.stock) card.stock = row.stock;
    for (const k of CSV_EXTRA_KEYS) { if (row[k] !== undefined && row[k] !== '') card[k] = row[k]; }
    matched++;
  }
  if (announce) hint.textContent = `اتطبقت بيانات ${matched} منتج على صورهم بالاسم.${missed.length ? ' مش لاقيين صور لـ: ' + missed.slice(0, 5).join('، ') : ''}${bulkRows.length ? '' : ' اختار الصور الأول و البيانات هتتطبق عليها.'}`;
}

function renderBulk() {
  const box = document.getElementById('bkRows');
  document.getElementById('bkReview').style.display = bulkRows.length ? '' : 'none';
  document.getElementById('bkProg').textContent = '';
  box.innerHTML = bulkRows.map((r, i) => `
    <div class="bk-row${r.removed ? ' removed' : ''}" data-row="${i}"${r.err ? ' style="border-color:var(--color-danger)"' : ''}>
      <div style="display:flex;gap:var(--sp-6);align-items:center;flex-wrap:wrap">
        ${r.photos.map((ph) => `<img class="thumb" src="${ph.dataUrl}" alt="" title="${escAttr(ph.fname)}">`).join('')}
        ${r.photos.length > 1 ? `<span class="tag">${r.photos.length} صور لنفس المنتج</span><button class="btn ghost" type="button" style="min-height:var(--size-28);padding:0 var(--sp-10);font-size:var(--fs-xs)" data-split="${i}">فك التجميع</button>` : ''}
        <label class="tag" style="margin-inline-start:auto;cursor:pointer"><input type="checkbox" data-sel="${i}"${r.sel ? ' checked' : ''}> اختار للدمج</label>
      </div>
      <div class="tag" style="margin:var(--sp-2) 0 var(--sp-6)">${r.photos.map((ph) => escHtml(ph.fname)).join(' + ')}</div>
      <div class="field"><label>اسم المنتج</label><input data-f="name" value="${escAttr(r.name)}"></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-8)">
        <div class="field"><label>السعر</label><input data-f="price" type="number" min="0" step="1" value="${escAttr(r.price)}"></div>
        <div class="field"><label>قبل الخصم</label><input data-f="old" type="number" min="0" step="1" value="${escAttr(r.old)}"></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-8)">
        <div class="field"><label>القسم</label><select data-f="cat">${Object.keys(SUBS).map((c) => `<option${c === r.cat ? ' selected' : ''}>${c}</option>`).join('')}</select></div>
        <div class="field"><label>القسم الفرعي</label><select data-f="sub">${(SUBS[r.cat] || []).map((s) => `<option${s === r.sub ? ' selected' : ''}>${s}</option>`).join('')}</select></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-8)">
        <div class="field"><label>مقاسات</label><input data-f="sizes" value="${escAttr(r.sizes)}" placeholder="S/M/L"></div>
        <div class="field"><label>مخزون</label><input data-f="stock" type="number" min="0" value="${escAttr(r.stock || '')}" placeholder="غير محدود"></div>
      </div>
      <div class="field"><label>وصف</label><textarea data-f="desc" rows="2">${escHtml(r.desc)}</textarea></div>
      <button class="btn ghost bk-del" type="button" data-delrow="${i}">شيل المنتج ده</button>
    </div>`).join('');
  box.querySelectorAll('.bk-row').forEach((card) => {
    const i = Number(card.dataset.row);
    card.querySelectorAll('[data-f]').forEach((inp) => {
    inp.addEventListener('input', () => { bulkRows[i][inp.dataset.f] = inp.value; bulkRows[i].err = false; card.style.borderColor = ''; });
      if (inp.dataset.f === 'cat') inp.addEventListener('change', () => {
        bulkRows[i].cat = inp.value; bulkRows[i].sub = '';
        const subSel = card.querySelector('[data-f="sub"]');
        subSel.innerHTML = (SUBS[inp.value] || []).map((s) => `<option>${s}</option>`).join('');
      });
    });
  });
  box.querySelectorAll('[data-delrow]').forEach((b) => b.addEventListener('click', () => {
    bulkRows.splice(Number(b.dataset.delrow), 1);
    renderBulk();
  }));
  box.querySelectorAll('[data-sel]').forEach((c) => c.addEventListener('change', () => {
    bulkRows[Number(c.dataset.sel)].sel = c.checked;
    document.getElementById('bkMerge').style.display = bulkRows.filter((r) => r.sel).length >= 2 ? '' : 'none';
  }));
  box.querySelectorAll('[data-split]').forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.dataset.split);
    const card = bulkRows[i];
    const extra = card.photos.splice(1);
    const clones = extra.map((ph) => ({ ...card, photos: [ph], sel: false, err: false }));
    bulkRows.splice(i + 1, 0, ...clones);
    renderBulk();
  }));
  const active = bulkRows.length;
  document.getElementById('bkSave').textContent = `حفظ الكل (${active} منتج)`;
  document.getElementById('bkMerge').style.display = bulkRows.filter((r) => r.sel).length >= 2 ? '' : 'none';
}

document.getElementById('bkMerge').addEventListener('click', () => {
  const selIdx = bulkRows.map((r, i) => r.sel ? i : -1).filter((i) => i >= 0);
  if (selIdx.length < 2) return;
  const target = bulkRows[selIdx[0]];
  for (let k = selIdx.length - 1; k >= 1; k--) {
    const c = bulkRows[selIdx[k]];
    target.photos.push(...c.photos);
    bulkRows.splice(selIdx[k], 1);
  }
  target.sel = false;
  renderBulk();
  LM.toast('اتجمعوا في منتج واحد — الصور كلها تحت نفس الاسم');
});

async function saveBulk() {
  const rows = bulkRows;
  if (!rows.length) return;
  let bad = false;
  bulkRows.forEach((r, i) => {
    r.err = !String(r.name).trim();
    if (r.err) { bad = true; const card = document.querySelector(`.bk-row[data-row="${i}"]`); if (card) card.style.borderColor = 'var(--color-danger)'; }
  });
  if (bad) { LM.toast('في كروت من غير اسم — كمّل الأسماء الأول'); return; }
  const btn = document.getElementById('bkSave'), prog = document.getElementById('bkProg');
  btn.disabled = true;
  let ok = 0, failed = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    prog.textContent = `جاري الحفظ ${i + 1} من ${rows.length}...`;
    try {
      const urls = [];
      for (const ph of r.photos) {
        const up = await LM.api('/api/admin/upload', { method: 'POST', headers: auth(), body: JSON.stringify({ data: ph.data, content_type: ph.content_type }) });
        urls.push(up.url);
      }
      const sizes = String(r.sizes || '').split(/[\/،,|]/).map((s) => s.trim()).filter(Boolean);
      const extra = {};
      for (const k of CSV_EXTRA_KEYS) {
        if (r[k] === undefined || r[k] === '') continue;
        if (CSV_NUM.has(k)) { const n = Number(r[k]); if (!Number.isNaN(n)) extra[k] = n; }
        else if (CSV_BOOL.has(k)) extra[k] = ['1', 'true', 'نعم', 'أيوا', 'ايوا', 'yes'].includes(String(r[k]).trim().toLowerCase()) ? 1 : 0;
        else extra[k] = String(r[k]);
      }
      await LM.api('/api/admin/products', {
        method: 'POST', headers: auth(),
        body: JSON.stringify({
          name: String(r.name).trim(), category: r.cat, subcategory: r.sub || null,
          price: r.price === '' || r.price == null ? null : Number(r.price),
          old_price: r.old === '' || r.old == null ? null : Number(r.old),
          stock: r.stock === '' || r.stock == null ? null : Number(r.stock),
          sizes, description: String(r.desc || '').trim(), image_url: urls[0] || '', images: urls,
          ...extra,
        }),
      });
      ok++;
    } catch (e) {
      if (e.status === 401) { btn.disabled = false; return logout401(); }
      failed++;
    }
  }
  btn.disabled = false;
  prog.textContent = '';
  LM.toast(failed ? `تم الحفظ ${ok} منتج، وفشل ${failed}` : `تم الحفظ ${ok} منتج بنجاح`);
  bulkPhotos = []; bulkCsv = []; bulkRows = [];
  document.getElementById('bkPhotos').value = ''; document.getElementById('bkCsv').value = '';
  renderBulk();
  document.getElementById('bkHint').textContent = '';
  loadProducts();
}

/* ===== Order details: timeline + notes + contact log ===== */
const STL = { new: 'طلب جديد', confirmed: 'تم التأكيد', shipped: 'تم الشحن', delivered: 'تم التوصيل', returned_shipment: 'مرتجع شحن', returned_customer: 'مرتجع عميل', returned: 'مرتجع', canceled: 'ملغي' };

async function toggleOrderDetail(oid, meta) {
  const row = document.querySelector(`[data-detrow="${oid}"]`);
  if (!row) return;
  if (row.style.display !== 'none') { row.style.display = 'none'; return; }
  row.style.display = '';
  const box = document.getElementById('det-' + oid);
  box.textContent = 'جاري التحميل...';
  try {
    const d = await LM.api('/api/admin/events?order_id=' + oid, { headers: auth() });
    const ev = d.events || [];
    box.innerHTML = `
      <div style="padding:var(--sp-6) var(--sp-4)">
        ${ev.length ? ev.map((e) => `
          <div class="ev ${e.kind === 'status' ? 'ev-status' : e.kind === 'contact' ? 'ev-contact' : ''}">
            ${e.kind === 'status' ? 'الحالة: ' + (STL[e.value] || e.value) : e.kind === 'contact' ? 'تواصل مع العميل: ' + escHtml(e.value) : 'ملاحظة: ' + escHtml(e.value)}
            <div class="who">${escHtml(e.by)} — ${CT(e.created_at)}</div>
          </div>`).join('') : '<div class="tag" style="padding:var(--sp-6)">مفيش سجل لسه.</div>'}
        <div style="display:flex;gap:var(--sp-8);margin-top:var(--sp-10);flex-wrap:wrap">
          <input id="note-${oid}" placeholder="ملاحظة داخلية..." style="flex:2;min-width:var(--size-160);padding:var(--sp-8) var(--sp-12);border-radius:var(--r-10);border:var(--size-1) solid var(--line);background:var(--card);outline:none">
          <button class="btn ghost" style="min-height:var(--size-36)" data-addnote="${oid}">حفظ ملاحظة</button>
        </div>
        ${callLogHtml(oid)}
        <button class="btn ghost" style="min-height:var(--size-36);margin-top:var(--sp-8)" data-print="${oid}">طباعة بوليصة الطلب</button>
      </div>`;
    box.querySelector('[data-addnote]').addEventListener('click', () => addOrderEvent(oid, 'note'));
    const pb = box.querySelector('[data-print]');
    if (pb) pb.addEventListener('click', () => printSlip(oid, meta));
  } catch (e) { if (e.status === 401) return logout401(); box.textContent = 'مش قادرين نحمل السجل.'; }
}

async function addOrderEvent(oid, kind) {
  const inp = document.getElementById((kind === 'note' ? 'note-' : 'contact-') + oid);
  const value = inp.value.trim();
  if (!value) return;
  try {
    await LM.api('/api/admin/events', { method: 'POST', headers: auth(), body: JSON.stringify({ order_id: oid, kind, value }) });
    LM.toast('اتسجلت'); toggleOrderDetail(oid); toggleOrderDetail(oid);
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نسجل'); }
}

/* ===== Customers tab ===== */
async function customerSearch() {
  const phone = document.getElementById('csPhone').value.replace(/[\s-]/g, '');
  const box = document.getElementById('csResult');
  if (!/^01\d{9}$/.test(phone)) { box.innerHTML = '<div class="glass" style="padding:var(--sp-14)" class="tag">اكتبوا رقم موبايل صحيح (11 رقم يبدأ بـ 01).</div>'; return; }
  box.innerHTML = '<div class="glass" style="padding:var(--sp-14)">جاري البحث...</div>';
  try {
    const d = await LM.api('/api/admin/orders?phone=' + encodeURIComponent(phone), { headers: auth() });
    if (!d.orders.length) { box.innerHTML = '<div class="glass" style="padding:var(--sp-14);color:var(--mute)">مفيش طلبات للرقم ده.</div>'; return; }
    const c = d.orders[0];
    box.innerHTML = `
      <div class="glass" style="padding:var(--sp-16)">
        <h3 style="font-size:var(--fs-md);margin-bottom:var(--sp-4)">${escHtml(c.customer_name)} — <a href="tel:${escAttr(c.phone)}" style="color:var(--bur)">${escHtml(c.phone)}</a></h3>
        <div class="tag" style="margin-bottom:var(--sp-12)">${d.total} طلب — آخر محافظة: ${escHtml(c.governorate)}</div>
        ${d.orders.map((o) => `
          <div style="border-top:var(--size-1) solid var(--line);padding:var(--sp-10) 0">
            <div style="display:flex;justify-content:space-between;gap:var(--sp-8);flex-wrap:wrap">
              <b>${o.code}</b><span class="tag">${STL[o.status] || o.status} — ${LM.money(o.total)} — ${CT(o.created_at).slice(0, 10)}</span>
            </div>
            <div class="tag">${(o.items || []).map((i) => `${escHtml(i.name)} ×${i.qty}`).join('، ')}</div>
            <button class="btn ghost" style="min-height:var(--size-32);padding:0 var(--sp-10);font-size:var(--fs-xs);margin-top:var(--sp-6)" data-det="${o.id}">السجل والملاحظات</button>
          </div>
          <div class="ord-detail" data-detrow="${o.id}" style="display:none;border-radius:var(--r-12)"><div id="det-${o.id}">جاري التحميل...</div></div>`).join('')}
      </div>`;
    box.querySelectorAll('[data-det]').forEach((b) => b.addEventListener('click', () => toggleOrderDetail(Number(b.dataset.det))));
  } catch (e) { if (e.status === 401) return logout401(); box.innerHTML = '<div class="glass" style="padding:var(--sp-14)">مش قادرين نبحث الآن.</div>'; }
}

async function loadLeads() {
  const box = document.getElementById('leadsBox');
  try {
    const d = await LM.api('/api/admin/leads', { headers: auth() });
    const open = (d.leads || []).filter((l) => !l.converted);
    document.getElementById('leadsCount').textContent = open.length ? `(${open.length})` : '';
    if (!d.leads.length) { box.textContent = 'مفيش سلات متروكة.'; return; }
    box.innerHTML = d.leads.map((l) => {
      const itemsTxt = (l.items || []).map((i) => `${i.name || ''}${i.code ? ' (' + i.code + ')' : ''} ×${i.qty}`).join('، ');
      const waMsg = 'أهلاً ' + (l.name || 'عميلنا الكريم') + ' من باندا كيدز، لاحظنا أن سلة مشترياتكم لا تزال بانتظاركم' + (itemsTxt ? ': ' + itemsTxt : '') + ' . هل ترغبون في إكمال الطلب؟';
      return `
      <div style="border-top:var(--size-1) solid var(--line);padding:8px 0${l.converted ? ';opacity:.55' : ''}">
        <a href="tel:${escAttr(l.phone)}" style="color:var(--bur);font-weight:var(--fw-semibold)">${escHtml(l.phone)}</a>
        ${l.name ? ' — ' + escHtml(l.name) : ''} — ${LM.money(l.total)}
        ${l.converted ? '' : `<a class="btn ghost" style="min-height:var(--size-28);padding:0 var(--sp-10);font-size:var(--fs-xs);margin-inline-start:var(--sp-8)" target="_blank" rel="noopener" href="https://wa.me/${String(l.phone).replace(/^0/, '20')}?text=${encodeURIComponent(waMsg)}" title="فكّرها بالسلة">فكّرها بالسلة</a>`}
        <div class="tag">${escHtml(itemsTxt)} — ${CT(l.created_at)}${l.converted ? ' — طلبت بعدها ✅' : ''}</div>
      </div>`;
    }).join('');
  } catch (e) { if (e.status === 401) return logout401(); box.textContent = 'مش قادرين نحمل السلات.'; }
}

/* ===== Coupons tab ===== */
async function loadCoupons() {
  const tbl = document.getElementById('couponsTbl');
  try {
    const d = await LM.api('/api/admin/coupons', { headers: auth() });
    if (!d.coupons.length) { tbl.innerHTML = '<tr><td class="empty">مفيش كوبونات — ضيف أول كوبون من الفورم فوق.</td></tr>'; return; }
    const AUD = { all: 'أي عميل', new: 'أول طلب بس', returning: 'طلبت قبل هكذا' };
    tbl.innerHTML = '<tr><th>الكود</th><th>الخصم</th><th>القواعد</th><th>الاستخدام</th><th>الحالة</th><th></th></tr>' + d.coupons.map((c) => `
      <tr>
        <td><b>${escHtml(c.code)}</b>${c.note ? `<div class="tag">${escHtml(c.note)}</div>` : ''}</td>
        <td>${c.kind === 'percent' ? c.value + '%' : LM.money(c.value)}${c.max_discount != null ? `<div class="tag">بحد أقصى ${LM.money(c.max_discount)}</div>` : ''}</td>
        <td class="tag" style="line-height:var(--lh-1p7)">${AUD[c.audience] || AUD.all}<br>${Number(c.per_customer) > 0 ? c.per_customer + ' مرة/عميل' : 'من غير حد للعميل'}${c.max_uses != null ? '<br>إجمالي: ' + c.max_uses : ''}${Number(c.min_order) > 0 ? '<br>أقل طلب: ' + LM.money(c.min_order) : ''}${c.expires_at ? '<br>ينتهي: ' + escHtml(c.expires_at) : ''}</td>
        <td><button class="btn ghost" style="min-height:var(--size-32);padding:0 var(--sp-12);font-size:var(--fs-xs)" data-cpred="${escAttr(c.code)}">${c.used_count || 0}${c.max_uses != null ? ' / ' + c.max_uses : ''}</button></td>
        <td>${c.active ? 'شغال' : 'متوقف'}</td>
        <td style="white-space:nowrap">
          <button class="btn ghost" style="min-height:var(--size-32);padding:0 var(--sp-12);font-size:var(--fs-xs)" data-cptoggle="${escAttr(c.code)}" data-act="${c.active ? 0 : 1}">${c.active ? 'إيقاف' : 'تشغيل'}</button>
          <button class="btn ghost" style="min-height:var(--size-32);padding:0 var(--sp-12);font-size:var(--fs-xs);color:var(--color-danger)" data-cpdel="${escAttr(c.code)}">حذف</button>
        </td>
      </tr>`).join('');
    tbl.querySelectorAll('[data-cptoggle]').forEach((b) => b.addEventListener('click', async () => {
      try { await LM.api('/api/admin/coupons', { method: 'PATCH', headers: auth(), body: JSON.stringify({ code: b.dataset.cptoggle, active: b.dataset.act === '1' }) }); loadCoupons(); }
      catch (e) { if (e.status === 401) return logout401(); }
    }));
    tbl.querySelectorAll('[data-cpdel]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await askOk('حذف الكوبون ' + b.dataset.cpdel + '؟'))) return;
      try { await LM.api('/api/admin/coupons?code=' + encodeURIComponent(b.dataset.cpdel), { method: 'DELETE', headers: auth() }); loadCoupons(); }
      catch (e) { if (e.status === 401) return logout401(); }
    }));
    tbl.querySelectorAll('[data-cpred]').forEach((b) => b.addEventListener('click', async () => {
      const panel = document.getElementById('redPanel');
      panel.style.display = '';
      document.getElementById('redCode').textContent = b.dataset.cpred;
      const rt = document.getElementById('redTbl');
      rt.innerHTML = '<tr><td class="loading">جاري التحميل...</td></tr>';
      try {
        const rd = await LM.api('/api/admin/coupons?redemptions=' + encodeURIComponent(b.dataset.cpred), { headers: auth() });
        const RST = { applied: 'طلب شغال', consumed: 'اتوصّل', canceled: 'اتلغى' };
        rt.innerHTML = rd.redemptions.length
          ? '<tr><th>الطلب</th><th>العميل</th><th>الموبايل</th><th>الخصم</th><th>الحالة</th><th>التاريخ</th></tr>' + rd.redemptions.map((r) => `<tr><td>${escHtml(r.order_code || '—')}</td><td>${escHtml(r.name || '—')}</td><td>${escHtml(r.phone)}</td><td>${LM.money(r.discount)}</td><td>${RST[r.status] || r.status}</td><td class="tag">${CT(r.created_at)}</td></tr>`).join('')
          : '<tr><td class="empty">لسه محدش استخدم الكوبون ده.</td></tr>';
      } catch (e) { if (e.status === 401) return logout401(); rt.innerHTML = '<tr><td class="empty">مش قادرين نحمل الاستخدامات.</td></tr>'; }
    }));
  } catch (e) { if (e.status === 401) return logout401(); tbl.innerHTML = '<tr><td class="empty">مش قادرين نحمل الكوبونات.</td></tr>'; }
}

async function addCoupon() {
  const code = document.getElementById('cpCode').value.trim();
  const value = Number(document.getElementById('cpValue').value);
  if (!code || !value) { LM.toast('اكتبوا الكود والقيمة'); return; }
  const body = {
    code, kind: document.getElementById('cpKind').value, value,
    audience: document.getElementById('cpAudience').value,
    per_customer: document.getElementById('cpPer').value,
    max_uses: document.getElementById('cpMaxUses').value,
    min_order: document.getElementById('cpMinOrder').value,
    max_discount: document.getElementById('cpMaxDisc').value,
    expires_at: document.getElementById('cpExpiry').value,
    note: document.getElementById('cpNote').value.trim(),
  };
  try {
    await LM.api('/api/admin/coupons', { method: 'POST', headers: auth(), body: JSON.stringify(body) });
    LM.toast('الكوبون اتضاف'); document.getElementById('cpCode').value = ''; document.getElementById('cpValue').value = ''; document.getElementById('cpNote').value = '';
    loadCoupons();
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نضيف الكوبون'); }
}

/* ===== Shipping tab ===== */
async function loadShipping() {
  const grid = document.getElementById('shipGrid');
  try {
    const st = await LM.api('/api/admin/settings', { headers: auth() });
    const mn = document.getElementById('shipDelMin'), mx = document.getElementById('shipDelMax');
    if (mn && (st.settings || {}).delivery_min_days !== undefined) mn.value = st.settings.delivery_min_days;
    if (mx && (st.settings || {}).delivery_max_days !== undefined) mx.value = st.settings.delivery_max_days;
  } catch {}
  try {
    const d = await LM.api('/api/admin/shipping', { headers: auth() });
    const have = new Map((d.shipping || []).map((r) => [r.governorate, r]));
    const names = [...(LM.GOVS || []), ...[...have.keys()].filter((g) => !(LM.GOVS || []).includes(g))];
    grid.innerHTML = names.map((g) => { const r = have.get(g); return `
      <div class="cell"><label>${escHtml(g)}</label><input type="number" min="0" max="1000" data-gov="${escAttr(g)}" value="${r ? r.fee : ''}" placeholder="غير محدد">
      <label class="tag" style="display:flex;align-items:center;gap:var(--sp-6);margin-top:var(--sp-6);cursor:pointer"><input type="checkbox" data-gov-on="${escAttr(g)}" ${!r || Number(r.active) ? 'checked' : ''}> التوصيل مفتوح</label></div>`; }).join('');
  } catch (e) { if (e.status === 401) return logout401(); grid.innerHTML = '<div class="tag">مش قادرين نحمل الأسعار.</div>'; }
}

async function saveShipping() {
  const fees = {}, active = {};
  document.querySelectorAll('#shipGrid [data-gov]').forEach((i) => { if (i.value.trim() !== '') fees[i.dataset.gov] = Number(i.value) || 0; });
  document.querySelectorAll('#shipGrid [data-gov-on]').forEach((i) => { if (i.checked === false || i.dataset.touched || (i.closest('.cell').querySelector('[data-gov]') || {}).value) active[i.dataset.govOn] = i.checked ? 1 : 0; });
  let mn = parseInt(document.getElementById('shipDelMin').value, 10); if (!Number.isFinite(mn) || mn < 0) mn = 0; mn = Math.min(30, mn);
  let mx = parseInt(document.getElementById('shipDelMax').value, 10); if (!Number.isFinite(mx) || mx < mn) mx = mn; mx = Math.min(30, mx);
  try {
    await LM.api('/api/admin/shipping', { method: 'PUT', headers: auth(), body: JSON.stringify({ fees, active }) });
    await LM.api('/api/admin/settings', { method: 'PUT', headers: auth(), body: JSON.stringify({ delivery_min_days: String(mn), delivery_max_days: String(mx) }) });
    LM.toast('إعدادات الشحن تم الحفظ');
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحفظ'); }
}

/* ===== Staff tab ===== */
async function loadStaff() {
  const tbl = document.getElementById('staffTbl');
  try {
    const d = await LM.api('/api/admin/staff', { headers: auth() });
    if (!d.staff.length) { tbl.innerHTML = '<tr><td class="empty">مفيش موظفين لسه — ضيف أول موظف من الفورم فوق.</td></tr>'; return; }
    tbl.innerHTML = '<tr><th>المستخدم</th><th>الدور</th><th>الحالة</th><th></th></tr>' + d.staff.map((m) => `
      <tr>
        <td><b style="direction:ltr;display:inline-block">${escHtml(m.username)}</b>${m.display_name ? `<div class="tag">${escHtml(m.display_name)}</div>` : ''}</td>
        <td>${m.role === 'owner' ? 'مالك' : m.role === 'products' ? 'منتجات' : m.role === 'vendor' ? 'تاجر' : 'طلبات'}${m.role === 'vendor' ? `<div class="tag">عمولة باندا كيدز: ${m.commission_pct != null ? m.commission_pct : 15}%${m.commission_pct == null ? ' (افتراضي)' : ''} <a href="#" data-comm="${escAttr(m.username)}" data-cur="${m.commission_pct != null ? m.commission_pct : ''}" style="color:var(--bur)">تعديل</a></div>` : ''}</td>
        <td>${m.active ? 'شغال' : 'موقوف'}${m.must_change_password ? '<div class="tag" style="color:var(--color-xb3541e)">لسه مغيّرش كلمة السر المؤقتة</div>' : ''}</td>
        <td style="white-space:nowrap">
          <button class="btn ghost" style="min-height:var(--size-32);padding:0 var(--sp-12);font-size:var(--fs-xs)" data-sttoggle="${escAttr(m.username)}" data-act="${m.active ? 0 : 1}">${m.active ? 'إيقاف' : 'تشغيل'}</button>
          <button class="btn ghost" style="min-height:var(--size-32);padding:0 var(--sp-12);font-size:var(--fs-xs);color:var(--color-danger)" data-stdel="${escAttr(m.username)}">حذف</button>
        </td>
      </tr>`).join('');
    tbl.querySelectorAll('[data-sttoggle]').forEach((b) => b.addEventListener('click', async () => {
      try { await LM.api('/api/admin/staff', { method: 'PATCH', headers: auth(), body: JSON.stringify({ username: b.dataset.sttoggle, active: b.dataset.act === '1' }) }); loadStaff(); }
      catch (e) { if (e.status === 401) return logout401(); }
    }));
    tbl.querySelectorAll('[data-comm]').forEach((b) => b.addEventListener('click', async (e) => {
      e.preventDefault();
      const v = prompt(`عمولة باندا كيدز الجديدة للتاجر ${b.dataset.comm} (%) — اتركها فاضية ترجع للافتراضي 15%:`, b.dataset.cur);
      if (v === null) return;
      try { await LM.api('/api/admin/staff', { method: 'PATCH', headers: auth(), body: JSON.stringify({ username: b.dataset.comm, commission_pct: v.trim() }) }); LM.toast('العمولة اتحدثت'); loadStaff(); }
      catch (e2) { if (e2.status === 401) return logout401(); LM.toast('قيمة العمولة مش مقبولة'); }
    }));
    tbl.querySelectorAll('[data-stdel]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await askOk('حذف الموظف ' + b.dataset.stdel + ' نهائي؟'))) return;
      try { await LM.api('/api/admin/staff?username=' + encodeURIComponent(b.dataset.stdel), { method: 'DELETE', headers: auth() }); loadStaff(); }
      catch (e) { if (e.status === 401) return logout401(); }
    }));
  } catch (e) { if (e.status === 401) return logout401(); tbl.innerHTML = '<tr><td class="empty">مش قادرين نحمل الموظفين.</td></tr>'; }
}

async function addStaff() {
  const username = document.getElementById('stUser').value.trim();
  const password = document.getElementById('stPass').value;
  const roleVal = document.getElementById('stRole').value;
  const displayName = document.getElementById('stShop').value.trim();
  const commissionPct = document.getElementById('stComm').value.trim();
  if (username.length < 3) { LM.toast('اسم المستخدم قصير'); return; }
  if (password.length < 8) { LM.toast('كلمة السر ٨ حروف على الأقل'); return; }
  try {
    await LM.api('/api/admin/staff', { method: 'POST', headers: auth(), body: JSON.stringify({ username, password, role: roleVal, display_name: displayName }) });
    LM.toast(roleVal === 'vendor' ? 'التاجر اتضاف — اديله بيانات الدخول بنفسك، وأول دخلة هيطلب منه كلمة سر جديدة' : 'الموظف اتضاف — شارك بيانات الدخول معاه');
    document.getElementById('stUser').value = ''; document.getElementById('stPass').value = ''; document.getElementById('stShop').value = ''; document.getElementById('stComm').value = '';
    loadStaff();
  } catch (e) {
    if (e.status === 401) return logout401();
    LM.toast(e.status === 409 ? 'اسم المستخدم ده موجود' : 'مش قادرين نضيف الموظف');
  }
}

/* ===== Store announcement bar (owner) ===== */
async function loadAnnouncement() {
  try {
    const d = await LM.api('/api/admin/settings', { headers: auth() });
    document.getElementById('anText').value = (d.settings || {}).announcement || '';
    document.getElementById('anLink').value = (d.settings || {}).announcement_link || '';
    document.getElementById('anFree').value = (d.settings || {}).free_shipping_over || '';
    const pxM = document.getElementById('pxMeta'); if (pxM) pxM.value = (d.settings || {}).pixel_meta || '';
    const pxT = document.getElementById('pxTiktok'); if (pxT) pxT.value = (d.settings || {}).pixel_tiktok || '';
    const ipA = document.getElementById('ipAddr'); if (ipA) ipA.value = (d.settings || {}).instapay_ipa || '';
    const ipL = document.getElementById('ipLink'); if (ipL) ipL.value = (d.settings || {}).instapay_link || '';
    for (const [id, k] of [['ctAddr', 'contact_address'], ['ctPhone', 'contact_phone'], ['ctEmail', 'contact_email']]) { const el = document.getElementById(id); if (el) el.value = (d.settings || {})[k] || ''; }
    const xpE = document.getElementById('xpEnabled'); if (xpE) xpE.checked = (d.settings || {}).xpay_enabled === '1';
    const ipE = document.getElementById('ipEnabled'); if (ipE) ipE.checked = (d.settings || {}).instapay_enabled === '1';
  } catch (e) { if (e.status === 401) return logout401(); }
}
async function savePixels() {
  const st = document.getElementById('pxStatus');
  try {
    await LM.api('/api/admin/settings', { method: 'PUT', headers: auth(), body: JSON.stringify({ pixel_meta: document.getElementById('pxMeta').value.trim(), pixel_tiktok: document.getElementById('pxTiktok').value.trim() }) });
    LM.toast('البكسلات تم الحفظ');
    if (st) st.textContent = 'تم الحفظ — الأحداث ستبدأ تتبعت للزائرين الجدد من أول تحميل للصفحة.';
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحفظ'); }
}
async function saveContact() {
  const st = document.getElementById('ctStatus');
  const v = (id) => document.getElementById(id).value.trim().slice(0, 200);
  const email = v('ctEmail'), phone = v('ctPhone');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { LM.toast('الإيميل مش مظبوط'); return; }
  if (phone && !/^[+\d][\d\s-]{6,19}$/.test(phone)) { LM.toast('رقم الموبايل مش مظبوط'); return; }
  try {
    await LM.api('/api/admin/settings', { method: 'PUT', headers: auth(), body: JSON.stringify({ contact_address: v('ctAddr'), contact_phone: phone, contact_email: email }) });
    LM.toast('تم الحفظ');
    if (st) st.textContent = 'تم الحفظ. هيظهر في أسفل الموقع خلال دقيقة تقريبا.';
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحفظ'); }
}
async function saveXpay() {
  const st = document.getElementById('xpStatus');
  try {
    const on = document.getElementById('xpEnabled').checked;
    await LM.api('/api/admin/settings', { method: 'PUT', headers: auth(), body: JSON.stringify({ xpay_enabled: on ? '1' : '0' }) });
    LM.toast('تم الحفظ');
    if (st) st.textContent = on ? 'متفعّل. هيظهر للعملاء أول ما مفاتيح XPay تتضاف على السيرفر.' : 'مقفول — العملاء بيشوفوا الكاش عند الاستلام (وإنستاباي لو متفعّل).';
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحفظ'); }
}
async function saveInstapay() {
  const st = document.getElementById('ipStatus');
  try {
    const link = document.getElementById('ipLink').value.trim();
    if (link && !/^https:\/\/ipn\.eg\//.test(link)) { LM.toast('الرابط لازم يبدأ بـ https://ipn.eg/ — انسخيه من تطبيق إنستاباي'); return; }
    await LM.api('/api/admin/settings', { method: 'PUT', headers: auth(), body: JSON.stringify({ instapay_ipa: document.getElementById('ipAddr').value.trim(), instapay_link: link, instapay_enabled: document.getElementById('ipEnabled').checked ? '1' : '0' }) });
    LM.toast('إعدادات إنستاباي تم الحفظ');
    if (st) st.textContent = document.getElementById('ipEnabled').checked ? 'إنستاباي شغال الآن في صفحة الطلب للعملاء.' : 'إنستاباي مقفول — العملاء بيشوفوا كاش عند الاستلام بس.';
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحفظ'); }
}
async function saveAnnouncement() {
  try {
    await LM.api('/api/admin/settings', { method: 'PUT', headers: auth(), body: JSON.stringify({ announcement: document.getElementById('anText').value.trim(), announcement_link: document.getElementById('anLink').value.trim(), free_shipping_over: document.getElementById('anFree').value === '' ? 0 : Number(document.getElementById('anFree').value) }) });
    LM.toast('الإعلان تم الحفظ');
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحفظ'); }
}

/* ===== Orders CSV export ===== */
async function exportCsv(type, params) {
  try {
    const qs = new URLSearchParams({ type, ...(params || {}) }).toString();
    const r = await fetch('/api/admin/exports?' + qs, { headers: auth() });
    if (r.status === 401) return logout401();
    if (!r.ok) throw new Error('x');
    const blob = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `panda-${type}-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    LM.toast('الملف اتنزّل');
  } catch { LM.toast('مش قادرين نصدّر'); }
}
function exportOrders() { return exportCsv('orders', { status: orderFilter || '', q: orderSearch || '' }); }
function addExportButtons() {
  const mk = (id, label, fn, host, where) => {
    if (document.getElementById(id) || !host) return;
    const b = document.createElement('button');
    b.id = id; b.className = 'btn ghost'; b.textContent = label; b.style.cssText = 'min-height:var(--size-36);font-size:var(--fs-13);padding:0 var(--sp-14);margin:0;display:inline-flex;width:auto';
    b.addEventListener('click', fn);
    let bar = host.querySelector(':scope>.adm-tools');
    if (!bar) { bar = document.createElement('div'); bar.className = 'adm-tools'; host.insertBefore(bar, host.firstChild); }
    bar.appendChild(b);
  };
  const sec = (id) => document.getElementById('tab-' + id);
  if (role === 'owner' || role === 'products' || role === 'vendor') mk('exProducts', 'تصدير المنتجات (Excel/CSV)', () => exportCsv('products', { q: (document.getElementById('pSearch')?.value || '').trim() }), sec('products'));
  if (role === 'owner' || role === 'orders') mk('exCustomers', 'تصدير العملاء (Excel/CSV)', () => exportCsv('customers'), sec('customers'));
  if (role === 'owner') {
    mk('exSettle', 'تصدير دفعات التجار (Excel/CSV)', () => exportCsv('settlements'), sec('vendors'));
    mk('exVendors', 'تصدير كشوف حسابات التجار (Excel/CSV)', () => exportCsv('vendors'), sec('vendors'));
    mk('exExpenses', 'تصدير المصروفات (Excel/CSV)', () => exportCsv('expenses'), sec('expenses'));
  }
}

/* ===== WhatsApp status update to customer ===== */
function waStatusLink(phone, code, name) {
  const p = String(phone).replace(/[\s-]/g, '').replace(/^0/, '20');
  const msg = `أهلاً ${name || 'عميلنا الكريم'}، من Panda Kids Store.\nطلبكم ${code} قيد المتابعة. يمكنكم الاطلاع على حالته من صفحة تتبع الطلب: ${location.origin}/track.html\nلأي استفسار يرجى الرد على هذه الرسالة.`;
  return `https://wa.me/${p}?text=${encodeURIComponent(msg)}`;
}

/* ===== Telegram order notifications (owner) ===== */
async function loadTelegramStatus() {
  const el = document.getElementById('tgStatus');
  try {
    const d = await LM.api('/api/admin/telegram', { headers: auth() });
    el.textContent = d.has_token
      ? (d.chat_id ? `شغال ✅ — رقم المحادثة ${d.chat_id}` : 'التوكن محفوظ — ابعت أي رسالة للبوت وبعدين دوس "قراءة رقم المحادثة"')
      : 'لسه مفيش توكن محفوظ.';
  } catch (e) { if (e.status === 401) return logout401(); }
}
async function saveTelegramToken() {
  const t = document.getElementById('tgToken').value.trim();
  if (!t) { LM.toast('اكتبوا التوكن الأول'); return; }
  try {
    await LM.api('/api/admin/settings', { method: 'PUT', headers: auth(), body: JSON.stringify({ telegram_bot_token: t }) });
    document.getElementById('tgToken').value = '';
    LM.toast('التوكن تم الحفظ'); loadTelegramStatus();
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحفظ'); }
}
async function detectTelegramChat() {
  const el = document.getElementById('tgStatus');
  el.textContent = 'بندور على رسايل للبوت...';
  try {
    const d = await LM.api('/api/admin/telegram', { method: 'POST', headers: auth(), body: JSON.stringify({ action: 'detect' }) });
    if (d.ok) { el.textContent = `شغال ✅ — رقم المحادثة ${d.chat_id}`; LM.toast('اتربط البوت'); }
    else if (d.error === 'no messages yet') el.textContent = 'مفيش رسايل لسه — افتح تيليجرام وابعت أي رسالة للبوت، وبعدين دوس هنا مجددًا.';
    else el.textContent = 'التليجرام رفض التوكن — تأكد منه.';
  } catch (e) { if (e.status === 401) return logout401(); el.textContent = 'مش قادرين نوصل لتيليجرام الآن.'; }
}
async function testTelegram() {
  try {
    await LM.api('/api/admin/telegram', { method: 'POST', headers: auth(), body: JSON.stringify({ action: 'test' }) });
    LM.toast('الرسالة التجريبية اتبعتت ✅');
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('الإرسال فشل — راجع الإعدادات'); }
}

/* ===== Printable packing slip ===== */
function printSlip(oid, meta) {
  const tr = document.querySelector(`[data-det="${oid}"]`)?.closest('tr');
  if (!tr) return;
  const cells = tr.querySelectorAll('td');
  const w = window.open('', '_blank');
  w.document.write(`<html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>بوليصة ${meta?.code || oid}</title>
  <style>body{font-family:sans-serif;padding:var(--sp-24);max-width:var(--size-600);margin:auto}h1{font-size:var(--fs-20)}table{width:100%;border-collapse:collapse;margin-top:var(--sp-12)}td,th{border:var(--size-1) solid var(--color-x999);padding:var(--sp-8);text-align:right;font-size:var(--fs-sm)}.t{font-size:var(--fs-xs);color:var(--color-x555)}</style></head>
  <body><h1>Panda Kids Store — بوليصة طلب</h1>
  <div class="t">رقم الطلب: <b style="direction:ltr;display:inline-block">${meta?.code || ''}</b></div>
  <div class="t">المستلم: ${cells[1]?.innerText.replace(/\n/g, ' — ') || ''}</div>
  ${meta && meta.lat && meta.lng ? `<div class="t">📍 https://maps.google.com/?q=${meta.lat},${meta.lng}</div>` : ''}
  ${meta && meta.delivery_window && meta.delivery_window !== 'أي وقت' ? `<div class="t">🕐 الميعاد المفضل: ${meta.delivery_window}</div>` : ''}
  <table><tr><th>المنتجات</th><th>الإجمالي</th></tr>
  <tr><td>${cells[2]?.innerText.replace(/\n/g, '<br>') || ''}</td><td>${cells[3]?.innerText.replace(/\n/g, '<br>') || ''}</td></tr></table>
  <p class="t">الدفع عند الاستلام — واتساب المتجر: —</p>
  <script>window.print()</scr` + `ipt></body></html>`);
  w.document.close();
}

/* ===== Inventory tab ===== */
async function loadInventory() {
  const tbl = document.getElementById('invTbl');
  if (!tbl) return;
  try {
    const d = await LM.api('/api/admin/inventory', { headers: auth() });
    const rows = d.products || [];
    const warn = document.getElementById('invWarn');
    const over = rows.filter((r) => r.stock != null && Number(r.pending) > Number(r.stock));
    warn.innerHTML = over.length ? `<div class="glass" style="padding:var(--sp-12) var(--sp-16);margin-bottom:var(--sp-12);border:var(--size-1) solid var(--bur)">⚠️ طلبات معلّقة أكتر من المخزون في: ${over.map((r) => escHtml(r.name)).join('، ')} — راجع المخزون قبل ما توصّل.</div>` : '';
    if (!rows.length) { tbl.innerHTML = '<tr><td class="tag">مفيش منتجات نشطة.</td></tr>'; return; }
    tbl.innerHTML = '<tr><th>المنتج</th><th>المخزون</th><th>معلّق في طلبات</th><th>المتاح فعليًا</th><th></th></tr>' + rows.map((r) => {
      const stock = r.stock == null ? '—' : Number(r.stock);
      const avail = r.stock == null ? '—' : Number(r.stock) - Number(r.pending);
      const danger = r.stock != null && Number(avail) < 0;
      return `<tr>
        <td>${escHtml(r.name)}</td>
        <td>${stock}</td>
        <td>${Number(r.pending) || 0}</td>
        <td style="${danger ? 'color:var(--color-danger);font-weight:var(--fw-bold)' : ''}">${avail}</td>
        <td><button class="btn ghost" style="min-height:var(--size-30);padding:0 var(--sp-10);font-size:var(--fs-xs)" data-invm="${r.id}" data-invn="${escAttr(r.name)}">حركة المخزون</button></td>
      </tr>`;
    }).join('');
    tbl.querySelectorAll('[data-invm]').forEach((b) => b.addEventListener('click', () => loadMovements(Number(b.dataset.invm), b.dataset.invn)));
  } catch (e) { if (e.status === 401) return logout401(); tbl.innerHTML = '<tr><td class="tag">مش قادرين نحمل المخزون.</td></tr>'; }
}
async function loadMovements(pid, name) {
  const box = document.getElementById('invMovesBox');
  const list = document.getElementById('invMoves');
  document.getElementById('invMovesTitle').textContent = 'حركة المخزون: ' + name;
  box.style.display = ''; list.innerHTML = '<div class="tag">جاري التحميل...</div>';
  try {
    const d = await LM.api('/api/admin/inventory?product_id=' + pid, { headers: auth() });
    const ms = d.movements || [];
    list.innerHTML = ms.length ? ms.map((m) => `
      <div style="border-top:var(--size-1) solid var(--line);padding:var(--sp-8) 0" class="tag">
        <b style="color:${m.delta < 0 ? 'var(--color-danger)' : 'var(--color-success-deep)'}">${m.delta > 0 ? '+' : ''}${m.delta}</b>
        — ${m.reason === 'delivered' ? 'اتسلّم الطلب' : m.reason.startsWith('reverted_') ? 'الطلب اترجع من التسليم إلى ' + (STL[m.reason.slice(9)] || m.reason.slice(9)) : escHtml(m.reason)}
        ${m.note ? ' — ' + escHtml(m.note) : ''}${m.by ? ' — بواسطة ' + escHtml(m.by) : ''} — ${CT(m.created_at)}
      </div>`).join('') : '<div class="tag">لسه مفيش حركة مخزون للمنتج ده.</div>';
    box.scrollIntoView({ behavior: 'smooth' });
  } catch (e) { if (e.status === 401) return logout401(); list.innerHTML = '<div class="tag">مش قادرين نحمل الحركة.</div>'; }
}

/* ===== Banners tab ===== */
async function uploadImageInput(input) {
  const f = input.files && input.files[0];
  if (!f) return '';
  const dataUrl = await resizeImage(f);
  const up = await LM.api('/api/admin/upload', { method: 'POST', headers: auth(), body: JSON.stringify({ data: dataUrl.split(',')[1], content_type: 'image/jpeg' }) });
  return up.url;
}
async function addBanner() {
  const btn = document.getElementById('bnAdd');
  const img = document.getElementById('bnImg');
  if (!img.files || !img.files[0]) return LM.toast('اختار صورة البنر الأول');
  btn.disabled = true; btn.textContent = 'جاري الرفع...';
  try {
    const image = await uploadImageInput(img);
    const image_mobile = await uploadImageInput(document.getElementById('bnImgM'));
    await LM.api('/api/admin/banners', {
      method: 'POST', headers: auth(),
      body: JSON.stringify({
        image, image_mobile: image_mobile || undefined,
        headline: document.getElementById('bnHead').value, sub: document.getElementById('bnSub').value,
        btn_text: document.getElementById('bnBtn').value, btn_link: document.getElementById('bnLink').value,
        start_at: document.getElementById('bnStart').value || undefined, end_at: document.getElementById('bnEnd').value || undefined,
        sort: Number(document.getElementById('bnSort').value) || 0,
      }),
    });
    LM.toast('البنر اتضاف');
    ['bnImg', 'bnImgM', 'bnHead', 'bnSub', 'bnBtn', 'bnLink', 'bnStart', 'bnEnd'].forEach((id) => { document.getElementById(id).value = ''; });
    loadBanners();
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('البنر متضافش — جرب مجددًا'); }
  btn.disabled = false; btn.textContent = 'إضافة البنر';
}
async function loadBanners() {
  const box = document.getElementById('bnList');
  if (!box) return;
  try {
    const d = await LM.api('/api/admin/banners', { headers: auth() });
    const bs = d.banners || [];
    if (!bs.length) { box.innerHTML = '<div class="glass tag" style="padding:var(--sp-14)">مفيش بنرات — الصفحة الرئيسية بتعرض البنر الافتراضي بتاع باندا كيدز.</div>'; return; }
    box.innerHTML = bs.map((b) => `
      <div class="glass" style="padding:var(--sp-12) var(--sp-14);margin-bottom:var(--sp-10);${b.active ? '' : 'opacity:.55'}">
        <div style="display:flex;gap:var(--sp-10);align-items:center;flex-wrap:wrap">
          <img src="${escAttr(b.image)}" style="width:var(--size-86);height:var(--size-48);object-fit:cover;border-radius:var(--r-10)" alt="">
          <div style="flex:1;min-width:var(--size-150)">
            <b>${escHtml(b.headline || '(من غير عنوان)')}</b>
            <div class="tag">${escHtml(b.btn_text || '')} ← <span style="direction:ltr;display:inline-block">${escHtml(b.btn_link || 'shop.html')}</span></div>
            <div class="tag">${b.start_at ? 'من ' + escHtml(b.start_at) : 'من أي وقت'} — ${b.end_at ? 'لـ ' + escHtml(b.end_at) : 'من غير نهاية'} — ترتيب ${b.sort}</div>
          </div>
          <div style="display:flex;gap:var(--sp-6);flex-wrap:wrap">
            <button class="btn ghost" style="min-height:var(--size-32);padding:0 var(--sp-12);font-size:var(--fs-xs)" data-bntoggle="${b.id}" data-act="${b.active ? 0 : 1}">${b.active ? 'أوقفي' : 'شغّلي'}</button>
            <button class="btn ghost" style="min-height:var(--size-32);padding:0 var(--sp-12);font-size:var(--fs-xs)" data-bndel="${b.id}">احذف</button>
          </div>
        </div>
      </div>`).join('');
    box.querySelectorAll('[data-bntoggle]').forEach((x) => x.addEventListener('click', async () => {
      try { await LM.api('/api/admin/banners', { method: 'PATCH', headers: auth(), body: JSON.stringify({ id: Number(x.dataset.bntoggle), active: x.dataset.act === '1' }) }); loadBanners(); } catch (e) { if (e.status === 401) logout401(); }
    }));
    box.querySelectorAll('[data-bndel]').forEach((x) => x.addEventListener('click', async () => {
      try { await LM.api('/api/admin/banners?id=' + x.dataset.bndel, { method: 'DELETE', headers: auth() }); loadBanners(); } catch (e) { if (e.status === 401) logout401(); }
    }));
  } catch (e) { if (e.status === 401) return logout401(); box.innerHTML = '<div class="glass tag" style="padding:var(--sp-14)">مش قادرين نحمل البنرات.</div>'; }
}

/* ===== customers (keyed by phone from guest orders) ===== */
async function loadSocial() {
  const box = document.getElementById('socList'); if (!box) return;
  try {
    const d = await LM.api('/api/admin/customers?social=1', { headers: auth() });
    const a = d.accounts || [];
    document.getElementById('socCount').textContent = a.length ? '(' + a.length + ')' : '';
    if (!a.length) { box.textContent = 'لا توجد حسابات بعد.'; return; }
    box.innerHTML = a.map((u) => `<div style="border:var(--size-1) solid var(--line);border-radius:var(--r-10);padding:var(--sp-10);margin-bottom:var(--sp-8);display:flex;gap:var(--sp-10);align-items:flex-start">
      ${u.picture ? `<img src="${escHtml(u.picture)}" alt="" width="44" height="44" referrerpolicy="no-referrer" style="border-radius:50%;flex:none">` : ''}
      <div style="font-size:var(--fs-12p5);line-height:1.7"><b>${escHtml(u.name || '—')}</b> <span class="tag">${u.provider === 'google' ? 'Google' : u.provider === 'email' ? 'بريد' : escHtml(u.provider)}</span><br>
      <span style="direction:ltr;display:inline-block">${escHtml(u.email || '—')}</span>${u.provider === 'google' ? (u.email_verified ? ' (مؤكد)' : ' (غير مؤكد)') : ''}<br>
      ${u.given_name || u.family_name ? 'الاسم: ' + escHtml((u.given_name || '') + ' ' + (u.family_name || '')) + '<br>' : ''}${u.locale ? 'اللغة: ' + escHtml(u.locale) + '<br>' : ''}
      ${(() => { let d = null; try { d = u.delivery_json ? JSON.parse(u.delivery_json) : null; } catch (e) { /* ignore */ } const fmtA = (d) => escHtml([d.name, d.phone, d.gov, d.city, d.addr, d.bld && 'عمارة ' + d.bld, d.floor && 'الدور ' + d.floor, d.apt && 'شقة ' + d.apt, d.landmark].filter(Boolean).join('، ')); let w = null; try { w = u.work_json ? JSON.parse(u.work_json) : null; } catch (e) { /* ignore */ } const hs = (u.address_history || []).map((h) => { let o = null, n = null; try { o = h.old_json ? JSON.parse(h.old_json) : null; n = h.new_json ? JSON.parse(h.new_json) : null; } catch (e) { /* ignore */ } return '<div class="tag" style="margin-top:var(--sp-4)">' + escHtml(String(h.at || '').slice(0, 16)) + ' UTC | ' + (h.label === 'work' ? 'العمل' : 'البيت') + ' | ' + ({ add: 'إضافة', edit: 'تعديل', delete: 'حذف' }[h.action] || h.action) + (o ? '<br>قبل: ' + fmtA(o) : '') + (n ? '<br>بعد: ' + fmtA(n) : '') + '</div>'; }).join(''); const workHtml = w && (w.addr || w.phone) ? '<div style="margin:var(--sp-4) 0;padding:var(--sp-6) var(--sp-8);background:var(--slotbg);border-radius:var(--r-10)"><b>عنوان العمل:</b> ' + fmtA(w) + '</div>' : ''; const histHtml = hs ? '<details style="margin:var(--sp-4) 0"><summary class="tag" style="cursor:pointer">سجل تغييرات العناوين (' + (u.address_history || []).length + ')</summary>' + hs + '</details>' : ''; return (d && (d.addr || d.phone) ? '<div style="margin:var(--sp-4) 0;padding:var(--sp-6) var(--sp-8);background:var(--slotbg);border-radius:var(--r-10)"><b>عنوان البيت:</b> ' + escHtml([d.name, d.phone, d.gov, d.city, d.addr, d.bld && 'عمارة ' + d.bld, d.floor && 'الدور ' + d.floor, d.apt && 'شقة ' + d.apt, d.landmark].filter(Boolean).join('، ')) + (d.pin ? ' · <a href="https://www.google.com/maps?q=' + encodeURIComponent(d.pin.lat + ',' + d.pin.lng) + '" target="_blank" rel="noopener">الموقع على الخريطة</a>' : '') + '</div>' : '<span class="tag">لا توجد بيانات توصيل محفوظة</span><br>') + workHtml + histHtml; })()}
      التسجيل: ${escHtml(u.created || '')} · آخر دخول: ${escHtml(u.last_login || '')} · مرات الدخول: ${u.login_count || 0} · الطلبات: ${u.orders_count || 0}</div></div>`).join('');
  } catch { box.textContent = 'مش قادرين نجيب الحسابات.'; }
}
async function loadCustomers() {
  loadSocial();
  const box = document.getElementById('custList');
  loadBlocks();
  try {
    const d = await LM.api('/api/admin/customers', { headers: auth() });
    document.getElementById('custCount').textContent = `(${d.customers.length})`;
    if (!d.customers.length) { box.textContent = 'لسه مفيش عملاء.'; return; }
    const bulk = role === 'owner' ? `<div class="cust-bulk" style="display:flex;align-items:center;gap:var(--sp-10);flex-wrap:wrap;margin-bottom:var(--sp-10);padding-bottom:var(--sp-8);border-bottom:var(--size-1) solid var(--line)"><label style="display:flex;align-items:center;gap:var(--sp-6);font-size:var(--fs-sm)"><input type="checkbox" id="custAll" style="width:var(--size-20,20px);height:var(--size-20,20px);accent-color:var(--bur)"> تحديد الكل</label><span class="tag" id="custSelN"></span><button class="btn ghost" id="custDel" style="display:none;min-height:var(--size-36);padding:0 var(--sp-14);font-size:var(--fs-13);color:var(--color-danger);margin-inline-start:auto"></button></div>` : '';
    box.innerHTML = bulk + d.customers.map((c) => `
      <div class="cust-row" data-cid="${c.id}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:var(--sp-8)">
          ${role === 'owner' ? `<input type="checkbox" class="cust-sel" data-sid="${c.id}" aria-label="تحديد" onclick="event.stopPropagation()" style="flex:0 0 auto;width:var(--size-20,20px);height:var(--size-20,20px);accent-color:var(--bur)">` : ''}
          <b style="font-size:var(--fs-sm);flex:1">${escHtml(c.name || 'بدون اسم')} ${c.registered ? '' : '<span class="tag">ضيف</span>'} ${c.blocked ? '<span class="tag" style="color:var(--color-xb3261e);font-weight:var(--fw-bold)">🚫 محظور</span>' : ''}</b>
          <a href="tel:${escAttr(c.phone)}" style="color:var(--bur);direction:ltr" onclick="event.stopPropagation()">${escHtml(c.phone)}</a>
        </div>
        <div class="tag"><a href="#" data-c360="${c.id}" data-phone="${escAttr(c.phone)}" style="color:var(--bur);font-weight:700">ملف العميل 360</a> · ${c.orders_count} طلب · ${c.addresses_count} عنوان${role === 'owner' ? ` · <a href="#" data-blk="${escAttr(c.phone)}" data-bname="${escAttr(c.name || '')}" data-isblk="${c.blocked ? 1 : 0}" style="color:var(--color-xb3261e)" onclick="event.stopPropagation()">${c.blocked ? 'فك الحظر' : 'حظر العميل'}</a> · <a href="#" data-cact="dev" data-phone="${escAttr(c.phone)}" data-bname="${escAttr(c.name || '')}" style="color:var(--color-xb3261e)" onclick="event.stopPropagation()">حظر الجهاز</a> · <a href="#" data-cact="meth" data-phone="${escAttr(c.phone)}" data-bname="${escAttr(c.name || '')}" style="color:var(--color-xb3261e)" onclick="event.stopPropagation()">منع طريقة دفع</a> · <a href="#" data-cact="del" data-cid="${c.id}" data-bname="${escAttr(c.name || c.phone)}" style="color:var(--color-xb3261e)" onclick="event.stopPropagation()">حذف العميل</a>` : ''}</div>
        <div class="cust-det" style="display:none;margin-top:var(--sp-8)"></div>
      </div>`).join('');
    if (role === 'owner') {
      const upd = () => {
        const sel = [...box.querySelectorAll('.cust-sel:checked')]; const all = box.querySelectorAll('.cust-sel');
        document.getElementById('custAll').checked = all.length > 0 && sel.length === all.length;
        document.getElementById('custSelN').textContent = sel.length ? `${sel.length} متحدد` : '';
        const bt = document.getElementById('custDel'); bt.style.display = sel.length ? '' : 'none'; bt.textContent = `حذف المحدد (${sel.length})`;
      };
      box.querySelectorAll('.cust-sel').forEach((c) => c.addEventListener('change', upd));
      document.getElementById('custAll').addEventListener('change', (e) => { box.querySelectorAll('.cust-sel').forEach((c) => { c.checked = e.target.checked; }); upd(); });
      document.getElementById('custDel').addEventListener('click', async () => {
        const ids = [...box.querySelectorAll('.cust-sel:checked')].map((c) => Number(c.dataset.sid));
        if (ids.length && await admRemove('customers', ids)) loadCustomers();
      });
    }
    box.querySelectorAll('[data-cact]').forEach((a) => a.addEventListener('click', async (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const k = a.dataset.cact, nm = a.dataset.bname;
      try {
        if (k === 'dev') {
          if (!(await askOk(`حظر أجهزة ${nm}؟ أي طلب من نفس الجهاز هيتمنع (الرقم نفسه مش متحظر).`))) return;
          const r = await LM.api('/api/admin/blocks', { method: 'POST', headers: auth(), body: JSON.stringify({ devices_of: a.dataset.phone, name: nm, reason: 'حظر جهاز من صفحة العميل' }) });
          LM.toast(r.found ? `اتحظر ${r.devices} جهاز` : 'مفيش جهاز مسجّل لطلبات العميل ده');
        } else if (k === 'meth') {
          const m = prompt('اكتبوا طريقة الدفع الذي تُمنع للعميل ده: cod (الدفع عند الاستلام) أو xpay (الدفع الإلكتروني)');
          if (!m || !['cod', 'xpay'].includes(m.trim())) return;
          await LM.api('/api/admin/blocks', { method: 'POST', headers: auth(), body: JSON.stringify({ phone: a.dataset.phone, name: nm, methods: [m.trim()], reason: 'منع طريقة دفع' }) });
          LM.toast('اتمنعت الطريقة للعميل ده');
        } else if (k === 'del') {
          if (!(await askOk(`حذف ${nm} نهائيًا؟ هيتحذف الحساب والعناوين، وتفضل الطلبات القديمة بدون اسم أو رقم أو عنوان.`))) return;
          if (!(await askOk('تأكيد أخير: الحذف ما يترجعش.'))) return;
          let r;
          try { r = await LM.api('/api/admin/customer-delete', { method: 'POST', headers: auth(), body: JSON.stringify({ customer_id: Number(a.dataset.cid), confirm: true }) }); }
          catch (e) { if (e.status === 409 && e.data && e.data.error === 'open_orders') { if (!(await askOk(`في ${e.data.count} طلب لسه مفتوح. تحذف العميل برضه؟`))) return; r = await LM.api('/api/admin/customer-delete', { method: 'POST', headers: auth(), body: JSON.stringify({ customer_id: Number(a.dataset.cid), confirm: true, force: true }) }); } else throw e; }
          LM.toast('اتحذف العميل'); loadCustomers();
        }
      } catch (e) { if (e.status === 401) return logout401(); LM.toast('معرفناش ننفّذ العملية'); }
    }));
    box.querySelectorAll('[data-blk]').forEach((a) => a.addEventListener('click', async (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      if (a.dataset.isblk === '1') await unblockPhone(a.dataset.blk); else await blockPhone(a.dataset.blk, a.dataset.bname);
    }));
    box.querySelectorAll('.cust-row').forEach((r) => r.addEventListener('click', async () => {
      const det = r.querySelector('.cust-det');
      if (det.style.display !== 'none') { det.style.display = 'none'; return; }
      det.style.display = ''; det.textContent = 'جاري التحميل...';
      try {
        const d = await LM.api('/api/admin/customers?id=' + r.dataset.cid, { headers: auth() });
        const AT = { home: 'منزل', work: 'عمل' };
        det.innerHTML = (d.addresses.length ? d.addresses.map((a) => `
          <div style="border:var(--size-1) solid var(--line);border-radius:var(--r-10);padding:var(--sp-8) var(--sp-10);margin-bottom:var(--sp-6);font-size:var(--fs-12p5)">
            ${AT[a.address_type] || 'منزل'} — ${escHtml(a.governorate)}: ${escHtml(a.address)}${a.landmark ? ' (' + escHtml(a.landmark) + ')' : ''}${a.is_default ? ' ★' : ''}${a.use_count > 1 ? ` · اتستخدم ${a.use_count} مرات` : ''}${a.last_used_at ? ` · آخر استخدام ${escHtml(String(a.last_used_at).slice(0, 10))}` : ''}${a.lat ? ` · <a target="_blank" rel="noopener" href="https://maps.google.com/?q=${a.lat},${a.lng}" style="color:var(--bur)">الموقع</a>` : ''}
          </div>`).join('') : '<div class="tag">مفيش عناوين محفوظة.</div>')
          + (d.orders.length ? '<div class="tag" style="margin-top:var(--sp-4)">آخر الطلبات: ' + d.orders.slice(0, 5).map((o) => `<b style="direction:ltr">${o.code}</b> (${ST[o.status] || o.status})`).join('، ') + '</div>' : '');
      } catch { det.textContent = 'مش قادرين نجيب التفاصيل.'; }
    }));
  } catch { box.textContent = 'مش قادرين نجيب العملاء.'; }
}


/* ===== Expenses tab (owner-only) ===== */
const FREQ_AR = { one_time: 'مرة واحدة', daily: 'يومي', weekly: 'أسبوعي', monthly: 'شهري', yearly: 'سنوي' };
const KIND_AR = { fixed: 'ثابت', variable: 'متغير' };
const METHOD_AR = { none: 'بدون توزيع (مصروف عام)', per_unit: 'على القطعة المباعة', per_order: 'على الطلب', revenue_percent: 'نسبة من الإيراد', manual: 'تخصيص يدوي' };
let EX_CATS = [];

async function loadExpenses() {
  const tbl = document.getElementById('exTbl');
  const catSel = document.getElementById('exCat');
  const catTbl = document.getElementById('exCatTbl');
  const totals = document.getElementById('exTotals');
  try {
    const d = await LM.api('/api/admin/expenses', { headers: auth() });
    EX_CATS = d.categories || [];
    if (!window.EX_PRODUCTS) { try { const pr = await LM.api('/api/admin/products', { headers: auth() }); window.EX_PRODUCTS = (pr.products || []).filter((x) => x.active); } catch { window.EX_PRODUCTS = []; } }
    catSel.innerHTML = EX_CATS.filter((c) => c.active).map((c) => `<option value="${c.id}">${escHtml(c.name)}</option>`).join('');
    const t = d.totals || {};
    totals.innerHTML = `<div style="display:flex;gap:var(--sp-18);flex-wrap:wrap;font-size:var(--fs-13p5)">
      <span>المعدل الشهري: <b style="color:var(--bur)">${LM.money(t.monthly_total || 0)}</b></span>
      <span>ثابت: <b>${LM.money(t.monthly_fixed || 0)}</b></span>
      <span>متغير: <b>${LM.money(t.monthly_variable || 0)}</b></span>
      <span>مرة واحدة هذا الشهر: <b>${LM.money(t.one_time_this_month || 0)}</b></span></div>
      ${Object.keys(t.by_category || {}).length ? `<div style="margin-top:var(--sp-6);font-size:var(--fs-xs);color:var(--mute)">${Object.entries(t.by_category).map(([k, v]) => `${escHtml(k)}: ${LM.money(v)}`).join(' — ')}</div>` : ''}`;
    if (!d.expenses.length) { tbl.innerHTML = '<tr><td class="empty">مفيش مصروفات لسه — ضيف أول مصروف من الفورم فوق.</td></tr>'; }
    else tbl.innerHTML = '<tr><th>المصروف</th><th>الفئة</th><th>المبلغ</th><th>التكرار</th><th>شهريًا</th><th>النوع</th><th></th></tr>' + d.expenses.map((e) => `
      <tr style="${e.active ? '' : 'opacity:.45'}">
        <td><b>${escHtml(e.name)}</b>${e.notes ? `<div class="tag">${escHtml(e.notes)}</div>` : ''}</td>
        <td>${escHtml(e.category_name || '—')}</td>
        <td>${LM.money(e.amount)}</td>
        <td>${FREQ_AR[e.frequency] || e.frequency}</td>
        <td>${e.frequency === 'one_time' ? '—' : LM.money(e.monthly_amount)}</td>
        <td>${KIND_AR[e.kind] || e.kind}</td>
        <td>${e.category_method === 'manual' ? `<select data-exprod="${e.id}" style="max-width:var(--size-130);padding:var(--sp-4) var(--sp-6);font-size:var(--fs-xs)"><option value="">— اختار منتج —</option>${(window.EX_PRODUCTS || []).map((pr) => `<option value="${pr.id}" ${e.product_id === pr.id ? 'selected' : ''}>${escHtml(pr.name)}</option>`).join('')}</select>` : ''}
        <button class="btn ghost" style="min-height:var(--size-30);padding:0 var(--sp-10);font-size:var(--fs-xs)" data-extoggle="${e.id}" data-active="${e.active}">${e.active ? 'إيقاف' : 'تشغيل'}</button></td>
      </tr>`).join('');
    tbl.querySelectorAll('[data-exprod]').forEach((sel) => sel.addEventListener('change', async () => {
      try { await LM.api('/api/admin/expenses', { method: 'PATCH', headers: auth(), body: JSON.stringify({ id: Number(sel.dataset.exprod), product_id: Number(sel.value) || null }) }); LM.toast('التخصيص تم الحفظ'); }
      catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحفظ'); }
    }));
    tbl.querySelectorAll('[data-extoggle]').forEach((b) => b.addEventListener('click', async () => {
      try { await LM.api('/api/admin/expenses', { method: 'PATCH', headers: auth(), body: JSON.stringify({ id: Number(b.dataset.extoggle), active: b.dataset.active === '1' ? 0 : 1 }) }); loadExpenses(); }
      catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحدّث'); }
    }));
    catTbl.innerHTML = '<tr><th>الفئة</th><th>طريقة التوزيع</th></tr>' + EX_CATS.map((c) => `
      <tr><td>${escHtml(c.name)}</td>
      <td><select data-catmethod="${c.id}">${Object.entries(METHOD_AR).map(([v, l]) => `<option value="${v}" ${c.allocation_method === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td></tr>`).join('');
    catTbl.querySelectorAll('[data-catmethod]').forEach((sel) => sel.addEventListener('change', async () => {
      try { await LM.api('/api/admin/expenses', { method: 'PATCH', headers: auth(), body: JSON.stringify({ category_op: 'update', id: Number(sel.dataset.catmethod), allocation_method: sel.value }) }); LM.toast('طريقة التوزيع تم الحفظ'); }
      catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحفظ'); }
    }));
  } catch (e) { if (e.status === 401) return logout401(); tbl.innerHTML = '<tr><td class="empty">مش قادرين نحمل المصروفات.</td></tr>'; }
}

async function addExpense() {
  const name = document.getElementById('exName').value.trim();
  const amount = Number(document.getElementById('exAmount').value);
  if (!name || !amount || amount <= 0) { LM.toast('اكتبوا اسم المصروف والمبلغ'); return; }
  try {
    await LM.api('/api/admin/expenses', { method: 'POST', headers: auth(), body: JSON.stringify({
      name, amount,
      category_id: Number(document.getElementById('exCat').value) || undefined,
      frequency: document.getElementById('exFreq').value,
      kind: document.getElementById('exKind').value,
      start_date: document.getElementById('exStart').value || undefined,
      end_date: document.getElementById('exEnd').value || undefined,
      notes: document.getElementById('exNotes').value.trim() || undefined,
    }) });
    document.getElementById('exName').value = ''; document.getElementById('exAmount').value = ''; document.getElementById('exNotes').value = '';
    LM.toast('المصروف تم الحفظ');
    loadExpenses();
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحفظ'); }
}

async function addExpenseCategory() {
  const inp = document.getElementById('exCatNew');
  const name = inp.value.trim();
  if (!name) return;
  try {
    await LM.api('/api/admin/expenses', { method: 'POST', headers: auth(), body: JSON.stringify({ category_op: 'add', name }) });
    inp.value = ''; LM.toast('الفئة اتضافت'); loadExpenses();
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحفظ'); }
}


/* ===== Expense allocation view (stage 2) ===== */
async function loadAllocation() {
  const out = document.getElementById('exAllocOut');
  const m = document.getElementById('exAllocMonth').value || new Date().toISOString().slice(0, 7);
  out.innerHTML = '<div class="tag">بيحسب…</div>';
  try {
    const d = await LM.api('/api/admin/expenses/allocation?month=' + m, { headers: auth() });
    const D = d.denominators;
    const rateTxt = (e) => {
      if (e.method === 'none') return '—';
      if (e.rate == null) return e.method === 'manual' ? 'تخصيص يدوي (مرحلة ٣)' : 'مفيش مبيعات الشهر ده';
      if (e.method === 'per_unit') return LM.money(e.rate) + ' / قطعة';
      if (e.method === 'per_order') return LM.money(e.rate) + ' / طلب';
      if (e.method === 'revenue_percent') return (e.rate * 100).toFixed(2) + '% من الإيراد';
      return '—';
    };
    out.innerHTML = `
      <div style="display:flex;gap:var(--sp-16);flex-wrap:wrap;font-size:var(--fs-13p5);margin-bottom:var(--sp-10)">
        <span>طلبات اتوصّلت: <b>${D.orders}</b></span>
        <span>قطع اتباعت: <b>${D.units}</b></span>
        <span>إيراد المنتجات: <b>${LM.money(D.revenue)}</b></span>
        <span>اتوزع: <b style="color:var(--bur)">${LM.money(d.totals.allocated)}</b></span>
        <span>غير موزع: <b>${LM.money(d.totals.unallocated)}</b></span>
      </div>
      ${d.expenses.length ? `<table class="tbl" style="margin-bottom:var(--sp-12)"><tr><th>المصروف</th><th>الطريقة</th><th>الشهري</th><th>المعدل</th><th>اتوزع</th></tr>${d.expenses.map((e) => `
        <tr><td>${escHtml(e.name)} <span class="tag">${escHtml(e.category)}</span></td><td>${METHOD_AR[e.method] || e.method}</td><td>${LM.money(e.monthly_amount)}</td><td>${rateTxt(e)}</td><td>${e.allocated ? LM.money(e.allocated) : '—'}</td></tr>`).join('')}</table>` : '<div class="tag">مفيش مصروفات متكررة الشهر ده.</div>'}
      ${d.orders.length ? `<b style="font-size:var(--fs-13p5)">حصة كل طلب من المصروفات:</b><table class="tbl" style="margin-top:var(--sp-6)"><tr><th>الطلب</th><th>العميل</th><th>قطع</th><th>إيراد</th><th>حصة المصروفات</th></tr>${d.orders.map((o) => `
        <tr><td style="direction:ltr">${escHtml(o.code)}</td><td>${escHtml(o.customer)}</td><td>${o.units}</td><td>${LM.money(o.revenue)}</td><td><b>${LM.money(o.allocated)}</b></td></tr>`).join('')}</table>` : '<div class="tag">مفيش طلبات اتوصّلت في الشهر ده — التوزيع هيشتغل أول ما طلب يتوصّل.</div>'}`;
  } catch (e) { if (e.status === 401) return logout401(); out.innerHTML = '<div class="tag">مش قادرين نحسب التوزيع.</div>'; }
}


/* ===== Product cost view + forecast (stage 3) ===== */
function allocMonth() { return document.getElementById('exAllocMonth').value || new Date().toISOString().slice(0, 7); }

async function loadCosts() {
  const wrap = document.getElementById('costsTblWrap');
  const fcOut = document.getElementById('fcOut');
  try {
    const d = await LM.api('/api/admin/expenses/costs?month=' + allocMonth(), { headers: auth() });
    if (!d.products.length) wrap.innerHTML = '<div class="tag">مفيش منتجات نشطة.</div>';
    else wrap.innerHTML = `<table class="tbl" style="min-width:var(--size-980)"><tr>
      <th>المنتج</th><th>شراء</th><th>مباشرة</th><th>الوصول</th><th>موزّع/قطعة</th><th>الكاملة</th><th>السعر</th><th>ربح/قطعة</th><th>مارك أب %</th><th>مارجن %</th><th>مقترح (مارك أب)</th><th>مقترح (مارجن)</th><th></th></tr>
      ${d.products.map((p) => `<tr>
        <td style="max-width:var(--size-150)"><b>${escHtml(p.name)}</b><div class="tag">${escHtml(p.code)} · باعت ${p.units_sold} الشهر ده</div></td>
        <td><input data-cost="${p.id}" data-f="cost_price" value="${p.purchase_cost || ''}" placeholder="0" style="width:var(--size-74);padding:var(--sp-5) var(--sp-7);font-size:var(--fs-12p5)"></td>
        <td><input data-cost="${p.id}" data-f="direct_cost" value="${p.direct_cost || ''}" placeholder="0" style="width:var(--size-64);padding:var(--sp-5) var(--sp-7);font-size:var(--fs-12p5)"></td>
        <td>${LM.money(p.landed_cost)}</td>
        <td>${LM.money(p.allocated_per_unit)}</td>
        <td><b>${LM.money(p.fully_loaded)}</b></td>
        <td>${LM.money(p.price)}</td>
        <td style="color:${p.profit_per_unit >= 0 ? 'var(--color-success)' : 'var(--color-danger)'}">${LM.money(p.profit_per_unit)}${p.margin_now != null ? `<div class="tag">${p.margin_now}%</div>` : ''}</td>
        <td><input data-cost="${p.id}" data-f="target_markup" value="${p.target_markup}" style="width:var(--size-56);padding:var(--sp-5) var(--sp-7);font-size:var(--fs-12p5)"></td>
        <td><input data-cost="${p.id}" data-f="target_margin" value="${p.target_margin}" style="width:var(--size-56);padding:var(--sp-5) var(--sp-7);font-size:var(--fs-12p5)"></td>
        <td>${LM.money(p.price_by_markup)}</td>
        <td>${p.price_by_margin != null ? LM.money(p.price_by_margin) : '—'}</td>
        <td><button class="btn ghost" style="min-height:var(--size-30);padding:0 var(--sp-10);font-size:var(--fs-xs)" data-costsave="${p.id}">حفظ</button></td>
      </tr>`).join('')}</table>
      <p class="tag" style="margin-top:var(--sp-8)">الأرقام من طلبات الشهر المتوصّلة بس. المنتج الذي لسه ما باعش يظهر بالتكلفة الأساسية بس (من غير توزيع).</p>`;
    wrap.querySelectorAll('[data-costsave]').forEach((b) => b.addEventListener('click', async () => {
      const pid = Number(b.dataset.costsave);
      const body = { product_id: pid };
      wrap.querySelectorAll(`[data-cost="${pid}"]`).forEach((i) => { body[i.dataset.f] = i.value === '' ? null : Number(i.value); });
      try { await LM.api('/api/admin/expenses/costs', { method: 'PATCH', headers: auth(), body: JSON.stringify(body) }); LM.toast('تم الحفظ'); loadCosts(); }
      catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحفظ'); }
    }));
    // forecast
    const f = d.forecast;
    if (f.targets) {
      document.getElementById('fcOrders').value = f.targets.orders ?? '';
      document.getElementById('fcUnits').value = f.targets.units ?? '';
      document.getElementById('fcRevenue').value = f.targets.revenue ?? '';
    }
    const bar = (label, act, tgt, pctv, money) => tgt == null ? '' : `<div style="margin-bottom:var(--sp-8)">
      <div style="display:flex;justify-content:space-between;font-size:var(--fs-13)"><span>${label}</span><span>${money ? LM.money(act) : act} / ${money ? LM.money(tgt) : tgt} <b>(${pctv == null ? '—' : pctv + '%'})</b></span></div>
      <div style="height:var(--size-8);border-radius:var(--r-4);background:var(--slotbg);overflow:hidden"><div style="height:100%;width:${Math.min(100, pctv || 0)}%;background:linear-gradient(90deg,var(--bur),var(--pink))"></div></div></div>`;
    fcOut.innerHTML = f.targets
      ? bar('الطلبات', f.actual.orders, f.targets.orders, f.achievement.orders) + bar('القطع', f.actual.units, f.targets.units, f.achievement.units) + bar('إيراد المنتجات', f.actual.revenue, f.targets.revenue, f.achievement.revenue, true)
      : '<div class="tag">لسه محطتش توقع للشهر ده — اكتبوا الأرقام المستهدفة فوق واحفظها، وهنقارنها بالفعلي أول بأول.</div>';
  } catch (e) { if (e.status === 401) return logout401(); wrap.innerHTML = '<div class="tag">مش قادرين نحمل التكاليف.</div>'; }
}

async function saveForecast() {
  const m = allocMonth();
  const val = (id) => { const v = document.getElementById(id).value; return v === '' ? null : Number(v); };
  try {
    await LM.api('/api/admin/expenses/costs', { method: 'PUT', headers: auth(), body: JSON.stringify({ month: m, orders_target: val('fcOrders'), units_target: val('fcUnits'), revenue_target: val('fcRevenue') }) });
    LM.toast('التوقع تم الحفظ'); loadCosts();
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحفظ'); }
}


/* ===== Financial dashboard + monthly close (stage 4) ===== */
async function loadFinDash() {
  const out = document.getElementById('finDash');
  const btn = document.getElementById('closeMonthBtn');
  try {
    const d = (await LM.api('/api/admin/expenses/dashboard?month=' + allocMonth(), { headers: auth() })).dashboard;
    const card = (label, val, color) => `<div style="flex:1;min-width:var(--size-120);background:var(--slotbg);border-radius:var(--r-14);padding:var(--sp-10) var(--sp-12);text-align:center">
      <div style="font-size:var(--fs-md);font-weight:var(--fw-bold);color:${color || 'var(--ink)'}">${LM.money(val)}</div><div class="tag">${label}</div></div>`;
    out.innerHTML = `
      ${d.closed ? '<div class="tag" style="margin-bottom:var(--sp-8);color:var(--gold)">🔒 الشهر ده متقفل — الأرقام مثبتة ومش هتتغير.</div>' : '<div class="tag" style="margin-bottom:var(--sp-8)">الشهر لسه مفتوح — الأرقام تقديرية من الطلبات المتوصّلة لحد الآن.</div>'}
      <div style="display:flex;gap:var(--sp-8);flex-wrap:wrap">
        ${card('إيراد المنتجات', d.product_revenue, 'var(--bur)')}
        ${card('الشحن المحصّل (منفصل)', d.shipping_collected)}
        ${card('تكلفة الوصول', d.landed_cost)}
        ${card('مصروفات موزعة', d.allocated_expenses)}
        ${card('مصروفات عامة', d.unallocated_expenses)}
        ${card('مجمل الربح', d.gross_profit, 'var(--color-success)')}
        ${card('صافي الربح', d.net_profit, d.net_profit >= 0 ? 'var(--color-success)' : 'var(--color-danger)')}
      </div>
      <div class="tag" style="margin-top:var(--sp-6)">${d.orders} طلب متوصّل · ${d.units} قطعة${d.closed ? ' · اتقفل ' + (d.closed_at || '') : ''}</div>`;
    if (btn) { btn.disabled = !!d.closed; btn.style.opacity = d.closed ? '.5' : '1'; }
  } catch (e) { if (e.status === 401) return logout401(); out.innerHTML = '<div class="tag">مش قادرين نحمل الملخص.</div>'; }
}

async function closeMonth() {
  const m = allocMonth();
  if (!(await askOk(`قفل شهر ${m}؟ الأرقام هتتثبت ومش هتتغير مجددًا.`))) return;
  try {
    const r = await LM.api('/api/admin/expenses/dashboard', { method: 'POST', headers: auth(), body: JSON.stringify({ month: m }) });
    LM.toast(`الشهر اتقفل ✅ اتثبت ${r.locked_orders} طلب`);
    loadFinDash(); loadAllocation(); loadCosts();
  } catch (e) {
    if (e.status === 401) return logout401();
    LM.toast(e.status === 409 ? 'الشهر ده متقفل أصلًا' : 'مش قادرين نقفل الشهر');
  }
}

/* ===== Categories tab ===== */
let ctData = [];
async function loadCatsAdmin() {
  const box = document.getElementById('ctList');
  box.innerHTML = '<p class="tag">بنحمّل...</p>';
  try {
    const d = await LM.api('/api/admin/categories', { headers: auth() });
    ctData = d.categories || [];
    renderCatsAdmin();
  } catch (e) { box.innerHTML = '<p class="empty">مش قادرين نحمّل الأقسام — الخدمة مش متاحة.</p>'; }
}
async function ctPut(id, patch) {
  try { await LM.api('/api/admin/categories', { method: 'PUT', headers: auth(), body: JSON.stringify({ id, ...patch }) }); }
  catch (e) { LM.toast('حصلت مشكلة — ' + e.message); throw e; }
}
async function ctMove(id, dir) {
  const cur = ctData.find((c) => c.id === id);
  if (!cur) return;
  const sibs = ctData.filter((c) => (c.parent_id || 0) === (cur.parent_id || 0)).sort((a, b) => a.sort - b.sort || a.id - b.id);
  const i = sibs.findIndex((c) => c.id === id);
  const other = sibs[i + dir];
  if (!other) return;
  await ctPut(cur.id, { sort: other.sort });
  await ctPut(other.id, { sort: cur.sort });
}
const CT_SVG = {
  dress: ['0 0 40 40', '2.2', '<path d="M16 5l4 4 4-4M16 5l-3 10 3 3-8 17h24l-8-17 3-3-3-10"/>'],
  child: ['0 0 40 40', '2.2', '<circle cx="20" cy="12" r="6"/><path d="M12 36v-9a8 8 0 0116 0v9M16 36v-5M24 36v-5"/>'],
  bag: ['0 0 24 24', '1.6', '<path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 016 0v2"/>'],
  heart: ['0 0 24 24', '1.6', '<path d="M12 20S4 15 4 9.5A4.5 4.5 0 0112 7a4.5 4.5 0 018 2.5C20 15 12 20 12 20z"/>'],
  home: ['0 0 24 24', '1.6', '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>'],
  truck: ['0 0 24 24', '1.6', '<path d="M3 7h11v8H3zM14 10h4l3 3v2h-7z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>'],
  sun: ['0 0 24 24', '1.6', '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>']
};
const CT_EMOJI = ['👗', '🧒', '👚', '👖', '👕', '🧥', '👶', '👧', '👦', '👠', '👜', '🧕', '🩱', '🧣', '🎀', '🌸', '⭐', '🔥', '💖', '🛍️', '🎁', '🌙'];
const ctSvgHtml = (k) => { const d = CT_SVG[k]; return d ? `<svg viewBox="${d[0]}" fill="none" stroke="currentColor" stroke-width="${d[1]}" stroke-linecap="round" stroke-linejoin="round">${d[2]}</svg>` : ''; };
function ctIconHtml(c, mainIdx) {
  const v = c.icon || '';
  if (v.startsWith('<svg')) return v;
  if (v.startsWith('svg:')) return ctSvgHtml(v.slice(4));
  if (v) return escHtml(v);
  if (!c.parent_id) return ctSvgHtml(/أطفال|اطفال|طفل|kids|child/i.test(c.name || '') ? 'child' : 'dress');
  return '<span style="opacity:.4">—</span>';
}
let ctIconOpen = 0;
function ctIconEditor(c) {
  return `<div class="ct-ed" data-ct-ed="${c.id}">
    <div class="row"><span class="ct-ic" data-ct-prev>${ctIconHtml(c, 0)}</span>
      <label class="btn" style="min-height:44px;display:inline-flex;align-items:center;cursor:pointer">${c.icon && c.icon.startsWith('<svg') ? 'استبدال ملف SVG' : 'ارفع أيقونة SVG'}<input type="file" accept=".svg,image/svg+xml" data-ct-file hidden style="width:auto"></label>
      <button class="btn" data-ct-save="${c.id}" style="min-height:44px">حفظ</button>
      <button class="btn ghost" data-ct-reset="${c.id}" style="min-height:44px">${c.icon ? 'شيل الأيقونة (الافتراضي)' : 'الافتراضي'}</button>
      <button class="btn ghost" data-ct-close style="min-height:44px">إغلاق</button></div>
    <div class="row"><span class="tag">أو إيموجي بديل (لو مفيش SVG):</span>
      <input data-ct-emoji maxlength="24" placeholder="😀" value="${c.icon && !c.icon.startsWith('svg:') && !c.icon.startsWith('<svg') ? escHtml(c.icon) : ''}" aria-label="إيموجي"></div>
    <div class="tag">ملف SVG: أشكال بسيطة بس (path/circle/rect…)، الألوان بتتحول للون الثيم، أقصى حجم ٨ ك.ب.</div>
    <div class="tag">اختار أيقونة جاهزة أو اكتبوا/الصقوا إيموجي واحد:</div>
    <div class="ct-pal">${Object.keys(CT_SVG).map((k) => `<button type="button" data-ct-pick="svg:${k}" class="${c.icon === 'svg:' + k ? 'on' : ''}" title="${k}">${ctSvgHtml(k)}</button>`).join('')}</div>
    <div class="ct-pal">${CT_EMOJI.map((e) => `<button type="button" data-ct-pick="${e}">${e}</button>`).join('')}</div>
  </div>`;
}
function renderCatsAdmin() {
  const mains = ctData.filter((c) => !c.parent_id).sort((a, b) => a.sort - b.sort || a.id - b.id);
  const box = document.getElementById('ctList');
  const btn = 'class="btn ghost" style="min-height:var(--size-30);padding:0 var(--sp-10);font-size:var(--fs-xs)"';
  box.innerHTML = mains.map((m) => {
    const subs = ctData.filter((x) => x.parent_id === m.id).sort((a, b) => a.sort - b.sort || a.id - b.id);
    return `<div class="glass" style="padding:var(--sp-12) var(--sp-16);margin-bottom:var(--sp-10)">
      <div style="display:flex;align-items:center;gap:var(--sp-8);flex-wrap:wrap">
        <span class="ct-ic" style="width:52px;height:52px;font-size:30px">${ctIconHtml(m, mains.indexOf(m))}</span>
        <b style="font-size:var(--fs-15)">${escHtml(m.name)}</b>
        ${m.active ? '' : '<span class="tag" style="color:var(--color-xb3541e)">مخفي</span>'}
        <span class="tag">${m.used} منتج</span>
        <span style="flex:1"></span>
        <button ${btn} data-ct-mv="${m.id}|-1" title="طلّع">↑</button>
        <button ${btn} data-ct-mv="${m.id}|1" title="نزّل">↓</button>
        <button ${btn} data-ct-icon="${m.id}">الأيقونة</button>
        <button ${btn} data-ct-ren="${m.id}">تسمية</button>
        <button ${btn} data-ct-tgl="${m.id}">${m.active ? 'إخفاء' : 'إظهار'}</button>
        <button ${btn} data-ct-del="${m.id}" style="color:var(--color-xb3261e)">مسح</button>
      </div>
      ${ctIconOpen === m.id ? ctIconEditor(m) : ''}
      <div style="display:flex;gap:var(--sp-6);flex-wrap:wrap;margin-top:var(--sp-10);align-items:center">
        ${subs.map((x) => `<span class="tag" style="display:inline-flex;gap:var(--sp-5);align-items:center;padding:var(--sp-5) var(--sp-10)">${x.icon ? '<span style="font-size:22px;display:inline-flex;width:24px;height:24px;align-items:center;justify-content:center">' + ctIconHtml(x, 0) + '</span>' : ''}${escHtml(x.name)}${x.active ? '' : ' (مخفي)'} (${x.used})
          <button class="ct-act" data-ct-mv="${x.id}|-1" title="قدّم">↑</button><button class="ct-act" data-ct-mv="${x.id}|1" title="أخّر">↓</button>
          <button class="ct-act" data-ct-icon="${x.id}" title="أيقونة">🙂</button>
          <button class="ct-act" data-ct-ren="${x.id}" title="تسمية">✏️</button>
          <button class="ct-act" data-ct-tgl="${x.id}" title="${x.active ? 'إخفاء' : 'إظهار'}">${x.active ? '🙈' : '👁️'}</button>
          <button class="ct-act" data-ct-del="${x.id}" title="مسح" style="color:var(--color-xb3261e)">🗑️</button></span>`).join('')}
        <input id="ctSubIn${m.id}" placeholder="قسم فرعي جديد…" style="padding:var(--sp-7) var(--sp-10);border:var(--size-1) solid var(--line);border-radius:var(--r-10);font-size:var(--fs-12p5);font-family:inherit;max-width:var(--size-150)">
        <button ${btn} data-ct-addsub="${m.id}">+ فرعي</button>
      </div>
      ${subs.some((x) => x.id === ctIconOpen) ? ctIconEditor(subs.find((x) => x.id === ctIconOpen)) : ''}
    </div>`;
  }).join('') || '<p class="empty">لسه مفيش أقسام — ضيف أول قسم فوق.</p>';

  box.querySelectorAll('[data-ct-mv]').forEach((b) => b.addEventListener('click', async (e) => {
    e.preventDefault();
    const [id, dir] = b.dataset.ctMv.split('|');
    await ctMove(Number(id), Number(dir));
    loadCatsAdmin(); loadCatsIntoForm();
  }));
  box.querySelectorAll('[data-ct-icon]').forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault();
    const id = Number(b.dataset.ctIcon);
    ctIconOpen = ctIconOpen === id ? 0 : id;
    renderCatsAdmin();
  }));
  box.querySelectorAll('[data-ct-ed]').forEach((ed) => {
    const id = Number(ed.dataset.ctEd);
    const cur = ctData.find((c) => c.id === id);
    const inp = ed.querySelector('[data-ct-emoji]');
    const prev = ed.querySelector('[data-ct-prev]');
    let val = cur.icon || '';
    const show = () => { prev.innerHTML = ctIconHtml({ ...cur, icon: val }, mains.findIndex((m) => m.id === id)); };
    ed.querySelectorAll('[data-ct-pick]').forEach((p) => p.addEventListener('click', () => { val = p.dataset.ctPick; inp.value = val.startsWith('svg:') ? '' : val; show(); }));
    const fi = ed.querySelector('[data-ct-file]');
    fi.addEventListener('change', async () => {
      const f = fi.files && fi.files[0]; if (!f) return;
      if (f.size > 30000) { LM.toast('الملف كبير — أقصى حجم ٣٠ ك.ب'); return; }
      const txt = await f.text();
      if (!/<svg[\s>]/i.test(txt)) { LM.toast('الملف مش SVG'); return; }
      val = txt; inp.value = '';
      const u = URL.createObjectURL(new Blob([txt], { type: 'image/svg+xml' }));
      prev.innerHTML = '<img src="' + u + '" style="width:38px;height:38px" alt="">';
    });
    inp.addEventListener('input', () => { val = inp.value.trim(); show(); });
    const save = async (v) => {
      try { await ctPut(id, { icon: v }); LM.toast(v ? 'تم الحفظ الأيقونة' : 'اتحطت الأيقونة الافتراضية'); ctIconOpen = 0; loadCatsAdmin(); } catch (err) { /* toast shown */ }
    };
    ed.querySelector('[data-ct-save]').addEventListener('click', () => save(val));
    ed.querySelector('[data-ct-reset]').addEventListener('click', () => save(''));
    ed.querySelector('[data-ct-close]').addEventListener('click', () => { ctIconOpen = 0; renderCatsAdmin(); });
  });
  box.querySelectorAll('[data-ct-ren]').forEach((b) => b.addEventListener('click', async (e) => {
    e.preventDefault();
    const cur = ctData.find((c) => c.id === Number(b.dataset.ctRen));
    const name = prompt('الاسم الجديد للقسم:', cur ? cur.name : '');
    if (!name || !name.trim()) return;
    await ctPut(cur.id, { name: name.trim() });
    LM.toast('تم الحفظ الاسم الجديد');
    loadCatsAdmin(); loadCatsIntoForm();
  }));
  box.querySelectorAll('[data-ct-tgl]').forEach((b) => b.addEventListener('click', async (e) => {
    e.preventDefault();
    const cur = ctData.find((c) => c.id === Number(b.dataset.ctTgl));
    await ctPut(cur.id, { active: cur.active ? 0 : 1 });
    loadCatsAdmin(); loadCatsIntoForm();
  }));
  box.querySelectorAll('[data-ct-del]').forEach((b) => b.addEventListener('click', async (e) => {
    e.preventDefault();
    const cur = ctData.find((c) => c.id === Number(b.dataset.ctDel));
    if (!(await askOk(`تمسح قسم «${cur.name}»؟ (لو فيه منتجات مرتبطة بيه المسح هيترفض — استخدم إخفاء)`))) return;
    try {
      await LM.api('/api/admin/categories?id=' + cur.id, { method: 'DELETE', headers: auth() });
      LM.toast('اتمسح');
      loadCatsAdmin(); loadCatsIntoForm();
    } catch (err) { LM.toast(err.message); }
  }));
  box.querySelectorAll('[data-ct-addsub]').forEach((b) => b.addEventListener('click', async () => {
    const inp = document.getElementById('ctSubIn' + b.dataset.ctAddsub);
    const name = inp.value.trim();
    if (!name) return inp.focus();
    try {
      await LM.api('/api/admin/categories', { method: 'POST', headers: auth(), body: JSON.stringify({ name, parent_id: Number(b.dataset.ctAddsub) }) });
      LM.toast('اتضاف القسم الفرعي');
      loadCatsAdmin(); loadCatsIntoForm();
    } catch (err) { LM.toast(err.message); }
  }));
}
const ctAddMainBtn = document.getElementById('ctAddMain');
if (ctAddMainBtn) ctAddMainBtn.addEventListener('click', async () => {
  const inp = document.getElementById('ctNewMain');
  const name = inp.value.trim();
  if (!name) return inp.focus();
  try {
    await LM.api('/api/admin/categories', { method: 'POST', headers: auth(), body: JSON.stringify({ name }) });
    inp.value = '';
    LM.toast('اتضاف القسم');
    loadCatsAdmin(); loadCatsIntoForm();
  } catch (err) { LM.toast(err.message); }
});

/* ===== Logo tab ===== */
const LG_SLOTS = [
  { key: 'logo_light', title: 'لوجو الوضع الفاتح', desc: 'يظهر في الهيدر فوق الخلفية الفاتحة — PNG بخلفية شفافة يفضل.', square: false, def: 'assets/img/logo-flat.png' },
  { key: 'logo_dark', title: 'لوجو الوضع الداكن / البادج', desc: 'الشكل الذي يظهر في الوضع الداكن وفي صورة المشاركة.', square: false, def: 'assets/img/logo-badge.png' },
  { key: 'logo_favicon', title: 'الأيقونة (Favicon)', desc: 'أيقونة التبويب والحفظ على موبايل — بتتقص مربع 512px تلقائيًا.', square: true, def: 'assets/img/logo-badge.png' },
];
let lgPending = {};
async function processLogoFile(file, square) {
  const bmp = await createImageBitmap(file);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0);
  let minX = c.width, minY = c.height, maxX = -1, maxY = -1;
  try {
    const d = x.getImageData(0, 0, c.width, c.height).data;
    for (let py = 0; py < c.height; py += 2) {
      for (let px = 0; px < c.width; px += 2) {
        if (d[(py * c.width + px) * 4 + 3] > 10) {
          if (px < minX) minX = px; if (px > maxX) maxX = px;
          if (py < minY) minY = py; if (py > maxY) maxY = py;
        }
      }
    }
  } catch {}
  if (maxX < 0) { minX = 0; minY = 0; maxX = c.width - 1; maxY = c.height - 1; }
  const padX = Math.round((maxX - minX) * 0.03) + 2, padY = Math.round((maxY - minY) * 0.03) + 2;
  minX = Math.max(0, minX - padX); minY = Math.max(0, minY - padY);
  maxX = Math.min(c.width, maxX + padX); maxY = Math.min(c.height, maxY + padY);
  const w = maxX - minX, h = maxY - minY;
  const out = document.createElement('canvas');
  if (square) {
    out.width = out.height = 512;
    const o = out.getContext('2d');
    const sc = Math.min(512 / w, 512 / h);
    o.drawImage(c, minX, minY, w, h, (512 - w * sc) / 2, (512 - h * sc) / 2, w * sc, h * sc);
  } else {
    const sc = Math.min(1, 800 / Math.max(w, h));
    out.width = Math.max(1, Math.round(w * sc)); out.height = Math.max(1, Math.round(h * sc));
    out.getContext('2d').drawImage(c, minX, minY, w, h, 0, 0, out.width, out.height);
  }
  return out.toDataURL('image/png');
}
async function loadLogoTab() {
  const box = document.getElementById('lgSlots');
  box.innerHTML = '<p class="tag">بنحمّل...</p>';
  let st = {};
  try { st = (await LM.api('/api/admin/settings', { headers: auth() })).settings || {}; }
  catch { box.innerHTML = '<p class="empty">مش قادرين نحمّل الإعدادات.</p>'; return; }
  lgPending = {};
  box.innerHTML = LG_SLOTS.map((s2) => {
    const cur = st[s2.key] || s2.def;
    const custom = !!st[s2.key];
    return `<div class="glass" style="padding:var(--sp-14) var(--sp-16);margin-bottom:var(--sp-12)">
      <b style="font-size:var(--fs-15)">${s2.title}</b>
      <p class="tag" style="margin:var(--sp-4) 0 var(--sp-10)">${s2.desc}</p>
      <div style="display:flex;gap:var(--sp-10);align-items:center;flex-wrap:wrap">
        <div style="display:flex;gap:var(--sp-8)">
          <div style="width:var(--size-110);height:var(--size-70);border-radius:var(--r-12);background:var(--color-ivory);border:var(--size-1) solid var(--line);display:flex;align-items:center;justify-content:center;overflow:hidden"><img src="${cur}" style="max-width:96%;max-height:90%" alt=""></div>
          <div style="width:var(--size-110);height:var(--size-70);border-radius:var(--r-12);background:var(--color-night-deep);border:var(--size-1) solid var(--line);display:flex;align-items:center;justify-content:center;overflow:hidden"><img src="${cur}" style="max-width:96%;max-height:90%" alt=""></div>
        </div>
        <div style="flex:1;min-width:var(--size-180);display:flex;flex-direction:column;gap:var(--sp-8)">
          <span class="tag">${custom ? 'لوجو مخصص مفعّل الآن' : 'اللوجو الأساسي بتاع المتجر'}</span>
          <input type="file" accept="image/*" id="lgFile_${s2.key}" style="font-size:var(--fs-12p5)">
          <div id="lgPrev_${s2.key}"></div>
          <div style="display:flex;gap:var(--sp-8);flex-wrap:wrap">
            <button class="btn" id="lgSave_${s2.key}" disabled style="min-height:var(--size-36)">حفظ اللوجو الجديد</button>
            ${custom ? `<button class="btn ghost" id="lgReset_${s2.key}" style="min-height:var(--size-36)">رجوع للأساسي</button>` : ''}
          </div>
        </div>
      </div>
    </div>`;
  }).join('');
  LG_SLOTS.forEach((s2) => {
    document.getElementById('lgFile_' + s2.key).addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        const dataUrl = await processLogoFile(f, s2.square);
        lgPending[s2.key] = dataUrl;
        document.getElementById('lgPrev_' + s2.key).innerHTML = `<span class="tag">معاينة بعد القص التلقائي:</span><div style="display:flex;gap:var(--sp-8);margin-top:var(--sp-6)"><div style="width:var(--size-110);height:var(--size-70);border-radius:var(--r-12);background:var(--color-ivory);border:var(--size-1) solid var(--line);display:flex;align-items:center;justify-content:center;overflow:hidden"><img src="${dataUrl}" style="max-width:96%;max-height:90%"></div><div style="width:var(--size-110);height:var(--size-70);border-radius:var(--r-12);background:var(--color-night-deep);border:var(--size-1) solid var(--line);display:flex;align-items:center;justify-content:center;overflow:hidden"><img src="${dataUrl}" style="max-width:96%;max-height:90%"></div></div>`;
        document.getElementById('lgSave_' + s2.key).disabled = false;
      } catch { LM.toast('مش قادرين نقرا الصورة دي'); }
    });
    document.getElementById('lgSave_' + s2.key).addEventListener('click', async () => {
      const dataUrl = lgPending[s2.key];
      if (!dataUrl) return;
      const btnEl = document.getElementById('lgSave_' + s2.key);
      btnEl.disabled = true; btnEl.textContent = 'بيحفظ...';
      try {
        const up = await LM.api('/api/admin/upload', { method: 'POST', headers: auth(), body: JSON.stringify({ data: dataUrl.split(',')[1], content_type: 'image/png' }) });
        await LM.api('/api/admin/settings', { method: 'PUT', headers: auth(), body: JSON.stringify({ [s2.key]: up.url }) });
        LM.toast('اللوجو الجديد تم الحفظ وظهر في المتجر');
        loadLogoTab();
      } catch (err) { LM.toast('حصلت مشكلة — ' + err.message); btnEl.disabled = false; btnEl.textContent = 'حفظ اللوجو الجديد'; }
    });
    const rst = document.getElementById('lgReset_' + s2.key);
    if (rst) rst.addEventListener('click', async () => {
      try {
        await LM.api('/api/admin/settings', { method: 'PUT', headers: auth(), body: JSON.stringify({ [s2.key]: '' }) });
        LM.toast('رجعنا للوجو الأساسي');
        loadLogoTab();
      } catch (err) { LM.toast('حصلت مشكلة — ' + err.message); }
    });
  });
}

/* ===== per-color image galleries ===== */
let COLOR_IMGS = {}; // color name -> [image urls]
function currentColors() {
  const seen = [];
  document.querySelectorAll('#pfVariants [data-vk="color"]').forEach((i) => { const c = i.value.trim(); if (c && !seen.includes(c)) seen.push(c); });
  return seen;
}
function paintColorImgs() {
  const box = document.getElementById('pfColorImgs'); if (!box) return;
  const colors = currentColors();
  if (!colors.length) { box.innerHTML = '<div class="tag">ضيف ألوان في المتغيرات فوق وبعدين دوس "🔄 حدّث القائمة".</div>'; return; }
  box.innerHTML = colors.map((c) => {
    const imgs = COLOR_IMGS[c] || [];
    return `<div class="pfrow" style="align-items:center;flex-wrap:wrap" data-ci="${escAttr(c)}">
      <b style="min-width:var(--size-64);font-size:var(--fs-13)">${escHtml(c)}</b>
      <div style="display:flex;gap:var(--sp-6);flex-wrap:wrap">${imgs.map((u, i) => `<span style="position:relative"><img src="${escAttr(u)}" style="width:var(--size-44);height:var(--size-44);object-fit:cover;border-radius:var(--r-8);border:var(--size-1) solid var(--line)"><button type="button" data-cidel="${i}" style="position:absolute;top:calc(-1 * var(--size-6));left:calc(-1 * var(--size-6));width:var(--size-18);height:var(--size-18);border-radius:50%;border:0;background:var(--color-danger);color:var(--color-white);font-size:var(--fs-11);cursor:pointer;line-height:var(--lh-1)">×</button></span>`).join('')}</div>
      <input type="file" accept="image/*" multiple data-ciup style="max-width:var(--size-160);font-size:var(--fs-11)">
      <input placeholder="أو روابط صور (افصل بفاصلة)" data-ciurl style="min-width:var(--size-160);flex:1;font-size:var(--fs-xs)">
      <button type="button" class="btn ghost" data-ciadd style="padding:var(--sp-4) var(--sp-10);font-size:var(--fs-xs)">+ روابط</button>
    </div>`;
  }).join('');
  box.querySelectorAll('[data-ci]').forEach((row) => {
    const c = row.dataset.ci;
    row.querySelectorAll('[data-cidel]').forEach((b) => b.addEventListener('click', () => { (COLOR_IMGS[c] || []).splice(Number(b.dataset.cidel), 1); paintColorImgs(); }));
    row.querySelector('[data-ciup]').addEventListener('change', async (e) => {
      for (const f of [...e.target.files]) {
        try {
          const dataUrl = await resizeImage(f);
          const up = await LM.api('/api/admin/upload', { method: 'POST', headers: auth(), body: JSON.stringify({ data: dataUrl.split(',')[1], content_type: 'image/jpeg' }) });
          (COLOR_IMGS[c] = COLOR_IMGS[c] || []).push(up.url);
        } catch (e2) { if (e2.status === 401) return logout401(); }
      }
      paintColorImgs();
    });
    row.querySelector('[data-ciadd]').addEventListener('click', () => {
      const urls = row.querySelector('[data-ciurl]').value.split(/[،,]/).map((x) => x.trim()).filter(Boolean);
      if (urls.length) { COLOR_IMGS[c] = (COLOR_IMGS[c] || []).concat(urls); paintColorImgs(); }
    });
  });
}

/* ===== Excel bulk import ===== */

// --- Telegram pull ---
document.getElementById('tgPull').addEventListener('click', async () => {
  const btn = document.getElementById('tgPull'), msg = document.getElementById('tgMsg');
  btn.disabled = true; msg.textContent = 'بيسحب من تليجرام...';
  try {
    let total = 0, photos = 0, again = true, guard = 0, failed = 0, big = 0, lastErr = '';
    while (again && guard++ < 10) {
      const r = await LM.api('/api/admin/telegram/pull', { method: 'POST', headers: auth(), body: '{}' });
      total += r.products_created || 0;
      photos += r.photos_seen || 0;
      failed += r.failed || 0; big += r.too_big || 0; if (r.errors && r.errors.length) lastErr = r.errors[0];
      again = !!r.more;
    }
    msg.textContent = total ? `اتعمل ${total} مسودة منتج (${photos} صورة) في تاب الموافقات ✓${failed || big ? ` — ${failed + big} صورة ماتسحبتش` : ''}` : (failed || big ? `لقينا صور بس ماقدرناش نسحبها (${failed + big}${lastErr ? ': ' + lastErr : ''}) — جرب تاني، الصور لسه محفوظة عند تليجرام` : (photos ? 'مفيش صور جديدة — الرسايل القديمة بس' : 'مفيش حاجة جديدة عند البوت'));
  } catch (e) {
    if (e.status === 401) return logout401();
    const d = e.data || {};
    msg.textContent = e.status === 400 && d.error === 'telegram not configured' ? 'بوت تليجرام لسه مش متوصل — اضبطه من تاب المستخدمين/الإعدادات'
      : e.status === 502 ? 'تليجرام مش بيرد الآن' + (d.detail ? ' (' + d.detail + ')' : '') + ' — جرب بعد شوية'
      : e.status === 403 ? 'مفيش صلاحية — السحب للمالك بس'
      : 'حصلت مشكلة في السحب (' + (e.status || 'النت') + (d.error ? ': ' + d.error : '') + ') — جرب مجددًا';
  }
  btn.disabled = false;
});
document.getElementById('impFile').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0]; e.target.value = '';
  if (!f) return;
  if (typeof XLSX === 'undefined') return LM.toast('مكتبة الإكسل لسه بتحمل — ثانية وحاول مجددًا');
  let rows;
  try {
    const wb = XLSX.read(await f.arrayBuffer());
    rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
  } catch { return LM.toast('مش قادرين نقرا الملف — تأكد إنه xlsx'); }
  rows = rows.filter((r) => String(r['اسم المنتج'] || '').trim());
  if (!rows.length) return LM.toast('مفيش صفوف منتجات في الملف');
  const msg = document.getElementById('impMsg');
  let created = 0, errors = [];
  for (let i = 0; i < rows.length; i += 4) {
    msg.textContent = `جاري استيراد ${Math.min(i + 4, rows.length)} من ${rows.length}...`;
    try {
      const r = await LM.api('/api/admin/products/import', { method: 'POST', headers: auth(), body: JSON.stringify({ rows: rows.slice(i, i + 4) }) });
      created += r.created || 0; errors = errors.concat(r.errors || []);
    } catch (e2) { if (e2.status === 401) return logout401(); errors.push({ row: i + 2, msg: 'مشكلة سيرفر' }); }
  }
  msg.innerHTML = `✅ اتستورد <b>${created}</b> منتج` + (errors.length ? ` — ⚠️ ${errors.length} صف متخطي: ` + errors.slice(0, 4).map((x) => `صف ${x.row} (${escHtml(String(x.msg).slice(0, 50))})`).join(' | ') : '');
  loadProducts();
});

/* ===== Vendor product approval queue (owner) ===== */
async function loadApprovals() {
  const box = document.getElementById('apprList');
  if (!box) return;
  box.innerHTML = '<div class="glass" style="padding:var(--sp-16)" class="loading">جاري التحميل...</div>';
  try {
    const d = await LM.api('/api/admin/approvals', { headers: auth() });
    NAV_BADGES.approvals = d.pending.length || 0; updateNavBadges();
    if (!d.pending.length) { box.innerHTML = '<div class="glass empty" style="padding:var(--sp-20)">مفيش منتجات مستنية مراجعة — كل حاجة متظبطة ✅</div>'; return; }
    box.innerHTML = d.pending.map((p) => {
      const img = p.image_url || (p.images && p.images[0]) || '';
      return `<div class="glass" style="padding:var(--sp-14) var(--sp-16);margin-bottom:var(--sp-10);display:flex;gap:var(--sp-14);align-items:center;flex-wrap:wrap">
        ${img ? `<img src="${escAttr(img)}" style="width:var(--size-64);height:var(--size-64);object-fit:cover;border-radius:var(--r-10);border:var(--size-1) solid var(--line)" alt="">` : ''}
        <div style="flex:1;min-width:var(--size-200)">
          <b>${escHtml(p.name)}</b> <span class="tag" style="direction:ltr;unicode-bidi:embed">${escHtml(p.code || '')}</span>
          <div class="tag">${escHtml(p.category || '')}${p.subcategory ? ' / ' + escHtml(p.subcategory) : ''} — ${LM.money(p.price)}${p.active ? '' : ' (موقوف)'}</div>
          <div class="tag" style="color:var(--bur)">🏪 ${escHtml(p.vendor_name || p.vendor || '')}</div>
        </div>
        <div style="display:flex;gap:var(--sp-8);flex-wrap:wrap">
          <button class="btn" style="min-height:var(--size-36);padding:0 var(--sp-16);font-size:var(--fs-13);background:var(--color-x2e7d32)" data-appr="${p.id}">موافقة</button>
          <button class="btn ghost" style="min-height:var(--size-36);padding:0 var(--sp-14);font-size:var(--fs-13);color:var(--color-danger)" data-rej="${p.id}" data-name="${escAttr(p.name)}">رفض</button>
        </div>
      </div>`;
    }).join('');
    box.querySelectorAll('[data-appr]').forEach((b) => b.addEventListener('click', async () => {
      try {
        await LM.api('/api/admin/approvals', { method: 'POST', headers: auth(), body: JSON.stringify({ id: Number(b.dataset.appr), action: 'approve' }) });
        LM.toast('المنتج اتوافق عليه وظهر على الموقع ✅'); loadApprovals(); loadProducts();
      } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نوافق الآن'); }
    }));
    box.querySelectorAll('[data-rej]').forEach((b) => b.addEventListener('click', async () => {
      const reason = prompt(`سبب رفض "${b.dataset.name}"؟ (السبب ده هيظهر للتاجر)`);
      if (!reason || !reason.trim()) return;
      try {
        await LM.api('/api/admin/approvals', { method: 'POST', headers: auth(), body: JSON.stringify({ id: Number(b.dataset.rej), action: 'reject', reason: reason.trim() }) });
        LM.toast('اترفض ووصله السبب'); loadApprovals(); loadProducts();
      } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نرفض الآن'); }
    }));
  } catch (e) { if (e.status === 401) return logout401(); box.innerHTML = '<div class="glass empty" style="padding:var(--sp-20)">مش قادرين نحمل قائمة الموافقات.</div>'; }
}

/* ===== Admin navigation: sidebar (desktop/tablet) + bottom bar & sheet (phone) ===== */
const SUBST = { new: 'جديد', accepted: 'في التجهيز', ready: 'جاهز للاستلام', picked_up: 'اتسلّم للمندوب', oos_flagged: 'نقص مخزون' };
const NAV_BADGES = { orders: 0, approvals: 0, vorders: 0, reqs: 0 };
const IC = {
  orders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 20c.7-3.4 2.9-5 5.5-5s4.8 1.6 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.4c2.3.3 4.2 1.7 4.9 4.4"/></svg>',
  tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13l-7 7-9-9V4h7z"/><circle cx="8.5" cy="8.5" r="1.4"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2.4 2.4 3.3-.5.7 3.3 3 1.6-1.4 3.2 1.4 3.2-3 1.6-.7 3.3-3.3-.5L12 22l-2.4-2.4-3.3.5-.7-3.3-3-1.6L4 12 2.6 8.8l3-1.6.7-3.3 3.3.5z"/><path d="M8.5 12l2.3 2.3 4.7-4.8"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4m0 0l-4 4m4-4l4 4"/><path d="M4 20h16"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/></svg>',
  box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>',
  store: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9l1-5h14l1 5"/><path d="M4 9h16v11H4z"/><path d="M9.5 20v-6h5v6"/></svg>',
  mega: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l14-5v12L3 13z"/><path d="M7 13.5V17a2 2 0 0 0 4 0v-2.2"/></svg>',
  img: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-7 7"/></svg>',
  brush: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-.9 1.3-1.9-.8-1.2.2-2.6 1.7-2.6H17a4 4 0 0 0 4-4c0-5-4-9.5-9-9.5z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="12" cy="7.5" r="1.2"/><circle cx="16.5" cy="11" r="1.2"/></svg>',
  truck: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M1 5h13v11H1z"/><path d="M14 9h4l3 3v4h-7"/><circle cx="6" cy="18.5" r="1.8"/><circle cx="17" cy="18.5" r="1.8"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 7H4a2 2 0 0 1 0-4h14v4"/><path d="M4 7v12a2 2 0 0 0 2 2h14V7"/><circle cx="16.5" cy="13.5" r="1.3"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
};
const NAV_MENU = [
  { g: 'الرئيسية', items: [
    { t: 'home', l: 'الرئيسية', ic: 'chart', roles: 'owner orders products' },
  ]},
  { g: 'المبيعات', items: [
    { t: 'orders', l: 'الطلبات', ic: 'orders', roles: 'owner orders', badge: 'orders' },
    { t: 'vorders', l: 'طلباتي', ic: 'box', roles: 'vendor', badge: 'vorders' },
    { t: 'requests', l: 'شكاوى وتقييمات', ic: 'check', roles: 'owner orders', badge: 'reqs' },
    { t: 'customers', l: 'العملاء', ic: 'users', roles: 'owner orders' },
  ]},
  { g: 'الكتالوج', items: [
    { t: 'products', l: 'المنتجات', ic: 'tag', roles: 'owner products vendor' },
    { t: 'approvals', l: 'الموافقات', ic: 'check', roles: 'owner', badge: 'approvals' },
    { t: 'bulk', l: 'إضافة بالجملة', ic: 'up', roles: 'owner products vendor' },
    { t: 'ximport', l: 'استيراد Excel', ic: 'up', roles: 'owner' },
    { t: 'cats', l: 'الأقسام', ic: 'grid', roles: 'owner products' },
    { t: 'inventory', l: 'المخزون', ic: 'box', roles: 'owner products orders' },
  ]},
  { g: 'التجار', items: [
    { t: 'vendors', l: 'حسابات التجار', ic: 'store', roles: 'owner' },
    { t: 'vsales', l: 'مبيعاتي وكشف الحساب', ic: 'chart', roles: 'vendor' },
  ]},
  { g: 'التسويق', items: [
    { t: 'coupons', l: 'الكوبونات والبكسل', ic: 'mega', roles: 'owner' },
    { t: 'banners', l: 'البنرات', ic: 'img', roles: 'owner' },
  ]},
  { g: 'الإعدادات', items: [
    { t: 'logo', l: 'اللوجو', ic: 'brush', roles: 'owner' },
    { t: 'theme', l: 'المظهر', ic: 'brush', roles: 'owner' },
    { t: 'shipping', l: 'الشحن', ic: 'truck', roles: 'owner' },
    { t: 'payments', l: 'طرق الدفع', ic: 'wallet', roles: 'owner' },
    { t: 'expenses', l: 'المصروفات', ic: 'wallet', roles: 'owner' },
    { t: 'staff', l: 'المستخدمين', ic: 'lock', roles: 'owner' },
    { t: 'zones', l: 'مناطق محظورة', ic: 'truck', roles: 'owner' },
    { t: 'activity', l: 'سجل النشاط', ic: 'chart', roles: 'owner' },
    { t: 'aff', l: 'المسوّقين', ic: 'chart', roles: 'owner' },
  ]},
];

function navItemsFor() {
  return NAV_MENU.map((g) => ({ g: g.g, items: g.items.filter((i) => i.roles.split(' ').includes(role)) })).filter((g) => g.items.length);
}
function navItemHtml(i) {
  const n = i.badge ? NAV_BADGES[i.badge] : 0;
  return `<button class="adm-item" data-navtab="${i.t}">${IC[i.ic] || ''}<span>${i.l}</span>${n ? `<span class="adm-badge">${n > 99 ? '99+' : n}</span>` : ''}</button>`;
}
function buildNav() {
  const groups = navItemsFor();
  const nav = document.getElementById('admNav');
  if (nav) nav.innerHTML = groups.map((g) => `<div class="adm-group"><div class="adm-group-t">${g.g}</div>${g.items.map(navItemHtml).join('')}</div>`).join('');
  const sheet = document.getElementById('admSheet');
  if (sheet) sheet.innerHTML = '<h3>القائمة</h3>' + groups.map((g) => `<div class="adm-group"><div class="adm-group-t">${g.g}</div>${g.items.map(navItemHtml).join('')}</div>`).join('');
  // bottom bar: first 3 visible items + menu
  const flat = groups.flatMap((g) => g.items);
  const bottom = document.getElementById('admBottom');
  if (bottom) {
    bottom.innerHTML = flat.slice(0, 3).map((i) => {
      const n = i.badge ? NAV_BADGES[i.badge] : 0;
      return `<button data-navtab="${i.t}">${IC[i.ic] || ''}<span>${i.l.split(' ')[0]}</span>${n ? `<span class="adm-badge">${n > 99 ? '99+' : n}</span>` : ''}</button>`;
    }).join('') + `<button data-navmenu>${IC.menu}<span>القائمة</span></button>`;
  }
  document.querySelectorAll('[data-navtab]').forEach((b) => b.addEventListener('click', () => {
    const t = document.querySelector(`.adm-tabs button[data-tab="${b.dataset.navtab}"]`);
    if (t) t.click();
    closeSheet();
  }));
  document.querySelectorAll('[data-navmenu]').forEach((b) => b.addEventListener('click', openSheet));
  const cur = document.querySelector('.adm-tabs button.on');
  if (cur) setNavActive(cur.dataset.tab);
}
function setNavActive(tab) {
  document.querySelectorAll('[data-navtab]').forEach((b) => b.classList.toggle('on', b.dataset.navtab === tab));
  const nav = document.getElementById('admSide'); const on = nav && nav.querySelector('[data-navtab].on');
  if (on && nav.offsetParent !== null) {
    let ind = nav.querySelector('.adm-ind'); if (!ind) { ind = document.createElement('span'); ind.className = 'adm-ind'; nav.appendChild(ind); }
    const rn = nav.getBoundingClientRect(), ro = on.getBoundingClientRect();
    ind.style.height = ro.height + 'px'; ind.style.transform = 'translateY(' + (ro.top - rn.top + nav.scrollTop) + 'px)';
  }
}
function updateNavBadges() {
  document.querySelectorAll('[data-navtab]').forEach((b) => {
    const item = NAV_MENU.flatMap((g) => g.items).find((i) => i.t === b.dataset.navtab);
    if (!item || !item.badge) return;
    const n = NAV_BADGES[item.badge] || 0;
    let el = b.querySelector('.adm-badge');
    if (n && !el) { el = document.createElement('span'); el.className = 'adm-badge'; b.appendChild(el); }
    if (el) { if (n) { el.textContent = n > 99 ? '99+' : n; el.style.display = ''; } else el.style.display = 'none'; }
  });
}
function openSheet() {
  document.getElementById('admSheet').style.display = '';
  document.getElementById('admSheetBg').style.display = '';
}
function closeSheet() {
  const sh = document.getElementById('admSheet'), bg = document.getElementById('admSheetBg');
  if (sh) sh.style.display = 'none';
  if (bg) bg.style.display = 'none';
}
document.addEventListener('DOMContentLoaded', () => {
  const bg = document.getElementById('admSheetBg');
  if (bg) bg.addEventListener('click', closeSheet);
});

/* ===== Vendor: my orders (preparation flow) ===== */
let vOrderFilter = '', vOrderPage = 1, vLastNew = null;
async function loadVOrders() {
  const list = document.getElementById('vOrdersList');
  list.innerHTML = '<div class="glass" style="padding:var(--sp-20);text-align:center">جاري التحميل...</div>';
  try {
    const d = await LM.api(`/api/vendor/orders?status=${vOrderFilter}&page=${vOrderPage}`, { headers: auth() });
    NAV_BADGES.vorders = d.new_count || 0; updateNavBadges();
    const fmtD = (t) => String(t || '').slice(0, 16).replace('T', ' ');
    if (!d.suborders.length) { list.innerHTML = '<div class="glass" style="padding:var(--sp-24);text-align:center;color:var(--mute)">مفيش طلبات هنا لسه.</div>'; document.getElementById('vOrdersPager').innerHTML = ''; return; }
    list.innerHTML = d.suborders.map((s) => {
      const deadline = s.accepted_at ? fmtD(new Date(new Date(String(s.accepted_at).replace(' ', 'T') + 'Z').getTime() + 24 * 3600e3).toISOString()) : '';
      const actions =
        s.status === 'new' ? `<button class="btn" style="min-height:var(--size-36);font-size:var(--fs-13)" data-vacc="${s.id}">تأكيد التوفر وبدء التجهيز</button>
          <button class="btn ghost" style="min-height:var(--size-36);font-size:var(--fs-13);color:var(--color-xb3261e)" data-voos="${s.id}" data-code="${escAttr(s.code)}">قطعة مش متوفرة</button>` :
        s.status === 'accepted' ? `<button class="btn" style="min-height:var(--size-36);font-size:var(--fs-13);background:var(--color-x1e7b3c)" data-vready="${s.id}">جاهز للاستلام 📦</button>
          <button class="btn ghost" style="min-height:var(--size-36);font-size:var(--fs-13);color:var(--color-xb3261e)" data-voos="${s.id}" data-code="${escAttr(s.code)}">قطعة مش متوفرة</button>` : '';
      return `<div class="glass vsub-card">
        <div style="display:flex;align-items:center;gap:var(--sp-8);flex-wrap:wrap">
          <b style="font-size:var(--fs-15)">${escHtml(s.code)}</b>
          <span class="vsub-chip ${s.status}">${SUBST[s.status] || s.status}</span>
          <span class="tag" style="margin-inline-start:auto">${fmtD(s.order_at)}</span>
        </div>
        <div style="margin:var(--sp-10) 0;font-size:var(--fs-sm);line-height:var(--lh-2)">${s.items.map((i) => `• ${escHtml(i.name)}${i.code ? ' <span class="tag">' + escHtml(i.code) + '</span>' : ''}${i.color ? ' — لون ' + escHtml(i.color) : ''}${i.size ? ' — مقاس ' + escHtml(i.size) : ''} <b>×${i.qty}</b> (${LM.money(i.price * i.qty)})`).join('<br>')}</div>
        <div style="display:flex;align-items:center;gap:var(--sp-8);flex-wrap:wrap">
          <b>إجمالي قطعك: ${LM.money(s.total)}</b>
          <span style="margin-inline-start:auto"></span>${actions}
        </div>
        ${s.status === 'accepted' && deadline ? `<div class="tag" style="margin-top:var(--sp-8);color:var(--color-x1d4fa1)">⏱ المفروض يكون جاهز قبل ${deadline} (٢٤ ساعة من التأكيد)</div>` : ''}
        ${s.status === 'ready' ? `<div class="tag" style="margin-top:var(--sp-8);color:var(--color-x1e7b3c)">في انتظار المندوب — جهّز القطع مغلّفة وعليها رقم الطلب</div>` : ''}
        ${s.status === 'picked_up' ? `<div class="tag" style="margin-top:var(--sp-8)">اتسلّم للمندوب ${s.picked_up_at ? 'في ' + fmtD(s.picked_up_at) : ''} ✓</div>` : ''}
        ${s.status === 'oos_flagged' ? `<div class="tag" style="margin-top:var(--sp-8);color:var(--color-xb3261e)">بلّغت إن في قطعة مش متوفرة${s.oos_note ? ': ' + escHtml(s.oos_note) : ''} — الإدارة هتتواصل مع العميل وتتصرف</div>` : ''}
      </div>`;
    }).join('');
    list.querySelectorAll('[data-vacc]').forEach((b) => b.addEventListener('click', () => vOrderAction(Number(b.dataset.vacc), 'accept', b)));
    list.querySelectorAll('[data-vready]').forEach((b) => b.addEventListener('click', () => vOrderAction(Number(b.dataset.vready), 'ready', b)));
    list.querySelectorAll('[data-voos]').forEach((b) => b.addEventListener('click', async () => {
      const note = prompt(`إيه القطعة الذي مش متوفرة في الطلب ${b.dataset.code}؟ (الوصف بيوصل للإدارة)`);
      if (note === null) return;
      vOrderAction(Number(b.dataset.voos), 'oos', b, note);
    }));
    const pages = Math.ceil(d.total / d.limit);
    document.getElementById('vOrdersPager').innerHTML =
      (vOrderPage > 1 ? `<button class="btn ghost" data-vpg="${vOrderPage - 1}">السابق</button>` : '') +
      (pages > 1 ? `<span style="align-self:center;font-size:var(--fs-13);color:var(--mute)">صفحة ${vOrderPage} من ${pages}</span>` : '') +
      (vOrderPage < pages ? `<button class="btn ghost" data-vpg="${vOrderPage + 1}">التالي</button>` : '');
    document.querySelectorAll('#vOrdersPager [data-vpg]').forEach((b) => b.addEventListener('click', () => { vOrderPage = Number(b.dataset.vpg); loadVOrders(); }));
  } catch (e) { if (e.status === 401) return logout401(); list.innerHTML = '<div class="glass" style="padding:var(--sp-24);text-align:center;color:var(--mute)">مش قادرين نحمل الطلبات — الخدمة مش متاحة.</div>'; }
}
async function vOrderAction(id, action, btn, note) {
  btn.disabled = true;
  try {
    await LM.api('/api/vendor/orders', { method: 'POST', headers: auth(), body: JSON.stringify({ id, action, note }) });
    LM.toast(action === 'accept' ? 'اتأكد — عندك ٢٤ ساعة تجهّز القطع' : action === 'ready' ? 'تمام 📦 المندوب هيعدّي يستلم' : 'البلاغ وصل للإدارة');
    loadVOrders();
  } catch (e) { btn.disabled = false; if (e.status === 401) return logout401(); LM.toast('العملية مشت — حاول مجددًا'); }
}
async function pollVendorOrders() {
  try {
    const d = await LM.api('/api/vendor/orders?page=1', { headers: auth() });
    if (vLastNew !== null && d.new_count > vLastNew) {
      beep(); LM.toast(`طلب جديد فيه قطع من محلك! (${d.new_count})`);
      if (document.querySelector('[data-tab="vorders"]').classList.contains('on')) loadVOrders();
    }
    vLastNew = d.new_count;
    NAV_BADGES.vorders = d.new_count || 0; updateNavBadges();
  } catch (e) { if (e.status === 401) return logout401(); }
}

/* ===== Vendor: sales + statement ===== */
async function loadVSales() {
  const grid = document.getElementById('vSalesGrid');
  const from = document.getElementById('vsFrom').value, to = document.getElementById('vsTo').value;
  grid.innerHTML = '<div class="glass stat"><b>...</b><span>جاري التحميل</span></div>';
  try {
    const q = (from || to) ? `?from=${from}&to=${to}` : '';
    const s = await LM.api('/api/vendor/stats' + q, { headers: auth() });
    grid.innerHTML = `
      <div class="glass stat"><b>${LM.money(s.delivered_sales)}</b><span>مبيعات متسلَّمة</span></div>
      <div class="glass stat"><b>${LM.money(s.pending_sales)}</b><span>في الطريق (لسه)</span></div>
      <div class="glass stat"><b>${LM.money(s.returned_sales)}</b><span>مرتجع / ملغي</span></div>
      <div class="glass stat"><b>${s.orders_count}</b><span>عدد الطلبات</span></div>
      <div class="glass stat"><b>${s.items_sold}</b><span>قطعة اتباعت</span></div>
      <div class="glass stat"><b>${LM.money(s.net_payable)}</b><span>صافي مستحق لك الآن</span></div>`;
    document.getElementById('vBestSellers').innerHTML = (s.best_sellers || []).length ? `<div class="glass" style="padding:var(--sp-12) var(--sp-16);margin-bottom:var(--sp-12);font-size:var(--fs-13p5)"><b>الأكثر مبيعًا${from || to ? ' في الفترة دي' : ''}:</b> ${s.best_sellers.map((b2) => `${escHtml(b2.name)} (${b2.qty})`).join(' — ')}</div>` : '';
    document.getElementById('vLowStock').innerHTML = (s.low_stock || []).length ? `<div class="glass" style="padding:var(--sp-12) var(--sp-16);font-size:var(--fs-13p5);border-inline-start:var(--size-4) solid var(--color-xb3541e)"><b>⚠️ مخزون قليل — حدّث الكميات أو حُذف المنتج هيتقفل:</b><br>${s.low_stock.map((l) => `${escHtml(l.name)}${l.code ? ' (' + escHtml(l.code) + ')' : ''}: متبقي <b>${l.left}</b>`).join('<br>')}</div>` : '';
    document.getElementById('vStatement').innerHTML = `
      <h3 style="font-size:var(--fs-15);margin-bottom:var(--sp-8)">كشف حسابك مع باندا كيدز</h3>
      <div class="vend-nums">
        <div class="cell"><b>${LM.money(s.gross_delivered)}</b><span>مبيعات متسلَّمة (كل الفترات)</span></div>
        <div class="cell"><b>${LM.money(s.commission_due)}</b><span>عمولة باندا كيدز (${s.commission_pct}%)</span></div>
        <div class="cell"><b>${LM.money(s.settled_total)}</b><span>اتدفع لك قبل هكذا</span></div>
        <div class="cell"><b style="color:var(--bur)">${LM.money(s.net_payable)}</b><span>الصافي المستحق لك</span></div>
      </div>
      ${(s.settlements || []).length ? `<div class="tag" style="margin-top:var(--sp-6)">آخر الدفعات:<br>${s.settlements.map((st) => `• ${LM.money(st.amount)} — ${CT(st.created_at).slice(0, 10)}${st.note ? ' — ' + escHtml(st.note) : ''}`).join('<br>')}</div>` : '<div class="tag" style="margin-top:var(--sp-6)">لسه مفيش دفعات متسجلة.</div>'}`;
  } catch (e) { if (e.status === 401) return logout401(); grid.innerHTML = '<div class="glass stat"><b>—</b><span>الخدمة مش متاحة</span></div>'; }
}
document.addEventListener('DOMContentLoaded', () => {
  const ap = document.getElementById('vsApply');
  if (ap) ap.addEventListener('click', loadVSales);
  document.querySelectorAll('#vOrderFilter button').forEach((b) => b.addEventListener('click', () => {
    vOrderFilter = b.dataset.st; vOrderPage = 1;
    document.querySelectorAll('#vOrderFilter button').forEach((x) => x.classList.toggle('on', x === b));
    loadVOrders();
  }));
});

/* ===== Owner: vendor statements ===== */
async function loadVendors() {
  const list = document.getElementById('vendorsList');
  list.innerHTML = '<div class="glass" style="padding:var(--sp-20);text-align:center">جاري التحميل...</div>';
  try {
    const d = await LM.api('/api/admin/vendors', { headers: auth() });
    if (!d.vendors.length) { list.innerHTML = '<div class="glass" style="padding:var(--sp-24);text-align:center;color:var(--mute)">مفيش حسابات تجار لسه — ضيف تاجر من تبويب المستخدمين.</div>'; return; }
    list.innerHTML = d.vendors.map((v) => `
      <div class="glass vend-card">
        <div style="display:flex;align-items:center;gap:var(--sp-8);flex-wrap:wrap">
          <b style="font-size:var(--fs-15)">🏪 ${escHtml(v.display_name || v.username)}</b>
          <span class="tag" style="direction:ltr">@${escHtml(v.username)}</span>
          <span class="tag">عمولة ${v.commission_pct}%</span>
          ${!v.active ? '<span class="vsub-chip oos_flagged">موقوف</span>' : ''}
          ${(v.pipeline.oos_flagged || 0) ? `<span class="vsub-chip oos_flagged">⚠️ ${v.pipeline.oos_flagged} بلاغ نقص مخزون</span>` : ''}
          ${(v.pipeline.new || 0) ? `<span class="vsub-chip new">${v.pipeline.new} طلب جديد عنده</span>` : ''}
          ${(v.pipeline.ready || 0) ? `<span class="vsub-chip ready">${v.pipeline.ready} جاهز للاستلام</span>` : ''}
        </div>
        <div class="vend-nums">
          <div class="cell"><b>${LM.money(v.delivered_sales)}</b><span>مبيعات متسلَّمة</span></div>
          <div class="cell"><b>${LM.money(v.pending_sales)}</b><span>في الطريق</span></div>
          <div class="cell"><b>${LM.money(v.returned_sales)}</b><span>مرتجع / ملغي</span></div>
          <div class="cell"><b>${v.orders_count}</b><span>طلب</span></div>
          <div class="cell"><b>${v.items_sold}</b><span>قطعة</span></div>
          <div class="cell"><b>${LM.money(v.commission_due)}</b><span>عمولة باندا كيدز</span></div>
          <div class="cell"><b>${LM.money(v.settled_total)}</b><span>اتدفع له</span></div>
          <div class="cell"><b style="color:var(--bur)">${LM.money(v.net_payable)}</b><span>الصافي المستحق له</span></div>
        </div>
        <div style="display:flex;gap:var(--sp-8);flex-wrap:wrap;align-items:end;margin-top:var(--sp-6)">
          <div class="field" style="margin:0;flex:0 0 130px"><label>مبلغ الدفعة (ج.م)</label><input type="number" min="1" step="any" id="stl-${escAttr(v.username)}" style="direction:ltr"></div>
          <div class="field" style="margin:0;flex:1;min-width:var(--size-160)"><label>ملاحظة (اختياري)</label><input id="stn-${escAttr(v.username)}" placeholder="مثال: تسوية أسبوع ٤٨"></div>
          <button class="btn" style="min-height:var(--size-38)" data-settle="${escAttr(v.username)}">تسجيل دفعة</button>
        </div>
        ${v.settlements.length ? `<div class="tag" style="margin-top:var(--sp-10)">آخر الدفعات:<br>${v.settlements.map((st) => `• ${LM.money(st.amount)} — ${CT(st.created_at).slice(0, 10)}${st.note ? ' — ' + escHtml(st.note) : ''} <a href="#" data-stdel2="${st.id}" style="color:var(--color-danger)">حذف</a>`).join('<br>')}</div>` : ''}
      </div>`).join('');
    list.querySelectorAll('[data-settle]').forEach((b) => b.addEventListener('click', async () => {
      const amt = Number(document.getElementById('stl-' + b.dataset.settle).value);
      const note = document.getElementById('stn-' + b.dataset.settle).value.trim();
      if (!amt || amt <= 0) { LM.toast('اكتبوا مبلغ الدفعة الأول'); return; }
      if (!(await askOk(`تسجيل دفعة ${amt} ج.م للتاجر ${b.dataset.settle}؟ تأكد إن الفلوس اتسلّمت فعلًا قبل التسجيل.`))) return;
      try { await LM.api('/api/admin/vendors', { method: 'POST', headers: auth(), body: JSON.stringify({ vendor: b.dataset.settle, amount: amt, note }) }); LM.toast('الدفعة تم تسجيل ✅'); loadVendors(); }
      catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نسجّل الدفعة'); }
    }));
    list.querySelectorAll('[data-stdel2]').forEach((b) => b.addEventListener('click', async (e) => {
      e.preventDefault();
      if (!(await askOk('حذف الدفعة دي من السجل؟ (لو تم تسجيل بالغلط)'))) return;
      try { await LM.api('/api/admin/vendors?id=' + b.dataset.stdel2, { method: 'DELETE', headers: auth() }); loadVendors(); }
      catch (e2) { if (e2.status === 401) return logout401(); }
    }));
  } catch (e) { if (e.status === 401) return logout401(); list.innerHTML = '<div class="glass" style="padding:var(--sp-24);text-align:center;color:var(--mute)">مش قادرين نحمل حسابات التجار.</div>'; }
}


/* ===== Owner: affiliates ===== */
const AFF_ST = { pending: 'قيد المراجعة', active: 'مفعّل', paused: 'متوقف', banned: 'موقوف' };
let affInit = false;
async function affPost(body) { return LM.api('/api/admin/affiliates', { method: 'POST', headers: auth(), body: JSON.stringify(body) }); }
async function loadAff() {
  const tbl = document.getElementById('affTbl');
  if (!affInit) {
    affInit = true;
    document.getElementById('affSt').addEventListener('change', loadAff);
    document.getElementById('affOn').addEventListener('change', async (e) => { try { await affPost({ enabled: e.target.checked }); LM.toast(e.target.checked ? 'المسوّقين اشتغلوا (الكوكي والرابط بيحتاجوا تفعيل الواجهة)' : 'المسوّقين اتقفلوا'); } catch (er) { LM.toast('مش قادرين نغيّر الحالة'); } });
    document.getElementById('affRateSave').addEventListener('click', async () => { try { await affPost({ default_rate: Number(document.getElementById('affRate').value) }); LM.toast('تم الحفظ النسبة'); } catch (e) { LM.toast('النسبة لازم تبقى من 0 لـ 50'); } });
    document.getElementById('tab-aff').addEventListener('click', affClick);
  }
  tbl.innerHTML = '<tr><td class="loading">جاري التحميل...</td></tr>';
  try {
    const st = document.getElementById('affSt').value;
    const d = await LM.api('/api/admin/affiliates' + (st ? '?status=' + st : ''), { headers: auth() });
    document.getElementById('affRate').value = d.default_rate; document.getElementById('affOn').checked = !!d.enabled;
    tbl.innerHTML = d.affiliates.length ? '<tr><th>المسوّق</th><th>الكود</th><th>زيارات</th><th>طلبات</th><th>مُسلَّمة</th><th>معلّق</th><th>معتمد</th><th>مدفوع</th><th>الحالة</th><th></th></tr>' + d.affiliates.map((a) => `<tr><td><b>${escHtml(a.name)}</b><div class="tag" dir="ltr">${escHtml(a.phone)}</div><div class="tag">${escHtml(a.wallet_type === 'instapay' ? 'إنستاباي' : 'فودافون كاش')} ${escHtml(a.wallet_number || '')}</div></td><td dir="ltr"><b>${escHtml(a.code)}</b>${a.rate_override != null ? `<div class="tag">${a.rate_override}%</div>` : ''}</td><td>${a.clicks}</td><td>${a.orders}</td><td>${a.delivered}</td><td>${a.pending}</td><td>${a.approved}</td><td>${a.paid}</td><td>${AFF_ST[a.status] || a.status}</td><td style="white-space:nowrap">${a.status !== 'active' ? `<button class="btn ghost" data-affs="${a.id}" data-v="active">تفعيل</button>` : `<button class="btn ghost" data-affs="${a.id}" data-v="paused">إيقاف</button>`} ${a.status !== 'banned' ? `<button class="btn ghost" data-affs="${a.id}" data-v="banned">حظر</button>` : ''} <button class="btn ghost" data-affr="${a.id}" data-cur="${a.rate_override ?? ''}">نسبة</button> <button class="btn ghost" data-affl="${a.id}">سجل</button></td></tr>`).join('') : '<tr><td class="empty">مفيش مسوّقين لسه.</td></tr>';
    const p = await LM.api('/api/admin/aff-payouts', { headers: auth() });
    document.getElementById('affPay').innerHTML = (p.payable.length ? `<p class="tag">المستحق دفعه (حد أدنى ${p.min_payout} ج.م):</p><table class="tbl">` + p.payable.map((r) => `<tr><td><b>${escHtml(r.name)}</b><div class="tag" dir="ltr">${escHtml(r.wallet_type === 'instapay' ? 'إنستاباي' : 'فودافون كاش')} ${escHtml(r.wallet_number || '')}</div></td><td>${r.n} طلب</td><td><b>${r.amount}</b> ج.م</td><td><button class="btn" data-affpay="${r.id}" data-amt="${r.amount}" data-nm="${escAttr(r.name)}" data-wt="${escAttr(r.wallet_type || 'other')}">تسجيل الدفع</button></td></tr>`).join('') + '</table><button class="btn ghost" id="affCsv">تصدير CSV</button>' : '<p class="empty">مفيش عمولات معتمدة وصلت الحد الأدنى.</p>') + (p.past.length ? '<p class="tag" style="margin-top:var(--sp-10)">آخر الدفعات:</p>' + p.past.map((x) => `<div class="tag">${escHtml(x.paid_at)} · ${escHtml(x.name)} · ${x.amount} ج.م · مرجع ${escHtml(x.reference || '')}</div>`).join('') : '');
  } catch (e) { if (e.status === 401) return logout401(); tbl.innerHTML = '<tr><td class="empty">مش قادرين نحمل المسوّقين.</td></tr>'; }
}
async function affClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  try {
    if (b.dataset.affs) { await affPost({ id: Number(b.dataset.affs), status: b.dataset.v }); LM.toast('اتحدّث'); return loadAff(); }
    if (b.dataset.affr) { const v = prompt('نسبة خاصة للمسوّق % (فاضي = الافتراضية). بتسري على الطلبات الجديدة بس.', b.dataset.cur); if (v === null) return; await affPost({ id: Number(b.dataset.affr), rate_override: v.trim() === '' ? null : Number(v) }); LM.toast('تم الحفظ'); return loadAff(); }
    if (b.dataset.affl) {
      const d = await LM.api('/api/admin/aff-orders?affiliate_id=' + b.dataset.affl, { headers: auth() });
      document.getElementById('affLedger').innerHTML = '<h3 style="font-size:var(--fs-md)">سجل العمولات</h3>' + (d.rows.length ? '<table class="tbl"><tr><th>الطلب</th><th>الأساس</th><th>%</th><th>العمولة</th><th>الحالة</th></tr>' + d.rows.map((r) => `<tr><td dir="ltr">${escHtml(r.order_code || r.order_id)}</td><td>${r.base_amount}</td><td>${r.rate}</td><td>${r.amount}</td><td>${escHtml(r.status)}${r.void_reason ? ' (' + escHtml(r.void_reason) + ')' : ''}</td></tr>`).join('') + '</table>' : '<p class="empty">مفيش عمولات.</p>');
      return;
    }
    if (b.dataset.affpay) {
      const ref = prompt(`دفع ${b.dataset.amt} ج.م لـ ${b.dataset.nm}. اكتبوا رقم العملية / المرجع بعد التحويل:`); if (!ref || !ref.trim()) return;
      await LM.api('/api/admin/aff-payouts', { method: 'POST', headers: auth(), body: JSON.stringify({ affiliate_id: Number(b.dataset.affpay), method: b.dataset.wt === 'instapay' ? 'instapay' : b.dataset.wt === 'vodafone_cash' ? 'vodafone_cash' : 'other', reference: ref.trim() }) }); LM.toast('تم تسجيل الدفع'); return loadAff();
    }
    if (b.id === 'affCsv') {
      const r = await fetch('/api/admin/aff-payouts?export=1', { headers: auth() }); if (r.status === 401) return logout401();
      const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'aff-payouts.csv'; a.click();
    }
  } catch (er) { if (er.status === 401) return logout401(); LM.toast('حصلت مشكلة'); }
}

/* ===== Owner: activity log ===== */
const ACT_KIND = { customer: 'حظر عملاء', zone: 'مناطق التوصيل', auth: 'دخول/حساب', product: 'منتجات', price: 'أسعار', stock: 'مخزون', order: 'طلبات', approval: 'موافقات', vendor: 'تجار/دفعات', settings: 'إعدادات', staff: 'مستخدمين', category: 'أقسام', banner: 'بنرات', coupon: 'كوبونات', shipping: 'شحن', expense: 'مصروفات', other: 'أخرى' };
let actPage = 1, actInit = false;
function actParams() {
  return { user: document.getElementById('actUser').value, kind: document.getElementById('actKind').value, from: document.getElementById('actFrom').value, to: document.getElementById('actTo').value, q: document.getElementById('actQ').value.trim() };
}
async function loadActivity(page) {
  actPage = page || 1;
  const tbl = document.getElementById('actTbl');
  if (!actInit) {
    actInit = true;
    document.getElementById('actKind').innerHTML = '<option value="">الكل</option>' + Object.entries(ACT_KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    document.getElementById('actApply').addEventListener('click', () => loadActivity(1));
    document.getElementById('actExport').addEventListener('click', () => exportCsv('activity', Object.fromEntries(Object.entries(actParams()).filter(([, v]) => v))));
  }
  tbl.innerHTML = '<tr><td class="loading">جاري التحميل...</td></tr>';
  try {
    const p = actParams();
    const qs = new URLSearchParams({ page: actPage, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v)) }).toString();
    const d = await LM.api('/api/admin/activity?' + qs, { headers: auth() });
    const us = document.getElementById('actUser');
    if (us.options.length <= 1 || d.users.length + 1 !== us.options.length) us.innerHTML = '<option value="">الكل</option>' + d.users.map((x) => `<option value="${escAttr(x)}" ${x === p.user ? 'selected' : ''}>${escHtml(x)}</option>`).join('');
    if (!d.rows.length) { tbl.innerHTML = '<tr><td class="empty">مفيش نشاط مسجّل بالفلتر ده.</td></tr>'; document.getElementById('actPager').innerHTML = ''; return; }
    const when = (t) => { try { return new Date(String(t).replace(' ', 'T') + 'Z').toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' }); } catch { return t; } };
    tbl.innerHTML = '<tr><th>الوقت</th><th>المستخدم</th><th>النوع</th><th>التفاصيل</th></tr>' + d.rows.map((r) => `<tr><td class="tag" style="white-space:nowrap">${escHtml(when(r.ts))}</td><td><b>${escHtml(r.actor)}</b>${r.role ? `<div class="tag">${escHtml(r.role)}</div>` : ''}</td><td><span class="tag">${escHtml(ACT_KIND[r.kind] || r.kind)}</span></td><td>${escHtml(r.summary)}</td></tr>`).join('');
    const pages = Math.ceil(d.total / d.limit);
    document.getElementById('actPager').innerHTML = pages > 1 ? `<button class="btn ghost" ${actPage <= 1 ? 'disabled' : ''} id="actPrev">السابق</button> <span class="tag">${actPage} / ${pages} (${d.total})</span> <button class="btn ghost" ${actPage >= pages ? 'disabled' : ''} id="actNext">التالي</button>` : `<span class="tag">${d.total} سجل</span>`;
    document.getElementById('actPrev')?.addEventListener('click', () => loadActivity(actPage - 1));
    document.getElementById('actNext')?.addEventListener('click', () => loadActivity(actPage + 1));
  } catch (e) { if (e.status === 401) return logout401(); tbl.innerHTML = '<tr><td class="empty">مش قادرين نحمل السجل.</td></tr>'; }
}


/* ===== customer blocks + delivery zones (owner) ===== */
let BLOCKS = [];
async function loadBlocks() {
  if (role !== 'owner') return;
  const box = document.getElementById('blkBox'); if (!box) return;
  box.style.display = '';
  if (!box.dataset.init) {
    box.dataset.init = 1;
    document.getElementById('blkAdd').addEventListener('click', async () => {
      const ph = document.getElementById('blkPhone').value.trim();
      if (!ph) return;
      await blockPhone(ph, '', document.getElementById('blkReason').value.trim());
      document.getElementById('blkPhone').value = ''; document.getElementById('blkReason').value = '';
    });
  }
  try {
    BLOCKS = (await LM.api('/api/admin/blocks', { headers: auth() })).blocks;
    document.getElementById('blkCount').textContent = `(${BLOCKS.length})`;
    const l = document.getElementById('blkList');
    l.innerHTML = BLOCKS.length ? BLOCKS.map((b) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:var(--sp-8);padding:var(--sp-6) 0;border-bottom:var(--size-1) solid var(--line)"><span><b style="direction:ltr;display:inline-block">${escHtml(b.phone)}</b> ${escHtml(b.name || '')}${b.reason ? ' — ' + escHtml(b.reason) : ''}</span><button class="btn ghost" style="min-height:var(--size-30);padding:0 var(--sp-10);font-size:var(--fs-xs)" data-unblk="${b.id}">فك الحظر</button></div>`).join('') : 'مفيش عملاء محظورين.';
    l.querySelectorAll('[data-unblk]').forEach((x) => x.addEventListener('click', async () => {
      if (!(await askOk('فك الحظر عن العميل ده؟'))) return;
      try { await LM.api('/api/admin/blocks?id=' + x.dataset.unblk, { method: 'DELETE', headers: auth() }); LM.toast('اتفك الحظر'); loadCustomers(); } catch { LM.toast('فشل'); }
    }));
  } catch (e) { if (e.status === 401) logout401(); }
}
async function blockPhone(phone, name, reason) {
  if (!(await askOk(`حظر ${name || phone}؟ مش هيقدر يعمل طلبات جديدة (برقم الموبايل أو نفس الجهاز).`))) return;
  try { await LM.api('/api/admin/blocks', { method: 'POST', headers: auth(), body: JSON.stringify({ phone, name, reason }) }); LM.toast('اتحظر'); loadCustomers(); }
  catch (e) { if (e.status === 401) return logout401(); LM.toast(e.status === 400 ? 'رقم الموبايل مش صحيح' : 'فشل الحظر'); }
}
async function unblockPhone(phone) {
  const b = BLOCKS.find((x) => x.phone === phone); if (!b) return;
  if (!(await askOk('فك الحظر عن العميل ده؟'))) return;
  try { await LM.api('/api/admin/blocks?id=' + b.id, { method: 'DELETE', headers: auth() }); LM.toast('اتفك الحظر'); loadCustomers(); } catch { LM.toast('فشل'); }
}

let znInit = false;
async function loadZones() {
  if (!znInit) {
    znInit = true;
    document.getElementById('znPaste').addEventListener('input', (e) => {
      const m = String(e.target.value).match(/(-?\d{1,3}\.\d+)\s*[,،]\s*(-?\d{1,3}\.\d+)/) || String(e.target.value).match(/@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/);
      if (m) { document.getElementById('znLat').value = m[1]; document.getElementById('znLng').value = m[2]; }
    });
    document.getElementById('znAdd').addEventListener('click', async () => {
      const body = { name: document.getElementById('znName').value.trim(), keywords: document.getElementById('znKw').value.trim(), lat: document.getElementById('znLat').value, lng: document.getElementById('znLng').value, radius_km: document.getElementById('znR').value, action: document.getElementById('znAct').value };
      if (!body.name) { LM.toast('اكتبوا اسم المنطقة'); return; }
      try {
        await LM.api('/api/admin/zones', { method: 'POST', headers: auth(), body: JSON.stringify(body) });
        ['znName', 'znKw', 'znPaste', 'znLat', 'znLng', 'znR'].forEach((i) => { document.getElementById(i).value = ''; });
        LM.toast('اتضافت المنطقة'); loadZones();
      } catch (e) { if (e.status === 401) return logout401(); LM.toast('لازم كلمات في العنوان، أو نقطة + نصف قطر'); }
    });
  }
  const box = document.getElementById('znList');
  try {
    const d = await LM.api('/api/admin/zones', { headers: auth() });
    box.innerHTML = d.zones.length ? d.zones.map((z) => `<div class="glass" style="padding:var(--sp-12) var(--sp-14);margin-bottom:var(--sp-8)">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:var(--sp-8);flex-wrap:wrap"><b>${escHtml(z.name)} ${z.active ? '' : '<span class="tag">(معطّلة)</span>'}</b>
      <span class="tag" style="color:${z.action === 'block' ? 'var(--color-danger-deep)' : 'var(--color-warning)'};font-weight:var(--fw-bold)">${z.action === 'block' ? '⛔ منع الطلب' : '⚠️ قبول مع تنبيه'}</span></div>
      <div class="tag">${z.kind === 'circle' ? `دائرة: ${z.lat}, ${z.lng} — ${z.radius_km} كم` : ''}${z.kind === 'circle' && z.keywords ? ' · ' : ''}${z.keywords ? 'كلمات: ' + escHtml(z.keywords) : ''}</div>
      <div style="display:flex;gap:var(--sp-8);margin-top:var(--sp-8);flex-wrap:wrap">
        <button class="btn ghost" style="min-height:var(--size-30);padding:0 var(--sp-12);font-size:var(--fs-xs)" data-zt="${z.id}" data-za="${z.active ? 0 : 1}">${z.active ? 'تعطيل' : 'تفعيل'}</button>
        <button class="btn ghost" style="min-height:var(--size-30);padding:0 var(--sp-12);font-size:var(--fs-xs)" data-zm="${z.id}" data-zmode="${z.action === 'block' ? 'flag' : 'block'}">${z.action === 'block' ? 'حوّلها لتنبيه فقط' : 'حوّلها لمنع'}</button>
        <button class="btn ghost" style="min-height:var(--size-30);padding:0 var(--sp-12);font-size:var(--fs-xs);color:var(--color-xb3261e)" data-zd="${z.id}">حذف</button></div></div>`).join('') : '<div class="glass tag" style="padding:var(--sp-14)">مفيش مناطق محظورة لسه.</div>';
    box.querySelectorAll('[data-zt]').forEach((x) => x.addEventListener('click', async () => { await LM.api('/api/admin/zones', { method: 'PATCH', headers: auth(), body: JSON.stringify({ id: Number(x.dataset.zt), active: x.dataset.za === '1' }) }); loadZones(); }));
    box.querySelectorAll('[data-zm]').forEach((x) => x.addEventListener('click', async () => { await LM.api('/api/admin/zones', { method: 'PATCH', headers: auth(), body: JSON.stringify({ id: Number(x.dataset.zm), action: x.dataset.zmode }) }); loadZones(); }));
    box.querySelectorAll('[data-zd]').forEach((x) => x.addEventListener('click', async () => { if (!(await askOk('حذف المنطقة دي؟'))) return; await LM.api('/api/admin/zones?id=' + x.dataset.zd, { method: 'DELETE', headers: auth() }); loadZones(); }));
  } catch (e) { if (e.status === 401) return logout401(); box.innerHTML = '<div class="glass tag" style="padding:var(--sp-14)">مش قادرين نحمل المناطق.</div>'; }
}


// ---- 2FA (TOTP) management, owner only (inside the staff tab) ----
async function loadTfa() {
  const box = document.getElementById('tfaBody'); if (!box || role !== 'owner') return;
  try {
    const st = await LM.api('/api/admin/totp', { headers: auth() });
    if (st.enabled) {
      box.innerHTML = '<div style="color:var(--ok);font-weight:var(--fw-bold);margin-bottom:var(--sp-8)">✅ مفعّل</div><div style="margin-bottom:var(--sp-10)">أكواد الاسترجاع المتبقية: ' + st.recovery_left + '</div><div class="field"><label>كلمة السر</label><input id="tfaPw" type="password" autocomplete="current-password"></div><div class="field"><label>كود من التطبيق</label><input id="tfaOff" inputmode="numeric" style="direction:ltr"></div><button class="btn ghost" id="tfaOffBtn">إيقاف التحقق بخطوتين</button><div id="tfaMsg" style="margin-top:var(--sp-8);color:var(--bad)"></div>';
      document.getElementById('tfaOffBtn').onclick = async () => {
        try { await LM.api('/api/admin/totp', { method: 'POST', headers: auth(), body: JSON.stringify({ action: 'disable', password: document.getElementById('tfaPw').value, code: document.getElementById('tfaOff').value }) }); loadTfa(); }
        catch { document.getElementById('tfaMsg').textContent = 'كلمة السر أو الكود غلط'; }
      };
    } else {
      box.innerHTML = '<div style="margin-bottom:var(--sp-10)">مش مفعّل. هيطلب كود من تطبيق Google Authenticator كل مرة تدخل.</div><button class="btn" id="tfaOnBtn">تفعيل</button><div id="tfaSetup"></div>';
      document.getElementById('tfaOnBtn').onclick = async () => {
        const r = await LM.api('/api/admin/totp', { method: 'POST', headers: auth(), body: JSON.stringify({ action: 'begin' }) });
        const s = document.getElementById('tfaSetup');
        s.innerHTML = '<p style="margin:var(--sp-12) 0 var(--sp-6)">امسح الكود ده بتطبيق المصادقة (Google Authenticator أو Microsoft Authenticator):</p><div id="tfaQr" style="background:#fff;padding:12px;border-radius:12px;display:inline-block;line-height:0;margin-bottom:var(--sp-8)"></div>' + '<p style="margin:var(--sp-12) 0 var(--sp-6)">أو ١) افتح التطبيق واختار «إدخال مفتاح الإعداد»، أو دوس الزرار لو التطبيق على نفس الموبايل. المفتاح يظهر مرة واحدة بس:</p><div id="tfaKey" style="direction:ltr;font-family:monospace;font-size:var(--fs-md);word-break:break-all;background:var(--glass);padding:var(--sp-10);border-radius:var(--r-10);user-select:all"></div><a class="btn ghost" id="tfaLink" style="display:inline-block;margin:var(--sp-8) 0">فتح في تطبيق المصادقة</a><p style="margin:var(--sp-8) 0 var(--sp-6)">٢) اكتبوا الكود الذي ظهر عندك للتأكيد:</p><div class="field"><input id="tfaOn" inputmode="numeric" style="direction:ltr"></div><button class="btn" id="tfaOkBtn">تأكيد وتفعيل</button><div id="tfaMsg" style="margin-top:var(--sp-8);color:var(--bad)"></div>';
        document.getElementById('tfaKey').textContent = r.secret;
        try {
          if (!window.qrcode) await new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = '/assets/js/qrcode.js?v=1'; sc.onload = ok; sc.onerror = no; document.head.appendChild(sc); });
          const qr = window.qrcode(0, 'M'); qr.addData(r.uri); qr.make();
          document.getElementById('tfaQr').innerHTML = qr.createSvgTag({ cellSize: 5, margin: 0, scalable: true });
          const sv = document.querySelector('#tfaQr svg'); if (sv) { sv.setAttribute('width', '200'); sv.setAttribute('height', '200'); }
        } catch { document.getElementById('tfaQr').textContent = 'مش قادرين نعرض الـ QR، استخدم المفتاح'; }
        document.getElementById('tfaLink').href = r.uri;
        document.getElementById('tfaOkBtn').onclick = async () => {
          try {
            const o = await LM.api('/api/admin/totp', { method: 'POST', headers: auth(), body: JSON.stringify({ action: 'enable', code: document.getElementById('tfaOn').value }) });
            box.innerHTML = '<div style="color:var(--ok);font-weight:var(--fw-bold);margin-bottom:var(--sp-8)">✅ اتفعّل</div><p>احفظ أكواد الاسترجاع دي في مكان آمن. كل كود بيشتغل مرة واحدة ولو ضاع الموبايل، وماتتعرضش مجددًا:</p><div id="tfaCodes" style="direction:ltr;font-family:monospace;font-size:var(--fs-md);line-height:var(--lh-1p9);background:var(--glass);padding:var(--sp-10);border-radius:var(--r-10);user-select:all"></div>';
            document.getElementById('tfaCodes').textContent = o.recovery_codes.join('\n');
            document.getElementById('tfaCodes').style.whiteSpace = 'pre';
          } catch { document.getElementById('tfaMsg').textContent = 'الكود غلط — جرّب الكود الحالي'; }
        };
      };
    }
  } catch { box.textContent = 'مش قادر أحمّل الحالة'; }
}
document.addEventListener('click', (e) => { const t = e.target.closest && e.target.closest('[data-tab="staff"]'); if (t) setTimeout(loadTfa, 50); });


/* ===== Theme editor (owner): overrides stored in DB, theme.json is the default seed ===== */
const TH_GROUPS = [
  ['color.light', 'ألوان الوضع الفاتح', 'color', '', ''],
  ['color.dark', 'ألوان الوضع الغامق', 'color', '', ''],
  ['color.palette', 'ألوان المكونات', 'color', 'color-', ''],
  ['font.family', 'الخط', 'text', 'font-', ''],
  ['font.size', 'أحجام الخطوط', 'len', 'fs-', ''],
  ['font.weight', 'أوزان الخطوط', 'weight', 'fw-', ''],
  ['radius', 'الزوايا', 'len', 'r-', ''],
  ['space.px', 'المسافات', 'len', 'sp-', ''],
  ['size', 'الأبعاد', 'len', 'size-', ''],
  ['shadow', 'الظلال', 'text', 'shadow-', ''],
  ['motion', 'مدد الحركة', 'text', 'dur-', ''],
  ['brand', 'الهوية والمشاركة (OG)', 'text', '', ''],
];
const TH_BRAND_KEYS = { name: 'اسم الموقع', homeTitle: 'عنوان الرئيسية (OG)', homeDescription: 'وصف الرئيسية (OG)', ogImage: 'صورة المشاركة (/assets/... أو https)', themeColor: 'لون شريط المتصفح (#rrggbb)' };
let TH_DEF = null; let TH_SAVED = {}; let TH_CUR = {};
const thGet = (o, g) => g.split('.').reduce((x, k) => (x ? x[k] : undefined), o);
function thVar(g, k) { const d = TH_GROUPS.find((x) => x[0] === g); return '--' + d[3] + k; }
function thApply() {
  const root = document.documentElement;
  for (const [g] of TH_GROUPS) {
    if (g === 'color.dark' || g === 'brand') continue;
    const vals = TH_CUR[g] || {};
    for (const k of Object.keys(thGet(TH_DEF, g) || {})) {
      const v = vals[k];
      if (v) root.style.setProperty(thVar(g, k), v); else root.style.removeProperty(thVar(g, k));
    }
  }
  // dark values preview only while the admin is in dark mode
  const dk = TH_CUR['color.dark'] || {};
  for (const k of Object.keys(thGet(TH_DEF, 'color.dark') || {})) {
    if (document.documentElement.dataset.theme === 'dark' && dk[k]) root.style.setProperty('--' + k, dk[k]);
    else if (document.documentElement.dataset.theme === 'dark' && !(TH_CUR['color.light'] || {})[k]) root.style.removeProperty('--' + k);
  }
}
function thRender() {
  const body = document.getElementById('thBody');
  body.innerHTML = TH_GROUPS.map(([g, title, kind]) => {
    const def = g === 'brand' ? Object.fromEntries(Object.keys(TH_BRAND_KEYS).map((k) => [k, TH_DEF.brand[k]])) : (thGet(TH_DEF, g) || {});
    const rows = Object.keys(def).map((k) => {
      const cur = (TH_CUR[g] || {})[k] ?? def[k];
      const changed = (TH_CUR[g] || {})[k] != null;
      const id = `th_${g}_${k}`.replace(/\W/g, '_');
      const isHex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(cur);
      const pick = (kind === 'color' || (g === 'brand' && k === 'themeColor')) && isHex ? `<input type="color" data-g="${g}" data-k="${escHtml(k)}" data-pick="1" value="${cur.length === 4 ? '#' + [...cur.slice(1)].map((c) => c + c).join('') : cur}" style="flex:0 0 44px;width:44px;min-width:44px;padding:2px">` : '';
      return `<div style="display:flex;align-items:center;gap:var(--s2);margin-bottom:var(--s2)">
        <label for="${id}" style="flex:0 0 130px;font-size:var(--fs-xs);direction:ltr;text-align:start">${escHtml(g === 'brand' ? TH_BRAND_KEYS[k] : k)}${changed ? ' •' : ''}</label>${pick}
        <input id="${id}" data-g="${g}" data-k="${escHtml(k)}" dir="ltr" value="${escHtml(cur)}" style="flex:1;min-width:0"></div>`;
    }).join('');
    return `<details class="glass" style="margin-top:var(--s3)"><summary style="cursor:pointer;font-weight:700">${title}</summary><div style="margin-top:var(--s3)">${rows}</div></details>`;
  }).join('');
  body.querySelectorAll('input').forEach((el) => el.addEventListener('input', () => {
    const g = el.dataset.g, k = el.dataset.k; let v = el.value.trim();
    const peer = el.dataset.pick ? el.parentElement.querySelector('input:not([data-pick])') : el.parentElement.querySelector('[data-pick]');
    if (peer) { if (el.dataset.pick) peer.value = v; else if (/^#[0-9a-f]{6}$/i.test(v)) peer.value = v; }
    const def = g === 'brand' ? TH_DEF.brand[k] : thGet(TH_DEF, g)[k];
    TH_CUR[g] = TH_CUR[g] || {};
    if (!v || v === String(def)) delete TH_CUR[g][k]; else TH_CUR[g][k] = v;
    thApply();
  }));
}
function thBroadcast() { try { if (window.__lmThemeBc) window.__lmThemeBc.postMessage(Date.now()); if (window.LMThemeSync) window.LMThemeSync(); } catch (e) {} }
async function loadThemeTab() {
  try {
    if (!TH_DEF) TH_DEF = await (await fetch('/theme.defaults.json', { cache: 'no-cache' })).json();
    TH_SAVED = (await LM.api('/api/admin/theme', { headers: auth() })).overrides || {};
    TH_CUR = JSON.parse(JSON.stringify(TH_SAVED));
    thRender(); thApply();
  } catch (e) { if (e.status === 401) return logout401(); document.getElementById('thBody').textContent = 'مش قادرين نحمّل المظهر.'; }
}
document.addEventListener('click', async (e) => {
  const id = e.target.id;
  if (id === 'thSave') {
    try {
      const r = await LM.api('/api/admin/theme', { method: 'PUT', headers: auth(), body: JSON.stringify({ overrides: TH_CUR }) });
      TH_SAVED = r.overrides || {}; TH_CUR = JSON.parse(JSON.stringify(TH_SAVED)); thRender(); thBroadcast(); LM.toast('تم الحفظ وبقى مطبّق على المتجر فوراً');
    } catch (err) { LM.toast(err.message || 'مش قادرين نحفظ، راجع القيم'); }
  } else if (id === 'thReset') {
    if (!(await askOk('ترجّع المظهر كله للقيم الأصلية؟'))) return;
    try { await LM.api('/api/admin/theme', { method: 'DELETE', headers: auth() }); TH_SAVED = {}; TH_CUR = {}; thRender(); thApply(); thBroadcast(); LM.toast('رجع للأساسي'); } catch { LM.toast('مش قادرين نرجّع'); }
  } else if (id === 'thDiscard') { TH_CUR = JSON.parse(JSON.stringify(TH_SAVED)); thRender(); thApply(); }
});

/* ===== CRM: call log (step 1) + "شغلي" tasks inbox (step 2) ===== */
function callLogHtml(oid) {
  return `<div class="cl-box"><div class="tag" style="font-weight:var(--fw-bold)">تسجيل مكالمة</div>
    <div class="cl-out"><button class="btn ghost" data-clo="رد" data-oid="${oid}">رد</button><button class="btn ghost" data-clo="مردش" data-oid="${oid}">مردش</button><button class="btn ghost" data-clo="اتصل لاحقًا" data-oid="${oid}">اتصل لاحقًا</button></div>
    <input id="clnote-${oid}" placeholder="ملاحظة المكالمة (اختياري)" class="oc-trk" style="direction:rtl;text-align:right;margin-top:8px">
    <label class="tag" style="display:block;margin-top:8px">متابعة / معاودة اتصال (اختياري)<input id="clcb-${oid}" type="datetime-local" class="oc-trk" style="direction:ltr"></label></div>`;
}
async function logCall(oid, outcome) {
  const note = (document.getElementById('clnote-' + oid) || {}).value || '';
  const cb = (document.getElementById('clcb-' + oid) || {}).value || '';
  const value = 'مكالمة: ' + outcome + (note.trim() ? ' — ' + note.trim() : '') + (cb ? ' — متابعة ' + cb.replace('T', ' ') : '');
  try {
    await LM.api('/api/admin/events', { method: 'POST', headers: auth(), body: JSON.stringify({ order_id: oid, kind: 'contact', value }) });
    const o = ORD[oid];
    if (cb || outcome === 'مردش' || outcome === 'اتصل لاحقًا') {
      const due = cb || new Date(Date.now() + 4 * 3600e3 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      await LM.api('/api/admin/tasks', { method: 'POST', headers: auth(), body: JSON.stringify({ title: 'معاودة اتصال بـ ' + (o ? o.customer_name + ' — ' + o.code : '#' + oid), order_id: oid, due_at: due, kind: 'callback' }) });
    }
    LM.toast('اتسجلت المكالمة'); refreshCard(oid); const d = document.querySelector(`[data-detrow="${oid}"]`); if (d) { d.style.display = 'none'; toggleOrderDetail(oid, {}); }
    loadWorkBadge();
  } catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نسجل المكالمة'); }
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-clo]'); if (b) logCall(Number(b.dataset.oid), b.dataset.clo); });
function fmtDue(t) { if (!t.due_at) return 'بدون موعد'; const d = new Date(t.due_at.replace(' ', 'T')); const over = !t.done_at && t.due_at < new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16); return `<span style="${over ? 'color:var(--color-xb3261e);font-weight:700' : ''}">${over ? 'متأخرة · ' : ''}${t.due_at.slice(5, 16).replace('T', ' ')}</span>`; }
async function loadWork() {
  const box = document.getElementById('workList'); if (!box) return;
  const scope = (document.querySelector('#workFilter button.on') || {}).dataset?.sc || 'open';
  try {
    const d = await LM.api('/api/admin/tasks?scope=' + scope, { headers: auth(), fresh: 1 });
    NAV_BADGES.work = d.overdue || 0;
    box.innerHTML = d.tasks.length ? d.tasks.map((t) => `<article class="ocard" data-task="${t.id}"><header class="oc-h"><div><b>${escHtml(t.title)}</b><div class="tag">${fmtDue(t)}${t.order_code ? ' · ' + escHtml(t.order_code) : ''}</div></div>${t.done_at ? '<span class="oc-pill oc-ok">تمت</span>' : ''}</header>
      <footer class="oc-f">${t.phone ? `<a class="btn ghost oc-ic" href="tel:${escAttr(t.phone)}">اتصال</a>` : ''}${t.order_code ? `<button class="btn ghost" data-o360="${escAttr(t.order_code)}">الطلب</button>` : ''}<button class="btn ${t.done_at ? 'ghost' : 'oc-primary'}" data-taskdone="${t.id}" data-undo="${t.done_at ? 1 : 0}">${t.done_at ? 'إعادة فتح' : 'تم'}</button></footer></article>`).join('') : '<div class="empty">مفيش مهام هنا.</div>';
  } catch (e) { if (e.status === 401) return logout401(); box.innerHTML = '<div class="empty">مش قادرين نحمل المهام.</div>'; }
}
async function loadWorkBadge() { try { const d = await LM.api('/api/admin/tasks?scope=open', { headers: auth(), fresh: 1 }); const el = document.querySelector('#workTabBadge'); if (el) { el.textContent = d.overdue ? String(d.overdue) : ''; } } catch (e) { /* ignore */ } }
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-taskdone]'); if (b) { try { await LM.api('/api/admin/tasks', { method: 'PATCH', headers: auth(), body: JSON.stringify({ id: Number(b.dataset.taskdone), done: b.dataset.undo === '1' ? false : true }) }); b.closest('[data-task]').remove(); LM.toast('اتحدّثت المهمة'); loadWorkBadge(); } catch (er) { LM.toast('مش قادرين نحدّث المهمة'); } return; }
  const f = e.target.closest('#workFilter button'); if (f) { document.querySelectorAll('#workFilter button').forEach((x) => x.classList.toggle('on', x === f)); loadWork(); return; }
  if (e.target.closest('#workAdd')) { const t = (document.getElementById('workTitle') || {}).value || '', due = (document.getElementById('workDue') || {}).value || ''; if (!t.trim()) { LM.toast('اكتبوا عنوان المهمة'); return; } try { await LM.api('/api/admin/tasks', { method: 'POST', headers: auth(), body: JSON.stringify({ title: t.trim(), due_at: due }) }); document.getElementById('workTitle').value = ''; LM.toast('اتضافت المهمة'); loadWork(); } catch (er) { LM.toast('مش قادرين نضيف المهمة'); } }
});

/* supplier filter + margin editor (owner) */
async function initSupplierTools() {
  if (role !== 'owner') return;
  const box = document.getElementById('pSearch')?.parentElement; if (!box || document.getElementById('pSupFilter')) return;
  let m = {}; try { m = await LM.api('/api/admin/margins', { headers: auth() }); } catch { return; }
  const sel = document.createElement('select'); sel.id = 'pSupFilter'; sel.style.cssText = 'margin-top:8px;width:100%;min-height:44px;border-radius:14px;padding:0 12px';
  sel.innerHTML = '<option value="">كل المصادر</option><option value="__none">بدون مصدر</option>' + (m.suppliers || []).map((x) => `<option value="${escHtml(x.supplier)}">@${escHtml(x.supplier)} (${x.n})</option>`).join('');
  box.appendChild(sel); sel.addEventListener('change', renderProducts);
  const mp = document.createElement('details'); mp.style.marginTop = '8px';
  const rows = (m.bands || []).map((b, i) => `<div style="display:flex;gap:8px;margin:6px 0"><input data-mu="${i}" inputmode="numeric" placeholder="لحد سعر الجملة (فاضي = الباقي)" value="${b.upto ?? ''}" style="flex:1;min-height:44px"><input data-mp="${i}" inputmode="numeric" value="${b.pct}" style="width:90px;min-height:44px"><span style="align-self:center">%</span></div>`).join('');
  mp.innerHTML = `<summary>هامش الربح على منتجات الموردين</summary>${rows}<button class="btn" id="mgSave" style="min-height:44px">حفظ وتطبيق على كل المنتجات</button> <span class="tag" id="mgMsg"></span>`;
  box.appendChild(mp);
  mp.querySelector('#mgSave').addEventListener('click', async () => {
    const bands = (m.bands || []).map((_, i) => ({ upto: mp.querySelector(`[data-mu="${i}"]`).value.trim() === '' ? null : Number(mp.querySelector(`[data-mu="${i}"]`).value), pct: Number(mp.querySelector(`[data-mp="${i}"]`).value) }));
    if (!(await askOk('هيتغير سعر كل منتجات الموردين حسب الهامش الجديد. متأكد؟'))) return;
    try { const r = await LM.api('/api/admin/margins', { method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ bands, apply: true }) }); mp.querySelector('#mgMsg').textContent = 'اتحدّث ' + r.changed + ' منتج'; loadProducts(); } catch { mp.querySelector('#mgMsg').textContent = 'فشل الحفظ'; }
  });
}
setTimeout(initSupplierTools, 2500);

// the logo goes to the admin home (dashboard), not the storefront; "visit site" sits next to it
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('#admBrand'); if (!b) return;
  e.preventDefault();
  const hb = document.querySelector('.adm-tabs button[data-tab="home"]');
  if (hb && hb.style.display !== 'none') { hb.click(); window.scrollTo(0, 0); }
});

// ---- push notifications (owner only) ----
let pushInit = false;
async function loadPush() {
  const st = document.getElementById('pushState');
  if (!pushInit) {
    pushInit = true;
    const go = async (test) => {
      const body = { title: document.getElementById('pushTitle').value.trim(), body: document.getElementById('pushBody').value.trim(), url: document.getElementById('pushUrl').value.trim(), test };
      if (!body.title || !body.body) { LM.toast('اكتبوا العنوان والنص'); return; }
      if (!test && !(await askOk('إرسال الإشعار لكل مستخدمي التطبيق الآن؟'))) return;
      try {
        await LM.api('/api/admin/push', { method: 'POST', headers: auth(), body: JSON.stringify(body) });
        LM.toast(test ? 'الاتصال سليم، ما اتبعتش حاجة' : 'اتبعت الإشعار'); if (!test) { ['pushTitle', 'pushBody', 'pushUrl'].forEach((i) => { document.getElementById(i).value = ''; }); loadPush(); }
      } catch (e) { if (e.status === 401) return logout401(); LM.toast(e.status === 409 ? 'الإشعارات لسه متفعلتش (مفتاح Firebase ناقص)' : 'فشل الإرسال، راجع الرابط والنص'); }
    };
    document.getElementById('pushTest').addEventListener('click', () => go(true));
    document.getElementById('pushSend').addEventListener('click', () => go(false));
  }
  try {
    const d = await LM.api('/api/admin/push', { headers: auth() });
    st.textContent = d.configured ? 'الإشعارات متفعلة وجاهزة للإرسال.' : 'الإشعارات لسه متفعلتش: مفتاح Firebase لسه ما اتضافش.';
    document.getElementById('pushHist').innerHTML = (d.history || []).map((h) => `<div class="glass" style="padding:var(--sp-10) var(--sp-14);margin-bottom:var(--sp-6)"><b>${escHtml(h.title)}</b><div class="tag">${escHtml(h.body)}</div><div class="tag">${escHtml(String(h.ts))} · ${h.status === 'sent' ? 'اتبعت' : 'فشل'}</div></div>`).join('');
  } catch (e) { if (e.status === 401) return logout401(); st.textContent = 'مش قادرين نحمل الحالة.'; }
}


/* ===== Payment rules (طرق الدفع) ===== */
let PAYRULES = [];
const PM_AR = { cod: 'عند الاستلام', card: 'كارت', fawry: 'فوري' };
function prNew(o) { return Object.assign({ id: Math.random().toString(36).slice(2, 8), name: '', on: false, if: { total_min: null, total_max: null, govs: [], tag: '', customer: '', pin_mismatch: false }, allow: ['cod', 'card', 'fawry'], msg: '' }, o || {}); }
function prRender() {
  const box = document.getElementById('prList'); if (!box) return;
  if (!PAYRULES.length) { box.innerHTML = '<div class="tag">مفيش قواعد. كل طرق الدفع متاحة لكل الطلبات.</div>'; return; }
  const inp = 'style="min-height:var(--size-38);padding:0 var(--sp-8);width:100%"';
  box.innerHTML = PAYRULES.map((r, i) => `<div class="pr-rule" data-i="${i}" style="border:var(--size-1) solid var(--line);border-radius:var(--r-10);padding:var(--sp-10);margin-bottom:var(--sp-8)">
    <div style="display:flex;gap:var(--sp-8);align-items:center;margin-bottom:var(--sp-8)"><label style="display:flex;gap:var(--sp-6);align-items:center;white-space:nowrap"><input type="checkbox" data-f="on" ${r.on ? 'checked' : ''}> مفعّلة</label><input data-f="name" placeholder="اسم القاعدة" value="${escHtml(r.name)}" ${inp}><button class="btn ghost" type="button" data-del="${i}">حذف</button></div>
    <div class="tag" style="margin-bottom:var(--sp-4)">الشروط (سيب الفاضي = مش شرط)</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-8);margin-bottom:var(--sp-8)">
      <input data-f="total_min" type="number" min="0" placeholder="الإجمالي من (ج.م)" value="${r.if.total_min ?? ''}" ${inp}>
      <input data-f="total_max" type="number" min="0" placeholder="الإجمالي لحد (ج.م)" value="${r.if.total_max ?? ''}" ${inp}>
      <input data-f="govs" placeholder="محافظات (مفصولة بفاصلة)" value="${escHtml((r.if.govs || []).join('، '))}" ${inp}>
      <input data-f="tag" placeholder="وسم المنتج (مثلا card-only)" value="${escHtml(r.if.tag || '')}" ${inp} style="direction:ltr">
      <select data-f="customer" ${inp}><option value="">كل العملاء</option><option value="new" ${r.if.customer === 'new' ? 'selected' : ''}>عميل جديد (أول طلب)</option><option value="returning" ${r.if.customer === 'returning' ? 'selected' : ''}>عميل سابق</option></select>
      <label style="display:flex;gap:var(--sp-6);align-items:center"><input type="checkbox" data-f="pin_mismatch" ${r.if.pin_mismatch ? 'checked' : ''}> الدبوس بعيد عن المحافظة المختارة</label>
    </div>
    <div class="tag" style="margin-bottom:var(--sp-4)">الطرق المسموحة لما القاعدة تنطبق</div>
    <div style="display:flex;gap:var(--sp-12);flex-wrap:wrap;margin-bottom:var(--sp-8)">${['cod', 'card', 'fawry'].map((m) => `<label style="display:flex;gap:var(--sp-6);align-items:center"><input type="checkbox" data-allow="${m}" ${r.allow.includes(m) ? 'checked' : ''}> ${PM_AR[m]}</label>`).join('')}</div>
    <input data-f="msg" placeholder="الرسالة الذي العميل يشوفها (بالعربي)" value="${escHtml(r.msg)}" ${inp}></div>`).join('');
  box.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { prRead(); PAYRULES.splice(Number(b.dataset.del), 1); prRender(); }));
}
function prRead() {
  document.querySelectorAll('#prList .pr-rule').forEach((el) => {
    const r = PAYRULES[Number(el.dataset.i)]; if (!r) return; const g = (f) => el.querySelector('[data-f="' + f + '"]');
    r.on = g('on').checked; r.name = g('name').value.trim(); r.msg = g('msg').value.trim();
    const n = (f) => (g(f).value === '' ? null : Number(g(f).value));
    r.if = { total_min: n('total_min'), total_max: n('total_max'), govs: g('govs').value.split(/[,،]/).map((x) => x.trim()).filter(Boolean), tag: g('tag').value.trim().toLowerCase(), customer: g('customer').value, pin_mismatch: g('pin_mismatch').checked };
    r.allow = [...el.querySelectorAll('[data-allow]')].filter((c) => c.checked).map((c) => c.dataset.allow);
  });
}
async function loadPayRules() {
  const st = document.getElementById('prStatus');
  if (!document.getElementById('prList')) return;
  if (!document.getElementById('prAdd').dataset.bound) {
    document.getElementById('prAdd').dataset.bound = '1';
    document.getElementById('prAdd').addEventListener('click', () => { prRead(); PAYRULES.push(prNew()); prRender(); });
    document.getElementById('prTplCard').addEventListener('click', () => { prRead(); PAYRULES.push(prNew({ name: 'منتجات card-only بالدفع الإلكتروني فقط', if: { total_min: null, total_max: null, govs: [], tag: 'card-only', customer: '', pin_mismatch: false }, allow: ['card', 'fawry'], msg: 'هذا المنتج متاح بالدفع الإلكتروني فقط (بطاقة أو فوري).' })); prRender(); });
    document.getElementById('prTplPin').addEventListener('click', () => { prRead(); PAYRULES.push(prNew({ name: 'الموقع على الخريطة لا يطابق المحافظة', if: { total_min: null, total_max: null, govs: [], tag: '', customer: '', pin_mismatch: true }, allow: ['card', 'fawry'], msg: 'موقع الدبوس على الخريطة لا يطابق المحافظة المختارة. يرجى الدفع إلكترونيًا أو تصحيح الموقع.' })); prRender(); });
    document.getElementById('prSave').addEventListener('click', async () => {
      prRead();
      try { const d = await LM.api('/api/admin/pay-rules', { method: 'PUT', headers: auth(), body: JSON.stringify({ rules: PAYRULES }) }); PAYRULES = d.rules || []; prRender(); LM.toast('تم الحفظ القواعد'); if (st) st.textContent = PAYRULES.filter((r) => r.on).length ? PAYRULES.filter((r) => r.on).length + ' قاعدة مفعّلة.' : 'مفيش قواعد مفعّلة: كل الطرق متاحة.'; }
      catch (e) { if (e.status === 401) return logout401(); LM.toast('مش قادرين نحفظ'); }
    });
  }
  try { const d = await LM.api('/api/admin/pay-rules', { headers: auth() }); PAYRULES = d.rules || []; prRender(); if (st) st.textContent = PAYRULES.filter((r) => r.on).length ? PAYRULES.filter((r) => r.on).length + ' قاعدة مفعّلة.' : 'مفيش قواعد مفعّلة: كل الطرق متاحة.'; }
  catch (e) { if (e.status === 401) return logout401(); if (st) st.textContent = 'مش قادرين نحمّل القواعد (للمالك فقط).'; }
}


/* ===== Customer requests queue (disputes, account deletion) ===== */
const RQ_KIND = { delete: 'طلب حذف حساب', dispute: 'شكوى على طلب' };
async function loadReqBadge() {
  try {
    const [d, dr] = await Promise.all([LM.api('/api/admin/requests?count=1', { headers: auth(), fresh: 1 }), LM.api('/api/admin/reviews?count=1', { headers: auth(), fresh: 1 }).catch(() => ({ pending: 0 }))]);
    const n = (d.open || 0) + (dr.pending || 0); NAV_BADGES.reqs = n; updateNavBadges();
    const el = document.querySelector('#reqTabBadge'); if (el) el.textContent = n ? String(n) : '';
    const dsh = document.getElementById('dash'); let al2 = document.getElementById('reqAlert2');
    if (dsh && !al2) { al2 = document.createElement('div'); al2.id = 'reqAlert2'; dsh.parentNode.insertBefore(al2, dsh); }
    const html = n ? `<div class="glass" style="padding:var(--sp-12) var(--sp-14);margin-bottom:var(--sp-12);border:2px solid #b3261e;display:flex;gap:var(--sp-10);align-items:center;justify-content:space-between;flex-wrap:wrap"><b style="color:#b3261e">${n} من الشكاوى أو طلبات الحذف أو التقييمات بانتظار المراجعة</b><button class="btn" data-gotoreq>مراجعة الآن</button></div>` : '';
    ['reqAlert', 'reqAlert2'].forEach((i) => { const e2 = document.getElementById(i); if (e2) e2.innerHTML = html; });
  } catch (e) { /* optional */ }
}
async function loadRequests() {
  const box = document.getElementById('reqList'); if (!box) return;
  const sc = (document.querySelector('#reqFilter button.on') || {}).dataset?.rs || 'open';
  try {
    const d = await LM.api('/api/admin/requests' + (sc === 'open' ? '?status=open' : ''), { headers: auth(), fresh: 1 });
    const st = d.statuses || {};
    loadReviews();
    box.innerHTML = d.requests.length ? d.requests.map((r) => `<article class="ocard" data-rq="${r.id}"><header class="oc-h"><div><b>${RQ_KIND[r.kind] || escHtml(r.kind)}${r.order_code ? ' · <span style="direction:ltr;display:inline-block">' + escHtml(r.order_code) + '</span>' : ''}</b><div class="tag">${CT(r.created_at)} · ${escHtml(r.customer_name || '')} · <span style="direction:ltr;display:inline-block">${escHtml(r.phone || '')}</span></div></div><div class="oc-hr"><span class="oc-pill oc-${r.status === 'open' ? 'bad' : r.status === 'review' ? 'warn' : 'info'}">${escHtml(st[r.status] || r.status)}</span></div></header>
      <div class="tag" style="margin:var(--sp-6) 0">السبب: ${escHtml(r.reason)}${r.details ? ' · ' + escHtml(r.details) : ''}</div>
      <div class="acts"><select data-s>${Object.keys(st).map((k) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${escHtml(st[k])}</option>`).join('')}</select></div>
      <textarea data-r rows="2" maxlength="800" placeholder="رد الفريق (يظهر للعميل في حسابه)" style="width:100%;margin-top:var(--sp-6)">${escHtml(r.staff_reply || '')}</textarea>
      <footer class="oc-f"><button class="btn oc-primary" data-rqsave>حفظ</button>${r.phone ? `<a class="btn ghost" href="tel:${escAttr(r.phone)}">اتصال</a>` : ''}${r.order_code ? `<button class="btn ghost" data-o360="${escAttr(r.order_code)}">الطلب</button>` : ''}${r.phone ? `<button class="btn ghost" data-c360phone="${escAttr(r.phone)}">ملف العميل 360</button>` : ''}${r.kind === 'delete' ? '<span class="tag">الحذف من قائمة العملاء (للمالك)</span>' : ''}</footer></article>`).join('') : '<div class="empty">لا توجد طلبات مفتوحة.</div>';
  } catch (e) { if (e.status === 401) return logout401(); box.innerHTML = '<div class="empty">مش قادرين نحمل الطلبات.</div>'; }
}
document.addEventListener('click', async (e) => {
  const g = e.target.closest('[data-gotoreq]'); if (g) { const b = document.querySelector('[data-tab="requests"]'); if (b) b.click(); return; }
  const f = e.target.closest('#reqFilter button'); if (f) { document.querySelectorAll('#reqFilter button').forEach((x) => x.classList.toggle('on', x === f)); loadRequests(); return; }
  const c = e.target.closest('[data-c360phone]'); if (c && window.openCustomer360) { window.openCustomer360({ phone: c.dataset.c360phone }); return; }
  const sv = e.target.closest('[data-rqsave]'); if (!sv) return;
  const row = sv.closest('[data-rq]');
  try { await LM.api('/api/admin/requests', { method: 'PUT', headers: auth(), body: JSON.stringify({ id: Number(row.dataset.rq), status: row.querySelector('[data-s]').value, staff_reply: row.querySelector('[data-r]').value }) }); LM.toast('تم الحفظ'); loadReqBadge(); loadRequests(); }
  catch (err) { LM.toast('تعذّر الحفظ'); }
});

async function loadReviews() {
  const box = document.getElementById('revList'); if (!box) return;
  try {
    const d = await LM.api('/api/admin/reviews', { headers: auth(), fresh: 1 });
    box.innerHTML = d.reviews.length ? d.reviews.map((r) => `<article class="ocard" data-rv="${r.id}"><header class="oc-h"><div><b>${escHtml(r.product_name || '')}</b><div class="tag">${escHtml(r.display_name || '')} · ${'★'.repeat(r.rating)} · ${CT(r.created_at)} · <span style="direction:ltr;display:inline-block">${escHtml(r.order_code)}</span></div></div></header>
      ${r.body ? `<div class="tag" style="margin:var(--sp-6) 0">${escHtml(r.body)}</div>` : ''}
      <textarea data-rr rows="2" maxlength="600" placeholder="رد علني من باندا كيدز (اختياري)" style="width:100%">${escHtml(r.staff_reply || '')}</textarea>
      <footer class="oc-f"><button class="btn oc-primary" data-rvset="published">اعتماد ونشر</button><button class="btn ghost" data-rvset="hidden">إخفاء</button></footer></article>`).join('') : '<div class="empty">لا توجد تقييمات بانتظار الاعتماد.</div>';
  } catch (e) { box.innerHTML = '<div class="empty">مش قادرين نحمل التقييمات.</div>'; }
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-rvset]'); if (!b) return;
  const row = b.closest('[data-rv]');
  try { await LM.api('/api/admin/reviews', { method: 'PUT', headers: auth(), body: JSON.stringify({ id: Number(row.dataset.rv), status: b.dataset.rvset, staff_reply: row.querySelector('[data-rr]').value }) }); LM.toast(b.dataset.rvset === 'published' ? 'تم النشر' : 'تم الإخفاء'); loadReviews(); loadReqBadge(); }
  catch (err) { LM.toast('تعذّر الحفظ'); }
});
