import mongoose, { Schema, type Connection } from 'mongoose';
import { z } from 'zod';
import { SeenKey, VisitorId } from '@bts/shared';
import { counter, createApp, finalize } from '@bts/shared/server';

/**
 * Anonymous reading progress: which hidden points a visitor has uncovered. A visitor is a random
 * UUID the browser generates; nothing personal is stored, and DELETE forgets a visitor entirely.
 */
interface Visitor { _id: string; seen: string[]; createdAt: Date; updatedAt: Date }

const visitorSchema = new Schema<Visitor>({ _id: String, seen: { type: [String], default: [] } }, { timestamps: true, versionKey: false });
// Inactive visitors expire after a year.
visitorSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 365 * 24 * 3600 });

export const visitorModel = (conn: Connection = mongoose.connection) =>
  conn.models.Visitor ?? conn.model<Visitor>('Visitor', visitorSchema);

const SeenBody = z.object({ keys: z.array(SeenKey).min(1).max(200) });
const Limit = z.object({ limit: z.coerce.number().int().min(1).max(50).default(10) });

export function buildApp({ Visitor = visitorModel(), ready = () => true }: { Visitor?: ReturnType<typeof visitorModel>; ready?: () => boolean } = {}) {
  const seenRecorded = counter('bts_progress_seen_keys_total', 'Hidden-point keys received from readers (before de-duplication)');
  const app = createApp({ name: 'progress' });

  app.get('/visitors/:id', async (req, res) => {
    const id = VisitorId.parse(req.params.id);
    const v = await Visitor.findById(id).lean<Visitor>();
    res.json({ id, seen: v?.seen ?? [], count: v?.seen.length ?? 0 });
  });

  /** Idempotent: $addToSet means replaying the same batch changes nothing. */
  app.post('/visitors/:id/seen', async (req, res) => {
    const id = VisitorId.parse(req.params.id);
    const { keys } = SeenBody.parse(req.body);
    const v = await Visitor.findOneAndUpdate(
      { _id: id },
      { $addToSet: { seen: { $each: keys } } },
      { upsert: true, new: true, projection: { seen: 1 } },
    ).lean<Visitor>();
    seenRecorded.inc(keys.length);
    res.json({ id, count: v!.seen.length });
  });

  app.delete('/visitors/:id', async (req, res) => {
    await Visitor.deleteOne({ _id: VisitorId.parse(req.params.id) });
    res.status(204).end();
  });

  /** The hidden points readers uncover most, across everyone. */
  app.get('/stats/top', async (req, res) => {
    const { limit } = Limit.parse(req.query);
    const rows = await Visitor.aggregate<{ key: string; count: number }>([
      { $unwind: '$seen' },
      { $group: { _id: '$seen', count: { $sum: 1 } } },
      { $sort: { count: -1, _id: 1 } },
      { $limit: limit },
      { $project: { _id: 0, key: '$_id', count: 1 } },
    ]);
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json(rows);
  });

  app.get('/stats/summary', async (_req, res) => {
    const [s] = await Visitor.aggregate([
      { $group: { _id: null, visitors: { $sum: 1 }, uncovered: { $sum: { $size: '$seen' } } } },
      { $project: { _id: 0 } },
    ]);
    res.json(s ?? { visitors: 0, uncovered: 0 });
  });

  return finalize(app, ready);
}
