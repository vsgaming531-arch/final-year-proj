import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useApi } from '../../api/hooks';
import { messageOf } from '../../api/OrchestratorApi';
import type { Attachment } from '../../domain/types';
import { isActive, newChat, showPastRun, startRun, useChat, type Turn } from '../../state/chat';
import { Banner, Button, Loading } from '../../ui/basics';
import { Composer } from '../../ui/files';
import { Page } from '../../ui/Shell';
import { TurnView } from './TurnView';

const SUGGESTIONS = [
  'Summarise a scanned inspection report',
  'Compare two maintenance logs and show what changed',
  'Write a small program that totals a column in a spreadsheet',
];
const STARTERS: Record<string, string> = {
  summarise: 'Summarise this inspection report and list anything that needs action.',
  organise: 'Sort the files in Reports into folders by month, and name them by pump.',
};
const NONE: Turn[] = [];

export function Chat() {
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const turns = useChat((s) => (s.current === null ? NONE : (s.threads[s.current] ?? NONE)));
  const [text, setText] = useState('');
  const [file, setFile] = useState<Attachment>();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const end = useRef<HTMLDivElement>(null);

  // Other screens open Chat with a request, a document or a piece of past work in the address.
  useEffect(() => {
    const ask = params.get('ask');
    const docId = params.get('doc');
    const work = params.get('work');
    if (!ask && !docId && !work) return;
    setError('');
    if (work) {
      setOpening(true);
      api.openPastRun(work).then(showPastRun).catch((e) => setError(messageOf(e))).finally(() => setOpening(false));
    } else {
      newChat();
      setText(ask ? (STARTERS[ask] ?? '') : '');
      setFile(docId ? { docId, name: params.get('name') ?? 'Document' } : undefined);
    }
    setParams({}, { replace: true });
  }, [params, setParams, api]);

  const last = turns[turns.length - 1];
  useEffect(() => {
    if (turns.length > 1) end.current?.scrollIntoView?.({ block: 'end' });
  }, [turns.length, last?.phase]);

  const send = () => {
    void startRun(api, { text: text.trim(), file });
    setText('');
    setFile(undefined);
  };
  const composer = { text, onText: setText, file, onFile: setFile, onSend: send, send: 'Send' };

  if (opening) return <Page title="Chat" slim><h1>Chat</h1><Loading text="Opening your work..." /></Page>;
  if (!last) {
    return (
      <Page title="Chat" slim>
        <div className="stack g24" style={{ paddingTop: 'min(88px, 8vh)' }}>
          {error && <Banner tone="bad" title="That work couldn’t be opened"><p>{error}</p></Banner>}
          <div><h1>Start a new chat</h1><p className="muted" style={{ marginTop: 6 }}>Type a request or attach a file. Answers show the page they came from, so you can check them.</p></div>
          <Composer {...composer} large label="Your request" placeholder="For example: list every reading above its limit in this report" />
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
        <Composer {...composer} primary={false} disabled={busy} label="Your message" placeholder="Ask a follow-up, or attach another file" />
      </div>
    </Page>
  );
}
