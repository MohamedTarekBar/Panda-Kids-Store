import { Schema, model, type HydratedDocument, type InferSchemaType, type Types } from 'mongoose';

export const COUPON_AUDIENCES = ['all', 'new', 'returning'] as const;
export type CouponAudience = (typeof COUPON_AUDIENCES)[number];

const couponSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    kind: { type: String, enum: ['percent', 'fixed'], required: true },
    value: { type: Number, required: true, min: 0 },
    /** Cap on the discount amount (EGP). */
    maxDiscount: { type: Number, default: null, min: 0 },
    /** Minimum subtotal (before discount) required to use the code. */
    minOrder: { type: Number, default: 0, min: 0 },
    /** 'new' = first order only, 'returning' = has ordered before. */
    audience: { type: String, enum: COUPON_AUDIENCES, default: 'all' },
    /** Max uses per customer (same account, phone or address fingerprint). 0 = unlimited. */
    perCustomer: { type: Number, default: 1, min: 0 },
    /** Max uses across all customers. null = unlimited. */
    maxUses: { type: Number, default: null, min: 0 },
    /** Cairo calendar date; the code stays valid through that day. */
    expiresAt: { type: Date, default: null },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export type CouponDoc = HydratedDocument<InferSchemaType<typeof couponSchema>> & { _id: Types.ObjectId };
export const Coupon = model('Coupon', couponSchema);
