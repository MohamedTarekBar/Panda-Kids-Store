#!/usr/bin/env bash
# Local quality gates against the DEMO build (never the live site). Needs the API up on :4000 (see README) and Java 17 for ZAP.
set -euo pipefail
BASE=${BASE_URL:-http://localhost:4000}
cd "$(dirname "$0")/../e2e"
echo "== axe-core (WCAG 2.2 AA), mobile + desktop"; npx playwright test tests/a11y.spec.ts
echo "== Lighthouse"
for p in / /shop; do npx lighthouse "$BASE$p" --chrome-flags="--headless=new --no-sandbox" --output=json --output-path="/tmp/lh$(echo $p | tr / _).json" --quiet --only-categories=performance,accessibility,best-practices,seo; done
echo "== OWASP ZAP quick scan (spider + active, local only)"
"${ZAP_HOME:?set ZAP_HOME to the ZAP install dir}/zap.sh" -cmd -silent -port 8099 -quickurl "$BASE" -quickout /tmp/zap-report.json
python3 - <<'PY'
import json
for s in json.load(open('/tmp/zap-report.json'))['site']:
  for a in s['alerts']: print(a['riskdesc'], '|', a['name'], '| n =', a['count'])
PY
