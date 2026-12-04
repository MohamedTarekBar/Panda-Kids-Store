// Checkout step 1: delivery details (address slots, map pin, name/phone, governorate and street).
import { GOVS } from '../../lib/lm';
import { Icon } from '../../lib/icons';
import SignIn from '../../components/SignIn';
import { FIELD_MSG } from './useCheckout';
import type { Checkout } from './useCheckout';

export default function Step1({ k }: { k: Checkout }) {
  const ck = k.ck;
  const set = k.setCk;
  return (
    <>
      <h2 className="ck-h">بيانات التوصيل</h2>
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

      {!k.acct.need && k.acct.avail && !k.acct.user ? (
        <div id="ck-signin" style={{ margin: 'var(--sp-8) 0 var(--sp-14)', padding: 'var(--sp-14)', borderRadius: 'var(--r-18)', background: 'linear-gradient(135deg,var(--bur),#6b2a8f)', color: '#fff' }}>
          <b style={{ display: 'block', fontSize: 'var(--fs-md)' }}>لديكم حساب؟ أو أنشئوا حسابًا الآن</b>
          <div style={{ fontSize: 'var(--fs-sm)', margin: 'var(--sp-4) 0 var(--sp-10)', opacity: 0.95 }}>سجّلوا الدخول لتعبئة بياناتكم تلقائيًا، واستخدام رموز الخصم، ومتابعة طلباتكم.</div>
          {k.showSign ? (
            <div style={{ background: 'var(--card)', color: 'var(--ink)', borderRadius: 'var(--r-14)', padding: 'var(--sp-14)' }}>
              <SignIn onDone={k.signedIn} />
            </div>
          ) : null}
          {!k.showSign ? (
            <button type="button" className="btn" style={{ background: '#fff', color: 'var(--bur)', width: '100%', minHeight: 'var(--size-48)', fontWeight: 'var(--fw-bold)' }} onClick={() => k.setShowSign(true)}>تسجيل الدخول / إنشاء حساب</button>
          ) : null}
          <div style={{ fontSize: 'var(--fs-xs)', marginTop: 'var(--sp-8)', opacity: 0.9 }}>التسجيل اختياري — يمكنكم إتمام الطلب كضيف.</div>
        </div>
      ) : null}

      <p className="wz-sub">{k.acct.need ? 'أكملوا بيانات التوصيل لإتمام الطلب. الدفع عند الاستلام متاح.' : 'نحتاج فقط إلى بيانات التوصيل.'}</p>

      {k.hasPa ? (
        <div className="field" id="ck-sum">
          <label>عنوان التوصيل</label>
          <div className="ck-addrs">
            {(['home', 'work'] as const).map((key) => (
              <div key={key} className={'ck-addr' + (k.sel === key ? ' on' : '')}>
                {!k.pa[key] ? (
                  <button type="button" className="ck-addr-h" aria-pressed={k.sel === key} onClick={() => k.addSlot(key)}>
                    <Icon name={key === 'home' ? 'home' : 'briefcase'} />
                    <b>{'إضافة عنوان ' + (key === 'home' ? 'المنزل' : 'العمل')}</b>
                    <span className="ck-addr-s" />
                    <i className="ck-addr-c" aria-hidden="true">+</i>
                  </button>
                ) : (
                  <>
                    <div className="ck-addr-hr">
                      <button type="button" className="ck-rb" role="radio" aria-checked={k.sel === key} aria-label={'اختيار عنوان ' + (key === 'home' ? 'المنزل' : 'العمل')} onClick={() => { if (k.sel !== key) k.pickAddr(key); }}>
                        <span className={'ck-radio' + (k.sel === key ? ' on' : '')} aria-hidden="true" />
                      </button>
                      <button type="button" className="ck-addr-h" aria-expanded={!!k.openK[key]} onClick={() => k.setOpenK({ ...k.openK, [key]: !k.openK[key] })}>
                        <Icon name={key === 'home' ? 'home' : 'briefcase'} />
                        <b>{key === 'home' ? 'منزل' : 'عمل'}</b>
                        <span className="ck-addr-s">
                          {k.addrIncomplete(k.pa[key]) ? <em className="ck-inc">أكملوا العنوان</em> : k.addrBrief(k.pa[key])}
                        </span>
                        <i className={'ck-addr-c' + (k.openK[key] ? ' up' : '')} aria-hidden="true"><Icon name="chev" /></i>
                      </button>
                      {k.sel === key ? <button type="button" className="ck-edit" aria-label="تعديل هذا العنوان" onClick={() => k.setEditOpen(true)}><Icon name="pencil" /></button> : null}
                    </div>
                    {k.openK[key] ? (
                      <div className="ck-addr-b">{k.addrLinesOf(k.pa[key]).map((t, i) => <span key={i}>{t}</span>)}</div>
                    ) : null}
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {!k.hasPa && k.collapsed ? (
        <div className="ck-card" id="ck-sum">
          <div className="ck-card-h">
            <b>بيانات التوصيل</b>
            <button type="button" className="ck-edit" aria-label="تعديل بيانات التوصيل" aria-expanded={false} onClick={() => k.setEditOpen(true)}><Icon name="pencil" /></button>
          </div>
          {k.addrLinesOf(ck).map((t, i) => <div className="ck-line" key={i}>{t}</div>)}
        </div>
      ) : null}

      <div style={k.collapsed ? { display: 'none' } : undefined}>
        <div className="field">
          <label>1. حدّدوا موقعكم على الخريطة <em className="opt">(موصى به)</em></label>
          <button type="button" className="btn ghost" style={{ width: '100%', minHeight: 'var(--ctl-h)' }} onClick={k.pickPin}>{ck.pin ? 'تغيير الموقع على الخريطة' : 'حدّدوا الموقع على الخريطة'}</button>
          <div className="tag" style={{ marginTop: 'var(--sp-4)' }}>
            {ck.pin ? (
              <>
                تم تحديد الموقع{ck.gov ? <>، المحافظة: <b>{ck.gov}</b></> : null} | <a target="_blank" rel="noopener" href={'https://maps.google.com/?q=' + ck.pin.lat + ',' + ck.pin.lng} style={{ color: 'var(--bur)' }}>عرض على الخريطة</a>
                {' · '}
                <button type="button" className="linkbtn" onClick={() => set({ pin: null })}>إلغاء الموقع</button>
              </>
            ) : 'اختياري، ويساعد المندوب على الوصول بسرعة.'}
          </div>
        </div>
        <div className="tag" style={{ margin: 'calc(var(--sp-4) * -1) 0 var(--sp-14)' }}>نستخدم الموقع لاختيار المحافظة وتسهيل وصول المندوب. يبقى الموقع لدى باندا كيدز فقط ولا نشاركه مع أي خدمة خارجية. الشارع ورقم العمارة تكتبونهما بأنفسكم أدناه، ويمكنكم تخطي الخريطة وإدخال العنوان يدويًا.</div>

        <div className="ck-grid">
          {k.knownNP && !k.npEdit ? (
            <div className="field full" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--sp-10)' }}>
              <span><b>{ck.name}</b> · <span dir="ltr">{ck.phone}</span></span>
              <button type="button" className="btn ghost" onClick={() => k.setNpEdit(true)}>تعديل</button>
            </div>
          ) : (
            <>
              <div className={'field full' + (k.bad.name ? ' invalid' : '')}>
                <label>الاسم بالكامل</label>
                <input data-f="name" type="text" autoComplete="name" enterKeyHint="next" value={ck.name} onChange={(e) => { k.setNpEdit(true); set({ name: k.inp(e) }); }} onBlur={() => k.setBad({ ...k.bad, name: k.val().name })} />
                <div className="err">{FIELD_MSG.name}</div>
              </div>
              <div className={'field full' + (k.bad.phone ? ' invalid' : '')}>
                <label>رقم الهاتف</label>
                <input type="tel" inputMode="tel" autoComplete="tel-national" enterKeyHint="next" placeholder="01xxxxxxxxx" dir="ltr" style={{ textAlign: 'right' }} value={ck.phone} onChange={(e) => { k.setNpEdit(true); k.phoneInput(e); }} onBlur={() => k.setBad({ ...k.bad, phone: k.val().phone })} />
                <div className="err">{FIELD_MSG.phone}</div>
                <div className="wz-note" style={{ marginTop: 'var(--sp-4)' }}>سنتصل بكم على هذا الرقم لتأكيد الطلب وعند التوصيل.</div>
              </div>
            </>
          )}
          {!k.emailLocked ? (
            <div className="field full">
              <label>البريد الإلكتروني (اختياري)</label>
              <input type="email" dir="ltr" style={{ textAlign: 'right' }} inputMode="email" autoComplete="email" enterKeyHint="next" placeholder="name@example.com" value={ck.email} onChange={(e) => set({ email: k.inp(e) })} />
              <div className="wz-note" style={{ marginTop: 'var(--sp-4)' }}>يُستخدم لإيصال الدفع الإلكتروني ولتعبئة بيانات صفحة الدفع تلقائيًا.</div>
            </div>
          ) : null}
        </div>

        {k.saved.length ? (
          <div className="field">
            <label>عناوينكم المحفوظة</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--sp-6)' }}>
              {k.saved.map((a, i) => (
                <button key={i} type="button" className="btn ghost" style={{ textAlign: 'start', justifyContent: 'flex-start', minHeight: 'var(--ctl-h)', height: 'auto', padding: 'var(--sp-8) var(--sp-12)', whiteSpace: 'normal', lineHeight: 'var(--lh-1p55)' }} onClick={() => k.useSaved(a)}>
                  {(a.address_type === 'work' ? 'عمل' : 'منزل') + ': ' + a.governorate + ' — ' + (a.address.length > 50 ? a.address.slice(0, 50) + '…' : a.address)}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="ck-grid">
          <div className={'field' + (k.bad.gov ? ' invalid' : '')}>
            <label>المحافظة</label>
            <select data-f="gov" autoComplete="address-level1" value={ck.gov} onChange={(e) => set({ gov: k.inp(e) })} onBlur={() => k.setBad({ ...k.bad, gov: k.val().gov })}>
              <option value="">اختاروا المحافظة</option>
              {GOVS.map((g) => (
                <option key={g} value={g}>{g}{k.closedGov(g) ? ' (التوصيل غير متاح حاليًا)' : k.cfg.fees[g] != null ? ' (الشحن ' + k.cfg.fees[g] + ' ج.م)' : ''}</option>
              ))}
            </select>
            <div className="err">{FIELD_MSG.gov}</div>
          </div>
          <div className={'field' + (k.bad.city ? ' invalid' : '')}>
            <label>المنطقة</label>
            <input data-f="city" type="text" autoComplete="address-level2" enterKeyHint="next" placeholder="مثال: النزهة، مدينة نصر" value={ck.city} onChange={(e) => set({ city: k.inp(e) })} onBlur={() => k.setBad({ ...k.bad, city: k.val().city })} />
            <div className="err">{FIELD_MSG.city}</div>
          </div>
        </div>

        {k.closedGov(ck.gov) ? (
          <div className="ck-note">
            <b>نعتذر، لا يتوفر التوصيل إلى {ck.gov} حاليًا.</b>
            <div className="tag">{k.openGovs.length ? 'يتوفر التوصيل حاليًا إلى: ' + k.openGovs.join(' و') + ' فقط.' : 'التوصيل متوقف مؤقتًا في جميع المحافظات.'}</div>
          </div>
        ) : null}

        <div className={'field full' + (k.bad.addr ? ' invalid' : '')}>
          <label>الشارع</label>
          <input data-f="addr" type="text" autoComplete="address-line1" enterKeyHint="next" placeholder="اسم الشارع" value={ck.addr} onChange={(e) => set({ addr: k.inp(e) })} onBlur={() => k.setBad({ ...k.bad, addr: k.val().addr })} />
          <div className="err">{FIELD_MSG.addr}</div>
        </div>

        <div className="ck-grid3">
          <div className={'field' + (k.bad.bld ? ' invalid' : '')}>
            <label>رقم العمارة</label>
            <input data-f="bld" type="text" inputMode="numeric" autoComplete="off" enterKeyHint="next" value={ck.bld} onChange={(e) => set({ bld: k.inp(e) })} onBlur={() => k.setBad({ ...k.bad, bld: k.val().bld })} />
            <div className="err">{FIELD_MSG.bld}</div>
          </div>
          <div className="field"><label>الدور <em className="opt">(اختياري)</em></label><input type="text" inputMode="numeric" autoComplete="off" value={ck.floor} onChange={(e) => set({ floor: k.inp(e) })} /></div>
          <div className="field"><label>الشقة <em className="opt">(اختياري)</em></label><input type="text" inputMode="numeric" autoComplete="off" value={ck.apt} onChange={(e) => set({ apt: k.inp(e) })} /></div>
        </div>

        <div className="field"><label>علامة مميزة أو تعليمات للتوصيل <em className="opt">(اختياري)</em></label><input placeholder="مثال: بجوار مسجد الرحمن، يرجى الاتصال قبل الوصول" value={ck.landmark} onChange={(e) => set({ landmark: k.inp(e) })} /></div>

        <div className="ck-grid3">
          <div className="field"><label>اسم المستلم <em className="opt">(اختياري)</em></label><input maxLength={80} autoComplete="off" placeholder="إذا كان الاستلام لشخص آخر" value={ck.rc} onChange={(e) => set({ rc: k.inp(e) })} /></div>
          <div className="field"><label>هاتف بديل <em className="opt">(اختياري)</em></label><input type="tel" dir="ltr" inputMode="tel" maxLength={14} placeholder="01xxxxxxxxx" value={ck.alt} onChange={k.altIn} /></div>
          <div className="field"><label>ملاحظات للمندوب <em className="opt">(اختياري)</em></label><input maxLength={200} placeholder="مثال: عند المدخل الرئيسي" value={ck.dnote} onChange={(e) => set({ dnote: k.inp(e) })} /></div>
        </div>

        {!(k.pa.home || k.pa.work) ? (
          <div className="field">
            <label>نوع العنوان</label>
            <div className="ck-seg">
              <button type="button" className={ck.at === 'home' ? 'on' : ''} aria-pressed={ck.at === 'home'} onClick={() => set({ at: 'home' })}>منزل</button>
              <button type="button" className={ck.at === 'work' ? 'on' : ''} aria-pressed={ck.at === 'work'} onClick={() => set({ at: 'work' })}>عمل</button>
            </div>
          </div>
        ) : null}

        <div className="tag" style={{ marginTop: 'var(--sp-8)' }}>تُحفظ بيانات التوصيل على هذا الجهاز لتسهيل طلباتكم القادمة، ولا تُشارك مع أي جهة خارجية.</div>
      </div>

      <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: 'absolute', opacity: 0, height: 0, width: 0, border: 0, padding: 0, pointerEvents: 'none' }} value={k.honeyText} onChange={(e) => k.setHoneyText(k.inp(e))} />
      <button className="btn full" disabled={k.coBlocked.length > 0} style={{ marginTop: 'var(--sp-14)', minHeight: 'var(--ctl-h)' }} onClick={k.toReview}>مراجعة الطلب</button>
    </>
  );
}
