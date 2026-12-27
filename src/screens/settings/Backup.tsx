import { Download, Upload } from 'lucide-react';
import { useState } from 'react';
import { refreshAll, useAction, useApi } from '../../api/hooks';
import { ApiError, messageOf } from '../../api/OrchestratorApi';
import type { BackupInfo, ConfigPlan } from '../../domain/types';
import { plural, whenInSentence } from '../../domain/words';
import { showToast } from '../../state/ui';
import { clearUserState } from '../../state/user';
import { ActionError, Button, TextField } from '../../ui/basics';
import { download, FileButton } from '../../ui/files';
import { Dialog } from '../../ui/overlays';
import { Row } from './Work';

const MIN_PASSWORD = 10;

/** For administrators. */
export function BackupRows() {
  const [making, setMaking] = useState(false);
  const [file, setFile] = useState<File>();
  return (
    <>
      <Row title="Make a backup" text="One file, locked with a password you choose"><Button onClick={() => setMaking(true)}><Download aria-hidden />Make a backup</Button></Row>
      <Row title="Restore a backup" text="Replaces everything here, also when the backup is from another computer"><FileButton accept=".json" onFiles={([f]) => setFile(f)}><Upload aria-hidden />Choose a backup</FileButton></Row>
      {making && <MakeBackup onClose={() => setMaking(false)} />}
      {file && <RestoreBackup file={file} onClose={() => setFile(undefined)} />}
    </>
  );
}

function MakeBackup({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [errors, setErrors] = useState<{ password?: string; again?: string }>({});
  const make = useAction(async (api) => {
    const file = await api.createBackup(password);
    download(file);
    showToast(`${file.name} is saved in your downloads.`);
  });
  const submit = async () => {
    const found = { password: password.length < MIN_PASSWORD ? `Use at least ${MIN_PASSWORD} characters.` : undefined, again: again === password ? undefined : 'This isn’t the same password.' };
    setErrors(found);
    if (!Object.values(found).some(Boolean) && (await make.go())) onClose();
  };
  return (
    <Dialog title="Make a backup" onClose={onClose} onSubmit={submit} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={make.busy}>Save the backup</Button></>}>
      <p>It holds the people, documents, agents, automations, sessions, settings and the audit log. Models are too large, so add them again on another computer.</p>
      <TextField label="Password for this backup" type="password" autoComplete="new-password" value={password} error={errors.password} help="Without it nobody can open the backup, and it can’t be reset." onChange={(e) => setPassword(e.target.value)} />
      <TextField label="The same password again" type="password" autoComplete="new-password" value={again} error={errors.again} onChange={(e) => setAgain(e.target.value)} />
      <ActionError error={make.error} />
    </Dialog>
  );
}

/** Opens a backup first, so it is clear what is in it before anything is replaced. Afterwards someone from the backup logs in. */
export function RestoreBackup({ file, fresh, onClose }: { file: File; /** Nothing is on this computer yet. */ fresh?: boolean; onClose: () => void }) {
  const api = useApi();
  const [password, setPassword] = useState('');
  const [info, setInfo] = useState<BackupInfo>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const wrongPassword = error instanceof ApiError && error.code === 'password' ? error.message : undefined;
  const submit = async () => {
    if (!password) return setError(new ApiError('password', 'Enter the password of this backup.'));
    setBusy(true);
    setError(undefined);
    try {
      const text = await file.text();
      if (!info) setInfo(await api.openBackup(text, password));
      else {
        await api.restoreBackup(text, password);
        clearUserState();
        onClose();
        // Nobody is signed in now, so the screen behind this goes to logging in.
        refreshAll();
        return;
      }
    } catch (e) {
      setError(e);
    }
    setBusy(false);
  };
  return (
    <Dialog key={info ? 'replace' : 'open'} title={info ? (fresh ? 'Use this backup?' : 'Replace everything on this computer?') : 'Restore a backup'} onClose={onClose} onSubmit={submit}
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind={info && !fresh ? 'danger' : 'primary'} type="submit" busy={busy}>{info ? (fresh ? 'Use this backup' : 'Replace everything') : 'Open the backup'}</Button></>}>
      {!info ? (
        <>
          <p style={{ overflowWrap: 'anywhere' }}>{file.name}</p>
          <TextField label="Password of this backup" type="password" autoComplete="off" data-autofocus value={password} error={wrongPassword} help="The one that was chosen when it was made" onChange={(e) => { setPassword(e.target.value); setError(undefined); }} />
        </>
      ) : (
        <>
          <p><b>{info.workspace}</b>, saved {whenInSentence(info.madeAt)}</p>
          <p>{[plural(info.people, 'person').replace('persons', 'people'), plural(info.documents, 'document'), plural(info.agents, 'agent'), plural(info.automations, 'automation'), plural(info.sessions, 'session')].join(', ')}</p>
          {!fresh && <p>Everything that is here now is deleted, and agents that are working are stopped. This can’t be undone, so make a backup of this computer first if you need it.</p>}
          <p>Log in afterwards with a name and password from the backup. Models aren’t in it, so add them in Settings if they are missing.</p>
        </>
      )}
      {!wrongPassword && <ActionError error={error} />}
    </Dialog>
  );
}

/** For administrators. */
export function ConfigRows() {
  const api = useApi();
  const save = useAction(async (a) => {
    const file = await a.exportConfig();
    download(file);
    showToast(`${file.name} is saved in your downloads.`);
  });
  const [opened, setOpened] = useState<{ name: string; text: string; plan: ConfigPlan }>();
  const [error, setError] = useState('');
  const choose = async (file: File) => {
    setError('');
    try {
      const text = await file.text();
      setOpened({ name: file.name, text, plan: await api.checkConfig(text) });
    } catch (e) {
      setError(messageOf(e));
    }
  };
  return (
    <>
      <Row title="Export the configuration" text="Saves a file that anyone can read. It holds no passwords, people or documents."><Button busy={save.busy} onClick={() => void save.go()}><Download aria-hidden />Export</Button></Row>
      <Row title="Import a configuration" text="You see every change before it is made"><FileButton accept=".json" onFiles={([f]) => void choose(f!)}><Upload aria-hidden />Import</FileButton></Row>
      {(error || !!save.error) && <div style={{ padding: '8px 24px' }}><ActionError error={error ? new Error(error) : save.error} /></div>}
      {opened && <ImportConfig {...opened} onClose={() => setOpened(undefined)} />}
    </>
  );
}

function ImportConfig({ name, text, plan, onClose }: { name: string; text: string; plan: ConfigPlan; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [missing, setMissing] = useState('');
  const use = useAction((api) => api.importConfig(text, password));
  const wrongPassword = use.error instanceof ApiError && use.error.code === 'password' ? use.error.message : undefined;
  const nothing = plan.changes.length === 0;
  const submit = async () => {
    if (nothing) return onClose();
    if (!password) return setMissing('Enter your password to continue.');
    if (!(await use.go())) return;
    showToast(`${plural(plan.changes.length, 'change')} made from ${name}.`);
    onClose();
  };
  return (
    <Dialog wide title={nothing ? 'Nothing to change' : `Make ${plural(plan.changes.length, 'change')}?`} onClose={onClose} onSubmit={submit}
      actions={nothing ? <Button kind="primary" type="submit">Close</Button> : <><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={use.busy}>Make these changes</Button></>}>
      {nothing ? <p>This computer is already set up like {name}.</p> : (
        <ul className="glass-flat list" style={{ maxHeight: 280, overflowY: 'auto' }} tabIndex={0} aria-label="Changes">{plan.changes.map((c) => <li className="row" key={c}>{c}</li>)}</ul>
      )}
      {plan.skipped.map((t) => <p className="muted" key={t}>{t}</p>)}
      {!nothing && <p className="muted">Folders, apps and programs that aren’t in the file stay as they are.</p>}
      {!nothing && <TextField label="Your password" type="password" autoComplete="current-password" value={password} error={missing || wrongPassword} onChange={(e) => { setPassword(e.target.value); setMissing(''); use.clearError(); }} />}
      {!wrongPassword && <ActionError error={use.error} />}
    </Dialog>
  );
}
