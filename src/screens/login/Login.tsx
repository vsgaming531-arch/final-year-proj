import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useApi, useQuery } from '../../api/hooks';
import { ApiError, messageOf } from '../../api/OrchestratorApi';
import type { LoginInfo } from '../../domain/types';
import { plural } from '../../domain/words';
import { clearUserState } from '../../state/user';
import { ActionError, Button, LoadError, TextField } from '../../ui/basics';

/** Counts down to zero by the clock, so it stays right when the window was in the background. */
function useCountdown(seconds = 0) {
  const [until, setUntil] = useState(() => Date.now() + seconds * 1000);
  const [now, setNow] = useState(Date.now);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (left === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [left === 0]);
  const start = (from: number) => {
    setNow(Date.now());
    setUntil(Date.now() + from * 1000);
  };
  return [left, start] as const;
}

function LoginForm({ info, onDone }: { info: LoginInfo; onDone: () => void }) {
  const api = useApi();
  const form = useRef<HTMLFormElement>(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ name?: string; password?: string }>({});
  const [failure, setFailure] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [left, lock] = useCountdown(info.lockedFor);
  const [wasLocked, setWasLocked] = useState(!!info.lockedFor);
  const focus = (type: 'text' | 'password') => form.current?.querySelector<HTMLInputElement>(`input[type=${type}]`)?.focus();
  useEffect(() => focus(info.name ? 'password' : 'text'), [info.name]);

  const submit = async () => {
    if (busy || left > 0) return;
    const found = { name: info.name || name.trim() ? undefined : 'Enter your name to continue.', password: password ? undefined : 'Enter your password to continue.' };
    setErrors(found);
    setFailure(undefined);
    setWasLocked(false);
    if (found.name || found.password) return focus(found.name ? 'text' : 'password');
    setBusy(true);
    try {
      await api.login(password, info.name ? undefined : name.trim());
      return onDone();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'locked') {
        lock(e.retryIn ?? 0);
        setWasLocked(true);
      } else if (e instanceof ApiError && e.code === 'password') setErrors({ password: messageOf(e) });
      else setFailure(e);
    }
    setPassword('');
    setBusy(false);
    focus('password');
  };
  return (
    <form ref={form} className="stack g24" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div><h1>Orchestrator</h1><p className="muted cut" title={info.workspace}>{info.workspace}</p></div>
      {info.name ? <p className="strong" style={{ fontSize: 18, overflowWrap: 'anywhere' }}>{info.name}</p>
        : <TextField label="Your name" type="text" autoComplete="username" value={name} error={errors.name} onChange={(e) => setName(e.target.value)} />}
      <TextField label="Password" type="password" autoComplete="current-password" value={password} error={errors.password} onChange={(e) => setPassword(e.target.value)} />
      {left > 0 && (
        <div className="msg warn" style={{ padding: 16 }}>
          <div className="stack g4">
            <p role="alert" className="strong">Too many wrong tries. Logging in is locked for a short time.</p>
            {/* A timer isn't read out every second. */}
            <p role="timer">Try again in {plural(left, 'second')}.</p>
          </div>
        </div>
      )}
      <ActionError error={failure} />
      <Button kind="primary" type="submit" disabled={left > 0} busy={busy}>Log in</Button>
      <p className="muted">Ask your administrator to set a new password.</p>
      <p className="sr" role="status">{wasLocked && left === 0 && 'You can try again now.'}</p>
    </form>
  );
}

export function Login() {
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
  const session = useQuery((api) => api.session());
  const info = useQuery((api) => api.loginInfo());
  useEffect(() => { document.title = 'Log in - Orchestrator'; }, []);
  if (info.error instanceof ApiError && info.error.code === 'no-account') return <Navigate to="/welcome" replace />;
  if (session.data) return <Navigate to={from} replace />;
  const done = () => {
    // Work that was stopped by logging out may have reported back since then.
    clearUserState();
    navigate(from, { replace: true });
  };
  return (
    <div className="app login">
      <main id="main" tabIndex={-1} className="login-card glass-panel">
        {info.error ? <><h1>Orchestrator</h1><LoadError part title="The log in screen couldn’t be opened" error={info.error} retry={info.retry} /></>
          : info.data && session.error ? <LoginForm info={info.data} onDone={done} />
          : <p role="status" className="muted">Opening Orchestrator...</p>}
      </main>
    </div>
  );
}
