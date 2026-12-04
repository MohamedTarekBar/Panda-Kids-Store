// Checkout step 2: review the order, pick the payment method, confirm (with the phone code when the server asks).
import { imgW, money } from '../../lib/lm';
import { WINDOWS } from './useCheckout';
import type { Checkout } from './useCheckout';

export default function Step2({ k }: { k: Checkout }) {
  const ck = k.ck;
  const set = k.setCk;
  return (
    <>
      <h2 className="ck-h">راجعوا طلبكم وأكدوه</h2>
      {k.coBlocked.length ? (
        <div className="ck-note" role="alert" style={{ borderColor: 'var(--color-danger)', margin: 'var(--sp-10) 0' }}>
          <b>لا يمكن إتمام الطلب حاليًا.</b>
          {k.coBlocked.map((b) => (
            <div key={b.i} style={{ display: 'flex', gap: 'var(--sp-8)', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', marginTop: 'var(--sp-6)' }}>
              <span className="tag" style={{ flex: 1, minWidth: '60%' }}>المنتج «{b.it.name}» متاح بالدفع الإلكتروني فقط، والدفع الإلكتروني غير متاح حاليًا.</span>
              <button type="button" className="btn ghost" style={{ padding: 'var(--sp-4) var(--sp-12)' }} onClick={() => k.removeItem(b.i)}>إزالة المنتج</button>
            </div>
          ))}
        </div>
      ) : null}

      <div className="ck-card">
        <div className="ck-card-h">
          <b>بيانات التوصيل</b>
          <button type="button" className="linkbtn" onClick={() => { k.setEditOpen(true); set({ step: 1 }); }}>تعديل</button>
        </div>
        <div className="ck-line">{ck.name} · <span dir="ltr">{ck.phone}</span></div>
        <div className="ck-line">{k.fullAddr()}، {ck.gov}</div>
        <div className="ck-line tag">{ck.at === 'work' ? 'عنوان عمل' : 'عنوان منزل'}{ck.pin ? ' · مع موقع على الخريطة' : ''}</div>
      </div>

      <div className="ck-card">
        <div className="ck-card-h">
          <b>المنتجات</b>
          <button type="button" className="linkbtn" onClick={k.scrollToCartItem}>تعديل السلة</button>
        </div>
        {k.items.map((it, i) => (
          <div className="ck-it" key={i}>
            <div className="slot ck-th">{it.image_url ? <img src={imgW(it.image_url, 360)} alt="" width={48} height={64} loading="lazy" decoding="async" /> : null}</div>
            <div className="ck-itx">
              <div className="nm">{it.name}</div>
              <div className="tag">{k.itemMeta(it)} الكمية: {it.qty}</div>
            </div>
            <b>{it.price != null ? money(it.price * it.qty) : 'يتأكد'}</b>
          </div>
        ))}
      </div>

      {(k.cfg.instapay || k.cfg.xpay) && k.fee != null ? (
        <div className="field">
          <label>طريقة الدفع</label>
          {k.prl.reasons.length ? <div className="tag" style={{ marginBottom: 'var(--sp-8)', color: 'var(--bur)' }}>{k.prl.reasons.join(' ')}</div> : null}
          {k.coAny && k.cfg.xpay ? <div className="tag" style={{ marginBottom: 'var(--sp-8)', color: 'var(--bur)' }}>تحتوي السلة على منتج متاح بالدفع الإلكتروني فقط، لذلك يتوفر الدفع بالبطاقة فقط لهذا الطلب.</div> : null}
          <div style={{ display: 'grid', gap: 'var(--sp-8)' }}>
            {k.okCod ? (
              <label className={'payopt' + (ck.pay === 'cod' ? ' on' : '')}>
                <input type="radio" name="ckPay" value="cod" checked={ck.pay === 'cod'} onChange={() => set({ pay: 'cod' })} />
                <span className="paytxt"><b>الدفع نقدًا عند الاستلام</b><span className="tag">يتم الدفع لمندوب الشحن عند وصول الطلب. لا يوجد دفع مقدم.</span></span>
              </label>
            ) : null}
            {k.cfg.xpay && k.okOnline ? (
              <label className={'payopt' + (ck.pay === 'xpay' ? ' on' : '')}>
                <input type="radio" name="ckPay" value="xpay" checked={ck.pay === 'xpay'} onChange={() => set({ pay: 'xpay' })} />
                <span className="paytxt"><b>الدفع إلكترونيًا بالبطاقة</b><span className="tag">دفع آمن بالبطاقة (3D Secure). ستنتقلون إلى صفحة الدفع ثم تعودون إلى المتجر.</span><span className="tag pay-fee">عند الاسترداد يُعاد المبلغ إلى وسيلة الدفع الأصلية.</span></span>
              </label>
            ) : null}
            {k.cfg.instapay && k.okCod && !k.coAny ? (
              <label className={'payopt' + (ck.pay === 'instapay' ? ' on' : '')}>
                <input type="radio" name="ckPay" value="instapay" checked={ck.pay === 'instapay'} onChange={() => set({ pay: 'instapay' })} />
                <span className="paytxt"><b>إنستاباي (InstaPay)</b><span className="tag">تحويل فوري من أي بنك. تظهر بيانات التحويل بعد تأكيد الطلب.</span></span>
              </label>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="ck-card">
          <div className="ck-card-h"><b>الدفع نقدًا عند الاستلام</b></div>
          <div className="ck-line tag">يتم الدفع لمندوب الشحن عند وصول الطلب. لا يوجد دفع مقدم، وسنتصل بكم لتأكيد الطلب قبل الشحن.</div>
        </div>
      )}

      <div className="field">
        <label>موعد التسليم المفضل <em className="opt">(اختياري)</em></label>
        <select value={ck.win} onChange={(e) => set({ win: k.inp(e) })}>
          {WINDOWS.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
      </div>
      <div className="field">
        <label>ملاحظات على الطلب <em className="opt">(اختياري)</em></label>
        <input type="text" value={ck.notes} onChange={(e) => set({ notes: k.inp(e) })} />
      </div>

      <div className="ck-card ck-pay">
        <div className="sumrow"><span>المنتجات</span><b>{k.unknown ? 'يُؤكَّد بعد الطلب' : money(k.sub)}</b></div>
        {k.discount ? <div className="sumrow" style={{ color: 'var(--bur)' }}><span>خصم ({k.coupon.code})</span><b>− {money(k.discount)}</b></div> : null}
        <div className="sumrow"><span>الشحن</span><b>{k.fee == null ? 'نؤكده معكم قبل الشحن' : k.fee === 0 ? 'مجاني' : money(k.fee)}</b></div>
        {k.cfg.min > 0 ? <div className="sumrow"><span>مدة التوصيل المتوقعة</span><b>من {k.w.from} إلى {k.w.to}</b></div> : null}
        <div className="sumrow total">
          <span>{k.fee == null ? 'إجمالي المنتجات' : (ck.pay === 'xpay' || ck.pay === 'instapay' ? 'المبلغ المطلوب دفعه' : 'الإجمالي عند الاستلام')}</span>
          <b>{k.total == null ? 'سيتم تأكيد السعر عند التواصل' : money(k.total)}</b>
        </div>
        {k.fee == null && !k.unknown ? <div className="tag">لم تُسجَّل مصاريف الشحن لمحافظتكم بعد، وسنتصل بكم لتأكيدها قبل الشحن. لا يُدفع أي مبلغ قبل ذلك.</div> : null}
      </div>

      {k.otp ? (
        <div className="glass" role="dialog" aria-label="تأكيد رقم الموبايل" style={{ marginTop: 'var(--sp-14)', padding: 'var(--sp-14)', textAlign: 'center' }}>
          <b>نأكد رقم موبايلكم أولًا</b>
          <p className="tag" style={{ margin: 'var(--sp-4) 0 var(--sp-10)' }}>للطلبات الكبيرة نرسل رمزًا من 6 أرقام إلى <bdi dir="ltr">{ck.phone}</bdi> قبل تأكيد الطلب. سلتكم وبياناتكم محفوظة.</p>
          {!k.otp.sent ? (
            <button type="button" className="btn full" style={{ minHeight: 44 }} disabled={k.otp.busy} onClick={k.otpSend}>{k.otp.busy ? 'جارٍ الإرسال...' : 'أرسلوا لي الرمز'}</button>
          ) : (
            <>
              <input type="text" dir="ltr" inputMode="numeric" maxLength={6} autoComplete="one-time-code" autoFocus aria-label="رمز التأكيد" style={{ fontSize: 16, minHeight: 44, width: '100%', maxWidth: 320, textAlign: 'center', letterSpacing: 4 }} value={k.otp.code} onChange={k.otpCode} />
              <button type="button" className="btn full" style={{ minHeight: 44, marginTop: 8 }} disabled={k.otp.busy || k.otp.code.length !== 6} onClick={k.otpVerify}>{k.otp.busy ? 'جارٍ التأكيد...' : 'تأكيد وإتمام الطلب'}</button>
              <button type="button" className="linkbtn" style={{ minHeight: 44 }} disabled={k.otp.busy || k.otp.left > 0} onClick={k.otpSend}>{k.otp.left > 0 ? 'إعادة الإرسال بعد ' + k.otp.left + ' ثانية' : 'أعد الإرسال'}</button>
            </>
          )}
          {k.otp.err ? <div className="si-err" role="alert">{k.otp.err}</div> : null}
          <button type="button" className="linkbtn" style={{ minHeight: 44 }} onClick={k.otpCancel}>رجوع لتعديل الطلب</button>
        </div>
      ) : null}

      <button className="btn full" disabled={k.busy || k.coBlocked.length > 0} style={{ marginTop: 'var(--sp-14)', minHeight: 'var(--ctl-h)', fontSize: 'var(--fs-md)' }} onClick={k.submit}>
        {k.busy ? 'جارٍ إرسال الطلب...' : ck.pay === 'xpay' ? 'تأكيد الطلب والدفع إلكترونيًا' : 'تأكيد الطلب'}
      </button>
      <button className="wz-back" onClick={() => { set({ step: 1 }); k.scrollTop(); }}>العودة لتعديل البيانات</button>
    </>
  );
}
