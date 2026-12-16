import { createHash } from 'node:crypto';
import { diff, Snapshot, touched, type Lang, type Revision, type RevisionAction, type RevisionMeta, type Topic } from '@bts/shared';
import type { Actor } from '@bts/shared/server';
import type { Models } from './models';

const STRIP = { createdAt: 0, updatedAt: 0 } as const;
const SYSTEM = { sub: 'system', name: 'Seed', role: 'system' };

export type SaveResult =
  | { ok: true; rev: number; created: boolean; unchanged?: boolean; changed: string[] }
  | { ok: false; status: 404 | 409 | 412 | 422; reason: string; latest?: RevisionMeta };

const toMeta = (r: any): RevisionMeta => ({ topicId: r.topicId, rev: r.rev, at: new Date(r.at).toISOString(), by: r.by, action: r.action, note: r.note ?? '', changed: r.changed ?? [] });
const isDup = (e: any) => e?.code === 11000;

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

    /** Pass `known` when the caller already computed the version (the ETag), to skip a second round of queries. */
    async snapshot(known?: string): Promise<Snapshot> {
      const v = known ?? (await version());
      if (cache?.version === v) return cache.snapshot;
      const [fields, topics, situations] = await Promise.all([
        m.Field.find({}, STRIP).sort({ order: 1 }).lean(),
        m.Topic.find({}, STRIP).sort({ order: 1 }).lean(),
        m.Situation.find({}, STRIP).sort({ order: 1 }).lean(),
      ]);
      const snapshot = Snapshot.parse({ version: v, fields, topics, situations });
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

    /* ---------- revisions ---------- */
    async latest(topicId: string): Promise<RevisionMeta | null> {
      const r = await m.Revision.findOne({ topicId }, { doc: 0 }).sort({ rev: -1 }).lean();
      return r ? toMeta(r) : null;
    },
    async revisions(topicId: string): Promise<RevisionMeta[]> {
      return (await m.Revision.find({ topicId }, { doc: 0 }).sort({ rev: -1 }).limit(500).lean()).map(toMeta);
    },
    async revision(topicId: string, rev: number): Promise<Revision | null> {
      const r: any = await m.Revision.findOne({ topicId, rev }).lean();
      return r ? { ...toMeta(r), doc: r.doc } : null;
    },
    /** The most recent changes across all topics. */
    async log(limit = 50): Promise<RevisionMeta[]> {
      return (await m.Revision.find({}, { doc: 0 }).sort({ at: -1 }).limit(limit).lean()).map(toMeta);
    },

    /**
     * Every write goes through here: create, update, restore and delete.
     * 1. `expectRev` (from If-Match) must equal the topic's latest revision, or nothing is written (412).
     * 2. A topic that predates the audit log gets a rev 0 "seed" record first, so its first edit has
     *    something to be compared with.
     * 3. The new revision is inserted before the topic is written. The unique (topicId, rev) index
     *    makes that insert the lock: of two saves racing on the same base, one gets 409.
     */
    async save(id: string, next: Topic | null, o: { by: Actor; action: Exclude<RevisionAction, 'seed'>; note?: string; expectRev?: number }): Promise<SaveResult> {
      const [current, latest] = await Promise.all([m.Topic.findById(id, STRIP).lean<Topic>(), this.latest(id)]);
      const rev = latest?.rev ?? 0;
      if (o.expectRev !== undefined && o.expectRev !== rev) return { ok: false, status: 412, reason: 'Someone saved this topic after you opened it', latest: latest ?? undefined };
      if (!next && !current) return { ok: false, status: 404, reason: 'No such topic' };
      if (next && !(await m.Field.exists({ _id: next.field }))) return { ok: false, status: 422, reason: `Unknown field "${next.field}"` };
      const changes = next ? diff(current ?? {}, next) : [];
      if (next && current && !changes.length) return { ok: true, rev, created: false, unchanged: true, changed: [] };
      const changed = next ? touched(changes).filter((p) => p !== '_id') : ['deleted'];

      if (!latest && current) {
        try { await m.Revision.create({ topicId: id, rev: 0, at: new Date(0), by: SYSTEM, action: 'seed', note: '', changed: [], doc: current }); }
        catch (e) { if (!isDup(e)) throw e; }
      }
      try {
        await m.Revision.create({ topicId: id, rev: rev + 1, at: new Date(), by: { sub: o.by.sub, name: o.by.name, role: o.by.role }, action: current ? o.action : 'create', note: o.note ?? '', changed, doc: next });
      } catch (e) {
        if (isDup(e)) return { ok: false, status: 409, reason: 'Another save to this topic happened at the same moment', latest: (await this.latest(id)) ?? undefined };
        throw e;
      }
      if (next) await m.Topic.replaceOne({ _id: id }, next, { upsert: true });
      else {
        await m.Topic.deleteOne({ _id: id });
        await m.Situation.updateMany({ topics: id }, { $pull: { topics: id } });
      }
      return { ok: true, rev: rev + 1, created: !current, changed };
    },

    /** Replace all content with a snapshot (seed). Upserts first, then removes what's gone. */
    async replaceAll(s: Omit<Snapshot, 'version'>) {
      const sync = async (model: any, docs: { _id: string }[]) => {
        if (docs.length) await model.bulkWrite(docs.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })));
        await model.deleteMany({ _id: { $nin: docs.map((d) => d._id) } });
      };
      // keep the audit log honest: a reseed that changes an edited topic is recorded as a revision
      const logged = new Map<string, { rev: number; doc: any }>();
      for (const r of await m.Revision.aggregate([{ $sort: { rev: -1 } }, { $group: { _id: '$topicId', rev: { $first: '$rev' }, doc: { $first: '$doc' } } }])) logged.set(r._id, r);
      const seeded = new Map(s.topics.map((t) => [t._id, t]));
      for (const [id, last] of logged) {
        const now = seeded.get(id) ?? null;
        const changes = diff(last.doc ?? null, now);
        if (changes.length) await m.Revision.create({ topicId: id, rev: last.rev + 1, at: new Date(), by: SYSTEM, action: 'seed', note: 'Reseeded', changed: now ? touched(changes) : ['deleted'], doc: now });
      }
      await sync(m.Field, s.fields);
      await sync(m.Topic, s.topics);
      await sync(m.Situation, s.situations);
      await Promise.all(Object.values(m).map((model: any) => model.syncIndexes()));
    },
  };
}
export type Repo = ReturnType<typeof repo>;
