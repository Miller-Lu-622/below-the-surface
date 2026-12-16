import mongoose, { Schema, type Connection } from 'mongoose';
import type { Field, Situation, Topic } from '@bts/shared';

/**
 * Mongoose models. Shape validation lives in the shared zod schemas (one source of truth for the
 * API, the seed and the web build); Mongoose adds storage concerns: ids, indexes, timestamps.
 */

const pair = { title: { type: String, required: true }, description: String };
const body = new Schema(
  {
    title: { type: String, required: true },
    summary: String,
    bottomLine: String,
    standards: [{ _id: false, mark: String, meaning: String, verify: String }],
    hidden: [{ _id: false, lead: String, text: String, critical: Boolean }],
    why: [{ _id: false, heading: String, body: String }],
  },
  { _id: false },
);

const fieldSchema = new Schema<Field>({ _id: String, order: Number, en: pair, zh: pair }, { timestamps: true, versionKey: false });

const topicSchema = new Schema<Topic>(
  {
    _id: String,
    field: { type: String, required: true, index: true },
    order: Number,
    updated: String,
    figure: { type: String, default: null },
    recent: { type: Boolean, default: false, index: true },
    en: body,
    zh: body,
    things: { en: [String], zh: [String] },
    sources: [{ _id: false, en: String, zh: String, url: String, kind: String }],
    evidence: [{ _id: false, refs: [Number], checked: { type: String, default: null } }],
    cues: [{ _id: false, re: String, point: { type: Number, default: null } }],
  },
  { timestamps: true, versionKey: false },
);
topicSchema.index({ field: 1, order: 1 });

/**
 * Audit log: one document per saved change, with the whole topic as it was after the change.
 * The unique (topicId, rev) index doubles as the concurrency control: two editors saving on top of
 * the same revision both try to insert rev n+1, and only one insert can win.
 */
const revisionSchema = new Schema(
  {
    topicId: { type: String, required: true },
    rev: { type: Number, required: true },
    at: { type: Date, required: true },
    by: { _id: false, sub: String, name: String, role: String },
    action: { type: String, enum: ['seed', 'create', 'update', 'restore', 'delete'], required: true },
    note: { type: String, default: '' },
    changed: [String],
    doc: { type: Schema.Types.Mixed, default: null },
  },
  { versionKey: false },
);
revisionSchema.index({ topicId: 1, rev: -1 }, { unique: true });
revisionSchema.index({ at: -1 });
topicSchema.index({ 'en.standards.mark': 1 });

const situationSchema = new Schema<Situation>(
  { _id: String, order: Number, icon: String, topics: { type: [String], index: true }, en: pair, zh: pair },
  { timestamps: true, versionKey: false },
);

export function models(conn: Connection = mongoose.connection) {
  return {
    Field: conn.models.Field ?? conn.model<Field>('Field', fieldSchema),
    Topic: conn.models.Topic ?? conn.model<Topic>('Topic', topicSchema),
    Situation: conn.models.Situation ?? conn.model<Situation>('Situation', situationSchema),
    Revision: conn.models.Revision ?? conn.model('Revision', revisionSchema),
  };
}
export type Models = ReturnType<typeof models>;
