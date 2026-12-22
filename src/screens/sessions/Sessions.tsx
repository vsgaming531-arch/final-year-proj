import { Archive, ArchiveRestore, MessagesSquare, Pencil, Pin, PinOff, Play, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { refreshAll, useAction, useApi, useQuery } from '../../api/hooks';
import { messageOf } from '../../api/OrchestratorApi';
import type { Session, SessionFilter } from '../../domain/types';
import { formatAgo, formatCount, formatDay, formatSeconds, inSessionView, isCompleted, plural, sessionMatches } from '../../domain/words';
import { forgetSession, renameThread } from '../../state/chat';
import { showToast } from '../../state/ui';
import { ActionError, Button, EmptyState, IconButton, LinkButton, LoadError, Popover, Segmented, SelectField, SkeletonRows, StatusBadge, Switch, Tabs, TextField } from '../../ui/basics';
import { Dialog } from '../../ui/overlays';
import { Page } from '../../ui/Shell';
import { Worktrees } from './Worktrees';

const EVERYTHING: SessionFilter = { show: 'all', background: true, completed: true, unrouted: true };
type Tab = 'sessions' | 'worktrees';
type Grouping = 'day' | 'agent';

/** Pinned sessions come first, in a group of their own. */
function inGroups(sessions: Session[], by: Grouping): [name: string, sessions: Session[]][] {
  const groups = new Map<string, Session[]>();
  for (const s of sessions) {
    const name = s.pinned ? 'Pinned' : by === 'agent' ? s.agent : formatDay(s.at);
    groups.set(name, [...(groups.get(name) ?? []), s]);
  }
  return [...groups].sort(([a], [b]) => Number(b === 'Pinned') - Number(a === 'Pinned'));
}

export function Sessions() {
  const sessions = useQuery((api) => api.listSessions(EVERYTHING));
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'worktrees' ? 'worktrees' : 'sessions';
  const [filter, setFilter] = useState<SessionFilter>({ show: 'current', background: params.has('background'), completed: params.has('completed'), unrouted: false });
  const working = sessions.data?.filter((s) => s.status === 'Working').length ?? 0;
  return (
    <Page title="Sessions">
      <div>
        <h1>Sessions</h1>
        <p className="muted" style={{ marginTop: 4 }}>{!!sessions.data?.length && `${working} working among ${plural(sessions.data.length, 'loaded session')}. `}Browse, organise and clean up past conversations.</p>
      </div>
      <Tabs<Tab> label="Sessions" value={tab} onChange={(t) => setParams(t === 'worktrees' ? { tab: t } : {}, { replace: true })} tabs={[{ value: 'sessions', label: 'Sessions' }, { value: 'worktrees', label: 'Worktrees' }]}>
        {tab === 'worktrees' ? <Worktrees />
          : sessions.error ? <LoadError title="Your sessions couldn’t be opened" error={sessions.error} retry={sessions.retry} />
          : !sessions.data ? <><p role="status" className="muted">Opening your sessions...</p><SkeletonRows /></>
          : sessions.data.length === 0 ? <EmptyState icon={MessagesSquare} action={<LinkButton to="/chat">Start a chat</LinkButton>}>No sessions yet. Every chat and every automation run is kept here.</EmptyState>
          : <SessionList sessions={sessions.data} filter={filter} onFilter={(change) => setFilter((f) => ({ ...f, ...change }))} />}
      </Tabs>
    </Page>
  );
}

/** Says how much is shown, and which Options are hiding the rest. */
function describe(filter: SessionFilter, view: Session[], shown: number) {
  const hides = [
    !filter.completed && view.some((s) => isCompleted(s) && !s.archived) && 'completed', !filter.background && view.some((s) => s.background) && 'background', !filter.unrouted && view.some((s) => s.unrouted) && 'unrouted',
  ].filter((x): x is string => !!x);
  const list = hides.length > 1 ? `${hides.slice(0, -1).join(', ')} and ${hides[hides.length - 1]}` : (hides[0] ?? '');
  return `Showing ${shown} of ${view.length}.${list && ` ${list.charAt(0).toUpperCase()}${list.slice(1)} hidden. Change in Options.`}`;
}

function SessionList({ sessions, filter, onFilter }: { sessions: Session[]; filter: SessionFilter; onFilter: (change: Partial<SessionFilter>) => void }) {
  const view = sessions.filter((s) => inSessionView(s, filter));
  const shown = view.filter((s) => sessionMatches(s, filter));
  const hiddenCompleted = view.filter((s) => isCompleted(s) && !s.archived).length;
  const agents = [...new Set(sessions.map((s) => s.agent))].sort();
  const filtering = !!filter.agent || !!filter.name?.trim();
  const [grouping, setGrouping] = useState<Grouping>('day');
  return (
    <div className="stack g16">
      <div className="filters">
        <Segmented label="Show" value={filter.show} onChange={(show) => onFilter({ show })} options={[{ value: 'current', label: 'Current' }, { value: 'archived', label: 'Archived' }, { value: 'all', label: 'All' }]} />
        <SelectField label="Agent" value={filter.agent ?? ''} onChange={(agent) => onFilter({ agent: agent || undefined })} options={[{ value: '', label: 'All agents' }, ...agents.map((a) => ({ value: a, label: a }))]} />
        <TextField label="Filter by name" type="search" value={filter.name ?? ''} onChange={(e) => onFilter({ name: e.target.value })} />
        <div className="push">
          <Popover label="Options" icon={SlidersHorizontal}>
            <Switch label="Show background sessions" on={filter.background} onChange={(background) => onFilter({ background })} />
            <Switch label="Show completed" on={filter.completed} onChange={(completed) => onFilter({ completed })} />
            <Switch label="Show unrouted" on={filter.unrouted} onChange={(unrouted) => onFilter({ unrouted })} />
            <p className="muted small" style={{ marginTop: 8 }}>Background sessions are started by automations. Unrouted ones have no agent yet.</p>
          </Popover>
        </div>
      </div>
      <div className="cluster">
        <p className="muted grow" role="status" style={{ minWidth: 200 }}>{describe(filter, view, shown.length)}</p>
        <span className="cluster" style={{ gap: 8 }}><span className="muted small" aria-hidden>Group by</span><Segmented<Grouping> label="Group by" value={grouping} onChange={setGrouping} options={[{ value: 'day', label: 'Day' }, { value: 'agent', label: 'Agent' }]} /></span>
      </div>
      {shown.length > 0 ? (
        inGroups(shown, grouping).map(([name, list]) => (
          <section className="stack g8" key={name}>
            <h2 className="muted" style={{ fontSize: 15 }}>{name}</h2>
            <ul className="glass-flat list" aria-label={name}>{list.map((s) => <SessionRow key={s.id} session={s} />)}</ul>
          </section>
        ))
      ) : filtering ? (
        <EmptyState icon={MessagesSquare} action={<Button onClick={() => onFilter({ agent: undefined, name: '' })}>Clear the filters</Button>}>No session matches these filters.</EmptyState>
      ) : filter.show === 'archived' ? (
        <EmptyState icon={Archive} action={<Button onClick={() => onFilter({ show: 'current' })}>Show current sessions</Button>}>Nothing is archived.</EmptyState>
      ) : hiddenCompleted > 0 && !filter.completed ? (
        <EmptyState icon={MessagesSquare} action={<Button onClick={() => onFilter({ completed: true })}>Show completed</Button>}>No sessions in progress. {plural(hiddenCompleted, 'completed session')} {hiddenCompleted === 1 ? 'is' : 'are'} hidden.</EmptyState>
      ) : <EmptyState icon={MessagesSquare} action={<LinkButton to="/chat">Start a chat</LinkButton>}>No sessions in progress.</EmptyState>}
    </div>
  );
}

function SessionRow({ session: s }: { session: Session }) {
  const api = useApi();
  const change = useAction((a, run: (x: typeof a) => Promise<void>) => run(a));
  const undo = (back: Promise<void>, text: string) => back.then(() => { refreshAll(); showToast(text); }, (e: unknown) => showToast(messageOf(e)));
  const archive = async () => {
    const to = !s.archived;
    if (await change.go((a) => a.archiveSession(s.id, to))) showToast(to ? `${s.title} is archived.` : `${s.title} is back in Current.`, to ? () => void undo(api.archiveSession(s.id, false), `${s.title} is back in Current.`) : undefined);
  };
  const remove = async () => {
    if (!(await change.go((a) => a.deleteSession(s.id)))) return;
    forgetSession(s.id);
    showToast(`${s.title} is in the recycle folder.`, () => void undo(api.restoreSession(s.id), `${s.title} is back.`));
  };
  const [renaming, setRenaming] = useState(false);
  const pin = async () => {
    if (await change.go((a) => a.pinSession(s.id, !s.pinned))) showToast(s.pinned ? `${s.title} is no longer pinned.` : `${s.title} is pinned to the top.`);
  };
  const time = s.status === 'Working' && s.seconds === 0 ? 'Working now' : formatSeconds(s.seconds);
  const words = `${formatCount(s.words)} words used`;
  return (
    <li className="row session">
      <span className="grow">
        <Link className="open" to={`/chat?session=${s.id}`}>
          <span className="strong block"><span className="sr">Open </span>{s.pinned && <Pin aria-hidden className="accent-ink pinned" />}{s.title}</span>
          <span className="muted small block">{s.agent}, {s.place}, {formatAgo(s.at)}</span>
          <span className="muted small use-narrow">{time}, {words}</span>
        </Link>
        <ActionError error={change.error} />
      </span>
      <span className="muted small num use">{time}<span className="block">{words}</span></span>
      <span className="state"><StatusBadge status={s.archived ? 'Archived' : s.status} /></span>
      <span className="actions">
        {s.status !== 'Working' && <LinkButton to={`/chat?resume=${s.id}`} aria-label={`Resume ${s.title}`} title={`Resume ${s.title}`}><Play aria-hidden /><span className="label-wide">Resume</span></LinkButton>}
        <IconButton label={`${s.pinned ? 'Unpin' : 'Pin'} ${s.title}`} disabled={change.busy} onClick={pin}>{s.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}</IconButton>
        <IconButton label={`Rename ${s.title}`} disabled={change.busy} onClick={() => setRenaming(true)}><Pencil aria-hidden /></IconButton>
        {s.status !== 'Working' && (
          <>
            <IconButton label={`${s.archived ? 'Restore' : 'Archive'} ${s.title}`} disabled={change.busy} onClick={archive}>{s.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}</IconButton>
            <IconButton label={`Delete ${s.title}`} disabled={change.busy} onClick={remove}><Trash2 aria-hidden /></IconButton>
          </>
        )}
      </span>
      {renaming && <Rename session={s} onClose={() => setRenaming(false)} />}
    </li>
  );
}

function Rename({ session: s, onClose }: { session: Session; onClose: () => void }) {
  const [name, setName] = useState(s.title);
  const [error, setError] = useState('');
  const save = useAction((api) => api.renameSession(s.id, name.trim()));
  const submit = async () => {
    if (!name.trim()) return setError('Enter a name to continue.');
    if (!(await save.go())) return;
    renameThread(s.id, name.trim());
    showToast(`Renamed to ${name.trim()}.`);
    onClose();
  };
  return (
    <Dialog title="Rename this session" onClose={onClose} onSubmit={submit} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={save.busy}>Save the name</Button></>}>
      <TextField label="Name" value={name} error={error} autoComplete="off" data-autofocus onChange={(e) => { setName(e.target.value); setError(''); }} />
      <ActionError error={save.error} />
    </Dialog>
  );
}
