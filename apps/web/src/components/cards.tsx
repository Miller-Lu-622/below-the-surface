import type { Catalog, Field, Situation, TopicSummary } from '@bts/shared';
import { fill, useLang, useT } from '../i18n';
import { L, Redact, st, Tile, vt } from './ui';

export function TopicRow({ t, i, field }: { t: TopicSummary; i: number; field?: Field }) {
  const s = useT();
  const { lang } = useLang();
  const x = t[lang];
  return (
    <L className="trow glass" to={`/topics/${t._id}`} style={st(i)}>
      <div>
        {field && <span className="fld">{field[lang].title}</span>}
        <h3 style={vt(`tt-${t._id}`)}>{x.title}</h3>
        <p>{x.summary}</p>
        <div className="meta"><b>{x.criticalCount}</b> {s.over} · {fill(s.min, { m: x.minutes })}</div>
      </div>
      <div className="ticker">{x.marks.map((m) => <span className="chip" key={m}>{m}</span>)}</div>
      <span className="arrow" aria-hidden="true">→</span>
    </L>
  );
}

export function SituationCard({ s, cat, i }: { s: Situation; cat: Catalog; i: number }) {
  const t = useT();
  const { lang } = useLang();
  const title = (id: string) => cat.topics.find((x) => x._id === id)?.[lang].title;
  return (
    <L className="scard glass" to={`/situations/${s._id}`} style={st(i)}>
      <div className="row1"><Tile name={s.icon} size="sm" /><span className="n">{s.topics.length} {t.topics}</span></div>
      <h3 style={vt(`sc-${s._id}`)}>{s[lang].title}</h3>
      <p>{s[lang].description}</p>
      <ul className="eg">{s.topics.slice(0, 3).map((id) => <li key={id}>{title(id)}</li>)}</ul>
      <span className="go">{t.sitOpen} <span aria-hidden="true">→</span></span>
    </L>
  );
}

/** Field card whose example teasers sit under ink until the card scrolls into view. */
export function FieldCard({ f, cat, i, shown, track }: { f: Field; cat: Catalog; i: number; shown: boolean; track: (el: Element | null) => void }) {
  const t = useT();
  const { lang } = useLang();
  const ts = cat.topics.filter((x) => x.field === f._id);
  return (
    <L className={`cat glass${shown ? ' seen' : ''}`} to={`/fields/${f._id}`} style={st(i)} ref={track}>
      <div className="row1"><Tile name={f._id} vtName={`ic-${f._id}`} /><span className="n">{ts.length} {t.topics}</span></div>
      <h3 style={vt(`ct-${f._id}`)}>{f[lang].title}</h3>
      <p>{f[lang].description}</p>
      <ul className="eg">{ts.slice(0, 3).map((x) => <li key={x._id}>{x[lang].title}<Redact as="small" text={x[lang].teaser} /></li>)}</ul>
      <span className="go">{t.explore} <span aria-hidden="true">→</span></span>
    </L>
  );
}
