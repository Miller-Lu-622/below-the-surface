import { Fragment, useEffect, type CSSProperties, type ReactNode, type Ref } from 'react';
import { Link, type LinkProps } from 'react-router';
import icons from '../icons.json';
import { useLangPath, useT } from '../i18n';

const IC = icons as Record<string, string>;

/** Internal link: stays in the current language and animates the route change with the View Transitions API. */
export function L({ ref, to, ...p }: LinkProps & { ref?: Ref<HTMLAnchorElement> }) {
  const lp = useLangPath();
  return <Link viewTransition ref={ref} to={typeof to === 'string' && to.startsWith('/') ? lp(to) : to} {...p} />;
}

export const vt = (name?: string): CSSProperties | undefined => (name ? { viewTransitionName: name } : undefined);

export function Icon({ name, vtName }: { name: string; vtName?: string }) {
  return (
    <span className="ic" style={vt(vtName)}>
      <svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: IC[name] ?? '' }} />
    </span>
  );
}

export function Tile({ name, size, vtName }: { name: string; size?: 'sm' | 'lg'; vtName?: string }) {
  return <span className={`tile${size ? ` ${size}` : ''}`}><Icon name={name} vtName={vtName} /></span>;
}

/** `**bold**` is the only markup the content uses. */
export function Md({ text }: { text: string }) {
  return <>{text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : <Fragment key={i}>{part}</Fragment>))}</>;
}

const seg = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const graphemes = (s: string) => (seg ? Array.from(seg.segment(s), (x) => x.segment) : Array.from(s));

/**
 * Redacted text. Every character carries its own slice of the ink bar and its own delay (--k), so when
 * an ancestor gets .seen the bar retreats one character at a time in reading order, line after line,
 * and each character fades in as the bar leaves it. Covering again is instant (see .rd in styles.css).
 */
export function Redact({ text, as: Tag = 'span' }: { text: string; as?: 'span' | 'small' }) {
  const parts = text.split(/\*\*(.+?)\*\*/g).map(graphemes);
  const total = parts.reduce((n, p) => n + p.length, 0);
  const step = Math.round(Math.min(60, Math.max(18, 2400 / Math.max(total, 1)))); // ~0.7–2.4 s per passage
  let k = 0;
  const chars = (cs: string[]) => cs.map((c) => <span key={k} className="c" style={{ '--k': k++ } as CSSProperties}>{c}</span>);
  return (
    <Tag className="rd" style={{ '--step': `${step}ms` } as CSSProperties}>
      {parts.map((p, i) => (i % 2 ? <b key={i}>{chars(p)}</b> : <Fragment key={i}>{chars(p)}</Fragment>))}
    </Tag>
  );
}

/** Index for the staggered entrance animation (.st > *). */
export const st = (i: number) => ({ '--i': Math.min(i, 14) }) as CSSProperties;

export function Crumbs({ trail }: { trail: [string, string?][] }) {
  const t = useT();
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <L to="/">{t.home}</L>
      {trail.map(([label, to], i) => (
        <Fragment key={i}><span>/</span>{to ? <L to={to}>{label}</L> : <span>{label}</span>}</Fragment>
      ))}
    </nav>
  );
}

export function useTitle(title?: string) {
  const t = useT();
  useEffect(() => { document.title = title ? `${title} · ${t.brand}` : t.brand; }, [title, t.brand]);
}

export const Tail = () => <div className="tail" aria-hidden="true" />;

export function Band({ className = '', children, ...rest }: { className?: string; children: ReactNode; id?: string; style?: CSSProperties }) {
  return <section className={`band ${className}`} {...rest}><div className="wrap">{children}</div></section>;
}

export function Loading() {
  return <Band className="zs"><p className="mute" aria-live="polite">…</p></Band>;
}

export function Problem({ error }: { error: unknown }) {
  const t = useT();
  const status = (error as { status?: number })?.status;
  return (
    <Band className="zs">
      <h1>{status === 404 ? '404' : ':('}</h1>
      <p className="lede">{status === 404 ? t.none : String((error as Error)?.message ?? error)}</p>
      <p><L className="btn" to="/">{t.home}</L></p>
    </Band>
  );
}
