import { useMemo, useState } from 'react';
import { Navigate, useParams } from 'react-router';
import { groupByInitial } from '@bts/shared';
import { SituationCard, TopicRow } from '../components/cards';
import { Band, Crumbs, L, Loading, Problem, st, Tail, Tile, useTitle, vt } from '../components/ui';
import { useLang, useLangPath, useT } from '../i18n';
import { reduced, useCatalog, useDebounced, useStandards, useThings } from '../lib/hooks';

export function FieldPage() {
  const { id } = useParams();
  const { lang } = useLang();
  const { data: cat, error } = useCatalog();
  const f = cat?.fields.find((x) => x._id === id);
  useTitle(f?.[lang].title);
  if (error) return <Problem error={error} />;
  if (!cat) return <Loading />;
  if (!f) return <Problem error={{ status: 404 }} />;
  return (
    <>
      <Band className="zs">
        <Crumbs trail={[[f[lang].title]]} />
        <div className="chead"><Tile name={f._id} size="lg" vtName={`ic-${f._id}`} /><div><h1 style={vt(`ct-${f._id}`)}>{f[lang].title}</h1><p className="lede">{f[lang].description}</p></div></div>
      </Band>
      <Band className="zr"><div className="tlist st">{cat.topics.filter((x) => x.field === f._id).map((x, i) => <TopicRow key={x._id} t={x} i={i} />)}</div></Band>
      <Tail />
    </>
  );
}

export function SituationsPage() {
  const t = useT();
  const { data: cat, error } = useCatalog();
  useTitle(t.sitH);
  if (error) return <Problem error={error} />;
  if (!cat) return <Loading />;
  return (
    <>
      <Band className="zs"><Crumbs trail={[[t.sitH]]} /><h1>{t.sitH}</h1><p className="lede">{t.sitP}</p></Band>
      <Band className="zr" style={{ paddingTop: 8 }}><div className="scards st">{cat.situations.map((s, i) => <SituationCard key={s._id} s={s} cat={cat} i={i} />)}</div></Band>
      <Tail />
    </>
  );
}

export function SituationPage() {
  const { id } = useParams();
  const t = useT();
  const { lang } = useLang();
  const { data: cat, error } = useCatalog();
  const s = cat?.situations.find((x) => x._id === id);
  useTitle(s?.[lang].title);
  if (error) return <Problem error={error} />;
  if (!cat) return <Loading />;
  if (!s) return <Problem error={{ status: 404 }} />;
  const topics = s.topics.map((tid) => cat.topics.find((x) => x._id === tid)!).filter(Boolean);
  return (
    <>
      <Band className="zs">
        <Crumbs trail={[[t.sitH, '/situations']]} />
        <div className="chead"><Tile name={s.icon} size="lg" /><div><h1 style={vt(`sc-${s._id}`)}>{s[lang].title}</h1><p className="lede">{s[lang].description}</p></div></div>
      </Band>
      <Band className="zr"><div className="tlist st">{topics.map((x, i) => <TopicRow key={x._id} t={x} i={i} field={cat.fields.find((f) => f._id === x.field)} />)}</div></Band>
      <Tail />
    </>
  );
}

export function ThingsPage() {
  const t = useT();
  const { lang } = useLang();
  const [q, setQ] = useState('');
  const { data, error } = useThings();
  useTitle(t.thgH);
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const rows = (data ?? []).filter((r) => !needle || `${r.thing} ${r.topicTitle}`.toLowerCase().includes(needle));
    return groupByInitial(rows, lang);
  }, [data, q, lang]);
  if (error) return <Problem error={error} />;
  return (
    <>
      <Band className="zs">
        <Crumbs trail={[[t.thgH]]} />
        <h1>{t.thgH}</h1><p className="lede">{t.thgP}</p>
        <div className="sbar" style={{ marginTop: 28 }}><input type="search" placeholder={t.thgF} aria-label={t.thgF} autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <nav className="azn" aria-label="A–Z">
          {groups.map(([k]) => <a key={k} href={`#az-${k}`} onClick={(e) => { e.preventDefault(); document.getElementById(`az-${k}`)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }); }}>{k}</a>)}
        </nav>
      </Band>
      <Band className="zr" style={{ paddingTop: 8 }}>
        {!data ? <p className="mute">…</p> : groups.length === 0 ? <p className="mute">{t.noRes}</p> : groups.map(([k, rows]) => (
          <div className="azg" id={`az-${k}`} key={k}>
            <h3>{k}</h3>
            <div className="things">{rows.map((r) => <L key={r.thing + r.topicId} className="thing glass" to={`/topics/${r.topicId}`}><b>{r.thing}</b><span>{r.topicTitle}</span></L>)}</div>
          </div>
        ))}
      </Band>
      <Tail />
    </>
  );
}

export function StandardsPage() {
  const t = useT();
  const { lang } = useLang();
  const [q, setQ] = useState('');
  const query = useDebounced(q, 150);
  const { data: cat } = useCatalog();
  const { data, error } = useStandards(query);
  useTitle(t.idxH);
  if (error) return <Problem error={error} />;
  const byField = (cat?.fields ?? []).map((f) => [f, (data ?? []).filter((r) => r.field === f._id)] as const).filter(([, rows]) => rows.length);
  return (
    <>
      <Band className="zs">
        <Crumbs trail={[[t.idxH]]} />
        <h1>{t.idxH}</h1><p className="lede">{t.idxP}</p>
        <div className="sbar" style={{ marginTop: 28 }}><input type="search" placeholder={t.search} aria-label={t.search} autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </Band>
      <Band className="zr" style={{ paddingTop: 8 }}>
        {data && byField.length === 0 && <p className="mute">{t.none}</p>}
        {byField.map(([f, rows], i) => (
          <div className="sgroup" key={f._id} style={st(i)}>
            <h3><Tile name={f._id} size="sm" />{f[lang].title}</h3>
            <div className="card tablewrap">
              <table className="stack">
                <thead><tr><th>{t.th[0]}</th><th>{t.th[1]}</th><th>{t.topicCol}</th></tr></thead>
                <tbody>{rows.map((r, j) => (
                  <tr key={r.topicId + j}><td data-l={t.th[0]}>{r.mark}</td><td data-l={t.th[1]}>{r.meaning}</td><td data-l={t.topicCol}><L to={`/topics/${r.topicId}`}>{r.topicTitle}</L></td></tr>
                ))}</tbody>
              </table>
            </div>
          </div>
        ))}
      </Band>
      <Tail />
    </>
  );
}

/** Old single-page links (#nasal-rinse, #food, #things) still land in the right place. */
export function Resolve() {
  const { '*': slug = '' } = useParams();
  const { data: cat } = useCatalog();
  const lp = useLangPath();
  const s = slug.replace(/^\//, '');
  const Go = ({ to }: { to: string }) => <Navigate replace to={lp(to)} />;
  if (['standards', 'things', 'situations', 'architecture'].includes(s)) return <Go to={`/${s}`} />;
  if (!cat) return <Loading />;
  if (cat.fields.some((f) => f._id === s)) return <Go to={`/fields/${s}`} />;
  if (cat.situations.some((x) => x._id === s)) return <Go to={`/situations/${s}`} />;
  if (cat.topics.some((x) => x._id === s)) return <Go to={`/topics/${s}`} />;
  if (!s || ['find', 'fields', 'sit'].includes(s)) return <Go to={"/"} />;
  return <Problem error={{ status: 404 }} />;
}
