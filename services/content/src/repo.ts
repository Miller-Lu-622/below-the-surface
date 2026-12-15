import { createHash } from 'node:crypto';
import { Snapshot, type Lang, type Topic } from '@bts/shared';
import type { Models } from './models';

const STRIP = { createdAt: 0, updatedAt: 0 } as const;

/** Data access for the content service; aggregation pipelines do the read-model work in MongoDB. */
export function repo(m: Models) {
  let cache: { version: string; snapshot: Snapshot } | null = null;

  /** Content version: changes whenever any document is written. Used as the ETag. */
  async function version(): Promise<string> {
    const stamp = async (model: Models[keyof Models]) => {
      const [doc] = await (model as any).find({}, { updatedAt: 1 }).sort({ updatedAt: -1 }).limit(1).lean();
      return `${await (model as any).estimatedDocumentCount()}@${doc?.updatedAt?.toISOString?.() ?? '-'}`;
    };
    const parts = await Promise.all([stamp(m.Field), stamp(m.Topic), stamp(m.Situation)]);
    return createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 12);
  }

  return {
    version,

    async snapshot(): Promise<Snapshot> {
      const v = await version();
      if (cache?.version === v) return cache.snapshot;
      const [fields, topics, situations, changelog] = await Promise.all([
        m.Field.find({}, STRIP).sort({ order: 1 }).lean(),
        m.Topic.find({}, STRIP).sort({ order: 1 }).lean(),
        m.Situation.find({}, STRIP).sort({ order: 1 }).lean(),
        m.Changelog.find({}, { _id: 0 }).sort({ date: -1, _id: -1 }).lean(),
      ]);
      const snapshot = Snapshot.parse({ version: v, fields, topics, situations, changelog });
      cache = { version: v, snapshot };
      return snapshot;
    },

    topic: (id: string) => m.Topic.findById(id, STRIP).lean<Topic>(),

    /** Things A–Z: unwind each topic's things; MongoDB's zh collation sorts by pinyin. */
    things: (lang: Lang) =>
      m.Topic.aggregate<{ thing: string; topicId: string; topicTitle: string }>([
        { $project: { _id: 0, topicId: '$_id', topicTitle: `$${lang}.title`, thing: `$things.${lang}` } },
        { $unwind: '$thing' },
        { $sort: { thing: 1, topicId: 1 } },
      ]).collation({ locale: lang === 'zh' ? 'zh' : 'en', strength: 2 }),

    /** Standards index with an optional case-insensitive filter, joined to the field it belongs to. */
    standards: (lang: Lang, q?: string) => {
      const rx = q?.trim() ? new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;
      return m.Topic.aggregate([
        { $sort: { order: 1 } },
        { $project: { _id: 0, topicId: '$_id', field: 1, topicTitle: `$${lang}.title`, s: `$${lang}.standards` } },
        { $unwind: '$s' },
        { $project: { topicId: 1, field: 1, topicTitle: 1, mark: '$s.mark', meaning: '$s.meaning', verify: '$s.verify' } },
        ...(rx ? [{ $match: { $or: [{ mark: rx }, { meaning: rx }, { topicTitle: rx }] } }] : []),
        { $lookup: { from: m.Field.collection.name, localField: 'field', foreignField: '_id', as: 'f', pipeline: [{ $project: { _id: 0, title: `$${lang}.title` } }] } },
        { $set: { fieldTitle: { $first: '$f.title' } } },
        { $unset: 'f' },
      ]);
    },

    /** A situation with its topics in the situation's own order. */
    situation: async (id: string) => {
      const [doc] = await m.Situation.aggregate([
        { $match: { _id: id } },
        { $lookup: { from: m.Topic.collection.name, localField: 'topics', foreignField: '_id', as: 'docs', pipeline: [{ $project: STRIP }] } },
        { $project: STRIP },
      ]);
      if (!doc) return null;
      const byId = new Map<string, Topic>(doc.docs.map((t: Topic) => [t._id, t]));
      return { ...doc, docs: doc.topics.map((t: string) => byId.get(t)).filter(Boolean) as Topic[] };
    },

    async upsertTopic(t: Topic) {
      if (!(await m.Field.exists({ _id: t.field }))) return { ok: false as const, reason: `Unknown field "${t.field}"` };
      const existed = await m.Topic.exists({ _id: t._id });
      await m.Topic.replaceOne({ _id: t._id }, t, { upsert: true });
      return { ok: true as const, created: !existed };
    },

    async deleteTopic(id: string) {
      const { deletedCount } = await m.Topic.deleteOne({ _id: id });
      if (deletedCount) await m.Situation.updateMany({ topics: id }, { $pull: { topics: id } });
      return deletedCount > 0;
    },

    /** Replace all content with a snapshot (seed). Upserts first, then removes what's gone. */
    async replaceAll(s: Omit<Snapshot, 'version'>) {
      const sync = async (model: any, docs: { _id: string }[]) => {
        if (docs.length) await model.bulkWrite(docs.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })));
        await model.deleteMany({ _id: { $nin: docs.map((d) => d._id) } });
      };
      await sync(m.Field, s.fields);
      await sync(m.Topic, s.topics);
      await sync(m.Situation, s.situations);
      await m.Changelog.deleteMany({});
      await m.Changelog.insertMany(s.changelog);
      await Promise.all(Object.values(m).map((model: any) => model.syncIndexes()));
    },
  };
}
export type Repo = ReturnType<typeof repo>;
