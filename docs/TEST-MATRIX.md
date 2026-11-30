# Test coverage matrix (rebuild, local/demo build only)

| Category | Status | How / result |
|---|---|---|
| Unit | done | backend vitest: auth tokens, phone proof, stock, order view, safeNext (97 tests) |
| Integration + API (functional, contract, schema, errors) | done | `contract.test.ts`, `matrix.test.ts`, `admin.test.ts` against an in-memory Mongo |
| E2E / smoke / regression | done | Playwright, mobile + desktop, 58 passed, 2 skipped |
| Sanity / negative / boundary / equivalence | done | `matrix.test.ts`: qty 0/1/20/21/1.5, phone formats (Arabic, Persian, +20, short, long), empty and typed-wrong fields. Found and fixed: object-typed name stored as text; non-numeric product id gave 503 |
| Component tests | partial | pure helpers unit-tested; Angular components covered through Playwright, no separate component runner |
| Visual regression | done | Playwright screenshots (home, login), mobile + desktop baselines in `e2e/tests/ux.spec.ts-snapshots` |
| Responsive / layout | done | no sideways scroll at 320/375/768/1280 on 4 pages |
| Cross-browser | partial | Chromium with iPhone and desktop profiles. Firefox/WebKit cannot run on this machine (missing system libraries); run them in CI |
| Cross-device | partial | emulated iPhone 13 and desktop only |
| Navigation / forms / RTL / keyboard / focus | done | `ux.spec.ts`, `login.spec.ts` |
| Screen reader | partial | axe checks names/roles/labels; no real screen reader run |
| WCAG 2.2 AA / colour contrast | done | axe 12/12 pass, Lighthouse accessibility 100 |
| Performance: load/stress/spike/soak | done | autocannon on the home page: 10 conn 6.5k req/s p99 19 ms; 200 conn p99 68 ms; 500 conn p99 180 ms; spike 400 conn then back to 5 conn recovers to 5.6k req/s; 30 s soak 7.5k req/s, no errors or timeouts. Catalogue reads are rate limited by design (429, never an error) |
| Scalability / volume | partial | single process only; no multi-instance or large data-set run |
| Core Web Vitals / page load | done | Lighthouse mobile perf 74-76, desktop 90-99; CLS 0 on mobile, LCP 3.9-4.7 s mobile (throttled), 0.8-1.0 s desktop |
| Network throttling | done | Lighthouse mobile profile (slow 4G, 4x CPU) |
| Memory leaks | partial | RSS 230 to 243 MB across about 4 min of heavy load; no long soak |
| Security: auth, session, JWT-style tokens, brute force, rate limits | done | `security.test.ts`, `session.test.ts`, `riskotp.test.ts`: signature, expiry, revocation, OTP tries and cooldown |
| Authorization / IDOR | done | guests cannot read orders by code or phone; customers see only their own; customer tokens rejected by admin routes |
| Injection / input validation | done | NoSQL operators, oversize, malformed JSON, ZAP active scan: none found |
| XSS | partial | CSP without inline scripts, ZAP, upload checks; admin.js scanned by heuristic only |
| CSRF | not applicable | tokens are Bearer headers, not cookies; cross-origin writes refused |
| Security headers / CORS | done | CSP, nosniff, frame, referrer, permissions tested |
| Dependency scanning | done | `npm audit --omit=dev`: 0 vulnerabilities (backend, frontend, e2e) |
| Secrets detection | done | pattern scan of full git history: no keys. The old QA key value remains in history |
| OWASP Top 10 | partial | covered by the above plus ZAP; no formal ASVS audit |
| Database: CRUD, integrity, schema, indexes, migration | done | migration test, integrity and unique-code checks |
| Transactions / concurrency | partial | per-phone order lock and post-create stock re-check tested; no multi-document transaction (single node) |
| Backup / restore | done | dump, wipe, restore round-trip test |
| Query performance | partial | indexes verified; no slow-query profiling |
| Offline / network failure / retry / recovery | done | offline reload, API 503 page, recovery |
| Session persistence | done | cart reload test, draft restore, token revocation |
| Concurrent users | done | duplicate submit, per-phone lock, load tests |
| Ecommerce: catalog, cart, checkout, guest, order creation, duplicates, COD, shipping, price, coupons, cancel, status, address/phone | done | contract, cancel, matrix, stockrace tests |
| Inventory deduction / stock race | partial | stock_v2 OFF by live design (deduct at delivery); holds re-checked after create |
| Order notifications | partial | Telegram notifier called; no live send in tests |
| Admin dashboard | partial | admin API tests; UI only loads in smoke |
| Order OTP prompt in cart (UI) | partial | built and compiled; server side fully tested; no Playwright flow through the cart |
