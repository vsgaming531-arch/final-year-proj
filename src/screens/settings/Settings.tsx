import { Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useAction, useQuery, useSession } from '../../api/hooks';
import { isConflict } from '../../api/OrchestratorApi';
import { ROLES, type Person, type Role, type Settings as SettingsData, type SettingsChange } from '../../domain/types';
import { KEEP_DAYS } from '../../domain/config';
import { agentLimitText } from '../../domain/limits';
import { canAdminister, plural } from '../../domain/words';
import { setFullScreen, useFullScreen } from '../../state/fullscreen';
import { showToast, usePreferences, type ThemeChoice } from '../../state/ui';
import { ActionError, Button, LoadError, Loading, Segmented, SelectField, Switch, TextField } from '../../ui/basics';
import { FACES, PersonAvatar } from '../../ui/Avatar';
import { ConflictDialog, useSavedRev } from '../../ui/conflict';
import { FileButton } from '../../ui/files';
import { Confirm, Dialog } from '../../ui/overlays';
import { Page } from '../../ui/Shell';
import { AccessRows } from './AccessRows';
import { BackupRows, ConfigRows } from './Backup';
import { Menu } from './Menu';
import { PAGES, pageOf } from './pages';
import { ProgramRows } from './Programs';
import { AwakeRow, awakeWords, CheckRows, FallbackRows, LimitRows, QuickRows, Row, wordLimitText, type Rows } from './Work';

/** Settings that belong together: a heading with an action beside it, and a card with one row for each setting. */
function Group({ id, title, text, action, children }: { id: string; title: string; text?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="set-group" aria-labelledby={id}>
      <div className="cluster"><div className="grow"><h3 id={id} tabIndex={-1}>{title}</h3>{text && <p className="muted small">{text}</p>}</div>{action}</div>
      <div className="glass-flat list">{children}</div>
    </section>
  );
}

export function Settings() {
  const settings = useQuery((api) => api.settings());
  const session = useSession().data;
  const fullScreen = useFullScreen((s) => s.on);
  const saved = useSavedRev();
  const save = useAction(async (api, c: SettingsChange) => saved.save('settings', await api.changeSettings(c, settings.data!.rev)));
  const { theme, setTheme, reduceMotion, setReduceMotion, reduceTransparency, setReduceTransparency } = usePreferences();
  const [advanced, setAdvanced] = useState(false);
  const [adding, setAdding] = useState(false);
  const [emptying, setEmptying] = useState(false);
  const [params, setParams] = useSearchParams();
  const admin = !!session && canAdminister(session.role);
  const s = settings.data;

  // Other screens open a section by name.
  const show = params.get('show');
  const page = PAGES.find((p) => p.id === (show ? pageOf(show) : params.get('page'))) ?? PAGES[0];
  useEffect(() => {
    if (!s || !show) return;
    const heading = document.getElementById(show);
    heading?.scrollIntoView?.({ block: 'center' });
    heading?.focus({ preventScroll: true });
    setParams({ page: page.id }, { replace: true });
  }, [s, show, page.id, setParams]);
  useEffect(() => {
    // Another page starts at its top, unless the effect above looks for a group on it.
    if (!new URLSearchParams(window.location.search).has('show')) document.getElementById('main')?.scrollTo?.({ top: 0 });
  }, [page.id]);

  // Until the new version is read, another change would be based on the old one.
  const change = { ...save, busy: save.busy || (!!s && saved.behind('settings', s.rev)) };
  const apply = async (c: SettingsChange, done: string) => {
    saved.mine.current = inWords(c, s?.people ?? []);
    const ok = await change.go(c);
    if (ok) showToast(done);
    return ok;
  };
  const reload = () => { change.clearError(); settings.retry(); };
  const rows = s && { s, admin, busy: change.busy, apply };
  const me = s?.people.find((p) => p.id === session?.user.id);
  return (
    <Page title="Settings">
      <div className="set">
        <Menu page={page.id} admin={admin} />
        <div className="set-page">
          <header><h2 id={page.id === 'profile' ? 'profile' : undefined} tabIndex={-1}>{page.name}</h2><p className="muted">{page.text}</p></header>
          {!isConflict(change.error) && <ActionError error={change.error} />}
          <ConflictDialog error={change.error} mine={saved.mine.current} onReload={reload} />
          {!s || !rows ? (settings.error ? <LoadError title="Settings couldn’t be opened" error={settings.error} retry={settings.retry} /> : <Loading text="Opening settings..." />) : pageContent(s, rows)}
        </div>
      </div>
      {emptying && s && (
        <Confirm danger title="Empty the recycle folder?" keep="Keep the files" act={`Delete ${plural(s.storage.recycleFiles, 'file')} for good`} onClose={() => setEmptying(false)}
          onConfirm={async () => { await apply({ kind: 'emptyRecycle' }, 'The recycle folder is empty.'); }}>
          <p>{plural(s.storage.recycleFiles, 'file')} ({s.storage.recycleSize}) will be deleted for everyone in {session?.workspace}. This can’t be undone.</p>
        </Confirm>
      )}
      {adding && s && <AddPerson taken={s.people} onClose={() => setAdding(false)} onAdd={(name, role) => apply({ kind: 'addPerson', name, role }, `${name} is added as ${role}.`)} />}
    </Page>
  );

  function pageContent(s: SettingsData, rows: Rows): ReactNode {
    switch (page.id) {
      case 'profile':
        return me && <section className="glass-flat" aria-labelledby="profile"><Profile key={me.id} person={me} busy={change.busy} onSave={(name, avatar) => apply({ kind: 'profile', name, avatar }, 'Your profile is saved.')} /></section>;
      case 'appearance':
        return (
          <>
            <Group id="appearance" title="Colours">
              <Row title="Theme" text="System follows the setting of this computer"><Segmented<ThemeChoice> label="Theme" value={theme} onChange={setTheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} /></Row>
            </Group>
            <Group id="effects" title="Effects">
              <Row title="Reduce motion" text="Turns off fades and slides"><Switch hideLabel label="Reduce motion" on={reduceMotion} onChange={setReduceMotion} /></Row>
              <Row title="Reduce transparency" text="Makes every panel solid"><Switch hideLabel label="Reduce transparency" on={reduceTransparency} onChange={setReduceTransparency} /></Row>
            </Group>
            <Group id="window" title="Window">
              <Row title="Full screen" text="F11 does the same"><Switch hideLabel label="Full screen (F11)" on={fullScreen} onChange={(on) => void setFullScreen(on)} /></Row>
            </Group>
          </>
        );
      case 'shortcuts':
        return (
          <>
            <Group id="quick-entry" title="Quick entry" text="Send a request without leaving what you are doing."><QuickRows {...rows} /></Group>
            <Group id="keys" title="Other keys">
              <Row title="Hide or show the sidebar"><kbd>Ctrl+B</kbd></Row>
              <Row title="Fill the screen, or leave it"><kbd>F11</kbd></Row>
              <Row title="Close what is open"><kbd>Esc</kbd></Row>
              <Row title="Start a new line in a message"><kbd>Shift+Enter</kbd></Row>
            </Group>
          </>
        );
      case 'models':
        return (
          <>
            <Group id="models" title="On this computer" action={<><Switch label="Technical names" on={advanced} onChange={setAdvanced} />
              <FileButton onFiles={([f]) => void apply({ kind: 'addModel', fileName: f!.name, sizeMB: f!.size / 1_000_000 }, `${f!.name} is added.`)}><Upload aria-hidden />Add from a file</FileButton></>}>
              {s.models.length === 0 && <p className="row muted" style={{ minHeight: 68 }}>No models yet. Add one from a file.</p>}
              {s.models.map((m) => (
                <Row key={m.id} title={m.name} text={<>{m.use}{advanced && m.technicalName && <span className="mono block">{m.technicalName}</span>}</>}><span className="muted">{m.size}</span></Row>
              ))}
            </Group>
            <Group id="model-fallback" title="When a model can’t run"><FallbackRows {...rows} /></Group>
            <Group id="check" title="Does everything run properly?"><CheckRows /></Group>
          </>
        );
      case 'work':
        return (
          <>
            <Group id="limits" title="Limits" text={admin ? undefined : 'Only administrators can change these.'}><LimitRows {...rows} /></Group>
            <Group id="power" title="Power"><AwakeRow {...rows} /></Group>
            <Group id="suggestions" title="Suggestions">
              <Row title="Let agents suggest better instructions" text="Every suggestion goes through the normal review. Agents can never change what they are allowed to do.">
                <Switch hideLabel label="Let agents suggest better instructions" on={s.suggestions} disabled={change.busy} onChange={(on) => void apply({ kind: 'suggestions', on }, on ? 'Agents can now suggest better instructions.' : 'Suggestions are off.')} />
              </Row>
            </Group>
          </>
        );
      case 'access':
        return (
          <>
            <Group id="folder-access" title="Folder access" text={admin ? 'Agents can only open these folders and use these apps, and only in the ways ticked here.' : 'Agents can only open these folders and use these apps. Only administrators can change this.'}><AccessRows editable={admin} /></Group>
            {admin && <Group id="allowed-programs" title="Allowed programs" text="Programs always run in the sealed area, which has no internet. Adding one needs your password."><ProgramRows /></Group>}
          </>
        );
      case 'people':
        return (
          <Group id="people-and-roles" title={plural(s.people.length, 'person').replace('persons', 'people')} text={admin ? undefined : 'Only administrators can change roles.'} action={admin && <Button onClick={() => setAdding(true)}><Plus aria-hidden />Add a person</Button>}>
            {s.people.map((p) => (
              <div className="row" key={p.id} style={{ minHeight: 68 }}>
                <PersonAvatar name={p.name} avatar={p.avatar} />
                <span className="grow strong">{p.name}{p.id === me?.id && <span className="muted small block">You</span>}</span>
                {admin
                  ? <select className="field" style={{ width: 190 }} aria-label={`Role for ${p.name}`} value={p.role} disabled={change.busy} onChange={(e) => void apply({ kind: 'role', userId: p.id, role: e.target.value as Role }, `${p.name} is now ${e.target.value}.`)}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
                  : <span>{p.role}</span>}
              </div>
            ))}
          </Group>
        );
      case 'files':
        return (
          <>
            <Group id="documents" title="Documents" text="They are kept on this computer, so you can ask about them later.">
              <Row title="Save files from Chat" text="Files you attach in Chat are kept in Documents">
                <Switch hideLabel label="Save files from Chat" on={s.documents.saveFromChat} disabled={change.busy} onChange={(on) => void apply({ kind: 'saveFromChat', on }, on ? 'Files from Chat are saved to Documents.' : 'Files from Chat are no longer saved.')} />
              </Row>
              <Row title="Keep removed documents" text="You can put them back until then">
                {admin
                  ? <select className="field" style={{ width: 210 }} aria-label="Keep removed documents" value={s.documents.keepRemovedDays} disabled={change.busy} onChange={(e) => void apply({ kind: 'keepRemoved', days: Number(e.target.value) }, `Removed documents are kept for ${e.target.value} days.`)}>{KEEP_DAYS.map((d) => <option key={d} value={d}>{d} days</option>)}</select>
                  : <span>{s.documents.keepRemovedDays} days</span>}
              </Row>
            </Group>
            <Group id="storage" title="Storage" text="Files that agents remove go to the recycle folder first.">
              <Row title="Recycle folder" text={s.storage.recycleFiles === 0 ? 'Empty' : `${s.storage.recycleSize}, ${plural(s.storage.recycleFiles, 'file')}`}>
                {admin ? <Button disabled={s.storage.recycleFiles === 0} onClick={() => setEmptying(true)}><Trash2 aria-hidden />Empty now</Button> : <span className="muted small">Only administrators can empty it</span>}
              </Row>
              <Row title="Undo history"><span>Kept for {s.storage.undoDays} days</span></Row>
              <Row title="Temporary files"><span>Cleared when you exit</span></Row>
            </Group>
          </>
        );
      case 'backup':
        return (
          <>
            <Group id="backup" title="Backup" text="People, documents, agents and settings, in one locked file.">{admin ? <BackupRows /> : <p className="row muted" style={{ minHeight: 68 }}>Only administrators can make or restore a backup.</p>}</Group>
            <Group id="configuration" title="Configuration" text="Only how Orchestrator is set up, without people and documents.">{admin ? <ConfigRows /> : <p className="row muted" style={{ minHeight: 68 }}>Only administrators can export or import the configuration.</p>}</Group>
          </>
        );
    }
  }
}

/** A change in plain words, for the copy someone keeps when it couldn't be saved. */
function inWords(c: SettingsChange, people: Person[]): string {
  const onOff = (on: boolean) => (on ? 'On' : 'Off');
  switch (c.kind) {
    case 'role': return `Role of ${people.find((p) => p.id === c.userId)?.name}: ${c.role}`;
    case 'addPerson': return `New person: ${c.name}, ${c.role}`;
    case 'addModel': return `New model from the file ${c.fileName}`;
    case 'emptyRecycle': return 'Empty the recycle folder';
    case 'suggestions': return `Let agents suggest better instructions: ${onOff(c.on)}`;
    case 'saveFromChat': return `Save files from Chat: ${onOff(c.on)}`;
    case 'keepRemoved': return `Keep removed documents: ${c.days} days`;
    case 'fallback': return `Use a backup model: ${onOff(c.on)}`;
    case 'keepAwake': return `Keep this computer awake: ${awakeWords(c.when)}`;
    case 'maxAgents': return `Agents at the same time: ${agentLimitText(c.count)}`;
    case 'maxWords': return `Length of an answer: ${wordLimitText(c.count)}`;
    case 'quickEntry': return `Quick entry: ${c.on ? c.keys : 'Off'}`;
    case 'profile': return `Display name: ${c.name}`;
  }
}

function Profile({ person, busy, onSave }: { person: Person; busy: boolean; onSave: (name: string, avatar?: string) => Promise<boolean> }) {
  const [name, setName] = useState(person.name);
  const [avatar, setAvatar] = useState(person.avatar);
  const [error, setError] = useState('');
  const changed = name.trim() !== person.name || avatar !== person.avatar;
  return (
    <form className="pad stack g16" noValidate onSubmit={(e) => {
      e.preventDefault();
      if (!name.trim()) return setError('Enter the name others should see.');
      void onSave(name.trim(), avatar);
    }}>
      <div style={{ maxWidth: 360 }}><TextField label="Display name" value={name} error={error} autoComplete="off" onChange={(e) => { setName(e.target.value); setError(''); }} help="You also use this name to log in." /></div>
      <fieldset>
        <legend className="label">Picture</legend>
        <div className="faces">
          {[undefined, ...FACES].map((face, i) => (
            <label className="face" key={face ?? 'initials'}>
              <input type="radio" name="face" checked={avatar === face} onChange={() => setAvatar(face)} />
              <span className="sr">{face ? `Face ${i}` : 'Your initials'}</span>
              <PersonAvatar name={name.trim() || person.name} avatar={face} />
            </label>
          ))}
        </div>
      </fieldset>
      <Button kind="primary" type="submit" className="start" busy={busy} disabled={!changed}>Save profile</Button>
    </form>
  );
}

function AddPerson({ taken, onClose, onAdd }: { taken: Person[]; onClose: () => void; onAdd: (name: string, role: Role) => Promise<boolean> }) {
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('Office staff');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name.trim()) return setError('Enter a name to continue.');
    if (taken.some((p) => p.name.toLowerCase() === name.trim().toLowerCase())) return setError('Someone here already has this name.');
    setBusy(true);
    // The page behind says what went wrong when it couldn't be added.
    await onAdd(name.trim(), role);
    onClose();
  };
  return (
    <Dialog title="Add a person" onClose={onClose} onSubmit={submit} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={busy}>Add this person</Button></>}>
      <TextField label="Name" value={name} error={error} onChange={(e) => setName(e.target.value)} />
      <SelectField label="Role" value={role} onChange={(r) => setRole(r as Role)} options={ROLES.map((r) => ({ value: r, label: r }))} />
    </Dialog>
  );
}
