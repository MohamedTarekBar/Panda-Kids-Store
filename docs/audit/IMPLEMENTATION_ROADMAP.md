# IMPLEMENTATION_ROADMAP.md

Stack decided: Cloudflare Workers (Pages Functions) plus D1. No MongoDB, no Docker, no Nginx, no paid
server. Cost at today's volume: 0 EGP per month. The only paid step that exists is Cloudflare Workers Paid
at 5 USD per month, which lifts the limits from 100k requests and 5M row reads a day to 10M requests and
25B row reads; it is only needed if the free read limit is hit again the way it was on 5 December.

Scope for this round, in the owner's order, with what the live system already does.

| # | Item | Live today | What is missing | Work on Workers + D1 |
| --- | --- | --- | --- | --- |
| 1 | Product variants: size, colour, stock per variant | **Done.** `product_variants(product_id, color, color_hex, size, sku, price_override, stock, image_url, active)`, variant picker on the product page, variant editing in the panel | nothing for the approved scope (barcode exists in the table and is out of scope) | 0 |
| 2 | Inventory that cannot oversell under concurrent orders | **Partial.** A hold reserves stock between order and confirmation (`_hold.js`), the order is re-checked after its rows are written, and every change is an `inventory_movements` row. But the decrement is `UPDATE product_variants SET stock = MAX(stock - ?, 0)`, which clamps at zero instead of refusing | the decrement does not test `stock >= qty`, so two simultaneous orders can both pass the read and one gets a clamped, wrong count | make the decrement conditional (`WHERE id=? AND stock >= ?`), check the affected row count, and wrap the multi-line order in a D1 `batch` so a partial order cannot commit. 1 to 2 days, with a concurrency test that fires two orders at the last unit |
| 3 | Orders with statuses and full status history | **Done.** `orders` + `order_events`, statuses new, confirmed, shipped, delivered, canceled and the returned family, timeline in the panel, order 360, printable invoice | none for the approved scope; the extra labels in the brief (pending confirmation, out for delivery, refunded) are a label change, not a model change | 0. Optional: add the three labels as statuses with the same event trail, half a day |
| 4 | Customers with order history | **Done.** `customers`, `customer_addresses`, `address_history`, customer 360 in the panel, `/api/auth/orders` for the account page | nothing | 0 |
| 5 | Coupons | **Done.** `coupons` + `coupon_redemptions`: percent or fixed, min order, max discount, expiry, usage and per-customer limits, audience, admin CRUD, server-side validation at checkout | nothing for the approved scope | 0 |
| 6 | Shipping zones and fees for Cairo and Giza | **Done.** `shipping` (Cairo 50, Giza 50, the other 21 governorates closed) and `delivery_zones` for finer rates, admin shipping page, server-side fee applied to every order | nothing | 0 |
| 7 | Reports: sales, best sellers, sales by governorate | **Partial.** Dashboard, stats, margins, expenses and CSV/XLSX exports exist, and the queries already group by product and by governorate in places, but there is no single report screen that answers "sales by governorate" and "best sellers" for a date range with an export | one report page and one endpoint that return both breakdowns for a period, with the existing export helper | 1 to 2 days: a `GET /api/admin/reports?from=&to=&by=governorate|product` that reads `orders` + `order_items` and reuses the existing CSV writer |
| 8 | Staff roles and permissions | **Partial.** `staff.role` with owner, orders, products and vendor, checked per area in the functions; 2FA is enforced; `activity_log` records actions | no roles table, no per-module or per-action permission, no login history, and the eight roles from the brief do not exist | add `roles`, `role_permissions` and `login_history` tables, a `can(user, module, action)` helper used by every admin handler, and a staff screen to assign them. 2 to 3 days. This is the largest piece and the one with the most value for a shop with staff |

Total for the four items that need work: about 5 to 8 working days, all inside the free tier.

## Order of work

1. **Inventory hardening (item 2).** It is the only item where the live system can produce a wrong number
   today. Conditional decrement, D1 batch per order, a concurrency test.
2. **Roles and permissions (item 8).** It protects everything else, including the new report.
3. **Reports (item 7).** Small, visible, and it uses data that already exists.
4. **Optional status labels (item 3).** Only if the owner wants them; no structural change.

## What stays out, and why

Online payment gateways (xpay stays in test mode until he activates it, and Paymob or Kashier need a
commercial account and per-transaction fees), multiple warehouses, supplier portal, barcodes, Docker,
separate API subdomain. None of them is needed to sell more than he sells today, and each adds surface
that has to be maintained.

## Risks that are real on this stack

- The free D1 read limit was hit on 5 December and took ordering down for the evening. Mitigations that
  cost nothing: cache catalogue reads at the edge for a short TTL, keep the static catalogue fallback, and
  watch the daily read count. If it becomes routine, Workers Paid at 5 USD per month is the fix.
- The admin panel has no build step and no framework; every screen is hand-written JavaScript. That is
  fine at this size and it is why changes there are cheap, but it means no component reuse, so new screens
  should copy an existing screen's structure instead of inventing one.
- Production runs a newer build than the source snapshot available in this workspace: `/api/admin/suppliers`,
  `/api/admin/purchase-orders` and `/api/admin/bosta` answer `401` live, which means the routes exist, yet
  they are absent from the snapshot. Before touching those areas, pull the deployed code.

## Definition of done for this round

The eight items above are either verified as already working or closed, every change is covered by a test
that fails before it and passes after, the storefront keeps loading and ordering throughout, and nothing
new is added to the monthly bill.
