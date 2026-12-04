// Cart + checkout state and actions, ported 1:1 from the live store's Cart.jsx.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, cart, deliveryWindow, GOVS, money, normPhone, stockOf, store, toast, track } from '../../lib/lm';
import type { CartItem } from '../../lib/lm';
import { setHead } from '../../lib/data';
import { confetti, play } from '../../lib/fx';
import { authCfg, authHeader, authUser, clearAuth } from '../../lib/auth';
import { govFromPin, loadGovs, pickLocation } from '../../lib/geo';
import { suggestArea } from '../../lib/districts';
import { addrLines } from '../../lib/addr';
import { useLmVersion } from '../../lib/store';

export const WHY: Record<string, string> = { login_required: 'رموز الخصم متاحة للمسجّلين فقط. يرجى تسجيل الدخول أو إنشاء حساب', invalid: 'رمز الخصم غير صحيح. يرجى التأكد منه', expired: 'انتهت صلاحية رمز الخصم', used: 'تم استخدام هذا الرمز من قبل', exhausted: 'انتهى الحد الأقصى لاستخدام هذا الرمز', not_eligible: 'رمز الخصم مخصص للطلب الأول فقط ولا ينطبق على حسابكم' };
export const WINDOWS = ['أي وقت', 'من 12 إلى 3 ظهرًا', 'من 3 إلى 6 مساءً', 'من 6 إلى 9 مساءً'];
export const FIELD_MSG: Record<string, string> = { name: 'أدخلوا الاسم (حرفان على الأقل)', phone: 'أدخلوا رقم هاتف مصريًا صحيحًا: 11 رقمًا يبدأ بـ 010 أو 011 أو 012 أو 015', gov: 'اختاروا المحافظة', city: 'أدخلوا المدينة أو الحي', addr: 'أدخلوا اسم الشارع', bld: 'أدخلوا رقم العمارة أو المبنى' };

const EMPTY_CFG = { fees: {} as any, closed: [] as string[], freeOver: 0, instapay: null as any, xpay: false, min: 0, max: 0, wa: '', loaded: false };
const digits = (v: any) => String(v || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776)).replace(/\D/g, '');
const cardOnly = (pr: any) => !!pr && String(typeof pr.tags === 'string' ? pr.tags : JSON.stringify(pr.tags || [])).includes('card-only');

export function useCheckout() {
  useLmVersion();
  const [cfg, setCfg] = useState<any>(EMPTY_CFG);
  const [stock, setStock] = useState<any>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [crossAll, setCrossAll] = useState<any[]>([]);
  const [coupon, setCoupon] = useState<any>(null);
  const [showSign, setShowSign] = useState(false);
  const [handoff, setHandoff] = useState<any>(null);
  const [cpMsg, setCpMsg] = useState('');
  const [cpIn, setCpIn] = useState('');
  const [busy, setBusy] = useState(false);
  const [acct, setAcct] = useState<any>({ need: false, avail: false, user: null });
  const [done, setDone] = useState<any>(null);
  const [pa, setPa] = useState<any>({ home: null, work: null, rec: null });
  const [sel, setSel] = useState('');
  const [openK, setOpenK] = useState<any>({});
  const [welcomeOk, setWelcomeOk] = useState(false);
  const [prl, setPrl] = useState<any>({ allowed: ['cod', 'card', 'fawry'], reasons: [] });
  const [saved, setSaved] = useState<any[]>([]);
  const [honeyText, setHoneyText] = useState('');
  const [bad, setBad] = useState<any>({});
  const [otp, setOtp] = useState<any>(null);
  const [npEdit, setNpEdit] = useState(false);
  const [otherOn, setOtherOn] = useState(false);
  const [ck, setCk] = useState<any>(() => {
    const g: any = store.get('panda_guest', null as any) || {};
    let d: any = null;
    try { d = JSON.parse(sessionStorage.getItem('panda_ck_draft') || 'null'); } catch { /* ignore */ }
    d = d && typeof d === 'object' ? d : {};
    const pick = (k: string, gv: any, def: any) => (d[k] !== undefined && d[k] !== null ? d[k] : (gv !== undefined && gv !== null ? gv : def));
    const pin = d.pin || g.pin;
    return { step: 1, name: pick('name', g.n, ''), phone: pick('phone', g.p, ''), email: pick('email', g.e, ''), gov: pick('gov', g.g, ''), city: pick('city', g.c, ''), addr: pick('addr', g.a, ''), bld: pick('bld', g.b, ''), floor: pick('floor', g.f, ''), apt: pick('apt', g.ap, ''), landmark: pick('landmark', g.l, ''), rc: pick('rc', g.rc, ''), alt: pick('alt', g.alt, ''), dnote: pick('dnote', g.dnote, ''), at: pick('at', g.at, 'home'), win: pick('win', g.win, 'أي وقت'), notes: pick('notes', '', ''), pin: pin && pin.lat && pin.lng ? pin : null, pay: 'cod', remember: !!g.n };
  });

  const ckRef = useRef(ck); ckRef.current = ck;
  const cfgRef = useRef(cfg); cfgRef.current = cfg;
  const couponRef = useRef(coupon); couponRef.current = coupon;
  const stockRef = useRef(stock); stockRef.current = stock;
  const crossRef = useRef(crossAll); crossRef.current = crossAll;
  const acctRef = useRef(acct); acctRef.current = acct;
  const otpRef = useRef(otp); otpRef.current = otp;
  const proof = useRef('');
  const lock = useRef(false);
  const sent = useRef<Record<string, number>>({});
  const t0 = useRef(Date.now());
  const ic = useRef(false);
  const doneRef = useRef(false);
  const leadT = useRef<any>(null);
  const subTimer = useRef<any>(null);
  const lastSub = useRef(cart.subtotal());

  const items = cart.items();
  const sub = cart.subtotal();
  const unknown = cart.hasUnknownPrice();
  const discount = coupon ? Math.min(coupon.discount, sub) : 0;
  const gated = acct.need && !acct.user;
  const emailLocked = !!(acct.user && acct.user.email);
  const hasPa = !!(pa.home || pa.work);
  const knownNP = !!(acct.user && ck.name && ck.name.trim().length >= 2 && /^01[0125]\d{8}$/.test(normPhone(ck.phone)));
  const welcomeUsed = !welcomeOk;
  const coAny = items.some((it) => cardOnly(crossAll.find((x) => x.id === it.id)));
  const okCod = prl.allowed.includes('cod') && !coAny;
  const okOnline = prl.allowed.includes('card') || prl.allowed.includes('fawry');
  const fee = feeOf(ck, cfg, coupon);
  const total = unknown ? null : sub - discount + (fee || 0);
  const openGovs = GOVS.filter((g) => !cfg.closed.includes(g));
  const left = cfg.freeOver - (sub - discount);
  const w = deliveryWindow(cfg.min, cfg.max);
  const waLink = (() => { const x = cfg.wa; return 'https://wa.me/' + (x.startsWith('+') ? x.slice(1) : x.startsWith('0') ? '20' + x.slice(1) : x); })();
  const coBlocked = (cfg.xpay || !cfg.loaded) ? [] : items.map((it, i) => ({ it, i })).filter(({ it }) => cardOnly(crossAll.find((x) => x.id === it.id)));
  const cross = (() => {
    if (!crossAll.length) return [];
    const inCart = new Set(items.map((i) => i.id)), subs = new Set<string>(), cats = new Set<string>();
    for (const it of items) { const p = crossAll.find((x) => x.id === it.id); if (p) { if (p.category) cats.add(p.category); if (p.subcategory) subs.add(p.subcategory); } }
    const ok = (p: any) => !inCart.has(p.id) && p.price != null && (stockOf(p) === null || (stockOf(p) as number) > 0);
    let recs = crossAll.filter((p) => ok(p) && p.subcategory && subs.has(p.subcategory));
    recs = recs.concat(crossAll.filter((p) => ok(p) && !recs.includes(p) && p.category && cats.has(p.category)));
    return recs.sort((a, b) => a.price - b.price).slice(0, 3);
  })();
  const val = () => {
    const c = ckRef.current;
    const name = String(c.name || '').trim(), phone = normPhone(c.phone), addr = String(c.addr || '').trim(), city = String(c.city || '').trim(), bld = String(c.bld || '').trim();
    return { name: name.length < 2, phone: !/^01[0125]\d{8}$/.test(phone), gov: !c.gov, city: city.length < 2, addr: addr.length < 4, bld: !bld, _: { name, phone, addr, city, bld } };
  };
  const complete = (() => { const vb = val(); return !['name', 'phone', 'gov', 'city', 'addr', 'bld'].some((k) => (vb as any)[k]) && !closedGov(ck.gov); })();
  const collapsed = (hasPa || complete) && !editOpen;

  function closedGov(g: string) { return !!g && cfgRef.current.closed.includes(g); }
  function availFor(it: any, m: any = stockRef.current) { if (!m) return 20; const a = m[it.id + '|' + (it.variant_id ?? '')]; return a === undefined ? 0 : Math.min(20, a); }

  const set = useCallback((o: any) => {
    const wasStep = ckRef.current.step;
    const next = { ...ckRef.current, ...o };
    ckRef.current = next;
    setCk(next);
    try { const { pay, step, remember, ...d } = next; sessionStorage.setItem('panda_ck_draft', JSON.stringify(d)); } catch { /* ignore */ }
    if (o.step === 2 && wasStep !== 2) { void loadRules(); void loadSaved(); }
    if (o.phone !== undefined && acctRef.current.user) void checkWelcome();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const inp = (e: any) => e.target.value;
  const scrollTop = () => requestAnimationFrame(() => { const el = document.querySelector('.cartlay'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  const scrollToCartItem = () => { const el = document.querySelector('.cartlay .citem'); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  const removeItem = (i: number) => cart.remove(i);
  const setQty = (i: number, q: number) => cart.setQty(i, q);
  const incQty = (i: number, it: CartItem) => { if (it.qty >= availFor(it)) return toast('هذه آخر كمية متاحة من المنتج'); cart.setQty(i, it.qty + 1); };
  const addrIncomplete = (a: any) => !(a.gov && a.city && a.addr && a.bld);
  const addrBrief = (a: any) => [a.city && 'المنطقة: ' + a.city, a.addr && 'الشارع: ' + a.addr].filter(Boolean).join('، ');
  const addrLinesOf = (a: any) => addrLines(a);
  const nameOf = (a: any, rec: any) => (a && a.other ? { name: a.name || '', phone: a.phone || '' } : { name: (rec && rec.name) || (a && a.name) || '', phone: (rec && rec.phone) || (a && a.phone) || '' });
  const fillFrom = (a: any, key: string, rec: any) => ({ ...nameOf(a, rec), gov: a.gov || '', city: a.city || '', addr: a.addr || '', bld: a.bld || '', floor: a.floor || '', apt: a.apt || '', landmark: a.landmark || '', pin: a.pin || null, at: key });
  const pickAddr = (key: string) => {
    const a = pa[key]; if (!a) return;
    set(fillFrom(a, key, pa.rec)); setOtherOn(!!a.other); setSel(key); setEditOpen(false); setBad({});
  };
  const addSlot = (k: string) => {
    setSel(k); setOtherOn(false);
    set({ ...nameOf(null, pa.rec), gov: '', city: '', addr: '', bld: '', floor: '', apt: '', landmark: '', pin: null, at: k });
    setEditOpen(true); setBad({});
  };
  const useSaved = (a: any) => set({ gov: a.governorate, addr: a.address, landmark: '', at: a.address_type === 'work' ? 'work' : 'home', pin: a.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng } : null });
  const pickPin = async () => {
    const pin = await pickLocation(ckRef.current.pin);
    if (!pin) return;
    await loadGovs();
    const g = govFromPin(pin); const ar = suggestArea(pin);
    set({ pin, ...(g ? { gov: g } : {}), ...(ar && !ckRef.current.city ? { city: ar } : {}) });
    if (!g) toast('تم تحديد الموقع، لكن تعذّر معرفة المحافظة. يرجى اختيارها يدويًا');
  };
  const phoneInput = (e: any) => { set({ phone: inp(e) }); clearTimeout(leadT.current); leadT.current = setTimeout(() => saveLead(), 2500); };
  const itemMeta = (it: any) => [it.color && 'اللون: ' + it.color, it.size && 'المقاس: ' + it.size].filter(Boolean).join(' · ');
  const fullAddr = () => {
    const c = ckRef.current;
    return [c.city && String(c.city).trim(), String(c.addr).trim(), String(c.bld).trim() && 'عمارة ' + String(c.bld).trim(), String(c.floor).trim() && 'الدور ' + String(c.floor).trim(), String(c.apt).trim() && 'شقة ' + String(c.apt).trim()].filter(Boolean).join('، ') + (String(c.landmark).trim() ? ' (علامة مميزة: ' + String(c.landmark).trim() + ')' : '');
  };
  const normAlt = () => normPhone(digits(ckRef.current.alt));
  const altIn = (e: any) => { const t = e.target as HTMLInputElement; const v = digits(t.value); if (v !== t.value) t.value = v; set({ alt: v }); };
  const fire = (ev: string) => { if (sent.current[ev]) return; sent.current[ev] = 1; track(ev, 'step' + ckRef.current.step, null, null); };

  const signedIn = (u: any) => {
    setAcct({ need: false, avail: true, user: u });
    setShowSign(false);
    set({ name: ckRef.current.name || (u && u.name) || '', email: (u && u.email) || ckRef.current.email });
    setTimeout(() => loadProfile(), 50);
    void checkWelcome();
  };
  const signedInGated = (u: any) => {
    setAcct({ need: true, user: u });
    if (!ckRef.current.name && u && u.name) set({ name: u.name });
    void checkWelcome();
  };
  const showSignFromCoupon = () => {
    setShowSign(true); set({ step: 1 });
    setTimeout(() => { const el = document.getElementById('ck-signin'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 150);
  };

  function loadProfile() {
    return api('/api/auth/profile', { headers: authHeader() }).then((r) => {
      const ok = (a: any) => (a && (a.addr || a.city) ? a : null);
      const h = ok(r && r.delivery), w2 = ok(r && r.work);
      const rec = r && r.recipient && r.recipient.name && r.recipient.phone ? r.recipient : null;
      setPa({ home: h, work: w2, rec });
      const c = ckRef.current;
      if (rec) set({ name: c.name || rec.name, phone: c.phone || rec.phone });
      if (!h && !w2) return;
      let draft: any = null;
      try { draft = JSON.parse(sessionStorage.getItem('panda_ck_draft') || 'null'); } catch { /* ignore */ }
      const last = (r && r.last_at) || store.get('panda_last_addr', '');
      const match = draft && draft.addr ? (h && h.addr === draft.addr ? 'home' : w2 && w2.addr === draft.addr ? 'work' : '') : '';
      const key = draft && draft.addr ? (match || (draft.at === 'work' ? 'work' : 'home')) : ((last === 'work' && w2) ? 'work' : (h ? 'home' : 'work'));
      setSel(key);
      if (draft && draft.addr && !match) return;
      if (!(key === 'work' ? w2 : h)) { set({ ...nameOf(null, rec), at: key }); return; }
      const a = key === 'work' ? w2 : h;
      setOtherOn(!!a.other);
      set(fillFrom(a, key, rec));
    }).catch(() => { /* guest */ });
  }

  function checkWelcome() {
    if (!acctRef.current.user) { setWelcomeOk(false); return Promise.resolve(); }
    const offerPhone = normPhone(ckRef.current.phone);
    return api('/api/coupon?offer=WELCOME10&device=' + encodeURIComponent(store.get('lm_dev', '')) + '&phone=' + encodeURIComponent(offerPhone || ''), { headers: authHeader() })
      .then((r) => setWelcomeOk(!!(r && r.offer))).catch(() => setWelcomeOk(false));
  }

  function loadRules() {
    const c = ckRef.current;
    return api('/api/pay/rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gov: c.gov, lat: c.pin ? c.pin.lat : undefined, lng: c.pin ? c.pin.lng : undefined, phone: c.phone, total: cart.subtotal(), items: cart.items().map((i) => ({ product_id: i.id })) }) })
      .then((r) => {
        if (r && Array.isArray(r.allowed)) {
          setPrl({ allowed: r.allowed, reasons: r.reasons || [] });
          const on = r.allowed.includes('card') || r.allowed.includes('fawry');
          if (c.pay === 'xpay' && !on) set({ pay: 'cod' });
          else if (c.pay === 'cod' && !r.allowed.includes('cod') && on) set({ pay: 'xpay' });
        }
      }).catch(() => { /* keep defaults */ });
  }

  function loadSaved() {
    const ph = String(ckRef.current.phone || '').replace(/[\s-]/g, '');
    if (!/^01\d{9}$/.test(ph)) return;
    const dev = store.get('lm_dev', ''); if (!dev) return;
    fetch('/api/my-addresses?phone=' + encodeURIComponent(ph) + '&device=' + encodeURIComponent(dev), { cache: 'no-store' })
      .then((r) => r.json()).then((d) => { if (d && Array.isArray(d.addresses)) setSaved(d.addresses); }).catch(() => { /* none */ });
  }

  async function loadStock() {
    try {
      let tp = '';
      try { tp = sessionStorage.getItem('pk_tp') || ''; } catch { /* ignore */ }
      const d = await api('/api/products' + (tp ? '?tp=' + encodeURIComponent(tp) : ''));
      const m: any = {};
      setCrossAll(d.products || []);
      for (const p of d.products || []) {
        const vars = Array.isArray(p.variants) ? p.variants : [];
        if (vars.length) for (const v of vars) m[p.id + '|' + v.id] = Math.max(0, Number(v.stock) || 0);
        else m[p.id + '|'] = p.stock == null ? 20 : Math.max(0, Number(p.stock) || 0);
      }
      return m;
    } catch { return null; }
  }

  function reconcile(m: any = stockRef.current): boolean {
    if (!m) return false;
    let changed = false; const kept: CartItem[] = []; const notes: string[] = [];
    for (const it of cart.items()) {
      const av = availFor(it, m);
      if (av <= 0) { changed = true; notes.push(`«${it.name}» أُزيل من السلة لعدم توفره حاليًا`); continue; }
      if (!(it.qty >= 1) || !Number.isFinite(Number(it.qty))) { it.qty = 1; changed = true; notes.push(`تم تصحيح كمية «${it.name}» وفقًا للمتاح`); }
      // name, code, image and price always come from the live catalogue (variant values first)
      const lp: any = (crossRef.current || []).find((x: any) => x.id === it.id);
      if (lp) {
        const lv: any = it.variant_id != null && Array.isArray(lp.variants) ? lp.variants.find((x: any) => x.id === it.variant_id) : null;
        const np = lv && lv.price_override != null ? lv.price_override : lp.price;
        if (np != null && Number(np) > 0 && Number(it.price) !== Number(np)) { if (it.price != null) { changed = true; notes.push(`تم تحديث سعر «${lp.name || it.name}» بالسعر الحالي`); } it.price = Number(np); }
        const nn = lp.name || it.name, nc = (lv && lv.sku) || lp.code || it.code, ni = (lv && lv.image_url) || lp.image_url || it.image_url;
        if (it.name !== nn || (it.code || '') !== (nc || '') || (it.image_url || '') !== (ni || '')) changed = true;
        it.name = nn; it.code = nc; it.image_url = ni;
      }
      if (it.qty > av) { it.qty = av; changed = true; notes.push(`تم تعديل كمية «${it.name}» إلى ${av} وهي الكمية المتاحة`); }
      kept.push(it);
    }
    if (changed) { cart.save(kept); notes.forEach((n, i) => setTimeout(() => toast(n), i * 2300)); }
    return changed;
  }

  function saveLead() {
    const phone = String(ckRef.current.phone).replace(/[\s-]/g, '');
    if (!/^01\d{9}$/.test(phone) || !cart.items().length) return;
    api('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, name: ckRef.current.name, items: cart.items().map((i) => ({ id: i.id, name: i.name, size: i.size, qty: i.qty, price: i.price })), total: cart.subtotal() }) }).catch(() => { /* ignore */ });
  }

  async function restoreCoupon() {
    const code = String(store.get('panda_coupon', '') || ''); const s = cart.subtotal();
    if (!code || !s || couponRef.current) return;
    const c = ckRef.current;
    try {
      const r = await api('/api/coupon', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ code, device_id: store.get('lm_dev', ''), subtotal: s, phone: c.phone, governorate: c.gov, address: c.addr }) });
      if (r && r.ok) { setCoupon({ code, discount: r.discount, affiliate: !!r.affiliate }); setCpMsg(r.affiliate ? 'تم تسجيل كود المسوّق' : `تم تطبيق الخصم. وفّرتم ${money(r.discount)}`); }
      else store.set('panda_coupon', '');
    } catch { /* keep saved code for next visit */ }
  }

  async function recheckCoupon() {
    const c = couponRef.current; if (!c || c.affiliate) return;
    const k = ckRef.current;
    try {
      const r = await api('/api/coupon', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ code: c.code, device_id: store.get('lm_dev', ''), subtotal: cart.subtotal(), phone: k.phone, governorate: k.gov, address: k.addr }) });
      const cur = couponRef.current;
      if (!cur || cur.code !== c.code || !r) return;
      if (r.ok && !r.affiliate) {
        if (r.discount !== c.discount) { setCoupon({ code: c.code, discount: r.discount }); toast(`تم تحديث الخصم. وفّرتم ${money(r.discount)}`); }
      } else if (r.ok === false) {
        setCoupon(null); store.set('panda_coupon', '');
        toast(r.reason === 'min_order' ? `يُطبَّق رمز الخصم على الطلبات التي تبلغ ${money(r.min || 0)} أو أكثر. أُلغي الخصم بعد تعديل السلة` : 'أُلغي رمز الخصم لأنه لم يعد متاحًا لهذه السلة');
      }
    } catch { /* ignore */ }
  }

  async function applyCoupon() {
    if (couponRef.current) { setCoupon(null); setCpMsg(''); store.set('panda_coupon', ''); return; }
    const code = cpIn.trim();
    if (!code) { setCpMsg('أدخلوا رمز الخصم أولًا'); return; }
    const k = ckRef.current;
    try {
      const r = await api('/api/coupon', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ code, device_id: store.get('lm_dev', ''), subtotal: cart.subtotal(), phone: k.phone, governorate: k.gov, address: k.addr }) });
      if (!r.ok) {
        if (code.toUpperCase() === 'WELCOME10' && (r.reason === 'used' || r.reason === 'not_eligible')) store.set('panda_welcome_used', true);
        setCpMsg(r.reason === 'min_order' ? `يُطبَّق رمز الخصم على الطلبات التي تبلغ ${money(r.min || 0)} أو أكثر` : (WHY[r.reason] || 'رمز الخصم غير صالح. يرجى التأكد منه'));
        return;
      }
      setCoupon({ code: code.toUpperCase(), discount: r.discount, affiliate: r.affiliate });
      store.set('panda_coupon', code.toUpperCase());
      setCpMsg(r.affiliate ? 'تم تسجيل كود المسوّق' : `تم تطبيق الخصم. وفّرتم ${money(r.discount)}`);
    } catch (e: any) { setCpMsg(e.status === 429 ? 'تكررت المحاولات. يرجى الانتظار قليلًا ثم المحاولة مجددًا' : 'تعذّر التحقق من الرمز حاليًا'); }
  }

  async function toReview() {
    const v = val(); const b = { name: v.name, phone: v.phone, gov: v.gov, city: v.city, addr: v.addr, bld: v.bld };
    setBad(b);
    const first = ['name', 'phone', 'gov', 'city', 'addr', 'bld'].find((k) => (b as any)[k]);
    if (first && collapsed) { setEditOpen(true); toast('أكملوا بيانات العنوان للمتابعة'); return; }
    if (first) {
      toast(FIELD_MSG[first]);
      const el = document.querySelector('[data-f="' + first + '"]');
      if (el) {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        const i = (el.matches('input,select,textarea') ? el : el.querySelector('input,select,textarea')) as HTMLElement | null;
        if (i) i.focus({ preventScroll: true });
      }
      return;
    }
    if (closedGov(ckRef.current.gov)) { toast(`نعتذر، لا يتوفر التوصيل إلى ${ckRef.current.gov} حاليًا. يرجى اختيار محافظة أخرى`); return; }
    { const m = await loadStock(); if (m) { setStock(m); if (reconcile(m)) return; } }
    {
      const co = cart.items().filter((it) => { const pr = crossRef.current.find((x: any) => x.id === it.id); return pr && (Array.isArray(pr.tags) ? pr.tags : []).includes('card-only'); });
      if (co.length && !cfgRef.current.xpay) { toast(`المنتج «${co[0].name}» متاح بالدفع الإلكتروني فقط، والدفع الإلكتروني غير متاح حاليًا. يرجى إزالته من السلة أو المحاولة لاحقًا`); return; }
    }
    const cp = couponRef.current;
    if (cp && !cp.affiliate) {
      try {
        const fa = [v._.city, v._.addr, v._.bld && 'عمارة ' + v._.bld].filter(Boolean).join('، ');
        const r = await api('/api/coupon', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ code: cp.code, device_id: store.get('lm_dev', ''), subtotal: cart.subtotal(), phone: v._.phone, governorate: ckRef.current.gov, address: fa }) });
        if (r.ok && !r.affiliate) { if (r.discount !== cp.discount) setCoupon({ code: cp.code, discount: r.discount }); }
        else if (!r.ok) {
          setCoupon(null); setCpMsg('');
          toast('تم إلغاء رمز الخصم لأنه غير متاح لهذا الطلب: ' + (r.reason === 'min_order' ? `الحد الأدنى ${money(r.min || 0)}` : (WHY[r.reason] || 'تعذّر قبول الرمز')) + '. الإجمالي أدناه بعد الإلغاء');
        }
      } catch { /* keep the coupon */ }
    }
    fire('customer_info_completed'); fire('address_completed'); fire('order_reviewed');
    set({ name: v._.name, phone: v._.phone, addr: v._.addr, city: v._.city, bld: v._.bld, step: 2 });
    scrollTop();
  }

  // Risk-based phone check: the server asks for a code only for large or flagged orders.
  async function otpSend() {
    const o = otpRef.current; if (!o || o.busy) return;
    setOtp({ ...o, busy: true, err: '' });
    const k = ckRef.current;
    try {
      await api('/api/otp/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: normPhone(k.phone), email: (k.email || '').trim() || undefined, purpose: 'order' }) });
      const left = 60;
      const t = setInterval(() => { setOtp((cur: any) => { if (!cur) { clearInterval(t); return cur; } const n = Math.max(0, cur.left - 1); if (!n) clearInterval(t); return { ...cur, left: n }; }); }, 1000);
      setOtp({ ...otpRef.current, sent: true, left, busy: false, t });
    } catch (e: any) {
      const msg = ({ wait: 'يرجى الانتظار دقيقة قبل طلب رمز جديد', too_many: 'محاولات كثيرة. يرجى المحاولة لاحقًا', otp_unavailable: 'تعذّر إرسال الرمز حاليًا. تواصلوا معنا عبر واتساب', send_failed: 'تعذّر إرسال الرمز. حاولوا مرة أخرى' } as any)[e.message] || 'تعذّر إرسال الرمز';
      setOtp({ ...otpRef.current, busy: false, err: msg, sent: otpRef.current.sent || e.message === 'wait' });
    }
  }
  function otpCode(e: any) {
    const v = digits(e.target.value).slice(0, 6);
    e.target.value = v;
    setOtp({ ...otpRef.current, code: v, err: '' });
    if (v.length === 6) void otpVerify();
  }
  async function otpVerify() {
    const o = otpRef.current; if (!o || o.busy || o.code.length !== 6) return;
    setOtp({ ...o, busy: true, err: '' });
    try {
      const v: any = await api('/api/otp/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: normPhone(ckRef.current.phone), code: o.code, purpose: 'order' }) });
      proof.current = v.verified_token;
      clearInterval(o.t);
      setOtp(null); lock.current = false;
      void submit();
      return;
    } catch (e: any) {
      const msg = ({ wrong_code: 'الرمز غير صحيح', expired: 'انتهت صلاحية الرمز. اطلبوا رمزًا جديدًا', too_many_tries: 'محاولات كثيرة. اطلبوا رمزًا جديدًا', too_many: 'محاولات كثيرة. يرجى المحاولة لاحقًا' } as any)[e.message] || 'تعذّر التحقق من الرمز';
      setOtp({ ...otpRef.current, busy: false, err: msg, code: '' });
    }
  }
  const otpCancel = () => { if (otpRef.current && otpRef.current.t) clearInterval(otpRef.current.t); setOtp(null); };

  async function submit() {
    if (lock.current) return;
    lock.current = true;
    const c0 = ckRef.current;
    if (closedGov(c0.gov)) { lock.current = false; set({ step: 1 }); toast(`نعتذر، لا يتوفر التوصيل إلى ${c0.gov} حاليًا`); return; }
    if (reconcile()) { lock.current = false; toast('تم تعديل الكميات بحسب المتاح. يرجى مراجعة السلة ثم التأكيد مجددًا'); return; }
    setBusy(true); fire('order_submitted');
    const c = ckRef.current;
    const f = feeOf(c, cfgRef.current, couponRef.current);
    const tot = cart.hasUnknownPrice() ? null : cart.subtotal() - (couponRef.current ? Math.min(couponRef.current.discount, cart.subtotal()) : 0) + (f || 0);
    const body = {
      phone_proof: proof.current || undefined,
      tp: (() => { try { return sessionStorage.getItem('pk_tp') || undefined; } catch { return undefined; } })(),
      customer_name: c.name, phone: c.phone,
      email: ((emailLocked ? acctRef.current.user.email : c.email) || '').trim() || undefined,
      governorate: c.gov, address: fullAddr(), notes: c.notes,
      expected_total: tot == null || f == null ? undefined : tot,
      address_type: c.at, delivery_window: c.win,
      lat: c.pin ? c.pin.lat : undefined, lng: c.pin ? c.pin.lng : undefined,
      coupon: couponRef.current ? couponRef.current.code : undefined,
      website: honeyText || '', t: Date.now() - t0.current,
      items: cart.items().map((i) => ({ product_id: i.id, variant_id: i.variant_id ?? undefined, size: i.size, qty: i.qty })),
      recipient_name: String(c.rc || '').trim() || undefined,
      alt_phone: normAlt() || undefined,
      delivery_note: String(c.dnote || '').trim() || undefined,
      payment_method: f == null ? 'cod' : c.pay,
      device_id: (() => { let d = store.get('lm_dev', ''); if (!d) { d = 'd' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); store.set('lm_dev', d); } return d; })(),
    };
    try {
      const r = await api('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify(body) });
      store.set('panda_guest', { n: c.name, p: c.phone, e: c.email, g: c.gov, c: c.city, a: c.addr, b: c.bld, f: c.floor, ap: c.apt, l: c.landmark, rc: c.rc, alt: c.alt, dnote: c.dnote, at: c.at, win: c.win, pin: c.pin });
      if (acctRef.current.user) {
        const slot = sel === 'home' || sel === 'work' ? sel : (!pa[c.at] ? c.at : '');
        if (slot) api('/api/auth/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ [slot === 'work' ? 'work' : 'delivery']: { name: c.name, phone: c.phone, gov: c.gov, city: c.city, addr: c.addr, bld: c.bld, floor: c.floor, apt: c.apt, landmark: c.landmark, at: slot, pin: c.pin, other: false } }) }).catch(() => { /* ignore */ });
        if (!pa.rec) api('/api/auth/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ recipient: { name: c.name, phone: c.phone } }) }).catch(() => { /* ignore */ });
        store.set('panda_last_addr', slot || c.at);
      }
      doneRef.current = true;
      try { sessionStorage.removeItem('panda_ck_draft'); } catch { /* ignore */ }
      const my: any[] = store.get('panda_my_orders', []) || [];
      my.unshift({ code: r.code, t: r.track_token || '', total: r.total, at: Date.now() });
      store.set('panda_my_orders', my.slice(0, 20));
      const contents = cart.items().map((i) => ({ id: String(i.id), quantity: i.qty }));
      cart.clear();
      track('order_confirmed', r.code);
      track('order_placed', r.code, 'Purchase', { value: r.total, currency: 'EGP', order_id: r.code, contents });
      if (r.payment && r.payment.method === 'xpay') {
        try {
          const pr = await api('/api/pay/xpay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: r.code }) });
          if (pr && pr.url) {
            store.set('panda_last_pay', { c: r.code, p: c.phone });
            setHandoff({ code: r.code, t: r.track_token || '', total: r.total, url: pr.url, method: c.pay });
            setBusy(false);
            window.scrollTo({ top: 0 });
            return;
          }
        } catch { /* fall through to the order-saved screen */ }
      }
      play('win'); setTimeout(confetti, 250);
      setDone({ code: r.code, t: r.track_token || '', total: r.total, payment: r.payment, pending: !!r.shipping_pending });
    } catch (err: any) {
      setBusy(false); lock.current = false;
      const d = err.data || {}, e = d.error;
      const refresh = () => loadStock().then((m) => { setStock(m); reconcile(m); });
      if (e === 'otp_required') { proof.current = ''; setOtp({ sent: false, code: '', err: '', busy: false, left: 0, t: null }); return; }
      if (e === 'out_of_stock') { toast(`الكمية المطلوبة غير متوفرة: «${d.product}»${d.color ? ' | اللون: ' + d.color : ''}${d.size ? ' | المقاس: ' + d.size : ''} | المتاح حاليًا ${d.left} قطعة فقط. يرجى تعديل الكمية من السلة`); return refresh(); }
      if (String(e || '').startsWith('unknown product')) { toast('يوجد منتج في السلة غير متاح حاليًا. يرجى إزالته ثم المحاولة مجددًا'); return refresh(); }
      if (e === 'unknown variant') return toast('تغيّر لون أو مقاس أحد المنتجات في السلة. يرجى مراجعة السلة والمحاولة مجددًا');
      if (e === 'missing or invalid fields') { set({ step: 1 }); return toast('هناك بيانات ناقصة. يرجى مراجعة بيانات التوصيل'); }
      if (e === 'total_changed') { toast(`تم تحديث الإجمالي إلى ${money(d.total)}. يرجى مراجعته ثم التأكيد مجددًا`); return; }
      if (e === 'gov_closed') { toast(`نعتذر، لا يتوفر التوصيل إلى ${d.governorate || c.gov} حاليًا`); return set({ step: 1 }); }
      if (e === 'login_required') { clearAuth(); setAcct({ need: true, user: null }); set({ step: 1 }); return toast('يرجى تسجيل الدخول لإتمام الطلب'); }
      if (e === 'order_too_large') return toast('قيمة الطلب أكبر من الحد المسموح للطلب الواحد. يرجى تقسيم الطلب أو التواصل معنا عبر واتساب');
      if (e === 'price_unavailable') return toast('أحد المنتجات في السلة غير متاح للطلب حاليًا. يرجى حذفه من السلة والمحاولة مجددًا');
      if (e === 'card_only_unavailable') return toast('يوجد في السلة منتج متاح بالدفع الإلكتروني فقط، والدفع الإلكتروني غير متاح حاليًا. يرجى إزالة هذا المنتج أو المحاولة لاحقًا');
      if (e === 'payment_not_allowed') { setPrl({ allowed: d.allowed || [], reasons: d.reasons || [] }); return toast((d.reasons && d.reasons[0]) || 'طريقة الدفع المختارة غير متاحة لهذا الطلب. يرجى اختيار طريقة أخرى'); }
      if (e === 'method_blocked') { set({ pay: d.method === 'cod' ? 'xpay' : 'cod' }); return toast(d.method === 'cod' ? 'نعتذر، الدفع عند الاستلام غير متاح لهذا الحساب أو الرقم حاليًا. يرجى اختيار الدفع الإلكتروني أو التواصل معنا عبر واتساب' : 'نعتذر، الدفع الإلكتروني غير متاح لهذا الحساب أو الرقم حاليًا. يرجى اختيار الدفع عند الاستلام أو التواصل معنا عبر واتساب'); }
      if (e === 'unavailable') return toast('نعتذر، تعذّر إكمال الطلب حاليًا. للمساعدة تواصلوا معنا عبر واتساب');
      if (e === 'zone_blocked') { toast('نعتذر، لا يتوفر التوصيل إلى منطقتكم حاليًا. نعمل على توسيع مناطق التوصيل'); return set({ step: 1 }); }
      if (err.status === 409) return toast('نعتذر، نفدت كمية أحد المنتجات في السلة. يرجى مراجعة الكميات');
      if (err.status === 429) {
        const ra = Number(d.retry_after) || 0; const m = Math.max(1, Math.ceil(ra / 60));
        return toast('عدد الطلبات كبير خلال وقت قصير. ' + (ra ? `يمكنكم المحاولة مجددًا بعد ${m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m <= 10 ? m + ' دقائق' : m + ' دقيقة'}` : 'يرجى الانتظار دقائق ثم المحاولة مجددًا'));
      }
      if (e === 'coupon') { setCoupon(null); return toast('أُلغي رمز الخصم. تم تحديث الإجمالي، يرجى مراجعته ثم التأكيد. ' + (d.reason === 'min_order' ? `يُطبَّق رمز الخصم على الطلبات التي تبلغ ${money(d.min || 0)} أو أكثر` : (WHY[d.reason] || 'تم رفض رمز الخصم. يرجى إزالته والمحاولة مجددًا'))); }
      toast('لم يكتمل الطلب. ' + (err.status === 503 ? 'خدمة الطلبات غير متاحة حاليًا، يرجى المحاولة لاحقًا' : 'يرجى التأكد من الاتصال بالإنترنت والمحاولة مجددًا'));
    }
  }

  // Mount: page title, first analytics event, account and shipping config, stock, and the
  // leave-page beacons the live store uses for abandoned checkouts and phone leads.
  useEffect(() => {
    setHead('السلة | Panda Kids Store');
    if (cart.items().length && !ic.current) {
      ic.current = true;
      fire('checkout_started');
      track('initiate_checkout', '', 'InitiateCheckout', { value: cart.subtotal(), currency: 'EGP', num_items: cart.items().reduce((n, i) => n + i.qty, 0) });
    }
    authCfg().then((c) => {
      const u = authUser();
      setAcct({ need: !!c.login_required, avail: !!c.login_available, user: u });
      if (u && u.email) set({ email: u.email });
      if (u) { void loadProfile(); void checkWelcome(); void restoreCoupon(); }
    });
    (async () => {
      let fees: any = {}, closed: string[] = [], freeOver = 0, instapay = null, xpay = false, min = 0, max = 0, wa = '';
      try { const sh = await api('/api/shipping'); fees = sh.fees || {}; closed = Array.isArray(sh.closed) ? sh.closed : []; } catch { /* defaults */ }
      try {
        const st = await api('/api/settings');
        freeOver = Number(st.free_shipping_over) || 0; instapay = st.instapay || null; xpay = !!st.xpay;
        wa = String(st.contact_whatsapp || st.contact_phone || '').replace(/[^0-9+]/g, '');
        min = Math.max(0, parseInt(st.delivery_min_days, 10) || 0); max = Math.max(min, parseInt(st.delivery_max_days, 10) || 0);
      } catch { /* defaults */ }
      setCfg({ fees, closed, freeOver, instapay, xpay, min, max, wa, loaded: true });
      loadGovs();
      const smap = await loadStock();
      setStock(smap); reconcile(smap);
      t0.current = Date.now();
    })();
    const onVis = () => {
      if (document.visibilityState === 'visible') { loadStock().then((m) => { if (m) { setStock(m); reconcile(m); } }); return; }
      if (ic.current && !doneRef.current && (ckRef.current.name || ckRef.current.phone || ckRef.current.addr)) track('checkout_abandoned', 'step' + ckRef.current.step);
    };
    const onHide = () => {
      if (ic.current && !doneRef.current && (ckRef.current.name || ckRef.current.phone || ckRef.current.addr)) track('checkout_abandoned', 'step' + ckRef.current.step);
      saveLead();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onHide);
      clearTimeout(leadT.current); clearTimeout(subTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A saved coupon is re-checked 400ms after the cart subtotal changes (live parity).
  useEffect(() => {
    if (sub === lastSub.current) return;
    lastSub.current = sub;
    clearTimeout(subTimer.current);
    if (!coupon || coupon.affiliate) return;
    subTimer.current = setTimeout(() => void recheckCoupon(), 400);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub, coupon]);

  return {
    ck, cfg, items, sub, unknown, discount, fee, total, left, w, waLink, openGovs, coAny, coBlocked, cross, gated, emailLocked,
    hasPa, knownNP, welcomeUsed, okCod, okOnline, collapsed, complete, acct, pa, sel, openK, saved, prl, otp, bad, busy,
    coupon, cpIn, cpMsg, showSign, handoff, done, stock, editOpen, npEdit, otherOn, honeyText,
    setCk: set, setBad, setCpIn, setEditOpen, setOpenK, setNpEdit, setOtherOn, setHoneyText, setShowSign, setSel,
    val, closedGov, availFor, inp, scrollTop, scrollToCartItem, removeItem, setQty, incQty, addrIncomplete, addrBrief,
    addrLinesOf, pickAddr, addSlot, useSaved, pickPin, phoneInput, signedIn, signedInGated, showSignFromCoupon,
    itemMeta, fullAddr, altIn, applyCoupon, toReview, otpSend, otpCode, otpVerify, otpCancel, submit, money,
  };
}

export type Checkout = ReturnType<typeof useCheckout>;

function feeOf(ck: any, cfg: any, coupon: any) {
  let f = ck.gov ? (cfg.fees[ck.gov] ?? null) : null;
  if (cfg.freeOver > 0 && !cart.hasUnknownPrice() && cart.subtotal() - (coupon ? Math.min(coupon.discount, cart.subtotal()) : 0) >= cfg.freeOver) f = 0;
  return f;
}
