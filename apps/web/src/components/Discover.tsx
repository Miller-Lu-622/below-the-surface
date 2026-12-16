import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type DiscoverResult } from '../api';
import { fill, useLang, useT } from '../i18n';
import { reduced, useCatalog } from '../lib/hooks';
import { flush, getSeen, markSeen, useSeen, visitorId } from '../lib/progress';
import { L, Md, Tile } from './ui';

/** One hidden point at a time. Live mode asks the gateway, which combines content + progress. */
export function Discover({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { lang } = useLang();
  const seen = useSeen();
  const { data: cat } = useCatalog();
  const [res, setRes] = useState<DiscoverResult | null>(null);
  const [open, setOpen] = useState(false);
  const next = useRef<HTMLButtonElement>(null);
  const last = useRef<Element | null>(document.activeElement);
  const close = useRef(onClose);
  close.current = onClose;

  const draw = useCallback(async (avoid?: string) => {
    setOpen(false);
    await flush(); // make sure the server knows what we've already uncovered
    const r = await api.discover(lang, visitorId, getSeen(), avoid);
    setRes(r);
    setTimeout(() => { setOpen(true); if (r.point) markSeen(r.point.key); }, reduced ? 0 : 420);
  }, [lang]);

  useEffect(() => {
    void draw();
    document.body.style.overflow = 'hidden';
    next.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close.current(); } };
    addEventListener('keydown', onKey);
    return () => { removeEventListener('keydown', onKey); document.body.style.overflow = ''; (last.current as HTMLElement | null)?.focus?.(); };
  }, [draw]);

  const p = res?.point;
  const field = cat?.fields.find((f) => f._id === p?.field);
  const total = res?.total ?? cat?.totals.hidden[lang] ?? 0;
  return (
    <div className="pal" role="dialog" aria-modal="true" aria-label={t.discover} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palbox dbox">
        <div className={`dbody${open ? ' seen' : ''}`} aria-live="polite">
          {p && (
            // keyed by point: each new point mounts fresh (already covered) and fades in as one card
            <div className="dcard" key={p.key}>
              <p className="dmeta"><Tile name={p.field} size="sm" /><span>{field?.[lang].title} · {p.topicTitle}</span></p>
              <p className="dkick">{t.dKick}</p>
              <h3 className="dlead">{p.lead}</h3>
              <p className="dtext"><span className="rd"><Md text={p.text} /></span></p>
            </div>
          )}
          {res?.degraded && <p className="mute" style={{ marginTop: 12, fontSize: 13 }}>progress service unavailable · showing without your history</p>}
        </div>
        <div className="palfoot dfoot">
          <span className="dcount" dangerouslySetInnerHTML={{ __html: fill(t.uncov, { n: `<b>${seen.size}</b>`, m: total }) }} />
          <span className="dact">
            <button type="button" className="btn ghost" ref={next} onClick={() => draw(p?.key)}>{t.another}</button>
            {p && <L className="btn" to={`/topics/${p.topicId}`} onClick={onClose}>{t.readTopic} →</L>}
          </span>
        </div>
      </div>
    </div>
  );
}
