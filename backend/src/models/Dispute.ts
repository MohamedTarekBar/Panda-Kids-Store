import { Schema, model, type HydratedDocument, type InferSchemaType, type Types } from 'mongoose';

export const DISPUTE_TYPES = ['return', 'refund', 'complaint'] as const;
export const DISPUTE_STATUSES = ['open', 'in_progress', 'resolved', 'rejected'] as const;

const noteSchema = new Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: String, default: '' },
    text: { type: String, required: true },
  },
  { _id: false },
);

const disputeSchema = new Schema(
  {
    order: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    type: { type: String, enum: DISPUTE_TYPES, required: true },
    reason: { type: String, required: true },
    status: { type: String, enum: DISPUTE_STATUSES, default: 'open', index: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    slaDueAt: { type: Date, default: null },
    notes: { type: [noteSchema], default: [] },
  },
  { timestamps: true },
);

export type DisputeDoc = HydratedDocument<InferSchemaType<typeof disputeSchema>> & { _id: Types.ObjectId };
export const Dispute = model('Dispute', disputeSchema);
