import { Wifi } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { refreshAll, useAction, useApi, useQuery } from '../../api/hooks';
import { ApiError, messageOf } from '../../api/OrchestratorApi';
import { MODELS } from '../../domain/models';
import type { ModelChoice, ModelProgress } from '../../domain/types';
import { ActionError, Badge, Banner, Button, ProgressBar, Stepper, TextField } from '../../ui/basics';
import { FileButton } from '../../ui/files';
import { RestoreBackup } from '../settings/Backup';

const STEPS = ['Your account', 'Choose a model'];
const MAX_NAME = 60;

function DeskPicture() {
  const accent = { stroke: 'var(--accent)' };
  return (
    <svg viewBox="0 0 400 320" width="100%" style={{ maxWidth: 440 }} role="img" aria-label="A desk with a computer showing a finished page, a cup and a plant" fill="none" stroke="var(--text)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 276h360" /><rect x="86" y="70" width="220" height="150" rx="10" fill="var(--surface)" /><path d="M176 220l-6 56M216 220l6 56M150 276h92" />
      <rect x="156" y="92" width="80" height="106" rx="4" fill="var(--accent-soft)" {...accent} /><path d="M170 112h38M170 128h52M170 144h52M170 160h30" {...accent} /><path d="M206 178l7 7 13-14" {...accent} />
      <path d="M326 276l-6-42h44l-6 42z" fill="var(--surface)" /><path d="M342 234c0-30-4-46-18-62M342 234c0-36 6-54 24-68M342 210c-10-14-22-18-34-18" {...accent} />
      <path d="M40 244h34v18a14 14 0 0 1-14 14h-6a14 14 0 0 1-14-14zM74 250h6a7 7 0 0 1 0 14h-6" fill="var(--surface)" />
    </svg>
  );
}

function AccountStep({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('');
  const [workspace, setWorkspace] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ name?: string; workspace?: string; password?: string }>({});
  const [backup, setBackup] = useState<File>();
  const create = useAction((api) => api.createAccount({ name: name.trim(), workspace: workspace.trim(), password }));
  const submit = async () => {
    const found = { name: name.trim() ? undefined : 'Enter your name to continue.', workspace: workspace.trim() ? undefined : 'Give your workspace a name.', password: password.length < 10 ? 'Use at least 10 characters.' : undefined };
    setErrors(found);
    if (!Object.values(found).some(Boolean) && (await create.go())) onDone();
  };
  return (
    <div className="halves" style={{ gap: '48px 80px', alignItems: 'center', width: '100%', maxWidth: 1160, margin: '0 auto' }}>
      <form className="stack g24" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="stack g8"><h1>Welcome. Let’s set up your account.</h1><p className="muted">Your account stays on this computer. You don’t need an email address.</p></div>
        <TextField label="Your name" autoComplete="name" maxLength={MAX_NAME} value={name} error={errors.name} onChange={(e) => setName(e.target.value)} />
        <TextField label="Workspace name" autoComplete="organization" maxLength={MAX_NAME} value={workspace} error={errors.workspace} help="Usually your team or department. It shows at the top of every screen." onChange={(e) => setWorkspace(e.target.value)} />
        <TextField label="Choose a password" type="password" autoComplete="new-password" placeholder="At least 10 characters" value={password} error={errors.password}
          help="You need it to approve changes. Nobody else can see it." onChange={(e) => setPassword(e.target.value)} />
        <ActionError error={create.error} />
        <Button kind="primary" type="submit" className="start" busy={create.busy}>Create my account</Button>
        <div className="stack g8"><p className="muted">Moving from another computer?</p><div><FileButton accept=".json" onFiles={([f]) => setBackup(f)}>Restore a backup</FileButton></div></div>
      </form>
      {backup && <RestoreBackup fresh file={backup} onClose={() => setBackup(undefined)} />}
      <DeskPicture />
    </div>
  );
}

function ModelStep({ onDownloading, onDone }: { onDownloading: (on: boolean) => void; onDone: () => void }) {
  const api = useApi();
  const [choice, setChoice] = useState<ModelChoice>('general');
  const [progress, setProgress] = useState<ModelProgress | null>(null);
  const [error, setError] = useState('');
  const model = MODELS.find((m) => m.id === choice)!;
  const fromFile = choice === 'file';
  const name = fromFile ? 'Your model' : model.name;
  const install = async (file?: File) => {
    setError('');
    onDownloading(!fromFile);
    try {
      for await (const p of api.installModel(choice, file)) setProgress(p);
    } catch (e) {
      setProgress(null);
      setError(messageOf(e));
    }
    onDownloading(false);
  };
  return (
    <div className="stack g24" style={{ width: '100%', maxWidth: 680, margin: '0 auto' }}>
      <div className="stack g8"><h1>Choose a model</h1><p className="muted">A model is the part that reads and writes for you. One is enough to start, and you can add more later.</p></div>
      <fieldset className="stack" disabled={progress !== null}>
        <legend className="sr">Model</legend>
        {MODELS.map((m) => (
          <label className="pick" key={m.id}>
            <input type="radio" name="model" checked={choice === m.id} onChange={() => setChoice(m.id)} />
            <span className="grow"><b>{m.name}</b><span className="muted block">{m.text}</span></span>
            {m.recommended && <Badge>Recommended</Badge>}
            {m.sizeGB && <span className="muted" style={{ width: 60, textAlign: 'right' }}>{m.sizeGB} GB</span>}
          </label>
        ))}
      </fieldset>
      {error && <Banner tone="bad" title="The model couldn’t be added"><p>{error}</p></Banner>}
      {!progress && (fromFile
        ? <div className="start"><FileButton kind="primary" onFiles={([f]) => void install(f)}>Choose the file</FileButton></div>
        : <Button kind="primary" className="start" onClick={() => void install()}>Download {name}</Button>)}
      {progress && !progress.ready && (
        <>
          <div className="glass-flat pad stack">
            <p className="cluster" role="status" style={{ justifyContent: 'space-between' }}><b>{fromFile ? 'Adding your model' : `Downloading ${name}`}</b></p>
            <ProgressBar label={fromFile ? 'Adding the model' : 'Download progress'} part={progress.part}
              text={fromFile ? `${Math.round(progress.part * 100)}% copied. The file is copied on this computer, with no internet needed.` : `${(progress.part * progress.totalGB).toFixed(1)} of ${progress.totalGB} GB. This is the only time Orchestrator goes online, and nothing of yours is sent.`} />
          </div>
          <Button kind="primary" className="start" disabled>Continue when ready</Button>
        </>
      )}
      {progress?.ready && (
        <>
          <Banner tone="ok" title="Your model is added"><p>{name} is in Settings, under Models. {fromFile ? 'You stayed offline.' : 'You are offline again.'}</p></Banner>
          <Button kind="primary" className="start" onClick={onDone}>Continue</Button>
        </>
      )}
    </div>
  );
}

export function Welcome() {
  const navigate = useNavigate();
  const { data: account, error } = useQuery((api) => api.session());
  const [step, setStep] = useState(0);
  const [online, setOnline] = useState(false);
  const main = useRef<HTMLElement>(null);
  const firstStep = useRef(true);
  useEffect(() => {
    document.title = `${STEPS[step]} - Orchestrator`;
    if (!firstStep.current) main.current?.focus();
    firstStep.current = step === 0;
  }, [step]);
  // Someone who already has an account has nothing to do here.
  if (account && step === 0) return <Navigate to="/" replace />;
  if (error instanceof ApiError && error.code === 'signed-out') return <Navigate to="/login" replace />;
  return (
    <div className="app solo"><div className="main">
      <header className="top glass-panel" style={{ paddingRight: 24 }}>
        <p style={{ fontSize: 18, fontWeight: 600 }}>Orchestrator</p>
        <div style={{ margin: '0 auto' }}><Stepper label="Setup progress" steps={STEPS} current={step} /></div>
        {online && <Badge tone="warn"><Wifi aria-hidden />Online for this download</Badge>}
      </header>
      <div className="panel glass-panel"><main id="main" ref={main} tabIndex={-1} className="page" style={{ display: 'grid', alignContent: 'safe center' }}>
        {step === 0 && <AccountStep onDone={() => { refreshAll(); setStep(1); }} />}
        {step === 1 && <ModelStep onDownloading={setOnline} onDone={() => { refreshAll(); navigate('/'); }} />}
      </main></div>
    </div></div>
  );
}
