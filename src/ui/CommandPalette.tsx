import { Search } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { useApi } from '../api/hooks';
import type { SearchHit, SearchKind } from '../domain/types';
import { Button } from './basics';
import { useModal } from './overlays';

const KINDS: { kind: SearchKind; heading: string; path: (id: string) => string }[] = [
  { kind: 'Agent', heading: 'Agents', path: (id) => `/agents?open=${id}` },
  { kind: 'Document', heading: 'Documents', path: (id) => `/documents?file=${id}` },
  { kind: 'Past work', heading: 'Past work', path: (id) => `/chat?work=${id}` },
  { kind: 'Setting', heading: 'Settings', path: (id) => `/settings?show=${id}` },
];

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const api = useApi();
  const navigate = useNavigate();
  const modal = useModal(onClose);
  const [q, setQ] = useState('');
  // The last results stay on screen while the next ones load.
  const [found, setFound] = useState<{ q: string; hits: SearchHit[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current = true;
    api.search(q).then(
      (hits) => {
        if (!current) return;
        setFailed(false);
        setFound({ q, hits: KINDS.flatMap(({ kind }) => hits.filter((h) => h.kind === kind)) });
        setActive(0);
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [api, q]);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  const hits = found?.hits ?? [];
  const open = (hit: SearchHit | undefined) => {
    if (!hit) return;
    onClose();
    navigate(KINDS.find((k) => k.kind === hit.kind)!.path(hit.id));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (hits.length) setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length);
    } else if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      // Never open a result that belongs to an older search.
      if (found?.q === q) open(hits[active]);
    }
    modal.onKeyDown(e);
  };

  return createPortal(
    <div className="scrim" style={{ zIndex: 30 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog palette" role="dialog" aria-modal="true" aria-label="Find anything" tabIndex={-1} ref={modal.ref} onKeyDown={onKeyDown}>
        <div className="cluster" style={{ padding: '10px 12px 10px 20px', borderBottom: '1px solid var(--border)', flexWrap: 'nowrap' }}>
          <Search aria-hidden />
          <input role="combobox" aria-expanded={hits.length > 0} aria-controls="palette-results" aria-autocomplete="list" aria-activedescendant={hits[active] ? `hit-${active}` : undefined}
            aria-label="Type an action or a file name" placeholder="Type the name of an agent, a file or a setting" value={q} onChange={(e) => setQ(e.target.value)}
            style={{ flex: 1, minWidth: 0, height: 44, border: 0, background: 'transparent', fontSize: 17 }} />
          <Button kind="quiet" onClick={onClose}>Close <span className="kbd">Esc</span></Button>
        </div>
        <div>
          <div ref={list} className="palette-list" id="palette-results" role="listbox" aria-label="Results">
            {KINDS.filter(({ kind }) => hits.some((h) => h.kind === kind)).map(({ kind, heading }) => (
              <div key={kind} role="group" aria-label={heading}>
                <p role="presentation" className="muted small" style={{ padding: '8px 12px 4px' }}>{heading}</p>
                {hits.map((h, i) => h.kind === kind && (
                  <div key={h.id} id={`hit-${i}`} role="option" aria-selected={i === active} className="palette-item" onMouseMove={() => setActive(i)} onClick={() => open(h)}>
                    <span className="grow cut">{h.name}</span>
                    <span className="muted small">{h.kind}</span>
                    {i === active && <span className="kbd" aria-hidden>Enter</span>}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <p role="status" className="muted" style={{ padding: found && hits.length ? 0 : '16px 20px' }}>
            {failed ? 'Search isn’t working right now. Nothing was lost. Try again.' : !found ? 'Looking...' : hits.length === 0 ? 'Nothing matches that. Try a shorter word, or ask in Chat.' : <span className="sr">{hits.length} results</span>}
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
