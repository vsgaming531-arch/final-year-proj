import { AlertTriangle, Lock, RotateCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useAction, useApi, useQuery } from '../../api/hooks';
import { messageOf } from '../../api/OrchestratorApi';
import type { Doc } from '../../domain/types';
import { plural } from '../../domain/words';
import { isReading, readAgain, removeWithUndo } from '../../state/documents';
import { showToast } from '../../state/ui';
import { ActionError, Button, LinkButton, Paper, ProgressBar, TextField } from '../../ui/basics';
import { DOCUMENT_TYPES, FileButton } from '../../ui/files';
import { Confirm } from '../../ui/overlays';
import { docMeta, partDone, SOURCE_WORDS } from './describe';

const askAbout = (d: Doc) => `/chat?doc=${d.id}&name=${encodeURIComponent(d.name)}`;

export function DocumentDetail({ doc, page, original }: { doc: Doc; page?: number; original?: Doc }) {
  const api = useApi();
  const [removing, setRemoving] = useState(false);
  const pages = page ? doc.pages.filter((p) => p.page === page) : doc.pages;
  const part = partDone(doc);
  return (
    <aside className="card narrow stack g16" aria-label="Preview" style={{ padding: 20 }}>
      <div><h2 style={{ fontSize: 17, overflowWrap: 'anywhere' }}>{doc.name}</h2><p className="muted small">{SOURCE_WORDS[doc.source]}, {docMeta(doc)}{page ? `, showing page ${page}` : ''}</p></div>
      {doc.status === 'locked' ? <Unlock doc={doc} /> : doc.status === 'duplicate' ? <Duplicate doc={doc} original={original} /> : (
        <>
          <Paper heading={doc.heading} height={300}>
            {pages.length === 0 && <p>{doc.status === 'ready' ? 'There is no preview for this file. You can still ask about it.' : 'The text shows here once the file is read.'}</p>}
            {pages.map((p) => (
              <div key={p.page} style={{ marginBottom: 12 }}>
                <p style={{ fontWeight: 600 }}>Page {p.page}</p>
                {p.lines.map((l) => <p key={l} style={{ marginBottom: 6 }}>{l}</p>)}
              </div>
            ))}
          </Paper>
          {doc.status === 'attention' && <NeedsAttention doc={doc} />}
          {part !== undefined && (
            <ProgressBar label={`Progress of ${doc.name}`} part={part}
              text={doc.status === 'reading' ? `Reading page ${doc.pagesRead} of ${doc.pageCount}. You can ask about the pages read so far.` : 'Indexing, so answers can point to the right page.'} />
          )}
          {doc.status === 'reading' && part === undefined && <p className="muted" role="status">Reading the file.</p>}
          {doc.status === 'queued' && <p className="muted">Waiting for its turn. Files are read one at a time.</p>}
          {doc.status !== 'attention' && <LinkButton kind="primary" to={askAbout(doc)}>Ask about this document</LinkButton>}
        </>
      )}
      {doc.status !== 'duplicate' && (
        <>
          <section className="rule stack g8">
            <h3>Where it is used</h3>
            {doc.usedIn.length === 0 ? <p className="muted">No answer has used it yet.</p> : (
              <ul>{doc.usedIn.map((s) => <li key={s.sessionId}><Link className="link-btn" to={`/chat?session=${s.sessionId}`}>{s.title}</Link></li>)}</ul>
            )}
          </section>
          {!isReading(doc) && <Button kind="danger" className="start" onClick={() => setRemoving(true)}><Trash2 aria-hidden />Remove from Documents</Button>}
        </>
      )}
      {removing && <RemoveDialog doc={doc} onClose={() => setRemoving(false)} onConfirm={() => removeWithUndo(api, doc)} />}
    </aside>
  );
}

function RemoveDialog({ doc, onClose, onConfirm }: { doc: Doc; onClose: () => void; onConfirm: () => Promise<void> }) {
  const days = useQuery((a) => a.settings()).data?.documents.keepRemovedDays ?? 30;
  return (
    <Confirm danger title={`Remove ${doc.name} from Documents?`} keep="Keep it" act="Remove from Documents" onClose={onClose} onConfirm={onConfirm}>
      <p>Questions can no longer use it. Undo for {plural(days, 'day')}.</p>
    </Confirm>
  );
}

function NeedsAttention({ doc }: { doc: Doc }) {
  const api = useApi();
  const [error, setError] = useState<unknown>();
  const resolve = useAction((a, how: 'fix' | 'use as is') => a.resolveDocument(doc.id, how));
  const again = () => {
    setError(undefined);
    readAgain(api, doc.id).catch(setError);
  };
  return (
    <>
      <div className="msg warn" style={{ padding: 16, gap: 12 }}><AlertTriangle aria-hidden /><p>{doc.problem}</p></div>
      <ActionError error={error ?? resolve.error} />
      <div className="cluster">
        <Button kind="primary" disabled={resolve.busy} onClick={again}><RotateCw aria-hidden />Read again</Button>
        <FileButton accept={DOCUMENT_TYPES} onFiles={() => void resolve.go('fix')}>Choose a better scan</FileButton>
        <Button busy={resolve.busy} onClick={() => resolve.go('use as is')}>Use as it is</Button>
      </div>
    </>
  );
}

function Duplicate({ doc, original }: { doc: Doc; original?: Doc }) {
  const resolve = useAction((api, how: 'keep one' | 'replace') => api.resolveDocument(doc.id, how));
  const choose = async (how: 'keep one' | 'replace') => {
    if (await resolve.go(how)) showToast(how === 'replace' ? `${doc.name} is replaced with the new copy.` : `Kept the ${doc.name} that was already here.`);
  };
  return (
    <>
      <div className="msg warn" style={{ padding: 16, gap: 12 }}><AlertTriangle aria-hidden /><p><b>Already in Documents.</b> A file with this name is here{original ? `: ${docMeta(original)}` : ''}. Keep that one, or replace it with the new copy.</p></div>
      <ActionError error={resolve.error} />
      <div className="cluster"><Button kind="primary" busy={resolve.busy} onClick={() => choose('keep one')}>Keep one</Button><Button disabled={resolve.busy} onClick={() => choose('replace')}>Replace</Button></div>
    </>
  );
}

function Unlock({ doc }: { doc: Doc }) {
  const [password, setPassword] = useState('');
  const unlock = useAction((api) => api.unlockDocument(doc.id, password));
  const skip = useAction((api) => api.resolveDocument(doc.id, 'skip'));
  return (
    <form className="stack g16" onSubmit={(e) => { e.preventDefault(); void unlock.go(); }}>
      <div className="msg warn" style={{ padding: 16, gap: 12 }}><Lock aria-hidden /><p>{doc.problem} The file itself is safe.</p></div>
      <TextField label="Password for this file" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} error={unlock.error ? messageOf(unlock.error) : undefined} />
      <ActionError error={skip.error} />
      <div className="cluster"><Button kind="primary" type="submit" busy={unlock.busy}>Unlock and add</Button><Button busy={skip.busy} onClick={() => skip.go()}>Skip this file</Button></div>
    </form>
  );
}
