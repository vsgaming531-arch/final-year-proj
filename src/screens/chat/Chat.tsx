import { PanelRight, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { refreshAll, useApi } from '../../api/hooks';
import { messageOf } from '../../api/OrchestratorApi';
import type { Attachment } from '../../domain/types';
import { isActive, newChat, setScope, showOpenSession, showSession, startRun, stopTurn, useChat, type Turn } from '../../state/chat';
import { usePreferences } from '../../state/ui';
import { Banner, Button, LinkButton, Loading } from '../../ui/basics';
import { Composer } from '../../ui/files';
import { Page } from '../../ui/Shell';
import { ActivityPanel } from './ActivityPanel';
import { Options } from './Options';
import { ScopeChip } from './Scope';
import { TurnView } from './TurnView';

const SUGGESTIONS = [
  'Summarise a scanned inspection report',
  'Compare two maintenance logs and show what changed',
  'Write a small program that totals a column in a spreadsheet',
];
const NONE: Turn[] = [];
/** Below this width the panel covers the conversation, so it stays closed until someone opens it. */
const COVERS = '(max-width: 899.98px)';

/** Remembers whether the Activity panel is open. */
function useActivity() {
  const { activity, setActivity } = usePreferences();
  const [covers] = useState(() => window.matchMedia(COVERS).matches);
  const [over, setOver] = useState(false);
  return covers ? { shown: over, show: setOver } : { shown: activity, show: setActivity };
}

export function Chat() {
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const turns = useChat((s) => (s.current === null ? NONE : (s.threads[s.current] ?? NONE)));
  const scope = useChat((s) => s.scope);
  const name = useChat((s) => (s.current === null ? undefined : s.names[s.current]));
  const [text, setText] = useState('');
  const [file, setFile] = useState<Attachment>();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const [stillWorking, setStillWorking] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const activity = useActivity();
  const toggle = useRef<HTMLButtonElement>(null);

  // Other screens open Chat with a document or a session in the address. Each address is followed once.
  const followed = useRef('');
  useEffect(() => {
    if (followed.current === params.toString()) return;
    followed.current = params.toString();
    const docId = params.get('doc');
    const session = params.get('session');
    const resume = params.get('resume');
    if (!docId && !session && !resume) return;
    setError('');
    setStillWorking(false);
    const id = resume ?? session;
    if (id) {
      const open = async () => {
        // Resuming also starts stopped work again, so it asks for the session even when it was open before.
        const found = await (resume ? api.resumeSession(id) : api.openSession(id));
        if (resume && showOpenSession(id)) {
          // A question that is still open here isn't asked twice.
          const { threads, current } = useChat.getState();
          if (found.resume && !threads[current!]?.some(isActive)) void startRun(api, found.resume);
        } else if (found.turns.length === 0 && !found.resume) setStillWorking(true);
        else showSession(api, found, await api.listToolEvents(id));
        if (resume) refreshAll();
      };
      if (resume || !showOpenSession(id)) {
        setOpening(true);
        open().catch((e) => setError(messageOf(e))).finally(() => {
          setOpening(false);
          if (resume) setTimeout(() => document.querySelector<HTMLElement>('.composer textarea')?.focus());
        });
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
  const working = turns.find((t) => t.phase === 'working');
  const tools = turns.flatMap((t) => t.tools);
  const buttons = (
    <>
      <Options />
      <Button ref={toggle} aria-pressed={activity.shown} onClick={() => activity.show(!activity.shown)}><PanelRight aria-hidden />Activity</Button>
    </>
  );
  const beside = activity.shown && <ActivityPanel tools={tools} onClose={() => { activity.show(false); toggle.current?.focus(); }} />;
  const composer = { text, onText: setText, file, onFile: setFile, onSend: send, send: 'Send', onStop: working && (() => void stopTurn(api, working)) };

  if (opening) return <Page title="Chat" slim><h1>Chat</h1><Loading text="Opening the session..." /></Page>;
  // An attached file is the whole scope of its question, so there is nothing to choose.
  const scopeChip = !file && <div style={{ marginBottom: last ? -12 : 8 }}><ScopeChip scope={scope} onChange={setScope} /></div>;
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
      <Page title="Chat" slim beside={beside}>
        <div className="cluster end">{buttons}</div>
        <div className="stack g24" style={{ paddingTop: 'min(40px, 3vh)' }}>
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
    <Page title="Chat" slim beside={beside}>
      <div className="cluster">
        <h1 style={{ fontSize: 20, flexBasis: 240 }} className="grow">{name ?? turns[0]!.title}</h1>
        <div className="cluster" style={{ flexWrap: 'nowrap', gap: 8 }}>
          {buttons}
          {!busy && <Button onClick={() => { newChat(); setText(''); setFile(undefined); }}><Plus aria-hidden />New chat</Button>}
        </div>
      </div>
      {turns.map((t) => <TurnView key={t.key} turn={t} onEdit={(input) => { setText(input.text); setFile(input.file); }} />)}
      <div ref={end} style={{ marginTop: 'auto' }} />
      {scopeChip}
      {/* Stays in sight while the conversation grows, so the work can always be stopped. */}
      <div className="compose-bar"><Composer {...composer} primary={false} disabled={busy} label="Your message" placeholder="Ask a follow-up or attach a file" /></div>
    </Page>
  );
}
