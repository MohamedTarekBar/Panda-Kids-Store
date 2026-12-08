# Stock fix: an order can no longer oversell

**بالعربي، باختصار:** دلوقتي لو اتنين عملاء طلبوا آخر قطعة في نفس اللحظة، الاتنين بيتقبلوا والمنتج بيتباع مرتين. الإصلاح بيخلي التحقق من المخزون جزء من نفس أمر الحفظ في قاعدة البيانات، فطلب واحد بس بينجح والتاني بياخد رسالة "خلص من المخزون" زي المعتاد. مفيش جدول جديد ومفيش تغيير في شكل البيانات، وواجهة المتجر مش بتتغير.

## What was wrong

Two separate holes, both reproduced in `cf/stock-race/race.test.mjs`:

1. **Order time.** `POST /api/orders` read the stock and the holds, then inserted the order in a
   later round trip. Two requests that arrive together both pass the read. With stock 1 the test
   gets **2 orders accepted, 2 units promised**.
2. **Ship time.** `deductOrder` in `_stock.js` took `Math.min(stock, qty)` and wrote
   `stock = MAX(stock - take, 0)`. A shortage was clamped to zero, so the numbers stopped being
   true and the only trace was a review flag.

## What the patch does

- New file `functions/api/_stockfit.js`: builds the availability condition as SQL, one term per
  (product, variant) in the order, using the existing `HOLD_SQL` from `_hold.js` (so the card
  30-minute window and the Fawry deadline behave exactly as they do today). Untracked stock
  (`stock IS NULL`) always fits, so products without a stock count keep selling.
- `functions/api/orders.js`: the order row and its items are written in **one `env.DB.batch()`**.
  The order INSERT is `INSERT ... SELECT ... WHERE <every line still fits>`, so the check is
  evaluated by SQLite at the instant of the write, inside the transaction. If the rows-affected is
  0, the request returns the same `400 {error:'out_of_stock', product, left}` the pre-check already
  returns. The pre-check itself stays, as the friendly fast path.
- `functions/api/_stock.js`: `deductOrder` now updates with
  `SET stock = stock - ? WHERE id=? AND stock IS NOT NULL AND stock >= ?` and only falls back to
  "take what is left" when that rows-affected is 0, flagging the order with the missing count.
  No clamping, so a shortage is visible and counted.
- `functions/api/_hold.js`: unchanged. It is included in this folder only so the test can import
  the real `HOLD_SQL`.

No schema change, no new table, no change to the storefront, no change to the `stock_v2` flag.

## Proof

```
$ cd cf/stock-race && node --test race.test.mjs
#   current: 2 of 2 orders accepted, 2 unit(s) held against stock of 1
#   current, simultaneous: 2 accepted, 2 unit(s) promised from stock of 1
#   fixed: 1 accepted, 1 refused (out_of_stock)
#   fixed, 2 transactions queued together: 1 accepted, 1 refused
#   fixed, variant stock 2: 2 of 3 accepted
#   fixed, one line unavailable: refused, no partial order
#   fixed, 40-minute-old unpaid card order: new order accepted
#   fixed, 5-minute-old unpaid card order: new order refused
#   loser message: {"product":"منتج","left":0}
# tests 11   # pass 11   # fail 0
```

The test imports `_stockfit.js` and `_hold.js` from this folder, so it exercises the same SQL the
endpoint will run, not a copy of it.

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
moved into one `env.DB.batch()`.

One deliberate difference from the current pre-check, which does not subtract holds: the atomic
check counts what the other open orders hold, using `HOLD_SQL` from `_hold.js`. Without that, two
simultaneous orders would each look at raw stock and both pass, which is the race being fixed.

## After deploying: the live check the owner can run

1. In the panel, set one product's stock to 1 (a real product he does not mind selling).
2. Open the storefront in two tabs, put the same product in both carts, submit both orders within
   a second or two.
3. Expect: one order created, the other showing "خلص من المخزون".
4. Cancel the test order and set the stock back.

If both orders come through, the deployment is still running the old `orders.js`.

## Rollback

Revert the commit and redeploy, or `git apply -R stock-fix.patch`. No data migration is involved.
