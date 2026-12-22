import { ArrowUpCircle, Bot, Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { useAction, useQuery, useSession } from '../../api/hooks';
import type { Agent, UpdateBatch } from '../../domain/types';
import { canApprove, plural } from '../../domain/words';
import { showToast } from '../../state/ui';
import { ActionError, Button, LinkButton, LoadError, SkeletonRows, StatusBadge } from '../../ui/basics';
import { Page } from '../../ui/Shell';
import { AgentDrawer } from './AgentDrawer';

export function Agents() {
  const agents = useQuery((api) => api.listAgents());
  const updates = useQuery((api) => api.listUpdates());
  const [params, setParams] = useSearchParams();
  const opened = agents.data?.find((a) => a.id === params.get('open'));
  return (
    <Page title="Agents">
      <div className="cluster">
        <div className="grow"><h1>Agents</h1><p className="muted" style={{ marginTop: 4 }}>An agent is a helper set up for one job. Run it whenever you need that job done.</p></div>
        {!!agents.data?.length && <LinkButton kind="primary" to="/agents/new"><Plus aria-hidden />Create an agent</LinkButton>}
      </div>
      {agents.error ? <LoadError title="Your agents couldn’t be opened" error={agents.error} retry={agents.retry} />
        : !agents.data ? <><p role="status" className="muted">Opening your agents...</p><SkeletonRows /></>
        : agents.data.length === 0 ? <NoAgents />
        : (
          <>
            {updates.data?.map((u) => <UpdateBanner key={u.id} batch={u} />)}
            <ul className="gallery" aria-label="Your agents">{agents.data.map((a) => <AgentCard key={a.id} agent={a} />)}</ul>
          </>
        )}
      {opened && <AgentDrawer key={opened.id} agent={opened} onClose={() => setParams({}, { replace: true })} />}
    </Page>
  );
}

function NoAgents() {
  return (
    <>
      <div className="card stack g16" style={{ padding: 40, alignItems: 'flex-start' }}>
        <Bot aria-hidden className="accent-ink" style={{ width: 32, height: 32 }} />
        <div><h2>No agents yet</h2><p className="muted" style={{ marginTop: 4, maxWidth: 560 }}>Think of a task you do every week, such as turning a long report into a one-page note. Describe it in a sentence or two and Orchestrator drafts the agent for you to check.</p></div>
        <LinkButton kind="primary" to="/agents/new"><Plus aria-hidden />Create an agent</LinkButton>
      </div>
      <p className="muted">Agents your team has approved will also appear here.</p>
    </>
  );
}

function AgentCard({ agent: a }: { agent: Agent }) {
  return (
    <li className="card pad stack g8" style={{ minHeight: 216 }}>
      <div className="line" style={{ alignItems: 'flex-start' }}><h2 className="grow" style={{ fontSize: 18 }}>{a.name}</h2><StatusBadge status={a.status} /></div>
      <p className="muted grow">{a.job}</p>
      {a.status === 'Suspended' && <p className="bad-ink strong">Needs approval again</p>}
      <p className="muted small">{a.version ? `Version ${a.version}` : 'No live version yet'}. Owner: {a.owner.name}</p>
      <Link className="btn" to={`/agents?open=${a.id}`} replace aria-label={`Open ${a.name}`}>Open</Link>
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
