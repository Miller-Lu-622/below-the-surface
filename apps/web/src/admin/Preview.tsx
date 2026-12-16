import { statusOf, tally, type Lang, type Topic } from '@bts/shared';
import { Md, Tile } from '../components/ui';
import { fill } from '../i18n';
import strings from '../i18n/strings.json';

/**
 * The draft as readers will see it, in either language, using the public topic page's markup and
 * styles. Every hidden point is shown uncovered, with its evidence status.
 */
export function Preview({ topic, lang, fieldTitle }: { topic: Topic; lang: Lang; fieldTitle: string }) {
  const t = strings[lang];
  const x = topic[lang];
  const ev = tally(topic.evidence);
  return (
    <article className="admprev" lang={lang === 'zh' ? 'zh-CN' : 'en'}>
      <p className="crumbs"><Tile name={topic.field} size="sm" /> {fieldTitle}</p>
      <h1>{x.title || '—'}</h1>
      <p className="lede">{x.summary}</p>
      <div className="ameta">
        <span>{t.upd} <b>{topic.updated}</b></span>
        <span>{fill(t.nstd, { n: x.standards.length })}</span>
        <span>{fill(t.nhid, { n: x.hidden.length })}</span>
        <span className={`evm${ev.checked ? '' : ' none'}`}>{ev.checked ? fill(t.evSum, { c: ev.checked, n: x.hidden.length }) : fill(t.evSumNone, { s: ev.cited, n: x.hidden.length })}</span>
      </div>
      <div className="concl"><b>{t.concl}</b><p>{x.bottomLine}</p></div>
      <section className="sec">
        <h2>{t.stdH}</h2>
        <table className="stack">
          <thead><tr>{t.th.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{x.standards.map((s, i) => <tr key={i}><td data-l={t.th[0]}>{s.mark}</td><td data-l={t.th[1]}>{s.meaning}</td><td data-l={t.th[2]}>{s.verify}</td></tr>)}</tbody>
        </table>
      </section>
      <section className="sec">
        <h2>{t.hidH}</h2>
        <ul className="hid">{x.hidden.map((h, i) => {
          const e = topic.evidence[i];
          const st = statusOf(e);
          return (
            <li key={i} className={`${h.critical ? 'hot ' : ''}seen`}>
              <div>
                <b>{h.lead}</b> <span><Md text={h.text} /></span>
                <small className={`ev ev-${st}`}>{e?.refs.map((r) => <a key={r}>[{r + 1}]</a>)}<span>{st === 'checked' ? fill(t.evChecked, { d: e!.checked! }) : st === 'cited' ? t.evCited : t.evOpen}</span></small>
              </div>
            </li>
          );
        })}</ul>
      </section>
      {x.why.length > 0 && (
        <section className="sec why">
          <h2>{t.whyH}</h2>
          {x.why.map((w, i) => <div key={i}><h3>{w.heading}</h3><p><Md text={w.body} /></p></div>)}
        </section>
      )}
      <section className="sec src">
        <b>{t.srcH}</b>
        <ol>{topic.sources.map((s, n) => <li key={n}><i className={`kind k-${s.kind}`}>{t.kinds[s.kind]}</i>{s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s[lang]}</a> : s[lang]}</li>)}</ol>
      </section>
    </article>
  );
}
