# Quality gates (run on the local/demo build, never on the live site)

Run `scripts/quality-gates.sh` with the demo API up on :4000 (Java 17 and a ZAP install for the security scan; set ZAP_HOME).

- **axe-core** (`e2e/tests/a11y.spec.ts`): WCAG 2.2 AA rules on 6 pages, mobile and desktop. Serious/critical findings fail the run. Result: pass after fixing the closed menu drawer (now `inert`).
- **Lighthouse 13**: desktop and mobile, home and shop. Result before this change: desktop performance 77-86, mobile 51-70; accessibility 98-100, best practices 100, SEO 100. Open: mobile LCP/TBT are driven by the JS bundle size (about 330 KB br); footer heading order (live markup); layout shift of the footer on /shop while products load.
- **OWASP ZAP 2.16 quick scan** (spider + active scan on the demo): no high findings, no injection findings. Medium: CSP allows inline scripts/styles (needed by the live markup's inline theme/config scripts) and wide image sources. Fixed: `form-action` added. Low: the admin-only SheetJS script is loaded from a CDN without SRI.
- API responses and static assets are now compressed (br/gzip) via @fastify/compress.

## Update 1 Dec: fixes and full matrix
See `docs/TEST-MATRIX.md` for every test category, what was run, and the result.
