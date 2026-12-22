import { Bot, FileSearch, FileText, FolderInput, ScanText } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useApi, useQuery, useSession } from '../../api/hooks';
import type { Attachment, RecentItem } from '../../domain/types';
import { canApprove, firstName, formatWhen } from '../../domain/words';
import { startRun } from '../../state/chat';
import { ActionCard, Hint, LinkButton, LoadError, Loading, StatusBadge } from '../../ui/basics';
import { Composer } from '../../ui/files';
import { Page } from '../../ui/Shell';

const OPENS: Record<RecentItem['opens']['kind'], (id: string) => string> = {
  work: (id) => `/chat?work=${id}`,
  document: (id) => `/documents?file=${id}`,
  agent: (id) => `/agents?open=${id}`,
};

function WaitingForYou() {
  const reviews = useQuery((api) => api.listReviews());
  return (
    <section className="stack g8">
      <h2>Waiting for you</h2>
      {!reviews.data ? (
        reviews.error ? <LoadError title="Your review requests couldn’t be opened" error={reviews.error} retry={reviews.retry} /> : <Loading text="Checking for requests..." />
      ) : reviews.data.length === 0 ? <p className="muted">Nothing is waiting for you.</p> : (
        <ul className="card list">
          {reviews.data.map((r) => (
            <li className="row" key={r.id}>
              <Bot aria-hidden className="muted" />
              <span className="grow"><span className="strong block">{r.agentName}</span><span className="muted small">From {r.builder}</span></span>
              <span className="muted" style={{ width: 150 }}>{formatWhen(r.sentAt)}</span>
              <LinkButton to={`/agents/${r.id}/review`} aria-label={`Review ${r.agentName}`}>Review</LinkButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Home() {
  const api = useApi();
  const navigate = useNavigate();
  const session = useSession().data;
  const recent = useQuery((a) => a.listRecent());
  const [text, setText] = useState('');
  const [file, setFile] = useState<Attachment>();
  const start = () => {
    void startRun(api, { text, file }, 'new');
    navigate('/chat');
  };
  return (
    <Page title="Home">
      <div>
        <h1>Good morning{session ? `, ${firstName(session.user.name)}` : ''}.</h1>
        <p className="muted" style={{ fontSize: 17, marginTop: 4 }}>What do you want to do?</p>
      </div>
      <Hint id="home">New here? Start with a scanned report. You see the result before anything is saved, and your files stay on this computer.</Hint>
      <div className="cards">
        <ActionCard icon={ScanText} title="Summarise a scanned report" text="Turn a scan or photo into a short, clear note." to="/chat?ask=summarise" />
        <ActionCard icon={FileSearch} title="Ask questions about my documents" text="Get answers with the page they came from." to="/documents" />
        <ActionCard icon={FolderInput} title="Organise my files" text="Sort, rename and move files in a folder. You see a preview first." to="/chat?ask=organise" />
        <ActionCard icon={Bot} title="Create a new agent" text="Set up a helper for a task you repeat often." to="/agents/new" />
      </div>
      {session && canApprove(session.role) && <WaitingForYou />}
      <section className="stack g8">
        <h2>Recent work</h2>
        {!recent.data ? (
          recent.error ? <LoadError title="Your recent work couldn’t be opened" error={recent.error} retry={recent.retry} /> : <Loading text="Opening your recent work..." />
        ) : recent.data.length === 0 ? <p className="muted">Nothing here yet. Your work appears here once you start.</p> : (
          <ul className="card list">
            {recent.data.map((r) => (
              <li className="row" key={r.id}>
                {r.opens.kind === 'agent' ? <Bot aria-hidden className="muted" /> : <FileText aria-hidden className="muted" />}
                <span className="cut grow strong">{r.name}</span>
                <span className="muted" style={{ width: 150 }}>{formatWhen(r.at)}</span>
                <span style={{ width: 150 }}><StatusBadge status={r.status} /></span>
                <LinkButton kind="quiet" to={OPENS[r.opens.kind](r.opens.id)} aria-label={`Open ${r.name}`}>Open</LinkButton>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div style={{ marginTop: 'auto' }}>
        <Composer label="Or describe it in your own words" showLabel placeholder="For example: compare the last two pump inspection reports" send="Start" text={text} onText={setText} file={file} onFile={setFile} onSend={start} />
      </div>
    </Page>
  );
}
