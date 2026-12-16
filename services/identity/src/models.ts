import mongoose, { Schema, type Connection } from 'mongoose';
import type { KeyPair, Role } from '@bts/shared/server';

export interface User {
  _id: string; // email, lower case
  name: string;
  role: Role;
  passwordHash: string;
  disabled: boolean;
  failed: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const userSchema = new Schema<User>(
  {
    _id: String,
    name: { type: String, required: true },
    role: { type: String, enum: ['admin', 'editor'], required: true },
    passwordHash: { type: String, required: true },
    disabled: { type: Boolean, default: false },
    failed: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

/** Signing keys. The newest signs; every key here is published in the JWKS until it is removed. */
const keySchema = new Schema<KeyPair & { _id: string; createdAt?: Date }>(
  { _id: String, kid: String, privateJwk: Schema.Types.Mixed, publicJwk: Schema.Types.Mixed },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

export function models(conn: Connection = mongoose.connection) {
  return {
    User: conn.models.User ?? conn.model<User>('User', userSchema),
    Key: conn.models.Key ?? conn.model('Key', keySchema),
  };
}
export type Models = ReturnType<typeof models>;
