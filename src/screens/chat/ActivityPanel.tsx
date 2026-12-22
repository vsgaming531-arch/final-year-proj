import { X } from 'lucide-react';
import { useState } from 'react';
import type { ToolEvent } from '../../domain/types';
import { formatWhen } from '../../domain/words';
import { IconButton, Segmented } from '../../ui/basics';
import { ToolBadge, ToolIcon } from './ToolCards';

type Filter = 'all' | 'blocked' | 'approval';
const EMPTY: Record<Filter, string> = { all: 'Nothing has happened in this session yet.', blocked: 'Nothing was blocked in this session.', approval: 'Nothing needs your approval.' };
const matches = (t: ToolEvent, f: Filter) => f === 'all' || t.result === (f === 'blocked' ? 'Blocked' : 'Waiting for you');

/** Everything the agent did in this session, the newest first. It scrolls by itself, beside the conversation. */
export function ActivityPanel({ tools, onClose }: { tools: ToolEvent[]; onClose: () => void }) {
  const [filter, setFilter] = useState<Filter>('all');
  const shown = tools.filter((t) => matches(t, filter)).reverse();
  return (
    <aside className="beside" aria-labelledby="activity">
      <div className="cluster" style={{ flexWrap: 'nowrap' }}><h2 id="activity" className="grow">Activity</h2><IconButton label="Hide activity" onClick={onClose}><X aria-hidden /></IconButton></div>
      <Segmented<Filter> label="Show in Activity" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'blocked', label: 'Blocked' }, { value: 'approval', label: 'Needs approval' }]} />
      <div className="beside-list" tabIndex={0} role="region" aria-label="Activity in this session">
        {shown.length === 0 ? <p className="muted">{EMPTY[filter]}</p> : (
          <ol className="list">
            {shown.map((t) => (
              <li key={t.id} className="line">
                <ToolIcon tool={t} />
                <span className="grow stack g4">
                  <span className="strong">{t.doing}</span>
                  <span className="muted small">{t.folder && `${t.folder}. `}{formatWhen(t.at)}</span>
                  {t.result !== 'Allowed' && <span><ToolBadge result={t.result} /></span>}
                </span>
                {t.result === 'Allowed' && <span className="sr">Allowed</span>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </aside>
  );
}
