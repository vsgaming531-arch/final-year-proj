import { FileSearch } from 'lucide-react';
import { useState } from 'react';
import { useQuery } from '../../api/hooks';
import type { Doc, RunInput } from '../../domain/types';
import { plural } from '../../domain/words';
import { Button, Checkbox, LoadError, Loading, TextField } from '../../ui/basics';
import { Dialog } from '../../ui/overlays';

function words(scope: string[] | undefined, docs: Doc[] | undefined) {
  if (!scope) return docs ? `All documents (${docs.filter((d) => d.status === 'ready').length})` : 'All documents';
  if (scope.length === 1) return docs?.find((d) => d.id === scope[0])?.name ?? 'One document';
  return plural(scope.length, 'document');
}

/**
 * Shows which documents are used and lets the person change that for the next question.
 * Under an answer, `used` is the question it answered.
 */
export function ScopeChip({ scope, onChange, used }: { scope?: string[]; onChange: (scope?: string[]) => void; used?: RunInput }) {
  const docs = useQuery((api) => api.listDocuments());
  const [choosing, setChoosing] = useState(false);
  const text = used?.file ? used.file.name : words(used ? used.scope : scope, docs.data);
  return (
    <>
      <button type="button" className="chip-btn" onClick={() => setChoosing(true)}>
        <FileSearch aria-hidden className="muted" /><span className="cut">Using: {text}</span><span className="sr">. Change for the next question</span>
      </button>
      {choosing && <ScopeDialog scope={scope} onClose={() => setChoosing(false)} onSave={(s) => { onChange(s); setChoosing(false); }} />}
    </>
  );
}

function ScopeDialog({ scope, onClose, onSave }: { scope?: string[]; onClose: () => void; onSave: (scope?: string[]) => void }) {
  const docs = useQuery((api) => api.listDocuments());
  const [all, setAll] = useState(!scope);
  const [picked, setPicked] = useState(scope ?? []);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const ready = docs.data?.filter((d) => d.status === 'ready') ?? [];
  const shown = ready.filter((d) => d.name.toLowerCase().includes(name.trim().toLowerCase()));
  const save = () => {
    if (!all && picked.length === 0) return setError('Tick at least one document, or choose All documents.');
    onSave(all ? undefined : picked);
  };
  return (
    <Dialog title="Which documents should answers use?" wide onClose={onClose} onSubmit={save} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit">Use these documents</Button></>}>
      {docs.error ? <LoadError part title="Your documents couldn’t be opened" error={docs.error} retry={docs.retry} /> : !docs.data ? <Loading text="Opening your documents..." /> : (
        <fieldset className="stack">
          <legend className="sr">Documents to use</legend>
          <label className="check"><input type="radio" name="scope" checked={all} onChange={() => setAll(true)} />All documents ({ready.length})</label>
          <label className="check"><input type="radio" name="scope" checked={!all} onChange={() => setAll(false)} />Only the ones I choose{picked.length > 0 && !all && ` (${picked.length})`}</label>
          {!all && (
            <>
              <TextField label="Filter by name" type="search" value={name} onChange={(e) => setName(e.target.value)} />
              <div className="glass-flat scroll" style={{ padding: '4px 16px' }} tabIndex={0} role="region" aria-label="Documents you can choose">
                {shown.map((d) => <Checkbox key={d.id} label={d.name} checked={picked.includes(d.id)} onChange={(on) => { setError(''); setPicked((p) => (on ? [...p, d.id] : p.filter((id) => id !== d.id))); }} />)}
                {shown.length === 0 && <p className="muted" style={{ padding: '12px 0' }}>No document has that name.</p>}
              </div>
              {error && <p className="field-error" role="alert">{error}</p>}
            </>
          )}
        </fieldset>
      )}
    </Dialog>
  );
}
