import { ArrowUpCircle, Bot, CalendarClock, CircleCheck, FileText, Layers, MessagesSquare, type LucideIcon } from 'lucide-react';
import { useQuery } from '../../api/hooks';
import type { AttentionItem, Dashboard } from '../../domain/types';
import { formatWhen, localDay, plural } from '../../domain/words';
import { Activity } from './Activity';
import { EmptyState, LinkButton, LoadError, SkeletonRows, StatTile, StatusBadge } from '../../ui/basics';

export function DashboardSection() {
  const dashboard = useQuery((api) => api.dashboard());
  return (
    <section className="stack g16" aria-labelledby="dashboard">
      <h2 id="dashboard">Dashboard</h2>
      {dashboard.data ? <Content data={dashboard.data} />
        : dashboard.error ? <LoadError part title="The dashboard couldn’t be opened" error={dashboard.error} retry={dashboard.retry} />
        : <><p className="sr" role="status">Opening the dashboard...</p><SkeletonRows /></>}
    </section>
  );
}

function Content({ data: d }: { data: Dashboard }) {
  return (
    <div className="glass-flat slab">
      <div className="ledger strip six">
        <StatTile label="Agents live" value={d.agentsLive} to="/agents" />
        <StatTile label="Runs today" value={d.runsToday} to="/sessions?background=1&completed=1" />
        <StatTile label="Documents ready" value={d.documentsReady} note={d.documentsReading > 0 && `${d.documentsReading} still reading`} to="/documents" />
        <StatTile label="Next automation" value={d.nextAutomation ? formatWhen(d.nextAutomation.at) : 'None'} note={d.nextAutomation?.name} to="/automations" />
        {d.waitingForApproval !== undefined && <StatTile label="Waiting for approval" value={d.waitingForApproval} to="/agents" />}
        <StatTile label="Blocked today" value={d.blockedToday} to={`/audit?type=Blocked&from=${localDay()}`} />
      </div>
      <Activity />
      <section>
        <h3>Needs attention</h3>
        {d.attention.length === 0 ? <EmptyState icon={CircleCheck} action={<LinkButton to="/chat">Start a chat</LinkButton>}>Nothing needs you right now.</EmptyState> : (
          <ul className="glass-flat list">{d.attention.map((item) => <AttentionRow key={`${item.kind}-${item.id}`} item={item} />)}</ul>
        )}
      </section>
      <section>
        <h3>Recent runs</h3>
        {d.recentRuns.length === 0 ? <EmptyState icon={MessagesSquare} action={<LinkButton to="/agents">See the agents</LinkButton>}>Nothing has run yet.</EmptyState> : (
          <ul className="glass-flat list">
            {d.recentRuns.map((r) => (
              <li className="row" key={r.id}>
                <span className="grow"><span className="strong block">{r.title}</span><span className="muted small">{r.agent}</span></span>
                <span className="muted when">{formatWhen(r.at)}</span>
                <span className="state"><StatusBadge status={r.status} /></span>
                <LinkButton kind="quiet" to={`/chat?session=${r.id}`} aria-label={`Open ${r.title}`}>Open</LinkButton>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

interface Row { icon: LucideIcon; title: string; text: string; act: string; to: string }
function describe(item: AttentionItem): Row {
  switch (item.kind) {
    case 'review': return { icon: Bot, title: item.agent, text: `Waiting for your approval. From ${item.from}`, act: 'Review', to: `/agents/${item.id}/review` };
    case 'worktree': return { icon: Layers, title: item.name, text: `Changes waiting to be merged. From ${item.from}`, act: 'Review', to: `/sessions?tab=worktrees&review=${item.id}` };
    case 'automation': return { icon: CalendarClock, title: item.name, text: item.reason, act: 'See run', to: `/automations?open=${item.id}` };
    case 'document': return { icon: FileText, title: item.name, text: item.problem, act: 'Fix', to: `/documents?file=${item.id}` };
    case 'update': return { icon: ArrowUpCircle, title: item.title, text: `${plural(item.agents, 'agent')} use${item.agents === 1 ? 's' : ''} it.`, act: 'Review', to: '/agents' };
  }
}
function AttentionRow({ item }: { item: AttentionItem }) {
  const { icon: Icon, title, text, act, to } = describe(item);
  return (
    <li className="row" style={{ minHeight: 64 }}>
      <Icon aria-hidden className="muted" />
      <span className="grow"><span className="strong block">{title}</span><span className="muted small">{text}</span></span>
      <LinkButton to={to} aria-label={`${act}: ${title}`}>{act}</LinkButton>
    </li>
  );
}
