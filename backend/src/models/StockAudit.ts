import { Schema, model, type HydratedDocument, type InferSchemaType, type Types } from 'mongoose';

export type StockTrigger = 'paid_or_shipped' | 'shipped' | 'paid' | 'cancel' | 'return' | 'manual' | 'import' | `restock_${string}`;

/** One row per stock movement - the audit trail for every deduction/restock. */
const stockAuditSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    order: { type: Schema.Types.ObjectId, ref: 'Order', default: null, index: true },
    delta: { type: Number, required: true },
    before: { type: Number, required: true },
    after: { type: Number, required: true },
    trigger: { type: String, required: true },
    by: { type: String, default: 'system' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export type StockAuditDoc = HydratedDocument<InferSchemaType<typeof stockAuditSchema>> & { _id: Types.ObjectId };
export const StockAudit = model('StockAudit', stockAuditSchema);
