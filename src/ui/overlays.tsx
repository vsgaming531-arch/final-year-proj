import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { messageOf } from '../api/OrchestratorApi';
import { hideToast, useToasts, type Toast } from '../state/ui';
import { Button, IconButton, TextField } from './basics';

const FOCUSABLE = 'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]';

/** Moves focus in, keeps it in, closes on Esc and gives focus back to the trigger. */
export function useModal(onClose: () => void): { ref: RefObject<HTMLDivElement>; onKeyDown: (e: KeyboardEvent) => void } {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    const box = ref.current!;
    (box.querySelector<HTMLElement>('[data-autofocus]') ?? box.querySelector<HTMLElement>(FOCUSABLE) ?? box).focus();
    return () => {
      const target = trigger?.isConnected && trigger !== document.body ? trigger : document.getElementById('main');
      target?.focus();
    };
  }, []);
  const onKeyDown = (e: KeyboardEvent) => {
    // React events pass through portals, so stop here or a parent layer would react too.
    e.stopPropagation();
    if (e.key === 'Escape') onClose();
    if (e.key !== 'Tab') return;
    const items = [...ref.current!.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return e.preventDefault();
    if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  return { ref, onKeyDown };
}

export function Dialog({ title, children, actions, onClose, alert, onSubmit, wide }: {
  title: string; children: ReactNode; actions: ReactNode; onClose: () => void; alert?: boolean; onSubmit?: () => void; wide?: boolean;
}) {
  const modal = useModal(onClose);
  const id = useId();
  return createPortal(
    <div className="scrim" style={{ zIndex: 25 }}>
      <div className="dialog glass-raised" role={alert ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby={`${id}-t`} aria-describedby={alert ? `${id}-d` : undefined} tabIndex={-1} style={wide ? { width: 'min(680px, calc(100% - 32px))' } : undefined} {...modal}>
        <form className="stack g16" noValidate onSubmit={(e) => { e.preventDefault(); onSubmit?.(); }}>
          <h2 id={`${id}-t`}>{title}</h2>
          <div id={`${id}-d`} className="stack g16">{children}</div>
          <div className="cluster end">{actions}</div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

/** A yes-or-no question that names the thing it affects. */
export function Confirm({ title, children, keep, act, danger, onClose, onConfirm }: {
  title: string; children: ReactNode; keep: string; act: string; danger?: boolean; onClose: () => void; onConfirm: () => Promise<unknown> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      await onConfirm();
      onClose();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <Dialog alert title={title} onClose={onClose} actions={<><Button onClick={onClose}>{keep}</Button><Button kind={danger ? 'danger' : 'primary'} busy={busy} onClick={confirm}>{act}</Button></>}>
      <div>{children}</div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </Dialog>
  );
}

/** Confirms one action with a password, and optionally by typing a folder name. */
export function PasswordDialog({ title, children, label, act, typeToConfirm, onClose, onConfirm, onDone = onClose }: {
  title: string; children: ReactNode; label: string; act: string; typeToConfirm?: string; onClose: () => void; onDone?: () => void; onConfirm: (password: string) => Promise<unknown>;
}) {
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const [errors, setErrors] = useState<{ password?: string; typed?: string }>({});
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (busy) return;
    const typedWrong = typeToConfirm !== undefined && typed.trim().toLowerCase() !== typeToConfirm.toLowerCase();
    if (typedWrong || !password) {
      return setErrors({ typed: typedWrong ? `Type ${typeToConfirm} to continue.` : undefined, password: password ? undefined : 'Enter your password to continue.' });
    }
    setBusy(true);
    setErrors({});
    try {
      await onConfirm(password);
      onDone();
    } catch (e) {
      setErrors({ password: messageOf(e) });
      setBusy(false);
    }
  };
  return (
    <Dialog title={title} onClose={onClose} onSubmit={submit} actions={<><Button onClick={onClose}>Not yet</Button><Button kind="primary" type="submit" busy={busy}>{act}</Button></>}>
      <div className="stack g8">{children}</div>
      {typeToConfirm && <TextField label={<>Type the folder name, <b>{typeToConfirm}</b>, to confirm</>} value={typed} error={errors.typed} autoComplete="off" data-autofocus onChange={(e) => setTyped(e.target.value)} />}
      <TextField label={label} type="password" autoComplete="current-password" value={password} error={errors.password} data-autofocus onChange={(e) => setPassword(e.target.value)} />
    </Dialog>
  );
}

export function Drawer({ title, badge, wide, children, onClose }: { title: string; badge?: ReactNode; wide?: boolean; children: ReactNode; onClose: () => void }) {
  const modal = useModal(onClose);
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={wide ? 'drawer glass-raised wide' : 'drawer glass-raised'} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} {...modal}>
        <div className="cluster" style={{ padding: '20px 16px 16px 28px' }}>
          <h2 className="grow">{title}</h2>{badge}
          <IconButton label="Close" onClick={onClose}><X aria-hidden /></IconButton>
        </div>
        <div className="grow stack g24" style={{ padding: '0 28px 24px' }}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}

const TOAST_MS = 6000;
function ToastItem({ toast }: { toast: Toast }) {
  const [paused, setPaused] = useState(false);
  const left = useRef(TOAST_MS);
  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const timer = setTimeout(() => hideToast(toast.id), left.current);
    return () => {
      clearTimeout(timer);
      left.current -= Date.now() - started;
    };
  }, [paused, toast.id]);
  return (
    <div className="toast glass-raised" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <span>{toast.text}</span>
      {toast.undo && <Button kind="quiet" onClick={() => { hideToast(toast.id); toast.undo?.(); }}>Undo</Button>}
      <IconButton label="Dismiss" onClick={() => hideToast(toast.id)}><X aria-hidden /></IconButton>
    </div>
  );
}
export function Toasts() {
  const toasts = useToasts((s) => s.toasts);
  return <section className="toasts" aria-label="Messages"><div role="status" className="stack g8">{toasts.map((t) => <ToastItem key={t.id} toast={t} />)}</div></section>;
}
