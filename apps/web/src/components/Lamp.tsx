import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { reduced, useMedia } from '../lib/hooks';

const BARCODE = <svg viewBox="0 0 64 26" aria-hidden="true"><path d="M2 2v22M5 2v22M9 2v22M11 2v22M15 2v22M19 2v22M21 2v22M26 2v22M28 2v22M31 2v22M35 2v22M39 2v22M41 2v22M45 2v22M48 2v22M52 2v22M55 2v22M57 2v22M62 2v22" stroke="currentColor" strokeWidth="1.6" /></svg>;

/**
 * UV torch over a back-of-pack label. Under the beam the claim stays readable but is struck through,
 * and the fact printed in "invisible ink" beneath it lights up in violet.
 * Position is written to CSS variables in a rAF loop, so React never re-renders while it moves.
 */
export function Lamp() {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState(false);
  const hover = useMedia('(hover: hover)', true);

  useEffect(() => {
    const ly = box.current!;
    let x = 0.5, y = 0.3, tx = 0.5, ty = 0.3, last = 0, raf = 0;
    const t0 = performance.now();
    const set = () => { ly.style.setProperty('--x', `${(x * 100).toFixed(2)}%`); ly.style.setProperty('--y', `${(y * 100).toFixed(2)}%`); };
    const aim = (e: PointerEvent) => {
      const r = ly.getBoundingClientRect();
      tx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      ty = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      last = performance.now();
      if (reduced) { x = tx; y = ty; set(); }
    };
    ly.addEventListener('pointermove', aim);
    ly.addEventListener('pointerdown', aim);
    set();
    if (!reduced) {
      const loop = (now: number) => {
        if (now - last > 2600) { const k = (now - t0) / 1000; tx = 0.5 + 0.1 * Math.sin(k * 0.5); ty = 0.5 + 0.44 * Math.sin(k * 0.45); } // idle: sweep by itself
        x += (tx - x) * 0.12; y += (ty - y) * 0.12;
        set();
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    }
    return () => { cancelAnimationFrame(raf); ly.removeEventListener('pointermove', aim); ly.removeEventListener('pointerdown', aim); };
  }, []);

  const rows = t.claims.map((c, i) => (
    <div className="lrw" key={c[0]}>
      <b className="claim">{c[0]}</b>
      <div className="sub">
        <small className="tag">{c[1]}</small>
        <span className="truth">{t.truths[i][0]}<em>{t.truths[i][1]}</em></span>
      </div>
    </div>
  ));

  return (
    <figure className={`lamp${all ? ' all' : ''}`} style={{ margin: 0 }}>
      <div className="lhd"><span>{t.packHead}</span>{BARCODE}</div>
      <div className="layers" ref={box} role="img" aria-label={t.lampAria}>
        {/* Both layers share one layout, so the lit layer lines up exactly with the label under it. */}
        <div className="surf">{rows}</div>
        <div className="uvl" aria-hidden="true">{rows}</div>
        <div className="beam" aria-hidden="true" />
      </div>
      <figcaption className="lft">
        <span>{hover ? t.lampHint : t.lampTap}</span>
        <button type="button" onClick={() => setAll((a) => !a)}>{all ? t.hideAll : t.revealAll}</button>
      </figcaption>
    </figure>
  );
}

/** Marine-snow-style drifting particles for the dark band. */
export function Snow() {
  // hidden by CSS under prefers-reduced-motion, so server and browser render the same markup
  const flakes = Array.from({ length: 22 }, (_, i) => {
    const du = 16 + ((i * 37) % 22);
    return { left: (i * 47) % 100, s: 2 + ((i * 13) % 3), du, de: -((i * 29) % du), dx: ((i * 53) % 60) - 30 };
  });
  return (
    <div className="snow" aria-hidden="true">
      {flakes.map((f, i) => <i key={i} style={{ left: `${f.left}%`, width: f.s, height: f.s, animationDuration: `${f.du}s`, animationDelay: `${f.de}s`, ['--dx' as string]: `${f.dx}px` }} />)}
    </div>
  );
}
