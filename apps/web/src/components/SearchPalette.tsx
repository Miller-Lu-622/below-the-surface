import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Kind } from '@bts/shared';
import { api } from '../api';
import { useLangPath, useT } from '../i18n';
import { useDebounced, useSearch } from '../lib/hooks';
import { SEARCH } from './Layout';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

const GROUP_LABEL: Record<Kind, 'g_thing' | 'g_scene' | 'g_topic' | 'g_field' | 'g_std'> = {
  thing: 'g_thing', situation: 'g_scene', topic: 'g_topic', field: 'g_field', standard: 'g_std',
};

/** ⌘K palette. In live mode each keystroke (debounced) hits the search microservice via the gateway. */
export function SearchPalette({ onClose }: { onClose: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const query = useDebounced(q, api.mode === 'live' ? 120 : 0);
  const { data } = useSearch(query, true);
  const list = useRef<HTMLDivElement>(null);
  const last = useRef<Element | null>(document.activeElement);

  const items = data?.groups.flatMap((g) => g.items) ?? [];
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; (last.current as HTMLElement | null)?.focus?.(); };
  }, []);
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [active]);

  const lp = useLangPath();
  const go = (href: string) => { onClose(); navigate(lp(href), { viewTransition: true }); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter' && items[active]) { e.preventDefault(); go(items[active].href); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };

  let n = 0;
  return (
    <div className="pal" role="dialog" aria-modal="true" aria-label={t.sTxt} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palbox">
        <div className="palin">
          <span className="ic">{SEARCH}</span>
          <input autoFocus type="search" autoComplete="off" aria-label={t.sTxt} aria-controls="pres" placeholder={t.sPh} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} />
          <kbd>Esc</kbd>
        </div>
        <div className="palres" id="pres" role="listbox" ref={list}>
          {data && !items.length && <p className="pnone">{t.noRes}</p>}
          {data?.groups.map((g) => (
            <div className="pg" key={g.kind}>
              <b>{t[GROUP_LABEL[g.kind]]}</b>
              {g.items.map((it) => {
                const i = n++;
                return (
                  <a key={it.id} className="pr" role="option" aria-selected={i === active} href={BASE + lp(it.href)}
                    onMouseEnter={() => setActive(i)} onClick={(e) => { e.preventDefault(); go(it.href); }}>
                    <span className="pl">{it.label}</span><span className="ps">{it.sub}</span>
                  </a>
                );
              })}
            </div>
          ))}
        </div>
        <div className="palfoot">
          {t.hint}
          {data?.tookMs !== undefined && <span className="mute"> · {api.mode === 'live' ? 'search service' : 'in-browser index'} {data.tookMs} ms</span>}
        </div>
      </div>
    </div>
  );
}
