import mongoose, { Schema, type Connection } from 'mongoose';
import type { ChangelogEntry, Field, Situation, Topic } from '@bts/shared';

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
    sources: [{ _id: false, en: String, zh: String, url: String }],
  },
  { timestamps: true, versionKey: false },
);
topicSchema.index({ field: 1, order: 1 });
topicSchema.index({ 'en.standards.mark': 1 });

const situationSchema = new Schema<Situation>(
  { _id: String, order: Number, icon: String, topics: { type: [String], index: true }, en: pair, zh: pair },
  { timestamps: true, versionKey: false },
);

const changelogSchema = new Schema<ChangelogEntry>({ date: String, en: String, zh: String }, { versionKey: false });

export function models(conn: Connection = mongoose.connection) {
  return {
    Field: conn.models.Field ?? conn.model<Field>('Field', fieldSchema),
    Topic: conn.models.Topic ?? conn.model<Topic>('Topic', topicSchema),
    Situation: conn.models.Situation ?? conn.model<Situation>('Situation', situationSchema),
    Changelog: conn.models.Changelog ?? conn.model<ChangelogEntry>('Changelog', changelogSchema),
  };
}
export type Models = ReturnType<typeof models>;
