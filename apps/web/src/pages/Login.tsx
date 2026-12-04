// Login page, ported 1:1 from the live store's Login.jsx. Signed-in users see the Account page.
import { useEffect, useState } from 'react';
import { api, normPhone } from '../lib/lm';
import { setHead } from '../lib/data';
import { authHeader, authToken, authUser } from '../lib/auth';
import { safeNext } from '../lib/next';
import Account from './Account';
import SignIn from '../components/SignIn';

export default function Login() {
  const [user, setUser] = useState<any>(null);
  const [needsPhone, setNeedsPhone] = useState<boolean | null>(null);
  const [nextUrl] = useState(() => safeNext(new URLSearchParams(location.search).get('next')));

  useEffect(() => {
    setHead('حسابي | Panda Kids Store');
    const u = authUser();
    setUser(u);
    if (!u) return;
    api('/api/auth/profile', { headers: authHeader() }).then((r: any) => {
      const p = (r.recipient && r.recipient.phone) || (r.delivery && r.delivery.phone) || '';
      setNeedsPhone(!/^01[0125]\d{8}$/.test(normPhone(p)));
    }).catch(() => setNeedsPhone(false));
  }, []);

  const signedIn = (u: any) => {
    setNeedsPhone(false);
    setUser(u);
    if (nextUrl) location.assign(nextUrl);
  };

  if (user && needsPhone === false) return <Account user={user} />;
  if (user && needsPhone === null) return <main className="wrap"><p className="tag">جارٍ تحميل الحساب...</p></main>;

  return (
    <main className="wrap login-page">
      <div className="glass login-card">
        <h1 style={{ fontSize: '1.4rem', margin: '0 0 .5rem' }}>{user && needsPhone ? 'كمّل بياناتك، خطوة أخيرة' : 'تسجيل الدخول'}</h1>
        {!user ? <p className="tag login-intro">سجّلوا الدخول لإتمام الطلب ومتابعته</p> : null}
        <SignIn resume={needsPhone ? { token: authToken(), user } : null} onDone={signedIn} />
        <p className="tag login-note">تُحفظ طلباتكم وعناوينكم في حسابكم</p>
        <p style={{ marginTop: '1.2rem' }}>
          <a href={nextUrl || '/cart'} style={{ color: 'var(--bur)' }}>{nextUrl && nextUrl !== '/cart' ? 'الرجوع' : 'العودة إلى السلة'}</a>
        </p>
      </div>
    </main>
  );
}
