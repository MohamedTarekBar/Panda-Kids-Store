import { Schema, model, type HydratedDocument, type InferSchemaType, type Types } from 'mongoose';

/** Per-governorate shipping fee; an inactive zone rejects orders to it. */
const shippingZoneSchema = new Schema(
  {
    governorate: { type: String, required: true, unique: true, trim: true },
    fee: { type: Number, required: true, min: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export type ShippingZoneDoc = HydratedDocument<InferSchemaType<typeof shippingZoneSchema>> & { _id: Types.ObjectId };
export const ShippingZone = model('ShippingZone', shippingZoneSchema);
