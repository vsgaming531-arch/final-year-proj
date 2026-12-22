import { ArrowUpCircle, Info, Plus, Search } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAction, useQuery, useSession } from '../../api/hooks';
import type { Agent, AgentStatus, FolderAccess, UpdateBatch, User } from '../../domain/types';
import { canApprove, plural } from '../../domain/words';
import { showToast } from '../../state/ui';
import { ActionError, Badge, Button, LoadError, Popover, Tabs, type Tone } from '../../ui/basics';
import { Page } from '../../ui/Shell';
import { AgentAvatar } from '../../ui/Avatar';
import { AgentDrawer } from './AgentDrawer';
import { Skills } from './Skills';

const TONE: Record<AgentStatus, Tone> = { Live: 'ok', Draft: 'neutral', 'Waiting for approval': 'warn', Suspended: 'bad' };
const PLACE: Partial<Record<AgentStatus, number>> = { Live: 1, Draft: 2 };

/** "Files in Reports, on this computer". The drawer names every folder. */
const worksOn = (access: FolderAccess[]) =>
  `${access.length === 0 ? 'Documents' : access.length === 1 ? `Files in ${access[0]!.folder}` : `Files in ${access.length} folders`}, on this computer`;
/** The agents that need this person come first, then live ones, drafts and the rest, each by name. */
function inOrder(agents: Agent[], needsMe: (a: Agent) => boolean): Agent[] {
  const place = (a: Agent) => (needsMe(a) ? 0 : (PLACE[a.status] ?? 3));
  return [...agents].sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name));
}
/** The agents, and the ids of those that wait for the approval of whoever is signed in. */
const useAgents = () => useQuery(async (api) => {
  // Without the waiting list the agents can still be shown, only without the mark on them.
  const [agents, home] = await Promise.all([api.listAgents(), api.dashboard().catch(() => undefined)]);
  return { agents, waiting: home?.attention.flatMap((x) => (x.kind === 'review' ? [x.id] : [])) ?? [] };
});

type Tab = 'agents' | 'skills';
export function Agents() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'skills' ? 'skills' : 'agents';
  const skills = tab === 'skills';
  return (
    <Page title={skills ? 'Skills' : 'Agents'}>
      <div>
        <div className="cluster" style={{ gap: 8 }}>
          <h1>{skills ? 'Skills' : 'Your agents'}</h1>
          <Popover key={tab} iconOnly icon={Info} label={skills ? 'About skills' : 'About agents'}>
            <p>{skills ? 'A skill is a set of steps for one kind of task. An agent can only follow it in folders it was approved for.' : 'An agent is a helper set up for one job. It can only use the folders and actions it was approved for.'}</p>
          </Popover>
        </div>
        <p className="muted">{skills ? 'Steps your agents can follow.' : 'Agents created on this computer.'}</p>
      </div>
      <Tabs<Tab> label="Agents and skills" value={tab} onChange={(t) => setParams(t === 'skills' ? { tab: t } : {}, { replace: true })} tabs={[{ value: 'agents', label: 'Agents' }, { value: 'skills', label: 'Skills' }]}>
        {skills ? <Skills /> : <AgentGrid />}
      </Tabs>
    </Page>
  );
}

function AgentGrid() {
  const query = useAgents();
  const updates = useQuery((api) => api.listUpdates());
  const session = useSession().data;
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const fieldId = useId();

  const agents = query.data?.agents;
  const mayAct = (owner: User) => !!session && (owner.id === session.user.id || canApprove(session.role));
  const needsMe = (a: Agent) => (a.status === 'Suspended' ? mayAct(a.owner) : !!query.data?.waiting.includes(a.id));
  const wanted = text.trim().toLowerCase();
  const shown = agents && inOrder(agents.filter((a) => a.name.toLowerCase().includes(wanted)), needsMe);
  const opened = agents?.find((a) => a.id === params.get('open'));
  return (
    <>
      {query.error ? <LoadError title="Your agents couldn’t be opened" error={query.error} retry={query.retry} /> : (
        <>
          {agents?.length !== 0 && (
            <div className="find glass-flat">
              <label className="sr" htmlFor={fieldId}>Filter agents by name</label>
              <Search aria-hidden />
              <input ref={field} id={fieldId} className="field" type="search" autoComplete="off" placeholder="Filter agents by name" value={text} onChange={(e) => setText(e.target.value)} />
            </div>
          )}
          {!!agents?.length && updates.data?.map((u) => <UpdateBanner key={u.id} batch={u} />)}
          {!agents && <p role="status" className="sr">Opening your agents...</p>}
          <ul className="agents" aria-label="Your agents">
            <li><Link className="agent new" to="/agents/new" aria-label="Create an agent"><Plus aria-hidden /></Link></li>
            {shown ? shown.map((a) => <AgentCard key={a.id} agent={a} needsMe={needsMe(a)} onOpen={() => setParams({ open: a.id }, { replace: true })} />)
              : Array.from({ length: 7 }, (_, i) => <SkeletonCard key={i} />)}
          </ul>
          {agents?.length === 0 && <p className="muted">No agents yet. Create one to start.</p>}
          <div role="status">
            {!!agents?.length && shown?.length === 0 && (
              <div className="cluster">
                <p style={{ overflowWrap: 'anywhere' }}>No agents match ‘{text.trim()}’.</p>
                <Button onClick={() => { setText(''); field.current?.focus(); }}>Clear filter</Button>
              </div>
            )}
          </div>
        </>
      )}
      {opened && <AgentDrawer key={opened.id} agent={opened} onClose={() => setParams({}, { replace: true })} />}
    </>
  );
}

function AgentCard({ agent: a, needsMe, onOpen }: { agent: Agent; needsMe: boolean; onOpen: () => void }) {
  const tone = TONE[a.status];
  return (
    <li>
      <button type="button" className="agent glass-flat" aria-haspopup="dialog" onClick={onOpen}>
        <AgentAvatar id={a.id} look={a.status === 'Draft' ? 'draft' : a.status === 'Suspended' ? 'suspended' : undefined} />
        <span className="agent-name cut" title={a.name}>{a.name}</span>
        <span className="muted small agent-work">{worksOn(a.access)}</span>
        <span className={tone === 'neutral' ? 'status' : `status ${tone}`}>{a.status}</span>
        {needsMe && <Badge tone="warn">Needs you</Badge>}
      </button>
    </li>
  );
}
function SkeletonCard() {
  return (
    <li aria-hidden>
      <div className="agent glass-flat">
        <span className="skel" style={{ width: 64, height: 64, borderRadius: 20 }} />
        <span className="skel" style={{ width: '62%', height: 18 }} />
        <span className="skel" style={{ width: '88%', height: 14, marginTop: 4 }} />
        <span className="skel" style={{ width: 64, height: 14, marginTop: 'auto' }} />
      </div>
    </li>
  );
}

function UpdateBanner({ batch }: { batch: UpdateBatch }) {
  const role = useSession().data?.role;
  const approve = useAction((api) => api.approveUpdates(batch.id));
  const n = batch.agents.length;
  return (
    <section className="msg" aria-label="Updates waiting">
      <ArrowUpCircle aria-hidden className="accent-ink" />
      <div className="grow">
        <h2 style={{ fontSize: 18 }}>{batch.title}. {plural(n, 'agent')} use{n === 1 ? 's' : ''} it.</h2>
        <p style={{ marginTop: 4 }}>{batch.agents.join(', ')}. It doesn’t change what they can access. The old version keeps running until someone approves this.</p>
        <ActionError error={approve.error} />
      </div>
      {role && (canApprove(role)
        ? <Button kind="primary" busy={approve.busy} style={{ alignSelf: 'center' }} onClick={async () => {
            if (await approve.go()) showToast(`Approved. ${plural(n, 'agent')} now use${n === 1 ? 's' : ''} the newer reading tool.`);
          }}>Approve for all {plural(n, 'agent')}</Button>
        : <p className="muted" style={{ alignSelf: 'center' }}>Waiting for a supervisor.</p>)}
    </section>
  );
}
