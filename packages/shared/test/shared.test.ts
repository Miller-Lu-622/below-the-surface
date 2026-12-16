import { describe, expect, it } from 'vitest';
import { catalog, groupByInitial, hiddenPool, pickDiscover, SearchEngine, searchDocs, standardsOf, statusOf, tally, thingsOf, tokenize, Topic } from '../src';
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

describe('evidence', () => {
  const base = data.topics.find((t) => t._id === 'labor-disputes')!;
  it('gives every hidden point one evidence record, and only checks sourced claims', () => {
    for (const t of data.topics) expect(t.evidence).toHaveLength(t.en.hidden.length);
    const c = catalog(snap).totals.evidence;
    expect(c.checked + c.cited + c.open).toBe(catalog(snap).totals.hidden.en);
    expect(c.checked).toBeGreaterThan(0);
  });
  it('rejects refs to missing sources, checks without a source and missing records', () => {
    const bad = (evidence: unknown) => Topic.safeParse({ ...base, evidence }).success;
    expect(bad(base.evidence)).toBe(true);
    expect(bad(base.evidence.map((e, i) => (i ? e : { ...e, refs: [99] })))).toBe(false);
    expect(bad(base.evidence.map((e, i) => (i ? e : { refs: [], checked: '2026-01-01' })))).toBe(false);
    expect(bad(base.evidence.slice(1))).toBe(false);
  });
  it('tallies status and the latest check', () => {
    const ev = [{ refs: [0], checked: '2026-01-02' }, { refs: [0], checked: '2026-03-01' }, { refs: [1], checked: null }, { refs: [], checked: null }];
    expect(ev.map(statusOf)).toEqual(['checked', 'checked', 'cited', 'open']);
    expect(tally(ev)).toEqual({ checked: 2, cited: 1, open: 1, lastChecked: '2026-03-01' });
  });
  it('carries status into the Discover pool', () => {
    expect(hiddenPool(data.topics, 'en').find((r) => r.key === 'labor-disputes:4')!.status).toBe('checked');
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
