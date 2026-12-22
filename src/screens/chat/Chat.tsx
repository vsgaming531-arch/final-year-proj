import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useApi } from '../../api/hooks';
import { messageOf } from '../../api/OrchestratorApi';
import type { Attachment } from '../../domain/types';
import { isActive, newChat, setScope, showOpenSession, showSession, startRun, useChat, type Turn } from '../../state/chat';
import { Banner, Button, LinkButton, Loading } from '../../ui/basics';
import { Composer } from '../../ui/files';
import { Page } from '../../ui/Shell';
import { ScopeChip } from './Scope';
import { TurnView } from './TurnView';

const SUGGESTIONS = [
  'Summarise a scanned inspection report',
  'Compare two maintenance logs and show what changed',
  'Write a small program that totals a column in a spreadsheet',
];
const NONE: Turn[] = [];

export function Chat() {
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const turns = useChat((s) => (s.current === null ? NONE : (s.threads[s.current] ?? NONE)));
  const scope = useChat((s) => s.scope);
  const [text, setText] = useState('');
  const [file, setFile] = useState<Attachment>();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const [stillWorking, setStillWorking] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  // Other screens open Chat with a document or a session in the address.
  useEffect(() => {
    const docId = params.get('doc');
    const session = params.get('session');
    if (!docId && !session) return;
    setError('');
    setStillWorking(false);
    if (session) {
      if (!showOpenSession(session)) {
        setOpening(true);
        api.openSession(session).then((found) => {
          if (found.turns.length === 0 && !found.resume) setStillWorking(true);
          else showSession(api, found);
        }).catch((e) => setError(messageOf(e))).finally(() => setOpening(false));
      }
    } else if (docId) {
      newChat();
      setText('');
      setFile({ docId, name: params.get('name') ?? 'Document' });
    }
    setParams({}, { replace: true });
  }, [params, setParams, api]);

  const last = turns[turns.length - 1];
  useEffect(() => {
    if (turns.length > 1) end.current?.scrollIntoView?.({ block: 'end' });
  }, [turns.length, last?.phase]);

  const send = () => {
    void startRun(api, { text: text.trim(), file, scope: file ? undefined : scope });
    setText('');
    setFile(undefined);
  };
  const composer = { text, onText: setText, file, onFile: setFile, onSend: send, send: 'Send' };

  if (opening) return <Page title="Chat" slim><h1>Chat</h1><Loading text="Opening the session..." /></Page>;
  // An attached file is the whole scope of its question, so there is nothing to choose.
  const scopeChip = !file && <div style={{ marginBottom: 8 }}><ScopeChip scope={scope} onChange={setScope} /></div>;
  if (stillWorking) {
    return (
      <Page title="Chat" slim>
        <h1>This session is still working</h1>
        <p>An automation is running it. The result is here once it is done, and you can keep using other screens.</p>
        <div className="cluster"><LinkButton to="/automations">See the automations</LinkButton><Button onClick={() => { setStillWorking(false); newChat(); }}><Plus aria-hidden />New chat</Button></div>
      </Page>
    );
  }
  if (!last) {
    return (
      <Page title="Chat" slim>
        <div className="stack g24" style={{ paddingTop: 'min(88px, 8vh)' }}>
          {error && <Banner tone="bad" title="That session couldn’t be opened"><p>{error}</p></Banner>}
          <div><h1>Start a new chat</h1><p className="muted" style={{ marginTop: 6 }}>Type a request or attach a file. Answers show the page they came from, so you can check them.</p></div>
          <div>{scopeChip}<Composer {...composer} large label="Your request" placeholder="For example: list every reading above its limit in this report" /></div>
          <section className="stack g8">
            <h2 style={{ fontSize: 16 }}>Or start from one of these</h2>
            <div className="suggest">{SUGGESTIONS.map((s) => <Button key={s} onClick={() => setText(s)}>{s}</Button>)}</div>
          </section>
        </div>
      </Page>
    );
  }
  const busy = turns.some(isActive);
  return (
    <Page title="Chat" slim>
      <div className="cluster" style={{ flexWrap: 'nowrap' }}>
        <h1 style={{ fontSize: 20 }} className="grow">{turns[0]!.title}</h1>
        {!busy && <Button onClick={() => { newChat(); setText(''); setFile(undefined); }}><Plus aria-hidden />New chat</Button>}
      </div>
      {turns.map((t) => <TurnView key={t.key} turn={t} onEdit={(input) => { setText(input.text); setFile(input.file); }} />)}
      <div ref={end} />
      <div style={{ marginTop: 'auto' }}>
        {scopeChip}
        <Composer {...composer} primary={false} disabled={busy} label="Your message" placeholder="Ask a follow-up, or attach another file" />
      </div>
    </Page>
  );
}
