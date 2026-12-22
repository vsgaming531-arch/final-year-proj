import { Check, CircleX, FileUp, Lock, Plus, RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { refreshAll, useAction, useApi, useQuery, useSession } from '../../api/hooks';
import { isConflict, messageOf } from '../../api/OrchestratorApi';
import type { AccessRule, Draft, FolderAccess, Permission, TestResult } from '../../domain/types';
import { canAdminister, canApprove, firstName, permissionIn, PERMISSION_WORDS, PERMISSIONS, plural } from '../../domain/words';
import { showToast } from '../../state/ui';
import { ActionError, AdvancedPanel, Badge, Banner, Button, Checkbox, LinkButton, LoadError, Loading, NoLine, Note, SelectField, Stepper, Switch, TextArea, TextField, YesLine } from '../../ui/basics';
import { ConflictBanner } from '../../ui/conflict';
import { FileButton } from '../../ui/files';
import { Page } from '../../ui/Shell';
import { AddAccess } from '../settings/AccessRows';

const STEPS = ['Describe', 'Review the draft', 'Test', 'Send for approval'];
const EXAMPLES = [
  'Check a vendor invoice against its purchase order and list any differences.',
  'Read an inspection report and list every reading that is above its limit.',
  'Turn meeting notes into a list of tasks with names and dates.',
];

export function CreateAgent() {
  const api = useApi();
  const [params] = useSearchParams();
  const wanted = params.get('draft');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [step, setStep] = useState(0);
  const [advanced, setAdvanced] = useState(false);
  const [passed, setPassed] = useState(false);
  const [sentTo, setSentTo] = useState('');
  const [loadError, setLoadError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!wanted) return;
    let current = true;
    setLoadError(undefined);
    api.getDraft(wanted).then(
      (d) => { if (current) { setDraft(d); setStep(1); } },
      (e: unknown) => current && setLoadError(e),
    );
    return () => { current = false; };
  }, [wanted, api, attempt]);

  const go = (to: number) => {
    setStep(to);
    document.getElementById('main')?.focus();
  };
  /** Counts the times the draft was read again, so the fields show the new text. */
  const [reads, setReads] = useState(0);
  const reload = async () => {
    const latest = await api.getDraft(draft!.id);
    useDraft(latest);
    setReads((n) => n + 1);
  };
  const useDraft = (d: Draft) => {
    setDraft(d);
    // A changed draft has to be tested again.
    setPassed(false);
  };
  const heading = step === 0 || !draft ? 'Create an agent' : draft.name;
  const loading = wanted && !draft;
  return (
    <Page title="Create an agent">
      <div className="cluster">
        <h1>{heading}</h1>
        <Badge><Lock aria-hidden />{sentTo ? `Draft - waiting for ${firstName(sentTo)}` : 'Draft - only you can see it'}</Badge>
        <div className="push"><Switch label="Advanced" on={advanced} onChange={setAdvanced} /></div>
      </div>
      <Stepper label="Steps" steps={STEPS} current={sentTo ? STEPS.length : step} />
      {loadError ? <LoadError title="This draft couldn’t be opened" error={loadError} retry={() => setAttempt((n) => n + 1)} />
        : loading ? <Loading text="Opening the draft..." />
        : (
          <div className="cols" style={{ flex: 1 }}>
            <div className="wide">
              {sentTo ? <Sent to={sentTo} />
                : step === 0 || !draft ? <Describe key={reads} draft={draft} onReload={reload} onDraft={(d) => { useDraft(d); go(1); }} />
                : step === 1 ? <ReviewDraft key={`${draft.id}-${reads}`} draft={draft} onReload={reload} onSaved={useDraft} onBack={() => go(0)} onNext={() => go(2)} />
                : step === 2 ? <TestDraft draft={draft} passed={passed} onPassed={setPassed} onBack={() => go(1)} onNext={() => go(3)} />
                : <Send draft={draft} onBack={() => go(2)} onSent={(name) => { setSentTo(name); document.getElementById('main')?.focus(); }} />}
            </div>
            {advanced && <div className="narrow">{draft ? <AdvancedPanel info={draft.advanced} /> : <aside className="glass-flat pad" aria-label="Advanced"><h2 style={{ fontSize: 17 }}>Advanced</h2><p className="muted">The technical details show here once the draft is written.</p></aside>}</div>}
          </div>
        )}
    </Page>
  );
}

function Footer({ note, children }: { note: string; children: React.ReactNode }) {
  return <div className="cluster rule"><p className="muted grow">{note}</p>{children}</div>;
}

function Describe({ draft, onReload, onDraft }: { draft: Draft | null; onReload: () => Promise<void>; onDraft: (d: Draft) => void }) {
  const api = useApi();
  const rules = useQuery((a) => a.access());
  const session = useSession().data;
  const [adding, setAdding] = useState(false);
  const [description, setDescription] = useState(draft?.description ?? '');
  const [access, setAccess] = useState<FolderAccess[]>(draft?.access ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const write = async (skillFile?: string, asCopy = false) => {
    setBusy(true);
    setError(undefined);
    try {
      const made = await api.createDraft({ description: description.trim(), access, skillFile, ...(!skillFile && !asCopy && draft && { replaces: draft.id, rev: draft.rev }) });
      refreshAll();
      onDraft(made);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  const folders = rules.data?.filter((r): r is Extract<AccessRule, { kind: 'folder' }> => r.kind === 'folder');
  const setCan = (folder: string, can: Permission[] | null) =>
    setAccess((list) => {
      const others = list.filter((a) => a.folder !== folder);
      return can ? [...others, { folder, can }] : others;
    });
  return (
    <div className="stack g24" style={{ maxWidth: 760 }}>
      <TextArea label={<span style={{ fontSize: 20, fontWeight: 600 }}>What should this agent do?</span>} help="Say what goes in, what should come out, and anything it must never do." value={description} onChange={(e) => setDescription(e.target.value)} style={{ height: 148, fontSize: 16, padding: '14px 16px' }} placeholder="For example: read a report and write a one-page note, with open problems first." />
      <section className="stack g8">
        <h2 style={{ fontSize: 16 }}>Examples you can start from</h2>
        <ul className="glass-flat list">
          {EXAMPLES.map((e) => <li key={e}><button type="button" className="doc-name" style={{ width: '100%', minHeight: 56, padding: '0 24px' }} onClick={() => setDescription(e)}><span className="grow">{e}</span><span className="accent-ink strong">Use this</span></button></li>)}
        </ul>
      </section>
      <section className="stack g8">
        <h2 style={{ fontSize: 16 }}>Which folders does it need?</h2>
        <p className="muted">It can only open the folders you tick. No agent can go online, whatever you tick here.</p>
        {rules.error ? <LoadError title="The folders couldn’t be opened" error={rules.error} retry={rules.retry} /> : !folders ? <Loading text="Opening the folders..." />
          : folders.length === 0 ? (
          <div className="glass-flat cluster" style={{ padding: 16 }}>
            <p className="grow" style={{ minWidth: 260 }}>No folders yet. Without one, the agent only sees files you give it.</p>
            {session && canAdminister(session.role) ? <Button onClick={() => setAdding(true)}><Plus aria-hidden />Add a folder</Button> : <p className="muted">Ask an administrator to add one.</p>}
          </div>
        ) : (
          <ul className="glass-flat list">
            {folders.map((f) => {
              const can = access.find((a) => a.folder === f.folder)?.can;
              return (
                <li key={f.id} style={{ padding: '6px 24px' }}>
                  <div className="cluster"><div className="grow"><Checkbox label={f.folder} checked={!!can} onChange={(on) => setCan(f.folder, on ? ['look'] : null)} /></div>
                    {f.sensitivity === 'Confidential' && <Badge tone="warn">Confidential</Badge>}{f.files !== undefined && <span className="muted small">{plural(f.files, 'file')}</span>}</div>
                  {can && (
                    <fieldset className="perms">
                      <legend className="sr">What it may do in {f.folder}</legend>
                      {PERMISSIONS.map((p) => <Checkbox key={p} label={PERMISSION_WORDS[p]} checked={can.includes(p)} onChange={(on) => {
                        const next = PERMISSIONS.filter((x) => (x === p ? on : can.includes(x)));
                        setCan(f.folder, next.length ? next : null);
                      }} />)}
                    </fieldset>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {adding && <AddAccess kind="folder" onClose={() => setAdding(false)} />}
      </section>
      <section className="glass-flat cluster pad">
        <div className="grow" style={{ minWidth: 260 }}><h2 style={{ fontSize: 16 }}>Import a skill file</h2><p className="muted">An imported skill starts as a draft. It must pass the tests and be approved like any other agent.</p></div>
        <FileButton accept=".md,.yaml,.yml,.zip,.skill" onFiles={([f]) => void write(f!.name)}><FileUp aria-hidden />Import a skill file</FileButton>
      </section>
      {isConflict(error) ? <ConflictBanner busy={busy} onReload={() => void onReload().catch(setError)} onCopy={() => void write(undefined, true)} /> : <ActionError error={error} />}
      <Footer note="Next, you check the draft before anything runs."><LinkButton to="/agents">Cancel</LinkButton><Button kind="primary" busy={busy} disabled={!description.trim()} onClick={() => write()}>{busy ? 'Writing the draft...' : 'Write the draft'}</Button></Footer>
    </div>
  );
}

function PermissionList({ access }: { access: FolderAccess[] }) {
  const can = (p: Permission) => access.some((a) => a.can.includes(p));
  return (
    <ul className="stack g8">
      {access.flatMap((a) => a.can.map((p) => <YesLine key={`${a.folder}-${p}`}>Can {permissionIn(p, a.folder)}</YesLine>))}
      {access.length === 0 && <NoLine>Can’t open any folder. It only sees files you give it</NoLine>}
      {access.length > 0 && !can('change') && <NoLine>Can’t change files</NoLine>}
      <NoLine>Can’t go online</NoLine>
    </ul>
  );
}

function ReviewDraft({ draft, onReload, onSaved, onBack, onNext }: { draft: Draft; onReload: () => Promise<void>; onSaved: (d: Draft) => void; onBack: () => void; onNext: () => void }) {
  const api = useApi();
  const [part, setPart] = useState(0);
  const [checked, setChecked] = useState([false, false, false]);
  const [name, setName] = useState(draft.name);
  const [instructions, setInstructions] = useState(draft.instructions);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const left = checked.filter((c) => !c).length;
  const rules = instructions.split('\n').filter((l) => l.trim()).length;
  const parts = [
    { name: 'What it does', note: name || 'No name yet' },
    { name: 'Instructions', note: `${rules} rule${rules === 1 ? '' : 's'} to follow` },
    { name: 'What it can access', note: `${draft.access.length} folder${draft.access.length === 1 ? '' : 's'}` },
  ];
  const next = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (name.trim() !== draft.name || instructions !== draft.instructions) {
        onSaved(await api.updateDraft(draft.id, { name: name.trim(), instructions }, draft.rev));
        refreshAll();
      }
      onNext();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  /** Makes a second draft from what is on the screen, and leaves the other one as it is. */
  const keepCopy = async () => {
    setBusy(true);
    try {
      onSaved(await api.createDraft({ description: draft.description, access: draft.access, copyOf: { name: name.trim() || draft.name, job: draft.job, instructions } }));
      refreshAll();
      showToast(`Your version is kept as ${name.trim() || draft.name} copy.`);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <div className="stack g24">
      <p>Orchestrator wrote this draft from your description. Check each part and change anything that isn’t right. <b>Nothing runs yet.</b></p>
      <div className="glass-flat" style={{ display: 'flex', flexWrap: 'wrap', overflow: 'hidden' }}>
        <ul className="stack g4" style={{ flex: '1 1 260px', padding: 12, borderRight: '1px solid var(--glass-line)' }}>
          {parts.map((p, i) => (
            <li key={p.name} className="line" style={{ gap: 0, alignItems: 'center', borderRadius: 10, paddingLeft: 12, background: part === i ? 'var(--g-on)' : undefined }}>
              <Checkbox hideLabel label={`${p.name}: checked`} checked={checked[i]!} onChange={(on) => setChecked((c) => c.map((x, j) => (j === i ? on : x)))} />
              <button type="button" className="doc-name" style={{ padding: 8, minHeight: 56 }} aria-pressed={part === i} onClick={() => setPart(i)}><span><span className="block strong">{p.name}</span><span className="muted small">{p.note}</span></span></button>
            </li>
          ))}
        </ul>
        <div className="stack g16 pad" style={{ flex: '3 1 400px', minWidth: 0, minHeight: 340 }}>
          {part === 0 && <><TextField label="Name" value={name} help="Pick a name your team will recognise." error={name.trim() ? undefined : 'Give the agent a name.'} onChange={(e) => setName(e.target.value)} /><div><h2 style={{ fontSize: 16 }}>In short</h2><p style={{ marginTop: 4 }}>{draft.job}</p></div></>}
          {part === 1 && <TextArea label="Instructions" value={instructions} style={{ height: 240 }} error={instructions.trim() ? undefined : 'Write at least one instruction.'} onChange={(e) => setInstructions(e.target.value)} />}
          {part === 2 && <><h2 style={{ fontSize: 16 }}>What it can access</h2><PermissionList access={draft.access} /><button type="button" className="link-btn start" onClick={onBack}>Change the folders</button></>}
        </div>
      </div>
      {isConflict(error) ? <ConflictBanner busy={busy} onReload={() => void onReload().catch(setError)} onCopy={() => void keepCopy()} /> : <ActionError error={error} />}
      <Footer note={left ? `Tick the ${left === 1 ? 'last part' : `${left} parts left`} to continue.` : 'All parts checked.'}>
        <Button onClick={onBack}>Back</Button><Button kind="primary" busy={busy} disabled={left > 0 || !name.trim() || !instructions.trim()} onClick={next}>Continue to testing</Button>
      </Footer>
    </div>
  );
}

function TestDraft({ draft, passed, onPassed, onBack, onNext }: { draft: Draft; passed: boolean; onPassed: (ok: boolean) => void; onBack: () => void; onNext: () => void }) {
  const api = useApi();
  const docs = useQuery((a) => a.listDocuments());
  const samples = docs.data?.filter((d) => d.status === 'ready' || d.status === 'attention') ?? [];
  const [picked, setPicked] = useState('');
  const sample = picked || (samples.find((d) => d.status === 'ready') ?? samples[0])?.id || '';
  const [results, setResults] = useState<TestResult[]>([]);
  const [running, setRunning] = useState('');
  const [error, setError] = useState('');
  const failed = results.filter((r) => !r.passed);
  const run = async () => {
    onPassed(false);
    setResults([]);
    setError('');
    setRunning('Starting');
    try {
      for await (const e of api.testDraft(draft.id, sample)) {
        if (e.type === 'running') setRunning(e.name);
        if (e.type === 'finished') setResults((r) => [...r, e.result]);
        if (e.type === 'done') onPassed(e.passed);
      }
    } catch (e) {
      setError(messageOf(e));
    }
    setRunning('');
  };
  return (
    <div className="stack g24" style={{ maxWidth: 760 }}>
      <p>Try the draft on one of your documents. It works on a copy, so nothing is changed.</p>
      <div className="cluster" style={{ alignItems: 'flex-end' }}>
        <div className="grow" style={{ minWidth: 260 }}><SelectField label="Sample document" value={sample} disabled={!!running} onChange={setPicked} options={samples.length ? samples.map((d) => ({ value: d.id, label: d.name })) : [{ value: '', label: 'No documents yet' }]} /></div>
        <Button kind={passed ? 'default' : 'primary'} disabled={!!running} onClick={run}>{results.length ? <><RotateCw aria-hidden />Test again</> : 'Run the test'}</Button>
      </div>
      {error && <Banner tone="bad" title="The test couldn’t finish"><p>{error}</p></Banner>}
      {(running || results.length > 0) && (
        <ul className="glass-flat list" aria-label="Test steps">
          {results.map((r) => <TestRow key={r.name} result={r} />)}
          {running && <li className="row"><Loading text={`${running}...`} /></li>}
        </ul>
      )}
      {!running && failed.length > 0 && <Banner tone="bad" title="This draft can’t be sent yet"><p>{failed[0]!.name}: {failed[0]!.detail}</p></Banner>}
      {!running && passed && <Banner tone="ok" title="All tests passed"><p>You can send it for approval now.</p></Banner>}
      <Footer note={passed ? 'You can still go back and change the draft.' : 'The draft has to pass every test before you can send it.'}>
        <Button disabled={!!running} onClick={onBack}>Back</Button><Button kind={passed ? 'primary' : 'default'} disabled={!passed} onClick={onNext}>Continue to approval</Button>
      </Footer>
    </div>
  );
}
export function TestRow({ result: r }: { result: TestResult }) {
  return (
    <li className="row" style={{ minHeight: 68 }}>
      {r.passed ? <Check aria-hidden className="ok-ink" /> : <CircleX aria-hidden className="bad-ink" />}
      <span className="grow"><span className="strong block">{r.name}</span><span className="muted small">{r.security ? 'Security test. ' : ''}{r.detail}</span></span>
      <Badge tone={r.passed ? 'ok' : 'bad'}>{r.passed ? 'Passed' : 'Failed'}</Badge>
    </li>
  );
}

function Send({ draft, onBack, onSent }: { draft: Draft; onBack: () => void; onSent: (name: string) => void }) {
  const session = useSession().data;
  const settings = useQuery((a) => a.settings());
  const approvers = settings.data?.people.filter((p) => canApprove(p.role) && p.id !== session?.user.id) ?? [];
  const [picked, setPicked] = useState('');
  const [note, setNote] = useState('');
  // Suggest a supervisor first.
  const approver = approvers.find((p) => p.id === picked) ?? approvers.find((p) => p.role === 'Supervisor') ?? approvers[0];
  const send = useAction((a) => a.submitForApproval(draft.id, approver!.id, note.trim()));
  const two = draft.requiredApprovers > 1;
  return (
    <div className="stack g24">
      <div className="halves">
        <div className="stack g16">
          {settings.error ? <LoadError title="The list of approvers couldn’t be opened" error={settings.error} retry={settings.retry} />
            : <SelectField label="Who should approve it?" value={approver?.id ?? ''} onChange={setPicked} options={approvers.map((p) => ({ value: p.id, label: `${p.name}, ${p.role}` }))} help={two ? 'This agent has high risk, so two people have to approve it. The other approvers see it too.' : undefined} />}
          <TextArea label="Message for the approver" style={{ height: 112 }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Say what it is for and what they should check." />
          {settings.data && approvers.length < draft.requiredApprovers
            ? <Banner tone="warn" title="Not enough approvers" alert={false}><p>This agent needs {draft.requiredApprovers} approvers, and {approvers.length === 0 ? 'nobody else' : 'only one other person'} here can approve it. Ask an administrator to add another.</p></Banner>
            : <Note>You built this agent, so you can’t approve it yourself. Someone else always checks first.</Note>}
        </div>
        <section className="glass-flat stack pad"><h2 style={{ fontSize: 17 }}>{approver ? firstName(approver.name) : 'The approver'} will see</h2><p><b>{draft.name}</b><span className="block">{draft.job}</span></p><PermissionList access={draft.access} /></section>
      </div>
      <ActionError error={send.error} />
      <Footer note={`Nothing goes live until ${approver ? firstName(approver.name) : 'someone'} approves${two ? ' and a second person agrees' : ''}.`}>
        <Button onClick={onBack}>Back</Button><Button kind="primary" busy={send.busy} disabled={!approver} onClick={async () => { if (await send.go()) onSent(approver!.name); }}>Send for approval</Button>
      </Footer>
    </div>
  );
}

function Sent({ to }: { to: string }) {
  return (
    <Banner tone="ok" title={`Sent to ${to}.`} actions={<><LinkButton kind="primary" to="/agents">Go to Agents</LinkButton><LinkButton to="/">Go to Home</LinkButton></>}>
      <p>You’ll see it in Agents when it is decided.</p>
    </Banner>
  );
}
