import {
  AlertTriangle, Ban, Check, CircleAlert, FileText, Info, LoaderCircle, RotateCw, X, type LucideIcon,
} from 'lucide-react';
import { useId, type ButtonHTMLAttributes, type ComponentProps, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { Link } from 'react-router';
import { messageOf } from '../api/OrchestratorApi';
import type { AdvancedInfo, Step } from '../domain/types';
import { usePreferences } from '../state/ui';

type Kind = 'primary' | 'default' | 'quiet' | 'danger';
const KIND: Record<Kind, string> = { primary: 'btn btn-p', default: 'btn', quiet: 'btn btn-q', danger: 'btn btn-d' };
const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

export function Button({ kind = 'default', className, busy, disabled, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: Kind; busy?: boolean }) {
  return (
    <button type="button" className={cx(KIND[kind], className)} disabled={disabled || busy} {...rest}>
      {children}
    </button>
  );
}
export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" className={cx('btn btn-q btn-icon', className)} aria-label={label} title={label} {...rest}>
      {children}
    </button>
  );
}
export function LinkButton({ kind = 'default', className, ...rest }: ComponentProps<typeof Link> & { kind?: Kind }) {
  return <Link className={cx(KIND[kind], className)} {...rest} />;
}

export function ActionCard({ icon: Icon, title, text, to }: { icon: LucideIcon; title: string; text: string; to: string }) {
  return (
    <Link className="card act" to={to}>
      <Icon aria-hidden />
      <h2 style={{ fontSize: 16, lineHeight: 1.4 }}>{title}</h2>
      <p className="muted">{text}</p>
    </Link>
  );
}

export type Tone = 'neutral' | 'ok' | 'warn' | 'bad';
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx('badge', tone !== 'neutral' && tone)}>{children}</span>;
}
const STATUS_TONE: Record<string, Tone> = {
  Done: 'ok', Ready: 'ok', Live: 'ok', 'Needs attention': 'warn', 'Waiting for approval': 'warn', Locked: 'warn', Suspended: 'bad',
};
export const StatusBadge = ({ status }: { status: string }) => <Badge tone={STATUS_TONE[status]}>{status}</Badge>;

const BANNER_ICON = { ok: Check, warn: Ban, bad: AlertTriangle } as const;
export function Banner({ tone, title, children, actions, icon, alert = tone !== 'ok' }: {
  tone: 'ok' | 'warn' | 'bad'; title: string; children?: ReactNode; actions?: ReactNode; icon?: LucideIcon; alert?: boolean;
}) {
  const Icon = icon ?? BANNER_ICON[tone];
  return (
    <div className={`msg ${tone}`} role={alert ? 'alert' : 'status'}>
      <Icon aria-hidden />
      <div className="grow stack">
        <div className="stack g4">
          <h2 style={{ fontSize: 18 }}>{title}</h2>
          {children}
        </div>
        {actions && <div className="cluster">{actions}</div>}
      </div>
    </div>
  );
}

export function Hint({ id, children }: { id: string; children: ReactNode }) {
  const dismissed = usePreferences((s) => s.dismissedHints.includes(id));
  const dismiss = usePreferences((s) => s.dismissHint);
  if (dismissed) return null;
  return (
    <div className="hint">
      <Info aria-hidden />
      <p className="grow">{children}</p>
      <Button kind="quiet" onClick={() => dismiss(id)}>Got it</Button>
    </div>
  );
}
/** The same bar without a dismiss button, for a fact that always applies. */
export function Note({ children }: { children: ReactNode }) {
  return (
    <div className="hint" style={{ padding: '12px 16px' }}>
      <Info aria-hidden />
      <div className="grow">{children}</div>
    </div>
  );
}

interface FieldExtras {
  label: ReactNode;
  help?: ReactNode;
  error?: string;
}
function useFieldIds({ help, error }: Pick<FieldExtras, 'help' | 'error'>) {
  const id = useId();
  const described = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return { id, input: { id, 'aria-describedby': described, 'aria-invalid': error ? true : undefined } };
}
function FieldNotes({ id, help, error }: { id: string; help?: ReactNode; error?: string }) {
  return (
    <>
      {error && <p className="field-error" id={`${id}-error`} role="alert"><CircleAlert aria-hidden />{error}</p>}
      {help && <p className="field-help" id={`${id}-help`}>{help}</p>}
    </>
  );
}
export function TextField({ label, help, error, ...rest }: InputHTMLAttributes<HTMLInputElement> & FieldExtras) {
  const { id, input } = useFieldIds({ help, error });
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <input className="field" {...input} {...rest} />
      <FieldNotes id={id} help={help} error={error} />
    </div>
  );
}
export function TextArea({ label, help, error, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & FieldExtras) {
  const { id, input } = useFieldIds({ help, error });
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <textarea className="field" {...input} {...rest} />
      <FieldNotes id={id} help={help} error={error} />
    </div>
  );
}
export function SelectField({ label, help, options, value, onChange, disabled }: {
  label: ReactNode; help?: ReactNode; options: { value: string; label: string }[]; value: string; onChange: (value: string) => void; disabled?: boolean;
}) {
  const { id, input } = useFieldIds({ help });
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <select className="field" {...input} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <FieldNotes id={id} help={help} />
    </div>
  );
}
export function Checkbox({ label, checked, onChange, disabled, hideLabel }: {
  label: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; hideLabel?: boolean;
}) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className={hideLabel ? 'sr' : undefined}>{label}</span>
    </label>
  );
}
export function Switch({ label, on, onChange, hideLabel, disabled }: { label: string; on: boolean; onChange: (on: boolean) => void; hideLabel?: boolean; disabled?: boolean }) {
  return (
    <button type="button" className="switch" role="switch" aria-checked={on} aria-label={hideLabel ? label : undefined} disabled={disabled} onClick={() => onChange(!on)}>
      <i aria-hidden />
      {!hideLabel && label}
    </button>
  );
}
export function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string; options: { value: T; label: string; icon?: LucideIcon }[]; value: T; onChange: (value: T) => void;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(({ value: v, label: text, icon: Icon }) => (
        <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>
          {Icon && <Icon aria-hidden />}
          {text}
        </button>
      ))}
    </div>
  );
}
export function Tabs<T extends string>({ label, tabs, value, onChange, children }: {
  label: string; tabs: { value: T; label: string }[]; value: T; onChange: (value: T) => void; children: ReactNode;
}) {
  const id = useId();
  const move = (by: number) => {
    const next = tabs[(tabs.findIndex((t) => t.value === value) + by + tabs.length) % tabs.length]!;
    onChange(next.value);
    document.getElementById(`${id}-${next.value}`)?.focus();
  };
  return (
    <>
      <div className="tabs" role="tablist" aria-label={label} onKeyDown={(e) => {
        if (e.key === 'ArrowRight') move(1);
        if (e.key === 'ArrowLeft') move(-1);
      }}>
        {tabs.map((t) => (
          <button type="button" key={t.value} id={`${id}-${t.value}`} role="tab" aria-selected={t.value === value} aria-controls={`${id}-panel`}
            tabIndex={t.value === value ? 0 : -1} onClick={() => onChange(t.value)}>
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`} className="stack g24">{children}</div>
    </>
  );
}

export function ProgressBar({ label, part, text }: { label: string; part: number; text: ReactNode }) {
  const percent = Math.round(part * 100);
  return (
    <div className="stack g8">
      <div className="bar" role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${percent}%` }} /></div>
      <p className="muted small">{text}</p>
    </div>
  );
}
export function Stepper({ label, steps, current }: { label: string; steps: string[]; current: number }) {
  return (
    <ol className="steps" aria-label={label}>
      {steps.map((name, i) => (
        <li key={name} className={i < current ? 'done' : i === current ? 'now' : undefined} aria-current={i === current ? 'step' : undefined}>
          <b>{i + 1}</b>{name}{i < current && <span className="sr"> (finished)</span>}
        </li>
      ))}
    </ol>
  );
}
const STEP_NOTE = { done: 'Done', now: 'In progress', next: 'Next' } as const;
export function Timeline({ steps }: { steps: Step[] }) {
  return (
    <ol className="tl stack g8">
      {steps.map((s) => (
        <li key={s.doing} className={s.status === 'next' ? undefined : s.status}>
          <b aria-hidden>{s.status === 'done' && <Check style={{ width: 14, height: 14 }} />}</b>
          <span className="grow">{s.status === 'done' ? s.done : s.doing}</span>
          <span className="muted" style={{ fontWeight: 400 }}>{STEP_NOTE[s.status]}</span>
        </li>
      ))}
    </ol>
  );
}
export function FinishedSteps({ steps }: { steps: Step[] }) {
  return (
    <ol className="tl across" aria-label="Steps finished">
      {steps.map((s) => <li key={s.done} className="done"><b aria-hidden><Check style={{ width: 14, height: 14 }} /></b>{s.done}</li>)}
    </ol>
  );
}

export function Diff({ lines }: { lines: string[] }) {
  return (
    <div className="mono diff" style={{ border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden', padding: '6px 0' }}>
      {lines.map((line, i) => <div key={i} className={line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : undefined}>{line}</div>)}
    </div>
  );
}
export function AdvancedPanel({ info }: { info: AdvancedInfo }) {
  return (
    <aside className="card stack g16" aria-label="Advanced" style={{ padding: 20 }}>
      <h2 style={{ fontSize: 17 }}>Advanced</h2>
      <div><p className="muted small">Draft name</p><p className="mono">{info.draftName}</p></div>
      <div className="stack g4">
        <p className="muted small">Saved changes, not live yet</p>
        <ul className="mono stack g4">{info.changes.map((c) => <li key={c.id}><span className="muted">{c.id}</span> {c.text}</li>)}</ul>
      </div>
      <div className="stack g4"><p className="muted small">Changes in agent.yaml</p><Diff lines={info.diff} /></div>
    </aside>
  );
}

export function SourceChip({ docId, name, page }: { docId: string; name: string; page?: number }) {
  return (
    <Link className="src" to={`/documents?file=${docId}${page ? `&page=${page}` : ''}`}>
      {!page && <FileText aria-hidden />}
      {name}{page ? `, p.${page}` : ''}
    </Link>
  );
}
export function Paper({ heading, children, height }: { heading: string; children: ReactNode; height?: number }) {
  return (
    <div className="paper" style={{ maxHeight: height, overflowY: height ? 'auto' : undefined }} tabIndex={height ? 0 : undefined} role={height ? 'region' : undefined} aria-label={height ? `Text of ${heading}` : undefined}>
      <p style={{ fontSize: 15, fontWeight: 600, marginBottom: 10 }}>{heading}</p>
      {children}
    </div>
  );
}
export const YesLine = ({ children }: { children: ReactNode }) => <li className="line"><Check aria-hidden className="ok-ink" /><span>{children}</span></li>;
export const NoLine = ({ children }: { children: ReactNode }) => <li className="line"><X aria-hidden className="muted" /><span>{children}</span></li>;

// Loading and errors ----------------------------------------------------------

export function Loading({ text }: { text: string }) {
  return <p className="muted cluster" role="status"><LoaderCircle aria-hidden />{text}</p>;
}
export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="card list" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <div className="row" key={i} style={{ minHeight: 72 }}>
          <span className="skel" style={{ width: 28, height: 32 }} />
          <span className="grow"><span className="skel block" style={{ width: `${[46, 38, 52, 34, 42][i % 5]}%`, height: 16 }} /></span>
          <span className="skel" style={{ width: 92, height: 28 }} />
        </div>
      ))}
    </div>
  );
}
export function LoadError({ title, error, retry }: { title: string; error: unknown; retry: () => void }) {
  return (
    <Banner tone="bad" title={title} actions={<><Button kind="primary" onClick={retry}><RotateCw aria-hidden />Try again</Button><LinkButton to="/">Go to Home</LinkButton></>}>
      <p>{messageOf(error)}</p>
    </Banner>
  );
}
export function ActionError({ error }: { error: unknown }) {
  return error ? <p className="field-error" role="alert"><CircleAlert aria-hidden />{messageOf(error)}</p> : null;
}
