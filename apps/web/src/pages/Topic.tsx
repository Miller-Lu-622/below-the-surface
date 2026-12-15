import { useParams } from 'react-router';
import { Crumbs, L, Loading, Md, Problem, st, Tail, Tile, useTitle, vt } from '../components/ui';
import { fill, useLang, useT } from '../i18n';
import { FIG } from '../lib/figures';
import { useCatalog, useReveal, useTopic } from '../lib/hooks';

export function TopicPage() {
  const { id = '' } = useParams();
  const t = useT();
  const { lang } = useLang();
  const { data, error } = useTopic(id);
  const { data: cat } = useCatalog();
  const { track, isShown, reveal, revealAll } = useReveal(`${id}-${lang}`);
  useTitle(data?.topic[lang].title);

  if (error) return <Problem error={error} />;
  if (!data || !cat) return <Loading />;
  const { topic, prev, next } = data;
  const x = topic[lang];
  const field = cat.fields.find((f) => f._id === topic.field)!;
  const sib = cat.topics.filter((o) => o.field === topic.field);
  const keys = x.hidden.map((_, i) => `${topic._id}:${i}`);
  const minutes = cat.topics.find((o) => o._id === topic._id)?.[lang].minutes ?? 2;

  return (
    <>
      <section className="band zs" style={{ paddingBottom: 28 }}>
        <div className="wrap">
          <Crumbs trail={[[field[lang].title, `/fields/${field._id}`]]} />
          <h1 style={{ ...vt(`tt-${topic._id}`), maxWidth: '22ch' }}>{x.title}</h1>
          <p className="lede">{x.summary}</p>
          <div className="ameta">
            <span>{t.upd} <b>{topic.updated}</b></span>
            <span>{fill(t.min, { m: minutes })}</span>
            <span>{fill(t.nstd, { n: x.standards.length })}</span>
            <span>{fill(t.nhid, { n: x.hidden.length })}</span>
          </div>
        </div>
      </section>
      <section className="band zr" style={{ paddingTop: 12 }}>
        <div className="wrap art">
          <div className="sheet">
            <div className="concl" style={{ marginTop: 0 }}><b>{t.concl}</b><p>{x.bottomLine}</p></div>
            <div className="st">
              <section className="sec" style={st(0)}>
                <h2>{t.stdH}</h2>
                <div className="card tablewrap">
                  <table className="stack">
                    <thead><tr>{t.th.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                    <tbody>{x.standards.map((s) => (
                      <tr key={s.mark}><td data-l={t.th[0]}>{s.mark}</td><td data-l={t.th[1]}>{s.meaning}</td><td data-l={t.th[2]}>{s.verify}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
              </section>
              {topic.figure && FIG[topic.figure] && (
                // figures are trusted, locally authored code that escapes its own text
                <section className="sec" style={st(1)} dangerouslySetInnerHTML={{ __html: FIG[topic.figure](lang) }} />
              )}
              <section className="sec" style={st(2)}>
                <div className="sechd"><h2>{t.hidH}</h2><button type="button" className="rvall" onClick={() => revealAll(keys)}>{t.revealAll}</button></div>
                <ul className="hid">
                  {x.hidden.map((h, i) => {
                    const k = keys[i];
                    return (
                      <li key={k} ref={track(k)} tabIndex={0} className={`${h.critical ? 'hot ' : ''}rv${isShown(k) ? ' seen' : ''}`}
                        onClick={() => reveal(k)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), reveal(k))}>
                        <div><b>{h.lead}</b><span className="rd"><Md text={h.text} /></span></div>
                      </li>
                    );
                  })}
                </ul>
              </section>
              {x.why.length > 0 && (
                <section className="sec why" style={st(3)}>
                  <h2>{t.whyH}</h2>
                  {x.why.map((w) => <div key={w.heading}><h3>{w.heading}</h3><p><Md text={w.body} /></p></div>)}
                </section>
              )}
              <section className="sec src" style={st(4)}>
                <b>{t.srcH}</b>
                <ol>{topic.sources.map((s) => <li key={s.en}>{s.url ? <a href={s.url} rel="noopener noreferrer">{s[lang]}</a> : s[lang]}</li>)}</ol>
              </section>
            </div>
            <nav className="pn">
              {prev ? <L to={`/topics/${prev._id}`}><span>← {t.prev}</span>{prev[lang]}</L> : <span />}
              {next && <L to={`/topics/${next._id}`}><span>{t.next} →</span>{next[lang]}</L>}
            </nav>
          </div>
          <aside className="side glass">
            <h3><Tile name={field._id} size="sm" vtName={`ic-${field._id}`} />{t.inCat}</h3>
            <nav>{sib.map((o) => <L key={o._id} to={`/topics/${o._id}`} aria-current={o._id === topic._id ? 'page' : undefined}>{o[lang].title}</L>)}</nav>
          </aside>
        </div>
      </section>
      <Tail />
    </>
  );
}
