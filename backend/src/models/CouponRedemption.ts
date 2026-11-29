import { Schema, model, type HydratedDocument, type InferSchemaType, type Types } from 'mongoose';

/** One row per coupon application on an order; a canceled order's row is marked canceled, freeing the code. */
const couponRedemptionSchema = new Schema(
  {
    code: { type: String, required: true, uppercase: true, trim: true, index: true },
    order: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    orderNumber: { type: String, required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    phone: { type: String, default: '', index: true },
    addrHash: { type: String, default: '' },
    discount: { type: Number, required: true },
    status: { type: String, enum: ['applied', 'canceled'], default: 'applied', index: true },
  },
  { timestamps: true },
);

export type CouponRedemptionDoc = HydratedDocument<InferSchemaType<typeof couponRedemptionSchema>> & { _id: Types.ObjectId };
export const CouponRedemption = model('CouponRedemption', couponRedemptionSchema);
