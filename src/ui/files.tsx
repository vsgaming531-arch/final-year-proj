import { Paperclip, Square, X } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { useApi, useQuery } from '../api/hooks';
import { messageOf } from '../api/OrchestratorApi';
import type { Attachment, TextFile } from '../domain/types';
import { plural } from '../domain/words';
import { addFiles } from '../state/documents';
import { Button, IconButton, Loading } from './basics';
import { Dialog } from './overlays';

export const DOCUMENT_TYPES = '.pdf,.docx,.doc,.xlsx,.xls,.png,.jpg,.jpeg,.tif,.tiff';

/** Hands a text file to the computer's own save location. */
export function download({ name, text }: TextFile) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** A button that opens the computer's own file picker. */
export function FileButton({ children, accept, multiple, kind, onFiles }: {
  children: ReactNode; accept?: string; multiple?: boolean; kind?: 'primary' | 'default'; onFiles: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={input} type="file" hidden accept={accept} multiple={multiple} onChange={(e) => {
        const files = [...(e.target.files ?? [])];
        e.target.value = '';
        if (files.length) onFiles(files);
      }} />
      <Button kind={kind} onClick={() => input.current?.click()}>{children}</Button>
    </>
  );
}

function AttachDialog({ onPick, onClose }: { onPick: (file: Attachment) => void; onClose: () => void }) {
  const api = useApi();
  const docs = useQuery((a) => a.listDocuments());
  const [error, setError] = useState('');
  /** Attaches the file straight away. It is read and indexed while the message is written. */
  const add = ([file]: File[]) => {
    let picked = false;
    addFiles(api, [file!], 'chat', (doc) => {
      if (picked) return;
      picked = true;
      const isNew = doc.status === 'queued';
      onPick({ docId: doc.id, name: doc.name, saved: isNew && !doc.temporary ? true : undefined });
    }).catch((e) => setError(messageOf(e)));
  };
  return (
    <Dialog title="Attach a file" wide onClose={onClose} actions={<><Button onClick={onClose}>Cancel</Button><FileButton accept={DOCUMENT_TYPES} onFiles={add}>Choose from this computer</FileButton></>}>
      <p className="muted">A file from this computer is saved to Documents too, unless this is turned off in Settings.</p>
      {error && <p className="field-error" role="alert">{error}</p>}
      {docs.data ? (
        <ul className="glass-flat list" style={{ maxHeight: 360, overflowY: 'auto' }}>
          {docs.data.filter((d) => d.status !== 'locked' && d.status !== 'duplicate').map((d) => (
            <li key={d.id}>
              <button type="button" className="doc-name" style={{ width: '100%', minHeight: 56, padding: '0 24px' }} onClick={() => onPick({ docId: d.id, name: d.name })}>
                <span className="grow cut strong">{d.name}</span>{d.pageCount && <span className="muted small">{plural(d.pageCount, 'page')}</span>}
              </button>
            </li>
          ))}
          {docs.data.length === 0 && <li className="row muted">No documents yet. Choose a file from this computer.</li>}
        </ul>
      ) : docs.error ? <p>Your documents couldn’t be opened. You can still choose a file from this computer.</p> : <Loading text="Opening your documents..." />}
    </Dialog>
  );
}

export function Composer({ label, showLabel, placeholder, send, text, onText, file, onFile, onSend, onStop, disabled, large, primary = true }: {
  label: string; showLabel?: boolean; placeholder: string; send: string; text: string; onText: (text: string) => void;
  file?: Attachment; onFile: (file?: Attachment) => void; onSend: () => void; /** Set while an agent is working on this conversation. */ onStop?: () => void; disabled?: boolean; large?: boolean; primary?: boolean;
}) {
  const [attaching, setAttaching] = useState(false);
  const id = useId();
  const ready = !disabled && text.trim() !== '';
  const attach = large
    ? <Button onClick={() => setAttaching(true)}><Paperclip aria-hidden />Attach a file</Button>
    : <IconButton label="Attach a file" onClick={() => setAttaching(true)}><Paperclip aria-hidden /></IconButton>;
  const box = (
    <textarea id={id} aria-label={showLabel ? undefined : label} rows={1} value={text} placeholder={placeholder}
      style={large ? { flex: '1 0 100%', height: 96, fontSize: 17, padding: '6px 8px' } : undefined}
      onChange={(e) => onText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          if (ready) onSend();
        }
      }} />
  );
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ready) onSend(); }}>
      {showLabel && <label className="label" htmlFor={id}>{label}</label>}
      <div className="composer glass-raised" style={large ? { flexWrap: 'wrap' } : undefined}>
        {large ? <>{box}{attach}</> : <>{attach}{box}</>}
        {file && (
          <span className="badge" style={{ minHeight: 44 }}>
            <span className="cut" style={{ maxWidth: 220 }}>{file.name}</span>
            <IconButton label={`Remove ${file.name}`} onClick={() => onFile(undefined)}><X aria-hidden /></IconButton>
          </span>
        )}
        {onStop && <Button onClick={onStop}><Square aria-hidden />Stop</Button>}
        <Button kind={primary ? 'primary' : 'default'} type="submit" disabled={!ready} className={large ? 'push' : undefined}>{send}</Button>
      </div>
      {attaching && <AttachDialog onClose={() => setAttaching(false)} onPick={(f) => { onFile(f); setAttaching(false); }} />}
    </form>
  );
}
