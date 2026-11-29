import { Schema, model } from 'mongoose';

const counterSchema = new Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});

export const Counter = model('Counter', counterSchema);

/** Atomic sequence for human-friendly order numbers. */
export async function nextSeq(key: string): Promise<number> {
  const doc = await Counter.findByIdAndUpdate(
    key,
    { $inc: { seq: 1 } },
    { upsert: true, new: true },
  ).lean();
  return doc!.seq;
}

export async function nextOrderNumber(): Promise<string> {
  const seq = await nextSeq('order');
  const day = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  return `P-${day}-${String(seq).padStart(4, '0')}`;
}
