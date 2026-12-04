// Small pieces of the cart flow: copy button, the XPay handoff page, and the order-received panel.
import { useEffect, useRef, useState } from 'react';
import { money, store } from '../../lib/lm';
import { authCfg, authUser } from '../../lib/auth';
import { Icon } from '../../lib/icons';

export function CopyBtn({ v }: { v: any }) {
  const [t, setT] = useState('نسخ');
  const timer = useRef<any>(null);
  const copy = async () => {
    try { await navigator.clipboard.writeText(String(v)); } catch { /* ignore */ }
    setT('تم النسخ');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setT('نسخ'), 1500);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return <button className="btn ghost" style={{ padding: 'var(--sp-4) var(--sp-12)', fontSize: 'var(--fs-xs)' }} onClick={copy}>{t}</button>;
}

export function PayHandoff({ h }: { h: any }) {
  const [left, setLeft] = useState(8);
  const enc = (s: string) => encodeURIComponent(s);
  const go = () => { window.location.href = h.url; };
  useEffect(() => {
    let timer: any;
    const tick = () => {
      if (left <= 0) { go(); return; }
      timer = setTimeout(() => setLeft((n) => n - 1), 1000);
    };
    tick();
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);
  return (
    <main className="wrap" style={{ maxWidth: '34rem', marginBlock: '2rem' }}>
      <div className="glass ok-panel" style={{ padding: 'var(--sp-20)', textAlign: 'center' }}>
        <div className="ok-ic"><Icon name="check" /></div>
        <h1 style={{ fontSize: 'var(--fs-lg)', margin: 'var(--sp-12) 0 var(--sp-4)' }}>تم حفظ طلبكم</h1>
        <div className="code">{h.code}</div>
        <ol style={{ textAlign: 'right', margin: 'var(--sp-14) auto', paddingInlineStart: 'var(--sp-22)', maxWidth: 'var(--size-420)', lineHeight: 1.9 }}>
          <li>طلبكم رقم <b>{h.code}</b> محفوظ لدينا بقيمة {money(h.total)}، ولن يُؤكَّد قبل إتمام الدفع.</li>
          <li>سننقلكم الآن إلى صفحة الدفع الآمنة الخاصة بمزوّد الدفع (XPay) لإدخال بيانات الدفع. لا نحتفظ ببيانات بطاقتكم.</li>
          <li>بعد الدفع تعودون تلقائيًا إلى موقعنا لمتابعة حالة طلبكم.</li>
        </ol>
        <button type="button" className="btn full" style={{ minHeight: 'var(--ctl-h)' }} onClick={go}>المتابعة إلى صفحة الدفع الآمنة</button>
        <p className="tag" style={{ marginTop: 'var(--sp-10)' }}>{left > 0 ? 'سيتم نقلكم تلقائيًا خلال ' + left + ' ثوانٍ' : 'جارٍ فتح صفحة الدفع...'}</p>
        <p className="tag" style={{ marginTop: 'var(--sp-4)' }}>إذا لم تكملوا الدفع، يمكنكم متابعة الطلب أو إعادة الدفع من <a href={h.t ? '/track?t=' + enc(h.t) : '/track'} style={{ color: 'var(--bur)' }}>رابط متابعة الطلب</a>.</p>
      </div>
    </main>
  );
}

export function Done({ d, instapay = null }: { d: any; instapay?: any }) {
  const [reg, setReg] = useState(false);
  const [consent, setConsent] = useState(false);
  const [linkT, setLinkT] = useState('نسخ الرابط');
  const timer = useRef<any>(null);
  const ip = d.payment && d.payment.method === 'instapay' ? d.payment : null;
  const enc = (s: string) => encodeURIComponent(s);

  useEffect(() => {
    authCfg().then((c) => setReg(!!c.login_available && !authUser()));
    return () => clearTimeout(timer.current);
  }, []);

  /** Explicit consent first: only then is the order's contact data handed to the sign-in screen (nothing is created until the phone is verified there). */
  const saveData = () => {
    if (!consent) return;
    try {
      const g: any = store.get('panda_guest', null as any);
      if (g) store.set('panda_save_consent', { n: g.n, p: g.p, g: g.g, c: g.c, a: g.a, b: g.b, f: g.f, ap: g.ap, l: g.l, at: Date.now() });
    } catch { /* ignore */ }
    location.assign('/login?next=/account');
  };

  const copyLink = async () => {
    const v = location.origin + '/track?t=' + d.t;
    let ok = false;
    try { await navigator.clipboard.writeText(v); ok = true; } catch { /* fall back below */ }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = v; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0';
        document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove();
      } catch { /* ignore */ }
    }
    setLinkT(ok ? 'تم نسخ الرابط' : 'تعذّر النسخ، حاولوا مجددًا');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setLinkT('نسخ الرابط'), 2000);
  };

  return (
    <div className="glass ok-panel" style={{ marginTop: 'var(--sp-24)' }}>
      <div className="ok-ic"><Icon name="check" /></div>
      <h2 style={{ marginTop: 'var(--sp-14)' }}>تم استلام طلبكم!</h2>
      {reg ? (
        <div className="glass" style={{ marginTop: 'var(--sp-12)', padding: 'var(--sp-14)', textAlign: 'center' }}>
          <b>احفظوا بياناتكم لطلبكم الجاي</b>
          <div className="tag" style={{ margin: 'var(--sp-4) 0 var(--sp-10)' }}>الحساب يحفظ بياناتكم ويسهّل متابعة الطلبات وإعادة الطلب.</div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', textAlign: 'right', marginBottom: 'var(--sp-10)', minHeight: 44 }}>
            <input type="checkbox" style={{ width: 24, height: 24, flex: 'none' }} checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span className="tag" style={{ margin: 0 }}>أوافق على حفظ اسمي ورقم موبايلي وعنواني في حساب باسمي. يمكنني حذف الحساب في أي وقت.</span>
          </label>
          <button type="button" className="btn ghost" style={{ width: '100%', maxWidth: 320 }} disabled={!consent} onClick={saveData}>حفظ بياناتي</button>
        </div>
      ) : null}
      <div className="code">{d.code}</div>
      {ip ? (
        <div style={{ textAlign: 'right', background: 'var(--card)', border: 'var(--size-1) solid var(--line)', borderRadius: 'var(--r-16)', padding: 'var(--sp-16)', marginTop: 'var(--sp-16)', maxWidth: 'var(--size-420)', marginInline: 'auto' }}>
          <div style={{ fontWeight: 'var(--fw-bold)', marginBottom: 'var(--sp-8)' }}>أكملوا الدفع عبر إنستاباي</div>
          <div className="tag" style={{ marginBottom: 'var(--sp-12)' }}>تم تسجيل طلبكم وحجزه، وفي انتظار تأكيد التحويل</div>
          {instapay && instapay.link ? <a className="btn full" href={instapay.link} target="_blank" rel="noopener" style={{ justifyContent: 'center', marginBottom: 'var(--sp-8)' }}>الدفع عبر إنستاباي ↗</a> : null}
          <div className="sumrow"><span>حوّلوا إلى عنوان IPA</span><b style={{ direction: 'ltr' }}>{ip.ipa}</b><CopyBtn v={ip.ipa} /></div>
          <div className="sumrow"><span>المبلغ المطلوب</span><b>{money(ip.amount)}</b><CopyBtn v={ip.amount} /></div>
          <div className="sumrow"><span>اكتبوا في خانة سبب التحويل</span><b style={{ direction: 'ltr' }}>{ip.reference}</b><CopyBtn v={ip.reference} /></div>
          <div className="tag" style={{ marginTop: 'var(--sp-10)' }}>بعد التحويل نراجع وصول المبلغ في حسابنا ونؤكد طلبكم، ولا حاجة لإرسال أي شيء إضافي.</div>
        </div>
      ) : null}
      {!ip ? (
        <p style={{ color: 'var(--mute)', fontSize: 'var(--fs-sm)' }}>
          احتفظوا برابط التتبع أعلاه لمتابعة حالة الطلب في أي وقت. سنتصل بكم لتأكيد الطلب قبل الشحن.{' '}
          {d.pending
            ? <span>إجمالي المنتجات: <b>{money(d.total)}</b>، ولم يُحدَّد الشحن بعد. سنتصل بكم لتأكيد رسوم الشحن والإجمالي النهائي قبل الشحن، والدفع عند الاستلام.</span>
            : <span>الإجمالي: <b>{money(d.total)}</b> والدفع عند الاستلام.</span>}
        </p>
      ) : null}
      {d.t ? (
        <div className="glass" style={{ padding: 'var(--sp-14)', marginTop: 'var(--sp-16)', textAlign: 'start' }}>
          <div style={{ fontWeight: 'var(--fw-bold)', marginBottom: 'var(--sp-6)' }}>رابط تتبع طلبكم الخاص</div>
          <div className="tag" style={{ marginBottom: 'var(--sp-8)' }}>احتفظوا بهذا الرابط، فهو الطريقة الوحيدة لتتبع الطلب دون حساب. لا تشاركوه مع غيركم.</div>
          <button type="button" className="btn" style={{ width: '100%', minHeight: 'var(--ctl-h)', justifyContent: 'center' }} onClick={copyLink}>{linkT}</button>
        </div>
      ) : null}
      <div style={{ display: 'flex', gap: 'var(--sp-10)', justifyContent: 'center', marginTop: 'var(--sp-20)', flexWrap: 'wrap' }}>
        <a className="btn" href={d.t ? '/track?t=' + enc(d.t) : '/track?code=' + enc(d.code)}>تتبع الطلب</a>
        <a className="btn ghost" href="/shop">متابعة التسوق</a>
      </div>
    </div>
  );
}
