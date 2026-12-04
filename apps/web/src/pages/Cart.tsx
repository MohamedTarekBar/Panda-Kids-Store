// Cart page: the item list and summary on one side, the delivery/review steps on the other.
import { imgW, money } from '../lib/lm';
import SignIn from '../components/SignIn';
import { useCheckout } from './cart/useCheckout';
import Step1 from './cart/Step1';
import Step2 from './cart/Step2';
import { Done, PayHandoff } from './cart/parts';

export default function Cart() {
  const k = useCheckout();
  const ck = k.ck;

  return (
    <main className="wrap" id="cartMain">
      {k.handoff ? <PayHandoff h={k.handoff} /> : null}
      {!k.handoff && k.done ? <Done d={k.done} instapay={k.cfg.instapay} /> : null}

      {!k.handoff && !k.done && !k.items.length ? (
        <div className="glass empty" style={{ marginTop: 'var(--sp-24)' }}>
          <p style={{ fontSize: 'var(--fs-md)', marginBottom: 'var(--sp-14)' }}>السلة فارغة</p>
          <a className="btn" href="/shop">ابدأوا التسوق</a>
        </div>
      ) : null}

      {!k.handoff && !k.done && k.items.length ? (
        <div className="cartlay">
          <div className="glass" style={{ padding: 'var(--sp-18) var(--sp-18) var(--sp-8)' }}>
            {k.items.map((it, i) => (
              <div className="citem" key={it.id + '|' + (it.variant_id ?? '') + '|' + it.size + '|' + i}>
                <div className="slot thumb">
                  {it.image_url ? <img src={imgW(it.image_url, 360)} alt="" width={72} height={96} loading="lazy" decoding="async" /> : 'صورة'}
                </div>
                <div className="info">
                  <div className="nm">{it.name}</div>
                  <div className="meta">
                    {it.code ? <><bdi dir="ltr">{it.code}</bdi>{' | '}</> : null}
                    {it.color ? 'اللون: ' + it.color + ' | ' : ''}
                    {it.size ? 'المقاس: ' + it.size + ' | ' : ''}
                    {money(it.price)}
                  </div>
                  <button className="rm" onClick={() => k.removeItem(i)}>حذف</button>
                  <a className="btn ghost" href={'/product?id=' + it.id} style={{ minHeight: 32, height: 32, padding: '0 var(--sp-12)', fontSize: 'var(--fs-sm,13px)', marginInlineStart: 'var(--sp-12)', textDecoration: 'none' }}>التفاصيل</a>
                </div>
                <div className="qty">
                  <button onClick={() => k.setQty(i, it.qty - 1)}>−</button>
                  <span>{it.qty}</span>
                  <button disabled={it.qty >= k.availFor(it)} style={it.qty >= k.availFor(it) ? { opacity: 0.35 } : undefined} onClick={() => k.incQty(i, it)}>+</button>
                  {it.qty >= k.availFor(it) ? <small className="qty-cap" role="status">المتاح {k.availFor(it)} فقط</small> : null}
                </div>
              </div>
            ))}

            {k.acct.user ? (
              <div style={{ padding: 'var(--sp-10) var(--sp-4) 0' }}>
                <div style={{ display: 'flex', gap: 'var(--sp-8)' }}>
                  <input
                    placeholder="رمز الخصم (إن وُجد)"
                    style={{ flex: 1, minWidth: 0, padding: 'var(--sp-12) var(--sp-14)', borderRadius: 'var(--r-14)', border: 'var(--size-1) solid var(--line)', background: 'var(--card)', outline: 'none' }}
                    value={k.coupon ? k.coupon.code : k.cpIn}
                    onChange={(e) => k.setCpIn(e.target.value)}
                  />
                  <button className="btn ghost" style={{ minWidth: 'var(--size-96)' }} onClick={k.applyCoupon}>{k.coupon ? 'إلغاء' : 'تطبيق'}</button>
                </div>
                <div className="tag" style={{ margin: 'var(--sp-6) var(--sp-2) 0', minHeight: 'var(--size-16)' }}>{k.cpMsg}</div>
                {!k.coupon && !k.welcomeUsed ? (
                  <button type="button" className="tag" style={{ margin: 'var(--sp-6) 0 0', padding: 'var(--sp-8) var(--sp-12)', borderRadius: 'var(--r-14)', border: 'var(--size-1) dashed var(--bur)', background: 'transparent', color: 'var(--bur)', cursor: 'pointer', textAlign: 'start', width: '100%' }} onClick={() => k.setCpIn('WELCOME10')}>
                    أول طلب لكم؟ استخدموا الرمز <b>WELCOME10</b> للحصول على خصم 10% (حتى 50 ج.م).
                  </button>
                ) : null}
              </div>
            ) : null}

            {!k.acct.user && k.acct.avail ? (
              <div style={{ padding: 'var(--sp-10) var(--sp-4) 0' }}>
                <button type="button" className="tag" style={{ padding: 'var(--sp-10) var(--sp-12)', borderRadius: 'var(--r-14)', border: 'var(--size-1) dashed var(--bur)', background: 'transparent', color: 'var(--bur)', cursor: 'pointer', textAlign: 'start', width: '100%' }} onClick={k.showSignFromCoupon}>
                  رموز الخصم متاحة للمسجّلين فقط. سجّلوا الدخول أو أنشئوا حسابًا للاستفادة منها.
                </button>
              </div>
            ) : null}

            <div style={{ padding: 'var(--sp-10) var(--sp-4) var(--sp-16)' }}>
              <div className="sumrow"><span>المجموع الفرعي</span><b>{k.unknown ? 'يُؤكَّد بعد الطلب' : money(k.sub)}</b></div>
              {k.discount ? <div className="sumrow" style={{ color: 'var(--bur)' }}><span>خصم ({k.coupon.code})</span><b>− {money(k.discount)}</b></div> : null}
              {k.cfg.freeOver > 0 && !k.unknown ? (
                <div className="tag" style={{ margin: 'var(--sp-2) var(--sp-2) var(--sp-6)', color: 'var(--bur)', fontWeight: 'var(--fw-semibold)' }}>
                  {k.left > 0 ? 'أضيفوا منتجات بقيمة ' + money(k.left) + ' للحصول على شحن مجاني' : 'تهانينا! الشحن مجاني'}
                </div>
              ) : null}
              <div className="sumrow">
                <span>الشحن</span>
                <b>{k.closedGov(ck.gov) ? 'غير متاح حاليًا' : k.fee == null ? (ck.gov ? 'نؤكده معكم قبل الشحن' : 'يُحدَّد حسب المحافظة') : k.fee === 0 ? 'مجاني' : money(k.fee)}</b>
              </div>
              <div className="sumrow total">
                <span>الإجمالي</span>
                <b>{k.unknown ? 'سيتم تأكيد السعر عند التواصل' : money(k.sub - k.discount + (k.fee || 0)) + (k.fee == null ? ' + الشحن' : '')}</b>
              </div>
            </div>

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

            {k.cross.length ? (
              <div style={{ margin: 'var(--sp-2) var(--sp-4) var(--sp-16)' }}>
                <b style={{ fontSize: 'var(--fs-sm)' }}>قد يعجبكم أيضًا</b>
                <div style={{ display: 'flex', gap: 'var(--sp-10)', marginTop: 'var(--sp-8)', overflowX: 'auto', paddingBottom: 'var(--sp-4)' }}>
                  {k.cross.map((p) => (
                    <a key={p.id} href={'/product?id=' + p.id} style={{ minWidth: 'var(--size-120)', maxWidth: 'var(--size-120)', textDecoration: 'none', color: 'inherit' }}>
                      <div className="slot" style={{ height: 'var(--size-110)', borderRadius: 'var(--r-14)', overflow: 'hidden' }}>
                        {p.image_url ? <img src={imgW(p.image_url, 360)} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : null}
                      </div>
                      <div style={{ fontSize: 'var(--fs-xs)', marginTop: 'var(--sp-4)', lineHeight: 'var(--lh-1p55)' }}>{p.name}</div>
                      <div style={{ fontSize: 'var(--fs-xs)', fontWeight: 'var(--fw-bold)', color: 'var(--bur)' }}>{money(p.price)}</div>
                    </a>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <div className="glass" style={{ padding: 'var(--sp-22)' }} id="ckPanel">
            <div className="ck-prog" aria-label="خطوات الطلب">
              <span className={ck.step === 1 ? 'on' : 'done'}><i>1</i> بيانات التوصيل</span>
              <span className={ck.step === 2 ? 'on' : ''}><i>2</i> المراجعة والتأكيد</span>
            </div>

            {ck.step === 1 && k.gated ? (
              <div className="glass" style={{ padding: 'var(--sp-20)', textAlign: 'center' }}>
                <h3 style={{ margin: '0 0 .4rem' }}>سجّلوا الدخول لإتمام الطلب</h3>
                <p className="tag" style={{ margin: '0 0 1rem' }}>أنشئوا حسابًا أو سجّلوا الدخول، ثم أكملوا بيانات التوصيل وحدّدوا الموقع. الدفع عند الاستلام متاح.</p>
                <SignIn onDone={k.signedInGated} />
              </div>
            ) : null}

            {ck.step === 1 && !k.gated ? <Step1 k={k} /> : null}
            {ck.step === 2 ? <Step2 k={k} /> : null}

            <div className="ck-help">
              <div className="tag">للاستبدال والاسترجاع، يرجى الاطلاع على <a href="/returns" style={{ color: 'var(--bur)' }}>سياسة الاستبدال والاسترجاع</a>.</div>
              {k.cfg.wa ? <a className="ck-wa" href={k.waLink} target="_blank" rel="noopener">تحتاجون إلى مساعدة؟ تواصلوا معنا عبر واتساب</a> : null}
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
