import { Lock, Wifi } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { refreshAll, useAction, useApi } from '../../api/hooks';
import { messageOf } from '../../api/OrchestratorApi';
import type { ModelChoice, ModelProgress } from '../../domain/types';
import { startRun } from '../../state/chat';
import { ActionError, Badge, Banner, Button, ProgressBar, Stepper, TextField, YesLine } from '../../ui/basics';
import { FileButton } from '../../ui/files';

const STEPS = ['Your account', 'Choose a model', 'Try a sample'];
const MODELS: { id: ModelChoice; name: string; text: string; size?: string; recommended?: boolean }[] = [
  { id: 'general', name: 'General assistant', text: 'Reads scans, answers questions and writes notes', size: '4.7 GB', recommended: true },
  { id: 'light', name: 'Light assistant', text: 'For older computers. Gives shorter answers', size: '2.1 GB' },
  { id: 'file', name: 'Use a file I already have', text: 'From a USB drive or a shared folder, with no internet needed' },
];
const SAMPLE_REQUEST = { text: 'Summarise this inspection report and list anything that needs action.', file: { docId: 'report-14', name: 'Inspection-report-14.pdf' } };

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
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ name?: string; password?: string }>({});
  const create = useAction((api) => api.createAccount(name.trim(), password));
  const submit = async () => {
    const found = { name: name.trim() ? undefined : 'Enter your name to continue.', password: password.length < 10 ? 'Use at least 10 characters.' : undefined };
    setErrors(found);
    if (!found.name && !found.password && (await create.go())) onDone();
  };
  return (
    <div className="halves" style={{ gap: '48px 80px', alignItems: 'center' }}>
      <form className="stack g24" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="stack g8"><h1>Welcome. Let’s set up your account.</h1><p className="muted">Your account stays on this computer. You don’t need an email address.</p></div>
        <TextField label="Your name" autoComplete="name" value={name} error={errors.name} onChange={(e) => setName(e.target.value)} />
        <TextField label="Choose a password" type="password" autoComplete="new-password" placeholder="At least 10 characters" value={password} error={errors.password}
          help="If you forget it, your administrator can set a new one. They can’t see this one." onChange={(e) => setPassword(e.target.value)} />
        <ActionError error={create.error} />
        <Button kind="primary" type="submit" className="start" busy={create.busy}>Create my account</Button>
      </form>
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
            {m.size && <span className="muted" style={{ width: 60, textAlign: 'right' }}>{m.size}</span>}
          </label>
        ))}
      </fieldset>
      {error && <Banner tone="bad" title="The model couldn’t be added"><p>{error}</p></Banner>}
      {!progress && (fromFile
        ? <div className="start"><FileButton kind="primary" onFiles={([f]) => void install(f)}>Choose the file</FileButton></div>
        : <Button kind="primary" className="start" onClick={() => void install()}>Download {name}</Button>)}
      {progress && !progress.ready && (
        <>
          <div className="card stack" style={{ padding: 20 }}>
            <p className="cluster" role="status" style={{ justifyContent: 'space-between' }}><b>{fromFile ? 'Adding your model' : `Downloading ${name}`}</b></p>
            <ProgressBar label={fromFile ? 'Adding the model' : 'Download progress'} part={progress.doneGB / progress.totalGB}
              text={`${progress.doneGB.toFixed(1)} of ${progress.totalGB} GB, about ${progress.minutesLeft} minute${progress.minutesLeft === 1 ? '' : 's'} left. ${fromFile ? 'The file is copied on this computer, with no internet needed.' : 'This is the only time Orchestrator goes online, and nothing of yours is sent.'}`} />
          </div>
          <Button kind="primary" className="start" disabled>Continue when ready</Button>
        </>
      )}
      {progress?.ready && (
        <>
          <Banner tone="ok" title="Ready to use"><p>{name} is on this computer and has answered a test question. {fromFile ? 'You stayed offline.' : 'You are offline again.'}</p></Banner>
          <Button kind="primary" className="start" onClick={onDone}>Continue</Button>
        </>
      )}
    </div>
  );
}

function SampleStep() {
  const api = useApi();
  const navigate = useNavigate();
  return (
    <div className="halves" style={{ gap: '48px 80px', alignItems: 'center' }}>
      <div className="stack g24" style={{ alignItems: 'flex-start' }}>
        <div className="stack g8"><h1>Try it on a sample report</h1><p className="muted">This is a made-up pump inspection. Orchestrator will read it and write a short note, so you can see how it works before you use your own files.</p></div>
        <ul className="stack"><YesLine>You see each step as it happens</YesLine><YesLine>Every answer shows the page it came from</YesLine><YesLine>Nothing is saved until you choose Save</YesLine></ul>
        <Button kind="primary" onClick={() => { void startRun(api, SAMPLE_REQUEST, 'new'); navigate('/chat'); }}>Summarise the sample</Button>
        <p className="muted">Or <Link to="/" style={{ display: 'inline-block', padding: '11px 0' }}>skip this and go to Home</Link>.</p>
      </div>
      <div className="paper stack g16" style={{ padding: 36, maxWidth: 420, justifySelf: 'center', fontSize: 14 }}>
        <div><p style={{ fontSize: 17, fontWeight: 600 }}>Sample inspection report</p><p>Pump house 2, cooling water line</p></div>
        <div><p><b>Pump P-204</b></p><p>Bearing temperature 82 °C. Limit is 75 °C.</p><p>Oil level normal. No leaks seen.</p></div>
        <div><p><b>Pump P-207</b></p><p>Coupling guard loose, two bolts missing.</p><p>Vibration within limits.</p></div>
        <div><p><b>Remarks</b></p><p>Plan bearing change on P-204 before next run.</p></div>
      </div>
    </div>
  );
}

export function Welcome() {
  const [step, setStep] = useState(0);
  const [online, setOnline] = useState(false);
  const main = useRef<HTMLElement>(null);
  const firstStep = useRef(true);
  useEffect(() => {
    document.title = `${STEPS[step]} - Orchestrator`;
    if (!firstStep.current) main.current?.focus();
    firstStep.current = step === 0;
  }, [step]);
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header className="cluster" style={{ gap: '16px 48px', padding: '20px 40px', borderBottom: '1px solid var(--border)' }}>
        <p style={{ fontSize: 18, fontWeight: 600 }}>Orchestrator</p>
        <div style={{ margin: '0 auto' }}><Stepper label="Setup progress" steps={STEPS} current={step} /></div>
        {online ? <Badge tone="warn"><Wifi aria-hidden />Online for this download</Badge> : <Badge tone="ok"><Lock aria-hidden />Offline - private</Badge>}
      </header>
      <main id="main" ref={main} tabIndex={-1} style={{ flex: 1, display: 'grid', alignContent: 'center', width: '100%', maxWidth: 1080, margin: '0 auto', padding: '40px 32px' }}>
        {step === 0 && <AccountStep onDone={() => { refreshAll(); setStep(1); }} />}
        {step === 1 && <ModelStep onDownloading={setOnline} onDone={() => setStep(2)} />}
        {step === 2 && <SampleStep />}
      </main>
    </div>
  );
}
