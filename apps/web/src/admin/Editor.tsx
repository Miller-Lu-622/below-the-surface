import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useBlocker, useNavigate } from 'react-router';
import { diff, scanLabel, SourceKind, Topic, type Change, type Lang } from '@bts/shared';
import { L } from '../components/ui';
import { useLang, useLangPath } from '../i18n';
import { useCatalog } from '../lib/hooks';
import { adminHref, Failed, when } from './Admin';
import { admin, AdminError } from './api';
import { Preview } from './Preview';
import { useSession } from './session';
import { useA } from './strings';

type Issue = { path: string; message: string };
const today = () => new Date().toISOString().slice(0, 10);
const DRAFT = (id: string) => `bts.draft.${id}`;

function blank(id: string, field: string): Topic {
  const body = { title: '', summary: '', bottomLine: '', standards: [{ mark: '', meaning: '', verify: '' }], hidden: [{ lead: '', text: '', critical: false }], why: [] };
  return { _id: id, field, order: 99, updated: today(), figure: null, recent: true, en: structuredClone(body), zh: structuredClone(body), things: { en: [], zh: [] }, sources: [], evidence: [{ refs: [], checked: null }], cues: [] };
}

/* ---------- index bookkeeping when points or sources move ---------- */
const swap = <T,>(xs: T[], i: number, j: number) => { [xs[i], xs[j]] = [xs[j], xs[i]]; };
function movePoint(d: Topic, i: number, j: number) {
  swap(d.en.hidden, i, j); swap(d.zh.hidden, i, j); swap(d.evidence, i, j);
  for (const c of d.cues) c.point = c.point === i ? j : c.point === j ? i : c.point;
}
function removePoint(d: Topic, i: number) {
  d.en.hidden.splice(i, 1); d.zh.hidden.splice(i, 1); d.evidence.splice(i, 1);
  for (const c of d.cues) c.point = c.point === null || c.point < i ? c.point : c.point === i ? null : c.point - 1;
}
function removeSource(d: Topic, k: number) {
  d.sources.splice(k, 1);
  for (const e of d.evidence) e.refs = e.refs.filter((r) => r !== k).map((r) => (r > k ? r - 1 : r));
}
function moveSource(d: Topic, i: number, j: number) {
  swap(d.sources, i, j);
  for (const e of d.evidence) e.refs = e.refs.map((r) => (r === i ? j : r === j ? i : r)).sort((x, y) => x - y);
}

export function Editor({ id, isNew, field }: { id: string; isNew: boolean; field: string }) {
  const a = useA();
  const { lang } = useLang();
  const lp = useLangPath();
  const qc = useQueryClient();
  const nav = useNavigate();
  const session = useSession()!;
  const { data: cat } = useCatalog();
  const loaded = useQuery({ queryKey: ['admin', 'topic', id], queryFn: () => admin.topic(id), refetchOnWindowFocus: false, staleTime: Infinity });
  const [base, setBase] = useState<{ topic: Topic; rev: number } | null>(null);
  const [draft, setDraft] = useState<Topic | null>(null);
  const [stored, setStored] = useState<{ rev: number; topic: Topic } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [serverIssues, setServerIssues] = useState<Issue[]>([]);
  const [conflict, setConflict] = useState<{ by: string; at: string } | null>(null);
  const [side, setSide] = useState<'preview' | 'changes'>('preview');
  const [plang, setPlang] = useState<Lang>(lang);

  // first load: the saved topic (or a blank one for a new slug), plus any unsaved draft from before
  useEffect(() => {
    if (!loaded.isSuccess || base) return;
    const b = loaded.data ?? (isNew ? { topic: blank(id, field), rev: 0 } : null);
    if (!b) return;
    setBase(b);
    setDraft(structuredClone(b.topic));
    try {
      const raw = localStorage.getItem(DRAFT(id));
      const d = raw ? JSON.parse(raw) : null;
      if (d && diff(b.topic, d.topic).length) setStored(d);
    } catch { /* ignore */ }
  }, [loaded.isSuccess, loaded.data, base, id, isNew, field]);

  const changes: Change[] = useMemo(() => (base && draft ? diff(base.topic, draft) : []), [base, draft]);
  const dirty = changes.length > 0;
  const check = useMemo(() => (draft ? Topic.safeParse(draft) : null), [draft]);
  const issues: Issue[] = check && !check.success ? check.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) : [];
  const err = (path: string) => issues.find((i) => i.path === path)?.message ?? serverIssues.find((i) => i.path === path)?.message;

  // autosave the draft locally, so an expired session or a closed tab loses nothing
  useEffect(() => {
    if (!draft || !base) return;
    const t = setTimeout(() => { try { if (dirty) localStorage.setItem(DRAFT(id), JSON.stringify({ rev: base.rev, topic: draft })); else localStorage.removeItem(DRAFT(id)); } catch { /* full */ } }, 400);
    return () => clearTimeout(t);
  }, [draft, base, dirty, id]);

  const leaving = useRef(false); // set when the editor itself navigates away after a save or delete
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    dirty && !leaving.current && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));
  useEffect(() => {
    if (blocker.state === 'blocked') { if (confirm(a.leave)) blocker.proceed(); else blocker.reset(); }
  }, [blocker, a.leave]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (loaded.error) return <Failed error={loaded.error} />;
  if (loaded.isSuccess && !loaded.data && !isNew) return <p>{a.notFound} <L to={adminHref({ view: 'topics' })}>{a.back}</L></p>;
  if (!draft || !base || !cat) return <p className="mute">{a.loading}</p>;

  const upd = (f: (d: Topic) => void) => setDraft((p) => { const n = structuredClone(p!); f(n); return n; });
  const n = draft.en.hidden.length;

  async function save() {
    if (!check?.success || !base) return;
    setBusy(true); setMsg(null); setServerIssues([]); setConflict(null);
    const next: Topic = { ...check.data, updated: changes.some((c) => c.path !== 'updated') ? today() : check.data.updated };
    try {
      const r = await admin.save(id, next, { rev: base.rev, note: note.trim() });
      if (r.unchanged) { setMsg(a.unchanged); return; }
      setBase({ topic: next, rev: r.rev });
      setDraft(structuredClone(next));
      setNote('');
      setMsg(a.saved(r.rev));
      try { localStorage.removeItem(DRAFT(id)); } catch { /* ignore */ }
      await qc.invalidateQueries({ queryKey: ['admin'] });
      if (admin.mode === 'live') await Promise.all([qc.invalidateQueries({ queryKey: ['catalog'] }), qc.invalidateQueries({ queryKey: ['topic', id] })]);
      if (isNew) { leaving.current = true; nav(lp(adminHref({ view: 'edit', id })), { replace: true }); }
    } catch (e) {
      if (e instanceof AdminError && (e.status === 412 || e.status === 409)) {
        const l = e.details?.latest;
        setConflict({ by: l?.by?.name ?? '?', at: l?.at ? when(l.at, lang) : '' });
      } else if (e instanceof AdminError && e.status === 400 && Array.isArray(e.details)) setServerIssues(e.details);
      else setMsg(e instanceof Error ? e.message : a.failed);
    } finally { setBusy(false); }
  }

  async function loadTheirs() {
    const fresh = await admin.topic(id);
    if (!fresh) return;
    setBase(fresh); setDraft(structuredClone(fresh.topic)); setConflict(null);
    qc.setQueryData(['admin', 'topic', id], fresh);
  }

  async function remove() {
    if (!base || !confirm(a.deleteConfirm)) return;
    setBusy(true);
    try {
      await admin.remove(id, { rev: base.rev, note: note.trim() });
      try { localStorage.removeItem(DRAFT(id)); } catch { /* ignore */ }
      await qc.invalidateQueries({ queryKey: ['admin'] });
      if (admin.mode === 'live') await qc.invalidateQueries({ queryKey: ['catalog'] });
      leaving.current = true;
      nav(lp(adminHref({ view: 'topics' })));
    } catch (e) { setMsg(e instanceof Error ? e.message : a.failed); } finally { setBusy(false); }
  }

  const fieldTitle = (f: string) => cat.fields.find((x) => x._id === f)?.[lang].title ?? f;
  const allIssues = [...issues, ...serverIssues];
  return (
    <div className="admedit">
      <div className="admhead">
        <L to={adminHref({ view: 'topics' })}>{a.back}</L>
        <h1>{draft[lang].title || draft._id}</h1>
        <span className="mono mute">{id} · r{base.rev}</span>
        <span className="acts">
          <L to={adminHref({ view: 'history', id })}>{a.history}</L>
          {admin.mode === 'live' && !isNew && <a href={lp(`/topics/${id}`)} target="_blank" rel="noreferrer">{a.view} ↗</a>}
        </span>
      </div>

      {stored && (
        <p className="admbanner">{a.draftFound}{' '}
          <button type="button" className="lnk" onClick={() => { setDraft(stored.topic); setStored(null); }}>{a.restoreDraft}</button>{' · '}
          <button type="button" className="lnk" onClick={() => { localStorage.removeItem(DRAFT(id)); setStored(null); }}>{a.dropDraft}</button>
        </p>
      )}
      {conflict && (
        <div className="admbanner warn" role="alert">
          <p>{a.conflict(conflict.by, conflict.at)}</p>
          <button type="button" className="btn ghost sm" onClick={() => void loadTheirs()}>{a.reloadTheirs}</button>
        </div>
      )}

      <div className="admcols">
        <form className="admform" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <Section title={a.basics}>
            <div className="admrow3">
              <label>{a.field}<select value={draft.field} onChange={(e) => upd((d) => { d.field = e.target.value; })}>{cat.fields.map((f) => <option key={f._id} value={f._id}>{fieldTitle(f._id)}</option>)}</select></label>
              <label>{a.order}<input type="number" min={0} value={draft.order} onChange={(e) => upd((d) => { d.order = Math.max(0, Math.floor(+e.target.value || 0)); })} /></label>
              <label>{a.updatedOn}<input type="date" value={draft.updated} onChange={(e) => upd((d) => { d.updated = e.target.value; })} /></label>
            </div>
            <label className="chk"><input type="checkbox" checked={draft.recent} onChange={(e) => upd((d) => { d.recent = e.target.checked; })} />{a.recent}</label>
          </Section>

          <Section title={a.text}>
            <Pair label={a.tTitle} draft={draft} k="title" upd={upd} err={err} />
            <Pair label={a.summary} draft={draft} k="summary" upd={upd} err={err} multiline />
            <Pair label={a.bottom} draft={draft} k="bottomLine" upd={upd} err={err} multiline />
          </Section>

          <Section title={a.standards}>
            <div className="admlangs">{(['en', 'zh'] as const).map((l) => (
              <div key={l}>
                <h4>{l === 'en' ? 'English' : '中文'}</h4>
                {draft[l].standards.map((s, i) => (
                  <div className="admitem" key={i}>
                    <label>{a.mark}<input value={s.mark} aria-invalid={!!err(`${l}.standards.${i}.mark`)} onChange={(e) => upd((d) => { d[l].standards[i].mark = e.target.value; })} /></label>
                    <label>{a.meaning}<input value={s.meaning} onChange={(e) => upd((d) => { d[l].standards[i].meaning = e.target.value; })} /></label>
                    <label>{a.verify}<input value={s.verify} onChange={(e) => upd((d) => { d[l].standards[i].verify = e.target.value; })} /></label>
                    <ItemTools i={i} n={draft[l].standards.length} onMove={(j) => upd((d) => swap(d[l].standards, i, j))} onRemove={() => upd((d) => { d[l].standards.splice(i, 1); })} />
                  </div>
                ))}
                <button type="button" className="btn ghost sm" onClick={() => upd((d) => { d[l].standards.push({ mark: '', meaning: '', verify: '' }); })}>+ {a.add}</button>
              </div>
            ))}</div>
          </Section>

          <Section title={`${a.hidden} (${n})`}>
            {draft.en.hidden.map((_, i) => {
              const ev = draft.evidence[i] ?? { refs: [], checked: null };
              return (
                <div className={`admitem point${draft.en.hidden[i].critical ? ' hot' : ''}`} key={i}>
                  <div className="admpthead"><b>#{i}</b>
                    <label className="chk"><input type="checkbox" checked={draft.en.hidden[i].critical} onChange={(e) => upd((d) => { d.en.hidden[i].critical = d.zh.hidden[i].critical = e.target.checked; })} />{a.critical}</label>
                    <ItemTools i={i} n={n} onMove={(j) => upd((d) => movePoint(d, i, j))} onRemove={() => upd((d) => removePoint(d, i))} />
                  </div>
                  <div className="admlangs">{(['en', 'zh'] as const).map((l) => (
                    <div key={l}>
                      <label>{a.lead} · {l === 'en' ? 'EN' : '中'}<input value={draft[l].hidden[i]?.lead ?? ''} aria-invalid={!!err(`${l}.hidden.${i}.lead`)} onChange={(e) => upd((d) => { d[l].hidden[i].lead = e.target.value; })} /></label>
                      <label>{a.body} · {l === 'en' ? 'EN' : '中'}<textarea rows={3} value={draft[l].hidden[i]?.text ?? ''} aria-invalid={!!err(`${l}.hidden.${i}.text`)} onChange={(e) => upd((d) => { d[l].hidden[i].text = e.target.value; })} /></label>
                    </div>
                  ))}</div>
                  <fieldset className="admev">
                    <legend>{a.evidence}</legend>
                    {draft.sources.length ? draft.sources.map((s, k) => (
                      <label className="chk" key={k}><input type="checkbox" checked={ev.refs.includes(k)} onChange={(e) => upd((d) => {
                        const refs = new Set(d.evidence[i].refs);
                        if (e.target.checked) refs.add(k); else refs.delete(k);
                        d.evidence[i].refs = [...refs].sort((x, y) => x - y);
                      })} />[{k + 1}] {s[lang] || s.en}</label>
                    )) : <span className="mute">—</span>}
                    <label title={a.checkedHint}>{a.checkedOn}
                      <span className="admrow"><input type="date" value={ev.checked ?? ''} disabled={!ev.refs.length && !ev.checked} aria-invalid={!!err(`evidence.${i}.checked`)} onChange={(e) => upd((d) => { d.evidence[i].checked = e.target.value || null; })} />
                        {ev.checked && <button type="button" className="lnk" onClick={() => upd((d) => { d.evidence[i].checked = null; })}>×</button>}</span>
                    </label>
                    {err(`evidence.${i}.checked`) && <small className="admerr">{err(`evidence.${i}.checked`)}</small>}
                  </fieldset>
                </div>
              );
            })}
            <button type="button" className="btn ghost sm" onClick={() => upd((d) => { d.en.hidden.push({ lead: '', text: '', critical: false }); d.zh.hidden.push({ lead: '', text: '', critical: false }); d.evidence.push({ refs: [], checked: null }); })}>+ {a.add}</button>
          </Section>

          <Section title={a.why}>
            <div className="admlangs">{(['en', 'zh'] as const).map((l) => (
              <div key={l}>
                <h4>{l === 'en' ? 'English' : '中文'}</h4>
                {draft[l].why.map((w, i) => (
                  <div className="admitem" key={i}>
                    <label>{a.heading}<input value={w.heading} onChange={(e) => upd((d) => { d[l].why[i].heading = e.target.value; })} /></label>
                    <label>{a.body}<textarea rows={4} value={w.body} onChange={(e) => upd((d) => { d[l].why[i].body = e.target.value; })} /></label>
                    <ItemTools i={i} n={draft[l].why.length} onMove={(j) => upd((d) => swap(d[l].why, i, j))} onRemove={() => upd((d) => { d[l].why.splice(i, 1); })} />
                  </div>
                ))}
                <button type="button" className="btn ghost sm" onClick={() => upd((d) => { d[l].why.push({ heading: '', body: '' }); })}>+ {a.add}</button>
              </div>
            ))}</div>
          </Section>

          <Section title={a.things}>
            <div className="admlangs">{(['en', 'zh'] as const).map((l) => (
              <Lines key={`${l}-${base.rev}`} label={l === 'en' ? 'English' : '中文'} value={draft.things[l]} onChange={(v) => upd((d) => { d.things[l] = v; })} invalid={!!err(`things.${l}`)} />
            ))}</div>
          </Section>

          <Section title={a.sources}>
            {draft.sources.map((s, k) => (
              <div className="admitem" key={k}>
                <div className="admpthead"><b>[{k + 1}]</b><ItemTools i={k} n={draft.sources.length} onMove={(j) => upd((d) => moveSource(d, k, j))} onRemove={() => upd((d) => removeSource(d, k))} /></div>
                <div className="admlangs">
                  <label>English<input value={s.en} onChange={(e) => upd((d) => { d.sources[k].en = e.target.value; })} /></label>
                  <label>中文<input value={s.zh} onChange={(e) => upd((d) => { d.sources[k].zh = e.target.value; })} /></label>
                </div>
                <div className="admrow3">
                  <label className="wide">{a.url}<input type="url" value={s.url ?? ''} aria-invalid={!!err(`sources.${k}.url`)} onChange={(e) => upd((d) => { d.sources[k].url = e.target.value || null; })} /></label>
                  <label>{a.kind}<select value={s.kind} onChange={(e) => upd((d) => { d.sources[k].kind = e.target.value as Topic['sources'][number]['kind']; })}>{SourceKind.options.map((o) => <option key={o} value={o}>{o}</option>)}</select></label>
                </div>
                {err(`sources.${k}.url`) && <small className="admerr">{err(`sources.${k}.url`)}</small>}
              </div>
            ))}
            <button type="button" className="btn ghost sm" onClick={() => upd((d) => { d.sources.push({ en: '', zh: '', url: null, kind: 'regulator' }); })}>+ {a.add}</button>
          </Section>

          <Section title={a.cues}>
            <Cues draft={draft} upd={upd} err={err} />
          </Section>
        </form>

        <aside className="admside">
          <div className="admtabs">
            <span role="tablist" aria-label={`${a.preview} / ${a.changes}`}>
              <button type="button" role="tab" aria-selected={side === 'preview'} onClick={() => setSide('preview')}>{a.preview}</button>
              <button type="button" role="tab" aria-selected={side === 'changes'} onClick={() => setSide('changes')}>{a.changes} ({changes.length})</button>
            </span>
            {side === 'preview' && <span className="lang">{(['en', 'zh'] as const).map((l) => <button key={l} type="button" aria-pressed={plang === l} onClick={() => setPlang(l)}>{l === 'en' ? 'EN' : '中'}</button>)}</span>}
          </div>
          <div className="admsidebody">
            {side === 'preview' ? <Preview topic={draft} lang={plang} fieldTitle={fieldTitle(draft.field)} /> : <ChangeList changes={changes} />}
          </div>
        </aside>
      </div>

      <div className="admsave">
        {allIssues.length > 0 && (
          <details className="admissues" open={allIssues.length <= 3}>
            <summary className="admerr">{a.issues(allIssues.length)}</summary>
            <ul>{allIssues.slice(0, 20).map((i) => <li key={i.path + i.message}><code>{i.path || '—'}</code> {i.message}</li>)}</ul>
          </details>
        )}
        <input className="note" placeholder={a.note} aria-label={a.note} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        <button type="button" className="btn" disabled={busy || !dirty || issues.length > 0} onClick={() => void save()}>{busy ? a.saving : a.save}</button>
        <button type="button" className="btn ghost" disabled={busy || !dirty} onClick={() => setDraft(structuredClone(base.topic))}>{a.discard}</button>
        {session.user.role === 'admin' && !isNew && <button type="button" className="lnk danger" disabled={busy} onClick={() => void remove()}>{a.deleteTopic}</button>}
        {msg && <span role="status" className="mute">{msg}</span>}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="admsec"><h3>{title}</h3>{children}</section>;
}

function Pair({ label, draft, k, upd, err, multiline }: { label: string; draft: Topic; k: 'title' | 'summary' | 'bottomLine'; upd: (f: (d: Topic) => void) => void; err: (p: string) => string | undefined; multiline?: boolean }) {
  return (
    <div className="admlangs">{(['en', 'zh'] as const).map((l) => {
      const e = err(`${l}.${k}`);
      const props = { value: draft[l][k], 'aria-invalid': !!e, onChange: (ev: { target: { value: string } }) => upd((d) => { d[l][k] = ev.target.value; }) };
      return (
        <label key={l}>{label} · {l === 'en' ? 'EN' : '中'}
          {multiline ? <textarea rows={3} {...props} /> : <input {...props} />}
          {e && <small className="admerr">{e}</small>}
        </label>
      );
    })}</div>
  );
}

function ItemTools({ i, n, onMove, onRemove }: { i: number; n: number; onMove: (j: number) => void; onRemove: () => void }) {
  const a = useA();
  return (
    <span className="admtools2">
      <button type="button" className="lnk" aria-label={a.up} disabled={i === 0} onClick={() => onMove(i - 1)}>↑</button>
      <button type="button" className="lnk" aria-label={a.down} disabled={i === n - 1} onClick={() => onMove(i + 1)}>↓</button>
      <button type="button" className="lnk danger" aria-label={a.remove} onClick={onRemove}>×</button>
    </span>
  );
}

/** One item per line. Kept as raw text while typing; empty lines drop out when it is applied. */
function Lines({ label, value, onChange, invalid }: { label: string; value: string[]; onChange: (v: string[]) => void; invalid: boolean }) {
  const [text, setText] = useState(value.join('\n'));
  return (
    <label>{label}
      <textarea rows={4} value={text} aria-invalid={invalid} onChange={(e) => { setText(e.target.value); onChange(e.target.value.split('\n').map((s) => s.trim()).filter(Boolean)); }} />
    </label>
  );
}

function Cues({ draft, upd, err }: { draft: Topic; upd: (f: (d: Topic) => void) => void; err: (p: string) => string | undefined }) {
  const a = useA();
  const { lang } = useLang();
  const [sample, setSample] = useState('');
  const valid = (re: string) => { try { new RegExp(re, 'i'); return true; } catch { return false; } };
  const hits = useMemo(() => (sample.trim() ? scanLabel(sample, [{ _id: draft._id, cues: draft.cues.filter((c) => valid(c.re) && c.re) }]).hits : []), [sample, draft._id, draft.cues]);
  return (
    <>
      {draft.cues.map((c, i) => (
        <div className="admitem admcue" key={i}>
          <label className="wide">{a.cueRe}<input className="mono" value={c.re} aria-invalid={!valid(c.re) || !!err(`cues.${i}.re`)} onChange={(e) => upd((d) => { d.cues[i].re = e.target.value; })} />
            {(!valid(c.re) || err(`cues.${i}.re`)) && <small className="admerr">{err(`cues.${i}.re`) ?? a.cueBad}</small>}</label>
          <label>{a.cuePoint}<select value={c.point ?? ''} onChange={(e) => upd((d) => { d.cues[i].point = e.target.value === '' ? null : +e.target.value; })}>
            <option value="">{a.wholeTopic}</option>
            {draft[lang].hidden.map((h, k) => <option key={k} value={k}>#{k} {h.lead.slice(0, 40)}</option>)}
          </select></label>
          <ItemTools i={i} n={draft.cues.length} onMove={(j) => upd((d) => swap(d.cues, i, j))} onRemove={() => upd((d) => { d.cues.splice(i, 1); })} />
        </div>
      ))}
      <button type="button" className="btn ghost sm" onClick={() => upd((d) => { d.cues.push({ re: '', point: null }); })}>+ {a.add}</button>
      <label className="admtry">{a.cueTest}<input value={sample} onChange={(e) => setSample(e.target.value)} placeholder="食品级 PP 5 可微波" /></label>
      {sample.trim() && <p className="mono mute">{hits.length ? hits.map((h) => `“${h.text}” → ${h.point === null ? a.wholeTopic : `#${h.point}`}`).join(' · ') : '—'}</p>}
    </>
  );
}

const show = (v: unknown, empty: string) => (v === undefined || v === null || v === '' ? empty : typeof v === 'string' ? v : JSON.stringify(v));
export function ChangeList({ changes }: { changes: Change[] }) {
  const a = useA();
  if (!changes.length) return <p className="mute">{a.noChanges}</p>;
  return (
    <ol className="admdiff">{changes.slice(0, 200).map((c) => (
      <li key={c.path}>
        <code>{c.path}</code>
        <del title={a.before}>{show(c.before, a.empty)}</del>
        <ins title={a.after}>{show(c.after, a.empty)}</ins>
      </li>
    ))}</ol>
  );
}
