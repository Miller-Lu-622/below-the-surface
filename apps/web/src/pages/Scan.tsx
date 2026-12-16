import { useQueries } from '@tanstack/react-query';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { highlightRanges, scanLabel, SCAN_MAX, type ScanMatch, type TopicSummary } from '@bts/shared';
import { Band, Crumbs, L, Loading, Problem, Redact, Tail, Tile, useTitle } from '../components/ui';
import { useLang, useT } from '../i18n';
import { queries, useCatalog } from '../lib/hooks';
import type { OcrStage } from '../lib/ocr';
import { markSeen } from '../lib/progress';

type Ocr = { stage: 'idle' } | { stage: OcrStage; progress: number } | { stage: 'error' };

/**
 * Label scanner. A photo is read on this device (Tesseract in a Web Worker), the text lands in an
 * editable box, and every edit is matched against the topics' label cues: no server round trip in
 * either mode, so it also works offline once the app and the models are cached.
 */
export function ScanPage() {
  const t = useT();
  const { lang } = useLang();
  const { data: cat, error } = useCatalog();
  const [params] = useSearchParams();
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [ocr, setOcr] = useState<Ocr>({ stage: 'idle' });
  const file = useRef<HTMLInputElement>(null);
  useTitle(t.scanH);

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);
  // ?t=… pre-fills the box (shared links, the app shortcut). Read after hydration: the prerendered
  // page was rendered without it.
  const preset = params.get('t');
  useEffect(() => { if (preset) setText(preset.slice(0, SCAN_MAX)); }, [preset]);

  const result = useMemo(() => (cat ? scanLabel(text, cat.topics) : null), [text, cat]);

  async function read(f: File | undefined) {
    if (!f || !f.type.startsWith('image/')) return;
    setPhoto(URL.createObjectURL(f));
    setOcr({ stage: 'load', progress: 0 });
    try {
      const { readLabel } = await import('../lib/ocr');
      const out = await readLabel(f, (stage, progress) => setOcr({ stage, progress }));
      setText(out.trim());
      setOcr({ stage: 'idle' });
    } catch (e) {
      console.error(e);
      setOcr({ stage: 'error' });
    }
  }

  if (error) return <Problem error={error} />;
  if (!cat || !result) return <Loading />;
  const busy = ocr.stage === 'load' || ocr.stage === 'read';
  return (
    <>
      <Band className="zs">
        <Crumbs trail={[[t.scanH]]} />
        <h1>{t.scanH}</h1>
        <p className="lede">{t.scanP}</p>
      </Band>
      <Band className="zr scan" style={{ paddingTop: 8 }}>
        <div
          className="scanin card"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); void read(e.dataTransfer.files[0]); }}
          onPaste={(e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); void read(f); } }}
        >
          <div className="scanbtns">
            <button type="button" className="btn" disabled={busy} onClick={() => file.current?.click()}>{t.scanPhoto}</button>
            <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} aria-label={t.scanPhoto} />
            <span className="mute">{t.scanPrivacy}</span>
          </div>
          {photo && <img className="scanimg" src={photo} alt="" />}
          {busy && (
            <div className="scanprog" role="status">
              <span>{ocr.stage === 'load' ? t.scanLoading : t.scanReading}</span>
              <progress max={1} value={ocr.progress} />
            </div>
          )}
          {ocr.stage === 'error' && <p className="scanerr" role="alert">{t.scanFail}</p>}
          <label className="scanlab" htmlFor="scantext">{t.scanOr}</label>
          <textarea id="scantext" value={text} maxLength={SCAN_MAX} rows={4} placeholder={t.scanPh} onChange={(e) => setText(e.target.value)} spellCheck={false} />
          <div className="scantry">
            <span className="mute">{t.scanTry}</span>
            {t.scanSamples.map((s) => <button key={s} type="button" className="chip" onClick={() => setText(s)}>{s}</button>)}
          </div>
        </div>

        {result.text && (
          <div className="scanout" aria-live="polite">
            <p className="scancap mute">{t.scanSaw}</p>
            <p className="scantext"><Marked text={result.text} ranges={highlightRanges(result.hits)} /></p>
            {result.matches.length ? (
              <>
                <h2>{t.scanFound.replace('{n}', String(result.matches.length))}</h2>
                <div className="scanres">
                  {result.matches.map((m) => <Match key={m.topicId} m={m} s={cat.topics.find((x) => x._id === m.topicId)!} />)}
                </div>
              </>
            ) : !busy && <p className="scannone">{t.scanNone}</p>}
          </div>
        )}
        <p className="mute scanhow">{t.scanHow} <L to="/architecture">{lang === 'zh' ? '技术架构' : 'Architecture'} →</L></p>
      </Band>
      <Tail />
    </>
  );
}

function Marked({ text, ranges }: { text: string; ranges: [number, number][] }) {
  const out: React.ReactNode[] = [];
  let at = 0;
  ranges.forEach(([a, b], i) => {
    if (a > at) out.push(<Fragment key={`t${i}`}>{text.slice(at, a)}</Fragment>);
    out.push(<mark key={`m${i}`}>{text.slice(a, b)}</mark>);
    at = b;
  });
  out.push(<Fragment key="end">{text.slice(at)}</Fragment>);
  return <>{out}</>;
}

/** One topic the label touched: what the label said, and the hidden points that answer it. */
function Match({ m, s }: { m: ScanMatch; s: TopicSummary }) {
  const t = useT();
  const { lang } = useLang();
  const [{ data }] = useQueries({ queries: [queries.topic(m.topicId)] });
  const [open, setOpen] = useState(false);
  const x = data?.topic[lang];
  const points = (m.points.length ? m.points : []).slice(0, 3);
  useEffect(() => {
    if (!data) return;
    const id = requestAnimationFrame(() => setOpen(true));
    for (const p of points) markSeen(`${m.topicId}:${p}`);
    return () => cancelAnimationFrame(id);
  }, [data, m.topicId, points.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <article className="scard2 card">
      <div className="scardhd">
        <Tile name={s.field} size="sm" />
        <div>
          <h3><L to={`/topics/${s._id}`}>{s[lang].title}</L></h3>
          <p className="said">{t.scanSaid} {m.words.slice(0, 4).map((w) => <q key={w}>{w}</q>)}</p>
        </div>
      </div>
      {x ? (
        points.length ? (
          <ul className="hid">
            {points.map((p) => (
              <li key={p} className={`${x.hidden[p].critical ? 'hot' : ''}${open ? ' seen' : ''}`}><div><b>{x.hidden[p].lead}</b><Redact text={x.hidden[p].text} /></div></li>
            ))}
          </ul>
        ) : <p className="bl">{x.bottomLine}</p>
      ) : <p className="mute">…</p>}
      <L className="go" to={`/topics/${s._id}`}>{t.readTopic} →</L>
    </article>
  );
}
