# Reports API: sales, best sellers, sales by governorate

**بالعربي، باختصار:** الـ API بتاع التقارير شغّال على السيرفر: `GET /api/admin/reports` بيرجّع المبيعات وعدد الطلبات ومتوسط الطلب والقطع المبيعة والملغي والمرتجع، والمبيعات يومًا بيوم، والأكثر مبيعًا، والمبيعات حسب المحافظة، وطرق الدفع، وحالات الطلبات، وأفضل العملاء، وهامش الربح للمالك. الفترة تختارها بـ `from` و `to`، وكل جدول ليه تصدير CSV بالعربي يفتح في Excel. مفيش أي تعديل على الطلبات أو المخزون من هنا، وكل الحساب من نفس البيانات الموجودة. الشاشة نفسها هتتعمل جوه لوحة React الجديدة، فالتسليم ده باك إند بس: مفيش HTML.

## What it adds

| File | What it is |
| --- | --- |
| `functions/api/_reportsql.js` (new) | The SQL and the shaping, kept apart from the endpoint so the test can run the exact statements. |
| `functions/api/admin/reports.js` (new) | `GET /api/admin/reports`, one D1 batch, cached 60 s per isolate. |

Backend only: no admin page, no `public/assets/js/reports.js`. No file in the existing panel is touched, and `admin.js` is not modified at all.

## The endpoint

```
GET /api/admin/reports?from=2026-11-10&to=2026-12-09
GET /api/admin/reports?from=...&to=...&format=csv&table=days|best|gov|status|payment|customers
```

- Auth: the same staff token as the rest of `/api/admin/*`; owner and orders roles. Vendors get 401.
- `from`/`to` are `YYYY-MM-DD`, default the last 30 days. Reversed dates are swapped, junk falls back to the default, and the range is capped at 400 days.
- Days are Cairo days: `created_at` is UTC, and the day boundary is the same fixed `+2h` shift `dashboard.js` already uses, so the two never disagree by a day. An order at 23:30 UTC on the 1st counts on the 2nd.
- One `env.DB.batch()` of 8 statements: totals, per-day, best sellers, governorates, statuses, payment methods, top customers, margin. 60 s per-isolate cache, because this is the heaviest read in the panel and D1's free tier counts every row.
- Money answers: `revenue` excludes cancelled/returned orders; `orders` counts the valid ones; `canceled` and `returned` are separate so the two add up to the real number of orders in the range.
- Owner only: `margin` (sale price minus recorded cost price) and the top-customers table. Orders staff see the rest.
- Test products (ZZTEST, تجربة) are excluded from best sellers, the same rule the dashboard uses.
- CSV: UTF-8 with BOM so Excel opens Arabic correctly, with the same formula-injection guard `admin/exports.js` uses.

## Proof

```
$ node --test cf/reports/test/reports.test.mjs
harness: batch returned 4 seeded orders
totals: 3 orders, 1800 revenue, aov 600, 5 items, 1 canceled
days: 2026-12-01=1/500 2026-12-02=1/300 2026-12-03=1/1000
best: قطعة أ x3, قطعة ب x1
gov: القاهرة=1500 الجيزة=300
payment: xpay=1000 cod=800
margin: 940, lines without cost: 1
customers: نور=1000 منى=500 سارة=300
# tests 9   # pass 9   # fail 0
```

The seed has one order at 23:30 UTC that must land on the next Cairo day, one cancelled order that must stay out of the money, and one ZZTEST line that must stay out of best sellers.

The first line is the harness checking itself. A test that reads nothing would otherwise report zeroes and pass, which is worse than no test. `d1.mjs` now refuses a batch with no statements, or a statement with no result object; `run()` refuses a batch that comes back the wrong length or without a rows array; and that first test fails outright if the seeded orders do not come back through `batch`. The stock tests use the same harness, so they get the same guard.

## Deploying

1. Copy the two new files to their paths under the Pages project.
2. Deploy the same way the site is deployed today. No schema change, no migration, nothing else changes.

Already on production and answering 401 without a token, checked 9 December. Before it went up, `GET https://www.pandakids.store/api/admin/reports` returned 404 not_found while `/api/admin/dashboard` returned 401, so the path was free.

## Rollback

Delete the two files and redeploy. No data is written by any of it.
