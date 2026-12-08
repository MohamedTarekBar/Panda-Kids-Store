# Stock fix: an order can no longer oversell

**بالعربي، باختصار:** دلوقتي لو اتنين عملاء طلبوا آخر قطعة في نفس اللحظة، الاتنين بيتقبلوا والمنتج بيتباع مرتين. الإصلاح بيخلي التحقق من المخزون جزء من نفس أمر الحفظ في قاعدة البيانات، فطلب واحد بس بينجح والتاني بياخد رسالة "خلص من المخزون" زي المعتاد. وكل طلب جديد بيمسك القطعة من لحظة ما يتعمل، حتى لو الدفع عند الاستلام ولسه متأكدش، عشان ماينفعش نقول لعميلين إن فيه قطعة واحدة. مفيش جدول جديد ومفيش تغيير في شكل البيانات، وواجهة المتجر مش بتتغير.

## What was wrong

Three separate holes, each reproduced in a test before it was fixed.

1. **Order time.** `POST /api/orders` read the stock and the holds, then inserted the order in a
   later round trip. Two requests that arrive together both pass the read.
2. **Ship time.** `deductOrder` in `_stock.js` took `Math.min(stock, qty)` and wrote
   `stock = MAX(stock - take, 0)`. A shortage was clamped to zero, so the numbers stopped being
   true and the only trace was a review flag.
3. **The atomic check asked the wrong question.** The first version of this patch moved the check
   into the INSERT but asked `HOLD_SQL` from `_hold.js`. That rule is about what a confirmed order
   may deduct later, and for a COD order it only counts once the order is confirmed. A brand-new
   COD order is `status='new'` with nothing paid, which is exactly how production creates one, so it
   held nothing: two simultaneous COD orders both took the last unit, and the guard only started
   working after someone confirmed the first order by hand. The deploy agent found this and
   reproduced it; the numbers are below.

## What the patch does

- New file `functions/api/_stockfit.js`: builds the availability condition as SQL, one term per
  (product, variant) in the order. The rule is `RESERVE_SQL`, and it is deliberately not
  `HOLD_SQL`: a row that has not deducted its stock and is not cancelled, returned or expired
  reserves its units from the moment it is written, whatever its payment method and whatever status
  it was created in. Untracked stock (`stock IS NULL`) always fits, so products without a stock
  count keep selling. The card and Fawry payment windows still apply to unpaid online orders, and
  their two numbers are read from `_hold.js` when it exports them, so they cannot drift. COD has no
  window: the order itself is the promise.
- `functions/api/orders.js`: the order row and its items are written in **one `env.DB.batch()`**.
  The order INSERT is `INSERT ... SELECT ... WHERE <every line still fits>`, so the check is
  evaluated by SQLite at the instant of the write, inside the transaction. If the rows-affected is
  0, the request returns the same `400 {error:'out_of_stock', product, left}` the pre-check already
  returns. The pre-check itself stays, as the friendly fast path. The unique `idem_key` index and
  its duplicate-order fallback are untouched.
- `functions/api/_stock.js`: `deductOrder` now updates with
  `SET stock = stock - ? WHERE id=? AND stock IS NOT NULL AND stock >= ?` and only falls back to
  "take what is left" when that rows-affected is 0, flagging the order with the missing count.
  No clamping, so a shortage is visible and counted.
- `functions/api/_hold.js`: unchanged. The rule that decides what a confirmed order deducts is not
  touched, and its comment stays. It sits in this folder only so the test can import the real
  constants.

No schema change, no new table, no change to the storefront, no change to the `stock_v2` flag.

## Proof

The race suite, before and after, on the same harness:

```
$ cd cf/stock-race && node --test race.test.mjs
current: 2 of 2 orders accepted, 2 unit(s) held against stock of 1
fixed: 1 accepted, 1 refused (out_of_stock)
fixed, variant stock 2: 2 of 3 accepted
fixed, one line unavailable: refused, no partial order
fixed, 2 transactions queued together: 1 accepted, 1 refused
current, simultaneous: 2 accepted, 2 unit(s) promised from stock of 1
fixed, 40-minute-old unpaid card order: new order accepted
fixed, 5-minute-old unpaid card order: new order refused
loser message: {"product":"منتج","left":0}
# tests 11   # pass 11   # fail 0
```

The re-cut against the production `orders.js`, with its 25-column INSERT:

```
$ node --test cf/stock-race/recut.test.mjs
inserted: P-1 idem=idem-aaaaaaaaaaaaaaaa1 total=150.0 recipient=مستلم
race: 1 accepted, 1 refused
replay: rejected by the unique index, the endpoint looks up the first order
cod race: accepted 1 of 2, orders 1, item rows 1, stock 1 | P-1 status=new pay=cod/null deducted=0
# tests 4   # pass 4   # fail 0
```

The COD case is the last line of that run. It is the deploy agent's reproduction: stock 1, two COD
orders through the production column list, both submitted at once, neither writing a status, so both
rows are `new` and neither has paid. Against the previous version of this patch, with the deployed
`_hold.js` rule in place, the same test file gives:

```
cod race: accepted 2 of 2, orders 2, item rows 2, stock 1 | P-1 status=new pay=cod/null deducted=0 | P-2 status=new pay=cod/null deducted=0
not ok - two new COD orders for the last unit: one is accepted
```

Two orders and two item rows against a stock of 1. After the change it is one order, one item row,
and the second customer gets `out_of_stock`. The test now runs that scenario on every run, so the
hole cannot come back quietly, and the abandoned-card window test still passes, so an unpaid card
order still releases its unit.

## Applying it

From the root of the deployment repo (the one that holds `functions/`):

```
git apply -p1 /path/to/stock-fix.patch
```

or copy the three files over their counterparts (`_stockfit.js` is new).

**Base:** this patch is cut against the production `functions/api/orders.js` of 9 December, the one
with the 25-column INSERT (`recipient_name`, `alt_phone`, `delivery_note`, `idem_key`) and the
unique `idem_key` index. Their duplicate-key fallback is kept exactly: the unique index is still the
last line of defence, it now throws inside the batch and the same lookup returns the original order.
Nothing else in the file was restructured: the change is the INSERT plus the `order_items` loop, both
moved into one `env.DB.batch()`. The `_stock.js` hunk is against the 26 November copy; if production
has moved under it, send the current file and it gets re-cut the same way.

## One consequence worth knowing

A COD order now holds its units from the moment it is created until it is cancelled or shipped. That
is the point, but it means an abandoned COD order keeps its unit reserved: if the shop ever sees
orders left open for days, the fix is to cancel them, not to loosen the check. Online payments keep
their window, and the existing sweep marks an unpaid order's payment as expired, which releases it.

## After deploying: the live check the owner can run

1. In the panel, set one product's stock to 1 (a real product he does not mind selling).
2. Open the storefront in two tabs, put the same product in both carts, submit both orders within
   a second or two.
3. Expect: one order created, the other showing "خلص من المخزون".
4. Cancel the test order and set the stock back.

If both orders come through, the deployment is still running the old `orders.js`.

## Rollback

Revert the commit and redeploy, or `git apply -R stock-fix.patch`. No data migration is involved.
