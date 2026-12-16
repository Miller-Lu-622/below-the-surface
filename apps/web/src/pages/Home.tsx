import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { FieldCard, SituationCard } from '../components/cards';
import { Lamp, Snow } from '../components/Lamp';
import { SEARCH, useUI } from '../components/Layout';
import { L, Loading, Problem, st, Tile, useTitle } from '../components/ui';
import { fill, useLang, useT } from '../i18n';
import { boot, reduced, useCatalog, useInsights, useReveal } from '../lib/hooks';
import { useSeen } from '../lib/progress';

function CountUp({ n }: { n: number }) {
  // prerendered pages already show the number: animate only when the page is rendered in the browser
  const [still] = useState(() => typeof window === 'undefined' || reduced || boot.hydrating);
  const [v, setV] = useState(still ? n : 0);
  useEffect(() => {
    if (still) { setV(n); return; }
    const t0 = performance.now();
    let raf = 0;
    const f = (t: number) => { const k = Math.min(1, (t - t0) / 1100); setV(Math.round(n * (1 - (1 - k) ** 3))); if (k < 1) raf = requestAnimationFrame(f); };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [n, still]);
  return <>{v}</>;
}

export function Home() {
  const t = useT();
  const { lang } = useLang();
  const { data: cat, error } = useCatalog();
  const { data: top } = useInsights();
  const seen = useSeen();
  const { openSearch, openDiscover } = useUI();
  const { track, isShown } = useReveal(`home-${lang}`);
  const find = useRef<HTMLElement>(null);
  useTitle();

  if (error) return <Problem error={error} />;
  if (!cat) return <Loading />;
  const fresh = cat.topics.filter((x) => x.recent);
  const fieldName = (id: string) => cat.fields.find((f) => f._id === id)?.[lang].title ?? '';

  return (
    <>
      <section className="band uvh">
        <div className="wrap heroG">
          <div>
            <p className="kicker">{t.kick}</p>
            <h1>{t.h1}</h1>
            <p className="lede">{t.lede}</p>
            <div className="stats">
              <div><b><CountUp n={cat.fields.length} /></b><span>{t.st[0]}</span></div>
              <div><b><CountUp n={cat.totals.topics} /></b><span>{t.st[1]}</span></div>
              <div><b className="r"><CountUp n={cat.totals.hidden[lang]} /></b><span>{t.st[2]}</span></div>
              <div><b className="v">{seen.size}</b><span>{t.st[3]}</span></div>
            </div>
            <div className="cta">
              <button type="button" className="btn" onClick={openDiscover}>{t.discBtn} <span aria-hidden="true">→</span></button>
              <button type="button" className="btn ghost" onClick={() => find.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' })}>{t.browse}</button>
              <L className="btn ghost" to="/scan">{t.scanBtn}</L>
            </div>
          </div>
          <div><Lamp /></div>
        </div>
      </section>

      <section className="band zf" id="find" ref={find}>
        <div className="wrap">
          <div className="head"><h2>{t.findH}</h2><p>{t.findP}</p></div>
          <button type="button" className="spill glass" onClick={openSearch}><span className="ic">{SEARCH}</span><span>{t.sPh}</span><kbd>⌘K</kbd></button>
          <div className="find st">
            {t.find.map((f, i) => {
              const to = f[3] === '#fields' ? '/#fields' : f[3].replace('#', '/');
              const inner = <><Tile name={f[0]} size="sm" /><b>{f[1]}</b><span>{f[2]}</span></>;
              return f[3] === '#fields'
                ? <a key={f[1]} className="ftile glass" href="#fields" style={st(i)} onClick={(e) => { e.preventDefault(); document.getElementById('fields')?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }); }}>{inner}</a>
                : <L key={f[1]} className="ftile glass" to={to} style={st(i)}>{inner}</L>;
            })}
          </div>
        </div>
      </section>

      <section className="band z1" id="fields">
        <div className="wrap">
          <div className="head"><h2>{t.fieldsH}</h2><p>{t.fieldsP}</p></div>
          <div className="cats st">
            {cat.fields.map((f, i) => <FieldCard key={f._id} f={f} cat={cat} i={i} shown={isShown(`field-${f._id}`)} track={track(`field-${f._id}`)} />)}
          </div>
        </div>
      </section>

      <section className="band z1b" id="sit">
        <div className="wrap">
          <div className="head"><h2>{t.sitH}</h2><p>{t.sitP}</p></div>
          <div className="scards st">{cat.situations.map((s, i) => <SituationCard key={s._id} s={s} cat={cat} i={i} />)}</div>
        </div>
      </section>

      <section className="band z2">
        <div className="wrap">
          <div className="head"><h2>{t.newH}</h2></div>
          <div className="newg st">
            {fresh.map((x, i) => (
              <L key={x._id} className="nw glass" to={`/topics/${x._id}`} style={st(i)}>
                <span className="f"><Tile name={x.field} size="sm" />{fieldName(x.field)}</span>
                <h3>{x[lang].title}</h3><p>{x[lang].summary}</p>
              </L>
            ))}
          </div>
        </div>
      </section>

      <section className="band z3">
        <Snow />
        <div className="wrap two">
          <div>
            <h2>{t.methH}</h2>
            <ul className="method">{t.meth.map((m) => <li className="dglass" key={m[0]}><b>{m[0]}</b><span>{m[1]}</span></li>)}</ul>
            <p className="evsite">{fill(t.evSite, { c: cat.totals.evidence.checked, s: cat.totals.evidence.cited, o: cat.totals.evidence.open })}</p>
          </div>
          <div>
            <h2>{t.yourH}</h2>
            <div className="dglass yourbox">
              <p className="big"><b>{seen.size}</b> / {cat.totals.hidden[lang]}</p>
              <p className="mute">{fill(t.yourP, { sync: api.mode === 'live' ? t.yourSync : '' })}</p>
              <button type="button" className="btn" onClick={openDiscover}>{t.discBtn} <span aria-hidden="true">→</span></button>
            </div>
            {top && top.length > 0 && (
              <>
                <h2 style={{ marginTop: 40 }}>{t.topH}</h2>
                <p className="mute" style={{ marginTop: 6 }}>{t.topP}</p>
                <ol className="method toplist">
                  {top.map((r) => (
                    <li className="dglass" key={r.key}>
                      <b><L to={`/topics/${r.topicId}`} style={{ color: 'inherit' }}>{r.lead}</L></b>
                      <span>{r.topicTitle} · {fill(t.readers, { n: r.count })}</span>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
