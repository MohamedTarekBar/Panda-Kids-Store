import { Schema, model, type HydratedDocument, type InferSchemaType, type Types } from 'mongoose';

export const USER_ROLES = ['customer', 'support', 'admin', 'owner'] as const;
export type UserRole = (typeof USER_ROLES)[number];

const addressSchema = new Schema(
  {
    label: { type: String, enum: ['home', 'work', 'other'], default: 'home' },
    recipient: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    governorate: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true },
    notes: { type: String, default: '' },
    deliveryWindow: { type: String, default: '' },
    isDefault: { type: Boolean, default: false },
  },
  { _id: true },
);

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, unique: true, trim: true, index: true },
    email: { type: String, default: '', trim: true, lowercase: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: USER_ROLES, default: 'customer', index: true },
    addresses: { type: [addressSchema], default: [] },
    disabled: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export type AddressDoc = HydratedDocument<InferSchemaType<typeof addressSchema>> & { _id: Types.ObjectId };
export type UserDoc = HydratedDocument<InferSchemaType<typeof userSchema>> & { _id: Types.ObjectId };
export const User = model('User', userSchema);
