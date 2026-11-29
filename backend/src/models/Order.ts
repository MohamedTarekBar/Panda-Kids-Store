import { Schema, model, type HydratedDocument, type InferSchemaType, type Types } from 'mongoose';

export const PAYMENT_METHODS = ['cod', 'card', 'fawry', 'valu'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const ORDER_STATUSES = [
  'new',
  'confirmed',
  'shipped',
  'delivered',
  'canceled',
  'returned_shipment',
  'returned_customer',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const FINAL_STATUSES: OrderStatus[] = ['delivered', 'canceled', 'returned_shipment', 'returned_customer'];

/** 'cod' = cash on delivery, not yet collected. */
export const PAYMENT_STATUSES = ['cod', 'awaiting', 'pending_fawry', 'paid', 'failed', 'expired'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

const orderItemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true },
    image: { type: String, default: '' },
    price: { type: Number, required: true, min: 0 },
    qty: { type: Number, required: true, min: 1 },
  },
  { _id: false },
);

/** What the deduction actually took per product; restock restores exactly this. */
const stockLineSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    qty: { type: Number, required: true },
  },
  { _id: false },
);

const addressSnapshotSchema = new Schema(
  {
    recipient: String,
    phone: String,
    governorate: String,
    address: String,
    notes: String,
    addressType: { type: String, enum: ['home', 'work', null], default: null },
    deliveryWindow: { type: String, default: '' },
  },
  { _id: false },
);

const timelineSchema = new Schema(
  {
    status: { type: String, required: true },
    at: { type: Date, default: Date.now },
    by: { type: String, default: 'system' },
    note: { type: String, default: '' },
  },
  { _id: false },
);

const contactLogSchema = new Schema(
  {
    channel: { type: String, enum: ['call', 'whatsapp'], required: true },
    at: { type: Date, default: Date.now },
    by: { type: String, default: '' },
    note: { type: String, default: '' },
  },
  { _id: false },
);

const orderSchema = new Schema(
  {
    number: { type: String, required: true, unique: true, index: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    guest: {
      name: { type: String, default: '' },
      phone: { type: String, default: '', index: true },
    },
    items: { type: [orderItemSchema], required: true },
    subtotal: { type: Number, required: true, min: 0 },
    shippingFee: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    total: { type: Number, required: true, min: 0 },
    coupon: { type: Schema.Types.ObjectId, ref: 'Coupon', default: null },
    couponCode: { type: String, default: '' },
    address: { type: addressSnapshotSchema, required: true },
    payment: {
      type: {
      method: { type: String, enum: PAYMENT_METHODS, required: true },
      status: { type: String, enum: PAYMENT_STATUSES, default: 'cod', index: true },
      reference: { type: String, default: '' },
      providerRef: { type: String, default: '' },
      instructions: { type: String, default: '' },
      redirectUrl: { type: String, default: '' },
      },
      required: true,
    },
    /** Online-payment hold window: card ~30 min, Fawry ~25 h. */
    payExpiresAt: { type: Date, default: null },
    status: { type: String, enum: ORDER_STATUSES, default: 'new', index: true },
    /** Atomic claim: set the moment stock is deducted; repeated triggers no-op. */
    stockDeducted: { type: Boolean, default: false },
    stockLines: { type: [stockLineSchema], default: [] },
    /** Set when a deduction found less stock than the order needs (oversell). */
    stockIssue: { type: Boolean, default: false },
    timeline: { type: [timelineSchema], default: [] },
    contactLog: { type: [contactLogSchema], default: [] },
    placedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

export type OrderDoc = HydratedDocument<InferSchemaType<typeof orderSchema>> & { _id: Types.ObjectId };
export const Order = model('Order', orderSchema);
