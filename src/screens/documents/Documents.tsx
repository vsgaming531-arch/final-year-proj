import { AlertTriangle, FileText, LayoutGrid, List, Lock, Upload } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { useSearchParams } from 'react-router';
import { refreshAll, useAction, useApi, useQuery } from '../../api/hooks';
import { messageOf } from '../../api/OrchestratorApi';
import type { Doc } from '../../domain/types';
import { formatDay, plural } from '../../domain/words';
import { ActionError, Badge, Banner, Button, LinkButton, LoadError, Paper, ProgressBar, Segmented, SkeletonRows, TextField, type Tone } from '../../ui/basics';
import { DOCUMENT_TYPES, FileButton } from '../../ui/files';
import { Page } from '../../ui/Shell';

const STATUS: Record<Doc['status'], { tone: Tone; text: (d: Doc) => string }> = {
  ready: { tone: 'ok', text: () => 'Ready' },
  reading: { tone: 'neutral', text: (d) => `Reading page ${d.pagesRead} of ${d.pageCount}` },
  attention: { tone: 'warn', text: () => 'Needs attention' },
  locked: { tone: 'warn', text: () => 'Locked' },
};
function meta(d: Doc) {
  const day = formatDay(d.addedAt);
  return `${plural(d.pageCount, 'page')}, ${d.madeByYou ? 'made by you' : 'added'} ${/^\d/.test(day) ? day : day.toLowerCase()}`;
}
const askAbout = (d: Doc) => `/chat?doc=${d.id}&name=${encodeURIComponent(d.name)}`;

export function Documents() {
  const api = useApi();
  const docs = useQuery((a) => a.listDocuments());
  const [params, setParams] = useSearchParams();
  const [layout, setLayout] = useState<'list' | 'grid'>('list');
  /** Files being read right now, newest first, until the list includes them. */
  const [adding, setAdding] = useState<Doc[]>([]);
  const [error, setError] = useState('');

  const add = async (files: File[]) => {
    setError('');
    try {
      for await (const { doc } of api.addDocuments(files)) setAdding((a) => (a.some((d) => d.id === doc.id) ? a.map((d) => (d.id === doc.id ? doc : d)) : [doc, ...a]));
      refreshAll();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const listed = docs.data ?? [];
  const known = new Map(listed.map((d) => [d.id, d]));
  const shown = [...adding.filter((d) => !known.has(d.id)), ...listed.map((d) => (d.status === 'reading' ? (adding.find((a) => a.id === d.id) ?? d) : d))];
  const selected = shown.find((d) => d.id === params.get('file')) ?? shown[0];
  const select = (d: Doc) => setParams({ file: d.id }, { replace: true });

  return (
    <Page title="Documents">
      <div className="cluster" style={{ minHeight: 52 }}>
        <h1 className="grow">Documents</h1>
        {shown.length > 0 && <Segmented label="Layout" value={layout} onChange={setLayout} options={[{ value: 'list', label: 'List', icon: List }, { value: 'grid', label: 'Grid', icon: LayoutGrid }]} />}
      </div>
      {error && <Banner tone="bad" title="The files couldn’t be added"><p>{error} Your originals are safe.</p></Banner>}
      {docs.error ? <LoadError title="Your documents couldn’t be opened" error={docs.error} retry={docs.retry} />
        : !docs.data ? <><p role="status" className="muted">Opening your documents...</p><SkeletonRows /></>
        : shown.length === 0 ? <EmptyDocuments onFiles={add} />
        : (
          <div className="cols">
            <div className="wide stack g16">
              <DropZone onFiles={add} />
              <PrivacyLine />
              <ul className={layout === 'list' ? 'card list clip' : 'gallery'} aria-label="Your documents">
                {shown.map((d) => <DocItem key={d.id} doc={d} layout={layout} selected={d === selected} onSelect={() => select(d)} />)}
              </ul>
            </div>
            {selected && <Preview key={selected.id} doc={selected} page={params.get('file') === selected.id ? Number(params.get('page')) || undefined : undefined} />}
          </div>
        )}
    </Page>
  );
}

const PrivacyLine = () => <p className="muted cluster"><Lock aria-hidden />Files are read on this computer and stay on it.</p>;

function useDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => { e.preventDefault(); setOver(true); },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        setOver(false);
        const files = [...e.dataTransfer.files];
        if (files.length) onFiles(files);
      },
    },
  };
}
function DropZone({ onFiles }: { onFiles: (files: File[]) => void }) {
  const { over, handlers } = useDrop(onFiles);
  return (
    <div className={over ? 'drop over' : 'drop'} {...handlers}>
      <Upload aria-hidden className="accent-ink" />
      <p className="grow"><b>Drop files here to add them.</b><span className="muted block">Scans, photos, PDF, Word or Excel</span></p>
      <FileButton multiple accept={DOCUMENT_TYPES} onFiles={onFiles}>Choose files</FileButton>
    </div>
  );
}
function EmptyDocuments({ onFiles }: { onFiles: (files: File[]) => void }) {
  const { over, handlers } = useDrop(onFiles);
  return (
    <>
      <div className={over ? 'drop over' : 'drop'} style={{ flex: 1, maxHeight: 440, flexDirection: 'column', justifyContent: 'center', textAlign: 'center', padding: 40 }} {...handlers}>
        <Upload aria-hidden className="accent-ink" style={{ width: 32, height: 32 }} />
        <h2>Drop your first document here</h2>
        <p className="muted" style={{ maxWidth: 460 }}>Scans, photos, PDF, Word and Excel files all work. When a file says Ready, you can ask questions about it.</p>
        <div className="cluster" style={{ justifyContent: 'center' }}>
          <FileButton kind="primary" multiple accept={DOCUMENT_TYPES} onFiles={onFiles}>Choose files</FileButton>
          <Button onClick={() => onFiles([new File([], 'Sample-inspection-report.pdf')])}>Use the sample report</Button>
        </div>
      </div>
      <PrivacyLine />
    </>
  );
}

function DocItem({ doc, layout, selected, onSelect }: { doc: Doc; layout: 'list' | 'grid'; selected: boolean; onSelect: () => void }) {
  const status = STATUS[doc.status];
  const body = (
    <>
      <button type="button" className="doc-name" aria-pressed={selected} onClick={onSelect}>
        <FileText aria-hidden className="muted" />
        <span style={{ minWidth: 0 }}><span className="cut block strong"><span className="sr">Preview </span>{doc.name}</span><span className="muted small">{meta(doc)}</span></span>
      </button>
      <span className="start" style={{ alignSelf: layout === 'grid' ? 'flex-start' : 'center' }}><Badge tone={status.tone}>{status.text(doc)}</Badge></span>
      {doc.status === 'locked'
        ? <Button onClick={onSelect} aria-label={`Unlock this file: ${doc.name}`}>Unlock this file</Button>
        : <LinkButton to={askAbout(doc)} aria-label={`Ask about this document: ${doc.name}`}>Ask about this document</LinkButton>}
    </>
  );
  return layout === 'list'
    ? <li className={`row doc-row${selected ? ' on' : ''}`} style={{ minHeight: 76 }}>{body}</li>
    : <li className={`card stack doc-row${selected ? ' on' : ''}`} style={{ padding: 16 }}>{body}</li>;
}

function Preview({ doc, page }: { doc: Doc; page?: number }) {
  const pages = page ? doc.pages.filter((p) => p.page === page) : doc.pages;
  return (
    <aside className="card narrow stack g16" aria-label="Preview" style={{ padding: 20 }}>
      <div><h2 className="cut" style={{ fontSize: 17 }}>{doc.name}</h2><p className="muted small">{meta(doc)}{page ? `, showing page ${page}` : ''}</p></div>
      {doc.status === 'locked' ? <Unlock doc={doc} /> : (
        <>
          <Paper heading={doc.heading} height={350}>
            {pages.length === 0 && <p>The text shows here once the file is read.</p>}
            {pages.map((p) => (
              <div key={p.page} style={{ marginBottom: 12 }}>
                <p style={{ fontWeight: 600 }}>Page {p.page}</p>
                {p.lines.map((l) => <p key={l} style={{ marginBottom: 6 }}>{l}</p>)}
              </div>
            ))}
          </Paper>
          {doc.status === 'attention' && <NeedsAttention doc={doc} />}
          {doc.status === 'reading' && <ProgressBar label={`Reading ${doc.name}`} part={(doc.pagesRead ?? 0) / doc.pageCount} text={`Reading page ${doc.pagesRead} of ${doc.pageCount}. You can ask about the pages read so far.`} />}
          {doc.status !== 'attention' && <LinkButton kind="primary" to={askAbout(doc)}>Ask about this document</LinkButton>}
        </>
      )}
    </aside>
  );
}
function NeedsAttention({ doc }: { doc: Doc }) {
  const resolve = useAction((api, how: 'fix' | 'use as is') => api.resolveDocument(doc.id, how));
  return (
    <>
      <div className="msg warn" style={{ padding: '14px 16px', gap: 12 }}><AlertTriangle aria-hidden /><p>{doc.problem}</p></div>
      <ActionError error={resolve.error} />
      <div className="cluster">
        <FileButton kind="primary" accept={DOCUMENT_TYPES} onFiles={() => void resolve.go('fix')}>Fix this file</FileButton>
        <Button busy={resolve.busy} onClick={() => resolve.go('use as is')}>Use as it is</Button>
      </div>
    </>
  );
}
function Unlock({ doc }: { doc: Doc }) {
  const [password, setPassword] = useState('');
  const unlock = useAction((api) => api.unlockDocument(doc.id, password));
  const skip = useAction((api) => api.resolveDocument(doc.id, 'skip'));
  return (
    <form className="stack g16" onSubmit={(e) => { e.preventDefault(); void unlock.go(); }}>
      <div className="msg warn" style={{ padding: '14px 16px', gap: 12 }}><Lock aria-hidden /><p>{doc.problem} The file itself is safe.</p></div>
      <TextField label="Password for this file" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} error={unlock.error ? messageOf(unlock.error) : undefined} />
      <ActionError error={skip.error} />
      <div className="cluster"><Button kind="primary" type="submit" busy={unlock.busy}>Unlock and add</Button><Button busy={skip.busy} onClick={() => skip.go()}>Skip this file</Button></div>
    </form>
  );
}
