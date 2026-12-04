// Sign in / create account: Google, Facebook (if configured) and email one-time code.
// Ported 1:1 from the live store's src/components/SignIn.jsx.
import { useEffect, useRef, useState } from 'react';
import { api, GOVS, normPhone, store, toast } from '../lib/lm';
import { authCfg, saveAuth } from '../lib/auth';

const load = (src: string, id: string) => new Promise<void>((res, rej) => {
  if (document.getElementById(id)) return res();
  const s = document.createElement('script');
  s.id = id; s.src = src; s.async = true;
  s.onload = () => res(); s.onerror = () => rej();
  document.head.appendChild(s);
});
const DRAFT = 'panda_onboard_draft';
const EMPTY_ADDR = { gov: '', city: '', addr: '', bld: '', floor: '', apt: '', landmark: '', at: 'home', pin: null as any };
const ph0 = (v: any) => String(v || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776)).replace(/\D/g, '');
const post = (u: string, b: any) => api(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const ERR: Record<string, string> = { wrong_code: 'الرمز غير صحيح', expired: 'انتهت صلاحية الرمز. يرجى طلب رمز جديد', too_many_tries: 'محاولات كثيرة. يرجى طلب رمز جديد', wait: 'يرجى الانتظار دقيقة قبل طلب رمز جديد', too_many: 'محاولات كثيرة. يرجى المحاولة لاحقًا', invalid_email: 'البريد الإلكتروني غير صحيح', send_failed: 'تعذّر إرسال الرمز. جرّبوا مرة أخرى بعد قليل', not_configured: 'تسجيل الدخول غير متاح حاليًا', otp_unavailable: 'إرسال الرمز غير متاح حاليًا. جرّبوا طريقة أخرى', invalid: 'البيانات غير صحيحة. راجعوا الرقم والرمز', invalid_phone: 'يرجى إدخال رقم موبايل مصري صحيح (مثال: 01012345678)' };
const PHONE_ERR = 'يرجى إدخال رقم موبايل مصري صحيح (مثال: 01012345678)';

export default function SignIn({ resume = null, onDone }: { resume?: any; onDone?: (user: any) => void }) {
  const [cfg, setCfg] = useState<any>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [step, setStep] = useState(1);
  const [welcome, setWelcome] = useState('');
  const [phoneLocked, setPhoneLocked] = useState(false);
  const [more, setMore] = useState(false);
  const [pphone, setPphone] = useState('');
  const [pcode, setPcode] = useState('');
  const [psent, setPsent] = useState(false);
  const [perr, setPerr] = useState('');
  const [pleft, setPleft] = useState(0);
  const [pending, setPending] = useState<any>(null);
  const [ferr, setFerr] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [addr, setAddr] = useState<any>({ ...EMPTY_ADDR });

  const gbtn = useRef<HTMLDivElement | null>(null);
  const pcodeIn = useRef<HTMLInputElement | null>(null);
  const timer = useRef<any>(null);
  const user = useRef<any>(null);
  const fin = useRef(false);

  const anyMethod = cfg && (cfg.google_client_id || cfg.facebook_app_id || cfg.email_login || cfg.phone_login);
  const inp = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => e.target.value;

  useEffect(() => {
    const sc0: any = store.get('panda_save_consent', null as any);
    if (sc0 && Date.now() - Number(sc0.at || 0) < 36e5) setPphone((p) => p || ph0(sc0.p));
    const r = resume;
    const dr: any = store.get(DRAFT, null as any);
    if (r && r.token && dr && dr.token === r.token && dr.at && Date.now() - Number(dr.at) < 24 * 36e5) {
      setName(String(dr.name || '')); setPhone(ph0(dr.phone || ''));
      setAddr({ ...EMPTY_ADDR, ...(dr.address || {}), pin: null });
      setPending({ token: dr.token, user: r.user });
    } else if (r && r.token) void done(r);
    authCfg().then((c) => setCfg(c));
    return () => clearInterval(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Google button, rendered into its container once the config is known.
  useEffect(() => {
    const c = cfg;
    if (!c || !c.google_client_id) return;
    load('https://accounts.google.com/gsi/client?hl=ar', 'gsi').then(() => {
      const g = (window as any).google;
      g.accounts.id.initialize({
        client_id: c.google_client_id,
        callback: (r: any) => post('/api/auth/google', { credential: r.credential }).then((d) => done(d)).catch(() => toast('تعذّر تسجيل الدخول عبر Google')),
      });
      setTimeout(() => {
        if (gbtn.current) {
          g.accounts.id.renderButton(gbtn.current, {
            theme: document.documentElement.dataset['theme'] === 'dark' ? 'filled_black' : 'outline',
            size: 'large', text: 'continue_with', locale: 'ar', width: 280, shape: 'pill',
          });
        }
      });
    }).catch(() => { /* the button stays empty when Google is unreachable */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg]);

  const tick = () => {
    clearInterval(timer.current);
    timer.current = setInterval(() => setPleft((n) => Math.max(0, n - 1)), 1000);
  };

  const welcomeThen = (u: any) => {
    setWelcome((u && u.name) || '1');
    user.current = u;
    setTimeout(() => finish(), 1800);
  };
  const finish = () => { if (fin.current) return; fin.current = true; onDone?.(user.current); };

  const draft = (p: any = pending) => {
    if (p && p.token) store.set(DRAFT, { token: p.token, name, phone, address: addr, at: Date.now() });
  };

  async function done(d: any) {
    saveAuth(d);
    let prof: any = null;
    try { prof = await api('/api/auth/profile', { headers: { Authorization: 'Bearer ' + d.token } }); } catch { /* new account */ }
    const rec = prof && (prof.recipient || prof.delivery);
    if (rec && /^01[0125]\d{8}$/.test(normPhone(rec.phone || ''))) { welcomeThen(d.user); return; }
    const nm = (rec && rec.name) || (d.user && d.user.name) || '';
    const ph = (d.user && d.user.provider === 'phone' && d.user.phone) || '';
    setName(nm); setPhone(ph); setPhoneLocked(!!ph); setStep(1); setFerr('');
    let nextAddr: any = { ...EMPTY_ADDR, ...((prof && prof.delivery) || {}) };
    const sc: any = store.get('panda_save_consent', null as any); // set only after the customer ticked the consent box after an order
    if (sc && Date.now() - Number(sc.at || 0) < 36e5 && (!ph || ph0(sc.p) === ph)) {
      if (!nm) setName(String(sc.n || ''));
      if (!ph) setPhone(ph0(sc.p));
      if (!nextAddr.gov) nextAddr = { ...nextAddr, gov: sc.g || '', city: sc.c || '', addr: sc.a || '', bld: sc.b || '', floor: sc.f || '', apt: sc.ap || '', landmark: sc.l || '' };
    }
    setAddr(nextAddr);
    setPending(d);
  }

  const sendPhone = async () => {
    if (busy) return;
    const p = normPhone(pphone);
    if (!/^01\d{9}$/.test(p)) { setPerr(ERR['invalid_phone']); return; }
    setBusy(true); setPerr('');
    try {
      await post('/api/otp/send', { phone: p, purpose: 'login' });
      setPsent(true); setPcode(''); setPleft(60); tick();
      setTimeout(() => pcodeIn.current?.focus(), 50);
    } catch (e: any) {
      setPerr(ERR[e.message] || ERR['send_failed']);
      if (e.message === 'wait') { setPsent(true); setPleft(60); tick(); }
    }
    setBusy(false);
  };

  const verifyPhone = async () => {
    if (busy || pcode.length !== 6) return;
    setBusy(true); setPerr('');
    try {
      const v: any = await post('/api/otp/verify', { phone: normPhone(pphone), code: pcode, purpose: 'login' });
      const d: any = await post('/api/auth/phone-login', { verified_token: v.verified_token });
      setBusy(false);
      await done(d);
      return;
    } catch (e: any) {
      setPerr(ERR[e.message] || ERR['invalid']); setPcode('');
      setTimeout(() => pcodeIn.current?.focus(), 50);
    }
    setBusy(false);
  };

  const next = () => {
    const n = name.trim(), p = normPhone(phone);
    if (n.length < 2) { setFerr('يرجى إدخال الاسم'); return; }
    if (!/^01[0125]\d{8}$/.test(p)) { setFerr(PHONE_ERR); return; }
    setFerr(''); setStep(2); draft();
  };

  const save = async (skipAddr: boolean) => {
    if (busy) return;
    draft();
    const n = name.trim(), p = normPhone(phone);
    if (n.length < 2) { setFerr('يرجى إدخال الاسم'); return; }
    if (!/^01[0125]\d{8}$/.test(p)) { setFerr(PHONE_ERR); return; }
    const a = addr;
    if (!skipAddr && !(a.gov && String(a.city).trim() && String(a.addr).trim() && String(a.bld).trim())) {
      setFerr('يرجى إكمال المحافظة والمنطقة والشارع ورقم العمارة، أو اختيار إضافة العنوان لاحقًا');
      return;
    }
    setBusy(true); setFerr('');
    const body: any = { recipient: { name: n, phone: p } };
    if (!skipAddr) body.delivery = { ...a, name: n, phone: p, other: false };
    try {
      await api('/api/auth/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + pending.token }, body: JSON.stringify(body) });
      store.set(DRAFT, null); store.set('panda_save_consent', null);
      welcomeThen({ ...pending.user, name: pending.user.name || n });
    } catch { setFerr('تعذّر حفظ البيانات. يرجى المحاولة مرة أخرى'); }
    setBusy(false);
  };

  const send = async () => {
    setBusy(true);
    try { await post('/api/auth/email-send', { email }); setSent(true); setErr(''); toast('تم إرسال الرمز إلى بريدكم'); }
    catch (e: any) { const m = ERR[e.message] || 'تعذّر إرسال الرمز'; setErr(m); toast(m); }
    setBusy(false);
  };
  const trySend = () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setErr('يرجى إدخال بريد إلكتروني صحيح'); return; }
    void send();
  };
  const verify = async () => {
    setBusy(true);
    try { await done(await post('/api/auth/email-verify', { email, code })); }
    catch (e: any) { const m = ERR[e.message] || 'تعذّر التحقق'; setErr(m); toast(m); }
    setBusy(false);
  };
  const fb = async () => {
    try {
      await load('https://connect.facebook.net/ar_AR/sdk.js', 'fbsdk');
      const FB = (window as any).FB;
      FB.init({ appId: cfg.facebook_app_id, version: 'v21.0', cookie: false, xfbml: false });
      FB.login((r: any) => {
        if (!r.authResponse) return toast('تم إلغاء تسجيل الدخول');
        post('/api/auth/facebook', { access_token: r.authResponse.accessToken }).then((d: any) => done(d)).catch(() => toast('تعذّر تسجيل الدخول عبر Facebook'));
      }, { scope: 'public_profile,email' });
    } catch { toast('تعذّر فتح Facebook'); }
  };

  if (welcome) {
    return (
      <div className="si-acct" role="status" aria-live="polite" style={{ textAlign: 'center' }}>
        <b className="si-acct-title">أهلًا بكم في باندا كيدز{welcome === '1' ? '' : '، ' + welcome}</b>
        <p className="tag" style={{ margin: 0 }}>تم تسجيل الدخول. جارٍ تحويلكم...</p>
        <button type="button" className="btn si-send" style={{ width: '100%', maxWidth: 320, marginInline: 'auto' }} onClick={finish}>متابعة</button>
      </div>
    );
  }

  if (pending) {
    return (
      <div className="si-acct">
        <b className="si-acct-title">كمّل بياناتك، خطوة أخيرة</b>
        <p className="tag" style={{ margin: 0 }} aria-live="polite">{step === 1 ? '1/2 بياناتك' : '2/2 عنوانك'}</p>
        {step === 1 ? (
          <>
            <p className="tag" style={{ margin: 0 }}>الاسم ورقم الموبايل مطلوبان للتواصل بشأن الطلبات.</p>
            <label className="si-acct-field"><span>الاسم بالكامل</span><input autoComplete="name" maxLength={80} style={{ fontSize: 16 }} value={name} onChange={(e) => { setName(inp(e)); setFerr(''); draft(); }} /></label>
            <label className="si-acct-field"><span>رقم الموبايل (مطلوب)</span><input name="panda-recipient-mobile" type="tel" dir="ltr" inputMode="tel" autoComplete="tel-national" maxLength={14} placeholder="01xxxxxxxxx" style={{ fontSize: 16 }} readOnly={phoneLocked} aria-readonly={phoneLocked ? 'true' : undefined} value={phone} onChange={(e) => { setPhone(ph0(e.target.value)); setFerr(''); draft(); }} /></label>
            {ferr ? <div id="siErr" className="si-err" role="alert">{ferr}</div> : null}
            <button type="button" className="btn si-send" style={{ width: '100%', maxWidth: 320 }} disabled={busy} onClick={next}>التالي</button>
          </>
        ) : (
          <>
            <p className="tag" style={{ margin: 0 }}>يُحفظ العنوان في حسابكم لتسهيل الطلبات القادمة. يمكنكم تعديله لاحقًا.</p>
            <label className="si-acct-field"><span>المحافظة</span>
              <select style={{ fontSize: 16 }} value={addr.gov} onChange={(e) => { setAddr({ ...addr, gov: inp(e) }); setFerr(''); draft(); }}>
                <option value="">اختاروا المحافظة</option>
                {GOVS.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </label>
            <label className="si-acct-field"><span>المنطقة</span><input autoComplete="address-level2" maxLength={80} style={{ fontSize: 16 }} disabled={!addr.gov} value={addr.city} onChange={(e) => { setAddr({ ...addr, city: inp(e) }); setFerr(''); draft(); }} /></label>
            <label className="si-acct-field"><span>الشارع</span><input autoComplete="address-line1" maxLength={200} style={{ fontSize: 16 }} value={addr.addr} onChange={(e) => { setAddr({ ...addr, addr: inp(e) }); setFerr(''); draft(); }} /></label>
            <div className="si-acct-row">
              <label className="si-acct-field"><span>العمارة</span><input maxLength={20} style={{ fontSize: 16 }} value={addr.bld} onChange={(e) => { setAddr({ ...addr, bld: inp(e) }); setFerr(''); draft(); }} /></label>
              <label className="si-acct-field"><span>الدور (اختياري)</span><input maxLength={20} style={{ fontSize: 16 }} value={addr.floor} onChange={(e) => { setAddr({ ...addr, floor: inp(e) }); setFerr(''); draft(); }} /></label>
              <label className="si-acct-field"><span>الشقة (اختياري)</span><input maxLength={20} style={{ fontSize: 16 }} value={addr.apt} onChange={(e) => { setAddr({ ...addr, apt: inp(e) }); setFerr(''); draft(); }} /></label>
            </div>
            <label className="si-acct-field"><span>علامة مميزة (اختياري)</span><input maxLength={120} style={{ fontSize: 16 }} value={addr.landmark} onChange={(e) => { setAddr({ ...addr, landmark: inp(e) }); setFerr(''); draft(); }} /></label>
            {ferr ? <div id="siErr" className="si-err" role="alert">{ferr}</div> : null}
            <button type="button" className="btn si-send" style={{ width: '100%', maxWidth: 320 }} disabled={busy} onClick={() => save(false)}>{busy ? 'جارٍ الحفظ...' : 'حفظ والمتابعة'}</button>
            <button type="button" className="linkbtn si-acct-skip" disabled={busy} onClick={() => save(true)}>تخطي، سأضيف العنوان لاحقًا</button>
            <button type="button" className="linkbtn" disabled={busy} onClick={() => { setStep(1); setFerr(''); }}>رجوع</button>
          </>
        )}
      </div>
    );
  }

  if (!cfg) return <p className="tag">جارٍ التحميل...</p>;
  if (!anyMethod) return <p className="tag">تسجيل الدخول غير متاح حاليًا.</p>;

  return (
    <div className="si-methods" style={{ display: 'flex', flexDirection: 'column', gap: 20, alignItems: 'center' }}>
      {cfg.phone_login ? (
        <div style={{ width: '100%', maxWidth: 320, display: 'flex', flexDirection: 'column', gap: '.6rem' }}>
          {!psent ? (
            <>
              <label className="si-acct-field"><span>رقم الموبايل</span>
                <input name="panda-login-phone" type="tel" dir="ltr" inputMode="tel" autoComplete="tel-national" maxLength={14} placeholder="01xxxxxxxxx" style={{ fontSize: 16, minHeight: 44, textAlign: 'center' }} value={pphone}
                  aria-invalid={perr ? 'true' : undefined} aria-describedby={perr ? 'siPErr' : undefined}
                  onChange={(e) => { setPphone(ph0(e.target.value)); setPerr(''); }} onKeyDown={(e) => { if (e.key === 'Enter') void sendPhone(); }} />
              </label>
              {perr ? <div id="siPErr" className="si-err" role="alert">{perr}</div> : null}
              <button type="button" className="btn si-send" style={{ width: '100%', maxWidth: 320 }} disabled={busy} onClick={sendPhone}>{busy ? 'جارٍ الإرسال...' : 'أرسلوا لي رمز التأكيد'}</button>
            </>
          ) : (
            <>
              <p className="tag" style={{ textAlign: 'center', margin: 0 }} aria-live="polite">أرسلنا رمزًا من 6 أرقام إلى <bdi dir="ltr">{pphone}</bdi></p>
              <input ref={pcodeIn} type="text" dir="ltr" inputMode="numeric" maxLength={6} autoComplete="one-time-code" placeholder="الرمز المكوّن من 6 أرقام" aria-label="رمز التأكيد" style={{ fontSize: 16, minHeight: 44, letterSpacing: 4, textAlign: 'center' }} value={pcode}
                aria-invalid={perr ? 'true' : undefined} aria-describedby={perr ? 'siPErr' : undefined}
                onChange={(e) => { const v = ph0(e.target.value).slice(0, 6); setPcode(v); setPerr(''); if (v.length === 6) void verifyPhone(); }} />
              {perr ? <div id="siPErr" className="si-err" role="alert">{perr}</div> : null}
              <button type="button" className="btn si-send" style={{ width: '100%', maxWidth: 320 }} disabled={busy || pcode.length !== 6} onClick={verifyPhone}>{busy ? 'جارٍ التأكيد...' : 'تأكيد الرمز'}</button>
              <button type="button" className="linkbtn" style={{ minHeight: 44 }} disabled={busy || pleft > 0} onClick={sendPhone}>{pleft > 0 ? 'إعادة الإرسال بعد ' + pleft + ' ثانية' : 'أعد الإرسال'}</button>
              <button type="button" className="linkbtn" style={{ minHeight: 44 }} onClick={() => { clearInterval(timer.current); setPsent(false); setPcode(''); setPerr(''); setPleft(0); }}>غيّر الرقم</button>
            </>
          )}
        </div>
      ) : null}

      {cfg.google_client_id ? <div className="si-google" ref={gbtn} /> : null}
      {cfg.facebook_app_id ? <button type="button" className="btn" style={{ width: '100%', maxWidth: 320, background: '#1877F2', color: '#fff' }} onClick={fb}>المتابعة عبر Facebook</button> : null}

      {cfg.email_login ? (
        <div style={{ width: '100%', maxWidth: 320, display: 'flex', flexDirection: 'column', gap: '.6rem' }}>
          {cfg.phone_login || cfg.google_client_id || cfg.facebook_app_id ? (
            <button type="button" className="linkbtn" style={{ minHeight: 44 }} aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'إخفاء' : 'طرق أخرى'}</button>
          ) : null}
          {more || !(cfg.phone_login || cfg.google_client_id || cfg.facebook_app_id) ? (
            <>
              <input name="panda-login-email" type="email" dir="ltr" inputMode="email" autoComplete="email" placeholder="البريد الإلكتروني"
                style={{ fontSize: 16, minHeight: 44, padding: '0 .8rem', borderRadius: 12, border: '1px solid var(--line)', background: 'var(--bg1)', color: 'var(--ink)', textAlign: 'center' }}
                value={email} disabled={sent} aria-invalid={err && !sent ? 'true' : undefined} aria-describedby={err && !sent ? 'siErr' : undefined}
                onChange={(e) => { setEmail(inp(e)); setErr(''); }} />
              {err ? <div id="siErr" className="si-err" role="alert">{err}</div> : null}
              {sent ? (
                <>
                  <input type="text" dir="ltr" inputMode="numeric" maxLength={6} autoComplete="one-time-code" placeholder="الرمز المكوّن من 6 أرقام" value={code}
                    aria-invalid={err ? 'true' : undefined} aria-describedby={err ? 'siErr' : undefined}
                    onChange={(e) => { setCode(ph0(e.target.value)); setErr(''); }}
                    style={{ fontSize: 16, minHeight: 44, padding: '0 .8rem', borderRadius: 12, border: '1px solid var(--line)', background: 'var(--bg1)', color: 'var(--ink)', textAlign: 'center', letterSpacing: 4 }} />
                  <button type="button" className="btn si-send" style={{ width: '100%', maxWidth: 320 }} disabled={busy || code.length !== 6} onClick={verify}>تأكيد الرمز</button>
                  <button type="button" className="linkbtn" style={{ minHeight: 44 }} onClick={() => { setSent(false); setCode(''); setErr(''); }}>غيّر البريد</button>
                </>
              ) : (
                <button type="button" className="btn si-send" style={{ width: '100%', maxWidth: 320 }} disabled={busy} onClick={trySend}>{busy ? 'جارٍ الإرسال...' : 'إرسال رمز التحقق'}</button>
              )}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
