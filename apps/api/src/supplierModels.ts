// Supplier domain models for the dropshipping platform.
//
// A supplier is a business that holds the stock and ships it; the store never
// buys inventory up front. The link between a product and a supplier lives in
// SupplierProduct, which is where the purchase cost, the supplier's own SKU and
// the availability the supplier reports are kept. None of that is ever exposed
// to a customer: the storefront only reads Product.
import mongoose, { Schema } from 'mongoose';

const numId = { type: Number, unique: true, index: true } as const;

/** active: taking orders. paused: keep data, assign nothing. blocked: never assign. */
export const SUPPLIER_STATUSES = ['active', 'paused', 'blocked'] as const;

/** How the supplier hands a parcel to the courier. */
export const FULFILLMENT_METHODS = ['own_courier', 'shipping_company', 'store_pickup'] as const;

/** When the supplier gets paid. */
export const PAYMENT_TERMS = ['per_delivered_order', 'daily', 'weekly', 'monthly'] as const;

export const Supplier = mongoose.model('Supplier', new Schema({
  id: numId,
  name: { type: String, required: true },
  /** Staff username that signs in to the supplier portal for this supplier. */
  staff_user: { type: String, index: true },
  contact_name: String,
  phone: String,
  whatsapp: String,
  email: String,
  address: String,
  governorate: String,
  status: { type: String, default: 'active' },
  fulfillment_method: { type: String, default: 'shipping_company' },
  payment_terms: { type: String, default: 'per_delivered_order' },
  /** Governorates this supplier delivers to. Empty means everywhere. */
  coverage: { type: [String], default: [] },
  avg_prep_hours: { type: Number, default: 24 },
  /** Free text: what the supplier does with a damaged or wrong item. */
  return_policy: String,
  /** 0-100, kept up to date from delivered vs failed fulfillments. */
  reliability: { type: Number, default: 100 },
  notes: String,
  created_at: String,
  updated_at: String,
}, { collection: 'suppliers', strict: false }));

/** What the supplier says about one product right now. */
export const SUPPLIER_AVAILABILITY = [
  'available', 'low_stock', 'out_of_stock', 'confirmation_required', 'discontinued',
] as const;

export const SupplierProduct = mongoose.model('SupplierProduct', new Schema({
  id: numId,
  supplier_id: { type: Number, index: true },
  product_id: { type: Number, index: true },
  /** null on a product with no variants. */
  variant_id: { type: Number, default: null },
  supplier_sku: String,
  /** What the supplier charges us, in EGP. Never sent to a customer. */
  cost_price: { type: Number, default: 0 },
  availability: { type: String, default: 'confirmation_required' },
  min_qty: { type: Number, default: 1 },
  prep_hours: { type: Number, default: null },
  /** ok | damaged | discontinued_line: the supplier's own quality note. */
  quality_status: { type: String, default: 'ok' },
  /** Only one row per product (or variant) is primary; the rest are backups. */
  is_primary: { type: Number, default: 0 },
  last_price_at: String,
  last_stock_check_at: String,
  notes: String,
  created_at: String,
  updated_at: String,
}, { collection: 'supplier_products', strict: false }));

/**
 * One fulfillment request: the work sent to one supplier for the lines of one
 * order that belong to it. An order split across two suppliers has two of these.
 */
export const FulfillmentRequest = mongoose.model('FulfillmentRequest', new Schema({
  id: numId,
  order_id: { type: Number, index: true },
  supplier_id: { type: Number, index: true },
  status: { type: String, default: 'pending' },
  /** [{ order_item_id, product_id, variant_id, qty, cost_price }] */
  lines: { type: [Schema.Types.Mixed], default: [] },
  /** Expected supplier cost for these lines, locked when the request is created. */
  expected_cost: { type: Number, default: 0 },
  /** What the supplier charges for shipping these lines, if it charges at all. */
  supplier_shipping_cost: { type: Number, default: 0 },
  assigned_by: String,
  assigned_at: String,
  accepted_at: String,
  rejected_at: String,
  rejection_reason: String,
  preparing_at: String,
  ready_at: String,
  shipped_at: String,
  delivered_at: String,
  cancelled_at: String,
  /** The courier's number once the parcel moves. */
  tracking_number: String,
  courier: String,
  created_at: String,
  updated_at: String,
}, { collection: 'fulfillment_requests', strict: false }));

/** A supplier's own bill to us, and what we paid against it. */
export const SupplierInvoice = mongoose.model('SupplierInvoice', new Schema({
  id: numId,
  supplier_id: { type: Number, index: true },
  number: String,
  period_start: String,
  period_end: String,
  amount: Number,
  paid_amount: { type: Number, default: 0 },
  status: { type: String, default: 'open' },
  note: String,
  created_by: String,
  created_at: String,
  paid_at: String,
}, { collection: 'supplier_invoices', strict: false }));

/**
 * One return case: a parcel coming back, its reason, who carries the cost, and
 * what was refunded. Kept apart from the order so the order's own history stays
 * truthful and the supplier has a clear place to be held liable.
 */
export const ReturnRequest = mongoose.model('ReturnRequest', new Schema({
  id: numId,
  order_id: { type: Number, index: true },
  supplier_id: { type: Number, default: null, index: true },
  fulfillment_request_id: { type: Number, default: null },
  state: { type: String, default: 'requested' },
  reason: String,
  condition: String,
  amount: { type: Number, default: 0 },
  refunded_amount: { type: Number, default: 0 },
  /** supplier | store | customer | courier */
  liable: { type: String, default: null },
  lines: { type: [Schema.Types.Mixed], default: [] },
  note: String,
  requested_by: String,
  requested_at: String,
  authorized_at: String,
  received_at: String,
  inspected_at: String,
  refunded_at: String,
  replaced_at: String,
  rejected_at: String,
  closed_at: String,
  created_at: String,
  updated_at: String,
}, { collection: 'return_requests', strict: false }));
