# Reports screen: sales, best sellers, sales by governorate

**بالعربي، باختصار:** تاب جديد في اللوحة اسمه «التقارير»: تختار الفترة (اليوم / ٧ أيام / ٣٠ يومًا / الشهر الحالي أو أي تاريخين)، وتشوف المبيعات وعدد الطلبات ومتوسط الطلب والقطع المبيعة والملغي والمرتجع، والمبيعات يومًا بيوم، والأكثر مبيعًا، والمبيعات حسب المحافظة، وطرق الدفع، وحالات الطلبات، وأفضل العملاء. كل جدول ليه زر CSV يفتح في Excel بالعربي. الحساب كله من نفس البيانات الموجودة، ومفيش أي تعديل على الطلبات أو المخزون من الشاشة دي.

## What it adds

| File | What it is |
| --- | --- |
| `functions/api/_reportsql.js` (new) | The SQL and the shaping, kept apart from the endpoint so the test can run the exact statements. |
| `functions/api/admin/reports.js` (new) | `GET /api/admin/reports`, one D1 batch, cached 60 s per isolate. |
| `public/assets/js/reports.js` (new) | The screen. It injects its own tab, section and menu entry. |
| `public/admin.html` | One line: `<script defer src="assets/js/reports.js?v=20261209r1"></script>` after `dash.js`. |

Nothing else in the panel is touched. `admin.js` is not modified at all.

## The endpoint

```
GET /api/admin/reports?from=2026-11-10&to=2026-12-09
GET /api/admin/reports?from=...&to=...&format=csv&table=days|best|gov|status|payment|customers
```

- Auth: the same staff token as the rest of `/api/admin/*`; owner and orders roles. Vendors get 401.
- `from`/`to` are `YYYY-MM-DD`, default the last 30 days. Reversed dates are swapped, junk falls back to the default, and the range is capped at 400 days.
- Days are Cairo days: `created_at` is UTC, and the day boundary is the same fixed `+2h` shift `dashboard.js` already uses, so the two screens never disagree by a day. An order at 23:30 UTC on the 1st counts on the 2nd.
- One `env.DB.batch()` of 8 statements: totals, per-day, best sellers, governorates, statuses, payment methods, top customers, margin. 60 s per-isolate cache, because this is the heaviest read in the panel and D1's free tier counts every row.
- Money answers: `revenue` excludes cancelled/returned orders; `orders` counts the valid ones; `canceled` and `returned` are separate so the two add up to the real number of orders in the range.
- Owner only: `margin` (sale price minus recorded cost price) and the top-customers table. Orders staff see the rest.
- Test products (`ZZTEST…`, `تجربة…`) are excluded from best sellers, the same rule the dashboard uses.
- CSV: UTF-8 with BOM so Excel opens Arabic correctly, with the same formula-injection guard `admin/exports.js` uses.

## Proof

```
$ node --test cf/reports/test/reports.test.mjs
#   totals: 3 orders, 1800 revenue, aov 600, 5 items, 1 canceled
#   days: 2026-12-01=1/500 2026-12-02=1/300 2026-12-03=1/1000
#   best: قطعة أ x3, قطعة ب x1
#   gov: القاهرة=1500 الجيزة=300
#   payment: xpay=1000 cod=800
#   margin: 940, lines without cost: 1
#   customers: نور=1000 منى=500 سارة=300
# tests 8   # pass 8   # fail 0
```

The seed has one order at 23:30 UTC that must land on the next Cairo day, one cancelled order that must stay out of the money, and one `ZZTEST` line that must stay out of best sellers.

The screen was rendered in a browser and checked at 1240 px and 420 px wide: the range bar wraps, the KPI grid holds three across on a phone, the chart and both tables stay readable, and every CSV button is reachable.

## Deploying

1. Copy the three new files to their paths under the Pages project.
2. Add the one script line to `admin.html` after `dash.js` (if `admin.html` has moved on, add it after whichever `dash.js` line is there).
3. Deploy the same way the site is deployed today. Nothing else changes; no schema change, no migration.

Verified against production before writing it: `GET https://www.pandakids.store/api/admin/reports` returns `404 {"error":"not_found"}` today, while `/api/admin/dashboard` returns `401` (route exists). So this path is new and does not collide with anything deployed.

## Rollback

Delete the three files and the script line, redeploy. No data is written by any of it.
