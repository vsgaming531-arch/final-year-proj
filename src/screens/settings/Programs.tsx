import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useAction, useQuery } from '../../api/hooks';
import { ApiError, isConflict } from '../../api/OrchestratorApi';
import type { AllowedProgram, ProgramPolicy } from '../../domain/types';
import { showToast } from '../../state/ui';
import { ActionError, Button, Checkbox, IconButton, LoadError, Loading, SelectField, TextField } from '../../ui/basics';
import { ConflictBanner, ConflictDialog, useSavedRev } from '../../ui/conflict';
import { download } from '../../ui/files';
import { Dialog } from '../../ui/overlays';

const POLICIES: { value: ProgramPolicy; label: string; done: string }[] = [
  { value: 'ask', label: 'Ask every time', done: 'Agents ask before every program.' },
  { value: 'list', label: 'Ask unless on this list', done: 'Programs on the list run without asking.' },
  { value: 'never', label: 'Never allow', done: 'Agents can’t run programs any more.' },
];
const POLICY_HELP: Record<ProgramPolicy, string> = {
  ask: 'Someone has to allow each program before it runs. The list below isn’t used.',
  list: 'A program on the list runs straight away in its folder. Any other program still asks.',
  never: 'Every program is stopped, also the ones on the list.',
};
const nameOf = (policy: ProgramPolicy) => POLICIES.find((p) => p.value === policy)!.label;

/** The programs agents may run in the sealed area, and when they have to ask. For administrators. */
export function ProgramRows() {
  const rules = useQuery((api) => api.listPrograms());
  const saved = useSavedRev();
  const save = useAction(async (api, list: AllowedProgram[], policy: ProgramPolicy) => saved.save('programs', await api.savePrograms(list, policy, { rev: rules.data!.rev })));
  const [adding, setAdding] = useState(false);
  if (!rules.data) return <div className="pad">{rules.error ? <LoadError part title="The list of programs couldn’t be opened" error={rules.error} retry={rules.retry} /> : <Loading text="Opening the list of programs..." />}</div>;
  const { list, policy, rev } = rules.data;
  const busy = save.busy || saved.behind('programs', rev);
  const change = async (next: AllowedProgram[], to: ProgramPolicy, mine: string, done: string) => {
    saved.mine.current = mine;
    if (await save.go(next, to)) showToast(done);
  };
  return (
    <>
      <div style={{ padding: '16px 24px' }}>
        <SelectField label="When an agent wants to run a program" value={policy} disabled={busy} help={POLICY_HELP[policy]} options={POLICIES}
          onChange={(v) => void change(list, v as ProgramPolicy, `When an agent wants to run a program: ${nameOf(v as ProgramPolicy)}`, POLICIES.find((p) => p.value === v)!.done)} />
        {!!save.error && !isConflict(save.error) && <ActionError error={save.error} />}
      </div>
      <div className="cluster" style={{ padding: '8px 24px' }}>
        <div className="grow"><h3 className="muted" style={{ fontSize: 14 }}>Programs</h3>{list.length === 0 && <p>No programs yet.</p>}</div>
        <Button onClick={() => setAdding(true)}><Plus aria-hidden />Add a program</Button>
      </div>
      {list.map((p) => (
        <div className="row" key={p.id} style={{ minHeight: 64 }}>
          <span className="grow"><span className="strong block">{p.name}</span><span className="muted small">May run in {p.folder}</span></span>
          <IconButton label={`Remove ${p.name} from the list`} disabled={busy} onClick={() => void change(list.filter((x) => x.id !== p.id), policy, `Programs without ${p.name}`, `${p.name} is off the list.`)}><Trash2 aria-hidden /></IconButton>
        </div>
      ))}
      {adding && <AddProgram onClose={() => setAdding(false)} onAdded={(name) => showToast(`${name} is on the list.`)} />}
      <ConflictDialog error={save.error} mine={saved.mine.current} onReload={() => { save.clearError(); rules.retry(); }} />
    </>
  );
}

/** Adds one program for one folder, with the password of the administrator. Chat opens it with both filled in. */
export function AddProgram({ name: startName = '', folder: startFolder = '', onClose, onAdded }: { name?: string; folder?: string; onClose: () => void; onAdded: (name: string) => void }) {
  const rules = useQuery((api) => api.listPrograms());
  const access = useQuery((api) => api.access());
  const [name, setName] = useState(startName);
  const [folder, setFolder] = useState(startFolder);
  const [stopAsking, setStopAsking] = useState(true);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ name?: string; folder?: string; password?: string }>({});
  const folders = access.data?.flatMap((r) => (r.kind === 'folder' ? [r.folder] : [])) ?? [];
  const program = { id: crypto.randomUUID(), name: name.trim(), folder };
  const add = useAction((api) => api.savePrograms([...rules.data!.list, program], rules.data!.policy === 'ask' && stopAsking ? 'list' : rules.data!.policy, { rev: rules.data!.rev, password }));
  const wrongPassword = add.error instanceof ApiError && add.error.code === 'password' ? add.error.message : undefined;
  const loadError = rules.error ?? access.error;
  const submit = async () => {
    const found = { name: name.trim() ? undefined : 'Enter the name of the program.', folder: folder ? undefined : 'Choose a folder.', password: password ? undefined : 'Enter your password to continue.' };
    setErrors(found);
    if (Object.values(found).some(Boolean) || !(await add.go())) return;
    onAdded(name.trim());
    onClose();
  };
  const keep = () => {
    download({ name: 'My-program.txt', text: `Not added, because someone else changed the list first.\r\n\r\n${program.name} may run in ${folder}\r\n` });
    showToast('My-program.txt is saved in your downloads.');
    onClose();
  };
  return (
    <Dialog title="Add a program" onClose={onClose} onSubmit={submit} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={add.busy} disabled={!rules.data || !access.data}>Add this program</Button></>}>
      <p>Agents can run it in the sealed test area, which has no internet.</p>
      {loadError ? <LoadError part title="The list of programs couldn’t be opened" error={loadError} retry={() => { rules.retry(); access.retry(); }} /> : (
        <>
          <TextField label="Program" autoComplete="off" value={name} error={errors.name} help="The exact name of the file, for example count.py" onChange={(e) => setName(e.target.value)} />
          <SelectField label="Folder it may run in" value={folder} error={errors.folder} disabled={!access.data} onChange={setFolder}
            options={[{ value: '', label: access.data && folders.length === 0 ? 'No folders in Folder access yet' : 'Choose a folder' }, ...folders.map((f) => ({ value: f, label: f }))]} />
          {rules.data?.policy === 'ask' && <Checkbox label="Stop asking about programs on this list" checked={stopAsking} onChange={setStopAsking} />}
          {rules.data?.policy === 'never' && <p className="muted">Agents may never run programs at the moment, so this has no effect until you change that rule.</p>}
          <TextField label="Your password" type="password" autoComplete="current-password" value={password} error={errors.password ?? wrongPassword} onChange={(e) => { setPassword(e.target.value); add.clearError(); }} />
        </>
      )}
      {isConflict(add.error) ? <ConflictBanner onReload={() => { add.clearError(); rules.retry(); }} onCopy={keep} /> : !wrongPassword && <ActionError error={add.error} />}
    </Dialog>
  );
}
