import { Schema, model, type HydratedDocument, type InferSchemaType, type Types } from 'mongoose';

const reviewSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    guestName: { type: String, default: '' },
    rating: { type: Number, required: true, min: 1, max: 5 },
    text: { type: String, default: '' },
    approved: { type: Boolean, default: false, index: true },
  },
  { timestamps: true },
);

export type ReviewDoc = HydratedDocument<InferSchemaType<typeof reviewSchema>> & { _id: Types.ObjectId };
export const Review = model('Review', reviewSchema);
