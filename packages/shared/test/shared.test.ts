import { describe, expect, it } from 'vitest';
import { catalog, groupByInitial, hiddenPool, pickDiscover, SearchEngine, searchDocs, standardsOf, thingsOf, tokenize } from '../src';
import { CircuitBreaker, MemoryBus } from '../src/server';
import { loadSeed } from '../../../services/content/src/seed';

const data = loadSeed('data/seed');
const snap = { version: 't', ...data };

describe('seed data', () => {
  it('validates against the shared schemas and keeps references intact', () => {
    expect(data.fields).toHaveLength(9);
    expect(data.topics.length).toBeGreaterThanOrEqual(28);
    expect(data.situations).toHaveLength(14);
  });
  it('builds a catalog with matching totals in both languages', () => {
    const c = catalog(snap);
    expect(c.totals.hidden.en).toBe(c.totals.hidden.zh);
    expect(c.topics[0]).toMatchObject({ _id: 'rice-metals', en: { marks: expect.any(Array) } });
  });
});

describe('things and standards', () => {
  it('groups Chinese things by pinyin initial', () => {
    const groups = new Map(groupByInitial(thingsOf(data.topics, 'zh'), 'zh'));
    expect(groups.get('D')!.map((r) => r.thing)).toContain('大米');
  });
  it('filters standards case-insensitively', () => {
    expect(standardsOf(data.topics, 'en', 'uv400').map((r) => r.topicId)).toContain('eyewear');
  });
});

describe('search engine', () => {
  const en = new SearchEngine(searchDocs(snap, 'en'));
  const zh = new SearchEngine(searchDocs(snap, 'zh'));
  it('puts the exact thing first', () => {
    const g = en.search('power bank');
    expect(g[0].kind).toBe('thing');
    expect(g[0].items[0].label).toBe('Power bank');
  });
  it('finds standards by mark', () => {
    expect(en.search('uv400').flatMap((g) => g.items).some((i) => i.kind === 'standard')).toBe(true);
  });
  it('segments Chinese and matches single characters', () => {
    expect(tokenize('大米和糙米')).toEqual(expect.arrayContaining(['大米', '米']));
    expect(zh.search('米').flatMap((g) => g.items).map((i) => i.label)).toEqual(expect.arrayContaining(['大米', '糙米']));
  });
  it('tolerates typos in longer English words', () => {
    expect(en.search('sunscren').flatMap((g) => g.items).length).toBeGreaterThan(0);
  });
  it('returns starting points for an empty query', () => {
    expect(en.search('').map((g) => g.kind)).toEqual(['thing', 'situation']);
  });
});

describe('discover', () => {
  const pool = hiddenPool(data.topics, 'en');
  it('prefers unseen critical points and never repeats the last one', () => {
    const seen = new Set(pool.filter((p) => p.critical).slice(1).map((p) => p.key));
    const left = pool.find((p) => p.critical && !seen.has(p.key))!;
    expect(pickDiscover(pool, seen, undefined, () => 0)).toEqual(left);
    expect(pickDiscover(pool, seen, left.key, () => 0)!.critical).toBe(false);
  });
});

describe('resilience helpers', () => {
  it('opens the circuit after repeated failures and half-opens after the cooldown', async () => {
    let now = 0;
    const b = new CircuitBreaker('x', 2, 1000, () => now);
    const fail = () => b.run(async () => { throw new Error('boom'); });
    await expect(fail()).rejects.toThrow('boom');
    await expect(fail()).rejects.toThrow('boom');
    await expect(b.run(async () => 1)).rejects.toThrow('circuit open');
    now = 1000;
    expect(b.state).toBe('half-open');
    await expect(b.run(async () => 1)).resolves.toBe(1);
    expect(b.state).toBe('closed');
  });
  it('routes NATS-style wildcards on the in-memory bus', async () => {
    const bus = new MemoryBus();
    const got: string[] = [];
    bus.subscribe('content.>', (s) => { got.push(s); });
    await bus.publish('content.topic.upserted', {});
    await bus.publish('progress.seen', {});
    expect(got).toEqual(['content.topic.upserted']);
  });
});
