# Login and checkout flow

## Flow (Mermaid)

```mermaid
flowchart TD
  A[Visitor] --> B{Has account?}
  B -- no, guest --> C[Cart: name + phone + address, cash by default]
  C --> D{Server risk rule: total >= OTP_ORDER_OVER or flagged?}
  D -- no --> E[Order created, track link + order number]
  D -- yes --> F[/api/otp/send purpose=order/] --> G[/api/otp/verify/] --> H[phone_proof: phone+purpose, single use, 10 min]
  H --> E
  E --> I[Optional: save my data - consent, then login page]
  B -- new --> J[Login: phone] --> K[WhatsApp code, email fallback] --> L[/api/otp/verify purpose=login/] --> M[/api/auth/phone-login/]
  M --> N[Step 1/2 name+phone] --> O[Step 2/2 address, one skip] --> P[Welcome screen] --> Q[?next whitelist or account]
  B -- returning --> J
  K -- wrong code --> R[Error, field cleared, 5 tries then new code]
  K -- 429 / cooldown --> S[Timer 60s, same as server]
  J --> T[Google or other ways: email code]
```

## Decisions
- Guest COD checkout needs no account (unchanged). Orders are found by a 22-char track token, never by phone.
- Phone-ownership proof (`lib/phoneproof.ts`): bound to one phone and one purpose (login, order, profile), expires in 10 minutes, consumed atomically on first use.
- OTP at checkout is decided by the server only: `OTP_ORDER_OVER` (EGP, 0 = off) and `OTP_ON_FLAGS=1`. If WhatsApp/email is not configured the order is kept and flagged for staff review instead of failing.
- Sessions: customer token 30 days, carries `token_version`; every protected request compares it, so `POST /api/auth/logout` really revokes all devices. Staff tokens are a separate scheme and untouched.
- Bearer in localStorage vs httpOnly cookie: a cookie hides the token from XSS but needs CSRF protection and Origin checks on every write, and the API is cross-origin from the Pages demo. Kept Bearer (CSP and no inline scripts reduce XSS risk) with the shortest practical lifetime plus real revocation. Moving to a SameSite=Lax cookie is possible when web and API share one site.
- `?next=` accepts only same-site paths from a fixed list (`frontend/src/app/lib/next.ts`).

## Changes
| Change | Why |
|---|---|
| token_version + /api/auth/logout | real revocation (OWASP ASVS V3) |
| Customer token 90 to 30 days | smaller theft window |
| /api/auth/phone-login | phone-first login using a verified code |
| Proof bound to phone+purpose, single use | NIST 800-63B: verifier output must not be replayable |
| OTP_ORDER_OVER / OTP_ON_FLAGS | verify only risky orders, keep COD friction low |
| Sign-in: phone, Google, other ways | fastest path for mobile users |
| Digits via ph0, auto-submit, 60s resend, change-number | Arabic keyboards, fewer taps |
| 16px fields, 44px targets, full-width buttons | no iOS zoom, WCAG 2.2 target size |
| 2-step profile form, one skip, welcome screen | progressive profiling |
| ?next whitelist | no open redirect |

## Not done yet
Checkout screen for the order OTP (server enforces it, UI prompt not built), post-order "save my data" button with consent, cookie migration, WCAG/Core Web Vitals audit.

## Tests
Backend: `test/session.test.ts`, `test/riskotp.test.ts`. Playwright (mobile + desktop): `e2e/tests/login.spec.ts`.
