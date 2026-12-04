// Payment status box on the track page: card payment state, Fawry reference, retry.
import { useEffect, useRef, useState } from 'react';
import { api, fmtAt, money } from '../../lib/lm';

export default function PayBox({ o, code }: { o: any; code: string }) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState('');
  const timer = useRef<any>(null);
  const p = o.pay;
  const leftMs = p && p.expires_at ? Date.parse(p.expires_at) - Date.now() : 0;
  const chip = (() => {
    if (!p || !p.expires_at) return '';
    const mins = Math.max(0, Math.floor(leftMs / 60000)), hh = Math.floor(mins / 60), mm = mins % 60;
    if (leftMs <= 0) return 'انتهت المهلة';
    if (hh >= 24) return 'متبقي ' + Math.floor(hh / 24) + (Math.floor(hh / 24) === 1 ? ' يوم' : ' أيام');
    if (hh >= 1) return 'متبقي ' + hh + ' ساعة' + (mm ? ' و' + mm + ' دقيقة' : '');
    return 'متبقي ' + mm + ' دقيقة';
  })();

  useEffect(() => () => clearTimeout(timer.current), []);

  const retry = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api('/api/pay/xpay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
      if (r && r.url) { window.location.href = r.url; return; }
      setErr('تعذر فتح صفحة الدفع. يرجى المحاولة لاحقًا.');
    } catch (e: any) {
      setErr(e && e.data && e.data.error === 'fawry_pending' ? 'لديكم رقم مرجعي صالح للدفع عبر فوري. يرجى سداده قبل الموعد المحدد.' : 'تعذر فتح صفحة الدفع. يرجى المحاولة لاحقًا.');
    }
    setBusy(false);
  };

  const copy = () => {
    const ok = () => { setCopied(true); clearTimeout(timer.current); timer.current = setTimeout(() => setCopied(false), 1800); };
    const old = () => {
      try {
        const t = document.createElement('textarea');
        t.value = p.fawry_ref; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;opacity:0';
        document.body.appendChild(t); t.select();
        const r = document.execCommand('copy');
        document.body.removeChild(t);
        if (r) ok();
      } catch { /* ignore */ }
    };
    try { navigator.clipboard.writeText(p.fawry_ref).then(ok, old); } catch { old(); }
  };

  if (!p) return null;
  if (p.status === 'cancelled') return <div className="paybox bad"><b>الدفع الإلكتروني</b><div className="tag">لم يتم خصم أي مبلغ لهذا الطلب.</div></div>;
  if (p.status === 'cancelled_paid') return <div className="paybox bad"><b>رد المبلغ</b><div className="tag">كان الدفع الإلكتروني قد تم لهذا الطلب. سنتواصل معكم لرد المبلغ إلى وسيلة الدفع نفسها. للاستفسار تواصلوا معنا عبر الهاتف أو البريد الموضحين أسفل الصفحة.</div></div>;
  if (p.status === 'paid') return <div className="paybox ok"><b>تم استلام الدفع</b><div className="tag">شكرًا لكم. طلبكم قيد التجهيز.</div></div>;

  if (p.status === 'pending_fawry' && p.fawry_ref) {
    return (
      <div className="paybox warn fwy">
        <div className="fwy-top">
          <span className="fwy-brand"><i className="fwy-wm" aria-hidden="true">fawry</i><b>الدفع عبر فوري</b></span>
          {chip ? <span className={'fwy-chip' + (leftMs > 0 && leftMs < 3600000 ? ' soon' : '')}>{chip}</span> : null}
        </div>
        <div className="fwy-meta">
          {o.total != null ? <>المبلغ المطلوب <b>{money(o.total)}</b></> : null}
          {o.total != null && p.expires_at ? ' · ' : ''}
          {p.expires_at ? <>آخر موعد <b>{fmtAt(p.expires_at)}</b></> : null}
        </div>
        <div className="fwy-ref">
          <span dir="ltr">{p.fawry_ref}</span>
          <button type="button" className={'fwy-copy' + (copied ? ' done' : '')} aria-label={copied ? 'تم النسخ' : 'نسخ الرقم المرجعي'} onClick={copy}>
            {copied
              ? <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
              : <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>}
          </button>
        </div>
        <div className="fwy-copied" role="status" aria-live="polite">{copied ? 'تم النسخ' : ''}</div>
        <div className="fwy-code">كود الخدمة: <b>788</b></div>
        <ol className="fwy-steps"><li>افتحوا تطبيق فوري أو اذهبوا إلى أقرب منفذ.</li><li>اختاروا «الدفع بالرقم المرجعي»، أو اذكروا كود الخدمة 788، وأدخلوا الرقم.</li></ol>
        <div className="tag">يتأكد الدفع تلقائيًا بعد السداد.</div>
      </div>
    );
  }

  if (p.status === 'expired') {
    return (
      <div className="paybox bad">
        <b>انتهت مهلة الدفع</b>
        <div className="tag">{p.fawry_ref ? 'انتهت مهلة الرقم المرجعي ' + p.fawry_ref + ' دون سداد.' : 'لم تكتمل عملية الدفع.'} لم يتم خصم أي مبلغ. يمكنكم إعادة المحاولة.</div>
        <button type="button" className="btn full" disabled={busy} style={{ marginTop: 'var(--sp-10)' }} onClick={retry}>{busy ? 'جارٍ الفتح...' : 'إعادة الدفع'}</button>
        <div className="tag">{err}</div>
      </div>
    );
  }

  if (p.status === 'failed') {
    return (
      <div className="paybox bad">
        <b>لم تكتمل عملية الدفع</b>
        <div className="tag">لم يتم خصم أي مبلغ. يمكنكم إعادة المحاولة بالبطاقة نفسها أو ببطاقة أخرى أو عبر فوري.</div>
        <button type="button" className="btn full" disabled={busy} style={{ marginTop: 'var(--sp-10)' }} onClick={retry}>{busy ? 'جارٍ الفتح...' : 'إعادة الدفع'}</button>
        <div className="tag">{err}</div>
      </div>
    );
  }

  if (!['paid', 'cancelled', 'cancelled_paid', 'pending_fawry', 'expired', 'failed'].includes(p.status)) {
    return (
      <div className="paybox warn">
        <b>بانتظار إتمام الدفع</b>
        <div className="tag">لم يصلنا تأكيد الدفع بعد. إن لم تكملوا الدفع يمكنكم المتابعة من الزر أدناه.</div>
        <button type="button" className="btn full" disabled={busy} style={{ marginTop: 'var(--sp-10)' }} onClick={retry}>{busy ? 'جارٍ الفتح...' : 'إكمال الدفع'}</button>
        <div className="tag">{err}</div>
      </div>
    );
  }
  return null;
}
