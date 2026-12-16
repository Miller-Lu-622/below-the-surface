import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { L } from '../components/ui';
import { useLang } from '../i18n';
import { adminHref, Failed, when } from './Admin';
import { admin, AdminError } from './api';
import { ChangeList } from './Editor';
import { useA } from './strings';

/** Every saved version of a topic: who, when, why, what changed, and restore. */
export function History({ id }: { id: string }) {
  const a = useA();
  const { lang } = useLang();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const list = useQuery({ queryKey: ['admin', 'revisions', id], queryFn: () => admin.revisions(id) });
  const pick = params.has('rev') ? Number(params.get('rev')) : list.data?.[0]?.rev;
  const one = useQuery({ queryKey: ['admin', 'revision', id, pick], queryFn: () => admin.revision(id, pick!), enabled: pick !== undefined });
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  if (list.error) return <Failed error={list.error} />;
  if (!list.data) return <p className="mute">{a.loading}</p>;
  const latest = list.data[0]?.rev;

  async function restore() {
    if (pick === undefined) return;
    setMsg(null);
    try {
      const r = await admin.restore(id, pick, { rev: latest, note: note.trim() });
      setMsg(r.unchanged ? a.unchanged : a.restored(r.rev));
      setNote('');
      await qc.invalidateQueries({ queryKey: ['admin'] });
      if (admin.mode === 'live') await qc.invalidateQueries({ queryKey: ['catalog'] });
      if (!r.unchanged) setParams({ view: 'history', id, rev: String(r.rev) });
    } catch (e) { setMsg(e instanceof AdminError ? e.message : a.failed); }
  }

  return (
    <div className="admedit">
      <div className="admhead">
        <L to={adminHref({ view: 'topics' })}>{a.back}</L>
        <h1>{a.history} · {id}</h1>
        <span className="acts"><L to={adminHref({ view: 'edit', id })}>{a.edit}</L></span>
      </div>
      {!list.data.length ? <p className="mute">{a.noHistory}</p> : (
        <div className="admcols hist">
          <ol className="admrevs">{list.data.map((r) => (
            <li key={r.rev}>
              <button type="button" aria-current={r.rev === pick} onClick={() => setParams({ view: 'history', id, rev: String(r.rev) })}>
                <b>r{r.rev}</b> {a.action[r.action]} <span className="mute">· {r.by.name} · {when(r.at, lang)}</span>
                {r.note && <q>{r.note}</q>}
                {r.changed.length > 0 && <small className="mono">{r.changed.join(', ')}</small>}
              </button>
            </li>
          ))}</ol>
          <section className="card admcard">
            {one.error ? <Failed error={one.error} /> : !one.data ? <p className="mute">{a.loading}</p> : (
              <>
                <h2>{a.rev} {one.data.revision.rev} · {a.action[one.data.revision.action]}</h2>
                {one.data.changes.length ? <ChangeList changes={one.data.changes} /> : <p className="mute">{a.diffNone}</p>}
                {one.data.revision.doc && one.data.revision.rev !== latest && (
                  <div className="admrow restore">
                    <input placeholder={a.restoreNote} aria-label={a.restoreNote} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
                    <button type="button" className="btn" onClick={() => void restore()}>{a.restore}</button>
                  </div>
                )}
                {msg && <p role="status" className="mute">{msg}</p>}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
