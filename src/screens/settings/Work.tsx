import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApi } from '../../api/hooks';
import { KEEP_AWAKE, QUICK_KEYS } from '../../domain/config';
import { agentLimitText } from '../../domain/limits';
import type { KeepAwake, QuickKeys, Settings, SettingsChange, SystemCheck } from '../../domain/types';
import { formatCount } from '../../domain/words';
import { canKeepAwake, useAwake } from '../../state/awake';
import { ActionError, Badge, Button, Switch, type Tone } from '../../ui/basics';

interface Rows {
  s: Settings;
  admin: boolean;
  busy: boolean;
  apply: (change: SettingsChange, done: string) => Promise<boolean>;
}
export function Row({ title, text, children }: { title: string; text?: ReactNode; children?: ReactNode }) {
  return <div className="row wraps" style={{ minHeight: 68 }}><span className="grow"><span className="strong block">{title}</span>{text && <span className="muted small">{text}</span>}</span>{children}</div>;
}
function Choice<T extends string | number>({ label, value, options, disabled, onChange }: { label: string; value: T; options: [T, string][]; disabled: boolean; onChange: (value: T) => void }) {
  return (
    <select className="field" style={{ width: 210 }} aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)![0])}>
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
  );
}

// Model fallback ----------------------------------------------------------------

export function FallbackRows({ s, admin, busy, apply }: Rows) {
  const { on, modelId } = s.fallback;
  const backup = s.models.find((m) => m.id === modelId);
  const few = s.models.length < 2;
  return (
    <>
      <Row title="Use a backup model" text={few ? 'Needs at least two models. Add another one from a file first.' : 'Takes over when the chosen model can’t run. The answer says which model was used.'}>
        {admin
          ? <Switch hideLabel label="Use a backup model" on={on} disabled={busy || (few && !on)}
              onChange={(next) => void apply({ kind: 'fallback', on: next, modelId: backup?.id ?? s.models[1]?.id }, next ? `${(backup ?? s.models[1])?.name} takes over when a model can’t run.` : 'No model takes over any more.')} />
          : <span>{on ? 'On' : 'Off'}</span>}
      </Row>
      {on && (
        <Row title="Backup model" text="A small model is a good choice, because it runs when memory is short.">
          {admin
            ? <Choice label="Backup model" value={backup?.id ?? ''} disabled={busy} options={[...(backup ? [] : [['', 'Choose a model'] as [string, string]]), ...s.models.map((m): [string, string] => [m.id, m.name])]}
                onChange={(id) => { if (id) void apply({ kind: 'fallback', on: true, modelId: id }, `${s.models.find((m) => m.id === id)?.name} is the backup model.`); }} />
            : <span>{backup?.name ?? 'Not chosen'}</span>}
        </Row>
      )}
      <CheckRows />
    </>
  );
}

const RESULT: Record<SystemCheck['status'], [Tone, string]> = { checking: ['neutral', 'Checking'], ok: ['ok', 'Works'], problem: ['bad', 'Problem'], unknown: ['warn', 'Not checked'] };

/** Tries the engine, the memory, the disk and every model, one after the other. */
function CheckRows() {
  const api = useApi();
  const [checks, setChecks] = useState<SystemCheck[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);
  const check = async () => {
    setBusy(true);
    setError(undefined);
    setChecks([]);
    try {
      for await (const c of api.checkSystem()) {
        if (!open.current) return;
        setChecks((all) => (all.some((x) => x.id === c.id) ? all.map((x) => (x.id === c.id ? c : x)) : [...all, c]));
      }
    } catch (e) {
      setError(e);
    }
    setBusy(false);
  };
  const problems = checks.filter((c) => c.status === 'problem').length;
  const unknown = checks.filter((c) => c.status === 'unknown').length;
  const summary = busy ? 'Checking this computer...' : !checks.length ? 'Finds out if every model can run here'
    : problems ? `${problems} of ${checks.length} checks found a problem.` : unknown ? 'Some things couldn’t be checked.' : 'Everything runs properly.';
  return (
    <>
      <div className="row wraps" style={{ minHeight: 68 }}>
        <span className="grow"><span className="strong block">Check this computer</span><span className="muted small" role="status">{summary}</span><ActionError error={error} /></span>
        <Button busy={busy} onClick={check}>{checks.length && !busy ? 'Check again' : 'Check now'}</Button>
      </div>
      {checks.map((c) => <Row key={c.id} title={c.name} text={c.text}><Badge tone={RESULT[c.status][0]}>{RESULT[c.status][1]}</Badge></Row>)}
    </>
  );
}

// Keep awake, limits and quick entry ----------------------------------------------

const AWAKE: Record<KeepAwake, [label: string, done: string]> = {
  never: ['Off', 'This computer sleeps as usual.'],
  working: ['While agents work', 'This computer stays awake while agents work.'],
  always: ['Always', 'This computer stays awake while Orchestrator is open.'],
};
export const awakeWords = (choice: KeepAwake) => AWAKE[choice][0];

export function AwakeRow({ s, busy, apply }: Rows) {
  const { state } = useAwake();
  const now = !canKeepAwake() ? 'This computer doesn’t let Orchestrator do this.' : state === 'on' ? 'It is being kept awake now.' : state === 'refused' ? 'The system said no just now, for example because the battery is low.' : '';
  return (
    <Row title="Keep this computer awake" text={<>Works while the Orchestrator window is in view, not when it is minimised. <span role="status">{now}</span></>}>
      <Choice label="Keep this computer awake" value={s.keepAwake} disabled={busy || !canKeepAwake()} options={KEEP_AWAKE.map((k): [KeepAwake, string] => [k, AWAKE[k][0]])}
        onChange={(when) => void apply({ kind: 'keepAwake', when }, AWAKE[when][1])} />
    </Row>
  );
}

/** Adds a value that came from a file and isn't one of the usual ones. */
const withCurrent = (usual: number[], now: number) => (usual.includes(now) ? usual : [...usual, now].sort((a, b) => a - b));
export const wordLimitText = (n: number) => (n === 0 ? 'No limit' : `${formatCount(n)} words`);

export function LimitRows({ s, admin, busy, apply }: Rows) {
  const { agents, words } = s.limits;
  return (
    <>
      <Row title="Agents at the same time" text="Others wait for their turn. An agent that waits for your answer counts too.">
        {admin
          ? <Choice label="Agents at the same time" value={agents} disabled={busy} options={withCurrent([0, 1, 2, 3, 5, 10], agents).map((n): [number, string] => [n, agentLimitText(n)])}
              onChange={(count) => void apply({ kind: 'maxAgents', count }, count ? `At most ${agentLimitText(count)} can work at the same time.` : 'Any number of agents can work at the same time.')} />
          : <span>{agentLimitText(agents)}</span>}
      </Row>
      <Row title="Length of an answer" text="A longer answer is shortened, and says so. Files that agents write are never cut.">
        {admin
          ? <Choice label="Length of an answer" value={words} disabled={busy} options={withCurrent([0, 50, 100, 250, 500, 1000], words).map((n): [number, string] => [n, wordLimitText(n)])}
              onChange={(count) => void apply({ kind: 'maxWords', count }, count ? `Answers have at most ${wordLimitText(count)}.` : 'Answers can have any length.')} />
          : <span>{wordLimitText(words)}</span>}
      </Row>
    </>
  );
}

export function QuickRows({ s, busy, apply }: Rows) {
  const { on, keys } = s.quickEntry;
  return (
    <>
      <Row title="Quick entry" text="Works on every screen while Orchestrator is the active window">
        <Switch hideLabel label="Quick entry" on={on} disabled={busy} onChange={(next) => void apply({ kind: 'quickEntry', on: next, keys }, next ? `Press ${keys} to use quick entry.` : 'Quick entry is off.')} />
      </Row>
      {on && (
        <Row title="Keys" text="Choose others if another program already uses these">
          <Choice<QuickKeys> label="Keys for quick entry" value={keys} disabled={busy} options={QUICK_KEYS.map((k): [QuickKeys, string] => [k, k])} onChange={(k) => void apply({ kind: 'quickEntry', on: true, keys: k }, `Press ${k} to use quick entry.`)} />
        </Row>
      )}
    </>
  );
}
