import { Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useAction, useQuery, useSession } from '../../api/hooks';
import { ROLES, type Role, type SettingsChange } from '../../domain/types';
import { canAdminister, plural } from '../../domain/words';
import { setFullScreen, useFullScreen } from '../../state/fullscreen';
import { showToast, usePreferences, type ThemeChoice } from '../../state/ui';
import { ActionError, Badge, Button, LoadError, Loading, Segmented, SelectField, Switch, TextField } from '../../ui/basics';
import { FileButton } from '../../ui/files';
import { Confirm, Dialog } from '../../ui/overlays';
import { Page } from '../../ui/Shell';
import { AccessRows } from './AccessRows';

function Section({ id, title, text, action, children }: { id: string; title: string; text: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="setting" aria-labelledby={id}>
      <div className="about"><h2 id={id} tabIndex={-1}>{title}</h2><p className="muted">{text}</p>{action && <div style={{ marginTop: 12 }}>{action}</div>}</div>
      <div className="glass-flat list">{children}</div>
    </section>
  );
}

export function Settings() {
  const settings = useQuery((api) => api.settings());
  const session = useSession().data;
  const fullScreen = useFullScreen((s) => s.on);
  const change = useAction((api, c: SettingsChange) => api.changeSettings(c));
  const { theme, setTheme, reduceMotion, setReduceMotion, reduceTransparency, setReduceTransparency } = usePreferences();
  const [advanced, setAdvanced] = useState(false);
  const [adding, setAdding] = useState(false);
  const [emptying, setEmptying] = useState(false);
  const [params, setParams] = useSearchParams();
  const admin = !!session && canAdminister(session.role);
  const s = settings.data;

  // Other screens open a section by name.
  const show = params.get('show');
  useEffect(() => {
    if (!s || !show) return;
    const heading = document.getElementById(show);
    heading?.scrollIntoView?.({ block: 'center' });
    heading?.focus({ preventScroll: true });
    setParams({}, { replace: true });
  }, [s, show, setParams]);

  const apply = async (c: SettingsChange, done: string) => {
    if (await change.go(c)) showToast(done);
  };
  return (
    <Page title="Settings">
      <div className="cluster"><h1 className="grow">Settings</h1><Switch label="Advanced" on={advanced} onChange={setAdvanced} /></div>
      <ActionError error={change.error} />
      {!s ? (settings.error ? <LoadError title="Settings couldn’t be opened" error={settings.error} retry={settings.retry} /> : <Loading text="Opening settings..." />) : (
        <>
          <Section id="models" title="Models" text="A model is the part that reads and writes for you. All of them run on this computer."
            action={<FileButton onFiles={([f]) => void apply({ kind: 'addModel', fileName: f!.name, sizeMB: f!.size / 1_000_000 }, `${f!.name} is added.`)}><Upload aria-hidden />Add from a file</FileButton>}>
            {s.models.length === 0 && <p className="row muted" style={{ minHeight: 64 }}>No models yet. Add one from a file.</p>}
            {s.models.map((m) => (
              <div className="row" key={m.id} style={{ minHeight: 64 }}>
                <span className="grow"><span className="strong block">{m.name}</span><span className="muted small block">{m.use}</span>{advanced && m.technicalName && <span className="mono muted">{m.technicalName}</span>}</span>
                <span className="muted">{m.size}</span><Badge tone="ok">Ready</Badge>
              </div>
            ))}
          </Section>
          <Section id="people-and-roles" title="People and roles" text="Supervisors and administrators can approve agents, but never their own work."
            action={admin ? <Button onClick={() => setAdding(true)}><Plus aria-hidden />Add a person</Button> : <p className="muted small">Only administrators can change roles.</p>}>
            {s.people.map((p) => (
              <div className="row" key={p.id} style={{ minHeight: 64 }}>
                <span className="grow strong">{p.name}</span>
                {admin
                  ? <select className="field" style={{ width: 190 }} aria-label={`Role for ${p.name}`} value={p.role} disabled={change.busy} onChange={(e) => void apply({ kind: 'role', userId: p.id, role: e.target.value as Role }, `${p.name} is now ${e.target.value}.`)}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
                  : <span>{p.role}</span>}
              </div>
            ))}
          </Section>
          <Section id="folder-access" title="Folder access" text={admin ? 'Agents can only open these folders and use these apps, and only in the ways ticked here.' : 'Agents can only open these folders and use these apps. Only administrators can change this.'}>
            <AccessRows editable={admin} />
          </Section>
          <Section id="documents" title="Documents" text="Documents are kept on this computer, so you can ask about them later.">
            <div className="row" style={{ minHeight: 68 }}><span className="grow"><span className="strong block">Save files from Chat</span><span className="muted small">Files you attach in Chat are kept in Documents</span></span>
              <Switch hideLabel label="Save files from Chat" on={s.documents.saveFromChat} disabled={change.busy} onChange={(on) => void apply({ kind: 'saveFromChat', on }, on ? 'Files from Chat are saved to Documents.' : 'Files from Chat are no longer saved.')} /></div>
            <div className="row" style={{ minHeight: 68 }}><span className="grow"><span className="strong block">Keep removed documents</span><span className="muted small">You can put them back until then</span></span>
              {admin
                ? <select className="field" style={{ width: 190 }} aria-label="Keep removed documents" value={s.documents.keepRemovedDays} disabled={change.busy} onChange={(e) => void apply({ kind: 'keepRemoved', days: Number(e.target.value) }, `Removed documents are kept for ${e.target.value} days.`)}>{[7, 30, 90].map((d) => <option key={d} value={d}>{d} days</option>)}</select>
                : <span>{s.documents.keepRemovedDays} days</span>}</div>
          </Section>
          <Section id="appearance" title="Appearance" text="Changes apply straight away.">
            <div className="row" style={{ minHeight: 68 }}><span className="grow strong">Theme</span>
              <Segmented<ThemeChoice> label="Theme" value={theme} onChange={setTheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} /></div>
            <div className="row" style={{ minHeight: 68 }}><span className="grow"><span className="strong block">Reduce motion</span><span className="muted small">Turns off fades and slides</span></span><Switch hideLabel label="Reduce motion" on={reduceMotion} onChange={setReduceMotion} /></div>
            <div className="row" style={{ minHeight: 68 }}><span className="grow"><span className="strong block">Reduce transparency</span><span className="muted small">Makes every panel solid</span></span><Switch hideLabel label="Reduce transparency" on={reduceTransparency} onChange={setReduceTransparency} /></div>
            <div className="row" style={{ minHeight: 68 }}><span className="grow strong">Full screen (F11)</span><Switch hideLabel label="Full screen (F11)" on={fullScreen} onChange={(on) => void setFullScreen(on)} /></div>
          </Section>
          <Section id="storage" title="Storage" text="Files that agents remove go to the recycle folder first.">
            <div className="row" style={{ minHeight: 64 }}><span className="grow"><span className="strong block">Recycle folder</span><span className="muted small">{s.storage.recycleFiles === 0 ? 'Empty' : `${s.storage.recycleSize}, ${plural(s.storage.recycleFiles, 'file')}`}</span></span>
              {admin ? <Button disabled={s.storage.recycleFiles === 0} onClick={() => setEmptying(true)}><Trash2 aria-hidden />Empty now</Button> : <span className="muted small">Only administrators can empty it</span>}</div>
            <div className="row" style={{ minHeight: 64 }}><span className="grow strong">Undo history</span><span>Kept for {s.storage.undoDays} days</span></div>
            <div className="row" style={{ minHeight: 64 }}><span className="grow strong">Temporary files</span><span>Cleared when you exit</span></div>
          </Section>
          <Section id="suggestions" title="Suggestions" text="Off unless you turn it on. Every suggestion goes through the normal review.">
            <div className="row" style={{ minHeight: 68 }}><span className="grow"><span className="strong">Let agents suggest better instructions.</span> They can never change what they are allowed to do.</span>
              <Switch hideLabel label="Let agents suggest better instructions" on={s.suggestions} disabled={change.busy} onChange={(on) => void apply({ kind: 'suggestions', on }, on ? 'Agents can now suggest better instructions.' : 'Suggestions are off.')} /></div>
          </Section>
          {emptying && (
            <Confirm danger title="Empty the recycle folder?" keep="Keep the files" act={`Delete ${plural(s.storage.recycleFiles, 'file')} for good`} onClose={() => setEmptying(false)}
              onConfirm={() => apply({ kind: 'emptyRecycle' }, 'The recycle folder is empty.')}>
              <p>{plural(s.storage.recycleFiles, 'file')} ({s.storage.recycleSize}) will be deleted for everyone in {session?.workspace}. This can’t be undone.</p>
            </Confirm>
          )}
        </>
      )}
      {adding && <AddPerson onClose={() => setAdding(false)} />}
    </Page>
  );
}

function AddPerson({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('Office staff');
  const [error, setError] = useState('');
  const add = useAction((api) => api.changeSettings({ kind: 'addPerson', name: name.trim(), role }));
  const submit = async () => {
    if (!name.trim()) return setError('Enter a name to continue.');
    if (!(await add.go())) return;
    showToast(`${name.trim()} is added as ${role}.`);
    onClose();
  };
  return (
    <Dialog title="Add a person" onClose={onClose} onSubmit={submit} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={add.busy}>Add this person</Button></>}>
      <TextField label="Name" value={name} error={error} onChange={(e) => setName(e.target.value)} />
      <SelectField label="Role" value={role} onChange={(r) => setRole(r as Role)} options={ROLES.map((r) => ({ value: r, label: r }))} />
      <ActionError error={add.error} />
    </Dialog>
  );
}
