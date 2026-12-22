import {
  AlertTriangle, Ban, Check, CircleAlert, FileText, Info, LoaderCircle, RotateCw, X, type LucideIcon,
} from 'lucide-react';
import { forwardRef, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ComponentProps, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { Link } from 'react-router';
import { messageOf } from '../api/OrchestratorApi';
import type { AdvancedInfo, Step } from '../domain/types';

type Kind = 'primary' | 'default' | 'quiet' | 'danger';
const KIND: Record<Kind, string> = { primary: 'btn btn-p', default: 'btn', quiet: 'btn btn-q', danger: 'btn btn-d' };
const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { kind?: Kind; busy?: boolean }>(
  ({ kind = 'default', className, busy, disabled, children, ...rest }, ref) => (
    <button ref={ref} type="button" className={cx(KIND[kind], className)} disabled={disabled || busy} {...rest}>
      {children}
    </button>
  ),
);
Button.displayName = 'Button';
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

export type Tone = 'neutral' | 'ok' | 'warn' | 'bad';
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx('badge', tone !== 'neutral' && tone)}>{children}</span>;
}
const STATUS_TONE: Record<string, Tone> = {
  Done: 'ok', Ready: 'ok', Live: 'ok', Merged: 'ok', 'Ready to merge': 'ok', 'Needs attention': 'warn', 'Needs setup': 'warn', 'Needs approval': 'warn', 'Waiting for approval': 'warn', Locked: 'warn', Suspended: 'bad', Failed: 'bad', Blocked: 'bad',
};
export const StatusBadge = ({ status }: { status: string }) => <Badge tone={STATUS_TONE[status]}>{status}</Badge>;

const BANNER_ICON = { ok: Check, warn: Ban, bad: AlertTriangle } as const;
export function Banner({ tone, title, children, actions, icon, raised, alert = tone !== 'ok', heading: Heading = 'h2' }: {
  tone: 'ok' | 'warn' | 'bad'; title: string; children?: ReactNode; actions?: ReactNode; icon?: LucideIcon; raised?: boolean; alert?: boolean; heading?: 'h2' | 'h4';
}) {
  const Icon = icon ?? BANNER_ICON[tone];
  return (
    <div className={cx('msg', tone, raised && 'glass-raised')} role={alert ? 'alert' : 'status'}>
      <Icon aria-hidden />
      <div className="grow stack">
        <div className="stack g4">
          <Heading style={{ fontSize: 18 }}>{title}</Heading>
          {children}
        </div>
        {actions && <div className="cluster">{actions}</div>}
      </div>
    </div>
  );
}

/** A fact that always applies. */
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
export function SelectField({ label, help, error, options, value, onChange, disabled }: {
  label: ReactNode; help?: ReactNode; error?: string; options: { value: string; label: string }[]; value: string; onChange: (value: string) => void; disabled?: boolean;
}) {
  const { id, input } = useFieldIds({ help, error });
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <select className="field" {...input} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <FieldNotes id={id} help={help} error={error} />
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

export function ProgressBar({ label, part, text, thin }: { label: string; part: number; text?: ReactNode; thin?: boolean }) {
  const percent = Math.round(part * 100);
  return (
    <div className="stack g8">
      <div className={thin ? 'bar thin' : 'bar'} role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${percent}%` }} /></div>
      {text && <p className="muted small">{text}</p>}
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
    <div className="mono diff" style={{ border: '1px solid var(--glass-line)', borderRadius: 10, overflow: 'hidden', padding: '6px 0' }}>
      {lines.map((line, i) => <div key={i} className={line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : undefined}>{line}</div>)}
    </div>
  );
}
export function AdvancedPanel({ info }: { info: AdvancedInfo }) {
  return (
    <aside className="glass-flat pad stack g16" aria-label="Advanced">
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

/** A number that leads to the place it counts. Give it `to` or `onClick`, or neither for a plain one. */
export function StatTile({ label, value, note, tone, to, onClick, pressed }: {
  label: string; value: ReactNode; note?: ReactNode; tone?: 'warn' | 'bad'; to?: string; onClick?: () => void; pressed?: boolean;
}) {
  const body = (
    <>
      <span className="muted">{label}</span>
      <span className={cx('tile-value', tone && `${tone}-ink`)}>{value}</span>
      {note && <span className="muted small">{note}</span>}
    </>
  );
  if (to) return <Link className="tile" to={to}>{body}</Link>;
  if (onClick) return <button type="button" className="tile" aria-pressed={pressed} onClick={onClick}>{body}</button>;
  return <div className="tile">{body}</div>;
}

/** An icon, one sentence and one action. */
export function EmptyState({ icon: Icon, children, action }: { icon: LucideIcon; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="glass-flat empty">
      <Icon aria-hidden className="muted" />
      <p>{children}</p>
      {action}
    </div>
  );
}

/** A button that opens a small panel below it. Closes on Esc and on a click outside. With `iconOnly` the label is only read out. */
export function Popover({ label, icon: Icon, iconOnly, children }: { label: string; icon?: LucideIcon; iconOnly?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);
  return (
    <div className={cx('popover', iconOnly && 'from-left')} ref={box} onKeyDown={(e) => {
      if (e.key !== 'Escape' || !open) return;
      setOpen(false);
      box.current?.querySelector('button')?.focus();
    }} onBlur={(e) => {
      if (e.relatedTarget && !box.current?.contains(e.relatedTarget)) setOpen(false);
    }}>
      <Button kind={iconOnly ? 'quiet' : 'default'} className={cx(iconOnly && 'btn-icon')} aria-label={iconOnly ? label : undefined} title={iconOnly ? label : undefined}
        aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>{Icon && <Icon aria-hidden />}{!iconOnly && label}</Button>
      {open && <div className="popover-panel glass-raised" id={id} role="group" aria-label={label}>{children}</div>}
    </div>
  );
}

// Loading and errors ----------------------------------------------------------

export function Loading({ text }: { text: string }) {
  return <p className="muted cluster" role="status"><LoaderCircle aria-hidden />{text}</p>;
}
export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="glass-flat list" aria-hidden>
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
/** `part` marks one part of a screen that failed, not the whole screen. */
export function LoadError({ title, error, retry, part }: { title: string; error: unknown; retry: () => void; part?: boolean }) {
  return (
    <Banner tone="bad" title={title} actions={<><Button kind={part ? 'default' : 'primary'} onClick={retry}><RotateCw aria-hidden />Try again</Button>{!part && <LinkButton to="/">Go to Home</LinkButton>}</>}>
      <p>{messageOf(error)}</p>
    </Banner>
  );
}
export function ActionError({ error }: { error: unknown }) {
  return error ? <p className="field-error" role="alert"><CircleAlert aria-hidden />{messageOf(error)}</p> : null;
}
