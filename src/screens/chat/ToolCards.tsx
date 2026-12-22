import { ChevronDown, CircleCheck, CirclePause, CircleSlash, LoaderCircle, ShieldAlert, type LucideIcon } from 'lucide-react';
import { useId, useState } from 'react';
import type { ToolEvent, ToolResult } from '../../domain/types';
import { formatTime } from '../../domain/words';
import { Badge, type Tone } from '../../ui/basics';

const LOOK: Record<ToolResult, { icon: LucideIcon; ink: string; tone: Tone }> = {
  Allowed: { icon: CircleCheck, ink: 'ok-ink', tone: 'ok' },
  Blocked: { icon: ShieldAlert, ink: 'bad-ink', tone: 'bad' },
  'Waiting for you': { icon: CirclePause, ink: 'warn-ink', tone: 'warn' },
  Stopped: { icon: CircleSlash, ink: 'muted', tone: 'neutral' },
};
export const ToolBadge = ({ result }: { result: ToolResult }) => <Badge tone={LOOK[result].tone}>{result}</Badge>;
export function ToolIcon({ tool }: { tool: ToolEvent }) {
  const busy = tool.working && tool.result === 'Allowed';
  const { icon, ink } = LOOK[tool.result];
  const Icon = busy ? LoaderCircle : icon;
  return <Icon aria-hidden className={busy ? 'accent-ink turning' : ink} />;
}

/** One card for each thing the agent did, in order. They hold names and counts, and never text from a file. */
export function ToolCards({ tools, open }: { tools: ToolEvent[]; open: boolean }) {
  if (tools.length === 0) return null;
  // Changing "Show details" opens or closes every card, and each one can still be changed by itself.
  return <ol className="list tools" aria-label="What the agent did">{tools.map((t) => <ToolCard key={`${t.id}-${open}`} tool={t} startOpen={open} />)}</ol>;
}

function ToolCard({ tool: t, startOpen }: { tool: ToolEvent; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const id = useId();
  return (
    <li className="tool">
      <button type="button" className="expand" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        <ToolIcon tool={t} />
        <span className="grow"><span className="strong block">{t.doing}</span>{t.folder && <span className="muted small">{t.folder}</span>}</span>
        <ToolBadge result={t.result} />
        <ChevronDown aria-hidden className="muted" />
      </button>
      {open && (
        <dl className="facts" id={id}>
          {t.facts.map((f) => <div key={f.label}><dt className="muted">{f.label}</dt><dd>{f.value}</dd></div>)}
          <div><dt className="muted">Time</dt><dd className="num">{formatTime(t.at, true)}</dd></div>
        </dl>
      )}
    </li>
  );
}
