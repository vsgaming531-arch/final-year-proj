import { Download, Pause, Play, Terminal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAction, useApi } from '../../api/hooks';
import { LOG_LEVELS, type LogFilter, type LogLevel, type LogLine } from '../../domain/types';
import { formatDay, formatTime, plural } from '../../domain/words';
import { showToast } from '../../state/ui';
import { ActionError, Badge, Button, EmptyState, LoadError, Note, Segmented, SkeletonRows, TextField, type Tone } from '../../ui/basics';
import { download } from '../../ui/files';

const TONE: Record<LogLevel, Tone> = { Info: 'neutral', Warning: 'warn', Error: 'bad' };
/** More than this is only in the exported file. */
const MOST = 500;

/** Follows the logs while the screen is open. While it is paused, new lines are counted and kept aside. */
function useLogs(filter: LogFilter) {
  const api = useApi();
  const [lines, setLines] = useState<LogLine[]>();
  const [held, setHeld] = useState<LogLine[]>([]);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  const isPaused = useRef(false);
  const key = JSON.stringify(filter);
  useEffect(() => {
    let open = true;
    let stream: AsyncIterator<LogLine[]> | undefined;
    const follow = async () => {
      stream = api.streamLogs(JSON.parse(key) as LogFilter)[Symbol.asyncIterator]();
      for (let first = true; open; first = false) {
        const { done, value } = await stream.next();
        if (done || !open) return;
        const add = (before: LogLine[]) => [...value, ...before].slice(0, MOST);
        if (first) {
          setLines(value.slice(0, MOST));
          setHeld([]);
        } else if (isPaused.current) setHeld(add);
        else setLines((l = []) => add(l));
      }
    };
    follow().catch((e: unknown) => open && setError(e));
    return () => {
      open = false;
      void stream?.return?.();
    };
  }, [api, key, attempt]);
  const pause = (on: boolean) => {
    isPaused.current = on;
    setPaused(on);
    if (on) return;
    setLines((l = []) => [...held, ...l].slice(0, MOST));
    setHeld([]);
  };
  return { lines, waiting: held.length, paused, pause, error, retry: () => { setError(undefined); setLines(undefined); setAttempt((n) => n + 1); } };
}

export function TechnicalLogs() {
  const [level, setLevel] = useState<LogLevel | 'All'>('All');
  const [typed, setTyped] = useState('');
  const [text, setText] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setText(typed.trim()), 200);
    return () => clearTimeout(timer);
  }, [typed]);
  const filter: LogFilter = { level: level === 'All' ? undefined : level, text: text || undefined };
  const logs = useLogs(filter);
  const save = useAction((api) => api.exportLogs(filter).then((file) => { download(file); showToast(`${file.name} is saved in your downloads.`); }));
  const filtered = level !== 'All' || typed.trim() !== '';
  if (logs.error) return <LoadError title="The technical logs couldn’t be opened" error={logs.error} retry={logs.retry} />;
  return (
    <div className="stack g16">
      <Note>Logs never include document contents.</Note>
      <div className="filters">
        <Segmented<LogLevel | 'All'> label="Level" value={level} onChange={setLevel} options={[{ value: 'All', label: 'All' }, ...LOG_LEVELS.map((l) => ({ value: l, label: l }))]} />
        <TextField label="Filter by text" type="search" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <div className="push cluster">
          <Button onClick={() => logs.pause(!logs.paused)}>{logs.paused ? <><Play aria-hidden />Resume</> : <><Pause aria-hidden />Pause</>}</Button>
          <Button busy={save.busy} onClick={() => save.go()}><Download aria-hidden />Export</Button>
        </div>
      </div>
      <ActionError error={save.error} />
      <p className={logs.paused ? 'muted' : 'live'} role="status">{!logs.lines ? 'Opening the logs...' : logs.paused ? 'Paused. New lines wait until you resume.' : 'Live. The newest line is at the top.'}</p>
      {logs.paused && logs.waiting > 0 && <p className="muted small num">{plural(logs.waiting, 'new line')} waiting</p>}
      {!logs.lines ? <SkeletonRows />
        : logs.lines.length === 0 ? (
          <EmptyState icon={Terminal} action={filtered && <Button onClick={() => { setLevel('All'); setTyped(''); }}>Clear the filters</Button>}>{filtered ? 'No line matches these filters.' : 'Nothing has been logged yet.'}</EmptyState>
        ) : (
          <ul className="glass-flat list logs" aria-label="Technical logs">
            {logs.lines.map((l) => (
              <li key={l.id}>
                <span className="muted num log-time">{formatDay(l.at)}, {formatTime(l.at, true)}</span>
                <span className="log-level"><Badge tone={TONE[l.level]}>{l.level}</Badge></span>
                <span className="muted log-source">{l.source}</span>
                <span className="grow">{l.text}</span>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
