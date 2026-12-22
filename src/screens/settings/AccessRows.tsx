import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useAction, useQuery } from '../../api/hooks';
import { isConflict } from '../../api/OrchestratorApi';
import type { AccessRule, Sensitivity } from '../../domain/types';
import { listPermissions, PERMISSION_WORDS, PERMISSIONS, plural } from '../../domain/words';
import { showToast } from '../../state/ui';
import { ActionError, Badge, Button, Checkbox, LoadError, Loading, SelectField, Switch, TextField } from '../../ui/basics';
import { ConflictDialog, useSavedRev } from '../../ui/conflict';
import { Dialog } from '../../ui/overlays';

/** The folders agents may open and the apps they may use. */
export function AccessRows({ editable }: { editable: boolean }) {
  const rules = useQuery((a) => a.access());
  const saved = useSavedRev();
  const update = useAction(async (a, rule: AccessRule) => saved.save(rule.id, await a.updateAccess(rule)));
  const [adding, setAdding] = useState<AccessRule['kind'] | null>(null);
  if (!rules.data) return <div className="pad">{rules.error ? <LoadError part title="The access list couldn’t be opened" error={rules.error} retry={rules.retry} /> : <Loading text="Opening the access list..." />}</div>;
  const locked = (r: AccessRule) => update.busy || saved.behind(r.id, r.rev);
  const change = async (rule: AccessRule) => {
    saved.mine.current = rule.kind === 'folder' ? `Access for ${rule.folder}: ${listPermissions(rule.can) || 'Nothing allowed'}. Sensitivity: ${rule.sensitivity}` : `${rule.app}: ${rule.allowed ? 'Allowed' : 'Not allowed'}`;
    if (await update.go(rule)) showToast(`Access for ${rule.kind === 'folder' ? rule.folder : rule.app} is changed.`);
  };
  return (
    <>
      <ConflictDialog error={update.error} mine={saved.mine.current} onReload={() => { update.clearError(); rules.retry(); }} />
      {!!update.error && !isConflict(update.error) && <div style={{ padding: '8px 24px' }}><ActionError error={update.error} /></div>}
      <Heading kind="folder" rules={rules.data} editable={editable} onAdd={() => setAdding('folder')} />
      {rules.data.map((r) => r.kind === 'folder' && (
        <div key={r.id} style={{ padding: '12px 24px' }}>
          <div className="cluster">
            <h4 className="grow">{r.folder}{r.files !== undefined && <span className="muted small block" style={{ fontWeight: 400 }}>{plural(r.files, 'file')}</span>}</h4>
            {editable ? (
              <select className="field" style={{ width: 170 }} aria-label={`Sensitivity of ${r.folder}`} value={r.sensitivity} disabled={locked(r)} onChange={(e) => void change({ ...r, sensitivity: e.target.value as Sensitivity })}>
                <option>Normal</option><option>Confidential</option>
              </select>
            ) : <Badge tone={r.sensitivity === 'Confidential' ? 'warn' : 'neutral'}>{r.sensitivity}</Badge>}
          </div>
          {editable ? (
            <fieldset className="perms" style={{ padding: 0 }}>
              <legend className="sr">What agents may do in {r.folder}</legend>
              {PERMISSIONS.map((p) => <Checkbox key={p} label={PERMISSION_WORDS[p]} checked={r.can.includes(p)} disabled={locked(r)} onChange={(on) => void change({ ...r, can: PERMISSIONS.filter((x) => (x === p ? on : r.can.includes(x))) })} />)}
            </fieldset>
          ) : <p>{listPermissions(r.can) || 'Nothing allowed'}</p>}
        </div>
      ))}
      <Heading kind="app" rules={rules.data} editable={editable} onAdd={() => setAdding('app')} />
      {rules.data.map((r) => r.kind === 'app' && (
        <div className="row" key={r.id} style={{ minHeight: 64 }}>
          <div className="grow"><h4>{r.app}</h4>{r.use && <p className="muted small">{r.use}</p>}</div>
          <Badge tone={r.allowed ? 'ok' : 'neutral'}>{r.allowed ? 'Allowed' : 'Not allowed'}</Badge>
          {editable && <Switch hideLabel label={`Allow ${r.app}`} on={r.allowed} disabled={locked(r)} onChange={(allowed) => void change({ ...r, allowed })} />}
        </div>
      ))}
      {adding && <AddAccess kind={adding} onClose={() => setAdding(null)} />}
    </>
  );
}

function Heading({ kind, rules, editable, onAdd }: { kind: AccessRule['kind']; rules: AccessRule[]; editable: boolean; onAdd: () => void }) {
  const some = rules.some((r) => r.kind === kind);
  return (
    <div className="cluster" style={{ padding: '8px 24px' }}>
      <div className="grow">
        <h3 className="muted" style={{ fontSize: 14 }}>{kind === 'folder' ? 'Folders' : 'Apps'}</h3>
        {!some && <p>{kind === 'folder' ? 'No folders yet, so agents only see files you give them.' : 'No apps yet, so agents can’t use any.'}</p>}
      </div>
      {editable && <Button onClick={onAdd}><Plus aria-hidden />{kind === 'folder' ? 'Add a folder' : 'Add an app'}</Button>}
    </div>
  );
}

/** Adds a folder that agents may look at, or an app they may use. */
export function AddAccess({ kind, onClose }: { kind: AccessRule['kind']; onClose: () => void }) {
  const [name, setName] = useState('');
  const [sensitivity, setSensitivity] = useState<Sensitivity>('Normal');
  const [error, setError] = useState('');
  const folder = kind === 'folder';
  const add = useAction((a) => {
    const id = crypto.randomUUID();
    return a.updateAccess(folder ? { kind, id, folder: name.trim(), sensitivity, can: ['look'], rev: 0 } : { kind, id, app: name.trim(), use: '', allowed: true, rev: 0 });
  });
  const submit = async () => {
    if (!name.trim()) return setError(folder ? 'Enter the name of the folder.' : 'Enter the name of the app.');
    if (!(await add.go())) return;
    showToast(`${name.trim()} is added.`);
    onClose();
  };
  return (
    <Dialog title={folder ? 'Add a folder' : 'Add an app'} onClose={onClose} onSubmit={submit} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={add.busy}>{folder ? 'Add this folder' : 'Add this app'}</Button></>}>
      <TextField label={folder ? 'Folder name' : 'App name'} autoComplete="off" value={name} error={error} onChange={(e) => { setName(e.target.value); setError(''); }} />
      {folder && <SelectField label="Sensitivity" value={sensitivity} onChange={(v) => setSensitivity(v as Sensitivity)} options={[{ value: 'Normal', label: 'Normal' }, { value: 'Confidential', label: 'Confidential' }]} help="Agents can look at files in a new folder. You can allow more in Settings." />}
      <ActionError error={add.error} />
    </Dialog>
  );
}
