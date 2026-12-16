/** One changed leaf between two JSON values: `en.hidden.2.text`, with the values on each side. */
export interface Change { path: string; before: unknown; after: unknown }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Leaf-level differences between two JSON-like values, in document order. Used for the audit log
 * (which fields a revision touched) and the editor's "changes" panel. Arrays compare by index, so
 * inserting a hidden point shows as changes to the points after it, which is also how it renders.
 */
export function diff(a: unknown, b: unknown, path = ''): Change[] {
  if (Object.is(a, b)) return [];
  if (Array.isArray(a) && Array.isArray(b)) {
    const out: Change[] = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) out.push(...diff(a[i], b[i], path ? `${path}.${i}` : String(i)));
    return out;
  }
  if (isObj(a) && isObj(b)) {
    const out: Change[] = [];
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out.push(...diff(a[k], b[k], path ? `${path}.${k}` : k));
    return out;
  }
  return [{ path, before: a, after: b }];
}

/** Top-level areas a set of changes touched, for a one-line summary: ["en.hidden", "sources"]. */
export function touched(changes: Change[]): string[] {
  const out = new Set<string>();
  for (const c of changes) {
    const [a, b] = c.path.split('.');
    out.add(a === 'en' || a === 'zh' ? `${a}.${b}` : a);
  }
  return [...out];
}
