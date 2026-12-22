import { FileText, HardDrive, LayoutGrid, List, RotateCcw, SearchX, Upload } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useAction, useApi, useQuery } from '../../api/hooks';
import { messageOf } from '../../api/OrchestratorApi';
import type { Doc, DocSource, StorageStats } from '../../domain/types';
import { formatDay, formatMB, plural } from '../../domain/words';
import { addFiles, isReading, useReading } from '../../state/documents';
import { showToast } from '../../state/ui';
import { ActionError, Badge, Banner, Button, EmptyState, LoadError, Loading, ProgressBar, Segmented, SelectField, SkeletonRows, TextField, type Tone } from '../../ui/basics';
import { DOCUMENT_TYPES, FileButton } from '../../ui/files';
import { Page } from '../../ui/Shell';
import { docMeta, partDone, SOURCE_WORDS } from './describe';
import { DocumentDetail } from './DocumentDetail';

const STATUS: Record<Doc['status'], { tone: Tone; text: (d: Doc) => string }> = {
  queued: { tone: 'neutral', text: () => 'Queued' },
  reading: { tone: 'neutral', text: (d) => (d.pagesRead && d.pageCount ? `Reading page ${d.pagesRead} of ${d.pageCount}` : 'Reading') },
  indexing: { tone: 'neutral', text: () => 'Indexing' },
  ready: { tone: 'ok', text: () => 'Ready' },
  attention: { tone: 'warn', text: () => 'Needs attention' },
  locked: { tone: 'warn', text: () => 'Locked' },
  duplicate: { tone: 'warn', text: () => 'Already in Documents' },
};

type StatusFilter = 'all' | 'ready' | 'reading' | 'attention' | 'locked' | 'removed';
const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'ready', label: 'Ready' }, { value: 'reading', label: 'Being read' }, { value: 'attention', label: 'Needs attention' }, { value: 'locked', label: 'Locked' }, { value: 'removed', label: 'Removed' },
];
function hasStatus(d: Doc, filter: StatusFilter) {
  if (filter === 'all') return true;
  if (filter === 'reading') return isReading(d);
  if (filter === 'attention') return d.status === 'attention' || d.status === 'duplicate';
  return d.status === filter;
}

export function Documents() {
  const api = useApi();
  const docs = useQuery((a) => a.listDocuments());
  const stats = useQuery((a) => a.storageStats());
  const removed = useQuery((a) => a.listRemovedDocuments());
  const reading = useReading((s) => s.docs);
  const [params, setParams] = useSearchParams();
  const [layout, setLayout] = useState<'list' | 'grid'>('list');
  const [name, setName] = useState('');
  const [source, setSource] = useState<'all' | DocSource>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [error, setError] = useState('');

  const add = (files: File[]) => {
    setError('');
    addFiles(api, files, 'upload').catch((e) => setError(messageOf(e)));
  };
  const all = (docs.data ?? []).map((d) => ({ ...d, ...reading[d.id], usedIn: d.usedIn }));
  const shown = all.filter((d) => hasStatus(d, status) && (source === 'all' || d.source === source) && d.name.toLowerCase().includes(name.trim().toLowerCase()));
  const wanted = params.get('file');
  const missing = !!docs.data && !!wanted && !all.some((d) => d.id === wanted);
  const selected = all.find((d) => d.id === wanted) ?? shown[0];
  const page = wanted === selected?.id ? Number(params.get('page')) || undefined : undefined;
  const select = (d: Doc) => setParams({ file: d.id }, { replace: true });
  const clear = () => { setName(''); setSource('all'); setStatus('all'); };

  return (
    <Page title="Documents">
      <div className="cluster" style={{ minHeight: 52 }}>
        <div className="grow"><h1>Documents</h1><p className="muted" style={{ marginTop: 4 }}>Orchestrator keeps these, so you can ask about them at any time.</p></div>
        {all.length > 0 && <Segmented label="Layout" value={layout} onChange={setLayout} options={[{ value: 'list', label: 'List', icon: List }, { value: 'grid', label: 'Grid', icon: LayoutGrid }]} />}
      </div>
      {error && <Banner tone="bad" title="The files couldn’t be added"><p>{error} Your originals are safe.</p></Banner>}
      {docs.error ? <LoadError title="Your documents couldn’t be opened" error={docs.error} retry={docs.retry} />
        : !docs.data ? <><p role="status" className="muted">Opening your documents...</p><SkeletonRows /></>
        : all.length === 0 && status !== 'removed' ? <><EmptyDocuments onFiles={add} />{!!removed.data?.length && <Button kind="quiet" className="start" onClick={() => setStatus('removed')}>See removed documents</Button>}</>
        : (
          <>
            {stats.data && <Summary stats={stats.data} />}
            <DropZone onFiles={add} />
            <div className="filters" role="group" aria-label="Filters">
              <TextField label="Filter by name" type="search" value={name} onChange={(e) => setName(e.target.value)} />
              <SelectField label="Source" value={source} onChange={(v) => setSource(v as typeof source)} options={[{ value: 'all', label: 'All' }, { value: 'upload', label: 'Uploaded' }, { value: 'chat', label: 'From chat' }]} />
              <SelectField label="Status" value={status} onChange={(v) => setStatus(v as StatusFilter)} options={STATUS_FILTERS} />
              <p className="muted small push" role="status" style={{ lineHeight: '44px' }}>{status !== 'removed' && shown.length !== all.length && `Showing ${shown.length} of ${all.length}`}</p>
            </div>
            {missing && <Banner tone="warn" title="That document is no longer here" alert={false}><p>It was removed from Documents. If it was removed recently, choose Removed under Status to put it back.</p></Banner>}
            {status === 'removed' ? <Removed name={name} /> : shown.length === 0 ? <EmptyState icon={SearchX} action={<Button onClick={clear}>Show all documents</Button>}>No document matches these filters.</EmptyState> : (
              <div className="cols">
                <div className="wide">
                  <ul className={layout === 'list' ? 'card list clip' : 'gallery'} aria-label="Your documents">
                    {shown.map((d) => <DocItem key={d.id} doc={d} layout={layout} selected={d === selected} onSelect={() => select(d)} />)}
                  </ul>
                </div>
                {selected && <DocumentDetail key={selected.id} doc={selected} page={page} original={all.find((d) => d.id === selected.duplicateOf)} />}
              </div>
            )}
          </>
        )}
    </Page>
  );
}

function Summary({ stats: s }: { stats: StorageStats }) {
  const parts = [
    `${plural(s.ready, 'document')} ready`, s.reading && `${s.reading} reading`, s.attention && `${s.attention} need${s.attention === 1 ? 's' : ''} attention`, s.locked && `${s.locked} locked`, `${formatMB(s.sizeMB)} on this computer`,
  ].filter(Boolean);
  return <p className="cluster" style={{ gap: 8 }}><HardDrive aria-hidden className="muted" /><span>{parts.join(' · ')}</span></p>;
}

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
      <p className="grow"><b>Drop files here to add them.</b><span className="muted block">Scans, photos, PDF, Word or Excel. They are read on this computer and stay on it.</span></p>
      <FileButton multiple accept={DOCUMENT_TYPES} onFiles={onFiles}>Choose files</FileButton>
    </div>
  );
}
function EmptyDocuments({ onFiles }: { onFiles: (files: File[]) => void }) {
  const { over, handlers } = useDrop(onFiles);
  return (
    <div className={over ? 'drop over' : 'drop'} style={{ flex: 1, maxHeight: 440, flexDirection: 'column', justifyContent: 'center', textAlign: 'center', padding: 40 }} {...handlers}>
      <Upload aria-hidden className="accent-ink" style={{ width: 32, height: 32 }} />
      <h2>Drop your first document here</h2>
      <p className="muted" style={{ maxWidth: 460 }}>Scans, photos, PDF, Word and Excel files all work. They are read on this computer and stay on it. When a file says Ready, you can ask questions about it.</p>
      <FileButton kind="primary" multiple accept={DOCUMENT_TYPES} onFiles={onFiles}>Choose files</FileButton>
    </div>
  );
}

function DocItem({ doc, layout, selected, onSelect }: { doc: Doc; layout: 'list' | 'grid'; selected: boolean; onSelect: () => void }) {
  const status = STATUS[doc.status];
  const part = partDone(doc);
  return (
    <li className={`doc-line doc-row${layout === 'grid' ? ' card' : ''}${selected ? ' on' : ''}`}>
      <div className="cluster">
        <button type="button" className="doc-name" style={{ minWidth: 200 }} aria-pressed={selected} onClick={onSelect}>
          <FileText aria-hidden className="muted" />
          <span style={{ minWidth: 0 }}><span className="cut block strong" title={doc.name}><span className="sr">Show </span>{doc.name}</span><span className="muted small">{docMeta(doc)}</span></span>
        </button>
        <Badge>{SOURCE_WORDS[doc.source]}</Badge>
        <span className="num"><Badge tone={status.tone}>{status.text(doc)}</Badge></span>
      </div>
      {part !== undefined && <ProgressBar thin label={`${doc.name}: ${doc.status}`} part={part} />}
    </li>
  );
}

function Removed({ name }: { name: string }) {
  const removed = useQuery((a) => a.listRemovedDocuments());
  const restore = useAction((a, id: string) => a.restoreDocument(id));
  if (!removed.data) return removed.error ? <LoadError part title="Removed documents couldn’t be opened" error={removed.error} retry={removed.retry} /> : <Loading text="Opening removed documents..." />;
  const shown = removed.data.filter((d) => d.name.toLowerCase().includes(name.trim().toLowerCase()));
  if (shown.length === 0) return <p className="muted">No removed documents. When you remove one, you can put it back from here.</p>;
  return (
    <>
      <ActionError error={restore.error} />
      <ul className="card list" aria-label="Removed documents">
        {shown.map((d) => (
          <li className="row" key={d.id} style={{ minHeight: 64 }}>
            <FileText aria-hidden className="muted" />
            <span className="grow"><span className="strong block">{d.name}</span><span className="muted small">Removed {formatDay(d.removedAt).toLowerCase()}</span></span>
            <Button disabled={restore.busy} aria-label={`Put back ${d.name}`} onClick={async () => { if (await restore.go(d.id)) showToast(`${d.name} is back in Documents.`); }}><RotateCcw aria-hidden />Put back</Button>
          </li>
        ))}
      </ul>
    </>
  );
}
