import { useEffect, useState } from 'react';
import { useAction, useApi, useQuery } from '../../api/hooks';
import { isConflict } from '../../api/OrchestratorApi';
import { DAYS } from '../../domain/schedule';
import type { Agent, Automation, ScheduleCheck, When } from '../../domain/types';
import { canRunAlone, formatWhen } from '../../domain/words';
import { showToast } from '../../state/ui';
import { ActionError, Banner, Button, Checkbox, LinkButton, LoadError, SelectField, TextArea, TextField } from '../../ui/basics';
import { ConflictBanner } from '../../ui/conflict';
import { Dialog } from '../../ui/overlays';

const PRESETS = ['Daily summary of new documents', 'Morning inspection digest', 'Index new documents overnight'];
const KINDS: { value: When['kind']; label: string }[] = [
  { value: 'day', label: 'Every day' }, { value: 'weekday', label: 'Weekdays' }, { value: 'week', label: 'Weekly' }, { value: 'hours', label: 'Every few hours' }, { value: 'custom', label: 'Advanced schedule' },
];
/** The usual choices, one click each. The fields below them show what was chosen. */
const SCHEDULES: { label: string; when: When }[] = [
  { label: 'Every morning', when: { kind: 'day', time: '07:30' } }, { label: 'Every weekday', when: { kind: 'weekday', time: '07:30' } }, { label: 'Every Monday', when: { kind: 'week', day: 1, time: '09:00' } },
  { label: 'Every hour', when: { kind: 'hours', every: 1 } }, { label: 'Nightly', when: { kind: 'day', time: '02:00' } },
];

/** Checks an advanced schedule shortly after the last key, so nothing is called wrong while it is being typed. */
function useScheduleCheck(expr: string) {
  const api = useApi();
  const [found, setFound] = useState<{ expr: string; check: ScheduleCheck }>();
  useEffect(() => {
    if (!expr.trim()) return;
    let current = true;
    const timer = setTimeout(() => {
      api.validateSchedule(expr).then((check) => current && setFound({ expr, check }), () => {});
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, expr]);
  return found?.expr === expr ? found.check : undefined;
}

export function AutomationDialog({ automation, onClose, onSaved, onReload }: { automation?: Automation; onClose: () => void; onSaved: (id: string) => void; onReload: (latest: Automation) => void }) {
  const agents = useQuery((api) => api.listAgents());
  const [name, setName] = useState(automation?.name ?? '');
  const [agentId, setAgentId] = useState(automation?.agentId ?? '');
  const [task, setTask] = useState(automation?.task ?? '');
  const [kind, setKind] = useState<When['kind']>(automation?.when.kind ?? 'day');
  const [time, setTime] = useState(automation && 'time' in automation.when ? automation.when.time : '07:30');
  const [day, setDay] = useState(automation?.when.kind === 'week' ? automation.when.day : 1);
  const [every, setEvery] = useState(automation?.when.kind === 'hours' ? automation.when.every : 4);
  const [expr, setExpr] = useState(automation?.when.kind === 'custom' ? automation.when.expr : '');
  const checked = useScheduleCheck(kind === 'custom' ? expr : '');
  const [catchUp, setCatchUp] = useState(automation?.catchUp ?? true);
  const [errors, setErrors] = useState<{ name?: string; agent?: string; task?: string; time?: string }>({});

  const live = agents.data?.filter((a) => a.status === 'Live') ?? [];
  const agent = live.find((a) => a.id === agentId);
  const when: When = kind === 'custom' ? { kind, expr: expr.trim().replace(/\s+/g, ' ') } : kind === 'hours' ? { kind, every } : kind === 'week' ? { kind, day, time } : { kind, time };
  const choose = (w: When) => {
    setKind(w.kind);
    if ('time' in w) setTime(w.time);
    if (w.kind === 'week') setDay(w.day);
    if (w.kind === 'hours') setEvery(w.every);
    setErrors((x) => ({ ...x, time: undefined }));
  };
  const save = useAction((api, asCopy: boolean) => api.saveAutomation({
    id: asCopy ? undefined : automation?.id, name: asCopy ? `${name.trim()} copy` : name.trim(), agentId, task: task.trim(), when, catchUp, rev: asCopy ? 0 : (automation?.rev ?? 0),
  }).then((a) => onSaved(a.id)));
  const reload = useAction(async (api) => {
    const latest = (await api.listAutomations()).find((a) => a.id === automation!.id);
    if (!latest) throw new Error('This automation was deleted. You can still keep your version as a copy.');
    onReload(latest);
  });

  useEffect(() => {
    if (Object.values(errors).some(Boolean)) document.querySelector<HTMLElement>('[role=dialog] [aria-invalid=true]')?.focus();
  }, [errors]);
  const submit = async () => {
    const found = {
      name: name.trim() ? undefined : 'Give the automation a name.',
      agent: agent ? undefined : 'Choose an agent.',
      task: task.trim() ? undefined : 'Say what the agent should do.',
      time: kind === 'custom' ? (!expr.trim() ? 'Enter a schedule.' : checked && !checked.ok ? checked.problem : undefined) : kind === 'hours' || time ? undefined : 'Choose a time.',
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    if (await save.go(false)) showToast(automation ? `${name.trim()} is changed.` : `${name.trim()} is added.`);
  };
  const notApproved = !!agent && agent.autoRuns !== 'approved';
  return (
    <Dialog title={automation ? `Edit ${automation.name}` : 'New automation'} wide onClose={onClose} onSubmit={submit}
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={save.busy} disabled={notApproved || live.length === 0}>Save automation</Button></>}>
      <TextField label="Name" value={name} error={errors.name} autoComplete="off" onChange={(e) => { setName(e.target.value); setErrors((x) => ({ ...x, name: undefined })); }} />
      {agents.error ? <LoadError part title="The agents couldn’t be opened" error={agents.error} retry={agents.retry} /> : (
        <SelectField label="Agent" value={agent ? agentId : ''} error={errors.agent} disabled={!agents.data} onChange={(v) => { setAgentId(v); setErrors((x) => ({ ...x, agent: undefined })); }}
          options={[{ value: '', label: agents.data ? 'Choose an agent' : 'Opening the agents...' }, ...live.map((a) => ({ value: a.id, label: a.name }))]}
          help="Automations that run on their own can look at and change files in approved folders. They can’t run programs or change system settings." />
      )}
      {agents.data && live.length === 0 && <Banner tone="warn" title="No agent is live yet" alert={false} actions={<LinkButton to="/agents">Go to Agents</LinkButton>}><p>An automation starts a live agent. Create one and have it approved first.</p></Banner>}
      {notApproved && <NotApproved agent={agent} />}
      <div className="stack g8">
        <TextArea label="What to do" value={task} error={errors.task} style={{ height: 88 }} onChange={(e) => { setTask(e.target.value); setErrors((x) => ({ ...x, task: undefined })); }} />
        <div className="suggest" role="group" aria-label="Examples you can start from">
          {PRESETS.map((p) => <button type="button" key={p} className="chip-btn" aria-pressed={task === p} onClick={() => { setTask(p); if (!name.trim()) setName(p); setErrors({}); }}>{p}</button>)}
        </div>
      </div>
      <fieldset className="filters">
        <legend className="label">When</legend>
        <div className="suggest" role="group" aria-label="Schedules you can start from" style={{ flexBasis: '100%' }}>
          {SCHEDULES.map((s) => <button type="button" key={s.label} className="chip-btn" aria-pressed={JSON.stringify(s.when) === JSON.stringify(when)} onClick={() => choose(s.when)}>{s.label}</button>)}
        </div>
        <SelectField label="Repeats" value={kind} onChange={(v) => setKind(v as When['kind'])} options={KINDS} />
        {kind === 'week' && <SelectField label="Day" value={String(day)} onChange={(v) => setDay(Number(v))} options={DAYS.map((d, i) => ({ value: String(i), label: d }))} />}
        {kind === 'custom' ? <Advanced expr={expr} error={errors.time} checked={checked} onChange={(v) => { setExpr(v); setErrors((x) => ({ ...x, time: undefined })); }} />
          : kind === 'hours' ? <SelectField label="How often" value={String(every)} onChange={(v) => setEvery(Number(v))} options={[1, 2, 3, 4, 6, 8, 12].map((n) => ({ value: String(n), label: n === 1 ? 'Every hour' : `Every ${n} hours` }))} />
          : <TextField label="Time" type="time" value={time} error={errors.time} onChange={(e) => { setTime(e.target.value); setErrors((x) => ({ ...x, time: undefined })); }} />}
      </fieldset>
      <Checkbox label="If the computer was off at that time, run when it starts" checked={catchUp} onChange={setCatchUp} />
      {isConflict(save.error) ? (
        <ConflictBanner busy={save.busy || reload.busy} onReload={() => void reload.go()} onCopy={async () => {
          if (await save.go(true)) showToast(`Your version is kept as ${name.trim()} copy.`);
        }} />
      ) : <ActionError error={save.error} />}
      <ActionError error={reload.error} />
    </Dialog>
  );
}

/** Five parts, as other schedulers use them, with what they mean in dates below. */
function Advanced({ expr, error, checked, onChange }: { expr: string; error?: string; checked?: ScheduleCheck; onChange: (expr: string) => void }) {
  return (
    <div className="stack g8" style={{ flexBasis: '100%' }}>
      <TextField label="Advanced schedule" value={expr} error={error ?? (checked && !checked.ok ? checked.problem : undefined)} autoComplete="off" spellCheck={false} placeholder="30 7 * * 1-5"
        help="Minute, hour, day of the month, month and day of the week. A star means every one." onChange={(e) => onChange(e.target.value)} />
      <div role="status">
        {checked?.ok && <><p className="strong">Next runs</p><ul>{checked.next.map((d) => <li key={d} className="num">{formatWhen(d)}</li>)}</ul></>}
      </div>
    </div>
  );
}

function NotApproved({ agent }: { agent: Agent }) {
  const ask = useAction((api) => api.requestAutoRuns(agent.id));
  if (!canRunAlone(agent.access)) {
    return <Banner tone="warn" title="This agent can’t run on its own" alert={false}><p>{agent.name} can run programs or change system settings, so someone has to start it. Choose another agent.</p></Banner>;
  }
  if (agent.autoRuns === 'waiting') {
    return <Banner tone="warn" title="Waiting for approval" alert={false}><p>A supervisor or administrator has to approve {agent.name} to run on its own. You can save this automation after that.</p></Banner>;
  }
  return (
    <Banner tone="warn" title="This agent isn’t approved to run on its own yet" alert={false} actions={<Button busy={ask.busy} onClick={async () => { if (await ask.go()) showToast('Sent for approval.'); }}>Send for approval</Button>}>
      <p>{agent.autoRunsNote ? `${agent.autoRunsNote.by} asked for changes: ${agent.autoRunsNote.note}` : 'Someone else has to agree before it works with nobody at the computer.'}</p>
      <ActionError error={ask.error} />
    </Banner>
  );
}
