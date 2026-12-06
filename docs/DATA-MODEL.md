# Data model

MongoDB through Mongoose. Collections keep the numeric `id` field the live API exposes (product ids
in URLs, order codes in the admin), fed by the `counters` collection; Mongo `_id` stays internal.

## Collections that already exist

Storefront and catalogue: `products`, `product_variants`, `categories`, `images`, `banners`,
`settings`, `shipping`, `delivery_zones`, `reviews`.

Customers and orders: `customers`, `customer_addresses`, `address_history`, `social_users`,
`orders`, `order_items`, `order_events`, `cart_leads`, `blocked_customers`, `cust_requests`,
`coupons`, `coupon_redemptions`, `otp_codes`.

Money: `expenses`, `expense_categories`, `cost_snapshots`, `monthly_close`, `sales_forecast`,
`vendor_settlements`, `vendor_suborders`.

People and access: `staff` (roles include `owner`, `admin`, `vendor`), `activity_log`, `rate_log`,
`tg_log`, `err_log`, `crm_tasks`, `push_subscriptions`.

Affiliates: `affiliates`, `aff_clicks`, `aff_orders`, `aff_payouts`.

Inventory: `inventory_movements`.

## Collections added for the dropshipping platform

New in `apps/api/src/supplierModels.ts`:

### `suppliers`
`id`, `name`, `contact_name`, `phone`, `whatsapp`, `email`, `address`, `governorate`,
`status` (`active` | `paused` | `blocked`), `fulfillment_method` (`own_courier` | `shipping_company` |
`store_pickup`), `payment_terms` (`per_delivered_order` | `daily` | `weekly` | `monthly`),
`coverage` (governorates, empty = everywhere), `avg_prep_hours`, `return_policy`,
`reliability` (0-100), `notes`, timestamps.

### `supplier_products`
One row per supplier and product (or variant): `supplier_id`, `product_id`, `variant_id`,
`supplier_sku`, `cost_price`, `availability` (`available` | `low_stock` | `out_of_stock` |
`confirmation_required` | `discontinued`), `min_qty`, `prep_hours`, `quality_status`,
`is_primary` (1 for the primary supplier, 0 for backups), `last_price_at`, `last_stock_check_at`.

This is the only place a purchase cost lives. Nothing on this collection is ever serialised to a
customer response.

### `fulfillment_requests`
The unit of supplier work: one request per supplier per order, so a split order has several.
`order_id`, `supplier_id`, `status` (see `STATE-MACHINES.md`), `lines` (order item ids, product,
variant, qty, cost locked at assignment), `expected_cost`, `supplier_shipping_cost`, `assigned_by`,
`assigned_at`, `accepted_at`, `rejected_at`, `rejection_reason`, `preparing_at`, `ready_at`,
`shipped_at`, `delivered_at`, `cancelled_at`, `tracking_number`, `courier`.

### `supplier_invoices`
`supplier_id`, `number`, `period_start`, `period_end`, `amount`, `paid_amount`, `status`, `note`,
`created_by`, `paid_at`.

## Relationships

```
products ──< supplier_products >── suppliers
   │                                   │
   └──< order_items >── orders ──< fulfillment_requests >── suppliers
                          │
                          ├──< order_events        (audit trail, every status change)
                          ├──< vendor_suborders    (legacy supplier view, kept working)
                          └──< vendor_settlements  (legacy payouts, kept working)
```

## Indexes that matter

`orders`: `code` (unique), `phone`, `status`, `created_at`.
`order_items`: `order_id`.
`order_events`: `order_id`, `created_at`.
`supplier_products`: `supplier_id`, `product_id`, compound `(product_id, is_primary)`.
`fulfillment_requests`: `order_id`, `supplier_id`, `status`.
`inventory_movements`: `product_id`, `created_at`.

## Migration path from the live store

The live store is Cloudflare D1 (SQLite). The rebuild already imports its shape: the seed script
(`apps/api/src/seed.ts` + `seed-data.json`) carries the real catalogue. Migration runs in stages,
each reversible, and the live site is only read from.

1. **Catalogue (already done).** 16 products with ids, codes, Arabic and English names, prices,
   images, stock, 1 category, 27 governorates with fees, 7 settings. Ids are reserved with
   `seedId` so URLs and `/api/img/<id>` keep working.
2. **Suppliers (script ready).** `npm run import:suppliers --workspace @panda/api` creates one
   `suppliers` row per current `Product.vendor` value (or one "main supplier" when the catalogue has
   none, which is the case today) and one `supplier_products` row per product. `cost_price` stays 0
   until the owner enters his real purchase costs, and availability starts at
   `confirmation_required`, which matches how the business runs today: the supplier confirms before
   shipping. The script is idempotent and has a `--dry` preview. Run against the real catalogue it
   created 1 supplier and 16 product links.
3. **Open orders.** Orders still in `new` / `confirmed` / `shipped` copy across with their items and
   events; their `status` is projected through `legacyStatus()` so the admin shows the same thing it
   shows today. Existing `vendor_suborders` become `fulfillment_requests` with the mapped status.
4. **Closed orders.** Delivered, returned and cancelled orders copy as history with
   `status = 'completed'` / `'returned'` / `'customer_cancelled'` and their events, so reports and
   customer history stay continuous. No financial recalculation is done on them.
5. **Customers and addresses** copy by phone, which is the natural key in both systems.
6. **Cutover.** Freeze the live store for writes, run the importer once more for the delta, point
   pandakids.store at the new platform, keep the old export for 30 days.

Until cutover the importer is read-only against the live export and writes only to the new database.
