import { Schema, model, type HydratedDocument, type InferSchemaType, type Types } from 'mongoose';
import { PAYMENT_METHODS } from './Order.js';

const productSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    sku: { type: String, default: '', trim: true, index: true },
    description: { type: String, default: '' },
    price: { type: Number, required: true, min: 0 },
    /** Compare-at price shown crossed out; null = no discount badge. */
    oldPrice: { type: Number, default: null, min: 0 },
    images: { type: [String], default: [] },
    category: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
    stock: { type: Number, required: true, default: 0, min: 0 },
    source: { type: String, default: '' },
    active: { type: Boolean, default: true },
    /**
     * Optional restriction of which payment methods can be used for this product.
     * Null/empty = all methods allowed. A card-only product has ['card'].
     */
    allowedPaymentMethods: { type: [String], enum: PAYMENT_METHODS, default: [] },
  },
  { timestamps: true },
);

productSchema.index({ name: 'text', description: 'text' });

export function effectivePrice(p: { price: number }): number {
  return p.price;
}

export type ProductDoc = HydratedDocument<InferSchemaType<typeof productSchema>> & { _id: Types.ObjectId };
export const Product = model('Product', productSchema);
