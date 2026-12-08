# Roles and permissions

**بالعربي، باختصار:** بقى في اللوحة تاب «الصلاحيات» للمالك بس. فيه الأدوار (المالك، طلبات، منتجات، تاجر) وكل دور ليه مربعات اختيار: يشوف الطلبات؟ يعدّلها؟ يغيّر الأسعار؟ يحذف عميل؟ يصدّر؟ وكمان تقدر تعمل دور جديد زي «الشحن» تدي له عرض الطلبات وتغيير الحالة وبس. وفي جدول الموظفين تحدد كل واحد على أي دور، وتشوف آخر دخول له.

الأهم: **الصلاحيات بتتسجل الأول ومش بتمنع حد.** يوم ما تنزّل الشغل ده، كل الموظفين بيكملوا شغلهم زي ما هما. اللي بيتغير إن اللوحة بقت تسجّل في «سجل النشاط» كل محاولة كان المفروض تتوقف (`perm_would_block`). تراجعها، وبعدين تفعّل المنع بزرار واحد، وترجّعه في أي وقت.

## The rule that keeps this safe

1. **The owner always passes.** Nothing can lock the owner out.
2. **A role with saved permissions is judged only by them.** That is what makes "shipping: see orders, change status, nothing else" real.
3. **A role with nothing saved keeps today's behaviour.** Every check falls back to the old area test (`orders` / `products` / `settings`), so a missing row, a fresh deploy, a half-finished setup or an old install all behave exactly as the panel does now. It never falls back to "no".
4. **Enforcement starts off.** `settings.perm_enforce = '0'` on the first deploy. The guard then records what it would have blocked and lets the request through.

The four built-in roles are seeded with permissions that reproduce today's access exactly (that is what the test below checks), so switching enforcement on changes nothing for anyone doing their normal job.

## Files

| File | What it is |
| --- | --- |
| `functions/api/_perms.js` (new) | Permission registry (9 modules, 29 permissions), the roles/permissions/login-history tables, seeding, `can2()`, and the route → permission map. |
| `functions/api/_permguard.js` (new) | The gate itself: one cached auth lookup, then allow / record / refuse. |
| `functions/api/admin/roles.js` (new) | `GET/POST/PATCH/DELETE /api/admin/roles`. |
| `functions/api/admin/_middleware.js` | One line: `export const onRequest = [permGuard, noStore];`, with the deployed no-store wrapper kept as a named function. |
| `functions/api/admin/staff.js` | Any role that exists (built-in or created), and a role change for a person. |
| `functions/api/admin/login.js` | Writes `login_history` on success and on failure. |
| `functions/api/_util.js` | Unchanged copy, included only so the test can import the real `_perms.js`. |

Backend only: no `public/assets/js/roles.js`, no admin page. The screen is being rebuilt in React, so nothing here is HTML. `admin.js` is not touched.

The three changed files are cut against the copies on production today (9 December), not against the older snapshot: `_middleware.js` is now the no-store wrapper and no longer imports `_audit.js`; `staff.js` selects `totp_enabled` and has the owner `reset_2fa` path; `login.js` returns `enroll_required` with a ticket when a row has no 2FA yet. Only the lines listed above are added, and `roles.patch` applies to those exact files (dry-run and byte-identical result checked).

## The endpoint

```
GET    /api/admin/roles            modules, roles with their permissions, staff with last login, the switch
POST   /api/admin/roles            {key, name_ar, from?}   create a role, copying another role's permissions
PATCH  /api/admin/roles            {key, perms:[...]}      save a role
                                   {enforce: 0|1}          record only / block
DELETE /api/admin/roles?key=       delete a custom role nobody holds
PATCH  /api/admin/staff            {username, role}        move a person to another role
```

Guards on the API itself: the owner role cannot be edited or deleted, a built-in role cannot be deleted, a role in use cannot be deleted, an unknown permission string is rejected rather than ignored, and the last owner cannot be demoted or deactivated (the existing rule, kept).

## What the guard covers

`permGuard` runs first on `/api/admin/*`, ahead of the no-store middleware, so a refused request costs one cached auth lookup and nothing else. The map covers orders, leads, requests, tasks, customers, products, inventory, coupons, banners, shipping, zones, reports, exports, staff, roles, settings, backup and activity. Login, password, TOTP, theme and push stay open.

Routes with no rule are untouched. Per-record rules that live inside an endpoint (a vendor only seeing their own products, for example) are untouched too: this adds a gate in front, it does not rewrite the checks behind it.

## Proof

```
$ node --test cf/roles/test/perms.test.mjs
#   routes: 10 mapped checks, login and unknown routes left open
#   owner: 29 permissions, all allowed
#   builtins: orders/products/vendor all match their current access
#   unconfigured role: falls back to the old area check, never a blanket denial
#   shipping role: sees orders and reports, cannot delete or touch prices
#   empty configured role: no access, and that was the owner's explicit choice
#   enforcement: records only by default, blocks only after the switch
#   registry: 9 modules, 29 permissions, all builtin defaults valid
# tests 8   # pass 8   # fail 0
```

## Deploying, in order

1. Copy `_perms.js`, `_permguard.js`, `admin/roles.js`.
2. Replace `admin/_middleware.js`, `admin/staff.js`, `admin/login.js` with the versions in `functions/api/admin/`.
3. Deploy. Enforcement is off: the panel keeps working exactly as it does now, and every attempt that would have been refused lands in سجل النشاط as `perm_would_block`.
4. Read that log. When it looks right, `PATCH /api/admin/roles` with the body `enforce: 1` starts blocking.

Known limits, stated plainly:

- Permission changes reach a running isolate within 60 s (the cache). A person who is refused mid-session may need a refresh.
- A sign-in that gets the `enroll_required` ticket (a row with no 2FA yet) returns before the success line is written, so that one attempt is not in `login_history`. One line fixes it if you want it.
- `login_history` starts empty; "آخر دخول" fills in from the first sign-in after the deploy.
- Times in that column are UTC, like the activity export.

## Rollback

Put the production `admin/_middleware.js` back and redeploy: the no-store wrapper as `export async function onRequest(context)`, with no `permGuard` import. Or delete `permGuard` from the array in the deployed file. The guard is gone and the rest is inert: the new tables are additive and nothing reads them.
