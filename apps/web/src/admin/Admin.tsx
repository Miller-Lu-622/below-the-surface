import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import type { RevisionMeta } from '@bts/shared';
import { L, Tile, useTitle } from '../components/ui';
import { useLang } from '../i18n';
import { useCatalog } from '../lib/hooks';
import { admin, AdminError } from './api';
import { Editor } from './Editor';
import { History } from './History';
import { setSession, takeNotice, useSession, type AdminRole, type AdminUser } from './session';
import { useA } from './strings';
import './admin.css';

export const adminHref = (p: Record<string, string>) => `/admin?${new URLSearchParams(p)}`;

/** Admin entry: one prerendered page; the view lives in the query string so every view reloads on GitHub Pages. */
export default function Admin() {
  const a = useA();
  const session = useSession();
  const [params] = useSearchParams();
  useTitle(a.title);
  if (!session) return <Login />;
  const view = params.get('view') ?? 'topics';
  const id = params.get('id') ?? '';
  let body: ReactNode;
  if (view === 'edit' && id) body = <Editor key={id} id={id} isNew={params.has('new')} field={params.get('field') ?? ''} />;
  else if (view === 'history' && id) body = <History key={id} id={id} />;
  else if (view === 'log') body = <Log />;
  else if (view === 'users') body = <Users />;
  else if (view === 'account') body = <Account />;
  else body = <TopicList />;
  return <Shell view={view}>{body}</Shell>;
}

function Shell({ view, children }: { view: string; children: ReactNode }) {
  const a = useA();
  const s = useSession()!;
  const qc = useQueryClient();
  const tab = (v: string, label: string) => <L className={view === v || (v === 'topics' && (view === 'edit' || view === 'history')) ? 'on' : ''} to={adminHref({ view: v })}>{label}</L>;
  return (
    <div className="adm">
      <header className="admbar">
        <b>{a.title}</b>
        <nav aria-label={a.title}>{tab('topics', a.nav.topics)}{tab('log', a.nav.log)}{s.user.role === 'admin' && !s.sandbox && tab('users', a.nav.users)}{!s.sandbox && tab('account', a.nav.account)}</nav>
        <span className="who">{s.user.name} · {a.role[s.user.role]}{s.sandbox && <em className="sbx">{a.sandboxH}</em>}</span>
        {s.sandbox && <button type="button" className="lnk" onClick={() => { if (confirm(a.resetConfirm)) { admin.reset(); void qc.invalidateQueries({ queryKey: ['admin'] }); } }}>{a.resetSandbox}</button>}
        <button type="button" className="lnk" onClick={() => setSession(null)}>{a.signOut}</button>
      </header>
      {s.sandbox && <p className="admnote">{a.sandboxP}</p>}
      {children}
    </div>
  );
}

function Login() {
  const a = useA();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(takeNotice() === 'expired' ? a.expired : null);
  const sandbox = admin.mode === 'sandbox';
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try { setSession(await admin.login(email, password)); }
    catch (x) { setErr(x instanceof AdminError ? x.message : a.failed); }
    finally { setBusy(false); }
  }
  return (
    <div className="adm admlogin">
      <h1>{a.title}</h1>
      {sandbox ? (
        <div className="card admcard">
          <h2>{a.sandboxH}</h2>
          <p>{a.sandboxP}</p>
          <button type="button" className="btn" onClick={() => void admin.login('', '').then((s) => setSession(s))}>{a.enterSandbox}</button>
        </div>
      ) : (
        <form className="card admcard" onSubmit={submit}>
          <p className="mute">{a.liveP}</p>
          <label>{a.email}<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label>{a.password}<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          {err && <p className="admerr" role="alert">{err}</p>}
          <button type="submit" className="btn" disabled={busy}>{busy ? a.signingIn : a.signIn}</button>
        </form>
      )}
    </div>
  );
}

function TopicList() {
  const a = useA();
  const { lang } = useLang();
  const { data: cat } = useCatalog();
  const { data: topics, error } = useQuery({ queryKey: ['admin', 'list'], queryFn: () => admin.list() });
  const { data: log } = useQuery({ queryKey: ['admin', 'log', 8], queryFn: () => admin.log(8) });
  const [q, setQ] = useState('');
  const [field, setField] = useState('');
  const [newId, setNewId] = useState('');
  const [newField, setNewField] = useState('');
  const [, setParams] = useSearchParams();
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (topics ?? [])
      .filter((t) => (!field || t.field === field) && (!s || t._id.includes(s) || t.en.title.toLowerCase().includes(s) || t.zh.title.includes(s)))
      .sort((x, y) => x.field.localeCompare(y.field) || x.order - y.order);
  }, [topics, q, field]);
  if (error) return <Failed error={error} />;
  if (!topics || !cat) return <p className="mute">{a.loading}</p>;
  const fieldName = (id: string) => cat.fields.find((f) => f._id === id)?.[lang].title ?? id;
  const slugOk = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(newId) && !topics.some((t) => t._id === newId);
  return (
    <div className="admgrid">
      <section>
        <div className="admtools">
          <input type="search" placeholder={a.search} aria-label={a.search} value={q} onChange={(e) => setQ(e.target.value)} />
          <select aria-label={a.field} value={field} onChange={(e) => setField(e.target.value)}>
            <option value="">{a.allFields}</option>
            {cat.fields.map((f) => <option key={f._id} value={f._id}>{f[lang].title}</option>)}
          </select>
        </div>
        <div className="card tablewrap" tabIndex={0} role="region" aria-label={a.nav.topics}>
          <table className="admtable">
            <thead><tr><th>{a.cols.topic}</th><th>{a.cols.field}</th><th>{a.cols.points}</th><th>{a.cols.evidence}</th><th>{a.cols.updated}</th><th /></tr></thead>
            <tbody>{rows.map((t) => (
              <tr key={t._id}>
                <td><L to={adminHref({ view: 'edit', id: t._id })}>{t[lang].title}</L><small>{t._id}</small></td>
                <td><span className="admfield"><Tile name={t.field} size="sm" />{fieldName(t.field)}</span></td>
                <td>{t[lang].hiddenCount}</td>
                <td className="mono">{t.evidence.checked} / {t.evidence.cited} / {t.evidence.open}</td>
                <td className="mono">{t.updated}</td>
                <td className="acts"><L to={adminHref({ view: 'history', id: t._id })}>{a.history}</L></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
      <aside>
        <form className="card admcard" onSubmit={(e) => { e.preventDefault(); if (slugOk && newField) setParams({ view: 'edit', id: newId, new: '1', field: newField }); }}>
          <h2>{a.newTopic}</h2>
          <label>{a.newId}<input value={newId} onChange={(e) => setNewId(e.target.value.toLowerCase())} pattern="[a-z0-9]+(-[a-z0-9]+)*" /></label>
          <label>{a.field}<select required value={newField} onChange={(e) => setNewField(e.target.value)}><option value="" />{cat.fields.map((f) => <option key={f._id} value={f._id}>{f[lang].title}</option>)}</select></label>
          <button type="submit" className="btn ghost" disabled={!slugOk || !newField}>{a.create}</button>
        </form>
        <div className="card admcard">
          <h2>{a.nav.log}</h2>
          <LogList items={log ?? []} />
        </div>
      </aside>
    </div>
  );
}

export function LogList({ items }: { items: RevisionMeta[] }) {
  const a = useA();
  const { lang } = useLang();
  if (!items.length) return <p className="mute">{a.noHistory}</p>;
  return (
    <ol className="admlog">{items.map((r) => (
      <li key={`${r.topicId}:${r.rev}`}>
        <L to={adminHref({ view: 'history', id: r.topicId, rev: String(r.rev) })}><b>{r.topicId}</b> · r{r.rev} {a.action[r.action]}</L>
        <span className="mute"> {a.by} {r.by.name} · {when(r.at, lang)}</span>
        {r.note && <q>{r.note}</q>}
        {r.changed.length > 0 && <small className="mono">{r.changed.join(', ')}</small>}
      </li>
    ))}</ol>
  );
}

export const when = (iso: string, lang: string) => (iso.startsWith('1970') ? '—' : new Date(iso).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-NZ', { dateStyle: 'medium', timeStyle: 'short' }));

function Log() {
  const a = useA();
  const { data, error } = useQuery({ queryKey: ['admin', 'log', 100], queryFn: () => admin.log(100) });
  if (error) return <Failed error={error} />;
  return <section className="card admcard"><h2>{a.nav.log}</h2>{data ? <LogList items={data} /> : <p className="mute">{a.loading}</p>}</section>;
}

const randomPassword = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('').replace(/(.{4})(?!$)/g, '$1-');

function Users() {
  const a = useA();
  const { lang } = useLang();
  const me = useSession()!;
  const qc = useQueryClient();
  const { data, error } = useQuery({ queryKey: ['admin', 'users'], queryFn: () => admin.users() });
  const [draft, setDraft] = useState({ email: '', name: '', role: 'editor' as AdminRole, password: '' });
  const [msg, setMsg] = useState<string | null>(null);
  if (me.user.role !== 'admin') return <p>{a.adminsOnly}</p>;
  if (error) return <Failed error={error} />;
  const run = async (f: () => Promise<unknown>) => {
    setMsg(null);
    try { await f(); setMsg(a.userSaved); await qc.invalidateQueries({ queryKey: ['admin', 'users'] }); }
    catch (x) { setMsg(x instanceof AdminError ? x.message : a.failed); }
  };
  const patch = (u: AdminUser, p: Parameters<typeof admin.updateUser>[1]) => run(() => admin.updateUser(u.email, p));
  return (
    <div className="admgrid">
      <section className="card tablewrap" tabIndex={0} role="region" aria-label={a.usersH}>
        <table className="admtable">
          <thead><tr><th>{a.email}</th><th>{a.name}</th><th>{a.role.admin} / {a.role.editor}</th><th>{a.disabled}</th><th>{a.lastLogin}</th><th /></tr></thead>
          <tbody>{(data ?? []).map((u) => (
            <tr key={u.email}>
              <td className="mono">{u.email}</td>
              <td>{u.name}</td>
              <td><select aria-label={`${u.email} role`} value={u.role} onChange={(e) => void patch(u, { role: e.target.value as AdminRole })}><option value="editor">{a.role.editor}</option><option value="admin">{a.role.admin}</option></select></td>
              <td><input type="checkbox" aria-label={`${u.email} ${a.disabled}`} checked={u.disabled} onChange={(e) => void patch(u, { disabled: e.target.checked })} /></td>
              <td className="mono">{u.lastLoginAt ? when(u.lastLoginAt, lang) : a.never}</td>
              <td className="acts"><button type="button" className="lnk" onClick={() => { const pw = prompt(a.setPw, randomPassword()); if (pw) void patch(u, { password: pw }); }}>{a.setPw}</button></td>
            </tr>
          ))}</tbody>
        </table>
      </section>
      <aside>
        <form className="card admcard" onSubmit={(e) => { e.preventDefault(); void run(async () => { await admin.createUser(draft); setDraft({ email: '', name: '', role: 'editor', password: '' }); }); }}>
          <h2>{a.addUser}</h2>
          <label>{a.email}<input type="email" required value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} /></label>
          <label>{a.name}<input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          <label>{a.role.admin} / {a.role.editor}<select value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value as AdminRole })}><option value="editor">{a.role.editor}</option><option value="admin">{a.role.admin}</option></select></label>
          <label>{a.tempPw}
            <span className="admrow"><input required minLength={12} value={draft.password} onChange={(e) => setDraft({ ...draft, password: e.target.value })} /><button type="button" className="btn ghost sm" onClick={() => setDraft({ ...draft, password: randomPassword() })}>{a.generate}</button></span>
          </label>
          <button type="submit" className="btn">{a.add}</button>
          {msg && <p role="status" className="mute">{msg}</p>}
        </form>
      </aside>
    </div>
  );
}

function Account() {
  const a = useA();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form className="card admcard narrow" onSubmit={async (e) => {
      e.preventDefault();
      try { await admin.changePassword(cur, next); setMsg(a.pwChanged); setCur(''); setNext(''); }
      catch (x) { setMsg(x instanceof AdminError ? x.message : a.failed); }
    }}>
      <h2>{a.accountH}</h2>
      <label>{a.currentPw}<input type="password" autoComplete="current-password" required value={cur} onChange={(e) => setCur(e.target.value)} /></label>
      <label>{a.newPw}<input type="password" autoComplete="new-password" required minLength={12} value={next} onChange={(e) => setNext(e.target.value)} /></label>
      <button type="submit" className="btn">{a.changePw}</button>
      {msg && <p role="status" className="mute">{msg}</p>}
    </form>
  );
}

export function Failed({ error }: { error: unknown }) {
  const a = useA();
  return <p className="admerr" role="alert">{a.failed}: {error instanceof Error ? error.message : String(error)}</p>;
}
