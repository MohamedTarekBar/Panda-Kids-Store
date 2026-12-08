# DATABASE_SCHEMA.md

Live database: Cloudflare D1, SQLite dialect, database `panda-kids-db`. Numeric ids are
`INTEGER PRIMARY KEY AUTOINCREMENT` and are part of the public contract (product ids in URLs,
`/api/img/<id>`). Timestamps are text, `datetime('now')` in UTC.

How this was established: table names come from the SQL executed by the live functions
(`FROM`, `INTO`, `UPDATE <table>` across `functions/`), and columns come from the actual statements, for
example the order insert
`orders (code,customer_name,phone,governorate,address,notes,subtotal,shipping_fee,discount,coupon,total,lat,lng,address_type,delivery_window,customer_id,address_id,payment_method,payment_status,device_id,flag)`.

Important caveat: there is no single schema file for the live database. The core tables were created
outside this source snapshot, and `schema.sql` in the tree is a stale starter that describes only
products, orders and order_items. Only the auxiliary tables are created lazily with
`CREATE TABLE IF NOT EXISTS` inside the functions. A real export of the D1 schema
(`wrangler d1 export`) is the first thing to capture before any migration, and it cannot be produced
from this environment because it needs the Cloudflare account.

## 38 tables in use

Catalogue: `products`, `product_variants`, `categories`, `images`, `banners`.
Commerce: `orders`, `order_items`, `order_events`, `order_cost_snapshots`, `cart_leads`, `coupons`,
`coupon_redemptions`, `reviews`, `cust_requests`.
People: `customers`, `customer_addresses`, `address_history`, `social_users`, `blocked_customers`, `staff`.
Inventory: `inventory_movements`.
Shipping: `shipping`, `delivery_zones`.
Money: `expenses`, `expense_categories`, `monthly_closes`, `sales_forecasts`, `vendor_settlements`.
Affiliates: `affiliates`, `aff_clicks`, `aff_orders`, `aff_payouts`.
Operations: `activity_log`, `rate_log`, `errors`, `tg_log`, `push_log`, `crm_tasks`, `otp_codes`,
`settings`, `events`.

## Key tables

`products`: id, code, slug, sku, name, category, subcategory, description, short_description, price,
old_price, cost_price, currency, sizes (JSON text), image_url, images (JSON text), tags (JSON text),
vendor, status, active, created_by, created_at, updated_at. Variant rows live in `product_variants`
(size, colour, sku, price, stock, image) so one product can carry several sellable variants.

`orders`: id, code (unique, `P-YYYYMMDD-XXXX`), customer_name, phone, governorate, address, notes,
subtotal, shipping_fee, discount, coupon, total, lat, lng, address_type, delivery_window, customer_id,
address_id, payment_method, payment_status, device_id, flag, status, created_at. Later migrations added
the tracking token, the stock-deduction marker, the return fields (`return_type`, `return_reason`,
`refund_amount`, `returned_at`, `restocked`), `tracking_number`, `vendor`, `shipping_pending` and the
payment reference fields.

`order_items`: id, order_id, product_id, variant_id, code, name, size, colour, qty, price, vendor. The
name and price are copied at order time on purpose: a later catalogue edit must not rewrite history.

`order_events`: id, order_id, kind, value, by, created_at. This is the audit trail the admin timeline
reads; every status change, note and cancellation writes one row.

`customers`: id, phone (the natural key), name, password_hash, token_version, created_at.
`customer_addresses`: id, customer_id, governorate, address, address_type, lat, lng, delivery_window,
is_default, use_count, last_used_at, landmark. `address_history` keeps every address a customer has used,
which is what the risk checks read.

`staff`: id, username, pass_hash, salt, role, active, must_change_password, display_name, totp_secret,
totp_enabled, totp_recovery, commission_pct. Roles in use: owner, orders, products, vendor.

`inventory_movements`: product_id, variant_id, delta, reason, by, created_at. Every stock change is a row,
which is how the inventory report reconciles.

`shipping`: governorate (primary key in practice), fee, active. `delivery_zones`: governorate, city,
fee, active, used for the finer-grained rates.

`coupons`: code, kind (percent or fixed), value, max_uses, per_customer, min_order, max_discount,
expires_at, audience, active. `coupon_redemptions`: code, order_code, customer_id, phone, discount,
status, created_at, which is what enforces per-customer limits.

`expenses`, `expense_categories`, `monthly_closes`, `sales_forecasts`, `order_cost_snapshots`: the
financial side that already exists. `order_cost_snapshots` stores the cost of an order at the moment it
was placed, which is the only honest way to compute a historical margin.

`vendor_suborders`: order_id, vendor, status (new, accepted, ready, picked_up, oos_flagged),
timestamps. `vendor_settlements`: vendor, amount, note, by, created_at. This is the whole current
"supplier" model: a label, a sub-order and a settlement row.

## Mapping the brief's model list onto what exists

| Brief | Live today | Verdict |
| --- | --- | --- |
| users, roles, permissions | `staff` with a role column, area checks in code | partial: no roles or permissions tables |
| customers, addresses | `customers`, `customer_addresses`, `address_history` | exists |
| products, categories, product_variants | `products`, `categories`, `product_variants` | exists |
| inventory, inventory_movements | `inventory_movements` plus `stock` on products and variants | exists, no per-supplier stock |
| carts | `cart_leads` (a lead, not a server cart) | partial: the cart lives in the browser |
| orders, order_items | `orders`, `order_items` | exists |
| payments, payment_transactions | payment columns on `orders` | partial: no transaction table, xpay only |
| coupons, promotions | `coupons`, `coupon_redemptions` | exists |
| shipping_zones, shipping_methods | `shipping`, `delivery_zones` | exists, no methods or carriers |
| shipments | `tracking_number` on the order | partial: no shipment record |
| returns, refunds | return columns on `orders` | partial: no return case |
| reviews | `reviews` | exists |
| settings, notifications | `settings`, `tg_log`, `push_log` | exists |
| audit_logs | `activity_log`, `order_events` | exists |
| suppliers, supplier_products, fulfillment_requests, supplier_invoices | none | missing |
| supplier settlements per order | `vendor_settlements` (free amount, no link to orders) | partial |

## Indexes observed and what is missing

Present: `order_items(order_id)`, `orders(status, created_at)`, unique `orders(code)`, and indexes the
functions create lazily on `order_events(order_id)`, `inventory_movements(product_id)` and the customer
tables. Missing and needed as soon as volume grows: `orders(phone)`, `orders(created_at)` alone,
`products(active, sort)`, `coupon_redemptions(code, phone)`, `cust_requests(status)`,
`fulfillment`-style tables do not exist yet.

## Rules any change must respect

1. Order rows keep the price and name they were placed with; nothing recalculates history.
2. Stock moves only through `inventory_movements` plus an atomic conditional update, never a blind write.
3. The phone number is the customer key; a new table that needs a customer keys on it or on
   `customers.id`, not on email.
4. Numeric ids stay stable: they are in URLs, image paths and printed order codes.
5. Any new table gets an index for the query it serves in the same change, and a lazy
   `CREATE TABLE IF NOT EXISTS` in the function that owns it, which is the pattern this codebase uses.
